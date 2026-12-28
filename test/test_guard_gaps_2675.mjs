// #2675: four gaps of the guards, each refused now.
// 3. The over-permission mark of a finding is read fail closed: a mark that is not a boolean ("true" as a string) is not
//    read as "no mark", and a mark given in an earlier review of the chain stays on the same finding when a re-check
//    leaves it unresolved without writing the mark again. Neither 対象外 nor 保留 settles such a finding.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findingFullId,overPermissionIds} from '../src/review-evidence.mjs';
import {questionDecisions,settledFindings,chainFindingList} from '../src/question-decisions.mjs';
import {catalogue} from './helpers/review-run-fixtures.mjs';

const INITIAL='a'.repeat(64),RECHECK='b'.repeat(64);
const firstReview=mark=>({statusSha256:INITIAL,status:{finishedAt:'2026-12-01T00:00:00Z',review:{kind:'initial',round:0,verdict:{high:0,medium:2}}},
 result:['## ASC findings','- M1 a guard lets merge through','- M2 a loop',catalogue([{id:'M1',severity:'Medium',...mark},{id:'M2',severity:'Medium'}]),'ASC-REVIEW high=0 medium=2 low=0 question=0'].join('\n')});
// The re-check leaves M1 open without the mark (the Reviewer did not write it again) and resolves M2.
const recheck=(line='- M1 a guard lets merge through: unresolved (a:1, still passes)')=>({statusSha256:RECHECK,status:{finishedAt:'2026-12-02T00:00:00Z',review:{kind:'remediation',round:1,verdict:{high:0,medium:1}}},
 result:['## ASC findings',line,'- M2 a loop: resolved','ASC-REVIEW high=0 medium=1 low=0 question=0'].join('\n')});
// One open PR (7) of the branch with the decision owner's comments (the shape test_finding_decision_2646.mjs reads).
const github=comments=>args=>{
 const route=args[1];
 if(route.startsWith('repos/o/r/pulls?'))return [{number:7,head:{ref:'feature',repo:{full_name:'o/r'}}}];
 if(route==='repos/o/r/issues/7')return {number:7,comments:comments.length,pull_request:{url:'x'}};
 if(route==='repos/o/r/issues/9')return {number:9,state:'open'};
 if(route.startsWith('repos/o/r/issues/7/comments?'))return comments;
 throw Error(`gh api ${route} failed: HTTP 404`);
};
const at='2099-01-01T00:00:00Z';
const decide=(id,decision)=>({id:1,body:`> はい、#9で直す扱いで承認します\n\nasc-finding-decision ${id} ${decision}`,author_association:'OWNER',user:{id:5,login:'owner'},created_at:at,updated_at:at});
const settled=(findings,decision)=>{
 const r=questionDecisions(github([decide(findings[0].id,decision)]),'o/r',7,{},new Map(),new Map(findings.map(f=>[f.id,f])));
 return [...settledFindings(r.findings).keys()];
};

test('#2675-3: a mark that is not a boolean is not read as no mark; false and no mark stay unmarked',()=>{
 for(const value of ['true','false',1,null,{},[]])assert.deepEqual([...overPermissionIds(firstReview({overPermission:value}))],['M1'],JSON.stringify(value));
 assert.deepEqual([...overPermissionIds(firstReview({overPermission:true}))],['M1']);
 assert.deepEqual([...overPermissionIds(firstReview({overPermission:false}))],[]);
 assert.deepEqual([...overPermissionIds(firstReview({}))],[]);
 // The string mark makes the finding unsettleable by 対象外 and 保留.
 const list=chainFindingList([firstReview({overPermission:'true'})]).findings;
 assert.equal(list.find(f=>f.finding==='M1').overPermission,true);
 for(const decision of ['対象外 #9','保留 #9'])assert.deepEqual(settled(list,decision),[],decision);
});

test('#2675-3: a mark of the first review stays on the finding a re-check leaves open without the mark',()=>{
 const chain=[firstReview({overPermission:true}),recheck()];
 // merge-check and review-run: the last review's items with the whole chain as records.
 const list=chainFindingList([chain[1]],chain).findings,open=list.find(f=>f.id===findingFullId(RECHECK,'M1'));
 assert(open,JSON.stringify(list));
 assert.equal(open.overPermission,true);
 for(const decision of ['対象外 #9','保留 #9'])assert.deepEqual(settled([open],decision),[],decision);
 // A finding the first review did not mark settles as before, and a string mark is carried too.
 const plain=chainFindingList([recheck()],[firstReview({}),recheck()]).findings.find(f=>f.finding==='M1');
 assert.equal(plain.overPermission,undefined);
 assert.deepEqual(settled([plain],'対象外 #9'),[plain.id]);
 assert.equal(chainFindingList([recheck()],[firstReview({overPermission:'true'}),recheck()]).findings.find(f=>f.finding==='M1').overPermission,true);
 // A finding given to a later Reviewer as decided (review.decidedFindings) of that re-check, recorded without the mark,
 // is marked from the chain as well.
 const later={statusSha256:'c'.repeat(64),status:{review:{kind:'remediation',round:2,verdict:{high:0,medium:0},decidedFindings:[{id:findingFullId(RECHECK,'M1'),question:null,issue:9,decision:'対象外',raisedAt:'2026-12-02T00:00:00Z'}]}},result:'## ASC findings\nASC-REVIEW high=0 medium=0 low=0 question=0'};
 const given=chainFindingList([],[...chain,later]).findings.find(f=>f.id===findingFullId(RECHECK,'M1'));
 assert.equal(given?.given,true);
 assert.equal(given.overPermission,true);
});

test('#2675-3: the carry stops at the review it re-checks; a re-check whose chain is not read is marked (fail closed)',()=>{
 // The first review's marked M1 is resolved; a re-check of later commits numbers its own findings from 1 again, and its
 // unmarked M1 is another finding. Its re-check leaves that M1 open: only the delta review's marks are carried.
 const resolved={statusSha256:RECHECK,status:{finishedAt:'2026-12-02T00:00:00Z',targetHead:'1'.repeat(40),review:{kind:'remediation',round:1,verdict:{high:0,medium:0}}},result:'## ASC findings\n- M1 a guard lets merge through: resolved\nASC-REVIEW high=0 medium=0 low=0 question=0'};
 const delta={statusSha256:'d'.repeat(64),status:{finishedAt:'2026-12-03T00:00:00Z',targetHead:'2'.repeat(40),review:{kind:'delta',round:0,verdict:{high:0,medium:1}}},
  result:['## ASC findings','- M1 a message is unclear',catalogue([{id:'M1',severity:'Medium'}]),'ASC-REVIEW high=0 medium=1 low=0 question=0'].join('\n')};
 const deltaRecheck={statusSha256:'e'.repeat(64),status:{finishedAt:'2026-12-04T00:00:00Z',targetHead:'3'.repeat(40),review:{kind:'remediation',round:1,verdict:{high:0,medium:1}}},result:'## ASC findings\n- M1 a message is unclear: unresolved (a:1, still)\nASC-REVIEW high=0 medium=1 low=0 question=0'};
 const chain=[firstReview({overPermission:true}),resolved,delta,deltaRecheck];
 const open=chainFindingList([deltaRecheck],chain).findings.find(f=>f.finding==='M1');
 assert.equal(open.overPermission,undefined);
 assert.deepEqual(settled([open],'対象外 #9'),[open.id]);
 // The same re-check without the chain it continues: which mark it carries cannot be told, so its finding is marked.
 assert.equal(chainFindingList([deltaRecheck],[deltaRecheck]).findings[0].overPermission,true);
 assert.equal(chainFindingList([recheck()],[]).findings[0].overPermission,true);
});
