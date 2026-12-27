// Moved 1:1 from test/test_review_run_04_ledger_retry.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_review_run_04_ledger_retry.feature.
const __origUrl=new URL('../../test_review_run_04_ledger_retry.mjs',import.meta.url).href;
// #2179: review-run tests, independently scheduled by the existing Node test runner.
// #2429: one of the parts of the former test_review_run_04_ledger.mjs, cut so that each file finishes within 5 minutes.
import {writeNodeExecutable} from '../../helpers/node-executable.mjs';
import {runToKillPoint} from '../../helpers/load-bounds.mjs';import {waitSource} from '../../helpers/peer-file.mjs';
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {runHostSession} from '../../../src/host-session.mjs';
import {openChain,reviewStateDir,reviewRuns,runVerification} from '../../../src/review-run.mjs';
import {git,setup,INITIAL,CLEAN,stateOf,SPLIT_LINES,splitSetup,hostReview} from '../../helpers/review-run-fixtures.mjs';

Then(...nodeTest('#2340 H14: a persisted split with only terminal failed attempts can retry without any completed part',undefined,async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const bad=await f.run(['--request-file',f.requestFile],{runHostSession:options=>runHostSession({...options,executable:path.join(f.root,'missing-host'),diffMaxBytes:12000})});assert.equal(bad.exitCode,2,bad.stdout);
 const root=path.join(stateOf(f),'001','review');fs.unlinkSync(path.join(root,'split.json'));
 const run=reviewRuns(stateOf(f))[0];assert.equal(run.state,'failed',run.problem);assert.deepEqual(run.completedParts,[]);assert.equal(openChain(f.repo),null);
 f.review(CLEAN);const retry=await f.run(['--request-file',f.requestFile]);assert.equal(retry.exitCode,0,retry.stdout);assert.equal(openChain(f.repo),null);
},{mayskip:false}));
Then(...nodeTest('#2340 M1: a zero-finding initial retry still checks branch and merge base immediately before launch',undefined,async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);const args=['--request-file',f.requestFile];
 const bad=await f.run(args,{runHostSession:options=>runHostSession({...options,executable:path.join(f.root,'missing-host'),diffMaxBytes:12000})});assert.equal(bad.exitCode,2,bad.stdout);assert.equal(openChain(f.repo),null);
 const before=f.launches().length,main=git(f.repo,'rev-parse','main'),late=git(f.repo,'rev-parse','HEAD~5'),narrow=git(f.repo,'rev-parse','HEAD~1');git(f.repo,'branch','another');
 const changes=[{change:()=>git(f.repo,'switch','-q','another'),restore:()=>git(f.repo,'switch','-q','feature')},{change:()=>git(f.repo,'branch','-f','main',late),restore:()=>git(f.repo,'branch','-f','main',main)}];
 for(const {change,restore} of changes){
  const result=await f.run(args,{runVerification:options=>{const checked=runVerification(options);change();return checked;}});assert.equal(result.exitCode,2,result.stdout);assert.match(result.stdout,/branchまたはmerge baseが検証後に変わった/);assert.equal(f.launches().length,before);restore();
 }
 // A change between review-run's final inspection and host-session must also stop, for both single and split diffs.
 for(const {change,restore} of [...changes,{change:()=>git(f.repo,'branch','-f','main',narrow),restore:()=>git(f.repo,'branch','-f','main',main)}]){
  const result=await f.run(args,{runHostSession:options=>{assert.deepEqual(options.allowedRetryHashes,[]);assert(options.retryInitialBase);change();return f.deps.runHostSession(options);}});assert.notEqual(result.exitCode,0,result.stdout);assert.match(result.stdout,/incomplete review changed/);assert.equal(f.launches().length,before);restore();
 }
 const good=await f.run(args);assert.equal(good.exitCode,0,good.stdout);assert(f.launches().length>before);
},{mayskip:false}));
Then(...nodeTest('retry of an unreadable Issue keeps the original request when only the retrieval diagnostic changes',undefined,async t=>{
 const f=splitSetup(t);f.review(CLEAN);const original='Issue #42: '+ '請求の端数は切り捨てる。'.repeat(8);fs.writeFileSync(f.requestFile,original);
 const context={origin:()=>({schema:'asc-review-origin/v1',sessionId:'s',createdAt:2500,base:'main',issue:42}),session:()=>({sessionId:'s',entries:[{text:original,at:2000,uuid:'u1'}]})},args=['--issue','42','--request-file',f.requestFile];
 const first=await f.run(args,{...context,ghIssue:()=>{throw Error('timeout');},runHostSession:options=>runHostSession({...options,executable:path.join(f.root,'missing-host'),diffMaxBytes:12000})});assert.equal(first.exitCode,2,first.stdout);
 const root=path.join(stateOf(f),'001','review');fs.unlinkSync(path.join(root,'split.json'));
 let verified=false;const retry=await f.run(args,{...context,ghIssue:()=>{throw Error('authentication');},runVerification:()=>{verified=true;return {ok:false,message:'verification probe'};}});assert.equal(retry.exitCode,2,retry.stdout);assert(verified,retry.stdout);
},{mayskip:false}));

Then(...nodeTest('#2340 H14: an interrupted Issue review binds the actual title, URL and body before verification',undefined,async t=>{
 const f=splitSetup(t);f.review(CLEAN);
 const issue={title:'元の題名',url:'https://example.test/42',body:'元の受入条件の全文。'},ghIssue=()=>issue,args=['--issue','42'];
 const bad=await f.run(args,{ghIssue,runHostSession:options=>runHostSession({...options,executable:path.join(f.root,'missing-host'),diffMaxBytes:12000})});assert.equal(bad.exitCode,2,bad.stdout);
 const runDir=path.join(stateOf(f),'001'),root=path.join(runDir,'review'),bindingFile=path.join(runDir,'binding.json'),bound=JSON.parse(fs.readFileSync(bindingFile,'utf8'));
 fs.unlinkSync(path.join(root,'split.json'));assert.equal(reviewRuns(stateOf(f))[0].state,'failed');assert.equal(openChain(f.repo),null);assert.match(bound.requestSha256,/^[0-9a-f]{64}$/);
 const launched=f.launches().length,verify=()=>assert.fail('mismatched Issue retry must stop before verification');
 for(const changed of [{...issue,body:'別の受入条件。'},{...issue,title:'別の題名'},{...issue,url:'https://example.test/changed'}]){
  const retry=await f.run(args,{ghIssue:()=>changed,runVerification:verify});assert.equal(retry.exitCode,2,retry.stdout);assert.match(retry.stdout,/元要求が一致しない/);
 }
 assert.equal((await f.run(['--issue','43'],{ghIssue,runVerification:verify})).exitCode,2);
 let verified=false;const same=await f.run(args,{ghIssue,runVerification:()=>{verified=true;return {ok:false,message:'verification probe'};}});assert.equal(same.exitCode,2);assert(verified,'the unchanged Issue reaches verification');
 // Legacy first bindings can be recovered only against their retained original request, never the Issue number alone.
 delete bound.requestSha256;fs.writeFileSync(bindingFile,JSON.stringify(bound));
 assert.equal((await f.run(args,{ghIssue:()=>({...issue,body:'違う本文'}),runVerification:verify})).exitCode,2);
 const requestFile=path.join(runDir,'request.md'),request=fs.readFileSync(requestFile,'utf8');fs.unlinkSync(requestFile);
 assert.equal((await f.run(args,{ghIssue,runVerification:verify})).exitCode,2);assert.equal(f.launches().length,launched);
 fs.writeFileSync(requestFile,request);const good=await f.run(args,{ghIssue});assert.equal(good.exitCode,0,good.stdout);assert.equal(openChain(f.repo),null);
 assert(f.launches().slice(launched).every(call=>call.input.includes(issue.body)&&call.input.includes(issue.title)&&call.input.includes(issue.url)));
},{mayskip:false}));
Then(...nodeTest('#2340 H14: a failed split with clean completed parts still binds the original request',undefined,async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const flaky=path.join(f.root,'flaky-clean'),source=fs.readFileSync(path.join(f.root,'claude.mjs'),'utf8');
 writeNodeExecutable(flaky,source.replace(" fs.appendFileSync("," if(input.includes('export const b0=')){process.exit(1); }\n fs.appendFileSync("),0o700);
 const failed=await f.run(['--request-file',f.requestFile],{runHostSession:options=>runHostSession({...options,executable:flaky,diffMaxBytes:12000})});assert.equal(failed.exitCode,2,failed.stdout);
 const root=path.join(stateOf(f),'001','review'),planFile=path.join(root,'split-plan.json'),plan=fs.readFileSync(planFile,'utf8');
 const attempt=reviewRuns(stateOf(f))[0];assert.equal(attempt.state,'failed',attempt.problem);assert(attempt.completedParts.length>0);assert.equal(openChain(f.repo),null);
 fs.writeFileSync(planFile,'{}');assert.equal(reviewRuns(stateOf(f))[0].state,'broken');fs.writeFileSync(planFile,plan);
 const launched=f.launches().length;fs.writeFileSync(f.requestFile,'別の依頼');assert.equal((await f.run(['--request-file',f.requestFile],{runVerification:()=>assert.fail('mismatched retry must stop before verification')})).exitCode,2);assert.equal(f.launches().length,launched);
 fs.writeFileSync(f.requestFile,'原文');assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);assert.equal(openChain(f.repo),null);
},{mayskip:false}));
Then(...nodeTest('#2340 H14: a killed host process retains completed parts beside a planned blank part',{skip:process.platform==='win32'},async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 for(const name of ['f','g','h','i','j','k','l','m'])f.commit(`lib/${name}.mjs`,SPLIT_LINES(name,110));
 const slow=path.join(f.root,'claude-slow'),source=fs.readFileSync(path.join(f.root,'claude.mjs'),'utf8');
 writeNodeExecutable(slow,source.replace("process.stdin.on('end',()=>{","process.stdin.on('end',async()=>{").replace(" fs.appendFileSync(",` if(!input.includes('export const a0=')){const first=${JSON.stringify(path.join(stateOf(f),'001','review','part-01','status.json'))};${waitSource({until:"(()=>{try{return JSON.parse(fs.readFileSync(first,'utf8')).status==='completed';}catch{return false;}})()",what:'first split part was not saved',peer:'process.ppid'})};}\n fs.appendFileSync(`),0o700);
 const script=path.join(f.root,'interrupt.mjs'),reviewRun=new URL('../src/review-run.mjs',__origUrl).href,hostSession=new URL('../src/host-session.mjs',__origUrl).href;
 fs.writeFileSync(script,`import fs from 'node:fs';import path from 'node:path';import {runReviewRun} from ${JSON.stringify(reviewRun)};import {runHostSession} from ${JSON.stringify(hostSession)};
 const open=fs.openSync;fs.openSync=function(file,...args){const fd=open.call(fs,file,...args);if(typeof file==='string'&&file.endsWith(path.join('part-05','result.txt'))){
 // Simulate the previously possible blank-result-before-status publication window, and really stop the Host process.
 const status=path.join(path.dirname(file),'status.json'),plan=path.join(path.dirname(path.dirname(file)),'split-plan.json');
 if(JSON.parse(fs.readFileSync(status,'utf8')).status!=='running'||!fs.existsSync(plan))throw Error('review identity must be published before output');
 fs.unlinkSync(status);process.kill(process.pid,'SIGKILL');}return fd;};
 await runReviewRun(${JSON.stringify([f.repo,'--base','main','--request-file',f.requestFile,'--test-command',f.given])},{host:'claude',cli:'/pkg/bin/asc-v05.mjs',sessionTexts:()=>({texts:null,reason:'test'}),runHostSession:options=>runHostSession({...options,executable:${JSON.stringify(slow)},diffMaxBytes:12000})});`);
 runToKillPoint(script);
 const root=path.join(stateOf(f),'001','review'),blank=path.join(root,'part-05','result.txt');
 assert.equal(fs.statSync(blank).size,0);assert(!fs.existsSync(path.join(root,'part-05','status.json')));assert(!fs.existsSync(path.join(root,'split.json')));
 assert.equal(reviewRuns(stateOf(f))[0].state,'failed');assert(openChain(f.repo)?.medium>0);
 // Neither nonempty output nor a corrupted plan is silently treated as an unstarted review.
 fs.writeFileSync(blank,'unverified result');assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_BROKEN');fs.truncateSync(blank,0);
 const planFile=path.join(root,'split-plan.json'),plan=fs.readFileSync(planFile,'utf8');fs.writeFileSync(planFile,'{}');assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_BROKEN');fs.writeFileSync(planFile,plan);
 f.review(CLEAN);const retry=await f.run(['--request-file',f.requestFile]);assert.equal(retry.exitCode,0,retry.stdout);assert.equal(openChain(f.repo),null);
},{mayskip:true}));
Then(...nodeTest('openChain reads a missing linked worktree through its retained administration directory',undefined,async t=>{
 const f=setup(t),other=path.join(f.root,'other-worktree');fs.writeFileSync(f.requestFile,'原文');git(f.repo,'worktree','add','-qb','other',other,'main');
 fs.writeFileSync(path.join(other,'other.mjs'),'export const other=1;\n');git(other,'add','other.mjs');git(other,'commit','-qm','another branch');
 const head=git(other,'rev-parse','HEAD');f.review(INITIAL);const record=path.join(reviewStateDir(other),'001','review');assert.equal((await hostReview(f,other,record)).status,'completed');
 fs.renameSync(other,path.join(f.root,'moved-worktree'));assert.equal(openChain(f.repo),null);assert.equal(openChain(f.repo,{branches:['other'],head,base:git(f.repo,'rev-parse','main')})?.medium,1);
},{mayskip:false}));

Then(...nodeTest('an interrupted split part with retained output but no completed status can retry its exact plan',{skip:process.platform==='win32'},async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 for(const name of ['f','g','h','i'])f.commit(`lib/${name}.mjs`,SPLIT_LINES(name,110));
 const root=path.join(stateOf(f),'001','review'),first=path.join(root,'part-01','status.json'),slow=path.join(f.root,'slow-result'),source=fs.readFileSync(path.join(f.root,'claude.mjs'),'utf8');
 writeNodeExecutable(slow,source.replace("process.stdin.on('end',()=>{","process.stdin.on('end',async()=>{").replace(" fs.appendFileSync(",` if(!input.includes('export const a0=')){const first=${JSON.stringify(first)};${waitSource({until:"(()=>{try{return JSON.parse(fs.readFileSync(first,'utf8')).status==='completed';}catch{return false;}})()",what:'first split part was not saved',peer:'process.ppid'})};}\n fs.appendFileSync(`),0o700);
 const script=path.join(f.root,'interrupt-result.mjs'),reviewRun=new URL('../src/review-run.mjs',__origUrl).href,hostSession=new URL('../src/host-session.mjs',__origUrl).href;
 fs.writeFileSync(script,`import fs from 'node:fs';import path from 'node:path';import {runReviewRun} from ${JSON.stringify(reviewRun)};import {runHostSession} from ${JSON.stringify(hostSession)};
 const read=fs.readFileSync;fs.readFileSync=function(file,...args){const value=read.call(fs,file,...args);if(typeof file==='string'&&file.endsWith(path.join('part-05','result.txt'))&&value.length>0)process.kill(process.pid,'SIGKILL');return value;};
 await runReviewRun(${JSON.stringify([f.repo,'--base','main','--request-file',f.requestFile,'--test-command',f.given])},{host:'claude',cli:'/pkg/bin/asc-v05.mjs',sessionTexts:()=>({texts:null,reason:'test'}),runHostSession:options=>runHostSession({...options,executable:${JSON.stringify(slow)},diffMaxBytes:12000})});`);
 runToKillPoint(script);
 const interrupted=path.join(root,'part-05');assert(fs.statSync(path.join(interrupted,'result.txt')).size>0);assert.equal(JSON.parse(fs.readFileSync(path.join(interrupted,'status.json'),'utf8')).status,'running');
 const run=reviewRuns(stateOf(f))[0];assert.equal(run.state,'failed',run.problem);assert(run.completedParts.some(entry=>entry.status.review.verdict.medium>0));assert(openChain(f.repo)?.medium>0);
 const before=git(f.repo,'rev-parse','HEAD');f.review(CLEAN);const retry=await f.run(['--request-file',f.requestFile]);assert.equal(retry.exitCode,0,retry.stdout);assert.equal(git(f.repo,'rev-parse','HEAD'),before);assert.equal(openChain(f.repo),null);
},{mayskip:true}));
