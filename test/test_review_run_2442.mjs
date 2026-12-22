// #2442: after two re-checks left a Medium open, review-run's guidance to a new first review the decision owner allowed
// names its output directory (the next run of the worktree's review-run record), so review-run continues that review:
// the check of a hand-resolved base merge and the re-check of a later commit, with the chain's request and test.
// A review written elsewhere, or of another branch, is not taken as the chain.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sessionOptions} from '../src/host-session.mjs';
import {runReviewRun,chainBindingDir} from '../src/review-run.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {git,setup,INITIAL,CLEAN,stateOf,splitChain,shellWords,recorded,START,hostReview} from './helpers/review-run-fixtures.mjs';

const OPEN='## ASC findings\n- M1 add ignores strings: unresolved (lib/calc.mjs:1, NaN for "x")\nASC-REVIEW high=0 medium=1 low=0\n';
// review-run as the printed commands call it: no --test-command (the chain's own test is run again).
const plain=f=>runReviewRun([f.repo,'--base','main'],f.deps);
const statusOf=(f,n)=>JSON.parse(fs.readFileSync(path.join(stateOf(f),n,'review','status.json'),'utf8'));

/** The first review and two re-checks leave a Medium; the --restart then refused prints the allowed new first review. */
async function capped(t,{captured}={}){
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 if(captured)Object.assign(f.deps,captured);
 assert.equal((await f.run(captured?[]:['--request-file',f.requestFile])).exitCode,0);
 f.review(OPEN);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix 1');assert.equal((await plain(f)).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||0;\n','fix 2');assert.equal((await plain(f)).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||NaN;\n','fix 3');
 const stop=await runReviewRun([f.repo,'--base','main','--restart'],f.deps);
 assert.equal(stop.exitCode,2,stop.stdout);
 assert.match(stop.stdout,/2回の再確認を終えてもHigh・Mediumが残っている/);
 return {f,line:stop.stdout.split('\n').find(l=>l.includes(' host-session claude '))};
}
/** The printed command run as a shell would (its request file filled in), with output-dir replaced when given. */
async function guided(f,line,{outputDir}={}){
 assert(line,'the stop names the host-session command of the allowed new first review');
 const [launch,cat]=splitChain(line.slice(line.lastIndexOf(': node ')+2));
 const words=shellWords(launch);assert.deepEqual(words.slice(2,5),['host-session','claude',f.repo]);
 const args=words.slice(3).map((w,i,list)=>list[i-1]==='--prompt-file'?f.requestFile:list[i-1]==='--output-dir'&&outputDir?outputDir:w);
 f.review(CLEAN);
 const state=await f.deps.runHostSession(sessionOptions(args));
 assert.equal(state.status,'completed',state.error);
 assert.match(cat,/^cat /);
 return {state,outputDir:args[args.indexOf('--output-dir')+1]};
}

test('#2442: the allowed new first review the guidance names is the next run of the record, and review-run continues it with a base merge check and a later commit\'s re-check',async t=>{
 // The request is taken from the session's record (the chain is bound to its start), as in the parent's real use.
 const s=recorded(t),{f,line}=await capped(t,{captured:{session:s.session,origin:()=>s.origin}});
 // r0-Q2: what the user said after the capped chain is in the new first review's request file; the later re-check
 // does not add it a second time.
 const LATER='新しい初回の前に利用者が足した、十分に長い追記の発話（重複しないこと）。';
 fs.appendFileSync(path.join(s.config,'projects','-repo',`${s.sid}.jsonl`),JSON.stringify({type:'user',uuid:'u9',timestamp:new Date(9000).toISOString(),origin:{kind:'human'},message:{content:LATER}})+'\n');
 fs.writeFileSync(f.requestFile,`${START}\n${LATER}\n`);
 const {state,outputDir}=await guided(f,line);
 assert.equal(outputDir,path.join(stateOf(f),'004','review'),'the next run of the worktree\'s review-run record');
 assert.equal(state.review.kind,'initial');assert(state.review.carried?.statusSha256?.length,'it carries the open Medium');
 // The same HEAD: review-run reads the new first review as the chain (no launch), not the capped chain.
 const launched=f.launches().length,replay=await plain(f);
 assert.equal(replay.exitCode,0,replay.stdout);assert.equal(f.launches().length,launched);
 assert.doesNotMatch(replay.stdout,/2回の再確認を終えても/);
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
 assert.equal(input.split(LATER).length-1,1,'a prompt the request file holds is not added again (r0-Q2)');
 // A later commit: the re-check of its diff, by review-run.
 f.commit('lib/more.mjs','export const more=1;\n','more');
 const delta=await plain(f);
 assert.equal(delta.exitCode,0,delta.stdout);
 const later=statusOf(f,'006');
 assert.deepEqual([later.review.kind,later.review.round],['delta',0]);
 assert.equal(later.review.previous[0].outputDir,fs.realpathSync(path.join(stateOf(f),'005','review')));
});

test('#2442: a new first review written outside the record, or for another branch, is not taken as the chain',async t=>{
 const {f,line}=await capped(t);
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
 assert.match(other.stdout,/2回の再確認を終えてもHigh・Mediumが残っている/);
 assert.match(other.stdout,/--output-dir '?[^ ]*\/005\/review'? /,'the next run after the other branch\'s');
});

// r0-Q1: which chain's binding a first review host-session wrote into the record goes on with, read from the record's
// files and the carried status hashes only.
test('#2442 r0-Q1: a first review in the record takes the binding of the chain whose every status hash it carried, also among hashes from elsewhere',t=>{
 const root=tempDir('asc-2442-binding-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const run=(name,{kind='initial',hashes,carried,bound=false})=>{const dir=path.join(root,name);fs.mkdirSync(dir,{recursive:true});if(bound)fs.writeFileSync(path.join(dir,'binding.json'),'{}');
  return {dir,state:'ok',statusHashes:hashes,status:{review:{kind,...(carried?{carried:{statusSha256:carried}}:{})}}};};
 const h=c=>c.repeat(64);
 const runs=[run('001',{hashes:[h('a')],bound:true}),run('002',{kind:'remediation',hashes:[h('b'),h('c')]}),run('003',{hashes:[h('d')],carried:[h('x'),h('c'),h('b')]})];
 assert.equal(chainBindingDir(runs,2),runs[0].dir,'carried this record\'s 002 among a hash from elsewhere: the chain of 001');
 runs[2].status.review.carried.statusSha256=[h('x'),h('b')];
 assert.equal(chainBindingDir(runs,2),runs[2].dir,'a part of a run carried is not that run');
 runs[2].status.review.carried.statusSha256=[];
 assert.equal(chainBindingDir(runs,2),runs[2].dir,'nothing carried: its own (no binding)');
 runs[1].state='broken';runs[2].status.review.carried.statusSha256=[h('b'),h('c')];
 assert.equal(chainBindingDir(runs,2),runs[2].dir,'an unusable run binds nothing');
 assert.equal(chainBindingDir(runs,-1),null);
});

test('#2442 r0-Q1: a chain without a binding is not re-checked as verified without a test command',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 assert.equal((await hostReview(f,f.repo,path.join(stateOf(f),'001','review'))).status,'completed');
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 const launched=f.launches().length,stop=await plain(f);
 assert.equal(stop.exitCode,2,stop.stdout);assert.equal(f.launches().length,launched,'nothing launched');
 assert.match(stop.stdout,/--test-command '<testの命令>'/);
 const tested=f.testRuns(),went=await f.run([]);
 assert.equal(went.exitCode,0,went.stdout);assert.equal(f.testRuns(),tested+1,'the given command verifies the re-check');
});
