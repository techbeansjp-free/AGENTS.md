#!/usr/bin/env node
/**
 * #2640 (step 1): the replay of the external-change guard. It gives the commands of a corpus to externalChangeDecision
 * of two source roots (a base and a head, e.g. main and a branch) and reports how the decisions move. Development only:
 * not in the distributed package (package.json "files"). A command is never run: it is only given to the guard.
 *
 * Deterministic: the guard reads the file system (cd targets, script files, .git), so during the replay node:fs is
 * stubbed (unless --real-fs): every path is an existing, empty directory (a cd succeeds; a script file holds nothing to
 * read), except .git, which exists only as <cwd>/.git of each row (the hook runs in a repository; no .git elsewhere). The
 * environment is fixed ({HOME: /home/user}). The same corpus and roots give the same report on any machine.
 *
 * The corpus stays outside the repository (it holds real commands): a JSON Lines file of {command, cwd?, count?} or a
 * JSON array of {command, cwd?, tool?}; --synthetic replays the matrix of scripts/guard-matrix.mjs instead. The report
 * holds counts and, for the rows that newly pass or newly stop, the command with its identifiers redacted (redact()).
 * A regression is a row that newly stops (pass to ask, deny or error: the hook asks when the guard throws) or newly
 * denies. With the stub no script file has content, so a decision that reads one (bash ./run.sh holding curl … | sh)
 * is not covered: the result holds for the stub; --real-fs covers them on this machine (not deterministic).
 *
 * Usage: node scripts/guard-replay.mjs --base <root> --head <root> (--corpus <file>... | --synthetic) [--real-fs]
 *        [--out <report.json>] [--list <n>]
 *        node scripts/guard-replay.mjs --metrics <file.mjs>   (the tables and branches of a source file)
 * Exit 0: replayed; 1: a regression (a row that newly stops: pass to ask, deny or error; or newly denies); 2: bad input.
 */
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {syncBuiltinESMExports} from 'node:module';
import {parse} from '@babel/parser';
import {rows as matrixRows} from './guard-matrix.mjs';
import {redact} from './guard-redact.mjs';

export const ENV=Object.freeze({HOME:'/home/user'});
const DECISIONS=['pass','ask','deny','error'];

/** The rows of a corpus file, merged by command and cwd (counts added). A row that is not an object is refused; a row
 * without a command string (another tool's call) is not replayed and is counted in skipped. */
export function readCorpus(file){
 const text=fs.readFileSync(file,'utf8');
 const list=file.endsWith('.jsonl')?text.split('\n').filter(l=>l.trim()).map(l=>JSON.parse(l)):JSON.parse(text);
 if(!Array.isArray(list))throw new Error(`${file}: not a list of rows`);
 const bad=list.findIndex(r=>r===null||typeof r!=='object'||Array.isArray(r));
 if(bad>=0)throw new Error(`${file}: row ${bad+1} is not an object`);
 const rows=list.filter(r=>typeof r.command==='string');
 return Object.assign(mergeRows(rows.map(r=>({command:r.command,cwd:typeof r.cwd==='string'?r.cwd:null,count:Number.isInteger(r.count)&&r.count>0?r.count:1,tool:r.tool??'Bash'}))),{skipped:list.length-rows.length});
}
export function mergeRows(rows){
 const m=new Map();
 for(const r of rows){
  if(typeof r.command!=='string')throw new Error('a row has no command string');
  const k=JSON.stringify([r.tool,r.cwd,r.command]),o=m.get(k);
  if(o)o.count+=r.count;else m.set(k,{...r});
 }
 return [...m.values()];
}

// --- the stubbed file system ---
const enoent=p=>Object.assign(new Error(`ENOENT: no such file or directory (stub), '${p}'`),{code:'ENOENT',path:p});
const dirStat=()=>{
 const uid=process.getuid?.()??0,t=new Date(0);
 return {isDirectory:()=>true,isFile:()=>false,isSymbolicLink:()=>false,isFIFO:()=>false,isSocket:()=>false,isCharacterDevice:()=>false,isBlockDevice:()=>false,
  size:0,uid,gid:0,mode:0o40755,mtime:t,ctime:t,atime:t,birthtime:t,mtimeMs:0,ino:0,dev:0,nlink:2};
};
/** A stub of node:fs for one row (cwd: its directory, or null): every path is an empty directory, .git only at cwd. */
export function stubFs(cwd){
 const repo=cwd?path.join(path.resolve(cwd),'.git'):null;
 const there=p=>{
  const a=path.resolve(String(p));
  if(!a.split('/').includes('.git'))return true;
  return repo!==null&&(a===repo||a===path.join(repo,'worktrees'));
 };
 const stat=p=>{if(!there(p))throw enoent(p);return dirStat();};
 const real=p=>{if(!there(p))throw enoent(p);return path.resolve(String(p));};
 real.native=real;
 return {
  statSync:stat,lstatSync:stat,realpathSync:real,existsSync:p=>{try{return there(p);}catch{return false;}},
  accessSync:p=>{if(!there(p))throw enoent(p);},
  readdirSync:p=>{if(!there(p))throw enoent(p);return [];},
  // every path is a directory: opening or reading one as a file fails as it would (EISDIR)
  openSync:p=>{throw Object.assign(new Error(`EISDIR (stub), '${p}'`),{code:'EISDIR',path:p});},
  readFileSync:p=>{if(!there(p))throw enoent(p);throw Object.assign(new Error(`EISDIR (stub), '${p}'`),{code:'EISDIR',path:p});},
  readSync:()=>0,closeSync:()=>{},
 };
}
/** Runs f with node:fs replaced by stub; restores it after. The properties of the node:fs object are replaced and
 * syncBuiltinESMExports() carries them to the named exports and the namespace, so every import form (import fs, import
 * {statSync}, import * as fs, require) sees the stub. */
export function withFs(stub,f){
 const saved={};
 for(const k of Object.keys(stub)){saved[k]=fs[k];fs[k]=stub[k];}
 syncBuiltinESMExports();
 try{return f();}finally{for(const k of Object.keys(saved))fs[k]=saved[k];syncBuiltinESMExports();}
}

// --- decisions ---
// The stub reaches node:fs (withFs) only where a function of it is looked up at the time of a call. stubReaches is an
// allowlist on the AST, fail-closed: a binding of node:fs (import default, namespace or named, or const x=require('fs'))
// may only be called (fs.statSync(p), statSync(p)); every other use of it (destructuring, a read that is not a call,
// .promises, passing it on), fs/promises or another subpath, a require or import() of fs in any other form, an import()
// or require whose name is not a literal, and a source that does not parse are refused, so the replay stays
// deterministic.
const FS_NAME=/^(?:node:)?fs$/,FS_ANY=/^(?:node:)?fs(?:\/|$)/;
const isRequire=n=>n?.type==='CallExpression'&&n.callee.type==='Identifier'&&n.callee.name==='require';
const literalArg=n=>n.arguments.length===1&&n.arguments[0].type==='StringLiteral'?n.arguments[0].value:null;
export function stubReaches(src){
 let ast;
 try{ast=parse(src,{sourceType:'module',allowReturnOutsideFunction:true,allowAwaitOutsideFunction:true});}catch{return false;}
 const objects=new Set(),functions=new Set(),declared=new Set();
 let ok=true;
 const visit=(n,f,parent=null,key=null)=>{
  if(!n||typeof n.type!=='string')return;
  f(n,parent,key);
  for(const k of Object.keys(n)){
   if(k==='loc'||k==='start'||k==='end'||k==='leadingComments'||k==='trailingComments'||k==='innerComments'||k==='extra')continue;
   const c=n[k];
   if(Array.isArray(c))for(const x of c)visit(x,f,n,k);else if(c&&typeof c==='object')visit(c,f,n,k);
  }
 };
 // 1: the bindings of node:fs, and the forms that are refused wherever they are
 visit(ast.program,(n,parent)=>{
  if((n.type==='ImportDeclaration'||n.type==='ExportNamedDeclaration'||n.type==='ExportAllDeclaration')&&n.source&&FS_ANY.test(n.source.value)){
   if(n.type!=='ImportDeclaration'||!FS_NAME.test(n.source.value)){ok=false;return;}
   for(const sp of n.specifiers){
    if(sp.type==='ImportSpecifier'){const name=sp.imported.type==='Identifier'?sp.imported.name:sp.imported.value;if(name==='promises'||name==='default'){ok=false;return;}functions.add(sp.local.name);}
    else objects.add(sp.local.name);
    declared.add(sp.local);
   }
  }
  if(n.type==='ImportExpression'||n.type==='CallExpression'&&n.callee.type==='Import'){const a=n.source??n.arguments?.[0];if(a?.type!=='StringLiteral'||FS_ANY.test(a.value))ok=false;}
  if(isRequire(n)){
   const name=literalArg(n);
   if(name===null)ok=false;
   else if(FS_ANY.test(name)){
    if(FS_NAME.test(name)&&parent?.type==='VariableDeclarator'&&parent.init===n&&parent.id.type==='Identifier'){objects.add(parent.id.name);declared.add(parent.id);}
    else ok=false;
   }
  }
 });
 if(!ok)return false;
 // 2: every reference to a binding is a call (or a call of one of its functions)
 visit(ast.program,(n,parent,key)=>{
  if(n.type!=='Identifier'||declared.has(n)||!(objects.has(n.name)||functions.has(n.name)))return;
  // a name that is not a reference: a property, a key, a label, or the name an import gives
  if(parent&&(parent.type==='MemberExpression'||parent.type==='OptionalMemberExpression')&&key==='property'&&!parent.computed)return;
  if(parent&&(parent.type==='ObjectProperty'||parent.type==='ObjectMethod'||parent.type==='ClassMethod'||parent.type==='ClassProperty')&&key==='key'&&!parent.computed&&!(parent.shorthand&&parent.type==='ObjectProperty'))return;
  if(parent&&(parent.type==='ImportSpecifier'||parent.type==='ExportSpecifier')&&key!=='local')return;
  if(parent&&(parent.type==='LabeledStatement'||parent.type==='BreakStatement'||parent.type==='ContinueStatement'))return;
  const callee=parent&&(parent.type==='CallExpression'||parent.type==='OptionalCallExpression')&&key==='callee';
  if(functions.has(n.name)){if(!callee)ok=false;return;}
  // fs.<name> is checked as a member: it must be a call
  if(parent&&(parent.type==='MemberExpression'||parent.type==='OptionalMemberExpression')&&key==='object')return;
  ok=false;
 });
 visit(ast.program,(n,parent,key)=>{
  if(!(n.type==='MemberExpression'||n.type==='OptionalMemberExpression')||n.object.type!=='Identifier'||!objects.has(n.object.name))return;
  const callee=parent&&(parent.type==='CallExpression'||parent.type==='OptionalCallExpression')&&key==='callee';
  if(n.computed||n.property.type!=='Identifier'||n.property.name==='promises'||!callee)ok=false;
 });
 return ok;
}
/** The local modules that file loads, itself included (static and dynamic imports of a relative path), transitively. */
export function localImports(file){
 const seen=new Set(),todo=[path.resolve(file)];
 while(todo.length){
  const f=todo.pop();
  if(seen.has(f))continue;
  seen.add(f);
  for(const m of fs.readFileSync(f,'utf8').matchAll(/(?:\bfrom[ \t]*|\bimport[ \t]*\([ \t]*|^[ \t]*import[ \t]*)['"](\.{1,2}\/[^'"]+)['"]/gm))todo.push(path.resolve(path.dirname(f),m[1]));
 }
 return [...seen].sort();
}
export async function loadGuard(root,{realFs=false}={}){
 const entry=path.join(path.resolve(root),'src','external-change-guard.mjs');
 if(!realFs)for(const f of localImports(entry))
  if(!stubReaches(fs.readFileSync(f,'utf8')))throw new Error(`${root}: ${path.relative(path.resolve(root),f)} loads a module of the file system other than node:fs; the stub would not reach it (use --real-fs)`);
 const mod=await import(pathToFileURL(entry).href);
 if(typeof mod.externalChangeDecision!=='function')throw new Error(`${root}: no externalChangeDecision`);
 FRAGMENTS.set(mod,reasonFragments(localImports(entry)));
 return mod;
}
/** The decision of a guard module on a row: {decision: pass|ask|deny|error, reason, trace}; on an exception reason is
 * null and error is the class name of the exception (its message is dropped). */
export function decide(mod,row,{realFs=false}={}){
 const input={tool_name:row.tool??'Bash',tool_input:{command:row.command},cwd:row.cwd??undefined};
 const run=()=>{
  try{
   const d=mod.externalChangeDecision(input,{env:{...ENV}});
   // a head may say why a row passes (which write reaches which slot, or why none does)
   const trace=typeof mod.replayTrace==='function'?mod.replayTrace(input,{env:{...ENV}}):null;
   return {decision:d?.decision??'pass',reason:d?.reason??null,trace};
  // the message of an exception may hold a path of the command: only its class is kept
  }catch(e){const n=e?.constructor?.name;return {decision:'error',reason:null,error:typeof n==='string'&&/^[A-Za-z_$][\w$]{0,40}$/.test(n)?n:'Error',trace:null};}
 };
 return realFs?run():withFs(stubFs(row.cwd),run);
}
// --- reasons: only the guard's own text is kept (allowlist, fail-closed) ---
/** The fixed text of a source root's guard: the parts of its string and template literals (a ${…} slot is not a part)
 * that hold a non-ASCII character and are at least 4 characters long, longest first. A reason is a template of these
 * with slots that may hold the command's words (a path, a name). */
export function reasonFragments(files){
 const out=new Set();
 const walk=n=>{
  if(!n||typeof n.type!=='string')return;
  const v=n.type==='StringLiteral'?n.value:n.type==='TemplateElement'?n.value.cooked:null;
  if(typeof v==='string'&&v.length>=4&&/[^\x00-\x7F]/.test(v))out.add(v);
  for(const k of Object.keys(n)){
   if(k==='loc'||k==='start'||k==='end'||k==='leadingComments'||k==='trailingComments'||k==='innerComments'||k==='extra')continue;
   const c=n[k];
   if(Array.isArray(c))for(const x of c)walk(x);else if(c&&typeof c==='object')walk(c);
  }
 };
 for(const f of files)walk(parse(fs.readFileSync(f,'utf8'),{sourceType:'module',errorRecovery:true}).program);
 return [...out].sort((a,b)=>b.length-a.length||(a<b?-1:1));
}
/** The kind of a reason: its text where only the spans of fragments stay and every other run (a slot: a path, a name, a
 * value, any ASCII outside a fragment) is …; then its first parenthesised part, at most 160 characters. */
export function reasonKey(reason,fragments=[]){
 if(!reason)return null;
 const keep=new Uint8Array(reason.length);
 for(const f of fragments)for(let i=reason.indexOf(f);i>=0;i=reason.indexOf(f,i+1))keep.fill(1,i,i+f.length);
 let t='';
 for(let i=0;i<reason.length;i++)if(keep[i])t+=reason[i];else if(!t.endsWith('…'))t+='…';
 const m=/読み切れなかった箇所：([^。]*?)(?:。|$)/.exec(t)??/^ASCの外部変更の確認：(.*?)(?: は、|。|$)/.exec(t);
 let k=m?m[1]:t;
 if(k.length>160)k=k.slice(0,160)+'…';
 return k;
}
const FRAGMENTS=new WeakMap();
// --- redaction: scripts/guard-redact.mjs (allowlist, fail-closed) ---
export {redact};

/** Compares the decisions of base and head on rows. opts: realFs, and fragments {base,head} for a module that
 * loadGuard did not load (a test's fake guard). */
export function compare(base,head,rows,opts={}){
 const totals={base:Object.fromEntries(DECISIONS.map(d=>[d,0])),head:Object.fromEntries(DECISIONS.map(d=>[d,0]))};
 const weighted={base:{...totals.base},head:{...totals.head}};
 const transitions={},reasons=new Map(),stops={base:new Map(),head:new Map()},newlyPassing=[],regressions=[];
 for(const r of rows){
  const a=decide(base,r,opts),b=decide(head,r,opts);
  totals.base[a.decision]++;totals.head[b.decision]++;weighted.base[a.decision]+=r.count;weighted.head[b.decision]+=r.count;
  const t=`${a.decision}->${b.decision}`;transitions[t]=(transitions[t]??0)+1;
  const ka=a.decision==='error'?`error ${a.error}`:reasonKey(a.reason,opts.fragments?.base??FRAGMENTS.get(base)),kb=b.decision==='error'?`error ${b.error}`:reasonKey(b.reason,opts.fragments?.head??FRAGMENTS.get(head));
  for(const [side,k,x] of [['base',ka,a],['head',kb,b]])if(x.decision!=='pass'){const m=stops[side],kk=`${x.decision} ${k}`;m.set(kk,(m.get(kk)??0)+1);}
  if(ka!==kb){const k=JSON.stringify([ka,kb]);reasons.set(k,(reasons.get(k)??0)+1);}
  const row={command:redact(r.command),cwd:r.cwd?redact(r.cwd):null,count:r.count,base:a.decision,baseReason:ka,head:b.decision,headReason:kb,
   // a trace may hold the command's words: through the same allowlist as the command
   writer:b.trace?.writer==null?null:redact(b.trace.writer),consumer:b.trace?.consumer==null?null:redact(b.trace.consumer),why:b.trace?.why==null?null:redact(b.trace.why)};
  if(a.decision!=='pass'&&b.decision==='pass')newlyPassing.push(row);
  // the hook asks when the guard throws (FAILED_CHECK in src/edit-context.mjs): an error stops as an ask does
  if(a.decision==='pass'&&b.decision!=='pass'||a.decision!=='deny'&&b.decision==='deny')regressions.push(row);
 }
 const byText=(x,y)=>x.command<y.command?-1:x.command>y.command?1:0;
 return {
  rows:rows.length,weightedRows:rows.reduce((n,r)=>n+r.count,0),totals,weighted,
  transitions:Object.fromEntries(Object.entries(transitions).sort()),
  reasonChanges:[...reasons].map(([k,count])=>{const [from,to]=JSON.parse(k);return {from,to,count};}).sort((x,y)=>y.count-x.count||String(x.from).localeCompare(String(y.from))),
  stops:Object.fromEntries(Object.entries(stops).map(([s,m])=>[s,[...m].sort((x,y)=>y[1]-x[1]||(x[0]<y[0]?-1:1)).map(([reason,count])=>({reason,count}))])),
  regressions:regressions.sort(byText),newlyPassing:newlyPassing.sort(byText),
  traced:typeof head.replayTrace==='function',
 };
}

// --- metrics: the tables and branches of a source file (#2550: their number is reported before and after a change) ---
/** Tables: top-level constants that hold a regular expression, a Set, a Map, an array or an object literal. Branches: if,
 * ?:, case (not default), and the logical operators &&, || and ??. */
export function metrics(file){
 const src=fs.readFileSync(file,'utf8');
 const ast=parse(src,{sourceType:'module',errorRecovery:true});
 const tables={regex:0,set:0,map:0,array:0,object:0},branches={if:0,ternary:0,case:0,logical:0};
 for(const s of ast.program.body){
  const d=s.type==='ExportNamedDeclaration'?s.declaration:s;
  if(d?.type!=='VariableDeclaration')continue;
  for(const v of d.declarations){
   const i=v.init;
   if(!i)continue;
   if(i.type==='RegExpLiteral')tables.regex++;
   else if(i.type==='NewExpression'&&i.callee.type==='Identifier'&&(i.callee.name==='Set'||i.callee.name==='Map'))tables[i.callee.name==='Set'?'set':'map']++;
   else if(i.type==='ArrayExpression')tables.array++;
   else if(i.type==='ObjectExpression')tables.object++;
  }
 }
 const walk=n=>{
  if(!n||typeof n.type!=='string')return;
  if(n.type==='IfStatement')branches.if++;
  else if(n.type==='ConditionalExpression')branches.ternary++;
  else if(n.type==='SwitchCase'&&n.test)branches.case++;
  else if(n.type==='LogicalExpression')branches.logical++;
  for(const k of Object.keys(n)){
   if(k==='loc'||k==='start'||k==='end'||k==='leadingComments'||k==='trailingComments'||k==='innerComments'||k==='extra')continue;
   const c=n[k];
   if(Array.isArray(c))for(const x of c)walk(x);else if(c&&typeof c==='object')walk(c);
  }
 };
 walk(ast.program);
 const sum=o=>Object.values(o).reduce((a,b)=>a+b,0);
 return {file:path.basename(file),lines:src.split('\n').length,tables:{...tables,total:sum(tables)},branches:{...branches,total:sum(branches)}};
}

function args(argv){
 const o={corpus:[],synthetic:false,realFs:false,list:200};
 for(let i=0;i<argv.length;i++){
  const a=argv[i],v=()=>{if(i+1>=argv.length)throw new Error(`${a} needs a value`);return argv[++i];};
  if(a==='--base')o.base=v();else if(a==='--head')o.head=v();else if(a==='--corpus')o.corpus.push(v());
  else if(a==='--synthetic')o.synthetic=true;else if(a==='--real-fs')o.realFs=true;else if(a==='--out')o.out=v();
  else if(a==='--list'){const n=v();if(!/^\d+$/.test(n))throw new Error(`--list needs a non-negative integer, not ${n}`);o.list=Number(n);}else if(a==='--metrics')o.metrics=v();
  else throw new Error(`unknown argument ${a}`);
 }
 return o;
}
async function main(argv){
 let o;
 try{o=args(argv);}catch(e){process.stderr.write(`guard-replay: ${e.message}\n`);return 2;}
 if(o.metrics){process.stdout.write(JSON.stringify(metrics(o.metrics))+'\n');return 0;}
 if(!o.base||!o.head||(!o.corpus.length&&!o.synthetic)){process.stderr.write('guard-replay: --base, --head and --corpus or --synthetic are needed\n');return 2;}
 let rows,base,head,skipped=0;
 try{
  rows=o.synthetic?matrixRows().map(r=>({command:r.command,cwd:'/r/repo',count:1,tool:'Bash'})):[];
  for(const f of o.corpus){const c=readCorpus(f);rows.push(...c);skipped+=c.skipped;}
  rows=mergeRows(rows);
  [base,head]=await Promise.all([loadGuard(o.base,{realFs:o.realFs}),loadGuard(o.head,{realFs:o.realFs})]);
 }catch(e){process.stderr.write(`guard-replay: ${e.message}\n`);return 2;}
 const r=compare(base,head,rows,{realFs:o.realFs});
 const report={schema:'asc-guard-replay/v1',fs:o.realFs?'real':'stub',env:ENV,skipped,corpus:o.corpus.map(f=>path.basename(f)).concat(o.synthetic?['synthetic']:[]),...r,
  newlyPassing:r.newlyPassing.slice(0,o.list),newlyPassingListed:Math.min(o.list,r.newlyPassing.length),newlyPassingCount:r.newlyPassing.length,regressionCount:r.regressions.length};
 const text=JSON.stringify(report,null,1)+'\n';
 if(o.out)fs.writeFileSync(o.out,text);
 process.stdout.write(JSON.stringify({rows:report.rows,skipped,weightedRows:report.weightedRows,totals:report.totals,transitions:report.transitions,regressions:report.regressionCount,newlyPassing:report.newlyPassingCount})+'\n');
 return report.regressionCount?1:0;
}
if(import.meta.url===pathToFileURL(process.argv[1]??'').href)process.exitCode=await main(process.argv.slice(2));
