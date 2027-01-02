import {tempDir} from './helpers/temp-dir.mjs';
/**
 * code-graph check: the extractor's launch and the shape of its output (stage 1), and the merge, order, checks,
 * exceptions and report (stage 2). Extractors here are small Node scripts that print a prepared output.
 */
import {test} from 'node:test';import assert from 'node:assert/strict';import {setTimeout} from 'node:timers';
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {codeGraphCheck,runExtractor,globMatcher,CONFIG_FILE} from '../src/code-graph-check.mjs';
import {merge,inspect,text,outputErrors,appendAll,DEFAULT_QUESTION,UNREAD_NOTE} from '../src/code-graph.mjs';
import {checks} from '../src/code-graph-checks.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
const allow=()=>null;
// An extractor: prints what the plan file says, records how it was started, sleeps or exits as told.
const EXTRACTOR=`import fs from 'node:fs';
const plan=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const input=fs.readFileSync(0,'utf8');
if(plan.record)fs.writeFileSync(plan.record,JSON.stringify({pid:process.pid,cwd:process.cwd(),argv:process.argv.slice(3),stdin:JSON.parse(input)}));
if(plan.sleep)await new Promise(r=>setTimeout(r,plan.sleep));
if(plan.write)fs.writeFileSync(plan.write.file,plan.write.body);
if(plan.raw!==undefined)process.stdout.write(plan.raw);else process.stdout.write(JSON.stringify(plan.json));
process.exitCode=plan.exit??0;`;

/** A repository with the given files, a config naming one extractor per plan, and (by default) Git's index. */
function fixture(t,{plans,files={},annotated=[],ignored=[],git=true,config}){
 const root=tempDir('asc-code-graph-test-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo'),tools=path.join(root,'tools');fs.mkdirSync(repo);fs.mkdirSync(tools);
 const script=path.join(tools,'extractor.mjs');fs.writeFileSync(script,EXTRACTOR);
 const extractors=plans.map((plan,at)=>{
  const file=path.join(tools,`plan-${at}.json`);fs.writeFileSync(file,JSON.stringify(plan));
  return {name:plan.name??`x${at}`,command:[process.execPath,script,file],covers:plan.covers??['**/*.rs'],...(plan.timeout?{timeout_seconds:plan.timeout}:{})};
 });
 for(const [name,body] of Object.entries(files)){fs.mkdirSync(path.dirname(path.join(repo,name)),{recursive:true});fs.writeFileSync(path.join(repo,name),body);}
 fs.mkdirSync(path.join(repo,'.agent-skill-chain'));
 fs.writeFileSync(path.join(repo,CONFIG_FILE),JSON.stringify(config??{schema:'code-graph-config/v1',extractors,ignored,annotated}));
 if(git){
  for(const args of [['init','-q'],['add','-A']]){const p=spawnSync('git',args,{cwd:repo,encoding:'utf8'});assert.equal(p.status,0,p.stderr);}
 }
 return {root,repo,tools,out:n=>path.join(root,`out-${n}`)};
}
const runCli=(...args)=>spawnSync(process.execPath,[cli,'code-graph','check',...args],{encoding:'utf8'});
const readGraph=dir=>JSON.parse(fs.readFileSync(path.join(dir,'code-graph.json'),'utf8'));
const problems=graph=>graph.findings.filter(f=>f.status==='problem').map(f=>[f.check,f.node]).sort();

// ---- The example of a small application: list and delete users.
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
const httpSource=()=>{
 const lines=Array.from({length:24},(_,i)=>`// line ${i+1}`);
 lines[9]='async fn list_users() {';lines[10]='}';
 lines[18]='// code-graph-gap(uncalled-operation): 削除の画面は Issue #12 で作る';lines[19]='async fn delete_user() {';lines[20]='}';
 return lines.join('\n')+'\n';
};

// ---- A graph in which every one of the 21 system checks has subjects and nothing is wrong.
const N=(id,kind,file,line,props)=>({id,kind,file,line,...(props?{props}:{})});
const E=(kind,from,to,file='src.rs',line=1)=>({kind,from,to,file,line});
const stored=rust=>({held:'stored',column:'things.state',in_db:true,in_rust:true,rust});
const L='operation:listThings',C='operation:closeThing',READ='permission:project.read',WRITE='permission:project.write';
const OPEN='state:things.state=open',CLOSED='state:things.state=closed',ADMIN='state:members.role=admin';
const clean=()=>({
 nodes:[
  N(L,'operation','api.rs',10,{method:'GET',contract:true,routed:true}),N(C,'operation','api.rs',20,{method:'POST',contract:true,routed:true}),
  N('tool:list_things','tool','tools.rs',1,{needs:'read'}),N('tool:close_thing','tool','tools.rs',5,{needs:'write'}),
  N(READ,'permission','rules.rs',1,{read_only:true}),N(WRITE,'permission','rules.rs',5,{read_only:false}),
  N('condition:is_owner','condition','rules.rs',9),N('role:project.admin','role','rules.rs',12,{variant:'Admin'}),
  N('table:things','table','db.sql',1),N('column:things.state','column','db.sql',2,{varies:false}),
  N('column:things.closed_at','column','db.sql',3,{varies:false}),N('column:things.created_at','column','db.sql',4,{varies:true}),
  N(OPEN,'state','db.sql',2,stored('ThingState')),N(CLOSED,'state','db.sql',2,stored('ThingState')),
  N(ADMIN,'state','db.sql',9,{held:'stored',column:'members.role',in_db:true,in_rust:true,rust:'Role'}),
  ...['create','list','close','reopen','purge'].map((name,at)=>N(`process:ThingStore::${name}`,'process','store.rs',10*at+1,{live:true})),
  N('process:MemberStore::grant','process','store.rs',60,{live:true}),
  N('test:things_refused','test','tests.rs',1,{level:'case'}),N('test:rules_covered','test','tests.rs',10,{level:'case'}),N('fixture:seed','fixture','tests.rs',20),
  N('function:src/a.mjs#run','function','src/a.mjs',1,{role:'source',hash:'sha256:1'}),N('function:src/b.mjs#step','function','src/b.mjs',1,{role:'source',hash:'sha256:2'}),
  N('screen:/things','screen','App.tsx',1),N('layer:adapter','layer','src.rs',1),N('layer:domain','layer','src.rs',2),
  N('setting:DATABASE_URL','setting','config.rs',1),N('provider:.env.example','provider','.env.example',1),
  N('service:db','service','compose.yaml',1),N('port:db/5432/tcp','port','compose.yaml',3,{host:'127.0.0.1',loopback:true}),
  N('resource:volumes/data','resource','compose.yaml',5),
 ],
 edges:[
  E('requires',L,READ),E('requires',C,WRITE),E('checks',C,'condition:is_owner'),
  E('requires','tool:list_things',READ),E('requires','tool:close_thing',WRITE),E('checks','tool:close_thing','condition:is_owner'),
  E('exposes','tool:list_things',L),E('exposes','tool:close_thing',C),
  E('granted_to',READ,'role:project.admin'),E('granted_to',WRITE,'role:project.admin'),
  E('runs',L,'process:ThingStore::list'),E('runs',C,'process:ThingStore::close'),
  E('covers','test:rules_covered',READ),E('covers','test:rules_covered',WRITE),E('covers','test:rules_covered','condition:is_owner'),
  E('refuses','test:things_refused',L),E('refuses','test:things_refused',C),
  E('may_call','screen:/things',L),E('may_call','screen:/things',C),
  E('has_column','table:things','column:things.state'),E('has_column','table:things','column:things.closed_at'),E('has_column','table:things','column:things.created_at'),
  E('takes','column:things.state',OPEN),E('takes','column:things.state',CLOSED),E('stored_as','role:project.admin',ADMIN),
  E('sets','process:ThingStore::create',OPEN),E('stores','process:ThingStore::create','column:things.state'),
  E('consults','process:ThingStore::list','column:things.state'),E('consults','process:ThingStore::list','column:things.closed_at'),
  E('consults','process:ThingStore::list','column:things.created_at'),
  E('moves','process:ThingStore::close',CLOSED),E('becomes',OPEN,CLOSED),
  E('stores','process:ThingStore::close','column:things.state'),E('stores','process:ThingStore::close','column:things.closed_at'),
  E('moves','process:ThingStore::reopen',OPEN),E('becomes',CLOSED,OPEN),
  E('stores','process:ThingStore::reopen','column:things.state'),E('resets','process:ThingStore::reopen','column:things.closed_at'),
  E('removes','process:ThingStore::purge','table:things'),E('sets','process:MemberStore::grant',ADMIN),E('prepares','fixture:seed','table:things'),
  E('depends_on','layer:adapter','layer:domain'),E('reads','layer:adapter','setting:DATABASE_URL'),
  E('provides','provider:.env.example','setting:DATABASE_URL'),E('publishes','service:db','port:db/5432/tcp'),E('uses','service:db','resource:volumes/data'),
  E('calls','function:src/a.mjs#run','function:src/b.mjs#step'),
  E('executed','test:rules_covered','function:src/a.mjs#run'),E('executed','test:rules_covered','function:src/b.mjs#step'),
 ],
 unread:[],
});
const same=(a,b)=>a.kind===b.kind&&a.from===b.from&&a.to===b.to;
const without=edge=>g=>{const before=g.edges.length;g.edges=g.edges.filter(e=>!same(e,edge));assert.equal(g.edges.length,before-1,`one edge ${JSON.stringify(edge)}`);};
const withEdge=edge=>g=>{g.edges.push(edge);};
const prop=(id,name,value)=>g=>{const n=g.nodes.find(x=>x.id===id);assert(n,id);n.props[name]=value;};
const retarget=(edge,to)=>g=>{const e=g.edges.find(x=>same(x,edge));assert(e);e.to=to;};
// The checks that only warn (unsure), never fail.
const WARNINGS=['untried-seam'];
// One break of the clean output per check, and the exact problems it must give (some breaks fail two checks).
const BREAKS=[
 ['undecided-permission',without(E('requires',L,READ)),[['conflicting-rule','tool:list_things'],['undecided-permission',L]]],
 ['ungranted-permission',without(E('granted_to',READ,'role:project.admin')),[['ungranted-permission',READ]]],
 ['unused-permission',g=>{g.nodes.push(N('permission:project.audit','permission','rules.rs',20,{read_only:true}));},
  [['ungranted-permission','permission:project.audit'],['untested-rule','permission:project.audit'],['unused-permission','permission:project.audit']]],
 ['untested-rule',without(E('covers','test:rules_covered',READ)),[['untested-rule',READ]]],
 ['untested-refusal',without(E('refuses','test:things_refused',C)),[['untested-refusal',C]]],
 ['ungrantable-role',without(E('sets','process:MemberStore::grant',ADMIN)),[['ungrantable-role','role:project.admin']]],
 ['unreachable-state',without(E('sets','process:ThingStore::create',OPEN)),[['unreachable-state',CLOSED],['unreachable-state',OPEN]]],
 ['stuck-state',without(E('becomes',CLOSED,OPEN)),[['stuck-state',CLOSED]]],
 // Only a reset is left: putting the initial value back is not a change.
 ['unchanged-column',without(E('stores','process:ThingStore::close','column:things.closed_at')),[['unchanged-column','column:things.closed_at']]],
 ['unremovable-row',without(E('removes','process:ThingStore::purge','table:things')),[['unremovable-row','table:things']]],
 ['uncalled-process',prop('process:ThingStore::purge','live',false),[['uncalled-process','process:ThingStore::purge']]],
 ['one-sided-state',prop(CLOSED,'in_rust',false),[['one-sided-state',CLOSED]]],
 ['one-sided-operation',prop(C,'routed',false),[['one-sided-operation',C]]],
 ['conflicting-rule',prop('tool:close_thing','needs','read'),[['conflicting-rule','tool:close_thing']]],
 ['uncalled-operation',without(E('may_call','screen:/things',C)),[['uncalled-operation',C]]],
 ['dependency-cycle',withEdge(E('depends_on','layer:domain','layer:adapter')),[['dependency-cycle','layer:adapter'],['dependency-cycle','layer:domain']]],
 ['missing-setting',without(E('provides','provider:.env.example','setting:DATABASE_URL')),[['missing-setting','setting:DATABASE_URL']]],
 ['unread-setting',without(E('reads','layer:adapter','setting:DATABASE_URL')),[['unread-setting','setting:DATABASE_URL']]],
 ['open-port',prop('port:db/5432/tcp','loopback',false),[['open-port','port:db/5432/tcp']]],
 ['unused-resource',without(E('uses','service:db','resource:volumes/data')),[['unused-resource','resource:volumes/data']]],
 ['duplicate-id',g=>{g.nodes.push(N('table:things','table','db2.sql',7));},[['duplicate-id','table:things']]],
 ['unknown-kind',withEdge(E('may_call','screen:/things',READ)),[['unknown-kind','screen:/things']]],
 // A screen that names an operation that does not exist: the edge's end is missing, and the real one is no longer named.
 ['missing-node',retarget(E('may_call','screen:/things',C),'operation:deleteThing'),[['missing-node','screen:/things'],['uncalled-operation',C]]],
];

// ================= Stage 1: the shape of the output and the launch of the extractor =================

test('stage 1: the six broken outputs each stop the check with exit 1 and write no result',t=>{
 const good=example();
 const noRouted=example();delete noRouted.nodes[0].props.routed;
 const wrongPrefix=example();wrongPrefix.nodes[2].id='role:can_manage';
 const samples={
  'not JSON':{raw:'this is not JSON'},
  'no nodes':{json:{...good,nodes:[]}},
  'exits with 3':{json:good,exit:3},
  'times out':{json:good,sleep:5000,timeout:1},
  'a required property is missing':{json:noRouted},
  'an id that does not start with its kind':{json:wrongPrefix},
 };
 const messages={'not JSON':/JSON でない/,'no nodes':/点が 1 つも無い/,'exits with 3':/終了コード 3/,'times out':/時間切れ/,
  'a required property is missing':/operation:listUsers の性質 routed が無いか/,'an id that does not start with its kind':/ID が種類で始まらない: role:can_manage（permission）/};
 for(const [name,plan] of Object.entries(samples)){
  const f=fixture(t,{plans:[plan],git:false});
  const p=runCli(f.repo,'--output-dir',f.out(1));
  assert.equal(p.status,1,`${name}: ${p.stdout}${p.stderr}`);
  assert.match(p.stderr,messages[name],name);assert.equal(p.stdout,'',name);
  assert.equal(fs.existsSync(f.out(1)),false,`${name}: no result is written when the check could not run`);
 }
});

test('stage 1: the output shape is closed: unknown keys, an origin from the extractor, bad lines and absolute paths fail',()=>{
 const base=example();
 assert.deepEqual(outputErrors(base),[]);
 const cases=[
  [o=>{o.extra=[];},/定義の無い extra/],
  [o=>{delete o.unread;},/unread が無い/],
  [o=>{o.edges[0].origin='declaration';},/edges\[0\] に定義の無い origin/],
  [o=>{o.nodes[0].line=0;},/nodes\[0\]\.line の形が違う/],
  [o=>{o.nodes[0].file='/abs/http.rs';},/nodes\[0\]\.file の形が違う/],
  [o=>{o.nodes[0].file='src\\http.rs';},/nodes\[0\]\.file の形が違う/],
  [o=>{o.nodes[0].file='./http.rs';},/nodes\[0\]\.file の形が違う/],
  [o=>{o.edges[0].file='src//http.rs';},/edges\[0\]\.file の形が違う/],
  [o=>{o.unread[0].file='src/../http.rs';},/unread\[0\]\.file の形が違う/],
  [o=>{o.nodes[0].id='listUsers';},/nodes\[0\]\.id の形が違う/],
  [o=>{o.nodes[0].props=[];},/nodes\[0\]\.props の形が違う/],
  [o=>{o.unread[0].read_next=['a',1];},/unread\[0\]\.read_next の形が違う/],
  [o=>{o.coverage[0].total=-1;},/coverage\[0\]\.total の形が違う/],
 ];
 for(const [change,error] of cases){const o=structuredClone(base);change(o);assert.match(outputErrors(o).join('\n'),error);}
 // Every required property of the checks, its type and its allowed values.
 const node=(kind,props)=>({nodes:[{id:`${kind}:x`,kind,file:'a.rs',line:1,props}],edges:[],unread:[]});
 assert.throws(()=>merge([node('tool',{needs:'admin'})]),/tool:x の性質 needs/);
 assert.throws(()=>merge([node('state',{held:'stored',column:'t.c',in_db:true})]),/state:x の性質 in_rust/);
 assert.throws(()=>merge([node('port',{host:'0.0.0.0',loopback:'no'})]),/port:x の性質 loopback/);
 assert.doesNotThrow(()=>merge([node('state',{held:'derived'})]));
});

test('stage 1: each extractor gets argv without a shell, the root as cwd and last argument, and the earlier outputs on stdin',async t=>{
 const first=example(),record0=path.join(tempDir('asc-code-graph-record-'),'r0.json'),record1=record0.replace('r0','r1');
 t.after(()=>fs.rmSync(path.dirname(record0),{recursive:true,force:true}));
 const second={nodes:[{id:'screen:/admin',kind:'screen',file:'App.tsx',line:30}],edges:[{kind:'may_call',from:'screen:/admin',to:'operation:deleteUser',file:'App.tsx',line:31}],unread:[]};
 const f=fixture(t,{plans:[{json:first,record:record0},{json:second,record:record1}],files:{'http.rs':httpSource()},annotated:['http.rs']});
 const result=await codeGraphCheck(f.repo,{outputDir:f.out(1),decide:allow});
 const r0=JSON.parse(fs.readFileSync(record0)),r1=JSON.parse(fs.readFileSync(record1));
 assert.equal(r0.cwd,f.repo);assert.deepEqual(r0.argv,[f.repo]);
 assert.deepEqual(r0.stdin,{nodes:[],edges:[],unread:[],coverage:[]});
 assert.deepEqual(r1.stdin,{nodes:first.nodes,edges:first.edges,unread:first.unread,coverage:first.coverage});
 // The second extractor's screen now names deleteUser, so the gap exception has nothing left to cover.
 assert.equal(result.exitCode,2);
 assert.deepEqual(problems(readGraph(f.out(1))),[['stale-allow','http.rs:19'],['unchanged-column','column:users.disabled_at']]);
});

test('stage 1: an extractor the ASC guards would refuse is never started',async t=>{
 const marker=path.join(tempDir('asc-code-graph-gate-'),'started.json');t.after(()=>fs.rmSync(path.dirname(marker),{recursive:true,force:true}));
 const f=fixture(t,{plans:[{json:example(),record:marker}]});
 const seen=[];
 await assert.rejects(codeGraphCheck(f.repo,{outputDir:f.out('deny'),decide:input=>{seen.push(input.tool_input.command);return {decision:'deny',reason:'test'};}}),/を起動しない/);
 assert.equal(fs.existsSync(marker),false);
 assert.equal(seen.length,1);assert(seen[0].endsWith(f.repo),'the guard judges the argv with the repository argument');
});

test('stage 1: output over the limit fails, and a child the extractor left does not hold the run open',async t=>{
 const dir=tempDir('asc-code-graph-limit-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const big=await runExtractor([process.execPath,'-e','process.stdout.write("x".repeat(5000))'],dir,'{}',{timeoutMs:20000,limitBytes:1000});
 assert.match(big.failure,/1000 byte を超えた/);
 const started=Date.now();
 const left=await runExtractor([process.execPath,'-e',"require('child_process').spawn(process.execPath,['-e','setTimeout(()=>{},30000)'],{stdio:'inherit'}).unref();process.stdout.write('{}')"],dir,'{}',{timeoutMs:20000});
 assert.equal(left.stdout,'{}');assert(Date.now()-started<15000,'the leftover child was ended with the group');
 const missing=await runExtractor([path.join(dir,'no-such-extractor')],dir,'{}',{timeoutMs:5000});
 assert.match(missing.failure,/起動できない/);
});

test('stage 1: a missing or wrong configuration is exit 1, never a pass',async t=>{
 const f=fixture(t,{plans:[{json:example()}],git:false});
 const wrong=[
  {schema:'code-graph-config/v0',extractors:[]},
  {schema:'code-graph-config/v1',extractors:[{name:'a',command:'node x.mjs',covers:['**']}]},
  {schema:'code-graph-config/v1',extractors:[{name:'a',command:['node'],covers:['../**']}]},
  {schema:'code-graph-config/v1',extractors:[{name:'a',command:['node'],covers:['**']}],ignored:[{files:'docs/**'}]},
  {schema:'code-graph-config/v1',extractors:[{name:'a',command:['node'],covers:['**'],shell:true}]},
  // A timer over 2^31-1 ms would fire at once.
  {schema:'code-graph-config/v1',extractors:[{name:'a',command:['node'],covers:['**'],timeout_seconds:2147484}]},
 ];
 for(const config of wrong){
  fs.writeFileSync(path.join(f.repo,CONFIG_FILE),JSON.stringify(config));
  await assert.rejects(codeGraphCheck(f.repo,{decide:allow}),/code-graph\.json: /,JSON.stringify(config));
 }
 fs.rmSync(path.join(f.repo,CONFIG_FILE));
 const p=runCli(f.repo);assert.equal(p.status,1);assert.match(p.stderr,/code-graph\.json が無い/);
});

// ================= Stage 2: merge, order, checks, exceptions, report =================

test('stage 2 ①: the example gives exactly the four findings of the specification, with eleven checks without subjects (the seam check has no measurement)',async t=>{
 const f=fixture(t,{plans:[{json:example()}],files:{'http.rs':httpSource()},annotated:['http.rs']});
 const result=await codeGraphCheck(f.repo,{outputDir:f.out(1),decide:allow});
 assert.equal(result.exitCode,2);
 const graph=readGraph(f.out(1));
 const rows=graph.findings.map(({status,check,node,detail,reason})=>({status,check,node,detail,reason}));
 assert.deepEqual(rows.sort((a,b)=>a.check<b.check?-1:1),[
  {status:'unsure',check:'conflicting-rule',node:'operation:deleteUser',detail:'呼び先を決められない所の先で、ほかの規則も確かめるかもしれない',reason:null},
  {status:'known',check:'uncalled-operation',node:'operation:deleteUser',detail:`画面のコードに出てこない${UNREAD_NOTE}`,reason:'削除の画面は Issue #12 で作る'},
  {status:'problem',check:'unchanged-column',node:'column:users.disabled_at',detail:'変える処理が無く、いつも初期値のまま。使う処理: UserStore::list',reason:null},
  {status:'unsure',check:'undecided-permission',node:'operation:deleteUser',detail:'呼び先を決められない所の先で、確かめるかもしれない',reason:null},
 ]);
 const system=graph.tally.filter(row=>Object.hasOwn(checks,row.check));
 assert.equal(system.length,21);assert.equal(system.filter(row=>row.subjects===0).length,11);
 assert.equal(graph.schema,'code-graph/v1');assert(graph.edges.every(e=>e.origin==='source'));
 assert.deepEqual(graph.unread[0].read_next,['http.rs:22']);assert.equal(graph.unread[0].question,DEFAULT_QUESTION);
 // The SQLite file keeps the subjects and the results for later reading.
 const {DatabaseSync}=await import('node:sqlite');const db=new DatabaseSync(path.join(f.out(1),'code-graph.sqlite'));
 try{
  assert.equal(db.prepare("SELECT count(*) AS n FROM findings WHERE status = 'problem'").get().n,1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM blind_spots WHERE node = 'operation:deleteUser'").get().n,1);
 }finally{db.close();}
 // The CLI shows the same, and the kinds of results the check does not fail on.
 const p=runCli(f.repo,'--output-dir',f.out(2));
 assert.equal(p.status,2,p.stderr);
 for(const part of ['## problem','unchanged-column column:users.disabled_at','## known','理由: 削除の画面は Issue #12 で作る','## unsure（ソースからは決められない。2 件）',
  '## 読めない所（1 件','http.rs:22 operation:deleteUser','## 扱わない問い','順番と競合','## 対象なし（照合する対象が 0 件。合格ではない。11 件）','HTTP の経路: 2 のうち 2'])
  assert(p.stdout.includes(part),part);
});

test('stage 2 ②: reordering nodes, edges, unread and properties gives the same bytes',async t=>{
 const shuffled=example();
 shuffled.nodes.reverse();shuffled.edges.reverse();
 shuffled.nodes=shuffled.nodes.map(n=>Object.fromEntries(Object.entries({...n,...(n.props?{props:Object.fromEntries(Object.entries(n.props).reverse())}:{})}).reverse()));
 shuffled.edges=shuffled.edges.map(e=>Object.fromEntries(Object.entries(e).reverse()));
 const once=g=>text(merge([g]),inspect(merge([g]),[]));
 assert.equal(once(shuffled),once(example()));
 assert.equal(once(example()),once(example()));
 // Through the command, two runs and the reordered output write the same JSON.
 const f1=fixture(t,{plans:[{json:example()}]}),f2=fixture(t,{plans:[{json:shuffled}]});
 await codeGraphCheck(f1.repo,{outputDir:f1.out(1),decide:allow});await codeGraphCheck(f2.repo,{outputDir:f2.out(1),decide:allow});
 await codeGraphCheck(f1.repo,{outputDir:f1.out(2),decide:allow});
 const bytes=dir=>fs.readFileSync(path.join(dir,'code-graph.json'));
 assert.deepEqual(bytes(f1.out(1)),bytes(f2.out(1)));assert.deepEqual(bytes(f1.out(1)),bytes(f1.out(2)));
 assert(!bytes(f1.out(1)).includes('\r'));
});

test('stage 2 ③: the clean output has no finding and every check has subjects; one break per check gives exactly its problems',async t=>{
 const base=fixture(t,{plans:[{json:clean()}]});
 const ok=await codeGraphCheck(base.repo,{outputDir:base.out(0),decide:allow});
 const graph=readGraph(base.out(0));
 assert.equal(ok.exitCode,0,ok.report);assert.deepEqual(graph.findings,[]);
 assert.deepEqual(graph.tally.filter(row=>row.subjects===0).map(row=>row.check),[]);
 // A warning-only check (no sql problem) has its own break below, which gives an unsure finding, not a problem.
 assert.deepEqual([...new Set(BREAKS.map(([check])=>check))].sort(),[...Object.keys(checks).filter(c=>!WARNINGS.includes(c)),'duplicate-id','unknown-kind','missing-node'].sort());
 for(const [check,change,expected] of BREAKS){
  const output=clean();change(output);
  const f=fixture(t,{plans:[{json:output}],git:false});
  const result=await codeGraphCheck(f.repo,{outputDir:f.out(1),decide:allow});
  assert.equal(result.exitCode,2,check);
  assert.deepEqual(problems(readGraph(f.out(1))),expected.sort(),check);
 }
});

test('stage 2 ④: checks without subjects and unhandled files are shown apart from passes; outside Git they are unknown',async t=>{
 const f=fixture(t,{plans:[{json:clean(),covers:['src/**/*.rs']}],files:{'src/a.rs':'','src/deep/b.rs':'','README.md':'','docs/x.md':'','web/App.tsx':''},ignored:[{files:'docs/**',reason:'動くコードではない'}]});
 const result=await codeGraphCheck(f.repo,{outputDir:f.out(1),decide:allow});
 assert.equal(result.exitCode,0);
 assert.match(result.report,/## 未対応の file（Git が追跡し、どの抽出器の covers にも ignored にも当たらない。3 件）\n- \.agent-skill-chain\/code-graph\.json\n- README\.md\n- web\/App\.tsx\n/);
 assert.match(result.report,/## 対象なし（照合する対象が 0 件。合格ではない。0 件）\n- なし/);
 const small=fixture(t,{plans:[{json:example()}],git:false});
 const other=await codeGraphCheck(small.repo,{outputDir:small.out(1),decide:allow});
 assert.match(other.report,/## 未対応の file\n- 未対応は分からない/);
 assert.match(other.report,/## 対象なし（照合する対象が 0 件。合格ではない。11 件）\n- ungrantable-role\n/);
 assert.doesNotMatch(other.report,/## 検査ごとの照合\n(?:- .*\n)*- ungrantable-role:/,'a check without subjects is not listed with the compared ones');
});

test('stage 2 ⑤: an exception that is no longer needed, or written wrong, fails with exit 2',async t=>{
 const fixed=example();fixed.edges.push({kind:'may_call',from:'screen:/users',to:'operation:deleteUser',file:'App.tsx',line:20});
 const f=fixture(t,{plans:[{json:fixed}],files:{'http.rs':httpSource()},annotated:['http.rs']});
 const result=await codeGraphCheck(f.repo,{outputDir:f.out(1),decide:allow});
 assert.equal(result.exitCode,2);
 const stale=readGraph(f.out(1)).findings.find(x=>x.check==='stale-allow');
 assert.equal(stale.node,'http.rs:19');assert.match(stale.detail,/uncalled-operation の指摘は、もう無い/);
 const wrongly=[
  ['// code-graph-gap(uncalled-operation): 削除の画面を後で作る',/Issue の番号/],
  ['// code-graph-allow(no-such-check): 理由',/検査の名前が無い: no-such-check/],
  ['// code-graph-allow(toString): 理由',/検査の名前が無い: toString/],
  ['// code-graph-allow(uncalled-operation)',/書き方が違う/],
  ['# graph-allow(uncalled-operation): 理由',/書き方が違う/],
 ];
 for(const [line,detail] of wrongly){
  const source=httpSource().split('\n');source[18]=line;
  const w=fixture(t,{plans:[{json:example()}],files:{'http.rs':source.join('\r\n')},annotated:['http.rs'],git:false});
  const r=await codeGraphCheck(w.repo,{outputDir:w.out(1),decide:allow});
  const graph=readGraph(w.out(1));
  assert.equal(r.exitCode,2,line);
  assert.match(graph.findings.find(x=>x.check==='stale-allow')?.detail??'',detail,line);
  assert.equal(graph.findings.find(x=>x.check==='uncalled-operation').status,'problem',`${line}: a wrong exception excludes nothing`);
 }
 // An exception still covering an unsure finding is not stale; an allow makes the finding excluded.
 const source=httpSource().split('\n');source[18]='// code-graph-allow(undecided-permission, uncalled-operation): 監視が呼ぶ';
 const a=fixture(t,{plans:[{json:example()}],files:{'http.rs':source.join('\n')},annotated:['http.rs']});
 await codeGraphCheck(a.repo,{outputDir:a.out(1),decide:allow});
 const g=readGraph(a.out(1));
 assert.equal(g.findings.find(x=>x.check==='uncalled-operation').status,'excluded');
 assert.equal(g.findings.some(x=>x.check==='stale-allow'),false);
});

// ================= Uncertain edges, unread places and set-aside items: what the core itself decides =================

test('a may_ edge is never counted as a confirmed one: each kind leaves its subject unsure, not matched',()=>{
 const run=change=>{const g=clean();change(g);const m=merge([g]);return inspect(m,[]);};
 const cases=[
  // may_reach only: the permission may be checked.
  [g=>{g.edges=g.edges.filter(e=>!same(e,E('requires',L,READ))&&!same(e,E('requires','tool:list_things',READ)));g.edges.push(E('may_reach',L,READ),E('may_reach','tool:list_things',READ));},
   [['undecided-permission',L],['unused-permission',READ],['conflicting-rule',L],['conflicting-rule','tool:list_things']]],
  [g=>{without(E('refuses','test:things_refused',C))(g);g.edges.push(E('may_refuse','test:things_refused',C));},[['untested-refusal',C]]],
  [g=>{without(E('sets','process:MemberStore::grant',ADMIN))(g);g.edges.push(E('may_set','process:MemberStore::grant',ADMIN));},[['ungrantable-role','role:project.admin']]],
  [g=>{without(E('sets','process:ThingStore::create',OPEN))(g);g.edges.push(E('may_set','process:ThingStore::create',OPEN));},[['unreachable-state',CLOSED],['unreachable-state',OPEN]]],
  [g=>{without(E('stores','process:ThingStore::close','column:things.closed_at'))(g);without(E('removes','process:ThingStore::purge','table:things'))(g);g.edges.push(E('may_touch','process:ThingStore::purge','table:things'));},
   [['unchanged-column','column:things.closed_at'],['unremovable-row','table:things']]],
  // No test deletes from the table: still unsure, not matched. The specification's unsure condition for this check is
  // "no removes, and a may_touch to the table", with no condition on tests; a table unreadable SQL touches is not
  // counted as a match.
  [g=>{without(E('stores','process:ThingStore::close','column:things.closed_at'))(g);without(E('removes','process:ThingStore::purge','table:things'))(g);without(E('prepares','fixture:seed','table:things'))(g);g.edges.push(E('may_touch','process:ThingStore::purge','table:things'));},
   [['unchanged-column','column:things.closed_at'],['unremovable-row','table:things']]],
 ];
 for(const [change,unsure] of cases){
  const {findings,tally}=run(change);
  assert.deepEqual(findings.filter(f=>f.status==='problem'),[],JSON.stringify(unsure));
  assert.deepEqual(findings.filter(f=>f.status==='unsure').map(f=>[f.check,f.node]).sort(),unsure.sort());
  for(const [check,node] of unsure){const row=tally.find(x=>x.check===check);assert(row.matched<row.subjects,`${check} ${node} is not matched`);}
 }
});

test('an unread place alone does not lower a problem; the problem says the node has one, and a shared guard is named',()=>{
 const g=clean();without(E('requires',L,READ))(g);without(E('requires','tool:list_things',READ))(g);
 g.nodes.push(N('condition:session','condition','router.rs',3));g.edges.push(E('guarded_by',L,'condition:session'),E('covers','test:rules_covered','condition:session'));
 g.unread.push({file:'api.rs',line:12,what:'呼び先を 1 つに決められない',node:L},{file:'api.rs',line:40,what:'経路を読めない',node:null});
 const {findings}=inspect(merge([g]),[]);
 const found=findings.find(f=>f.check==='undecided-permission');
 assert.equal(found.status,'problem');
 assert.equal(found.detail,`どの規則も条件も確かめない（共通の検査 session は通る）${UNREAD_NOTE}`);
 // An unread place of a node that is not there is a broken graph.
 g.unread.push({file:'api.rs',line:50,what:'x',node:'operation:gone'});
 assert(inspect(merge([g]),[]).findings.some(f=>f.check==='missing-node'&&f.node==='operation:gone'));
});

test('nothing an extractor gives is dropped silently: duplicates and a shared setting that says something else are set aside with a reason',()=>{
 const first={nodes:[N('setting:DATABASE_URL','setting','config.rs',1,{required:true}),N('table:things','table','db.sql',1)],edges:[],unread:[]};
 const second={nodes:[N('setting:DATABASE_URL','setting','compose.yaml',4,{required:false}),N('setting:DATABASE_URL','setting','.env.example',1,{required:true}),N('table:things','table','db2.sql',9)],edges:[],unread:[]};
 const graph=merge([first,second]);
 assert.deepEqual(graph.nodes.find(n=>n.id==='setting:DATABASE_URL'),{id:'setting:DATABASE_URL',kind:'setting',file:'config.rs',line:1,props:{required:true}});
 assert.deepEqual(graph.set_aside.map(({id,file,reason})=>[id,file,reason]),[
  ['setting:DATABASE_URL','compose.yaml','同じ ID の setting を config.rs:1 で先に採った。この点の性質は採っていない'],
  ['table:things','db2.sql','同じ ID の点が db.sql:1 にある。先に読んだ点を採った'],
 ]);
 assert.deepEqual(graph.sources.filter(s=>s.node==='setting:DATABASE_URL').map(s=>s.file).sort(),['.env.example','compose.yaml','config.rs']);
 assert.deepEqual(graph.duplicates,[{node:'table:things',file:'db2.sql',line:9}]);
});

test('exceptions are read from files not added to Git yet, and unhandled files are only the tracked ones',async t=>{
 const f=fixture(t,{plans:[{json:example()}],annotated:['**/*.rs']});
 fs.writeFileSync(path.join(f.repo,'http.rs'),httpSource());
 fs.mkdirSync(path.join(f.repo,'dangling'));fs.symlinkSync(path.join(f.repo,'no-such-file.rs'),path.join(f.repo,'dangling','x.rs'));
 const result=await codeGraphCheck(f.repo,{outputDir:f.out(1),decide:allow});
 const graph=readGraph(f.out(1));
 assert.equal(graph.findings.find(x=>x.check==='uncalled-operation').status,'known');
 assert.deepEqual(problems(graph),[['unchanged-column','column:users.disabled_at']]);
 assert.match(result.report,/## 未対応の file（Git が追跡し、どの抽出器の covers にも ignored にも当たらない。1 件）\n- \.agent-skill-chain\/code-graph\.json\n/);
 const plain=fixture(t,{plans:[{json:example()}],annotated:['**/*.rs'],git:false});
 fs.mkdirSync(path.join(plain.repo,'dangling'));fs.symlinkSync(path.join(plain.repo,'gone.rs'),path.join(plain.repo,'dangling','x.rs'));
 assert.equal((await codeGraphCheck(plain.repo,{outputDir:plain.out(1),decide:allow})).exitCode,2,'a dangling link is not read as a file');
});

test('a file that may hold exceptions and changes while the extractors run stops the check',async t=>{
 // The point an exception is bound to was taken from the source before the change; the exception is read after it.
 for(const [label,body] of [['changed','// code-graph-allow(unchanged-column): moved here\n'],['added',null]]){
  const f=fixture(t,{plans:[{json:example()}],files:{'http.rs':httpSource()},annotated:['**/*.rs']});
  const target=path.join(f.repo,label==='added'?'late.rs':'http.rs');
  fs.writeFileSync(path.join(f.tools,'plan-0.json'),JSON.stringify({json:example(),write:{file:target,body:body??'// new\n'}}));
  await assert.rejects(codeGraphCheck(f.repo,{outputDir:f.out(1),decide:allow}),/検査の間に、例外を読む file が変わった（(http|late)\.rs）/,label);
  assert.equal(fs.existsSync(f.out(1)),false,label);
 }
 const same=fixture(t,{plans:[{json:example()}],files:{'http.rs':httpSource()},annotated:['**/*.rs']});
 assert.equal((await codeGraphCheck(same.repo,{outputDir:same.out(1),decide:allow})).exitCode,2,'an unchanged source is checked');
});

test('ending the command ends the extractor it started',{skip:process.platform==='win32'?'no process groups':false},async t=>{
 const record=path.join(tempDir('asc-code-graph-signal-'),'r.json');t.after(()=>fs.rmSync(path.dirname(record),{recursive:true,force:true}));
 const f=fixture(t,{plans:[{json:example(),record,sleep:60000}],git:false});
 const {spawn}=await import('node:child_process');
 const command=spawn(process.execPath,[cli,'code-graph','check',f.repo],{stdio:'ignore'});
 const ended=new Promise(resolve=>command.on('exit',(code,signal)=>resolve({code,signal})));
 for(let i=0;i<200&&!fs.existsSync(record);i++)await new Promise(r=>setTimeout(r,50));
 const {pid}=JSON.parse(fs.readFileSync(record,'utf8'));
 command.kill('SIGTERM');
 assert.deepEqual(await ended,{code:143,signal:null});
 let alive=true;
 for(let i=0;i<100&&alive;i++){try{process.kill(pid,0);await new Promise(r=>setTimeout(r,50));}catch{alive=false;}}
 assert.equal(alive,false,'the extractor is gone');
});

test('results are refused inside the repository; a bad node names its extractor; large outputs are appended without spreading',async t=>{
 const f=fixture(t,{plans:[{name:'first',json:(()=>{const o=example();o.nodes[2].id='role:can_manage';return o;})()},{name:'second',json:example()}],git:false});
 await assert.rejects(codeGraphCheck(f.repo,{outputDir:path.join(f.repo,'out'),decide:allow}),/repo の外に指定する/);
 await assert.rejects(codeGraphCheck(f.repo,{outputDir:path.join(f.repo,'..','repo','out2'),decide:allow}),/repo の外に指定する/);
 assert.equal(fs.existsSync(path.join(f.repo,'out')),false);
 // Another spelling of the repository: letter case on a case-insensitive file system, and a link to it.
 const upper=path.join(f.root,'REPO');
 if(fs.existsSync(upper))await assert.rejects(codeGraphCheck(f.repo,{outputDir:path.join(upper,'out3'),decide:allow}),/repo の外に指定する/);
 fs.symlinkSync(f.repo,path.join(f.root,'link'));
 await assert.rejects(codeGraphCheck(f.repo,{outputDir:path.join(f.root,'link','out4'),decide:allow}),/repo の外に指定する/);
 assert.deepEqual(fs.readdirSync(f.repo).sort(),['.agent-skill-chain'],'nothing was created in the repository');
 await assert.rejects(codeGraphCheck(f.repo,{outputDir:f.out(1),decide:allow}),/抽出器 first の出力の点が違う: ID が種類で始まらない/);
 const many=Array.from({length:1_000_000},(_,i)=>i);
 assert.throws(()=>[].push(...many),RangeError,'a spread push of this size fails, so the helper is what makes it pass');
 assert.equal(appendAll([0],many).length,1_000_001);
});

test('the repository and the output parent are compared by exact device and file ID, not by rounded numbers',async t=>{
 const f=fixture(t,{plans:[{name:'first',json:example()}],git:false});
 // File IDs that differ only below 2^53 precision: as Numbers they are equal, as BigInt they are not.
 const real=fs.statSync,repo=fs.realpathSync(f.repo);
 t.mock.method(fs,'statSync',(file,options)=>{
  const s=real(file,options);
  if(!options?.bigint)return s.isDirectory()?Object.assign(Object.create(Object.getPrototypeOf(s)),s,{dev:1,ino:2**60}):s;
  if(!s.isDirectory())return s;
  return Object.assign(Object.create(Object.getPrototypeOf(s)),s,{dev:1n,ino:file===repo?2n**60n+1n:2n**60n+3n});
 });
 const out=await codeGraphCheck(f.repo,{outputDir:f.out(1),decide:allow});
 assert.ok(fs.existsSync(path.join(out.outputDir,'code-graph.json')),'an output directory outside the repository is accepted');
});

test('the same node from two extractors is no duplicate; a tool whose exposed operation is undecided is unsure, not matched',()=>{
 const one={nodes:[N('table:things','table','db.sql',1)],edges:[],unread:[]};
 const twice=merge([one,structuredClone(one)]);
 assert.deepEqual([twice.duplicates,twice.set_aside],[[],[]]);
 const g=clean();without(E('requires',L,READ))(g);g.edges.push(E('may_reach',L,READ));
 const {findings,tally}=inspect(merge([g]),[]);
 assert.deepEqual(findings.filter(f=>f.status==='problem'),[]);
 assert.deepEqual(findings.filter(f=>f.check==='conflicting-rule').map(f=>[f.node,f.status]).sort(),[[L,'unsure'],['tool:list_things','unsure']]);
 const row=tally.find(x=>x.check==='conflicting-rule');assert.equal(row.matched,row.subjects-2);
});

test('a report of many rows is built, and an unreadable directory outside Git is reported instead of stopping the check',async t=>{
 // 150 000 rows: past the size where a spread push of the report's lines fails (about 130 000 on Node 24).
 const big=example();big.unread=Array.from({length:150_000},(_,i)=>({file:'http.rs',line:i+1,what:'読めない',node:null}));
 const f=fixture(t,{plans:[{json:big}],git:false});
 const result=await codeGraphCheck(f.repo,{outputDir:f.out(1),decide:allow});
 assert.match(result.report,/## 読めない所（150000 件/);
 if(process.platform==='win32'||process.getuid?.()===0)return;
 const g=fixture(t,{plans:[{json:example()}],files:{'http.rs':httpSource(),'locked/a.rs':''},annotated:['**/*.rs'],git:false});
 fs.chmodSync(path.join(g.repo,'locked'),0o000);
 let locked;
 try{locked=await codeGraphCheck(g.repo,{outputDir:g.out(1),decide:allow});}finally{fs.chmodSync(path.join(g.repo,'locked'),0o755);}
 assert.match(locked.report,/## 例外を探せなかった directory（1 件。読めない）\n- locked（EACCES）/);
 assert.equal(readGraph(g.out(1)).findings.find(x=>x.check==='uncalled-operation').status,'known');
});

test('the help, the command list and the configuration globs',()=>{
 const help=spawnSync(process.execPath,[cli,'code-graph','--help'],{encoding:'utf8'});
 assert.equal(help.status,0);assert.equal(help.stderr,'','help does not load node:sqlite');assert.match(help.stdout,/code-graph check <repo>/);
 const caps=JSON.parse(spawnSync(process.execPath,[cli,'capabilities'],{encoding:'utf8'}).stdout);assert(caps.commands.includes('code-graph'));
 const usage=spawnSync(process.execPath,[cli,'code-graph','check'],{encoding:'utf8'});assert.equal(usage.status,1);
 const m=globMatcher('src/**/*.rs');
 assert(m('src/a.rs'));assert(m('src/x/y/a.rs'));assert(!m('src/a.rsx'));assert(!m('lib/src/a.rs'));
 assert(globMatcher('docs/**')('docs/a/b.md'));assert(!globMatcher('docs/**')('docsx/a'));assert(globMatcher('a?.json')('ab.json'));assert(!globMatcher('*.rs')('a/b.rs'));
});

test('untried-seam warns, never fails: a call whose two ends no single test was measured running, and no subjects without a measurement',async t=>{
 const seam=['function:src/a.mjs#run','→ function:src/b.mjs#step（src.rs:1）: 両端を通った試験が無い'];
 const runs=[['両端を同じ試験が通った',g=>g,[]],
  ['片方だけを通った',without(E('executed','test:rules_covered','function:src/b.mjs#step')),[seam]],
  ['別々の試験が通った',g=>{without(E('executed','test:rules_covered','function:src/b.mjs#step'))(g);g.edges.push(E('executed','test:things_refused','function:src/b.mjs#step'));},[seam]],
  // A whole file's run passing both ends may be two tests, one per end: still a seam, said to be measured by file.
  ['試験の file の run だけが両端を通った',g=>{
   for(const end of ['function:src/a.mjs#run','function:src/b.mjs#step'])without(E('executed','test:rules_covered',end))(g);
   g.nodes.push(N('test:tests.rs','test','tests.rs',1,{level:'file'}));
   g.edges.push(E('executed','test:tests.rs','function:src/a.mjs#run'),E('executed','test:tests.rs','function:src/b.mjs#step'));
  },[[seam[0],'→ function:src/b.mjs#step（src.rs:1）: 両端を同じ試験の file が通ったが、同じ 1 件の試験とは限らない（試験ごとに測ると分かる）']]]];
 for(const [name,change,expected] of runs){
  const output=clean();change(output);
  const f=fixture(t,{plans:[{json:output}],git:false});
  const result=await codeGraphCheck(f.repo,{outputDir:f.out(1),decide:allow});
  const graph=readGraph(f.out(1));
  assert.equal(result.exitCode,0,name);
  assert.deepEqual(graph.findings.filter(x=>x.check==='untried-seam').map(x=>[x.node,x.detail]),expected,name);
  assert.equal(graph.findings.filter(x=>x.check==='untried-seam'&&x.status!=='unsure').length,0,name);
 }
 const unmeasured=clean();unmeasured.edges=unmeasured.edges.filter(e=>e.kind!=='executed');
 const f=fixture(t,{plans:[{json:unmeasured}],git:false});
 await codeGraphCheck(f.repo,{outputDir:f.out(1),decide:allow});
 assert.equal(readGraph(f.out(1)).tally.find(row=>row.check==='untried-seam').subjects,0);
});
