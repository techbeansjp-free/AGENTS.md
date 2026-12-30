/**
 * #2551 (#2550 phase 1): the rule graph (rules/asc-rule-graph.json) and its checker (scripts/rule-graph-check.mjs).
 * - The checker runs on the graph with the baseline: no new violation and no stale baseline entry, and every known
 *   label (A1–A4, B1–B4, C1–C4, X2, X3) is still found by a check (a pinned label nobody finds would pass vacuously).
 * - Each check is shown to fire on a small graph made for it (overlap at the boundary 2 of "<= 2" and ">= 2", a gap, an
 *   unreachable row, ...), so a check that never fires cannot pass here.
 * - The graph is compared with the code it claims to describe: reviewTransitions and MAX_RECHECKS, the merge-check items,
 *   outcomes and aggregation, the external-change hook on one example per form, the merge hooks on the actions they do
 *   not read, and the question disposition sets.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {runChecks,compareBaseline,DEFAULT_GRAPH,DEFAULT_BASELINE} from '../scripts/rule-graph-check.mjs';
import {reviewTransitions,transitionOf,MAX_RECHECKS,REVIEW_KINDS} from '../src/review-evidence.mjs';
import {externalChangeDecision} from '../src/external-change-guard.mjs';
import {mergeDecision,ghWriteDecision} from '../src/merge-guard.mjs';
import {mergeEvidenceDecision} from '../src/merge-evidence.mjs';
import {DECISIONS} from '../src/question-decisions.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const graph=JSON.parse(read(DEFAULT_GRAPH)),baseline=JSON.parse(read(DEFAULT_BASELINE));
const variable=id=>graph.variables.find(v=>v.id===id);
const holds=([v,op,value],a)=>{const x=a[v],c=typeof value==='string'&&graph.constants[value]?graph.constants[value].value:value;
 return {eq:x===c,ne:x!==c,in:Array.isArray(c)&&c.includes(x),nin:Array.isArray(c)&&!c.includes(x),le:x<=c,lt:x<c,ge:x>=c,gt:x>c}[op];};
const matches=(when,a)=>when.every(c=>holds(c,a));
function winner(rows,a){const hit=rows.filter(r=>matches(r.when,a));if(!hit.length)return [];const top=Math.max(...hit.map(r=>r.priority));return hit.filter(r=>r.priority===top);}
const node=id=>graph.nodes.find(n=>n.id===id),json=JSON.stringify;

test('the checker finds no violation outside the baseline, no stale entry, and every known label',async()=>{
 const {violations}=await runChecks(graph,{root});
 const {known,new:fresh,stale}=compareBaseline(violations,baseline);
 assert.deepEqual(fresh.map(v=>`${v.check} ${v.key}: ${v.message}`),[]);
 assert.deepEqual(stale,[]);
 const labels=new Set(known.map(v=>v.label));
 // A1 and A3 are resolved by #2548 (a script file's listed operation asks; code not read without a sign is not asked about: refused with guidance, #2560)
 // A2 is resolved by #2708: a listed word only in a string or a comment of interpreter code written in the command passes; code reaching a sink asks.
 // B3 (the gh api merge route reached merged without merge-check) is resolved by #2663: the hook refuses it.
 // A4 is resolved by #2825: hitting the read bound with a listed word alone passes.
 for(const label of ['B1','B2','B4','C1','C2','C3','C4','X2','X3'])assert.ok(labels.has(label),`${label} is not found by any check`);
 // C2 alone compares a declared attribute: what a word says, read in the #2550 analysis (no owner decision is recorded;
 // the owner renames the words in phase 2). Its effect is found in the doc. Every other label is derived from the rows, whose conditions and meanings are written by hand from the code
 // and compared with it below.
 assert.deepEqual([...new Set(known.filter(v=>v.basis==='declared').map(v=>v.label))].sort(),['C2']);
 for(const v of known.filter(v=>v.label==='C2'))assert.match(v.message,/reading: #2550 issuecomment-8084217643 C2/);
});

test('the CLI exits 0 with the baseline, 1 without it, prints both forms and writes a queryable --db',async()=>{
 const run=args=>spawnSync(process.execPath,['scripts/rule-graph-check.mjs',...args],{cwd:root,encoding:'utf8'});
 const ok=run([]);assert.equal(ok.status,0,ok.stdout+ok.stderr);assert.match(ok.stdout,/^known \(baseline\): \d+/m);assert.match(ok.stdout,/^NEW: 0$/m);
 const raw=run(['--no-baseline','--json']);assert.equal(raw.status,1);assert.ok(JSON.parse(raw.stdout).violations.length>0);
 const dir=tempDir('asc-rule-graph-'),db=path.join(dir,'g.sqlite');
 try{
  assert.equal(run(['--db',db]).status,0);
  const {DatabaseSync}=await import('node:sqlite'),q=new DatabaseSync(db);
  try{
   assert.equal(q.prepare('SELECT count(*) AS n FROM nodes').get().n,graph.nodes.length);
   assert.ok(q.prepare("SELECT count(*) AS n FROM states WHERE node='pr.merged'").get().n>0);
  }finally{q.close();}
  assert.equal(run(['--db',db]).status,2,'an existing --db file is not overwritten');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

// #2554: npm run rule-graph is the same command, with the same output and exit code, with and without the baseline.
test('npm run rule-graph returns what node scripts/rule-graph-check.mjs returns',()=>{
 const node=args=>spawnSync(process.execPath,['scripts/rule-graph-check.mjs',...args],{cwd:root,encoding:'utf8'});
 const cli=process.env.npm_execpath;
 const npm=args=>cli?spawnSync(process.execPath,[cli,'run','--silent','rule-graph','--',...args],{cwd:root,encoding:'utf8'})
  :spawnSync('npm',['run','--silent','rule-graph','--',...args],{cwd:root,encoding:'utf8',shell:process.platform==='win32'});
 assert.equal(JSON.parse(read('package.json')).scripts['rule-graph'],'node scripts/rule-graph-check.mjs');
 for(const args of [[],['--no-baseline']]){
  const a=node(args),b=npm(args);
  assert.equal(b.error,undefined);assert.equal(b.status,a.status,`${json(args)}: ${b.stderr}`);assert.equal(b.stdout,a.stdout,json(args));
 }
});

// ---- each check fires on a graph made for it ----
const V=(id,extra)=>({id,role:'input',...extra});
const base=()=>({schema:'asc-rule-graph/v1',constants:{CAP:{value:2}},edgeTypes:{row:{requiresTest:true},transition:{requiresTest:true},flow:{requiresTest:false}},flowNodeTypes:['start','decision','state','gate','terminal','refusal','outcome'],
 variables:[V('n',{type:'int',min:0,max:3}),V('b',{type:'bool'}),V('ev',{type:'enum',values:['go','stop'],role:'event'}),V('who',{type:'enum',values:['x','y'],role:'evaluator'}),{id:'c',type:'int',min:0,max:3,role:'state',initial:0}],
 nodes:[],edges:[],feasible:[],invariants:[],vocabulary:[],examples:[]});
const T=['test:test/test_rule_graph.mjs#the checker finds no violation outside the baseline, no stale entry, and every known label'];
const row=(id,from,to,when,extra={})=>({id,from,to,type:'row',priority:0,when,refs:T,...extra});
const found=async(g,check)=>(await runChecks(g,{root})).violations.filter(v=>v.check===check);

test('overlap at the boundary: "n <= 2 → recheck" and "n >= 2 → stop" both hold at n = 2',async()=>{
 const g=base();
 g.nodes.push({id:'s',type:'decision',start:true,vars:['n']},{id:'again',type:'terminal',terminal:true},{id:'end',type:'terminal',terminal:true});
 g.edges.push(row('A','s','again',[['n','le','CAP']]),row('B','s','end',[['n','ge',2]]));
 const v=await found(g,'overlap');
 assert.equal(v.length,1);assert.match(v[0].message,/n=2/);
 g.edges[1].when=[['n','gt','CAP']];
 assert.deepEqual(await found(g,'overlap'),[]);
});

test('a gap, an unreachable row, a shadowed row, a dead end and an unreachable node are found',async()=>{
 const g=base();
 g.nodes.push({id:'s',type:'decision',start:true,vars:['n','b']},{id:'t',type:'terminal',terminal:true},{id:'stuck',type:'state'},{id:'island',type:'terminal',terminal:true});
 g.feasible.push({id:'f',node:'s',when:[['n','le',2]]});
 g.edges.push(row('low','s','t',[['n','le',1]]),row('never','s','t',[['n','eq',3]]),row('hidden','s','t',[['n','eq',0]],{priority:-1}),row('b2','s','stuck',[['n','eq',2],['b','eq',true]]));
 const all=(await runChecks(g,{root})).violations,of=c=>all.filter(v=>v.check===c).map(v=>v.key);
 assert.deepEqual(of('gap'),['s:{"b":false,"n":2}']);
 assert.deepEqual(of('unreachable-row').sort(),['hidden','never']);
 assert.deepEqual(of('dead-end'),['stuck']);
 assert.deepEqual(of('unreachable-node'),['island']);
});

test('a cycle needs a bound that holds and that its own component does not reset; an untested row and a broken ref are found',async()=>{
 const make=loop=>{const g=base();
  g.nodes.push({id:'s',type:'start',start:true},{id:'a',type:'decision',vars:['b','c']},{id:'z',type:'state'},{id:'t',type:'terminal',terminal:true});
  g.edges.push({id:'in',from:'s',to:'a',type:'flow'},row('loop','a','z',[['b','eq',true],...loop.when],{bound:{var:'c'},set:loop.set}),{id:'back',from:'z',to:'a',type:'flow'},row('out','a','t',[['b','eq',false]],{refs:[]}));
  return g;};
 // Bounded: the row raises c and its condition caps c.
 assert.deepEqual(await found(make({when:[['c','le',2]],set:{c:'+1'}}),'unbounded-cycle'),[]);
 // (#2554) "c < 3" with c's maximum 3 caps c: the row fires at c <= 2 and takes c to 3 at most, so it bounds as "c <= 2"
 // and "c = 2" do; so does a constant whose value is the maximum.
 for(const when of [[['c','lt',3]],[['c','eq',2]],[['c','lt','MAX']]]){const g=make({when,set:{c:'+1'}});g.constants.MAX={value:3};
  assert.deepEqual(await found(g,'unbounded-cycle'),[],json(when));}
 // (review M1) A declared bound that does not hold: no cap on c, or c is not raised, or the cap lets c past its maximum
 // ("c <= 3", "c < 4", "c = 3").
 for(const loop of [{when:[],set:{c:'+1'}},{when:[['c','le',2]],set:{}},{when:[['c','le',3]],set:{c:'+1'}},{when:[['c','lt',4]],set:{c:'+1'}},{when:[['c','eq',3]],set:{c:'+1'}}])assert.deepEqual((await found(make(loop),'unbounded-cycle')).map(v=>v.key),['back|loop'],json(loop));
 // A bound on a variable that is not a state variable is refused as malformed.
 const input=make({when:[['c','le',2]],set:{c:'+1'}});input.edges[1].bound={var:'b'};
 await assert.rejects(runChecks(input,{root}),/edge loop: b is not a state variable/);
 // (review L1) A cap is read only from a row: the explorer follows a transition whatever its condition says.
 const moved=make({when:[['c','le',2]],set:{c:'+1'}});moved.nodes[1].vars=[];moved.edges[1]={...moved.edges[1],type:'transition',when:[['c','le',2]]};moved.edges[3].type='flow';moved.edges.push({id:'out2',from:'a',to:'t',type:'flow'});
 assert.deepEqual((await found(moved,'unbounded-cycle')).map(v=>v.key),['back|loop']);
 // An edge of the same component that resets c voids the bound.
 const g=make({when:[['c','le',2]],set:{c:'+1'}});
 g.edges.push({id:'reset',from:'z',to:'a',type:'transition',set:{c:0},resets:['c'],refs:['test:test/test_rule_graph.mjs#no such test']});
 const all=(await runChecks(g,{root})).violations,of=c=>all.filter(v=>v.check===c).map(v=>v.key);
 assert.deepEqual(of('unbounded-cycle'),['back|loop|reset']);
 assert.deepEqual(of('untested-edge'),['out']);
 assert.deepEqual(of('ref'),['test:test/test_rule_graph.mjs#no such test']);
});

test('a test ref resolves in a step file moved to Gherkin by its nodeTest name, and a missing name there is still found',async()=>{
 const g=base();
 g.nodes.push({id:'s',type:'start',start:true},{id:'t',type:'terminal',terminal:true});
 const step='test:test/steps/unit/test_goal_plan.steps.mjs#disjoint units share a batch; integration follows both';
 const missing='test:test/steps/unit/test_goal_plan.steps.mjs#no such step';
 g.edges.push({id:'go',from:'s',to:'t',type:'flow',refs:[step,missing]});
 assert.match(read('test/steps/unit/test_goal_plan.steps.mjs'),/nodeTest\('disjoint units share a batch; integration follows both'/);
 assert.deepEqual((await found(g,'ref')).map(v=>v.key),[missing]);
});

test('(review M1) every edge that raises a variable past its domain is reported, not only the first',async()=>{
 const g=base();
 g.nodes.push({id:'s',type:'start',start:true},{id:'p',type:'state'},{id:'q',type:'state'},{id:'t',type:'terminal',terminal:true});
 g.edges.push({id:'p1',from:'s',to:'p',type:'transition',set:{c:'+1'},refs:T},{id:'p2',from:'p',to:'p',type:'transition',set:{c:'+1'},bound:{by:'test'},refs:T},
  {id:'q1',from:'s',to:'q',type:'transition',set:{c:'+1'},refs:T},{id:'q2',from:'q',to:'q',type:'transition',set:{c:'+1'},bound:{by:'test'},refs:T},{id:'pt',from:'p',to:'t',type:'flow'},{id:'qt',from:'q',to:'t',type:'flow'});
 assert.deepEqual((await found(g,'state-overflow')).map(v=>v.key),['p2:c','q2:c']);
});

test('(review M2) a new unbounded edge or a new way past the cap in a baselined component is a new violation',async()=>{
 const copy=JSON.parse(JSON.stringify(graph)),open=copy.edges.find(e=>e.id==='rc.T.recheck-open');
 // (#2554) The cap is per phase (INV-cap-phase): a copy of the re-check row that fires at round 3 takes round past the
 // cap and past its domain, in the component of the baselined X2.
 copy.edges.push({...open,id:'rc.T.recheck-open-again',when:open.when.map(([v,op,x])=>v==='round'?[v,'le',3]:[v,op,x])});
 const {violations}=await runChecks(copy,{root}),{new:fresh}=compareBaseline(violations,baseline);
 const checks=new Set(fresh.map(v=>v.check));
 assert.ok(checks.has('unbounded-cycle'),fresh.map(v=>v.key).join('\n'));
 assert.ok(checks.has('state-bound'),fresh.map(v=>v.key).join('\n'));
 assert.ok(checks.has('state-overflow'),fresh.map(v=>v.key).join('\n'));
});

test('a gate bypass, an evaluator-dependent answer, a table without an exit, an expectation and a state bound are found',async()=>{
 const g=base();
 g.nodes.push({id:'s',type:'decision',start:true,vars:['ev','who','c']},{id:'gate',type:'gate',gate:true},{id:'merged',type:'terminal',terminal:true},{id:'no',type:'refusal',terminal:true});
 g.edges.push(row('checked','s','gate',[['ev','eq','go'],['who','eq','x']],{table:'tbl',set:{c:'+1'},bound:{var:'c'}}),row('sneak','s','merged',[['ev','eq','go'],['who','eq','y']]),
  row('refuse','s','no',[['ev','eq','stop']],{table:'tbl'}),{id:'pass',from:'gate',to:'merged',type:'flow'});
 g.invariants.push({id:'G',kind:'all-paths-through',target:'merged',gate:'gate'},{id:'I',kind:'independent-of',node:'s',var:'who'},{id:'H',kind:'has-exit',node:'s',eventVar:'ev',table:'tbl'},
  {id:'E',kind:'expect',node:'s',rows:[{when:[['ev','eq','stop']],to:'merged'}]},{id:'S',kind:'state-bound',when:[],bound:['c','le',0]});
 const all=(await runChecks(g,{root})).violations,of=c=>all.filter(v=>v.check===c).map(v=>v.key);
 assert.deepEqual(of('gate-bypass'),['G:sneak']);
 assert.deepEqual(of('independent-of'),['I:checked|sneak']);
 // who=y: the only row of the table is refused, so that state has no exit inside the table.
 assert.deepEqual(of('has-exit'),['H:{"who":"y"}']);
 assert.deepEqual(of('expect'),['E:refuse:{"ev":"stop","who":"x"}','E:refuse:{"ev":"stop","who":"y"}']);
 assert.deepEqual(of('state-bound'),['S:checked']);
 g.edges[0].when=[['ev','eq','go'],['who','eq','x'],['c','ge',3]];
 assert.deepEqual((await found(g,'has-exit')).map(v=>v.key).sort(),[...[0,1,2].map(c=>`H:{"c":${c},"who":"x"}`),...[0,1,2,3].map(c=>`H:{"c":${c},"who":"y"}`)].sort());
});

test('a malformed graph is refused before any check',async()=>{
 const g=base();g.nodes.push({id:'s',type:'decision',start:true,vars:['n']});g.edges.push(row('bad','s','nowhere',[['n','eq',9]]));
 await assert.rejects(runChecks(g,{root}),/unknown node nowhere[\s\S]*outside the domain of n/);
});

// ---- the graph against the code ----
test('the review-chain rows equal reviewTransitions over kind × round 0..cap+1 × open × event',()=>{
 assert.equal(graph.constants.MAX_RECHECKS.value,MAX_RECHECKS);
 assert.deepEqual(variable('kind').values,[...REVIEW_KINDS]);
 assert.equal(variable('round').min,0);assert.equal(variable('round').max,MAX_RECHECKS+1);
 const rows=graph.edges.filter(e=>e.from==='rc.next'&&e.table==='reviewTransitions').map(e=>({priority:0,...e}));
 const feasible=graph.feasible.filter(f=>f.node==='rc.next');
 const name={recheck:'recheck',mergeResolution:'mergeResolution',delta:'delta'};
 let compared=0;
 for(const kind of REVIEW_KINDS)for(let round=0;round<=MAX_RECHECKS+1;round++)for(const open of [false,true]){
  if(!feasible.some(f=>matches(f.when,{kind,round})))continue;
  const code=reviewTransitions({kind,round,open:open?1:0});
  for(const event of Object.keys(name)){
   const w=winner(rows,{kind,round,open,event});
   assert.equal(w.length,1,`${kind} ${round} ${open} ${event}: ${w.map(r=>r.id)}`);
   const target=node(w[0].to),want=code[name[event]];
   const got=target.type==='refusal'?{refused:target.attrs.reason}:{kind:target.id.replace('rc.review.',''),round:w[0].set.round==='+1'?round+1:w[0].set.round};
   assert.deepEqual(got,want,`${kind} round ${round} open ${open} ${event}`);compared++;
  }
 }
 // The feasible domain holds every state the code reaches from a first review, and the cap+1 boundary.
 const seen=new Set(),queue=[{kind:'initial',round:0}];
 while(queue.length){const s=queue.shift(),k=`${s.kind}:${s.round}`;if(seen.has(k))continue;seen.add(k);
  for(const open of [0,1])for(const kind of REVIEW_KINDS){const t=transitionOf(reviewTransitions({...s,open}),kind);if(!t.refused)queue.push(t);}}
 for(const k of [...seen,`remediation:${MAX_RECHECKS+1}`]){const [kind,round]=k.split(':');assert.ok(feasible.some(f=>matches(f.when,{kind,round:Number(round)})),`${k} is outside the feasible domain`);}
 assert.ok(compared>=36,`${compared} comparisons`);
 // The out-of-table re-check of a question found reached is written in these evaluators, and the ledger's partial
 // checks call the bare table (B1).
 const body=(file,fn)=>{const text=read(file),start=text.search(new RegExp(`function ${fn}\\(`));assert.ok(start>=0,`${file} ${fn}`);let i=text.indexOf('(',start),depth=0;for(;i<text.length;i++){if(text[i]==='(')depth++;else if(text[i]===')'&&--depth===0)break;}i=text.indexOf('{',i);for(depth=0;i<text.length;i++){if(text[i]==='{')depth++;else if(text[i]==='}'&&--depth===0)break;}return text.slice(start,i);};
 const q=graph.edges.find(e=>e.id==='rc.X.in-scope-question');
 for(const ref of q.evaluators){const [file,fn]=ref.replace(/^code:/,'').split('#');assert.match(body(file,fn),/inScope|asked/,`${fn} reads the questions asked`);assert.match(body(file,fn),/MAX_RECHECKS/);}
 for(const fn of ['cleanReviewScope','claimEvidence']){const b=body('src/review-ledger.mjs',fn);assert.match(b,/reviewTransitions\(/);assert.doesNotMatch(b,/inScopeQuestions/);}
});

test('merge-check items, outcomes and the aggregation equal the code',()=>{
 const text=read('src/merge-check.mjs'),pairs=new Set(),dynamic=new Set();
 for(const m of text.matchAll(/\bitem\('(\w+)',('([\w-]+)'|[^,]+),/g)){if(m[3])pairs.add(`${m[1]} ${m[3]}`);else dynamic.add(m[1]);}
 for(const m of text.matchAll(/\battempt\('(\w+)'/g))pairs.add(`${m[1]} unreadable`);
 const emits=graph.edges.filter(e=>e.type==='emits'),graphPairs=new Set(emits.map(e=>`${e.from.replace('mc.check.','')} ${e.to.replace('mc.outcome.','')}`));
 assert.deepEqual([...pairs].filter(p=>!graphPairs.has(p)).sort(),[],'a literal item outcome of the code is not in the graph');
 const extra=emits.filter(e=>!pairs.has(`${e.from.replace('mc.check.','')} ${e.to.replace('mc.outcome.','')}`));
 assert.ok(extra.every(e=>e.source==='dynamic'&&dynamic.has(e.from.replace('mc.check.',''))),`not in the code: ${extra.map(e=>e.id)}`);
 assert.deepEqual(new Set(graph.nodes.filter(n=>n.type==='check').map(n=>n.attrs.item)),new Set([...pairs,...[...dynamic].map(d=>`${d} x`)].map(p=>p.split(' ')[0])));
 // The aggregation: the outcomes counted as passing and as waiting are the code's lists.
 const list=re=>JSON.parse(re.exec(text)[1].replace(/'/g,'"'));
 const passing=list(/const passed=items\.every\(i=>(\[[^\]]*\])\.includes\(i\.status\)\)/),waiting=list(/i\.status==='pending'\)&&items\.every\(i=>(\[[^\]]*\])\.includes/);
 const agg=graph.edges.filter(e=>e.from==='mc.aggregate').map(e=>({priority:0,...e})),aggVars=node('mc.aggregate').vars;
 const verdict=o=>{const n=node(`mc.outcome.${o}`),a=Object.fromEntries(aggVars.map(v=>[v,v===n.attrs.presenceVar]));return winner(agg,a).map(r=>r.to).join('/');};
 const outcomes=graph.nodes.filter(n=>n.type==='outcome-class').map(n=>n.attrs.status);
 assert.deepEqual(outcomes.filter(o=>verdict(o)==='mc.passed').sort(),[...passing].sort());
 assert.deepEqual(outcomes.filter(o=>verdict(o)!=='mc.failed').sort(),[...waiting].sort());
 // Over every combination of present outcomes, the rows give the code's verdict.
 for(let mask=0;mask<1<<outcomes.length;mask++){
  const present=outcomes.filter((_,i)=>mask&1<<i);
  const passed=present.every(s=>passing.includes(s)),pending=!passed&&present.includes('pending')&&present.every(s=>waiting.includes(s));
  const a=Object.fromEntries(aggVars.map(v=>[v,present.some(o=>node(`mc.outcome.${o}`).attrs.presenceVar===v)]));
  assert.equal(winner(agg,a)[0].to,passed?'mc.passed':pending?'mc.pending':'mc.failed',present.join(','));
 }
});

test('each external-change form decides as its example does in externalChangeDecision',()=>{
 const examples=graph.examples.filter(x=>x.node==='ext.input'),rows=graph.edges.filter(e=>e.from==='ext.input').map(e=>({priority:0,...e}));
 assert.deepEqual([...new Set(examples.map(x=>x.assign.form))].sort(),[...variable('form').values].sort());
 const exercised=new Set();
 for(const x of examples){
  const cwd=tempDir('asc-rule-graph-ext-');
  try{
   for(const [name,content] of Object.entries(x.files??{}))fs.writeFileSync(path.join(cwd,name),content);
   const command=x.command??`${x.repeat.prefix}${Array(x.repeat.count).fill(x.repeat.unit).join(' ')}${x.repeat.suffix}`;
   const d=externalChangeDecision({tool_name:'Bash',cwd,tool_input:{command}},{env:{}});
   const w=winner(rows,x.assign);
   assert.equal(w.length,1,json(x.assign));exercised.add(w[0].id);
   assert.equal(d?.decision==='ask'?'ext.ask':d?.decision==='deny'?'ext.deny':'ext.allow',x.expect,`${json(x.assign)}: ${command.slice(0,60)}`);
   assert.equal(w[0].to,x.expect,`the row of ${json(x.assign)}`);
  }finally{fs.rmSync(cwd,{recursive:true,force:true});}
 }
 assert.deepEqual([...exercised].sort(),rows.map(r=>r.id).sort(),'every row of the hook has an example');
});

test('each merge action of the examples is refused by a merge hook, or passes them where the graph says it is not read',()=>{
 const dir=tempDir('asc-rule-graph-merge-');
 try{
  for(const x of graph.examples.filter(e=>e.node==='pr.ready')){
   const input={tool_name:'Bash',cwd:dir,tool_input:{command:x.command}},options={env:{},evidenceDir:dir};
   // #2663: the gh api merge route is refused by ghWriteDecision (src/gh-api-write.mjs), which runs after these two.
   const decisions=[mergeDecision(input,options),mergeEvidenceDecision(input,options),ghWriteDecision(input,options)];
   if(x.expect==='unchecked'){
    assert.deepEqual(decisions,[null,null,null],x.command);
    assert.deepEqual(graph.edges.find(e=>e.from==='pr.ready'&&e.when.some(([v,,value])=>v==='prAction'&&value===x.assign.prAction)).evaluators,[]);
   }else assert.ok(decisions.some(d=>d?.decision==='deny'),x.command);
  }
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('the question dispositions equal the code sets',()=>{
 assert.deepEqual(variable('ownerDecision').values.filter(v=>v!=='none'),[...DECISIONS]);
 const parent=JSON.parse(/const DISPOSITIONS=(\[[^\]]*\]);/.exec(read('src/merge-check.mjs'))[1].replace(/'/g,'"'));
 // The parent's records: the words of the nodes a row of q.raised leads to.
 const recorded=graph.vocabulary.filter(v=>graph.edges.some(e=>e.from==='q.raised'&&e.to===v.target)).map(v=>v.term);
 assert.deepEqual(recorded.sort(),[...parent].sort());
 for(const term of parent)assert.ok(graph.edges.some(e=>e.from==='q.raised'&&node(e.to).id===graph.vocabulary.find(v=>v.term===term).target),term);
 // C4: the guard receives every question of the reviews, not only the unconfirmed ones.
 assert.match(read('src/merge-check.mjs'),/byId=new Map\(questions\.map\(q=>\[q\.id,q\]\)\)[\s\S]*questionDecisions\(gh,repo,pr,prData,byId\)/);
});

test('the graph and its checker stay out of the distributed package',()=>{
 const files=JSON.parse(read('package.json')).files;
 for(const p of ['rules/asc-rule-graph.json','rules/asc-rule-graph.baseline.json','scripts/rule-graph-check.mjs'])
  assert.ok(!files.some(f=>p===f||p.startsWith(`${f.replace(/\/$/,'')}/`)),p);
 assert.ok(!read('src/edit-context.mjs').includes('rule-graph'),'no hook loads the graph');
});
