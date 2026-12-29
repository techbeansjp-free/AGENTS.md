/** Non-destructive evaluation transition. Legacy source and approvals stay untouched. */
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawnSync} from 'node:child_process';import {randomUUID} from 'node:crypto';
import {inspectMigration} from '../migration_inspect.mjs';import {Controller,safeName,hash} from './controller.mjs';
import {SOURCE_BATCH_BYTES,gitFailureMessage,withStdinFile,GIT_NULL_DEVICE,gitPathOutput} from './source-limits.mjs';
const manifestName='transition.json',manifestByteLimit=16*1024*1024;
/* Bound of one Git child, longer than LOCAL_GIT_TIMEOUT_MILLISECONDS mainly for whole-repository clone --no-local and for
   streaming one blob larger than SOURCE_BATCH_BYTES through cat-file. The value predates the shared bound and is kept
   until a measurement justifies a change (#1688). */
const MIGRATION_GIT_TIMEOUT_MILLISECONDS=120000;
function demand(ok,message){if(!ok)throw Error(message);}
const contains=(a,b)=>{const r=path.relative(a,b);return !r || (!r.startsWith('..'+path.sep)&&r!=='..'&&!path.isAbsolute(r));};
function git(root,...args){return gitOutput(root,args);}
function gitPath(root,...args){return fs.realpathSync.native(gitPathOutput(git(root,...args)));}
function gitOutput(root,args,output='pipe',input,config={}){
 const p=gitRun(root,args,output,input,config);
 if(p.error||p.status!==0)throw Error(gitFailureMessage('Migration Git operation failed',p,MIGRATION_GIT_TIMEOUT_MILLISECONDS));return p.stdout;
}
function gitRun(root,args,output='pipe',input,config={}){
 // Config given through the environment, so that a key with any subsection (even one with '=') stays one key.
 const entries=Object.entries(config),configEnv=entries.length?Object.fromEntries([['GIT_CONFIG_COUNT',String(entries.length)],
  ...entries.flatMap(([key,value],i)=>[[`GIT_CONFIG_KEY_${i}`,key],[`GIT_CONFIG_VALUE_${i}`,value]])]):{};
 return withStdinFile(input,stdin=>spawnSync('git',['-c','core.fsmonitor=false','-c',`core.hooksPath=${GIT_NULL_DEVICE}`,'-c','uploadpack.packObjectsHook=',
 '-c','core.alternateRefsCommand=','-c','protocol.allow=never','-c','protocol.file.allow=always',...args],
 {cwd:root,stdio:[stdin,output,'pipe'],env:{PATH:process.env.PATH,HOME:os.tmpdir(),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:GIT_NULL_DEVICE,GIT_NO_REPLACE_OBJECTS:'1',GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0',...configEnv},timeout:MIGRATION_GIT_TIMEOUT_MILLISECONDS,maxBuffer:16*1024*1024}));
}
// Linked worktrees keep administration outside their source directory. Resolve
// both metadata roots before any destination write, including parent aliases.
function assertOutsideGitMetadata(origin,destination){
 for(const flag of ['--absolute-git-dir','--git-common-dir']){
  const metadata=gitPath(origin,'rev-parse','--path-format=absolute',flag);
  demand(!contains(metadata,destination)&&!contains(destination,metadata),'Migration destination overlaps Git metadata');
 }
}
function writeManifest(root,data){
 const content=JSON.stringify(data,null,2)+'\n';
 demand(Buffer.byteLength(content)<manifestByteLimit,'Transition metadata size limit');
 const file=path.join(root,`.transition-${process.pid}-${Date.now()}.tmp`);
 fs.writeFileSync(file,content,{flag:'wx',mode:0o600});
 fs.renameSync(file,path.join(root,manifestName));
}
function readManifest(root){
 const file=path.join(root,manifestName),s=fs.lstatSync(file);
 demand(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size<manifestByteLimit,'Unsafe transition metadata');
 const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW??0)|(fs.constants.O_NONBLOCK??0));
 let data;try{const st=fs.fstatSync(fd);demand(st.isFile()&&st.nlink===1&&st.size<manifestByteLimit,'Changed metadata');data=JSON.parse(fs.readFileSync(fd));}finally{fs.closeSync(fd);}
 demand(data.schema==='asc-v05-transition/v1'&&typeof data.source==='string'&&/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(data.sourceHead)&&
  ['preparing','prepared','rolled-back'].includes(data.state),'Invalid transition metadata');
 return data;
}
export function prepareMigration(source,destination){
 const origin=fs.realpathSync(source),parent=fs.realpathSync(path.dirname(path.resolve(destination)));
 const root=path.join(parent,path.basename(destination));
 demand(!contains(origin,root)&&!contains(root,origin),'Transition must be outside legacy project');
 assertOutsideGitMetadata(origin,root);
 if(fs.existsSync(root)){
  demand(fs.lstatSync(root).isDirectory()&&!fs.lstatSync(root).isSymbolicLink(),'Unsafe transition directory');
  const previous=readManifest(root);
  demand(previous.source===origin&&previous.state==='prepared','Incomplete or incompatible transition; retained for inspection');
  // Retry never resets the candidate or consumes old approvals.
  const current=inspectMigration(origin);
  demand(current.head===previous.sourceHead&&current.blockers.every(b=>b==='migration-execution-not-performed'),'Legacy source changed after preparation');
  const candidate=path.join(root,'project'),metadata=path.join(candidate,'.git');
  demand(fs.lstatSync(candidate).isDirectory()&&!fs.lstatSync(candidate).isSymbolicLink()&&fs.lstatSync(metadata).isDirectory()&&!fs.lstatSync(metadata).isSymbolicLink(),'Prepared clone replaced');
  demand(!fs.existsSync(path.join(metadata,'objects/info/alternates')),'Prepared clone shares object storage');
  git(candidate,'merge-base','--is-ancestor',previous.sourceHead,'HEAD');
  return {...previous,candidate,idempotent:true};
 }
 const inspection=inspectMigration(origin);
 demand(inspection.blockers.every(b=>b==='migration-execution-not-performed'),'Resolve migration inspection blockers first');
 fs.mkdirSync(root,{mode:0o700});
 const initial={schema:'asc-v05-transition/v1',state:'preparing',source:origin,sourceHead:inspection.head,
  inventory:inspection.inventory,legacyEvidenceImported:false,selection:'legacy'};
 writeManifest(root,initial);
 const candidate=path.join(root,'project');
 git(parent,'clone','--no-local','--no-hardlinks','--no-checkout','--single-branch','--',origin,candidate);
 demand(git(candidate,'rev-parse','HEAD').toString().trim()===inspection.head,'Clone does not match inspected HEAD');
 git(candidate,'remote','remove','origin');
 const entries=git(candidate,'ls-tree','-rz','--full-tree',inspection.head).toString().split('\0').filter(Boolean);
 const names=new Set();
 for(const entry of entries){
  const tab=entry.indexOf('\t'),[mode,kind,oid]=entry.slice(0,tab).split(' '),name=entry.slice(tab+1);safeName(name);
  demand(kind==='blob'&&['100644','100755'].includes(mode)&&!names.has(name.toLowerCase()),'Unsupported migration source');names.add(name.toLowerCase());
  const size=Number(git(candidate,'cat-file','-s',oid).toString());
  demand(Number.isSafeInteger(size)&&size>=0,'Invalid migration blob size');
  const file=path.join(candidate,name);fs.mkdirSync(path.dirname(file),{recursive:true});const fd=fs.openSync(file,'wx',mode==='100755'?0o755:0o644);try{gitOutput(candidate,['cat-file','blob',oid],fd);}finally{fs.closeSync(fd);}demand(fs.statSync(file).size===size,'Changed migration blob');
 }
 git(candidate,'read-tree',inspection.head);
 const after=inspectMigration(origin);
 demand(after.head===inspection.head&&after.blockers.every(b=>b==='migration-execution-not-performed'),'Legacy source changed during migration');
 const cloned=inspectMigration(candidate);demand(cloned.head===inspection.head&&cloned.blockers.every(b=>b==='migration-execution-not-performed'),'Exported project did not match legacy source');
 const final={...initial,state:'prepared',selection:'v05-candidate',inventoryDigest:hash(JSON.stringify(inspection.inventory))};writeManifest(root,final);
 return {...final,candidate,idempotent:false};
}
export function rollbackMigration(destination){
 const root=fs.realpathSync(destination),state=readManifest(root);
 demand(state.state==='prepared'||state.state==='rolled-back','Cannot roll back incomplete transition automatically');
 demand(fs.realpathSync(state.source)===state.source,'Legacy location changed');
 const currentHead=git(state.source,'rev-parse','HEAD').toString().trim();
 const final={...state,state:'rolled-back',selection:'legacy'};writeManifest(root,final);
 return {...final,currentLegacyHead:currentHead,candidatePreserved:path.join(root,'project'),
  needsLegacyReverification:true,authorityRestored:false};
}

/** Fresh non-shared source clone; no legacy migration state or approvals imported. */
export function cloneSource(source,destination,head,sourceHead=head){
 const origin=fs.realpathSync(source),parent=fs.realpathSync(path.dirname(destination));
 demand(path.isAbsolute(destination),'Absolute clone destination required');
 destination=path.join(parent,path.basename(destination));
 demand(!fs.existsSync(destination)&&!contains(origin,destination)&&!contains(destination,origin),'Unsafe clone destination');
 assertOutsideGitMetadata(origin,destination);
 git(parent,'clone','--no-local','--no-hardlinks','--no-checkout','--single-branch','--',origin,destination);
 demand(git(destination,'rev-parse','HEAD').toString().trim()===sourceHead,'Source changed during clone');
 if(head!==sourceHead){git(destination,'merge-base','--is-ancestor',head,sourceHead);git(destination,'update-ref','HEAD',head,sourceHead);}
 git(destination,'remote','remove','origin');
 const observer=new Controller({repo:destination,base:head,contract:{},implementer:'host-clone'});
 for(const [name,blob] of observer.blobs(head)){
  const file=path.join(destination,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,blob.bytes,{flag:'wx',mode:blob.mode==='100755'?0o755:0o644});
 }
 git(destination,'read-tree',head);return destination;
}

/** Owner-authored configuration cutover, staged only in a new independent clone.
 * No configuration is executed, no legacy approval is imported, and no source
 * repository or global CLI/Skill installation is changed.
 */
export function stageMigration(source,destination,plan){
 const origin=fs.realpathSync(source),inspection=inspectMigration(origin);
 demand(inspection.blockers.every(b=>['manifest-policy-cutover-required','migration-execution-not-performed'].includes(b)), 'Resolve migration inspection blockers first');
 demand(plan?.schema==='asc-v05-cutover/v1'&&plan.sourceHead===inspection.head&&Array.isArray(plan.files)&&plan.files.length<=256,'Invalid cutover plan or stale source HEAD');
 const inventory=new Map(inspection.configurationInventory.map(e=>[e.path,e]));
 const seen=new Set(),replacements=[];
 for(const item of plan.files){
  demand(item&&typeof item.path==='string','Invalid cutover file');safeName(item.path);
  const key=item.path.toLowerCase();demand(!seen.has(key),'Duplicate cutover file');seen.add(key);
  const prior=inventory.get(item.path);
  demand(prior&&item.beforeSha256===prior.sha256,'Unknown configuration or stale preimage');
  demand(item.action==='retain'||item.action==='replace','Explicit retain or replace required');
  if(item.action==='replace'){
   demand(typeof item.content==='string'&&Buffer.byteLength(item.content)<=5000000,'Invalid replacement contents');
   replacements.push(item);
  } else demand(item.content===undefined,'Retained file cannot include replacement contents');
 }
 demand(plan.files.length===inventory.size,'Every configuration entry requires an owner decision');
 const parent=fs.realpathSync(path.dirname(path.resolve(destination))),root=path.join(parent,path.basename(destination));
 demand(!contains(origin,root)&&!contains(root,origin)&&!fs.existsSync(root),'Cutover requires a new location outside source');
 assertOutsideGitMetadata(origin,root);
 fs.mkdirSync(root,{mode:0o700});
 const initial={schema:'asc-v05-transition/v1',state:'preparing',source:origin,sourceHead:inspection.head,
  selection:'legacy',legacyEvidenceImported:false,cutoverPlanDigest:hash(JSON.stringify(plan))};
 writeManifest(root,initial);
 const candidate=cloneSource(origin,path.join(root,'project'),inspection.head);
 for(const item of replacements){
  const file=path.join(candidate,item.path),st=fs.lstatSync(file);
  demand(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&hash(fs.readFileSync(file))===item.beforeSha256,'Cutover preimage changed');
  fs.writeFileSync(file,item.content);
 }
 const after=inspectMigration(origin);
 demand(after.head===inspection.head&&after.blockers.every(b=>['manifest-policy-cutover-required','migration-execution-not-performed'].includes(b)),'Legacy source changed during cutover');
 const final={...initial,state:'prepared',selection:'v05-configuration-candidate',
  configurationDecisions:plan.files.map(item=>({path:item.path,action:item.action,beforeSha256:item.beforeSha256,
   afterSha256:item.action==='replace'?hash(item.content):item.beforeSha256})),
  needsIndependentReview:true,needsFreshVerification:true};
 writeManifest(root,final);return {...final,candidate};
}

/** Git identifies the work location; no reservation or claim of exclusivity. */
export function assertWorkLocation(directory,mode='worktree'){
 demand(['worktree','isolated-clone'].includes(mode),'Unknown workspace mode');
 const root=fs.realpathSync.native(directory);
 demand(gitPath(root,'rev-parse','--show-toplevel')===root,'Repository root required');
 const metadata=gitPath(root,'rev-parse','--absolute-git-dir');
 const common=gitPath(root,'rev-parse','--path-format=absolute','--git-common-dir');
 if(mode==='worktree')demand(metadata!==common,'Use a dedicated Git worktree, or explicitly select isolated-clone');
 else demand(metadata===common&&metadata===fs.realpathSync.native(path.join(root,'.git'))&&fs.lstatSync(metadata).isDirectory(),'Independent clone required');
 return {repo:root,mode};
}

/** Explain a read-only Git common directory without building a shell command (#1730). */
export function gitMetadataNotWritableMessage(common,code){
 // JSON string escapes are valid TOML basic-string escapes, so Windows paths and quotes stay parseable.
 return `Git metadata is not writable: ${common} (${code}). worktree-create writes the new branch and worktree record there. `+
  'A Host sandbox, file permissions or a read-only mount can cause this. In a Codex workspace-write sandbox .git stays read-only; '+
  `the user can start Codex at the repository root (the main worktree, the first entry of git worktree list) with the setting sandbox_workspace_write.writable_roots = ${JSON.stringify([common])} `+
  '(passed with -c or in config.toml). This lets the Agent change refs, hooks, config and every worktree and branch of this clone. '+
  'An Agent must not widen its own sandbox or permissions; ask the user to decide. See v05/USAGE.md.';
}

/**
 * Fail before any side effect when the Git common directory is not writable, as under
 * Codex workspace-write, which keeps .git read-only even inside a writable root (#1730).
 * Git itself would fail later with a lock error and leave an empty .worktrees behind.
 */
function assertGitMetadataWritable(origin){
 const common=gitPath(origin,'rev-parse','--path-format=absolute','--git-common-dir');
 const probe=path.join(common,`asc-write-probe-${process.pid}-${randomUUID()}`);
 let fd;
 try{fd=fs.openSync(probe,'wx');}catch(error){
  if(!['EPERM','EACCES','EROFS'].includes(error?.code))throw error;
  throw Object.assign(Error(gitMetadataNotWritableMessage(common,error.code)),{cause:error,code:'ASC_GIT_METADATA_NOT_WRITABLE'});
 }
 let closeError;try{fs.closeSync(fd);}catch(error){closeError=error;}
 try{fs.unlinkSync(probe);}catch(error){throw Object.assign(Error(`Remove the Git metadata write probe left at ${probe} (${error.code})`),{cause:error});}
 if(closeError)throw closeError;
 return common;
}

/** Explain a read-only `<git-common-dir>/worktrees` without Git's own words (#1861, #1734). */
export function gitWorktreesNotWritableMessage(records,code){
 return `Git worktree records are not writable: ${records} (${code}). worktree-create records the new worktree there; `+
  'Git would create the branch and then stop, leaving the branch behind. A Host sandbox, file permissions or a read-only mount can cause this. '+
  'The Bash sandbox of Claude Code keeps .git/worktrees read-only, and sandbox.filesystem.allowWrite does not lift it. '+
  'The user can run this worktree-create in their own terminal, outside the sandbox, and then start Claude Code in the created worktree '+
  '(a session started at the repository root cannot commit there). '+
  'An Agent must not widen its own sandbox or permissions; ask the user to decide. See v05/USAGE.md.';
}

/**
 * Fail before any side effect when `<git-common-dir>/worktrees` cannot take a new worktree record. The Bash sandbox
 * of Claude Code 2.1.323 lets a command write the common directory itself but not this subdirectory; `git worktree add -b`
 * then creates the branch and fails with exit status 128 (#1861). A missing directory is created; it is removed again
 * only when the check stops creation. After a passed check it stays, because `git worktree add` needs it next, and
 * removing it could race another creation that has just found it (Git ignores an empty one).
 */
function assertGitWorktreesWritable(common){
 const records=path.join(common,'worktrees'),probe=path.join(records,`asc-write-probe-${process.pid}-${randomUUID()}`);
 let createdRecords=false;
 const makeRecords=()=>{try{fs.mkdirSync(records);createdRecords=true;}catch(error){if(error?.code!=='EEXIST')denied(error);}};
 const refused=code=>['EPERM','EACCES','EROFS'].includes(code);
 // A directory that is no longer empty (another worktree was recorded meanwhile) stays. A refused removal is only
 // reported, so that the explanation of the refused check is not replaced by the raw error of the cleanup.
 const removeRecords=()=>{if(createdRecords)try{fs.rmdirSync(records);}catch(error){if(refused(error?.code))return error.code;if(!['ENOTEMPTY','EEXIST','ENOENT'].includes(error?.code))throw error;}return null;};
 const denied=error=>{
  const left=removeRecords();
  if(!refused(error?.code))throw error;
  throw Object.assign(Error(gitWorktreesNotWritableMessage(records,error.code)+(left?` The empty ${records} made by this check could not be removed (${left}); Git ignores it.`:'')),{cause:error,code:'ASC_GIT_WORKTREES_NOT_WRITABLE'});
 };
 makeRecords();
 // Another check that created the directory may have removed it between the two steps; make it once more.
 try{fs.mkdirSync(probe);}catch(error){if(error?.code!=='ENOENT')denied(error);makeRecords();try{fs.mkdirSync(probe);}catch(again){denied(again);}}
 try{fs.rmdirSync(probe);}catch(error){
  throw Object.assign(Error(`Remove the Git worktree records write probe left at ${probe} (${error.code}). `+
   'It holds no worktree record and Git ignores it; delete the empty directory, or run git worktree prune.'),{cause:error});
 }
}

// The smaller of the macOS and Linux limits, so a link the OS would refuse stops before anything is created.
const SYMLINK_MODE='120000',GITLINK_MODE='160000',SYMLINK_HOPS=32,SYMLINK_TARGET_BYTES=1023;
/**
 * A deliberately broad folding: compatibility normalization, per-character case folding through both directions
 * (so `ſ` meets `s` and `ς` meets `σ`) and no default-ignorable code points. It only finds candidates; a target that
 * reaches an entry through folding but not by its exact spelling is refused, so the walk never depends on how a
 * particular file system folds names.
 */
const foldCharacter=c=>{for(let i=0;i<8;i++){const next=c.toUpperCase().toLowerCase();if(next===c)return c;c=next;}return c;};
const portableKey=name=>[...name.normalize('NFKC').replace(/\p{Default_Ignorable_Code_Point}/gu,'')].map(foldCharacter).join('').normalize('NFKC');

/** Name a tree entry worktree-create still refuses and what the user can do (#1972). */
export function unsupportedWorktreeEntryMessage(name,mode,kind){
 return `Unsupported source type at ${JSON.stringify(name)} (mode ${mode}, ${kind}). worktree-create materializes regular files (100644, 100755), `+
  'symlinks (120000) and submodules (160000, as an empty directory). Replace or remove this entry in a commit, or choose another base.';
}

/** Explain a symlink that worktree-create refuses (#1972). */
export function refusedSymlinkMessage(name,target,reason){
 return `Symlink ${JSON.stringify(name)} -> ${JSON.stringify(target)} is refused: ${reason}. `+
  'worktree-create keeps a symlink only when it resolves inside the new worktree, because a write through a link that leaves it '+
  'would change files the Git diff of the worktree does not show. Point the link at a path inside the repository with a relative, '+
  'portable target (/-separated, spelled exactly as the tree spells it). See v05/USAGE.md.';
}

/** Read symlink targets from immutable blobs; targets are UTF-8 paths without NUL. */
function symlinkTargets(reader,links){
 if(links.length&&process.platform==='win32')throw Error(refusedSymlinkMessage(links[0].name,'',
  'worktree-create does not create symlinks on Windows yet, where targets resolve with \\, drive letters and short names. Nothing was created; use WSL, or a checkout without symlinks'));
 for(const {name,size} of links)demand(size>0&&size<=SYMLINK_TARGET_BYTES,`Symlink ${JSON.stringify(name)} is refused: its target must be 1 to ${SYMLINK_TARGET_BYTES} bytes, the limit of the file systems worktree-create supports. Nothing was created; shorten the target in a commit.`);
 const read=reader.readBlobs(links);
 return links.map(({name})=>{const bytes=read.get(name).bytes,target=bytes.toString('utf8');
  demand(Buffer.from(target,'utf8').equals(bytes)&&!target.includes('\0'),refusedSymlinkMessage(name,target,'the target is not a UTF-8 path. Nothing was created'));
  return {name,target};});
}

/**
 * Refuse symlinks that leave the worktree, reach Git metadata, loop or depend on name folding, and paths that a link
 * could alias (#1972). Resolution follows the links of the tree component by component, as the operating system
 * would, so `..` after a link is applied to the link target, not to the link's own directory.
 */
export function assertSymlinksStayInside(names,targets){
 const entryKeys=new Map(),linkByKey=new Map();
 for(const name of names){const parts=name.split('/');for(let i=1;i<=parts.length;i++){const sub=parts.slice(0,i).join('/'),key=portableKey(sub);if(!entryKeys.has(key))entryKeys.set(key,new Set());entryKeys.get(key).add(sub);}}
 for(const link of targets){const key=portableKey(link.name),other=linkByKey.get(key);
  demand(!other,`Symlinks ${JSON.stringify(other?.name)} and ${JSON.stringify(link.name)} have names that a file system may treat as one (case or Unicode folding). Nothing was created; rename one of them in a commit.`);
  linkByKey.set(key,link);}
 for(const name of names){const parts=name.split('/');
  for(let i=1;i<parts.length;i++){const link=linkByKey.get(portableKey(parts.slice(0,i).join('/')));
   demand(!link,`Source path ${JSON.stringify(name)} lies under symlink ${JSON.stringify(link?.name)} once case and Unicode folding are applied. `+
    'A file system that folds names would write it through the link. Nothing was created; rename one of them in a commit.');}}
 for(const {name,target} of targets){let hops=0;
  const refuse=reason=>refusedSymlinkMessage(name,target,`${reason}. Nothing was created`);
  const walk=(from,text)=>{
   demand(!text.startsWith('/'),refuse('the target is an absolute path'));
   let parts=from;
   for(const component of text.split('/')){
    if(component===''||component==='.')continue;
    if(component==='..'){demand(parts.length>0,refuse('it resolves outside the worktree'));parts=parts.slice(0,-1);continue;}
    // The component rules of safeName: no \ or :, no trailing dot or space, no device names; plus 8.3 short names.
    demand(!component.includes('\\')&&!component.includes(':')&&!/[. ]$/.test(component)&&!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(component)&&!/~\d/.test(component),
     refuse(`the target component ${JSON.stringify(component)} is not portable`));
    demand(portableKey(component)!=='.git',refuse('it reaches Git metadata (.git)'));
    const next=[...parts,component],spelled=next.join('/'),key=portableKey(spelled),known=entryKeys.get(key);
    demand(known===undefined||known.has(spelled),refuse(`it names ${JSON.stringify([...known??[]][0])} with another spelling, which file systems resolve differently`));
    const link=linkByKey.get(key);
    if(!link){parts=next;continue;}
    demand(++hops<=SYMLINK_HOPS,refuse(`it does not resolve within ${SYMLINK_HOPS} links (a loop)`));
    parts=walk(link.name.split('/').slice(0,-1),link.target);
   }
   return parts;
  };
  walk(name.split('/').slice(0,-1),target);
 }
}

/**
 * After creation, resolve each link again with the file system itself: lstat decides which components are links,
 * with the folding of the actual file system. Components that do not exist are applied lexically (#1972).
 * The directory of each link is resolved the same way, so the check does not rely on the creation order. It guards the
 * walk above for name mappings that walk cannot know, such as those of a network file system.
 */
export function assertCreatedLinksStayInside(root,targets){
 const gitFile=fs.lstatSync(path.join(root,'.git'));
 for(const {name,target} of targets){let hops=0;
  const walk=(from,text)=>{
   demand(!path.isAbsolute(text),refusedSymlinkMessage(name,target,'the target is an absolute path'));
   let parts=from;
   for(const component of text.split(/[\\/]/)){
    if(component===''||component==='.')continue;
    if(component==='..'){demand(parts.length>0,refusedSymlinkMessage(name,target,'it resolves outside the worktree on this file system'));parts=parts.slice(0,-1);continue;}
    const file=path.join(root,...parts,component);let stat;
    try{stat=fs.lstatSync(file);}catch(error){if(!['ENOENT','ENOTDIR'].includes(error?.code))throw error;parts=[...parts,component];continue;}
    demand(!(parts.length===0&&stat.dev===gitFile.dev&&stat.ino===gitFile.ino),refusedSymlinkMessage(name,target,'it reaches Git metadata (.git) on this file system'));
    if(!stat.isSymbolicLink()){parts=[...parts,component];continue;}
    demand(++hops<=SYMLINK_HOPS,refusedSymlinkMessage(name,target,`it does not resolve within ${SYMLINK_HOPS} links (a loop)`));
    parts=walk(path.relative(root,path.dirname(file)).split(path.sep).filter(Boolean),fs.readlinkSync(file));
   }
   return parts;
  };
  walk(walk([],name.split('/').slice(0,-1).join('/')),target);
 }
}

/**
 * Record the stat data of the files just written in the index that read-tree left without it, so that the first
 * `git status` compares stat data instead of reading and hashing every file again, as after git checkout (#2013).
 * It is what that first `git status` would do, done once here, with one difference: no filter driver runs. Every
 * configured driver is set to no command, so each file is hashed as written, which is the blob itself, and no
 * command from the configuration runs; hooks and fsmonitor are already off in gitOutput. update-index only writes
 * the index, never a file of the worktree. The index of read-tree stays correct without the stat data, so a failure
 * (for example a timeout on a very large repository) leaves the worktree as before this step instead of failing it,
 * and is reported as indexStat "skipped" with the reason: the Git command (config or update-index) and how it failed.
 * Git's stderr is left out, as everywhere in gitOutput. A clean filter that would change a blob is not consulted, so
 * such a file shows as clean until it changes (the blob bytes are on disk either way).
 */
function refreshIndexStat(destination){
 let step='config';
 try{
  const names=new Set();
  for(const key of git(destination,'config','--list','--name-only','-z').toString().split('\0')){
   const match=/^filter\.(.+)\.[^.]+$/s.exec(key);if(match)names.add(match[1]);
  }
  const config={};
  for(const name of names)Object.assign(config,{[`filter.${name}.clean`]:'',[`filter.${name}.smudge`]:'',[`filter.${name}.process`]:'',[`filter.${name}.required`]:'false'});
  step='update-index';gitOutput(destination,['update-index','-q','--refresh'],'ignore',undefined,config);
  return {indexStat:'refreshed'};
 }catch(error){
  // The first git status then hashes the files, as before #2013.
  return {indexStat:'skipped',indexStatReason:`git ${step}: ${error?.message??error}; the first git status reads every file once`};
 }
}

export const WORKTREES_EXCLUDE_LINE='/.worktrees/';
/**
 * Keep .worktrees out of git status of the checkout it is in (#2196) without changing a tracked file: one line in
 * <git-common-dir>/info/exclude, which is local to this clone and applies at the root of each of its worktrees.
 * Nothing is added when a rule already ignores .worktrees. Fail-open: a refused write leaves the creation going and
 * is reported, because the worktree itself is still correct.
 */
export function excludeWorktrees(origin,common){
 const file=path.join(common,'info','exclude');
 try{
  const ignored=(config)=>{const check=gitRun(origin,['check-ignore','-q','--','.worktrees/'],'pipe',undefined,config);
   if(!check.error&&[0,1].includes(check.status))return check.status===0;
   throw Error(gitFailureMessage('git check-ignore failed',check,MIGRATION_GIT_TIMEOUT_MILLISECONDS));};
  if(ignored())return {worktreesExclude:'already-ignored'};
  const overridden={worktreesExclude:'overridden',worktreesExcludeFile:file,worktreesExcludeReason:'A ! rule of the project (in .gitignore or info/exclude) '+
   `includes .worktrees again, so ${WORKTREES_EXCLUDE_LINE} would have no effect and is not added; git status of this checkout can list .worktrees/`};
  // Try the line first from the lowest-ranked exclude source: when a ! rule of the project outranks it, the user chose to see
  // .worktrees, and the line is never written (nor written again after the user removed it).
  const probe=fs.mkdtempSync(path.join(os.tmpdir(),'asc-worktrees-exclude-'));
  let effective;try{const rules=path.join(probe,'exclude');fs.writeFileSync(rules,WORKTREES_EXCLUDE_LINE+'\n');effective=ignored({'core.excludesFile':rules});}
  finally{fs.rmSync(probe,{recursive:true,force:true});}
  if(!effective)return overridden;
  let text='';try{text=fs.readFileSync(file,'utf8');}catch(error){if(error?.code!=='ENOENT')throw error;}
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.appendFileSync(file,(text&&!text.endsWith('\n')?'\n':'')+WORKTREES_EXCLUDE_LINE+'\n');
  return ignored()?{worktreesExclude:'added',worktreesExcludeFile:file}:overridden;
 }catch(error){
  return {worktreesExclude:'skipped',worktreesExcludeFile:file,worktreesExcludeReason:`${error?.message??error}. The worktree is created; `+
   `git status of this checkout can list .worktrees/ until ${WORKTREES_EXCLUDE_LINE} is added to ${file} (local, never committed). Do not git add .worktrees.`};
 }
}

/**
 * The main worktree of the clone (the first entry of git worktree list), or null when it is bare or cannot be read (#2254).
 * Called after the worktree exists, so it never throws: the guidance is left out instead.
 */
function mainWorktree(root){
 try{
  const [first='']=String(git(root,'worktree','list','--porcelain','-z')).split('\0\0');
  const lines=first.split('\0');
  if(!lines[0].startsWith('worktree ')||lines.includes('bare'))return null;
  return fs.realpathSync.native(lines[0].slice('worktree '.length));
 }catch{return null;}
}

/** Create, never repurpose, an owner-requested linked worktree. No checkout filters. */
// #2379: issue null is a work without an Issue: `<YYYYMMDD_HHMMSS>-<slug>` and `<type>/<slug>` (`<type>/<YYYYMMDD_HHMMSS>-<slug>` if taken),
// made here like any other so that the start of the work is recorded (review-run takes its request from the conversation).
export function createWorktree(source,{issue,slug,type='feature',base='HEAD'}={}){
 demand(issue===null||(Number.isSafeInteger(issue)&&issue>0),'Positive Issue number required (or none for a work without an Issue)');
 demand(typeof slug==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)&&slug.length<=80,'Portable worktree slug required: lowercase letters and digits, single hyphens between them, at most 80 characters');
 // #2728: a slug like `404-page` would make `<type>/404-page`, which reads as Issue #404 (resume-context ISSUE_BRANCH).
 demand(issue!==null||!/^\d+-/.test(slug),'A slug without an Issue must not start with digits and a hyphen (it reads as an Issue number): start it with a word');
 demand(['feature','fix','refactor','test','docs','chore'].includes(type),`Unsupported standard branch type ${JSON.stringify(type)}: use feature, fix, refactor, test, docs or chore`);
 demand(typeof base==='string'&&base&&!base.startsWith('-'),'Explicit base revision required');
 const origin=fs.realpathSync.native(source);
 demand(gitPath(origin,'rev-parse','--show-toplevel')===origin,'Repository root required');
 const head=git(origin,'rev-parse','--verify',`${base}^{commit}`).toString().trim(),name=issue===null?slug:`${issue}-${slug}`;
 const now=new Date(),pad=x=>String(x).padStart(2,'0');
 const timestamp=`${now.getFullYear()}${pad(now.getMonth()+1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
 const common=assertGitMetadataWritable(origin);assertGitWorktreesWritable(common);
 const taken=ref=>Boolean(git(origin,'for-each-ref','--format=%(refname)',`refs/heads/${ref}`).toString().trim());
 // #2728: a work without an Issue never stops to ask for a name: a taken `<type>/<slug>` gets the worktree's time.
 let branch=`${type}/${name}`;git(origin,'check-ref-format','--branch',branch);
 if(issue===null&&taken(branch))branch=`${type}/${timestamp}-${slug}`;
 demand(!taken(branch),issue===null?'Work branch already exists; run worktree-create again in a second':'Work branch already exists; choose a distinct slug');
 // Worktree materialization is not an Agent snapshot: validate metadata, then stream
 // immutable Git blobs to disk without source/token byte limits or checkout filters.
 // Symlinks and submodules are materialized as git checkout would (#1972), within the limits below.
 const entries=git(origin,'ls-tree','-rlz','--full-tree',head).toString().split('\0').filter(Boolean),names=new Set();
 const blobs=[],links=[],gitlinks=[];
 for(const entry of entries){const tab=entry.indexOf('\t'),name=entry.slice(tab+1),fields=entry.slice(0,tab).trim().split(/ +/),[mode,kind,oid,sizeText]=fields;safeName(name);
  demand(!names.has(name.toLowerCase()),'Case-aliased source');names.add(name.toLowerCase());
  demand(fields.length===4&&/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(oid),`Unsupported source type at ${JSON.stringify(name)}: malformed Git tree entry`);
  if(mode===GITLINK_MODE&&kind==='commit'){gitlinks.push(name);continue;}
  demand(kind==='blob'&&['100644','100755',SYMLINK_MODE].includes(mode),unsupportedWorktreeEntryMessage(name,mode,kind));
  const size=Number(sizeText);demand(/^\d+$/.test(sizeText)&&Number.isSafeInteger(size)&&size>=0,'Invalid source byte size');
  (mode===SYMLINK_MODE?links:blobs).push({name,mode,oid,size});}
 const reader=Object.assign(Object.create(Controller.prototype),{repo:origin,
  gitOutput(input,args,output='pipe'){return gitOutput(origin,args,output,input);}});
 // Read and check every symlink target before the branch or worktree exists, so a refused link leaves nothing behind.
 const targets=symlinkTargets(reader,links);
 assertSymlinksStayInside([...blobs.map(b=>b.name),...links.map(l=>l.name),...gitlinks],targets);
 const parent=path.join(origin,'.worktrees');
 try{const st=fs.lstatSync(parent);demand(st.isDirectory()&&!st.isSymbolicLink(),'Worktree parent must be a real directory');}catch(error){if(error.code!=='ENOENT')throw error;fs.mkdirSync(parent);}
 demand(fs.realpathSync.native(parent)===parent,'Worktree parent alias forbidden');
 const exclude=excludeWorktrees(origin,common);
 const destination=path.join(parent,`${timestamp}-${name}`);
 try{fs.lstatSync(destination);throw Error('Worktree destination already exists');}catch(error){if(error.code!=='ENOENT')throw error;}
 git(origin,'worktree','add','--no-checkout','-b',branch,'--',destination,head);
 // An interrupted creation is retained for inspection, never silently deleted/reset.
 // Reuse validated batch framing for small blobs; stream large assets directly
 // to disk so the batch size never becomes a repository/file limit.
 reader.readBlobs(blobs.filter(blob=>blob.size<=SOURCE_BATCH_BYTES),(name,{mode,bytes})=>{
  const file=path.join(destination,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes,{flag:'wx',mode:mode==='100755'?0o755:0o644});
 });
 for(const {name,mode,oid,size} of blobs.filter(blob=>blob.size>SOURCE_BATCH_BYTES)){
  const file=path.join(destination,name);fs.mkdirSync(path.dirname(file),{recursive:true});const fd=fs.openSync(file,'wx',mode==='100755'?0o755:0o644);
  try{gitOutput(origin,['cat-file','blob',oid],fd);}finally{fs.closeSync(fd);}demand(fs.statSync(file).size===size,'Truncated worktree blob');
 }
 // A submodule is an empty directory, as git checkout leaves an uninitialized one.
 for(const name of gitlinks)fs.mkdirSync(path.join(destination,name),{recursive:true});
 // Symlinks come last, after every directory they need exists: no write or mkdir of this creation can then pass
 // through a link, whatever case or Unicode aliasing the file system applies.
 for(const {name} of targets)fs.mkdirSync(path.dirname(path.join(destination,name)),{recursive:true});
 try{
  for(const {name,target} of targets){
   try{fs.symlinkSync(target,path.join(destination,name));}
   catch(error){throw Object.assign(Error(`Create symlink ${JSON.stringify(name)} -> ${JSON.stringify(target)} in ${destination} (${error.code}).`),{cause:error});}
  }
  assertCreatedLinksStayInside(destination,targets);
 }catch(error){
  // Never leave a link that may escape, whichever step failed; the rest of the partly created worktree is kept for
  // inspection. Only symbolic links are removed: under name folding a path may now denote a directory or file.
  const left=[];
  for(const {name} of targets){const file=path.join(destination,name);
   try{if(fs.lstatSync(file).isSymbolicLink())fs.unlinkSync(file);}catch(cleanup){if(cleanup?.code!=='ENOENT')left.push(`${JSON.stringify(name)} (${cleanup?.code??cleanup})`);}}
  const removal=left.length?` These symlinks could not be removed; delete them before using the worktree: ${left.join(', ')}.`:' The symlinks were removed again.';
  throw Object.assign(Error(`${error.message}${removal} The partly created worktree ${destination} and branch ${branch} are kept for inspection.`),{cause:error});
 }
 git(destination,'read-tree',head);
 const indexStat=refreshIndexStat(destination);
 // #2254: the main worktree and the Git common directory, for the commit guidance under a parent Codex sandbox (createdView).
 // origin may be a linked worktree, where a Codex launch cannot commit; null when the main worktree is bare.
 return {...assertWorkLocation(destination),branch,base:head,issue,slug,...indexStat,...exclude,repositoryRoot:mainWorktree(origin),gitCommonDir:common};
}
