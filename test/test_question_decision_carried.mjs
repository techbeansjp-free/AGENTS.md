// A decision the decision owner recorded on a question's original id (r0-Q1 with "asc-question-source r0-Q1 <hash>")
// goes on to hold for the id a new first review carried that question to (r0-<hash>-Q1): a question is identified by
// the status hash of the review that raised it and its number, not by the text of its id.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {settledQuestionDecisions,questionDecisions,answeredQuestionSource,questionOpenAt,chainFindingList} from '../src/question-decisions.mjs';

const source='a'.repeat(64),other='b'.repeat(64),carried=`r0-${source}-Q1`;
const at='2026-12-02T00:00:00Z';
const comment=(n,lines,{as='OWNER',when=at}={})=>({id:n,user:{id:5,login:'owner'},created_at:when,updated_at:when,author_association:as,body:lines.join('\n')+'\n'});
const decide=(id,decision,src=source)=>[`asc-question-decision ${id} ${decision}`,`asc-question-source ${id} ${src}`];
const gh=comments=>args=>{
 const route=args[1];
 if(route.startsWith('repos/o/r/pulls?'))return [{number:7,head:{ref:'fix/x',repo:{full_name:'o/r'}}}];
 if(route==='repos/o/r/issues/7')return {comments:comments.length};
 if(route.startsWith('repos/o/r/issues/7/comments?'))return comments;
 throw Error(`unexpected ${route}`);
};
const carriedQuestion={id:carried,source,raisedAt:'2026-12-01T00:00:00Z'};
const decisionsOf=(comments,questions)=>questionDecisions(gh(comments),'o/r',7,{},new Map(questions.map(q=>[q.id,q])));

test('a decision on the original id settles the question a new first review carried, for host-session and merge-check',()=>{
 // host-session (settledQuestionDecisions): the carried question goes to the Reviewer as decided, not asked again.
 const r=settledQuestionDecisions(gh([comment(1,decide('r0-Q1','対象外'))]),'o/r','fix/x',[carriedQuestion]);
 assert.deepEqual([...r.decided.keys()],[carried]);assert.equal(r.decided.get(carried).decision,'対象外');assert.equal(r.decided.get(carried).named,'r0-Q1');
 // merge-check (questionDecisions): the decision is keyed by the carried id.
 const m=decisionsOf([comment(1,decide('r0-Q1','保留'))],[carriedQuestion]);
 assert.equal(m.decisions.get(carried)?.decision,'保留');assert.equal(m.ignored.length,0);
 // A split first review's id (r0.2-Q3) maps by its number in the review that raised it.
 const split={id:`r0-${source}-Q3`,source,raisedAt:'2026-12-01T00:00:00Z'};
 assert.equal(decisionsOf([comment(1,decide('r0.2-Q3','対象外'))],[split]).decisions.get(split.id)?.decision,'対象外');
});

test('counterexample: an original id binds only to the question of its own source and number',()=>{
 // The new chain's own r0-Q1 (raised by the new first review, another source) sits beside the carried one: the old
 // decision names the carried question only.
 const own={id:'r0-Q1',source:other,raisedAt:'2026-12-01T00:00:00Z'};
 const both=decisionsOf([comment(1,decide('r0-Q1','対象外'))],[own,carriedQuestion]);
 assert.equal(both.decisions.get(carried)?.decision,'対象外');assert.equal(both.decisions.has('r0-Q1'),false);
 // A decision with the new review's source names the new r0-Q1, not the carried one.
 const mine=decisionsOf([comment(1,decide('r0-Q1','対象外',other))],[own,carriedQuestion]);
 assert.equal(mine.decisions.get('r0-Q1')?.decision,'対象外');assert.equal(mine.decisions.has(carried),false);
 // Another number, an unknown source, no source line, or a malformed id bind nothing.
 for(const lines of [decide('r0-Q2','対象外'),decide('r0-Q1','対象外','c'.repeat(64)),['asc-question-decision r0-Q1 対象外'],decide('x-Q1','対象外')]){
  const r=decisionsOf([comment(1,lines)],[carriedQuestion]);assert.equal(r.decisions.size,0,lines.join(' | '));
 }
 // Someone who decides nothing, or a comment from before the question was raised, binds nothing either.
 assert.equal(decisionsOf([comment(1,decide('r0-Q1','対象外'),{as:'CONTRIBUTOR'})],[carriedQuestion]).decisions.size,0);
 assert.equal(decisionsOf([comment(1,decide('r0-Q1','対象外'),{when:'2026-11-30T00:00:00Z'})],[carriedQuestion]).decisions.size,0);
});

test('counterexample: the two spellings of one question are one question (newest wins, a tie of different decisions conflicts)',()=>{
 const tie=decisionsOf([comment(1,decide('r0-Q1','対象外')),comment(2,decide(carried,'保留'))],[carriedQuestion]);
 assert(tie.conflicts.has(carried));
 const later=decisionsOf([comment(1,decide('r0-Q1','対象外')),comment(2,decide(carried,'対象内'),{when:'2026-12-03T00:00:00Z'})],[carriedQuestion]);
 assert.equal(later.decisions.get(carried)?.decision,'対象内');
 // host-session: a later 対象内 on either spelling leaves it undecided (the Reviewer is asked again).
 const r=settledQuestionDecisions(gh([comment(1,decide(carried,'対象外')),comment(2,decide('r0-Q1','対象内'),{when:'2026-12-03T00:00:00Z'})]),'o/r','fix/x',[carriedQuestion]);
 assert.equal(r.decided.size,0);
});

// The unresolved answer of a re-check (f-<re-check hash>-r0-Q1) that a new first review carried is the carried question's
// (r0-<source>-Q1): the decision binds it after that re-check ended, as inside one chain, and not before.
const recheck='c'.repeat(64),answer=`f-${recheck}-r0-Q1`,leftOpen='2026-12-02T12:00:00Z';
test('an unresolved answer a new first review carried is bound to the carried question, by the same timing rule',()=>{
 assert.equal(answeredQuestionSource(answer,{inScope:[{id:'r0-Q1',statusSha256:source,question:1}]}),source);
 assert.equal(answeredQuestionSource(answer,{recorded:carried}),source,'a later record bound it to the carried id');
 assert.equal(answeredQuestionSource(answer,{recorded:`r0-${source}-Q2`}),null,'another number');
 assert.equal(answeredQuestionSource(`f-${recheck}-M1`,{recorded:carried}),null,'not an answer of a question');
 const findings=[{id:answer,raisedAt:leftOpen,questionSource:source}];
 const after=settledQuestionDecisions(gh([comment(1,decide('r0-Q1','対象外'),{when:'2026-12-03T00:00:00Z'})]),'o/r','fix/x',[carriedQuestion],findings);
 assert.deepEqual([...after.decided.keys()],[carried],'the carried question goes to the Reviewer as decided');
 assert.deepEqual([...after.findings.values()].map(f=>[f.id,f.question,f.decision]),[[answer,carried,'対象外']],'and its unresolved answer as settled, not as an open finding');
 // Counterexample: decided before the re-check that left it unresolved, the decision settles neither.
 const before=settledQuestionDecisions(gh([comment(1,decide('r0-Q1','対象外'))]),'o/r','fix/x',[carriedQuestion],findings);
 assert.equal(before.decided.size,0);assert.equal(before.findings.size,0);
 // Without the source the answer stays the original id's (no carried question is guessed by number).
 const unsourced=settledQuestionDecisions(gh([comment(1,decide('r0-Q1','対象外'),{when:'2026-12-03T00:00:00Z'})]),'o/r','fix/x',[carriedQuestion],[{id:answer,raisedAt:leftOpen}]);
 assert.equal(unsourced.findings.size,0);
});
test('inside one chain, a decision before the last re-check that left the question open is not given to the Reviewer as decided',()=>{
 const asked={id:'r0-Q1',source,raisedAt:'2026-12-01T00:00:00Z',openAt:questionOpenAt({askedBy:[{clean:false,endedAt:leftOpen}]})};
 assert.equal(asked.openAt,leftOpen);assert.equal(questionOpenAt({askedBy:[{clean:true,endedAt:leftOpen}]}),undefined);
 assert.equal(settledQuestionDecisions(gh([comment(1,decide('r0-Q1','対象外'))]),'o/r','fix/x',[asked]).decided.size,0);
 assert.equal(settledQuestionDecisions(gh([comment(1,decide('r0-Q1','保留'),{when:'2026-12-03T00:00:00Z'})]),'o/r','fix/x',[asked]).decided.get('r0-Q1')?.decision,'保留');
 // An end time that cannot be read is never taken as earlier than the decision.
 assert.equal(settledQuestionDecisions(gh([comment(1,decide('r0-Q1','対象外'),{when:'2026-12-03T00:00:00Z'})]),'o/r','fix/x',[{...asked,openAt:null}]).decided.size,0);
});

// With the source of the answered question known, the answer is bound to a question of that source only: an id of another
// source (the new chain's own r0-Q1) is not the question it answers, even when the carried one is not among the questions.
test('counterexample: an unresolved answer is never bound to another source\'s question of the same id',()=>{
 const own={id:'r0-Q1',source:other,raisedAt:'2026-12-01T00:00:00Z'};
 const finding={id:answer,raisedAt:leftOpen,questionSource:source};
 const read=questionDecisions(gh([comment(1,decide('r0-Q1','対象外',other),{when:'2026-12-03T00:00:00Z'})]),'o/r',7,{},new Map([[own.id,own]]),new Map([[answer,finding]]));
 assert.equal(read.decisions.get('r0-Q1')?.decision,'対象外','the other question is decided');
 assert.equal(read.findings.size,0,'but the answer is not bound to it');assert.equal(read.answers.size,0);
 // Its own source's question present, the answer is bound to it.
 const both=questionDecisions(gh([comment(1,decide('r0-Q1','対象外'),{when:'2026-12-03T00:00:00Z'})]),'o/r',7,{},new Map([[own.id,own],[carried,carriedQuestion]]),new Map([[answer,finding]]));
 assert.deepEqual([...both.findings.values()].map(f=>[f.id,f.question,f.decision]),[[answer,carried,'対象外']]);
});

// One list of the chain's findings for host-session, review-run and merge-check (chainFindingList): the open findings of
// the reviews given, then the records' settled findings not already listed, each with the question source of an answer.
test('chainFindingList: one list with the answered question\'s source, the given flag and what it cannot read',()=>{
 const asked={status:{finishedAt:leftOpen,outputDir:'/r2',review:{kind:'remediation',inScopeQuestions:[{id:'r0-Q1',statusSha256:source,question:1}],verdict:{high:0,medium:1,low:0}}},statusSha256:recheck,result:'## ASC findings\n- r0-Q1: unresolved (a:1, why)\nASC-REVIEW high=0 medium=1 low=0 question=0\n',file:'/r2/status.json'};
 const record={file:'/r3/status.json',status:{review:{decidedFindings:[{id:answer,question:carried,raisedAt:leftOpen},{id:`f-${other}-r0-Q1`,question:carried,raisedAt:leftOpen},{id:'nonsense'}]}}};
 const {findings,unread,malformed}=chainFindingList([asked],[record]);
 assert.deepEqual(findings.map(f=>[f.id,f.given,f.questionSource,f.raisedAt]),[[answer,false,source,leftOpen],[`f-${other}-r0-Q1`,true,source,leftOpen]]);
 assert.deepEqual(malformed,[{file:'/r3/status.json',id:'nonsense'}]);assert.deepEqual(unread,[]);
 const bad=chainFindingList([{...asked,result:'no findings'}],[]);
 assert.equal(bad.findings.length,0);assert.equal(bad.unread[0].file,'/r2/status.json');
});
