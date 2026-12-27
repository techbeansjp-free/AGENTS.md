// Moved 1:1 from test/test_review_run_04_ledger_split.mjs by scripts/bdd-codemod.mjs; the feature is test/features/e2e/test_review_run_04_ledger_split.feature.
import {fileURLToPath as __fileURLToPath} from 'node:url';import __path from 'node:path';const __origUrl=new URL('../../test_review_run_04_ledger_split.mjs',import.meta.url).href,__origFilename=__fileURLToPath(__origUrl),__origDirname=__path.dirname(__origFilename);
// #2179: review-run tests, independently scheduled by the existing Node test runner.
// #2429: one of the parts of the former test_review_run_04_ledger.mjs, cut so that each file finishes within 5 minutes.
import {tempDir} from '../../helpers/temp-dir.mjs';
import {writeNodeExecutable} from '../../helpers/node-executable.mjs';
import {runToKillPoint} from '../../helpers/load-bounds.mjs';
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {shellArg} from '../../../src/guidance-section.mjs';
import {runHostSession} from '../../../src/host-session.mjs';
import {loadReviewStatus,verifyEvidenceChain} from '../../../src/review-evidence.mjs';
import {openChain,additionalBranchFindings,reviewRuns} from '../../../src/review-run.mjs';
import {HELP,git,setup,INITIAL,CLEAN,RESOLVED_ALL,stateOf,statusFile,SPLIT_LINES,splitSetup,hostReview} from '../../helpers/review-run-fixtures.mjs';

Then(...nodeTest('#2340 M6: durable review paths accept real aliases and genuine absence, never malformed references',undefined,async t=>{
 const {recordReview,readLedger}=await import('../../../src/review-ledger.mjs'),{entryProblem}=await import('../../../src/review-evidence.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);const output=path.join(f.root,'original');assert.equal((await hostReview(f,f.repo,output)).status,'completed');
 const common=path.dirname(stateOf(f)),ledger=readLedger(f.repo,['feature'])[0],file=ledger.ledgerFile,original=fs.readFileSync(file,'utf8'),saved=JSON.parse(original),statusFile=ledger.files[0];
 const absent=path.join(f.root,'missing','status.json'),broken=`${path.join(f.root,'missing')}${path.sep}..${path.sep}original${path.sep}status.json`;
 const invalid=[{files:['relative/status.json']},{files:[`${statusFile}\0`]},{files:[broken]},{files:[output]},{dir:'relative'},{dir:`${output}\0`},{dir:broken},{dir:statusFile}];
 for(const change of invalid){
  const altered={...saved,...change};fs.writeFileSync(file,JSON.stringify(altered));assert.throws(()=>readLedger(f.repo,['feature']),error=>error.code==='ASC_CHAIN_BROKEN'&&/files|dir/.test(error.message));assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_BROKEN');
  fs.writeFileSync(file,original);assert.throws(()=>recordReview({commonDir:common,branch:'feature',review:altered}),error=>error.code==='ASC_CHAIN_BROKEN');assert.equal(fs.readFileSync(file,'utf8'),original,'invalid writer input cannot replace the durable record');
 }
 const bytes=fs.readFileSync(statusFile);fs.unlinkSync(statusFile);assert.equal(readLedger(f.repo,['feature']).length,1,'genuinely absent original status remains durable');fs.writeFileSync(statusFile,bytes);
 fs.writeFileSync(file,JSON.stringify({...saved,dir:path.dirname(absent),files:[absent]}));assert.equal(readLedger(f.repo,['feature']).length,1,'an ordinary absent suffix is permitted');fs.writeFileSync(file,original);
 if(process.platform!=='win32'){
  const alias=path.join(f.root,'alias');fs.symlinkSync(output,alias,'dir');const referred={...saved,dir:alias,files:[path.join(alias,'status.json')]};recordReview({commonDir:common,branch:'feature',review:referred});assert.equal(readLedger(f.repo,['feature'])[0].files[0],referred.files[0]);fs.writeFileSync(file,original);
  const dangling=path.join(f.root,'dangling');fs.symlinkSync(path.join(f.root,'missing'),dangling);assert.throws(()=>recordReview({commonDir:common,branch:'feature',review:{...saved,files:[path.join(dangling,'status.json')]}}),error=>error.code==='ASC_CHAIN_BROKEN');
 }
 f.review(CLEAN);const successor=path.join(f.root,'successor');assert.equal((await hostReview(f,f.repo,successor)).status,'completed');
 const entry=loadReviewStatus([successor])[0],carried=entry.status.review.carried;assert.deepEqual(carried.files,[statusFile]);assert.equal(entryProblem(entry),null);
 const withFiles=files=>({...entry,status:{...entry.status,review:{...entry.status.review,carried:{...carried,files}}}});
 for(const paths of [['relative/status.json'],[`${statusFile}\0`],[broken],[output],[]])assert.match(entryProblem(withFiles(paths)),/carried review evidence paths/);
 assert.equal(entryProblem(withFiles([absent])),null);assert.equal(entryProblem(withFiles(undefined)),null,'legacy evidence did not always retain carried files');
},{mayskip:false}));
Then(...nodeTest('#2324: branch and common Git directory preserve significant trailing whitespace',{skip:process.platform==='win32'},async t=>{
 const {currentBranch,recordReview,readLedger,validBranchName}=await import('../../../src/review-ledger.mjs');
 const root=tempDir('asc-ledger-identity-');
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo'),common=path.join(root,'git admin '),branch='feature\u00a0';
 fs.mkdirSync(repo);
 git(repo,'init','--quiet','--separate-git-dir',common);
 git(repo,'symbolic-ref','HEAD',`refs/heads/${branch}`);
 assert.equal(currentBranch(repo),branch);
 const dir=path.join(root,'review'),hash='b'.repeat(64);
 recordReview({commonDir:common,branch,review:{dir,targetHead:'a'.repeat(40),files:[path.join(dir,'status.json')],
  statusSha256:[hash],high:0,medium:1,results:['ASC-REVIEW high=0 medium=1 low=0\n']}});
 assert.deepEqual(readLedger(repo,[branch]).map(entry=>entry.statusSha256),[[hash]]);
 assert.deepEqual(readLedger(repo,['feature']),[]);
 for(const name of ['feature name','feature/.hidden','feature..next','feature/next.lock'])assert.equal(validBranchName(name),false);
 for(const name of [branch,'@','HEAD','-topic','feature\u2028','feature\u2029','nested/feature'])assert.equal(validBranchName(name),true);
},{mayskip:true}));
// #2324 review M1: the record is written before the status says completed; a review whose record cannot be written is
// not completed (a single review and every part of a split review), so no usable evidence leaves its Medium unrecorded.
Then(...nodeTest('#2324 review M1: when the record of open findings cannot be written, the review (single, and each part of a split one) is failed, never completed',undefined,async t=>{
 // The branch's directory can be read (the launch reads it) and not written.
 const {ledgerBranchDir}=await import('../../../src/review-ledger.mjs');
 const blocked=f=>{
  const branch=git(f.repo,'branch','--show-current');
  const dir=ledgerBranchDir(path.join(f.repo,'.git'),branch);
  fs.mkdirSync(dir,{recursive:true});fs.chmodSync(dir,0o500);
  t.after(()=>{if(fs.existsSync(dir))fs.chmodSync(dir,0o700);});
  try{fs.accessSync(dir,fs.constants.W_OK);return false;}catch{return true;}
 };
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 if(!blocked(f)){t.skip('the account can write despite directory permissions');return;}
 const one=await hostReview(f,f.repo,path.join(f.root,'blocked'));
 assert.equal(one.status,'failed');assert.equal(one.failure.cause,'review-ledger');
 assert.equal(JSON.parse(fs.readFileSync(path.join(f.root,'blocked','status.json'),'utf8')).status,'failed');
 const g=splitSetup(t);fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);blocked(g);
 const split=await hostReview(g,g.repo,path.join(g.root,'blocked-split'));
 assert.equal(split.status,'failed');
 for(const part of split.parts)assert.equal(JSON.parse(fs.readFileSync(path.join(g.root,'blocked-split',part.dir,'status.json'),'utf8')).status,'failed',part.dir);
 assert.notEqual(verifyEvidenceChain(loadReviewStatus([path.join(g.root,'blocked-split')])).ok,true,'not usable evidence');
},{mayskip:true}));
// #2324 review N1: a part of a split review records only itself; what the split review continued or carried is removed
// once every part completed, so a split review with a failed part leaves the earlier record in place.
Then(...nodeTest('#2324 review N1: a split re-check whose part failed leaves the earlier record; one whose parts all completed replaces it',undefined,async t=>{
 const {sessionOptions}=await import('../../../src/host-session.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=path.join(f.root,'outside','first');
 assert.equal((await hostReview(f,f.repo,first)).status,'completed');
 const before=openChain(f.repo);assert.equal(before.medium,1);
 for(const name of ['a','b','c','d','e'])f.commit(`lib/${name}.mjs`,SPLIT_LINES(name,60),`add ${name}`);
 // A Reviewer that fails for the part holding lib/b.mjs; the other parts complete.
 const flaky=path.join(f.root,'claude-flaky');
 writeNodeExecutable(flaky,`import fs from 'node:fs';
const args=process.argv.slice(2);
if(args.includes('--help')){console.log(${JSON.stringify(HELP)});process.exit(0);}
if(args[0]==='auth'){console.log(JSON.stringify({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty'}));process.exit(0);}
const value=k=>args[args.indexOf(k)+1];
let input='';process.stdin.on('data',d=>{input+=d;});process.stdin.on('end',()=>{
 if(args.includes('--resume')){console.log(JSON.stringify({type:'result',is_error:false,num_turns:0,local_command:'rename',result:'Session renamed'}));process.exit(0);}
 const failing=input.includes("export const b0=");
 console.log(JSON.stringify({type:'result',session_id:value('--session-id'),is_error:failing,result:failing?'error':${JSON.stringify(INITIAL)},subtype:'success',stop_reason:'end_turn',terminal_reason:'completed',modelUsage:{}}));
});`,0o700);
 const recheck=(out,executable)=>runHostSession({...sessionOptions(['claude',f.repo,'--name','repo 再確認','--prompt-file',f.requestFile,'--previous-review',first,'--output-dir',out]),executable,diffMaxBytes:12000,recheckTestDone:git(f.repo,'rev-parse','HEAD')});
 const bad=await recheck(path.join(f.root,'outside','recheck-bad'),flaky);
 assert.equal(bad.status,'failed');assert(bad.parts.some(part=>part.status==='completed'),'a part completed');
 const afterFailure=openChain(f.repo);
 assert(before.statusSha256.every(hash=>afterFailure.statusSha256.includes(hash)),'the earlier record is still owed');
 const partialHashes=afterFailure.statusSha256.filter(hash=>!before.statusSha256.includes(hash));
 assert(partialHashes.length>0,'completed parts kept their own findings');
 // An older durable record does not carry predecessor hashes. Recover only from its unchanged status evidence.
 const {readLedger}=await import('../../../src/review-ledger.mjs');
 const oldEntry=readLedger(f.repo,['feature']).find(entry=>entry.statusSha256.some(hash=>partialHashes.includes(hash)));
 assert(oldEntry);
 const originalLedger=fs.readFileSync(oldEntry.ledgerFile,'utf8'),legacyLedger=JSON.parse(originalLedger);
 delete legacyLedger.previous;fs.writeFileSync(oldEntry.ledgerFile,JSON.stringify(legacyLedger)+'\n');
 const predecessor=loadReviewStatus([first]);
 assert.deepEqual(additionalBranchFindings(f.repo,predecessor).statusSha256.sort(),partialHashes.sort());
 const oldFile=oldEntry.files[0],originalStatus=fs.readFileSync(oldFile,'utf8'),altered=JSON.parse(originalStatus);
 altered.review.previous=[];fs.writeFileSync(oldFile,JSON.stringify(altered)+'\n');
 assert.throws(()=>additionalBranchFindings(f.repo,predecessor),error=>error.code==='ASC_CHAIN_UNREADABLE');
 const launches=f.launches().length;
 await assert.rejects(()=>f.deps.runHostSession({...sessionOptions(['claude',f.repo,'--name','repo 再確認','--prompt-file',f.requestFile,'--previous-review',first,'--output-dir',path.join(f.root,'outside','recheck-rejected')]),diffMaxBytes:12000,recheckTestDone:git(f.repo,'rev-parse','HEAD')}),error=>error.code==='ASC_CHAIN_UNREADABLE');
 assert.equal(f.launches().length,launches,'altered predecessor evidence must stop before launch');
 fs.writeFileSync(oldFile,originalStatus);fs.writeFileSync(oldEntry.ledgerFile,originalLedger);
 // The process may have stopped before publishing the split index.
 fs.unlinkSync(path.join(bad.outputDir,'split.json'));
 for(const part of bad.parts.filter(part=>part.status==='completed'))fs.writeFileSync(path.join(bad.outputDir,part.dir,'status.json'),'{}');
 f.review(RESOLVED_ALL);
 const good=await f.deps.runHostSession({...sessionOptions(['claude',f.repo,'--name','repo 再確認','--prompt-file',f.requestFile,'--previous-review',first,'--output-dir',path.join(f.root,'outside','recheck-good')]),diffMaxBytes:12000,recheckTestDone:git(f.repo,'rev-parse','HEAD')});
 assert.equal(good.status,'completed',JSON.stringify(good.failure));assert(good.parts.length>1,'split');
 for(const {status} of loadReviewStatus([good.outputDir])){
  assert.deepEqual([...status.review.carried.statusSha256].sort(),[...partialHashes].sort());
 }
 assert.equal(openChain(f.repo),null,'replaced once every part completed');
},{mayskip:false}));

Then(...nodeTest('#2301 M1: initial review-run and split review guidance records excluded same-kind reasons at their exact sources',undefined,async t=>{
 const cli=path.join(__origDirname,'..','bin','asc-v05.mjs');
 for(const split of [false,true]){
  const f=split?splitSetup(t):setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
  const first=await f.run(['--request-file',f.requestFile],{cli});assert.equal(first.exitCode,0,first.stdout);
  const output=path.join(stateOf(f),'001','review'),entries=loadReviewStatus([output]);assert.equal(entries.length>1,split);
  const text=fs.readFileSync(path.join(output,'result.txt'),'utf8');
  for(const [index,entry] of entries.entries()){
   const source=path.dirname(entry.file),expected=`probe pre ${shellArg(fs.realpathSync(f.repo))} --review ${shellArg(source)} --not-applicable "<指摘ID>:<箇所>" --reason <理由>`;
   assert(first.stdout.includes(expected),first.stdout);assert(text.includes(expected),text);
   const reason=`excluded-same-kind-source-${index+1}`,record=spawnSync(process.execPath,[cli,'probe','pre',f.repo,'--review',source,'--not-applicable','M1:lib/calc.mjs:1','--reason',reason],{encoding:'utf8'});assert.equal(record.status,0,record.stderr+record.stdout);
  }
  f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');f.review(RESOLVED_ALL);const next=await f.run([], {cli});assert.equal(next.exitCode,0,next.stdout);
  const request=f.launches().at(-1).input;for(const [index,entry] of entries.entries()){assert(request.includes(`excluded-same-kind-source-${index+1}`));assert(request.includes(path.dirname(entry.file)));}
 }
},{mayskip:false}));
Then(...nodeTest('#2301 M2: a verified failed split on another branch does not block independent full or light review',undefined,async t=>{
 for(const [interrupted,partial] of [[false,false],[true,false],[false,true],[true,true]]){
  const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(partial?INITIAL:CLEAN);
  const executable=path.join(f.root,partial?'flaky':'missing-host');
  if(partial){const source=fs.readFileSync(path.join(f.root,'claude.mjs'),'utf8');writeNodeExecutable(executable,source.replace(" fs.appendFileSync("," if(input.includes('export const b0=')){process.exit(1); }\n fs.appendFileSync("),0o700);}
  const bad=await f.run(['--request-file',f.requestFile],{runHostSession:options=>runHostSession({...options,executable,diffMaxBytes:12000})});assert.equal(bad.exitCode,2,bad.stdout);
  const output=path.join(stateOf(f),'001','review'),planFile=path.join(output,'split-plan.json'),plan=fs.readFileSync(planFile,'utf8');if(interrupted)fs.unlinkSync(path.join(output,'split.json'));
  const attempt=reviewRuns(stateOf(f))[0];assert.equal(attempt.retryIdentity.branch,'feature');assert.equal(attempt.completedParts.length>0,partial);
  const head=git(f.repo,'rev-parse','HEAD'),base=git(f.repo,'merge-base','main','HEAD'),owed=openChain(f.repo),hashes=owed?.statusSha256??[],launched=f.launches().length;
  if(partial){assert(owed.medium>0);assert.deepEqual(hashes.sort(),attempt.completedParts.map(entry=>entry.statusSha256).sort());}else assert.equal(owed,null);
  git(f.repo,'switch','-qc','independent','main');f.commit('docs/guide.md','Guide\n');
  fs.writeFileSync(planFile,'{}');const broken=await f.run([]);assert.equal(broken.exitCode,2,broken.stdout);assert.equal(f.launches().length,launched);fs.writeFileSync(planFile,plan);
  const light=await f.run([]);assert.equal(light.exitCode,0,light.stdout);assert.match(light.stdout,/path=light/);assert.equal(f.launches().length,launched);assert.equal(openChain(f.repo),null);
  f.commit('lib/new.mjs','export const newWork=1;\n');fs.writeFileSync(f.requestFile,'独立した新しい依頼');f.review(CLEAN);const full=await f.run(['--request-file',f.requestFile]);assert.equal(full.exitCode,0,full.stdout);assert.equal(f.launches().length,launched+1);assert(!f.launches().at(-1).input.includes('ASC open findings of an earlier review'));
  assert.equal(loadReviewStatus([statusFile(f,'002')])[0].status.branch,'independent');assert.equal(reviewRuns(stateOf(f))[0].state,'failed');
  assert.deepEqual((openChain(f.repo,{head,base,branches:['feature']})?.statusSha256??[]).sort(),hashes.slice().sort(),'the independent work does not retire the original branch obligations');
  git(f.repo,'switch','-q','feature');assert.deepEqual((openChain(f.repo)?.statusSha256??[]).sort(),hashes.slice().sort());
  const verify=()=>assert.fail('the original branch remains bound to its earlier request');assert.equal((await f.run(['--request-file',f.requestFile],{runVerification:verify})).exitCode,2);
  fs.writeFileSync(f.requestFile,'原文');const resumed=await f.run(['--request-file',f.requestFile]);assert.equal(resumed.exitCode,0,resumed.stdout);assert.equal(openChain(f.repo),null);
  if(partial)assert(f.launches().slice(launched+1).every(call=>call.input.includes('ASC open findings of an earlier review')));
 }
},{mayskip:false}));
Then(...nodeTest('#2340 H14: failed initial split retries carry findings at the same HEAD including before index publication',undefined,async t=>{
 for(const interrupted of [false,true]){
  const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
  const flaky=path.join(f.root,'flaky');
  const original=fs.readFileSync(path.join(f.root,'claude.mjs'),'utf8');
  writeNodeExecutable(flaky,original.replace(" fs.appendFileSync("," if(input.includes('export const b0=')){process.exit(1); }\n fs.appendFileSync("),0o700);
  const bad=await f.run(['--request-file',f.requestFile],{runHostSession:options=>runHostSession({...options,executable:flaky,diffMaxBytes:12000})});
  assert.equal(bad.exitCode,2,bad.stdout);
  const root=path.join(stateOf(f),'001','review');
  if(interrupted)fs.rmSync(path.join(root,'split.json'));
  const pending=openChain(f.repo);assert(pending?.medium>0);
  const launched=f.launches().length;
  fs.writeFileSync(f.requestFile,'別の依頼');assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,2);assert.equal(f.launches().length,launched);
  fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
  const head=git(f.repo,'rev-parse','HEAD');f.commit('lib/unrelated.mjs','export const unrelated=true;\n');
  assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,2);assert.equal(f.launches().length,launched);
  git(f.repo,'reset','--hard',head);
  const retry=await f.run(['--request-file',f.requestFile]);assert.equal(retry.exitCode,0,retry.stdout);
  assert(f.launches().slice(launched).every(call=>call.input.includes('ASC open findings of an earlier review')));
  assert.equal(openChain(f.repo),null);
 }
},{mayskip:false}));

Then(...nodeTest('#2340 H14: a process killed before any split result can safely retry its persisted plan',{skip:process.platform==='win32'},async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const script=path.join(f.root,'interrupt-before-result.mjs'),reviewRun=new URL('../src/review-run.mjs',__origUrl).href,hostSession=new URL('../src/host-session.mjs',__origUrl).href;
 fs.writeFileSync(script,`import fs from 'node:fs';import path from 'node:path';import {runReviewRun} from ${JSON.stringify(reviewRun)};import {runHostSession} from ${JSON.stringify(hostSession)};
 const open=fs.openSync;fs.openSync=function(file,...args){const fd=open.call(fs,file,...args);if(typeof file==='string'&&file.endsWith(path.join('part-01','result.txt'))){
 const status=path.join(path.dirname(file),'status.json'),plan=path.join(path.dirname(path.dirname(file)),'split-plan.json');if(JSON.parse(fs.readFileSync(status,'utf8')).status!=='running'||!fs.existsSync(plan))throw Error('review identity must be published before output');process.kill(process.pid,'SIGKILL');}return fd;};
 await runReviewRun(${JSON.stringify([f.repo,'--base','main','--request-file',f.requestFile,'--test-command',f.given])},{host:'claude',cli:'/pkg/bin/asc-v05.mjs',sessionTexts:()=>({texts:null,reason:'test'}),runHostSession:options=>runHostSession({...options,executable:${JSON.stringify(path.join(f.root,'claude'))},diffMaxBytes:12000})});`);
 runToKillPoint(script);
 const root=path.join(stateOf(f),'001','review'),blank=path.join(root,'part-01','result.txt'),planFile=path.join(root,'split-plan.json');
 assert.equal(fs.statSync(blank).size,0);assert(!fs.existsSync(path.join(root,'split.json')));
 const run=reviewRuns(stateOf(f))[0];assert.equal(run.state,'failed',run.problem);assert.deepEqual(run.completedParts,[]);assert.equal(openChain(f.repo),null);
 const plan=fs.readFileSync(planFile,'utf8');fs.rmSync(planFile);assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_BROKEN');fs.writeFileSync(planFile,plan);
 fs.writeFileSync(blank,'unverified result');assert.equal(reviewRuns(stateOf(f))[0].state,'failed');assert.deepEqual(reviewRuns(stateOf(f))[0].completedParts,[]);assert.equal(openChain(f.repo),null);fs.truncateSync(blank,0);
 const launched=f.launches().length;const verify=()=>{assert.fail('mismatched retry must stop before verification');};
 fs.writeFileSync(f.requestFile,'別の依頼');assert.equal((await f.run(['--request-file',f.requestFile],{runVerification:verify})).exitCode,2);fs.writeFileSync(f.requestFile,'原文');
 const head=git(f.repo,'rev-parse','HEAD');f.commit('lib/other.mjs','export const other=true;\n');assert.equal((await f.run(['--request-file',f.requestFile],{runVerification:verify})).exitCode,2);git(f.repo,'reset','--hard',head);
 assert.equal(f.launches().length,launched,'the same-branch request and HEAD mismatches never launch a reviewer');
 f.review(CLEAN);const retry=await f.run(['--request-file',f.requestFile]);assert.equal(retry.exitCode,0,retry.stdout);assert.equal(openChain(f.repo),null);
},{mayskip:true}));
