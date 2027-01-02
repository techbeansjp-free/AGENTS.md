// A finding that a verification alone settles (a test not run at the reviewed HEAD, nothing to change in the code) is
// re-checked at the same HEAD when the parent asks for it explicitly (--verification-only). The re-check spends a round
// of the limit like any other; without the flag the same HEAD is shown again, as before.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {remediationScope} from '../src/host-session.mjs';
import {sameHeadRecheck} from '../src/review-evidence.mjs';
import {reviewRunArgs} from '../src/review-run.mjs';
import {git,setup,INITIAL,CLEAN,statusFile} from './helpers/review-run-fixtures.mjs';

const OPEN='## ASC findings\n- M1 add ignores strings: unresolved (lib/calc.mjs:1, the test was not run at this HEAD)\n- L1 naming: resolved\nASC-REVIEW high=0 medium=1 low=0\n';
const started=(...args)=>{const f=setup(...args);fs.writeFileSync(f.requestFile,'addが文字列の数も数として足すようにする。\n');return f;};
const status=(f,n)=>JSON.parse(fs.readFileSync(statusFile(f,n),'utf8'));

test('one predicate decides a re-check of the same HEAD for host-session and review-run',()=>{
 assert.equal(sameHeadRecheck({open:0,inScope:1}),true,'a reached question after a review with none open');
 assert.equal(sameHeadRecheck({open:1,verificationOnly:true}),true,'open findings a verification settles');
 assert.equal(sameHeadRecheck({open:1,inScope:1}),false,'an open finding without the flag needs a commit');
 assert.equal(sameHeadRecheck({open:0,verificationOnly:true}),false,'nothing open: nothing to verify');
 assert.equal(sameHeadRecheck({open:Number.NaN,inScope:1,verificationOnly:true}),false,'an unknown verdict');
 assert.throws(()=>reviewRunArgs(['/w','--verification-only','--pre-commit']),/without a commit: do not give it with --pre-commit/);
 assert.throws(()=>reviewRunArgs(['/w','--verification-only','--restart']),/do not give it with --restart/);
});

test('--verification-only re-checks the same HEAD, and a third goes on too (#2865: no round limit)',async t=>{
 const f=started(t);f.review(INITIAL);
 await f.run(['--request-file',f.requestFile]);assert.equal(f.launches().length,1);
 const head=git(f.repo,'rev-parse','HEAD');
 // Without the flag the same HEAD is shown again (a failed edit spends no round).
 const replay=await f.run([]);assert.equal(f.launches().length,1,replay.stdout);
 f.review(OPEN);
 const first=await f.run(['--verification-only']);assert.equal(f.launches().length,2,first.stdout);
 const one=status(f,'002');assert.equal(one.targetHead,head);assert.equal(one.review.kind,'remediation');assert.equal(one.review.round,1);
 const request=f.launches()[1].input;
 assert.match(request,/the parent changed no code and asks whether a verification alone settles the open findings/);
 assert.match(request,/是正の後の検証（ASCがこの呼出しの中で実行した結果）/,'the verification of this call goes to the Reviewer');
 const second=await f.run(['--verification-only']);assert.equal(f.launches().length,3,second.stdout);assert.equal(status(f,'003').review.round,2);
 const third=await f.run(['--verification-only']);assert.equal(f.launches().length,4,third.stdout);assert.equal(status(f,'004').review.round,3);
});

test('counterexample: --verification-only is refused after a commit, with nothing open, and on a changed tree',async t=>{
 const moved=started(t);moved.review(INITIAL);await moved.run(['--request-file',moved.requestFile]);
 moved.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');moved.review(OPEN);
 const after=await moved.run(['--verification-only']);assert.equal(moved.launches().length,1,after.stdout);assert.match(after.stdout,/HEADが前回のレビュー.*から変わっている/);
 const clean=started(t);clean.review(CLEAN);await clean.run(['--request-file',clean.requestFile]);
 const none=await clean.run(['--verification-only']);assert.equal(clean.launches().length,1,none.stdout);assert.match(none.stdout,/未解決のHigh・Mediumが無い/);
 // host-session itself: an uncommitted change or another HEAD is never reviewed as a verification of the old HEAD.
 const head=git(clean.repo,'rev-parse','HEAD');
 fs.writeFileSync(path.join(clean.repo,'lib','extra.mjs'),'export {};\n');
 assert.throws(()=>remediationScope({targetDirectory:clean.repo,targetHead:head,previousHead:head,base:'main',verificationOnly:true}),/the worktree has 0 changed and 1 untracked file/);
 fs.rmSync(path.join(clean.repo,'lib','extra.mjs'));
 assert.equal(remediationScope({targetDirectory:clean.repo,targetHead:head,previousHead:head,base:'main',verificationOnly:true}).diffBase,head);
 const next=clean.commit('lib/calc.mjs','export const add=(a,b)=>a+b+0;\n','other');
 assert.throws(()=>remediationScope({targetDirectory:clean.repo,targetHead:next,previousHead:head,base:'main',verificationOnly:true}),/run the re-check without --verification-only/);
 assert.throws(()=>remediationScope({targetDirectory:clean.repo,targetHead:head,previousHead:head,base:'main'}),/Nothing was committed since the previous review/,'without the flag the same HEAD still stops');
});
