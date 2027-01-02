import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {sha256} from './review-evidence.mjs';
import {CONFIG_FILE,parseLightConfig,testTimeout,testStopGrace,minutesSeconds,TEST_TIMEOUT_MIN_MS,TEST_TIMEOUT_MAX_MS} from './risk-check.mjs';
import {startedCommandDecision} from './edit-context.mjs';
import {chainVerification} from './review-record.mjs';
import {maskedFailure,noopTest} from './review-run.mjs';
import {cleanCheckout,isolatedGit} from './clean-checkout.mjs';
import {testSlotLease} from './test-slots.mjs';
import {groupSpawnSync} from './test-process-group.mjs';
import {passedGateTest,recordFailedTest} from './host-session.mjs';

const SCHEMA='asc-local-check/v1',LOG='testCommand.log',SHA=/^[a-f0-9]{40}$/;

function command(config){
 const argv=config?.testCommand;
 // enabled concerns skipping independent review only. Run the literal argv, including npm scripts.
 if(config?.invalid||!Array.isArray(argv)||!argv.length||!argv.every(s=>typeof s==='string'&&!s.includes('\0'))||!argv[0].trim())
  throw Error(`declare testCommand as an argv array in ${CONFIG_FILE} on the base`);
 return argv;
}

const git=(cwd,...args)=>isolatedGit('local-check',cwd,...args);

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
 // The time limit is review-run's (testTimeout: the base's testTimeoutMs, 30 minutes without one), whichever command runs.
 const limit=testTimeout(config);
 // The grace after a stop is review-run's too (testStopGrace: the base's testStopGraceMs).
 const grace=testStopGrace(config);
 for(const {stop} of [limit,grace])if(stop)throw Error(`local-check: ${stop.replace(/^ASC review-run: /,'').replace('Reviewerを起動していない。','')}`);
 // A declaration that is there (even a wrong one) is the base's command: it is used, or refused, as before.
 return {config:config&&(config.invalid||Object.hasOwn(config,'testCommand'))?config:null,timeoutMs:limit.ms,stopGraceMs:grace.ms};
}
export const NO_DECLARATION=`declare testCommand in ${CONFIG_FILE} on the base, or give the review chain (--review-status <status.json>..., in order) to run the command its review recorded`;
function chainCommand(reviewStatus){
 const chain=chainVerification(reviewStatus);
 if(chain.problem)throw Error(`local-check: ${chain.problem}`);
 if(chain.unrun)throw Error('local-check: the review chain ran no test (--no-test), so there is no command to run; merge-check checks such a chain itself (no test at the PR HEAD), without --local-check');
 const masked=maskedFailure(chain.test);
 if(masked||noopTest(chain.test))throw Error(`local-check: the command the review chain recorded (${chain.test.slice(0,200)}) ${masked?`contains "${masked}", so a failure may not show in its exit status`:'verifies nothing'}`);
 return {command:chain.test,confirmed:chain.confirmed===true,chain:{statusSha256:reviewStatus.map(entry=>entry.statusSha256),...chain.digests}};
}

// spawn: for tests (the runner of the test command; by default in a process group of its own).
// reuse: take a pass of the same command on the same tree (passedGateTest); false (--fresh) always runs the test.
export function localCheck(worktree,{head,base,decide,reviewStatus=null,slot=null,spawn=groupSpawnSync,reuse=true}){
 if(!SHA.test(head)||!SHA.test(base))throw Error('--head and --base must be full 40-character commit SHAs');
 const root=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'asc-local-check-'));
 const dir=path.join(root,'checkout'),log=path.join(root,LOG);
 let recorded=false;
 try{
  fs.mkdirSync(dir);
  cleanCheckout(worktree,dir,head,'local-check');
  const {config,timeoutMs,stopGraceMs}=declaredAt(dir,base);
  if(!config&&!reviewStatus)throw Error(`No testCommand in ${CONFIG_FILE} at base ${base}: ${NO_DECLARATION}`);
  const argv=config?command(config):null,fromChain=config?null:chainCommand(reviewStatus);
  // The argv runs here and not through the Bash tool: the guards judge it first; a deny stops before it starts.
  const guard=startedCommandDecision(argv??fromChain.command,dir,decide);
  if(guard)throw Error(`local-check: the ${argv?'declared testCommand':'command the review chain recorded'} is not run: the ASC guards would refuse it as a Bash command (${String(guard.reason).replace(/\s+/g,' ').slice(0,200)}). ${argv?'Declare a testCommand that only runs the tests.':'Review with a test command that only runs the tests.'}`);
  // #2866: the same command already passed on this HEAD's tree in the clean worktree (review-run's verification, its
  // --pre-commit, or host-session's re-check gate: passedGateTest): that pass is the evidence, and the test is not run
  // again. The record says it was reused and from what; the log holds that line.
  // Not for a chain whose last verification was not a confirmed pass (the gate ran past its bound, no count line).
  // A <worktree> that is not a work tree at that HEAD (a bare clone, another commit) has no such pass: the test runs.
  const atHead=()=>{try{return git(worktree,'rev-parse','HEAD')===head;}catch{return false;}};
  const tree=git(dir,'rev-parse','HEAD^{tree}');
  const reused=reuse&&(!fromChain||fromChain.confirmed)&&atHead()?passedGateTest(worktree,argv??fromChain.command):null;
  if(reused&&reused.tree===tree){
   fs.writeFileSync(log,`local-check: reused the pass of ${reused.source} on tree ${reused.tree} at HEAD ${head}; the test was not run again\n`,{flag:'wx',mode:0o600});
   const record={schema:SCHEMA,head,base,command:argv??fromChain.command,...(fromChain?{source:CHAIN_SOURCE,chain:fromChain.chain}:{}),exitCode:0,signal:null,error:null,unchanged:true,timeoutMs,elapsedMs:0,
    outputSha256:outputHash(log),finishedAt:new Date().toISOString(),testMs:0,slotWaitMs:null,reused:{source:reused.source,tree:reused.tree}};
   const bytes=JSON.stringify(record)+'\n',evidence=path.join(root,`${sha256(bytes)}.json`);
   fs.writeFileSync(evidence,bytes,{flag:'wx',mode:0o600});
   recorded=true;
   return {...record,passed:true,evidence,log,note:`local-check: the same command passed on this HEAD's tree before (${reused.source}); that pass is taken, and the test was not run again (--fresh runs it).`};
  }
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
   const io={cwd:dir,env,stdio:['ignore',fd,fd],timeout:timeoutMs,...(stopGraceMs!==null&&{stopGraceMs})};
   try{p=argv?spawn(argv[0],argv.slice(1),io):spawn(fromChain.command,{...io,shell:true});}
   finally{fs.closeSync(fd);}
  }finally{lease.release();}
  const testMs=Date.now()-started;
  const unchanged=git(dir,'rev-parse','HEAD')===head&&!git(dir,'status','--porcelain','--untracked-files=no');
  const record={schema:SCHEMA,head,base,command:argv??fromChain.command,...(fromChain?{source:CHAIN_SOURCE,chain:fromChain.chain}:{}),exitCode:p.status,signal:p.signal,error:p.error?.code??null,unchanged,timeoutMs,elapsedMs:testMs,
   outputSha256:outputHash(log),finishedAt:new Date().toISOString(),
   testMs,slotWaitMs:slotInfo?.waitedMs??null};
  const bytes=JSON.stringify(record)+'\n',evidence=path.join(root,`${sha256(bytes)}.json`);
  fs.writeFileSync(evidence,bytes,{flag:'wx',mode:0o600});
  recorded=true;
  // Cut at the limit: the limit, the time taken and how to lengthen it, beside the record.
  // A failed run (--fresh too; CodeRabbit on #2873): no pass of this command on this tree is taken again (the re-check
  // gate's, review-run's, its --pre-commit's), so a local-check without --fresh runs it again.
  const passed=successful(record);
  if(!passed)recordFailedTest(worktree,argv??fromChain.command,tree);
  const timedOut=record.error==='ETIMEDOUT'?{note:`local-check: the test was cut at its limit of ${minutesSeconds(timeoutMs)} (${timeoutMs} ms) after ${minutesSeconds(record.elapsedMs)}. If the test is correct and only slower, declare testTimeoutMs (milliseconds, ${TEST_TIMEOUT_MIN_MS} to ${TEST_TIMEOUT_MAX_MS}) in ${CONFIG_FILE} on the base (a declaration on the work branch has no effect), then run local-check again.`}:{};
  return {...record,passed,evidence,log,...timedOut};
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
