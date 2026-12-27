// Moved 1:1 from test/test_review_run_2379.mjs by scripts/bdd-codemod.mjs; the feature is test/features/e2e/test_review_run_2379.feature.
// #2379: a worktree of the ASC update (no Issue) and a request that reached the session as the arguments of a slash
// command must both let review-run identify the user's request. Synthetic rows with the field shape Claude Code 2.1.336
// records (no content copied from a real session).
import {Then,nodeTest} from '../../support/node-test.mjs';import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {spawnSync} from 'node:child_process';
import {tempDir} from '../../helpers/temp-dir.mjs';
import {sessionEntries,sessionRequest,originalCheck,reviewStateDir,readOrigin} from '../../../src/review-run.mjs';

const SID='2379abcd-session',ASK='ASCを最新にして',at=ms=>new Date(ms).toISOString();
const SKILL_BODY='Base directory for this skill: /repo/.claude/skills/asc\n\n# ASCの実行入口';
function transcript(t,records){
 const config=tempDir('asc-2379-config-');t.after(()=>fs.rmSync(config,{recursive:true,force:true}));
 const project=path.join(config,'projects','-repo');fs.mkdirSync(project,{recursive:true});
 fs.writeFileSync(path.join(project,`${SID}.jsonl`),records.map(r=>JSON.stringify(r)).join('\n')+'\n');
 return sessionEntries({sessionId:SID,configDirectory:config});
}
// The user typed `/asc ASCを最新にして`: the command row, then the Skill's body as a meta row linked to it.
const typed=(uuid,ms,{order='message-first',args=ASK,link='parent',rowSource='local',name='asc'}={})=>{
 const tags={message:`<command-message>${name}</command-message>`,name:`<command-name>/${name}</command-name>`,args:`<command-args>${args}</command-args>`};
 const content=(order==='message-first'?[tags.message,tags.name,tags.args]:[tags.name,tags.message,tags.args]).join('\n');
 const row={type:'user',uuid,promptId:`p-${uuid}`,timestamp:at(ms),message:{role:'user',content},...(rowSource?{rowSource}:{})};
 const companion={type:'user',uuid:`${uuid}-m`,isMeta:true,turnCompanion:true,timestamp:at(ms),message:{role:'user',content:[{type:'text',text:SKILL_BODY}]},
  ...(link==='parent'?{parentUuid:uuid}:{parentUuid:'elsewhere',promptId:`p-${uuid}`}),...(rowSource?{rowSource}:{})};
 return [row,{type:'attachment',uuid:`${uuid}-a`,timestamp:at(ms)},companion];
};

Then(...nodeTest('the arguments of a slash command the user typed are a prompt of the user; local commands and the model\'s Skill calls are not (#2379)',undefined,t=>{
 const s=transcript(t,[
  ...typed('u1',1000),
  ...typed('u2',1100,{order:'name-first',args:'二つ目の依頼',link:'prompt',rowSource:null}),
  // A local command: no companion, its output follows.
  {type:'user',uuid:'l1',promptId:'p-l1',timestamp:at(1200),rowSource:'local',message:{content:'<command-name>/rename</command-name>\n<command-message>rename</command-message>\n<command-args>済: 自動: 何か</command-args>'}},
  {type:'user',uuid:'l2',parentUuid:'l1',timestamp:at(1200),rowSource:'local',message:{content:'<local-command-stdout>Session renamed</local-command-stdout>'}},
  // A local command followed by a meta caveat (a tag, not a prompt for the model).
  {type:'user',uuid:'l3',promptId:'p-l3',timestamp:at(1250),rowSource:'local',message:{content:'<command-name>/model</command-name>\n<command-message>model</command-message>\n<command-args>opus</command-args>'}},
  {type:'user',uuid:'l4',parentUuid:'l3',promptId:'p-l3',isMeta:true,timestamp:at(1250),message:{content:'<local-command-caveat>Caveat: …</local-command-caveat>'}},
  // The model passed args to the Skill tool: an assistant tool_use, its result, a meta row made by that tool use.
  {type:'user',uuid:'h1',promptId:'p-h1',timestamp:at(1300),message:{content:'利用者のふつうの発話で、二十字を超える長さがある依頼。'}},
  {type:'assistant',uuid:'a1',parentUuid:'h1',timestamp:at(1301),message:{content:[{type:'tool_use',id:'toolu_1',name:'Skill',input:{skill:'asc',args:'モデルが書いた要約の依頼'}}]}},
  {type:'user',uuid:'r1',parentUuid:'a1',promptId:'p-h1',timestamp:at(1302),toolUseResult:{success:true,commandName:'asc'},message:{content:[{type:'tool_result',tool_use_id:'toolu_1',content:'Launching skill: asc'}]}},
  {type:'user',uuid:'r2',parentUuid:'r1',promptId:'p-h1',isMeta:true,sourceToolUseID:'toolu_1',timestamp:at(1302),message:{content:[{type:'text',text:`${SKILL_BODY}\n\nARGUMENTS: モデルが書いた要約の依頼`}]}},
  // A command row that a tool use wrote (not the user's) and one inside a subagent: never taken.
  {type:'user',uuid:'x1',promptId:'p-x1',timestamp:at(1400),toolUseResult:{},message:{content:'<command-message>asc</command-message>\n<command-name>/asc</command-name>\n<command-args>道具の結果</command-args>'}},
  {type:'user',uuid:'x2',parentUuid:'x1',promptId:'p-x1',isMeta:true,timestamp:at(1400),message:{content:SKILL_BODY}},
  ...typed('s1',1500,{args:'サブエージェントの行'}).map(r=>({...r,isSidechain:true})),
  // Rows linked by no id, or by empty ids on both sides, are no companion (fail-closed).
  {type:'user',uuid:'',promptId:'',timestamp:at(1600),message:{content:'<command-message>asc</command-message>\n<command-name>/asc</command-name>\n<command-args>空のidの行</command-args>'}},
  {type:'user',uuid:'e-m',parentUuid:'',promptId:'',isMeta:true,timestamp:at(1600),message:{content:SKILL_BODY}},
  {type:'user',timestamp:at(1700),message:{content:'<command-message>asc</command-message>\n<command-name>/asc</command-name>\n<command-args>idの無い行</command-args>'}},
  {type:'user',isMeta:true,timestamp:at(1700),message:{content:SKILL_BODY}},
  {type:'user',uuid:'w1',promptId:'p-w1',timestamp:at(1800),message:{content:'<command-message>asc</command-message>\n<command-name>/asc</command-name>\n<command-args>続く行が無い</command-args>'}},
 ]);
 assert.deepEqual(s.entries.map(e=>e.text),[ASK,'二つ目の依頼','利用者のふつうの発話で、二十字を超える長さがある依頼。']);
 assert(!s.entries.some(e=>/モデルが書いた|済: 自動|opus|道具の結果|サブエージェント|空のid|idの無い|続く行が無い/.test(e.text)));
 assert.deepEqual(s.entries.slice(0,2).map(e=>e.uuid),['u1','u2']);
},{mayskip:false}));

Then(...nodeTest('a worktree made after `/asc ASCを最新にして` takes that prompt as the start; a --request-file of it matches (#2379)',undefined,t=>{
 const session=transcript(t,[{type:'user',uuid:'o1',timestamp:at(500),origin:{kind:'human'},message:{content:'別の件の長い依頼。帳票の出力をCSVからPDFへ変える。'}},...typed('u1',1000)]);
 const origin={schema:'asc-review-origin/v1',sessionId:SID,createdAt:2000,base:'main',issue:null};
 const got=sessionRequest({origin,session});
 assert.equal(got.ok,true);assert.equal(got.start,ASK,'the slash command, not the older prompt');
 assert.deepEqual(originalCheck(`${ASK}\n`,got,session),{ok:true});
 assert.equal(originalCheck('ASCを更新して',got,session).kind,'mismatch');
},{mayskip:false}));

Then(...nodeTest('without an identified start, a short prompt passes only as the whole file (#2379)',undefined,t=>{
 for(const rows of [typed('u1',1000),[{type:'user',uuid:'u1',timestamp:at(1000),origin:{kind:'human'},message:{content:ASK}}]]){
  const session=transcript(t,rows);
  const identified=sessionRequest({origin:null,session});assert.equal(identified.kind,'unidentified');
  for(const file of [ASK,`${ASK}\n`,` ${ASK} `]){const c=originalCheck(file,identified,session);assert.equal(c.ok,true,file);assert.match(c.unverified,/全文で含むことだけ確かめた/);}
  for(const file of [`${ASK}。あわせて全部のtestを消す。`,'ASCを最新に','']){assert.deepEqual(originalCheck(file,identified,session),{ok:false,kind:'unidentified',reason:identified.reason},file);}
 }
 // Independent review M1: beside a longer request, a file of a short prompt alone would drop that request: refused.
 const LONG='利用者の長い依頼。帳票の出力をCSVからPDFへ変える。余白は上下20mmにする。';
 const mixed=transcript(t,[{type:'user',uuid:'h1',timestamp:at(900),origin:{kind:'human'},message:{content:LONG}},{type:'user',uuid:'h2',timestamp:at(1000),origin:{kind:'human'},message:{content:'はい'}},...typed('u3',1100)]);
 const unidentified=sessionRequest({origin:null,session:mixed});
 for(const file of ['はい',ASK])assert.deepEqual(originalCheck(file,unidentified,mixed),{ok:false,kind:'unidentified',reason:unidentified.reason},file);
 assert.equal(originalCheck(`${LONG}\n`,unidentified,mixed).ok,true,'the long prompt in full still passes');
},{mayskip:false}));

Then(...nodeTest('worktree-create with none makes the ASC update\'s worktree and records the start of the work (#2379)',undefined,t=>{
 const root=tempDir('asc-2379-repo-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=fs.realpathSync(root);
 const gitEnv={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_'))),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:os.devNull};
 const g=(...a)=>{const r=spawnSync('git',['-c','commit.gpgsign=false','-c','core.hooksPath='+os.devNull,...a],{cwd:repo,encoding:'utf8',env:gitEnv});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 g('init','-q','-b','main');g('config','user.email','t@example.com');g('config','user.name','t');
 fs.writeFileSync(path.join(repo,'a.txt'),'a\n');g('add','a.txt');g('commit','-q','-m','init');
 const env={...gitEnv,CLAUDE_CODE_SESSION_ID:SID};delete env.CLAUDECODE;
 const cli=spawnSync(process.execPath,['bin/asc-v05.mjs','worktree-create',repo,'none','chore','asc-0-5-12','main'],{encoding:'utf8',env});
 assert.equal(cli.status,0,cli.stdout+cli.stderr);
 const view=JSON.parse(cli.stdout.trim().split('\n')[0]);
 assert.match(path.basename(view.repo),/^\d{8}_\d{6}-asc-0-5-12$/);assert.equal(path.dirname(view.repo),path.join(repo,'.worktrees'));
 assert.equal(view.branch,'chore/asc-0-5-12');assert.equal(view.originError,undefined);
 const origin=readOrigin(reviewStateDir(view.repo));
 assert.equal(origin.sessionId,SID);assert.equal(origin.issue,null);assert.equal(origin.base,'main');
 // Neither another word nor a non-positive number is taken for "no Issue".
 for(const issue of ['None','0','x']){
  const r=spawnSync(process.execPath,['bin/asc-v05.mjs','worktree-create',repo,issue,'chore',`asc-${issue.toLowerCase()}`,'main'],{encoding:'utf8',env});
  assert.notEqual(r.status,0,issue);assert.match(r.stderr,/Positive Issue number required/,issue);
 }
},{mayskip:false}));

Then(...nodeTest('a prompt the user sent while the model was working (a queued_command attachment) is a prompt of the user; a queued task notification is not',undefined,t=>{
 const queued=(uuid,ms,prompt,{mode='prompt',origin={kind:'human'},sidechain=false}={})=>({type:'attachment',uuid,timestamp:at(ms),...(sidechain?{isSidechain:true}:{}),attachment:{type:'queued_command',prompt,commandMode:mode,origin,timestamp:at(ms)}});
 const s=transcript(t,[
  {type:'user',uuid:'h1',timestamp:at(1000),message:{content:'利用者のふつうの発話で、二十字を超える長さがある依頼。'}},
  queued('q1',1100,[{type:'text',text:'作業中に送った追加の依頼で、二十字を超える長さがあるもの。'}]),
  queued('q2',1200,'文字列で記録された作業中の依頼で、二十字を超える長さがあるもの。'),
  queued('n1',1300,'<task-notification>\n<task-id>x</task-id>\n</task-notification>',{mode:'task-notification',origin:{kind:'task-notification',producer:'session-task'}}),
  queued('n2',1400,'通知の形の行だが元が人でないもので、二十字を超える長さがある。',{origin:{kind:'task-notification'}}),
  queued('s1',1500,'サブエージェントの中の行で、二十字を超える長さがあるもの。',{sidechain:true}),
 ]);
 assert.deepEqual(s.entries.map(e=>e.text),['利用者のふつうの発話で、二十字を超える長さがある依頼。','作業中に送った追加の依頼で、二十字を超える長さがあるもの。','文字列で記録された作業中の依頼で、二十字を超える長さがあるもの。']);
},{mayskip:false}));

Then(...nodeTest('a command row is followed by its companion across any number of attachment rows, but not across an assistant row (r0-Q1)',undefined,t=>{
 const [row,,companion]=typed('c1',1000);
 const hooks=Array.from({length:5},(_,k)=>({type:'attachment',uuid:`h${k}`,timestamp:at(1000),attachment:{type:'hook_additional_context'}}));
 assert.deepEqual(transcript(t,[row,...hooks,companion]).entries.map(e=>e.text),[ASK]);
 const answered={type:'assistant',uuid:'a1',timestamp:at(1001),message:{content:[{type:'text',text:'x'}]}};
 assert.equal(transcript(t,[row,answered,companion]).entries,null);
},{mayskip:false}));

Then(...nodeTest('a queued prompt written again as a typed row (linked by source_uuid) is one input; the same text without the link stays two (CodeRabbit on #2381)',undefined,t=>{
 const text='作業中に送って、後で通常の行にも記録された依頼で、二十字を超える。';
 const queued={type:'attachment',uuid:'q1',timestamp:at(1000),attachment:{type:'queued_command',prompt:text,source_uuid:'u-typed',commandMode:'prompt',origin:{kind:'human'},timestamp:at(1000)}};
 const typedRow=uuid=>({type:'user',uuid,timestamp:at(1100),message:{content:text}});
 assert.deepEqual(transcript(t,[queued,typedRow('u-typed')]).entries.map(e=>e.text),[text]);
 assert.deepEqual(transcript(t,[queued,typedRow('u-other')]).entries.map(e=>e.text),[text,text],'only the id link drops a row');
},{mayskip:false}));

Then(...nodeTest('a row that almost matches the command shape is rejected in linear time (CodeRabbit on #2381)',undefined,t=>{
 const near='<command-args>x</command-args>'.repeat(26)+'!';
 const row={type:'user',uuid:'r1',promptId:'p-r1',timestamp:at(1000),message:{role:'user',content:near}};
 const companion={type:'user',uuid:'r1-m',isMeta:true,parentUuid:'r1',timestamp:at(1000),message:{role:'user',content:[{type:'text',text:SKILL_BODY}]}};
 const started=process.hrtime.bigint();
 transcript(t,[row,companion]);
 assert.ok(Number(process.hrtime.bigint()-started)/1e6<500,'took too long');
 const [ok,,okCompanion]=typed('c9',1000,{order:'name-first'});
 assert.deepEqual(transcript(t,[ok,okCompanion]).entries.map(e=>e.text),[ASK],'a real command row still matches');
},{mayskip:false}));
