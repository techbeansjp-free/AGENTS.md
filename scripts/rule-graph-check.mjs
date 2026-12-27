#!/usr/bin/env node
/**
 * #2551 (#2550 phase 1): the checker of the ASC rule graph (rules/asc-rule-graph.json). Development only: not in the
 * distributed package (package.json "files"), so the hooks never load node:sqlite (Node 22 prints an ExperimentalWarning).
 *
 * It loads the JSON into node:sqlite as flat tables (variables, domain_values, nodes, node_vars, edges, conditions,
 * effects, feasible, invariants, refs, vocabulary, examples) and checks:
 * - the graph, with recursive CTEs: reachability from the start nodes, dead ends (a node that is not terminal and has no
 *   exit), cycles without a bound (a bound on a variable that an edge of the same strongly connected component resets
 *   bounds nothing), edges of a tested type without a test ref;
 * - every decision node by brute force over its finite domain (the product of its variables' values, cut to the feasible
 *   rows): overlap (an assignment whose rows of the highest matching priority lead to different outcomes), gap (an
 *   assignment no row matches) and unreachable rows (a row no assignment selects);
 * - the invariants: on the decision domain (independent-of, has-exit, expect, uniform-meaning, single-carrier,
 *   message-domain, vocabulary) and on the explored state space (all-paths-through, state-bound), which is written to
 *   the tables states and state_edges and read with recursive CTEs;
 * - that every code, doc and test ref resolves (the file exists and names the declaration, heading or test).
 * - #2594, the ways to write (writeGuidance, against src/write-guidance.mjs): every kind of WRITE_GUIDANCE is listed in
 *   the graph and every kind of the graph is in it (missing, orphan); every decision of the hook has a kind: each function
 *   of DECISIONS (src/edit-context.mjs) is the code of a kind, each DENY_KINDS way of the external guard has its kind, and
 *   each class of EXTERNAL_DECISION that asks is named by a kind (uncovered); a deny or ask is built only through guided()
 *   (literal: no `decision:'deny'|'ask'` in src/ outside src/write-guidance.mjs); each kind names a line of the index and
 *   the index is at most 10 lines (group).
 * A violation is keyed by its check and the ids of its elements, never by its message. The baseline
 * (rules/asc-rule-graph.baseline.json) pins the known ones with a label (B1…, C1…): the run fails on a violation not in it
 * and on a baseline entry no longer found (fixed: remove it), so the list only shrinks on purpose.
 *
 * Usage: node scripts/rule-graph-check.mjs [--graph <json>] [--baseline <json>|--no-baseline] [--db <new .sqlite file>]
 *        [--json] [--root <repo>]. Exit 0: no new and no stale violation; 1: there are; 2: the input cannot be read.
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const HERE=path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ROOT=path.resolve(HERE,'..');
export const DEFAULT_GRAPH='rules/asc-rule-graph.json';
export const DEFAULT_BASELINE='rules/asc-rule-graph.baseline.json';
const TRAVERSED=['row','transition','flow','emits'];
const MAX_STATES=200000;

const json=value=>JSON.stringify(value);
const domainOf=v=>v.type==='bool'?[false,true]:v.type==='int'?Array.from({length:v.max-v.min+1},(_,i)=>v.min+i):v.values;
function parseRef(ref){
 const m=/^(code|doc|test):([^#]+)#(.+)$/.exec(String(ref));
 if(!m)throw Error(`a ref is not <code|doc|test>:<file>#<name>: ${ref}`);
 return {kind:m[1],file:m[2],name:m[3]};
}

/** A bound on a variable bounds its edge only when the edge raises the variable (+1) and its condition caps it (le, lt
 * or eq). A bound by something else (an owner's approval) is taken as declared. An edge without a bound bounds nothing. */
function boundHolds(e,variables,constants={}){
 if(!e.bound)return false;
 if(e.bound.var===undefined)return typeof e.bound.by==='string'&&e.bound.by.length>0;
 // (review L1) Only a row's condition is applied by the explorer, and a cap must keep the raised value within the
 // variable's maximum: the largest value the row fires at is the cap for le and eq and one less for lt (#2554).
 const max=variables.find(v=>v.id===e.bound.var)?.max,cap=value=>typeof value==='string'&&constants[value]?constants[value].value:value;
 const highest={le:x=>x,eq:x=>x,lt:x=>x-1};
 return e.type==='row'&&e.set?.[e.bound.var]==='+1'&&(e.when??[]).some(([v,op,value])=>v===e.bound.var&&Object.hasOwn(highest,op)&&Number.isInteger(cap(value))&&highest[op](cap(value))<max);
}

/** Load the graph into a new node:sqlite database (':memory:' or a new file) as flat tables. */
export async function buildDb(graph,dbPath=':memory:'){
 const {DatabaseSync}=await import('node:sqlite');
 const db=new DatabaseSync(dbPath);
 db.exec(`
  CREATE TABLE variables(id TEXT PRIMARY KEY,type TEXT NOT NULL,role TEXT NOT NULL,min INTEGER,max INTEGER,initial TEXT,about TEXT);
  CREATE TABLE domain_values(var TEXT NOT NULL,ord INTEGER NOT NULL,value TEXT NOT NULL,PRIMARY KEY(var,ord));
  CREATE TABLE nodes(id TEXT PRIMARY KEY,type TEXT NOT NULL,domain TEXT,label TEXT,start INTEGER NOT NULL,terminal INTEGER NOT NULL,gate INTEGER NOT NULL,attrs TEXT);
  CREATE TABLE node_vars(node TEXT NOT NULL,ord INTEGER NOT NULL,var TEXT NOT NULL,PRIMARY KEY(node,var));
  CREATE TABLE edges(id TEXT PRIMARY KEY,src TEXT NOT NULL,dst TEXT NOT NULL,type TEXT NOT NULL,priority INTEGER NOT NULL,tbl TEXT,bound TEXT,bound_ok INTEGER NOT NULL,meaning TEXT,source TEXT,note TEXT);
  CREATE TABLE edge_types(type TEXT PRIMARY KEY,requires_test INTEGER NOT NULL,about TEXT);
  CREATE TABLE conditions(owner_kind TEXT NOT NULL,owner TEXT NOT NULL,ord INTEGER NOT NULL,var TEXT NOT NULL,op TEXT NOT NULL,value TEXT NOT NULL);
  CREATE TABLE effects(edge TEXT NOT NULL,var TEXT NOT NULL,value TEXT NOT NULL);
  CREATE TABLE resets(edge TEXT NOT NULL,var TEXT NOT NULL);
  CREATE TABLE feasible(id TEXT PRIMARY KEY,node TEXT NOT NULL);
  CREATE TABLE invariants(id TEXT PRIMARY KEY,kind TEXT NOT NULL,params TEXT NOT NULL,about TEXT);
  CREATE TABLE refs(owner_kind TEXT NOT NULL,owner TEXT NOT NULL,kind TEXT NOT NULL,file TEXT NOT NULL,name TEXT NOT NULL);
  CREATE TABLE evaluators(edge TEXT NOT NULL,file TEXT NOT NULL,name TEXT NOT NULL);
  CREATE TABLE vocabulary(term TEXT PRIMARY KEY,target TEXT NOT NULL,literal TEXT,effect TEXT,effect_phrase TEXT,basis TEXT,literal_source TEXT);
  CREATE TABLE aliases(term TEXT NOT NULL,alias TEXT NOT NULL);
  CREATE TABLE examples(ord INTEGER PRIMARY KEY,node TEXT NOT NULL,assign TEXT NOT NULL,command TEXT,gen TEXT,files TEXT,expect TEXT NOT NULL);
  CREATE TABLE flow_node_types(type TEXT PRIMARY KEY);
  CREATE TABLE constants(id TEXT PRIMARY KEY,value TEXT NOT NULL);
  CREATE TABLE states(id INTEGER PRIMARY KEY,node TEXT NOT NULL,vars TEXT NOT NULL,flags TEXT NOT NULL,start INTEGER NOT NULL);
  CREATE TABLE state_edges(src INTEGER NOT NULL,dst INTEGER NOT NULL,edge TEXT NOT NULL);
 `);
 const ins=(sql,rows)=>{const st=db.prepare(sql);for(const r of rows)st.run(...r);};
 const refRows=(kind,owner,refs)=>(refs??[]).map(r=>{const p=parseRef(r);return [kind,owner,p.kind,p.file,p.name];});
 const condRows=(kind,owner,when)=>(when??[]).map(([v,op,value],i)=>[kind,owner,i,v,op,json(value)]);
 ins('INSERT INTO constants VALUES(?,?)',Object.entries(graph.constants??{}).map(([id,c])=>[id,json(c.value)]));
 ins('INSERT INTO refs VALUES(?,?,?,?,?)',Object.entries(graph.constants??{}).flatMap(([id,c])=>refRows('constant',id,c.refs)));
 ins('INSERT INTO variables VALUES(?,?,?,?,?,?,?)',graph.variables.map(v=>[v.id,v.type,v.role,v.min??null,v.max??null,v.initial===undefined?null:json(v.initial),v.about??null]));
 ins('INSERT INTO domain_values VALUES(?,?,?)',graph.variables.flatMap(v=>domainOf(v).map((value,i)=>[v.id,i,json(value)])));
 ins('INSERT INTO refs VALUES(?,?,?,?,?)',graph.variables.flatMap(v=>refRows('variable',v.id,v.refs)));
 ins('INSERT INTO flow_node_types VALUES(?)',graph.flowNodeTypes.map(t=>[t]));
 ins('INSERT INTO edge_types VALUES(?,?,?)',Object.entries(graph.edgeTypes).map(([t,e])=>[t,e.requiresTest?1:0,e.about??null]));
 ins('INSERT INTO nodes VALUES(?,?,?,?,?,?,?,?)',graph.nodes.map(n=>[n.id,n.type,n.domain??null,n.label??null,n.start?1:0,n.terminal?1:0,n.gate?1:0,json(n.attrs??{})]));
 ins('INSERT INTO node_vars VALUES(?,?,?)',graph.nodes.flatMap(n=>(n.vars??[]).map((v,i)=>[n.id,i,v])));
 ins('INSERT INTO refs VALUES(?,?,?,?,?)',graph.nodes.flatMap(n=>refRows('node',n.id,n.refs)));
 ins('INSERT INTO edges VALUES(?,?,?,?,?,?,?,?,?,?,?)',graph.edges.map(e=>[e.id,e.from,e.to,e.type,e.priority??0,e.table??null,e.bound?json(e.bound):null,boundHolds(e,graph.variables,graph.constants)?1:0,e.meaning??null,e.source??null,e.note??null]));
 ins('INSERT INTO conditions VALUES(?,?,?,?,?,?)',graph.edges.flatMap(e=>condRows('edge',e.id,e.when)));
 ins('INSERT INTO effects VALUES(?,?,?)',graph.edges.flatMap(e=>Object.entries(e.set??{}).map(([v,value])=>[e.id,v,json(value)])));
 ins('INSERT INTO resets VALUES(?,?)',graph.edges.flatMap(e=>(e.resets??[]).map(v=>[e.id,v])));
 ins('INSERT INTO refs VALUES(?,?,?,?,?)',graph.edges.flatMap(e=>refRows('edge',e.id,e.refs)));
 ins('INSERT INTO evaluators VALUES(?,?,?)',graph.edges.flatMap(e=>(e.evaluators??[]).map(r=>{const p=parseRef(r);return [e.id,p.file,p.name];})));
 ins('INSERT INTO refs VALUES(?,?,?,?,?)',graph.edges.flatMap(e=>(e.evaluators??[]).map(r=>{const p=parseRef(r);return ['evaluator',e.id,p.kind,p.file,p.name];})));
 ins('INSERT INTO feasible VALUES(?,?)',graph.feasible.map(f=>[f.id,f.node]));
 ins('INSERT INTO conditions VALUES(?,?,?,?,?,?)',graph.feasible.flatMap(f=>condRows('feasible',f.id,f.when)));
 ins('INSERT INTO invariants VALUES(?,?,?,?)',graph.invariants.map(i=>{const params={...i};for(const k of ['id','kind','about','refs'])delete params[k];return [i.id,i.kind,json(params),i.about??null];}));
 ins('INSERT INTO refs VALUES(?,?,?,?,?)',graph.invariants.flatMap(i=>refRows('invariant',i.id,i.refs)));
 ins('INSERT INTO vocabulary VALUES(?,?,?,?,?,?,?)',graph.vocabulary.map(v=>[v.term,v.target,v.literal??null,v.effect??null,v.effectPhrase??null,v.basis??null,v.literalSource??null]));
 ins('INSERT INTO aliases VALUES(?,?)',graph.vocabulary.flatMap(v=>(v.aliases??[]).map(a=>[v.term,a])));
 ins('INSERT INTO refs VALUES(?,?,?,?,?)',graph.vocabulary.flatMap(v=>refRows('vocabulary',v.term,[v.doc])));
 ins('INSERT INTO refs VALUES(?,?,?,?,?)',(graph.writeGuidance??[]).flatMap(w=>refRows('guidance',w.kind,[w.code])));
 ins('INSERT INTO examples VALUES(?,?,?,?,?,?,?)',graph.examples.map((x,i)=>[i,x.node,json(x.assign),x.command??null,x.repeat?json(x.repeat):null,x.files?json(x.files):null,x.expect]));
 return db;
}

/** The model read back from the database: the decision nodes, their rows and feasible rows, as plain objects. */
function readModel(db){
 const parse=s=>s===null?null:JSON.parse(s);
 const variables=new Map(db.prepare('SELECT * FROM variables').all().map(v=>[v.id,{...v,initial:parse(v.initial),values:db.prepare('SELECT value FROM domain_values WHERE var=? ORDER BY ord').all(v.id).map(r=>JSON.parse(r.value))}]));
 const conds=(kind,owner)=>db.prepare('SELECT var,op,value FROM conditions WHERE owner_kind=? AND owner=? ORDER BY ord').all(kind,owner).map(c=>({var:c.var,op:c.op,value:JSON.parse(c.value)}));
 const nodes=new Map(db.prepare('SELECT * FROM nodes').all().map(n=>[n.id,{...n,attrs:JSON.parse(n.attrs),vars:db.prepare('SELECT var FROM node_vars WHERE node=? ORDER BY ord').all(n.id).map(r=>r.var)}]));
 const edges=db.prepare('SELECT * FROM edges').all().map(e=>({...e,bound:parse(e.bound),when:conds('edge',e.id),
  set:Object.fromEntries(db.prepare('SELECT var,value FROM effects WHERE edge=?').all(e.id).map(r=>[r.var,JSON.parse(r.value)]))}));
 const feasible=db.prepare('SELECT * FROM feasible').all().map(f=>({...f,when:conds('feasible',f.id)}));
 const constants=Object.fromEntries(db.prepare('SELECT * FROM constants').all().map(c=>[c.id,JSON.parse(c.value)]));
 return {variables,nodes,edges,feasible,constants};
}

const constant=(model,value)=>typeof value==='string'&&Object.hasOwn(model.constants,value)?model.constants[value]:value;
function holds(model,c,a){
 if(!Object.hasOwn(a,c.var))return false;
 const x=a[c.var],v=constant(model,c.value);
 switch(c.op){
  case 'eq':return x===v;case 'ne':return x!==v;case 'in':return v.includes(x);case 'nin':return !v.includes(x);
  case 'le':return x<=v;case 'lt':return x<v;case 'ge':return x>=v;case 'gt':return x>v;
  default:throw Error(`unknown operator ${c.op}`);
 }
}
const matches=(model,when,a)=>when.every(c=>holds(model,c,a));
function product(model,vars,fixed={}){
 let out=[{...fixed}];
 for(const v of vars){if(Object.hasOwn(fixed,v))continue;const values=model.variables.get(v).values;out=out.flatMap(a=>values.map(x=>({...a,[v]:x})));}
 return out;
}
const feasibleRows=(model,node)=>model.feasible.filter(f=>f.node===node);
const isFeasible=(model,node,a)=>{const rows=feasibleRows(model,node);return !rows.length||rows.some(f=>matches(model,f.when,a));};
const rowsOf=(model,node,table=undefined)=>model.edges.filter(e=>e.src===node&&e.type==='row'&&(table===undefined||e.tbl===table));
/** The rows of the highest priority among those matching the assignment. */
function winners(model,rows,a){
 const hit=rows.filter(r=>matches(model,r.when,a));
 if(!hit.length)return [];
 const top=Math.max(...hit.map(r=>r.priority));
 return hit.filter(r=>r.priority===top);
}
const outcomeKey=r=>json([r.dst,r.set]);
const show=a=>Object.entries(a).map(([k,v])=>`${k}=${v}`).join(', ');
const referenced=rows=>[...new Set(rows.flatMap(r=>r.when.map(c=>c.var)))];
const project=(a,vars)=>Object.fromEntries(vars.filter(v=>Object.hasOwn(a,v)).sort().map(v=>[v,a[v]]));

function domainOfNode(model,node){return product(model,model.nodes.get(node).vars).filter(a=>isFeasible(model,node,a));}

function decisionChecks(model,add){
 for(const node of model.nodes.values()){
  if(!node.vars.length)continue;
  const rows=rowsOf(model,node.id),vars=referenced(rows),used=new Map(rows.map(r=>[r.id,0])),matched=new Set();
  const gaps=new Map(),overlaps=new Map();
  for(const a of domainOfNode(model,node.id)){
   for(const r of rows)if(matches(model,r.when,a))matched.add(r.id);
   const win=winners(model,rows,a);
   for(const r of win)used.set(r.id,used.get(r.id)+1);
   if(!win.length){const p=project(a,vars);gaps.set(json(p),p);continue;}
   if(new Set(win.map(outcomeKey)).size>1){const ids=win.map(r=>r.id).sort(),k=ids.join('|');if(!overlaps.has(k))overlaps.set(k,{ids,a});}
  }
  for(const p of gaps.values())add({check:'gap',key:`${node.id}:${json(p)}`,basis:'derived',elements:[node.id],message:`${node.id}: no row matches ${show(p)||'(every assignment)'}`});
  for(const {ids,a} of overlaps.values())add({check:'overlap',key:`${node.id}:${ids.join('|')}`,basis:'derived',elements:ids,message:`${node.id}: rows ${ids.join(', ')} of the same priority match ${show(a)} with different outcomes`});
  for(const [id,count] of used)if(!count)add({check:'unreachable-row',key:id,basis:'derived',elements:[id],message:`${node.id}: row ${id} ${matched.has(id)?'always loses to a row of higher priority':'matches no feasible assignment'}`});
 }
}

/** Breadth-first over (node, state variables, gate flags), cut at MAX_STATES. Writes states and state_edges. */
function explore(model,db,gates){
 const stateVars=[...model.variables.values()].filter(v=>v.role==='state');
 const initial=Object.fromEntries(stateVars.map(v=>[v.id,v.initial]));
 const ids=new Map(),queue=[],info=[],overflow=new Map();
 const insState=db.prepare('INSERT INTO states VALUES(?,?,?,?,?)'),insEdge=db.prepare('INSERT INTO state_edges VALUES(?,?,?)');
 const key=(node,sv,flags)=>json([node,sv,flags]);
 const visit=(node,sv,flags,start,from=null)=>{
  const k=key(node,sv,flags);let id=ids.get(k);
  if(id===undefined){
   if(ids.size>=MAX_STATES)throw Error(`the state space exceeds ${MAX_STATES} states`);
   id=ids.size;ids.set(k,id);const f=gates.map((g,i)=>flags[i]||g===node?1:0);
   info[id]={node,sv,flags:f,from};insState.run(id,node,json(sv),json(f),start?1:0);queue.push(id);
  }
  return id;
 };
 for(const n of model.nodes.values())if(n.start)visit(n.id,initial,gates.map(g=>g===n.id?1:0),true);
 const apply=(sv,set,edge)=>{
  const next={...sv};
  for(const [v,value] of Object.entries(set)){
   const variable=model.variables.get(v);
   if(value==='+1'){const n=next[v]+1;if(n>variable.max){next[v]=variable.max;overflow.set(`${edge}:${v}`,{edge,var:v});}else next[v]=n;}
   else next[v]=value;
  }
  return next;
 };
 while(queue.length){
  const id=queue.shift(),{node,sv,flags}=info[id],n=model.nodes.get(node);
  let steps;
  if(n.vars.length){
   const fixed=Object.fromEntries(n.vars.filter(v=>model.variables.get(v).role==='state').map(v=>[v,sv[v]]));
   const rows=rowsOf(model,node);
   steps=product(model,n.vars,fixed).filter(a=>isFeasible(model,node,a)).flatMap(a=>winners(model,rows,a));
  }else steps=model.edges.filter(e=>e.src===node&&TRAVERSED.includes(e.type));
  const seen=new Set();
  for(const e of steps){
   const next=apply(sv,e.set,e.id),to=visit(e.dst,next,flags,false,{state:id,edge:e.id}),k=`${to}\0${e.id}`;
   if(!seen.has(k)){seen.add(k);insEdge.run(id,to,e.id);}
  }
 }
 const witness=id=>{const path=[];for(let s=info[id];s?.from;s=info[s.from.state])path.unshift(s.from.edge);return path;};
 return {info,witness,overflow,count:ids.size};
}

function graphChecks(db,add){
 const flowTypes="SELECT type FROM flow_node_types",trav=`(${TRAVERSED.map(t=>`'${t}'`).join(',')})`;
 const reach=db.prepare(`WITH RECURSIVE r(n) AS (SELECT id FROM nodes WHERE start=1 UNION SELECT e.dst FROM edges e JOIN r ON e.src=r.n WHERE e.type IN ${trav})
  SELECT id FROM nodes WHERE type IN (${flowTypes}) AND id NOT IN (SELECT n FROM r) ORDER BY id`).all();
 for(const {id} of reach)add({check:'unreachable-node',key:id,basis:'derived',elements:[id],message:`${id} is not reachable from a start node`});
 const dead=db.prepare(`SELECT id FROM nodes n WHERE type IN (${flowTypes}) AND terminal=0 AND NOT EXISTS (SELECT 1 FROM edges e WHERE e.src=n.id AND e.type IN ${trav}) ORDER BY id`).all();
 for(const {id} of dead)add({check:'dead-end',key:id,basis:'derived',elements:[id],message:`${id} is not terminal and has no exit`});
 // Cycles: a bound on a variable is void when an edge in the same strongly connected component resets it.
 db.exec(`CREATE TEMP TABLE reach AS WITH RECURSIVE r(a,b) AS (SELECT src,dst FROM edges WHERE type IN ${trav} UNION SELECT r.a,e.dst FROM r JOIN edges e ON e.src=r.b WHERE e.type IN ${trav}) SELECT a,b FROM r;
  CREATE TEMP TABLE unbounded AS SELECT e.id,e.src,e.dst FROM edges e WHERE e.type IN ${trav} AND (e.bound_ok=0 OR (json_extract(e.bound,'$.var') IS NOT NULL AND EXISTS (
   SELECT 1 FROM resets z JOIN edges x ON x.id=z.edge WHERE z.var=json_extract(e.bound,'$.var')
    AND EXISTS (SELECT 1 FROM reach WHERE a=e.src AND b=x.src) AND EXISTS (SELECT 1 FROM reach WHERE a=x.src AND b=e.src))));
  CREATE TEMP TABLE ureach AS WITH RECURSIVE r(a,b) AS (SELECT src,dst FROM unbounded UNION SELECT r.a,u.dst FROM r JOIN unbounded u ON u.src=r.b) SELECT a,b FROM r;`);
 const cyclic=db.prepare('SELECT DISTINCT a FROM ureach WHERE a=b ORDER BY a').all().map(r=>r.a),done=new Set();
 for(const a of cyclic){
  if(done.has(a))continue;
  const comp=db.prepare('SELECT b FROM ureach WHERE a=? AND b IN (SELECT a FROM ureach WHERE b=?) ORDER BY b').all(a,a).map(r=>r.b);
  comp.forEach(n=>done.add(n));
  const inside=db.prepare(`SELECT id FROM unbounded WHERE src IN (SELECT value FROM json_each(?)) AND dst IN (SELECT value FROM json_each(?)) ORDER BY id`).all(json(comp),json(comp)).map(r=>r.id);
  add({check:'unbounded-cycle',key:inside.join('|'),basis:'derived',elements:inside,message:`a cycle through ${comp.join(', ')} has no effective bound (edges without a bound, or a bound that does not hold or that its own component resets: ${inside.join(', ')})`});
 }
 const untested=db.prepare(`SELECT e.id FROM edges e JOIN edge_types t ON t.type=e.type WHERE t.requires_test=1 AND NOT EXISTS (SELECT 1 FROM refs r WHERE r.owner_kind='edge' AND r.owner=e.id AND r.kind='test') ORDER BY e.id`).all();
 for(const {id} of untested)add({check:'untested-edge',key:id,basis:'derived',elements:[id],message:`${id} has no test ref`});
}

function invariantChecks(model,db,root,add){
 const invariants=db.prepare('SELECT * FROM invariants').all().map(i=>({...i,...JSON.parse(i.params)}));
 const gates=invariants.filter(i=>i.kind==='all-paths-through');
 const space=explore(model,db,gates.map(g=>g.gate));
 for(const [gi,g] of gates.entries()){
  const flag=`json_extract(flags,'$[${gi}]')`;
  const bad=db.prepare(`SELECT id FROM states WHERE node=? AND ${flag}=0 ORDER BY id LIMIT 1`).get(g.target);
  if(!bad)continue;
  // The edges where a run leaves every way through the gate and still reaches the target.
  const escapes=db.prepare(`WITH RECURSIVE
   toGate(s) AS (SELECT id FROM states WHERE node=? UNION SELECT e.src FROM state_edges e JOIN toGate t ON e.dst=t.s),
   toTarget(s) AS (SELECT id FROM states WHERE node=? AND ${flag}=0 UNION SELECT e.src FROM state_edges e JOIN toTarget t ON e.dst=t.s JOIN states x ON x.id=e.src WHERE json_extract(x.flags,'$[${gi}]')=0)
   SELECT DISTINCT e.edge FROM state_edges e JOIN states a ON a.id=e.src JOIN states b ON b.id=e.dst
   WHERE json_extract(a.flags,'$[${gi}]')=0 AND e.src IN (SELECT s FROM toGate) AND e.dst NOT IN (SELECT s FROM toGate) AND e.dst IN (SELECT s FROM toTarget) ORDER BY e.edge`).all(g.gate,g.target).map(r=>r.edge);
  for(const edge of escapes)add({check:'gate-bypass',key:`${g.id}:${edge}`,basis:'derived',elements:[edge],message:`${g.id}: ${edge} reaches ${g.target} without passing ${g.gate}`});
  if(!escapes.length)add({check:'gate-bypass',key:`${g.id}:start`,basis:'derived',elements:[],message:`${g.id}: ${g.target} is reached without ${g.gate}: ${space.witness(bad.id).join(' → ')}`});
 }
 for(const inv of invariants){
  if(inv.kind==='state-bound'){
   const [v,op,value]=inv.bound,scope=inv.when.map(([var_,o,x])=>({var:var_,op:o,value:x}));
   const breaks=s=>Boolean(s)&&matches(model,scope,s.sv)&&!holds(model,{var:v,op,value},s.sv);
   // Keyed by each edge that breaks the bound from a state that kept it, so a new way to break it is a new violation.
   const crossing=new Map();
   for(const e of db.prepare('SELECT src,dst,edge FROM state_edges ORDER BY src,dst').all())if(breaks(space.info[e.dst])&&!breaks(space.info[e.src])&&!crossing.has(e.edge))crossing.set(e.edge,{hit:e.dst,path:[...space.witness(e.src),e.edge]});
   for(const n of space.info.keys())if(breaks(space.info[n])&&!space.info[n].from&&!crossing.has('start'))crossing.set('start',{hit:n,path:[]});
   for(const [edge,{hit,path:trail}] of [...crossing].sort(([a],[b])=>a<b?-1:1))add({check:'state-bound',key:`${inv.id}:${edge}`,basis:'derived',elements:[edge],message:`${inv.id}: ${edge} takes ${v} to ${space.info[hit].sv[v]} at ${space.info[hit].node}, breaking ${v} ${op} ${value}(${constant(model,value)}): ${trail.join(' → ')}`});
  }else if(inv.kind==='independent-of'){
   const rows=rowsOf(model,inv.node),groups=new Map();
   for(const a of domainOfNode(model,inv.node)){const rest={...a};delete rest[inv.var];const k=json(rest),w=winners(model,rows,a);if(!groups.has(k))groups.set(k,{rest,by:new Map()});groups.get(k).by.set(a[inv.var],w);}
   const found=new Map();
   for(const {rest,by} of groups.values()){
    const outcomes=new Set([...by.values()].map(w=>json(w.map(outcomeKey).sort())));
    if(outcomes.size<2)continue;
    const ids=[...new Set([...by.values()].flatMap(w=>w.map(r=>r.id)))].sort(),k=ids.join('|');
    if(!found.has(k))found.set(k,{ids,rest,by});
   }
   for(const {ids,rest,by} of found.values())add({check:'independent-of',key:`${inv.id}:${ids.join('|')}`,basis:'derived',elements:ids,message:`${inv.id}: at ${show(rest)} the answer depends on ${inv.var}: ${[...by].map(([x,w])=>`${x} → ${w.map(r=>r.dst).join('/')||'none'}`).join('; ')}`});
  }else if(inv.kind==='has-exit'){
   const node=model.nodes.get(inv.node),rows=rowsOf(model,inv.node,inv.table),vars=referenced(rows).filter(v=>v!==inv.eventVar),found=new Map();
   for(const a of domainOfNode(model,inv.node)){
    const ok=model.variables.get(inv.eventVar).values.some(ev=>winners(model,rows,{...a,[inv.eventVar]:ev}).some(r=>model.nodes.get(r.dst).type!=='refusal'));
    if(!ok){const p=project(a,vars);found.set(json(p),p);}
   }
   for(const p of found.values()){
    const refused=[...new Set(model.variables.get(inv.eventVar).values.flatMap(ev=>winners(model,rows,{...p,...domainOfNode(model,inv.node).find(a=>json(project(a,vars))===json(p)),[inv.eventVar]:ev}).map(r=>r.dst)))];
    const outside=model.edges.filter(e=>refused.includes(e.src)&&TRAVERSED.includes(e.type)).map(e=>e.id);
    add({check:'has-exit',key:`${inv.id}:${json(p)}`,basis:'derived',elements:[node.id,...refused],message:`${inv.id}: at ${show(p)} every event of the table ${inv.table} is refused (${refused.join(', ')}); the exits are only outside the table: ${outside.join(', ')||'none'}`});
   }
  }else if(inv.kind==='expect'){
   const rows=rowsOf(model,inv.node),vars=[...new Set([...referenced(rows),...inv.rows.flatMap(r=>r.when.map(([v])=>v))])],found=new Map();
   for(const a of domainOfNode(model,inv.node)){
    const want=inv.rows.find(r=>matches(model,r.when.map(([v,op,value])=>({var:v,op,value})),a));
    if(!want)continue;
    for(const r of winners(model,rows,a))if(r.dst!==want.to){const p=project(a,vars),k=`${inv.id}:${r.id}:${json(p)}`;found.set(k,{r,p,want});}
   }
   for(const [k,{r,p,want}] of found)add({check:'expect',key:k,basis:'derived',elements:[r.id],message:`${inv.id}: at ${show(p)} row ${r.id} gives ${r.dst}, the invariant expects ${want.to}`});
  }else if(inv.kind==='uniform-meaning'){
   const rows=rowsOf(model,inv.aggregate),verdict=new Map();
   for(const n of model.nodes.values()){
    if(n.type!=='outcome-class')continue;
    const a=Object.fromEntries(model.nodes.get(inv.aggregate).vars.map(v=>[v,v===n.attrs.presenceVar]));
    verdict.set(n.id,winners(model,rows,a).map(r=>r.dst).join('/'));
   }
   const emits=model.edges.filter(e=>e.type==='emits'),passing=new Set([...verdict].filter(([,v])=>model.nodes.get(v)?.gate).map(([o])=>o));
   for(const m of [...new Set(emits.map(e=>e.meaning))].sort()){
    const by=new Map();for(const e of emits.filter(e=>e.meaning===m)){const v=verdict.get(e.dst);if(!by.has(v))by.set(v,[]);by.get(v).push(e.id);}
    if(by.size>1)add({check:'uniform-meaning',key:`${inv.id}:meaning:${m}`,basis:'derived',elements:[...by.values()].flat().sort(),message:`${inv.id}: the meaning ${m} leads to different verdicts: ${[...by].map(([v,ids])=>`${v} (${ids.length}: ${ids.map(id=>id.split('.')[2]).join(', ')})`).join('; ')}`});
   }
   for(const o of [...passing].sort()){
    const ms=[...new Set(emits.filter(e=>e.dst===o).map(e=>e.meaning))].sort();
    if(ms.length>1)add({check:'uniform-meaning',key:`${inv.id}:outcome:${o}`,basis:'derived',elements:[o],message:`${inv.id}: ${o} is counted as passing and stands for ${ms.length} meanings: ${ms.join(', ')}`});
   }
  }else if(inv.kind==='single-carrier'){
   const forms=model.edges.filter(e=>e.type==='carries'&&e.dst===inv.node).map(e=>model.nodes.get(e.src));
   if(forms.length>inv.max){
    const lines=[...new Set(forms.map(f=>f.attrs.line))],places=[...new Set(forms.map(f=>f.attrs.place))];
    add({check:'single-carrier',key:`${inv.id}:${inv.node}`,basis:'derived',elements:forms.map(f=>f.id),message:`${inv.id}: one disposition is written in ${forms.length} record forms (${lines.length} kinds of line: ${lines.join(', ')}) in ${places.length} places (${places.join(', ')})`});
   }
  }else if(inv.kind==='message-domain'){
   for(const n of model.nodes.values()){
    if(n.type!=='message')continue;
    const text=fs.readFileSync(path.join(root,n.attrs.file),'utf8');
    if(!text.includes(n.attrs.text))add({check:'message-domain',key:`${inv.id}:${n.id}:text`,basis:'derived',elements:[n.id],message:`${n.id}: "${n.attrs.text}" is not in ${n.attrs.file}`});
    // The domain the words name: the targets of the vocabulary entries whose aliases occur in the message.
    const claims=[...new Set(db.prepare('SELECT v.target,a.alias FROM aliases a JOIN vocabulary v ON v.term=a.term').all().filter(r=>n.attrs.text.includes(r.alias)).map(r=>r.target))].sort();
    const guards=model.edges.filter(e=>e.src===n.id&&e.type==='guards').map(e=>e.dst).sort();
    if(!claims.length)add({check:'message-domain',key:`${inv.id}:${n.id}:words`,basis:'derived',elements:[n.id],message:`${n.id}: "${n.attrs.text}" uses no word of the vocabulary`});
    else if(json(claims)!==json(guards))add({check:'message-domain',key:`${inv.id}:${n.id}`,basis:'derived',elements:[n.id],message:`${n.id}: "${n.attrs.text}" names ${claims.join(', ')}, but the check behind it accepts ${guards.join(', ')}`});
   }
  }else if(inv.kind==='vocabulary'){
   for(const v of db.prepare('SELECT * FROM vocabulary ORDER BY term').all()){
    const ref=db.prepare("SELECT file,name FROM refs WHERE owner_kind='vocabulary' AND owner=?").get(v.term);
    const section=docSection(root,ref.file,ref.name);
    if(section===null||!section.includes(v.term))add({check:'vocabulary',key:`${inv.id}:${v.term}:doc`,basis:'derived',elements:[v.term],message:`${v.term} is not in ${ref.file}「${ref.name}」`});
    else if(v.effect_phrase&&!section.includes(v.effect_phrase))add({check:'vocabulary',key:`${inv.id}:${v.term}:effect`,basis:'derived',elements:[v.term],message:`the effect of ${v.term} (${JSON.stringify(v.effect_phrase)}) is not in ${ref.file}「${ref.name}」`});
    const [variable,value]=v.target.split('=');
    const exists=value===undefined?model.nodes.has(v.target):model.variables.get(variable)?.values.includes(value);
    if(!exists)add({check:'vocabulary',key:`${inv.id}:${v.term}:target`,basis:'derived',elements:[v.term],message:`${v.term} names ${v.target}, which is not in the graph`});
    if(v.literal!==v.effect)add({check:'vocabulary',key:`${inv.id}:${v.term}`,basis:v.basis??'declared',elements:[v.term,v.target],message:`${v.term} says ${v.literal}${v.literal_source?` (reading: ${v.literal_source})`:''} and does ${v.effect}`});
   }
  }else if(inv.kind!=='all-paths-through')add({check:'invariant',key:`${inv.id}:kind`,basis:'derived',elements:[inv.id],message:`${inv.id}: unknown invariant kind ${inv.kind}`});
 }
 for(const [key,o] of [...space.overflow].sort(([a],[b])=>a<b?-1:1))add({check:'state-overflow',key,basis:'derived',elements:[o.edge],message:`${o.edge} raises ${o.var} past its domain (held at its max)`});
 return space;
}

const headingOf=line=>/^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line)?.[1]??null;
/** The text of a Markdown section (from its heading to the next heading of the same or a higher level), or null. */
export function docSection(root,file,name){
 const full=path.join(root,file);
 if(!fs.existsSync(full))return null;
 const lines=fs.readFileSync(full,'utf8').split('\n'),start=lines.findIndex(l=>headingOf(l)===name);
 if(start<0)return null;
 const level=/^#+/.exec(lines[start])[0].length,end=lines.findIndex((l,i)=>i>start&&/^#+\s/.test(l)&&/^#+/.exec(l)[0].length<=level);
 return lines.slice(start,end<0?undefined:end).join('\n');
}
const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function refProblem(root,{kind,file,name}){
 const full=path.join(root,file);
 if(!fs.existsSync(full))return `${file} does not exist`;
 const text=fs.readFileSync(full,'utf8');
 if(kind==='doc')return docSection(root,file,name)===null?`${file} has no heading 「${name}」`:null;
 // A node:test file names its test `test('…'`; a step file moved by scripts/bdd-codemod.mjs keeps it as `nodeTest('…'`.
 if(kind==='test')return ['\'','"','`'].some(q=>text.includes(`test(${q}${name}${q}`)||text.includes(`nodeTest(${q}${name}${q}`))?null:`${file} has no test named ${JSON.stringify(name)}`;
 const declared=new RegExp(`(?:function\\*?\\s+|(?:const|let|var|class)\\s+)${escape(name)}\\b`).test(text);
 return declared?null:`${file} declares no ${name}`;
}
function refChecks(db,root,add){
 for(const r of db.prepare('SELECT DISTINCT kind,file,name FROM refs ORDER BY kind,file,name').all()){
  const problem=refProblem(root,r);
  if(problem){const owners=db.prepare('SELECT owner_kind,owner FROM refs WHERE kind=? AND file=? AND name=?').all(r.kind,r.file,r.name).map(o=>`${o.owner_kind} ${o.owner}`);
   add({check:'ref',key:`${r.kind}:${r.file}#${r.name}`,basis:'derived',elements:owners,message:`${r.kind} ref ${r.file}#${r.name} (${owners.join(', ')}): ${problem}`});}
 }
}
export const INDEX_MAX_LINES=10;
/** #2594: what the ways to write are checked against, read from the code under root (tests pass their own). */
export async function guidanceSources(root){
 const load=f=>import(pathToFileURL(path.join(root,f)).href);
 const [wg,ec,ext]=await Promise.all([load('src/write-guidance.mjs'),load('src/edit-context.mjs'),load('src/external-change-guard.mjs')]);
 const srcDir=path.join(root,'src'),files=Object.fromEntries(fs.readdirSync(srcDir).filter(f=>f.endsWith('.mjs')).sort().map(f=>[`src/${f}`,fs.readFileSync(path.join(srcDir,f),'utf8')]));
 return {guidance:wg.WRITE_GUIDANCE,groups:wg.GUIDANCE_GROUPS,index:wg.writeGuidanceIndex(),unreadPrefix:wg.UNREAD_PREFIX,
  decisions:ec.DECISIONS.map(f=>f.name),denyKinds:[...ext.DENY_KINDS],externalDecision:{...ext.EXTERNAL_DECISION},files};
}
// A comment line (// …, * … of a block comment) only describes the form.
const COMMENT_LINE=/^\s*(?:\/\/|\/?\*)/;
const LITERAL_DECISION=/\b(?:decision|permissionDecision)\s*:\s*(['"`])(?:deny|ask)\1/g;
function guidanceChecks(graph,src,add){
 const listed=new Map((graph.writeGuidance??[]).map(w=>[w.kind,w])),kinds=Object.keys(src.guidance);
 for(const k of kinds)if(!listed.has(k))add({check:'guidance',key:`missing:${k}`,basis:'derived',elements:[k],message:`the way to write ${k} (src/write-guidance.mjs) is not in the graph's writeGuidance`});
 for(const k of listed.keys())if(!Object.hasOwn(src.guidance,k))add({check:'guidance',key:`orphan:${k}`,basis:'derived',elements:[k],message:`writeGuidance ${k} has no way to write in src/write-guidance.mjs`});
 const deciders=new Set([...listed.values()].map(w=>{try{return parseRef(w.code).name;}catch{return null;}}));
 for(const f of src.decisions)if(!deciders.has(f))add({check:'guidance',key:`decider:${f}`,basis:'derived',elements:[f],message:`the hook decision ${f} (DECISIONS of src/edit-context.mjs) is the code of no kind in writeGuidance`});
 for(const k of src.denyKinds)if(!Object.hasOwn(src.guidance,src.unreadPrefix+k))add({check:'guidance',key:`unread:${k}`,basis:'derived',elements:[k],message:`the way ${k} of the external guard (DENY_KINDS) has no kind ${src.unreadPrefix}${k}`});
 const named=new Set(Object.values(src.guidance).flatMap(e=>e.classes??[]));
 for(const [cls,to] of Object.entries(src.externalDecision))if(to==='ask'&&!named.has(cls))add({check:'guidance',key:`class:${cls}`,basis:'derived',elements:[cls],message:`the external class ${cls} asks, and no kind names it (classes)`});
 for(const [k,e] of Object.entries(src.guidance))if(!Object.hasOwn(src.groups,e.group))add({check:'guidance',key:`group:${k}`,basis:'derived',elements:[k],message:`${k} names the index line ${e.group}, which is not in GUIDANCE_GROUPS`});
 const lines=src.index.split('\n').length;
 if(lines>INDEX_MAX_LINES)add({check:'guidance',key:'index',basis:'derived',elements:[],message:`the index of the ways to write has ${lines} lines (at most ${INDEX_MAX_LINES})`});
 for(const [file,text] of Object.entries(src.files)){
  if(file==='src/write-guidance.mjs')continue;
  for(const m of text.matchAll(LITERAL_DECISION)){const line=text.slice(0,m.index).split('\n').length;if(COMMENT_LINE.test(text.split('\n')[line-1]))continue;add({check:'guidance',key:`literal:${file}:${line}`,basis:'derived',elements:[file],message:`${file}:${line} writes ${m[0]}: build a deny or ask with guided() of src/write-guidance.mjs, so its reason holds the way to write it`});}
 }
}
function integrity(graph){
 const ids=new Set(graph.nodes.map(n=>n.id)),vars=new Map(graph.variables.map(v=>[v.id,v])),problems=[];
 const dup=(list,what)=>{const seen=new Set();for(const x of list){if(seen.has(x))problems.push(`${what} ${x} is defined twice`);seen.add(x);}};
 dup(graph.nodes.map(n=>n.id),'node');dup(graph.edges.map(e=>e.id),'edge');dup(graph.variables.map(v=>v.id),'variable');
 const checkWhen=(owner,when)=>{for(const [v,op,value] of when??[]){const variable=vars.get(v);if(!variable){problems.push(`${owner}: unknown variable ${v}`);continue;}
  const values=domainOf(variable),c=typeof value==='string'&&graph.constants?.[value]?graph.constants[value].value:value;
  if(!['eq','ne','in','nin','le','lt','ge','gt'].includes(op))problems.push(`${owner}: unknown operator ${op}`);
  else if(['in','nin'].includes(op)?!Array.isArray(c)||!c.every(x=>values.includes(x)):['eq','ne'].includes(op)?!values.includes(c):variable.type!=='int'||!Number.isInteger(c))problems.push(`${owner}: ${v} ${op} ${json(value)} is outside the domain of ${v}`);}};
 for(const e of graph.edges){
  if(!ids.has(e.from)||!ids.has(e.to))problems.push(`edge ${e.id}: unknown node ${ids.has(e.from)?e.to:e.from}`);
  if(!graph.edgeTypes[e.type])problems.push(`edge ${e.id}: unknown type ${e.type}`);
  checkWhen(`edge ${e.id}`,e.when);
  for(const v of [...Object.keys(e.set??{}),...(e.resets??[]),...(e.bound?.var!==undefined?[e.bound.var]:[])])if(vars.get(v)?.role!=='state')problems.push(`edge ${e.id}: ${v} is not a state variable`);
  if(e.type==='row'&&!graph.nodes.find(n=>n.id===e.from)?.vars?.length)problems.push(`edge ${e.id}: a row leaves ${e.from}, which has no variables`);
  if(e.type==='row'){const own=new Set(graph.nodes.find(n=>n.id===e.from)?.vars??[]);for(const [v] of e.when??[])if(!own.has(v))problems.push(`edge ${e.id}: ${v} is not a variable of ${e.from}`);}
 }
 for(const f of graph.feasible){if(!ids.has(f.node))problems.push(`feasible ${f.id}: unknown node`);checkWhen(`feasible ${f.id}`,f.when);}
 for(const n of graph.nodes)for(const v of n.vars??[])if(!vars.has(v))problems.push(`node ${n.id}: unknown variable ${v}`);
 for(const v of graph.variables)if(v.role==='state'&&!domainOf(v).includes(v.initial))problems.push(`variable ${v.id}: the initial value is outside its domain`);
 return problems;
}

/** Every violation of the graph (an array of {check, key, basis, elements, message}) and the size of the explored space. */
export async function runChecks(graph,{root=DEFAULT_ROOT,dbPath=':memory:',guidance}={}){
 const problems=integrity(graph);
 if(problems.length)throw Object.assign(Error(`the graph is not well formed:\n- ${problems.join('\n- ')}`),{code:'ASC_RULE_GRAPH_FORM'});
 const db=await buildDb(graph,dbPath),model=readModel(db),violations=[],keys=new Set();
 const add=v=>{const k=`${v.check}\0${v.key}`;if(keys.has(k))return;keys.add(k);violations.push(v);};
 try{
  refChecks(db,root,add);graphChecks(db,add);decisionChecks(model,add);
  // #2594: a graph that lists the ways to write is checked against the code (the CLI requires the list)
  if(Array.isArray(graph.writeGuidance))guidanceChecks(graph,guidance??await guidanceSources(root),add);
  const space=invariantChecks(model,db,root,add);
  violations.sort((a,b)=>a.check<b.check?-1:a.check>b.check?1:a.key<b.key?-1:a.key>b.key?1:0);
  return {violations,states:space.count,counts:{nodes:graph.nodes.length,edges:graph.edges.length,variables:graph.variables.length}};
 }finally{db.close();}
}

/** The violations split by the baseline: known (with their label), new, and stale baseline entries. */
export function compareBaseline(violations,baseline){
 const pinned=new Map((baseline?.known??[]).map(k=>[`${k.check}\0${k.key}`,k]));
 const known=[],fresh=[];
 for(const v of violations){const k=pinned.get(`${v.check}\0${v.key}`);if(k){known.push({...v,label:k.label});pinned.delete(`${v.check}\0${v.key}`);}else fresh.push(v);}
 return {known,new:fresh,stale:[...pinned.values()]};
}

function text(result,{baselined}){
 const lines=[`ASC rule graph: ${result.counts.nodes} nodes, ${result.counts.edges} edges, ${result.counts.variables} variables, ${result.states} explored states`];
 const list=(title,items,label)=>{lines.push(`${title}: ${items.length}`);for(const v of items)lines.push(`- ${label(v)}[${v.check}${v.basis==='declared'?', declared':''}] ${v.message}`);};
 if(baselined){
  list('known (baseline)',result.known,v=>`${v.label} `);
  list('NEW',result.new,()=>'');
  lines.push(`stale baseline entries (fixed: remove them): ${result.stale.length}`);for(const s of result.stale)lines.push(`- ${s.label} [${s.check}] ${s.key}`);
 }else list('violations',result.violations,()=>'');
 return lines.join('\n');
}

async function main(argv){
 const o={graph:null,baseline:null,noBaseline:false,db:null,json:false,root:DEFAULT_ROOT};
 for(let i=0;i<argv.length;i++){
  const a=argv[i],value=()=>{if(i+1>=argv.length)throw Error(`${a} needs a value`);return argv[++i];};
  if(a==='--graph')o.graph=value();else if(a==='--baseline')o.baseline=value();else if(a==='--no-baseline')o.noBaseline=true;
  else if(a==='--db')o.db=value();else if(a==='--json')o.json=true;else if(a==='--root')o.root=path.resolve(value());
  else throw Error(`unknown argument ${a}`);
 }
 const graphFile=path.resolve(o.root,o.graph??DEFAULT_GRAPH),baselineFile=o.noBaseline?null:path.resolve(o.root,o.baseline??DEFAULT_BASELINE);
 if(o.db&&fs.existsSync(o.db))throw Error(`${o.db} exists; --db writes a new file`);
 const graph=JSON.parse(fs.readFileSync(graphFile,'utf8'));
 if(!Array.isArray(graph.writeGuidance))throw Error(`${path.relative(o.root,graphFile)} has no writeGuidance list (#2594)`);
 const baseline=baselineFile?JSON.parse(fs.readFileSync(baselineFile,'utf8')):null;
 const checked=await runChecks(graph,{root:o.root,dbPath:o.db?path.resolve(o.db):':memory:'});
 const result={schema:'asc-rule-graph-check/v1',graph:path.relative(o.root,graphFile),...checked,...(baseline?compareBaseline(checked.violations,baseline):{})};
 process.stdout.write(o.json?`${JSON.stringify(result,null,1)}\n`:`${text(result,{baselined:Boolean(baseline)})}\n`);
 return baseline?(result.new.length||result.stale.length?1:0):(checked.violations.length?1:0);
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 main(process.argv.slice(2)).then(code=>{process.exitCode=code;},error=>{process.stderr.write(`rule-graph-check: ${error.message}\n`);process.exitCode=2;});
}
