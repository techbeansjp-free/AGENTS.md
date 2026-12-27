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
// The stub reaches every form that loads node:fs (withFs), not another module of the file system (fs/promises; the
// guard reads synchronously): a module that names one is refused, so the replay stays deterministic. Any specifier
// that starts with fs/ or node:fs/ is such a module.
export function stubReaches(src){
 return !/['"](?:node:)?fs\/[^'"]*['"]/.test(src);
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
 return mod;
}
/** The decision of a guard module on a row: {decision: pass|ask|deny|error, reason, trace}. */
export function decide(mod,row,{realFs=false}={}){
 const input={tool_name:row.tool??'Bash',tool_input:{command:row.command},cwd:row.cwd??undefined};
 const run=()=>{
  try{
   const d=mod.externalChangeDecision(input,{env:{...ENV}});
   // a head may say why a row passes (which write reaches which slot, or why none does)
   const trace=typeof mod.replayTrace==='function'?mod.replayTrace(input,{env:{...ENV}}):null;
   return {decision:d?.decision??'pass',reason:d?.reason??null,trace};
  }catch(e){return {decision:'error',reason:String(e?.message??e),trace:null};}
 };
 return realFs?run():withFs(stubFs(row.cwd),run);
}
/** The kind of a reason without the variable parts (names, values, guidance): the first parenthesised part. */
export function reasonKey(reason){
 if(!reason)return null;
 const m=/読み切れなかった箇所：([^。]*?)(?:。|$)/.exec(reason)??/^ASCの外部変更の確認：(.*?)(?: は、|。|$)/.exec(reason);
 let k=(m?m[1]:reason).replace(/：[^）]*）/g,'）').replace(/`[^`]*`/g,'`…`');
 if(k.length>160)k=k.slice(0,160)+'…';
 return k;
}

// --- redaction: the identifiers of a real command are not written to a report ---
/** The command with everything but its shape hidden (hide by default): the shell operators and redirections, the name
 * of each command (its first word, a lowercase name of up to 24 characters), the names of flags (-x, --name; the value
 * after = is hidden) and of variables assigned (NAME=; the value is hidden) are kept; every other word becomes a
 * placeholder of its kind: <url>, <path> (with the extension of its last part), <n> (digits), <text> (quoted), <arg>;
 * the body of a here-document is <here-document>. One pass over the text (linear). */
export function redact(s,max=240){
 const out=[],src=String(s);
 let i=0,head=true;
 const pending=[];
 const OPS=['&&','||',';;','|&','|','&',';','(',')','\n'];
 const REDIR=/^(?:\d*(?:>>|>&|<&|>\||<<<|<<|>|<)|&>>|&>)/;
 while(i<src.length){
  if(src[i]===' '||src[i]==='\t'){i++;continue;}
  const op=OPS.find(o=>src.startsWith(o,i));
  if(op==='\n'&&pending.length){
   // the bodies of the here-documents started on this line, each up to its delimiter line
   i++;
   for(const d of pending.splice(0)){
    let e=i;
    for(;;){const n=src.indexOf('\n',e),line=src.slice(e,n<0?src.length:n);if(line.replace(/^\t+/,'')===d||n<0){e=n<0?src.length:n+1;break;}e=n+1;}
    out.push('<here-document>');i=e;
   }
   out.push(';');head=true;continue;
  }
  if(op){out.push(op==='\n'?';':op);i+=op.length;head=true;continue;}
  const r=REDIR.exec(src.slice(i,i+8));
  if(r){
   out.push(r[0]);i+=r[0].length;
   if(/(?:^|[^<])<<$/.test(r[0])){
    while(src[i]===' '||src[i]==='-')i++;
    const m=/^(['"]?)([A-Za-z0-9_.-]+)\1/.exec(src.slice(i,i+80));
    if(m){pending.push(m[2]);out.push('<delimiter>');i+=m[0].length;}
   }
   continue;
  }
  // a word: up to a blank or an operator, quotes and $( ) kept inside it
  let j=i,quoted=false,depth=0;
  while(j<src.length){
   const c=src[j];
   if(c==="'"||c==='"'){const k=src.indexOf(c,j+1);quoted=true;j=k<0?src.length:k+1;continue;}
   if(c==='\\'){j+=2;continue;}
   if(src.startsWith('$(',j)){depth++;j+=2;continue;}
   if(c===')'&&depth>0){depth--;j++;continue;}
   if(depth===0&&(c===' '||c==='\t'||c==='\n'||c===';'||c==='|'||c==='&'||c==='('||c===')'||c==='<'||c==='>'))break;
   j++;
  }
  const w=src.slice(i,j);i=j;
  const assign=/^([A-Za-z_][A-Za-z0-9_]*)=/.exec(w);
  if(head&&assign){out.push(`${assign[1]}=<value>`);continue;}
  if(head){out.push(/^[a-z][a-z0-9.+-]{0,23}$/.test(w)?w:kind(w,quoted));head=false;continue;}
  const flag=/^(--?[A-Za-z][A-Za-z0-9-]*)(=.*)?$/.exec(w);
  if(flag&&!quoted){out.push(flag[2]===undefined?flag[1]:`${flag[1]}=<value>`);continue;}
  out.push(kind(w,quoted));
 }
 let t=out.join(' ');
 if(t.length>max)t=t.slice(0,max)+'…';
 return t;
}
function kind(w,quoted){
 if(quoted)return '<text>';
 if(/^[a-z][\w+.-]*:\/\//i.test(w))return '<url>';
 if(w.includes('/')){const e=/\.([A-Za-z0-9]{1,6})$/.exec(w);return '<path>'+(e?'.'+e[1]:'');}
 if(/^\d+$/.test(w))return '<n>';
 return '<arg>';
}

/** Compares the decisions of base and head on rows. */
export function compare(base,head,rows,opts={}){
 const totals={base:Object.fromEntries(DECISIONS.map(d=>[d,0])),head:Object.fromEntries(DECISIONS.map(d=>[d,0]))};
 const weighted={base:{...totals.base},head:{...totals.head}};
 const transitions={},reasons=new Map(),stops={base:new Map(),head:new Map()},newlyPassing=[],regressions=[];
 for(const r of rows){
  const a=decide(base,r,opts),b=decide(head,r,opts);
  totals.base[a.decision]++;totals.head[b.decision]++;weighted.base[a.decision]+=r.count;weighted.head[b.decision]+=r.count;
  const t=`${a.decision}->${b.decision}`;transitions[t]=(transitions[t]??0)+1;
  const ka=reasonKey(a.reason),kb=reasonKey(b.reason);
  for(const [side,k,x] of [['base',ka,a],['head',kb,b]])if(x.decision!=='pass'){const m=stops[side],kk=`${x.decision} ${k}`;m.set(kk,(m.get(kk)??0)+1);}
  if(ka!==kb){const k=JSON.stringify([ka,kb]);reasons.set(k,(reasons.get(k)??0)+1);}
  const row={command:redact(r.command),cwd:r.cwd?redact(r.cwd):null,count:r.count,base:a.decision,baseReason:ka,head:b.decision,headReason:kb,
   writer:b.trace?.writer??null,consumer:b.trace?.consumer??null,why:b.trace?.why??null};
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
