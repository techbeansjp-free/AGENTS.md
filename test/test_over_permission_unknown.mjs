// The over-permission mark of a finding whose review cannot be read is unknown, not "no mark": a first review (or any
// review with a catalogue) whose High and Medium cannot be told exactly (no catalogue, a catalogue that does not parse,
// one that does not match the verdict, no verdict counts) marks every High and Medium of it, so a re-check that leaves
// one open, or a finding given later as decided, is not settled by the decision owner's 対象外 or 保留. A review with no
// High and no Medium has nothing to mark, with or without a catalogue.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findingFullId,overPermissionIds} from '../src/review-evidence.mjs';
import {questionDecisions,settledFindings,chainFindingList,chainOverPermission} from '../src/question-decisions.mjs';
import {catalogue} from './helpers/review-run-fixtures.mjs';

const INITIAL='a'.repeat(64),RECHECK='b'.repeat(64);
const lines=['## ASC findings','- M1 a guard lets merge through','- M2 a loop'];
const verdictLine='ASC-REVIEW high=0 medium=2 low=0 question=0';
const first=(inventory,verdict={high:0,medium:2})=>({statusSha256:INITIAL,status:{finishedAt:'2026-12-01T00:00:00Z',review:{kind:'initial',round:0,...(verdict?{verdict}:{})}},
 result:[...lines,...(inventory===null?[]:[inventory]),verdictLine].join('\n')});
const READABLE=catalogue([{id:'M1',severity:'Medium'},{id:'M2',severity:'Medium'}]);
const UNREADABLE={
 'no catalogue':null,
 'a catalogue that does not parse':'```asc-findings\n[{"id":"M1","severity":"Medium"},\n```',
 'a catalogue that is not a list of findings':'```asc-findings\n{"id":"M1"}\n```',
 'a catalogue with fewer Mediums than the verdict':catalogue([{id:'M1',severity:'Medium'}]),
 'a catalogue whose ids repeat':catalogue([{id:'M1',severity:'Medium'},{id:'M1',severity:'Medium'}]),
};
const recheck=()=>({statusSha256:RECHECK,status:{finishedAt:'2026-12-02T00:00:00Z',review:{kind:'remediation',round:1,verdict:{high:0,medium:1}}},
 result:['## ASC findings','- M1 a guard lets merge through: unresolved (a:1, still passes)','- M2 a loop: resolved','ASC-REVIEW high=0 medium=1 low=0 question=0'].join('\n')});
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
const settled=(finding,decision)=>[...settledFindings(questionDecisions(github([decide(finding.id,decision)]),'o/r',7,{},new Map(),new Map([[finding.id,finding]])).findings).keys()];

test('the marks of a review with High or Medium whose inventory cannot be read are unknown (null), not none',()=>{
 for(const [why,inventory] of Object.entries(UNREADABLE))assert.equal(overPermissionIds(first(inventory)),null,why);
 assert.equal(overPermissionIds(first(READABLE,null)),null,'no verdict counts');
 // Readable: the marks are read as before (none here).
 assert.deepEqual([...overPermissionIds(first(READABLE))],[]);
 // No High and no Medium: nothing to mark, whether or not a catalogue is there.
 const clean={status:{review:{kind:'initial',verdict:{high:0,medium:0}}},result:'## ASC findings\nASC-REVIEW high=0 medium=0 low=0 question=0'};
 assert.deepEqual([...overPermissionIds(clean)],[]);
});

test('given a first review whose inventory cannot be read, when a re-check leaves its finding open, then the finding is marked and 対象外 and 保留 do not settle it',()=>{
 for(const [why,inventory] of Object.entries(UNREADABLE)){
  const chain=[first(inventory),recheck()];
  assert.equal(chainOverPermission(RECHECK,chain),null,why);
  const open=chainFindingList([chain[1]],chain).findings.find(f=>f.id===findingFullId(RECHECK,'M1'));
  assert(open,why);assert.equal(open.overPermission,true,why);
  for(const decision of ['対象外 #9','保留 #9'])assert.deepEqual(settled(open,decision),[],`${why} ${decision}`);
 }
 // The same chain with a readable inventory that marks nothing settles as before.
 const chain=[first(READABLE),recheck()];
 const open=chainFindingList([chain[1]],chain).findings.find(f=>f.id===findingFullId(RECHECK,'M1'));
 assert.equal(open.overPermission,undefined);
 assert.deepEqual(settled(open,'対象外 #9'),[open.id]);
});

test('given a first review whose inventory cannot be read, when one of its findings is given later as decided without a mark, then it is marked',()=>{
 const later=decided=>({statusSha256:'c'.repeat(64),status:{review:{kind:'remediation',round:2,verdict:{high:0,medium:0},decidedFindings:[{id:decided,question:null,issue:9,decision:'対象外',raisedAt:'2026-12-01T00:00:00Z'}]}},result:'## ASC findings\nASC-REVIEW high=0 medium=0 low=0 question=0'});
 const id=findingFullId(INITIAL,'M2');
 const given=chainFindingList([],[first(null),later(id)]).findings.find(f=>f.id===id);
 assert.equal(given?.given,true);assert.equal(given.overPermission,true);
 const plain=chainFindingList([],[first(READABLE),later(id)]).findings.find(f=>f.id===id);
 assert.equal(plain.overPermission,undefined,'readable and unmarked: as before');
});

// (independent review M1) A finding given later as decided whose raising review is not in the chain (a carried review
// merge-check does not hold): its record's own mark is all there is. false is a mark read as "no"; no field (a record
// written before the field was always written) is unknown, so it is marked.
test('given a finding given as decided whose raising review is not at hand, when its record has no mark field, then it is marked; false settles as before',()=>{
 const id=findingFullId('f'.repeat(64),'M1');
 const later=extra=>({statusSha256:'c'.repeat(64),status:{review:{kind:'remediation',round:2,verdict:{high:0,medium:0},decidedFindings:[{id,question:null,issue:9,decision:'対象外',raisedAt:'2026-12-01T00:00:00Z',...extra}]}},result:'## ASC findings\nASC-REVIEW high=0 medium=0 low=0 question=0'});
 const unknown=chainFindingList([],[later({})]).findings.find(f=>f.id===id);
 assert.equal(unknown?.given,true);assert.equal(unknown.overPermission,true);
 for(const decision of ['対象外 #9','保留 #9'])assert.deepEqual(settled(unknown,decision),[],decision);
 const read=chainFindingList([],[later({overPermission:false})]).findings.find(f=>f.id===id);
 assert.equal(read.overPermission,undefined);assert.deepEqual(settled(read,'対象外 #9'),[read.id]);
 assert.equal(chainFindingList([],[later({overPermission:true})]).findings.find(f=>f.id===id).overPermission,true);
});

test('the decided findings a request records carry the mark as true or false, so a later reader can tell "no" from "not read"',async()=>{
 const {reviewRecord}=await import('../src/review-evidence.mjs');
 const record=marked=>reviewRecord({previous:[],base:'main',round:0,worktree:{tracked:0,untracked:0},decidedFindings:new Map([['x',{id:'x',question:null,issue:9,decision:'保留',raisedAt:null,...(marked===undefined?{}:{overPermission:marked})}]])}).decidedFindings[0].overPermission;
 assert.equal(record(true),true);assert.equal(record(undefined),false);assert.equal(record(false),false);
});
