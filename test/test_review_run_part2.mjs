// #2179: review-run tests, independently scheduled by the existing Node test runner.
import {tempDir} from './helpers/temp-dir.mjs';
import {assertLinear} from './helpers/linear-time.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {shellArg} from '../src/guidance-section.mjs';
import {runHostSession} from '../src/host-session.mjs';
import {riskCheck} from '../src/risk-check.mjs';
import {loadReviewStatus,verifyEvidenceChain} from '../src/review-evidence.mjs';
import * as reviewRunModule from '../src/review-run.mjs';
import {openChain,runReviewRun,reviewRunArgs,reviewStateDir,reviewRuns,findingLines,sessionTexts,sessionEntries,sessionRequest,originalCheck,recordOrigin,readOrigin,originBoundary,mentionsIssue,LIGHT_FILE,FAILED_FILE} from '../src/review-run.mjs';
import {CLI,git,setup,catalogue,INITIAL,CLEAN,NO_GH,chainOf,runChain,commandWords,OTHER,START,ADDED,recorded,RESOLVED_ALL,stateOf,statusFile,splitSetup,CARRY_SECTION,hostReview,fakeGh,startOnly} from './helpers/review-run-fixtures.mjs';
test('#2301 M11: an automatic split predecessor with an unanswered reached question safely retries all exact links',async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review('## ASC questions\nQ1 Check reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n');
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 const prior=loadReviewStatus([path.join(stateOf(f),'001','review')]);assert(prior.length>1);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');f.review(CLEAN);
 // #2471: each part asked the same question; the others are named 未確認 so the re-check is launched.
 const args=['--in-scope-question','r0.1-Q1',...prior.slice(1).flatMap((_,i)=>['--unreached-question',`r0.${i+2}-Q1`])],head=git(f.repo,'rev-parse','HEAD'),bad=await f.run(args);assert.equal(bad.exitCode,2,bad.stdout);
 const file=statusFile(f,'002'),original=fs.readFileSync(file,'utf8'),last=JSON.parse(original);assert.equal(last.review.previous.length,prior.length);assert.equal(reviewRuns(stateOf(f))[1].state,'failed');
 const retry=bad.stdout.split('\n').find(line=>/: node \S+ review-run /.test(line));assert(retry,bad.stdout);
 const count=f.launches().length;
 for(const invalid of [last.review.previous.slice(0,1),[...last.review.previous.slice(0,-1),{...last.review.previous.at(-1),outputDir:path.join(f.root,'missing')}],[...last.review.previous.slice(0,-1),last.review.previous[0]]]){
  fs.writeFileSync(file,JSON.stringify({...last,review:{...last.review,previous:invalid}}));assert.equal(reviewRuns(stateOf(f))[1].state,'broken');assert.equal((await runReviewRun(commandWords(retry),f.deps)).exitCode,2);assert.equal(f.launches().length,count);
 }
 fs.writeFileSync(file,original);f.review('## ASC findings\n- r0.1-Q1: resolved\nASC-REVIEW high=0 medium=0 low=0 question=0\n');
 const good=await runReviewRun(commandWords(retry),f.deps);assert.equal(good.exitCode,0,good.stdout);assert.equal(git(f.repo,'rev-parse','HEAD'),head);assert.equal(f.launches().length,count+1);
 assert.match(good.stdout,/質問 r0.1-Q1: 対象内の再確認済み/);
});
// #2428 (CodeRabbit on #2431): a first review that carried a record whose only question line is 0 件。 settles that id, but a
// re-check may still name it (--in-scope-question). Its missing answer is the same retryable failure as for any asked id;
// an id outside the chain, or one with another source, stays a broken record.
test('#2428: a missing answer for a settled carried id is a retryable failure, not a broken record',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs'),{createHash}=await import('node:crypto');const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 const first=path.join(f.root,'first');f.review(CLEAN);
 assert.equal((await f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name','repo 初回','--prompt-file',f.requestFile,'--diff-base','main','--output-dir',first]))).status,'completed');
 const zero=createHash('sha256').update('zero count carried').digest('hex'),zid=`r0-${zero}-Q1`,firstStatus=path.join(first,'status.json');
 const carried=JSON.parse(fs.readFileSync(firstStatus,'utf8'));
 carried.review.carriedQuestions=[{source:zero,count:1,result:'## ASC questions\n0 件。\n\nASC-REVIEW high=0 medium=0 low=0 question=0\n',raisedAt:'2026-12-01T00:00:00Z'}];
 fs.writeFileSync(firstStatus,JSON.stringify(carried));
 assert.deepEqual(verifyEvidenceChain(loadReviewStatus([first])).settledQuestions.map(q=>q.id),[zid]);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');f.review(CLEAN);
 const output=path.join(stateOf(f),'001','review');
 await f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name','repo 再確認','--prompt-file',f.requestFile,'--previous-review',first,'--in-scope-question',zid,'--output-dir',output]));
 const file=path.join(output,'status.json'),original=fs.readFileSync(file,'utf8'),last=JSON.parse(original);
 assert.equal(last.status,'failed');assert.equal(last.failure?.cause,'review-question-evidence');assert.deepEqual(last.review.inScopeQuestions.map(q=>q.id),[zid]);
 assert.equal(reviewRuns(stateOf(f))[0].state,'failed',reviewRuns(stateOf(f))[0].problem);
 const other=createHash('sha256').update('another source').digest('hex');
 for(const asked of [[{...last.review.inScopeQuestions[0],statusSha256:other}],[{...last.review.inScopeQuestions[0],id:`r0-${other}-Q1`}]]){
  fs.writeFileSync(file,JSON.stringify({...last,review:{...last.review,inScopeQuestions:asked}}));assert.equal(reviewRuns(stateOf(f))[0].state,'broken',JSON.stringify(asked));
 }
 fs.writeFileSync(file,original);
});
// #2428 (r0-890cae29-Q1 on #2431): a re-check that an ASC before #2428 completed with "なし（…か？）" (a question under the
// current rule, accepted by #2378) and left a Medium open is not linked by a later re-check of the same predecessor.
// additionalBranchFindings reads it by the rule it was saved under: it is a completed review, as one that says None,
// not a failed question attempt whose findings the later re-check would carry. The record is the one v0.5.494 wrote
// (checked against the src of 6f1096f7b): the Reviewer's None is replaced by the old form in result.txt, status.json
// and every ledger copy that names them, so the hashes agree as they did when that version saved it.
test('#2428: an unlinked re-check an earlier ASC completed with a note asking something is not carried as a failed attempt',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs'),{questionCountProblem,parseVerdict}=await import('../src/review-evidence.mjs'),{createHash}=await import('node:crypto');
 const sha=text=>createHash('sha256').update(text).digest('hex'),keyOf=hashes=>sha([...hashes].sort().join(' '));
 const walk=dir=>fs.existsSync(dir)?fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(dir,e.name)):[path.join(dir,e.name)]):[];
 const recheck=(f,out)=>f.deps.runHostSession({...sessionOptions(['claude',f.repo,'--name','repo 再確認','--prompt-file',f.requestFile,'--previous-review',path.join(f.root,'A'),'--output-dir',out]),diffMaxBytes:12000,recheckTestDone:git(f.repo,'rev-parse','HEAD')});
 const OLD_FORM='なし（再現は不要か？）';
 const fixture=async(old)=>{
  const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
  assert.equal((await hostReview(f,f.repo,path.join(f.root,'A'))).status,'completed');
  f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
  f.review(INITIAL.replace('ASC-REVIEW','## ASC questions\nNone\n\nASC-REVIEW').replace('low=1','low=1 question=0'));
  const B=path.join(f.root,'B');assert.equal((await recheck(f,B)).status,'completed');
  if(old){
   const resultFile=path.join(B,'result.txt'),statusPath=path.join(B,'status.json'),before=fs.readFileSync(resultFile,'utf8'),hash=sha(fs.readFileSync(statusPath));
   const after=before.replace('## ASC questions\nNone\n',`## ASC questions\n${OLD_FORM}\n`),status=JSON.parse(fs.readFileSync(statusPath,'utf8'));
   status.review.resultSha256=sha(after);const text=JSON.stringify(status,null,2)+'\n';fs.writeFileSync(resultFile,after);fs.writeFileSync(statusPath,text);
   const pairs=[[hash,sha(text)],[keyOf([hash]),keyOf([sha(text)])],[sha(before),sha(after)],[JSON.stringify(before).slice(1,-1),JSON.stringify(after).slice(1,-1)]];
   const swap=value=>pairs.reduce((out,[from,to])=>out.split(from).join(to),value);
   for(const file of ['asc-review-open','asc-review-expected'].flatMap(dir=>walk(path.join(f.repo,'.git',dir)))){
    fs.writeFileSync(file,swap(fs.readFileSync(file,'utf8')));
    if(swap(path.basename(file))!==path.basename(file))fs.renameSync(file,path.join(path.dirname(file),swap(path.basename(file))));
   }
   assert(Boolean(questionCountProblem(after,parseVerdict(after))),'the current rule reads the old form as a question');
  }
  return f;
 };
 for(const old of [false,true]){
  const f=await fixture(old),cell=old?OLD_FORM:'None';
  const entries=loadReviewStatus([path.join(f.root,'A'),path.join(f.root,'B')]);
  assert.equal(verifyEvidenceChain(entries,{allowOpenLast:true}).ok,true,cell);
  assert.equal(openChain(f.repo)?.medium,1,`${cell}: B's Medium is owed`);
  assert.equal(reviewRunModule.additionalBranchFindings(f.repo,loadReviewStatus([path.join(f.root,'A')])),null,`${cell}: B is no failed attempt of A's re-check`);
  f.review(CLEAN);assert.equal((await recheck(f,path.join(f.root,'C'))).status,'completed',cell);
  assert.doesNotMatch(f.launches().at(-1).input,CARRY_SECTION,`${cell}: B's Medium is not carried into another re-check of A`);
 }
});
test('#2301 M11: a manual split predecessor requires every actual link before treating a missing answer as retryable',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs');const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.commit('lib/extra.mjs','export const extra=1;\n');
 const dirs=['lib/calc.mjs','lib/extra.mjs'].map((_,i)=>path.join(f.root,`manual-${i}`));
 for(const [i,file] of ['lib/calc.mjs','lib/extra.mjs'].entries()){
  f.review(i===0?'## ASC questions\nQ1 Check reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n':CLEAN);
  assert.equal((await f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name','repo 初回','--prompt-file',f.requestFile,'--diff-base','main','--diff-path',file,'--output-dir',dirs[i]]))).status,'completed');
 }
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');f.review(CLEAN);
 const output=path.join(stateOf(f),'001','review'),args=['claude',f.repo,'--name','repo 再確認','--prompt-file',f.requestFile,'--previous-review',dirs[0],'--previous-review',dirs[1],'--in-scope-question','r0.1-Q1'];
 await f.deps.runHostSession(sessionOptions([...args,'--output-dir',output]));
 const file=path.join(output,'status.json'),original=fs.readFileSync(file,'utf8'),last=JSON.parse(original);assert.equal(last.review.previous.length,2);assert.equal(reviewRuns(stateOf(f))[0].state,'failed');
 fs.writeFileSync(file,JSON.stringify({...last,review:{...last.review,previous:[last.review.previous[0],{...last.review.previous[1],statusSha256:'f'.repeat(64)}]}}));assert.equal(reviewRuns(stateOf(f))[0].state,'broken');fs.writeFileSync(file,original);
 f.review('## ASC findings\n- r0.1-Q1: resolved\nASC-REVIEW high=0 medium=0 low=0 question=0\n');const final=await f.deps.runHostSession(sessionOptions([...args,'--output-dir',path.join(f.root,'retry')]));assert.equal(final.status,'completed',JSON.stringify(final.failure));assert.equal(verifyEvidenceChain(loadReviewStatus([...dirs,final.outputDir])).ok,true);
});
// (review L) A split review whose part has no readable catalogue points to that part's result.txt (the split review's
// own directory has none).
test('a split review: a part whose catalogue cannot be read sends the parent to that part\'s result.txt',()=>{
 const dir=tempDir('asc-review-run-split-lines-');
 try{
  const verdict={high:0,medium:1,low:0};
  for(const [name,text] of [['p1',catalogue([{id:'M1',severity:'Medium',where:'a:1',counterexample:'x -> y'}])+'\nASC-REVIEW high=0 medium=1 low=0\n'],['p2','no block\nASC-REVIEW high=0 medium=1 low=0\n']]){
   const d=path.join(dir,name);fs.mkdirSync(d);
   fs.writeFileSync(path.join(d,'result.txt'),text);
   fs.writeFileSync(path.join(d,'status.json'),JSON.stringify({outputDir:d,review:{kind:'initial',round:0,verdict}}));
  }
  const lines=findingLines({schema:'asc-host-session-split/v1',outputDir:dir,parts:[{dir:'p1'},{dir:'p2'}],review:{kind:'initial',round:0,verdict:{high:0,medium:2,low:0}}},'');
  assert.equal(lines.length,1);
  assert(lines[0].includes('組2/2の一覧を作れない')&&lines[0].includes(`指摘は${path.join(dir,'p2','result.txt')}で読む`),lines[0]);
  assert(!fs.existsSync(path.join(dir,'result.txt')));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('light: risk-check says light, nothing is launched',async t=>{
 const f=setup(t,{file:'docs/guide.md',text:'# guide\n'});
 const result=await f.run([]);
 assert.equal(result.exitCode,0);assert.equal(f.launches().length,0);
 assert.match(result.stdout,/^ASC risk-check: path=light head=[0-9a-f]{9} /);
 // #2460: the --test-command the fixture gives is not run there, and the line after the verdict says so.
 assert.deepEqual(result.stdout.split('\n').slice(1).map(l=>/^ASC review-run: 渡した--test-command（.*）は実行しない。risk-checkが軽い道とする文書だけの変更なので/.test(l)),[true]);
 assert.match(result.stderr,/許可されたDraft PR提出とCI確認を行い/);
 // The light verdict of this HEAD is kept in the Git directory: the Stop hook reads it (src/delegation-stop.mjs, astra H2).
 const light=JSON.parse(fs.readFileSync(path.join(reviewStateDir(f.repo),LIGHT_FILE),'utf8'));
 assert.deepEqual([light.head,light.base],[git(f.repo,'rev-parse','HEAD'),'main']);
});

test('authorization: the rules are printed and nothing is launched until --authorization-read; the chain keeps it',async t=>{
 const f=setup(t,{file:'lib/edit.mjs',text:'export const canEdit=(user,doc)=>doc.ownerId===user.id;\n'});
 fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL.replaceAll('lib/calc.mjs','lib/edit.mjs'));
 assert.ok(riskCheck(f.repo,'main').authorization,'the fixture changes an authorization line');
 const stopped=await f.run(['--request-file',f.requestFile]);
 assert.equal(stopped.exitCode,2);assert.equal(f.launches().length,0);
 assert.match(stopped.stdout,/This change touches authorization/);assert.match(stopped.stdout,/Reviewerを起動していない。.*--authorization-read/);
 // The command the stop prints, word for word (it repeats this call's arguments, so the request and the test are kept).
 const launched=await runReviewRun(commandWords(stopped.stdout.split('\n').at(-1)),f.deps);
 assert.equal(launched.exitCode,0,launched.stdout);assert.equal(f.launches().length,1);
 f.commit('lib/edit.mjs','export const canEdit=(user,doc)=>Boolean(user?.id)&&doc?.ownerId===user.id;\n','fix');
 f.review('## ASC findings\n- M1: resolved\n- L1: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const recheck=await f.run([]);
 assert.equal(f.launches().length,2,'the re-check of a chain whose rules were read does not stop again');assert.equal(recheck.exitCode,0,recheck.stdout);
});

test('without the original text, with uncommitted changes, or with bad arguments nothing is launched',async t=>{
 const f=setup(t);f.review(INITIAL);
 const none=await f.run([]);
 assert.equal(none.exitCode,2);assert.equal(f.launches().length,0);assert.equal(f.testRuns(),0,'stopped before the verification');
 assert.match(none.stdout,/^ASC review-run: 特定できない：元要求の原文を会話の記録から特定できない（test）。原文なしではReviewerを起動しない。/m);
 assert.match(none.stdout,/ --issue <N>$/m);assert.match(none.stdout,/ --request-file '<原文の絶対path>'$/m);
 fs.writeFileSync(f.requestFile,'  \n');await assert.rejects(f.run(['--request-file',f.requestFile]),/is empty/);
 fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'changed\n');
 const dirty=await f.run(['--request-file',f.requestFile]);
 assert.equal(dirty.exitCode,2);assert.match(dirty.stdout,/^ASC risk-check: uncommitted changes \(1: M lib\/calc\.mjs\) — Reviewerを起動していない/);assert.match(dirty.stdout,/次の命令でtestの後にcommitしてからレビューする: node \/pkg\/bin\/asc-v05\.mjs review-run \S+ .*--pre-commit && git -C \S+ add -A && git -C \S+ commit -F '<commit messageのfile（worktreeの外）>' && node \/pkg\/bin\/asc-v05\.mjs review-run \S+ .*。/);
 assert.equal(f.launches().length,0);
 for(const args of [[],['--base'],['/w','--issue','x'],['/w','--bogus','1'],['/w','--restart','--restart'],['-x']])assert.throws(()=>reviewRunArgs(args),/review-run|Invalid/,JSON.stringify(args));
 assert.deepEqual(reviewRunArgs(['/w','--uncertain','a','--uncertain','b','--issue','12']).uncertain,['a','b']);
});

test('--issue: the Issue body from gh goes to the request unchanged',async t=>{
 const f=setup(t);f.review(INITIAL);
 const body='## 完了の基準\r\n- 文字列も足す\n\n  字下げも残す  \n';let asked;
 const result=await f.run(['--issue','42'],{ghIssue:(cwd,n)=>{asked=[cwd,n];return {title:'足し算',url:'https://example.test/42',body};}});
 assert.equal(result.exitCode,0,result.stdout);assert.deepEqual(asked,[f.repo,'42']);
 assert(f.launches()[0].input.includes(body));assert.match(f.launches()[0].input,/Issue #42/);
 assert.match(f.launches()[0].args[f.launches()[0].args.indexOf('-n')+1],/^自動: #42 独立レビュー$/);
});
test('--issue whose Issue cannot be read does not stop a review whose request is in the record; the request and the output say so',async t=>{
 const s=recorded(t),captured={session:s.session,origin:()=>s.origin};
 const f=setup(t);f.review(INITIAL);
 const went=await f.run(['--issue','42'],{...captured,...NO_GH});
 assert.equal(went.exitCode,0,went.stdout);assert.equal(f.launches().length,1);
 assert.match(went.stdout,/^ASC review-run: Issue #42 は読めなかった（gh issue view 42 failed \(spawnSync gh ENOENT\)）。会話の原文で依頼した。$/m);
 const input=f.launches()[0].input;
 assert(input.includes(`### 作業開始の発話（worktree-createの直前の利用者の発話）\n\n${START}\n`),'the request of the record, whole');
 assert(input.includes('Issue #42 は読めなかった（gh issue view 42 failed (spawnSync gh ENOENT)）。会話の原文で依頼した'),'the Reviewer is told what it was not given');
 // The chain stays bound to the Issue the parent named: the same command again is its re-check, not another request.
 assert.equal(JSON.parse(fs.readFileSync(path.join(reviewStateDir(f.repo),'001','binding.json'),'utf8')).issue,'42');
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 const again=await f.run(['--issue','42'],{...captured,...NO_GH});
 assert.equal(again.exitCode,0,again.stdout);assert.equal(f.launches().length,2);assert.match(again.stdout,/（再確認1\/2）$/m);
 // An Issue without a body is not read either.
 const g=setup(t);g.review(INITIAL);
 const empty=await g.run(['--issue','42'],{...captured,ghIssue:()=>{throw Error('gh issue view 42 returned no body');}});
 assert.equal(empty.exitCode,0,empty.stdout);assert.match(empty.stdout,/Issue #42 は読めなかった（gh issue view 42 returned no body）。会話の原文で依頼した。/);
 // A file that holds the start of the work in full is the request of the record too.
 const h=setup(t);h.review(INITIAL);fs.writeFileSync(h.requestFile,`${START}\n補足\n`);
 const file=await h.run(['--request-file',h.requestFile,'--issue','42'],{...captured,...NO_GH});
 assert.equal(file.exitCode,0,file.stdout);assert.match(file.stdout,/Issue #42 は読めなかった/);assert(h.launches()[0].input.includes(`${START}\n補足\n`));
 // An Issue that is read goes in beside the request of the record, without the note.
 const k=setup(t);k.review(INITIAL);
 const both=await k.run(['--issue','42'],{...captured,ghIssue:()=>({title:'t',url:'u',body:'Issueの本文'})});
 assert.equal(both.exitCode,0,both.stdout);assert(!both.stdout.includes('読めなかった'));assert(k.launches()[0].input.includes('Issueの本文')&&k.launches()[0].input.includes(START));
});

test('an Issue that cannot be read stops the review that has nothing else; the stop names a command that runs, not a file to write by hand',async t=>{
 const s=recorded(t);
 const ok={ghIssue:(cwd,n)=>({title:`Issue ${n}`,url:'u',body:'Issueの本文'})};
 // No record at all (another Host) and a record whose start cannot be told: the Issue was the only request.
 for(const [name,deps] of [['no record',{}],['unidentified start',{session:s.session,origin:()=>null}]]){
  const f=setup(t);f.review(INITIAL);
  const stopped=await f.run(['--issue','42'],{...deps,...NO_GH});
  assert.equal(stopped.exitCode,2,name);assert.equal(f.launches().length,0,name);assert.equal(f.testRuns(),0,name);
  assert.match(stopped.stdout,/^ASC review-run: Issue #42 を読めない（gh issue view 42 failed \(spawnSync gh ENOENT\)）。会話の記録からも元要求の原文を特定できない（.+）ので、Reviewerを起動していない。/m,name);
  assert(!/fileへ書/.test(stopped.stdout),`${name}: ${stopped.stdout}`);
  // The last line is the command to run once gh reads the Issue: it runs as printed.
  const last=stopped.stdout.split('\n').at(-1);assert.match(last,/^ASC review-run: ghでIssueを読める状態にして（.+）同じ命令を実行する: node /);
  const launched=await runReviewRun(commandWords(last),{...f.deps,...deps,...ok});
  assert.equal(launched.exitCode,0,launched.stdout);assert.equal(f.launches().length,1,name);
 }
 // A file that could not be checked against a record, with an Issue that cannot be read: the Issue is not dropped in
 // silence. The command without --issue is printed, and it runs.
 const g=setup(t);g.review(INITIAL);fs.writeFileSync(g.requestFile,'原文');
 const unverified=await g.run(['--request-file',g.requestFile,'--issue','42'],NO_GH);
 assert.equal(unverified.exitCode,2);assert.equal(g.launches().length,0);
 assert.match(unverified.stdout,/^ASC review-run: Issue #42 を読めない（.+）。--request-fileの内容は会話の記録と照合できていない/m);
 const last=unverified.stdout.split('\n').at(-1);assert.match(last,/--issueを外した同じ命令を実行する: node /);
 const words=commandWords(last);assert(!words.includes('--issue')&&!words.includes('42')&&words.includes('--request-file'),last);
 const launched=await runReviewRun(words,g.deps);assert.equal(launched.exitCode,0,launched.stdout);assert.equal(g.launches().length,1);
});

test('neither the record nor an Issue: always stopped, with the two commands that give the request',async t=>{
 const s=recorded(t);
 for(const [name,deps] of [['no record',{}],['unidentified start',{session:s.session,origin:()=>({...s.origin,sessionId:'ffff0000-other'})}]]){
  const f=setup(t);f.review(INITIAL);
  const none=await f.run([],deps);
  assert.equal(none.exitCode,2,name);assert.equal(f.launches().length,0,name);assert.equal(f.testRuns(),0,name);
  assert.match(none.stdout,/^ASC review-run: 特定できない：元要求の原文を会話の記録から特定できない（.+）。原文なしではReviewerを起動しない。/m,name);
  const lines=none.stdout.split('\n');
  assert.match(lines.at(-2),/^ASC review-run: 元要求がIssueの本文にあるなら: node .+ --issue <N>$/,name);
  assert.match(lines.at(-1),/^ASC review-run: 無ければ、利用者の依頼の原文を一字も変えずに書いたworktreeの外のfileを渡す（要約しない。原文が手元に無ければ止めて利用者に求める）: node .+ --request-file '<原文の絶対path>'$/,name);
  for(const line of lines.slice(-2))assert.equal(commandWords(line)[0],f.repo,line);
 }
});

test('a failed launch exits 2 with the cause and does not count as a review; the next call launches the first review again',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const failing={runHostSession:options=>runHostSession({...options,executable:path.join(f.root,'no-such-claude')})};
 const failed=await f.run(['--request-file',f.requestFile],failing);
 assert.equal(failed.exitCode,2);assert.match(failed.stdout,/host-session failed \(/);assert.match(failed.stdout,/ASC host-session: failed/);
 // What stopped the launch is kept for the Stop hook (a Host that is not there is no review the parent skipped).
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(reviewStateDir(f.repo),FAILED_FILE),'utf8')),{head:git(f.repo,'rev-parse','HEAD'),cause:'host-not-found'});
 const retried=await f.run(['--request-file',f.requestFile]);
 assert.equal(retried.exitCode,0,retried.stdout);
 const status=JSON.parse(fs.readFileSync(path.join(reviewStateDir(f.repo),'002','review','status.json'),'utf8'));assert.equal(status.review.kind,'initial');
});
test('every command the output prints is one review-run accepts, word for word; the dispute form re-checks with the parent\'s basis',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile]);
 const lines=first.stdout.split('\n'),last=lines.at(-1),dispute=lines.find(l=>l.includes('成立しない'));
 for(const line of [last,dispute]){for(const part of chainOf(line).filter(x=>x.startsWith('node '))){const words=commandWords(`: ${part}`);assert.equal(words[0],f.repo);assert.doesNotThrow(()=>reviewRunArgs(words),line);}}
 const g=setup(t,{file:'lib/edit.mjs',text:'export const canEdit=(user,doc)=>doc.ownerId===user.id;\n'});fs.writeFileSync(g.requestFile,'原文');
 const authz=await g.run(['--request-file',g.requestFile]);
 assert.deepEqual(commandWords(authz.stdout.split('\n').at(-1)).slice(1),['--base','main','--request-file',g.requestFile,'--test-command',g.given,'--authorization-read'],'the stop repeats the call as given');
 // The dispute, as printed: a test that shows the basis, then the printed chain (test, the Host's commit, the re-check).
 fs.mkdirSync(path.join(f.repo,'test'),{recursive:true});fs.writeFileSync(path.join(f.repo,'test/calc.test.mjs'),'// add keeps numbers\n');
 f.review('## ASC findings\n- M1 add ignores strings: resolved\n- L1 naming: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const recheck=await runChain(dispute,f.deps);
 assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(f.launches().length,2);
 const input=f.launches()[1].input;
 assert.match(input,/再確認1の前の親の記載/);assert.match(input,/<id>: 成立しない。根拠: <test名と結果>/);assert.match(input,/ASC re-check after remediation/);
 assert(input.includes('原文'),'the first request is kept in the re-check request');
});

test('the start of the work is the prompt before worktree-create, not the longest; the prompts after it are additions (astra H7)',async t=>{
 const s=recorded(t),session=s.session();
 assert.deepEqual(session.entries.map(e=>e.text),[OTHER,START,ADDED],'the user\'s prompts only: no tool result, meta, notification, compact summary or subagent task');
 assert.deepEqual(sessionTexts({sessionId:s.sid,configDirectory:s.config}).texts,[OTHER],'sessionTexts keeps its length floor');
 assert.equal(sessionEntries({sessionId:undefined,configDirectory:s.config}).entries,null);
 assert.equal(sessionEntries({sessionId:'other-session',configDirectory:s.config}).entries,null);
 const got=sessionRequest({origin:s.origin,session});
 assert.equal(got.ok,true);assert.equal(got.start,START,'the shorter prompt of this work, not the longer unrelated one');
 assert.deepEqual(got.additions.map(e=>e.text),[ADDED]);assert.deepEqual(got.earlier,[OTHER],'kept as context, marked as possibly another matter');
 assert.equal(got.lastAt,3000);
 assert(got.text.indexOf(START)<got.text.indexOf(OTHER)&&got.text.indexOf(OTHER)<got.text.indexOf(ADDED));
 // The session made another worktree at 1500: the prompt before that belongs to that work.
 assert.deepEqual(sessionRequest({origin:s.origin,session,boundary:1500}).earlier,[]);
 // The file check follows the start: the unrelated longest prompt alone is a mismatch, this work's prompt passes.
 assert.deepEqual(originalCheck(OTHER,got,session),{ok:false,kind:'mismatch',missing:[START]});
 assert.equal(originalCheck(`依頼:\n足し算で文字列の数も\n足せるようにする。\n`,got,session).ok,true,'line breaks aside, the whole start is there');
 assert.equal(originalCheck(`${OTHER}\n文字列も足す（要約）`,got,session).ok,false,'the other prompt with a summary of this one');

 const f=setup(t);f.review(INITIAL);
 const deps={session:s.session,origin:()=>s.origin};
 const result=await f.run([],deps);
 assert.equal(result.exitCode,0,result.stdout);assert.equal(f.launches().length,1);
 assert.match(result.stdout,/^ASC review-run: 元要求の原文を会話の記録から取り込んだ（作業開始の発話「足し算で文字列の数も足せるようにする。」、その前の発話1件、追記1件）。$/m);
 const input=f.launches()[0].input;
 assert(input.includes(`### 作業開始の発話（worktree-createの直前の利用者の発話）\n\n${START}\n`));assert(input.includes(ADDED));
 assert(!input.includes('サブエージェントへの依頼')&&!input.includes('Summary:'));
 assert.match(input,/### 依頼の原文（この会話の記録からreview-runが取り込んだ。親は書いていない）/);
 // A file that is a summary: a mismatch, said as one, and nothing is launched.
 const g=setup(t);g.review(INITIAL);fs.writeFileSync(g.requestFile,'文字列も足せるようにする（要約）。');
 const mismatch=await g.run(['--request-file',g.requestFile],deps);
 assert.equal(mismatch.exitCode,2);assert.equal(g.launches().length,0);
 assert.match(mismatch.stdout,/^ASC review-run: 不一致：.*作業の開始の発話.*を全文では含まない.*--request-fileを外して実行すれば、この命令が会話の記録から原文を取り込む.*欠けている文: 「足し算で文字列の数も足せるようにする。」$/m);
 fs.writeFileSync(g.requestFile,`${START}\n補足\n`);
 const passed=await g.run(['--request-file',g.requestFile],deps);
 assert.equal(passed.exitCode,0,passed.stdout);assert(!passed.stdout.includes('照合できなかった'));assert(g.launches()[0].input.includes(`${START}\n補足\n`));
});

test('a start that cannot be identified stops, and is told apart from a mismatch and from no record at all',async t=>{
 const s=recorded(t),session=s.session();
 const cases={
  'no origin record':null,
  'a worktree made by another session':{...s.origin,sessionId:'ffff0000-other'},
  'a worktree made without a session':{...s.origin,sessionId:null},
  'no prompt before the worktree':{...s.origin,createdAt:500},
 };
 for(const [name,origin] of Object.entries(cases)){
  const got=sessionRequest({origin,session});
  assert.deepEqual([got.ok,got.kind],[false,'unidentified'],name);
  const f=setup(t);f.review(INITIAL);
  const stopped=await f.run([],{session:s.session,origin:()=>origin});
  assert.equal(stopped.exitCode,2,name);assert.equal(f.launches().length,0,name);
  assert.match(stopped.stdout,/^ASC review-run: 特定できない：元要求の原文を会話の記録から特定できない（/m,name);
  // A file that holds none of the user's prompts in full stops as unidentified (not as a mismatch)...
  fs.writeFileSync(f.requestFile,'文字列も足す（要約）');
  const summary=await f.run(['--request-file',f.requestFile],{session:s.session,origin:()=>origin});
  assert.equal(summary.exitCode,2,name);assert.match(summary.stdout,/^ASC review-run: 特定できない：.*どれも全文では含まない/m);assert(!summary.stdout.includes('不一致'));
  // ...one that holds a prompt in full passes, saying that this is all that was checked; the Issue passes alone.
  fs.writeFileSync(f.requestFile,OTHER);
  const held=await f.run(['--request-file',f.requestFile],{session:s.session,origin:()=>origin});
  assert.equal(held.exitCode,0,held.stdout);assert.match(held.stdout,/作業開始の発話を特定できない（.*）。このsessionの利用者の発話の1つを全文で含むことだけ確かめた/);
  const h=setup(t);h.review(INITIAL);
  const byIssue=await h.run(['--issue','42'],{session:s.session,origin:()=>origin,ghIssue:()=>({title:'足し算',url:'https://example.test/42',body:START})});
  assert.equal(byIssue.exitCode,0,byIssue.stdout);assert.equal(h.launches().length,1);
 }
 // No record at all (another Host): the file passes as unverified, and without a file the call stops.
 assert.deepEqual([sessionRequest({origin:s.origin,session:{sessionId:null,entries:null,reason:'x'}}).kind],['no-record']);
 const g=setup(t);g.review(INITIAL);fs.writeFileSync(g.requestFile,'原文');
 const unverified=await g.run(['--request-file',g.requestFile]);
 assert.match(unverified.stdout,/元要求の原文を会話の記録と照合できなかった（test）/);assert.equal(g.launches().length,1);
});

test('worktree-create\'s origin record: written once, read back, and the session\'s previous worktree bounds the earlier prompts',t=>{
 const f=setup(t);
 const first=recordOrigin(f.repo,{base:'main',issue:12,sessionId:'0123abcd-session',now:5000});
 assert.deepEqual(first,{schema:'asc-review-origin/v1',sessionId:'0123abcd-session',createdAt:5000,base:'main',issue:12});
 assert.equal(recordOrigin(f.repo,{base:'x',issue:1,sessionId:'0123abcd-session',now:9000}),null,'a later call never moves the start');
 assert.deepEqual(readOrigin(reviewStateDir(f.repo)),first);
 assert.equal(recordOrigin(f.repo+'-missing',{}),null,'not a Git directory: nothing, no throw');
 assert.equal(git(f.repo,'status','--porcelain','--untracked-files=all'),'','the record is in the Git directory');
 const wt=path.join(f.root,'wt2');git(f.repo,'worktree','add','-q','-b','w2',wt,'main');
 const second=recordOrigin(wt,{base:'main',issue:13,sessionId:'0123abcd-session',now:7000});
 assert.equal(originBoundary(wt,second),5000,'the same session\'s earlier worktree');
 assert.equal(originBoundary(f.repo,first),0);
 assert.equal(originBoundary(wt,{...second,sessionId:'ffff0000-other'}),0,'another session\'s worktrees do not bound it');
 assert.equal(recordOrigin(path.join(f.root,'wt2'),{sessionId:'bad id',now:1}),null);
});

test('the declared test runs once inside the call (risk-check runs none); a failure stops with the test name and the log',async t=>{
 // #2179 (design C): risk-check runs no test (only a docs-only change is light); review-run runs the declared test.
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const ok=await f.run(['--request-file',f.requestFile]);
 assert.equal(ok.exitCode,0,ok.stdout);assert.equal(f.testRuns(),1,'the declared test ran once');
 assert.match(f.launches()[0].input,/（\.agent-skill-chain\/light-path\.jsonのtestCommand）をASCがHEAD [0-9a-f]{40}で実行：成功/);
 // Code that names nothing (light under the earlier rule): review-run runs the declared test once; a failure stops.
 const g=setup(t,{testCommand:true});fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);g.failTests(true);
 const failed=await g.run(['--request-file',g.requestFile]);
 assert.equal(failed.exitCode,2);assert.equal(g.launches().length,0,'no Reviewer while the test fails');
 assert.equal(g.testRuns(),1,'the declared test ran once');
 assert.match(failed.stdout,/test（.*project-test.*）が失敗した（exit 1）。Reviewerを起動していない。落ちたtest: ✖ add keeps strings \(1ms\)。直し、編集と同じBashの末尾で review-run <worktree> --pre-commit && git -C <worktree> add -A && git -C <worktree> commit -F '<commit messageのfile（worktreeの外）>' && review-run <worktree> を実行する（testが通ってからcommitする）。log: .+/);
 // A first review that ran: the re-check runs the declared test once, in host-session's gate, not in review-run.
 const h=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(h.requestFile,'原文');h.review(INITIAL);
 await h.run(['--request-file',h.requestFile]);h.commit('src/api/route.mjs','export const route=2;\n','fix');
 h.review('## ASC findings\n- M1: resolved\n- L1: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const recheck=await h.run([]);assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(h.testRuns(),2,'one run for the first review, one for the re-check');
});

test('without a declared test: --test-command runs (and runs again before each re-check), a failing one stops, none at all stops, --no-test says so',async t=>{
 const g=setup(t);fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);
 const missing=await runReviewRun([g.repo,'--base','main','--request-file',g.requestFile],g.deps);
 assert.equal(missing.exitCode,2);assert.equal(g.launches().length,0);
 assert.match(missing.stdout,/testCommandが無いので、--test-command '<testの命令>'を付ける（検証が無いprojectなら--no-test '<理由>'）。Reviewerを起動していない。/);
 const skipped=await g.run(['--request-file',g.requestFile,'--no-test','文書だけのproject']);
 assert.equal(skipped.exitCode,0,skipped.stdout);assert.match(g.launches()[0].input,/検証は未実行（親の理由: 文書だけのproject）/);
 const h=setup(t);fs.writeFileSync(h.requestFile,'原文');h.review(INITIAL);h.failTests(true);
 const failing=await h.run(['--request-file',h.requestFile]);
 assert.equal(failing.exitCode,2);assert.equal(h.launches().length,0);assert.equal(h.testRuns(),1);
 assert.match(failing.stdout,/test（.*project-test.*）が失敗した（exit 1）。Reviewerを起動していない。落ちたtest: ✖ add keeps strings \(1ms\)。/);
 h.failTests(false);
 const first=await h.run(['--request-file',h.requestFile]);assert.equal(first.exitCode,0,first.stdout);assert.equal(h.testRuns(),2);
 h.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');h.failTests(true);
 const recheckFails=await runReviewRun([h.repo],h.deps);
 assert.equal(recheckFails.exitCode,2);assert.equal(h.launches().length,1,'the stored --test-command fails before the re-check: no launch');assert.equal(h.testRuns(),3);
 h.failTests(false);h.review('## ASC findings\n- M1: resolved\n- L1: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const recheck=await runReviewRun([h.repo],h.deps);assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(h.launches().length,2);assert.equal(h.testRuns(),4);
 assert.throws(()=>reviewRunArgs(['/w','--test-command','a','--no-test','b']),/not both/);
});

test('the CLI prints the short result and the help names review-run',t=>{
 const help=spawnSync(process.execPath,[CLI,'review-run','--help'],{encoding:'utf8'});
 assert.equal(help.status,0);assert.match(help.stdout,/review-run <worktree>/);
 const f=setup(t);
 // No request argument and no session to read (the test's own session id is not passed on): it stops, exit 2.
 // Inside Claude Code (CLAUDECODE=1) by the test's own setting, not by the environment the suite runs in (CI has none).
 const env={...process.env,CLAUDECODE:'1'};delete env.CLAUDE_CODE_SESSION_ID;
 const cli=spawnSync(process.execPath,[CLI,'review-run',f.repo,'--base','main'],{encoding:'utf8',env});
 assert.equal(cli.status,2,cli.stderr);assert.match(cli.stdout,/特定できない：元要求の原文を会話の記録から特定できない（CLAUDE_CODE_SESSION_ID が無い）/);
 const caps=JSON.parse(spawnSync(process.execPath,[CLI,'capabilities'],{encoding:'utf8'}).stdout);assert(caps.commands.includes('review-run'));
});

test('a re-check of code after the protected file is dropped: risk-check runs no test, the re-check runs the declared test, a failing one stops (#2179 review M1)',async t=>{
 // The first review is normal (a protected path); the fix drops that file, and HEAD's diff (code) is still normal by its
 // kind (#2179 re-check M3): risk-check runs no test, and the re-check verifies before its launch.
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);assert.equal(f.launches().length,1);
 fs.rmSync(path.join(f.repo,'src'),{recursive:true});f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','drop the route, fix M1');
 const gate=riskCheck(f.repo,'main');
 assert.equal(gate.path,'normal');assert(gate.reasons.some(x=>/lib\/calc\.mjs: not a plain document/.test(x)),gate.reasons.join('; '));assert.equal(gate.testLog,undefined,'risk-check runs no test');
 f.failTests(true);
 const failing=await f.run([]);
 assert.notEqual(failing.exitCode,0,failing.stdout);assert.equal(f.launches().length,1,'a failing test stops the re-check');
 f.failTests(false);f.review('## ASC findings\n- M1 add ignores strings: resolved\n- L1 naming: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const recheck=await f.run([]);
 assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(f.launches().length,2,'the passing test does not stop the re-check');
 assert(!recheck.stdout.includes('通らない'));
 assert.match(recheck.stdout,/^ASC-REVIEW high=0 medium=0 low=0（再確認1\/2）$/m);
});

test('CodeRabbit 2nd (review-run:871, 878): an earlier prompt stands in for an unreadable Issue only when it names that Issue, and then it is in the request',async t=>{
 const e=(text,at,uuid)=>({text,at,uuid}),origin={schema:'asc-review-origin/v1',sessionId:'s',createdAt:2500,base:'main',issue:42};
 // Another matter before the start (it does not name #42): not the Issue's request, so no Reviewer without the body.
 const other={session:()=>({sessionId:'s',entries:[e(OTHER,1000,'u0'),e('#42を実装して',2000,'u1')]}),origin:()=>origin};
 const f=setup(t);f.review(CLEAN);
 const stopped=await f.run([],{...other,...NO_GH});
 assert.equal(stopped.exitCode,2,stopped.stdout);assert.equal(f.launches().length,0);assert.match(stopped.stdout,/Issue #42 を指すだけで、その本文を読めない/);
 // A prompt before the start that names #42 and says what it needs: the review goes on, and that prompt reaches the
 // Reviewer also when the request comes from a file that holds the start alone.
 const req='#42 の要件：空欄はエラーにする。全角の数字も受け付ける。';
 const named={session:()=>({sessionId:'s',entries:[e(req,1000,'u0'),e('#42を実装して',2000,'u1')]}),origin:()=>origin};
 const g=setup(t);g.review(CLEAN);fs.writeFileSync(g.requestFile,'#42を実装して\n');
 const went=await g.run(['--request-file',g.requestFile],{...named,...NO_GH});
 assert.equal(went.exitCode,0,went.stdout);assert.match(went.stdout,/Issue #42 は読めなかった/);
 assert(g.launches()[0].input.includes(req),'the prompt that carries the request is in the request');
 const h=setup(t);h.review(CLEAN);
 const captured=await h.run([],{...named,...NO_GH});
 assert.equal(captured.exitCode,0,captured.stdout);assert(h.launches()[0].input.includes(req));
});
test('ambiguous prose requires an explicit origin Issue or a request file, without inferring repository identity',async t=>{
 for(const start of ['対象:https://github.com/acme/lib の #42','acme/lib の #42','src/form の #42']){
  const {f,calls}=fakeGh(t);f.review(CLEAN);
  const stopped=await f.run([],startOnly(start));
  assert.equal(stopped.exitCode,2,stopped.stdout);assert.equal(calls().length,0);
  assert.match(stopped.stdout,/github.com\/own\/proj Issue #42/);
  const originLine=stopped.stdout.split('\n').find(line=>line.includes('この候補が正しければ'));
  assert(originLine);
  const explicit=await runReviewRun(commandWords(originLine),{...f.deps,...startOnly(start)});
  assert.equal(explicit.exitCode,0,explicit.stdout);assert.equal(calls().length,1);
  assert.match(explicit.stdout,/--issueの取得先: github.com\/own\/proj Issue #42/);
 }
 const start='other/lib の #42';
 const {f,calls}=fakeGh(t);f.review(CLEAN);
 const stopped=await f.run([],startOnly(start));assert.equal(stopped.exitCode,2,stopped.stdout);
 const fileLine=stopped.stdout.split('\n').find(line=>line.includes('別repositoryの要求なら'));
 assert(fileLine?.includes("'<原文の絶対path>'"),fileLine);
 fs.writeFileSync(f.requestFile,start+'\n\n## Issue #42 の本文\n空欄を拒否する。');
 const supplied=await runReviewRun(commandWords(fileLine.replace("'<原文の絶対path>'",shellArg(f.requestFile))),{...f.deps,...startOnly(start)});
 assert.equal(supplied.exitCode,0,supplied.stdout);assert.equal(calls().length,0);
 assert(f.launches()[0].input.includes('空欄を拒否する。'));
});
test('issueRefs and mentionsIssue tell the repository a reference names',()=>{
 const own={host:'github.com',repo:'own/proj'};
 assert.deepEqual(reviewRunModule.issueRefs('acme/lib#42 と #43 と https://github.com/o/r/issues/44').map(r=>[r.number,r.repository]),[['42',{host:null,repo:'acme/lib'}],['43',null],['44',{host:'github.com',repo:'o/r'}]]);
 assert.equal(reviewRunModule.issueRefs('https://github.com:8443/own/proj/issues/42')[0].repository,false,'a URL with a port is no reference of this repository');
 for(const text of ['対象:https://github.com/acme/lib の #42','src/form の #42','acme/lib #42','git@github-work:acme/lib の #42'])assert.equal(reviewRunModule.repositoryAmbiguous(text),true,text);
 assert.equal(reviewRunModule.repositoryAmbiguous('#42 を実装して'),false);
 for(const ch of ['A','あ']){assertLinear(text=>reviewRunModule.issueRefs(text),n=>ch.repeat(n),`issueRefs ${ch}`);assertLinear(text=>reviewRunModule.issueReference(text),n=>`#42 ${ch.repeat(n)}`,`issueReference ${ch}`);}
 const ownRepo=()=>({host:'github.com',repo:'own/proj'});
 assert.equal(reviewRunModule.foreignIssue('src/form の #42','42',ownRepo),null,'a path is never inferred as a repository');
 assert.match(reviewRunModule.foreignIssue('acme/lib#42','42',ownRepo),/another repository/);
 assert.equal(reviewRunModule.issueRefs('https://a.example/?u=https://github.com/own/proj/issues/42')[0].repository,false,'a URL inside another URL is no reference of this repository');
 assert.equal(mentionsIssue('acme/lib#42 の件で、空欄をエラーにしてほしい。',42,own),false);
 assert.equal(mentionsIssue('https://github.com/acme/lib/issues/42 の件で',42,own),false);
 assert.equal(mentionsIssue('#42 の件で',42,own),true);
 assert.equal(mentionsIssue('Own/Proj#42 の件で',42,own),true);
 assert.equal(mentionsIssue('own/proj#42 の件で',42,null),false,'a repository that cannot be compared is not this one');
});
