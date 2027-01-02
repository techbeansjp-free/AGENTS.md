/**
 * The branch graph (scripts/branch-cfg.mjs, -facts, -syntax): every branch point of every function, its arms, the flow
 * from one branch point to the next, the implicit exception edges, and the arms each test ran (V8 block coverage).
 * - The syntax table covers every node type of both parsers (espree, typescript-eslint); an unknown type fails.
 * - Small hand-written programs give exactly the edges written by hand (the ground truth).
 * - One change to the source changes the edge it should (a flipped condition, a dropped await, a call moved out of try).
 * - Every branch, call and read of a name is counted on both sides (Babel and ESLint) and placed; a difference is a
 *   problem; exception comments turn a problem into known or excluded, and one that matches nothing fails as stale.
 * - IDs carry no line numbers; the cache by file hash gives the same graph.
 * - V8: an arm run by any process of a test file is run (counts per process, not summed by range); a block V8 ran that
 *   no arm explains, an arm V8 ran that the graph cannot reach, and a catch run without an exception edge fail.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Linter} from 'eslint';
import tseslint from 'typescript-eslint';
import {SYNTAX,syntaxOf} from '../scripts/branch-cfg-syntax.mjs';
import {conditionHash,eslintFacts} from '../scripts/branch-cfg-facts.mjs';
import {applyExceptions,branchGraph,countsAt,extractorOutput,fileBranches,guardReport,measuredArms,report,tally} from '../scripts/branch-cfg.mjs';
import {extractorOutput as functionOutput,staticGraph} from '../scripts/fn-test-graph.mjs';
import {measure} from '../scripts/fn-test-graph-measure.mjs';
import {inspect,merge,outputErrors} from '../src/code-graph.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const ROLES=JSON.stringify({schema:'file-roles/v1',roles:{source:['src/**'],entry:['bin/**'],test:['test/test_*.mjs'],config:['.agent-skill-chain/**']}});
function repo(t,files){
 const root=tempDir('asc-branch-cfg-');
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 for(const [file,text] of Object.entries({'.agent-skill-chain/file-roles.json':ROLES,...files})){fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true});fs.writeFileSync(path.join(root,file),text);}
 assert.equal(spawnSync('git',['init','-q'],{cwd:root}).status,0);
 return root;
}
const build=(root,options={})=>branchGraph(root,{cache:false,...options});
/** The flow, branch and exception edges as `kind from -> to`, the file part of the IDs left out. */
const allLines=(result,file='src/x.mjs')=>result.edges.map(e=>`${e.kind} ${e.from.replace(`${file}#`,'')} -> ${e.to.replace(`${file}#`,'')}`).sort();
/** The same without the def-use edges (reads_def, may_read_def), which the tests of the values check. */
const lines=(result,file)=>allLines(result,file).filter(l=>!/^(reads_def|may_read_def) /.test(l));
const H=conditionHash;

test('every node type of both parsers is in the syntax table, and nothing else; a type not in it fails',()=>{
 const keysOf=typescript=>{
  let keys={};
  const file=typescript?'a.ts':'a.mjs';
  new Linter({configType:'flat'}).verify('1',[{files:[file],languageOptions:typescript?{parser:tseslint.parser}:{},plugins:{p:{rules:{r:{create(context){keys=context.sourceCode.visitorKeys;return {};}}}}},rules:{'p/r':'error'}}],{filename:file});
  return Object.keys(keys);
 };
 const all=new Set([...keysOf(false),...keysOf(true)]);
 assert(all.size>150,`visitor keys of both parsers: ${all.size}`);
 assert.deepEqual([...all].filter(type=>!Object.hasOwn(SYNTAX,type)),[]);
 assert.deepEqual(Object.keys(SYNTAX).filter(type=>!all.has(type)),[]);
 assert.throws(()=>syntaxOf({type:'NotASyntaxKind'}),/対応表/);
 // A branch kind as written: a logical assignment and an optional link are branches; a plain one is not.
 assert.equal(syntaxOf({type:'AssignmentExpression',operator:'??='}).branch,'logical-assign');
 assert.equal(syntaxOf({type:'AssignmentExpression',operator:'='}).branch,null);
 assert.equal(syntaxOf({type:'MemberExpression',optional:true}).branch,'optional');
 assert.equal(syntaxOf({type:'MemberExpression',optional:false}).branch,null);
});

test('ground truth: if with else, a conditional, && in a condition, an early return',t=>{
 const result=build(repo(t,{'src/x.mjs':[
  'export function a(x,y){',
  '  if(x>1){ y=1; } else { y=2; }',
  '  const z=x?y:0;',
  '  if(z&&y) return z;',
  '  return 0;',
  '}',''].join('\n')}));
 const if1=`a@if:${H('x>1')}`,cond=`a@conditional:${H('x')}`,if2=`a@if:${H('z&&y')}`,and=`a@logical:${H('z')}`;
 assert.deepEqual(lines(result),[
  `flows_to arm:${and}/right -> branch:${if2}`,
  `flows_to arm:${cond}/else -> branch:${and}`,
  `flows_to arm:${cond}/then -> branch:${and}`,
  `flows_to arm:${if1}/else -> branch:${cond}`,
  `flows_to arm:${if1}/then -> branch:${cond}`,
  `flows_to function:a -> branch:${if1}`,
  ...[if1,cond,if2,and].map(b=>`has_branch function:a -> branch:${b}`),
  `may_go_to branch:${cond} -> arm:${cond}/else`,`may_go_to branch:${cond} -> arm:${cond}/then`,
  `may_go_to branch:${if1} -> arm:${if1}/else`,`may_go_to branch:${if1} -> arm:${if1}/then`,
  `may_go_to branch:${if2} -> arm:${if2}/else`,`may_go_to branch:${if2} -> arm:${if2}/then`,
  `may_go_to branch:${and} -> arm:${and}/right`,`may_go_to branch:${and} -> arm:${and}/short`,
 ].sort());
 const node=id=>result.nodes.find(n=>n.id===`branch:src/x.mjs#${id}`);
 assert.equal(node(if1).props.condition,'x>1');
 assert.equal(node(if1).line,2);
 // The missing else has no code of its own: it is implicit, and still an arm.
 assert.equal(result.nodes.find(n=>n.id===`arm:src/x.mjs#${if2}/else`).props.implicit,true);
});

test('ground truth: try, for-of, await, throw in catch, finally; the implicit exception edges',t=>{
 const result=build(repo(t,{'src/x.mjs':[
  'export async function b(list){',
  '  try {',
  '    for (const item of list) { await item(); }',
  '  } catch (error) {',
  '    if (error) throw error;',
  '  } finally {',
  '    list.length = 0;',
  '  }',
  '}',''].join('\n')}));
 const tr=`b@try:${H('')}`,loop=`b@for-of:${H('list')}`,check=`b@if:${H('error')}`;
 assert.deepEqual(lines(result),[
  `flows_to arm:${tr}/catch -> branch:${check}`,
  `flows_to function:b -> branch:${loop}`,
  `goes_to branch:${tr} -> arm:${tr}/finally`,
  ...[tr,loop,check].map(x=>`has_branch function:b -> branch:${x}`),
  `may_flow_to arm:${loop}/enter -> branch:${loop}`,
  `may_go_to branch:${check} -> arm:${check}/else`,`may_go_to branch:${check} -> arm:${check}/then`,
  `may_go_to branch:${loop} -> arm:${loop}/enter`,`may_go_to branch:${loop} -> arm:${loop}/exit`,
  `may_go_to branch:${tr} -> arm:${tr}/catch`,
  // The call and the await in the loop's body, and the loop's iteration, may throw into the catch; the throw in the catch
  // goes to the finally. The finally's own property write has no try around it.
  `may_throw_to arm:${check}/then -> arm:${tr}/finally`,
  `may_throw_to arm:${loop}/enter -> arm:${tr}/catch`,
  `may_throw_to function:b -> arm:${tr}/catch`,
 ].sort());
 const arm=id=>result.nodes.find(n=>n.id===`arm:src/x.mjs#${id}`);
 assert.equal(arm(`${tr}/catch`).props.throws,'await call iterate');
 assert.equal(arm(`${tr}/finally`).props.throws,'throw');
});

test('ground truth: switch with fallthrough, a labelled break out of for (;;) and do-while, a default parameter, ??=, ?., nested arrows, a static block',t=>{
 const result=build(repo(t,{'src/x.mjs':[
  'export function c(x,k=1){',
  '  switch(x){ case 1: case 2: k??=2; break; default: k=0; }',
  '  out: for(;;){ do { if(k) break out; } while(--k); }',
  '  return x?.y;',
  '}',
  'export const d=a=>b=>a||b;',
  'export class E{ static #n=0; static { if(E.#n) E.#n=1; } f=()=>1; }',''].join('\n')}));
 const def=`c@default:${H('k')}`,sw=`c@switch:${H('x')}`,la=`c@logical-assign:${H('k')}`,loop=`c@for:${H('')}`,dw=`c@do-while:${H('--k')}`,check=`c@if:${H('k')}`,opt=`c@optional:${H('x')}`;
 const c1=`${sw}/case:${H('1')}`,c2=`${sw}/case:${H('2')}`,inner=`d/<anonymous>@logical:${H('a')}`,stat=`<module>@if:${H('E.#n')}`;
 const may=(b,...arms)=>arms.map(x=>`may_go_to branch:${b} -> arm:${b}/${x}`);
 assert.deepEqual(lines(result),[
  `flows_to arm:${def}/default -> branch:${sw}`,`flows_to arm:${def}/given -> branch:${sw}`,
  `flows_to arm:${c1} -> branch:${la}`,`flows_to arm:${c2} -> branch:${la}`,`flows_to arm:${sw}/default -> branch:${loop}`,
  `flows_to arm:${la}/right -> branch:${loop}`,`flows_to arm:${la}/short -> branch:${loop}`,
  `flows_to arm:${loop}/enter -> branch:${check}`,
  `flows_to arm:${check}/then -> branch:${opt}`,`flows_to arm:${check}/else -> branch:${dw}`,
  `flows_to arm:${dw}/again -> branch:${check}`,`flows_to arm:${dw}/exit -> branch:${loop}`,
  `flows_to function:c -> branch:${def}`,`flows_to function:d/<anonymous> -> branch:${inner}`,
  // A static block runs when the class is defined, not where the module starts: may.
  `may_flow_to function:<module> -> branch:${stat}`,
  `goes_to branch:${loop} -> arm:${loop}/enter`,
  ...[def,sw,la,loop,dw,check,opt].map(b=>`has_branch function:c -> branch:${b}`),
  `has_branch function:d/<anonymous> -> branch:${inner}`,`has_branch function:<module> -> branch:${stat}`,
  ...may(def,'default','given'),...may(sw,`case:${H('1')}`,`case:${H('2')}`,'default'),...may(la,'right','short'),
  ...may(dw,'again','exit'),...may(check,'then','else'),...may(opt,'continue','short'),...may(inner,'right','short'),...may(stat,'then','else'),
 ].sort());
 // `for (;;)` has no exit arm the flow reaches (it is left by the labelled break only): a fact, not an exclusion.
 assert.equal(result.nodes.find(n=>n.id===`arm:src/x.mjs#${loop}/exit`).props.reachable,false);
});

test('ground truth: a destructuring pattern runs after its value, though ESLint walks it first',t=>{
 const result=build(repo(t,{'src/x.mjs':[
  'export function g(x){ const {a=1}=x??{}; [x=2]=[a?1:0]; for(const {b=3} of x){} return a; }',
  'export function h({k=1}={}){ return k; }',''].join('\n')}));
 const ld=`g@logical:${H('x')}`,da=`g@default:${H('a')}`,cd=`g@conditional:${H('a')}`,dx=`g@default:${H('x')}`,loop=`g@for-of:${H('x')}`,db=`g@default:${H('b')}`;
 const outer=`h@default:${H('{k=1}')}`,inner=`h@default:${H('k')}`;
 const flows=lines(result).filter(l=>l.includes('flow_to')||l.startsWith('flows_to'));
 assert.deepEqual(flows,[
  // The value (x??{}) first; taking it apart reads properties, so the pattern's default comes after a may.
  `flows_to function:g -> branch:${ld}`,`may_flow_to arm:${ld}/right -> branch:${da}`,`may_flow_to arm:${ld}/short -> branch:${da}`,
  `flows_to arm:${da}/default -> branch:${cd}`,`flows_to arm:${da}/given -> branch:${cd}`,
  `may_flow_to arm:${cd}/then -> branch:${dx}`,`may_flow_to arm:${cd}/else -> branch:${dx}`,
  `flows_to arm:${dx}/default -> branch:${loop}`,`flows_to arm:${dx}/given -> branch:${loop}`,
  `flows_to arm:${loop}/enter -> branch:${db}`,`flows_to arm:${db}/default -> branch:${loop}`,`flows_to arm:${db}/given -> branch:${loop}`,
  // A parameter's default is decided before its pattern takes the value apart.
  `flows_to function:h -> branch:${outer}`,`may_flow_to arm:${outer}/default -> branch:${inner}`,`may_flow_to arm:${outer}/given -> branch:${inner}`,
 ].sort());
});

test('TypeScript files are read with the typescript-eslint parser, their types left out',t=>{
 const result=build(repo(t,{'src/t.ts':'export function t(a: number | null): number { return (a ?? 0) > 0 ? a! : -1; }\n',
  '.agent-skill-chain/file-roles.json':JSON.stringify({schema:'file-roles/v1',roles:{source:['src/**'],config:['.agent-skill-chain/**']}})}));
 assert.deepEqual(result.nodes.filter(n=>n.kind==='branch').map(n=>n.id).sort(),[`branch:src/t.ts#t@conditional:${H('(a ?? 0) > 0')}`,`branch:src/t.ts#t@logical:${H('a')}`].sort());
 assert(result.tally.every(x=>x.problem===0&&x.subjects===x.matched),JSON.stringify(result.tally));
});

test('one change to the source changes the edge it should: a flipped condition, a dropped await, a call moved out of try',t=>{
 const one=text=>build(repo(t,{'src/x.mjs':text}));
 const before=one('export function f(x){ if(x>1){ return 1; } return 2; }\n');
 const after=one('export function f(x){ if(!(x>1)){ return 1; } return 2; }\n');
 assert(before.nodes.some(n=>n.id===`branch:src/x.mjs#f@if:${H('x>1')}`));
 assert(!after.nodes.some(n=>n.id===`branch:src/x.mjs#f@if:${H('x>1')}`));
 assert.deepEqual(lines(after).filter(l=>l.startsWith('may_go_to')),[`may_go_to branch:f@if:${H('!(x>1)')} -> arm:f@if:${H('!(x>1)')}/else`,`may_go_to branch:f@if:${H('!(x>1)')} -> arm:f@if:${H('!(x>1)')}/then`]);
 const tr=`h@try:${H('')}`;
 const awaited=one('export async function h(p){ try { await p; } catch { return 1; } }\n');
 assert.deepEqual(lines(awaited).filter(l=>l.startsWith('may_throw_to')),[`may_throw_to function:h -> arm:${tr}/catch`]);
 assert.equal(awaited.nodes.find(n=>n.id===`arm:src/x.mjs#${tr}/catch`).props.throws,'await');
 // Without the await, a rejected promise is not thrown here: no exception edge comes into the catch.
 const dropped=one('export async function h(p){ try { p; } catch { return 1; } }\n');
 assert.deepEqual(lines(dropped).filter(l=>l.startsWith('may_throw_to')),[]);
 const moved=one('export function k(f){ f(); try { } catch { return 1; } }\n');
 assert.deepEqual(lines(moved).filter(l=>l.startsWith('may_throw_to')),[]);
 const inTry=one('export function k(f){ try { f(); } catch { return 1; } }\n');
 assert.deepEqual(lines(inTry).filter(l=>l.startsWith('may_throw_to')),[`may_throw_to function:k -> arm:k@try:${H('')}/catch`]);
});

test('IDs carry no line numbers: lines added above keep every ID; the same condition twice in a function is ordered',t=>{
 const text='export function f(a){ if(a) a=1; if(a) a=2; return a&&a; }\n';
 const ids=r=>r.nodes.map(n=>n.id).sort();
 const first=build(repo(t,{'src/x.mjs':text})),moved=build(repo(t,{'src/x.mjs':`// a comment\n\n\n${text}`}));
 assert.deepEqual(ids(moved),ids(first));
 assert(ids(first).includes(`branch:src/x.mjs#f@if:${H('a')}`)&&ids(first).includes(`branch:src/x.mjs#f@if:${H('a')}~2`));
 assert.notDeepEqual(moved.nodes.map(n=>n.line),first.nodes.map(n=>n.line));
});

test('every occurrence is counted on both sides and placed; a difference is a problem; exception comments and stale ones',t=>{
 const root=repo(t,{'src/x.mjs':'export function f(a,b){ if(a) b(); return a?.c ?? b; }\n'});
 const result=build(root);
 assert.deepEqual(result.tally.map(x=>[x.check,x.subjects,x.matched,x.problem]),[['branch-occurrence',3,3,0],['call-occurrence',1,1,0],['reference-occurrence',4,4,0],['condition-read',3,3,0],['sensitive-operation',0,0,0]]);
 // The two sides are compared: an occurrence only one side has is a problem, in either direction.
 const rec=result.recs.get('src/x.mjs');
 const facts=eslintFacts('src/x.mjs',fs.readFileSync(path.join(root,'src/x.mjs'),'utf8'));
 const babel={branch:new Map(),call:new Map(),reference:new Map(),read:new Map()};
 for(const r of result.rows.filter(x=>x.status==='matched'))babel[{'condition-read':'read'}[r.check]??r.check.split('-')[0]].set(r.key,{line:r.line});
 const [dropped]=[...babel.branch.keys()];
 babel.branch.delete(dropped);
 babel.call.set('0:1',{line:1});
 const rows=fileBranches(rec,facts,babel).rows.filter(x=>x.status==='problem');
 assert.deepEqual(rows.map(x=>[x.check,x.key,x.detail]).sort(),[['branch-occurrence',dropped,'ESLint の code path にあるが、Babel では数えていない'],['call-occurrence','0:1','Babel では数えたが、ESLint の code path に無い']]);
 // The tally adds up, and a problem can be excused only by a comment above it; one that excuses nothing is stale.
 fs.writeFileSync(path.join(root,'src/y.mjs'),['// code-graph-allow(branch-occurrence): read by hand','x;','// code-graph-gap(call-occurrence): fixed in #1','y;','// code-graph-allow(reference-occurrence): nothing here','z;','// code-graph-gap(call-occurrence): no issue','w;',''].join('\n'));
 const problems=[{check:'branch-occurrence',file:'src/y.mjs',line:2,status:'problem'},{check:'call-occurrence',file:'src/y.mjs',line:4,status:'problem'},{check:'call-occurrence',file:'src/y.mjs',line:8,status:'problem'}];
 const findings=applyExceptions(root,problems,['src/y.mjs']);
 assert.deepEqual(problems.map(x=>x.status),['excluded','known','problem']);
 assert.deepEqual(findings.map(f=>[f.check,f.line]),[['stale-exception',5],['malformed-exception',7]]);
 assert.deepEqual(tally(problems).map(x=>[x.check,x.subjects,x.matched,x.problem,x.known,x.excluded]),[['branch-occurrence',1,0,0,0,1],['call-occurrence',2,0,1,1,0],['reference-occurrence',0,0,0,0,0],['condition-read',0,0,0,0,0],['sensitive-operation',0,0,0,0,0]]);
});

test('a function the two parsers disagree on fails the build, not skipped',t=>{
 const root=repo(t,{'src/x.mjs':'export function f(){ return 1; }\n'});
 const result=build(root);
 const rec=result.recs.get('src/x.mjs');
 const facts=eslintFacts('src/x.mjs','export function f(){ return 1; }\n');
 const moved={...facts,paths:facts.paths.map(p=>p.origin==='function'?{...p,start:p.start+1}:p)};
 assert.throws(()=>fileBranches(rec,moved,{branch:new Map(),call:new Map(),reference:new Map(),read:new Map()}),/当たる関数の点が無い/);
});

test('the cache by file hash gives the same graph; the extractor output has the code graph shape and merges with the function graph',t=>{
 const root=repo(t,{'src/x.mjs':'export function f(a){ try { return a ? g() : 0; } catch { return 1; } }\nfunction g(){ return 2; }\n'});
 const cacheDir=tempDir('asc-branch-cfg-cache-');
 t.after(()=>fs.rmSync(cacheDir,{recursive:true,force:true}));
 const fresh=build(root),first=branchGraph(root,{cacheDir}),second=branchGraph(root,{cacheDir});
 assert.deepEqual(second.stats,{hits:1,misses:0});
 assert.deepEqual(first.stats,{hits:0,misses:1});
 const text=r=>JSON.stringify(extractorOutput(r));
 assert.equal(text(second),text(fresh));
 assert.equal(text(first),text(fresh));
 const output=extractorOutput(fresh);
 assert.deepEqual(outputErrors(output),[]);
 const graph=inspect(merge([functionOutput(staticGraph(root)),output]),[]);
 assert.deepEqual(graph.findings.filter(f=>f.status==='problem').map(f=>`${f.check} ${f.node}`),[]);
 const cli=spawnSync(process.execPath,[path.join(ROOT,'scripts/branch-cfg.mjs'),'extract',root],{encoding:'utf8'});
 assert.equal(cli.status,0,cli.stderr);
 assert.deepEqual(JSON.parse(cli.stdout).nodes.map(n=>n.id).sort(),output.nodes.map(n=>n.id).sort());
});

test('countsAt gives the count of the innermost range around each position',()=>{
 const ranges=[[0,100,5],[10,20,0],[30,60,2],[40,50,1]];
 assert.deepEqual([...countsAt(ranges,[5,10,19,20,45,55,99,100])],[[5,5],[10,0],[19,0],[20,5],[45,1],[55,2],[99,5],[100,0]]);
});

test('V8: the arms each test file ran, over all its processes; what V8 ran that the graph lacks fails',async t=>{
 const root=repo(t,{
  'src/v.mjs':[
   "export function pick(x){ if(x>0){ return 'pos'; } return x===0?'zero':'neg'; }",
   "export function guard(f){ try { return f(); } catch { return 'caught'; } }",
   "export function opt(o){ return o?.v ?? 'none'; }",
   // V8 starts a range after each await (when it runs a different number of times): no branch the graph lacks.
   "export async function later(p){ const v=await p; await p; if(v) return 1; return 0; }",
   // In the middle of a statement, V8 starts the range at the end of the await.
   "function g(x){ return x; }","function h(){ return 1; }",
   "export async function mid(p){ const x=g(await p)+h(); return x; }",
   // A case the value does not select still runs when the case before it falls through.
   "export function fall(){ let x=0; switch(1){ case 1: x++; case 2: x++; } return x; }",''].join('\n'),
  'bin/c.mjs':"import {pick} from '../src/v.mjs';\nconsole.log(pick(Number(process.argv[2])));\n",
  'test/test_v.mjs':[
   "import test from 'node:test';import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';",
   "import {pick,guard,opt,later,mid,fall} from '../src/v.mjs';",
   "test('mid',async ()=>{assert.equal(await mid(Promise.resolve(1)),2);await assert.rejects(mid(Promise.reject(Error('x'))));});",
   "test('fall',()=>{assert.equal(fall(),2);});",
   // Once the await throws: the code after it runs fewer times than the function, so V8 shows its range.
   "test('later',async ()=>{assert.equal(await later(Promise.resolve(1)),1);await assert.rejects(later(Promise.reject(Error('x'))));});",
   "test('pick',()=>{assert.equal(pick(1),'pos');});",
   "test('guard',()=>{assert.equal(guard(()=>{throw Error('x');}),'caught');});",
   "test('opt',()=>{assert.equal(opt(null),'none');});",
   // Two processes: one runs the conditional's then (with the count of its function: V8 leaves that range out), the other
   // its else. Summed by range, the then would read 0; read per process, both ran.
   "test('child',()=>{for(const a of ['0','-1']){const r=spawnSync(process.execPath,['bin/c.mjs',a],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);}});",''].join('\n'),
 });
 const blocksDir=tempDir('asc-branch-cfg-blocks-');
 t.after(()=>fs.rmSync(blocksDir,{recursive:true,force:true}));
 const record=await measure(root,{files:['test/test_v.mjs'],jobs:1,timeoutSeconds:120,blocksDir});
 assert.equal(record.runs[0].exit,0);
 const result=build(root);
 const measured=measuredArms(result,record);
 assert.deepEqual(measured.findings,[]);
 assert(measured.checked>0);
 const ran=new Set(measured.edges.filter(e=>e.from==='test:test/test_v.mjs').map(e=>e.to.replace('arm:src/v.mjs#','')));
 const pickIf=`pick@if:${H('x>0')}`,pickCond=`pick@conditional:${H("x===0")}`,tr=`guard@try:${H('')}`,chain=`opt@optional:${H('o')}`,nullish=`opt@logical:${H('o?.v')}`;
 for(const arm of [`${pickIf}/then`,`${pickIf}/else`,`${pickCond}/then`,`${pickCond}/else`,`${tr}/catch`,`${chain}/short`,`${nullish}/right`])assert(ran.has(arm),`${arm} ran: ${[...ran].join(', ')}`);
 // o?.v was never read (o is null), and ?? 's short side cannot be counted: its condition may throw.
 assert(!ran.has(`${chain}/continue`));
 assert(!ran.has(`${nullish}/short`));
 // The cross-check has teeth: take the conditional out, make the catch unreachable, take its exception edges away.
 const part=result.perFile.get('src/v.mjs');
 const without=(change)=>{const saved={branches:part.branches,throwEdges:part.throwEdges};change();const out=measuredArms(result,record).findings.map(f=>f.check);Object.assign(part,saved);return out;};
 assert(without(()=>{part.branches=part.branches.filter(b=>b.kind!=='conditional');}).includes('v8-unexplained-block'));
 assert(without(()=>{part.branches=part.branches.map(b=>b.kind==='try'?{...b,arms:b.arms.map(a=>({...a,reachable:false}))}:b);}).includes('v8-ran-unreachable-arm'));
 assert(without(()=>{part.throwEdges=[];}).includes('v8-catch-without-throw-edge'));
 // An arm V8 ran that a lexical constant says is not taken: the value was read wrong.
 assert(without(()=>{part.branches=part.branches.map(b=>b.id.endsWith(pickIf)?{...b,decided:{value:'false',label:'else'},arms:b.arms.map(a=>({...a,taken:a.label==='else'}))}:b);}).includes('v8-ran-not-taken-arm'));
 // A file changed after it was measured is not read with the old offsets.
 fs.appendFileSync(path.join(root,'src/v.mjs'),'\n');
 const stale=measuredArms(build(root),record);
 assert.deepEqual([...new Set(stale.findings.map(f=>f.check))],['stale-measurement']);
 assert(!stale.edges.some(e=>e.to.startsWith('arm:src/v.mjs#')));
});

// ---- The values: what each condition reads, the lexical constants, the calls of each arm, the operations.
/** The def-use edges and each branch's inputs, the file part of the IDs left out. */
const readLines=(result,file='src/x.mjs')=>allLines(result,file).filter(l=>/^(reads_def|may_read_def) /.test(l));
const inputsOf=(result,file='src/x.mjs')=>Object.fromEntries(result.nodes.filter(n=>n.kind==='branch').map(n=>[n.id.replace(`branch:${file}#`,''),n.props.inputs]));

test('ground truth: each condition reads its definitions — parameter, lexical value, call result, other local, capture, import, global, unknown',t=>{
 const result=build(repo(t,{'src/x.mjs':[
  "import {join as j} from 'node:path';",
  'const TOP=1;',
  'export function f(a,b=2){',
  '  const c=3;',
  '  const d=g();',
  '  let e=a; e=b;',
  '  if(a&&c) return 1;',
  '  if(d>TOP) return j(d);',
  '  if(e) return e;',
  '  if(j&&undefined&&zz) return 0;',
  '  return b;',
  '}',
  'function g(){ return 0; }',''].join('\n')}));
 const ifAC=`f@if:${H('a&&c')}`,andA=`f@logical:${H('a')}`,ifD=`f@if:${H('d>TOP')}`,ifE=`f@if:${H('e')}`,ifJ=`f@if:${H('j&&undefined&&zz')}`,andJU=`f@logical:${H('j&&undefined')}`,andJ=`f@logical:${H('j')}`;
 assert.deepEqual(readLines(result),[
  `reads_def branch:${ifAC} -> def:f@a`,`reads_def branch:${ifAC} -> def:f@c`,
  `reads_def branch:${andA} -> def:f@a`,
  `reads_def branch:${ifD} -> def:f@d`,`reads_def branch:${ifD} -> def:<module>@TOP`,
  // Two writes to e: either may be the value read.
  `may_read_def branch:${ifE} -> def:f@e`,`may_read_def branch:${ifE} -> def:f@e~2`,
  `reads_def branch:${ifJ} -> def:<module>@j`,`reads_def branch:${andJU} -> def:<module>@j`,`reads_def branch:${andJ} -> def:<module>@j`,
 ].sort());
 assert.deepEqual(inputsOf(result),{[`f@default:${H('b')}`]:'',[ifAC]:'literal param',[andA]:'param',[ifD]:'call capture',[ifE]:'local',[ifJ]:'capture global unknown',[andJU]:'capture global',[andJ]:'capture'});
 const defs=Object.fromEntries(result.nodes.filter(n=>n.kind==='def').map(n=>[n.id.replace('def:src/x.mjs#',''),n.props.source]));
 assert.deepEqual(defs,{'f@a':'param','f@c':'literal','f@d':'call','f@e':'local','f@e~2':'local','<module>@TOP':'literal','<module>@j':'import'});
 // The reads are counted on both sides; a name no declaration gives is unsure, not linked.
 const reads=result.tally.find(x=>x.check==='condition-read');
 assert.deepEqual([reads.subjects,reads.matched,reads.problem,reads.unsure],[12,11,0,1]);
 assert.deepEqual(result.rows.filter(r=>r.check==='condition-read'&&r.status==='unsure').map(r=>r.name),['zz']);
});

test('one change to the source changes the def-use edge it should: a renamed parameter, a definition moved out of the function, a second write',t=>{
 const one=text=>readLines(build(repo(t,{'src/x.mjs':text})));
 const ifX=`f@if:${H('x')}`;
 assert.deepEqual(one('export function f(x){ if(x) return 1; }\n'),[`reads_def branch:${ifX} -> def:f@x`]);
 const ifY=`f@if:${H('y')}`;
 assert.deepEqual(one('export function f(y){ if(y) return 1; }\n'),[`reads_def branch:${ifY} -> def:f@y`]);
 // Moved out of the function: the same name is now a capture (still the only definition).
 const moved=build(repo(t,{'src/x.mjs':'const x=g();\nexport function f(){ if(x) return 1; }\nfunction g(){}\n'}));
 assert.deepEqual(readLines(moved),[`reads_def branch:${ifX} -> def:<module>@x`]);
 assert.equal(moved.nodes.find(n=>n.id===`branch:src/x.mjs#${ifX}`).props.inputs,'capture');
 assert.deepEqual(one('export function f(x){ x=x+1; if(x) return 1; }\n'),[`may_read_def branch:${ifX} -> def:f@x`,`may_read_def branch:${ifX} -> def:f@x~2`]);
 // A write from a function inside makes a definition there: a capture the outer condition may read.
 const closure=build(repo(t,{'src/x.mjs':'export function f(){ let x=0; const set=()=>{x=1;}; set(); if(x) return 1; }\n'}));
 assert.deepEqual(readLines(closure),[`may_read_def branch:${ifX} -> def:f/set@x`,`may_read_def branch:${ifX} -> def:f@x`]);
 assert.equal(closure.nodes.find(n=>n.id===`branch:src/x.mjs#${ifX}`).props.inputs,'capture literal');
});

test('ground truth: a condition that is a lexical constant of its function takes one arm (goes_to); anything else stays may',t=>{
 const text=[
  'export function s(x){',
  '  const ON=false;',
  "  const MODE='a';",
  '  if(ON) x=1;',
  "  const y=MODE==='a'?1:2;",
  '  const z=x??(ON||MODE);',
  "  switch(MODE){ case 'b': x=2; case 'a': x=3; break; default: x=4; }",
  '  let L=true;',
  '  if(L) x=5;',
  '  if(`${MODE}-${1+1}`==="a-2"&&!undefined) x=6;',
  '  return y+z;',
  '}',
  'const OUT=true;',
  'export function t(){ if(OUT) return 1; return 0; }',''].join('\n');
 const result=build(repo(t,{'src/x.mjs':text}));
 const ifOn=`s@if:${H('ON')}`,cond=`s@conditional:${H("MODE==='a'")}`,nn=`s@logical:${H('x')}`,or=`s@logical:${H('ON')}`,sw=`s@switch:${H('MODE')}`,ifL=`s@if:${H('L')}`,tpl='`${MODE}-${1+1}`==="a-2"&&!undefined',ifT=`s@if:${H(tpl)}`,andT=`s@logical:${H('`${MODE}-${1+1}`==="a-2"')}`,ifOut=`t@if:${H('OUT')}`;
 const go=lines(result).filter(l=>/^(may_)?go(es)?_to/.test(l));
 const may=(b,...arms)=>arms.map(a=>`may_go_to branch:${b} -> arm:${b}/${a}`);
 assert.deepEqual(go,[
  `goes_to branch:${ifOn} -> arm:${ifOn}/else`,
  `goes_to branch:${cond} -> arm:${cond}/then`,
  ...may(nn,'right','short'),
  `goes_to branch:${or} -> arm:${or}/right`,
  `goes_to branch:${sw} -> arm:${sw}/case:${H("'a'")}`,
  ...may(ifL,'then','else'),
  `goes_to branch:${ifT} -> arm:${ifT}/then`,`goes_to branch:${andT} -> arm:${andT}/right`,
  // A const of another function (a capture) is not read: may.
  ...may(ifOut,'then','else'),
 ].sort());
 const props=id=>result.nodes.find(n=>n.id===id).props;
 assert.equal(props(`branch:src/x.mjs#${ifOn}`).value,'false');
 assert.equal(props(`branch:src/x.mjs#${sw}`).value,'"a"');
 assert.equal(props(`branch:src/x.mjs#${ifL}`).value,'');
 assert.equal(props(`arm:src/x.mjs#${ifOn}/then`).taken,false);
 assert.equal(props(`arm:src/x.mjs#${ifOn}/else`).taken,true);
 // The arm not taken is still reachable in the code path (reachable is the control flow's, not the value's).
 assert.equal(props(`arm:src/x.mjs#${ifOn}/then`).reachable,true);
 assert.equal(props(`arm:src/x.mjs#${ifL}/then`).taken,undefined);
 // One change: the constant flipped, the const made a let, the const moved out of the function.
 const goOf=(src,b)=>lines(build(repo(t,{'src/x.mjs':src}))).filter(l=>l.includes(`branch:${b} ->`)&&/go(es)?_to/.test(l));
 const ifOnly=`k@if:${H('ON')}`;
 assert.deepEqual(goOf('export function k(){ const ON=false; if(ON) return 1; }\n',ifOnly),[`goes_to branch:${ifOnly} -> arm:${ifOnly}/else`]);
 assert.deepEqual(goOf('export function k(){ const ON=true; if(ON) return 1; }\n',ifOnly),[`goes_to branch:${ifOnly} -> arm:${ifOnly}/then`]);
 assert.deepEqual(goOf('export function k(){ let ON=false; if(ON) return 1; }\n',ifOnly),may(ifOnly,'else','then'));
 assert.deepEqual(goOf('const ON=false;\nexport function k(){ if(ON) return 1; }\n',ifOnly),may(ifOnly,'else','then'));
 // A switch with a case that is not a constant before the match is not decided.
 const sw2=`k@switch:${H('1')}`;
 assert.deepEqual(goOf('export function k(y){ switch(1){ case y: return 0; case 1: return 1; } }\n',sw2),may(sw2,'case:'+H('1'),'case:'+H('y'),'none'));
 assert.deepEqual(goOf('export function k(y){ switch(1){ case 0: return 0; case y: return 1; } }\n',sw2),may(sw2,'case:'+H('0'),'case:'+H('y'),'none'));
 assert.deepEqual(goOf('export function k(){ switch(1){ case 0: return 0; } }\n',sw2),[`goes_to branch:${sw2} -> arm:${sw2}/none`]);
});

test('ground truth: the calls in each arm, and the operations of the label set read through the binding, not the name',t=>{
 const text=[
  "import fs from 'node:fs';",
  "import {rmSync as remove} from 'node:fs';",
  "import * as cp from 'node:child_process';",
  'export function c(p,force,name){',
  "  if(!force) return log('skip');",
  "  if(p.tmp){ remove(p.dir); fs.promises.rm(p.x); } else { cp.spawnSync('git',['status']); }",
  '  const {unlinkSync}=fs; unlinkSync(p.f);',
  '  fs.chmodSync(p.f,0o600);',
  '  fetch(p.url);',
  '  const r=fs.rmSync;',
  '  fs[name](p);',
  '  return [cp,r].length;',
  '}',
  'function log(){}',
  // A parameter that shadows the import is not the import.
  'export function d(remove){ remove(1); }',
  "export function e(){ fs.rmSync('/tmp/x'); }",''].join('\n');
 const result=build(repo(t,{'src/x.mjs':text}));
 const arm=id=>result.nodes.find(n=>n.id===`arm:src/x.mjs#${id}`).props;
 const not=`c@if:${H('!force')}`,tmp=`c@if:${H('p.tmp')}`;
 assert.deepEqual([arm(`${not}/then`).calls,arm(`${not}/then`).ops],['log','']);
 assert.deepEqual([arm(`${not}/else`).calls,arm(`${not}/else`).ops],['','']);
 assert.deepEqual([arm(`${tmp}/then`).calls,arm(`${tmp}/then`).ops],['remove fs.promises.rm','delete']);
 assert.deepEqual([arm(`${tmp}/else`).calls,arm(`${tmp}/else`).ops],['cp.spawnSync','external']);
 const ops=result.rows.filter(r=>r.check==='sensitive-operation');
 assert.deepEqual(ops.map(r=>[r.line,r.status,r.detail]),[
  [6,'matched','delete remove'],[6,'matched','delete fs.promises.rm'],[6,'matched','external cp.spawnSync'],
  [7,'matched','delete unlinkSync'],[8,'matched','permission fs.chmodSync'],[9,'matched','external fetch'],
  [10,'unsure','fs.rmSync を値として使う（後で呼ぶかもしれない）'],[11,'unsure','fs の名前を計算で選ぶ（fs[name]）'],[12,'unsure','child_process を値として使う（呼ぶ名前を読まない）'],
  [16,'matched','delete fs.rmSync'],
 ]);
 const t1=result.tally.find(x=>x.check==='sensitive-operation');
 assert.deepEqual([t1.subjects,t1.matched,t1.unsure,t1.problem],[10,7,3,0]);
 // The guards: the branches before each operation with an arm that passes to it and one that does not.
 const g=guardReport(result,{runs:[],findings:[],edges:[]});
 const guards=g.operations.map(o=>`${o.line} ${o.callee}: ${o.guards.map(x=>`${x.branch.replace('branch:src/x.mjs#','')} pass ${x.pass.map(a=>a.split('/').at(-1)).join(',')}`).join('; ')}`);
 assert.deepEqual(guards,[
  `6 remove: ${not} pass else; ${tmp} pass then`,`6 fs.promises.rm: ${not} pass else; ${tmp} pass then`,`6 cp.spawnSync: ${not} pass else; ${tmp} pass else`,
  `7 unlinkSync: ${not} pass else`,`8 fs.chmodSync: ${not} pass else`,`9 fetch: ${not} pass else`,'16 fs.rmSync: ',
 ]);
 assert.deepEqual(g.operations.map(o=>`${o.line} ${o.callee} ${o.check}`),['6 remove matched','6 fs.promises.rm matched','6 cp.spawnSync matched','7 unlinkSync matched','8 fs.chmodSync matched','9 fetch matched','16 fs.rmSync unchecked']);
 assert.deepEqual(g.unchecked.map(o=>o.line),[16]);
 assert.equal(g.measured,false);
 assert(g.passing.every(p=>p.state==='unmeasured'));
 // With a measurement: an arm a test ran is run; the others that pass to an operation are reported.
 const ranElse=`arm:src/x.mjs#${not}/else`;
 const m=guardReport(result,{runs:[{}],findings:[],edges:[{to:ranElse}]});
 assert(m.passing.filter(p=>p.arm===ranElse).every(p=>p.state==='run'));
 assert.deepEqual([...new Set(m.untested.map(p=>`${p.arm.split('/').at(-1)} ${p.state}`))].sort(),['else not-run','then not-run']);
 // One change: without the early return, the operations after it lose that guard.
 const without=build(repo(t,{'src/x.mjs':text.replace("  if(!force) return log('skip');\n",'')}));
 assert(guardReport(without,{runs:[],findings:[],edges:[]}).operations.every(o=>o.guards.every(x=>!x.branch.includes(H('!force')))));
 assert.deepEqual(guardReport(without,{runs:[],findings:[],edges:[]}).operations.map(o=>`${o.callee} ${o.check}`),['remove matched','fs.promises.rm matched','cp.spawnSync matched','unlinkSync unchecked','fs.chmodSync unchecked','fetch unchecked','fs.rmSync unchecked']);
 // A constant condition checks nothing: it is not a guard.
 const constant=build(repo(t,{'src/x.mjs':"import fs from 'node:fs';\nexport function k(){ const DRY=false; if(DRY) return; fs.rmSync('x'); }\n"}));
 assert.deepEqual(guardReport(constant,{runs:[],findings:[],edges:[]}).unchecked.map(o=>o.callee),['fs.rmSync']);
});

test('the guards of an operation in a catch and in a callback: the branches before the try, and before the place the callback is made',t=>{
 const result=build(repo(t,{'src/x.mjs':[
  "import fs from 'node:fs';",
  'export function a(p,ok){ if(!ok) return; try { g(); } catch { fs.rmSync(p); } }',
  'export function b(list,ok){ if(!ok) return; list.forEach(x=>{ if(x) fs.unlinkSync(x); }); }',
  'function g(){}',''].join('\n')}));
 const g=guardReport(result,{runs:[],findings:[],edges:[]});
 assert.deepEqual(g.operations.map(o=>[o.callee,o.guards.map(x=>`${x.branch.replace('branch:src/x.mjs#','')}${x.closure?' (closure)':''} pass ${x.pass.map(a=>a.split('/').at(-1)).join(',')}`)]),[
  ['fs.rmSync',[`a@if:${H('!ok')} pass else`]],
  ['fs.unlinkSync',[`b/forEach:arg@if:${H('x')} pass then`,`b@if:${H('!ok')} (closure) pass else`]],
 ]);
 assert.deepEqual(g.operations.map(o=>[o.callee,o.check,o.dominators.map(d=>d.arm.replace('arm:src/x.mjs#',''))]),[
  ['fs.rmSync','matched',[`a@if:${H('!ok')}/else`]],
  ['fs.unlinkSync','matched',[`b/forEach:arg@if:${H('x')}/then`,`b@if:${H('!ok')}/else`]],
 ]);
 assert.deepEqual(g.unchecked,[]);
});

test('review fixes: def ordinals count every definition; a hoisted function is made where its function starts; every binding form of a module of the table; a loop is not a check',t=>{
 // The ordinal counts the definitions no condition reads: a read added elsewhere does not move an ID.
 const outer=`f@if:${H('x')}`;
 assert.deepEqual(readLines(build(repo(t,{'src/x.mjs':'export function f(a){ for(const x of a){} const x=g(); if(x) return 1; }\nfunction g(){}\n'}))),[`reads_def branch:f@for-of:${H('a')} -> def:f@a`,`reads_def branch:${outer} -> def:f@x~2`]);
 const more=readLines(build(repo(t,{'src/x.mjs':'export function f(a){ for(const x of a){ if(x) break; } const x=g(); if(x) return 1; }\nfunction g(){}\n'})));
 assert(more.includes(`reads_def branch:${outer}~2 -> def:f@x~2`),more.join('\n'));
 assert(more.includes(`reads_def branch:${outer} -> def:f@x`),more.join('\n'));
 const report=text=>guardReport(build(repo(t,{'src/x.mjs':text})),{runs:[],findings:[],edges:[]});
 // A function declaration is hoisted: a check written before it does not guard what it does.
 assert.deepEqual(report("import fs from 'node:fs';\nexport function a(p,ok){ clean(); if(!ok) return; function clean(){ fs.rmSync(p); } }\n").unchecked.map(o=>o.callee),['fs.rmSync']);
 // A function expression made after the check is guarded by it (it may be called later).
 assert.deepEqual(report("import fs from 'node:fs';\nexport function a(p,ok){ if(!ok) return; const clean=()=>fs.rmSync(p); clean(); }\n").unchecked,[]);
 // A loop over a list is not a check.
 assert.deepEqual(report("import fs from 'node:fs';\nexport function e(list){ for(const f of list) fs.rmSync(f); }\n").unchecked.map(o=>o.callee),['fs.rmSync']);
 // Every form that binds a module of the table is read, or unsure: never silent.
 const result=build(repo(t,{'src/x.mjs':[
  "import fs,{promises as fsp} from 'node:fs';",
  'export function m(x,c,u){',
  '  fsp.rm(x);',
  '  const {promises}=fs; promises.unlink(x);',
  "  const cp=require('node:child_process'); cp.execSync(c);",
  '  globalThis.fetch(u); globalThis.process.kill(1);',
  '}',''].join('\n')}));
 assert.deepEqual(result.rows.filter(r=>r.check==='sensitive-operation').map(r=>[r.status,r.detail]),[
  ['matched','delete fsp.rm'],['matched','delete promises.unlink'],['unsure','child_process を呼び出しの引数に渡す（読み込むなら、使う名前を読まない）'],['matched','external globalThis.fetch'],['matched','external globalThis.process.kill'],
 ]);
 // Whatever loads a module of the table by its name, and any use of globalThis or process that may take an operation,
 // is unsure; names that are not in the table (constructor, toString, env) are not operations.
 const loaders=build(repo(t,{'src/x.mjs':[
  "import {createRequire} from 'node:module';",
  'const req=createRequire(import.meta.url);',
  'export function m(c,u,p,k){',
  "  req('node:child_process').execSync(c);",
  "  createRequire(import.meta.url)('child_process');",
  "  process.getBuiltinModule('node:fs').rmSync(p);",
  '  const {fetch}=globalThis; fetch(u);',
  '  const f=globalThis.fetch; f(u);',
  '  globalThis[k](u); process[k](1);',
  '  const {kill}=process; const {env}=process;',
  "  fs.constructor; process.constructor; ({}).toString('constructor');",
  '  return [process,env];',
  '}',''].join('\n')}));
 assert.deepEqual(loaders.rows.filter(r=>r.check==='sensitive-operation').map(r=>[r.line,r.status,r.detail]),[
  [4,'unsure','child_process を呼び出しの引数に渡す（読み込むなら、使う名前を読まない）'],
  [5,'unsure','child_process を呼び出しの引数に渡す（読み込むなら、使う名前を読まない）'],
  [6,'unsure','fs を呼び出しの引数に渡す（読み込むなら、使う名前を読まない）'],
  [7,'unsure','globalThis を値として使う（呼ぶ名前を読まない）'],
  [8,'unsure','globalThis.fetch を値として使う（後で呼ぶかもしれない）'],
  [9,'unsure','globalThis の名前を計算で選ぶ（globalThis[k]）'],[9,'unsure','process の名前を計算で選ぶ（process[k]）'],
  [10,'unsure','process を分割代入で取り出す（{kill}）'],
  [12,'unsure','process を値として使う（呼ぶ名前を読まない）'],
 ]);
 // A function declared in a block is made where the block starts: the branch around the block guards it.
 assert.deepEqual(report("import fs from 'node:fs';\nexport function a(p,ok){ if(ok){ function clean(){ fs.rmSync(p); } clean(); } }\n").unchecked,[]);
});

test('a function declaration is made where the scope that holds its name starts: a switch after its discriminant, the module for export, the block it is in',t=>{
 const report=text=>guardReport(build(repo(t,{'src/x.mjs':`import fs from 'node:fs';\n${text}`})),{runs:[],findings:[],edges:[]});
 const checks=r=>r.operations.map(o=>`${o.line} ${o.check} guards ${o.guards.length}`);
 // A case is not entered before its function is made: the cases are one scope, made after the discriminant.
 assert.deepEqual(checks(report("export function a(m,p){ switch(m){ case 'x': return run(); default: function run(){ fs.rmSync(p); } } }\n")),['2 unchecked guards 0']);
 assert.deepEqual(checks(report("export function a(m,p){ switch(m){ case 'x': return run(); case 'y': function run(){ fs.rmSync(p); } } }\n")),['2 unchecked guards 0']);
 // In a block of its own in a case, it is made when that block is entered: the case guards it.
 assert.deepEqual(checks(report("export function a(m,p){ switch(m){ case 'x': { function run(){ fs.rmSync(p); } return run(); } } }\n")),['2 matched guards 1']);
 // export does not change where it is made: the module's start, before the check at the top of the module.
 const plain=report("let ready=false;\nif(!ready) throw Error('not ready');\nfunction f(p){ fs.rmSync(p); }\nexport {f};\n");
 const exported=report("let ready=false;\nif(!ready) throw Error('not ready');\nexport function f(p){ fs.rmSync(p); }\n");
 assert.deepEqual([checks(plain),checks(exported)],[['4 unchecked guards 0'],['4 unchecked guards 0']]);
 // A function expression made after the check at the top of the module is guarded by it.
 assert.deepEqual(checks(report("let ready=false;\nif(!ready) throw Error('not ready');\nexport const f=p=>fs.rmSync(p);\n")),['4 matched guards 1']);
 // Nested blocks: made where the innermost block around it is entered, after the check in the outer block.
 assert.deepEqual(checks(report("export function a(p,ok){ { if(!ok) return; { function g(){ fs.rmSync(p); } g(); } } }\n")),['2 matched guards 1']);
 assert.deepEqual(checks(report("export function a(p,ok){ { { function g(){ fs.rmSync(p); } g(); } if(!ok) return; } }\n")),['2 unchecked guards 0']);
});

test('an operation reached without a check: no arm of a check dominates it; a call on every way there makes it unsure, never matched',t=>{
 const report=text=>guardReport(build(repo(t,{'src/x.mjs':`import fs from 'node:fs';\n${text}\nfunction check(){}\n`})),{runs:[],findings:[],edges:[]});
 const one=text=>{const o=report(text).operations.at(-1);return [o.check,o.calls];};
 // Dominated: inside the arm, after an early return or throw, behind && and in a case.
 assert.deepEqual(one('export function a(p,ok){ if(ok){ fs.rmSync(p); } }'),['matched',[]]);
 assert.deepEqual(one('export function a(p,ok){ if(!ok) return; fs.rmSync(p); }'),['matched',[]]);
 assert.deepEqual(one("export function a(p,ok){ if(!ok) throw Error('no'); fs.rmSync(p); }"),['matched',[]]);
 assert.deepEqual(one('export function a(p,ok){ return ok && fs.rmSync(p); }'),['matched',[]]);
 assert.deepEqual(one('export function a(p,a1,b1){ if(!a1||!b1) return; fs.rmSync(p); }'),['matched',[]]);
 assert.deepEqual(one('export function a(p,a1,b1){ if(a1||b1){ fs.rmSync(p); } }'),['matched',[]]);
 assert.deepEqual(one("export function a(p,m){ switch(m){ case 'x': fs.rmSync(p); } }"),['matched',[]]);
 // A way around the check: the check is on one way only, or both arms lead to the operation.
 assert.deepEqual(one('export function a(p,admin){ if (admin) check(); fs.rmSync(p); }'),['unchecked',[]]);
 assert.deepEqual(one('export function a(p,ok){ if(ok){ p=1; } else { p=2; } fs.rmSync(p); }'),['unchecked',[]]);
 assert.deepEqual(one('export function a(p,a1,b1){ const ok=a1&&b1; fs.rmSync(p); }'),['unchecked',[]]);
 assert.deepEqual(one('export function a(p,a1,b1){ if(a1&&b1) p=1; fs.rmSync(p); }'),['unchecked',[]]);
 // A fallthrough reaches the next case without its test: that case does not dominate.
 assert.deepEqual(one("export function a(p,m){ switch(m){ case 'x': p=1; case 'y': fs.rmSync(p); } }"),['unchecked',[]]);
 // A call whose callee is not read may check (it may throw): unsure, with the calls named.
 assert.deepEqual(one('export function a(p){ check(p); fs.rmSync(p); }'),['unsure',['check']]);
 assert.deepEqual(one('export function a(p){ fs.rmSync(check(p)); }'),['unsure',['check']]);
 assert.deepEqual(one('export function a(p,admin){ if(admin) check(); else check(); fs.rmSync(p); }'),['unsure',['check']]);
 // A call that runs after the operation, or one around it, does not.
 assert.deepEqual(one('export function a(p){ fs.rmSync(p); check(p); }'),['unchecked',[]]);
 assert.deepEqual(one('export function a(p,c){ return Promise.all([fs.promises.rm(p), c?.x]); }'),['unchecked',[]]);
 // A callback: the call it is passed to may check before calling it.
 assert.deepEqual(one('export function a(list){ list.forEach(f=>fs.rmSync(f)); }'),['unsure',['list.forEach']]);
 // An operation of the label set is not a check.
 assert.deepEqual(one('export function a(p){ fs.unlinkSync(p); fs.rmSync(p); }'),['unchecked',[]]);
});

test('the condition reads are counted on both sides: a read only one side has is a problem',t=>{
 const root=repo(t,{'src/x.mjs':'export function f(a,b){ if(a&&b.c) return 1; return 0; }\n'});
 const result=build(root);
 const rec=result.recs.get('src/x.mjs');
 const facts=eslintFacts('src/x.mjs',fs.readFileSync(path.join(root,'src/x.mjs'),'utf8'));
 const babel={branch:new Map(),call:new Map(),reference:new Map(),read:new Map()};
 for(const r of result.rows.filter(x=>x.status==='matched'&&x.check!=='sensitive-operation'))babel[{'condition-read':'read'}[r.check]??r.check.split('-')[0]].set(r.key,{line:r.line});
 assert.equal(babel.read.size,3);
 const [dropped]=[...babel.read.keys()];
 babel.read.delete(dropped);
 babel.read.set('if:0:1@0',{line:1});
 const rows=fileBranches(rec,facts,babel).rows.filter(x=>x.status==='problem');
 assert.deepEqual(rows.map(x=>[x.check,x.key,x.detail]).sort(),[['condition-read',dropped,'ESLint の code path にあるが、Babel では数えていない'],['condition-read','if:0:1@0','Babel では数えたが、ESLint の code path に無い']].sort());
});

test('CodeRabbit fixes: default as, a binding read while it is read, fs[\'promises\'], an operation placed after its arguments, unsure uses of source files only',t=>{
 const ops=text=>build(repo(t,{'src/x.mjs':text})).rows.filter(r=>r.check==='sensitive-operation').map(r=>[r.status,r.detail]);
 assert.deepEqual(ops("import {default as fs} from 'node:fs';\nexport function f(p){ fs.rmSync(p); }\n"),[['matched','delete fs.rmSync']]);
 assert.deepEqual(ops("import fs from 'node:fs';\nexport function f(file){ const p=fs['promises']; p.rm(file); }\n"),[['matched','delete p.rm']]);
 // Code that never runs may read a variable in its own initializer: it binds nothing, and the build does not fail.
 assert.deepEqual(ops("export function f(){ if(false){ const {x}=x; } }\n"),[]);
 // A call in an argument runs before the operation on every way: unsure; a way around it: unchecked.
 const check=text=>guardReport(build(repo(t,{'src/x.mjs':`import fs from 'node:fs';\n${text}\nfunction check(){}\n`})),{runs:[],findings:[],edges:[]}).operations.map(o=>[o.check,o.calls]);
 assert.deepEqual(check('export function a(p,flag){ fs.rmSync(flag ? check(p) : check(p)); }'),[['unsure',['check']]]);
 assert.deepEqual(check('export function a(p,flag){ fs.rmSync(flag ? 1 : 2, check(p)); }'),[['unsure',['check']]]);
 assert.deepEqual(check('export function a(p,flag){ fs.rmSync(flag ? check(p) : 0); }'),[['unchecked',[]]]);
 // The report's unsure uses are those of source and entry files, like its operations.
 const root=repo(t,{'src/x.mjs':"import fs from 'node:fs';\nexport function f(p){ fs.rmSync(p); }\n",'test/test_x.mjs':"import fs from 'node:fs';\nexport const g=k=>fs[k];\n"});
 const result=build(root);
 assert.equal(result.rows.filter(r=>r.check==='sensitive-operation'&&r.status==='unsure').length,1);
 const text=report(result,{runs:[],findings:[],edges:[],checked:0});
 assert.match(text,/読めない使い方 0/);
 assert.match(text,/### 読めない使い方（0 件/);
});

test('a case the value does not select runs only by falling through from the case it selects',t=>{
 const falls=text=>build(repo(t,{'src/x.mjs':text})).perFile.get('src/x.mjs').branches.find(b=>b.kind==='switch').arms.filter(a=>a.taken===false&&a.label.startsWith('case')).map(a=>`${a.label.split(':')[0]}${a.condition??''} ${!!a.fallthrough}`);
 assert.deepEqual(falls('export function k(){ let x=0; switch(1){ case 1: x++; case 2: x++; case 3: x++; } return x; }\n'),['case2 true','case3 true']);
 // case 3 is fallen into only from case 2, which the value does not select.
 assert.deepEqual(falls('export function k(){ let x=0; switch(1){ case 1: break; case 2: x++; case 3: x++; } return x; }\n'),['case2 false','case3 false']);
});

test('a measurement that could not be read is unmeasured, never "no test ran it"',t=>{
 const result=build(repo(t,{'src/x.mjs':"import fs from 'node:fs';\nexport function c(p,ok){ if(ok) fs.rmSync(p); }\n"}));
 const states=m=>guardReport(result,m).passing.map(p=>p.state);
 const failed={check:'unmeasured-run',node:'test:test/test_x.mjs',file:'test/test_x.mjs',line:1,status:'unsure',detail:'x'};
 // Every run failed: no measurement.
 const none=guardReport(result,{runs:[],findings:[failed],edges:[],usable:0});
 assert.equal(none.measured,false);
 assert.deepEqual(states({runs:[],findings:[failed],edges:[],usable:0}),['unmeasured']);
 // One run read, another failed: an arm no test ran may be one the failed run ran.
 assert.deepEqual(states({runs:[],findings:[failed],edges:[],usable:1,incomplete:true}),['unmeasured']);
 // A file changed after a run measured it.
 assert.deepEqual(states({runs:[],findings:[],edges:[],usable:1,staleFiles:['src/x.mjs']}),['unmeasured']);
 // Every run read, no test ran the arm.
 assert.deepEqual(states({runs:[],findings:[],edges:[],usable:1}),['not-run']);
 assert.deepEqual(guardReport(result,{runs:[],findings:[],edges:[],usable:1}).untested.length,1);
 assert.match(report(result,{runs:[],findings:[failed],edges:[],usable:0,checked:0}),/未測定（測定はあるが、使える run が無い/);
});

test('a file no run has counts of is one no test ran only when it is as at the measured commit',t=>{
 const root=repo(t,{'src/a.mjs':'export const a=1;\n','src/b.mjs':"import fs from 'node:fs';\nexport function c(p,ok){ if(ok) fs.rmSync(p); }\n"});
 const git=(...args)=>assert.equal(spawnSync('git',['-c','user.name=t','-c','user.email=t@example.com',...args],{cwd:root}).status,0);
 git('add','-A');git('commit','-q','-m','x');
 const commit=spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).stdout.trim();
 const blocksDir=tempDir('asc-branch-cfg-blocks-');
 t.after(()=>fs.rmSync(blocksDir,{recursive:true,force:true}));
 const blocks=path.join(blocksDir,'r.json');
 fs.writeFileSync(blocks,JSON.stringify({schema:'fn-test-graph-blocks/v2',files:{'src/a.mjs':[]}}));
 const run={test:'test:test/test_a.mjs',file:'test/test_a.mjs',exit:0,processes:1,pass:1,fail:0,blocks,executed:[]};
 const states=record=>{const result=build(root);return guardReport(result,measuredArms(result,record)).passing.map(p=>p.state);};
 assert.deepEqual(states({runs:[run],commit,dirty:false}),['not-run']);
 // Measured on a dirty tree, or with no commit: whether b is as it was is not known.
 assert.deepEqual(states({runs:[run],commit,dirty:true}),['unmeasured']);
 assert.deepEqual(states({runs:[run],commit:null,dirty:false}),['unmeasured']);
 // A record that kept runs measured at an earlier commit (measure --update): those runs may lack b's counts.
 assert.deepEqual(states({runs:[run],commit,dirty:false,updated_from:{commit:null,kept:1}}),['unmeasured']);
 assert.deepEqual(states({runs:[run],commit,dirty:false,updated_from:{commit:null,kept:0}}),['not-run']);
 // Changed after the measurement.
 fs.appendFileSync(path.join(root,'src/b.mjs'),'// changed\n');
 assert.deepEqual(states({runs:[run],commit,dirty:false}),['unmeasured']);
});

test('a call that is certainly a built-in (a node: module through its binding, an ECMAScript global) is known: neither a check nor a call that may check',t=>{
 const report=(text,files={})=>guardReport(build(repo(t,{'src/x.mjs':`import fs from 'node:fs';\n${text}`,...files})),{runs:[],findings:[],edges:[]});
 const one=(text,files)=>{const o=report(text,files).operations.at(-1);return [o.check,o.calls];};
 const pre="import path from 'node:path';\nimport os from 'node:os';\n";
 // Built-ins before the operation and in its arguments: the way there has no check and no unread call.
 // (The member is written fs['mkdtempSync'] only so test_temp_dir's text check does not take this fixture for a test.)
 assert.deepEqual(one(`${pre}export function a(){ const d=fs['mkdtempSync'](path.join(os.tmpdir(),'x-')); fs.rmSync(d); }`),['unchecked',[]]);
 assert.deepEqual(one(`${pre}export function a(d){ fs.readFileSync(path.join(d,'x')); fs.rmSync(d); }`),['unchecked',[]]);
 assert.deepEqual(one(`${pre}export function a(d){ fs.rmSync(path.join(d,'x')); }`),['unchecked',[]]);
 assert.deepEqual(one("import {join as j} from 'node:path';\nimport * as p from 'node:path';\nexport function a(d){ const {resolve}=p; const x=JSON.parse(JSON.stringify(Object.entries({d}))); fs.rmSync(j(resolve(d),String(Math.max(1,x.length)),['a','b'].join('/'))); }"),['unchecked',[]]);
 assert.deepEqual(one("import {readFileSync} from 'fs';\nimport {promises as fsp} from 'node:fs';\nexport async function a(d){ await fs.promises.readFile(d); await fsp.stat(d); readFileSync(d); new Map(); Number(d); fs.rmSync(d); }"),['unchecked',[]]);
 // Not certainly a built-in: a function of the file or another module named join, a parameter named path, a method
 // of a value whose type is not read, a global the language does not define, a built-in given a function.
 assert.deepEqual(one('export function a(d){ join(d); fs.rmSync(d); }\nfunction join(){}'),['unsure',['join']]);
 assert.deepEqual(one("import {join} from './path.mjs';\nexport function a(d){ join(d); fs.rmSync(d); }",{'src/path.mjs':'export function join(){}\n'}),['unsure',['join']]);
 assert.deepEqual(one('export function a(path,d){ path.join(d); fs.rmSync(d); }'),['unsure',['path.join']]);
 assert.deepEqual(one("export function a(x,d){ x.join(','); fs.rmSync(d); }"),['unsure',['x.join']]);
 assert.deepEqual(one('export function a(d){ demand(d); console.log(d); fs.rmSync(d); }'),['unsure',['console.log','demand']]);
 assert.deepEqual(one('export async function a(d,ok){ await new Promise(r=>{ if(!ok) throw Error(); r(); }); fs.rmSync(d); }'),['unsure',['Promise']]);
 assert.deepEqual(one('export function a(d){ [d].forEach(check); fs.rmSync(d); }\nfunction check(){}'),['unsure',['[d].forEach']]);
 assert.deepEqual(one('export function a(d){ eval(d); fs.rmSync(d); }'),['unsure',['eval']]);
 // A built-in that may call a function given to it, however the function comes (an import, a parameter, a member, a
 // value): only a function listed as calling none, or arguments that are certainly not functions, are known.
 assert.deepEqual(one("import {assertAllowed} from './auth.mjs';\nexport function a(d){ [d].forEach(assertAllowed); fs.rmSync(d); }",{'src/auth.mjs':'export function assertAllowed(){}\n'}),['unsure',['[d].forEach']]);
 assert.deepEqual(one('export function a(cb,d){ Array.from([d],cb); fs.rmSync(d); }'),['unsure',['Array.from']]);
 assert.deepEqual(one('export function a(auth,d){ [d].forEach(auth.check); JSON.parse(d,auth.reviver); fs.rmSync(d); }'),['unsure',['JSON.parse','[d].forEach']]);
 assert.deepEqual(one('export async function a(d){ await Promise.all([d]); fs.rmSync(d); }'),['unsure',['Promise.all']]);
 assert.deepEqual(one("export function a(d,cb){ fs.readFile(d,cb); ['a','b'].join('/'); fs.rmSync(d); }"),['unsure',['fs.readFile']]);
 // A Node module other than the listed ones (it may emit to listeners or call what it is given) is not known.
 assert.deepEqual(one("import process from 'node:process';\nimport console from 'node:console';\nimport {setTimeout} from 'node:timers';\nexport function a(d){ process.emit('check'); console.log(d); setTimeout(1); fs.rmSync(d); }"),['unsure',['console.log','process.emit','setTimeout']]);
 // A call that throws to check is not known: assert, and fs's access (a permission check). Never matched either.
 assert.deepEqual(one("import assert from 'node:assert';\nexport function a(d){ assert(d); fs.rmSync(d); }"),['unsure',['assert']]);
 assert.deepEqual(one("import {strict} from 'node:assert';\nexport function a(d){ strict.ok(d); fs.rmSync(d); }"),['unsure',['strict.ok']]);
 assert.deepEqual(one("export function a(d){ fs.accessSync(d,fs.constants.W_OK); fs.rmSync(d); }"),['unsure',['fs.accessSync']]);
 assert.deepEqual(one("export function a(d){ fs.default.accessSync(d); fs.rmSync(d); }"),['unsure',['fs.default.accessSync']]);
 assert.deepEqual(one("import * as ns from 'node:fs';\nexport function a(d){ ns.default.promises.access(d); fs.rmSync(d); }"),['unsure',['ns.default.promises.access']]);
 // fs's functions are known by name only: cp and glob call the filter they are given.
 assert.deepEqual(one("export async function a(d,keep){ fs.cpSync(d,'x',{filter:keep}); fs.globSync(d,{exclude:keep}); await fs.promises.cp(d,'y',{filter:keep}); fs.rmSync(d); }"),['unsure',['fs.cpSync','fs.globSync','fs.promises.cp']]);
 assert.deepEqual(one("export function a(d){ fs.default.readFileSync(d); fs.rmSync(d); }"),['unchecked',[]]);
 // path, os and url are known by name too: a class's prototype method may call what it is given.
 assert.deepEqual(one("import url from 'node:url';\nimport {check} from './auth.mjs';\nexport function a(p,d){ url.URLSearchParams.prototype.forEach.call(p,check); fs.rmSync(d); }",{'src/auth.mjs':'export function check(){}\n'}),['unsure',['url.URLSearchParams.prototype.forEach.call']]);
 assert.deepEqual(one("import {URLSearchParams} from 'node:url';\nimport {check} from './auth.mjs';\nexport function a(p,d){ URLSearchParams.prototype.forEach.call(p,check); fs.rmSync(d); }",{'src/auth.mjs':'export function check(){}\n'}),['unsure',['URLSearchParams.prototype.forEach.call']]);
 assert.deepEqual(one("import path from 'node:path';\nimport {fileURLToPath} from 'node:url';\nimport {join} from 'node:path/posix';\nexport function a(d){ fs.rmSync(path.posix.join(join(d),fileURLToPath(d))); }"),['unchecked',[]]);
 assert.deepEqual(one("import {promises as fsp, access} from 'node:fs';\nexport async function a(d){ await fs.promises.access(d); await fsp.access(d); access(d,()=>{}); fs.rmSync(d); }"),['unsure',['access','fs.promises.access','fsp.access']]);
 // node:test is a built-in only with its prefix; a module that is not a built-in is not one.
 assert.deepEqual(one("import os from 'os';\nimport x from 'nodex';\nexport function a(d){ os.tmpdir(); x.join(d); fs.rmSync(d); }"),['unsure',['x.join']]);
});
