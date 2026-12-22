// #2442: after two re-checks left a Medium open, review-run's guidance to a new first review the decision owner allowed
// names its output directory (the next run of the worktree's review-run record), so review-run continues that review:
// the check of a hand-resolved base merge and the re-check of a later commit, with the chain's request and test.
// A review written elsewhere, or of another branch, is not taken as the chain.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sessionOptions} from '../src/host-session.mjs';
import {runReviewRun} from '../src/review-run.mjs';
import {git,setup,INITIAL,CLEAN,stateOf,splitChain,shellWords} from './helpers/review-run-fixtures.mjs';

const OPEN='## ASC findings\n- M1 add ignores strings: unresolved (lib/calc.mjs:1, NaN for "x")\nASC-REVIEW high=0 medium=1 low=0\n';
// review-run as the printed commands call it: no --test-command (the chain's own test is run again).
const plain=f=>runReviewRun([f.repo,'--base','main'],f.deps);
const statusOf=(f,n)=>JSON.parse(fs.readFileSync(path.join(stateOf(f),n,'review','status.json'),'utf8'));

/** The first review and two re-checks leave a Medium; the --restart then refused prints the allowed new first review. */
async function capped(t){
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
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
 const {f,line}=await capped(t);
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
