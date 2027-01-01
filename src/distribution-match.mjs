/**
 * Which part of a change is exactly what project-assets writes for an official ASC release (#2843).
 *
 * An update of the distributed ASC assets in a project (project-assets --apply of a newer release) can be too large for
 * one independent review (the 16 parts of review-run), though the assets are the release's and were checked on ASC's
 * side. This module tells that part apart by machine, and nothing else: the rest of the change is reviewed as before.
 *
 * The evidence is the official release, never the change's own record: the release's tarball is fetched with its
 * SHA256SUMS and checked, and project-assets of the running CLI replays the update on the merge base's files with the
 * assets of that tarball. A path is matched only when the HEAD has exactly the replay's entry (Git mode and blob). The
 * change's runtime.json only names which release to fetch; a false name gives a replay that does not match.
 *
 * Kinds (fail closed: anything not shown to match is reviewed):
 * - none: nothing is excluded (no version change, a downgrade or the same version, an unknown version, a release that
 *   cannot be fetched or checked, a running CLI of another version, a replay that stops, or a distributed change that
 *   the HEAD lacks: a missing change has no diff for a Reviewer, so it cancels the exclusion as a whole).
 * - distribution-only: every changed path is matched; no independent review is needed (the required checks still are).
 * - mixed: the matched paths are excluded, the residual paths are reviewed.
 *
 * risk-check, review-run (through host-session) and merge-check use this one judgement; the merge hook takes the pass
 * merge-check records, so it shares it too.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {ISOLATED_GIT_ARGS,isolatedGitEnv,gitPathOutput} from './source-limits.mjs';
import {projectAssets} from './project-assets.mjs';
import {GITHUB_HOST} from './question-decisions.mjs';

export const DISTRIBUTION_MATCH_SCHEMA='asc-distribution-match/v1';
export const OFFICIAL_RELEASE_REPO='techbeansjp-free/AGENTS.md';
export const RUNTIME_FILE='.agent-skill-chain/runtime.json';
export const DISTRIBUTION_RECORD='.agent-skill-chain/distribution.json';
/** The paths project-assets reads and writes in a project: the shared copy, the Host entries and settings, CLAUDE.md. */
export const DISTRIBUTION_ROOTS=Object.freeze(['.agent-skill-chain','.agents','.claude','.codex','CLAUDE.md']);
const MAX_RESIDUAL_SHOWN=20;

const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
/** The hash of a path set as review-evidence records one (sorted names joined by NUL). */
export const pathSetSha256=paths=>sha256([...paths].sort().join('\0'));
/** The Git blob id of some bytes (sha1 object format), so the replay compares with the HEAD tree without writing objects. */
const blobId=bytes=>createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

/** Compare two release versions (MAJOR.MINOR.PATCH only): <0, 0 or >0; null when either is not such a version. */
export function compareVersions(a,b){
 const parse=v=>{const m=/^(\d{1,9})\.(\d{1,9})\.(\d{1,9})$/.exec(String(v??''));return m?m.slice(1).map(Number):null;};
 const x=parse(a),y=parse(b);if(!x||!y)return null;
 for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]-y[i];
 return 0;
}
/** The version of the running ASC package (the CLI that replays the update). */
export function runningVersion(){
 try{return JSON.parse(fs.readFileSync(new URL('../package.json',import.meta.url),'utf8')).version??null;}catch{return null;}
}

function gitRun(cwd,args,{input,encoding='utf8'}={}){
 const p=spawnSync('git',[...ISOLATED_GIT_ARGS,...args],{cwd,env:isolatedGitEnv(),input,maxBuffer:512*1024*1024,encoding:encoding==='buffer'?null:encoding,timeout:120000});
 if(p.error||p.status!==0)throw Error(`git ${args[0]} failed: ${String(p.stderr??p.error?.message??'').trim().slice(0,300)}`);
 return p.stdout;
}
/** The blob and mode entries of a commit under the distribution roots: Map path -> {mode, id}. */
function treeEntries(cwd,rev){
 const out=gitRun(cwd,['ls-tree','-r','-z','--full-tree',rev,'--',...DISTRIBUTION_ROOTS]),entries=new Map();
 for(const line of out.split('\0').filter(Boolean)){
  const m=/^(\d{6}) (\w+) ([0-9a-f]{40,64})\t([\s\S]+)$/.exec(line);
  if(!m)throw Error('unreadable tree entry');
  entries.set(m[4],{mode:m[1],type:m[2],id:m[3]});
 }
 return entries;
}
/** Every path the change merge-base..HEAD touches (committed only), without rename detection. The plumbing diff-tree
 * with --ignore-submodules=none: a repository's own configuration (diff.ignoreSubmodules) does not drop a submodule's
 * change from the list, where it would not be compared and the change would match as a whole. */
function changedPaths(cwd,mergeBase,head){
 return gitRun(cwd,['diff-tree','-r','--name-only','--no-renames','--ignore-submodules=none','-z',mergeBase,head]).split('\0').filter(Boolean);
}
function fileAt(cwd,rev,file){
 const p=spawnSync('git',[...ISOLATED_GIT_ARGS,'cat-file','blob',`${rev}:${file}`],{cwd,env:isolatedGitEnv(),maxBuffer:64*1024*1024});
 return p.status===0&&!p.error?p.stdout:null;
}
function versionAt(cwd,rev){
 const bytes=fileAt(cwd,rev,RUNTIME_FILE);if(!bytes)return null;
 try{const r=JSON.parse(bytes.toString('utf8'));return r?.schema==='asc-runtime/v1'&&typeof r.version==='string'?r.version:null;}catch{return null;}
}
function recordAt(cwd,rev){
 const bytes=fileAt(cwd,rev,DISTRIBUTION_RECORD);if(!bytes)return null;
 try{const r=JSON.parse(bytes.toString('utf8'));return r&&typeof r==='object'&&!Array.isArray(r)?r:null;}catch{return null;}
}

/** The release asset names and tag of a version. */
export const releaseNames=version=>({tag:`v${version}`,asset:`agent-skill-chain-${version}.tgz`,sums:'SHA256SUMS'});
/** Fetch the tarball and SHA256SUMS of an official release with gh (read only). Returns {tarball, sums}; with sumsOnly,
 * only {sums}. The release is read from github.com whatever GH_HOST in the environment names (a same-named repository
 * on another host is not the official release): the repository is named with its host and the child gets
 * GH_HOST=github.com, as githubComRunner of src/question-decisions.mjs does for merge-check's reads. */
export function ghReleaseFetch(version,{sumsOnly=false,repo=OFFICIAL_RELEASE_REPO,gh='gh',spawn=spawnSync,env=process.env}={}){
 const {tag,asset,sums}=releaseNames(version),dir=fs.mkdtempSync(path.join(os.tmpdir(),'asc-release-'));
 try{
  const p=spawn(gh,['release','download',tag,'--repo',`${GITHUB_HOST}/${repo}`,...(sumsOnly?[]:['--pattern',asset]),'--pattern',sums,'--dir',dir],{encoding:'utf8',timeout:120000,stdio:['ignore','pipe','pipe'],env:{...env,GH_HOST:GITHUB_HOST}});
  if(p.error||p.status!==0)throw Error(`gh release download ${tag} failed: ${String(p.stderr??p.error?.message??'').trim().slice(0,300)}`);
  return {...(sumsOnly?{}:{tarball:fs.readFileSync(path.join(dir,asset))}),sums:fs.readFileSync(path.join(dir,sums),'utf8')};
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
/**
 * The checked package of an official release: the tarball's sha256 must be the one SHA256SUMS lists for its name (one
 * line, exactly), and the package in it must name that version. Returns {packageRoot, tarballSha256, cleanup}; throws
 * otherwise. SHA256SUMS is fetched every time (a local copy is not the release); a tarball kept in `cacheDir` is used only
 * when it has the sha256 the fetched SHA256SUMS lists, else the tarball is fetched too.
 */
export function checkedRelease(version,{fetch=ghReleaseFetch,cacheDir=null}={}){
 const {asset}=releaseNames(version);
 let got=null;
 const cached=cacheDir&&path.join(cacheDir,version),cachedFile=cached&&path.join(cached,asset);
 if(cachedFile&&fs.existsSync(cachedFile)){
  const {sums}=fetch(version,{sumsOnly:true});
  got={tarball:fs.readFileSync(cachedFile),sums,cached:true};
  if(sumProblem(got,asset))got=null;
 }
 if(!got)got=fetch(version);
 const problem=sumProblem(got,asset);if(problem)throw Error(problem);
 const tarballSha256=sha256(got.tarball);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'asc-release-pkg-')),cleanup=()=>fs.rmSync(dir,{recursive:true,force:true});
 try{
  fs.writeFileSync(path.join(dir,asset),got.tarball,{mode:0o600});
  const x=spawnSync('tar',['-xzf',asset,'--no-same-owner','--no-same-permissions'],{cwd:dir,encoding:'utf8',timeout:120000});
  if(x.error||x.status!==0)throw Error(`the release tarball cannot be extracted: ${String(x.stderr??x.error?.message??'').trim().slice(0,200)}`);
  const packageRoot=path.join(dir,'package');
  let pkg;try{pkg=JSON.parse(fs.readFileSync(path.join(packageRoot,'package.json'),'utf8'));}catch{throw Error('the release tarball has no readable package/package.json');}
  if(pkg?.name!=='agent-skill-chain'||pkg.version!==version)throw Error(`the release tarball is ${pkg?.name}@${pkg?.version}, not agent-skill-chain@${version}`);
  if(cached&&!got.cached){try{fs.mkdirSync(cached,{recursive:true,mode:0o700});fs.writeFileSync(cachedFile,got.tarball,{mode:0o600});}catch{/* not cached: fetched again next time */}}
  return {packageRoot,tarballSha256,cleanup};
 }catch(error){cleanup();throw error;}
}
function sumProblem(got,asset){
 if(!got||!Buffer.isBuffer(got.tarball)||typeof got.sums!=='string')return 'the release tarball or its SHA256SUMS could not be read';
 const lines=got.sums.split(/\r?\n/).filter(line=>line.trim());
 const listed=lines.map(line=>/^([0-9a-f]{64}) [ *](.+)$/.exec(line)).filter(m=>m&&m[2]===asset);
 if(listed.length!==1)return `SHA256SUMS does not list ${asset} exactly once`;
 if(listed[0][1]!==sha256(got.tarball))return `the sha256 of ${asset} is not the one SHA256SUMS lists (checksum mismatch)`;
 return null;
}

/** The project-assets options that reproduce what the HEAD's record says was chosen in this update (hosts, declines, opt-ins). */
const DECLINE_OPTION={editHook:'noEditHook',codexEditHook:'noEditHook',specHook:'noSpecHook',codexSpecHook:'noSpecHook',resumeHook:'noResumeHook',codexResumeHook:'noResumeHook',secretHook:'noSecretHook',codexSecretHook:'noSecretHook',notifyHook:'noNotifyHook',delegationStopHook:'noDelegationStopHook',codexStopHook:'noDelegationStopHook',promptHook:'noPromptHook',codexPromptHook:'noPromptHook',execShimHook:'noExecShimHook'};
const OPT_IN_OPTION={notifyHook:'notifyHook',execShimHook:'execShimHook'};
export function replayOptions(baseRecord,headRecord){
 const options={},hosts=r=>Array.isArray(r?.registeredHosts)?r.registeredHosts:[];
 if(hosts(headRecord).includes('.agents')&&!hosts(baseRecord).includes('.agents'))options.registerSkill=true;
 if(hosts(headRecord).includes('.claude')&&!hosts(baseRecord).includes('.claude'))options.registerClaudeSkill=true;
 for(const [key,option] of Object.entries(DECLINE_OPTION)){
  const h=headRecord?.[key],b=baseRecord?.[key];
  if(h?.state==='declined'&&b?.state!=='declined')options[option]=true;
  if(h?.upgradeDeclined===true&&b?.upgradeDeclined!==true)options[option]=true;
  if(h?.continueDeclined===true&&b?.continueDeclined!==true)options[option]=true;
 }
 for(const [key,option] of Object.entries(OPT_IN_OPTION))if(headRecord?.[key]?.state==='adopted'&&baseRecord?.[key]?.state!=='adopted')options[option]=true;
 if(headRecord?.readTrigger?.declined===true&&baseRecord?.readTrigger?.declined!==true)options.noReadTrigger=true;
 return options;
}

/** Write the merge base's files under the roots into `dir`; a symlink or a submodule there stops the replay. */
function materialize(cwd,entries,dir){
 const blobs=[...entries].filter(([,e])=>e.type==='blob');
 for(const [file,e] of entries){
  if(e.type!=='blob'||!['100644','100755'].includes(e.mode))throw Error(`${file} at the merge base is not a regular file (mode ${e.mode})`);
 }
 if(!blobs.length)return;
 const out=gitRun(cwd,['cat-file','--batch'],{input:blobs.map(([,e])=>e.id).join('\n')+'\n',encoding:'buffer'});
 let at=0;
 for(const [file,e] of blobs){
  const nl=out.indexOf(10,at),header=out.subarray(at,nl).toString('utf8'),m=/^([0-9a-f]{40,64}) blob (\d+)$/.exec(header);
  if(!m||m[1]!==e.id)throw Error(`cannot read ${file} at the merge base`);
  const size=Number(m[2]),bytes=out.subarray(nl+1,nl+1+size);at=nl+1+size+1;
  const target=path.join(dir,...file.split('/'));
  fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.writeFileSync(target,bytes,{mode:e.mode==='100755'?0o755:0o644});
  fs.chmodSync(target,e.mode==='100755'?0o755:0o644);
 }
}
/** The entries of the replayed files under the roots, as Git would record them. */
function walkEntries(dir){
 const entries=new Map();
 const walk=(abs,rel)=>{
  let st;try{st=fs.lstatSync(abs);}catch{return;}
  if(st.isSymbolicLink()){const target=Buffer.from(fs.readlinkSync(abs));entries.set(rel,{mode:'120000',type:'blob',id:blobId(target)});return;}
  if(st.isDirectory()){for(const name of fs.readdirSync(abs).sort())walk(path.join(abs,name),rel?`${rel}/${name}`:name);return;}
  if(st.isFile())entries.set(rel,{mode:st.mode&0o111?'100755':'100644',type:'blob',id:blobId(fs.readFileSync(abs))});
 };
 for(const root of DISTRIBUTION_ROOTS)walk(path.join(dir,root),root);
 return entries;
}
const sameEntry=(a,b)=>a===b||Boolean(a&&b&&a.mode===b.mode&&a.id===b.id);

/**
 * The judgement for the committed change mergeBase..head of the repository at `cwd` (its Git must have both commits).
 * Returns {schema, kind, reason, from, to, release, mergeBase, head, excluded, residual, excludedSha256}. Never throws:
 * a failure is kind none with its reason.
 */
const judged=new Map();
export function distributionMatch(options={}){
 // One judgement per change in a process with the official release (merge-check reads every part of a split review).
 const {cwd,mergeBase,head,fetch=ghReleaseFetch,version=runningVersion(),apply=projectAssets}=options;
 if(fetch!==ghReleaseFetch||apply!==projectAssets)return judge(options);
 let key;try{key=JSON.stringify([fs.realpathSync(cwd),mergeBase,head,version]);}catch{return judge(options);}
 if(!judged.has(key))judged.set(key,judge(options));
 return structuredClone(judged.get(key));
}
function judge({cwd,mergeBase,head,fetch=ghReleaseFetch,cacheDir=null,version=runningVersion(),apply=projectAssets}={}){
 const result={schema:DISTRIBUTION_MATCH_SCHEMA,kind:'none',reason:null,from:null,to:null,release:null,mergeBase:mergeBase??null,head:head??null,excluded:[],residual:[],excludedSha256:null};
 const none=reason=>Object.assign(result,{kind:'none',reason,excluded:[],excludedSha256:null});
 let work=null,release=null;
 try{
  if(!/^[0-9a-f]{40,64}$/.test(mergeBase??'')||!/^[0-9a-f]{40,64}$/.test(head??''))return none('the merge base or the HEAD is not a full commit SHA');
  const from=versionAt(cwd,mergeBase),to=versionAt(cwd,head);
  Object.assign(result,{from,to});
  if(!to||!from)return none(`the ASC version cannot be identified (${RUNTIME_FILE} at the ${to?'merge base':'HEAD'} is missing or unreadable)`);
  const order=compareVersions(to,from);
  if(order===null)return none(`the ASC version cannot be identified (${from} -> ${to} is not MAJOR.MINOR.PATCH)`);
  if(order===0)return none(`the ASC version does not change (${to})`);
  if(order<0)return none(`a downgrade (${from} -> ${to}) is not treated as a distribution update`);
  if(version!==to)return none(`the running ASC CLI is ${version??'of an unknown version'}, not ${to}: run this check with the CLI of ${to} (its project-assets writes the assets that are compared)`);
  const names=releaseNames(to);
  try{release=checkedRelease(to,{fetch,cacheDir});}catch(error){return none(`the official release ${names.tag} cannot be used: ${error.message}`);}
  result.release={repo:OFFICIAL_RELEASE_REPO,tag:names.tag,asset:names.asset,tarballSha256:release.tarballSha256};
  const baseEntries=treeEntries(cwd,mergeBase),headEntries=treeEntries(cwd,head);
  work=fs.mkdtempSync(path.join(os.tmpdir(),'asc-distribution-replay-'));
  const project=path.join(work,'project');fs.mkdirSync(project);
  materialize(cwd,baseEntries,project);
  const options=replayOptions(recordAt(cwd,mergeBase),recordAt(cwd,head));
  let plan;
  try{plan=apply(project,{...options,apply:true,packageRoot:release.packageRoot});}
  catch(error){return none(`project-assets of ${to} cannot replay the update on the merge base: ${error.message}`);}
  if(!plan?.applied)return none(`project-assets of ${to} does not apply on the merge base (${(plan?.conflicts??[]).length} conflict(s)${plan?.conflicts?.length?`: ${plan.conflicts.slice(0,5).join(', ')}`:''})`);
  const replay=walkEntries(project);
  const replayChanged=[...new Set([...baseEntries.keys(),...replay.keys()])].filter(file=>!sameEntry(baseEntries.get(file),replay.get(file))).sort();
  const changed=new Set(changedPaths(cwd,mergeBase,head)),excluded=[],residual=[];
  for(const file of replayChanged){
   const want=replay.get(file),have=headEntries.get(file);
   if(sameEntry(want,have)){excluded.push(file);continue;}
   // The HEAD keeps the merge base's entry: a change of the release that the HEAD lacks (missing, or not applied).
   if(!changed.has(file))return none(`the HEAD lacks a change of the release ${to}: ${file}${want?'':' (removed by the release)'}`);
  }
  const matched=new Set(excluded);
  for(const file of [...changed].sort())if(!matched.has(file))residual.push(file);
  if(!excluded.length)return none(`no changed path matches the release ${to}`);
  Object.assign(result,{kind:residual.length?'mixed':'distribution-only',reason:residual.length?`${excluded.length} path(s) match the release ${to}; ${residual.length} other path(s) are reviewed`:`every changed path (${excluded.length}) matches the release ${to}`,excluded,residual,excludedSha256:pathSetSha256(excluded)});
  return result;
 }catch(error){return none(`the change cannot be compared with the release: ${error.message}`);}
 finally{if(work)fs.rmSync(work,{recursive:true,force:true});release?.cleanup();}
}

/** Whether the change mergeBase..head changes the ASC version (the only case that fetches a release). */
export function changesAscVersion(cwd,mergeBase,head){
 try{const from=versionAt(cwd,mergeBase),to=versionAt(cwd,head);return Boolean(to)&&from!==to;}catch{return false;}
}
/** risk-check's summary of the judgement, or null when the change does not change the ASC version (nothing is fetched). */
export function riskDistribution(worktree,mergeBase,head,options={}){
 if(!changesAscVersion(worktree,mergeBase,head))return null;
 const m=distributionMatch({cwd:worktree,mergeBase,head,cacheDir:releaseCacheDir(worktree),...options});
 return {kind:m.kind,reason:m.reason,from:m.from,to:m.to,release:m.release,excluded:m.excluded.length,excludedSha256:m.excludedSha256,residual:m.residual,line:distributionLine(m)};
}
/** Where checked release tarballs are kept for a repository: its Git common directory. */
export function releaseCacheDir(cwd){
 try{return path.join(path.resolve(cwd,gitPathOutput(gitRun(cwd,['rev-parse','--git-common-dir']))),'asc-distribution');}catch{return null;}
}
/** One line for people: the kind, the versions and what is left for review. */
export function distributionLine(m){
 if(!m)return '';
 if(m.kind==='none')return `ASC distribution: not excluded from review (${m.reason})`;
 const shown=m.residual.slice(0,MAX_RESIDUAL_SHOWN).join(', ')+(m.residual.length>MAX_RESIDUAL_SHOWN?` and ${m.residual.length-MAX_RESIDUAL_SHOWN} more`:'');
 return `ASC distribution: ${m.kind} ${m.from} -> ${m.to} (${m.release.tag} tarball sha256 ${m.release.tarballSha256}): ${m.excluded.length} path(s) match the official release and are not reviewed${m.residual.length?`; reviewed: ${shown}`:''}`;
}
