import {tempDir} from './helpers/temp-dir.mjs';
/**
 * code-graph query, stage 4: the single-point query. ① the answer of the worked example (deleteUser), ② a graph with
 * cycles ends, ③ an answer with nothing in it is still not complete where something is unread. Also the reverse
 * direction, the failures that answer nothing (exit 1), the same bytes for a reordered input, and start naming the
 * command where the project has the configuration. The CLI runs in a child process with a sample extractor.
 */
import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {query,possibleEdge} from '../src/code-graph-query.mjs';
import {merge} from '../src/code-graph.mjs';
import {outside} from '../src/code-graph-ontology.mjs';
import {codeGraphGuidance,createdView,startWorktree} from '../src/worktree-execution.mjs';

const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
// The sample's extractor prints the repository's graph.json, as it is.
const EXTRACTOR=`import fs from 'node:fs';import path from 'node:path';
fs.readFileSync(0,'utf8');
process.stdout.write(fs.readFileSync(path.join(process.argv[2],'graph.json'),'utf8'));
`;
function sample(t,graph,{config=true}={}){
 const root=tempDir('asc-code-graph-query-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');fs.mkdirSync(path.join(repo,'.agent-skill-chain'),{recursive:true});
 fs.writeFileSync(path.join(root,'extract.mjs'),EXTRACTOR);
 fs.writeFileSync(path.join(repo,'graph.json'),typeof graph==='string'?graph:JSON.stringify(graph));
 if(config)fs.writeFileSync(path.join(repo,'.agent-skill-chain/code-graph.json'),JSON.stringify({schema:'code-graph-config/v1',
  extractors:[{name:'sample',command:[process.execPath,path.join(root,'extract.mjs')],covers:['**']}]}));
 return repo;
}
const ask=(repo,node,...more)=>spawnSync(process.execPath,[cli,'code-graph','query',repo,node,...more],{encoding:'utf8',timeout:60000});
const answerOf=p=>{assert.equal(p.status,0,p.stderr);return JSON.parse(p.stdout);};
// complete is true exactly when nothing is unresolved, possible or uncertain.
const holds=a=>assert.equal(a.complete,a.unresolved.length===0&&a.possible.length===0&&a.uncertain_edges.length===0,JSON.stringify(a));
const ALL_OUTSIDE=Object.keys(outside);

// The worked example: list and delete users.
const example=()=>({
 nodes:[
  {id:'operation:listUsers',kind:'operation',file:'http.rs',line:10,props:{method:'GET',contract:false,routed:true}},
  {id:'operation:deleteUser',kind:'operation',file:'http.rs',line:20,props:{method:'DELETE',contract:false,routed:true}},
  {id:'permission:can_manage',kind:'permission',file:'role.rs',line:5,props:{read_only:false}},
  {id:'role:Admin',kind:'role',file:'role.rs',line:1},
  {id:'process:UserStore::list',kind:'process',file:'store.rs',line:8,props:{live:true}},
  {id:'table:users',kind:'table',file:'0001.sql',line:1},
  {id:'column:users.disabled_at',kind:'column',file:'0001.sql',line:4,props:{varies:false}},
  {id:'screen:/users',kind:'screen',file:'App.tsx',line:12},
  {id:'test:users_are_listed_by_admin_only',kind:'test',file:'users_test.rs',line:3},
 ],
 edges:[
  {kind:'requires',from:'operation:listUsers',to:'permission:can_manage',file:'http.rs',line:11},
  {kind:'granted_to',from:'permission:can_manage',to:'role:Admin',file:'role.rs',line:6},
  {kind:'runs',from:'operation:listUsers',to:'process:UserStore::list',file:'http.rs',line:12},
  {kind:'may_reach',from:'operation:deleteUser',to:'permission:can_manage',file:'http.rs',line:22},
  {kind:'has_column',from:'table:users',to:'column:users.disabled_at',file:'0001.sql',line:4},
  {kind:'consults',from:'process:UserStore::list',to:'column:users.disabled_at',file:'store.rs',line:9},
  {kind:'may_call',from:'screen:/users',to:'operation:listUsers',file:'App.tsx',line:13},
  {kind:'covers',from:'test:users_are_listed_by_admin_only',to:'permission:can_manage',file:'users_test.rs',line:4},
  {kind:'refuses',from:'test:users_are_listed_by_admin_only',to:'operation:listUsers',file:'users_test.rs',line:5},
 ],
 unread:[{file:'http.rs',line:22,what:'呼び先を 1 つに決められない: remover.remove',node:'operation:deleteUser'}],
 coverage:[{what:'HTTP の経路',total:2,projected:2}],
});
const P=(id,line)=>({id,kind:'process',file:'p.rs',line,props:{live:true}});
const E=(kind,from,to,line)=>({kind,from,to,file:'p.rs',line});

test('stage 4 ①: the worked example gives the answer for deleteUser, every topic it does not answer included',t=>{
 const repo=sample(t,example());
 const p=ask(repo,'operation:deleteUser');
 assert.equal(p.status,0,p.stderr);
 const answer=JSON.parse(p.stdout);
 assert.deepEqual(answer,{
  schema:'code-graph-query/v1',
  node:'operation:deleteUser',
  direction:'forward',
  confirmed:[],
  possible:[{kind:'may_reach',from:'operation:deleteUser',to:'permission:can_manage',file:'http.rs',line:22}],
  uncertain_edges:[],
  unresolved:[{node:'operation:deleteUser',file:'http.rs',line:22,what:'呼び先を 1 つに決められない: remover.remove',read_next:['http.rs:22'],question:'この所は、実行時に何につながるか'}],
  outside:ALL_OUTSIDE,
  complete:false,
 });
 // The keys come in the order of the answer's description.
 assert.deepEqual(Object.keys(answer),['schema','node','direction','confirmed','possible','uncertain_edges','unresolved','outside','complete']);
 // Ten topics, and the two #2596 added for the function graph: 値と形の食い違い、JS 以外の設定と規則の漏れ.
 assert.equal(ALL_OUTSIDE.length,12);
 // listUsers: its direct edges only in confirmed; the may_call that comes to it is not walked forward. Nothing behind
 // it is unread and no may_ edge is passed, so it is complete.
 const list=answerOf(ask(repo,'operation:listUsers'));
 assert.deepEqual(list.confirmed.map(e=>[e.kind,e.to]),[['requires','permission:can_manage'],['runs','process:UserStore::list']]);
 assert.deepEqual([list.possible,list.uncertain_edges,list.unresolved,list.complete],[[],[],[],true]);
 // The screen: its may_call is possible; passed through, nothing further is a may_ edge. Not complete.
 const screen=answerOf(ask(repo,'screen:/users'));
 assert.deepEqual(screen.possible.map(e=>e.kind),['may_call']);
 assert.deepEqual([screen.uncertain_edges,screen.unresolved,screen.complete],[[],[],false]);
 for(const a of [answer,list,screen])holds(a);
});

test('stage 4 ②: cycles, of certain and of may_ edges, end; each node is passed once and may_ edges further on are uncertain',t=>{
 // Steps in a cycle (x -> y -> x) perform an operation, which runs a process that may set a state; the states move in a
 // cycle (s1 -> s2 -> s1). Every kind is one the ontology allows, so the command answers.
 const S=(id,line)=>({id,kind:'state',file:'p.rs',line,props:{held:'derived'}});
 const graph={
  nodes:[{id:'operation:a',kind:'operation',file:'p.rs',line:1,props:{method:'GET',contract:false,routed:true}},P('process:p',2),S('state:s1',3),S('state:s2',4),
   {id:'step:x',kind:'step',file:'p.rs',line:5},{id:'step:y',kind:'step',file:'p.rs',line:6}],
  edges:[E('next','step:x','step:y',5),E('next','step:y','step:x',6),E('performs','step:x','operation:a',7),E('runs','operation:a','process:p',1),
   E('may_set','process:p','state:s1',2),E('becomes','state:s1','state:s2',3),E('becomes','state:s2','state:s1',4)],
  unread:[],
 };
 const repo=sample(t,graph);
 const x=answerOf(ask(repo,'step:x'));
 assert.deepEqual(x.confirmed.map(e=>[e.kind,e.to]),[['next','step:y'],['performs','operation:a']]);
 assert.deepEqual(x.possible,[]);
 // The may_set is passed further on: uncertain, so not complete, though nothing is unread.
 assert.deepEqual(x.uncertain_edges.map(e=>[e.kind,e.from,e.to]),[['may_set','process:p','state:s1']]);
 assert.deepEqual(x.unresolved,[]);assert.equal(x.complete,false);holds(x);
 // From inside the state cycle: certain edges only, so complete.
 const s1=answerOf(ask(repo,'state:s1'));
 assert.deepEqual(s1.confirmed.map(e=>[e.kind,e.to]),[['becomes','state:s2']]);
 assert.equal(s1.complete,true);holds(s1);
 // A cycle through edges of any kind, and a may_ edge in it, straight on the merged graph (no ontology check here).
 const g=merge([{nodes:[P('process:x',1),P('process:y',2),P('process:z',3)],edges:[E('next','process:x','process:y',1),E('next','process:y','process:z',2),
  E('next','process:z','process:x',3),E('may_reach','process:y','process:x',4),E('next','process:x','process:x',5)],unread:[]}]);
 const started=Date.now();
 const q=query(g,'process:x');
 assert.ok(Date.now()-started<5000);
 assert.deepEqual(q.confirmed.map(e=>[e.kind,e.to,e.line]),[['next','process:x',5],['next','process:y',1]]);
 assert.deepEqual(q.uncertain_edges.map(e=>[e.kind,e.from,e.to]),[['may_reach','process:y','process:x']]);
 assert.equal(q.complete,false);holds(q);
 // A long chain and a dense cycle: no recursion, each node once.
 const n=20000,long=merge([{nodes:Array.from({length:n},(_,i)=>P(`process:n${i}`,i+1)),edges:Array.from({length:n},(_,i)=>E('next',`process:n${i}`,`process:n${(i+1)%n}`,i+1)),
  unread:[{file:'p.rs',line:1,what:'最後の所',node:`process:n${n-1}`}]}]);
 const far=query(long,'process:n0');
 assert.equal(far.complete,false);assert.deepEqual(far.unresolved.map(u=>u.node),[`process:n${n-1}`]);
});

test('stage 4 ③: an empty answer is not complete where something is unread: at the node, further on, or at no known node',t=>{
 const op=(id,line)=>({id,kind:'operation',file:'http.rs',line,props:{method:'GET',contract:false,routed:true}});
 const cases={
  // Nothing goes out of the operation, and its own place is unread.
  itself:{nodes:[op('operation:a',1)],edges:[],unread:[{file:'http.rs',line:2,what:'呼び先が決まらない',node:'operation:a'}]},
  // Two steps on, at a node reached through certain edges.
  further:{nodes:[op('operation:a',1),P('process:b',2),{id:'column:t.c',kind:'column',file:'0001.sql',line:3,props:{varies:false}}],
   edges:[E('runs','operation:a','process:b',1),E('consults','process:b','column:t.c',2)],unread:[{file:'p.rs',line:9,what:'SQL を組み立てている',node:'process:b'}]},
  // An unread place whose node is not known may be anywhere.
  nowhere:{nodes:[op('operation:a',1)],edges:[],unread:[{file:'x.rs',line:4,what:'読めない import',node:null}]},
 };
 for(const [name,graph] of Object.entries(cases)){
  const repo=sample(t,graph);
  const a=answerOf(ask(repo,'operation:a'));
  assert.equal(a.complete,false,name);holds(a);
  assert.deepEqual(a.possible,[],name);assert.deepEqual(a.uncertain_edges,[],name);
  assert.equal(a.unresolved.length,1,name);
  const [u]=a.unresolved;assert.deepEqual(u.read_next,[`${u.file}:${u.line}`],name);assert.equal(u.question,'この所は、実行時に何につながるか',name);
  if(name==='itself')assert.deepEqual(a.confirmed,[]);
 }
 // An extractor's own read_next, question and cause are kept.
 const repo=sample(t,{nodes:[op('operation:a',1)],edges:[],unread:[{file:'http.rs',line:2,what:'w',node:'operation:a',cause:'runtime-value',read_next:['lib.rs:5'],question:'q'}]});
 assert.deepEqual(answerOf(ask(repo,'operation:a')).unresolved,[{node:'operation:a',file:'http.rs',line:2,what:'w',cause:'runtime-value',read_next:['lib.rs:5'],question:'q'}]);
 // An unread place at a node the walk does not reach leaves the answer complete.
 const apart=sample(t,{nodes:[op('operation:a',1),op('operation:z',2)],edges:[],unread:[{file:'http.rs',line:3,what:'w',node:'operation:z'}]});
 const a=answerOf(ask(apart,'operation:a'));assert.equal(a.complete,true);holds(a);
});

test('stage 4: --reverse gives the edges to the node, never walks on, and counts unread places at kinds that may draw to it',t=>{
 const graph=example();
 graph.nodes.push({id:'process:Other::touch',kind:'process',file:'other.rs',line:1,props:{live:true}});
 const repo=sample(t,{...graph,unread:[{file:'other.rs',line:3,what:'SQL を組み立てている',node:'process:Other::touch'}]});
 const column=answerOf(ask(repo,'column:users.disabled_at','--reverse'));
 assert.equal(column.direction,'reverse');
 assert.deepEqual(column.confirmed.map(e=>[e.kind,e.from]),[['consults','process:UserStore::list'],['has_column','table:users']]);
 assert.deepEqual(column.uncertain_edges,[]);
 // A process may draw an edge to a column, so its unread place counts, though no edge joins them.
 assert.deepEqual(column.unresolved.map(u=>u.node),['process:Other::touch']);
 assert.equal(column.complete,false);holds(column);
 // A role: nothing a process draws reaches a role, so the unread process does not count; the edge to it is certain.
 const role=answerOf(ask(repo,'role:Admin','--reverse'));
 assert.deepEqual(role.confirmed.map(e=>[e.kind,e.from]),[['granted_to','permission:can_manage']]);
 assert.deepEqual([role.possible,role.unresolved,role.complete],[[],[],true]);holds(role);
 // A may_ edge coming to the node is possible and makes the answer not complete.
 const listed=answerOf(ask(repo,'operation:listUsers','--reverse'));
 assert.deepEqual(listed.possible.map(e=>[e.kind,e.from]),[['may_call','screen:/users']]);
 assert.deepEqual(listed.confirmed.map(e=>[e.kind,e.from]),[['refuses','test:users_are_listed_by_admin_only']]);
 assert.equal(listed.complete,false);holds(listed);
 // The deleteUser operation's own unread: an operation may draw to a permission, so asking for the permission counts it.
 const permission=answerOf(ask(sample(t,example()),'permission:can_manage','--reverse'));
 assert.deepEqual(permission.unresolved.map(u=>u.node),['operation:deleteUser']);
 assert.deepEqual(permission.possible.map(e=>[e.kind,e.from]),[['may_reach','operation:deleteUser']]);
 assert.equal(permission.complete,false);holds(permission);
 // A null-node unread place counts in reverse too.
 const nowhere=sample(t,{...example(),unread:[{file:'x.rs',line:1,what:'w',node:null}]});
 const r=answerOf(ask(nowhere,'role:Admin','--reverse'));
 assert.deepEqual(r.unresolved.map(u=>u.node),[null]);assert.equal(r.complete,false);
});

test('stage 4: the same graph in another order gives the same bytes',t=>{
 const g=example(),shuffled=example();
 for(const key of ['nodes','edges'])shuffled[key].reverse();
 shuffled.nodes=shuffled.nodes.map(n=>Object.fromEntries(Object.entries(n).reverse()));
 shuffled.edges=shuffled.edges.map(e=>Object.fromEntries(Object.entries(e).reverse()));
 const a=sample(t,g),b=sample(t,shuffled);
 for(const [node,...more] of [['operation:listUsers'],['permission:can_manage','--reverse'],['column:users.disabled_at','--reverse'],['test:users_are_listed_by_admin_only']]){
  const one=ask(a,node,...more),two=ask(b,node,...more);
  assert.equal(one.status,0,one.stderr);assert.equal(one.stdout,two.stdout,node);
 }
});

test('stage 4: it answers nothing (exit 1) without a configuration, for a node not in the graph, from a broken graph or a failed extractor',t=>{
 const cases=[
  [sample(t,example(),{config:false}),'operation:deleteUser',/code-graph\.json が無い/],
  [sample(t,example()),'operation:nothing',/点が無い: operation:nothing/],
  [sample(t,example()),'',/問い合わせる点の ID が要る/],
  // The node left out: --reverse is not taken for a node.
  [sample(t,example()),'--reverse',/--reverse は点の ID でない/],
  // An edge to a node that is not there: missing-node, a problem of the graph itself.
  [sample(t,{...example(),edges:[...example().edges,{kind:'runs',from:'operation:deleteUser',to:'process:Gone',file:'http.rs',line:23}]}),'operation:deleteUser',/コードグラフ自身に問題があるので答えない.*missing-node/],
  // Two nodes with the same id: duplicate-id.
  [sample(t,{...example(),nodes:[...example().nodes,{id:'role:Admin',kind:'role',file:'other.rs',line:9}]}),'role:Admin',/duplicate-id/],
  // An edge whose ends are kinds it does not allow: unknown-kind.
  [sample(t,{...example(),edges:[...example().edges,{kind:'requires',from:'role:Admin',to:'permission:can_manage',file:'role.rs',line:7}]}),'role:Admin',/unknown-kind/],
  [sample(t,'not json'),'operation:deleteUser',/出力が JSON でない/],
 ];
 for(const [repo,node,message] of cases){
  const p=ask(repo,node);
  assert.equal(p.status,1,`${node}: ${p.stdout}`);assert.equal(p.stdout,'');assert.match(p.stderr,message);
 }
 // A problem of the system (not of the graph) does not stop a query: the example has unchanged-column, and answers.
 assert.equal(ask(sample(t,example()),'column:users.disabled_at').status,0);
 // The usage: a query needs the repository and the node.
 assert.equal(spawnSync(process.execPath,[cli,'code-graph','query',sample(t,example())],{encoding:'utf8'}).status,1);
});

test('stage 4: a may_ edge is the only possible one; the predicate is the one place that decides it',()=>{
 for(const kind of ['may_reach','may_call','may_refuse','may_set','may_touch'])assert.equal(possibleEdge({kind}),true,kind);
 for(const kind of ['requires','runs','consults','granted_to'])assert.equal(possibleEdge({kind}),false,kind);
});

test('stage 4: start names the query command only where the project has the code graph configuration, and makes no graph',t=>{
 const root=tempDir('asc-code-graph-start-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const bare=path.join(root,'bare'),configured=path.join(root,'configured');
 fs.mkdirSync(bare);fs.mkdirSync(path.join(configured,'.agent-skill-chain'),{recursive:true});
 fs.writeFileSync(path.join(configured,'.agent-skill-chain/code-graph.json'),'{}');
 assert.equal(codeGraphGuidance(bare),null);
 const note=codeGraphGuidance(configured);
 assert.match(note,/code-graph query/);assert.match(note,/--reverse/);assert.match(note,/コードグラフに問い合わせるとき/);
 assert.ok(note.includes(configured));
 // A directory of that name is not the configuration.
 const odd=path.join(root,'odd');fs.mkdirSync(path.join(odd,'.agent-skill-chain/code-graph.json'),{recursive:true});
 assert.equal(codeGraphGuidance(odd),null);
 // start outside Git: the field is there with the configuration, absent without; the config is not read (it is not
 // even valid here) and nothing is written.
 const before=fs.readdirSync(configured,{recursive:true}).sort();
 assert.equal(startWorktree(configured).codeGraph,note);
 assert.equal(Object.hasOwn(startWorktree(bare),'codeGraph'),false);
 assert.deepEqual(fs.readdirSync(configured,{recursive:true}).sort(),before);
 // worktree-create shows start through createdView, which keeps the field.
 const created={repo:configured,branch:'feature/1-x',base:'0'.repeat(40)};
 assert.equal(createdView(created,{codeGraph:note,context:{references:[],digest:'d'}},null).start.codeGraph,note);
 assert.equal(Object.hasOwn(createdView(created,{context:{references:[],digest:'d'}},null).start,'codeGraph'),false);
});
