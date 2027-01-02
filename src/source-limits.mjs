import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {AsyncLocalStorage} from 'node:async_hooks';
/* Git batch size is an I/O chunk, not a repository or individual file limit. */
export const SOURCE_BATCH_BYTES=12_000_000;

/* Bounds of one local Git child (no prompt, hook or network) and how a bounded child failed.
   They live here because a new runtime file needs a staged package inventory change (#1679, #1685). */
/* No call has been observed near this limit; a longer one does not cure the stdin hang of #1682. */
export const LOCAL_GIT_TIMEOUT_MILLISECONDS=20000;
/* Null device for Git config, hooks and attributes paths given to local Git children (#1711). */
export const GIT_NULL_DEVICE=process.platform==='win32'?'NUL':'/dev/null';
/** #2864: how every diff that gives or decides the change under review shows a submodule: as Git does with no setting
 * (a new gitlink commit, and `-dirty` for changed tracked files inside), whatever diff.ignoreSubmodules or
 * submodule.<name>.ignore (.git/config or .gitmodules) says. Only an option on the command line overrides both; `-c
 * diff.ignoreSubmodules=none` does not override submodule.<name>.ignore (measured with Git 2.50). `untracked` and not
 * `none`: with no setting Git does not mark a submodule whose only change is untracked files, which the parent cannot
 * commit, so a repository without the settings gets the same diff as before. */
export const DIFF_SUBMODULES='--ignore-submodules=untracked';
/** Git without inherited routing/config overrides, hooks, global or system attributes or config, or the user's home:
 * the leading options and the environment. Repository-local configuration and .gitattributes still apply. Shared by
 * host-session (the review diff) and risk-check (localFiles), so both read the same change the same way (#2179). */
export const ISOLATED_GIT_ARGS=['-c','core.fsmonitor=false','-c',`core.hooksPath=${GIT_NULL_DEVICE}`,'-c',`core.attributesFile=${GIT_NULL_DEVICE}`,'-c',`core.excludesFile=${GIT_NULL_DEVICE}`];
export function isolatedGitEnv(){
 const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^(?:GIT_|HOME$|XDG_CONFIG_HOME$)/i.test(key)));
 return Object.assign(env,{HOME:os.tmpdir(),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:GIT_NULL_DEVICE,GIT_ATTR_NOSYSTEM:'1',GIT_TERMINAL_PROMPT:'0',GIT_NO_LAZY_FETCH:'1',GIT_NO_REPLACE_OBJECTS:'1'});
}
/** A path Git printed on one line: strip only its line ending, since a path may end with a space (#1731). */
export function gitPathOutput(output){return String(output).replace(process.platform==='win32'?/\r?\n$/:/\n$/,'');}
/** Git's administrative reference files accept CRLF on every platform. */
export function gitPathFile(contents){return String(contents).replace(/\r?\n$/,'');}

/* #2421: one review-run asked Git the same question thousands of times (2,156 Git children in one test, 290 of them for
   the same common directory). Three kinds of answer are reused; every other read still runs Git each time, so a check that
   reads HEAD, the index, a branch or the review records again to see a concurrent change keeps seeing it.
   1. Where a checkout's Git files are (REPOSITORY_PATH_QUERIES): fixed while the same `.git` stays at the same place. The
      answer is kept for the process, keyed by the real path of the directory and the identity of the `.git` that Git
      finds from it (and, for a linked worktree, of the directory its `.git` file names). A moved, removed or recreated
      worktree has another key and is asked again. The key also holds the identity and change times of the repository's
      configuration files, since core.worktree moves the top level (CodeRabbit on #2423). A `.git` directory that is not
      a Git directory (Git looks past it to a parent) keeps nothing. Only a successful answer is kept.
   2. What only full object ids decide (objectQuery): the merge base of two commits and whether one is an ancestor of
      the other, and the tree of a commit (#2504; only a found tree is kept). Which paths differ between two commits is
      not kept: configuration (diff.ignoreSubmodules) changes it (CodeRabbit on #2423), so it is reused only inside one
      read pass. Nor is `git show` of a commit: configuration (log.showSignature) adds to what it prints. A commit id fixes its whole
      history, so the answer is kept for the process and the repository (keyed as in 1), only with replace objects off.
      Names and HEAD are never in such a question; an answer that could not be computed is not kept. A shallow clone or
      grafts cut that history, and another process may deepen it during a run, so there nothing is kept (cutHistory).
   3. Anything read twice inside one synchronous read pass (oneGitReadPass): one judgement that reads the same state
      several times reads it once, as if it had been read at the start of the pass. No pass spans an await, so none spans
      a Host run, and nothing in a pass writes. A read that failed to run (timeout, buffer) is not kept.
   4. #2919: a blob read by its full id (`cat-file blob <id>`) again within one call of review-run, host-session or
      risk-check (oneGitInvocation). One review-run read the base's light-path.json 9 to 14 times, two Git children
      each. Only a successful answer is kept, and only for that call: a blob another process adds, removes or replaces
      (`git replace`, which this read still honours as `git show` did) during the call is seen by the next call. A name
      is never in such a question; what a call keeps of a name is only where it first read the base's configuration
      (pinnedInCall, in risk-check's localConfig). */
const REPOSITORY_PATH_QUERIES=new Set([['rev-parse','--path-format=absolute','--git-common-dir'],['rev-parse','--absolute-git-dir'],['rev-parse','--show-toplevel'],['rev-parse','--show-prefix']].map(args=>args.join('\0')));
const repositoryPaths=new Map();
const OID=/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
function objectQuery(args,options){
 const own=args[0]==='--no-replace-objects'?args.slice(1):args;
 if(options?.isolated!==true&&own===args)return false;
 return own[0]==='merge-base'&&(own.length===3&&OID.test(own[1])&&OID.test(own[2])||own.length===4&&own[1]==='--is-ancestor'&&OID.test(own[2])&&OID.test(own[3]))
  // #2504: a commit's tree is fixed by its id.
  ||own.length===3&&own[0]==='rev-parse'&&own[1]==='--verify'&&OID_TREE.test(own[2])
  // #2919: so is whether a commit id names a commit (host-session's diff asks it of the base it resolved before).
  ||own.length===4&&own[0]==='rev-parse'&&own[1]==='--verify'&&own[2]==='--quiet'&&OID_COMMIT.test(own[3]);
}
const OID_TREE=/^(?:[0-9a-f]{40}|[0-9a-f]{64})\^\{tree\}$/,OID_COMMIT=/^(?:[0-9a-f]{40}|[0-9a-f]{64})\^\{commit\}$/;
// #2919 (4 above): a blob by its id.
function fixedObjectRead(args){
 const own=args[0]==='--no-replace-objects'?args.slice(1):args;
 return own.length===3&&own[0]==='cat-file'&&own[1]==='blob'&&OID.test(own[2]);
}
const invocation=new AsyncLocalStorage();
/** Run `call` (a review-run, host-session or risk-check, sync or async) as one call for 4 above; a nested call joins it. */
export function oneGitInvocation(call){return invocation.getStore()?call():invocation.run(new Map(),call);}
/** Inside one call, the value `read()` gave the first time for `key` (kept only when it is not undefined); outside a
 * call, undefined without reading. #2919: where a call reads the base's configuration (risk-check's localConfig), as
 * host-session's diff resolves its base once at preparation. */
export function pinnedInCall(key,read){
 const store=invocation.getStore();if(!store)return undefined;
 const at=JSON.stringify(['pinned',key]);if(store.has(at))return store.get(at);
 const value=read();if(value!==undefined)store.set(at,value);
 return value;
}
let readPass=null;
const identity=stat=>`${stat.dev}:${stat.ino}:${stat.birthtimeNs}`;
/** Whether `dir` is a Git directory as Git's discovery takes one: a HEAD Git accepts (a symbolic ref under refs/ or a full
 * object id), and objects and refs directories here or in the common directory its commondir names. Git looks past any
 * other directory to a parent, so nothing is kept for it (CodeRabbit on #2507). A HEAD that is a link is not read here. */
const VALID_HEAD=/^(?:ref: refs\/[^\n]+|[0-9a-f]{40}|[0-9a-f]{64})\r?\n?$/;
function gitDirectory(dir){
 try{
  if(!fs.lstatSync(path.join(dir,'HEAD')).isFile()||!VALID_HEAD.test(fs.readFileSync(path.join(dir,'HEAD'),'utf8')))return false;
  let common=dir;
  try{common=path.resolve(dir,gitPathFile(fs.readFileSync(path.join(dir,'commondir'),'utf8')));}catch(error){if(error.code!=='ENOENT')return false;}
  return fs.statSync(path.join(common,'objects')).isDirectory()&&fs.statSync(path.join(common,'refs')).isDirectory();
 }catch{return false;}
}
/** The identity, change times and size of the configuration files of Git directory `gitDir` (its common config and its
 * config.worktree), or null when they cannot be read: a changed configuration gives another mark. */
function configMark(gitDir){
 let common=gitDir;
 try{common=path.resolve(gitDir,gitPathFile(fs.readFileSync(path.join(gitDir,'commondir'),'utf8')));}catch(error){if(error.code!=='ENOENT')return null;}
 const marks=[];
 for(const file of [path.join(common,'config'),path.join(gitDir,'config.worktree')]){
  try{const stat=fs.statSync(file,{bigint:true});marks.push(`${identity(stat)}:${stat.mtimeNs}:${stat.ctimeNs}:${stat.size}`);}
  catch(error){if(error.code!=='ENOENT'&&error.code!=='ENOTDIR')return null;marks.push('-');}
 }
 return marks.join('|');
}
/** The real path of `directory` and the identity of the `.git` Git discovers from it, or null when that is not plain. */
function checkoutMark(directory){
 let current;try{current=fs.realpathSync(directory);}catch{return null;}
 const mark=[current];
 for(;;){
  const dotGit=path.join(current,'.git');let stat=null;
  try{stat=fs.lstatSync(dotGit,{bigint:true});}catch(error){if(error.code!=='ENOENT'&&error.code!=='ENOTDIR')return null;}
  if(stat?.isDirectory()){
   // Git looks past a `.git` directory that is no Git directory (empty, say); rather than follow it, keep nothing.
   if(!gitDirectory(dotGit))return null;
   const config=configMark(dotGit);if(config===null)return null;
   mark.push(current,`${identity(stat)}|${config}`);return mark.join('\0');
  }
  if(stat?.isFile()){
   let text,linked,config;try{text=fs.readFileSync(dotGit,'utf8');const gitDir=/^gitdir: (.+?)\r?$/m.exec(text)?.[1];if(!gitDir)return null;linked=fs.statSync(path.resolve(current,gitDir),{bigint:true});config=configMark(path.resolve(current,gitDir));}catch{return null;}
   if(config===null)return null;
   mark.push(current,identity(stat),text,`${identity(linked)}|${config}`);return mark.join('\0');
  }
  if(stat)return null;
  // A Git directory itself (bare, or inside .git) is not a checkout.
  if(fs.existsSync(path.join(current,'HEAD'))&&fs.existsSync(path.join(current,'objects')))return null;
  const parent=path.dirname(current);if(parent===current)return null;current=parent;
 }
}
/* #2504: run in a Git directory itself (the `.git` of a checkout, or a bare repository), Git finds that directory, so
   where it is (--absolute-git-dir) and its common directory (--git-common-dir) are fixed while the same directory, with
   the same commondir file, stays at the same place. A directory that holds a `.git` is a checkout's (checkoutMark). */
const GIT_DIRECTORY_QUERIES=new Set([['rev-parse','--path-format=absolute','--git-common-dir'],['rev-parse','--absolute-git-dir']].map(args=>args.join('\0')));
// Only a directory Git takes as a Git directory (gitDirectory).
function gitDirectoryMark(directory){
 try{
  const real=fs.realpathSync(directory);
  if(fs.existsSync(path.join(real,'.git'))||!gitDirectory(real))return null;
  let text='-',common=real;
  try{text=fs.readFileSync(path.join(real,'commondir'),'utf8');common=fs.realpathSync(path.resolve(real,gitPathFile(text)));}catch(error){if(error.code!=='ENOENT'||text!=='-')return null;}
  // The common directory is named by its real path, so a commondir whose link now leads elsewhere gives another mark. Its
  // configuration files are in it as in checkoutMark: a configuration Git refuses (an unknown extension) fails the question.
  const config=configMark(real);if(config===null)return null;
  return `git directory\0${real}\0${identity(fs.statSync(real,{bigint:true}))}\0${text}\0${common}\0${identity(fs.statSync(common,{bigint:true}))}\0${config}`;
 }catch{return null;}
}
/** The checkout of `directory` (checkoutMark), or a Git directory itself with the identity of its object directory. */
function repositoryMark(directory){
 const checkout=checkoutMark(directory);if(checkout!==null)return checkout;
 try{const real=fs.realpathSync(directory);if(!fs.existsSync(path.join(real,'HEAD')))return null;return `${real}\0${identity(fs.statSync(path.join(real,'objects'),{bigint:true}))}`;}catch{return null;}
}
/** Whether the repository `mark` names may have its history cut (a shallow file or grafts in its common directory), or
 * whether that cannot be told. A few file checks, no Git child. */
function cutHistory(mark){
 const parts=mark.split('\0');
 // A checkout mark ends with the `.git` directory's identity, or with a `.git` file's text and its Git directory's.
 const gitDir=parts.length===3?path.join(parts[1],'.git'):parts.length===5?path.resolve(parts[1],/^gitdir: (.+?)\r?$/m.exec(parts[3])[1]):parts[0];
 try{
  const common=fs.existsSync(path.join(gitDir,'commondir'))?path.resolve(gitDir,gitPathFile(fs.readFileSync(path.join(gitDir,'commondir'),'utf8'))):gitDir;
  return fs.existsSync(path.join(common,'shallow'))||fs.existsSync(path.join(common,'info','grafts'))||fs.existsSync(path.join(gitDir,'shallow'));
 }catch{return true;}
}
/** `run()` (a spawnSync of Git with `args` after its global options, in `cwd`) or an answer it gave before (see above).
 * `options` names everything else that changes the output (encoding, buffer, isolation). */
export function readGitOnce(cwd,args,options,run){
 const query=args.join('\0');
 if(REPOSITORY_PATH_QUERIES.has(query)){
  // One answer for every caller: the text is kept and given back as the caller reads stdout (text, or a Buffer).
  const markOf=()=>checkoutMark(cwd)??(GIT_DIRECTORY_QUERIES.has(query)?gitDirectoryMark(cwd):null),mark=markOf();
  if(mark!==null){
   const key=JSON.stringify([query,mark]),known=repositoryPaths.get(key);
   if(known!==undefined)return {status:0,signal:null,stdout:options?.buffer?Buffer.from(known):known,stderr:options?.buffer?Buffer.alloc(0):''};
   const result=run();
   // An empty answer is kept only for --show-prefix (the top level itself).
   const text=result.stdout===undefined||result.stdout===null?'':String(result.stdout);
   if(!result.error&&result.status===0&&(text.trim()||query.endsWith('--show-prefix'))&&markOf()===mark)repositoryPaths.set(key,text);
   return result;
  }
 }
 if(objectQuery(args,options)){
  const mark=repositoryMark(cwd);
  if(mark!==null&&!cutHistory(mark)){
   const key=JSON.stringify([query,mark,options]),known=repositoryPaths.get(key);
   if(known)return known;
   const result=run();
   if(!result.error&&(result.status===0||result.status===1&&args.includes('merge-base'))&&repositoryMark(cwd)===mark&&!cutHistory(mark))repositoryPaths.set(key,result);
   return result;
  }
 }
 const fixed=invocation.getStore();
 if(fixed&&fixedObjectRead(args)){
  const key=JSON.stringify([path.resolve(cwd),args,options]);
  if(fixed.has(key))return fixed.get(key);
  const result=run();
  if(!result.error&&result.status===0)fixed.set(key,result);
  return result;
 }
 if(!readPass)return run();
 const key=JSON.stringify([path.resolve(cwd),args,options]);
 if(readPass.has(key))return readPass.get(key);
 const result=run();
 if(!result.error)readPass.set(key,result);
 return result;
}
/** Run the synchronous `read` as one read pass (a nested pass joins the outer one). */
export function oneGitReadPass(read){
 if(readPass)return read();
 readPass=new Map();
 try{
  const result=read();
  if(typeof result?.then==='function')throw Error('A Git read pass must be synchronous');
  return result;
 }finally{readPass=null;}
}

/** Name why a Git child failed, so that a timeout under load can be told apart from an error reported by Git. */
export function gitFailureReason(result,timeoutMilliseconds=LOCAL_GIT_TIMEOUT_MILLISECONDS){
 if(result.error?.code==='ETIMEDOUT')return `timed out after ${timeoutMilliseconds} ms`;
 if(result.error?.code==='ENOBUFS')return 'output exceeded the buffer limit';
 if(result.error)return `could not run: ${result.error.code??result.error.message}`;
 if(result.signal)return `terminated by ${result.signal}`;
 return `exit status ${result.status}`;
}

/** `<label> (<reason>)`. Git's stderr is left out: Git quotes repo-local config values and remote URLs in it, a
   message reaches the Agent that runs the CLI, and no redaction of free text is complete (#1734). The label stays
   first so existing callers can still match it; to see Git's own words, run the Git command again. */
export function gitFailureMessage(label,result,timeoutMilliseconds=LOCAL_GIT_TIMEOUT_MILLISECONDS){
 return `${label} (${gitFailureReason(result,timeoutMilliseconds)})`;
}

/** Run `run(stdin)` with `input` as a child's stdin: a private regular file opened for reading, or 'ignore' without input.
   A large spawnSync input was seen leaving a loaded macOS child blocked on its stdin pipe until the timeout (#1669, #1682);
   a regular file cannot block that way. The child still reads stdin, so its arguments and protocol do not change.
   It lives with the Git child bounds only because a new runtime file needs a staged package inventory change (see above);
   it also serves the Host transport and the owner approval command. */
export function withStdinFile(input,run){
 if(input===undefined)return run('ignore');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'asc-stdin-')),file=path.join(dir,'input');
 try{
  fs.writeFileSync(file,input,{flag:'wx',mode:0o600});
  const fd=fs.openSync(file,'r');try{return run(fd);}finally{fs.closeSync(fd);}
 }finally{
  // The child's result or failure reason matters more than a leftover 0600 file: on Windows a descendant that
  // outlived a timeout may still hold the file open, so a failed cleanup must not replace what run returned or threw.
  try{fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});}catch{ /* Leave the private directory for later cleanup. */ }
 }
}

// Git's C-style quoting of a path in a diff header (core.quotePath on): a name with a quote, a backslash, a control
// character or a non-ASCII byte is quoted, other names are written as they are.
export function gitQuoted(name){
 const named={0x07:'\\a',0x08:'\\b',0x09:'\\t',0x0a:'\\n',0x0b:'\\v',0x0c:'\\f',0x0d:'\\r',0x22:'\\"',0x5c:'\\\\'};
 let out='',quote=false;
 for(const byte of Buffer.from(name,'utf8')){
  if(named[byte]){out+=named[byte];quote=true;}
  else if(byte<0x20||byte>=0x7f){out+=`\\${byte.toString(8).padStart(3,'0')}`;quote=true;}
  else out+=String.fromCharCode(byte);
 }
 return quote?`"${out}"`:out;
}
/** #2429: the block of each of `paths` in the output of one `git diff --src-prefix=a/ --dst-prefix=b/ --no-renames` of many
 * paths, as the same diff of that path alone gives it. A path whose header is not there exactly once is left out, and the
 * caller reads it alone (a configuration that writes the header otherwise costs time, never another answer). */
export function diffBlocksByPath(text,paths){
 const header=new Map(paths.map(file=>[`diff --git ${gitQuoted(`a/${file}`)} ${gitQuoted(`b/${file}`)}`,file]));
 const found=new Map(),twice=new Set();
 for(const block of String(text).split(/(?=^diff --git )/m)){
  const file=header.get(block.split('\n',1)[0]);
  if(file===undefined)continue;
  if(found.has(file))twice.add(file);
  found.set(file,block);
 }
 for(const file of twice)found.delete(file);
 return found;
}

/** Validate a branch name without Git's shorthand expansion (which depends on the current worktree).
 * Ref names may contain non-ASCII whitespace. Git excludes ASCII controls, spaces and ref syntax characters. */
export function validBranchName(value){
 return typeof value==='string'&&value.length>0&&!value.endsWith('.')&&
  !/[\x00-\x20\x7f~^:?*\\]/.test(value)&&!value.includes('[')&&!value.includes('..')&&!value.includes('@{')&&
  value.split('/').every(part=>part&&!part.startsWith('.')&&!part.endsWith('.lock'));
}
