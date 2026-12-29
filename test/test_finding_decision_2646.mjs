// #2646: a High or Medium finding that no reviewer question names (the shape of a PR whose Mediums M1 and M2 the decision
// owner decided to fix in another Issue) is decided by the decision owner directly, in a PR comment line
// "asc-finding-decision <finding id> 対象外|保留 #<Issue>" with their words quoted. host-session, review-run and merge-check
// (test_merge_check.mjs) read it with the one validator (question-decisions.mjs) and settle the same findings; a revoked
// record (the comment gone, or a newer 対象内) stops them again.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {loadReviewStatus,findingFullId,verifyEvidenceChain} from '../src/review-evidence.mjs';
import {questionDecisions,settledQuestionDecisions,settledFindings,chainFindingList} from '../src/question-decisions.mjs';
import {overPermissionIds,OVER_PERMISSION_MARK,verdictSection,reviewRecord} from '../src/review-evidence.mjs';
import {reviewRuns,chainFindingDecisions} from '../src/review-run.mjs';
import {setup,git,catalogue,CLEAN,stateOf} from './helpers/review-run-fixtures.mjs';

// A first review with one Medium and no question.
const RESULT=['Checked the path.','','## ASC questions','None','','## ASC findings','- M1 a loop with a shift inside a function is not read',
 catalogue([{id:'M1',severity:'Medium',basis:'requirement',where:'lib/calc.mjs:1',counterexample:"add('1',2) -> 3",expressible:'test',sameKind:[]}]),'ASC-REVIEW high=0 medium=1 low=0 question=0',''].join('\n');
// One open PR (7) of the branch with `comments`; Issue 9 is an Issue, 7 is the PR itself.
const github=comments=>{
 const calls=[];
 const gh=args=>{
  calls.push(args[1]);const route=args[1];
  if(route.startsWith('repos/o/r/pulls?'))return [{number:7,head:{ref:'feature',repo:{full_name:'o/r'}}}];
  if(route==='repos/o/r/issues/7')return {number:7,comments:comments().length,pull_request:{url:'x'}};
  if(route==='repos/o/r/issues/9')return {number:9,state:'open'};
  if(route==='repos/o/r/issues/11')return {number:11,state:'closed'};
  if(route==='repos/o/r/issues/12')return {number:12};
  // 13: closed as completed by merged PR 5 of o/r; 14: closed as not planned; 15: closed as completed by hand; 16: the
  // closer cannot be read.
  for(const [n,reason] of [[13,'completed'],[14,'not_planned'],[15,'completed'],[16,'completed'],[17,'completed']])if(route===`repos/o/r/issues/${n}`)return {number:n,state:'closed',state_reason:reason};
  if(route==='graphql'){
   const n=Number(/issue\(number:(\d+)\)/.exec(args[3])?.[1]),pr={__typename:'PullRequest',number:5,merged:true,repository:{nameWithOwner:'o/r'}};
   if(n===16)throw Error('gh api graphql failed: HTTP 502');
   const late='2026-12-20T00:00:00Z',event={13:{createdAt:late,stateReason:'COMPLETED',closer:pr},14:{createdAt:late,stateReason:'NOT_PLANNED',closer:pr},15:{createdAt:late,stateReason:'COMPLETED',closer:null},17:{createdAt:'2025-01-01T00:00:00Z',stateReason:'COMPLETED',closer:pr}}[n];
   return {data:{repository:{issue:{state:'CLOSED',stateReason:n===14?'NOT_PLANNED':'COMPLETED',timelineItems:{nodes:event?[event]:[]}}}}};
  }
  if(route.startsWith('repos/o/r/issues/7/comments?'))return comments();
  throw Error(`gh api ${route} failed: HTTP 404`);
 };
 return {gh,calls};
};
const at='2099-01-01T00:00:00Z';
const comment=(id,body,{as='OWNER',user={id:5,login:'owner'},time=at}={})=>({id,body,author_association:as,user,created_at:time,updated_at:time});
const decide=(id,rest,options)=>comment(1,`> はい、#9で直す扱いで承認します\n\nasc-finding-decision ${id} ${rest}`,options);

test('#2646: a Medium no question names, decided 対象外 or 保留 with an Issue, is settled by all three readers alike',()=>{
 const id=findingFullId('b'.repeat(64),'M1'),findings=[{id,raisedAt:'2026-12-02T00:00:00Z'}];
 const read=(list,given=findings)=>{const {gh}=github(()=>list);return [[...settledFindings(questionDecisions(gh,'o/r',7,{},new Map(),new Map(given.map(x=>[x.id,x]))).findings).keys()],[...settledQuestionDecisions(gh,'o/r','feature',[],given).findings.keys()]];};
 for(const decision of ['対象外 #9','保留 #9'])assert.deepEqual(read([decide(id,decision)]),[[id],[id]],decision);
 // Two findings decided in one comment, one line each.
 const two=findingFullId('b'.repeat(64),'M2'),both=[...findings,{id:two,raisedAt:'2026-12-02T00:00:00Z'}];
 assert.deepEqual(read([comment(1,`> M2も#9で直す扱いで承認します\n\nasc-finding-decision ${id} 対象外 #9\nasc-finding-decision ${two} 対象外 #9`)],both),[[id,two],[id,two]]);
 // Not settled: no record, 対象内, no Issue, a PR or an unknown number as the Issue, no quote, a passer-by, a comment made
 // before the review, the record inside the quote, an unknown finding, or two records of different content at one time.
 const cases=[['none',[]],['対象内',[decide(id,'対象内')]],['no Issue',[decide(id,'対象外')]],['the PR itself',[decide(id,'対象外 #7')]],['an unknown Issue',[decide(id,'対象外 #8')]],
  ['no quote',[comment(1,`はい\n\nasc-finding-decision ${id} 対象外 #9`)]],['quoted record only',[comment(1,`> asc-finding-decision ${id} 対象外 #9\n\nasc-finding-decision ${id} 対象外 #9`)]],
  ['contributor',[decide(id,'対象外 #9',{as:'CONTRIBUTOR'})]],['before the review',[decide(id,'対象外 #9',{time:'2026-12-01T00:00:00Z'})]],
  ['lazy continuation',[comment(1,`> はい\nasc-finding-decision ${id} 対象外 #9`)]],['unknown finding',[decide(two,'対象外 #9')]],
  ['twice in one comment',[comment(1,`> はい\n\nasc-finding-decision ${id} 対象外 #9\nasc-finding-decision ${id} 保留 #9`)]],
  ['conflict',[decide(id,'対象外 #9'),{...decide(id,'保留 #9'),id:2}]]];
 for(const [why,list] of cases)assert.deepEqual(read(list),[[],[]],why);
 // (r0-Q1, decided B) 対象外 promises the fix in #N, so #N must be open: a closed Issue or one with no state is refused,
 // with the three ways on; an open one is taken. 保留 promises no fix and takes a closed Issue as before.
 for(const rest of ['対象外 #11','対象外 #12'])assert.deepEqual(read([decide(id,rest)]),[[],[]],rest);
 assert.deepEqual(read([decide(id,'保留 #11')]),[[id],[id]],'保留 with a closed Issue');
 {const {gh}=github(()=>[decide(id,'対象外 #11')]);const why=questionDecisions(gh,'o/r',7,{},new Map(),new Map(findings.map(x=>[x.id,x]))).ignored.map(e=>e.why).join('\n');
  assert.match(why,/#11 is closed as unknown: 対象外 needs an open Issue that takes the fix, or one a merged pull request closed as completed\. Reopen #11, name a new open Issue in a new record, or fix the finding in this PR/);}
 // A closed Issue is the proof of the fix only when a merged PR of this repository closed it as completed (13); closed
 // as not planned (14), closed by hand (15) or a closer that cannot be read (16) is refused.
 assert.deepEqual(read([decide(id,'対象外 #13')]),[[id],[id]],'closed by a merged PR');
 // (re-check M1) 17: closed by a merged PR before the review raised the finding (an old Issue): no evidence of the fix.
 for(const n of [14,15,16,17]){assert.deepEqual(read([decide(id,`対象外 #${n}`)]),[[],[]],`#${n}`);
  const {gh}=github(()=>[decide(id,`対象外 #${n}`)]);assert.match(questionDecisions(gh,'o/r',7,{},new Map(),new Map(findings.map(x=>[x.id,x]))).ignored.map(e=>e.why).join('\n'),new RegExp(`#${n} is closed[^\\n]*Reopen #${n}, name a new open Issue`));}
 // A closed Issue read once for 保留 is still refused for 対象外 in the same read (the cache keeps the state, not the verdict).
 assert.deepEqual(read([decide(id,'保留 #11'),{...decide(two,'対象外 #11'),id:2}],both),[[id],[id]]);
 // A newer 対象内 revokes; a newer 対象外 after it settles again.
 const later=t=>({created_at:t,updated_at:t});
 assert.deepEqual(read([decide(id,'対象外 #9'),{...decide(id,'対象内'),id:2,...later('2099-01-02T00:00:00Z')}]),[[],[]]);
 assert.deepEqual(read([decide(id,'対象外 #9'),{...comment(2,`asc-finding-decision ${id} 対象内`),...later('2099-01-02T00:00:00Z')}]),[[],[]],'a revocation needs no quote');
 // (review M1 of the new first review) A newer line of the decider that does not hold also takes the settlement away:
 // 対象内 naming the PR, an unknown Issue or a valid one, a form not read, or a 対象外 without its Issue.
 for(const rest of ['対象内 #7','対象内 #8','対象内 #9','対象内です','対象外','対象外 #7'])assert.deepEqual(read([decide(id,'対象外 #9'),{...decide(id,rest),id:2,...later('2099-01-02T00:00:00Z')}]),[[],[]],rest);
 // A passer-by's newer line takes nothing away.
 assert.deepEqual(read([decide(id,'対象外 #9'),{...decide(id,'対象内',{as:'NONE'}),id:2,...later('2099-01-02T00:00:00Z')}]),[[id],[id]]);
 assert.deepEqual(read([decide(id,'対象内'),{...decide(id,'対象外 #9'),id:2,...later('2099-01-02T00:00:00Z')}]),[[id],[id]]);
 // The reasons are named (merge-check shows them as the lines not taken).
 const {gh}=github(()=>[decide(id,'対象外'),{...decide(id,'対象外 #7'),id:2}]);
 const ignored=questionDecisions(gh,'o/r',7,{},new Map(),new Map(findings.map(x=>[x.id,x]))).ignored.map(e=>e.why).join('\n');
 assert.match(ignored,/names no Issue that takes it/);assert.match(ignored,/#7 is a pull request, not an Issue/);
 // The unresolved answer of a reached question is that question's: a finding decision does not settle it.
 const answer=findingFullId('b'.repeat(64),'r0-Q1'),{gh:gh2}=github(()=>[decide(answer,'対象外 #9')]);
 const r=questionDecisions(gh2,'o/r',7,{},new Map([['r0-Q1',{id:'r0-Q1',source:'a'.repeat(64),raisedAt:'2026-12-01T00:00:00Z'}]]),new Map([[answer,{id:answer,raisedAt:'2026-12-02T00:00:00Z'}]]));
 assert.equal(settledFindings(r.findings).size,0);assert(r.ignored.some(e=>/the decision on that question settles it/.test(e.why)),JSON.stringify(r.ignored)); // A finding both bound to a decided question and decided directly has two decisions: neither settles it.
 const source='a'.repeat(64),q={id:'r0-Q1',source,raisedAt:'2026-12-01T00:00:00Z'};
 const {gh:gh3}=github(()=>[comment(1,`asc-question-decision r0-Q1 対象外\nasc-question-source r0-Q1 ${source}\n\n> 対象外でよい\n\nasc-question-finding ${id} r0-Q1`),{...decide(id,'対象外 #9'),id:2}]);
 const both2=questionDecisions(gh3,'o/r',7,{},new Map([[q.id,q]]),new Map(findings.map(x=>[x.id,x])));
 assert.equal(settledFindings(both2.findings).size,0);assert(both2.ignored.some(e=>/decided both by an asc-finding-decision record and through r0-Q1/.test(e.why)),JSON.stringify(both2.ignored));
 // (review M1) Conflicting finding decisions at one time take the binding away too.
 const {gh:gh4}=github(()=>[comment(1,`asc-question-decision r0-Q1 対象外\nasc-question-source r0-Q1 ${source}\n\n> 対象外でよい\n\nasc-question-finding ${id} r0-Q1`),{...decide(id,'対象外 #9'),id:2},{...decide(id,'保留 #9'),id:3}]);
 assert.equal(settledFindings(questionDecisions(gh4,'o/r',7,{},new Map([[q.id,q]]),new Map(findings.map(x=>[x.id,x]))).findings).size,0);
 // (design review M2) Two bindings to different questions at one time (a conflict that binds neither) next to a finding
 // decision: neither kind settles it.
 const q2={id:'r0-Q2',source,raisedAt:'2026-12-01T00:00:00Z'},decided2=`asc-question-decision r0-Q1 対象外\nasc-question-source r0-Q1 ${source}\nasc-question-decision r0-Q2 対象外\nasc-question-source r0-Q2 ${source}`;
 const {gh:gh5}=github(()=>[comment(1,decided2),comment(2,`> 対象外でよい\n\nasc-question-finding ${id} r0-Q1`),comment(3,`> 対象外でよい\n\nasc-question-finding ${id} r0-Q2`),{...decide(id,'対象外 #9'),id:4}]);
 const m2=questionDecisions(gh5,'o/r',7,{},new Map([[q.id,q],[q2.id,q2]]),new Map(findings.map(x=>[x.id,x])));
 assert.equal(settledFindings(m2.findings).size,0);assert(m2.ignored.some(e=>/decided both by an asc-finding-decision record and through r0-Q1, r0-Q2/.test(e.why)),JSON.stringify(m2.ignored));
});

test('#2646: review-run and the next re-check take the decision; revoking it stops review-run again',async t=>{
 const f=setup(t);git(f.repo,'config','remote.origin.url','https://github.com/o/r.git');
 let comments=[];const {gh}=github(()=>comments);
 const launch=f.deps.runHostSession;f.deps.runHostSession=o=>launch({...o,gh});
 fs.writeFileSync(f.requestFile,'原文');f.review(RESULT);
 const first=await f.run(['--request-file',f.requestFile],{gh});
 assert.equal(first.exitCode,0,first.stdout);assert.match(first.stdout,/未解決: M1。完了ではない/);
 const [entry]=loadReviewStatus([reviewRuns(stateOf(f)).at(-1).outputDir]),id=findingFullId(entry.statusSha256,'M1');
 const chain=verifyEvidenceChain([entry],{allowOpenLast:true});assert.equal(chain.ok,true,chain.reason);assert.equal(chain.questions.length,0);
 assert.equal(chainFindingDecisions(f.repo,chain,{gh}).settled.size,0,'nothing is settled before the record');
 comments=[decide(id,'対象外 #9')];
 assert.deepEqual([...chainFindingDecisions(f.repo,chain,{gh}).settled.keys()],[id]);
 const again=await f.run([],{gh});
 assert(again.stdout.includes(`判断者の決定がある指摘（是正しない。merge-checkがGitHubで照合し直す）: ${id} 対象外 #9`),again.stdout);
 assert.match(again.stdout,/すべて判断者の決定に結び付いている。是正も再確認もしない/);assert.doesNotMatch(again.stdout,/完了ではない/);
 // A later commit is re-checked: the request gives M1 as decided, and the record keeps the decision and its Issue.
 f.commit('lib/calc.mjs','export const add=(a,b)=>a+b+0;\n');f.review(CLEAN);
 const recheck=await f.run([],{gh});assert.equal(recheck.exitCode,0,recheck.stdout);
 const request=f.launches().at(-1).input;
 assert(request.includes(`M1 of ${entry.status.outputDir} (${id}): decided 対象外, taken by Issue #9`),request.slice(request.indexOf('## Earlier findings settled')));
 const [later]=loadReviewStatus([reviewRuns(stateOf(f)).at(-1).outputDir]);
 assert.deepEqual(later.status.review.decidedFindings.map(x=>[x.id,x.question,x.issue,x.decision]),[[id,null,9,'対象外']]);
 // Revoked (the comment deleted, or a newer 対象内): review-run names the finding given as settled as no longer in force.
 const entries=loadReviewStatus([entry.status.outputDir,later.status.outputDir]),last=verifyEvidenceChain(entries,{allowOpenLast:true});assert.equal(last.ok,true,last.reason);
 for(const revoked of [[],[decide(id,'対象外 #9'),{...decide(id,'対象内'),id:2,created_at:'2099-01-02T00:00:00Z',updated_at:'2099-01-02T00:00:00Z'}]]){
  comments=revoked;assert.deepEqual(chainFindingDecisions(f.repo,last,{gh,entries}).revoked,[id]);
  const out=await f.run([],{gh});
  assert(out.stdout.includes(`決定済みとして後のReviewerに渡した指摘 ${id} の決定が、今のGitHubでは有効でない`),out.stdout);
 }
});

// (CodeRabbit, decided A) An authorization over-permission is fixed in the PR whatever its severity (review.md), so 対象外
// does not settle a finding its review marks as one ("overPermission": true in the catalogue, the mark in a re-check line);
// an unmarked finding (and every record before the mark) settles as before. (re-check r0-Q1) 保留 does not settle a marked
// finding either: such a finding is not left by a record.
test('#2646: neither 対象外 nor 保留 settles a finding the review marks as authorization over-permission; unmarked ones settle as before',()=>{
 const id=findingFullId('b'.repeat(64),'M1'),marked=[{id,raisedAt:'2026-12-02T00:00:00Z',overPermission:true}],plain=[{id,raisedAt:'2026-12-02T00:00:00Z'}];
 const read=(list,given)=>{const {gh}=github(()=>list);const r=questionDecisions(gh,'o/r',7,{},new Map(),new Map(given.map(x=>[x.id,x])));return [[...settledFindings(r.findings).keys()],[...settledQuestionDecisions(gh,'o/r','feature',[],given).findings.keys()],r.ignored.map(e=>e.why).join('\n')];};
 const refused=read([decide(id,'対象外 #9')],marked);
 assert.deepEqual(refused.slice(0,2),[[],[]]);assert.match(refused[2],/marked by its review as an authorization over-permission, which is fixed in this PR whatever its severity and not left by a record: 対象外 does not settle it\. Fix it in this PR/);
 assert.deepEqual(read([decide(id,'対象外 #9')],plain).slice(0,2),[[id],[id]],'unmarked');
 const held=read([decide(id,'保留 #9')],marked);
 assert.deepEqual(held.slice(0,2),[[],[]],'保留 does not settle a marked finding');assert.match(held[2],/not left by a record: 保留 does not settle it\. Fix it in this PR/);
 assert.deepEqual(read([decide(id,'保留 #9')],plain).slice(0,2),[[id],[id]],'保留 settles an unmarked finding');
 // (escalation of re-check M3, decided (a)) Every route by which a decision reaches a marked finding is refused, checked
 // once where a finding is settled: an explicit asc-question-finding binding to a question decided 対象外 or 保留, and the
 // automatic binding of an unresolved answer (the finding f-<re-check>-r0-Q1 is that question's own).
 const source='a'.repeat(64);
 for(const decision of ['対象外','保留']){
  const q={id:'r0-Q1',source,raisedAt:'2026-12-01T00:00:00Z'},decided=`asc-question-decision r0-Q1 ${decision}\nasc-question-source r0-Q1 ${source}`;
  for(const [why,list,given] of [['bound',[comment(1,`${decided}\n\n> ${decision}でよい\n\nasc-question-finding ${id} r0-Q1`)],marked],
   ['unresolved answer',[comment(1,decided)],[{id:findingFullId('b'.repeat(64),'r0-Q1'),raisedAt:'2026-12-02T00:00:00Z',overPermission:true}]]]){
   const {gh}=github(()=>list),r=questionDecisions(gh,'o/r',7,{},new Map([[q.id,q]]),new Map(given.map(x=>[x.id,x])));
   assert.equal(settledFindings(r.findings).size,0,`${why} ${decision}`);
   assert(r.ignored.some(e=>new RegExp(`not left by a record: ${decision} \\(through r0-Q1\\) does not settle it\\. Fix it in this PR`).test(e.why)),JSON.stringify(r.ignored));
   // Unmarked, the same records settle as before.
   const {gh:gh2}=github(()=>list),plainGiven=given.map(f=>({id:f.id,raisedAt:f.raisedAt}));
   assert.equal(settledFindings(questionDecisions(gh2,'o/r',7,{},new Map([[q.id,q]]),new Map(plainGiven.map(x=>[x.id,x]))).findings).size,1,`${why} ${decision} unmarked`);
  }
 }
 // The mark is read from the review record: the catalogue of a first review, the open line of a remediation re-check.
 const first={status:{review:{kind:'initial',verdict:{high:0,medium:2}}},result:['## ASC findings','- M1 a guard lets merge through','- M2 a loop',catalogue([{id:'M1',severity:'Medium',overPermission:true},{id:'M2',severity:'Medium'},{id:'L1',severity:'Low',overPermission:true}]),'ASC-REVIEW high=0 medium=2 low=1 question=0'].join('\n')};
 assert.deepEqual([...overPermissionIds(first)],['M1']);
 const list=chainFindingList([{...first,statusSha256:'c'.repeat(64)}]).findings;
 assert.deepEqual(list.map(f=>[f.finding,f.overPermission??false]),[['M1',true],['M2',false]]);
 const recheck={status:{review:{kind:'remediation',verdict:{high:0,medium:2}}},result:['## ASC findings','- M1: resolved',`- M2: a wrapper passes the merge through ${OVER_PERMISSION_MARK}`,'- M3: a loop','ASC-REVIEW high=0 medium=2 low=0 question=0'].join('\n')};
 assert.deepEqual([...overPermissionIds(recheck)],['M2']);
 // A review whose High and Medium cannot be told (here: no verdict counts and no catalogue) has unknown marks (null):
 // its findings count as marked; one with no High and no Medium has none.
 assert.equal(overPermissionIds({status:{review:{kind:'initial'}},result:'no catalogue'}),null);
 assert.deepEqual([...overPermissionIds({status:{review:{kind:'initial',verdict:{high:0,medium:0}}},result:'no catalogue'})],[]);
 // The unresolved answer of a reached question carries its mark on its answer line (written with its alias or its id).
 const qid=`r0-${'d'.repeat(64)}-Q1`,asked=[{id:qid,statusSha256:'d'.repeat(64),alias:'C1'}];
 const answered=text=>({status:{review:{kind:'remediation',verdict:{high:0,medium:1},inScopeQuestions:asked}},result:['## ASC findings',text,'ASC-REVIEW high=0 medium=1 low=0 question=0'].join('\n')});
 assert.deepEqual([...overPermissionIds(answered(`- C1: unresolved (a:1, a guard lets it through) ${OVER_PERMISSION_MARK}`))],[qid]);
 assert.deepEqual([...overPermissionIds(answered(`- ${qid}: unresolved (a:1, a guard lets it through) ${OVER_PERMISSION_MARK}`))],[qid]);
 assert.deepEqual([...overPermissionIds(answered('- C1: unresolved (a:1, a loop)'))],[]);
 // (re-check M2) The mark goes on with a finding given to a later Reviewer as decided (review.decidedFindings): a newer
 // 対象外 is refused there too.
 const given=reviewRecord({previous:[],base:'main',round:0,worktree:{tracked:0,untracked:0},decidedFindings:new Map([[id,{id,question:null,issue:9,decision:'保留',raisedAt:'2026-12-02T00:00:00Z',overPermission:true}]])}).decidedFindings;
 assert.deepEqual(given,[{id,question:null,issue:9,decision:'保留',raisedAt:'2026-12-02T00:00:00Z',overPermission:true}]);
 const carried=chainFindingList([],[{status:{review:{decidedFindings:given}}}]).findings;
 assert.equal(carried[0].overPermission,true);
 assert.deepEqual(read([decide(id,'対象外 #9')],carried).slice(0,2),[[],[]],'a marked finding read from decidedFindings');
 // The request asks the Reviewer for the mark in both forms.
 assert.match(verdictSection('initial'),/"overPermission": true only to a High or Medium that is an authorization over-permission/);
 assert(verdictSection('remediation').includes(`Write ${OVER_PERMISSION_MARK} in the line of each new or unresolved High or Medium (an unresolved answer of a reached question included) that is an authorization over-permission`));
});
