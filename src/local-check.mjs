import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {sha256} from './review-evidence.mjs';
import {CONFIG_FILE,parseLightConfig} from './risk-check.mjs';
import {startedCommandDecision} from './edit-context.mjs';
import {chainVerification} from './review-record.mjs';
import {maskedFailure,noopTest} from './review-run.mjs';
import {testSlotLease} from './test-slots.mjs';
import {groupSpawnSync} from './test-process-group.mjs';
import {GIT_NULL_DEVICE,LOCAL_GIT_TIMEOUT_MILLISECONDS,gitFailureMessage,gitPathOutput} from './source-limits.mjs';

const SCHEMA='asc-local-check/v1',LOG='testCommand.log',SHA=/^[a-f0-9]{40}$/;

function command(config){
 const argv=config?.testCommand;
 // enabled concerns skipping independent review only. Run the literal argv, including npm scripts.
 if(config?.invalid||!Array.isArray(argv)||!argv.length||!argv.every(s=>typeof s==='string'&&!s.includes('\0'))||!argv[0].trim())
  throw Error(`declare testCommand as an argv array in ${CONFIG_FILE} on the base`);
 return argv;
}

function git(cwd,...args){
 const env={PATH:process.env.PATH,TMPDIR:os.tmpdir(),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:GIT_NULL_DEVICE,GIT_NO_REPLACE_OBJECTS:'1',GIT_NO_LAZY_FETCH:'1',GIT_ALLOW_PROTOCOL:''};
 if(process.platform==='win32')env.SystemRoot=process.env.SystemRoot;
 const p=spawnSync('git',['-c',`core.hooksPath=${GIT_NULL_DEVICE}`,...args],{cwd,env,encoding:'utf8',timeout:LOCAL_GIT_TIMEOUT_MILLISECONDS});
 if(p.error||p.status!==0)throw Error(gitFailureMessage(`local-check: git ${args[0]} failed`,p));
 return gitPathOutput(p.stdout);
}

// No linked worktree registration, shared index, inherited checkout hooks or local replacement refs.
// Only borrow the source object database; all refs and files created here belong to the disposable checkout.
function checkout(worktree,dir,head){
 const objects=git(worktree,'rev-parse','--path-format=absolute','--git-path','objects');
 if(!path.isAbsolute(objects)||/[\r\n]/.test(objects))throw Error('Invalid Git object directory');
 git(dir,'init','--quiet','--template=');
 fs.writeFileSync(path.join(dir,'.git/objects/info/alternates'),objects+'\n',{flag:'wx'});
 git(dir,'checkout','--quiet','--detach',head);
 if(git(dir,'rev-parse','HEAD')!==head||git(dir,'status','--porcelain','--ignored','--untracked-files=all'))
  throw Error('Could not check out a clean PR HEAD');
}

function outputHash(file){
 if(!fs.lstatSync(file).isFile())throw Error('Expected a regular testCommand log');
 const fd=fs.openSync(file,'r'),hash=createHash('sha256'),buf=Buffer.alloc(65536);
 try{
  for(let n;(n=fs.readSync(fd,buf))>0;)hash.update(buf.subarray(0,n));
  return hash.digest('hex');
 }finally{fs.closeSync(fd);}
}

/**
 * The command local-check runs: the base's testCommand (light-path.json, an argv), or, when the base declares none, the
 * command the review chain recorded (a shell command review-run ran before the Reviewer read its result). Returns
 * {argv} or {command, chain} (chain: the files the command was read from, by digest); throws when there is neither.
 */
function declaredAt(dir,base){
 if(git(dir,'cat-file','-t',base)!=='commit')throw Error(`${base} is not a commit`);
 const listing=git(dir,'ls-tree',base,'--',CONFIG_FILE);
 if(listing&&!/^100(?:644|755) blob /.test(listing))throw Error(`No regular ${CONFIG_FILE} at base ${base}; declare testCommand there`);
 const config=listing?parseLightConfig(git(dir,'cat-file','blob',`${base}:${CONFIG_FILE}`)):null;
 // A declaration that is there (even a wrong one) is the base's command: it is used, or refused, as before.
 return config&&(config.invalid||Object.hasOwn(config,'testCommand'))?config:null;
}
export const NO_DECLARATION=`declare testCommand in ${CONFIG_FILE} on the base, or give the review chain (--review-status <status.json>..., in order) to run the command its review recorded`;
function chainCommand(reviewStatus){
 const chain=chainVerification(reviewStatus);
 if(chain.problem)throw Error(`local-check: ${chain.problem}`);
 if(chain.unrun)throw Error('local-check: the review chain ran no test (--no-test), so there is no command to run; merge-check checks such a chain itself (no test at the PR HEAD), without --local-check');
 const masked=maskedFailure(chain.test);
 if(masked||noopTest(chain.test))throw Error(`local-check: the command the review chain recorded (${chain.test.slice(0,200)}) ${masked?`contains "${masked}", so a failure may not show in its exit status`:'verifies nothing'}`);
 return {command:chain.test,chain:{statusSha256:reviewStatus.map(entry=>entry.statusSha256),...chain.digests}};
}

export function localCheck(worktree,{head,base,decide,reviewStatus=null,slot=null}){
 if(!SHA.test(head)||!SHA.test(base))throw Error('--head and --base must be full 40-character commit SHAs');
 const root=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'asc-local-check-'));
 const dir=path.join(root,'checkout'),log=path.join(root,LOG);
 let recorded=false;
 try{
  fs.mkdirSync(dir);
  checkout(worktree,dir,head);
  const config=declaredAt(dir,base);
  if(!config&&!reviewStatus)throw Error(`No testCommand in ${CONFIG_FILE} at base ${base}: ${NO_DECLARATION}`);
  const argv=config?command(config):null,fromChain=config?null:chainCommand(reviewStatus);
  // The argv runs here and not through the Bash tool: the guards judge it first; a deny or an ask (nobody can confirm
  // inside this CLI) stops before it starts.
  const guard=startedCommandDecision(argv??fromChain.command,dir,decide);
  if(guard)throw Error(`local-check: the ${argv?'declared testCommand':'command the review chain recorded'} is not run: the ASC guards would ${guard.decision==='deny'?'refuse':'ask the user about'} it as a Bash command (${String(guard.reason).replace(/\s+/g,' ').slice(0,200)}), and nobody can confirm inside local-check. ${argv?'Declare a testCommand that only runs the tests.':'Review with a test command that only runs the tests.'}`);
  // #2606: the machine-wide test slot first (its wait is not in the test's time limit; both are recorded).
  const lease=slot??testSlotLease({label:worktree});
  let p,slotInfo,started;
  try{
   try{slotInfo=lease.hold();}catch(error){if(['ASC_TEST_SLOT_WAIT','ASC_TEST_SLOT_SETTING'].includes(error?.code))throw Error(`local-check: ${error.message}`,{cause:error});throw error;}
   const env={...process.env,...lease.env(),PWD:dir};
   for(const key of ['GIT_DIR','GIT_COMMON_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES'])delete env[key];
   const fd=fs.openSync(log,'wx',0o600);
   started=Date.now();
   // In a process group of its own (as review-run's test): at the limit the whole group ends, no member is left after it,
   // and local-check killed outright ends it too, since its slot is then freed for the next run.
   try{p=argv?groupSpawnSync(argv[0],argv.slice(1),{cwd:dir,env,stdio:['ignore',fd,fd],timeout:30*60*1000}):groupSpawnSync(fromChain.command,{cwd:dir,env,stdio:['ignore',fd,fd],timeout:30*60*1000,shell:true});}
   finally{fs.closeSync(fd);}
  }finally{lease.release();}
  const testMs=Date.now()-started;
  const unchanged=git(dir,'rev-parse','HEAD')===head&&!git(dir,'status','--porcelain','--untracked-files=no');
  const record={schema:SCHEMA,head,base,command:argv??fromChain.command,...(fromChain?{source:CHAIN_SOURCE,chain:fromChain.chain}:{}),exitCode:p.status,signal:p.signal,error:p.error?.code??null,unchanged,
   outputSha256:outputHash(log),finishedAt:new Date().toISOString(),
   testMs,slotWaitMs:slotInfo?.waitedMs??null};
  const bytes=JSON.stringify(record)+'\n',evidence=path.join(root,`${sha256(bytes)}.json`);
  fs.writeFileSync(evidence,bytes,{flag:'wx',mode:0o600});
  recorded=true;
  return {...record,passed:successful(record),evidence,log};
 }finally{fs.rmSync(recorded?dir:root,{recursive:true,force:true});}
}
export const CHAIN_SOURCE='review-chain';

function successful(r){return r.exitCode===0&&r.signal===null&&r.error===null&&r.unchanged===true;}

// The caller keeps the returned path. Bind the entire record (including the log digest) to that name.
// As with review status.json, someone deliberately fabricating a new set of files is outside the trust model.
export function verifyLocalCheck(file,{head,base,config,reviewStatus=null}){
 // A declaration on the base (even a wrong one) decides as before; with none, the command of the review chain.
 const declared=config&&(config.invalid||Object.hasOwn(config,'testCommand'));
 const argv=declared?command(config):null;
 if(!fs.lstatSync(file).isFile())throw Error('Expected a regular local-check evidence file');
 const bytes=fs.readFileSync(file);
 if(path.basename(file)!==sha256(bytes)+'.json')return 'local-check evidence hash mismatch';
 const r=JSON.parse(bytes);
 if(r?.schema!==SCHEMA||typeof r.finishedAt!=='string'||!Number.isFinite(Date.parse(r.finishedAt)))return 'invalid local-check evidence';
 if(r.head!==head)return 'local-check HEAD differs from the PR HEAD';
 if(r.base!==base)return 'local-check base has changed; run local-check again';
 if(argv){if(r.source!==undefined||JSON.stringify(r.command)!==JSON.stringify(argv))return 'local-check command differs from testCommand on the base';}
 else{
  if(r.source!==CHAIN_SOURCE)return `the base declares no testCommand, and this evidence did not run the command of the review chain: run local-check with --review-status <the same status.json...>`;
  if(!reviewStatus)return 'the evidence ran the command of a review chain, and no passing review chain (--review-status) was given to compare it with';
  let expected;try{expected=chainCommand(reviewStatus);}catch(error){return error.message;}
  if(r.command!==expected.command)return 'local-check command differs from the command of the review chain';
  if(JSON.stringify(r.chain)!==JSON.stringify(expected.chain))return 'the review chain or its records changed after local-check; run local-check again with the review chain given to merge-check';
 }
 if(!successful(r))return `local-check failed (exit ${r.exitCode}, signal ${r.signal}, error ${r.error}, unchanged ${r.unchanged})`;
 if(outputHash(path.join(path.dirname(file),LOG))!==r.outputSha256)return 'local-check output hash mismatch';
 return null;
}
