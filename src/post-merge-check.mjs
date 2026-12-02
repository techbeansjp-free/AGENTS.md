import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {GIT_NULL_DEVICE} from './source-limits.mjs';

/**
 * Read-only post-merge cleanup check (#2003 K4; skills/asc/references/post-merge.md「マージ後の同期と整理」).
 * After `merge-check --after-merge` confirmed the merge, it decides from local Git only whether each named worktree
 * and its local branch may be removed and whether the merge-target local branch may be fast-forwarded. It never
 * fetches, removes, deletes or moves a ref: the commands it prints are for the Agent to run, and they are not a
 * deletion permission. Anything that cannot be read fails; nothing unreadable is reported as clean.
 */
const SHA=/^[0-9a-f]{40}$/,REMOTE=/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
// The only Git subcommands this module can reach. Anything else is rejected before the runner is called.
const READ_ONLY=new Set(['worktree list','status','rev-parse','merge-base','cat-file','for-each-ref','ls-files','check-ref-format']);
// Directories that a package manager or tool recreates from tracked files: removed with the worktree, never retained.
const DEPENDENCY=new Set(['node_modules','.venv','__pycache__','.pytest_cache','.mypy_cache','.ruff_cache','.tox']);
const OS_METADATA=new Set(['.DS_Store','Thumbs.db']);
const IN_PROGRESS=['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','sequencer','rebase-merge','rebase-apply','BISECT_LOG'];
// Entries read under ignored directories of one worktree while looking for nested repositories.
const MAX_LISTED=20,MAX_WALK=500000;

function cleanEnv(){
 // An inherited GIT_DIR/GIT_WORK_TREE would point every call at another repository (same as resume-context).
 const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('GIT_')));
 return {...env,GIT_CONFIG_NOSYSTEM:'1',GIT_TERMINAL_PROMPT:'0',GIT_NO_LAZY_FETCH:'1',GIT_NO_REPLACE_OBJECTS:'1',GIT_OPTIONAL_LOCKS:'0'};
}

export function defaultGitRunner(cwd,args){
 const p=spawnSync('git',['--no-optional-locks','-c','core.fsmonitor=false','-c',`core.hooksPath=${GIT_NULL_DEVICE}`,'-C',cwd,...args],{encoding:'utf8',timeout:30000,maxBuffer:64*1024*1024,env:cleanEnv()});
 return {status:p.status,stdout:p.stdout??'',stderr:p.stderr??'',error:p.error};
}

/** Only read-only subcommands reach the runner. `allow` lists exit statuses that are answers, not failures. */
export function readOnlyGit(runner=defaultGitRunner){
 return (cwd,args,allow=[0])=>{
  if(typeof cwd!=='string'||!Array.isArray(args)||!args.every(a=>typeof a==='string'))throw Error('Git arguments must be strings');
  const key=args[0]==='worktree'?`worktree ${args[1]}`:args[0];
  if(!READ_ONLY.has(key))throw Error(`Git subcommand is not read-only: ${key}`);
  const p=runner(cwd,args);
  if(p.error)throw Error(`git ${key} could not run: ${p.error.code??p.error.message}`);
  if(!allow.includes(p.status))throw Error(`git ${key} failed in ${cwd} (exit ${p.status})`);
  return p;
 };
}

/** Parse `git worktree list --porcelain -z`. */
export function parseWorktreeList(text){
 const list=[];let current=null;
 for(const field of String(text).split('\0')){
  if(field===''){current=null;continue;}
  if(field.startsWith('worktree ')){current={path:field.slice(9),locked:false,prunable:false,bare:false,detached:false,branch:null,head:null};list.push(current);continue;}
  if(!current)continue;
  if(field.startsWith('HEAD '))current.head=field.slice(5);
  else if(field.startsWith('branch '))current.branch=field.slice(7).replace(/^refs\/heads\//,'');
  else if(field==='detached')current.detached=true;
  else if(field==='bare')current.bare=true;
  else if(field==='locked'||field.startsWith('locked '))current.locked=true;
  else if(field==='prunable'||field.startsWith('prunable '))current.prunable=true;
 }
 return list;
}

/** Parse `git status --porcelain=v1 -z`: tracked changes, untracked and ignored entries. */
export function parseStatus(text){
 const out={tracked:[],untracked:[],ignored:[]},fields=String(text).split('\0');
 for(let i=0;i<fields.length;i++){
  const f=fields[i];if(!f)continue;
  if(f.length<4||f[2]!==' ')throw Error(`unexpected git status entry ${JSON.stringify(f.slice(0,40))}`);
  const xy=f.slice(0,2),file=f.slice(3);
  if(xy==='??')out.untracked.push(file);
  else if(xy==='!!')out.ignored.push(file);
  else{out.tracked.push(file);if(/[RC]/.test(xy))i++;}
 }
 return out;
}

function within(root,candidate){
 const relative=path.relative(root,candidate);
 return relative===''||(!relative.startsWith(`..${path.sep}`)&&relative!=='..'&&!path.isAbsolute(relative));
}
function item(name,status,detail,extra={}){return {name,status,detail,...extra};}
function attempt(name,run){try{return run();}catch(error){return item(name,'unreadable',error.message);}}
const listed=list=>list.length>MAX_LISTED?[...list.slice(0,MAX_LISTED),`… ${list.length-MAX_LISTED} more`]:list;
const real=p=>{try{return fs.realpathSync(p);}catch{return null;}};

/**
 * Nested repositories (`.git` file or directory) under ignored directories that are removed with the worktree,
 * including dependency directories (for example `pip install -e git+…` keeps a repository under .venv/src).
 * Symbolic links are not followed. Over `budget.left` entries the walk fails instead of reporting none.
 */
function nestedRepositories(directory,budget){
 const stack=[directory],found=[];
 while(stack.length){
  const dir=stack.pop();
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
   if(--budget.left<0)throw Error(`more than ${MAX_WALK} entries under the ignored directories; check them for nested repositories by hand`);
   const p=path.join(dir,entry.name);
   if(entry.name==='.git'){found.push(p);continue;}
   if(entry.isDirectory()&&!entry.isSymbolicLink())stack.push(p);
  }
 }
 return found;
}

function classifyIgnored(worktree,entries,allowIgnored){
 const dependency=[],metadata=[],allowed=[],retained=[],nested=[],budget={left:MAX_WALK};
 const scan=entry=>{if(entry.endsWith('/'))nested.push(...nestedRepositories(path.join(worktree,entry.replace(/\/$/,'')),budget).map(p=>path.relative(worktree,p)));};
 for(const entry of entries){
  const clean=entry.replace(/\/$/,''),name=path.posix.basename(clean);
  if(entry.endsWith('/')&&DEPENDENCY.has(name)){dependency.push(entry);scan(entry);continue;}
  if(!entry.endsWith('/')&&OS_METADATA.has(name)){metadata.push(entry);continue;}
  if(allowIgnored.some(a=>clean===a||clean.startsWith(`${a}/`))){allowed.push(entry);scan(entry);continue;}
  retained.push(entry);
 }
 return {dependency,metadata,allowed,retained,nested};
}

function inProgress(git,worktree){
 return IN_PROGRESS.filter(name=>{
  const p=git(worktree,['rev-parse','--path-format=absolute','--git-path',name]).stdout.replace(/\n$/,'');
  return fs.existsSync(p);
 });
}

/** Tracked changes, untracked files and in-progress operations of a worktree (ignored entries are returned, not judged). */
function readState(git,worktree){
 const status=parseStatus(git(worktree,['status','--porcelain=v1','-z','--untracked-files=normal','--ignored=matching']).stdout);
 return {...status,operations:inProgress(git,worktree)};
}

/** Initialized submodules: a gitlink whose directory holds a repository is lost or refused by worktree remove. */
function submodules(git,worktree){
 const out=git(worktree,['ls-files','--stage','-z']).stdout.split('\0').filter(Boolean);
 return out.filter(l=>l.startsWith('160000 ')).map(l=>l.slice(l.indexOf('\t')+1)).filter(p=>fs.existsSync(path.join(worktree,p,'.git')));
}

function checkWorktree(ctx,requested){
 const {git,list,main,head,beforeMerge,allowIgnored,base}=ctx;
 const items=[],resolved=real(requested);
 const entry=resolved?list.find(w=>real(w.path)===resolved):null;
 const result={requested,path:entry?.path??resolved,branch:entry?.branch??null,head:entry?.head??null,items,removable:false,branchDeletable:false,commands:[]};
 if(!resolved){items.push(item('registered','fail',`${requested} does not exist`));return result;}
 if(!entry){items.push(item('registered','fail',`${resolved} is not a worktree of this repository (git worktree list)`));return result;}
 if(entry===main){items.push(item('registered','fail','this is the main worktree; it is never removed'));return result;}
 items.push(entry.locked?item('registered','fail','the worktree is locked; its owner keeps it'):entry.prunable?item('registered','fail','the worktree directory is missing (prunable); report it instead of removing'):item('registered','pass',`registered worktree on ${entry.branch??'a detached HEAD'}`));
 const inside=list.filter(w=>w!==entry&&within(resolved,real(w.path)??w.path)).map(w=>w.path);
 items.push(inside.length?item('otherWorktrees','fail',`other worktrees are inside it: ${inside.join(', ')}`):item('otherWorktrees','pass','no other worktree is inside it'));
 if(entry.branch===base)items.push(item('branch','fail',`it has the merge target ${base} checked out`));
 items.push(attempt('headInPr',()=>entry.head===head?item('headInPr','pass','HEAD is the merged PR HEAD'):isAncestor(git,main.path,entry.head,head)?item('headInPr','pass',`HEAD ${entry.head} is an ancestor of the merged PR HEAD`):item('headInPr','fail',`HEAD ${entry.head} has commits that are not in the merged PR HEAD ${head} (unpushed or other work)`)));
 // A worktree whose HEAD was already on the base before the merge holds none of this PR's commits: another work's worktree.
 items.push(attempt('ownWork',()=>entry.head===head||!isAncestor(git,main.path,entry.head,beforeMerge)?item('ownWork','pass',entry.head===head?'HEAD is the merged PR HEAD':`HEAD ${entry.head} was not on ${base} before the merge`):item('ownWork','fail',`HEAD ${entry.head} was already on ${base} before the merge (${beforeMerge}) and holds no commit of this PR; it may be another work's worktree`)));
 items.push(attempt('workingTree',()=>{
  const s=readState(git,entry.path),ig=classifyIgnored(entry.path,s.ignored,allowIgnored),subs=submodules(git,entry.path);
  const problems=[
   ...(s.tracked.length?[`uncommitted changes: ${listed(s.tracked).join(', ')}`]:[]),
   ...(s.untracked.length?[`untracked: ${listed(s.untracked).join(', ')}`]:[]),
   ...(ig.retained.length?[`ignored files that may hold own data: ${listed(ig.retained).join(', ')} (after checking them, pass --allow-ignored <path>)`]:[]),
   ...(ig.nested.length?[`nested repositories: ${listed(ig.nested).join(', ')}`]:[]),
   ...(subs.length?[`initialized submodules: ${listed(subs).join(', ')}`]:[]),
   ...(s.operations.length?[`operation in progress: ${s.operations.join(', ')}`]:[])
  ];
  const extra={dependencies:ig.dependency,osMetadata:ig.metadata,allowedIgnored:ig.allowed};
  return problems.length?item('workingTree','fail',problems.join('; '),extra):item('workingTree','pass',`clean${ig.dependency.length?`; dependency directories removed with it: ${listed(ig.dependency).join(', ')}`:''}${ig.allowed.length?`; ignored paths allowed by --allow-ignored: ${listed(ig.allowed).join(', ')}`:''}`,extra);
 }));
 result.removable=items.every(i=>i.status==='pass');
 if(result.removable)result.commands.push(`git -C ${q(main.path)} worktree remove ${q(entry.path)}`);
 if(entry.branch&&entry.branch!==base){
  const b=attempt('branchDelete',()=>branchDeletion(ctx,entry));
  items.push(b);
  result.branchDeletable=b.status==='pass'&&result.removable;
  if(result.branchDeletable)result.commands.push(`git -C ${q(main.path)} branch -d ${q(entry.branch)}`);
 }else if(!entry.branch)items.push(item('branchDelete','not-applicable','detached HEAD; no local branch to delete'));
 return result;
}

/** `git branch -d` needs the branch merged into its upstream (or HEAD where it runs, without one); never suggest -D. */
function branchDeletion(ctx,entry){
 const {git,list,main,head,base,remoteSha}=ctx;
 const elsewhere=list.filter(w=>w!==entry&&w.branch===entry.branch).map(w=>w.path);
 if(elsewhere.length)return item('branchDelete','fail',`${entry.branch} is also checked out in ${elsewhere.join(', ')}`);
 const ref=git(main.path,['for-each-ref','--format=%(objectname)%00%(upstream)',`refs/heads/${entry.branch}`]).stdout.trim().split('\0');
 if(ref.length!==2||!SHA.test(ref[0]))throw Error(`the local branch ${entry.branch} could not be read`);
 const [tip,upstream]=ref;
 if(tip!==head&&!isAncestor(git,main.path,tip,head))return item('branchDelete','fail',`${entry.branch} at ${tip} has commits that are not in the merged PR HEAD`);
 const upstreamSha=upstream?revParse(git,main.path,upstream):null;
 // Without an upstream, branch -d compares with HEAD where it runs: the main worktree, whose HEAD is the synced base
 // only when it has the base checked out and the sync passes (checked after baseSync).
 const afterSync=!upstreamSha&&main.branch===base;
 const target=upstreamSha?upstream:afterSync?`${base} after the sync`:`the main worktree HEAD ${main.head}`,targetSha=upstreamSha??(afterSync?remoteSha:main.head);
 if(!SHA.test(targetSha??'')||!isAncestor(git,main.path,tip,targetSha))return item('branchDelete','fail',`${entry.branch} is saved in the PR HEAD but is not merged into ${target}, so git branch -d would refuse it (for example after a squash or rebase merge); keep the branch or decide on -D separately (not suggested here)`);
 return item('branchDelete','pass',`${entry.branch} is in the merged PR HEAD and merged into ${target}`,afterSync?{afterSync:true}:{});
}

function revParse(git,cwd,ref){
 const p=git(cwd,['rev-parse','--verify','--quiet',`${ref}^{commit}`],[0,1]);
 const sha=p.stdout.trim();
 return p.status===0&&SHA.test(sha)?sha:null;
}
function isAncestor(git,cwd,a,b){return git(cwd,['merge-base','--is-ancestor',a,b],[0,1]).status===0;}
function q(value){return /^[A-Za-z0-9_./@:+-]+$/.test(value)?value:`'${String(value).replace(/'/g,`'\\''`)}'`;}

function checkBaseSync(ctx,targets){
 const {git,list,main,base,remoteRef,remoteSha}=ctx;
 const local=revParse(git,main.path,`refs/heads/${base}`);
 if(!local)return {status:'info',detail:`no local branch ${base}; ${remoteRef} is ${remoteSha}. Nothing to fast-forward`,commands:[]};
 if(local===remoteSha)return {status:'pass',detail:`${base} is already at ${remoteRef} ${remoteSha}`,local,commands:[]};
 if(!isAncestor(git,main.path,local,remoteSha))return {status:'fail',detail:`${base} at ${local} ${isAncestor(git,main.path,remoteSha,local)?'has local commits that are not on':'has diverged from'} ${remoteRef} ${remoteSha}; keep it and report (no reset, stash or rebase)`,local,commands:[]};
 const holders=list.filter(w=>w.branch===base);
 if(!holders.length)return {status:'pass',detail:`${base} ${local} can be fast-forwarded to ${remoteSha}; it is not checked out in any worktree`,local,commands:[`git -C ${q(main.path)} update-ref ${q(`refs/heads/${base}`)} ${remoteSha} ${local}`]};
 const holder=holders[0];
 if(targets.some(t=>t.path&&real(t.path)===real(holder.path)))return {status:'fail',detail:`${base} is checked out in a worktree named for removal (${holder.path})`,local,commands:[]};
 if(holder.locked||holder.prunable)return {status:'fail',detail:`${base} is checked out in ${holder.path}, which is ${holder.locked?'locked':'missing (prunable)'}`,local,commands:[]};
 const s=readState(git,holder.path);
 const problems=[...(s.tracked.length?[`uncommitted changes: ${listed(s.tracked).join(', ')}`]:[]),...(s.operations.length?[`operation in progress: ${s.operations.join(', ')}`]:[])];
 if(problems.length)return {status:'fail',detail:`${base} is checked out in ${holder.path}, which is not clean: ${problems.join('; ')}; keep it and report`,local,holder:holder.path,commands:[]};
 // Untracked files stay: merge --ff-only refuses by itself when the fast-forward would overwrite one.
 const untracked=s.untracked.length?`; untracked files there are kept (merge --ff-only stops if it would overwrite one): ${listed(s.untracked).join(', ')}`:'';
 return {status:'pass',detail:`${base} ${local} can be fast-forwarded to ${remoteSha} in ${holder.path} (no tracked change)${untracked}`,local,holder:holder.path,commands:[`git -C ${q(holder.path)} merge --ff-only --no-overwrite-ignore ${remoteSha}`]};
}

/**
 * options: {repo, head, mergeCommit, base, remote, worktrees, allowIgnored}
 * Returns {passed, worktrees, baseSync, commands}; `passed` is false when any item is not pass/info/not-applicable.
 */
export function postMergeCheck(options,{runner=defaultGitRunner}={}){
 const {repo,head,mergeCommit,base,remote='origin',worktrees=[],allowIgnored=[]}=options;
 if(typeof repo!=='string'||!repo)throw Error('Expected <repository-directory>');
 if(!SHA.test(head??''))throw Error('--head must be the full 40-character SHA of the merged PR HEAD');
 if(!SHA.test(mergeCommit??''))throw Error('--merge-commit must be the full 40-character SHA that merge-check --after-merge reported');
 if(!REMOTE.test(remote))throw Error('--remote must be a remote name');
 if(!Array.isArray(worktrees)||!worktrees.length)throw Error('Name each worktree to clean up with --worktree <path>');
 for(const a of allowIgnored)if(typeof a!=='string'||!a||path.isAbsolute(a)||a.split(/[\\/]/).some(s=>s==='..'||s==='.'||s==='')||a.endsWith('/'))throw Error(`--allow-ignored must be a relative path inside the worktree: ${JSON.stringify(a)}`);
 const git=readOnlyGit(runner),root=real(repo);
 if(!root)throw Error(`${repo} does not exist`);
 git(root,['check-ref-format','--branch',base]);
 const list=parseWorktreeList(git(root,['worktree','list','--porcelain','-z']).stdout);
 const main=list[0];
 if(!main||main.bare)throw Error('the main worktree could not be read (a bare repository is not supported)');
 const remoteRef=`refs/remotes/${remote}/${base}`;
 const repoItems=[];
 const object=(name,sha,hint)=>attempt(name,()=>git(main.path,['cat-file','-e',`${sha}^{commit}`],[0,1,128]).status===0?item(name,'pass',`${sha} is present`):item(name,'fail',`${sha} is not in the local repository; ${hint}`));
 repoItems.push(object('prHead',head,`fetch it first (for GitHub: git fetch ${remote} refs/pull/<PR>/head)`),object('mergeCommit',mergeCommit,`fetch it first: git fetch ${remote}`));
 const remoteSha=attempt('remoteRef',()=>revParse(git,main.path,remoteRef));
 repoItems.push(typeof remoteSha==='string'?item('remoteRef','pass',`${remoteRef} is ${remoteSha}`):remoteSha?.status==='unreadable'?remoteSha:item('remoteRef','fail',`${remoteRef} does not exist; fetch it first: git fetch ${remote}`));
 const objectsOk=repoItems.every(i=>i.status==='pass');
 let beforeMerge=null;
 if(objectsOk){
  repoItems.push(attempt('mergeOnRemote',()=>isAncestor(git,main.path,mergeCommit,remoteSha)?item('mergeOnRemote','pass',`${remoteRef} contains the merge commit`):item('mergeOnRemote','fail',`${remoteRef} ${remoteSha} does not contain ${mergeCommit}; run git fetch ${remote} and check again`)));
  beforeMerge=revParse(git,main.path,`${mergeCommit}^1`);
  if(!beforeMerge)repoItems.push(item('beforeMerge','unreadable',`${mergeCommit} has no first parent`));
  // A merge commit names the PR HEAD as a parent side; a squash or rebase merge leaves no link to check locally.
  repoItems.push(attempt('pairing',()=>{const side=revParse(git,main.path,`${mergeCommit}^2`);
   return side?(side===head?item('pairing','pass','the second parent of the merge commit is the PR HEAD'):item('pairing','fail',`the second parent of the merge commit ${mergeCommit} is ${side}, not ${head}; check that both come from the same merge-check --after-merge`)):item('pairing','info','single-parent merge (squash or rebase): that --head and --merge-commit belong to the same PR is taken from merge-check --after-merge');}));
 }
 const ready=repoItems.every(i=>['pass','info'].includes(i.status));
 const ctx={git,list,main,head,beforeMerge,allowIgnored,base,remoteRef,remoteSha:typeof remoteSha==='string'?remoteSha:null};
 const targets=ready?worktrees.map(w=>checkWorktree(ctx,w)):worktrees.map(w=>({requested:w,items:[item('repository','fail','the repository items failed; nothing was judged')],removable:false,branchDeletable:false,commands:[]}));
 const seen=new Set();
 for(const t of targets){if(t.path&&seen.has(t.path)){t.items.push(item('duplicate','fail','named more than once'));t.removable=false;t.commands=[];}if(t.path)seen.add(t.path);}
 const baseSync=ready?attempt('baseSync',()=>checkBaseSync(ctx,targets)):{status:'fail',detail:'the repository items failed; nothing was judged',commands:[]};
 // A branch -d that relies on the synced main worktree HEAD is held when the sync is not done.
 for(const t of targets){const b=t.items.find(i=>i.name==='branchDelete');
  if(b?.afterSync&&baseSync.status!=='pass'){b.status='fail';b.detail=`${b.detail}; the merge target is not synced (${baseSync.detail}), so git branch -d would compare with the old HEAD`;t.branchDeletable=false;t.commands=t.commands.filter(c=>!c.includes(' branch -d '));}}
 const ok=s=>['pass','info','not-applicable'].includes(s);
 const passed=repoItems.every(i=>ok(i.status))&&targets.every(t=>t.items.every(i=>ok(i.status)))&&ok(baseSync.status);
 const others=list.filter(w=>w!==main&&!targets.some(t=>t.path===w.path)).length;
 return {schema:'asc-post-merge-check/v1',observedAt:new Date().toISOString(),repo:main.path,head,mergeCommit,base,remote,passed,deletionAuthorized:false,
  items:repoItems,baseSync,worktrees:targets,otherWorktrees:others,
  // Order: sync the merge target first, then remove worktrees, then delete branches (a checked-out branch cannot be deleted).
  commands:[...(baseSync.commands??[]),...targets.flatMap(t=>t.commands.filter(c=>c.includes(' worktree remove '))),...targets.flatMap(t=>t.commands.filter(c=>c.includes(' branch -d ')))],
  notices:['Read-only: nothing was fetched, removed or moved. The commands are not a deletion permission; run them only for the targets that passed, from the listed directories, without --force or -D.',
   'Fetch the remote and the PR HEAD before this check; it reads local refs only.',
   'Whether an Agent, a process or another Issue still uses a worktree is not observable here; confirm it before removing. ownWork only catches a worktree whose HEAD was on the base before the merge: a worktree started from the PR HEAD (a stacked PR) or after a fast-forward merge is not caught.',
   'Dependency directories (node_modules and the like) are removed with the worktree after they are scanned for nested repositories.',
   'Docker resources of a worktree are listed separately by docker-cleanup-plan; handle them before removing the worktree.']};
}
