// #2491: a re-check adds the user's prompts after the first review only where the working Agent chose them by number
// (--include-utterance). review-run numbers the prompts (one number per prompt, kept), copies the chosen ones from the
// record one character unchanged (request-additions.md, its hash in the review record), says the ones not chosen with
// their count once the run completes, and never asks the user (the human) to copy or edit anything. Nothing is chosen
// from the record by itself (the record a subagent's call reads is the parent's, which holds other matters).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {sessionEntries,reviewStateDir,restartRequestText} from '../src/review-run.mjs';
import * as sessionRequest from '../src/session-request.mjs';
import {loadReviewStatus,verifyEvidenceChain,entryProblem} from '../src/review-evidence.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {git,setup,INITIAL,CLEAN,RESOLVED_ALL,reviewStatusLists,chainOf,splitChain,runChain} from './helpers/review-run-fixtures.mjs';
const mergeBase=f=>{
 git(f.repo,'checkout','-q','main');f.commit('docs/other.md','other\n','base advances');
 git(f.repo,'checkout','-q','feature');git(f.repo,'merge','-q','--no-ff','-m','Merge main','main');
};

const SID='0123abcd-parent-2491';
const sha=text=>createHash('sha256').update(text).digest('hex');
// The parent made worktrees for #44 at 1500, #45 (this one) at 2500 and #46 at 3500; its user's prompts, some of another
// work (another Issue, no Issue at all), some of this one (with and without its number), one of two text blocks.
const PROMPTS=[
 [1000,'進捗はどう？'],
 [2000,'#2429：Bashの許可を待って止まっています。 許可します。'],
 [3000,'#46 も同じ方法で直して。'],
 [3100,'#45 では負の数もエラーにしてください。'],
 [3200,['空欄もエラーにしてください。','前後の空白だけの入力も空欄として扱う。']],
 [3300,'帳票の余白も直して。'],
 [4000,'請求書の様式も変えて。'],
 [4100,'エラー文言は日本語にしてください。'],
];
/** The parent's Claude Code record, rewritten by add() (the user says more), and the subagent's task that is not the user's. */
function record(t,prompts=PROMPTS){
 const config=tempDir('asc-2491-config-');t.after(()=>fs.rmSync(config,{recursive:true,force:true}));
 const project=path.join(config,'projects','-repo');fs.mkdirSync(path.join(project,SID,'subagents'),{recursive:true});
 const at=ms=>new Date(ms).toISOString(),list=[...prompts];
 const write=()=>fs.writeFileSync(path.join(project,`${SID}.jsonl`),list.map(([ms,text],i)=>JSON.stringify({type:'user',uuid:`h${i}`,promptId:`p${i}`,timestamp:at(ms),origin:{kind:'human'},message:{role:'user',content:[text].flat().map(text=>({type:'text',text}))}})).join('\n')+'\n');
 write();
 fs.writeFileSync(path.join(project,SID,'subagents','agent-a2491.jsonl'),JSON.stringify({type:'user',isSidechain:true,agentId:'a2491',uuid:'s1',timestamp:at(2600),message:{role:'user',content:'Issue #45 を直してPRを作る。'}})+'\n');
 return {session:()=>sessionEntries({sessionId:SID,configDirectory:config}),add:(ms,text)=>{list.push([ms,text]);write();}};
}
const delegated=(t,prompts)=>{
 const r=record(t,prompts);
 return {r,deps:{session:r.session,origin:()=>({schema:'asc-review-origin/v1',sessionId:SID,createdAt:2500,base:'main',issue:45}),boundary:()=>1500,until:()=>3500,
  ghIssue:(cwd,n)=>({title:`Issue ${n}`,url:`https://example.test/${n}`,body:'空文字列はエラーにする。'})}};
};
const text=t=>[t].flat().join('\n\n');
const ledgerOf=f=>JSON.parse(fs.readFileSync(path.join(reviewStateDir(f.repo),'utterances.json'),'utf8'));
const listed=out=>[...out.matchAll(/^ {2}\[(\d+)\] 「(.*)」$/gm)].map(m=>[Number(m[1]),m[2]]);

test('criteria 1, 2, 4, 5, 10-14: the re-check lists the later prompts by number and adds only the chosen ones, copied unchanged',async t=>{
 const {deps}=delegated(t);
 const f=setup(t);f.review(INITIAL);
 const first=await f.run(['--issue','45'],deps);assert.equal(first.exitCode,0,first.stdout);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 // Not chosen yet: listed before the Reviewer, one number per prompt (the two blocks of 3200 are one), nothing added.
 const ask=await f.run([],deps);
 assert.equal(ask.exitCode,2,ask.stdout);assert.equal(f.launches().length,1,'no Reviewer before the Agent chose');
 const list=listed(ask.stdout);
 assert.deepEqual(list.map(([n])=>n),[1,2,3,4,5,6]);
 assert.deepEqual(list.map(([,head])=>head),PROMPTS.slice(2).map(([,p])=>sessionRequest.clip(text(p),60)),'each line: the number and the first words of the prompt');
 assert.match(ask.stdout,/--include-utterance '<番号>'/);assert.match(ask.stdout,/--include-utterance none/);
 // The Agent chooses this work's prompts (with and without the Issue's number): only those reach the Reviewer, unchanged.
 const chosen=await f.run(['--include-utterance','2,3','--include-utterance','6'],deps);
 assert.equal(chosen.exitCode,0,chosen.stdout);assert.equal(f.launches().length,2);
 const input=f.launches()[1].input;
 for(const [,p] of [PROMPTS[3],PROMPTS[4],PROMPTS[7]])assert(input.includes(text(p)),`a chosen prompt reaches the Reviewer unchanged: ${text(p)}`);
 for(const [,p] of [PROMPTS[0],PROMPTS[1],PROMPTS[2],PROMPTS[5],PROMPTS[6]])assert(!input.includes(text(p)),`a prompt not chosen is not in the request: ${text(p)}`);
 assert(!input.includes('Issue #45 を直してPRを作る。'),'the parent\'s task to the subagent is not the user\'s');
 // The copy and its hash: the file beside the run, its hash in the review record.
 const copy=path.join(reviewStateDir(f.repo),'002','request-additions.md'),written=fs.readFileSync(copy,'utf8');
 assert.equal(written,[PROMPTS[3],PROMPTS[4],PROMPTS[7]].map(([,p])=>text(p)).join('\n\n---\n\n')+'\n');
 const [status]=loadReviewStatus([path.join(reviewStateDir(f.repo),'002','review')]);
 assert.deepEqual(status.status.review.requestAdditions,{sha256:sha(written),count:3});
 assert.match(chosen.stdout,new RegExp(`選んだ利用者の発話3件（番号 2、3、6）を、会話の記録から一字も変えずに写して再確認の依頼に入れた（.*、sha256 ${sha(written)}）`));
 // The ones not chosen: their count and reason in one line, with the command that still adds one; no hand-written heading.
 const left=chosen.stdout.split('\n').filter(l=>l.includes('選ばれていない'));
 assert.equal(left.length,1,chosen.stdout);
 assert.match(left[0],/^ASC review-run: 前回の依頼の後の利用者の発話のうち3件（番号 1、4、5）は、選ばれていないため再確認の依頼に入れなかった。.*--include-utterance '<番号>'$/);
 for(const out of [ask.stdout,chosen.stdout])assert.doesNotMatch(out,/見出しを付けて足し|利用者が戻した原文|依頼file（[^）]*）の末尾/,'no step asks to copy an original into a file by hand');
 // Decided: the next re-check asks nothing again.
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)+0;\n','fix 2');f.review(RESOLVED_ALL);
 const again=await f.run([],deps);
 assert.equal(again.exitCode,0,again.stdout);assert.equal(listed(again.stdout).length,0);assert.doesNotMatch(again.stdout,/選ばれていない/);
 assert.deepEqual(ledgerOf(f).entries.map(e=>e.state),['declined','included','included','declined','declined','included']);
});

test('criterion 11: a number keeps its prompt when the user says more after the list',async t=>{
 const {r,deps}=delegated(t,[[2400,'#45 を直して。空文字列はエラーにする。'],[3100,'空欄もエラーにしてください。']]);
 const f=setup(t);f.review(INITIAL);
 const early={...deps,session:()=>({...deps.session(),entries:deps.session().entries.filter(e=>e.at<=2500)})};
 assert.equal((await f.run([],early)).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 const one=await f.run([],deps);assert.equal(one.exitCode,2);
 assert.deepEqual(listed(one.stdout),[[1,'空欄もエラーにしてください。']]);
 r.add(3050,'負の数もエラーにしてください。');r.add(3200,['帳票の余白も直して。','様式も変えて。']);
 const two=await f.run([],deps);assert.equal(two.exitCode,2);
 assert.deepEqual(listed(two.stdout),[[1,'空欄もエラーにしてください。'],[2,'負の数もエラーにしてください。'],[3,'帳票の余白も直して。 様式も変えて。']],'the earlier number points at the same prompt; a new one gets the next number, older in time or not');
 const ok=await f.run(['--include-utterance','1'],deps);assert.equal(ok.exitCode,0,ok.stdout);
 assert(f.launches()[1].input.includes('空欄もエラーにしてください。'));assert(!f.launches()[1].input.includes('負の数もエラー'));
});

test('criterion 12: a number review-run did not give stops with the numbers that can be chosen, before the test and the commit',async t=>{
 const {deps}=delegated(t,[[2400,'#45 を直して。空文字列はエラーにする。'],[3100,'空欄もエラーにしてください。']]);
 const f=setup(t);f.review(INITIAL);
 const early={...deps,session:()=>({...deps.session(),entries:deps.session().entries.filter(e=>e.at<=2500)})};
 assert.equal((await f.run([],early)).exitCode,0);
 fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');
 const runs=f.testRuns();
 const bad=await f.run(['--pre-commit','--include-utterance','7'],deps);
 assert.equal(bad.exitCode,2,bad.stdout);assert.equal(f.testRuns(),runs,'no test before the choice is right');
 assert.match(bad.stdout,/--include-utterance の番号 7 は、この作業場所でreview-runが示した番号に無い。Reviewerを起動していない（testもcommitもしていない）。選べる番号:/);
 assert.deepEqual(listed(bad.stdout),[[1,'空欄もエラーにしてください。']]);
 // The printed chain carries the choice in both calls (the test before the commit, and the review after it).
 const line=bad.stdout.split('\n').find(l=>l.includes('この作業への追記を選ぶ'));
 const parts=chainOf(line);
 assert.match(parts[0],/--pre-commit/);assert.match(parts[0],/--include-utterance '<番号>'/);assert.match(parts.at(-1),/--include-utterance '<番号>'/);
 assert.doesNotMatch(parts[0],/--include-utterance 7/);
 // Not chosen at the --pre-commit call either: listed there, before the test.
 const ask=await f.run(['--pre-commit'],deps);
 assert.equal(ask.exitCode,2,ask.stdout);assert.equal(f.testRuns(),runs);assert.match(ask.stdout,/testもcommitもしていない/);
 assert.equal(splitChain(ask.stdout.split('\n').find(l=>l.includes('追記が無ければ')).split(': ').slice(1).join(': ')).length,4);
 // A first review takes no numbers.
 const g=setup(t);g.review(INITIAL);
 const initial=await g.run(['--include-utterance','1'],deps);
 assert.equal(initial.exitCode,2);assert.equal(g.launches().length,0);assert.match(initial.stdout,/前回のレビューが無い/);
 await assert.rejects(g.run(['--restart','--include-utterance','1'],deps),/cannot be used with --restart/);
 await assert.rejects(g.run(['--include-utterance','none','--include-utterance','1'],deps),/none alone/);
});

test('criterion 13: the line of the prompts not chosen comes only from a run that completed; a stopped run decides nothing',async t=>{
 const {deps}=delegated(t,[[2400,'#45 を直して。空文字列はエラーにする。'],[3000,'#46 も同じ方法で直して。'],[3100,'空欄もエラーにしてください。']]);
 const f=setup(t);f.review(INITIAL);
 const early={...deps,session:()=>({...deps.session(),entries:deps.session().entries.filter(e=>e.at<=2500)})};
 assert.equal((await f.run([],early)).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 assert.equal((await f.run([],deps)).exitCode,2,'the list is shown first');
 let called=0;
 const stopped=await f.run(['--include-utterance','2'],{...deps,runHostSession:async()=>{called++;throw Error('the host stopped before the launch');}});
 assert.equal(called,1,stopped.stdout);assert.notEqual(stopped.exitCode,0);assert.doesNotMatch(stopped.stdout,/選ばれていない/,stopped.stdout);
 assert.deepEqual(ledgerOf(f).entries.map(e=>e.state),['listed','listed'],'a stopped run decides nothing');
 const retry=await f.run(['--include-utterance','2'],deps);
 assert.equal(retry.exitCode,0,retry.stdout);
 assert.match(retry.stdout,/^ASC review-run: 前回の依頼の後の利用者の発話のうち1件（番号 1）は、選ばれていないため再確認の依頼に入れなかった。/m);
});

test('criteria 6-8: a prompt chosen after the review of the same HEAD is checked at that HEAD (no submission before), and merge-check takes the chain',async t=>{
 const {r,deps}=delegated(t,[[2400,'#45 を直して。空文字列はエラーにする。']]);
 const f=setup(t);f.review(INITIAL);
 assert.equal((await f.run([],deps)).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 assert.equal((await f.run([],deps)).exitCode,0);assert.equal(f.launches().length,2);
 // Nothing said since: the same HEAD is shown again as before (criterion 7).
 const same=await f.run([],deps);
 assert.equal(same.exitCode,0,same.stdout);assert.equal(f.launches().length,2);assert.match(same.stdout,/前回レビュー済み/);
 // The user adds to the request after the review: no submission guidance on the old verdict (criterion 6).
 r.add(Date.now()+1000,'負の数もエラーにしてください。');
 const ask=await f.run([],deps);
 assert.equal(ask.exitCode,2,ask.stdout);assert.equal(f.launches().length,2);
 assert.match(ask.stdout,/前回の判定の提出案内も出していない/);assert.doesNotMatch(ask.stdout,/merge-checkには/);
 // Chosen: the same HEAD is checked against it (a re-check of later commits with no commit: no round of the re-checks).
 f.review(CLEAN);
 const checked=await f.run(['--include-utterance','1'],deps);
 assert.equal(checked.exitCode,0,checked.stdout);assert.equal(f.launches().length,3);
 const input=f.launches()[2].input;
 assert(input.includes('負の数もエラーにしてください。'));assert.match(input,/The request gained the user's additions after the previous review/);
 assert.match(checked.stdout,/（同じHEADでの追記の確認）/);
 const [status]=loadReviewStatus([path.join(reviewStateDir(f.repo),'003','review')]);
 assert.equal(status.status.review.kind,'delta');assert.equal(status.status.review.requestAdditions.count,1);
 assert.equal(status.status.targetHead,status.status.review.previous[0].targetHead);
 // merge-check's chain check takes it (criterion 8).
 const files=reviewStatusLists(checked.stdout).at(-1);assert.equal(files.length,3,checked.stdout);
 const chain=verifyEvidenceChain(loadReviewStatus(files));assert.equal(chain.ok,true,chain.reason);
 // The same command again (the number already in the request) shows that review again (criterion 7).
 const replay=await f.run(['--include-utterance','1'],deps);
 assert.equal(replay.exitCode,0,replay.stdout);assert.equal(f.launches().length,3);assert.match(replay.stdout,/前回レビュー済み/);
 // `none` at a reviewed HEAD decides the prompt: shown again, and not asked again.
 r.add(Date.now()+2000,'ありがとう。');
 assert.equal((await f.run([],deps)).exitCode,2);
 const none=await f.run(['--include-utterance','none'],deps);assert.equal(none.exitCode,0,none.stdout);assert.equal(f.launches().length,3);
 const after=await f.run([],deps);assert.equal(after.exitCode,0,after.stdout);assert.match(after.stdout,/前回レビュー済み/);
});

test('criteria 6-8 (review M1): a prompt chosen after a first review that left none is checked at its HEAD, and merge-check takes the chain',async t=>{
 const {r,deps}=delegated(t,[[2400,'#45 を直して。空文字列はエラーにする。']]);
 const f=setup(t);f.review(CLEAN);
 const first=await f.run([],deps);assert.equal(first.exitCode,0,first.stdout);assert.equal(f.launches().length,1);
 r.add(Date.now()+1000,'負の数もエラーにしてください。');
 const ask=await f.run([],deps);assert.equal(ask.exitCode,2,ask.stdout);assert.equal(f.launches().length,1);
 assert.deepEqual(listed(ask.stdout),[[1,'負の数もエラーにしてください。']]);
 f.review(CLEAN);
 const checked=await f.run(['--include-utterance','1'],deps);
 assert.equal(checked.exitCode,0,checked.stdout);assert.equal(f.launches().length,2);
 assert(f.launches()[1].input.includes('負の数もエラーにしてください。'));assert.match(f.launches()[1].input,/The request gained the user's additions after the previous review/);
 const [status]=loadReviewStatus([path.join(reviewStateDir(f.repo),'002','review')]);
 assert.equal(status.status.review.kind,'delta');assert.equal(status.status.review.round,0);assert.equal(status.status.targetHead,status.status.review.previous[0].targetHead);
 const files=reviewStatusLists(checked.stdout).at(-1);assert.equal(files.length,2,checked.stdout);
 const chain=verifyEvidenceChain(loadReviewStatus(files));assert.equal(chain.ok,true,chain.reason);
});

test('criteria 11, 13 (review M2): a prompt numbered after the list the Agent chose from is shown, never declined unseen',async t=>{
 const {r,deps}=delegated(t,[[2400,'#45 を直して。空文字列はエラーにする。'],[3100,'空欄もエラーにしてください。']]);
 const f=setup(t);f.review(INITIAL);
 const early={...deps,session:()=>({...deps.session(),entries:deps.session().entries.filter(e=>e.at<=2500)})};
 assert.equal((await f.run([],early)).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 const one=await f.run([],deps);assert.equal(one.exitCode,2);assert.deepEqual(listed(one.stdout),[[1,'空欄もエラーにしてください。']]);
 // The parent's user says more between the list and the Agent's choice.
 r.add(3200,'負の数もエラーにしてください。');
 const unseen=await f.run(['--include-utterance','1'],deps);
 assert.equal(unseen.exitCode,2,unseen.stdout);assert.equal(f.launches().length,1);
 assert.match(unseen.stdout,/示していない利用者の発話が1件ある（番号 2）/);
 assert.deepEqual(listed(unseen.stdout),[[1,'空欄もエラーにしてください。'],[2,'負の数もエラーにしてください。']]);
 assert.equal(ledgerOf(f).entries[1].state,'listed','not declined unseen');
 // Shown now: the same choice declines it, and the line of the prompts not chosen names it.
 const ok=await f.run(['--include-utterance','1'],deps);assert.equal(ok.exitCode,0,ok.stdout);
 assert(f.launches()[1].input.includes('空欄もエラーにしてください。'));assert(!f.launches()[1].input.includes('負の数もエラー'));
 assert.match(ok.stdout,/1件（番号 2）は、選ばれていない/);
 // The same at a reviewed HEAD with `none` (the same kind of place).
 r.add(Date.now()+1000,'ありがとう。');
 assert.equal((await f.run([],deps)).exitCode,2);
 r.add(Date.now()+2000,'帳票の余白も直して。');
 const noneUnseen=await f.run(['--include-utterance','none'],deps);
 assert.equal(noneUnseen.exitCode,2,noneUnseen.stdout);assert.match(noneUnseen.stdout,/番号 4/);assert.equal(ledgerOf(f).entries[3].state,'listed');
 assert.equal(ledgerOf(f).entries[2].state,'listed','nothing is decided by a stopped call');
 const none=await f.run(['--include-utterance','none'],deps);assert.equal(none.exitCode,0,none.stdout);assert.equal(f.launches().length,2);
 assert.deepEqual(ledgerOf(f).entries.map(e=>e.state),['included','declined','declined','declined']);
});

test('criteria 11, 13 (re-check M3): a prompt numbered by a call that printed no list is shown before any choice declines it',async t=>{
 const {r,deps}=delegated(t,[[2400,'#45 を直して。空文字列はエラーにする。']]);
 const f=setup(t);f.review(INITIAL);
 assert.equal((await f.run([],deps)).exitCode,0);
 r.add(Date.now()+1000,'空欄もエラーにしてください。');
 const ask=await f.run([],deps);assert.equal(ask.exitCode,0,ask.stdout);assert.match(ask.stdout,/未解決: M1/);
 // A Medium is open at this HEAD: the call shows that review again and prints no list, so the prompt is numbered, unseen.
 assert.deepEqual(listed(ask.stdout),[]);assert.deepEqual(ledgerOf(f).entries.map(e=>[e.n,e.shown]),[[1,false]]);
 const open=await f.run(['--include-utterance','none'],deps);
 assert.equal(open.exitCode,2,open.stdout);assert.match(open.stdout,/示していない利用者の発話が1件ある（番号 1）/);
 assert.deepEqual(listed(open.stdout),[[1,'空欄もエラーにしてください。']]);
 // After the fix, a choice that leaves it out declines it only once it was shown.
 r.add(Date.now()+2000,'負の数もエラーにしてください。');
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 const stop=await f.run(['--include-utterance','1'],deps);
 assert.equal(stop.exitCode,2,stop.stdout);assert.equal(f.launches().length,1);assert.match(stop.stdout,/（番号 2）/);
 assert.equal(ledgerOf(f).entries[1].state,'listed');
 const ok=await f.run(['--include-utterance','1'],deps);assert.equal(ok.exitCode,0,ok.stdout);
 assert(f.launches()[1].input.includes('空欄もエラーにしてください。'));assert(!f.launches()[1].input.includes('負の数もエラー'));
 assert.deepEqual(ledgerOf(f).entries.map(e=>[e.state,e.shown]),[['included',true],['declined',true]]);
});

test('a number is taken only once its text was shown and kept: unshown numbers, a broken ledger and a held lock stop the call',async t=>{
 const {r,deps}=delegated(t,[[2400,'#45 を直して。空文字列はエラーにする。']]);
 const f=setup(t);f.review(INITIAL);
 assert.equal((await f.run([],deps)).exitCode,0);
 r.add(Date.now()+1000,'空欄もエラーにしてください。');
 // Numbered by a call that printed no list (a Medium open at this HEAD): choosing it is not taking it.
 assert.equal((await f.run([],deps)).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 const unread=await f.run(['--include-utterance','1'],deps);
 assert.equal(unread.exitCode,2,unread.stdout);assert.equal(f.launches().length,1);assert.match(unread.stdout,/選ばれなかったとも選ばれたとも扱わない/);
 assert.deepEqual(listed(unread.stdout),[[1,'空欄もエラーにしてください。']]);
 // A held lock: nothing is shown or decided.
 const lock=path.join(reviewStateDir(f.repo),'utterances.json.lock');fs.writeFileSync(lock,'');
 const busy=await f.run(['--include-utterance','1'],deps);fs.rmSync(lock);
 assert.equal(busy.exitCode,2,busy.stdout);assert.match(busy.stdout,/番号を保存できない/);assert.equal(f.launches().length,1);
 // A ledger that cannot be read is not taken for an empty one (the numbers shown would point elsewhere).
 const file=path.join(reviewStateDir(f.repo),'utterances.json'),kept=fs.readFileSync(file,'utf8');fs.writeFileSync(file,'{');
 const broken=await f.run(['--include-utterance','1'],deps);
 assert.equal(broken.exitCode,2,broken.stdout);assert.match(broken.stdout,/番号を保存できない/);assert.equal(fs.readFileSync(file,'utf8'),'{','left as it is');
 fs.writeFileSync(file,kept);
 const ok=await f.run(['--include-utterance','1'],deps);assert.equal(ok.exitCode,0,ok.stdout);
 assert(f.launches()[1].input.includes('空欄もエラーにしてください。'));
});

test('criterion 8 (CodeRabbit): a second check of additions at one HEAD is refused before anything runs, and the chain stays usable',async t=>{
 const {r,deps}=delegated(t,[[2400,'#45 を直して。空文字列はエラーにする。']]);
 const f=setup(t);f.review(CLEAN);
 assert.equal((await f.run([],deps)).exitCode,0);
 r.add(Date.now()+1000,'A の追記');assert.equal((await f.run([],deps)).exitCode,2);
 f.review(CLEAN);assert.equal((await f.run(['--include-utterance','1'],deps)).exitCode,0);assert.equal(f.launches().length,2);
 r.add(Date.now()+2000,'B の追記');assert.equal((await f.run([],deps)).exitCode,2);
 const again=await f.run(['--include-utterance','2'],deps);
 assert.equal(again.exitCode,2,again.stdout);assert.equal(f.launches().length,2);assert.match(again.stdout,/同じHEADで2回目の追記の確認はしない/);
 assert.match(again.stdout,/--include-utterance 2 .*--pre-commit/);
 assert.equal(ledgerOf(f).entries[1].state,'listed','not decided');
 const replay=await f.run(['--include-utterance','none'],deps);assert.equal(replay.exitCode,0,replay.stdout);assert.match(replay.stdout,/前回レビュー済み/);
 const files=reviewStatusLists(replay.stdout).at(-1);const chain=verifyEvidenceChain(loadReviewStatus(files));assert.equal(chain.ok,true,chain.reason);
});

test('CodeRabbit: additions chosen after a clean first review and a clean base merge are checked (a delta), and merge-check takes the chain',async t=>{
 const {r,deps}=delegated(t,[[2400,'#45 を直して。空文字列はエラーにする。']]);
 const f=setup(t);f.review(CLEAN);
 assert.equal((await f.run([],deps)).exitCode,0);
 mergeBase(f);
 r.add(Date.now()+1000,'負の数もエラーにしてください。');assert.equal((await f.run([],deps)).exitCode,2);
 f.review(CLEAN);const checked=await f.run(['--include-utterance','1'],deps);
 assert.equal(checked.exitCode,0,checked.stdout);assert.equal(f.launches().length,2);
 assert(f.launches()[1].input.includes('負の数もエラーにしてください。'));
 const files=reviewStatusLists(checked.stdout).at(-1);const chain=verifyEvidenceChain(loadReviewStatus(files));assert.equal(chain.ok,true,chain.reason);
 assert.equal(loadReviewStatus([files.at(-1)])[0].status.review.kind,'delta');
});

test('criterion 6: with a High or Medium open at the same HEAD, a chosen prompt goes with the next fix, not a re-check of that HEAD',async t=>{
 const {r,deps}=delegated(t,[[2400,'#45 を直して。空文字列はエラーにする。']]);
 const f=setup(t);f.review(INITIAL);
 assert.equal((await f.run([],deps)).exitCode,0);
 r.add(Date.now()+1000,'負の数もエラーにしてください。');
 // The open review printed no list: the number is not taken until its text is shown.
 const first=await f.run(['--include-utterance','1'],deps);assert.equal(first.exitCode,2,first.stdout);assert.deepEqual(listed(first.stdout),[[1,'負の数もエラーにしてください。']]);
 const open=await f.run(['--include-utterance','1'],deps);
 assert.equal(open.exitCode,2,open.stdout);assert.equal(f.launches().length,1);
 const parts=chainOf(open.stdout.split('\n').find(l=>l.includes('同じHEADで追記だけを確かめる再確認はしない')));
 assert.match(parts[0],/--include-utterance 1/);assert.match(parts.at(-1),/--include-utterance 1/);
 // Without a choice the open review is shown as before (its next re-check asks).
 const shown=await f.run([],deps);assert.equal(shown.exitCode,0,shown.stdout);assert.match(shown.stdout,/未解決: M1/);
});

test('criterion 15: the chosen prompts are carried into the request of a new first review, as the sections put back by hand were',async t=>{
 const {deps}=delegated(t,[[2400,'#45 を直して。空文字列はエラーにする。'],[3100,'空欄もエラーにしてください。']]);
 const f=setup(t);f.review(INITIAL);
 const early={...deps,session:()=>({...deps.session(),entries:deps.session().entries.filter(e=>e.at<=2500)})};
 assert.equal((await f.run([],early)).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 assert.equal((await f.run([],deps)).exitCode,2);
 assert.equal((await f.run(['--include-utterance','1'],deps)).exitCode,0);
 const request=fs.readFileSync(path.join(reviewStateDir(f.repo),'002','request.md'),'utf8');
 const carried=restartRequestText(request);
 assert(carried.includes(`${sessionRequest.ADDITIONS_HEADING}\n\n空欄もエラーにしてください。`),carried);
 assert(!carried.includes('## 対象\nworktree:'),'the target of the older HEAD is not carried');
 // A section an earlier version asked to put back by hand is carried too.
 const legacy='元要求\n\n## 対象\nworktree: /w\n\n## 再確認1の前の親の記載（データ。Reviewerが判定する）\n### 設計の警告（前回HEAD a からの是正差分の機械検査と、全変更での警告の比較。止めない）\n- 警告\n\n### 初回のレビューの後の利用者の発話（利用者が戻した原文）\n\n請求書の様式も変えて。\n';
 const out=restartRequestText(legacy);assert(out.includes('請求書の様式も変えて。'),out);assert(!out.includes('- 警告'),out);
});

test('criteria 10, 17: the inference from the record is gone (recheckScope, its line and its heading), and the copy is checked by host-session',async t=>{
 for(const name of ['recheckScope','recheckLeftLine','promptCount','RESTORED_HEADING'])assert.equal(name in sessionRequest,false,name);
 const {deps}=delegated(t,[[2400,'#45 を直して。空文字列はエラーにする。'],[3100,'#45 の空欄もエラーにしてください。']]);
 const f=setup(t);f.review(INITIAL);
 const early={...deps,session:()=>({...deps.session(),entries:deps.session().entries.filter(e=>e.at<=2500)})};
 assert.equal((await f.run([],early)).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 // Even a prompt naming this Issue is not added by itself: none chosen, none in the request (after the list showed it:
 // a prompt first numbered in the call that gives `none` is shown, not declined unseen).
 assert.equal((await f.run([],deps)).exitCode,2);
 const none=await f.run(['--include-utterance','none'],deps);assert.equal(none.exitCode,0,none.stdout);
 assert(!f.launches()[1].input.includes('#45 の空欄もエラーにしてください。'));
 // A copy that does not match the hash it was given with is not reviewed.
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)+0;\n','fix 2');
 const {r:r2,deps:d2}=delegated(t,[[2400,'#45 を直して。空文字列はエラーにする。'],[3100,'#45 の空欄もエラーにしてください。']]);r2.add(Date.now()+1000,'負の数もエラーにしてください。');
 assert.equal((await f.run([],d2)).exitCode,2,'the list is shown first');
 const tampered=await f.run(['--include-utterance','2'],{...d2,runHostSession:options=>{fs.appendFileSync(options.requestAdditions.file,'書き足し');return f.deps.runHostSession(options);}});
 assert.notEqual(tampered.exitCode,0);assert.match(tampered.stdout,/does not match the hash/);
});

test('the review record of the additions is checked: a malformed one is no evidence',async t=>{
 const {r,deps}=delegated(t,[[2400,'#45 を直して。空文字列はエラーにする。']]);
 const f=setup(t);f.review(INITIAL);
 assert.equal((await f.run([],deps)).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 r.add(Date.now()+1000,'負の数もエラーにしてください。');
 assert.equal((await f.run([],deps)).exitCode,2);
 assert.equal((await f.run(['--include-utterance','1'],deps)).exitCode,0);
 const [entry]=loadReviewStatus([path.join(reviewStateDir(f.repo),'002','review')]);
 assert.equal(entryProblem(entry),null);
 for(const bad of [{sha256:'x',count:1},{sha256:'a'.repeat(64),count:0},null]){
  const problem=entryProblem({...entry,status:{...entry.status,review:{...entry.status.review,requestAdditions:bad}}});
  assert.match(String(problem),/review\.requestAdditions/);
 }
});

test('CodeRabbit: a same-HEAD check asked for a question and additions together tells the Reviewer to verify both',async t=>{
 const {remediationScope}=await import('../src/host-session.mjs');
 const f=setup(t);const head=git(f.repo,'rev-parse','HEAD').trim();
 const note=kind=>remediationScope({targetDirectory:f.repo,targetHead:head,previousHead:head,base:'main',sameHeadQuestion:kind}).note;
 assert.match(note('both'),/requested question.*The request gained the user's additions/s);
 assert.doesNotMatch(note(true),/additions/);assert.doesNotMatch(note('additions'),/requested question/);
});

// (5df59475b) The same refusal on the retry of a failed run: a re-check of the additions' HEAD that failed on its question
// evidence leaves a failed attempt (retryHashes), and the retry must not become a second check of additions at that HEAD.
test('criterion 8 (CodeRabbit on 471788d3a): the retry of a failed run at a HEAD checked against additions refuses a second check of additions',async t=>{
 const {r,deps}=delegated(t,[[2400,'#45 を直して。空文字列はエラーにする。']]);
 const f=setup(t);f.review(CLEAN);
 assert.equal((await f.run([],deps)).exitCode,0);
 r.add(Date.now()+1000,'A の追記');assert.equal((await f.run([],deps)).exitCode,2);
 f.review('## ASC questions\nQ1 Check reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n');
 await f.run(['--include-utterance','1'],deps);assert.equal(f.launches().length,2);
 const q=`r0-${git(f.repo,'rev-parse','HEAD').trim()}-Q1`;
 // The question's re-check at the same HEAD fails on its answer line: a failed attempt the next call would retry.
 f.review(`## ASC findings\n- ${q}: unresolved\n- M1 the reach is not handled\nASC-REVIEW high=0 medium=1 low=0 question=0\n`);
 const failed=await f.run(['--in-scope-question',q,'--include-utterance','none'],deps);
 assert.equal(failed.exitCode,2,failed.stdout);assert.equal(f.launches().length,3);
 const [attempt]=loadReviewStatus([path.join(reviewStateDir(f.repo),'003','review')]);
 assert.equal(attempt.status.failure?.cause,'review-question-evidence',JSON.stringify(attempt.status.failure));
 r.add(Date.now()+2000,'B の追記');
 const shown=await f.run(['--in-scope-question',q],deps);assert.equal(shown.exitCode,2,shown.stdout);assert.match(shown.stdout,/\[2\] 「B の追記」/);assert.equal(f.launches().length,3);
 const again=await f.run(['--in-scope-question',q,'--include-utterance','2'],deps);
 assert.equal(again.exitCode,2,again.stdout);assert.equal(f.launches().length,3,'no Reviewer is started');
 assert.match(again.stdout,/同じHEADで2回目の追記の確認はしない/);
 assert.match(again.stdout,/--include-utterance 2 .*--pre-commit/);
});

// (review r0-Q1 of the new first review) A prompt chosen at a HEAD the chain already checked with a delta, when it needs
// no change of the code: the refusal and the --pre-commit stop on an empty tree name an empty commit as the next commit
// (not the same HEAD again, which is refused), and that commit's delta reads the prompt; merge-check takes the chain.
test('r0-Q1: a prompt that needs no code change after a same-HEAD additions check goes with an empty commit, never a loop',async t=>{
 const {r,deps}=delegated(t,[[2400,'#45 を直して。空文字列はエラーにする。']]);
 const f=setup(t);f.review(CLEAN);
 assert.equal((await f.run([],deps)).exitCode,0);
 r.add(Date.now()+1000,'A の追記');assert.equal((await f.run([],deps)).exitCode,2);
 f.review(CLEAN);assert.equal((await f.run(['--include-utterance','1'],deps)).exitCode,0);assert.equal(f.launches().length,2);
 r.add(Date.now()+2000,'B の追記');assert.equal((await f.run([],deps)).exitCode,2);
 const refused=await f.run(['--include-utterance','2'],deps);
 assert.equal(refused.exitCode,2,refused.stdout);assert.equal(f.launches().length,2);
 assert.match(refused.stdout,/コードの変更が要らなければ、空のcommitを次のcommitにする.*--include-utterance 2 .*--pre-commit && git -C \S+ commit --allow-empty --only -F .* review-run .*--include-utterance 2/);
 // The commit chain on a tree with nothing to commit goes on (the test runs) and names the empty commit, not the same
 // HEAD's review (refused); a plain git commit after it fails, so nothing unchecked is committed.
 const pre=await f.run(['--include-utterance','2','--pre-commit'],deps);
 assert.equal(pre.exitCode,0,pre.stdout);assert.match(pre.stdout,/commit --allow-empty --only/);assert.doesNotMatch(pre.stdout,/commitせずに次を実行する/);
 // The printed empty commit, run as printed (the hook judges its git commit after --pre-commit): one empty commit, a
 // file staged meanwhile stays out (--only), and its delta reads the prompt and is asked to verify it.
 fs.writeFileSync(path.join(f.repo,'staged.txt'),'not reviewed\n');git(f.repo,'add','staged.txt');
 const head=git(f.repo,'rev-parse','HEAD');f.review(CLEAN);
 const line=refused.stdout.split('\n').find(l=>l.includes('--allow-empty'));
 const staged=await runChain(line,{...f.deps,...deps});
 assert.equal(git(f.repo,'diff','--name-only','HEAD~1','HEAD'),'','the staged file stays out of the commit');
 assert.equal(staged.exitCode,2,'the review-run after it stops on the change left uncommitted');assert.equal(f.launches().length,2);
 git(f.repo,'reset','-q','--soft',head);git(f.repo,'rm','-q','--cached','staged.txt');fs.rmSync(path.join(f.repo,'staged.txt'));
 const checked=await runChain(line,{...f.deps,...deps});
 assert.deepEqual(checked.ran,['review-run --pre-commit','git commit','review-run']);assert.equal(git(f.repo,'rev-parse','HEAD~1'),head);
 assert.equal(git(f.repo,'diff','--name-only','HEAD~1','HEAD'),'','an empty commit');
 assert.equal(checked.exitCode,0,checked.stdout);assert.equal(f.launches().length,3);
 assert(f.launches()[2].input.includes('B の追記'));assert.match(f.launches()[2].input,/Independently verify them against the existing committed implementation/);
 const files=reviewStatusLists(checked.stdout).at(-1);const chain=verifyEvidenceChain(loadReviewStatus(files));assert.equal(chain.ok,true,chain.reason);
});

// (review L1 of the new first review) The line of the prompts not chosen, after a run that was itself the additions
// check of its HEAD: it names the next commit (or an empty one), never a re-check of the same HEAD that is refused.
test('L1: after a same-HEAD additions check, the line of a prompt not chosen names the next commit, not the same HEAD',async t=>{
 const {r,deps}=delegated(t,[[2400,'#45 を直して。空文字列はエラーにする。']]);
 const f=setup(t);f.review(CLEAN);
 assert.equal((await f.run([],deps)).exitCode,0);
 r.add(Date.now()+1000,'A の追記');r.add(Date.now()+1100,'C の別件');assert.equal((await f.run([],deps)).exitCode,2);
 f.review(CLEAN);const done=await f.run(['--include-utterance','1'],deps);
 assert.equal(done.exitCode,0,done.stdout);
 const line=done.stdout.split('\n').find(l=>l.includes('選ばれていないため'));
 assert(line,done.stdout);assert.doesNotMatch(line,/同じHEADのままなら/);assert.match(line,/次のcommit/);assert.match(line,/--allow-empty/);
 assert.match(line,/--pre-commit .*--include-utterance '<番号>'$/);
 // The empty commit it names, run as printed with the number filled in, reads the prompt at the next HEAD.
 r.add(Date.now()+2000,'D の追記');assert.equal((await f.run([],deps)).exitCode,2,'D is shown first');
 const empty=line.slice(line.indexOf('空のcommitにする: ')+'空のcommitにする: '.length,line.lastIndexOf('）: ')).replaceAll("'<番号>'",'2,3');
 f.review(CLEAN);const checked=await runChain(`: ${empty}`,{...f.deps,...deps});
 assert.deepEqual(checked.ran,['review-run --pre-commit','git commit','review-run']);assert.equal(checked.exitCode,0,checked.stdout);
 assert(f.launches().at(-1).input.includes('C の別件'));
});

// (review r0-Q2 of the new first review) The decision of a completed run that the ledger cannot keep is said, not left
// silent with a promise to ask again (the next list starts after this run's request).
test('r0-Q2: a ledger that cannot keep the decision of a completed run is said in the output',async t=>{
 const {r,deps}=delegated(t,[[2400,'#45 を直して。空文字列はエラーにする。']]);
 const f=setup(t);f.review(CLEAN);
 assert.equal((await f.run([],deps)).exitCode,0);
 r.add(Date.now()+1000,'A の追記');assert.equal((await f.run([],deps)).exitCode,2);
 f.review(CLEAN);
 // Another review-run holds the ledger while this run's Reviewer works.
 const lock=path.join(reviewStateDir(f.repo),'utterances.json.lock');
 const held={...deps,runHostSession:async options=>{const out=await f.deps.runHostSession(options);fs.writeFileSync(lock,'');return out;}};
 const done=await f.run(['--include-utterance','1'],held);
 assert.equal(done.exitCode,0,done.stdout);
 assert.match(done.stdout,/番号の台帳に保存できなかった.*このrunの判定と依頼は有効/);
 fs.rmSync(lock,{force:true});
});

// (CodeRabbit on e99122821) A check of base merge resolutions starts a phase of the question ids at its HEAD too: an
// additions check there would give its questions the same ids, so it is refused before the launch like a second delta.
test('CodeRabbit: additions chosen at the HEAD of a check of base merge resolutions go with the next commit',async t=>{
 const {r,deps}=delegated(t,[[2400,'#45 を直して。空文字列はエラーにする。']]);
 const f=setup(t);f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(CLEAN);
 assert.equal((await f.run([],deps)).exitCode,0);
 git(f.repo,'checkout','-q','main');f.commit('lib/calc.mjs','export const add=(a,b)=>a-b;\n','base change');git(f.repo,'checkout','-q','feature');
 assert.throws(()=>git(f.repo,'merge','-q','main'),'the merge conflicts');
 fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b)||NaN;\n');git(f.repo,'add','.');git(f.repo,'commit','-q','--no-edit');
 const merged=await f.run([],deps);assert.equal(merged.exitCode,0,merged.stdout);
 const [resolution]=loadReviewStatus([path.join(reviewStateDir(f.repo),'002','review')]);assert.equal(resolution.status.review.kind,'merge-resolution');
 r.add(Date.now()+1000,'A の追記');assert.equal((await f.run([],deps)).exitCode,2);
 const launched=f.launches().length,again=await f.run(['--include-utterance','1'],deps);
 assert.equal(again.exitCode,2,again.stdout);assert.equal(f.launches().length,launched,'no Reviewer is started');
 assert.match(again.stdout,/同じHEADで2回目の追記の確認はしない/);assert.match(again.stdout,/commit --allow-empty --only/);
});

// (CodeRabbit on e99122821) A lock of the ledger is never taken over by its age: two calls could each take one. A lock
// older than a minute is named with the way on, and nothing is shown or decided.
test('CodeRabbit: an old lock of the ledger is named, not taken over',async t=>{
 const {r,deps}=delegated(t,[[2400,'#45 を直して。空文字列はエラーにする。']]);
 const f=setup(t);f.review(CLEAN);
 assert.equal((await f.run([],deps)).exitCode,0);
 r.add(Date.now()+1000,'A の追記');
 const lock=path.join(reviewStateDir(f.repo),'utterances.json.lock');fs.writeFileSync(lock,'other');const old=new Date(Date.now()-120000);fs.utimesSync(lock,old,old);
 const stopped=await f.run([],deps);
 assert.equal(stopped.exitCode,2,stopped.stdout);assert.match(stopped.stdout,/is left .*remove that file and run the same command/);
 assert.equal(fs.readFileSync(lock,'utf8'),'other','the lock is left as it is');
 fs.rmSync(lock);assert.equal((await f.run([],deps)).exitCode,2,'listed once the lock is gone');assert.equal(fs.existsSync(lock),false,'released');
});

// (review r0-11702437b-Q1) The --pre-commit step goes on on an empty tree only for a prompt chosen in this call: numbers
// already in the request leave nothing for the empty commit's re-check to read, so it stops as before.
test('review r0-Q1 of the delta: --pre-commit on an empty tree with only numbers already included stops as before',async t=>{
 const {r,deps}=delegated(t,[[2400,'#45 を直して。空文字列はエラーにする。']]);
 const f=setup(t);f.review(CLEAN);
 assert.equal((await f.run([],deps)).exitCode,0);
 r.add(Date.now()+1000,'A の追記');assert.equal((await f.run([],deps)).exitCode,2);
 f.review(CLEAN);assert.equal((await f.run(['--include-utterance','1'],deps)).exitCode,0);
 const again=await f.run(['--include-utterance','1','--pre-commit'],deps);
 assert.equal(again.exitCode,2,again.stdout);assert.match(again.stdout,/commitする変更が無い（続くgit commitは失敗する）ので、ここで止めた/);
 assert.doesNotMatch(again.stdout,/allow-empty/);
});

// (CodeRabbit on e8ad9bf3e) Route 2 (claude-subagent) after a failed launch of a re-check with the user's additions: the
// copied file, its hash and count go on the command line, so the request and the record keep them (a delta at the HEAD).
test('CodeRabbit: route 2 continues a re-check with the additions review-run copied and hashed',async t=>{
 const {sessionOptions,runHostSession}=await import('../src/host-session.mjs');
 const {r,deps}=delegated(t,[[2400,'#45 を直して。空文字列はエラーにする。']]);
 const f=setup(t);f.review(CLEAN);
 assert.equal((await f.run([],deps)).exitCode,0);
 r.add(Date.now()+1000,'A の追記');assert.equal((await f.run([],deps)).exitCode,2);
 let given=null;
 // A launch that fails (the Host cannot be started): the run keeps its failed record and its copy of the additions.
 const failed=await f.run(['--include-utterance','1'],{...deps,runHostSession:options=>{given=options;return runHostSession({...options,executable:path.join(f.root,'no-such-claude')});}});
 assert.notEqual(failed.exitCode,0,failed.stdout);assert(given?.requestAdditions,'review-run gave the additions');
 const {file,sha256,count}=given.requestAdditions;assert(fs.readFileSync(file,'utf8').includes('A の追記'));
 const out=path.join(f.root,'route2');
 const flags=['--request-additions',file,'--request-additions-sha256',sha256,'--request-additions-count',String(count)];
 assert.throws(()=>sessionOptions(['claude-subagent',f.repo,'--name','r2','--previous-review',given.previousReviews[0],'--prompt-file',given.promptFile,...flags.slice(0,2)]),/go together/);
 const options=sessionOptions(['claude-subagent',f.repo,'--name','r2','--previous-review',given.previousReviews[0],'--prompt-file',given.promptFile,'--output-dir',out,...flags]);
 assert.deepEqual(options.requestAdditions,{file:path.resolve(file),sha256,count});
 // The parent's place holds the distributed subagent definition (as project-assets registers it); outside the repository,
 // so the tree stays clean.
 const {REVIEW_AGENT_PATH,reviewAgentBytes}=await import('../src/project-assets.mjs');
 const parent=path.join(f.root,'parent'),config=path.join(f.root,'claude-config');fs.mkdirSync(config);
 fs.mkdirSync(path.dirname(path.join(parent,REVIEW_AGENT_PATH)),{recursive:true});fs.writeFileSync(path.join(parent,REVIEW_AGENT_PATH),reviewAgentBytes());
 // (review M1 of the delta on f7c6b2cfc) A request file without the additions' text is refused before anything is prepared.
 const original=path.join(f.root,'original.md');fs.writeFileSync(original,'#45 を直して。空文字列はエラーにする。\n');
 const without=sessionOptions(['claude-subagent',f.repo,'--name','r2','--previous-review',given.previousReviews[0],'--prompt-file',original,'--output-dir',`${out}-without`,...flags]);
 await assert.rejects(runHostSession({...without,parentCwd:parent,configDirectory:config}),/does not hold the text of the request additions file/);
 assert.equal(fs.existsSync(path.join(`${out}-without`,'request.md')),false,'nothing prepared');
 const prepared=await runHostSession({...options,parentCwd:parent,configDirectory:config});
 const state=prepared.result??prepared;assert.equal(state.status,'prepared',JSON.stringify(state.failure??state).slice(0,600));
 assert.deepEqual(state.review.requestAdditions,{sha256,count});assert.equal(state.review.kind,'delta');
 assert.match(fs.readFileSync(path.join(out,'request.md'),'utf8'),/A の追記[\s\S]*Independently verify them/);
});

// (CodeRabbit on e8ad9bf3e) A token that cannot be written whole (EFBIG under a file size limit) leaves no lock behind:
// the next call takes the ledger as usual.
test('CodeRabbit: a failed write of the lock token removes the lock',t=>{
 const dir=tempDir('asc-2491-lock-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const write=fs.writeFileSync;let failed=0;
 fs.writeFileSync=(file,...rest)=>{if(typeof file==='number'&&!failed++)throw Object.assign(Error('EFBIG (test)'),{code:'EFBIG'});return write(file,...rest);};
 try{assert.throws(()=>sessionRequest.updateUtterances(dir,()=>{}),/EFBIG/);}finally{fs.writeFileSync=write;}
 assert.equal(fs.existsSync(path.join(dir,'utterances.json.lock')),false);
 assert.deepEqual(sessionRequest.updateUtterances(dir,()=>{}).entries,[]);
});
