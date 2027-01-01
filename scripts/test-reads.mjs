#!/usr/bin/env node
/**
 * #2839: the record of the files each test file read (scripts/test-reads-hook.mjs), and its use by the selection of
 * the tests a change reaches (scripts/affected-tests.mjs). Development only (scripts/ is not distributed).
 *
 * The record holds, per test file (and per feature of the BDD suite), only "what it read → the Git id of it when it
 * was read": a file by its blob id, a tree it read whole (a copy, a recursive listing) by its tree id, a directory it
 * listed by the names in it, a path it only looked at by what is there. Nothing of the coverage is kept.
 *
 * A test's measurement is used only while everything it read is the same at the base as when it was measured, which
 * is compared with the ids of one `git ls-tree -r -t` of the base (no file is read again, no hash computed). A test
 * with any difference, or that could not be measured whole, is unmeasured: the selection chooses it as it would with
 * no record. To add a dependency, code the test ran (something it read) has to change, so a test whose reads are all
 * the same reads the same now.
 *
 * Where the record comes from: CI runs every test with the preload (scripts/test-shard.mjs --record-reads) and uploads
 * one record per shard (affected-tests-reads-main-<shard> for a commit that goes into main). Before a commit, the selection takes the record of the nearest
 * first-parent ancestor of the base that has one, at most ANCESTOR_LIMIT commits back, through gh (cached in the Git
 * directory); with no gh, no network or no record, there is no record.
 *
 * Usage:
 *   node scripts/test-reads.mjs collect --dir <dir> --out <record> [--root <repo>] [--shard <k/n>]
 *   node scripts/test-reads.mjs fetch [--root <repo>] [--base <commit>]      (prints the record's path, or nothing)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {DIR_ENV,ROOT_ENV,KEY_ENV,HOOK_NAME} from './test-reads-hook.mjs';

export const READS_SCHEMA='affected-tests-reads/v1';
/** The records CI made for commits that went into main (merge_group); a PR's own are named apart and never looked for. */
export const ARTIFACT_PREFIX='affected-tests-reads-main-';
/** The records kept in the cache: the newest few, so it never grows with the history. */
export const CACHE_LIMIT=5;
/** How far back the ancestor with a record is looked for: one record, never a walk through the history. */
export const ANCESTOR_LIMIT=50;
export const HOOK=fileURLToPath(new URL(`./${HOOK_NAME}`,import.meta.url));
const KINDS=['read','list','stat'];
const compare=(a,b)=>a<b?-1:a>b?1:0;

const git=(root,args,options={})=>spawnSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:256*1024*1024,...options});

/** The environment that turns the preload on for a run of the tests of `root`, writing into `dir`. */
export function recordEnv(env,root,dir){
 const out={...env,[DIR_ENV]:dir,[ROOT_ENV]:root};
 delete out[KEY_ENV];
 out.NODE_OPTIONS=`${env.NODE_OPTIONS?`${env.NODE_OPTIONS} `:''}--import=${pathToFileURL(HOOK).href}`;
 return out;
}

/**
 * The tree of a commit from one `git ls-tree -r -t -z`: path → {type, id}, and the root's id. `children` gives the
 * names directly in a directory ('' for the root), built once.
 */
export function treeAt(root,commit){
 const p=git(root,['ls-tree','-r','-t','-z','--full-tree',commit]);
 if(p.status!==0)throw new Error(`git ls-tree ${commit} に失敗した（${(p.stderr||'').trim()}）`);
 const entries=new Map(),children=new Map([['',[]]]);
 for(const item of p.stdout.split('\0')){
  if(!item)continue;
  const tab=item.indexOf('\t'),[,type,id]=item.slice(0,tab).split(' '),file=item.slice(tab+1);
  entries.set(file,{type,id});
  const at=file.lastIndexOf('/'),parent=at<0?'':file.slice(0,at);
  if(!children.has(parent))children.set(parent,[]);
  children.get(parent).push(file.slice(at+1));
 }
 const r=git(root,['rev-parse',`${commit}^{tree}`]);
 if(r.status!==0)throw new Error(`git rev-parse ${commit}^{tree} に失敗した`);
 return {commit,entries,children,rootId:r.stdout.trim()};
}
/** What a read of `rel` saw in a tree, by its kind: the id the record keeps and the selection compares. */
export function idIn(tree,kind,rel){
 const entry=rel===''?{type:'tree',id:tree.rootId}:tree.entries.get(rel);
 if(!entry)return null;
 if(entry.type!=='tree')return entry.id;
 if(kind==='read')return entry.id;
 if(kind==='list')return `list:${crypto.createHash('sha1').update([...(tree.children.get(rel)??[])].sort(compare).join('\n')).digest('hex')}`;
 return 'tree';
}

/** The lines the preload wrote, per key: {key: {reads: Map(`${kind}:${rel}` → kind), unmeasured: [...]}}. */
export function readLines(dir){
 const out=new Map(),children=[];
 const names=fs.readdirSync(dir).filter(n=>/^reads-.*\.ndjson$/.test(n)).sort();
 const recorded=new Set(names.map(n=>/^reads-(\d+)-/.exec(n)?.[1]).filter(Boolean));
 for(const name of names){
  const lines=fs.readFileSync(path.join(dir,name),'utf8').split('\n').filter(Boolean);
  let key=null;
  for(const line of lines){
   let value;try{value=JSON.parse(line);}catch{continue;}
   if(!Array.isArray(value)){key=value?.key??null;if(key&&!out.has(key))out.set(key,{reads:new Map(),unmeasured:new Set()});continue;}
   if(!key)continue;
   const test=out.get(key),[kind,rel]=value;
   if(kind==='x'){test.unmeasured.add(rel);continue;}
   if(kind==='c'){children.push([key,rel]);continue;}
   if(!KINDS.includes(kind))continue;
   // Installed dependencies are what package-lock.json pins; the Git directory is read by nothing the record can see.
   if(rel==='node_modules'||rel.startsWith('node_modules/')){test.reads.set('read:package-lock.json','read');continue;}
   if(rel==='.git'||rel.startsWith('.git/')){test.unmeasured.add(`repo の Git の directory を読んだ（${rel}）`);continue;}
   const strongest=[kind,test.reads.get(`read:${rel}`),test.reads.get(`list:${rel}`)];
   if(strongest.includes('read')){test.reads.delete(`list:${rel}`);test.reads.delete(`stat:${rel}`);test.reads.set(`read:${rel}`,'read');}
   else if(strongest.includes('list')){test.reads.delete(`stat:${rel}`);test.reads.set(`list:${rel}`,'list');}
   else if(!test.reads.has(`read:${rel}`)&&!test.reads.has(`list:${rel}`))test.reads.set(`stat:${rel}`,'stat');
  }
 }
 // A node child started with the preload that left no record of its own read unseen (the preload could not start).
 for(const [key,pid] of children)if(!recorded.has(pid))out.get(key).unmeasured.add(`起動した node（pid ${pid}）が記録を残さなかった`);
 return out;
}

/** The record of one run: every key with what it read and the ids at `commit` (HEAD, a clean checkout in CI). */
export function collect(root,dir,{commit=null,shard=null}={}){
 commit??=git(root,['rev-parse','HEAD']).stdout.trim();
 const tree=treeAt(root,commit);
 const tests={};
 for(const [key,t] of [...readLines(dir)].sort(([a],[b])=>compare(a,b))){
  const reads={};
  for(const entry of [...t.reads.keys()].sort(compare)){const at=entry.indexOf(':');reads[entry]=idIn(tree,entry.slice(0,at),entry.slice(at+1));}
  tests[key]={reads,...(t.unmeasured.size?{unmeasured:[...t.unmeasured].sort(compare)}:{})};
 }
 return {schema:READS_SCHEMA,commit,shard,node:process.version,platform:`${process.platform}-${process.arch}`,made:new Date().toISOString(),tests};
}
/** Records of the shards of one run as one. */
export function mergeRecords(records){
 if(!records.length)return null;
 const commits=new Set(records.map(r=>r.commit));
 if(commits.size!==1)throw new Error(`shard の記録の commit が揃わない（${[...commits].join('、')}）`);
 const tests={};
 for(const r of records)for(const [key,t] of Object.entries(r.tests)){
  if(!tests[key]){tests[key]=t;continue;}
  tests[key]={reads:{...tests[key].reads,...t.reads},unmeasured:[...new Set([...(tests[key].unmeasured??[]),...(t.unmeasured??[])])].sort(compare)};
 }
 return {...records[0],shard:records.map(r=>r.shard).filter(Boolean).sort(compare).join(',')||null,tests};
}
export function readRecord(file){
 let record;
 try{record=JSON.parse(fs.readFileSync(file,'utf8'));}catch(error){throw new Error(`読んだ file の記録を読めない: ${file}（${error.code??error.message}）`,{cause:error});}
 if(record?.schema!==READS_SCHEMA||typeof record.tests!=='object'||!record.tests||typeof record.commit!=='string')throw new Error(`読んだ file の記録の schema が ${READS_SCHEMA} でない: ${file}`);
 return record;
}

/**
 * Which keys of the record still describe the base: every read the same id in the base's tree, and measured whole.
 * Returns {valid: Map(key → reads), stale: Map(key → the first difference)}.
 */
export function usable(record,tree){
 const valid=new Map(),stale=new Map();
 for(const [key,t] of Object.entries(record.tests)){
  if(t.unmeasured?.length){stale.set(key,`測り切れなかった（${t.unmeasured[0]}）`);continue;}
  let differs=null;
  for(const [entry,id] of Object.entries(t.reads)){
   const at=entry.indexOf(':'),now=idIn(tree,entry.slice(0,at),entry.slice(at+1));
   if(now!==id){differs=`${entry.slice(at+1)} が測った時と違う`;break;}
  }
  if(differs)stale.set(key,differs);else valid.set(key,t.reads);
 }
 return {valid,stale};
}
/** The changed files (against the base) a test's reads include: the ones that may change what it does. */
export function readChanged(reads,changed,baseTree,root=null){
 const hits=[];
 for(const file of changed){
  for(const [entry,id] of Object.entries(reads)){
   const at=entry.indexOf(':'),kind=entry.slice(0,at),rel=entry.slice(at+1);
   const under=rel===''||file.startsWith(`${rel}/`);
   const rest=under?file.slice(rel===''?0:rel.length+1):'',first=rest.split('/')[0];
   // A listed directory's names change with a file directly in it, with one under a name it did not have (a new
   // subdirectory), and with one under a name that is gone now (the last file of a subdirectory removed). Without the
   // work tree (root) a name under the directory always counts.
   const sub=rel===''?first:`${rel}/${first}`;
   const listed=under&&(!rest.includes('/')||!baseTree.entries.has(sub)||!root||!fs.existsSync(path.join(root,sub)));
   if(file===rel||(kind==='read'&&under)||(kind==='list'&&listed)||(kind==='stat'&&under&&id===null&&!baseTree.entries.has(rel))){hits.push(file);break;}
  }
 }
 return hits;
}

/** The cache of fetched records, in the Git directory shared by the worktrees (never tracked, never committed). */
// Without the Git directory there is no cache and no record: a shared place (the temp directory) could hold a record
// someone else wrote.
export function cacheDir(root){
 const p=git(root,['rev-parse','--path-format=absolute','--git-common-dir']);
 return p.status===0&&p.stdout.trim()?path.join(p.stdout.trim(),'asc-affected-tests'):null;
}
/**
 * The record of the nearest first-parent ancestor of `base` (itself included, at most ANCESTOR_LIMIT back) that CI
 * made, or null, with what was tried. One gh call lists the records; the one of the nearest ancestor is downloaded
 * once and kept in the cache.
 */
export function fetchRecord(root,base,{env=process.env,timeoutMs=60000}={}){
 const notes=[];
 const list=git(root,['rev-list','--first-parent','-n',String(ANCESTOR_LIMIT),base]);
 if(list.status!==0)return {file:null,notes:[`base の祖先を読めない（${(list.stderr||'').trim()}）`]};
 const ancestors=list.stdout.split('\n').filter(Boolean);
 const cache=cacheDir(root);
 if(!cache)return {file:null,notes:['Git の共通 directory が分からないので、記録を置く所が無い（記録なしで選ぶ）']};
 const cached=ancestors.findIndex(sha=>fs.existsSync(path.join(cache,`${sha}.json`)));
 if(cached===0)return {file:path.join(cache,`${ancestors[0]}.json`),commit:ancestors[0],distance:0,notes};
 const gh=(args)=>spawnSync('gh',args,{cwd:root,env,encoding:'utf8',timeout:timeoutMs,maxBuffer:64*1024*1024});
 const listed=gh(['api',`repos/{owner}/{repo}/actions/artifacts?name=${ARTIFACT_PREFIX}1&per_page=100`]);
 const fromCache=()=>cached>0?{file:path.join(cache,`${ancestors[cached]}.json`),commit:ancestors[cached],distance:cached,notes}:{file:null,notes};
 if(listed.error||listed.status!==0){notes.push(`gh で記録を探せない（${listed.error?.code??(listed.stderr||'').trim().slice(0,200)}）`);return fromCache();}
 let runs;
 try{runs=new Map(JSON.parse(listed.stdout).artifacts.filter(a=>!a.expired).map(a=>[a.workflow_run?.head_sha,a.workflow_run?.id]));}catch{notes.push('gh の返した記録の一覧を読めない');return fromCache();}
 const found=ancestors.findIndex((sha,i)=>(cached<0||i<cached)&&runs.has(sha));
 if(found<0){if(cached<0)notes.push(`base から ${ANCESTOR_LIMIT} commit の祖先に、CI の記録が無い`);return fromCache();}
 const sha=ancestors[found],tmp=fs.mkdtempSync(path.join(os.tmpdir(),'asc-affected-reads-'));
 try{
  const got=gh(['run','download',String(runs.get(sha)),'--pattern',`${ARTIFACT_PREFIX}*`,'--dir',tmp]);
  if(got.error||got.status!==0){notes.push(`gh で記録を取れない（${got.error?.code??(got.stderr||'').trim().slice(0,200)}）`);return fromCache();}
  const files=[];
  const walk=d=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())walk(p);else if(e.name.endsWith('.json'))files.push(p);}};
  walk(tmp);
  const merged=mergeRecords(files.sort(compare).map(readRecord));
  if(!merged||merged.commit!==sha){notes.push(`取った記録の commit が ${sha} でない`);return fromCache();}
  fs.mkdirSync(cache,{recursive:true});
  const file=path.join(cache,`${sha}.json`);
  fs.writeFileSync(`${file}.tmp`,JSON.stringify(merged));fs.renameSync(`${file}.tmp`,file);
  // The newest CACHE_LIMIT records stay; older ones are removed.
  const kept=fs.readdirSync(cache).filter(n=>/^[0-9a-f]{40}\.json$/.test(n)).map(n=>({n,t:fs.statSync(path.join(cache,n)).mtimeMs})).sort((a,b)=>b.t-a.t);
  for(const old of kept.slice(CACHE_LIMIT))fs.rmSync(path.join(cache,old.n),{force:true});
  return {file,commit:sha,distance:found,notes};
 }catch(error){notes.push(`取った記録を読めない（${error.message}）`);return fromCache();}
 finally{fs.rmSync(tmp,{recursive:true,force:true});}
}

function main(argv){
 const [command,...rest]=argv;
 const o={root:path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),dir:null,out:null,shard:null,base:'HEAD'};
 for(let i=0;i<rest.length;i++){
  const a=rest[i],v=()=>{if(i+1>=rest.length)throw new Error(`${a} に値が要る`);return rest[++i];};
  if(a==='--root')o.root=path.resolve(v());else if(a==='--dir')o.dir=path.resolve(v());else if(a==='--out')o.out=path.resolve(v());
  else if(a==='--shard')o.shard=v();else if(a==='--base')o.base=v();else throw new Error(`知らない引数: ${a}`);
 }
 if(command==='collect'){
  if(!o.dir||!o.out)throw new Error('collect には --dir と --out が要る');
  const record=collect(o.root,o.dir,{shard:o.shard});
  fs.writeFileSync(o.out,JSON.stringify(record));
  const keys=Object.values(record.tests);
  console.log(`test-reads: ${keys.length} 件の試験（測り切れなかった ${keys.filter(t=>t.unmeasured).length} 件）、${fs.statSync(o.out).size} byte、commit ${record.commit}`);
  return keys.length?0:1;
 }
 if(command==='fetch'){
  const base=git(o.root,['rev-parse',o.base]).stdout.trim();
  const r=fetchRecord(o.root,base);
  for(const n of r.notes)console.error(`test-reads: ${n}`);
  if(r.file)console.log(r.file);
  return r.file?0:1;
 }
 throw new Error('使い方: test-reads.mjs collect --dir <dir> --out <record> | fetch');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(fs.realpathSync(process.argv[1])).href){
 try{process.exitCode=main(process.argv.slice(2));}catch(error){console.error(`test-reads: ${error.message}`);process.exitCode=2;}
}
