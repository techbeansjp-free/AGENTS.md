// The core of the code graph: the shape of an extractor's output, merging the outputs into one graph, the exceptions
// written next to the source, and the checks run in SQLite. No AI and no network: the same outputs give the same bytes.
// Loading this file loads node:sqlite (an ExperimentalWarning on Node 22), so only the code-graph command imports it.
import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {broken,checks,views} from './code-graph-checks.mjs';
import {NO_PROJECT,kindsWith,outside,storedProps} from './code-graph-ontology.mjs';

export const GRAPH_SCHEMA='code-graph/v1';
export const DEFAULT_QUESTION='この所は、実行時に何につながるか';
export const UNREAD_NOTE='（この点には、読めない所がある）';

// Code point order, never the locale's.
const compare=(a,b)=>a<b?-1:a>b?1:0;
/** The value with the keys of every object, nested ones too, in code point order. */
export const ordered=value=>{
 if(Array.isArray(value))return value.map(ordered);
 if(value===null||typeof value!=='object')return value;
 return Object.fromEntries(Object.entries(value).sort(([a],[b])=>compare(a,b)).map(([key,inner])=>[key,ordered(inner)]));
};
/** Appends items one by one: a spread push passes each item as an argument and fails past a few hundred thousand. */
export const appendAll=(target,items)=>{for(const item of items)target.push(item);return target;};
/** Rows sorted by their key-ordered JSON, each only once. */
export const distinct=rows=>[...new Set(rows.map(row=>JSON.stringify(ordered(row))))].sort(compare).map(text=>JSON.parse(text));

// ---- The shape of one extractor's output. Every rule here fails the whole run (exit 1); nothing is skipped.
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const isLine=v=>Number.isInteger(v)&&v>=1;
const isCount=v=>Number.isInteger(v)&&v>=0;
// A path from the root of the repository with / between the parts. An absolute one or a backslash would make the graph
// depend on where it was made.
// One spelling per file: no empty, `.` or `..` part, so a node and the exception above it name the file the same way.
const isFile=v=>typeof v==='string'&&!/^[A-Za-z]:/.test(v)&&!v.includes('\\')&&v.split('/').every(part=>part!==''&&part!=='.'&&part!=='..');
const SHAPES={
 node:{required:['id','kind','file','line'],props:{id:v=>typeof v==='string'&&/^[a-z_]+:./s.test(v),kind:v=>typeof v==='string',file:isFile,line:isLine,props:isObject}},
 edge:{required:['kind','from','to','file','line'],props:{kind:v=>typeof v==='string',from:v=>typeof v==='string',to:v=>typeof v==='string',file:isFile,line:isLine}},
 unread:{required:['file','line','what'],props:{file:isFile,line:isLine,what:v=>typeof v==='string',node:v=>v===null||typeof v==='string',cause:v=>typeof v==='string',
  read_next:v=>Array.isArray(v)&&v.every(x=>typeof x==='string'),question:v=>typeof v==='string'}},
 coverage:{required:['what','total','projected'],props:{what:v=>typeof v==='string',total:isCount,projected:isCount}},
};
function shapeErrors(item,shape,where){
 if(!isObject(item))return [`${where} がobjectでない`];
 const errors=[];
 for(const key of shape.required)if(!Object.hasOwn(item,key))errors.push(`${where} に ${key} が無い`);
 for(const [key,value] of Object.entries(item)){
  if(!Object.hasOwn(shape.props,key))errors.push(`${where} に定義の無い ${key} がある`);
  else if(!shape.props[key](value))errors.push(`${where}.${key} の形が違う`);
 }
 return errors;
}
/** The errors of one extractor output against the output shape; an empty list when it has that shape. */
export function outputErrors(output){
 if(!isObject(output))return ['出力がobjectでない'];
 const errors=[];
 for(const key of ['nodes','edges','unread'])if(!Object.hasOwn(output,key))errors.push(`${key} が無い`);
 for(const key of Object.keys(output))if(!['nodes','edges','unread','coverage'].includes(key))errors.push(`定義の無い ${key} がある`);
 for(const [key,shape] of [['nodes',SHAPES.node],['edges',SHAPES.edge],['unread',SHAPES.unread],['coverage',SHAPES.coverage]]){
  if(!Object.hasOwn(output,key))continue;
  if(!Array.isArray(output[key])){errors.push(`${key} が配列でない`);continue;}
  output[key].forEach((item,at)=>errors.push(...shapeErrors(item,shape,`${key}[${at}]`)));
 }
 if(Array.isArray(output.nodes)&&output.nodes.length===0)errors.push('点が 1 つも無い');
 return errors;
}

/**
 * A node's id starts with its kind, and the properties the checks read are there with their type. Throws otherwise.
 * project: the kinds the project's code-graph.json adds (their required properties are checked the same way).
 */
export function confirm({id,kind,props={}},project=NO_PROJECT){
 if(!id.startsWith(`${kind}:`))throw Error(`ID が種類で始まらない: ${id}（${kind}）`);
 const {requiredProps}=kindsWith(project);
 const wanted={...(Object.hasOwn(requiredProps,kind)?requiredProps[kind]:{}),...(kind==='state'&&props.held==='stored'?storedProps:{})};
 for(const [name,type] of Object.entries(wanted))
  if(Array.isArray(type)?!type.includes(props[name]):typeof props[name]!==type)
   throw Error(`${id} の性質 ${name} が無いか、${[type].flat().join(' / ')} でない`);
}

// The kinds whose id may stand in more than one place: a setting is a node where it is read and where it is given.
const shared=new Set(['setting']);
const summed=rows=>{
 const sums=new Map();
 for(const {what,total,projected} of rows){const known=sums.get(what)??{total:0,projected:0};sums.set(what,{total:known.total+total,projected:known.projected+projected});}
 return distinct([...sums].map(([what,sum])=>({what,...sum})));
};

/**
 * One graph from the outputs of the extractors, in their configured order. A node in several places is kept once (the
 * first extractor's), and every place stays in sources. An unread place gets the defaults of read_next and question
 * when the extractor gave none.
 * Nothing an extractor gave is dropped silently: every item the merge does not take goes through setAside, which keeps
 * it with its reason. The other places of an id that may not be shared also go to duplicates (a duplicate-id problem);
 * a shared id whose later node says something else (another kind or other props) is kept in set_aside and reported.
 */
export function merge(parts,project=NO_PROJECT){
 if(parts.length===0||parts.some(part=>part.nodes.length===0))throw Error('点が 1 つも無い抽出器の出力がある');
 for(const part of parts)for(const node of part.nodes)confirm(node,project);
 const nodes=new Map(),sources=[],duplicates=[],setAside=[];
 const aside=(node,reason)=>setAside.push({item:'node',id:node.id,kind:node.kind,file:node.file,line:node.line,props:ordered(node.props??{}),reason});
 for(const part of parts)for(const node of distinct(part.nodes)){
  const {id,kind,file,line,props={}}=node,known=nodes.get(id);
  const same=known&&known.kind===kind&&known.file===file&&known.line===line&&JSON.stringify(ordered(props))===JSON.stringify(known.props);
  if(!known)nodes.set(id,{id,kind,file,line,props:ordered(props)});
  else if(same){/* the same node, given by two extractors: nothing differs, nothing is set aside */}
  else if(known.kind!==kind||!shared.has(kind)){
   duplicates.push({node:id,file,line});
   aside(node,`同じ ID の点が ${known.file}:${known.line} にある。先に読んだ点を採った`);
  }else if(JSON.stringify(ordered(props))!==JSON.stringify(known.props))
   aside(node,`同じ ID の ${kind} を ${known.file}:${known.line} で先に採った。この点の性質は採っていない`);
  sources.push({node:id,file,line});
  const [,place,at]=/^(.*):(\d+)$/.exec(typeof props.migration==='string'?props.migration:'')??[];
  if(place)sources.push({node:id,file:place,line:Number(at)});
 }
 return {
  nodes:[...nodes.values()].sort((a,b)=>compare(a.id,b.id)),
  edges:distinct(parts.flatMap(part=>part.edges).map(edge=>({...edge,origin:'source'}))),
  sources:distinct(sources),
  duplicates:distinct(duplicates),
  set_aside:distinct(setAside),
  unread:distinct(parts.flatMap(part=>part.unread).map(item=>({...item,node:item.node??null,read_next:item.read_next??[`${item.file}:${item.line}`],question:item.question??DEFAULT_QUESTION}))),
  coverage:summed(parts.flatMap(part=>part.coverage??[])),
  outside:Object.entries(outside).map(([topic,reason])=>({topic,reason})),
 };
}

// ---- Exceptions, written as a comment right above the node (only blank lines, comments and attribute lines between):
//   code-graph-allow(<check>[, <check>]): <reason>          not to be fixed: excluded
//   code-graph-gap(<check> [<column or table name>]): <reason with #<Issue>>   a known gap to fix: known
// A column or a table takes the exception above a process that uses it, with its name after the check.
const comment=/^\s*(?:\/\/|#(?!\[))/;
const exception=/^\s*(?:\/\/|#)\s*code-graph-(allow|gap)\(([^)]*)\)[:：]\s*(\S.*)$/;
const attribute=/^\s*#\[.*\]\s*$/;
/** The exceptions in the given files (relative to root, in /). A malformed one is kept, so that it fails. */
export function allowances(root,files){
 return [...new Set(files)].sort(compare).flatMap(file=>{
  const lines=fs.readFileSync(path.join(root,file),'utf8').split(/\r?\n/);
  return lines.flatMap((text,index)=>{
   if(!comment.test(text)||!/graph-(allow|gap)/.test(text))return [];
   const [,kind,names,reason]=exception.exec(text)??[];
   const target=lines.findIndex((next,at)=>at>index&&next.trim()!==''&&!comment.test(next)&&!attribute.test(next));
   return (names??'').split(',').map(name=>{
    const [check,only]=name.trim().split(/\s+/);
    return {check,only,known:kind==='gap',reason:reason??null,file,line:index+1,target:target+1};
   });
  });
 });
}
/** What is wrong with how an exception is written; undefined when nothing is. */
function mistake({check,known,reason},project=NO_PROJECT){
 if(!reason)return '書き方が違う（code-graph-allow(検査の名前): 理由）';
 if(!Object.hasOwn(checks,check)&&!Object.hasOwn(project.checks,check))return `検査の名前が無い: ${check}`;
 if(known&&!/#\d+/.test(reason))return '分かっている抜けには、直す Issue の番号（#1 の形）が要る';
}

/**
 * Where an exception may stand for a node: at the node's own places, and, for a column or a table named in the
 * exception, at a process that consults it (the line of the edge or of the process).
 */
function placesOf(graph){
 const own=Map.groupBy(graph.sources,({node})=>node),users=new Map();
 const nodes=new Map(graph.nodes.map(node=>[node.id,node]));
 const parents=new Map(graph.edges.filter(({kind})=>kind==='has_column').map(({from,to})=>[to,from]));
 for(const {kind,from,to,file,line} of graph.edges){
  if(kind!=='consults')continue;
  const process=nodes.get(from);
  for(const id of [to,parents.get(to)]){if(!users.has(id))users.set(id,[]);users.get(id).push({file,line},{file:process?.file,line:process?.line});}
 }
 return (id,{file,target,only})=>{
  const here=place=>place.file===file&&place.line===target;
  if(only!==undefined&&id.slice(id.indexOf(':')+1)!==only)return false;
  return (own.get(id)??[]).some(here)||(only!==undefined&&(users.get(id)??[]).some(here));
 };
}

const TABLES=`
CREATE TABLE node_kinds (kind TEXT PRIMARY KEY, means TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE edge_kinds (kind TEXT, "from" TEXT, "to" TEXT, means TEXT NOT NULL, PRIMARY KEY (kind, "from", "to")) WITHOUT ROWID;
CREATE TABLE nodes (id TEXT PRIMARY KEY, kind TEXT NOT NULL, file TEXT NOT NULL, line INTEGER NOT NULL, props TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE edges (kind TEXT, "from" TEXT, "to" TEXT, file TEXT, line INTEGER, origin TEXT,
  PRIMARY KEY (kind, "from", "to", file, line, origin)) WITHOUT ROWID;
CREATE INDEX edges_to ON edges (kind, "to");
CREATE INDEX edges_from ON edges ("from", kind);
CREATE TABLE sources (node TEXT, file TEXT, line INTEGER, PRIMARY KEY (node, file, line)) WITHOUT ROWID;
CREATE TABLE duplicates (node TEXT, file TEXT, line INTEGER, PRIMARY KEY (node, file, line)) WITHOUT ROWID;
-- What the merge did not take from an extractor, with the reason: nothing given is dropped silently.
CREATE TABLE set_aside (item TEXT, id TEXT, kind TEXT, file TEXT, line INTEGER, props TEXT, reason TEXT);
CREATE TABLE unread (file TEXT NOT NULL, line INTEGER NOT NULL, what TEXT NOT NULL, node TEXT);
CREATE INDEX unread_node ON unread (node);
CREATE TABLE coverage (what TEXT PRIMARY KEY, total INTEGER NOT NULL, projected INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE outside (topic TEXT PRIMARY KEY, reason TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE findings ("check" TEXT, node TEXT, detail TEXT, result TEXT, status TEXT, reason TEXT, file TEXT, line INTEGER,
  PRIMARY KEY ("check", node, detail)) WITHOUT ROWID;
CREATE TABLE tally ("check" TEXT PRIMARY KEY, subjects INTEGER, matched INTEGER, problem INTEGER, known INTEGER,
  excluded INTEGER, unsure INTEGER) WITHOUT ROWID;
${views}`;
const fill=(db,table,columns,rows)=>{
 const insert=db.prepare(`INSERT INTO ${table} (${columns.map(c=>`"${c}"`).join(', ')}) VALUES (${columns.map(()=>'?').join(', ')})`);
 for(const row of rows)insert.run(...columns.map(column=>row[column]??null));
};

/** Opens a transaction and fills the tables of the graph and its kinds (the built-ins and the project's). */
function load(db,graph,project=NO_PROJECT){
 const {nodeKinds,edgeKinds}=kindsWith(project);
 db.exec('BEGIN');
 db.exec(TABLES);
 fill(db,'node_kinds',['kind','means'],Object.entries(nodeKinds).map(([kind,means])=>({kind,means})));
 fill(db,'edge_kinds',['kind','from','to','means'],Object.entries(edgeKinds).flatMap(([kind,{from,to,means}])=>from.flatMap(start=>to.map(end=>({kind,from:start,to:end,means})))));
 fill(db,'nodes',['id','kind','file','line','props'],graph.nodes.map(node=>({...node,props:JSON.stringify(node.props)})));
 fill(db,'edges',['kind','from','to','file','line','origin'],graph.edges);
 for(const table of ['sources','duplicates'])fill(db,table,['node','file','line'],graph[table]);
 fill(db,'set_aside',['item','id','kind','file','line','props','reason'],graph.set_aside.map(row=>({...row,props:JSON.stringify(row.props)})));
 fill(db,'unread',['file','line','what','node'],graph.unread);
 fill(db,'coverage',['what','total','projected'],graph.coverage);
 fill(db,'outside',['topic','reason'],graph.outside);
}
/**
 * The problems of the code graph itself (duplicate-id, unknown-kind, missing-node), which no exception excuses. A query
 * answers nothing from a graph that has any: an edge to a node that is not there, or one of two nodes with the same id,
 * would make the answer say less or other than the source.
 */
export function brokenFindings(graph,project=NO_PROJECT){
 const db=new DatabaseSync(':memory:');
 try{
  load(db,graph,project);
  return distinct(Object.entries(broken).flatMap(([check,{sql}])=>db.prepare(sql).all().map(({node,detail})=>({check,node,detail}))));
 }finally{db.close();}
}

/**
 * A project's SQL, run with the database read only (PRAGMA query_only), and only after every built-in check: a project
 * check cannot change the tables the built-ins read, and cannot change what they found. Its rows must name the columns
 * the checks give (node and detail, or id for subjects); a row without them, a write or an SQL error fails the whole run.
 */
function projectRows(db,check,part,sql,columns){
 let rows;
 db.exec('PRAGMA query_only = ON');
 try{rows=db.prepare(sql).all();}
 catch(error){throw Error(`検査 ${check} の ${part} の SQL を実行できない: ${String(error.message).split('\n')[0].slice(0,300)}`,{cause:error});}
 finally{db.exec('PRAGMA query_only = OFF');}
 const lacking=rows.find(row=>columns.some(column=>!Object.hasOwn(row,column)));
 if(lacking)throw Error(`検査 ${check} の ${part} の SQL が ${columns.join('・')} の列を返さない`);
 return rows;
}

/**
 * Runs every check on the graph in SQLite (at `file`, a new file, or in memory) and returns the findings and the tally of
 * each check. A finding is problem, known (a gap exception), excluded (an allow exception) or unsure. An exception
 * that matches no problem (and no unsure finding), or is written wrong, is itself a problem: stale-allow.
 * project: the kinds and checks the project's code-graph.json adds. Its checks run after the built-ins, read only.
 */
export function inspect(graph,allowed,file=':memory:',project=NO_PROJECT){
 const db=new DatabaseSync(file);
 try{
  load(db,graph,project);
  const places=new Map(graph.nodes.map(node=>[node.id,node]));
  const placeOf=node=>{const {file='',line=0}=places.get(node)??{};return {file,line};};
  const covers=placesOf(graph),unclear=new Set(graph.unread.map(({node})=>node));
  const wrongly=item=>mistake(item,project);
  const applies=(check,node)=>allowed.find(item=>item.check===check&&!wrongly(item)&&covers(node,item));
  const used=new Set(),findings=[],tally=[];
  const rows=(check,part,sql,columns)=>Object.hasOwn(project.checks,check)?projectRows(db,check,part,sql,columns):db.prepare(sql).all();
  for(const [check,{result,subjects,sql,unsure}] of Object.entries({...broken,...checks,...project.checks})){
   const found=rows(check,'sql',sql,['node','detail']).map(({node,detail:said})=>{
    const detail=unclear.has(node)?`${said}${UNREAD_NOTE}`:said;
    const reason=Object.hasOwn(broken,check)?undefined:applies(check,node);
    if(reason)used.add(reason);
    return {check,node,detail,result,status:!reason?'problem':reason.known?'known':'excluded',reason:reason?.reason??null,...placeOf(node)};
   });
   const wrong=new Set(found.map(({node})=>node));
   for(const {node,detail} of unsure?rows(check,'unsure',unsure,['node','detail']):[]){
    if(wrong.has(node))continue;
    found.push({check,node,detail,result:'未確認',status:'unsure',reason:null,...placeOf(node)});
    // While it is unsure, the exception cannot be said to be no longer needed.
    for(const item of allowed)if(item.check===check&&!wrongly(item)&&covers(node,item))used.add(item);
   }
   appendAll(findings,found);
   const compared=new Set(rows(check,'subjects',subjects,['id']).map(({id})=>id)),other=new Set(found.map(({node})=>node));
   const count=wanted=>new Set(found.filter(({status})=>status===wanted).map(({node})=>node)).size;
   tally.push({check,subjects:compared.size,matched:[...compared].filter(id=>!other.has(id)).length,problem:count('problem'),known:count('known'),excluded:count('excluded'),unsure:count('unsure')});
  }
  for(const item of allowed){
   if(used.has(item))continue;
   const {file:at,line}=item;
   findings.push({check:'stale-allow',node:`${at}:${line}`,detail:wrongly(item)??`${item.check} の指摘は、もう無い。例外を消す`,result:'矛盾',status:'problem',reason:null,file:at,line});
  }
  const sorted=distinct(findings);
  fill(db,'findings',['check','node','detail','result','status','reason','file','line'],sorted);
  fill(db,'tally',['check','subjects','matched','problem','known','excluded','unsure'],tally);
  db.exec('COMMIT');
  return {findings:sorted,tally};
 }finally{db.close();}
}

/** The graph and its results as JSON with one row per line, so two results compare with diff. UTF-8, LF. */
export function text(graph,inspected){
 const rows=list=>list.length===0?'[]':`[\n${list.map(row=>JSON.stringify(ordered(row))).join(',\n')}\n]`;
 const parts=Object.entries({...graph,...inspected}).map(([name,list])=>`${JSON.stringify(name)}: ${rows(list)}`);
 return `{\n"schema": ${JSON.stringify(GRAPH_SCHEMA)},\n${parts.join(',\n')}\n}\n`;
}
