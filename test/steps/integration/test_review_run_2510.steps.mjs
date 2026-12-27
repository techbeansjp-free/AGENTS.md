// Moved 1:1 from test/test_review_run_2510.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_review_run_2510.feature.
// #2510: a Medium with the same content as a question the decision owner decided 対象外 (the shape of a PR whose new first
// review kept two such findings open with no way to settle them) is bound to that question by one PR comment line. The
// binding is read by merge-check (test_merge_check.mjs), host-session and review-run with one validator
// (question-decisions.mjs); here the three read the same fixture and settle the same findings.
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {loadReviewStatus,openFindingsOf,openFindingsDetail,findingQuestion,findingFullId,FINDING_FULL_ID,verifyEvidenceChain} from '../../../src/review-evidence.mjs';
import {questionDecisions,settledQuestionDecisions,settledFindings} from '../../../src/question-decisions.mjs';
import {reviewRuns,chainFindingDecisions} from '../../../src/review-run.mjs';
import {setup,splitSetup,hostReview,git,catalogue,CLEAN,stateOf,recorded} from '../../helpers/review-run-fixtures.mjs';

const RESULT=['Checked the path.','','## ASC questions','Q1 whether the input reaches add','','## ASC findings','- M1 add ignores strings (the same content as Q1)',
 catalogue([{id:'M1',severity:'Medium',basis:'requirement',where:'lib/calc.mjs:1',counterexample:"add('1',2) -> 3",expressible:'test',sameKind:[]}]),'ASC-REVIEW high=0 medium=1 low=0 question=1',''].join('\n');
// A GitHub of one open PR of the branch whose comments are `comments` (the gh of host-session and review-run).
const github=comments=>{
 const calls=[];
 const gh=args=>{
  calls.push(args[1]);const route=args[1];
  if(route.startsWith('repos/o/r/pulls?'))return [{number:7,head:{ref:'feature',repo:{full_name:'o/r'}}}];
  if(route==='repos/o/r/issues/7')return {comments:comments().length};
  if(route.startsWith('repos/o/r/issues/7/comments?'))return comments();
  throw Error(`unexpected ${route}`);
 };
 return {gh,calls};
};
const at='2099-01-01T00:00:00Z';
const comment=(id,body,as='OWNER',user={id:5,login:'owner'})=>({id,body,author_association:as,user,created_at:at,updated_at:at});

Then(...nodeTest('#2510: openFindingsOf names the open High and Medium exactly, or nothing',undefined,()=>{
 const status=(kind,high,medium)=>({review:{kind,verdict:{high,medium,low:0}}});
 const list=items=>catalogue(items.map(([id,severity])=>({id,severity})));
 assert.deepEqual(openFindingsOf({status:status('initial',1,1),result:list([['H1','High'],['M1','Medium'],['L1','Low']])}),['H1','M1']);
 assert.equal(openFindingsOf({status:status('initial',0,2),result:list([['M1','Medium']])}),null,'fewer than the verdict');
 assert.equal(openFindingsOf({status:status('initial',0,2),result:list([['M1','Medium'],['M1','Medium']])}),null,'a repeated id');
 assert.equal(openFindingsOf({status:status('initial',0,1),result:list([['H1','Medium']])}),null,'an id of another severity');
 assert.equal(openFindingsOf({status:status('initial',0,1),result:'no catalogue'}),null);
 assert.deepEqual(openFindingsOf({status:status('initial',0,0),result:''}),[]);
 const recheck='## ASC findings\n- M1 old: resolved\n- r0-Q1: resolved (decided: 対象外)\n- M2 (the earlier C2, still holds. Medium)\nASC-REVIEW high=0 medium=1 low=0\n';
 assert.deepEqual(openFindingsOf({status:status('remediation',0,1),result:recheck}),['M2']);
 assert.equal(openFindingsOf({status:status('remediation',0,2),result:recheck}),null);
},{mayskip:false}));

// #2575 (the shape of a second re-check that stopped a PR): resolved lines, the unresolved answer to a reached question,
// a new Low with nested bullets and a list of notes that name findings and a question. The one Medium is the answer.
Then(...nodeTest('#2575: openFindingsOf names the unresolved answer of a reached question among resolved lines, a Low and notes',undefined,()=>{
 const source='c'.repeat(64),asked=[{id:'r0-Q1',statusSha256:source,question:1},{id:'r0-Q2',statusSha256:source,question:2}];
 const status=(medium,inScopeQuestions=asked,high=0)=>({review:{kind:'remediation',round:2,inScopeQuestions,verdict:{high,medium,low:1,question:0}}});
 const result=(answer='- r0-Q1: unresolved (a:1, the Reviewer cannot read the PR body)',extra=[])=>['## ASC questions','None','','## ASC findings','- M1 (Medium, reviewer judgment): a large output stops the run: resolved',
  `- M2 [source ${source}]: resolved`,'- N1 (Medium, same kind as M2): another spelling is accepted: resolved',answer,'- r0-Q2: resolved',...extra,'- L3 (Low, reviewer judgment): a comparison loses precision.','  - **Fix:** compare as bigint.',
  '','Notes on what I checked:','- **N1 / M2:** the check no longer depends on spelling.','- **r0-Q2:** the condition follows the specification.','- **Tests:** not run.','','ASC-REVIEW high=0 medium=1 low=1 question=0',''].join('\n');
 assert.deepEqual(openFindingsOf({status:status(1),result:result()}),['r0-Q1']);
 // Before #2575 the same result named nothing (the Medium has no M id), so no decision could be bound.
 const id=findingFullId('d'.repeat(64),'r0-Q1');assert.match(id,FINDING_FULL_ID);assert.equal(findingQuestion(id),'r0-Q1');assert.equal(findingQuestion(findingFullId('d'.repeat(64),'M1')),null);
 // An answer written with the alias the request showed is the question's.
 const hashed=`r0-${source}-Q1`,aliased=[{id:hashed,statusSha256:source,question:1,alias:'C1'}];
 assert.deepEqual(openFindingsOf({status:status(1,aliased),result:result('- C1: unresolved (a:1, why)')}),[hashed]);
 // Resolved, the Medium is not the question; a new Medium with its id is counted beside it.
 assert.equal(openFindingsOf({status:status(1),result:result('- r0-Q1: resolved')}),null);
 assert.deepEqual(openFindingsOf({status:status(2),result:result(undefined,['- M3: a new path is accepted'])}),['M3','r0-Q1']);
 // A question the re-check was not asked about is no answer, and a note naming a question is none either.
 assert.equal(openFindingsOf({status:status(1,[asked[1]]),result:result()}),null);
 // A new Medium without its id cannot be told: the reason quotes it and gives the ways on.
 const unknown=openFindingsDetail({status:status(2),result:result(undefined,['- N2 (Medium, same kind as M2): a link is accepted.'])});
 assert.equal(unknown.ids,null);
 assert.match(unknown.why,/^the verdict line counts high=0 medium=2, and the open lines name 1 \(r0-Q1, the unresolved answer of a reached question\); the open line "N2 \(Medium, same kind as M2\): a link is accepted\." has no High or Medium id; run that review again/);
 assert.doesNotMatch(unknown.why,/N1 \/ M2|Tests:/,'the notes are not blamed');
 assert.match(openFindingsDetail({status:status(1,asked,1),result:result()}).why,/the open lines name 0 High/);
 // (independent review M1) A note labelled in bold with an id and a colon talks about a finding and is none, and an id the
 // result also gives as resolved is not taken as the open one.
 const notes=(...lines)=>['## ASC findings','- M1: resolved',...lines,'','Notes on what I checked:','- **M1:** the check holds','- **M1 / M2:** both hold','','ASC-REVIEW high=0 medium=1 low=0 question=0',''].join('\n');
 assert.deepEqual(openFindingsOf({status:status(1),result:notes('- r0-Q1: unresolved (a:1, why)')}),['r0-Q1']);
 assert.equal(openFindingsOf({status:status(1),result:notes('- N2 (Medium): x')}),null,'a resolved finding is not named as the open one');
 assert.deepEqual(openFindingsOf({status:status(1,[]),result:notes('- M3: a new path is accepted')}),['M3']);
 assert.match(openFindingsDetail({status:status(1,[]),result:notes('- M1 (Medium): still holds')}).why,/name M1, which this result also gives as resolved/);
 // (independent re-check M2) A split review numbers its findings itself: the same id of another source is another finding.
 const [A,B]=['e'.repeat(64),'f'.repeat(64)],split=(...lines)=>['## ASC findings',...lines,'ASC-REVIEW high=0 medium=1 low=0 question=0',''].join('\n');
 assert.deepEqual(openFindingsOf({status:status(1,[]),result:split(`- M1 [source ${A}]: resolved`,`- M1 [source ${B}]: unresolved (x.mjs:1, why)`)}),['M1']);
 for(const lines of [[`- M1 [source ${A}]: resolved`,`- M1 [source ${A}]: unresolved (x.mjs:1, why)`],['- M1: resolved','- M1: unresolved (x.mjs:1, why)']]){
  const r=openFindingsDetail({status:status(1,[]),result:split(...lines)});assert.equal(r.ids,null);assert.match(r.why,/also gives as resolved .*\[source <status SHA-256>\]/);
 }
 // (owner-approved design for re-check M3) Two lines of one id are two findings only when both carry a source mark and
 // the marks differ; a line without a mark (or with two different marks) matches on the id alone and fails closed. The
 // mark is read wherever it sits in the line.
 const note=openFindingsDetail({status:status(1,[]),result:split(`- M2 [source ${source}]: resolved`,'- M2 (Medium): the earlier fix still holds','- N2 (Medium): a link is accepted')});
 assert.equal(note.ids,null,'an unmarked note of a marked resolved id is not the open finding');assert.match(note.why,/name M2, which this result also gives as resolved/);
 assert.equal(openFindingsOf({status:status(1,[]),result:split('- M1: resolved',`- M1 [source ${A}]: unresolved (x.mjs:1, why)`)}),null,'an unmarked resolved line matches any source');
 assert.deepEqual(openFindingsOf({status:status(1,[]),result:split(`- M1 (Medium) [source ${A}]: resolved`,`- M1 (Medium) [source ${B}]: unresolved (x.mjs:1, why)`)}),['M1'],'a mark after the title is read');
 assert.equal(openFindingsOf({status:status(1,[]),result:split(`- M2 (Medium) [source ${source}]: resolved`,'- M2 (Medium): the earlier fix still holds')}),null);
 assert.equal(openFindingsOf({status:status(1,[]),result:split(`- M1 [source ${A}]: resolved`,`- M1 [source ${B}]: unresolved (same as [source ${A}])`)}),null,'two different marks are none');
 assert.deepEqual(openFindingsOf({status:status(1,[]),result:split(`- M1 source ${A}: resolved`,`- M1 source ${B}: unresolved (x.mjs:1, why)`)}),['M1'],'the bare mark after the id');
 // (new first review M1) An open line naming High or Medium without an id fails closed even when the ids match the verdict
 // count: a decision on the named one would settle the gate while the unnamed one stays open.
 const miscount=openFindingsDetail({status:status(1),result:result(undefined,['- N2 (Medium): a link is accepted'])});
 assert.equal(miscount.ids,null);assert.match(miscount.why,/name 1 \(r0-Q1, the unresolved answer of a reached question\); the open line "N2 \(Medium\): a link is accepted" has no High or Medium id/);
 assert.equal(openFindingsOf({status:status(1,[]),result:split('- M3: x','- N2 (Medium): y')}),null);
 assert.equal(openFindingsOf({status:status(1,[],1),result:split('- M3 (Medium): x','- N2 (High): y').replace('high=0','high=1')}),null);
 // (independent review L1) An answer written with an alias or a source mark is not quoted as a line without an id.
 const aliasWhy=openFindingsDetail({status:status(2,aliased),result:result('- C1: unresolved (a:1, the Medium path)')}).why;
 assert.doesNotMatch(aliasWhy,/C1: unresolved/);
 const markedWhy=openFindingsDetail({status:status(2),result:result(`- r0-Q1 [source ${source}]: unresolved (a:1, the Medium path)`)}).why;
 assert.match(markedWhy,/name 1 \(r0-Q1, the unresolved answer/);assert.doesNotMatch(markedWhy,/the open line "r0-Q1/);
},{mayskip:false}));

Then(...nodeTest('#2575: the readers settle the unresolved answer of a question by the decision on that question, made after the re-check',undefined,()=>{
 const source='a'.repeat(64),q='r0-Q1',id=findingFullId('b'.repeat(64),q);
 const questions=[{id:q,source,raisedAt:'2026-12-01T00:00:00Z'}],findings=[{id,raisedAt:'2026-12-02T00:00:00Z'}];
 const decide=(decision,extra='')=>comment(1,`asc-question-decision ${q} ${decision}\nasc-question-source ${q} ${source}${extra}`);
 const read=list=>{const {gh}=github(()=>list);return [[...settledFindings(questionDecisions(gh,'o/r',7,{},new Map(questions.map(x=>[x.id,x])),new Map(findings.map(x=>[x.id,x]))).findings).keys()],[...settledQuestionDecisions(gh,'o/r','feature',questions,findings).findings.keys()]];};
 for(const decision of ['対象外','保留'])assert.deepEqual(read([decide(decision)]),[[id],[id]],decision);
 assert.deepEqual(read([decide('対象内')]),[[],[]]);
 // A decision made before the re-check that left the answer unresolved does not settle it.
 const early={...decide('対象外'),created_at:'2026-12-01T12:00:00Z',updated_at:'2026-12-01T12:00:00Z'};assert.deepEqual(read([early]),[[],[]]);
 // A binding line does not move the answer to another question: only its own question's decision settles it.
 const other={id:'r0-Q2',source,raisedAt:'2026-12-01T00:00:00Z'};questions.push(other);
 const {gh}=github(()=>[comment(2,`asc-question-decision r0-Q2 対象外\nasc-question-source r0-Q2 ${source}\n\n> 対象外でよい\n\nasc-question-finding ${id} r0-Q2`)]);
 const r=questionDecisions(gh,'o/r',7,{},new Map(questions.map(x=>[x.id,x])),new Map(findings.map(x=>[x.id,x])));
 assert.equal(settledFindings(r.findings).size,0);assert(r.ignored.some(e=>/is the unresolved answer of r0-Q1/.test(e.why)),JSON.stringify(r.ignored));
},{mayskip:false}));

Then(...nodeTest('#2510: host-session and review-run settle the findings merge-check settles, and the re-check is told so',undefined,async t=>{
 const f=setup(t);git(f.repo,'config','remote.origin.url','https://github.com/o/r.git');
 let comments=[];const {gh}=github(()=>comments);
 const launch=f.deps.runHostSession;f.deps.runHostSession=o=>launch({...o,gh});
 fs.writeFileSync(f.requestFile,'原文');f.review(RESULT);
 const first=await f.run(['--request-file',f.requestFile],{gh});
 assert.equal(first.exitCode,0,first.stdout);assert.match(first.stdout,/未解決: M1。完了ではない/);
 const [entry]=loadReviewStatus([reviewRuns(stateOf(f)).at(-1).outputDir]),id=findingFullId(entry.statusSha256,'M1');
 // The full id a binding names is shown while the finding is open (review.md「質問の処置」の4).
 assert(first.stdout.includes(`結び付けるときの指摘のid（review.md「質問の処置」の4）: ${id}`),first.stdout);
 const source=`asc-question-source r0-Q1 ${entry.statusSha256}`;
 comments=[comment(1,`asc-question-decision r0-Q1 対象外\n${source}`),comment(2,`> 対象外でよい\n\nasc-question-finding ${id} r0-Q1`)];
 // The same fixture through the readers: merge-check's (questionDecisions), and host-session's and review-run's
 // (settledQuestionDecisions, chainFindingDecisions).
 const chain=verifyEvidenceChain([entry],{allowOpenLast:true});assert.equal(chain.ok,true,chain.reason);
 const questions=chain.questions.map(q=>({id:q.id,source:q.source,raisedAt:q.raisedAt})),findings=[{id,raisedAt:entry.status.finishedAt??entry.status.completedAt}];
 const byMergeCheck=[...settledFindings(questionDecisions(gh,'o/r',7,{},new Map(questions.map(q=>[q.id,q])),new Map(findings.map(x=>[x.id,x]))).findings).keys()];
 const byHostSession=[...settledQuestionDecisions(gh,'o/r','feature',questions,findings).findings.keys()];
 const byReviewRun=[...chainFindingDecisions(f.repo,chain,{gh}).settled.keys()];
 assert.deepEqual(byMergeCheck,[id]);assert.deepEqual(byHostSession,byMergeCheck);assert.deepEqual(byReviewRun,byMergeCheck);
 // review-run, run again at the same HEAD, says the open finding is settled and names merge-check, not a fix.
 const again=await f.run([],{gh});
 assert.match(again.stdout,new RegExp(`判断者が決めた質問に結び付いた指摘（是正しない。merge-checkがGitHubで照合し直す）: ${id} → r0-Q1 対象外`));
 assert.match(again.stdout,/すべて判断者の決定に結び付いている。是正も再確認もしない/);assert.doesNotMatch(again.stdout,/完了ではない/);
 // A later commit (an external review's fix) is re-checked; the request gives M1 as settled, and the status records it.
 f.commit('lib/calc.mjs','export const add=(a,b)=>a+b+0;\n');f.review(CLEAN);
 const recheck=await f.run(['--unreached-question','r0-Q1'],{gh});
 assert.equal(recheck.exitCode,0,recheck.stdout);
 const request=f.launches().at(-1).input;
 assert.match(request,/## Earlier findings settled by the decision owner \(data\)/);
 assert(request.includes(`M1 of ${entry.status.outputDir} (${id}): bound to r0-Q1, decided 対象外`),request.slice(request.indexOf('## Earlier findings settled')));
 const [later]=loadReviewStatus([reviewRuns(stateOf(f)).at(-1).outputDir]);
 assert.deepEqual(later.status.review.decidedFindings.map(x=>[x.id,x.question,x.decision]),[[id,'r0-Q1','対象外']]);
 // Without the binding (or with the question decided 対象内) nothing is settled and the finding is fixed as before.
 for(const decided of [[comment(1,`asc-question-decision r0-Q1 対象外\n${source}`)],[comment(1,`asc-question-decision r0-Q1 対象内\n${source}`),comment(2,`> 対象外でよい\n\nasc-question-finding ${id} r0-Q1`)]]){
  comments=decided;assert.equal(chainFindingDecisions(f.repo,chain,{gh}).settled.size,0);
 }
 // (CodeRabbit on 01513982e) A record that leaves a finding out as settled has its own schema, which an older ASC refuses.
 assert.equal(later.status.review.schema,'asc-review-evidence/v2');
 // The next re-check is given M1 again (from the previous review's decidedFindings), read again on GitHub.
 comments=[comment(1,`asc-question-decision r0-Q1 対象外\n${source}`),comment(2,`> 対象外でよい\n\nasc-question-finding ${id} r0-Q1`)];
 f.commit('lib/calc.mjs','export const add=(a,b)=>a+b+0+0;\n');f.review(CLEAN);
 const beforeSecond=f.launches().length;
 const second=await f.run(['--unreached-question','r0-Q1'],{gh});
 assert.equal(second.exitCode,0,second.stdout);
 // (CodeRabbit on 2793ae7ac) The second run launches its own re-check: the input checked is not the previous one's.
 assert.equal(f.launches().length,beforeSecond+1,'the second run launches one re-check');
 assert(f.launches().at(-1).input.includes(`(${id}): bound to r0-Q1, decided 対象外`),'the settled finding goes on to the next re-check');
 // The binding revoked: a clean re-check that left M1 out did not resolve the first review, so a new first review of the
 // whole PR carries M1 again.
 comments=[comment(1,`asc-question-decision r0-Q1 対象外\n${source}`)];
 const before=f.launches().length;
 await hostReview(f,f.repo,path.join(stateOf(f),'009','review'),'repo 新しい初回',[],{gh});
 const fresh=f.launches().slice(before).map(l=>l.input).join('\n');
 assert.match(fresh,/## ASC open findings of an earlier review of this work/);
 assert(fresh.includes(entry.status.outputDir),'the first review that raised M1 is carried');
 assert.doesNotMatch(fresh,/## Earlier findings settled by the decision owner/);
},{mayskip:false}));

Then(...nodeTest('#2510: bindings of one finding at the same time to different questions settle nothing',undefined,()=>{
 const source='a'.repeat(64),id=`f-${'b'.repeat(64)}-M1`,q=n=>`r0-${source}-Q${n}`;
 const questions=[1,2].map(n=>({id:q(n),source,raisedAt:'2026-12-01T00:00:00Z'})),findings=[{id,raisedAt:'2026-12-01T00:00:00Z'}];
 const decide=[1,2].map(n=>comment(n,`asc-question-decision ${q(n)} 対象外\nasc-question-source ${q(n)} ${source}`));
 const bind=n=>comment(10+n,`> 対象外でよい\n\nasc-question-finding ${id} ${q(n)}`);
 const {gh}=github(()=>[...decide,bind(1),bind(2)]);
 assert.equal(settledQuestionDecisions(gh,'o/r','feature',questions,findings).findings.size,0);
 const {gh:one}=github(()=>[...decide,bind(2)]);
 assert.deepEqual([...settledQuestionDecisions(one,'o/r','feature',questions,findings).findings.values()].map(f=>f.question),[q(2)]);
},{mayskip:false}));

// The new first review that carries the open findings of an earlier (here split) review reads the bindings once and gives
// every part of its own split review the same settled findings (splitPart.decidedFindings), and each part records them.
Then(...nodeTest('#2510: a new first review carrying a split review gives its bound findings as settled to every part',undefined,async t=>{
 const f=splitSetup(t);git(f.repo,'config','remote.origin.url','https://github.com/o/r.git');
 let comments=[];const {gh}=github(()=>comments);
 const launch=f.deps.runHostSession;f.deps.runHostSession=o=>launch({...o,gh});
 fs.writeFileSync(f.requestFile,'原文');f.review(RESULT);
 const first=await f.run(['--request-file',f.requestFile],{gh});assert.equal(first.exitCode,0,first.stdout);
 const parts=loadReviewStatus([reviewRuns(stateOf(f)).at(-1).outputDir]);assert(parts.length>1,`${parts.length} part(s)`);
 const ids=parts.map(p=>findingFullId(p.statusSha256,'M1'));
 comments=parts.flatMap((p,i)=>{const q=`r0-${p.statusSha256}-Q1`;return [comment(1+i*2,`asc-question-decision ${q} 対象外\nasc-question-source ${q} ${p.statusSha256}`),comment(2+i*2,`asc-question-finding ${ids[i]} ${q}\n\n> 同じ中身なので対象外でよい`)];});
 const before=f.launches().length;
 await hostReview(f,f.repo,path.join(stateOf(f),'002','review'),'repo 新しい初回',[],{gh});
 const requests=f.launches().slice(before).map(l=>l.input);assert(requests.length>1,`${requests.length} launch(es)`);
 for(const request of requests){
  assert.match(request,/## ASC open findings of an earlier review of this work/);
  assert.match(request,/## Earlier findings settled by the decision owner \(data\)/);
  for(const id of ids)assert(request.includes(`(${id}): bound to r0-`),id);
 }
 const later=loadReviewStatus([path.join(stateOf(f),'002','review')]);
 for(const part of later)assert.deepEqual(part.status.review.decidedFindings.map(x=>x.id).sort(),[...ids].sort());
},{mayskip:false}));

Then(...nodeTest('#2510: a binding whose quote shows no words (an HTML comment, quote marks alone) is not taken',undefined,()=>{
 const source='a'.repeat(64),id=`f-${'b'.repeat(64)}-M1`,q=`r0-${source}-Q1`;
 const questions=[{id:q,source,raisedAt:'2026-12-01T00:00:00Z'}],findings=[{id,raisedAt:'2026-12-01T00:00:00Z'}];
 const decide=comment(1,`asc-question-decision ${q} 対象外\nasc-question-source ${q} ${source}`);
 const settledBy=quote=>settledQuestionDecisions(github(()=>[decide,comment(2,`asc-question-finding ${id} ${q}\n\n${quote}`)]).gh,'o/r','feature',questions,findings).findings.size;
 for(const quote of ['> ','> <!-- 対象外でよい -->','>> >','<!--\n> 対象外でよい\n-->','> <!-- 閉じない'])assert.equal(settledBy(quote),0,JSON.stringify(quote));
 for(const quote of ['> 対象外でよい','>> 対象外でよい','> <!-- x --> 対象外でよい'])assert.equal(settledBy(quote),1,JSON.stringify(quote));
},{mayskip:false}));

Then(...nodeTest('#2510: a check of base merge resolutions and a re-check of later commits name their findings from the catalogue',undefined,()=>{
 const list=catalogue([{id:'H1',severity:'High'},{id:'M1',severity:'Medium'}]);
 for(const kind of ['merge-resolution','delta'])assert.deepEqual(openFindingsOf({status:{review:{kind,verdict:{high:1,medium:1,low:0}}},result:`### H1 x\n### M1 y\n${list}`}),['H1','M1'],kind);
},{mayskip:false}));

Then(...nodeTest('#2510: the next step does not tell to fix findings the decision owner settled',undefined,async()=>{
 const {nextStep}=await import('../../../src/review-run.mjs');
 const status={review:{kind:'initial',round:0,verdict:{high:0,medium:2,low:0,question:0}}};
 assert.match(nextStep(status,[],null,1),/High・Mediumと同じ種類の箇所も確認して直し/,'one is still open');
 assert.doesNotMatch(nextStep(status,[],null,2),/直し/,'both are settled');
},{mayskip:false}));

// (CodeRabbit on 2793ae7ac) The first review X leaves M1 open; it is bound, so the new first review A, which carries X, is
// given it as settled and is clean. The binding is revoked and a later commit's re-check B of A is clean too: B itself was
// given nothing, but its chain holds A's settled finding, so B does not resolve X (the next new first review carries M1
// again), and review-run, run again at B's HEAD, names the revoked finding and the new first review instead of the report.
Then(...nodeTest('#2510: a clean re-check after a revoked binding resolves nothing, and review-run names the new first review',undefined,async t=>{
 const f=setup(t);git(f.repo,'config','remote.origin.url','https://github.com/o/r.git');
 let comments=[];const {gh}=github(()=>comments);
 const launch=f.deps.runHostSession;f.deps.runHostSession=o=>launch({...o,gh});
 fs.writeFileSync(f.requestFile,'原文');f.review(RESULT);
 assert.equal((await f.run(['--request-file',f.requestFile],{gh})).exitCode,0);
 const [entry]=loadReviewStatus([reviewRuns(stateOf(f)).at(-1).outputDir]),id=findingFullId(entry.statusSha256,'M1');
 // The new first review carries X's question under its carried id (r0-<X's status hash>-Q1).
 const q=`r0-${entry.statusSha256}-Q1`,decided=comment(1,`asc-question-decision ${q} 対象外\nasc-question-source ${q} ${entry.statusSha256}`);
 comments=[decided,comment(2,`> 対象外でよい\n\nasc-question-finding ${id} ${q}`)];
 f.review(CLEAN);
 await hostReview(f,f.repo,path.join(stateOf(f),'002','review'),'repo 新しい初回',[],{gh});
 const [a]=loadReviewStatus([path.join(stateOf(f),'002','review')]);
 assert.deepEqual(a.status.review.decidedFindings.map(x=>x.id),[id],'A is given M1 as settled');
 comments=[decided];
 f.commit('lib/calc.mjs','export const add=(a,b)=>a+b+0;\n');f.review(CLEAN);
 const b=await f.run([],{gh});assert.equal(b.exitCode,0,b.stdout);
 const [recheck]=loadReviewStatus([reviewRuns(stateOf(f)).at(-1).outputDir]);
 assert.equal(recheck.status.review.kind,'remediation');assert.equal(recheck.status.review.decidedFindings,undefined,'B was given nothing');
 // B's completion and its replay at the same HEAD name the revoked finding and one new first review into the record's next
 // number (not B's own), and not the report or the submission rules.
 const again=await f.run([],{gh});
 for(const [out,next] of [[b,'004'],[again,'004']]){
  assert(out.stdout.includes(`決定済みとして後のReviewerに渡した指摘 ${id} の決定が、今のGitHubでは有効でない`),out.stdout);
  const last=out.stdout.trim().split('\n').at(-1);
  assert.match(last,/完了ではない。次の1つ: その指摘を直してcommitし、PR全体の新しい初回レビューで確かめる.*host-session claude .*--diff-base main/);
  assert(last.includes(path.join(stateOf(f),next,'review')),last);
  assert.doesNotMatch(out.stdout,/指摘なし。これ以上の検証・再実行は不要/);
 }
 const before=f.launches().length;
 await hostReview(f,f.repo,path.join(stateOf(f),'004','review'),'repo 新しい初回',[],{gh});
 const fresh=f.launches().slice(before).map(l=>l.input).join('\n');
 assert.match(fresh,/## ASC open findings of an earlier review of this work/);
 assert(fresh.includes(entry.status.outputDir),'the first review that raised M1 is still carried');
},{mayskip:false}));

// (CodeRabbit on 9feb4b5e6) The new first review that a completed re-check names (a revoked decision) is requested from
// that re-check's own request: the user's words it took in from the conversation are not left out.
Then(...nodeTest('#2510: the new first review named after a revoked decision keeps the words the completed re-check took in',undefined,async t=>{
 const later='取消しの後に言った追記。負の数も扱う。';
 const f=setup(t);git(f.repo,'config','remote.origin.url','https://github.com/o/r.git');
 let comments=[];const {gh}=github(()=>comments);
 const launch=f.deps.runHostSession;f.deps.runHostSession=o=>launch({...o,gh});
 const s=recorded(t),deps={gh,session:s.session,origin:()=>s.origin};
 f.review(RESULT);assert.equal((await f.run([],deps)).exitCode,0);
 const [entry]=loadReviewStatus([reviewRuns(stateOf(f)).at(-1).outputDir]),id=findingFullId(entry.statusSha256,'M1');
 const decided=comment(1,`asc-question-decision r0-Q1 対象外\nasc-question-source r0-Q1 ${entry.statusSha256}`);
 comments=[decided,comment(2,`> 対象外でよい\n\nasc-question-finding ${id} r0-Q1`)];
 f.commit('lib/calc.mjs','export const add=(a,b)=>a+b+0;\n');f.review(CLEAN);
 const given=await f.run(['--unreached-question','r0-Q1'],deps);assert.equal(given.exitCode,0,given.stdout);
 comments=[decided];
 f.commit('lib/calc.mjs','export const add=(a,b)=>a+b+0+0;\n');f.review(CLEAN);
 const more=recorded(t,{extra:[{type:'user',uuid:'u4',timestamp:new Date(9000).toISOString(),origin:{kind:'human'},message:{content:later}}]});
 const last=await f.run(['--unreached-question','r0-Q1'],{gh,session:more.session,origin:()=>more.origin});
 assert.match(last.stdout,/初回のレビューの後の利用者の発話1件を、追記として再確認の依頼に入れた/,last.stdout);
 assert(last.stdout.includes(`決定済みとして後のReviewerに渡した指摘 ${id} の決定が、今のGitHubでは有効でない`),last.stdout);
 const file=/--prompt-file (\S+restart-\d+\.md)/.exec(last.stdout)?.[1]?.replace(/^'|'$/g,'');
 assert(file&&fs.existsSync(file),last.stdout.split('\n').at(-1));
 assert(fs.readFileSync(file,'utf8').includes(later),'the restart request holds the words the completed re-check took in');
},{mayskip:false}));

Then(...nodeTest('#2510: a binding by another user than the decider, or a quote of invisible characters only, is not taken',undefined,()=>{
 const source='a'.repeat(64),id=`f-${'b'.repeat(64)}-M1`,q=`r0-${source}-Q1`;
 const questions=[{id:q,source,raisedAt:'2026-12-01T00:00:00Z'}],findings=[{id,raisedAt:'2026-12-01T00:00:00Z'}];
 const decide=comment(1,`asc-question-decision ${q} 対象外\nasc-question-source ${q} ${source}`);
 const settledBy=(quote,user)=>settledQuestionDecisions(github(()=>[decide,comment(2,`asc-question-finding ${id} ${q}\n\n${quote}`,'OWNER',user)]).gh,'o/r','feature',questions,findings).findings.size;
 for(const quote of ['> \u200b','> \u2060\ufeff','> \u200c\u200d','> \u3164','> \u115f\u1160','> \uffa0','> \u200basc-question-finding x y'])assert.equal(settledBy(quote),0,JSON.stringify(quote));
 assert.equal(settledBy('> \u200b対象外でよい'),1);
 // (CodeRabbit on 9feb4b5e6) A quote of HTML markup only shows no words; tag-like text shown as code, or escaped, is words.
 for(const quote of ['> <br>','> <br/>','> <BR />','> <span></span>','> <span class="x"></span>','> <!x>','> &nbsp;','> <br>&nbsp;<wbr>','> <span title=">x"></span>','> <span\n> title="x"></span>','> \\`<br>\\`','> [x]: https://example.com','> [](https://example.com)','> ![対象外でよい](https://example.com/a.png)'])assert.equal(settledBy(quote),0,JSON.stringify(quote));
 for(const quote of ['> `<br>`','> ``<br>``','> `<br>` で区切ってよい','> <b>対象外でよい</b>','> \\<br>','> &#x5BFE;','> <https://example.com/x>','> [対象外でよい](https://example.com)','> 対象外\n> でよい'])assert.equal(settledBy(quote),1,JSON.stringify(quote));
 assert.equal(settledBy('> 対象外でよい',{id:6,login:'member'}),0,'another user');
 const read=questionDecisions(github(()=>[decide,comment(2,`asc-question-finding ${id} ${q}\n\n> 対象外でよい`,'MEMBER',{id:6,login:'member'})]).gh,'o/r',7,{},new Map(questions.map(x=>[x.id,x])),new Map(findings.map(x=>[x.id,x])));
 assert.equal(read.findings.get(id).decision,null);assert(read.ignored.some(e=>/is bound by member, not by owner/.test(e.why)),JSON.stringify(read.ignored));

 // (CodeRabbit on 9feb4b5e6) A later binding by another user does not take the place of the decider's binding: the decider
 // is matched before the newest is chosen. (The comment times come from updated_at.)
 const later=(n,body,as,user)=>({...comment(n,body,as,user),created_at:'2099-01-02T00:00:00Z',updated_at:'2099-01-02T00:00:00Z'});
 const both=questionDecisions(github(()=>[decide,comment(2,`asc-question-finding ${id} ${q}\n\n> 対象外でよい`),later(3,`asc-question-finding ${id} ${q}\n\n> 対象外でよい`,'MEMBER',{id:6,login:'member'})]).gh,'o/r',7,{},new Map(questions.map(x=>[x.id,x])),new Map(findings.map(x=>[x.id,x])));
 assert.equal(both.findings.get(id).decision,'対象外',JSON.stringify([...both.findings]));assert.equal(both.findings.get(id).by,'owner');
 assert(both.ignored.some(e=>e.where==='comment 3'&&/is bound by member, not by owner/.test(e.why)),JSON.stringify(both.ignored));
 // The decider's own newer binding still replaces the older one.
 const moved=questionDecisions(github(()=>[decide,comment(2,`asc-question-finding ${id} ${q}\n\n> 対象外でよい`),later(3,`asc-question-finding ${id} ${q}\n\n> やはり対象外`)]).gh,'o/r',7,{},new Map(questions.map(x=>[x.id,x])),new Map(findings.map(x=>[x.id,x])));
 assert.equal(moved.findings.get(id).where,'comment 3');
 // The decider's newer binding to an undecided question replaces their binding to the decided one: nothing is settled,
 // at a later time or at the same time (a conflict).
 const q2=`r0-${source}-Q2`,two=new Map([...questions,{id:q2,source,raisedAt:'2026-12-01T00:00:00Z'}].map(x=>[x.id,x]));
 const away=questionDecisions(github(()=>[decide,comment(2,`asc-question-finding ${id} ${q}\n\n> 対象外でよい`),later(3,`asc-question-finding ${id} ${q2}\n\n> Q2に結び付ける`)]).gh,'o/r',7,{},two,new Map(findings.map(x=>[x.id,x])));
 assert.equal(away.findings.get(id).question,q2);assert.equal(away.findings.get(id).decision,null);
 const tie=questionDecisions(github(()=>[decide,comment(2,`asc-question-finding ${id} ${q}\n\n> 対象外でよい`),comment(3,`asc-question-finding ${id} ${q2}\n\n> Q2に結び付ける`)]).gh,'o/r',7,{},two,new Map(findings.map(x=>[x.id,x])));
 assert.equal(tie.findings.has(id),false);
},{mayskip:false}));
