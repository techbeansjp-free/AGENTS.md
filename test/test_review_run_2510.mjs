// #2510: a Medium with the same content as a question the decision owner decided 対象外 (the shape of a PR whose new first
// review kept two such findings open with no way to settle them) is bound to that question by one PR comment line. The
// binding is read by merge-check (test_merge_check.mjs), host-session and review-run with one validator
// (question-decisions.mjs); here the three read the same fixture and settle the same findings.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {loadReviewStatus,openFindingsOf,findingFullId,verifyEvidenceChain} from '../src/review-evidence.mjs';
import {questionDecisions,settledQuestionDecisions,settledFindings} from '../src/question-decisions.mjs';
import {reviewRuns,chainFindingDecisions} from '../src/review-run.mjs';
import {setup,splitSetup,hostReview,git,catalogue,CLEAN,stateOf} from './helpers/review-run-fixtures.mjs';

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
const comment=(id,body,as='OWNER')=>({id,body,author_association:as,user:{id:5,login:'owner'},created_at:at,updated_at:at});

test('#2510: openFindingsOf names the open High and Medium exactly, or nothing',()=>{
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
});

test('#2510: host-session and review-run settle the findings merge-check settles, and the re-check is told so',async t=>{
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
 const second=await f.run(['--unreached-question','r0-Q1'],{gh});
 assert.equal(second.exitCode,0,second.stdout);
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
});

test('#2510: bindings of one finding at the same time to different questions settle nothing',()=>{
 const source='a'.repeat(64),id=`f-${'b'.repeat(64)}-M1`,q=n=>`r0-${source}-Q${n}`;
 const questions=[1,2].map(n=>({id:q(n),source,raisedAt:'2026-12-01T00:00:00Z'})),findings=[{id,raisedAt:'2026-12-01T00:00:00Z'}];
 const decide=[1,2].map(n=>comment(n,`asc-question-decision ${q(n)} 対象外\nasc-question-source ${q(n)} ${source}`));
 const bind=n=>comment(10+n,`> 対象外でよい\n\nasc-question-finding ${id} ${q(n)}`);
 const {gh}=github(()=>[...decide,bind(1),bind(2)]);
 assert.equal(settledQuestionDecisions(gh,'o/r','feature',questions,findings).findings.size,0);
 const {gh:one}=github(()=>[...decide,bind(2)]);
 assert.deepEqual([...settledQuestionDecisions(one,'o/r','feature',questions,findings).findings.values()].map(f=>f.question),[q(2)]);
});

// The new first review that carries the open findings of an earlier (here split) review reads the bindings once and gives
// every part of its own split review the same settled findings (splitPart.decidedFindings), and each part records them.
test('#2510: a new first review carrying a split review gives its bound findings as settled to every part',async t=>{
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
});

test('#2510: a binding whose quote shows no words (an HTML comment, quote marks alone) is not taken',()=>{
 const source='a'.repeat(64),id=`f-${'b'.repeat(64)}-M1`,q=`r0-${source}-Q1`;
 const questions=[{id:q,source,raisedAt:'2026-12-01T00:00:00Z'}],findings=[{id,raisedAt:'2026-12-01T00:00:00Z'}];
 const decide=comment(1,`asc-question-decision ${q} 対象外\nasc-question-source ${q} ${source}`);
 const settledBy=quote=>settledQuestionDecisions(github(()=>[decide,comment(2,`asc-question-finding ${id} ${q}\n\n${quote}`)]).gh,'o/r','feature',questions,findings).findings.size;
 for(const quote of ['> ','> <!-- 対象外でよい -->','>> >','<!--\n> 対象外でよい\n-->','> <!-- 閉じない'])assert.equal(settledBy(quote),0,JSON.stringify(quote));
 for(const quote of ['> 対象外でよい','>> 対象外でよい','> <!-- x --> 対象外でよい'])assert.equal(settledBy(quote),1,JSON.stringify(quote));
});

test('#2510: a check of base merge resolutions and a re-check of later commits name their findings from the catalogue',()=>{
 const list=catalogue([{id:'H1',severity:'High'},{id:'M1',severity:'Medium'}]);
 for(const kind of ['merge-resolution','delta'])assert.deepEqual(openFindingsOf({status:{review:{kind,verdict:{high:1,medium:1,low:0}}},result:`### H1 x\n### M1 y\n${list}`}),['H1','M1'],kind);
});

test('#2510: the next step does not tell to fix findings the decision owner settled',async()=>{
 const {nextStep}=await import('../src/review-run.mjs');
 const status={review:{kind:'initial',round:0,verdict:{high:0,medium:2,low:0,question:0}}};
 assert.match(nextStep(status,[],null,1),/High・Mediumと同じ種類の箇所も確認して直し/,'one is still open');
 assert.doesNotMatch(nextStep(status,[],null,2),/直し/,'both are settled');
});
