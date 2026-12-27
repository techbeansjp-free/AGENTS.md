// After two re-checks left a Medium open, the commit that fixes it is verified by review-run with the chain's command
// (and a --test-command added to it), and the request of the new first review the limit report names holds those results
// for that HEAD: the new first review is not asked without any verification. host-session reviews that HEAD only.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {sessionOptions} from '../src/host-session.mjs';
import {runReviewRun,restartRequestText,RESTART_VERIFIED_HEADING} from '../src/review-run.mjs';
import {git,setup,INITIAL,CLEAN,splitChain,shellWords} from './helpers/review-run-fixtures.mjs';

const OPEN='## ASC findings\n- M1 add ignores strings: unresolved (lib/calc.mjs:1, NaN for "x")\nASC-REVIEW high=0 medium=1 low=0\n';
const plain=(f,extra=[])=>runReviewRun([f.repo,'--base','main',...extra],f.deps);

async function capped(t){
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.review(OPEN);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix 1');assert.equal((await plain(f)).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||0;\n','fix 2');assert.equal((await plain(f)).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||NaN;\n','fix 3');
 return f;
}
const restartLine=out=>out.split('\n').find(l=>l.includes(' host-session claude '));
const launchArgs=line=>shellWords(splitChain(line.slice(line.lastIndexOf(': node ')+2))[0]).slice(3);
const valueOf=(args,flag)=>args[args.indexOf(flag)+1];

test('the new first review after the limit is asked with the chain\'s verification (and an added command) of the HEAD it reviews',async t=>{
 const f=await capped(t),head=git(f.repo,'rev-parse','HEAD'),before=f.testRuns();
 const added=`${f.given} added`;
 const stop=await plain(f,['--test-command',added]);
 assert.notEqual(stop.exitCode,0,stop.stdout);assert.match(stop.stdout,/2回の再確認を終えてもHigh・Mediumが残っている/);
 assert.equal(f.testRuns(),before+2,'the recorded command and the added one ran at this HEAD');
 const line=restartLine(stop.stdout);assert(line,stop.stdout);
 const args=launchArgs(line);
 assert.equal(valueOf(args,'--expect-head'),head,'host-session reviews the verified HEAD only');assert(args.includes('--expect-clean'));
 const request=fs.readFileSync(valueOf(args,'--prompt-file'),'utf8');
 assert(request.includes(`${RESTART_VERIFIED_HEADING}\nHEAD ${head}`),request);
 assert(request.includes(added),'the added command and its result');assert.match(request,/追加の検証/);
 // The Reviewer of the new first review reads that verification.
 f.review(CLEAN);
 const state=await f.deps.runHostSession(sessionOptions(args));
 assert.equal(state.status,'completed',state.error);
 assert(f.launches().at(-1).input.includes(RESTART_VERIFIED_HEADING),'the request of the new first review holds the verification');
 assert.equal(state.review.kind,'initial');assert(state.review.carried?.statusSha256?.length,'it carries the open Medium');
 // A restart of a restart leaves the older HEAD's verification out.
 assert.equal(restartRequestText(request),restartRequestText(restartRequestText(request)));
 assert(!restartRequestText(request).includes(RESTART_VERIFIED_HEADING));
});

test('counterexample: a failing verification names no new first review, and a HEAD moved after it is not reviewed',async t=>{
 const f=await capped(t);f.failTests(true);
 const failed=await plain(f);
 assert.notEqual(failed.exitCode,0,failed.stdout);assert.equal(restartLine(failed.stdout),undefined,'no command after a failed test');
 f.failTests(false);
 const stop=await plain(f);const line=restartLine(stop.stdout);assert(line,stop.stdout);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||-1;\n','after the verification');
 f.review(CLEAN);
 const launched=f.launches().length;
 await assert.rejects(f.deps.runHostSession(sessionOptions(launchArgs(line))),/HEAD/);
 assert.equal(f.launches().length,launched,'nothing was launched for the moved HEAD');
 // At the capped HEAD itself nothing is verified: the last result is shown again, and no HEAD of a verification is named.
 const g=await capped(t);git(g.repo,'reset','-q','--hard','HEAD~1');
 const same=await plain(g);
 assert.match(same.stdout,/前回レビュー済み/);assert.doesNotMatch(same.stdout,/--expect-head/);
});
