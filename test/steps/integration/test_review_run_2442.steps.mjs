// Moved 1:1 from test/test_review_run_2442.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_review_run_2442.feature.
const __origUrl=new URL('../../test_review_run_2442.mjs',import.meta.url).href;
// #2442: after two re-checks left a Medium open, review-run's guidance to a new first review the decision owner allowed
// names its output directory (the next run of the worktree's review-run record), so review-run continues that review:
// the check of a hand-resolved base merge and the re-check of a later commit, with the chain's request and test.
// A review written elsewhere, or of another branch, is not taken as the chain.
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {importCycles} from '../../../src/design-warnings.mjs';
import {sessionOptions} from '../../../src/host-session.mjs';
import {runReviewRun,chainBinding,approvedRestart,restartRequestText} from '../../../src/review-run.mjs';
import {tempDir} from '../../helpers/temp-dir.mjs';
import {loadReviewStatus,DESIGN_ESCALATION_HEADING} from '../../../src/review-evidence.mjs';
import {git,setup,INITIAL,CLEAN,stateOf,splitChain,shellWords,recorded,START,ADDED,hostReview} from '../../helpers/review-run-fixtures.mjs';

const OPEN='## ASC findings\n- M1 add ignores strings: unresolved (lib/calc.mjs:1, NaN for "x")\nASC-REVIEW high=0 medium=1 low=0\n';
// review-run as the printed commands call it: no --test-command (the chain's own test is run again).
const plain=f=>runReviewRun([f.repo,'--base','main'],f.deps);
const statusOf=(f,n)=>JSON.parse(fs.readFileSync(path.join(stateOf(f),n,'review','status.json'),'utf8'));

const ESCALATE=prior=>['## ASC findings',`- M1 [source ${prior}]: resolved`,'- M2 Another category raises the same question: unresolved (lib/calc.mjs:1, requirement)',
 DESIGN_ESCALATION_HEADING,JSON.stringify({source:prior,resolved:'M1',newFinding:'M2',reason:'Another category raises the same question.',alternatives:['Move the judgement to its owner.']}),'ASC-REVIEW high=0 medium=1 low=0'].join('\n');
/** The first review, a re-check leaving a Medium and a re-check escalating to a design decision; after the fix commit
 * the stop prints the allowed new first review (#2865: the design escalation is the way there; no re-check limit). */
async function capped(t,{captured}={}){
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 if(captured)Object.assign(f.deps,captured);
 assert.equal((await f.run(captured?[]:['--request-file',f.requestFile])).exitCode,0);
 f.review(OPEN);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix 1');assert.equal((await plain(f)).exitCode,0);
 const [prior]=loadReviewStatus([path.join(stateOf(f),'002','review')]);
 f.review(ESCALATE(prior.statusSha256));
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||0;\n','fix 2');assert.equal((await plain(f)).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||NaN;\n','fix 3');
 // #2611 (4): the call without --restart: the stop names the decision owner's host-session path.
 const stop=await runReviewRun([f.repo,'--base','main'],f.deps);
 assert.equal(stop.exitCode,2,stop.stdout);
 assert.match(stop.stdout,/設計の見直し/);
 return {f,line:stop.stdout.split('\n').find(l=>l.includes(' host-session claude '))};
}
/** The printed command run as a shell would (its request file filled in), with output-dir replaced when given. */
async function guided(f,line,{outputDir}={}){
 assert(line,'the stop names the host-session command of the allowed new first review');
 const [launch,cat]=splitChain(line.slice(line.lastIndexOf(': node ')+2));
 const words=shellWords(launch);assert.deepEqual(words.slice(2,5),['host-session','claude',f.repo]);
 const args=words.slice(3).map((w,i,list)=>list[i-1]==='--prompt-file'&&w.startsWith('<')?f.requestFile:list[i-1]==='--output-dir'&&outputDir?outputDir:w);
 f.review(CLEAN);
 const state=await f.deps.runHostSession(sessionOptions(args));
 assert.equal(state.status,'completed',state.error);
 assert.match(cat,/^cat /);
 return {state,outputDir:args[args.indexOf('--output-dir')+1]};
}

Then(...nodeTest('#2442: the allowed new first review the guidance names is the next run of the record, and review-run continues it with a base merge check and a later commit\'s re-check',undefined,async t=>{
 // The request is taken from the session's record (the chain is bound to its start), as in the parent's real use.
 const s=recorded(t),{f,line}=await capped(t,{captured:{session:s.session,origin:()=>s.origin}});
 // The guidance names a request review-run wrote from the review in force (the capped re-check's): the request and the
 // prompts that review read, without its older HEADs (CodeRabbit on e9b5a58e5, review 008 Q1); a prompt after it is
 // added once by the next re-check (r0-Q2).
 const LATER='新しい初回の前に利用者が足した、十分に長い追記の発話（重複しないこと）。';
 fs.appendFileSync(path.join(s.config,'projects','-repo',`${s.sid}.jsonl`),JSON.stringify({type:'user',uuid:'u9',timestamp:new Date(9000).toISOString(),origin:{kind:'human'},message:{content:LATER}})+'\n');
 const written=path.join(stateOf(f),'restart-004.md');
 assert(line.includes(`--prompt-file ${written}`)||line.includes(`--prompt-file '${written}'`),'the request review-run wrote for run 004');
 const request=fs.readFileSync(written,'utf8');
 assert(request.includes(START)&&request.includes(ADDED),'the original request and the prompts the chain read');
 assert.doesNotMatch(request,/## 対象|## 実行した検証|是正の後の検証/,'nothing of an older HEAD');
 const {state,outputDir}=await guided(f,line);
 assert.equal(state.promptFile,fs.realpathSync(written));
 // The same words said again after the new first review are a new instruction: they go in (CodeRabbit on 686238ae5).
 fs.appendFileSync(path.join(s.config,'projects','-repo',`${s.sid}.jsonl`),JSON.stringify({type:'user',uuid:'u10',timestamp:new Date(Date.now()+1000).toISOString(),origin:{kind:'human'},message:{content:LATER}})+'\n');
 assert.equal(outputDir,path.join(stateOf(f),'004','review'),'the next run of the worktree\'s review-run record');
 assert.equal(state.review.kind,'initial');assert(state.review.carried?.statusSha256?.length,'it carries the open Medium');
 // The same HEAD: review-run reads the new first review as the chain (no launch), not the capped chain.
 const launched=f.launches().length,replay=await plain(f);
 assert.equal(replay.exitCode,0,replay.stdout);assert.equal(f.launches().length,launched);
 assert.doesNotMatch(replay.stdout,/設計の見直し/);
 assert.match(replay.stdout,/\/004\/review\/status\.json/);
 // A hand-resolved base merge: a check of its resolution, by review-run, after the new first review.
 git(f.repo,'checkout','-q','main');fs.mkdirSync(path.join(f.repo,'lib'),{recursive:true});fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>a-b;\n');
 git(f.repo,'add','.');git(f.repo,'commit','-qm','base change');git(f.repo,'checkout','-q','feature');
 assert.throws(()=>git(f.repo,'merge','-q','main'),'the merge conflicts');
 fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b)||NaN;\n');git(f.repo,'add','.');git(f.repo,'commit','-q','--no-edit');
 const tested=f.testRuns(),merged=await plain(f);
 assert.equal(merged.exitCode,0,merged.stdout);
 const resolution=statusOf(f,'005');
 assert.deepEqual([resolution.review.kind,resolution.review.round],['merge-resolution',0]);
 assert.equal(resolution.review.previous[0].outputDir,fs.realpathSync(outputDir));
 assert.equal(f.testRuns(),tested+1,'the chain\'s test (the --test-command of the capped chain) runs again: its binding goes on');
 const input=f.launches().at(-1).input;
 assert.equal(input.split(LATER).length-1,2,'a prompt after the request the new first review was asked with: added once; said again after it: added again');
 assert.equal(input.split(START).length-1,1,'what the request holds is not added again (r0-Q2)');
 assert.equal(input.split(ADDED).length-1,1,'a prompt of the older request reaches the Reviewer once (CodeRabbit on 686238ae5)');
 // A later commit: the re-check of its diff, by review-run.
 f.commit('lib/more.mjs','export const more=1;\n','more');
 const delta=await plain(f);
 assert.equal(delta.exitCode,0,delta.stdout);
 const later=statusOf(f,'006');
 assert.deepEqual([later.review.kind,later.review.round],['delta',0]);
 assert.equal(later.review.previous[0].outputDir,fs.realpathSync(path.join(stateOf(f),'005','review')));
},{mayskip:false}));

Then(...nodeTest('#2442: a new first review written outside the record, or for another branch, is not taken as the chain',undefined,async t=>{
 const {f,line}=await capped(t);
 // CodeRabbit on 23d58a2f2: a --base the stop refused (a commit of this work) is not the base of the new first review.
 const rebased=await runReviewRun([f.repo,'--base','HEAD~1','--restart'],f.deps);
 assert.equal(rebased.exitCode,2,rebased.stdout);
 assert.match(rebased.stdout,/--diff-base main --output-dir/,`the whole work from the chain's base: ${rebased.stdout}`);
 // Outside the record (the place the earlier guidance left to the parent): review-run does not search for it.
 const outside=path.join(path.dirname(stateOf(f)),'asc-review-hs','initial2');
 await guided(f,line,{outputDir:outside});
 const launched=f.launches().length,stopped=await plain(f);
 assert.notEqual(stopped.exitCode,0,stopped.stdout);
 assert.equal(f.launches().length,launched,'nothing launched');
 assert.doesNotMatch(stopped.stdout,/asc-review-hs/,'the record outside is never the previous review');
 assert.equal(fs.existsSync(path.join(stateOf(f),'004')),false,'no run of the record continues it');
 fs.rmSync(outside,{recursive:true,force:true});
 // In the record, for another branch: it is not this branch's chain.
 git(f.repo,'checkout','-qb','other');
 await guided(f,line);
 git(f.repo,'checkout','-q','feature');
 const other=await plain(f);
 assert.notEqual(other.exitCode,0,other.stdout);
 assert.match(other.stdout,/設計の見直し/);
 assert.match(other.stdout,/--output-dir '?[^ ]*\/005\/review'? /,'the next run after the other branch\'s');
},{mayskip:false}));

// r0-Q1 and CodeRabbit on 23d58a2f2: which chain's binding a first review host-session wrote into the record goes on
// with, read from the record's files, the carried status hashes and the previous links only (the record interleaves
// branches).
Then(...nodeTest('#2442 r0-Q1: a first review in the record takes the binding of the chain whose every status hash it carried, followed back by its links',undefined,t=>{
 const root=tempDir('asc-2442-binding-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const h=c=>c.repeat(64);
 const run=(name,{kind='initial',hashes,carried,previous,bound=false})=>{const dir=path.join(root,name);fs.mkdirSync(dir,{recursive:true});if(bound)fs.writeFileSync(path.join(dir,'binding.json'),'{}');
  return {dir,state:'ok',statusHashes:hashes,status:{review:{kind,...(previous?{previous:previous.map(statusSha256=>({statusSha256}))}:{}),...(carried?{carried:{statusSha256:carried}}:{})}}};};
 // 001 the first review of branch A, 002 of branch B, 003 A's re-check of 001, 004 A's new first review carrying 003.
 const runs=[run('001',{hashes:[h('a')],bound:true}),run('002',{hashes:[h('e')],bound:true}),run('003',{kind:'remediation',hashes:[h('b'),h('c')],previous:[h('a')]}),run('004',{hashes:[h('d')],carried:[h('x'),h('c'),h('b')]})];
 const of=at=>{const b=chainBinding(runs,at);return b&&{dir:path.basename(b.dir),runs:b.runs.map(r=>path.basename(r.dir))};};
 assert.deepEqual(of(3),{dir:'001',runs:['001','003']},'carried among a hash from elsewhere; the chain of 003 by its link, not the newer 002 of another branch');
 runs[3].status.review.carried.statusSha256=[h('x'),h('b')];
 assert.deepEqual(of(3),{dir:'004',runs:[]},'a part of a run carried is not that run');
 runs[3].status.review.carried.statusSha256=[];
 assert.deepEqual(of(3),{dir:'004',runs:[]},'nothing carried: its own (no binding)');
 runs[3].status.review.carried.statusSha256=[h('b'),h('c')];runs[2].status.review.previous=[{statusSha256:h('z')}];
 assert.deepEqual(of(3),{dir:'004',runs:[]},'a link that names no run of the record binds nothing');
 runs[2].status.review.previous=[{statusSha256:h('a')}];runs[2].state='broken';
 assert.deepEqual(of(3),{dir:'004',runs:[]},'an unusable run binds nothing');
 assert.equal(chainBinding(runs,-1),null);
},{mayskip:false}));

Then(...nodeTest('#2442 (CodeRabbit on 23d58a2f2): a guided host-session claims its whole run of the record and never writes into a run another review took',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 fs.mkdirSync(path.join(stateOf(f),'001'),{recursive:true});
 await assert.rejects(hostReview(f,f.repo,path.join(stateOf(f),'001','review')),/already exists \(another review took that number\)/);
 assert.equal(f.launches().length,0,'nothing launched');
 assert.equal(fs.existsSync(path.join(stateOf(f),'001','review')),false);
 assert.equal((await hostReview(f,f.repo,path.join(stateOf(f),'002','review'))).status,'completed','a new number is claimed');
},{mayskip:false}));

Then(...nodeTest('#2442 r0-Q1: a chain without a binding is not re-checked as verified without a test command, and takes the user\'s later prompts',undefined,async t=>{
 const EXTRA='作業の開始の後に利用者が足した、依頼fileに無い長めの追記の発話。',YES='はい、進めて',OK='OKです';
 const f=setup(t);fs.writeFileSync(f.requestFile,`原文\n${ADDED}\n${YES}\n前の件はOKですと答えた。\n`);f.review(CLEAN);
 const said=(uuid,ms,content)=>({type:'user',uuid,timestamp:new Date(ms).toISOString(),origin:{kind:'human'},message:{content}});
 const s=recorded(t,{extra:[said('u4',4000,EXTRA),said('u5',4100,YES),said('u6',4200,OK)]});Object.assign(f.deps,{session:s.session,origin:()=>s.origin});
 assert.equal((await hostReview(f,f.repo,path.join(stateOf(f),'001','review'))).status,'completed');
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 // CodeRabbit on 686238ae5: the commit before the re-check waits for a test too.
 fs.writeFileSync(path.join(f.repo,'lib','extra.mjs'),'export const extra=1;\n');
 const early=await runReviewRun([f.repo,'--base','main','--pre-commit'],f.deps);
 assert.equal(early.exitCode,2,early.stdout);assert.match(early.stdout,/検証の命令の記録が無く[\s\S]*--test-command '<testの命令>'/);
 // A --no-test is refused where the project has tests (independent review 006 M1).
 fs.mkdirSync(path.join(f.repo,'test'),{recursive:true});fs.writeFileSync(path.join(f.repo,'test','calc.test.mjs'),'import test from "node:test";test("x",()=>{});\n');
 const skipped=await runReviewRun([f.repo,'--base','main','--pre-commit','--no-test','none'],f.deps);
 assert.equal(skipped.exitCode,2,skipped.stdout);assert.match(skipped.stdout,/--no-testを受け付けない/);
 fs.rmSync(path.join(f.repo,'test'),{recursive:true,force:true});
 fs.rmSync(path.join(f.repo,'lib','extra.mjs'));
 const launched=f.launches().length,stop=await plain(f);
 assert.equal(stop.exitCode,2,stop.stdout);assert.equal(f.launches().length,launched,'nothing launched');
 assert.match(stop.stdout,/--test-command '<testの命令>'/);
 const tested=f.testRuns(),went=await f.run([]);
 assert.equal(went.exitCode,0,went.stdout);assert.equal(f.testRuns(),tested+1,'the given command verifies the re-check');
 // CodeRabbit on 23d58a2f2: with no point the request was read to, the prompts of this work its request file lacks go in.
 const START_AT=f.launches().at(-1).input;
 assert(START_AT.includes(EXTRA),'the user\'s prompt after the start that the request file lacks is in the re-check request');
 assert.equal(START_AT.split(ADDED).length-1,1,'one the request file held before that first review is not added again (r0-Q2)');
 // A short prompt is held only as a whole line of the request (review 008 M1, CodeRabbit on e9b5a58e5).
 assert.equal(START_AT.split(YES).length-1,1,'a short prompt the request holds as a line: not again');
 assert.equal(START_AT.split(OK).length-1,2,'a short prompt only inside another line of the request: added');
 // CodeRabbit on e9b5a58e5: the test command a re-check adopted verifies the next calls, which name no test.
 f.commit('lib/more.mjs','export const more=1;\n','more');
 const before=f.testRuns(),next=await plain(f);
 assert.equal(next.exitCode,0,next.stdout);assert.equal(f.testRuns(),before+1,'the adopted command runs again');
},{mayskip:false}));

Then(...nodeTest('#2442 (CodeRabbit on 686238ae5): the printed name of the new first review stays within host-session\'s 200 characters',undefined,()=>{
 const line=approvedRestart({cli:'/c',worktree:'/w',stateDir:'/s',history:[],base:'main',stem:'長'.repeat(300)});
 const words=shellWords(splitChain(line.slice(line.indexOf('node ')))[0]),name=words[words.indexOf('--name')+1];
 assert(name.length<=200,String(name.length));assert(name.endsWith(' 新しい初回 独立レビュー'));
 assert.match(line,/--output-dir \/s\/001\/review /);
},{mayskip:false}));

Then(...nodeTest('#2442 (review 008 Q1): the request of a restart keeps the original and the users\' prompts, not an older HEAD\'s sections, and is the same taken again',undefined,()=>{
 const text=['# 依頼','原文','','## 対象','worktree: /w','base: main','HEAD: abc','','## 実行した検証','- ok','','',
  '## 再確認1の前の親の記載（データ。Reviewerが判定する）','### 初回のレビューの後の利用者の発話（x）','','追記A','','---','','追記B','### 是正の後の検証（y）','- ok','','',
  '## 再確認2の前の親の記載（データ。Reviewerが判定する）','### 指摘への反論・不確実な点（z）','- M1: 成立しない','### 初回のレビューの後の利用者の発話（x）','','追記C',''].join('\n');
 const once=restartRequestText(text);
 assert.equal(once,'# 依頼\n原文\n\n### 初回のレビューの後の利用者の発話（x）\n\n追記A\n\n---\n\n追記B\n\n### 初回のレビューの後の利用者の発話（x）\n\n追記C\n');
 assert.equal(restartRequestText(once),once);
 assert.equal(restartRequestText('自分で書いた依頼\n'),'自分で書いた依頼\n');
},{mayskip:false}));

Then(...nodeTest('#2442 (review 008 M1): a chain without a binding that a re-check verified by an accepted --no-test goes on without flags until the project has tests',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 assert.equal((await hostReview(f,f.repo,path.join(stateOf(f),'001','review'))).status,'completed');
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 const first=await runReviewRun([f.repo,'--base','main','--no-test','検証の無いproject'],f.deps);
 assert.equal(first.exitCode,0,first.stdout);
 f.commit('lib/more.mjs','export const more=1;\n','more');
 const next=await plain(f);
 assert.equal(next.exitCode,0,next.stdout);
 f.commit('test/calc.test.mjs','import test from "node:test";test("x",()=>{});\n','tests');
 const tested=await plain(f);
 assert.equal(tested.exitCode,2,tested.stdout);assert.match(tested.stdout,/検証なしで始まったが、今のHEADにはtestがある/);
},{mayskip:false}));

// #2445: #2442 made host-session import review-run (dynamically) for the place of the record, and review-run imports
// host-session. The record's place now sits below both (src/review-record.mjs, its name STATE_DIR in
// src/review-evidence.mjs). The cycle detector review-run runs on a change (importCycles) finds no cycle in src/, and the
// name of the record's directory is written once, apart from the Codex Stop pre-filter that must not load the record's
// modules (#2380 D3; project-assets' shell command is a template string, not a quoted name).
Then(...nodeTest('#2445: src/ has no import cycle, and the name of the review-run record is written in one module',undefined,()=>{
 const src=fileURLToPath(new URL('../src/',__origUrl)),files=fs.readdirSync(src).filter(f=>f.endsWith('.mjs'));
 const found=importCycles(path.dirname(path.resolve(src)),files.map(f=>path.join(src,f)));
 assert.equal(found.cut,null);
 assert.deepEqual(found.cycles.map(c=>c.path.map(p=>path.basename(p.file))),[]);
 const named=files.filter(f=>/(['"])asc-review\1/.test(fs.readFileSync(path.join(src,f),'utf8'))).sort();
 assert.deepEqual(named,['codex-hook.mjs','review-names.mjs']);
},{mayskip:false}));
