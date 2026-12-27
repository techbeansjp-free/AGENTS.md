// Moved 1:1 from test/test_notice_delivery.mjs by scripts/bdd-codemod.mjs; the feature is test/features/e2e/test_notice_delivery.feature.
const __origUrl=new URL('../../test_notice_delivery.mjs',import.meta.url).href;
/** #2325: a once-per-session notice counts as given only when the transcript shows it reached the model. The Host
 * cancels a hook at its timeout (10 s) even after the hook wrote its output (Claude Code 2.1.337: the Bash ran, the
 * text was lost), so a marker made by that hook must not use the notice up, and must not let a gated call (merge,
 * model selection) through. Fixtures follow the records Claude Code writes: an attachment of type
 * hook_additional_context (toolUseID, content: [the additionalContext]), hook_cancelled (timedOut) for a cancelled hook,
 * and a refused call's tool_result holding the reason. */
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {editContext,preToolUse,toolDecision,onceGiven,defaultStateDir} from '../../../src/edit-context.mjs';
import {promptContext} from '../../../src/prompt-context.mjs';
import {ruleGate} from '../../../src/merge-guard.mjs';
import {deliveryOf,readMarker,pendingContent,removeIfSame,publishNotice,noticeState,withNoticeLock} from '../../../src/notice-delivery.mjs';
import {tempDir} from '../../helpers/temp-dir.mjs';
import {publishSource,waitSource} from '../../helpers/peer-file.mjs';
import {passedEvidence} from '../../helpers/merge-evidence.mjs';

const root=fileURLToPath(new URL('..',__origUrl));
const cli=path.join(root,'bin/asc-v05.mjs');
const H='0123456789abcdef0123456789abcdef01234567';
const setup=t=>{
 const d=tempDir('asc-notice-');t.after(()=>fs.rmSync(d,{recursive:true,force:true}));
 const file=path.join(d,'transcript.jsonl');fs.writeFileSync(file,'');
 return {d,file,stateDir:path.join(d,'state'),write:lines=>fs.writeFileSync(file,lines.map(l=>JSON.stringify(l)).join('\n')+'\n')};
};
const use=(id,name='Bash')=>({type:'assistant',message:{id:`m-${id}`,role:'assistant',content:[{type:'tool_use',id,name,input:{}}]}});
const added=(id,text)=>({type:'attachment',attachment:{type:'hook_additional_context',hookName:'PreToolUse:Bash',hookEvent:'PreToolUse',toolUseID:id,content:[text]}});
const cancelled=id=>({type:'attachment',attachment:{type:'hook_cancelled',hookName:'PreToolUse:Bash',hookEvent:'PreToolUse',toolUseID:id,timedOut:true,timeoutMs:10000}});
const result=(id,content='ok')=>({type:'user',message:{role:'user',content:[{type:'tool_result',tool_use_id:id,content}]}});
const ctx=output=>output?JSON.parse(output).hookSpecificOutput:{};
const write=(sid,id,file)=>({session_id:sid,cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs'},tool_use_id:id,transcript_path:file});

Then(...nodeTest('a section whose hook was cancelled after marking is given again by the next call; a delivered one is not',undefined,t=>{
 const {file,stateDir,write:w}=setup(t),o={stateDir,probe:()=>({docker:false,workspace:false})};
 const first=editContext(write('s1','t1',file),o);
 assert.deepEqual(first.sections,['precheck','method','implementation']);
 // The Host cancelled the hook at 10 s: the Write ran, no additional context reached the model.
 w([use('t1','Write'),cancelled('t1'),result('t1')]);
 const again=editContext(write('s1','t2',file),o);
 assert.deepEqual(again.sections,['precheck','method','implementation'],'lost: given again');
 // This time it arrived: the next call gives nothing more.
 w([use('t1','Write'),cancelled('t1'),result('t1'),use('t2','Write'),added('t2',ctx(again.output).additionalContext),result('t2')]);
 assert.equal(editContext(write('s1','t3',file),o).output,'');
 // The delivered marker is kept as delivered (no transcript read later).
 const marker=fs.readdirSync(stateDir).find(n=>n.endsWith('.precheck'));
 assert.equal(readMarker(path.join(stateDir,marker)).pending,true,'immutable marker; delivery is established from transcript');
},{mayskip:false}));

Then(...nodeTest('a call still running counts as given; a call never recorded while a later result is counts as lost (review M1)',undefined,t=>{
 const {file,stateDir,write:w}=setup(t),o={stateDir,probe:()=>({docker:false,workspace:false})};
 editContext(write('s2','t1',file),o);
 // t1 not in the transcript yet (still running, or its records not written): a concurrent call does not repeat it.
 assert.equal(editContext(write('s2','t2',file),o).output,'');
 w([use('t1','Write')]);
 assert.equal(editContext(write('s2','t2',file),o).output,'');
 // The Host quit during t1's hook (t1 never recorded), the session went on: a later call's result is in. Lost.
 const later=new Date(Date.now()+5000).toISOString();
 w([use('t0','Write'),{...use('t5','Write'),timestamp:later},{...result('t5'),timestamp:later}]);
 assert.deepEqual(editContext(write('s2','t6',file),o).sections,['precheck','method','implementation']);
},{mayskip:false}));

Then(...nodeTest('a completed call without delivery proof re-shows ordinary guidance',undefined,t=>{
 const {file,stateDir,write:w}=setup(t),o={stateDir,probe:()=>({docker:false,workspace:false})};
 editContext(write('s4','t1',file),o);
 w([use('t1','Write'),result('t1')]);
 assert.ok(editContext(write('s4','t2',file),o).output);
 assert.equal(editContext(write('s4','t3',file),o).output,'');
},{mayskip:false}));

Then(...nodeTest('without a transcript ordinary guidance is re-shown',undefined,t=>{
 const {stateDir}=setup(t),o={stateDir,probe:()=>({docker:false,workspace:false})};
 const input=id=>({session_id:'s3',cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs'},tool_use_id:id});
 assert.ok(editContext(input('t1'),o).output);
 assert.ok(editContext(input('t2'),o).output);
 assert.equal(JSON.parse(pendingContent({tool_use_id:'t1'},'x')).pending,'t1');
},{mayskip:false}));

const bash=(sid,id,command,file)=>({session_id:sid,cwd:'/w',tool_name:'Bash',tool_input:{command},tool_use_id:id,transcript_path:file});
const agent=(sid,id,file)=>({session_id:sid,cwd:'/w',tool_name:'Agent',tool_input:{description:'x',prompt:'y',subagent_type:'general-purpose',model:'opus'},tool_use_id:id,transcript_path:file});

Then(...nodeTest('Codex missing prompt or call notice recovers ordinary display and requires Host confirmation',undefined,t=>{
 const earlier=Date.now()-10_000;
 const rollout=(offset,type,payload)=>({type,timestamp:new Date(earlier+offset).toISOString(),payload});
 const backdate=stateDir=>{
  for(const name of fs.readdirSync(stateDir)){
   const file=path.join(stateDir,name),marker=readMarker(file);
   if(marker?.pending)fs.writeFileSync(file,JSON.stringify({...JSON.parse(marker.raw),at:earlier}));
  }
 };
 const boundary=()=>rollout(5000,'event_msg',{type:'raw_response_completed'});
 const laterOutput=()=>rollout(6000,'response_item',{type:'function_call_output',call_id:'later',output:'ordinary result'});
 for(const origin of ['prompt','tool']){
  const {file,stateDir,write:w}=setup(t),sid=`codex-missing-${origin}`,o={stateDir,env:{}},gated={...bash(sid,'next',`gh pr merge 12 --merge --match-head-commit ${H}`,file),asc_host:'codex'};
  const firstPrompt={session_id:sid,hook_event_name:'UserPromptSubmit',prompt:'mergeの許可について確認する',transcript_path:file,asc_host:'codex'};
  if(origin==='prompt')assert.match(ctx(promptContext(firstPrompt,o)).additionalContext,/許可の段階と範囲/);
  else{
   const first={...gated,tool_use_id:'initial'};
   assert.equal(ruleGate(first,{once:onceGiven(first,stateDir),env:{}}).decision,'deny');
  }
  backdate(stateDir);
  const pending=ruleGate(gated,{once:onceGiven(gated,stateDir),env:{}});
  assert.equal(pending.decision,'deny');
  assert.match(pending.reason,/同じ応答/);
  w([boundary(),laterOutput()]);
  const recovering=ruleGate(gated,{once:onceGiven(gated,stateDir),env:{}});
  assert.equal(recovering.decision,'ask',origin);
  assert.match(recovering.reason,/Hostの通常の確認/);
  assert.match(ctx(promptContext(firstPrompt,o)).additionalContext,/許可の段階と範囲/,origin);
  const pendingAgain=ruleGate(gated,{once:onceGiven(gated,stateDir),env:{}});
  // New notice generation has no proof of delivery; the gate never grants permission from the old generation.
  assert.equal(pendingAgain.decision,'deny');
  assert.match(pendingAgain.reason,/同じ応答/);
 }
 const {file,stateDir,write:w}=setup(t),o={stateDir,probe:()=>({docker:false,workspace:false})};
 const first={...write('codex-missing-ordinary','initial',file),asc_host:'codex'};
 assert.deepEqual(editContext(first,o).sections,['precheck','method','implementation']);
 backdate(stateDir);
 assert.equal(editContext({...first,tool_use_id:'parallel'},o).output,'');
 w([boundary(),laterOutput()]);
 assert.deepEqual(editContext({...first,tool_use_id:'next'},o).sections,['precheck','method','implementation']);
 assert.equal(editContext({...first,tool_use_id:'parallel-next'},o).output,'');
},{mayskip:false}));

Then(...nodeTest('criterion 2: a merge-gate refusal whose hook was cancelled does not let the next gh pr merge through',undefined,t=>{
 const {file,stateDir,write:w}=setup(t),o={stateDir,decision:{env:{},evidenceDir:passedEvidence([[12,H]])}};
 const merge=`gh pr merge 12 --merge --match-head-commit ${H}`;
 const first=ctx(preToolUse(bash('g1','t1',merge,file),o));
 assert.equal(first.permissionDecision,'deny');
 // Cancelled: the Host ran the merge command anyway, and its result holds no rule.
 w([use('t1'),cancelled('t1'),result('t1','merged')]);
 const second=ctx(preToolUse(bash('g1','t2',merge,file),o));
 assert.equal(second.permissionDecision,'deny');
 assert.match(second.permissionDecisionReason,/mergeの許可の規則をこのsessionでまだ示していない/,'the whole rule again, not the short reason');
 // Delivered this time (the refusal's reason is the call's result): the next response's merge runs.
 w([use('t1'),cancelled('t1'),result('t1','merged'),use('t2'),result('t2',`PreToolUse:Bash hook error: ${second.permissionDecisionReason}`),{type:'api-request'}]);
 assert.equal(ctx(preToolUse(bash('g1','t3',merge,file),o)).permissionDecision,undefined);
},{mayskip:false}));

Then(...nodeTest('a competing notice claim keeps a model-selection decision pending',undefined,t=>{
 const {file}=setup(t);
 for(const state of ['pending','delivered','none']){
  let reads=0;
  const once=Object.assign(()=>false,{given:()=>state!=='none',state:()=>reads++===0?'none':state});
  const decision=ruleGate(agent('s','t',file),{once});
  assert.equal(decision.decision,'deny');
  assert.match(decision.reason,/モデル選択の規則/);
  assert.equal(reads,2);
 }
},{mayskip:false}));

Then(...nodeTest('criterion 2: the model gate, and a rule given with an earlier result still pending refuses with the short reason',undefined,t=>{
 const {file,stateDir,write:w}=setup(t),o={stateDir,decision:{env:{}}};
 assert.equal(ctx(preToolUse(agent('a1','t1',file),o)).permissionDecision,'deny');
 w([use('t1','Agent'),cancelled('t1'),result('t1','launched')]);
 const again=ctx(preToolUse(agent('a1','t2',file),o));
 assert.match(again.permissionDecisionReason,/モデル選択の規則をこのsessionでまだ示していない/);
 // t2's call is not over yet (its records not written): a third launch is refused with the short reason.
 const third=ctx(preToolUse(agent('a1','t3',file),o));
 assert.equal(third.permissionDecision,'deny');assert.match(third.permissionDecisionReason,/同じ応答/);
 // gh pr view gives the merge rule with its result; lost (cancelled), then the merge is refused with the whole rule.
 const view=ctx(preToolUse(bash('a2','v1','gh pr view 12',file),o));
 assert.match(view.additionalContext,/許可の段階と範囲/);
 w([use('v1'),cancelled('v1'),result('v1','pr')]);
 const merge=ctx(preToolUse(bash('a2','v2',`gh pr merge 12 --merge --match-head-commit ${H}`,file),{...o,decision:{env:{},evidenceDir:passedEvidence([[12,H]])}}));
 assert.match(merge.permissionDecisionReason,/mergeの許可の規則をこのsessionでまだ示していない/);
},{mayskip:false}));

Then(...nodeTest('review M1 for the gate: a refusal never recorded (the Host quit during the hook) does not refuse every later merge with the short reason',undefined,t=>{
 const {file,stateDir,write:w}=setup(t),o={stateDir,decision:{env:{},evidenceDir:passedEvidence([[12,H]])}};
 const merge=`gh pr merge 12 --merge --match-head-commit ${H}`;
 assert.equal(ctx(preToolUse(bash('r1','t1',merge,file),o)).permissionDecision,'deny');
 const later=new Date(Date.now()+5000).toISOString();
 w([{...use('t5'),timestamp:later},{...result('t5'),timestamp:later}]);
 const again=ctx(preToolUse(bash('r1','t6',merge,file),o));
 assert.match(again.permissionDecisionReason,/mergeの許可の規則をこのsessionでまだ示していない/,'the whole rule again');
},{mayskip:false}));

Then(...nodeTest('a prompt rule: delivered by the prompt hook\'s context, lost when the prompt hook was cancelled',undefined,t=>{
 const {file,stateDir,write:w}=setup(t),o={stateDir,decision:{env:{},evidenceDir:passedEvidence([[12,H]])}};
 const prompt=sid=>({session_id:sid,hook_event_name:'UserPromptSubmit',prompt:'mergeしてよい',transcript_path:file});
 const given=ctx(promptContext(prompt('p1'),{stateDir,env:{}}));
 assert.match(given.additionalContext,/許可の段階と範囲/);
 const later=new Date(Date.now()+5000).toISOString();
 w([{type:'attachment',timestamp:later,attachment:{type:'hook_additional_context',hookEvent:'UserPromptSubmit',hookName:'UserPromptSubmit',toolUseID:'u',content:[given.additionalContext]}},{...use('x1'),timestamp:later}]);
 assert.equal(ctx(preToolUse(bash('p1','m1',`gh pr merge 12 --merge --match-head-commit ${H}`,file),o)).permissionDecision,undefined,'delivered: not refused');
 // Another session: the prompt hook was cancelled, and the model answered.
 promptContext(prompt('p2'),{stateDir,env:{}});
 w([{type:'attachment',timestamp:later,attachment:{type:'hook_cancelled',hookEvent:'UserPromptSubmit',hookName:'UserPromptSubmit',toolUseID:'u2',timedOut:true}},{...use('x2'),timestamp:later}]);
 assert.equal(ctx(preToolUse(bash('p2','m2',`gh pr merge 12 --merge --match-head-commit ${H}`,file),o)).permissionDecision,'deny');
},{mayskip:false}));

Then(...nodeTest('restarted review M1: a prompt rule with no record of the prompt hook yet lets the first gh pr merge through; a cancelled prompt hook refuses it with the whole rule',undefined,t=>{
 const {file,stateDir,write:w}=setup(t),o={stateDir,decision:{env:{},evidenceDir:passedEvidence([[12,H]])}};
 const prompt=sid=>({session_id:sid,hook_event_name:'UserPromptSubmit',prompt:'mergeしてよい',transcript_path:file});
 const merge=sid=>bash(sid,`${sid}-m`,`gh pr merge 12 --merge --match-head-commit ${H}`,file);
 assert.match(ctx(promptContext(prompt('q1'),{stateDir,env:{}})).additionalContext,/許可の段階と範囲/);
 // Neither the prompt hook's context nor an assistant record is written yet.
 w([]);
 assert.equal(ctx(preToolUse(merge('q1'),o)).permissionDecision,'ask');
 promptContext(prompt('q2'),{stateDir,env:{}});
 w([{type:'attachment',timestamp:new Date(Date.now()+5000).toISOString(),attachment:{type:'hook_cancelled',hookEvent:'UserPromptSubmit',hookName:'UserPromptSubmit',toolUseID:'u3',timedOut:true}}]);
 const refused=ctx(preToolUse(merge('q2'),o));
 assert.equal(refused.permissionDecision,'deny');
 assert.match(refused.permissionDecisionReason,/mergeの許可の規則をこのsessionでまだ示していない/);
},{mayskip:false}));

Then(...nodeTest('deliveryOf reads the records of the marker\'s call only',undefined,()=>{
 const m={tool:'t1',pending:true,at:0,probe:'ASCの案内'};
 assert.equal(deliveryOf([],m),'pending');
 assert.equal(deliveryOf([JSON.stringify(added('t9','ASCの案内')),JSON.stringify(result('t9'))],m),'pending','another call');
 assert.equal(deliveryOf([JSON.stringify(added('t1','other text')),JSON.stringify(result('t1'))],m),'unknown','a result without our text and no cancellation: as before (review M2)');
 assert.equal(deliveryOf([JSON.stringify(cancelled('t1')),JSON.stringify(added('t1','x ASCの案内 y'))],m),'delivered','another hook of the call cancelled, ours arrived');
 assert.equal(deliveryOf([JSON.stringify(result('t1',[{type:'text',text:'hook error: ASCの案内'}]))],m),'delivered');
 // Only the end of a long transcript was read and the call is not in it: unknown (counted as delivered, as before).
 assert.equal(deliveryOf([JSON.stringify(result('t9'))],m,{cut:true}),'unknown');
 assert.equal(deliveryOf([JSON.stringify(cancelled('t1'))],m,{cut:true}),'lost');
},{mayskip:false}));

Then(...nodeTest('CodeRabbit: the call is matched by its ids, not by text quoting them; a cut tail infers nothing from a missing call; a removal keeps a newer marker',undefined,t=>{
 const m={tool:'t1',pending:true,at:1000,probe:'ASCの案内'};
 const later=new Date(5000).toISOString();
 // Another call's result quotes t1 (t1 itself never recorded): not seen, so lost.
 const quoting={...result('t5','see toolu t1 in the log'),timestamp:later};
 assert.equal(deliveryOf([JSON.stringify(quoting)],m),'lost');
 // The same in a cut tail: t1's records may be before it.
 assert.equal(deliveryOf([JSON.stringify(quoting)],m,{cut:true}),'unknown');
 // An explicit cancellation is lost even in a cut tail.
 assert.equal(deliveryOf([JSON.stringify(cancelled('t1')),JSON.stringify(quoting)],m,{cut:true}),'lost');
 // removeIfSame: a marker rewritten since the read is kept; the one read is removed; nothing is left aside.
 const {d}=setup(t),file=path.join(d,'marker');
 fs.writeFileSync(file,'new');removeIfSame(file,'old');
 assert.equal(fs.readFileSync(file,'utf8'),'new');
 removeIfSame(file,'new');
 assert.equal(fs.existsSync(file),false);
 assert.deepEqual(fs.readdirSync(d).filter(n=>n.endsWith('.lost')),[]);
},{mayskip:false}));

Then(...nodeTest('third initial review M1: in a transcript over the part read, records before the marker make the part whole',undefined,t=>{
 const {file,stateDir}=setup(t),o={stateDir,decision:{env:{},evidenceDir:passedEvidence([[12,H]])}};
 const merge=(sid,id)=>bash(sid,id,`gh pr merge 12 --merge --match-head-commit ${H}`,file);
 const pad=ts=>JSON.stringify({type:'system',timestamp:ts,content:'x'.repeat(1<<20)});
 const big=(ts,tail)=>fs.writeFileSync(file,[pad(ts),pad(ts),pad(ts),...tail.map(l=>JSON.stringify(l))].join('\n')+'\n');
 const before=new Date(Date.now()-60000).toISOString();
 // (1) Records before the marker in the part read, a later call's result, t1 never recorded: lost, the whole rule again.
 assert.equal(ctx(preToolUse(merge('c1','t1'),o)).permissionDecision,'deny');
 const after=new Date(Date.now()+5000).toISOString();
 big(before,[{...use('t5'),timestamp:after},{...result('t5'),timestamp:after}]);
 assert.ok(fs.statSync(file).size>2<<20);
 assert.match(ctx(preToolUse(merge('c1','t6'),o)).permissionDecisionReason,/mergeの許可の規則をこのsessionでまだ示していない/);
 // (2) Only records after the marker in the part read: t1's may be before it, unknown (as delivered): runs.
 assert.equal(ctx(preToolUse(merge('c2','u1'),o)).permissionDecision,'deny');
 const after2=new Date(Date.now()+5000).toISOString();
 big(after2,[{...use('u5'),timestamp:after2},{...result('u5'),timestamp:after2}]);
 assert.equal(ctx(preToolUse(merge('c2','u6'),o)).permissionDecision,'ask');
 // (3) The marker's call in the part read, not over yet: the calls of the same response are refused with the short reason.
 assert.equal(ctx(preToolUse(merge('c3','v1'),o)).permissionDecision,'deny');
 big(before,[{...use('v1'),timestamp:new Date(Date.now()+5000).toISOString()}]);
 for(const id of ['v2','v3']){const r=ctx(preToolUse(merge('c3',id),o));assert.equal(r.permissionDecision,'deny');assert.match(r.permissionDecisionReason,/同じ応答/);}
},{mayskip:false}));

// The real process: the hook makes its markers, then the Host kills it before taking its output (as at the timeout),
// and the next call's hook (another real process) gives the section again. Two concurrent hooks give it once.
const runHook=(input,env)=>new Promise(resolve=>{
 const p=spawn(process.execPath,[cli,'edit-context','--hook'],{env,stdio:['pipe','pipe','ignore']});
 let out='';p.stdout.on('data',c=>{out+=c;});p.on('close',()=>resolve(out));p.stdin.end(JSON.stringify(input));
});
Then(...nodeTest('a real hook process killed after marking, before its output is taken: the next call gives the section again; concurrent calls give it once',undefined,async t=>{
 const {d,file,write:w}=setup(t),tmp=path.join(d,'tmp');fs.mkdirSync(tmp);
 const env={...process.env,TMPDIR:tmp,ASC_STEP_GUIDANCE:'0'};delete env.CLAUDECODE;
 const dir=path.join(tmp,path.basename(defaultStateDir()));
 const sid='real-1',input=id=>({...write(sid,id,file),hook_event_name:'PreToolUse'});
 // Hold computed hook output at an IPC boundary: markers exist, stdout is still empty.
 const source=`import fs from 'node:fs';import {preToolUse} from ${JSON.stringify(new URL('../src/edit-context.mjs',__origUrl).href)};const output=preToolUse(JSON.parse(fs.readFileSync(0,'utf8')));process.send({ready:true});setInterval(()=>{},1000);`;
 const p=spawn(process.execPath,['--input-type=module','-e',source],{env,stdio:['pipe','pipe','inherit','ipc']});
 let stdout='';p.stdout.on('data',chunk=>{stdout+=chunk;});
 const closed=new Promise(r=>p.on('close',(code,signal)=>r({code,signal})));
 const ready=new Promise((resolve,reject)=>{p.once('message',resolve);p.once('error',reject);});
 p.stdin.end(JSON.stringify(input('t1')));
 await ready;
 assert.equal(stdout,'','output has not been published');
 assert.equal(p.kill('SIGKILL'),true);
 assert.equal((await closed).signal,'SIGKILL');
 const name=fs.readdirSync(dir).find(n=>n.endsWith('.precheck'));
 assert.equal(readMarker(path.join(dir,name)).pending,true,'the marker is pending, not given');
 w([use('t1','Write'),cancelled('t1'),result('t1')]);
 // Two concurrent hooks of the next calls: exactly one gives the section.
 const outs=await Promise.all([runHook(input('t2'),env),runHook(input('t3'),env)]);
 const giving=outs.filter(o=>o.includes('変更前の確認'));
 assert.equal(giving.length,1,'given once by the concurrent hooks');
},{mayskip:false}));

// Only synthetic hook inputs are evaluated: neither subprocess launches an agent or performs external work.
Then(...nodeTest('concurrent notice hooks both keep model selection pending',undefined,async t=>{
 const {d,file}=setup(t),tmp=path.join(d,'tmp');fs.mkdirSync(tmp);
 const env={...process.env,TMPDIR:tmp,ASC_STEP_GUIDANCE:'0'};delete env.CLAUDECODE;
 const inputs=['a','b'].map(id=>({...agent('parallel-notice',id,file),hook_event_name:'PreToolUse'}));
 const outputs=await Promise.all(inputs.map(input=>runHook(input,env)));
 for(const output of outputs)assert.equal(ctx(output).permissionDecision,'deny');
},{mayskip:false}));

// Run the actual notice claim and gate in separate processes, with only synthetic model selection inputs.
// Synchronize the initial observations so the test checks the unsuccessful exclusive claim as well.
Then(...nodeTest('both concurrent gate decisions refuse when only one notice claim succeeds',undefined,async t=>{
 const {d,file,stateDir}=setup(t);
 const guardUrl=new URL('../src/merge-guard.mjs',__origUrl).href;
 const onceUrl=new URL('../src/edit-context.mjs',__origUrl).href;
 const source=`import fs from 'node:fs';
 import path from 'node:path';
 import {ruleGate} from ${JSON.stringify(guardUrl)};
 import {onceGiven} from ${JSON.stringify(onceUrl)};
 const [dir,stateDir,file,id,peer]=process.argv.slice(1);
 const input={session_id:'synthetic-gate',tool_use_id:id,transcript_path:file,
  tool_name:'Agent',tool_input:{model:'synthetic'}};
 const actual=onceGiven(input,stateDir);let first=true,initial,claimed;
 const once=Object.assign((...args)=>{claimed=actual(...args);return claimed;},{
  given:actual.given,source:actual.source,state:rule=>{
   const state=actual.state(rule);
   if(first){first=false;initial=state;
    ${publishSource("path.join(dir,id)","'ready'")};
    // #2427: a wait for a state with the bound for a stuck run (WAIT_BOUND_MS), not a fixed few seconds a loaded machine can
    // pass. #2449: the partner's pid is not known here; a partner that ends first is stopped with this one by the test.
    ${waitSource({file:'path.join(dir,peer)',what:'synthetic claim partner did not arrive'})};
   }
   return state;
  }
 });
 const result=ruleGate(input,{once});
 console.log(JSON.stringify({initial,claimed,decision:result?.decision}));`;
 // #2449: a gate that fails stops its partner, which would otherwise wait for it up to the bound
 const started=[];
 const run=(id,peer)=>new Promise((resolve,reject)=>{
  const p=spawn(process.execPath,['--input-type=module','-e',source,d,stateDir,file,id,peer]);started.push(p);
  let out='',err='';p.stdout.on('data',c=>{out+=c;});p.stderr.on('data',c=>{err+=c;});
  p.on('error',reject);p.on('close',code=>code===0?resolve(JSON.parse(out)):reject(new Error(`synthetic gate exit ${code}: ${err}`)));
 }).catch(error=>{for(const other of started)other.kill('SIGKILL');throw error;});
 const results=await Promise.all([run('first','second'),run('second','first')]);
 assert.deepEqual(results.map(r=>r.initial),['none','none']);
 assert.equal(results.filter(r=>r.claimed===true).length,1);
 assert.equal(results.filter(r=>r.claimed===false).length,1);
 assert.deepEqual(results.map(r=>r.decision),['deny','deny']);
 assert.equal(fs.readdirSync(stateDir).some(name=>name.startsWith('.notice-')),false);
},{mayskip:false}));

Then(...nodeTest('unknown delivery requires Host confirmation on every gated retry without manufacturing proof',undefined,t=>{
 const {stateDir}=setup(t),o={stateDir,decision:{env:{},evidenceDir:passedEvidence([[12,H]])}};
 const merge=id=>bash('unknown-gate',id,`gh pr merge 12 --merge --match-head-commit ${H}`,undefined);
 assert.equal(ctx(preToolUse(merge('u1'),o)).permissionDecision,'deny');
 for(const id of ['u2','u3']){
  const r=ctx(preToolUse(merge(id),o));
  assert.equal(r.permissionDecision,'ask');
  assert.match(r.permissionDecisionReason,/規則の配達を確認できない/);
 }
},{mayskip:false}));

Then(...nodeTest('unknown delivery asks with every rule needed by a combined call',undefined,()=>{
 const once=Object.assign(()=>false,{given:()=>false,state:()=>'unknown'});
 const result=ruleGate({session_id:'combined',tool_use_id:'combined-call',cwd:'/w',tool_name:'Bash',tool_input:{command:`node bin/asc-v05.mjs host-session codex /w --name x --model m --prompt-file p --output-dir o && gh pr merge 12 --merge --match-head-commit ${H}`}},{once,env:{}});
 assert.equal(result.decision,'ask');
 assert.match(result.reason,/許可の段階と範囲/);
 assert.match(result.reason,/モデル/);
},{mayskip:false}));

Then(...nodeTest('safety rules require valid identifiers and storage failures request Host confirmation',undefined,t=>{
 const {stateDir,file}=setup(t),o={stateDir,decision:{env:{}}};
 for(const key of ['session_id','tool_use_id'])for(const value of [undefined,null,'',12]){
  const input={...agent('metadata','call',file),[key]:value};
  assert.equal(ctx(preToolUse(input,o)).permissionDecision,'ask',`${key} ${value}`);
 }
 const link=fs.linkSync;t.after(()=>{fs.linkSync=link;});
 fs.linkSync=()=>{const e=new Error('unavailable');e.code='EACCES';throw e;};
 for(const id of ['a','b'])assert.equal(ctx(preToolUse(agent('storage-failure',id,file),o)).permissionDecision,'ask');
},{mayskip:false}));

Then(...nodeTest('delivery proof is cached for the exact immutable marker and survives bounded transcript loss',undefined,t=>{
 const {file,stateDir,write:w}=setup(t),o={stateDir,probe:()=>({docker:false,workspace:false})};
 const shown=editContext(write('cache-proof','one',file),o);
 w([use('one','Write'),added('one',ctx(shown.output).additionalContext),result('one')]);
 assert.equal(editContext(write('cache-proof','two',file),o).output,'');
 w([]);
 assert.equal(editContext(write('cache-proof','three',file),o).output,'');
},{mayskip:false}));

Then(...nodeTest('read-path notices use delivery state while work facts retain existence semantics',undefined,t=>{
 const {d,file,stateDir,write:w}=setup(t),cwd=path.join(d,'.worktrees','task');fs.mkdirSync(cwd,{recursive:true});
 const tax=path.join(cwd,'tax.mjs');fs.writeFileSync(tax,'export const tax = price * 0.1;');
 const o={stateDir,probe:()=>({docker:false,workspace:false})};
 const base={session_id:'read-retry',cwd,transcript_path:file,tool_name:'Write',tool_input:{file_path:path.join(cwd,'plain.mjs')}};
 const first=editContext({...base,tool_use_id:'base'},o);
 const proof=added('base',ctx(first.output).additionalContext);
 w([use('base','Write'),proof,result('base')]);
 const money=editContext({...base,tool_use_id:'money',tool_input:{file_path:tax}},o);
 assert.ok(money.sections.includes('money'));
 w([use('base','Write'),proof,result('base'),use('money','Write'),result('money')]);
 const read=editContext({...base,tool_use_id:'read',tool_name:'Bash',tool_input:{command:'cat tax.mjs'}},o);
 assert.ok(read.sections.includes('money'),'unconfirmed money notice remains a read candidate');
 assert.ok(!read.sections.includes('precheck'),'proved base notice is retained');
},{mayskip:false}));


Then(...nodeTest('unknown delivery confirmation preserves an existing safety confirmation reason',undefined,t=>{
 const {stateDir,file,write:w}=setup(t),o={stateDir,decision:{env:{}}};
 const command='terraform apply && node bin/asc-v05.mjs host-session codex /w --name x --model m --prompt-file p --output-dir o';
 const first=bash('ask-reasons','one',command,file);
 const safety=toolDecision(first,o.decision);assert.equal(safety.decision,'ask');
 preToolUse(first,o);w([use('one'),result('one')]);
 const output=ctx(preToolUse(bash('ask-reasons','two',command,file),o));
 assert.equal(output.permissionDecision,'ask');
 assert.ok(output.permissionDecisionReason.includes(safety.reason));
 assert.match(output.permissionDecisionReason,/規則の配達を確認できない/);
},{mayskip:false}));

Then(...nodeTest('unknown recovery only retires the observed notice generation',undefined,t=>{
 const {file,stateDir,write:w}=setup(t),o={stateDir,probe:()=>({docker:false,workspace:false})};
 editContext(write('generation','old',file),o);w([use('old','Write'),result('old')]);
 const marker=path.join(stateDir,fs.readdirSync(stateDir).find(n=>n.endsWith('.precheck')));
 const peer={...write('generation','peer',file)};
 const stat=fs.statSync;let injected=false;
 t.after(()=>{fs.statSync=stat;});
 fs.statSync=(target,...args)=>{
  if(target===file&&!injected){injected=true;fs.writeFileSync(marker,pendingContent(peer,'peer notice'));}
  return stat(target,...args);
 };
 const result_=editContext(write('generation','reader',file),o);
 assert.equal(injected,true);
 assert.ok(!result_.sections?.includes('precheck'),'new pending notice is not claimed again');
 assert.equal(readMarker(marker).tool,'peer');
},{mayskip:false}));

Then(...nodeTest('prompt guidance remains visible on storage failure without treating it as delivered',undefined,t=>{
 const {stateDir,file}=setup(t),link=fs.linkSync;t.after(()=>{fs.linkSync=link;});
 fs.linkSync=()=>{const e=new Error('storage unavailable');e.code='EACCES';throw e;};
 const input={session_id:'prompt-failure',hook_event_name:'UserPromptSubmit',prompt:'mergeまで許可します',transcript_path:file};
 for(let n=0;n<2;n++)assert.match(ctx(promptContext(input,{stateDir,env:{}})).additionalContext,/許可の段階と範囲/);
},{mayskip:false}));


Then(...nodeTest('once-notice recovery retains a concurrently published pending generation',undefined,t=>{
 const {file,stateDir,write:w}=setup(t);
 const original=bash('once-generation','old','echo x',file);
 assert.equal(onceGiven(original,stateDir)('custom','notice'),true);
 w([use('old'),result('old')]);
 const marker=path.join(stateDir,fs.readdirSync(stateDir).find(n=>n.endsWith('.once-custom')));
 const peer=bash('once-generation','peer','echo x',file),stat=fs.statSync;let injected=false;
 t.after(()=>{fs.statSync=stat;});
 fs.statSync=(target,...args)=>{if(target===file&&!injected){injected=true;fs.writeFileSync(marker,pendingContent(peer,'notice'));}return stat(target,...args);};
 assert.equal(onceGiven(bash('once-generation','reader','echo x',file),stateDir)('custom','notice'),false);
 assert.equal(injected,true);assert.equal(readMarker(marker).tool,'peer');
},{mayskip:false}));


Then(...nodeTest('record exclusion survives process interruption and advisory guidance still reaches each call',undefined,async t=>{
 const {file,stateDir,write:w}=setup(t),o={stateDir,probe:()=>({docker:false,workspace:false})};
 editContext(write('lock-recovery','old',file),o);w([use('old','Write'),result('old')]);
 const marker=path.join(stateDir,fs.readdirSync(stateDir).find(n=>n.endsWith('.precheck'))),before=fs.readFileSync(marker,'utf8');
 const source=`import {withNoticeLock} from ${JSON.stringify(new URL('../src/notice-delivery.mjs',__origUrl).href)};withNoticeLock(process.argv[1],()=>{process.send('held');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10000);});`;
 const child=spawn(process.execPath,['--input-type=module','-e',source,marker],{stdio:['ignore','ignore','inherit','ipc']});
 const closed=new Promise(resolve=>child.on('close',(code,signal)=>resolve({code,signal})));
 await new Promise((resolve,reject)=>{child.once('message',resolve);child.once('error',reject);});
 assert.throws(()=>publishNotice(marker,'replacement'),{code:'EBUSY'});
 assert.equal(removeIfSame(marker,before),false);
 assert.equal(fs.readFileSync(marker,'utf8'),before);
 assert.equal(child.kill('SIGKILL'),true);assert.equal((await closed).signal,'SIGKILL');
 assert.equal(noticeState(marker,write('lock-recovery','next',file),file),'unknown');
 for(const id of ['next','again'])assert.ok(editContext(write('lock-recovery',id,file),o).sections.includes('precheck'));
 // Explicit maintenance after every writer is stopped, never automatic stale-lock removal.
 fs.unlinkSync(marker+'.notice-lock');
 assert.ok(editContext(write('lock-recovery','recovered',file),o).sections.includes('precheck'));
},{mayskip:false}));

Then(...nodeTest('an interrupted safety-record lock requests user confirmation on every applicable operation',undefined,t=>{
 const {file,stateDir}=setup(t),o={stateDir,decision:{env:{}}};
 assert.equal(ctx(preToolUse(agent('safety-lock','one',file),o)).permissionDecision,'deny');
 const marker=path.join(stateDir,fs.readdirSync(stateDir).find(n=>n.endsWith('.once-model-selection')));
 fs.writeFileSync(marker+'.notice-lock','');
 for(const id of ['two','three'])assert.equal(ctx(preToolUse(agent('safety-lock',id,file),o)).permissionDecision,'ask');
},{mayskip:false}));

Then(...nodeTest('a deterministically released record lock succeeds on the next bounded publication attempt',undefined,t=>{
 const {d}=setup(t),marker=path.join(d,'released-record'),lock=marker+'.notice-lock',link=fs.linkSync;
 fs.writeFileSync(lock,JSON.stringify({pid:process.pid,owner:'synthetic-owner',at:Date.now()}));let attempts=0;
 fs.linkSync=(source,target,...args)=>{
  if(target===lock&&++attempts===3)fs.unlinkSync(lock);
  return link(source,target,...args);
 };
 try{publishNotice(marker,'complete');}finally{fs.linkSync=link;}
 assert.equal(attempts,3);assert.equal(fs.readFileSync(marker,'utf8'),'complete');assert.equal(fs.existsSync(lock),false);
},{mayskip:false}));

Then(...nodeTest('short record contention completes within the bound or retries after the owner releases',undefined,async t=>{
 const {d}=setup(t),marker=path.join(d,'short-record');
 const source=`import {withNoticeLock} from ${JSON.stringify(new URL('../src/notice-delivery.mjs',__origUrl).href)};withNoticeLock(process.argv[1],()=>{process.send('held');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,15);});`;
 const child=spawn(process.execPath,['--input-type=module','-e',source,marker],{stdio:['ignore','ignore','inherit','ipc']});
 const closed=new Promise(resolve=>child.on('close',resolve));
 await new Promise((resolve,reject)=>{child.once('message',resolve);child.once('error',reject);});
 let busy=false;
 try{publishNotice(marker,'complete');}catch(error){assert.equal(error.code,'EBUSY');busy=true;assert.equal(fs.existsSync(marker),false);}
 assert.equal(await closed,0);
 if(busy)publishNotice(marker,'complete');
 assert.equal(fs.readFileSync(marker,'utf8'),'complete');
 assert.equal(fs.existsSync(marker+'.notice-lock'),false);
},{mayskip:false}));

Then(...nodeTest('retiring an old generation never exposes a newer generation to a third publisher',undefined,t=>{
 const {d}=setup(t),marker=path.join(d,'generation-record');publishNotice(marker,'new');
 const read=fs.readFileSync;let checked=false;
 t.after(()=>{fs.readFileSync=read;});
 fs.readFileSync=(target,...args)=>{
  if(target===marker&&!checked){checked=true;assert.equal(fs.existsSync(marker),true);assert.throws(()=>publishNotice(marker,'third'),{code:'EBUSY'});}
  return read(target,...args);
 };
 assert.equal(removeIfSame(marker,'old'),false);
 assert.equal(checked,true);assert.equal(read(marker,'utf8'),'new');
},{mayskip:false}));

Then(...nodeTest('each publication has a distinct generation even with identical call and clock',undefined,()=>{
 const input={tool_use_id:'same'};
 assert.notEqual(JSON.parse(pendingContent(input,'notice')).generation,JSON.parse(pendingContent(input,'notice')).generation);
},{mayskip:false}));

Then(...nodeTest('delivery classification cannot use proof for an observed generation after replacement',undefined,t=>{
 const {d}=setup(t),marker=path.join(d,'observed-generation');
 publishNotice(marker,JSON.stringify({delivered:'old'}));const observed=readMarker(marker);
 assert.equal(removeIfSame(marker,observed.raw),true);
 publishNotice(marker,pendingContent({tool_use_id:'new'},'notice'));
 assert.equal(noticeState(marker,{tool_use_id:'reader'},null,observed),'unknown');
 assert.equal(readMarker(marker).tool,'new');
},{mayskip:false}));

Then(...nodeTest('ordinary unknown guidance remains eligible when a short lock releases at timeout',undefined,t=>{
 const {file,stateDir,write:w}=setup(t),o={stateDir,probe:()=>({docker:false,workspace:false})};
 editContext(write('release-boundary','old',file),o);w([use('old','Write'),result('old')]);
 const marker=path.join(stateDir,fs.readdirSync(stateDir).find(n=>n.endsWith('.precheck'))),lock=marker+'.notice-lock';
 fs.writeFileSync(lock,'');const link=fs.linkSync;let attempts=0;
 t.after(()=>{fs.linkSync=link;});
 fs.linkSync=(from,target)=>{if(target===lock&&++attempts===9){fs.unlinkSync(lock);const e=new Error('previous contention');e.code='EEXIST';throw e;}return link(from,target);};
 const result_=editContext(write('release-boundary','next',file),o);
 assert.ok(attempts>=9);assert.ok(result_.sections.includes('precheck'));
},{mayskip:false}));

Then(...nodeTest('a stalled lock is uncertainty even when its recorded PID is alive',undefined,t=>{
 const {d}=setup(t),marker=path.join(d,'stalled-record');
 publishNotice(marker,pendingContent({tool_use_id:'old'},'notice'));
 fs.writeFileSync(marker+'.notice-lock',JSON.stringify({pid:process.pid,owner:'stalled',at:Date.now()-5000}));
 assert.equal(noticeState(marker,{tool_use_id:'next'},null),'unknown');
 assert.equal(fs.existsSync(marker+'.notice-lock'),true,'age never authorizes automatic lock removal');
},{mayskip:false}));

Then(...nodeTest('safety gate keeps the delivery source from its classified generation',undefined,t=>{
 const {file,stateDir,write:w}=setup(t),first=agent('bound-source','one',file),o={stateDir,decision:{env:{}}};
 const shown=ctx(preToolUse(first,o));w([use('one','Agent'),result('one',shown.permissionDecisionReason)]);
 const current=agent('bound-source','two',file),once=onceGiven(current,stateDir),state=once.state;
 const marker=path.join(stateDir,fs.readdirSync(stateDir).find(n=>n.endsWith('.once-model-selection'))),read=fs.readFileSync;let replaced=false;
 t.after(()=>{fs.readFileSync=read;});
 once.state=id=>{const outcome=state(id);if(outcome==='delivered'&&!replaced){fs.writeFileSync(marker,pendingContent({...current,tool_use_id:'new-generation'},'notice'));replaced=true;}return outcome;};
 fs.readFileSync=(target,...args)=>{if(replaced&&target===marker){const e=new Error('unreadable replacement');e.code='EIO';throw e;}return read(target,...args);};
 const outcome=ruleGate(current,{once,env:{},sameResponse:source=>{assert.equal(source,'one');return true;}});
 assert.equal(replaced,true);assert.equal(outcome.decision,'deny');
 assert.equal(once.source('model-selection'),'one');
},{mayskip:false}));

Then(...nodeTest('unreadable unknown once-notice preserves its bytes and repeats normal prompt and operation guidance',undefined,t=>{
 const {file,stateDir}=setup(t),input={session_id:'unreadable-once',hook_event_name:'UserPromptSubmit',prompt:'mergeまで許可します',transcript_path:file};
 assert.ok(promptContext(input,{stateDir,env:{}}));
 const marker=path.join(stateDir,fs.readdirSync(stateDir).find(n=>n.endsWith('.once-merge-grant'))),read=fs.readFileSync,before=read(marker,'utf8');
 t.after(()=>{fs.readFileSync=read;});
 fs.readFileSync=(target,...args)=>{if(target===marker){const e=new Error('unreadable notice');e.code='EIO';throw e;}return read(target,...args);};
 for(let n=0;n<2;n++)assert.match(ctx(promptContext(input,{stateDir,env:{}})).additionalContext,/許可の段階と範囲/);
 const output=ctx(preToolUse(bash('unreadable-once','view','gh pr view 12',file),{stateDir,decision:{env:{}}}));
 assert.match(output.additionalContext,/許可の段階と範囲/);
 assert.equal(read(marker,'utf8'),before,'unreadable existing notice was not deleted or overwritten');
},{mayskip:false}));

Then(...nodeTest('retirement after EEXIST preserves display for missing state in shared, prompt and operation callers',undefined,t=>{
 for(const caller of ['shared','prompt','operation']){
  const {file,stateDir,write:w}=setup(t),sid=`retired-${caller}`,old=bash(sid,'old','echo x',file);
  assert.equal(onceGiven(old,stateDir)('merge-grant','notice'),true);
  w([use('old'),cancelled('old'),result('old')]);
  const marker=path.join(stateDir,fs.readdirSync(stateDir).find(n=>n.endsWith('.once-merge-grant'))),before=fs.readFileSync(marker,'utf8');
  const read=fs.readFileSync,link=fs.linkSync,unlink=fs.unlinkSync;let unreadable=true,failed=false,retired=false;
  try{
   fs.readFileSync=(target,...args)=>{if(target===marker&&unreadable){const e=new Error('temporary read failure');e.code='EIO';throw e;}return read(target,...args);};
   fs.linkSync=(from,target)=>{try{return link(from,target);}catch(error){if(target===marker&&error.code==='EEXIST')failed=true;throw error;}};
   fs.unlinkSync=(target,...args)=>{
    const result_=unlink(target,...args);
    if(target===marker+'.notice-lock'&&failed){failed=false;unreadable=false;retired=removeIfSame(marker,before);}
    return result_;
   };
   if(caller==='shared')assert.equal(onceGiven(bash(sid,'next','echo x',file),stateDir)('merge-grant','notice'),null);
   if(caller==='prompt')assert.match(ctx(promptContext({session_id:sid,hook_event_name:'UserPromptSubmit',prompt:'mergeまで許可します',transcript_path:file},{stateDir,env:{}})).additionalContext,/許可の段階と範囲/);
   if(caller==='operation')assert.match(ctx(preToolUse(bash(sid,'next','gh pr view 12',file),{stateDir,decision:{env:{}}})).additionalContext,/許可の段階と範囲/);
   assert.equal(retired,true,caller);assert.equal(fs.existsSync(marker),false,'retired notice is not misreported as delivered');
  }finally{fs.readFileSync=read;fs.linkSync=link;fs.unlinkSync=unlink;}
 }
},{mayskip:false}));

Then(...nodeTest('shared once-notice suppresses only confirmed pending or delivered records',undefined,t=>{
 const {file,stateDir}=setup(t),input=bash('suppression-partitions','call','echo x',file),once=onceGiven(input,stateDir);
 assert.equal(once('custom','notice'),true,'missing notice is published');
 assert.equal(once('custom','notice'),false,'pending notice is suppressed');
 const marker=path.join(stateDir,fs.readdirSync(stateDir).find(n=>n.endsWith('.once-custom')));
 fs.writeFileSync(marker,JSON.stringify({delivered:'earlier'}));
 assert.equal(once('custom','notice'),false,'proven delivered notice is suppressed');
 const read=fs.readFileSync;t.after(()=>{fs.readFileSync=read;});
 fs.readFileSync=(target,...args)=>{if(target===marker){const e=new Error('uncertain record');e.code='EIO';throw e;}return read(target,...args);};
 assert.equal(once('custom','notice'),null,'unconfirmed record retains the display fallback');
},{mayskip:false}));

Then(...nodeTest('a normally released lock is not delivery uncertainty authorizing pending-generation retirement',undefined,t=>{
 for(const caller of ['section','once']){
  const {file,stateDir}=setup(t),o={stateDir,probe:()=>({docker:false,workspace:false})},first=write(`released-lock-${caller}`,'first',file);
  if(caller==='section')editContext(first,o);else assert.equal(onceGiven(first,stateDir)('custom','notice'),true);
  const marker=path.join(stateDir,fs.readdirSync(stateDir).find(name=>name.endsWith(caller==='section'?'.precheck':'.once-custom'))),before=fs.readFileSync(marker,'utf8'),read=fs.readFileSync;let injected=false;
  fs.writeFileSync(marker+'.notice-lock',JSON.stringify({pid:process.pid,owner:'released',at:Date.now()}));
  t.after(()=>{fs.readFileSync=read;});
  fs.readFileSync=(target,...args)=>{if(target===marker+'.notice-lock'&&!injected){injected=true;fs.unlinkSync(target);}return read(target,...args);};
  try{
   const next={...first,tool_use_id:'next'};
   if(caller==='section')assert.equal(editContext(next,o).output,'');
   else assert.equal(onceGiven(next,stateDir)('custom','notice'),false);
   assert.equal(injected,true);assert.equal(fs.readFileSync(marker,'utf8'),before,'pending generation stays published');
  }finally{fs.readFileSync=read;}
 }
},{mayskip:false}));

Then(...nodeTest('ordinary claim contention that ends with a pending peer does not duplicate its guidance',undefined,t=>{
 for(const code of ['EBUSY','EEXIST']){
  const {file,stateDir}=setup(t),input=write(`peer-${code}`,'current',file),peer={...input,tool_use_id:'peer'},link=fs.linkSync;let injected=false;
  t.after(()=>{fs.linkSync=link;});
  fs.linkSync=(from,target)=>{
   if(String(target).endsWith('.precheck.notice-lock')&&!injected){
    injected=true;fs.writeFileSync(String(target).slice(0,-'.notice-lock'.length),pendingContent(peer,'peer guidance'));
    const error=new Error('previous contention ended');error.code=code;throw error;
   }
   return link(from,target);
  };
  try{const result_=editContext(input,{stateDir,probe:()=>({docker:false,workspace:false})});assert.equal(injected,true);assert.ok(!result_.sections?.includes('precheck'));}
  finally{fs.linkSync=link;}
 }
},{mayskip:false}));

Then(...nodeTest('notice locks preserve falsy thrown values and release the record lock',undefined,t=>{
 const dir=tempDir('asc-notice-falsy-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'notice');
 for(const value of [null,false,0,undefined]){
  let caught=false;
  try{withNoticeLock(file,()=>{throw value;});}catch(error){caught=true;assert.equal(error,value);}
  assert.equal(caught,true);assert.equal(fs.existsSync(file+'.notice-lock'),false);
 }
},{mayskip:false}));

Then(...nodeTest('retirement receipt distinguishes removed generation from failed lock release',undefined,t=>{
 const dir=tempDir('asc-retirement-receipt-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'notice'),unlink=fs.unlinkSync;fs.writeFileSync(file,'observed');const receipt={};
 fs.unlinkSync=(target,...args)=>{if(target===file+'.notice-lock')throw Object.assign(Error('release'),{code:'EIO'});return unlink(target,...args);};
 try{assert.equal(removeIfSame(file,'observed',receipt),true);}finally{fs.unlinkSync=unlink;}
 assert.equal(receipt.removed,true);assert.equal(receipt.releaseFailed,true);assert.equal(fs.existsSync(file),false);
 assert.equal(noticeState(file,{session_id:'s',tool_use_id:'t'},null),'pending','remaining live lock is not delivery proof');
},{mayskip:false}));

Then(...nodeTest('notice recovery preserves guidance when releasing its own lock fails',undefined,t=>{
 for(const evidence of ['unknown','lost','delivered','pending'])for(const releaseFailed of [false,true]){
  const {file,stateDir,write:w}=setup(t),o={stateDir,probe:()=>({docker:false,workspace:false})},sid=`retirement-${evidence}-${releaseFailed}`;
  const first=editContext(write(sid,'old',file),o);
  const marker=path.join(stateDir,fs.readdirSync(stateDir).find(name=>name.endsWith('.precheck')));
  if(evidence==='unknown')w([use('old','Write'),result('old')]);
  if(evidence==='lost')w([use('old','Write'),cancelled('old'),result('old')]);
  if(evidence==='delivered')w([use('old','Write'),added('old',ctx(first.output).additionalContext),result('old')]);
  const unlink=fs.unlinkSync;
  fs.unlinkSync=(target,...args)=>{
   if(releaseFailed&&target===marker+'.notice-lock')throw Object.assign(Error('release failed'),{code:'EIO'});
   return unlink(target,...args);
  };
  try{
   const next=editContext(write(sid,'next',file),o);
   assert.equal(!!next.sections?.includes('precheck'),releaseFailed||evidence==='unknown'||evidence==='lost',`${evidence}/${releaseFailed}`);
  }finally{fs.unlinkSync=unlink;}
 }
},{mayskip:false}));

Then(...nodeTest('shared notice recovery keeps its own failed release unknown for the rest of the call',undefined,t=>{
 for(const evidence of ['unknown','lost','delivered','pending']){
  const {file,stateDir,write:w}=setup(t),sid=`shared-retirement-${evidence}`;
  assert.equal(onceGiven(write(sid,'old',file),stateDir)('custom','notice'),true);
  const marker=path.join(stateDir,fs.readdirSync(stateDir).find(name=>name.endsWith('.once-custom')));
  if(evidence==='unknown')w([use('old','Write'),result('old')]);
  if(evidence==='lost')w([use('old','Write'),cancelled('old'),result('old')]);
  if(evidence==='delivered')w([use('old','Write'),added('old','notice'),result('old')]);
  const unlink=fs.unlinkSync;
  fs.unlinkSync=(target,...args)=>{
   if(target===marker+'.notice-lock')throw Object.assign(Error('release failed'),{code:'EIO'});
   return unlink(target,...args);
  };
  try{
   const once=onceGiven(write(sid,'next',file),stateDir);
   assert.equal(once('custom','notice'),null,evidence);
   assert.equal(once.state('custom'),'unknown',evidence);
  }finally{fs.unlinkSync=unlink;}
 }
},{mayskip:false}));

Then(...nodeTest('invalid thread metadata never reads parent delivery or already-read evidence',undefined,async t=>{
 const {file,stateDir,write:w}=setup(t),o={stateDir,decision:{env:{}}};
 const parent=agent('identity-parent','parent',file),first=ctx(preToolUse(parent,o));
 w([use('parent','Agent'),added('parent',first.permissionDecisionReason),result('parent'),{type:'api-request'}]);
 assert.equal(ctx(preToolUse({...parent,tool_use_id:'next'},o)).permissionDecision,undefined);
 const {alreadyRead,responseTranscript}=await import('../../../src/edit-context.mjs');let parentReads=0;
 const reads=Object.fromEntries(['readFileSync','statSync','lstatSync','openSync'].map(method=>[method,fs[method]]));
 for(const [method,read] of Object.entries(reads))fs[method]=(target,...args)=>{if(target===file||String(target).startsWith(stateDir+path.sep))parentReads++;return read(target,...args);};
 try{
  for(const agent_id of [17,null,'',false,[],{},undefined,'../parent','line\nbreak','a'.repeat(201)]){
   const invalid={...parent,tool_use_id:'invalid',agent_id};
   assert.equal(ctx(preToolUse(invalid,o)).permissionDecision,'ask');
   assert.equal(onceGiven(invalid,stateDir).state('model-selection'),'unknown');
   assert.equal(alreadyRead(invalid,{stateDir})('parent proof'),false);assert.equal(responseTranscript(invalid).file,null);
   assert.ok(editContext({...write('identity-parent','edit',file),agent_id},{stateDir,probe:()=>({docker:false,workspace:false})}).output);
  }
  assert.equal(parentReads,0);
 }finally{for(const [method,read] of Object.entries(reads))fs[method]=read;}
 assert.equal(ctx(preToolUse({...parent,tool_use_id:'sub',agent_id:'valid-subagent'},o)).permissionDecision,'deny');
},{mayskip:false}));

Then(...nodeTest('CLI-owned merge rules remain pending until actual output and recover on lost or unknown delivery',undefined,async t=>{
 const {actionRules,ACTION_RULES}=await import('../../../src/action-rules.mjs');const {guidanceOf}=await import('../../../src/guidance-section.mjs');const {fileURLToPath}=await import('node:url');
 const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',__origUrl));
 for(const outcome of ['delivered','lost','unknown','empty-result']){
  const {file,stateDir,write:w}=setup(t),o={stateDir,decision:{env:{}}},sid='cli-'+outcome;
  const request={session_id:sid,tool_use_id:'cli',cwd:'/w',transcript_path:file,tool_name:'Bash',tool_input:{command:`node ${cli} merge-check o/r 1 --head`}};
  assert.equal((ctx(preToolUse(request,o)).additionalContext??'').includes(guidanceOf(ACTION_RULES.merge.blocks[0]).text),false,'the CLI owns the merge rule; unrelated CI guidance is retained');
  assert.equal(onceGiven(request,stateDir).state('merge-grant'),'pending','a scheduled CLI is never delivery proof');
  if(outcome==='unknown')fs.rmSync(file);
  else w([use('cli'),...(outcome==='lost'?[cancelled('cli')]:[]),result('cli',outcome==='delivered'?actionRules('merge'):'result without the rule')]);
  const next={...request,tool_use_id:'next'};
  assert.equal(onceGiven(next,stateDir).state('merge-grant'),{delivered:'delivered',lost:'none',unknown:'unknown','empty-result':'unknown'}[outcome]);
  if(outcome==='lost')assert.ok(ctx(preToolUse({...next,tool_input:{command:'gh pr view 1'}},o)).additionalContext);
  if(['unknown','empty-result'].includes(outcome))assert.equal(ruleGate({...next,tool_input:{command:'gh pr merge 1 --match-head-commit '+ 'a'.repeat(40)}},{once:onceGiven(next,stateDir),env:{}}).decision,'ask');
 }
},{mayskip:false}));

Then(...nodeTest('Codex CLI rule text is pending before completion and proven only by its own recorded output',undefined,async t=>{
 const {actionRules}=await import('../../../src/action-rules.mjs');
 const {file,stateDir,write:w}=setup(t),cli=fileURLToPath(new URL('../bin/asc-v05.mjs',__origUrl));
 const request={asc_host:'codex',session_id:'codex-cli',tool_use_id:'cli',cwd:'/w',transcript_path:file,tool_name:'Bash',tool_input:{command:`node ${cli} merge-check o/r 1 --head`}};
 preToolUse(request,{stateDir,decision:{env:{}}});assert.equal(onceGiven(request,stateDir).state('merge-grant'),'pending');
 const timestamp=new Date().toISOString();
 w([{type:'response_item',timestamp,payload:{type:'function_call',call_id:'cli'}},{type:'response_item',timestamp,payload:{type:'function_call_output',call_id:'cli',output:actionRules('merge')}}]);
 assert.equal(onceGiven({...request,tool_use_id:'next'},stateDir).state('merge-grant'),'delivered');
},{mayskip:false}));
