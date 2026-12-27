// #2617 (the shape of PR #2608): the parent found a question reached, wrote "asc-question <id> 対象内: <reason>" in the PR
// body and re-checked with --in-scope-question, but the Reviewer was not given the reason and left the question unresolved
// because it could not read where the reason came from. review-run's re-check now gives the reason, as the parent's
// judgement; the question is still asked and recorded as reached, and no decision of the decision owner is made of it.
import {test} from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {loadReviewStatus} from '../src/review-evidence.mjs';
import {reviewRuns} from '../src/review-run.mjs';
import {setup,git,catalogue,stateOf} from './helpers/review-run-fixtures.mjs';

const RESULT=['Checked the path.','','## ASC questions','Q1 whether the PR must close the Issue','','## ASC findings','- M1 add ignores strings',
 catalogue([{id:'M1',severity:'Medium',basis:'requirement',where:'lib/calc.mjs:1',counterexample:"add('1',2) -> 3",expressible:'test',sameKind:[]}]),'ASC-REVIEW high=0 medium=1 low=0 question=1',''].join('\n');
const LABEL='進行役が対象内とした理由';

test('#2617: review-run\'s re-check with --in-scope-question gives the Reviewer the parent\'s reason from the PR body',async t=>{
 const f=setup(t);git(f.repo,'config','remote.origin.url','https://github.com/o/r.git');
 let body='';
 const gh=args=>{
  const route=args[1];
  if(route.startsWith('repos/o/r/pulls?'))return [{number:7,body,head:{ref:'feature',repo:{full_name:'o/r'}}}];
  if(route==='repos/o/r/issues/7')return {comments:0};
  throw Error(`unexpected ${route}`);
 };
 const launch=f.deps.runHostSession;f.deps.runHostSession=o=>launch({...o,gh});
 fs.writeFileSync(f.requestFile,'原文');f.review(RESULT);
 const first=await f.run(['--request-file',f.requestFile],{gh});assert.equal(first.exitCode,0,first.stdout);
 const [entry]=loadReviewStatus([reviewRuns(stateOf(f)).at(-1).outputDir]);
 const reason='Issue の本文が Closes を求めている';
 body=`asc-question r0-Q1 対象内: ${reason}\nasc-question-source r0-Q1 ${entry.statusSha256}\nasc-question-decision r0-Q1 対象外\n`;
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');
 f.review('## ASC findings\n- M1: resolved\n- r0-Q1: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const recheck=await f.run(['--in-scope-question','r0-Q1'],{gh});
 assert.equal(recheck.exitCode,0,recheck.stdout);
 const request=f.launches().at(-1).input;
 assert(request.includes(LABEL)&&request.includes(`r0-Q1: ${reason}`),request.slice(request.indexOf('The previous questions the parent found reached')));
 assert.match(request,/not a decision of the decision owner/);
 // The decision line in the body is no decision (decisions are read from PR comments), and the reason decides nothing.
 assert.equal(request.includes('## Earlier questions the decision owner decided'),false);
 const [later]=loadReviewStatus([reviewRuns(stateOf(f)).at(-1).outputDir]);
 assert.deepEqual(later.status.review.inScopeQuestions.map(q=>q.id),['r0-Q1']);
});
