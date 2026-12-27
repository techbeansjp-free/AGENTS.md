#!/usr/bin/env node
/**
 * #2595: the roles of ASC's own files and the graph of which file reaches which. Development only: scripts/ is not in
 * the distributed package (package.json "files"), and the roles are declared in .agent-skill-chain/file-roles.json, which
 * is not distributed either.
 *
 * It checks:
 * - every file Git tracks has exactly one role: a file no role's globs match (unlabeled) and a file two roles match
 *   (overlap) are problems, never dropped or settled by the order of the roles;
 * - the direction of dependency: shipped code (source, entry, vendor) must not import test code (test, test-helper,
 *   fixture);
 * - every relative import names a tracked file (unresolved).
 * and reports, for every source file, how many tests reach it, the large files many tests reach (lines × tests) as
 * candidates to split, and the recorded seconds of the tests that reach it (scripts/test-shard-weights.json).
 *
 * The links (edges) are read from the syntax tree (@babel/parser), never from the text, so code written inside a string
 * is not an import:
 * - imports: a static import or export-from, and an import() or require() whose argument is a literal;
 * - may_run: a string literal (or the literal arguments of one call joined with /, as path.join(root,'bin','x.mjs')
 *   gives) that names a tracked file of a runnable role. This is how a test that starts the CLI as a process reaches the
 *   entry and everything the entry imports. A name is not a run, so the edge says "may".
 * An import() or require() whose argument is not a literal is unread: it may reach any file. It is listed, and every test
 * that reaches it is counted as incomplete; it is never treated as reaching nothing.
 *
 * It does not choose tests to run and prints no such list: narrowing the tests waits for the owner's decision (#2595).
 *
 * Usage: node scripts/file-graph-check.mjs [--root <repo>] [--json <new file>]
 * Exit 0: no problem; 1: could not check (config, Git, a file that does not parse); 2: a problem.
 */
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parse} from '@babel/parser';
import {globMatcher} from '../src/code-graph-ontology.mjs';
import {distinct,ordered} from '../src/code-graph.mjs';
import {ISOLATED_GIT_ARGS,isolatedGitEnv} from '../src/source-limits.mjs';
import {readSeconds,testFiles} from './test-shard.mjs';

const HERE=path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ROOT=path.resolve(HERE,'..');
export const CONFIG_FILE='.agent-skill-chain/file-roles.json';
export const CONFIG_SCHEMA='file-roles/v1';
export const GRAPH_SCHEMA='file-graph/v1';
/** The roles, and what each means. A role not in this list fails the configuration. */
export const ROLES={
 source:'配布するコード（src と、bin が読み込む根の file）',
 entry:'利用者や hook が起動する命令の入口（bin）',
 vendor:'配布する、外から取り込んで束ねたコード',
 test:'試験の file（node --test が流す file）',
 'test-helper':'試験だけが読み込む補助のコード',
 fixture:'試験が読む、または試験の中で動かす材料。コードでも読み込みの関係を読まない',
 script:'開発と CI の道具（配布しない）',
 harness:'評価・計測の道具とその材料（配布しない）',
 doc:'文書と記録',
 config:'設定と契約の file',
};
/** Roles whose code files are parsed for links. Fixtures, docs and configs are data: their code is not followed. */
export const PARSED=new Set(['source','entry','vendor','test','test-helper','script','harness']);
const SHIPPED=new Set(['source','entry','vendor']);
export const TEST_SIDE=new Set(['test','test-helper','fixture']);
/** Roles a test can start as a process, so a string naming one of their files may be a run. */
export const RUNNABLE=new Set(['entry','script','harness','source']);
export const CODE=/\.(?:mjs|cjs|js|ts|mts|cts)$/;
const TYPESCRIPT=/\.(?:ts|mts|cts)$/;
const HUB_COUNT=15;

export class CheckError extends Error{}
const fail=message=>{throw new CheckError(`file-graph: ${message}`);};
const compare=(a,b)=>a<b?-1:a>b?1:0;
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const validGlob=v=>typeof v==='string'&&v!==''&&!v.startsWith('/')&&!v.includes('\\')&&!v.split('/').includes('..');

/** The configuration, checked: every key and role is known and every glob has its shape, or it fails. */
export function readConfig(text){
 let config;
 try{config=JSON.parse(text);}catch{fail(`${CONFIG_FILE} が JSON でない`);}
 const wrong=what=>fail(`${CONFIG_FILE}: ${what}`);
 if(!isObject(config))wrong('object でない');
 for(const key of Object.keys(config))if(!['#','schema','roles'].includes(key))wrong(`定義の無い ${key} がある`);
 if(config.schema!==CONFIG_SCHEMA)wrong(`schema が ${CONFIG_SCHEMA} でない`);
 if(!isObject(config.roles)||Object.keys(config.roles).length===0)wrong('roles が空でない object でない');
 const roles=new Map();
 for(const [role,globs] of Object.entries(config.roles)){
  if(!Object.hasOwn(ROLES,role))wrong(`roles に定義の無い役割 ${role} がある（役割は ${Object.keys(ROLES).join('、')}）`);
  if(!Array.isArray(globs)||globs.length===0||!globs.every(validGlob))wrong(`roles.${role} が repo の根からの path の glob の、空でない配列でない`);
  roles.set(role,globs.map(glob=>({glob,test:globMatcher(glob)})));
 }
 return roles;
}

/** The roles whose globs match one repository-relative path, in code point order. */
export function matchingRoles(file,roles){
 return [...roles].filter(([,globs])=>globs.some(g=>g.test(file))).map(([role])=>role).sort(compare);
}

/** The role of one repository-relative path ('/'-separated, from the root), or null when no role or more than one role
 * matches (an unlabeled file or an overlap: the check reports both). This and ROLES are the entry other checks use to
 * read a file's role (#2596 carries the role on to the functions of the file). */
export function roleOfPath(file,roles){
 const hits=matchingRoles(file,roles);
 return hits.length===1?hits[0]:null;
}

/** The roles of a repository, read from its CONFIG_FILE: a function from a repository-relative path to its role or
 * null (see roleOfPath). The configuration is read once; a missing or wrong one fails here (CheckError). */
export function loadRoles(root){
 let text;
 try{text=fs.readFileSync(path.join(root,CONFIG_FILE),'utf8');}catch(error){fail(`${CONFIG_FILE} を読めない（${error.code??error.message}）`);}
 const roles=readConfig(text);
 return file=>roleOfPath(file,roles);
}

/** Each file's role. A file no glob matches is unlabeled and a file globs of two roles match is an overlap: both are
 * problems, and an overlapping file gets no role (the order of the roles never decides). */
export function labelFiles(files,roles){
 const roleOf=new Map(),unlabeled=[],overlaps=[],used=new Map([...roles.keys()].map(r=>[r,0]));
 for(const file of files){
  const hits=matchingRoles(file,roles);
  if(hits.length===0)unlabeled.push(file);
  else if(hits.length>1)overlaps.push({file,roles:hits});
  else{roleOf.set(file,hits[0]);used.set(hits[0],used.get(hits[0])+1);}
 }
 const unusedGlobs=[];
 for(const [role,globs] of roles)for(const g of globs)if(!files.some(f=>g.test(f)))unusedGlobs.push(`${role}: ${g.glob}`);
 return {roleOf,unlabeled,overlaps,counts:Object.fromEntries([...used].sort(([a],[b])=>compare(a,b))),unusedGlobs};
}

const literalOf=node=>{
 if(!node)return null;
 if(node.type==='StringLiteral')return node.value;
 if(node.type==='TemplateLiteral'&&node.expressions.length===0)return node.quasis[0].value.cooked;
 return null;
};
const describe=node=>node?.type??'（引数が無い）';

/** What one code file links to, read from its syntax tree. A file that does not parse fails the run. */
export function extract(file,text){
 let ast;
 try{
  ast=parse(text,{sourceType:'module',createImportExpressions:true,allowReturnOutsideFunction:true,plugins:TYPESCRIPT.test(file)?['typescript']:[]});
 }catch(error){fail(`${file} を構文として読めない（${error.message}）。読めない file を飛ばさない`);}
 const imports=[],unread=[],literals=[],skip=new Set();
 const dynamic=(arg,line,how)=>{
  const value=literalOf(arg);
  if(value===null)unread.push({line,how,argument:describe(arg)});
  else{imports.push({specifier:value,line,how});skip.add(arg);}
 };
 const stack=[ast.program];
 while(stack.length){
  const node=stack.pop();
  if(Array.isArray(node)){for(const item of node)stack.push(item);continue;}
  if(!isObject(node)||typeof node.type!=='string')continue;
  const line=node.loc?.start.line??0;
  if((node.type==='ImportDeclaration'||node.type==='ExportAllDeclaration'||node.type==='ExportNamedDeclaration')&&node.source){
   imports.push({specifier:node.source.value,line,how:'static'});skip.add(node.source);
  }else if(node.type==='ImportExpression')dynamic(node.source,line,'import()');
  else if(node.type==='CallExpression'&&node.callee.type==='Import')dynamic(node.arguments[0],line,'import()');
  else if(node.type==='CallExpression'&&node.callee.type==='Identifier'&&node.callee.name==='require')dynamic(node.arguments[0],line,'require()');
  else if(node.type==='CallExpression'&&node.callee.type==='MemberExpression'&&node.callee.object.type==='Identifier'&&node.callee.object.name==='require'&&node.callee.property.name==='resolve')dynamic(node.arguments[0],line,'require.resolve()');
  if(node.type==='CallExpression'||node.type==='NewExpression'){
   // path.join(root,'bin','x.mjs') names bin/x.mjs only when its literal parts are joined.
   const parts=node.arguments.map(literalOf).filter(v=>v!==null);
   if(parts.length>1)literals.push(parts.join('/'));
  }
  if(!skip.has(node)){const value=literalOf(node);if(value!==null)literals.push(value);}
  for(const [key,value] of Object.entries(node)){
   if(key==='loc'||key==='leadingComments'||key==='trailingComments'||key==='innerComments'||key==='extra')continue;
   if(value&&typeof value==='object')stack.push(value);
  }
 }
 return {imports,unread,literals};
}

/** The tracked files a string names: a word of it (a command line has several, split at spaces, quotes and =), or any
 * tail of the word after a /, is a tracked path. */
function named(value,targets){
 const found=[];
 for(const word of String(value).split(/[\s'"`=]+/)){
  const parts=word.split('/');
  for(let at=0;at<parts.length;at++){
   if(parts[at]==='..'||parts[at]==='.'||parts[at]==='')continue;
   const tail=parts.slice(at).join('/');
   if(targets.has(tail))found.push(tail);
  }
 }
 return found;
}

/** The tracked file an import names. TypeScript's ESM imports name the emitted file (./x.js for x.ts): only from a
 * TypeScript file, and only when the named file is not itself tracked, is the .ts beside it taken. */
function resolveTracked(target,from,tracked){
 if(tracked.has(target))return target;
 if(TYPESCRIPT.test(from)){
  const ts=target.replace(/\.js$/,'.ts').replace(/\.mjs$/,'.mts').replace(/\.cjs$/,'.cts');
  if(ts!==target&&tracked.has(ts))return ts;
 }
 return null;
}

/** The file graph: a node per labeled file, the links of the parsed code files, the unread and unresolved imports. */
export function buildGraph(roleOf,readText){
 const files=[...roleOf.keys()].sort(compare),tracked=new Set(files);
 const targets=new Set(files.filter(f=>RUNNABLE.has(roleOf.get(f))&&CODE.test(f)));
 const nodes=files.map(f=>({id:`file:${f}`,kind:'file',props:{role:roleOf.get(f)}}));
 const edges=[],unread=[],unresolved=[],external=new Set();
 for(const file of files){
  if(!PARSED.has(roleOf.get(file))||!CODE.test(file))continue;
  const {imports,unread:unknown,literals}=extract(file,readText(file));
  for(const u of unknown)unread.push({file,...u});
  for(const {specifier,line,how} of imports){
   if(!specifier.startsWith('./')&&!specifier.startsWith('../')&&!specifier.startsWith('/')){external.add(specifier.split('/')[0]);continue;}
   const target=resolveTracked(path.posix.normalize(path.posix.join(path.posix.dirname(file),specifier)),file,tracked);
   if(target)edges.push({from:`file:${file}`,to:`file:${target}`,kind:'imports'});
   else unresolved.push({file,line,specifier,how});
  }
  for(const value of literals)for(const target of named(value,targets))
   if(target!==file)edges.push({from:`file:${file}`,to:`file:${target}`,kind:'may_run'});
 }
 return {schema:GRAPH_SCHEMA,nodes,edges:distinct(edges),unread:distinct(unread),unresolved:distinct(unresolved),external:[...external].sort(compare)};
}

/** Shipped code importing test code: the dependency must point from tests to the code, never back. */
export function reverseDependencies(graph){
 const role=new Map(graph.nodes.map(n=>[n.id,n.props.role]));
 return graph.edges.filter(e=>e.kind==='imports'&&SHIPPED.has(role.get(e.from))&&TEST_SIDE.has(role.get(e.to)))
  .map(e=>({from:e.from.slice(5),fromRole:role.get(e.from),to:e.to.slice(5),toRole:role.get(e.to)}));
}

function adjacency(graph,keep){
 const next=new Map(graph.nodes.map(n=>[n.id,[]]));
 for(const e of graph.edges)if(keep(e))next.get(e.from).push(e.to);
 return next;
}
const closure=(start,next)=>{const seen=new Set([start]),stack=[start];while(stack.length)for(const y of next.get(stack.pop())??[])if(!seen.has(y)){seen.add(y);stack.push(y);}return seen;};

/** Strongly connected components of more than one file over the imports (Tarjan, without recursion). */
export function importCycles(graph){
 const next=adjacency(graph,e=>e.kind==='imports'),index=new Map(),low=new Map(),onStack=new Set(),stack=[],cycles=[];let counter=0;
 for(const root of next.keys()){
  if(index.has(root))continue;
  const work=[[root,0]];index.set(root,counter);low.set(root,counter++);stack.push(root);onStack.add(root);
  while(work.length){
   const frame=work[work.length-1],[v]=frame,out=next.get(v);
   if(frame[1]<out.length){
    const w=out[frame[1]++];
    if(!index.has(w)){index.set(w,counter);low.set(w,counter++);stack.push(w);onStack.add(w);work.push([w,0]);}
    else if(onStack.has(w))low.set(v,Math.min(low.get(v),index.get(w)));
   }else{
    work.pop();
    if(work.length)low.set(work[work.length-1][0],Math.min(low.get(work[work.length-1][0]),low.get(v)));
    if(low.get(v)===index.get(v)){const c=[];let w;do{w=stack.pop();onStack.delete(w);c.push(w.slice(5));}while(w!==v);if(c.length>1)cycles.push(c.sort(compare));}
   }
  }
 }
 return cycles.sort((a,b)=>b.length-a.length||compare(a[0],b[0]));
}

/** For every source file, the tests that reach it in three widths:
 * - import: through imports only;
 * - run: also through the may_run of test code (a test or a test helper names an entry, a script or a source file it
 *   may start), so a test that starts the CLI reaches what the entry imports;
 * - all (the upper bound): also through the may_run of any code (a source file that names the entry, as a hook command
 *   it writes), and every incomplete test. A test whose reach (all) holds an unread import may reach any file, so it is
 *   counted for every source file here, never left out.
 * import and run count only the links that were read; `uncounted` is, per file, the incomplete tests run leaves out.
 * The lines × run tests rank the candidates to split. The recorded seconds are given for run and for all. */
export function reachReport(graph,{lines=()=>0,seconds={}}={}){
 const role=new Map(graph.nodes.map(n=>[n.id,n.props.role]));
 const tests=graph.nodes.filter(n=>n.props.role==='test').map(n=>n.id);
 const sources=graph.nodes.filter(n=>n.props.role==='source'&&CODE.test(n.id)).map(n=>n.id);
 const byImport=adjacency(graph,e=>e.kind==='imports'),byAll=adjacency(graph,()=>true);
 const byRun=adjacency(graph,e=>e.kind==='imports'||TEST_SIDE.has(role.get(e.from)));
 const unreadFiles=new Set(graph.unread.map(u=>`file:${u.file}`));
 const viaImport=new Map(sources.map(s=>[s,[]])),viaRun=new Map(sources.map(s=>[s,[]])),viaAll=new Map(sources.map(s=>[s,[]]));
 const incomplete=[];
 for(const t of tests){
  for(const f of closure(t,byImport))viaImport.get(f)?.push(t);
  for(const f of closure(t,byRun))viaRun.get(f)?.push(t);
  const all=closure(t,byAll);
  const blind=[...all].filter(f=>unreadFiles.has(f)).map(f=>f.slice(5)).sort(compare);
  if(blind.length)incomplete.push({test:t.slice(5),unread:blind});
  // An incomplete test may reach any file: the upper bound counts it for every source file.
  for(const s of sources)if(blind.length||all.has(s))viaAll.get(s).push(t);
 }
 const measured=t=>Number.isFinite(seconds[t.slice(5)])&&seconds[t.slice(5)]>=0;
 const sum=list=>list.filter(measured).reduce((total,t)=>total+seconds[t.slice(5)],0);
 const incompleteIds=new Set(incomplete.map(i=>`file:${i.test}`));
 const rows=sources.map(s=>{
  const reached=viaRun.get(s),upper=viaAll.get(s),file=s.slice(5),n=lines(file),run=new Set(reached);
  return {file,lines:n,tests_import:viaImport.get(s).length,tests_run:reached.length,tests_all:upper.length,
   uncounted:[...incompleteIds].filter(t=>!run.has(t)).length,score:n*reached.length,
   seconds:sum(reached),seconds_all:sum(upper),unmeasured:reached.filter(t=>!measured(t)).length,unmeasured_all:upper.filter(t=>!measured(t)).length};
 }).sort((a,b)=>b.tests_run-a.tests_run||b.tests_import-a.tests_import||compare(a.file,b.file));
 const stats=key=>{const v=rows.map(r=>r[key]).sort((a,b)=>a-b);return v.length?{median:v[Math.floor(v.length/2)],max:v[v.length-1],min:v[0]}:{median:0,max:0,min:0};};
 const hubs=[...rows].sort((a,b)=>b.score-a.score||compare(a.file,b.file)).slice(0,HUB_COUNT);
 const unmeasuredTests=tests.filter(t=>!measured(t)).map(t=>t.slice(5)).sort(compare);
 const totalSeconds=tests.filter(measured).reduce((sum,t)=>sum+seconds[t.slice(5)],0);
 const entryReach=graph.nodes.filter(n=>role.get(n.id)==='entry').map(n=>({file:n.id.slice(5),sources:[...closure(n.id,byImport)].filter(f=>role.get(f)==='source').length,tests:tests.filter(t=>closure(t,byRun).has(n.id)).length}));
 return {tests:tests.length,sources:sources.length,incomplete,rows,hubs,stats:{tests_import:stats('tests_import'),tests_run:stats('tests_run'),tests_all:stats('tests_all')},unmeasuredTests,totalSeconds,entryReach};
}

/** What the graph does not answer. Goes with every report. */
export const OUTSIDE=[
 '命令の中の分岐：試験が bin を起動すると、bin が読み込む file すべてにつながったと数える。どの subcommand がどの file を使うかは読まない',
 '文字列としての file の読み込み：試験が src を text として読む（fs.readFileSync 等）つながりは、path の文字列が残っていれば may_run として数え、組み立てた path なら数えない',
 'directory の走査：fs.readdirSync 等で見つけた file を使うつながりは読まない',
 '組み立てた path での起動：文字列で名前の出ない file を起動するつながりは読まない',
 'JSON などコード以外の読み込み：src が読む JSON・文書は、import しない限り線にしない',
];

/** Files Git lists (relative, /). Git failing or listing nothing is "could not check", never a pass. */
export function gitFiles(root){
 const p=spawnSync('git',[...ISOLATED_GIT_ARGS,'ls-files','-z'],{cwd:root,env:isolatedGitEnv(),encoding:'utf8',maxBuffer:256*1024*1024,timeout:60000});
 if(p.error||p.status!==0)fail(`git ls-files が失敗した（${p.error?.message??p.stderr.trim()}）。Git の repo でなければ検査しない`);
 const files=p.stdout.split('\0').filter(Boolean).sort(compare);
 if(files.length===0)fail('git ls-files が file を 1 つも返さない');
 return files;
}

/** The whole check on a repository. */
export function fileGraphCheck(root){
 let text;
 try{text=fs.readFileSync(path.join(root,CONFIG_FILE),'utf8');}catch(error){fail(`${CONFIG_FILE} を読めない（${error.code??error.message}）`);}
 const roles=readConfig(text),files=gitFiles(root);
 const labels=labelFiles(files,roles);
 const read=file=>{try{return fs.readFileSync(path.join(root,file),'utf8');}catch(error){return fail(`${file} を読めない（${error.code??error.message}）`);}};
 const graph=buildGraph(labels.roleOf,read);
 const lineCache=new Map(),lines=file=>{if(!lineCache.has(file))lineCache.set(file,read(file).split('\n').length);return lineCache.get(file);};
 const seconds=readSeconds(root);
 // `npm test` runs test/test_*.mjs: each of them must have the test role, or the report would miss a test.
 const runByNpmTest=fs.existsSync(path.join(root,'test'))?testFiles(root).filter(f=>files.includes(f)):[];
 const notTest=runByNpmTest.filter(f=>labels.roleOf.has(f)&&labels.roleOf.get(f)!=='test');
 const problems={unlabeled:labels.unlabeled,overlap:labels.overlaps,'reverse-dependency':reverseDependencies(graph),unresolved:graph.unresolved,'npm-test-not-test':notTest};
 const count=Object.values(problems).reduce((sum,list)=>sum+list.length,0);
 return {problems,count,counts:labels.counts,unusedGlobs:labels.unusedGlobs,graph,report:reachReport(graph,{lines,seconds}),cycles:importCycles(graph)};
}

const minutes=s=>(s/60).toFixed(1);
/** The report, in Japanese, for a person. */
export function text(result){
 const {problems,counts,graph,report,cycles,unusedGlobs}=result,out=[];
 out.push(`# file の役割と試験のつながり（${GRAPH_SCHEMA}）`,'','## 役割');
 for(const [role,n] of Object.entries(counts))out.push(`- ${role}: ${n}`);
 out.push('','## 問題');
 const names={unlabeled:'役割の無い file',overlap:'2 つ以上の役割に当たる file','reverse-dependency':'配布するコードが試験のコードを読み込む',unresolved:'読み込む先の file が無い','npm-test-not-test':'npm test が流すのに test の役割でない file'};
 for(const [key,list] of Object.entries(problems)){
  out.push(`- ${names[key]}（${key}）: ${list.length}`);
  for(const item of list.slice(0,50))out.push(`  - ${typeof item==='string'?item:JSON.stringify(item)}`);
  if(list.length>50)out.push(`  - ……ほか ${list.length-50}`);
 }
 if(unusedGlobs.length)out.push('','## どの file にも当たらない glob（問題にはしない）',...unusedGlobs.map(g=>`- ${g}`));
 out.push('','## 読み切れない読み込み（どこにでもつながり得る）',`- ${graph.unread.length} か所、${new Set(graph.unread.map(u=>u.file)).size} file`);
 for(const u of graph.unread)out.push(`  - ${u.file}:${u.line} ${u.how} の引数が ${u.argument}`);
 out.push(`- ここにたどり着く試験（数え切れていない試験）: ${report.incomplete.length} / ${report.tests}`);
 out.push('','## 試験のつながり',`- 試験 ${report.tests}、source のコード ${report.sources}、線 ${graph.edges.length}（imports ${graph.edges.filter(e=>e.kind==='imports').length}、may_run ${graph.edges.filter(e=>e.kind==='may_run').length}）`);
 out.push(`- source の 1 file にたどり着く試験の数（import だけ）: 中央値 ${report.stats.tests_import.median}、最大 ${report.stats.tests_import.max}、最小 ${report.stats.tests_import.min}`);
 out.push(`- source の 1 file にたどり着く試験の数（試験の起動を含む）: 中央値 ${report.stats.tests_run.median}、最大 ${report.stats.tests_run.max}、最小 ${report.stats.tests_run.min}`);
 out.push(`- source の 1 file にたどり着く試験の数（上限：source が名前を出す起動と、数え切れていない試験も含む）: 中央値 ${report.stats.tests_all.median}、最大 ${report.stats.tests_all.max}、最小 ${report.stats.tests_all.min}`);
 for(const e of report.entryReach)out.push(`- 入口 ${e.file}: 読み込む source ${e.sources}、起動し得る試験 ${e.tests}`);
 out.push(`- import の循環（2 file 以上）: ${cycles.length}`);
 for(const c of cycles.slice(0,5))out.push(`  - ${c.length} file: ${c.slice(0,6).join('、')}${c.length>6?'、……':''}`);
 out.push('',`## 分ける候補（行数 × たどり着く試験の数、上位 ${report.hubs.length}）`,'','行×試験は「試験の起動を含む」で数える。これは読めた線だけの数で、「数えていない」の試験は読み切れない読み込みを通してたどり着き得る。','','| file | 行 | 試験（import） | 試験（起動を含む） | 数えていない | 試験（上限） | 行×試験 | 記録秒の合計（分、起動を含む／上限） |','|---|---:|---:|---:|---:|---:|---:|---:|');
 for(const r of report.hubs)out.push(`| ${r.file} | ${r.lines} | ${r.tests_import} | ${r.tests_run} | ${r.uncounted} | ${r.tests_all} | ${r.score} | ${minutes(r.seconds)}／${minutes(r.seconds_all)} |`);
 out.push('','## source の file ごと','',`試験の記録秒は、たどり着く試験の、scripts/test-shard-weights.json にある試験 file ごとの所要秒の合計で、壁時計の時間ではない（並べて流せば短くなる）。全試験の合計は ${minutes(report.totalSeconds)} 分。記録の無い試験 ${report.unmeasuredTests.length}: ${report.unmeasuredTests.join('、')||'無し'}`,'','| file | 行 | 試験（import） | 試験（起動を含む） | 数えていない | 試験（上限） | 記録秒の合計（分、起動を含む／上限） | 記録の無い試験（起動を含む／上限） |','|---|---:|---:|---:|---:|---:|---:|---:|');
 for(const r of report.rows)out.push(`| ${r.file} | ${r.lines} | ${r.tests_import} | ${r.tests_run} | ${r.uncounted} | ${r.tests_all} | ${minutes(r.seconds)}／${minutes(r.seconds_all)} | ${r.unmeasured}／${r.unmeasured_all} |`);
 out.push('','## このグラフが答えない問い',...OUTSIDE.map(o=>`- ${o}`));
 return out.join('\n')+'\n';
}

function main(argv){
 let root=DEFAULT_ROOT,json=null;
 for(let i=0;i<argv.length;i++){
  if(argv[i]==='--root'&&argv[i+1])root=path.resolve(argv[++i]);
  else if(argv[i]==='--json'&&argv[i+1])json=path.resolve(argv[++i]);
  else fail(`知らない引数 ${argv[i]}（使い方: --root <repo> --json <新しい file>）`);
 }
 const result=fileGraphCheck(root);
 if(json){
  // A new file only: the graph is rebuilt from the commit and never kept in the repository.
  fs.writeFileSync(json,JSON.stringify(ordered({problems:result.problems,graph:result.graph,report:result.report,cycles:result.cycles}),null,1)+'\n',{flag:'wx'});
 }
 process.stdout.write(text(result));
 return result.count?2:0;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 try{process.exitCode=main(process.argv.slice(2));}
 catch(error){console.error(error instanceof CheckError?error.message:`file-graph: ${error.stack??error}`);process.exitCode=1;}
}
