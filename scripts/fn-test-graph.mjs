#!/usr/bin/env node
/**
 * The function-level graph of tests and source: which test reaches which function, read from the source (static) and,
 * when a measurement is given, measured by running the tests (V8 coverage, scripts/fn-test-graph-measure.mjs).
 * Development only: scripts/ is not distributed. The graph goes into the code graph's SQLite (the core's merge and
 * inspect, src/code-graph.mjs), with the node and edge kinds of src/code-graph-ontology.mjs.
 *
 * Roles: every function takes the role of its file, read through the file graph's loadRoles
 * (scripts/file-graph-check.mjs, .agent-skill-chain/file-roles.json; the vocabulary is its ROLES). A function of a test
 * file is a test (a test() or it() callback) or a helper; of a test-helper file, a helper; of any other code file, a
 * function with that file's role.
 *
 * What it says and what it does not:
 * - "reaches" follows calls (certain) or calls and may_reach (possible) from a test. It is not "verifies".
 * - "covers" is a test passing what a function computes to an assert. It says the result is looked at, not that every
 *   result is checked.
 * - "executed" (measured) is that V8 counted the function at least once while one test file (or one test, on demand)
 *   ran, including in the processes it started. It is not "verified" either.
 * - An unread place on the way makes the answer incomplete: it is "may reach anything", never "reaches nothing".
 *
 * Usage:
 *   node scripts/fn-test-graph.mjs build [--root <repo>] [--measurement <file>] [--out <new dir>]
 *        [--tests-of <function id>] [--reached-by <test id>] [--uncovered] [--seams] [--json]
 *   node scripts/fn-test-graph.mjs extract <repo>      the static graph as a code graph extractor's output (stdout)
 *   node scripts/fn-test-graph-measure.mjs measure|compare ...   (its own CLI: it imports this file, so this file does not import it)
 * Exit 0: no problem; 1: could not build; 2: a problem (a stale measurement, a declaration that differs from what the
 * repository has and is not a known gap, a scenario without a unique ID, too many silent misses).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {inspect,merge,ordered,text as graphText} from '../src/code-graph.mjs';
import {ISOLATED_GIT_ARGS,isolatedGitEnv} from '../src/source-limits.mjs';
import {performance} from 'node:perf_hooks';
import {GLOBAL_RECEIVERS,MODULE,extractFile,resolveSource} from './fn-test-graph-extract.mjs';
import {CODE,CONFIG_FILE as ROLES_FILE,PARSED as FILE_PARSED,RUNNABLE,TEST_SIDE,loadRoles} from './file-graph-check.mjs';

const HERE=path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ROOT=path.resolve(HERE,'..');
export const CONFIG_FILE='.agent-skill-chain/fn-test-graph.json';
export const CONFIG_SCHEMA='fn-test-graph/v1';
export const MEASUREMENT_SCHEMA='fn-test-graph-measurement/v1';
/** Roles whose code is read for functions: the file graph's, less vendor code, which is someone else's. */
const PARSED=new Set([...FILE_PARSED].filter(role=>role!=='vendor'));
/** What this graph cannot see. Every report carries it, so an empty list of candidates is never read as "none". */
export const OUTSIDE=[
 ['順番と同時の操作','どちらが先に動くか、同時に動いたらどうなるかは、呼び出しの線にも coverage にも出ない'],
 ['形の食い違い（値の問題）','関数を通ったことは分かっても、渡した値や返した値の形が合っているかは分からない'],
 ['設定の漏れ（JS 以外の file）','JSON・YAML・Markdown などの設定や規則は関数でないので、点にならない'],
 ['通ったことと確かめたこと','executed は通ったことだけを言う。covers は結果を assert に渡すことだけを言い、すべての結果を確かめたとは言わない'],
 ['読めない所の先','import() の先が計算で決まる所、計算した path で起動する所、eval の先は、どこにでもつながり得る'],
];

export class BuildError extends Error{}
const fail=message=>{throw new BuildError(`fn-test-graph: ${message}`);};
const compare=(a,b)=>a<b?-1:a>b?1:0;
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);

/** Files Git tracks (relative, /). Fails outside Git: an empty list would look like a repository without tests. */
export function trackedFiles(root){
 const p=spawnSync('git',[...ISOLATED_GIT_ARGS,'ls-files','-z','--cached','--others','--exclude-standard'],{cwd:root,env:isolatedGitEnv(),encoding:'utf8',maxBuffer:256*1024*1024,timeout:60000});
 if(p.error||p.status!==0)fail(`Git で file を一覧できない（${p.error?.code??p.stderr?.trim()??p.status}）`);
 return [...new Set(p.stdout.split('\0').filter(Boolean))].filter(f=>{try{return fs.statSync(path.join(root,f)).isFile();}catch{return false;}}).sort(compare);
}

/** The role of each file, from the file roles (scripts/file-graph-check.mjs). A file with no role, or with two, has
 * none here: the file graph's check reports it, and its functions are not read. */
export function fileRoles(root,files){
 let roleOfPath;
 try{roleOfPath=loadRoles(root);}catch(error){fail(error.message);}
 const roleOf=new Map();
 for(const f of files){const role=roleOfPath(f);if(role)roleOf.set(f,role);}
 return {roleOf};
}

export function readConfig(root){
 const file=path.join(root,CONFIG_FILE);
 if(!fs.existsSync(file))return {known:[],silentMissLimit:null,missLimit:null,sample:[],requirements:null};
 let config;
 try{config=JSON.parse(fs.readFileSync(file,'utf8'));}catch{fail(`${CONFIG_FILE} が JSON でない`);}
 if(!isObject(config)||config.schema!==CONFIG_SCHEMA)fail(`${CONFIG_FILE} の schema が ${CONFIG_SCHEMA} でない`);
 for(const key of Object.keys(config))if(!['#','schema','known','silent_miss_limit','miss_limit','sample','affected','requirements'].includes(key))fail(`${CONFIG_FILE} に定義の無い ${key} がある`);
 const known=config.known??[];
 if(!Array.isArray(known)||!known.every(k=>isObject(k)&&typeof k.check==='string'&&typeof k.node==='string'&&typeof k.reason==='string'&&/#\d+/.test(k.reason)))fail(`${CONFIG_FILE}: known は {check, node, reason} の配列で、reason に直す Issue の番号（#1 の形）が要る`);
 if(!known.every(k=>k.check!==MISSED_FUNCTION||Array.isArray(k.tests)&&k.tests.length>0&&k.tests.every(t=>typeof t==='string')))fail(`${CONFIG_FILE}: known の ${MISSED_FUNCTION} には、その関数を実行するのに線の届かない試験の file（tests）が要る`);
 const ratioLimit=key=>{
  const limit=config[key]??null;
  if(limit!==null&&!(isObject(limit)&&Number.isFinite(limit.ratio)&&limit.ratio>=0&&limit.ratio<=1&&typeof limit.reason==='string'))fail(`${CONFIG_FILE}: ${key} は {ratio (0〜1), reason}`);
  return limit;
 };
 const limit=ratioLimit('silent_miss_limit'),missLimit=ratioLimit('miss_limit');
 const sample=config.sample??[];
 if(!Array.isArray(sample)||!sample.every(s=>typeof s==='string'))fail(`${CONFIG_FILE}: sample は試験の file の配列`);
 const affected=config.affected??null;
 const whole=(v,min)=>Number.isInteger(v)&&v>=min;
 if(affected!==null&&!(isObject(affected)&&whole(affected.cap,0)&&whole(affected.timeout_seconds,1)&&typeof affected.reason==='string'))fail(`${CONFIG_FILE}: affected は {cap (0 以上の整数), timeout_seconds (1 以上の整数), reason}`);
 const requirements=config.requirements??null;
 if(requirements!==null&&!(isObject(requirements)&&typeof requirements.file==='string'&&requirements.file!==''))fail(`${CONFIG_FILE}: requirements は {file（要件一覧の repo からの path）}`);
 return {known:known.map(k=>({...k})),silentMissLimit:limit,missLimit,sample,requirements:requirements?.file??null,affected:affected&&{cap:affected.cap,timeoutSeconds:affected.timeout_seconds,reason:affected.reason}};
}

// ---- The test files a change affects: the npm test measures and compares them besides the sample.
const gitOut=(root,args,{timeout=60000}={})=>{
 const p=spawnSync('git',[...ISOLATED_GIT_ARGS,...args],{cwd:root,env:isolatedGitEnv(),encoding:'utf8',maxBuffer:256*1024*1024,timeout});
 return p.error||p.status!==0?null:p.stdout;
};
const commitOf=(root,ref)=>gitOut(root,['rev-parse','--verify','-q',`${ref}^{commit}`])?.trim()||null;
/**
 * The commit the change is read from, and how it was found. In order: ASC_FN_TEST_BASE (a commit); the CI event's base
 * (pull_request.base.sha, merge_group.base_sha), fetched when the checkout does not have it (a CI checkout is one commit
 * deep); the merge base of HEAD and origin/HEAD (origin/main without it). The event's base is read as its merge base
 * with HEAD, the shallow checkout deepened (50, 500, then 5000 commits) until one is found; only when none is, the tip of
 * the base branch is used, and files changed on the base since the branch began are read as changed too (more test
 * files, never fewer), as the result says. Fails when no base is found: no base is not "nothing changed".
 */
export function changeBase(root,{env=process.env}={}){
 if(env.ASC_FN_TEST_BASE){
  const commit=commitOf(root,env.ASC_FN_TEST_BASE);
  if(!commit)fail(`ASC_FN_TEST_BASE（${env.ASC_FN_TEST_BASE}）が commit でない`);
  return {commit,how:'ASC_FN_TEST_BASE'};
 }
 if(env.GITHUB_EVENT_PATH){
  let event;
  try{event=JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH,'utf8'));}catch{fail(`CI の event（${env.GITHUB_EVENT_PATH}）を読めない`);}
  const sha=event?.pull_request?.base?.sha??event?.merge_group?.base_sha??null;
  if(sha){
   if(!/^[0-9a-f]{40}$/.test(sha))fail(`CI の event の base が commit の名前でない（${sha}）`);
   if(!commitOf(root,sha)&&gitOut(root,['fetch','--no-tags','--no-recurse-submodules','--depth=1','origin',sha],{timeout:120000})===null)fail(`CI の event の base ${sha} を取れない（git fetch origin ${sha}）`);
   if(!commitOf(root,sha))fail(`CI の event の base ${sha} を取れない`);
   const mergeBase=()=>gitOut(root,['merge-base',sha,'HEAD'])?.trim()||null;
   let merged=mergeBase();
   // A CI checkout is one commit deep, so it has no merge base: both sides are deepened until one is found, so a branch
   // behind its base is not read as changing what the base changed since.
   const head=commitOf(root,'HEAD');
   for(const depth of [50,500,5000]){
    if(merged||gitOut(root,['rev-parse','--is-shallow-repository'])?.trim()!=='true')break;
    if(gitOut(root,['fetch','--no-tags','--no-recurse-submodules',`--deepen=${depth}`,'origin',sha,head],{timeout:300000})===null)break;
    merged=mergeBase();
   }
   return merged?{commit:merged,how:`CI の event の base ${sha} との merge base`}:{commit:sha,how:`CI の event の base ${sha}（浅い checkout で merge base が無いので、base の先端と比べる）`};
  }
 }
 for(const ref of ['refs/remotes/origin/HEAD','refs/remotes/origin/main']){
  if(!commitOf(root,ref))continue;
  const merged=gitOut(root,['merge-base',ref,'HEAD'])?.trim();
  if(merged)return {commit:merged,how:`${ref.replace('refs/remotes/','')} との merge base`};
 }
 fail('変更の base が分からない（ASC_FN_TEST_BASE に commit を入れるか、origin の main を取る）');
}
/** The files changed from the base: committed, not yet committed, and new files Git does not ignore. */
export function changedFiles(root,{env=process.env}={}){
 const base=changeBase(root,{env});
 const diff=gitOut(root,['diff','--name-only','-z','--no-renames',base.commit]);
 const others=gitOut(root,['ls-files','-z','--others','--exclude-standard']);
 if(diff===null||others===null)fail(`base ${base.commit} からの差分を読めない`);
 return {...base,files:[...new Set([...diff.split('\0'),...others.split('\0')].filter(Boolean))].sort(compare)};
}
/**
 * The functions of the changed source files that are new or whose body differs from the base (the file at the base,
 * parsed the same way): the code the change wrote. A file new since the base has all its functions here.
 */
export function changedFunctions(root,graph,base,files){
 const ids=new Set();
 for(const file of files){
  const rec=graph.recs.get(file);
  if(!rec)continue;
  const old=new Map();
  const text=gitOut(root,['show',`${base}:${file}`]);
  if(text!==null){
   let prior=null;
   try{prior=extractFile(file,text,rec.role);}catch{/* the base does not parse: every function counts as changed */}
   if(prior)prior.units.forEach((unit,i)=>old.set(idOf(prior,i),unit.hash));
  }
  rec.units.forEach((unit,i)=>{if(i>0&&unit.kind==='function'&&old.get(rec.ids[i])!==unit.hash)ids.add(rec.ids[i]);});
 }
 return ids;
}
/**
 * The test files whose covers edges reach a function of a changed source file, most functions first (then by path), at
 * most cap of them. The rest are left out by name, never dropped silently; a changed source file no test file's covers
 * reaches is listed too, since nothing here measures it. Only test files the measure runs (test/test_*.mjs) are taken.
 */
export function affectedTests(graph,changed,{exclude=[],cap=Infinity}={}){
 const byId=new Map(graph.nodes.map(n=>[n.id,n]));
 const changedSource=[...new Set(changed)].filter(f=>graph.roleOf.get(f)==='source'&&graph.recs.has(f)).sort(compare);
 const inChanged=new Set(changedSource);
 const reached=new Map(),reachedFiles=new Set();
 for(const e of graph.edges){
  if(e.kind!=='covers')continue;
  const to=byId.get(e.to),from=byId.get(e.from);
  if(!to||!from||!inChanged.has(to.file)||graph.roleOf.get(from.file)!=='test'||!/^test\/test_.*\.mjs$/.test(from.file))continue;
  if(!reached.has(from.file))reached.set(from.file,new Set());
  reached.get(from.file).add(e.to);
  reachedFiles.add(to.file);
 }
 const skip=new Set(exclude);
 const ranked=[...reached].filter(([file])=>!skip.has(file)).map(([file,ids])=>({file,functions:[...ids].sort(compare)}))
  .sort((a,b)=>b.functions.length-a.functions.length||compare(a.file,b.file));
 return {changedSource,selected:ranked.slice(0,cap),leftOut:ranked.slice(cap),excluded:[...reached.keys()].filter(f=>skip.has(f)).sort(compare),
  uncovered:changedSource.filter(f=>!reachedFiles.has(f))};
}

// ---- Linking the units of every file into one graph.
export const idOf=(rec,index)=>{
 const unit=rec.units[index];
 if(index===0)return unit.kind==='test'?`test:${rec.file}`:`${unit.kind}:${rec.file}#${MODULE}`;
 return `${unit.kind}:${rec.file}#${unit.name}`;
};

/** The static graph: nodes (with role, hash and lines), edges (calls, may_reach, covers), unread places. */
/**
 * onNode(file, node, {parent, key, unit}): every syntax node of every code file, from the one parse that makes the
 * function nodes (see extractFile); the units of a file are in recs.get(file).units, their IDs in recs.get(file).ids.
 */
export function staticGraph(root,{files=trackedFiles(root),onNode=null}={}){
 const {roleOf}=fileRoles(root,files);
 const recs=new Map();
 for(const file of files){
  const role=roleOf.get(file);
  if(!PARSED.has(role)||!CODE.test(file))continue;
  recs.set(file,extractFile(file,fs.readFileSync(path.join(root,file),'utf8'),role,{onNode:onNode&&((node,at)=>onNode(file,node,at))}));
 }
 const parsed=new Set(recs.keys());
 const runnable=new Set(files.filter(f=>RUNNABLE.has(roleOf.get(f))&&CODE.test(f)&&parsed.has(f)));
 const nodes=[],edges=new Map(),unread=[],ids=new Map();
 for(const rec of recs.values())rec.ids=rec.units.map((_,i)=>idOf(rec,i));
 for(const rec of recs.values())rec.units.forEach((unit,i)=>{
  const id=rec.ids[i];
  const props={role:rec.role,hash:unit.hash,end_line:unit.endLine};
  if(unit.kind==='test')props.level=unit.level;
  if(unit.step)props.step=unit.step.regex!==undefined?`/${unit.step.regex}/${unit.step.flags}`:unit.step.expression;
  nodes.push({id,kind:unit.kind,file:rec.file,line:unit.line,props});
  ids.set(id,{rec,index:i});
 });
 const edge=(kind,fromId,to,file,line)=>{
  if(fromId===to)return;
  const key=`${kind}\0${fromId}\0${to}`;
  if(!edges.has(key))edges.set(key,{kind,from:fromId,to,file,line});
 };
 // Methods by name, for a call on a value whose object is not known.
 const members=new Map();
 for(const rec of recs.values())rec.units.forEach((unit,i)=>{if(unit.member){if(!members.has(unit.member))members.set(unit.member,[]);members.get(unit.member).push(rec.ids[i]);}});
 // The binding of a name where it is used: in the unit or a unit around it, the innermost block holding the place
 // (`at`); a binding for a whole unit holds everywhere in it. Without a place, only those for a whole unit.
 const lookup=(rec,unit,name,at=null)=>{
  for(let u=unit;u>=0;u=rec.units[u].parent){
   const list=rec.units[u].scope.get(name);
   if(!list)continue;
   let best=null;
   for(const b of list){
    if(b.block&&!(at!==null&&at>=b.block[0]&&at<b.block[1]))continue;
    if(!best||(b.block&&(!best.block||b.block[1]-b.block[0]<best.block[1]-best.block[0])))best=b;
   }
   if(best)return {binding:best,rec};
  }
  return null;
 };
 // A name exported by a file, followed through re-exports, as a binding of that file.
 const exported=(file,name,seen=new Set())=>{
  const rec=recs.get(file);
  if(!rec||seen.has(`${file}\0${name}`))return null;
  seen.add(`${file}\0${name}`);
  const e=rec.exports.get(name);
  if(e){
   if(e.unit!==undefined)return {binding:{unit:e.unit},rec};
   if(e.local!==undefined)return lookup(rec,0,e.local);
   if(e.import){const target=resolveSource(e.import.source,file,parsed);return target?exported(target,e.import.name,seen):null;}
   if(e.ns){const target=resolveSource(e.ns,file,parsed);return target?{binding:{nsFile:target},rec}:null;}
  }
  for(const star of rec.stars){const target=resolveSource(star,file,parsed);const found=target&&exported(target,name,seen);if(found)return found;}
  return null;
 };
 /** What a binding stands for: {units:[id]}, {object: Map}, {nsFile}, {external}, or null (a local value). */
 const meaning=(found,depth=0)=>{
  if(!found||depth>20)return null;
  const {binding:b,rec}=found;
  if(b.shadow)return null;
  if(b.unit!==undefined)return {units:[rec.ids[b.unit]]};
  if(b.object)return {object:b.object,rec,cls:b.cls};
  if(b.nsFile)return {nsFile:b.nsFile};
  if(b.ns!==undefined){const target=resolveSource(b.ns,rec.file,parsed);return target?{nsFile:target}:{external:true};}
  // An export that is there but is a value (a constant) means a value; only a name the file does not export is unread.
  if(b.import){const target=resolveSource(b.import.source,rec.file,parsed);if(!target)return {external:true};const found=exported(target,b.import.name);return found?meaning(found,depth+1):{unresolvedExport:`${target} の ${b.import.name}`};}
  return null;
 };
 const memberOf=(m,name)=>{
  if(m?.object){const v=m.object.get(name);if(typeof v==='number')return {units:[m.rec.ids[v]]};if(v?.alias)return meaning(lookup(m.rec,0,v.alias));return null;}
  if(m?.nsFile)return meaning(exported(m.nsFile,name));
  return null;
 };
 const spawners=new Set(),pendingRuns=[];
 for(const rec of recs.values()){
  const at=i=>rec.ids[i];
  const calledAt=new Map();
  for(const r of rec.refs){
   const fromId=at(r.unit);
   let target=null,kind=r.call?'calls':'may_reach';
   if(r.method!==undefined){for(const id of members.get(r.method)??[])edge('may_reach',fromId,id,rec.file,r.line);continue;}
   if(r.thisOf){const v=r.thisOf.get(r.member);if(typeof v==='number')target={units:[at(v)]};else if(r.call)for(const id of members.get(r.member)??[])edge('may_reach',fromId,id,rec.file,r.line);}
   else{
    const m=meaning(lookup(rec,r.unit,r.name,r.at??null));
    // A file of this repository that is loaded, but whose export is not read: where the call goes is unread.
    if(m?.unresolvedExport){unread.push({file:rec.file,line:r.line,what:`読み込む file の export を解決できない（${m.unresolvedExport}${r.member===undefined?'':`.${r.member}`}）`,node:fromId,cause:'unresolved-export'});continue;}
    if(r.member===undefined){
     if(m?.units)target=m;
     else if(m?.object){
      // new Cls() runs the constructor; an object used as a value may have any of its methods called.
      const ctor=m.object.get('constructor');
      if(r.call&&typeof ctor==='number')target={units:[m.rec.ids[ctor]]};
      else if(!r.call){for(const v of m.object.values())if(typeof v==='number')edge('may_reach',fromId,m.rec.ids[v],rec.file,r.line);}
     }
    }else{
     const inner=memberOf(m,r.member);
     if(inner?.units)target=inner;
     else if(m?.units&&['call','apply'].includes(r.member)){target=m;kind='calls';}
     else if(m?.units&&r.member==='bind'){target=m;kind='may_reach';}
     else if(r.call&&!m?.external&&!m?.nsFile&&!(m===null&&GLOBAL_RECEIVERS.has(r.name)&&!lookup(rec,r.unit,r.name,r.at??null)))for(const id of members.get(r.member)??[])edge('may_reach',fromId,id,rec.file,r.line);
    }
   }
   if(!target?.units)continue;
   for(const to of target.units){
    edge(kind,fromId,to,rec.file,r.line);
    if(kind==='calls'&&r.callStart!==null){if(!calledAt.has(r.callStart))calledAt.set(r.callStart,[]);calledAt.get(r.callStart).push(to);}
    if(kind==='calls'&&r.asserted&&TEST_SIDE_ROLES.has(rec.role))edge('covers',assertingTest(rec,r.unit),to,rec.file,r.line);
   }
  }
  // A result kept in a name, and the name given to an assert after it, with no write to the name between.
  const assertedReads=new Map(),writesOf=new Map();
  for(const r of rec.refs)if(r.asserted&&r.name!==undefined){const key=`${r.unit}\0${r.name}`;if(!assertedReads.has(key))assertedReads.set(key,[]);assertedReads.get(key).push(r);}
  for(const w of rec.writes??[]){const key=`${w.unit}\0${w.name}`;if(!writesOf.has(key))writesOf.set(key,[]);writesOf.get(key).push(w.at);}
  // Only a test or a helper verifies; an assert in a script or the harness checks its own work, not the source.
  if(TEST_SIDE_ROLES.has(rec.role))for(const a of rec.assigns)for(const name of a.names){
   const key=`${a.unit}\0${name}`;
   const read=(assertedReads.get(key)??[]).find(r=>r.at>a.at&&!(writesOf.get(key)??[]).some(w=>w>a.at&&w<r.at));
   if(!read)continue;
   for(const to of calledAt.get(a.callStart)??[])edge('covers',assertingTest(rec,a.unit),to,rec.file,read.line);
  }
  rec.units.forEach((u,i)=>{if(u.via)edge(u.via==='iife'?'calls':'may_reach',at(u.parent),at(i),rec.file,u.line);});
  for(const imp of rec.imports){
   const target=resolveSource(imp.source,rec.file,parsed);
   if(target)edge('calls',at(imp.unit),recs.get(target).ids[0],rec.file,imp.line);
  }
  // A spawn is read when a runnable file is named in its own call; the other spawns of the same unit are not.
  const namedAt=[];
  for(const lit of rec.literals){
   if(lit.spawn){
    const program=lit.args[0];
    // A process whose program is node (or not written here) may run a file named elsewhere; `git` cannot.
    if(program==='node'||program===null||/(^|\/)node$/.test(program??''))spawners.add(at(lit.unit));
    continue;
   }
   for(const target of namedFiles(lit.value,lit.relative?rec.file:null,runnable)){pendingRuns.push({from:at(lit.unit),to:recs.get(target).ids[0],file:rec.file,line:lit.line});namedAt.push(lit.at);}
  }
  for(const lit of rec.literals){
   if(!lit.spawn||namedAt.some(p=>p>=lit.start&&p<lit.end))continue;
   const program=lit.args[0];
   if(program==='node'||program===null||/(^|\/)node$/.test(program??''))
    unread.push({file:rec.file,line:lit.line,what:'起動する file を読めない（引数が計算で決まる）',node:at(lit.unit),cause:'spawn'});
  }
  for(const u of rec.unread)unread.push({file:rec.file,line:u.line,what:u.what,node:at(u.unit),cause:u.cause});
 }
 // A string naming a runnable file is a possible run only where node can be started with it: in a unit that starts
 // node, or a test or helper that calls (certainly, through tests and helpers) one that does. Elsewhere it is data (a
 // command in a hook's input), and the source a test calls does not start the files the test names.
 const testSide=id=>id.startsWith('test:')||id.startsWith('helper:');
 const callers=new Map();
 for(const e of edges.values())if(e.kind==='calls'&&testSide(e.from)&&testSide(e.to)){if(!callers.has(e.to))callers.set(e.to,[]);callers.get(e.to).push(e.from);}
 const starting=new Set(spawners),queue=[...spawners];
 while(queue.length){const id=queue.pop();for(const c of callers.get(id)??[])if(!starting.has(c)){starting.add(c);queue.push(c);}}
 for(const run of pendingRuns)if(starting.has(run.from))edge('may_reach',run.from,run.to,run.file,run.line);
 return {nodes:nodes.sort((a,b)=>compare(a.id,b.id)),edges:[...edges.values()],unread,rolesFrom:ROLES_FILE,files,roleOf,recs};
}
/** The test side whose asserts make covers edges: the file graph's, less fixtures, which are data and not parsed. */
const TEST_SIDE_ROLES=new Set([...TEST_SIDE].filter(role=>PARSED.has(role)));
/** The role sets this graph uses, all taken from the file graph's (for the tests). */
export const roleSets=()=>({PARSED,RUNNABLE,CODE,TEST_SIDE:TEST_SIDE_ROLES});
/** The test a call inside an assert belongs to: the nearest test around it, or the unit itself. */
function assertingTest(rec,unit){
 for(let at=unit;at>0;at=rec.units[at].parent)if(rec.units[at].kind==='test')return rec.ids[at];
 return rec.ids[unit];
}
/** The runnable files a string names: a word of it, or a tail of the word after a /, or a path relative to `from`. */
function namedFiles(value,from,targets){
 const found=new Set();
 if(from){const target=path.posix.normalize(path.posix.join(path.posix.dirname(from),value));if(targets.has(target))found.add(target);}
 for(const word of String(value).split(/[\s'"`=]+/)){
  const parts=word.split('/');
  for(let at=0;at<parts.length;at++){
   if(parts[at]==='..'||parts[at]==='.'||parts[at]==='')continue;
   const tail=parts.slice(at).join('/');
   if(targets.has(tail))found.add(tail);
  }
 }
 return [...found];
}

// ---- BDD: scenarios of .feature files, their steps, and the step definitions they match.
/** A cucumber expression as a regular expression ({int}, {float}, {word}, {string}, {}, (optional), a/b). */
export function expressionRegex(expression){
 const params={int:'-?\\d+',float:'-?\\d*\\.?\\d+',word:'[^\\s]+',string:'(?:"[^"]*"|\'[^\']*\')','':'.*'};
 let out='';
 for(const token of expression.split(/(\{[^}]*\}|\([^)]*\)|\s+)/)){
  if(token==='')continue;
  if(/^\{[^}]*\}$/.test(token)){out+=params[token.slice(1,-1)]??'.*';continue;}
  if(/^\([^)]*\)$/.test(token)){out+=`(?:${token.slice(1,-1).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')})?`;continue;}
  if(/^\s+$/.test(token)){out+='\\s+';continue;}
  out+=token.includes('/')?`(?:${token.split('/').map(t=>t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')})`:token.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 }
 return new RegExp(`^${out}$`);
}
const SCN_ID=/^[A-Z]+-[A-Z0-9-]+$/;
/** A requirement ID: REQ-{area}-NNN (the area one or more words of letters and digits). */
export const REQ_ID=/^REQ-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*-\d{3,}$/;
const requirementTags=tags=>tags.filter(t=>/^REQ-/.test(t));
/** The scenarios of one .feature file: {name, id, line, steps:[{keyword, text, line}], requirements}. Background steps
 * come first. requirements are the @REQ-… tags of the scenario, with those of its Feature and Rule (Gherkin gives a
 * scenario the tags of both) and of its Examples. An Examples tag is only its own rows': untaggedExamples counts the
 * Examples blocks of an outline with no requirement of their own or of the scenario. */
export function parseFeature(text){
 const scenarios=[],background=[];
 let current=null,inBackground=false,tags=[],last='Given',docString=false,featureTags=[],ruleTags=[];
 text.split(/\r?\n/).forEach((raw,at)=>{
  const line=raw.trim(),number=at+1;
  if(line.startsWith('"""')||line.startsWith('```')){docString=!docString;return;}
  if(docString||line===''||line.startsWith('#'))return;
  if(line.startsWith('@')){tags.push(...line.split(/\s+/).filter(t=>t.startsWith('@')).map(t=>t.slice(1)));return;}
  let m=/^(Scenario Outline|Scenario Template|Scenario|Example):\s*(.*)$/.exec(line);
  if(m){
   const [first]=m[2].split(/\s+/);
   const id=SCN_ID.test(first??'')?first:tags.find(t=>/^SCN-/.test(t))??null;
   const requirements=[...new Set(requirementTags([...featureTags,...ruleTags,...tags]))];
   current={name:m[2],id,line:number,steps:[...background],requirements,inherited:requirements.length>0,untaggedExamples:0};scenarios.push(current);inBackground=false;tags=[];return;
  }
  if(/^Background:/.test(line)){inBackground=true;current=null;tags=[];return;}
  if(/^Feature:/.test(line))featureTags=tags;
  if(/^Rule:/.test(line))ruleTags=tags;
  if(/^(Examples|Scenarios):/.test(line)&&current){
   const own=requirementTags(tags);
   if(!own.length&&!current.inherited)current.untaggedExamples++;
   for(const t of own)if(!current.requirements.includes(t))current.requirements.push(t);
  }
  if(/^(Feature|Rule|Examples|Scenarios):/.test(line)){tags=[];if(!/^Examples|^Scenarios/.test(line))current=null;return;}
  m=/^(Given|When|Then|And|But|\*)\s+(.*)$/.exec(line);
  if(m){
   const keyword=['And','But','*'].includes(m[1])?last:m[1];last=keyword;
   const step={keyword,text:m[2],line:number};
   if(inBackground)background.push(step);else if(current)current.steps.push(step);
  }
 });
 return scenarios;
}
function bddPart(root,files,graph){
 const nodes=[],edges=[],unread=[],findings=[];
 const definitions=graph.nodes.filter(n=>n.kind==='helper'&&n.props.step!==undefined).map(n=>{
  const s=n.props.step;
  const regex=s.startsWith('/')?new RegExp(s.slice(1,s.lastIndexOf('/')),s.slice(s.lastIndexOf('/')+1).replace(/[gy]/g,'')):expressionRegex(s);
  return {id:n.id,regex};
 });
 const seen=new Map();
 for(const file of files.filter(f=>f.endsWith('.feature'))){
  for(const scenario of parseFeature(fs.readFileSync(path.join(root,file),'utf8'))){
   const key=scenario.id??`${file}#${scenario.name}`;
   const id=`scenario:${key}`;
   if(!scenario.id)findings.push({check:'scenario-without-id',node:id,detail:`シナリオに一意な SCN ID が無い（${file}:${scenario.line}）。行番号は編集でずれるので、ID で追う`,file,line:scenario.line});
   if(seen.has(id)){findings.push({check:'duplicate-scenario-id',node:id,detail:`同じ ID のシナリオが ${seen.get(id)} にもある`,file,line:scenario.line});continue;}
   seen.set(id,`${file}:${scenario.line}`);
   nodes.push({id,kind:'scenario',file,line:scenario.line,props:{name:scenario.name,scn_id:scenario.id??'',requirements:scenario.requirements,...scenario.untaggedExamples?{untagged_examples:scenario.untaggedExamples}:{}}});
   scenario.steps.forEach((step,at)=>{
    const stepId=`step:${key}#${at+1}`;
    nodes.push({id:stepId,kind:'step',file,line:step.line,props:{keyword:step.keyword,text:step.text}});
    edges.push({kind:'has_step',from:id,to:stepId,file,line:step.line});
    const hits=definitions.filter(d=>d.regex.test(step.text));
    for(const d of hits)edges.push({kind:'defined_by',from:stepId,to:d.id,file,line:step.line});
    if(hits.length===0)unread.push({file,line:step.line,what:`step の定義が見つからない: ${step.keyword} ${step.text}`,node:stepId,cause:'undefined-step'});
    if(hits.length>1)unread.push({file,line:step.line,what:`step の定義が ${hits.length} 個に当たる`,node:stepId,cause:'ambiguous-step'});
   });
  }
 }
 return {nodes,edges,unread,findings};
}

// ---- Requirements: the rows of the requirement list (the source of truth) against the @REQ-… tags of the scenarios and
// the REQ IDs in the names of tests. Only when the config names the list (requirements.file); without it, nothing.
export const REQUIREMENT_STATES=['合意','保留','廃止'];
/** The cells of a Markdown table row. A | inside a code span or escaped (\\|) is text, not a column break. A run of
 * backticks opens a code span only when a later run of the same length closes it; one that none closes is text (as
 * Markdown reads it), and the spans before it stay spans. */
export function cellsOf(line){
 const text=line.trim().replace(/^\|/,'');
 const runs=[];
 for(let at=0;at<text.length;at++){if(text[at]==='\\'){at++;continue;}if(text[at]==='`'){let n=1;while(text[at+n]==='`')n++;runs.push({at,n});at+=n-1;}}
 const inSpan=new Set();
 for(let i=0;i<runs.length;i++){
  const close=runs.findIndex((r,j)=>j>i&&r.n===runs[i].n);
  if(close<0)continue;
  for(let k=runs[i].at;k<runs[close].at+runs[close].n;k++)inSpan.add(k);
  i=close;
 }
 const cells=[];let cell='';
 for(let at=0;at<text.length;at++){
  const c=text[at];
  if(c==='\\'&&text[at+1]==='|'&&!inSpan.has(at)){cell+='|';at++;continue;}
  if(c==='|'&&!inSpan.has(at)){cells.push(cell.trim());cell='';continue;}
  cell+=c;
 }
 if(cell.trim())cells.push(cell.trim());
 return cells;
}
/** The rows of a requirement list: every Markdown table whose header has 要件ID and 状態, outside code fences (a table
 * in a fence is an example, not a row). [{id, state, line}]. */
export function readRequirements(text){
 const rows=[];let columns=null,fence=null;
 text.split(/\r?\n/).forEach((raw,at)=>{
  const line=raw.trim();
  const mark=/^(`{3,}|~{3,})/.exec(line)?.[1];
  if(mark&&(!fence||mark[0]===fence[0]&&mark.length>=fence.length&&line===mark)){fence=fence?null:mark;columns=null;return;}
  if(fence)return;
  if(!line.startsWith('|')){columns=null;return;}
  const cells=cellsOf(line);
  if(!columns){const id=cells.indexOf('要件ID'),state=cells.indexOf('状態');columns=id>=0&&state>=0?{id,state}:false;return;}
  if(columns===false||cells.every(c=>/^:?-+:?$/.test(c)))return;
  rows.push({id:cells[columns.id]??'',state:cells[columns.state]??'',line:at+1});
 });
 return rows;
}
/** The REQ IDs a test names: every REQ-… token of its name (the part of its node ID after #), whatever text is around
 * it, hyphens included (REQ--X-001 and REQ-X-001- are whole tokens). A token that is not a well-formed ID is kept too,
 * so it is reported as a dangling reference, as a tag is. */
const NAMED_REQ=/(?<![A-Za-z0-9-])REQ-[A-Za-z0-9-]*/g;
const namedRequirements=node=>node.kind==='test'&&node.props.level==='case'?[...new Set(node.id.slice(node.id.indexOf('#')+1).match(NAMED_REQ)??[])]:[];
export function requirementFindings(root,files,file,graph){
 if(!file)return [];
 // A list that is gone or has no row is a problem of the check, not of the graph: the graph (extract, query) still builds.
 const list={node:`requirements:${file}`,file:CONFIG_FILE,line:1};
 if(!files.includes(file))return [{check:'requirement-list-missing',...list,detail:`${CONFIG_FILE} の requirements.file（${file}）が Git の管理する file に無い。正本を消したなら、設定からも消す`}];
 const rows=readRequirements(fs.readFileSync(path.join(root,file),'utf8'));
 if(!rows.length)return [{check:'requirement-list-empty',...list,file,detail:`${file} に要件の行が無い（見出しに 要件ID と 状態 のある表が要る）。0 行では検査できない`}];
 const findings=[],byId=new Map();
 for(const row of rows){
  const node=`requirement:${row.id}`;
  if(!REQ_ID.test(row.id))findings.push({check:'requirement-id-format',node,detail:`要件の ID が REQ-{領域}-NNN の形でない（${file}:${row.line}）`,file,line:row.line});
  if(!REQUIREMENT_STATES.includes(row.state))findings.push({check:'requirement-state',node,detail:`状態「${row.state}」は ${REQUIREMENT_STATES.join('・')} のどれでもない`,file,line:row.line});
  if(byId.has(row.id)){findings.push({check:'duplicate-requirement-id',node,detail:`同じ ID の要件が ${file}:${byId.get(row.id).line} にもある。ID は使い回さない`,file,line:row.line});continue;}
  byId.set(row.id,row);
 }
 const linked=new Set();
 const refer=(from,id,where,place)=>{
  linked.add(id);
  const row=byId.get(id);
  if(!row)findings.push({check:'dangling-requirement-ref',node:`${from} ${id}`,detail:`${id} は ${file} に無い`,...place});
  else if(row.state==='廃止')findings.push({check:'retired-requirement-ref',node:`${from} ${id}`,detail:`${id} は廃止した要件（${file}:${row.line}）。${where}を今の要件に結び直すか、消す`,...place});
 };
 for(const n of graph.nodes){
  if(n.kind==='scenario'){
   const place={file:n.file,line:n.line};
   for(const id of n.props.requirements??[])refer(n.id,id,'シナリオ',place);
   if(!(n.props.requirements??[]).length)findings.push({check:'scenario-without-requirement',node:n.id,detail:`どの要件（@REQ-… の tag）にも結び付かないシナリオ（${n.file}:${n.line}）`,...place});
   else if(n.props.untagged_examples)findings.push({check:'scenario-without-requirement',node:n.id,detail:`Examples の ${n.props.untagged_examples} 個が、どの要件にも結び付かない（${n.file}:${n.line}）。Examples の tag はその行だけに付く`,...place});
  }
  for(const id of namedRequirements(n))refer(n.id,id,'試験',{file:n.file,line:n.line});
 }
 for(const row of byId.values())if(row.state==='合意'&&!linked.has(row.id))findings.push({check:'requirement-without-scenario',node:`requirement:${row.id}`,detail:`どのシナリオの tag にも試験の名前にも無い要件（${file}:${row.line}）`,file,line:row.line});
 return findings;
}

// ---- What the repository declares about its tests (development.json) against what it has.
/**
 * The known misses of the every-run check (known, check missed-function): a source function the listed test files run
 * (measured) but whose static reach (calls, may_reach, as the comparison reads it) does not get to. One finding per entry
 * that still holds, so the known mechanism marks it known; an entry whose function is gone, whose listed test file is not
 * a test file of the graph, or which every listed test now reaches, gives no finding and fails as stale-known. The
 * every-run check does not count the listed pairs (test file, function) and reports them; any other pair is counted, so
 * a new miss, of another function or of the same function from another test file, still fails.
 */
export const MISSED_FUNCTION='missed-function';
export function missedFunctionFindings(graph,known){
 const byId=new Map(graph.nodes.map(n=>[n.id,n]));
 const next=adjacency(graph.edges,new Set(['calls','may_reach']));
 const testFiles=new Set(graph.nodes.filter(n=>n.kind==='test').map(n=>n.file));
 const findings=[];
 for(const k of known){
  if(k.check!==MISSED_FUNCTION)continue;
  const node=byId.get(k.node);
  // A function gone, or a listed test file that is not a test file of the graph (renamed, removed, misspelt): stale.
  if(!node||!k.tests.every(file=>testFiles.has(file)))continue;
  const missing=k.tests.filter(file=>!reach(graph.nodes.filter(n=>n.file===file&&(n.kind==='test'||n.kind==='helper')).map(n=>n.id),next).has(k.node));
  if(missing.length)findings.push({check:MISSED_FUNCTION,node:k.node,detail:`実行されるのに、${missing.join('、')} からの線が届かない（黙った見落とし）`,file:node.file,line:node.line});
 }
 return findings;
}
export function driftFindings(root,files){
 const file='.agent-skill-chain/project/choices/development.json';
 if(!files.includes(file))return [];
 let declared;
 try{declared=JSON.parse(fs.readFileSync(path.join(root,file),'utf8'));}catch{fail(`${file} が JSON でない`);}
 const findings=[],features=files.filter(f=>f.endsWith('.feature'));
 let scripts={};
 try{scripts=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).scripts??{};}catch{/* no package.json: no runner read */}
 const testCommand=String(scripts.test??'');
 const actual=/(^|\s)node\s+--test\b/.test(testCommand)?'node:test':/cucumber-js/.test(testCommand)?'cucumber-js':testCommand||'（package.json に test が無い）';
 if(declared.testRunner&&declared.testRunner!==actual)
  findings.push({check:'runner-drift',node:`declaration:${file}#testRunner`,detail:`宣言は ${declared.testRunner}、npm test が流すのは ${actual}（${testCommand}）。.feature は ${features.length} 件`,file,line:1});
 if(declared.gherkinDialect&&features.length===0)
  findings.push({check:'runner-drift',node:`declaration:${file}#gherkinDialect`,detail:`Gherkin（${declared.gherkinDialect}）を宣言しているが、.feature が 0 件`,file,line:1});
 for(const suffix of declared.forbiddenTestFileSuffixes??[]){
  const hit=files.filter(f=>f.endsWith(suffix));
  if(hit.length)findings.push({check:'runner-drift',node:`declaration:${file}#forbiddenTestFileSuffixes`,detail:`禁じた ${suffix} の file がある: ${hit.slice(0,5).join('、')}`,file,line:1});
 }
 if(Array.isArray(declared.testLayers))findings.push({check:'runner-drift-unsure',node:`declaration:${file}#testLayers`,detail:`試験の層（${declared.testLayers.join('・')}）は、試験の file から決められない（未判定）`,file,line:1,unsure:true});
 return findings;
}

// ---- The measured layer: a record from scripts/fn-test-graph-measure.mjs, checked against the source now.
export function readMeasurement(file){
 let record;
 try{record=JSON.parse(fs.readFileSync(file,'utf8'));}catch(error){fail(`測定の記録を読めない: ${file}（${error.code??error.message}）`);}
 if(record?.schema!==MEASUREMENT_SCHEMA||!Array.isArray(record.runs))fail(`測定の記録の schema が ${MEASUREMENT_SCHEMA} でない: ${file}`);
 return record;
}
/**
 * A run that finished, wrote coverage and ran at least one test (exactly the expected number, when one was set). A run
 * killed at its limit, or failed, measures only part of the file; one that ran no test measures none of it. A run of one
 * test must show that test by name: a name pattern that matches nothing still reports the file as one test.
 */
export const usableRun=run=>{
 const ran=Number(run.pass)+Number(run.fail);
 return !run.reason&&run.exit===0&&!run.signal&&run.processes>0&&ran>=1&&(run.expected==null||ran===run.expected)&&run.matched!==false;
};
/** The measured edges still true of the source, and a finding for each that is not: a node gone, a body changed. */
export function measuredPart(record,graph){
 const byId=new Map(graph.nodes.map(n=>[n.id,n]));
 const edges=[],findings=[];
 for(const run of record.runs){
  if(!usableRun(run)){findings.push({check:'unmeasured-run',node:run.test,detail:`測れなかった（${run.reason??`終了コード ${run.exit}${run.signal?`、${run.signal}`:''}、coverage の file ${run.processes}、走った試験 ${Number(run.pass)+Number(run.fail)}${run.expected==null?'':` / ${run.expected}`}${run.matched===false?'、名前の当たる試験が無い':''}`}）。この試験の実測の線は無い。「通らない」と読まない`,file:run.file,line:1,unsure:true});continue;}
  const from=byId.get(run.test);
  if(!from){findings.push({check:'stale-measurement',node:run.test,detail:'測った試験の点が無い（消えたか、名前が変わった）。測り直す',file:run.file,line:1});continue;}
  if(run.hash&&from.props.hash!==run.hash){findings.push({check:'stale-measurement',node:run.test,detail:`測った後に試験の本文が変わった（${run.hash} → ${from.props.hash}）。測り直す`,file:from.file,line:from.line});continue;}
  for(const [id,hash] of run.executed){
   if(id.endsWith(`#${MODULE}`)||id===`test:${run.file}`)continue;
   const to=byId.get(id);
   if(!to){findings.push({check:'stale-measurement',node:id,detail:`${run.test} が通った関数の点が無い（消えたか、名前が変わった）。測り直す`,file:run.file,line:1});continue;}
   if(to.props.hash!==hash){findings.push({check:'stale-measurement',node:id,detail:`${run.test} が通った後に本文が変わった（${hash} → ${to.props.hash}）。この線は古い。測り直す`,file:to.file,line:to.line});continue;}
   // Only functions and helpers are executed ends; a module's top level runs whenever the file is loaded.
   if((to.kind==='function'||to.kind==='helper')&&!id.endsWith(`#${MODULE}`))edges.push({kind:'executed',from:run.test,to:id,file:from.file,line:from.line});
  }
 }
 return {edges,findings};
}

// ---- Reach.
export function adjacency(edges,kinds){
 const out=new Map();
 for(const e of edges){if(!kinds.has(e.kind))continue;if(!out.has(e.from))out.set(e.from,[]);out.get(e.from).push(e.to);}
 return out;
}
export function reach(starts,next){
 const seen=new Set(starts),queue=[...starts];
 while(queue.length){const at=queue.pop();for(const to of next.get(at)??[])if(!seen.has(to)){seen.add(to);queue.push(to);}}
 return seen;
}
const CERTAIN=new Set(['calls','has_step','defined_by']),POSSIBLE=new Set(['calls','may_reach','has_step','defined_by']);
/** The starts of a test file: its top level and every test and helper in it. */
const startsOf=(graph,file)=>graph.nodes.filter(n=>n.file===file&&(n.kind==='test'||n.kind==='helper')).map(n=>n.id);
const isSourceFunction=n=>n.kind==='function'&&n.props.role==='source'&&!n.id.endsWith(`#${MODULE}`);

/** Function, file and overall rates of the source functions some test reaches, by the kind of link. */
export function coverageRates(graph){
 const tests=graph.nodes.filter(n=>n.kind==='test'||n.kind==='scenario').map(n=>n.id);
 const certain=reach(tests,adjacency(graph.edges,CERTAIN));
 const possible=reach(tests,adjacency(graph.edges,POSSIBLE));
 const executed=new Set(graph.edges.filter(e=>e.kind==='executed').map(e=>e.to));
 const covered=new Set(graph.edges.filter(e=>e.kind==='covers').map(e=>e.to));
 const functions=graph.nodes.filter(isSourceFunction);
 const per=functions.map(n=>({id:n.id,file:n.file,line:n.line,certain:certain.has(n.id),possible:possible.has(n.id),executed:executed.has(n.id),covers:covered.has(n.id)}));
 const count=(rows,key)=>rows.filter(r=>key(r)).length;
 const keys={static_certain:r=>r.certain,static_possible:r=>r.possible,executed:r=>r.executed,static_or_executed:r=>r.possible||r.executed,covers:r=>r.covers};
 const rate=rows=>Object.fromEntries(Object.entries(keys).map(([k,f])=>[k,count(rows,f)]));
 const files=[...Map.groupBy(per,r=>r.file)].map(([file,rows])=>({file,total:rows.length,...rate(rows)})).sort((a,b)=>compare(a.file,b.file));
 return {total:per.length,overall:rate(per),files,functions:per,measured:graph.edges.some(e=>e.kind==='executed')};
}

/** The tests that reach one function, each with how: certain, possible, executed (measured), covers. */
export function testsOf(graph,id){
 const reverse=(kinds)=>{const m=new Map();for(const e of graph.edges)if(kinds.has(e.kind)){if(!m.has(e.to))m.set(e.to,[]);m.get(e.to).push(e.from);}return m;};
 const tests=new Map(graph.nodes.filter(n=>n.kind==='test'||n.kind==='scenario').map(n=>[n.id,n]));
 const certain=[...reach([id],reverse(CERTAIN))].filter(t=>tests.has(t));
 const possible=[...reach([id],reverse(POSSIBLE))].filter(t=>tests.has(t)&&!certain.includes(t));
 const executed=graph.edges.filter(e=>e.kind==='executed'&&e.to===id).map(e=>e.from);
 const covers=graph.edges.filter(e=>e.kind==='covers'&&e.to===id).map(e=>e.from);
 return {id,certain:certain.sort(),possible:possible.sort(),executed:[...new Set(executed)].sort(),covers:[...new Set(covers)].sort()};
}
/** The source functions one test reaches, with how, and whether an unread place makes the answer incomplete. */
export function reachedBy(graph,id){
 const node=graph.nodes.find(n=>n.id===id);
 if(!node)fail(`点が無い: ${id}`);
 const starts=node.id===`test:${node.file}`?startsOf(graph,node.file):[id];
 const certain=reach(starts,adjacency(graph.edges,CERTAIN)),possible=reach(starts,adjacency(graph.edges,POSSIBLE));
 const byId=new Map(graph.nodes.map(n=>[n.id,n]));
 const pick=set=>[...set].filter(x=>byId.get(x)&&isSourceFunction(byId.get(x))).sort();
 const unread=graph.unread.filter(u=>possible.has(u.node));
 // Measured for this test is only what a run of this test executed. What the run of its whole file executed may be
 // another test's: it is given apart, never as this test's.
 const fileNode=`test:${node.file}`;
 const executedFrom=from=>[...new Set(graph.edges.filter(e=>e.kind==='executed'&&e.from===from).map(e=>e.to))].filter(x=>byId.get(x)&&isSourceFunction(byId.get(x))).sort();
 return {id,certain:pick(certain),possible:pick(possible).filter(x=>!certain.has(x)),executed:executedFrom(id),executedByFile:id===fileNode?[]:executedFrom(fileNode),
  covers:[...new Set(graph.edges.filter(e=>e.kind==='covers'&&starts.includes(e.from)).map(e=>e.to))].sort(),
  complete:unread.length===0,unread:unread.map(u=>`${u.file}:${u.line} ${u.what}`)};
}

/**
 * Seams: static calls from one source function to another where no single test is measured passing both ends.
 * A unit test of A and another of B leaves the call A → B untried. Warnings, never a failure. Without a measurement
 * every seam is "unmeasured", not "untried". Entry, permission and deletion first.
 * Only one test (a case, a scenario) passing both ends takes a seam off the list. A run of a whole file passing both
 * may be two tests, one per end: the seam stays, as "file-only", until it is measured test by test (--per-test).
 */
/** One test: a case or a scenario, not a file or a suite, which run many. */
const oneTest=node=>node?.kind==='scenario'||(node?.kind==='test'&&node.props.level==='case');
const PRIORITY=/guard|permission|authz|approv|grant|delet|remov|merge|secret|protect|deny|refus|uninstall|cleanup/i;
export function seams(graph){
 const byId=new Map(graph.nodes.map(n=>[n.id,n]));
 const runs=new Map();
 for(const e of graph.edges)if(e.kind==='executed'){if(!runs.has(e.to))runs.set(e.to,new Set());runs.get(e.to).add(e.from);}
 const measured=graph.edges.some(e=>e.kind==='executed');
 const unreadAt=new Set(graph.unread.map(u=>u.node));
 const rows=[];
 for(const e of graph.edges){
  if(e.kind!=='calls')continue;
  const a=byId.get(e.from),b=byId.get(e.to);
  if(!a||!b||a.kind!=='function'||b.kind!=='function'||!['source','entry'].includes(a.props.role)||!['source','entry'].includes(b.props.role)||b.id.endsWith(`#${MODULE}`))continue;
  const both=[...(runs.get(a.id)??[])].filter(t=>runs.get(b.id)?.has(t));
  if(both.some(t=>oneTest(byId.get(t))))continue;
  const entry=a.props.role==='entry',risky=PRIORITY.test(a.id)||PRIORITY.test(b.id);
  rows.push({from:a.id,to:b.id,file:e.file,line:e.line,status:!measured?'unmeasured':unreadAt.has(a.id)?'unknown':both.length?'file-only':'untried',priority:entry?0:risky?1:2});
 }
 return rows.sort((x,y)=>x.priority-y.priority||compare(x.from,y.from)||compare(x.to,y.to));
}
/** Source functions no process started from an entry (bin) was measured running: candidates never called for real. */
export function unenteredFunctions(graph,record){
 if(!record)return null;
 // Entered only as the function is now: a usable run, and the body it ran is the body the source has now.
 const hashOf=new Map(graph.nodes.map(n=>[n.id,n.props?.hash]));
 const entered=new Set();
 for(const run of record.runs){
  if(!usableRun(run))continue;
  const ran=new Map(run.executed);
  for(const id of run.entered??[])if(ran.get(id)!==undefined&&ran.get(id)===hashOf.get(id))entered.add(id);
 }
 return graph.nodes.filter(isSourceFunction).filter(n=>!entered.has(n.id)).map(n=>n.id).sort();
}

// ---- Building, checking and writing.
export function build(root,{measurement=null}={}){
 const config=readConfig(root);
 const graph=staticGraph(root);
 const bdd=bddPart(root,graph.files,graph);
 appendInto(graph,bdd);
 const record=measurement?readMeasurement(measurement):null;
 const measured=record?measuredPart(record,graph):{edges:[],findings:[]};
 graph.edges.push(...measured.edges);
 const findings=[...bdd.findings,...measured.findings,...driftFindings(root,graph.files),...missedFunctionFindings(graph,config.known),...requirementFindings(root,graph.files,config.requirements,graph)];
 for(const f of findings){
  const known=config.known.find(k=>k.check===f.check&&k.node===f.node);
  if(known)known.used=true;
  f.status=f.unsure?'unsure':known?'known':'problem';
  f.reason=known?.reason??null;
 }
 // A known gap that no longer happens is itself a problem: the exception would hide the next one.
 for(const k of config.known)if(!k.used)findings.push({check:'stale-known',node:`${k.check} ${k.node}`,detail:`${CONFIG_FILE} の known に当たる指摘が無い。消す`,file:CONFIG_FILE,line:1,status:'problem',reason:null});
 return {graph,findings,config,record};
}
function appendInto(graph,part){for(const key of ['nodes','edges','unread'])for(const item of part[key])graph[key].push(item);graph.nodes.sort((a,b)=>compare(a.id,b.id));}

/** The graph in the code graph's shape: one extractor output (static only, unless measured edges are given). */
export function extractorOutput(graph,{measured=false}={}){
 const rates=coverageRates(graph);
 return {
  nodes:graph.nodes,
  edges:graph.edges.filter(e=>measured||e.kind!=='executed').map(({kind,from,to,file,line})=>({kind,from,to,file,line})),
  unread:graph.unread.map(({file,line,what,node,cause})=>({file,line,what,node,cause})),
  coverage:[{what:'試験から呼ぶ式でたどれるソースの関数（calls だけ）',total:rates.total,projected:rates.overall.static_certain},{what:'試験から読んでたどれるソースの関数（かもしれないを含む）',total:rates.total,projected:rates.overall.static_possible}],
 };
}

/** Writes the graph into the code graph's SQLite and JSON (a new directory outside the repository). */
export function write(root,result,outputDir){
 const dir=outputDir??fs.mkdtempSync(path.join(os.tmpdir(),'asc-fn-test-graph-'));
 if(outputDir){if(fs.existsSync(outputDir))fail(`--out には新しい directory を指定する: ${outputDir}`);fs.mkdirSync(outputDir,{recursive:true});}
 const real=fs.realpathSync(dir),rootReal=fs.realpathSync(root);
 if(real===rootReal||real.startsWith(rootReal+path.sep))fail(`結果は repo の外に書く: ${dir}`);
 const merged=merge([extractorOutput(result.graph,{measured:true})]);
 for(const e of merged.edges)if(e.kind==='executed')e.origin='measured';
 const sqlite=path.join(dir,'fn-test-graph.sqlite');
 const inspected=inspect(merged,[],sqlite);
 const db=new DatabaseSync(sqlite);
 try{
  db.exec(`
   CREATE TABLE fn_findings ("check" TEXT, node TEXT, detail TEXT, status TEXT, reason TEXT, file TEXT, line INTEGER);
   CREATE TABLE fn_rates (function TEXT PRIMARY KEY, file TEXT, line INTEGER, certain INTEGER, possible INTEGER, executed INTEGER, covers INTEGER) WITHOUT ROWID;
   CREATE TABLE fn_outside (topic TEXT PRIMARY KEY, reason TEXT) WITHOUT ROWID;
   -- The functions each test reaches by calls only (certain), and by calls and may_reach (possible), followed in SQL.
   CREATE VIEW fn_reach_certain AS WITH RECURSIVE r(test, node) AS (
     SELECT id, id FROM nodes WHERE kind IN ('test', 'scenario')
     UNION SELECT r.test, e."to" FROM r JOIN edges e ON e."from" = r.node AND e.kind IN ('calls', 'has_step', 'defined_by'))
    SELECT r.test, r.node AS function FROM r JOIN nodes n ON n.id = r.node WHERE n.kind = 'function';
   CREATE VIEW fn_reach_possible AS WITH RECURSIVE r(test, node) AS (
     SELECT id, id FROM nodes WHERE kind IN ('test', 'scenario')
     UNION SELECT r.test, e."to" FROM r JOIN edges e ON e."from" = r.node AND e.kind IN ('calls', 'may_reach', 'has_step', 'defined_by'))
    SELECT r.test, r.node AS function FROM r JOIN nodes n ON n.id = r.node WHERE n.kind = 'function';`);
  const add=db.prepare('INSERT INTO fn_findings VALUES (?, ?, ?, ?, ?, ?, ?)');
  for(const f of result.findings)add.run(f.check,f.node,f.detail,f.status,f.reason,f.file,f.line);
  const rate=db.prepare('INSERT INTO fn_rates VALUES (?, ?, ?, ?, ?, ?, ?)');
  for(const r of coverageRates(result.graph).functions)rate.run(r.id,r.file,r.line,+r.certain,+r.possible,+r.executed,+r.covers);
  const out=db.prepare('INSERT INTO fn_outside VALUES (?, ?)');
  for(const [topic,reason] of OUTSIDE)out.run(topic,reason);
 }finally{db.close();}
 fs.writeFileSync(path.join(dir,'fn-test-graph.json'),graphText(merged,inspected));
 return {dir,sqlite,inspected};
}

const pct=(n,d)=>d?`${(100*n/d).toFixed(1)}%`:'—';
export function report(result,{rates=coverageRates(result.graph),written=null,extra=[]}={}){
 const {graph,findings}=result,lines=[];
 const kinds=Object.entries(Object.groupBy(graph.nodes,n=>n.kind)).map(([k,v])=>`${k} ${v.length}`).join('、');
 const edgeKinds=Object.entries(Object.groupBy(graph.edges,e=>e.kind)).map(([k,v])=>`${k} ${v.length}`).join('、');
 lines.push(`関数の試験グラフ（役割: ${graph.rolesFrom}）`,`点: ${kinds}`,`線: ${edgeKinds}`,`読めない所: ${graph.unread.length} 件（${Object.entries(Object.groupBy(graph.unread,u=>u.cause)).map(([k,v])=>`${k} ${v.length}`).join('、')}）`);
 const o=rates.overall,t=rates.total;
 lines.push('',`## ソースの関数の率（分母: 役割 source の関数 ${t}。分子: 試験から線が 1 本以上ある関数）`);
 lines.push(`- 読んで分かる線（呼ぶ式でつながる。calls だけ。通るとは限らない）: ${o.static_certain}（${pct(o.static_certain,t)}）`);
 lines.push(`- 読んで分かる線（かもしれないを含む）: ${o.static_possible}（${pct(o.static_possible,t)}）`);
 lines.push(rates.measured?`- 動かして分かる線（実測）: ${o.executed}（${pct(o.executed,t)}）`:'- 動かして分かる線（実測）: 未測定（--measurement が無い。測っていないことを「通らない」と読まない）');
 if(rates.measured)lines.push(`- 読むか動かして分かる線: ${o.static_or_executed}（${pct(o.static_or_executed,t)}）`);
 lines.push(`- 結果を assert に渡す試験がある（covers）: ${o.covers}（${pct(o.covers,t)}）`);
 lines.push('「通った」（線・実測）と「確かめた」（covers）は別に数える。実測は実行されたことだけで、正しさを確かめたことではない。');
 const by=s=>findings.filter(f=>f.status===s);
 lines.push('',`## 検査: problem ${by('problem').length}、known ${by('known').length}、unsure ${by('unsure').length}`);
 for(const f of [...by('problem'),...by('known'),...by('unsure')])lines.push(`- ${f.status==='problem'?'✖ ':''}[${f.status}] ${f.check} ${f.node}: ${f.detail}${f.reason?`。理由: ${f.reason}`:''}`);
 lines.push(...extra);
 lines.push('','## このグラフで見えない物（候補が 0 件でも「漏れなし」と読まない）',...OUTSIDE.map(([k,v])=>`- ${k}: ${v}`));
 if(written)lines.push('',`結果: ${written.sqlite}、${path.join(written.dir,'fn-test-graph.json')}`);
 return lines.join('\n')+'\n';
}

function parseArgs(argv){
 const options={root:DEFAULT_ROOT,measurement:null,out:null,testsOf:[],reachedBy:[],uncovered:false,seams:false,json:false};
 for(let i=0;i<argv.length;i++){
  const a=argv[i],value=()=>{if(i+1>=argv.length)fail(`${a} に値が要る`);return argv[++i];};
  if(a==='--root')options.root=path.resolve(value());
  else if(a==='--measurement')options.measurement=path.resolve(value());
  else if(a==='--out')options.out=path.resolve(value());
  else if(a==='--tests-of')options.testsOf.push(value());
  else if(a==='--reached-by')options.reachedBy.push(value());
  else if(a==='--uncovered')options.uncovered=true;
  else if(a==='--seams')options.seams=true;
  else if(a==='--json')options.json=true;
  else fail(`知らない引数: ${a}`);
 }
 return options;
}
export async function main(argv){
 const [command,...rest]=argv;
 if(command==='extract'){
  const root=path.resolve(rest[0]??DEFAULT_ROOT);
  const {graph}=build(root);
  process.stdout.write(JSON.stringify(ordered(extractorOutput(graph))));
  return 0;
 }
 if(command!=='build')fail('使い方: build | extract（measure・compare は scripts/fn-test-graph-measure.mjs）');
 const options=parseArgs(rest);
 const started=performance.now();
 const result=build(options.root,{measurement:options.measurement});
 const seconds=(performance.now()-started)/1000;
 const written=write(options.root,result,options.out);
 const rates=coverageRates(result.graph),extra=[`作る時間: ${seconds.toFixed(2)} 秒`];
 for(const id of options.testsOf){const r=testsOf(result.graph,id);extra.push('',`## ${id} を確かめている試験`,`- 呼ぶ式でつながる: ${r.certain.join('、')||'なし'}`,`- かもしれない: ${r.possible.length} 件${r.possible.length?`（${r.possible.slice(0,20).join('、')}${r.possible.length>20?' ほか':''}）`:''}`,`- 実測で通った試験: ${rates.measured?r.executed.join('、')||'なし':'未測定'}`,`- 結果を assert に渡す試験: ${r.covers.join('、')||'なし'}`);}
 for(const id of options.reachedBy){const r=reachedBy(result.graph,id);extra.push('',`## ${id} が通るソースの関数${r.complete?'':'（読めない所があり、これで全部とは言えない）'}`,`- 呼ぶ式でつながる: ${r.certain.length} 件 ${r.certain.slice(0,30).join('、')}`,`- かもしれない: ${r.possible.length} 件`,`- 実測: ${rates.measured?`${r.executed.length} 件${r.executedByFile.length?`（この試験の run。試験の file の run が通った物は別に ${r.executedByFile.length} 件で、この試験とは限らない）`:''}`:'未測定'}`,`- 結果を assert に渡す: ${r.covers.join('、')||'なし'}`,...r.unread.slice(0,10).map(u=>`- 読めない所: ${u}`));}
 if(options.uncovered){const none=rates.functions.filter(f=>!f.possible&&!f.executed);extra.push('',`## どの試験にも確かめられていない関数（線も実測も無い。${none.length} 件）`,...none.map(f=>`- ${f.id}（${f.file}:${f.line}）`));}
 if(options.seams){
  const rows=seams(result.graph),entered=unenteredFunctions(result.graph,result.record);
  extra.push('',`## つなぎ目を通る試験が無い候補（警告。${rows.length} 件。入口・許可・削除に関わる線が先）`,...rows.slice(0,200).map(r=>`- [${r.status}] ${r.from} → ${r.to}（${r.file}:${r.line}）`));
  extra.push('',entered===null?'## 入口から呼ばれていない候補: 未測定':`## 入口（bin）から起動した process で実測されなかった関数（警告。${entered.length} 件）`,...(entered??[]).slice(0,200).map(id=>`- ${id}`));
 }
 if(options.json)process.stdout.write(JSON.stringify({rates:{total:rates.total,overall:rates.overall,files:rates.files},findings:result.findings,seconds,sqlite:written.sqlite},null,1)+'\n');
 else process.stdout.write(report(result,{rates,written,extra}));
 const graphProblems=written.inspected.findings.filter(f=>f.status==='problem');
 if(graphProblems.length)process.stdout.write(`✖ コードグラフの検査の problem ${graphProblems.length} 件（点と線の種類が ontology に合わない等）:\n${graphProblems.slice(0,20).map(f=>`- ${f.check} ${f.node}: ${f.detail}`).join('\n')}\n`);
 return result.findings.some(f=>f.status==='problem')||graphProblems.length?2:0;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(fs.realpathSync(process.argv[1])).href){
 main(process.argv.slice(2)).then(code=>{process.exitCode=code;},error=>{
  process.stderr.write(`${error instanceof BuildError?error.message:error.stack}\n`);process.exitCode=1;
 });
}
