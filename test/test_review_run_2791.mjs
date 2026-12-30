// #2791: a parent session delegates a work to a subagent, and the subagent runs worktree-create and review-run. Its Bash
// runs with the parent's session id, so the prompt before the worktree is the parent's conversation (「現状報告をして」, a
// progress request in the form of an order). review-run does not take it as the start of this work, whatever its form:
// the record says the subagent ran worktree-create (its call is in subagents/agent-<id>.jsonl).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sessionEntries,sessionRequest,worktreeMaker} from '../src/review-run.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {setup,INITIAL} from './helpers/review-run-fixtures.mjs';

const SID='0123abcd-2791-parent',WT='/repo/.worktrees/20261230_000000-2753-x',STATUS='現状報告をして';
const at=ms=>new Date(ms).toISOString();
const bash=(id,ms,command)=>({type:'assistant',uuid:`a-${id}`,timestamp:at(ms),message:{role:'assistant',content:[{type:'tool_use',id,name:'Bash',input:{command}}]}});
const result=(id,ms,text)=>({type:'user',uuid:`r-${id}`,timestamp:at(ms),toolUseResult:{stdout:text},message:{role:'user',content:[{type:'tool_result',tool_use_id:id,content:text}]}});
const agent=(id,ms)=>({type:'assistant',uuid:`a-${id}`,timestamp:at(ms),message:{role:'assistant',content:[{type:'tool_use',id,name:'Agent',input:{description:'委任',prompt:'Issue #2753 を直す。'}}]}});
const made=wt=>JSON.stringify({repo:wt,branch:'fix/2753-x'});
/** A record of the shape of Claude Code 2.1.353: the parent's rows in <sid>.jsonl, each subagent's in
 * <sid>/subagents/agent-<id>.jsonl (isSidechain, the parent's session id). */
function record(t,{prompt=STATUS,main=[],subagents={}}={}){
 const config=tempDir('asc-2791-config-');t.after(()=>fs.rmSync(config,{recursive:true,force:true}));
 const project=path.join(config,'projects','-repo'),sub=path.join(project,SID,'subagents');fs.mkdirSync(sub,{recursive:true});
 const rows=[{type:'user',uuid:'h1',promptId:'p1',timestamp:at(1000),origin:{kind:'human'},message:{role:'user',content:[{type:'text',text:prompt}]}},...main];
 fs.writeFileSync(path.join(project,`${SID}.jsonl`),rows.map(r=>JSON.stringify(r)).join('\n')+'\n');
 for(const [name,list] of Object.entries(subagents)){
  const own=[{type:'user',isSidechain:true,agentId:name,uuid:`s-${name}`,timestamp:at(1150),message:{role:'user',content:'Issue #2753 を直す。'}},...list.map(r=>({...r,isSidechain:true,agentId:name,sessionId:SID}))];
  fs.writeFileSync(path.join(sub,`agent-${name}.jsonl`),own.map(r=>JSON.stringify(r)).join('\n')+'\n');
 }
 return {config,session:()=>sessionEntries({sessionId:SID,configDirectory:config})};
}
const origin=(issue=2753)=>({schema:'asc-review-origin/v1',sessionId:SID,createdAt:1500,base:'main',issue});
const create=`node bin/asc-v05.mjs worktree-create /repo 2753 fix x origin/main`;

test('#2791: given the parent\'s 「現状報告をして」 and a worktree its subagent made, when the start is read, then the prompt is not taken and the reason names the subagent',t=>{
 // The incident: the user asked the parent for a report, the parent launched a subagent, the subagent made the worktree.
 const r=record(t,{main:[agent('ag1',1100)],subagents:{s1:[bash('b1',1400,create),result('b1',1600,made(WT))]}});
 const maker=worktreeMaker({worktree:WT,origin:origin(),configDirectory:r.config});
 assert.equal(maker,'subagent');
 const got=sessionRequest({origin:origin(),session:r.session(),maker});
 assert.deepEqual([got.ok,got.kind],[false,'unidentified'],JSON.stringify(got));
 assert.match(got.reason,/「現状報告をして」は親の会話のもので、このworktreeは親が作業を委ねたsubagentが作った/);
 // Not by the prompt's form: a request in any form is left out the same way.
 const other=record(t,{prompt:'帳票の出力をCSVからPDFへ変えて',main:[agent('ag1',1100)],subagents:{s1:[bash('b1',1400,create),result('b1',1600,made(WT))]}});
 assert.equal(sessionRequest({origin:origin(),session:other.session(),maker:worktreeMaker({worktree:WT,origin:origin(),configDirectory:other.config})}).ok,false);
 // While worktree-create itself asks (requestCapture), its result is not written yet: the call alone tells.
 const pending=record(t,{main:[agent('ag1',1100)],subagents:{s1:[bash('b1',1400,create)]}});
 assert.equal(worktreeMaker({worktree:WT,origin:origin(),configDirectory:pending.config}),'subagent');
 // A prompt that names this worktree's Issue is tied to this work (as #2448): taken.
 const own=record(t,{prompt:'#2753 を直して',main:[agent('ag1',1100)],subagents:{s1:[bash('b1',1400,create),result('b1',1600,made(WT))]}});
 assert.equal(sessionRequest({origin:origin(),session:own.session(),maker:'subagent'}).ok,true);
});

test('#2791: given the parent ran worktree-create itself (also after launching an unrelated subagent), or no call is in the record, when the start is read, then the prompt is taken as before',t=>{
 // An unrelated subagent (a search) ran before; the parent made the worktree in its own record.
 const self=record(t,{prompt:'足し算で文字列の数も足せるようにする。',main:[agent('ag1',1100),bash('b1',1400,create),result('b1',1600,made(WT))],subagents:{s1:[bash('b0',1200,'grep -rn add lib'),result('b0',1250,'lib/calc.mjs')]}});
 const maker=worktreeMaker({worktree:WT,origin:origin(),configDirectory:self.config});
 assert.equal(maker,'self');
 const got=sessionRequest({origin:origin(),session:self.session(),maker});
 assert.equal(got.ok,true,JSON.stringify(got));assert.equal(got.start,'足し算で文字列の数も足せるようにする。');
 // No call in the record (another Host, an older record): null, and the rule is as before.
 const none=record(t,{prompt:'足し算で文字列の数も足せるようにする。'});
 assert.equal(worktreeMaker({worktree:WT,origin:origin(),configDirectory:none.config}),null);
 // A subagent's call that made another worktree, and a call after the origin, are not this worktree's.
 const elsewhere=record(t,{subagents:{s1:[bash('b1',1400,create),result('b1',1600,made('/repo/.worktrees/other')),bash('b2',1700,create)]}});
 assert.equal(worktreeMaker({worktree:WT,origin:origin(),configDirectory:elsewhere.config}),null);
 // Calls naming the path in both records cannot be told apart: null.
 const both=record(t,{main:[bash('b1',1400,create),result('b1',1600,made(WT))],subagents:{s1:[bash('b2',1400,create),result('b2',1600,made(WT))]}});
 assert.equal(worktreeMaker({worktree:WT,origin:origin(),configDirectory:both.config}),null);
 // A call with its result naming the path wins over another one still running.
 const mixed=record(t,{main:[bash('b9',1450,create)],subagents:{s1:[bash('b1',1400,create),result('b1',1600,made(WT))]}});
 assert.equal(worktreeMaker({worktree:WT,origin:origin(),configDirectory:mixed.config}),'subagent');
});

test('#2791: given a worktree a subagent made, when review-run is called without --issue, then it launches no Reviewer and names --issue; with --issue the Issue is the request and the parent\'s prompt is not',async t=>{
 const r=record(t,{main:[agent('ag1',1100)]});
 const f=setup(t);f.review(INITIAL);
 const deps={session:r.session,origin:()=>origin(45),boundary:()=>0,maker:()=>'subagent'};
 const stopped=await f.run([],deps);
 assert.equal(stopped.exitCode,2,stopped.stdout);assert.equal(f.launches().length,0);
 assert.match(stopped.stdout,/特定できない：元要求の原文を会話の記録から特定できない（worktree-createの直前の利用者の発話「現状報告をして」は親の会話のもので/);
 assert.match(stopped.stdout,/^ASC review-run: 元要求がIssueの本文にあるなら: .* --issue 45$/m);
 const passed=await f.run(['--issue','45'],{...deps,ghIssue:()=>({title:'空文字列',url:'https://example.test/45',body:'空文字列はエラーにする。'})});
 assert.equal(passed.exitCode,0,passed.stdout);assert.equal(f.launches().length,1);
 const input=f.launches()[0].input;
 assert(input.includes('空文字列はエラーにする。'));assert(!input.includes(STATUS),'the parent\'s prompt is not the request');
});
