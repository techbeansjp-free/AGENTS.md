#!/usr/bin/env node
// Moves a node:test file to a .feature and a step file 1:1 (one scenario per test, body moved verbatim).
//   node scripts/bdd-codemod.mjs convert <test/test_x.mjs> [--layer unit|integration|e2e] [--prefix AREA] [--keep]
//   node scripts/bdd-codemod.mjs analyze [test/test_*.mjs ...]   (JSON per file: layer, tests, manual reasons)
// convert writes test/steps/<layer>/<stem>.steps.mjs and test/features/<layer>/<stem>.feature, then deletes the
// node:test file and its line in test/bdd-migration/<group>.json unless --keep. A file with a manual reason is not converted (exit 2): fix it by hand first.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {parse} from '@babel/parser';
import {SCN} from './bdd-check.mjs';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const LAYER_TAG={unit:'UNIT',integration:'INT',e2e:'E2E'};
const ALLOWED_NODE_TEST=new Set(['test','mock']);

/** The area code of a file: its stem without `test_`, upper case, `_`→`-` (test_merge_check.mjs → MERGE-CHECK). */
export const areaOf=file=>path.basename(file,'.mjs').replace(/^test_/,'').toUpperCase().replace(/[^A-Z0-9]+/g,'-');

const leftmost=n=>n.type==='BinaryExpression'?leftmost(n.left):n;
function walk(node,visit,parents=[]){
 if(!node||typeof node.type!=='string')return;
 visit(node,parents);
 for(const key of Object.keys(node)){
  if(key==='loc'||key==='start'||key==='end'||key==='extra'||key==='leadingComments'||key==='trailingComments')continue;
  const v=node[key];
  if(Array.isArray(v))for(const c of v)walk(c,visit,[...parents,node]);else if(v&&typeof v.type==='string')walk(v,visit,[...parents,node]);
 }
}

// The layer of a node:test file by what it runs, as data: the first rule that matches decides, else unit.
//   reach 'file'    — the file's own text: some text must match every pattern of `all`.
//   reach 'helpers' — the file's own text, or the part of a test/helpers/* module the file uses: the declarations
//                     behind the names it imports, what those use (in the same module or through further helper
//                     imports), and the module's top-level statements, which run on import. setup() of
//                     review-run-fixtures.mjs creates git repositories and temp dirs, so its users are integration,
//                     though the test file itself names neither; a constant imported from a module that also spawns
//                     elsewhere (WAIT_BOUND_MS of load-bounds.mjs) is not.
// e2e stays on the file's own text: a helper that only exports the CLI path (and spawns git) does not run the CLI for
// its users. `RegExp.prototype.exec(` is not a spawn: a call of exec counts only when nothing (no `.`) precedes it.
const ASC_CLI=/bin\/asc-v05\.mjs|\bASC_BIN\b|['"`]bin['"`]\s*,\s*['"`]asc-v05/;
const SPAWN=/\b(?:spawn|execFile)\w*\(|(?<![.\w$])exec(?:Sync)?\(/;
const RESOURCE=/node:child_process|mkdtemp|tempDir|temp-dir|worktree-fixture|direct-git/;
export const LAYER_RULES=Object.freeze([
 {layer:'e2e',reach:'file',all:[ASC_CLI,SPAWN]},
 {layer:'integration',reach:'helpers',any:[RESOURCE,SPAWN]},
]);
/** How many helper imports deep the names are followed. Deeper than this is not guessed: layerOf throws, pass --layer. */
export const HELPER_DEPTH=6;
const HELPERS=path.join(ROOT,'test','helpers');

/** A module's top level: declarations by name, imports and exports by name, `export *` sources, and the statements
 *  that run on import. Ranges are [start, end] of the source. */
function moduleTop(src){
 const ast=parse(src,{sourceType:'module',allowAwaitOutsideFunction:true,plugins:['importAttributes']});
 const decls=new Map(),imports=new Map(),exports=new Map(),stars=[],effects=[],bare=[];
 const names=(p,out=[])=>{if(!p)return out;if(p.type==='Identifier')out.push(p.name);else if(p.type==='ObjectPattern')p.properties.forEach(q=>names(q.value??q.argument,out));else if(p.type==='ArrayPattern')p.elements.forEach(e=>names(e,out));else if(p.type==='AssignmentPattern')names(p.left,out);else if(p.type==='RestElement')names(p.argument,out);return out;};
 const declare=d=>{
  if(d.type==='VariableDeclaration'){for(const x of d.declarations)for(const n of names(x.id))decls.set(n,x);return d.declarations.flatMap(x=>names(x.id));}
  if(d.id){decls.set(d.id.name,d);return [d.id.name];}
  return [];
 };
 for(const node of ast.program.body){
  if(node.type==='ImportDeclaration'){
   if(!node.specifiers.length)bare.push(node.source.value);
   for(const s of node.specifiers)imports.set(s.local.name,{spec:node.source.value,name:s.type==='ImportSpecifier'?(s.imported.name??s.imported.value):s.type==='ImportDefaultSpecifier'?'default':'*'});
  }else if(node.type==='ExportAllDeclaration'){
   if(node.exported)exports.set(node.exported.name,{spec:node.source.value,name:'*'});else stars.push(node.source.value);
  }else if(node.type==='ExportNamedDeclaration'){
   if(node.declaration)for(const n of declare(node.declaration))exports.set(n,n);
   for(const s of node.specifiers){
    const exported=s.exported.name??s.exported.value;
    exports.set(exported,node.source?{spec:node.source.value,name:s.type==='ExportNamespaceSpecifier'?'*':(s.local.name??s.local.value)}:s.local.name);
   }
  }else if(node.type==='ExportDefaultDeclaration'){
   decls.set('default',node.declaration);exports.set('default','default');
  }else if(['FunctionDeclaration','ClassDeclaration','VariableDeclaration'].includes(node.type))declare(node);
  else effects.push(node);
 }
 return {src,decls,imports,exports,stars,effects,bare};
}
const identifiers=node=>{const out=new Set();walk(node,n=>{if(n.type==='Identifier')out.add(n.name);});return out;};

/** The texts a rule of reach 'helpers' looks at: the file's own, then the used parts of the test/helpers/* modules. */
function helperTexts(src,file,read,helpersDir){
 const texts=[src];if(!file)return texts;
 const modules=new Map(),done=new Set();
 const queue=[];
 // A module runs its top-level statements and bare imports once, whichever name brought it in.
 const load=(target,depth)=>{
  if(!modules.has(target)){
   const body=read(target);
   if(body==null)throw new Error(`${file}: cannot read the test helper ${path.relative(ROOT,target)}: pass --layer`);
   const top=moduleTop(body);modules.set(target,top);
   for(const e of top.effects){texts.push(body.slice(e.start,e.end));for(const id of identifiers(e))queue.push({target,local:id,depth});}
   for(const spec of top.bare)follow(target,spec,'',depth+1);
  }
  return modules.get(target);
 };
 const follow=(from,spec,name,depth)=>{
  const target=path.resolve(path.dirname(from),spec);
  if(!spec.startsWith('.')||path.relative(helpersDir,target).startsWith('..'))return;
  if(depth>HELPER_DEPTH)throw new Error(`${file}: test/helpers imports deeper than ${HELPER_DEPTH} (${path.relative(ROOT,target)}): pass --layer`);
  queue.push({target,name,depth});
 };
 const own=moduleTop(src),from=path.resolve(ROOT,file);
 for(const {spec,name} of own.imports.values())follow(from,spec,name,1);
 for(const spec of own.bare)follow(from,spec,'',1);
 for(let item;(item=queue.shift());){
  const depth=item.depth,top=load(item.target,depth);
  // A local name of the module: its declaration and what it uses, or the helper it is imported from.
  if(item.local!==undefined){
   const key=`${item.target}\0local\0${item.local}`;if(done.has(key))continue;done.add(key);
   const d=top.decls.get(item.local);
   if(d){texts.push(top.src.slice(d.start,d.end));for(const id of identifiers(d))if(id!==item.local)queue.push({target:item.target,local:id,depth});}
   const i=top.imports.get(item.local);if(i)follow(item.target,i.spec,i.name,depth+1);
   continue;
  }
  const key=`${item.target}\0${item.name}`;if(done.has(key))continue;done.add(key);
  if(item.name==='')continue;
  if(item.name==='*'){for(const n of top.decls.keys())queue.push({target:item.target,local:n,depth});for(const s of top.stars)follow(item.target,s,'*',depth+1);for(const e of top.exports.values())if(typeof e!=='string')follow(item.target,e.spec,e.name,depth+1);continue;}
  const e=top.exports.get(item.name);
  if(typeof e==='string')queue.push({target:item.target,local:e,depth});
  else if(e)follow(item.target,e.spec,e.name,depth+1);
  else for(const s of top.stars)follow(item.target,s,item.name,depth+1);
 }
 return texts;
}
const readOrNull=f=>{try{return fs.readFileSync(f,'utf8');}catch{return null;}};
/** The layer of a file by what it runs (LAYER_RULES). `file` (relative to the repository) locates its helper imports. */
export function layerOf(src,{file,read=readOrNull,helpersDir=HELPERS}={}){
 let reached;
 for(const rule of LAYER_RULES){
  const texts=rule.reach==='file'?[src]:(reached??=helperTexts(src,file,read,helpersDir));
  const hit=t=>rule.all?rule.all.every(re=>re.test(t)):rule.any.some(re=>re.test(t));
  if(texts.some(hit))return rule.layer;
 }
 return 'unit';
}

/** Plan the edits of one file. Returns {edits, tests, manual:[reasons], layer}; a given layer (--layer) is not guessed. */
export function plan(file,src,{newDir,layer}){
 const ast=parse(src,{sourceType:'module',allowAwaitOutsideFunction:true,errorRecovery:false,plugins:['importAttributes']});
 const manual=[];const warnings=[];const edits=[];const hooks=new Set();let testLocal=null;let tests=0;let mockLocal=null;
 const fromDir=path.dirname(path.resolve(ROOT,file));
 const rel=spec=>{
  if(!spec.startsWith('.'))return spec;
  let r=path.relative(newDir,path.resolve(fromDir,spec)).split(path.sep).join('/');
  if(!r.startsWith('.'))r=`./${r}`;return r;
 };
 const support=path.relative(newDir,path.join(ROOT,'test/support/node-test.mjs')).split(path.sep).join('/');
 const origin=path.relative(newDir,path.resolve(ROOT,file)).split(path.sep).join('/');
 // The adapter's names, aliased when the file already declares the same name at the top level.
 const declaredNames=new Set();
 const addPattern=p=>{if(!p)return;if(p.type==='Identifier')declaredNames.add(p.name);else if(p.type==='ObjectPattern')p.properties.forEach(q=>addPattern(q.value??q.argument));else if(p.type==='ArrayPattern')p.elements.forEach(addPattern);else if(p.type==='AssignmentPattern')addPattern(p.left);else if(p.type==='RestElement')addPattern(p.argument);};
 for(const node of ast.program.body){
  const d=node.type==='ExportNamedDeclaration'?node.declaration:node;
  if(d?.type==='VariableDeclaration')d.declarations.forEach(x=>addPattern(x.id));
  if((d?.type==='FunctionDeclaration'||d?.type==='ClassDeclaration')&&d.id)declaredNames.add(d.id.name);
  if(node.type==='ImportDeclaration'&&node.source.value!=='node:test')node.specifiers.forEach(x=>declaredNames.add(x.local.name));
 }
 const local=name=>declaredNames.has(name)?`bdd${name[0].toUpperCase()}${name.slice(1)}`:name;
 const spec=name=>local(name)===name?name:`${name} as ${local(name)}`;
 for(const node of ast.program.body){
  if(node.type==='ImportDeclaration'&&node.source.value==='node:test'){
   for(const s of node.specifiers){
    const imported=s.type==='ImportDefaultSpecifier'?'test':s.type==='ImportNamespaceSpecifier'?'*':s.imported.name;
    if(!ALLOWED_NODE_TEST.has(imported))manual.push(`imports ${imported} from node:test`);
    if(imported==='test')testLocal=s.local.name;
    if(imported==='mock')mockLocal=s.local.name;
   }
   const lines=[`import {${spec('Then')},${spec('nodeTest')}__HOOKS__} from '${support}';`];
   if(mockLocal)lines.push(`import {mock${mockLocal==='mock'?'':` as ${mockLocal}`}} from 'node:test';`);
   edits.push({start:node.start,end:node.end,text:lines.join('')});
  }else if((node.type==='ImportDeclaration'||node.type==='ExportAllDeclaration'||node.type==='ExportNamedDeclaration')&&node.source&&node.source.value.startsWith('.')){
   edits.push({start:node.source.start,end:node.source.end,text:JSON.stringify(rel(node.source.value)).replace(/^"|"$/g,"'")});
  }
 }
 if(!testLocal)manual.push('no test import from node:test');
 const usesMeta=new Set();
 walk(ast.program,(node,parents)=>{
  if(node.type==='MetaProperty'&&node.meta.name==='import'){
   const parent=parents.at(-1);
   if(parent?.type==='MemberExpression'&&parent.object===node&&!parent.computed){
    const map={url:'__origUrl',filename:'__origFilename',dirname:'__origDirname'};
    const name=parent.property.name;
    if(map[name]){edits.push({start:parent.start,end:parent.end,text:map[name]});usesMeta.add(map[name]);}
    else if(name==='resolve'){edits.push({start:parent.start,end:parent.end,text:'((s)=>new URL(s,__origUrl).href)'});usesMeta.add('__origUrl');}
    else manual.push(`import.meta.${name}`);
   }else manual.push('bare import.meta');
  }
  if(node.type==='ImportExpression'||(node.type==='CallExpression'&&node.callee.type==='Import')){
   const arg=node.source??node.arguments?.[0];
   if(arg?.type==='StringLiteral'){if(arg.value.startsWith('.'))edits.push({start:arg.start,end:arg.end,text:`'${rel(arg.value)}'`});}
   // A computed absolute URL or path (pathToFileURL, new URL(…, import.meta.url)) resolves the same from the step file;
   // a computed string that starts relative would not.
   else if((arg?.type==='TemplateLiteral'&&arg.quasis[0].value.cooked.startsWith('.'))||(arg?.type==='BinaryExpression'&&leftmost(arg)?.type==='StringLiteral'&&leftmost(arg).value.startsWith('.')))
    manual.push(`dynamic import of a computed relative path (line ${node.loc.start.line})`);
  }
  if(!testLocal)return;
  if(node.type==='MemberExpression'&&!node.computed&&node.object.type==='Identifier'&&node.object.name==='process'&&node.property.name==='argv'){
   const parent=parents.at(-1);
   if(parent?.type==='MemberExpression'&&parent.object===node&&parent.computed&&parent.property.type==='NumericLiteral'&&parent.property.value===1)manual.push(`reads process.argv[1], the test file path (line ${node.loc.start.line})`);
  }
  if(node.type==='MemberExpression'&&node.object.type==='Identifier'&&node.object.name===testLocal&&parents.at(-1)?.type==='CallExpression'&&parents.at(-1).callee===node){
   // A file-level test.before/test.after runs once around all tests of the file: BeforeAll/AfterAll of its feature
   // process (one process per feature) is the same.
   const hook={before:'BeforeAll',after:'AfterAll'}[node.property.name];
   if(hook&&parents.length===3&&parents[1].type==='ExpressionStatement'){edits.push({start:node.start,end:node.end,text:local(hook)});hooks.add(hook);}
   else manual.push(`${testLocal}.${node.property.name ?? '?'} (line ${node.loc.start.line})`);
  }
  if(node.type==='CallExpression'&&node.callee.type==='Identifier'&&node.callee.name===testLocal){
   const a=node.arguments;
   if(a.length<2||a.length>3||a.some(x=>x.type==='SpreadElement')){manual.push(`test call with ${a.length} arguments (line ${node.loc.start.line})`);return;}
   const fn=a.at(-1);const opts=a.length===3?a[1]:null;
   if(opts?.type==='ObjectExpression'&&opts.properties.some(p=>['only','todo'].includes(p.key?.name)))manual.push(`only/todo option (line ${node.loc.start.line})`);
   const optSkip=opts&&(opts.type!=='ObjectExpression'||opts.properties.some(p=>p.type!=='ObjectProperty'||p.key?.name==='skip'));
   const param=(fn.type==='ArrowFunctionExpression'||fn.type==='FunctionExpression')?fn.params[0]:null;
   const body=src.slice(fn.start,fn.end);
   const bodySkip=param?.type==='Identifier'&&new RegExp(`\\b${param.name}\\.(?:skip|todo)\\(`).test(body);
   const mayskip=Boolean(optSkip||bodySkip||(fn.type!=='ArrowFunctionExpression'&&fn.type!=='FunctionExpression'));
   tests++;
   // A test registered under a condition (if, ?:, &&, ||, switch) outside any function may exist on one platform only:
   // the feature is written from this machine's collection, so it is reported for a check on the other platforms.
   const fnAt=parents.findLastIndex(x=>/Function/.test(x.type));
   if(parents.slice(fnAt+1).some(x=>['IfStatement','ConditionalExpression','LogicalExpression','SwitchStatement'].includes(x.type)))warnings.push(`test registered under a condition (line ${node.loc.start.line})`);
   edits.push({start:node.callee.start,end:node.callee.end,text:local('Then')});
   edits.push({start:a[0].start,end:a[0].start,text:`...${local('nodeTest')}(`});
   if(!opts)edits.push({start:fn.start,end:fn.start,text:'undefined,'});
   edits.push({start:fn.end,end:fn.end,text:`,{mayskip:${mayskip}})`});
  }
 });
 const header=[`// Moved 1:1 from ${path.relative(ROOT,file)} by scripts/bdd-codemod.mjs; the feature is test/features/<layer>/${path.basename(file,'.mjs')}.feature.`];
 if(usesMeta.size){
  const decl=[`__origUrl=new URL('${origin}',import.meta.url).href`];
  if(usesMeta.has('__origFilename')||usesMeta.has('__origDirname'))decl.push('__origFilename=__fileURLToPath(__origUrl)');
  if(usesMeta.has('__origDirname'))decl.push('__origDirname=__path.dirname(__origFilename)');
  const imports=[];
  if(decl.length>1)imports.push("import {fileURLToPath as __fileURLToPath} from 'node:url';");
  if(decl.length>2)imports.push("import __path from 'node:path';");
  header.push(`${imports.join('')}const ${decl.join(',')};`);
 }
 for(const e of edits)if(e.text.includes('__HOOKS__'))e.text=e.text.replace('__HOOKS__',[...hooks].sort().map(h=>`,${spec(h)}`).join(''));
 return {edits,tests,manual:[...new Set(manual)],warnings,layer:layer??layerOf(src,{file}),header};
}

export function apply(src,edits){
 const sorted=[...edits].sort((x,y)=>y.start-x.start||y.end-x.end);
 let out=src;let limit=Infinity;
 for(const e of sorted){
  if(e.end>limit)throw new Error(`overlapping edits at ${e.start}`);
  out=out.slice(0,e.start)+e.text+out.slice(e.end);limit=e.start;
 }
 return out;
}

function featureText({file,layer,prefix,steps}){
 const L=LAYER_TAG[layer];
 const lines=[`# Moved 1:1 from ${file} by scripts/bdd-codemod.mjs. Steps: test/steps/${layer}/${path.basename(file,'.mjs')}.steps.mjs`,`@${layer}`,`Feature: ${path.basename(file,'.mjs')}`,''];
 steps.forEach((s,i)=>{
  const id=`SCN-${L}-${prefix}-${String(i+1).padStart(3,'0')}`;
  if(s.mayskip)lines.push('  @conditional-skip');
  lines.push(`  Scenario: ${id} ${s.text}`,`    Then ${s.text}`,'');
 });
 return lines.join('\n');
}

function collect(stepsFile){
 const r=spawnSync(process.execPath,[stepsFile],{cwd:ROOT,env:{...process.env,BDD_COLLECT:'1'},encoding:'utf8',maxBuffer:64*1024*1024});
 if(r.status!==0)throw new Error(`collecting ${stepsFile} failed (${r.status}): ${r.stderr.slice(-2000)}`);
 return JSON.parse(r.stdout.trim().split('\n').at(-1));
}

/** Remove a moved file from the group list (test/bdd-migration/<group>.json) that names it. */
function unlist(file){
 const dir=path.join(ROOT,'test/bdd-migration');const name=path.relative(ROOT,path.resolve(ROOT,file)).split(path.sep).join('/');
 for(const f of fs.existsSync(dir)?fs.readdirSync(dir).filter(f=>f.endsWith('.json')):[]){
  const p=path.join(dir,f);const data=JSON.parse(fs.readFileSync(p,'utf8'));
  if(!data.nodeTestRemaining.includes(name))continue;
  data.nodeTestRemaining=data.nodeTestRemaining.filter(n=>n!==name);
  fs.writeFileSync(p,`${JSON.stringify(data,null,1)}\n`);
 }
}

function convert(file,{layer,prefix,keep,outRoot='test'}){
 const src=fs.readFileSync(path.resolve(ROOT,file),'utf8');
 layer??=layerOf(src,{file});prefix??=areaOf(file);
 const stem=path.basename(file,'.mjs');
 const newDir=path.join(ROOT,outRoot,'steps',layer);
 const p=plan(file,src,{newDir,layer});
 if(p.manual.length)return {file,layer,tests:p.tests,manual:p.manual,warnings:p.warnings,converted:false};
 fs.mkdirSync(newDir,{recursive:true});
 const stepsFile=path.join(newDir,`${stem}.steps.mjs`);
 fs.writeFileSync(stepsFile,`${p.header.join('\n').replace('<layer>',layer)}\n${apply(src,p.edits)}`);
 const steps=collect(stepsFile);
 const featureDir=path.join(ROOT,outRoot,'features',layer);fs.mkdirSync(featureDir,{recursive:true});
 const featureFile=path.join(featureDir,`${stem}.feature`);
 fs.writeFileSync(featureFile,featureText({file,layer,prefix,steps}));
 if(!keep){fs.rmSync(path.resolve(ROOT,file));unlist(file);}
 return {file,layer,prefix,tests:p.tests,scenarios:steps.length,mayskip:steps.filter(s=>s.mayskip).length,warnings:p.warnings,converted:true,steps:path.relative(ROOT,stepsFile),feature:path.relative(ROOT,featureFile)};
}

/** The command line: the flags (with their values) first, so that neither a flag nor its value is taken for a file. */
export function cliArgs(argv){
 const [cmd,...rest]=argv;const files=[];const out={cmd,files,layer:undefined,prefix:undefined,keep:false};
 for(let i=0;i<rest.length;i++){
  const a=rest[i];
  if(a==='--keep'){out.keep=true;continue;}
  if(a==='--layer'||a==='--prefix'){
   const v=rest[++i];
   if(v===undefined||v.startsWith('--'))throw new Error(`${a} needs a value`);
   if(a==='--layer'&&!Object.hasOwn(LAYER_TAG,v))throw new Error(`--layer ${v}: expected one of ${Object.keys(LAYER_TAG).join(', ')}`);
   // The area goes into every SCN ID of the feature: one that bdd-check.mjs would reject is refused before any file is written.
   if(a==='--prefix'&&!SCN.test(`SCN-UNIT-${v}-001`))throw new Error(`--prefix ${JSON.stringify(v)}: expected an area of upper-case letters and digits joined by - (MERGE-CHECK)`);
   out[a.slice(2)]=v;continue;
  }
  if(a.startsWith('--'))throw new Error(`unknown option ${a}`);
  files.push(a);
 }
 // analyze always converts into a scratch tree with the guessed layer and area: an option there would be ignored.
 if(cmd==='analyze'&&(out.keep||out.layer!==undefined||out.prefix!==undefined))throw new Error('analyze takes files only');
 return out;
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 let args;try{args=cliArgs(process.argv.slice(2));}catch(e){console.error(`bdd-codemod: ${e.message}`);process.exit(64);}
 const {cmd,files,layer,prefix,keep}=args;
 if(cmd==='convert'){
  const out=files.map(f=>convert(f,{layer,prefix,keep}));
  process.stdout.write(`${JSON.stringify(out,null,1)}\n`);
  process.exitCode=out.every(o=>o.converted)?0:2;
 }else if(cmd==='analyze'){
  // Converts each file into a scratch tree at the same depth (test/.bdd-analyze/…), collects its steps, and removes it.
  const list=files.length?files:fs.readdirSync(path.join(ROOT,'test')).filter(f=>/^test_.*\.mjs$/.test(f)).map(f=>`test/${f}`);
  const out=[];
  for(const f of list){
   try{out.push(convert(f,{keep:true,outRoot:'test/.bdd-analyze'}));}
   catch(e){out.push({file:f,converted:false,manual:[`collect failed: ${String(e.message).split('\n')[0].slice(0,300)}`]});}
  }
  fs.rmSync(path.join(ROOT,'test/.bdd-analyze'),{recursive:true,force:true});
  for(const o of out){delete o.steps;delete o.feature;}
  process.stdout.write(`${JSON.stringify(out)}\n`);
 }else{console.error('usage: bdd-codemod.mjs convert|analyze <files>');process.exitCode=64;}
}
