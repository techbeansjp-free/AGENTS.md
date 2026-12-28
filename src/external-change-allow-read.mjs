/**
 * Whether the project exempts one Bash command from the external-change ask: the shape and the entries are judged by
 * src/external-change-allow.mjs; this part reads the facts. The file is read from the merge target, the commit of the
 * remote's default branch as this checkout last fetched it (refs/remotes/origin/HEAD), never from the working tree or
 * the branch in progress, so a change under way cannot exempt its own commands; a merged entry applies after the next
 * fetch. The local refs can be set by the session itself (git remote set-head origin <its branch> after a push, git
 * update-ref), so before an entry exempts, one git ls-remote --symref origin HEAD confirms that the remote's default
 * branch is that ref and its commit is the one read (else the ask stays). git runs only when the guard asks for one of
 * the kinds that can be exempted, and the network only when an entry matches; no fetch.
 * What this protects: an in-progress change (its content, files and branch) cannot exempt itself. Local git or gh state
 * spoofed on purpose (a fake repository reached through core.sshCommand, the remote URL or ~/.config/gh) is outside it:
 * ls-remote is a cheap tripwire for some of it, and the Host sandbox and permissions are the boundary (v05/USAGE.md).
 *
 * Fails closed (no exemption, the ask stays): no cwd, a GIT_* place in the environment, no origin/HEAD, a file that
 * cannot be read or is not of the shape (the reason is given with the ask), and for gh workflow run a GH_REPO or GH_HOST
 * in the environment, another remote than origin or a gh default repository other than origin (gh may then run the workflow of another repository than the one
 * whose file was read); for git worktree remove --force a path that does not exist inside the entry's directory.
 */
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {ISOLATED_GIT_ARGS,isolatedGitEnv,gitPathOutput} from './source-limits.mjs';
import {ALLOW_FILE,KINDS,parseAllowConfig,exemptShape,matchEntry,strictlyInside} from './external-change-allow.mjs';

const GIT_TIMEOUT_MS=3000;
const GIT_PLACE_ENV=/^GIT_(?:DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|NAMESPACE|CEILING_DIRECTORIES|DISCOVERY_ACROSS_FILESYSTEM)$/;
const MERGE_TARGET='refs/remotes/origin/HEAD';
const LS_REMOTE_TIMEOUT_MS=8000;

// The remote's default branch and its commit: {branch, sha} or null. The user's credentials and ssh settings are used
// (the remote may be private); ssh does not ask for a passphrase or a host key, git does not prompt.
export function defaultLsRemote(cwd){
 const ssh=spawnSync('git',['config','--get','core.sshCommand'],{cwd,encoding:'utf8',timeout:GIT_TIMEOUT_MS,stdio:['ignore','pipe','ignore']});
 const own=ssh.status===0||!!process.env.GIT_SSH_COMMAND||!!process.env.GIT_SSH;
 const args=['-c','core.fsmonitor=false',...(own?[]:['-c','core.sshCommand=ssh -o BatchMode=yes -o ConnectTimeout=5']),'ls-remote','--symref','origin','HEAD'];
 const r=spawnSync('git',args,{cwd,env:{...process.env,GIT_TERMINAL_PROMPT:'0'},encoding:'utf8',timeout:LS_REMOTE_TIMEOUT_MS,maxBuffer:1024*1024,stdio:['ignore','pipe','ignore']});
 if(r.error||r.status!==0)return null;
 const branch=/^ref: refs\/heads\/(\S+)\tHEAD$/m.exec(r.stdout)?.[1],sha=/^([0-9a-f]{40,64})\tHEAD$/m.exec(r.stdout)?.[1];
 return branch&&sha?{branch,sha}:null;
}
// Why the merge target read locally is not the remote's default branch now, or null when it is.
function remoteDiffers(cwd,read,lsRemote){
 const remote=lsRemote(cwd);
 if(!remote)return 'remoteの既定branchを確かめられない（git ls-remote --symref origin HEAD）';
 if(read.target!==`refs/remotes/origin/${remote.branch}`)return `手元のマージ先（${read.target}）が、remoteの既定branch（${remote.branch}）でない`;
 if(read.commit!==remote.sha)return `手元のマージ先（${read.target}）が、remoteの既定branchの今のcommitと違う（git fetchの後に使える）`;
 return null;
}

export function defaultGit(cwd,args){
 const r=spawnSync('git',[...ISOLATED_GIT_ARGS,...args],{cwd,env:isolatedGitEnv(),encoding:'utf8',timeout:GIT_TIMEOUT_MS,maxBuffer:1024*1024,stdio:['ignore','pipe','pipe']});
 return {ok:!r.error&&r.status===0,out:r.stdout??''};
}

/** The entries at the merge target: {entries, commit} | {absent:true} | {problem}. */
export function mergeTargetEntries(cwd,git=defaultGit){
 const ref=git(cwd,['symbolic-ref','-q',MERGE_TARGET]);
 const target=ref.ok?ref.out.trim():'';
 if(!/^refs\/remotes\/origin\/[^\s]+$/.test(target))return {problem:`マージ先（${MERGE_TARGET}）が決まらない（git remote set-head origin --autoで設定できる）`};
 const commit=git(cwd,['rev-parse','--verify','--quiet',`${target}^{commit}`]);
 if(!commit.ok||!/^[0-9a-f]{40,64}$/.test(commit.out.trim()))return {problem:`マージ先（${target}）のcommitを読めない`};
 const sha=commit.out.trim();
 const listed=git(cwd,['ls-tree','--full-tree','--name-only',sha,'--',ALLOW_FILE]);
 if(!listed.ok)return {problem:`マージ先の${ALLOW_FILE}を読めない`};
 if(!listed.out.trim())return {absent:true};
 const blob=git(cwd,['cat-file','blob',`${sha}:${ALLOW_FILE}`]);
 if(!blob.ok)return {problem:`マージ先の${ALLOW_FILE}を読めない`};
 const parsed=parseAllowConfig(blob.out);
 return parsed.problem?{problem:`マージ先の${ALLOW_FILE}（${sha.slice(0,12)}）を使わない：${parsed.problem}`}:{entries:parsed.entries,commit:sha,target};
}

/**
 * The exemption of `command` run in `cwd`: {exempt:true, entry, commit}, {exempt:false, why} (an exemptable shape that
 * the project's file does not exempt for a reason worth saying with the ask), or null (not an exemptable shape, or no
 * file). op: the operation the guard asks for. options: env (default process.env), git (cwd, args) => {ok, out},
 * lsRemote (cwd) => {branch, sha} | null, realpath, platform.
 */
const kindOf=op=>typeof op==='string'?KINDS.find(k=>op===k||op.startsWith(`${k}（`)):undefined;
export function externalExemption(command,cwd,op,options={}){
 const kind=kindOf(op);
 if(!kind||typeof cwd!=='string'||!path.isAbsolute(cwd))return null;
 const env=options.env??process.env,git=options.git??defaultGit,realpath=options.realpath??(p=>fs.realpathSync(p));
 const no=why=>({exempt:false,why});
 const confirmed=entry=>{const why=remoteDiffers(cwd,read,options.lsRemote??defaultLsRemote);return why?no(why):{exempt:true,entry,commit:read.commit};};
 const shape=exemptShape(command);
 // the guard's operation must be the kind of the shape (one simple command gives one operation). Another form of an
 // operation the project exempts says how it is exempted: written alone, as one plain command.
 if(!shape||shape.kind!==kind){
  if(Object.keys(env).some(k=>GIT_PLACE_ENV.test(k)))return null;
  const read=mergeTargetEntries(cwd,git);
  return read.entries?.some(e=>e.operation===kind)?no(`${kind}を確認から外せるのは、ほかの命令とつながず、引用符・変数・wrapperを使わずに1つの命令として書いた場合だけ`):null;
 }
 const place=Object.keys(env).find(k=>GIT_PLACE_ENV.test(k));
 if(place)return no(`環境変数${place}があり、Gitの場所が作業directoryと違い得る`);
 const read=mergeTargetEntries(cwd,git);
 if(read.absent)return null;
 if(read.problem)return no(read.problem);
 const match=matchEntry(shape,read.entries);
 if(!match)return null;
 if(shape.kind==='gh workflow run'){
  const ghEnv=['GH_REPO','GH_HOST'].find(k=>typeof env[k]==='string'&&env[k]!=='');
  if(ghEnv)return no(`環境変数${ghEnv}があり、ghが別のrepositoryのworkflowを動かし得る`);
  const remotes=git(cwd,['remote']);
  const names=remotes.ok?remotes.out.split('\n').map(s=>s.trim()).filter(Boolean):null;
  if(!names||names.length!==1||names[0]!=='origin')return no('remoteがoriginだけではなく、ghが設定を読んだのと別のrepositoryのworkflowを動かし得る');
  // gh repo set-default may name the parent of a fork (remote.origin.gh-resolved owner/repo): only none or base is origin itself
  const resolved=git(cwd,['config','--get-all','remote.origin.gh-resolved']);
  if(resolved.out.split('\n').map(s=>s.trim()).filter(Boolean).some(v=>v!=='base'))return no('gh repo set-defaultがorigin以外のrepositoryを既定にしており、ghが別のrepositoryのworkflowを動かし得る');
  return confirmed(match.entry);
 }
 if((options.platform??process.platform)==='win32')return no('Windowsではworktreeの場所を確かめない');
 const common=git(cwd,['rev-parse','--path-format=absolute','--git-common-dir']);
 const commonDir=common.ok?gitPathOutput(common.out):'';
 if(!path.isAbsolute(commonDir)||path.basename(commonDir)!=='.git')return no('repositoryの本体のcheckoutが決まらない');
 let root,target;
 try{root=realpath(path.dirname(commonDir));target=realpath(path.resolve(cwd,match.path));}catch{return no('消すworktreeの場所を確かめられない');}
 for(const entry of match.entries){
  let dir;try{dir=realpath(path.join(root,entry.under));}catch{continue;}
  // the directory itself must stay inside the main checkout after its links are followed
  if(strictlyInside(dir,root)&&strictlyInside(target,dir))return confirmed(entry);
 }
 return no('消すworktreeが、設定のunderの中に無い');
}
