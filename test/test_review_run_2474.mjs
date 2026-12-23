// #2474: a parent session makes several worktrees and hands each to a subagent; the subagent's review-run reads the
// parent's record. The re-check adds only the user's prompts of this work: not the ones from before this worktree, the
// ones naming other Issues only, nor the ones after the session made its next worktree (said with their count and
// reason). A prompt about this work, with or without this Issue's number, still goes in.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sessionEntries,recheckScope,reviewStateDir} from '../src/review-run.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {setup,INITIAL,RESOLVED_ALL} from './helpers/review-run-fixtures.mjs';

const SID='0123abcd-parent-2474';
const PROMPTS=[
 [1000,'進捗はどう？'],
 [2000,'#2429：Bashの許可を待って止まっています。 許可します。'],
 [3000,'#46 も同じ方法で直して。'],
 [3100,'#45 では負の数もエラーにしてください。'],
 [3200,'空欄もエラーにしてください。'],
 [3300,'帳票の余白も直して。'],
 [4000,'請求書の様式も変えて。'],
 [4100,'#45 のエラー文言は日本語にしてください。'],
];
/** The parent's Claude Code record: its user's prompts, and the subagent's task (isSidechain) that is not one. */
function record(t,prompts=PROMPTS){
 const config=tempDir('asc-2474-config-');t.after(()=>fs.rmSync(config,{recursive:true,force:true}));
 const project=path.join(config,'projects','-repo');fs.mkdirSync(path.join(project,SID,'subagents'),{recursive:true});
 const at=ms=>new Date(ms).toISOString();
 fs.writeFileSync(path.join(project,`${SID}.jsonl`),prompts.map(([ms,text],i)=>JSON.stringify({type:'user',uuid:`h${i}`,promptId:`p${i}`,timestamp:at(ms),origin:{kind:'human'},message:{role:'user',content:[{type:'text',text}]}})).join('\n')+'\n');
 fs.writeFileSync(path.join(project,SID,'subagents','agent-a2474.jsonl'),JSON.stringify({type:'user',isSidechain:true,agentId:'a2474',uuid:'s1',timestamp:at(2600),message:{role:'user',content:'Issue #45 を直してPRを作る。'}})+'\n');
 return ()=>sessionEntries({sessionId:SID,configDirectory:config});
}

test('the re-check of a delegated work adds this work\'s prompts only, says how many were left out and why, and says it once',async t=>{
 // The parent made worktrees for #44 at 1500, #45 (this one) at 2500 and #46 at 3500, with no prompt of the user before #45's.
 const deps={session:record(t),origin:()=>({schema:'asc-review-origin/v1',sessionId:SID,createdAt:2500,base:'main',issue:45}),boundary:()=>1500,until:()=>3500,
  ghIssue:(cwd,n)=>({title:`Issue ${n}`,url:`https://example.test/${n}`,body:'空文字列はエラーにする。'})};
 const f=setup(t);f.review(INITIAL);
 const first=await f.run(['--issue','45'],deps);assert.equal(first.exitCode,0,first.stdout);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 const recheck=await f.run([],deps);
 assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(f.launches().length,2);
 const input=f.launches()[1].input;
 for(const [,text] of PROMPTS.filter(([ms])=>[1000,2000,3000,3300,4000].includes(ms)))assert(!input.includes(text),`another work's prompt is not an addition: ${text}`);
 for(const [,text] of PROMPTS.filter(([ms])=>[3100,3200,4100].includes(ms)))assert(input.includes(text),`this work's prompt is an addition: ${text}`);
 assert(!input.includes('Issue #45 を直してPRを作る。'),'the parent\'s task to the subagent is not the user\'s');
 assert.match(recheck.stdout,/^ASC review-run: 初回のレビューの後の利用者の発話3件を、追記として再確認の依頼に入れた。$/m);
 const left=recheck.stdout.match(/^ASC review-run: 前回の依頼の後の利用者の発話のうち5件は、この作業の追記と決められないため再確認の依頼に入れなかった（このworktreeを作る前の発話2件、別のIssueだけを挙げる発話1件、同じsessionの次のworktreeの開始の発話1件、同じsessionが次のworktreeを作った後の発話1件）。この作業への追記なら、その原文を次の再確認が読む依頼file（(.+)）の末尾に足してから、次の再確認を実行する。$/m);
 assert(left,recheck.stdout);
 // Q1: a prompt between the session's previous worktree and this one is not taken in place of the start (#2448), nor later as an addition.
 assert(!input.includes('#2429'),'the prompt before this worktree is not an addition');
 // M2: the file named is the one the next re-check reads; a left-out prompt the user adds there reaches its Reviewer.
 assert.equal(left[1],path.join(reviewStateDir(f.repo),'002','request.md'));
 fs.appendFileSync(left[1],'\n### 利用者が足した追記\n\n請求書の様式も変えて。\n');
 // The next re-check reads from after them: nothing is added again, nothing is said again.
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)+0;\n','fix 2');f.review(RESOLVED_ALL);
 const again=await f.run([],deps);
 assert.equal(again.exitCode,0,again.stdout);
 assert.doesNotMatch(again.stdout,/前回の依頼の後の利用者の発話のうち/);assert.doesNotMatch(again.stdout,/初回のレビューの後の利用者の発話\d+件/);
 assert(f.launches()[2].input.includes('請求書の様式も変えて。'),'the addition put in the named file reaches the next re-check');
});

test('M1: with the start identified, the start prompt of the session\'s next worktree is counted as left out, not dropped in silence',async t=>{
 const prompts=[[2400,'#45 を直して。空文字列はエラーにする。'],[3100,'空欄もエラーにしてください。'],[3300,'帳票の余白も直して。']];
 const deps={session:record(t,prompts),origin:()=>({schema:'asc-review-origin/v1',sessionId:SID,createdAt:2500,base:'main',issue:45}),boundary:()=>1500,until:()=>3500,
  ghIssue:(cwd,n)=>({title:`Issue ${n}`,url:`https://example.test/${n}`,body:'空文字列はエラーにする。'})};
 const f=setup(t);f.review(INITIAL);
 // The first review is taken before the user's later prompts (the record then held the start only).
 const early={...deps,session:()=>({...deps.session(),entries:deps.session().entries.filter(e=>e.at<=2500)})};
 const first=await f.run([],early);assert.equal(first.exitCode,0,first.stdout);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 const recheck=await f.run([],deps);
 assert.equal(recheck.exitCode,0,recheck.stdout);
 const input=f.launches()[1].input;
 assert(input.includes('空欄もエラーにしてください。'));assert(!input.includes('帳票の余白も直して。'));
 assert.match(recheck.stdout,/うち1件は、この作業の追記と決められないため再確認の依頼に入れなかった（同じsessionの次のworktreeの開始の発話1件）/);
});

test('recheckScope: this Issue named is kept, a resumed session is not bounded by the origin session\'s next worktree, no origin keeps all',()=>{
 const e=(text,at,extra={})=>({text,at,uuid:String(at),...extra}),origin={sessionId:'s',createdAt:2500,issue:45};
 const next=e('次の件を直して',3300);
 const got=recheckScope([e('#45 を直して',1000),e('前の発話',2000),e('#46 を直して',3000),e('追記です',3200),next,e('次の件を直して',3300,{resumed:true,uuid:'r'}),e('後の発話',4000),e('続きをお願いします',4100,{resumed:true})],{origin,until:3500,next});
 assert.deepEqual(got.kept.map(x=>x.text),['#45 を直して','追記です','次の件を直して','続きをお願いします']);
 assert.deepEqual(got.left,{before:1,other:1,next:1,later:1});
 assert.equal(recheckScope([e('#45 も直して',3300)],{origin,until:3500,next:e('#45 も直して',3300)}).kept.length,1,'the next start naming this Issue is this one\'s');
 // An Issue-less worktree: no Issue is "another" one; only the times place a prompt.
 assert.deepEqual(recheckScope([e('#46 を直して',3000)],{origin:{...origin,issue:null}}).left,{before:0,other:0,next:0,later:0});
 assert.equal(recheckScope([e('前の発話',2000)],{origin:null}).kept.length,1);
});
