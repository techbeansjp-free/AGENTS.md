// #2753: each re-check (and each new first review made from an earlier request) reads the Issue body, the PR body and the
// decision owner's design decisions again when its request is written, instead of carrying the versions of the chain's
// start. Decisions are every one made after the first review of the chain was started; a part that cannot be read is
// marked as the earlier version, and the others are still read again.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as reviewRun from '../src/review-run.mjs';
import {loadReviewStatus,DESIGN_ESCALATION_HEADING} from '../src/review-evidence.mjs';
import {git,setup,INITIAL,RESOLVED_ALL,stateOf,hostReview} from './helpers/review-run-fixtures.mjs';

const {reviewRuns,referenceSection,withoutReference,previousReference,refreshedIssue,restartRequestText,REFERENCE_HEADING,EARLIER_VERSION}=reviewRun;
const REPO='example-owner/example-repo',BRANCH='feature';
const OPEN='## ASC findings\n- M1 add ignores strings: unresolved (lib/calc.mjs:1, NaN for "x")\nASC-REVIEW high=0 medium=1 low=0\n';

/** A GitHub that answers from `world` (changed by the test between calls): the PR of the branch, its comments. */
function fakeGitHub(world){
 return args=>{
  const route=args[1];
  if(world.prFails)throw Error('gh is unavailable');
  if(route.startsWith(`repos/${REPO}/pulls?`))return [{number:7,head:{ref:BRANCH,repo:{full_name:REPO}},body:world.prBody,html_url:`https://github.com/${REPO}/pull/7`,updated_at:world.prAt}];
  if(world.commentsFail)throw Error('comments are unavailable');
  if(route===`repos/${REPO}/issues/7`)return {comments:world.comments.length};
  if(route.startsWith(`repos/${REPO}/issues/7/comments`))return world.comments;
  throw Error(`unexpected ${route}`);
 };
}
const comment=(id,body,created,{updated=created}={})=>({id,body,author_association:'OWNER',user:{id:100+id,login:'owner'},created_at:created,updated_at:updated,issue_url:`https://api.github.com/repos/${REPO}/issues/7`,html_url:`https://github.com/${REPO}/pull/7#issuecomment-${id}`});
const iso=ms=>new Date(ms).toISOString();
const MARK='asc-design-decision';

/** A first review of Issue 42 (version 1 of everything) that leaves a Medium open. */
async function started(t,{request='Issue 42 を直す',issue=true,issueFails=false}={}){
 const f=setup(t);git(f.repo,'remote','add','origin',`https://github.com/${REPO}.git`);
 fs.writeFileSync(f.requestFile,request);
 const world={issue:'受入条件 v1',issueFails,issueReads:0,prBody:'PRの本文 v1',prAt:'2026-12-01T00:00:00Z',comments:[],prFails:false,commentsFail:false};
 const deps={gh:fakeGitHub(world),ghIssue:(cwd,n)=>{world.issueReads++;if(world.issueFails)throw Error('gh issue view failed');return {title:`Issue ${n}`,url:`https://github.com/${REPO}/issues/${n}`,body:world.issue};}};
 f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile,...(issue?['--issue','42']:[])],deps);
 assert.equal(first.exitCode,0,first.stdout);
 const run=reviewRuns(stateOf(f)).at(-1),status=JSON.parse(fs.readFileSync(path.join(run.outputDir,'status.json'),'utf8'));
 return {f,world,deps,startedAt:Date.parse(status.startedAt),request:()=>fs.readFileSync(path.join(reviewRuns(stateOf(f)).at(-1).dir,'request.md'),'utf8')};
}
const recheck=async({f,deps},n)=>{f.commit('lib/calc.mjs',`export const add=(a,b)=>Number(a)+Number(b)+${n}-${n};\n`,`fix ${n}`);const r=await f.run([],deps);assert.equal(r.exitCode,0,r.stdout);return r;};

test('#2753: given the Issue body, the PR body and a decision changed after the first review, when the re-checks are made, then each request holds the versions read when it was written (also after the first re-check) and every decision made since the first review started',async t=>{
 const s=await started(t);
 assert.match(s.request(),/受入条件 v1/);
 s.world.issue='受入条件 v2（基準1を改めた）';s.world.prBody='PRの本文 v2';s.world.prAt='2026-12-02T00:00:00Z';
 // Made after the first review was started, before the review the re-check follows ended (a since-the-last-review filter would drop it).
 s.world.comments.push(comment(11,'asc-design-decision\n> 案1に決めた。',iso(s.startedAt+1)));
 s.f.review(OPEN);await recheck(s,1);
 let text=s.request();
 assert.match(text,/受入条件 v2（基準1を改めた）/);assert.doesNotMatch(text,/受入条件 v1/,'the earlier Issue body is not carried');
 assert.match(text,/（review-run：\d{4}-\d\d-\d\dT[^）]*にgh issue viewで読み直した今の本文/,'the time it was read');
 assert.match(text,/> PRの本文 v2/);assert.doesNotMatch(text,/PRの本文 v1/);
 assert.match(text,/- comment 11（owner、[\s\S]*> > 案1に決めた。/);
 assert.equal(text.split(`\n${REFERENCE_HEADING}`).length-1,1,'one reference section');
 assert.ok(text.indexOf('## 再確認1の前の親の記載')<text.indexOf(REFERENCE_HEADING),'the reference comes after the notes (原文 → 発話の追記 → 参考)');
 s.world.issue='受入条件 v3';s.world.prBody='PRの本文 v3';
 s.world.comments.push(comment(12,'asc-design-decision\n> 案2に改めた。',iso(Date.now()+1000)));
 await recheck(s,2);
 text=s.request();
 assert.match(text,/受入条件 v3/);assert.doesNotMatch(text,/受入条件 v2/);
 assert.match(text,/> PRの本文 v3/);assert.doesNotMatch(text,/PRの本文 v2/);
 assert.match(text,/comment 12[\s\S]*案2に改めた。[\s\S]*comment 11[\s\S]*案1に決めた。/,'newest first; the decision before the previous review is still there');
 assert.equal(text.split(`\n${REFERENCE_HEADING}`).length-1,1);
 assert.equal(text.split('### Issue #42（gh issue viewの本文。commentは含まない）').length-1,1,'one Issue section');
 // The rounds are not piled up: the notes and the target of the first re-check and of the first review are left out.
 assert.doesNotMatch(text,/## 再確認1の前の親の記載|## risk-checkの判定/);
 assert.equal(text.split('\n## 対象\nworktree: ').length-1,1,'one target, this HEAD');
 assert.match(text,/## 再確認2の前の親の記載/);
});

test('#2753: given the Issue cannot be read again, when the re-check is made, then only the Issue is the earlier version and the PR body and decisions are the current ones; read again later, the Issue is current',async t=>{
 const s=await started(t);
 s.world.issueFails=true;s.world.prBody='PRの本文 v2';s.world.comments.push(comment(11,'asc-design-decision\n> 案1に決めた。',iso(s.startedAt+1)));
 s.f.review(OPEN);await recheck(s,1);
 let text=s.request();
 assert.match(text,new RegExp(`Issue #42 を読み直せなかった（gh issue view failed）。下のtitle・url・本文は${EARLIER_VERSION.replace(/[()（）]/g,'.')}`));
 assert.match(text,/受入条件 v1/,'the earlier Issue body, marked');
 assert.match(text,/> PRの本文 v2/);assert.match(text,/comment 11/);
 s.world.issueFails=false;s.world.issue='受入条件 v2';await recheck(s,2);
 text=s.request();
 assert.match(text,/受入条件 v2/);assert.doesNotMatch(text,/受入条件 v1|読み直せなかった/,'read again, it is the current one and the mark is gone');
});

test('#2753: given the comments or the PR cannot be read, when the re-check is made, then that part is the earlier version (not nested after a second failure) and the rest is read again',async t=>{
 const s=await started(t);
 s.world.comments.push(comment(11,'asc-design-decision\n> 案1に決めた。',iso(s.startedAt+1)));
 s.f.review(OPEN);await recheck(s,1);
 s.world.commentsFail=true;s.world.prBody='PRの本文 v2';
 await recheck(s,2);
 let text=s.request();
 assert.match(text,/> PRの本文 v2/,'the PR body is still read again');
 assert.match(text,/判断者の設計の決定のcommentは読めなかった（the comments of PR #7 were not read: comments are unavailable）/);
 assert.match(text,new RegExp(`### 判断者の設計の決定：${EARLIER_VERSION.replace(/[()（）]/g,'.')}。今の版として扱わない。[\\s\\S]*comment 11`));
 // A third request made from it (a new first review's) while GitHub is down keeps one mark.
 const again=previousReference(text);
 const section=referenceSection({pr:null,decisions:[],skipped:[],note:'the PR was not read: gh is unavailable'},'2026-12-30T00:00:00.000Z',{previous:again});
 assert.equal(section.split(EARLIER_VERSION).length-1,2,'one mark each for the PR body and the decisions');
 assert.match(section,/### PRの本文：前の版[\s\S]*> PRの本文 v2[\s\S]*### 判断者の設計の決定：前の版[\s\S]*案1に決めた/);
});

test('#2753: given comments that are no decisions, when the re-check is made, then their text is not given and each is listed with why',async t=>{
 const s=await started(t);
 const after=iso(s.startedAt+1);
 s.world.comments.push(comment(21,'asc-design-decision\n> 編集した。',after,{updated:iso(s.startedAt+5000)}),
  comment(22,'asc-design-decision: 案Aにする\n> コロンの後。',after),
  comment(23,'asc-design-decision\n> 初回より前。',iso(s.startedAt-60000)),
  comment(24,'asc-design-decision\n引用の無い決定。',after));
 s.f.review(OPEN);await recheck(s,1);
 const text=s.request();
 for(const words of ['編集した。','コロンの後。','初回より前。','引用の無い決定。'])assert.doesNotMatch(text,new RegExp(words),words);
 assert.match(text,/comment 21: the comment was edited/);
 assert.match(text,/comment 22: the line has a colon after asc-design-decision/);
 assert.match(text,/comment 23: the comment could not be dated after the first review of the chain was started/);
 assert.match(text,/comment 24: the comment quotes no words/);
 assert.match(text,/### 判断者の設計の決定として記録されたcomment[^\n]*\n（無い）/);
});

const ESCALATE=(prior,added='M2')=>['## ASC findings',`- M1 [source ${prior}]: resolved`,`- ${added} Another category raises the same question: unresolved (lib/calc.mjs:1, requirement)`,
 DESIGN_ESCALATION_HEADING,JSON.stringify({source:prior,resolved:'M1',newFinding:added,reason:'Another category raises the same question.',alternatives:['Move the judgement to its owner.']}),'ASC-REVIEW high=0 medium=1 low=0'].join('\n');
// (#2865 removed the re-check limit, whose stop was the way here before; a design escalation is the stop that names a
// new first review now.)
/** The re-check of fix n escalates to a design decision (M1 resolved, `added` new). */
const escalate=async(s,n,added)=>{const [prior]=loadReviewStatus([reviewRuns(stateOf(s.f)).at(-1).outputDir]);s.f.review(ESCALATE(prior.statusSha256,added));return recheck(s,n);};
/** The new first review the decision owner allowed: the host-session command review-run names, into the record's next
 * run (it carries what the chain left open). */
const allowed=async s=>{
 const dir=stateOf(s.f),next=String(Math.max(0,...fs.readdirSync(dir).filter(x=>/^\d{3}$/.test(x)).map(Number))+1).padStart(3,'0');
 const state=await hostReview(s.f,s.f.repo,path.join(dir,next,'review'),'#42 新しい初回 独立レビュー',[],{gh:s.deps.gh});
 assert.equal(state.status,'completed',state.error);return state;
};
test('#2753: given a re-check that escalates to a design decision, when --restart names the way to a new first review, then that request is read again too',async t=>{
 const s=await started(t);
 s.f.review(OPEN);await recheck(s,1);
 s.world.issue='受入条件 v2';s.world.comments.push(comment(11,'asc-design-decision\n> 案1に決めた。',iso(s.startedAt+1)));
 const [prior]=loadReviewStatus([reviewRuns(stateOf(s.f)).at(-1).outputDir]);
 s.f.review(ESCALATE(prior.statusSha256));
 const escalated=await recheck(s,2);
 assert.match(escalated.stdout,/設計の見直し/);
 // --restart is refused in the escalation, and names the decision owner's route with the request review-run wrote.
 s.world.prBody='PRの本文 v3';
 const refused=await s.f.run(['--restart'],s.deps);
 assert.equal(refused.exitCode,2,refused.stdout);
 const prompt=/--prompt-file '?([^' ]+restart-\d+\.md)'?/.exec(refused.stdout)?.[1];
 assert(prompt,refused.stdout);
 const text=fs.readFileSync(prompt,'utf8');
 assert.match(text,/受入条件 v2/);assert.match(text,/comment 11/);assert.match(text,/> PRの本文 v3/);
 assert.equal(text.split(`\n${REFERENCE_HEADING}`).length-1,1);
 assert.doesNotMatch(text,/## 再確認\d+の前の親の記載/,'the notes of older rounds stay out');
});

test('#2753: given an original request without one Issue heading with a body, when a request is made from it, then the Issue is not read and one line says why',()=>{
 const head='# 独立レビューの依頼（ASCのreview-runが組み立てた）\n\n## 元要求の原文\n親が渡した原文。\n\n';
 const target='\n## 対象\nworktree: /w\n';
 let reads=0;const read=()=>{reads++;return {title:'t',url:'u',body:'b'};};
 const none=refreshedIssue(`${head}### 依頼の原文（f）\n\n原文\n${target}`,{read});
 assert.match(none.line,/見出しが無い/);
 assert.equal(none.text,`${head}### 依頼の原文（f）\n\n原文\n${target}`,'the request is unchanged');
 const two=refreshedIssue(`${head}### Issue #1（gh issue viewの本文。commentは含まない）\n\ntitle: a\nurl: b\n\nx\n### Issue #2（gh issue viewの本文。commentは含まない）\n\ntitle: a\nurl: b\n\ny\n${target}`,{read});
 assert.match(two.line,/見出しが2つある/);
 const unread=refreshedIssue(`${head}### Issue #3（本文なし）\n\nIssue #3 は読めなかった（x）。会話の原文で依頼した。\n${target}`,{read});
 assert.match(unread.line,/Issue #3 は鎖の初回の依頼で本文なし/);
 assert.equal(reads,0,'gh is not asked');
 // A request of an older review-run (no length of the body): its end cannot be told, so it is not read again.
 const legacy=refreshedIssue(`${head}### Issue #5（gh issue viewの本文。commentは含まない）\n\ntitle: a\nurl: b\n\nold\n${target}`,{read});
 assert.match(legacy.line,/字数の記録が無い/);
 // (CodeRabbit on 04e345ecd) A section whose body is empty is no Issue body: it is not read again.
 const empty=refreshedIssue(`${head}### Issue #6（gh issue viewの本文。commentは含まない）\n\ntitle: a\nurl: b\n本文: 0字（review-runが数えた。末尾の空白を除く。本文の終わりはこの字数で決める）\n\n\n${target}`,{read});
 assert.match(empty.line,/本文なし/);
 assert.equal(reads,0,'gh is not asked');
 // The cap of the reference (4000 characters) holds for the Issue body read again.
 const long=refreshedIssue(`${head}### Issue #4（gh issue viewの本文。commentは含まない）\n\ntitle: a\nurl: b\n本文: 3字（review-runが数えた。本文の終わりはこの字数で決める）\n\nold\n${target}`,{read:()=>({title:'t',url:'u',body:'あ'.repeat(5000)})});
 assert.match(long.text,/本文: \d+字[^\n]*\n\nあ+\n…\(cut at 4000 characters\)\n\n## 対象\nworktree: \/w/);
 assert.doesNotMatch(long.text,/old/);
});

test('#2753: given a request with reference sections (at its end and inside a carried original), when they are taken out, then every one goes and what follows them stays',()=>{
 const ref=referenceSection({pr:7,url:'u',body:'## 対象\nworktree: x',bodyAt:'t',decisions:[],skipped:[{id:1,why:'w'}],note:null},'2026-12-30T00:00:00.000Z');
 const text=`# r\n\n## 元要求の原文\n原文\n${ref}\n## 対象\nworktree: /w\n\n\n## 再確認1の前の親の記載（データ。Reviewerが判定する）\n### 指摘への反論\n- x\n${ref}### 初回のレビューの後の利用者の発話（利用者が戻した原文）\n戻した\n`;
 const out=withoutReference(text);
 assert.doesNotMatch(out,new RegExp(REFERENCE_HEADING.replace(/[()（）]/g,'.')));
 assert.match(out,/原文\n\n## 対象\nworktree: \/w\n[\s\S]*### 指摘への反論\n- x\n+### 初回のレビューの後の利用者の発話（利用者が戻した原文）\n戻した/);
 assert.doesNotMatch(restartRequestText(text),new RegExp(REFERENCE_HEADING.replace(/[()（）]/g,'.')),'a new first review\'s request takes them all out');
});

test('#2753 (review M2): given an Issue body that holds review-run\'s own headings, when the re-checks read it again, then the whole earlier body is replaced and its lines count as no heading',async t=>{
 const s=await started(t);
 s.world.issue='受入条件 v2\n### 作業開始より前の発話\nv2の後半\n### Issue #5（gh issue viewの本文。commentは含まない）\n\ntitle: x\nurl: y\n\n## 対象\nworktree: /x\nv2の末尾';
 s.f.review(OPEN);await recheck(s,1);
 s.world.issue='受入条件 v3';await recheck(s,2);
 const text=s.request();
 assert.match(text,/受入条件 v3/);
 assert.doesNotMatch(text,/v2の後半|v2の末尾|受入条件 v2/,'nothing of the earlier body is left');
 assert.match(text,/（review-run：[^\n]*にgh issue viewで読み直した今の本文/);
});

test('#2753 (review L1): given the PR cannot be read and the request before held no reference, then the section says there is no earlier version',()=>{
 const section=referenceSection({pr:null,decisions:[],skipped:[],note:'the PR was not read: x'},'2026-12-30T00:00:00.000Z',{previous:null});
 assert.match(section,/（PRの本文の前の版も無い）/);assert.match(section,/（判断者の設計の決定の前の版も無い）/);
});

test('#2775 (option 1): given a chain begun by --restart that carried open findings, when its re-check is made, then decisions count from the first review of the chain it carried (a decision of the earlier chain stays in)',async t=>{
 const s=await started(t),earlierStart=s.startedAt;
 s.f.review(OPEN);await recheck(s,1);await recheck(s,2);
 s.f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||0;\n','fix 3');
 const status=await allowed(s);
 assert.equal(status.review.kind,'initial');
 assert.ok(status.review.carried?.statusSha256?.length>0,'the new first review carried the open Medium');
 const chainStart=Date.parse(status.startedAt);
 assert.ok(chainStart>earlierStart+1);
 s.world.comments.push(comment(30,`${MARK}\n> 前の鎖より前の決定。`,iso(earlierStart-1)),comment(31,`${MARK}\n> 前の鎖の間の決定。`,iso(earlierStart+1)),comment(32,`${MARK}\n> この鎖の決定。`,iso(chainStart+1)));
 await recheck(s,4);
 const text=s.request();
 assert.match(text,/- comment 32（[\s\S]*この鎖の決定。/);
 assert.match(text,/- comment 31（[\s\S]*前の鎖の間の決定。/,'the decision made during the chain it carried');
 assert.doesNotMatch(text,/前の鎖より前の決定。/,'the start is that chain\'s first review, not earlier');
 assert.match(text,/comment 30: the comment could not be dated after the first review of the chain was started/);
});

test('#2775 (review 001 Q2): given three chains, each new first review carrying the one before, when the third chain\'s requests are made, then a decision made during the first chain is in them (the line is followed to its first chain)',async t=>{
 const s=await started(t),aStart=s.startedAt;
 s.world.comments.push(comment(41,`${MARK}\n> 最初の鎖の間の決定。`,iso(aStart+1)));
 // Two Mediums open after the first chain, one after the second: the second new first review shows progress.
 s.f.review(OPEN.replace('ASC-REVIEW high=0 medium=1','- M2: add drops negative zero (lib/calc.mjs:1, add(-0,0) -> 0)\nASC-REVIEW high=0 medium=2'));await recheck(s,1);await recheck(s,2);
 const restartOnce=async n=>{
  s.f.commit('lib/calc.mjs',`export const add=(a,b)=>Number(a)+Number(b)||${n};\n`,`fix ${n}`);
  const status=await allowed(s);
  assert.equal(status.review.kind,'initial');assert.ok(status.review.carried?.statusSha256?.length>0,'carried');
 };
 await restartOnce(3);s.f.review(OPEN);await recheck(s,4);await escalate(s,5,'M3');
 // The new first review's request (restart-<NNN>.md) made from the second chain, which itself carried the first.
 s.f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||6;\n','fix 6');
 const refused=await s.f.run(['--restart'],s.deps);assert.equal(refused.exitCode,2,refused.stdout);
 const prompt=/--prompt-file '?([^' ]+restart-\d+\.md)'?/.exec(refused.stdout)?.[1];assert(prompt,refused.stdout);
 assert.match(fs.readFileSync(prompt,'utf8'),/- comment 41（[\s\S]*最初の鎖の間の決定。/,'restart request');
 s.f.review(OPEN);await restartOnce(7);await recheck(s,8);
 assert.match(s.request(),/- comment 41（[\s\S]*最初の鎖の間の決定。/,'the third chain\'s re-check');
});

test('#2775 (criterion 2): given a chain begun by --restart that carried nothing, when its re-check is made, then decisions count from that chain\'s own first review, as before',async t=>{
 const s=await started(t),earlierStart=s.startedAt;
 s.f.review(RESOLVED_ALL);await recheck(s,1);
 s.f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||0;\n','fix 2');
 s.f.review(INITIAL);
 const restarted=await s.f.run(['--request-file',s.f.requestFile,'--issue','42','--restart'],s.deps);
 assert.equal(restarted.exitCode,0,restarted.stdout);
 const first=reviewRuns(stateOf(s.f)).at(-1),status=JSON.parse(fs.readFileSync(path.join(first.outputDir,'status.json'),'utf8'));
 assert.equal(status.review.kind,'initial',restarted.stdout);
 assert.ok(!status.review.carried?.statusSha256?.length,'nothing was carried');
 const chainStart=Date.parse(status.startedAt);
 assert.ok(chainStart>earlierStart+1);
 s.world.comments.push(comment(31,`${MARK}\n> 前の鎖の間の決定。`,iso(earlierStart+1)),comment(32,`${MARK}\n> この鎖の決定。`,iso(chainStart+1)));
 s.f.review(RESOLVED_ALL);await recheck(s,3);
 const text=s.request();
 assert.match(text,/- comment 32（[\s\S]*この鎖の決定。/);
 assert.doesNotMatch(text,/前の鎖の間の決定。/);
 assert.match(text,/comment 31: the comment could not be dated after the first review of the chain was started/);
});

test('#2753 (review 002 M3): given a request file that holds review-run\'s own headings, when the re-checks are made, then the original stays whole and the Issue is still read again (the request is built from its kept parts)',async t=>{
 const pasted='Issue 42 を直す\n## 対象\nworktree: /pasted\n### 指摘への反論\n### 初回のレビューの後の利用者の発話\n貼った行の後ろ';
 const s=await started(t,{request:pasted});
 s.world.issue='受入条件 v2';s.f.review(OPEN);await recheck(s,1);
 s.world.issue='受入条件 v3';await recheck(s,2);
 const text=s.request();
 assert.ok(text.includes(pasted),'the parent\'s request is whole');
 assert.match(text,/受入条件 v3/);assert.doesNotMatch(text,/受入条件 v2|受入条件 v1/);
 assert.doesNotMatch(text,/## 再確認1の前の親の記載/);
 const run=reviewRuns(stateOf(s.f)).at(-1);
 assert.ok(fs.existsSync(path.join(run.dir,reviewRun.REQUEST_PARTS_FILE)),'the parts are kept for the next one');
});

test('#2753 (review 002 M3): given a request whose kept parts do not build it (the parent added to it), when the re-check is made, then the request is carried whole as before and only the reference is read again',async t=>{
 const s=await started(t);
 s.f.review(OPEN);await recheck(s,1);
 const run=reviewRuns(stateOf(s.f)).at(-1),file=path.join(run.dir,'request.md');
 fs.appendFileSync(file,'\n### 初回のレビューの後の利用者の発話（利用者が戻した原文）\n戻した発話\n');
 s.world.prBody='PRの本文 v2';await recheck(s,2);
 const text=s.request();
 assert.match(text,/戻した発話/);assert.match(text,/## 再確認1の前の親の記載/,'carried whole');
 assert.match(text,/> PRの本文 v2/);assert.equal(text.split(`\n${REFERENCE_HEADING}`).length-1,1);
});

test('#2753 (review 003 M1, Q1): given a first review whose request has no Issue section of review-run\'s (no --issue, or a pasted Issue heading beside it), when the re-check and the new first review are made from its parts, then the Issue is not read again, one line says why and the original is unchanged',async t=>{
 const pasted='Issue 42 を直す\n### Issue #5（gh issue viewの本文。commentは含まない）\n\ntitle: x\nurl: y\n\n貼った本文';
 const cases=[
  {name:'no --issue',opts:{issue:false},line:/Issueの本文：読み直していない（鎖の初回の依頼の元要求に「### Issue #N」の見出しが無い）/},
  {name:'pasted Issue heading',opts:{request:pasted},line:/Issueの本文：読み直していない（鎖の初回の依頼の元要求に「### Issue #N」の見出しが2つある）/},
 ];
 for(const c of cases){
  const s=await started(t,c.opts);
  const original=s.request().split('\n## 対象\n')[0];
  s.world.issueFails=false;s.world.issue='受入条件 v2';const before=s.world.issueReads;
  s.f.review(OPEN);await recheck(s,1);
  const text=s.request();
  assert.equal(s.world.issueReads,before,`${c.name}: gh issue view is not asked to read again`);
  assert.match(text,c.line,c.name);
  assert.ok(text.startsWith(original),`${c.name}: the original is unchanged`);
  assert.doesNotMatch(text,/受入条件 v2/,c.name);
  assert.ok(fs.existsSync(path.join(reviewRuns(stateOf(s.f)).at(-1).dir,reviewRun.REQUEST_PARTS_FILE)),`${c.name}: made from the kept parts`);
  await escalate(s,2);assert.equal(s.world.issueReads,before,`${c.name}: the second re-check does not read it either`);
  const refused=await s.f.run(['--restart'],s.deps);
  const prompt=/--prompt-file '?([^' ]+restart-\d+\.md)'?/.exec(refused.stdout)?.[1];
  assert(prompt,`${c.name}: ${refused.stdout}`);
  const restart=fs.readFileSync(prompt,'utf8');
  assert.equal(s.world.issueReads,before,`${c.name}: the new first review does not read it either`);
  assert.match(restart,c.line,`${c.name} (restart)`);
  assert.ok(restart.startsWith(original),`${c.name}: the original is unchanged (restart)`);
 }
});

test('#2753 (review 003 M1): given the parts of a first review whose Issue could not be read or had an empty body, when the request is made from them, then the Issue is not read again and one line names the Issue',()=>{
 const {originalRequestSection,refreshedIssueSection}=reviewRun;
 let reads=0;const read=()=>{reads++;return {title:'t',url:'u',body:'b'};};
 const unread=originalRequestSection({original:'原文',requestFile:'f',issueNumber:42,issueUnread:'gh issue view failed'});
 assert.equal(unread.issue,null);
 const a=refreshedIssueSection(unread,{read});
 assert.match(a.line,/Issue #42 は鎖の初回の依頼で本文なし/);assert.equal(a.original,unread.original);
 const empty=originalRequestSection({original:'原文',requestFile:'f',issueNumber:43,issue:{title:'t',url:'u',body:''}});
 assert.equal(empty.issue,null,'an empty body is no section of review-run\'s');
 const b=refreshedIssueSection(empty,{read});
 assert.match(b.line,/Issue #43 は鎖の初回の依頼で本文なし/);assert.equal(b.original,empty.original);
 // An Issue body that holds a heading line is not counted (only the original outside review-run's section is).
 const inBody=originalRequestSection({original:'原文',requestFile:'f',issueNumber:44,issue:{title:'t',url:'u',body:'本文\n### Issue #9（gh issue viewの本文。commentは含まない）\n続き'}});
 assert.ok(inBody.issue);
 const c=refreshedIssueSection(inBody,{read});
 assert.equal(c.line,null);assert.equal(reads,1,'only this one is read again');
});

test('#2796: given an Issue heading the parent wrote, when a request is made from it, then a heading with a body is not called bodiless and a heading with nothing under it is not counted',()=>{
 const {originalRequestSection,refreshedIssueSection}=reviewRun;
 let reads=[];const read=n=>{reads.push(n);return {title:'t',url:'u',body:'new'};};
 // (a) The parent's one `### Issue #5（…）` with a body and no section of review-run's: not read again, and the line
 // does not say it has no body.
 const a=refreshedIssueSection(originalRequestSection({original:'### Issue #5（親の写し）\n\n受入条件 X\n',requestFile:'f'}),{read});
 assert.doesNotMatch(a.line,/本文なし/);assert.match(a.line,/Issue #5 の本文は鎖の初回の依頼で親が渡した原文の中にある/);
 // (review 001 M1) Any heading of a pasted Issue body (`## 目的`, `#### 受入条件`) is part of it: with --issue 42 there are
 // two Issues (refused, as before), and alone it is the parent's body.
 for(const under of ['## 目的\n\nX\n','#### 受入条件\n\nX\n']){
  const sub=refreshedIssueSection(originalRequestSection({original:`### Issue #5（親の写し）\n\n${under}`,requestFile:'f',issueNumber:42,issue:{title:'t',url:'u',body:'old'}}),{read});
  assert.match(sub.line,/見出しが2つある/,under);
  const alone=refreshedIssueSection(originalRequestSection({original:`### Issue #5（親の写し）\n\n${under}`,requestFile:'f'}),{read});
  assert.match(alone.line,/Issue #5 の本文は鎖の初回の依頼で親が渡した原文の中にある/,under);
 }
 // (review 001 Q1) The parent's own `### Issue #5（本文なし）` with text under it is the parent's body too; only
 // review-run's heading with its note that gh could not read the Issue says 本文なし.
 const q1=refreshedIssueSection(originalRequestSection({original:'### Issue #5（本文なし）\n\n説明\n',requestFile:'f'}),{read});
 assert.match(q1.line,/Issue #5 の本文は鎖の初回の依頼で親が渡した原文の中にある/);
 assert.equal(reads.length,0,'nothing is read for these');
 // (CodeRabbit on 617b95155) A section review-run adds after the file ends the parent's heading too: #42 is read again.
 for(const added of [['### fileの後の利用者の発話（会話の記録からreview-runが取り込んだ原文。fileには無い。元要求への追記として扱う。古い順）','','追記',''],['### 作業開始より前の発話（Issue #42 を挙げる。会話の記録からreview-runが取り込んだ原文。fileには無い。古い順）','','前の発話','']]){
  reads=[];
  const got=refreshedIssueSection(originalRequestSection({original:'### Issue #5（本文なし）\n',added,requestFile:'f',issueNumber:42,issue:{title:'t',url:'u',body:'old'}}),{read});
  assert.equal(got.line,null,added[0]);assert.deepEqual(reads,['42'],added[0]);
 }
 reads=[];
 // (b) The parent's `### Issue #5（本文なし）` with nothing under it and `--issue 42`: #42 is read again.
 const b=refreshedIssueSection(originalRequestSection({original:'### Issue #5（本文なし）\n',requestFile:'f',issueNumber:42,issue:{title:'t',url:'u',body:'old'}}),{read});
 assert.equal(b.line,null);assert.deepEqual(reads,['42']);assert.match(b.original,/\nnew\n?$/);
 // A heading with text under it still counts (two Issues: refused).
 const two=refreshedIssueSection(originalRequestSection({original:'### Issue #5（本文なし）\n\n説明\n',requestFile:'f',issueNumber:42,issue:{title:'t',url:'u',body:'old'}}),{read});
 assert.match(two.line,/見出しが2つある/);
 // The same on the request text (a request without its parts).
 const head='# 独立レビューの依頼（ASCのreview-runが組み立てた）\n\n## 元要求の原文\n親が渡した原文。\n\n',target='\n## 対象\nworktree: /w\n';
 reads=[];
 const ta=refreshedIssue(`${head}### 依頼の原文（f）\n\n### Issue #5（親の写し）\n\n受入条件 X\n${target}`,{read});
 assert.doesNotMatch(ta.line,/本文なし/);assert.match(ta.line,/Issue #5 の本文は鎖の初回の依頼で親が渡した原文の中にある/);
 const tb=refreshedIssue(`${head}### 依頼の原文（f）\n\n### Issue #5（本文なし）\n\n### Issue #42（gh issue viewの本文。commentは含まない）\n\ntitle: a\nurl: b\n本文: 3字（review-runが数えた。末尾の空白を除く。本文の終わりはこの字数で決める）\n\nold\n${target}`,{read});
 assert.equal(tb.line,null);assert.deepEqual(reads,['42']);assert.match(tb.text,/\n\nnew\n\n## 対象/);
 const section42='### Issue #42（gh issue viewの本文。commentは含まない）\n\ntitle: a\nurl: b\n本文: 3字（review-runが数えた。末尾の空白を除く。本文の終わりはこの字数で決める）\n\nold\n';
 const tc=refreshedIssue(`${head}### 依頼の原文（f）\n\n### Issue #5（親の写し）\n\n## 目的\n\nX\n${section42}${target}`,{read});
 assert.match(tc.line,/見出しが2つある/,'review 001 M1 on the request text');
 const td=refreshedIssue(`${head}### 依頼の原文（f）\n\n### Issue #5（本文なし）\n\n説明\n${target}`,{read});
 assert.match(td.line,/Issue #5 の本文は鎖の初回の依頼で親が渡した原文の中にある/,'review 001 Q1 on the request text');
 assert.deepEqual(reads,['42']);
 reads=[];
 const te=refreshedIssue(`${head}### 依頼の原文（f）\n\n### Issue #5（本文なし）\n\n### fileの後の利用者の発話（会話の記録からreview-runが取り込んだ原文。fileには無い。元要求への追記として扱う。古い順）\n\n追記\n\n${section42}${target}`,{read});
 assert.equal(te.line,null,'CodeRabbit on 617b95155 on the request text');assert.deepEqual(reads,['42']);
});
