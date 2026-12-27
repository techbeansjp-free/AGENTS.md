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
import {applyExceptions,branchGraph,countsAt,extractorOutput,fileBranches,measuredArms,tally} from '../scripts/branch-cfg.mjs';
import {extractorOutput as functionOutput,staticGraph} from '../scripts/fn-test-graph.mjs';
import {measure} from '../scripts/fn-test-graph-measure.mjs';
import {inspect,merge,outputErrors} from '../src/code-graph.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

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
const lines=(result,file='src/x.mjs')=>result.edges.map(e=>`${e.kind} ${e.from.replace(`${file}#`,'')} -> ${e.to.replace(`${file}#`,'')}`).sort();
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
 assert.deepEqual(result.tally.map(x=>[x.check,x.subjects,x.matched,x.problem]),[['branch-occurrence',3,3,0],['call-occurrence',1,1,0],['reference-occurrence',4,4,0]]);
 // The two sides are compared: an occurrence only one side has is a problem, in either direction.
 const rec=result.recs.get('src/x.mjs');
 const facts=eslintFacts('src/x.mjs',fs.readFileSync(path.join(root,'src/x.mjs'),'utf8'));
 const babel={branch:new Map(),call:new Map(),reference:new Map()};
 for(const r of result.rows.filter(x=>x.status==='matched'))babel[r.check.split('-')[0]].set(r.key,{line:r.line});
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
 assert.deepEqual(tally(problems).map(x=>[x.check,x.subjects,x.matched,x.problem,x.known,x.excluded]),[['branch-occurrence',1,0,0,0,1],['call-occurrence',2,0,1,1,0],['reference-occurrence',0,0,0,0,0]]);
});

test('a function the two parsers disagree on fails the build, not skipped',t=>{
 const root=repo(t,{'src/x.mjs':'export function f(){ return 1; }\n'});
 const result=build(root);
 const rec=result.recs.get('src/x.mjs');
 const facts=eslintFacts('src/x.mjs','export function f(){ return 1; }\n');
 const moved={...facts,paths:facts.paths.map(p=>p.origin==='function'?{...p,start:p.start+1}:p)};
 assert.throws(()=>fileBranches(rec,moved,{branch:new Map(),call:new Map(),reference:new Map()}),/当たる関数の点が無い/);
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
   "export function opt(o){ return o?.v ?? 'none'; }",''].join('\n'),
  'bin/c.mjs':"import {pick} from '../src/v.mjs';\nconsole.log(pick(Number(process.argv[2])));\n",
  'test/test_v.mjs':[
   "import test from 'node:test';import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';",
   "import {pick,guard,opt} from '../src/v.mjs';",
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
 // A file changed after it was measured is not read with the old offsets.
 fs.appendFileSync(path.join(root,'src/v.mjs'),'\n');
 const stale=measuredArms(build(root),record);
 assert.deepEqual([...new Set(stale.findings.map(f=>f.check))],['stale-measurement']);
 assert(!stale.edges.some(e=>e.to.startsWith('arm:src/v.mjs#')));
});
