// Moved 1:1 from test/test_review_run_2448.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_review_run_2448.feature.
// #2448: a parent session that delegates its work to subagents makes worktrees without a new prompt of the user. The
// prompt before such a worktree-create (a progress question, an answer about another Issue) is not this work's request:
// review-run does not take it, takes no other prompt in its place (nor the text the parent gave the subagent), and stops
// for --issue (the worktree's Issue, filled in) or --request-file; worktree-create's next line says the same up front.
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sessionEntries,sessionRequest,recordOrigin,readOrigin,reviewStateDir,originBoundary,originNext,requestCaptured,requestCapture,questionsOnly} from '../../../src/review-run.mjs';
import {nextCommand} from '../../../src/worktree-execution.mjs';
import {tempDir} from '../../helpers/temp-dir.mjs';
import {git,setup,INITIAL,START,RESOLVED_ALL} from '../../helpers/review-run-fixtures.mjs';

const SID='0123abcd-delegating';
const QUESTION='あとどれくらいで全部終わりそう？',OTHER_ISSUE='#2429：Bashの許可を待って止まっています。 許可します。';
const DELEGATION='Issue #45 を直してPRを作るまで進める。完了の基準は空文字列をエラーにすること。';
/** A Claude Code record of the shape read on Claude Code 2.1.353: the user's prompts, a task notification queued while
 * the model worked, and the subagent's task as the first row of subagents/agent-<id>.jsonl (isSidechain). */
function record(t,prompts){
 const config=tempDir('asc-2448-config-');t.after(()=>fs.rmSync(config,{recursive:true,force:true}));
 const project=path.join(config,'projects','-repo');fs.mkdirSync(path.join(project,SID,'subagents'),{recursive:true});
 const at=ms=>new Date(ms).toISOString();
 const rows=prompts.map(([ms,text],i)=>({type:'user',uuid:`h${i}`,promptId:`p${i}`,timestamp:at(ms),origin:{kind:'human'},message:{role:'user',content:[{type:'text',text}]}}));
 rows.push({type:'attachment',uuid:'n1',timestamp:at(1400),attachment:{type:'queued_command',commandMode:'task-notification',origin:{kind:'task-notification'},prompt:'<task-notification>a subagent finished its work and reported</task-notification>'}});
 fs.writeFileSync(path.join(project,`${SID}.jsonl`),rows.map(r=>JSON.stringify(r)).join('\n')+'\n');
 fs.writeFileSync(path.join(project,SID,'subagents','agent-a2448.jsonl'),JSON.stringify({type:'user',isSidechain:true,agentId:'a2448',uuid:'s1',timestamp:at(2600),message:{role:'user',content:DELEGATION}})+'\n');
 const session=(o={})=>sessionEntries({sessionId:o.sessionId??SID,configDirectory:config});
 return {session};
}
const origin=(createdAt,issue)=>({schema:'asc-review-origin/v1',sessionId:SID,createdAt,base:'main',issue});

Then(...nodeTest('a prompt the user said before the session\'s previous worktree, a prompt naming other Issues only, or questions only, is not this work\'s start',undefined,t=>{
 const r=record(t,[[1000,QUESTION]]),session=r.session();
 assert.deepEqual(session.entries.map(e=>e.text),[QUESTION],'the subagent\'s task and the notification are not the user\'s prompts');
 const stop=(o,boundary=0)=>{const got=sessionRequest({origin:o,session,boundary});assert.deepEqual([got.ok,got.kind],[false,'unidentified'],JSON.stringify(got));return got.reason;};
 // The incident: the question was said at 1000; the session made a worktree at 1500 and this one at 2500.
 assert.match(stop(origin(2500,45),1500),/「あとどれくらいで全部終わりそう？」は、同じsessionが前のworktreeを作るより前のもので/);
 // A question only, even for the first worktree of the session.
 assert.match(stop(origin(1500,44)),/質問だけで、この作業の依頼と決められない/);
 // Another Issue named, not this one.
 const other=record(t,[[1000,OTHER_ISSUE]]).session();
 const got=sessionRequest({origin:origin(1500,2448),session:other});
 assert.deepEqual([got.ok,got.kind],[false,'unidentified']);assert.match(got.reason,/別のIssue（#2429）を挙げ、このworktreeのIssue #2448 を挙げない/);
 // Never another prompt in its place: an older request of the user stays unused, the start is not identified.
 const older=record(t,[[500,START],[1000,QUESTION]]).session();
 assert.equal(sessionRequest({origin:origin(1500,44),session:older}).ok,false);
 // Taken: a request (also before an earlier worktree when it names this Issue), the worktree's Issue in a question,
 // an Issue-less worktree's request, a request with no Issue named.
 const own=record(t,[[1000,'#44と#45を並行で直して']]).session();
 assert.equal(sessionRequest({origin:origin(2500,45),session:own,boundary:1500}).ok,true,'names this worktree\'s Issue');
 assert.equal(sessionRequest({origin:origin(2500,46),session:own,boundary:1500}).ok,false,'names others only, before the previous worktree');
 assert.equal(sessionRequest({origin:origin(1500,45),session:record(t,[[1000,'#45を直してもらえる？']]).session()}).ok,true);
 assert.equal(sessionRequest({origin:origin(1500,null),session:record(t,[[1000,START]]).session()}).ok,true);
 assert.equal(sessionRequest({origin:origin(1500,45),session:record(t,[[1000,START]]).session()}).ok,true);
 assert.equal(questionsOnly('進捗は？ 見つかった不具合は全て対応済み？'),true);
 assert.equal(questionsOnly('直して。終わったら教えて？'),false);assert.equal(questionsOnly(''),false);
},{mayskip:false}));

Then(...nodeTest('review-run stops with the worktree\'s Issue filled in, launches nothing, and goes on with --issue; the subagent\'s task is never the request',undefined,async t=>{
 const r=record(t,[[1000,QUESTION]]);
 const f=setup(t);f.review(INITIAL);
 const deps={session:r.session,origin:()=>origin(2500,45),boundary:()=>1500};
 const stopped=await f.run([],deps);
 assert.equal(stopped.exitCode,2,stopped.stdout);assert.equal(f.launches().length,0);
 assert.match(stopped.stdout,/^ASC review-run: 特定できない：元要求の原文を会話の記録から特定できない（worktree-createの直前の利用者の発話「あとどれくらいで全部終わりそう？」は、/m);
 assert.match(stopped.stdout,/^ASC review-run: 元要求がIssueの本文にあるなら: .* --issue 45$/m);
 assert.match(stopped.stdout,/^ASC review-run: 取り込まなかった発話がこの作業の依頼なら.*Issueと併せて渡す: .* --issue 45 --request-file '<原文の絶対path>'$/m);
 const passed=await f.run(['--issue','45'],{...deps,ghIssue:()=>({title:'空文字列',url:'https://example.test/45',body:'空文字列はエラーにする。'})});
 assert.equal(passed.exitCode,0,passed.stdout);assert.equal(f.launches().length,1);
 const input=f.launches()[0].input;
 assert(input.includes('空文字列はエラーにする。'));assert(!input.includes(QUESTION),'the question is not the request');assert(!input.includes(DELEGATION),'nor the parent\'s task text');
},{mayskip:false}));

Then(...nodeTest('a worktree removed after its merge still bounds the session\'s next start (the common log); requestCaptured and the next line agree',undefined,t=>{
 const f=setup(t);
 const wt1=path.join(f.root,'wt1'),wt2=path.join(f.root,'wt2');
 git(f.repo,'worktree','add','-q','-b','w1',wt1,'main');recordOrigin(wt1,{base:'main',issue:44,sessionId:SID,now:1500});
 git(f.repo,'worktree','remove','--force',wt1);
 git(f.repo,'worktree','add','-q','-b','w2',wt2,'main');const second=recordOrigin(wt2,{base:'main',issue:45,sessionId:SID,now:2500});
 assert.equal(originBoundary(wt2,second),1500,'the removed worktree\'s time is read from the common log');
 assert.equal(originNext(wt2,{...second,createdAt:1000}),1500);
 assert.equal(originBoundary(wt2,{...second,sessionId:'ffff0000-other'}),0,'another session\'s worktrees do not bound it');
 const r=record(t,[[1000,'足し算で文字列の数も足せるようにする。']]);
 assert.deepEqual(readOrigin(reviewStateDir(wt2)),second);
 assert.equal(requestCaptured(wt2,{session:r.session}),false,'the prompt before the removed worktree is not this work\'s');
 const capture=requestCapture(wt2,{session:r.session});assert.match(capture.reason,/前のworktreeを作るより前のもの/);
 const line=nextCommand(wt2,'main',{packageRoot:f.root,platform:'linux',captured:capture.ok,skipped:capture.reason,issue:45,testDeclared:true});
 assert.match(line,/ review-run \S+ --issue 45（/);assert(!line.includes('<原文の絶対path>'));
 assert.match(line,/前のworktreeを作るより前のもの.*Issue #45 の本文として渡す。取り込まなかった発話がこの作業の依頼なら.*--request-file <file>で--issue 45に足す。Issueを読めない（ghが無い等）なら/);
 const none=nextCommand(wt2,'main',{packageRoot:f.root,platform:'linux',captured:false,issue:null,testDeclared:true});
 assert.match(none,/--request-file '<原文の絶対path>'/);assert.match(none,/会話の記録が無いか読めない/);
 // The session's first worktree after a request: taken.
 const wt3=path.join(f.root,'wt3');git(f.repo,'worktree','add','-q','-b','w3',wt3,'main');recordOrigin(wt3,{base:'main',issue:46,sessionId:'0123abcd-fresh',now:2500});
 const fresh=o=>({...r.session(),sessionId:o.sessionId});
 assert.equal(requestCaptured(wt3,{session:fresh}),true);
},{mayskip:false}));

Then(...nodeTest('a chain whose first review took its start from the record before this change goes on to its re-check where the start is no longer identified',undefined,async t=>{
 const r=record(t,[[1000,START]]);
 const f=setup(t);f.review(INITIAL);
 const first=await f.run([],{session:r.session,origin:()=>origin(2500,45),boundary:()=>0});
 assert.equal(first.exitCode,0,first.stdout);assert.match(first.stdout,/元要求の原文を会話の記録から取り込んだ/);
 // Now the session's earlier worktree is known (the common log): the start is not identified, the chain's request holds.
 f.review(RESOLVED_ALL);f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 const recheck=await f.run([],{session:r.session,origin:()=>origin(2500,45),boundary:()=>1500});
 assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(f.launches().length,2);
 assert(!recheck.stdout.includes('特定できない：'),recheck.stdout);
 assert(f.launches()[1].input.includes(START),'the first request is kept in the re-check');
},{mayskip:false}));

Then(...nodeTest('a request that names a related Issue (「#2434で見つけた問題を起票して直して」) stops for the filed Issue, and the printed way gives the user\'s words beside the Issue',undefined,async t=>{
 const REQUEST='#2434で見つけた問題を起票して直して';
 const r=record(t,[[1000,REQUEST]]);
 const f=setup(t);f.review(INITIAL);
 const deps={session:r.session,origin:()=>origin(1500,2448),ghIssue:()=>({title:'元要求',url:'https://example.test/2448',body:'Issueの本文：委任の発話を元要求にしない。'})};
 const stopped=await f.run([],deps);
 assert.equal(stopped.exitCode,2,stopped.stdout);assert.equal(f.launches().length,0);
 assert.match(stopped.stdout,/別のIssue（#2434）を挙げ、このworktreeのIssue #2448 を挙げない/);
 // The printed line, with the user's prompt written word for word in the file: both reach the Reviewer.
 const line=stopped.stdout.split('\n').find(l=>l.includes('Issueと併せて渡す'));
 const file=path.join(path.dirname(f.requestFile),'skipped-request.md');fs.writeFileSync(file,`${REQUEST}\n`);
 const words=line.slice(line.indexOf(': node ')+2).split(' --issue ')[1].split(' ');
 assert.deepEqual(words,['2448','--request-file',"'<原文の絶対path>'"]);
 const passed=await f.run(['--issue','2448','--request-file',file],deps);
 assert.equal(passed.exitCode,0,passed.stdout);assert.equal(f.launches().length,1);
 const input=f.launches()[0].input;assert(input.includes(REQUEST),'the user\'s words');assert(input.includes('Issueの本文：委任の発話を元要求にしない。'),'the Issue');
},{mayskip:false}));
