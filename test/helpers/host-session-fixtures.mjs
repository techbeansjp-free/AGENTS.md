// The shared setup of the test_host_session test files, moved unchanged from test_host_session.mjs when it was split.
import {tempDir} from './temp-dir.mjs';
import {writeNodeExecutable} from './node-executable.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {REVIEW_AGENT_PATH,reviewAgentBytes} from '../../src/project-assets.mjs';
import {runHostSession,codexReviewProfileArguments,codexReviewReadablePaths} from '../../src/host-session.mjs';
import {codexRuntimeRoots} from '../../src/codex-runtime.mjs';
// The summary line quotes a path that holds a space as JSON does (hostSessionSummary); the temporary directory may.
export const summaryValue=text=>/\s/.test(text)?JSON.stringify(text):text;

// #2254: a run inside a parent Codex sandbox inherits CODEX_SANDBOX, which changes the diagnosed cause; tests set it themselves.
delete process.env.CODEX_SANDBOX;

/** The profile host-session must pass for a native fake Codex at `executable`. */
export function expectedProfile(executable,targetDirectory,gitCommonDir,profile){
 return codexReviewProfileArguments({profile,targetDirectory,providerRoots:codexRuntimeRoots(executable),node:fs.realpathSync(process.execPath),readablePaths:codexReviewReadablePaths({gitCommonDir})});
}

/** Options of the fake Claude Code `--help`; the old version lacks --restricted. The fake prints the whole help only to a
 * regular file and cuts it before --restricted on a pipe, as a real Claude Code can exit before a pipe takes it all (#2029). */
export function claudeHelp(mode){
 return ['-n, --name <name>','--no-session-persistence','--tools <tools>','--permission-mode <mode>','--strict-mcp-config','--settings <file-or-json>','--session-id <uuid>','--append-system-prompt <prompt>',...(mode==='old-version'?[]:['--restricted'])].map(line=>'  '+line).join('\n');
}
/** How the fake Claude Code's result says the run ended: the fields `claude -p --output-format json` 2.1.336 returned
 * for a finished reply, a refusal that still carries review text, or an error result cut at its output limit, which
 * 2.1.336 returned with exit 1 (#2086). */
export function claudeEnding(mode){
 if(mode==='cut-error')return {subtype:'success',is_error:true,stop_reason:'max_tokens',terminal_reason:'api_error'};
 return {subtype:'success',stop_reason:mode==='refusal'?'refusal':'end_turn',terminal_reason:'completed'};
}
export function fixture(t,host,mode='success'){
 const root=tempDir('asc-session-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const executable=path.join(root,'host');
 const mutation=`async function mutate(){if(fs.existsSync(${JSON.stringify(path.join(root,'mutate.json'))})){const change=JSON.parse(fs.readFileSync(${JSON.stringify(path.join(root,'mutate.json'))}));const {spawnSync}=await import('node:child_process');spawnSync('git',['-C',change.target,'update-ref','HEAD',change.head],{encoding:'utf8'});}
if(fs.existsSync(${JSON.stringify(path.join(root,'touch.json'))})){const touch=JSON.parse(fs.readFileSync(${JSON.stringify(path.join(root,'touch.json'))}));fs.writeFileSync(touch.file,touch.text);}
if(fs.existsSync(${JSON.stringify(path.join(root,'status-dir'))})){const status=fs.readFileSync(${JSON.stringify(path.join(root,'status-dir'))},'utf8');if(!fs.statSync(status).isDirectory()){fs.rmSync(status);fs.mkdirSync(status);}}}
if(${JSON.stringify(mode)}!=='rename-mutate')await mutate();`;
 const body=host==='claude'?`
 const args=process.argv.slice(2);const value=k=>args[args.indexOf(k)+1];
 fs.appendFileSync(${JSON.stringify(path.join(root,'calls'))},JSON.stringify(args)+'\\n');
 fs.appendFileSync(${JSON.stringify(path.join(root,'cwd'))},process.cwd()+'\\n');
 if(${JSON.stringify(mode)}==='unknown-option'){process.stderr.write("error: unknown option '--strict-mcp-config'\\n");process.exit(1);}
 let input='';process.stdin.on('data',d=>{input+=d;});process.stdin.on('end',async()=>{
 if(!args.includes('--resume'))fs.appendFileSync(${JSON.stringify(path.join(root,'input'))},input);
 if(${JSON.stringify(mode)}==='not-logged-in'){console.log(JSON.stringify({type:'result',session_id:value('--session-id'),is_error:true,result:'Not logged in · Please run /login'}));process.exit(1);}
 if(${JSON.stringify(mode)}==='killed')process.kill(process.pid,'SIGKILL');
 if(args.includes('--resume')&&!input.startsWith('/rename')&&fs.existsSync(${JSON.stringify(path.join(root,'fill.txt'))})){fs.appendFileSync(${JSON.stringify(path.join(root,'fill-input'))},input);console.log(JSON.stringify({type:'result',session_id:value('--resume'),is_error:false,result:fs.readFileSync(${JSON.stringify(path.join(root,'fill.txt'))},'utf8'),subtype:'success',stop_reason:'end_turn',terminal_reason:'completed'}));process.exit(0);}
 if(args.includes('--resume')){fs.appendFileSync(${JSON.stringify(path.join(root,'rename-input'))},input);if(${JSON.stringify(mode)}==='rename-mutate')await mutate();if(${JSON.stringify(mode)}==='rename-json-error'){console.log(JSON.stringify({type:'result',is_error:true,num_turns:0,result:'rename refused'}));process.exit(0);}if(${JSON.stringify(mode)}==='rename-local'){console.log(JSON.stringify({type:'result',is_error:false,num_turns:0,local_command:'rename',result:'Session renamed'}));process.exit(0);}console.log('RENAME ONLY');process.exit(${mode==='rename-fail'?9:0});}
 console.log(JSON.stringify({type:'result',session_id:value('--session-id'),is_error:false,result:${mode==='empty'?"''":`(fs.existsSync(${JSON.stringify(path.join(root,'review.txt'))})?fs.readFileSync(${JSON.stringify(path.join(root,'review.txt'))},'utf8'):'ORIGINAL REVIEW')`},...${JSON.stringify(claudeEnding(mode))},modelUsage:{['resolved-'+value('--model')]:{outputTokens:4}}}));
 process.exit(${mode==='run-fail'?3:mode==='cut-error'?1:0});});
 `:`
 import {createInterface} from 'node:readline';
 process.on('SIGTERM',()=>{process.stderr.write('shutdown diagnostic\\n',()=>process.exit(0));});
 fs.appendFileSync(${JSON.stringify(path.join(root,'cwd'))},process.cwd()+'\\n');
 fs.appendFileSync(${JSON.stringify(path.join(root,'argv'))},JSON.stringify(process.argv.slice(2))+'\\n');
 fs.appendFileSync(${JSON.stringify(path.join(root,'script'))},process.argv[1]+'\\n');
 // #2254: the two lines a child app-server printed in a parent Codex workspace-write sandbox (codex-cli 0.171.0).
 if(${JSON.stringify(mode)}==='sandbox-closed'){fs.writeSync(2,'WARNING: proceeding, even though we could not create PATH aliases: Operation not permitted (os error 1)\\nError: Operation not permitted (os error 1)\\n');process.exit(1);}
 let names=0;
 const send=m=>console.log(JSON.stringify(m));
 createInterface({input:process.stdin}).on('line',async line=>{
 const m=JSON.parse(line);fs.appendFileSync(${JSON.stringify(path.join(root,'calls'))},line+'\\n');
 if(m.method==='initialized')return;
 if(m.method==='initialize')return send({id:m.id,result:{}});
 if(m.method==='thread/start')return send({id:m.id,result:{thread:{id:'thread-owned'},...(${JSON.stringify(mode)}==='no-profile'?{}:{activePermissionProfile:{id:${JSON.stringify(mode)}==='other-profile'?':read-only':m.params.permissions,extends:${JSON.stringify(mode)}==='extended-profile'?':workspace':null}})}});
 if(m.method==='thread/name/set'){
 names++;if(names===2&&${JSON.stringify(mode)}==='rename-mutate')await mutate();if(${JSON.stringify(mode)}==='start-name-fail'||(${JSON.stringify(mode)}==='rename-fail'&&names===2))return send({id:m.id,error:{message:'name unavailable'}});
 return send({id:m.id,result:{}});}
 if(m.method==='turn/start'){
 send({id:m.id,result:{turn:{id:'turn-owned'}}});
 send({method:'item/completed',params:{threadId:'thread-owned',item:{type:'agentMessage',text:${mode==='empty'?"''":`(fs.existsSync(${JSON.stringify(path.join(root,'review.txt'))})?fs.readFileSync(${JSON.stringify(path.join(root,'review.txt'))},'utf8'):'ORIGINAL REVIEW')`}}}});
 if(${JSON.stringify(mode)}==='timeout')return;
 send({method:'turn/completed',params:{threadId:'unrelated',turn:{id:'turn-other',status:'completed'}}});
 return send({method:'turn/completed',params:{threadId:'thread-owned',turn:{id:'turn-owned',status:${JSON.stringify(mode==='run-fail'?'failed':'completed')}}}});}
 });`;
 writeNodeExecutable(executable,`import fs from 'node:fs';\n${host==='codex'?"if(process.argv.includes('--version')){console.log('codex-cli 0.171.0');process.exit(0);}\n":`if(process.argv.includes('--help')){const help=${JSON.stringify(claudeHelp(mode))};console.log(fs.fstatSync(1).isFile()?help:help.split('--restricted')[0]);process.exit(0);}\nif(process.argv[2]==='auth'){if(!process.argv.includes('--json')){process.exit(2);}if(${JSON.stringify(mode)}==='auth-garbled'){console.log('not json');process.exit(1);}const out=${JSON.stringify(mode==='logged-out'?{loggedIn:false,authMethod:'none',apiProvider:'firstParty'}:mode==='no-provider-out'?{loggedIn:false,authMethod:'none'}:mode==='bedrock-out'?{loggedIn:false,authMethod:'none',apiProvider:'bedrock'}:{loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty'})};console.log(JSON.stringify(out));process.exit(out.loggedIn?0:1);}\n`}${mutation}\nfs.appendFileSync(${JSON.stringify(path.join(root,'env'))},JSON.stringify({git:Object.keys(process.env).filter(k=>/^GIT_/i.test(k)),sentinel:process.env.ASC_TEST_SENTINEL})+'\\n');\n${body}`,0o700);
 const promptFile=path.join(root,'request.txt');fs.writeFileSync(promptFile,'Review the specified worktree.');
 // #1977: only the timeout mode tests the deadline. Elsewhere the timeout only stops a hung fake, because macOS
 // spends up to seconds on the first run of a newly written executable and a short deadline killed healthy runs.
 // 60s matches the cap that host-session puts on each Codex RPC and on the Claude rename.
 return {root,options:{host,cwd:root,model:host==='claude'?'opus':'test-model',name:'1644 日本語 $literal',promptFile,outputDir:path.join(root,'result'),executable,ephemeral:false,reviewContextLimits:{timeMs:120000},timeout:mode==='timeout'?2000:60000}};
}

// The test identity and config for every git call, also one expected to fail (a conflicting merge): without them a runner
// with no global identity (Linux CI: no email to detect) stops the merge before it starts, and the conflict never happens.
export function gitRun(cwd,...args){
 return spawnSync('git',['-c','user.name=ASC Test','-c','user.email=test@example.invalid','-c','core.hooksPath=/dev/null',...args],{cwd,encoding:'utf8',env:{...process.env,GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',GIT_CONFIG_NOSYSTEM:'1'}});
}
export function git(cwd,...args){
 const result=gitRun(cwd,...args);
 assert.equal(result.status,0,result.stderr);return result.stdout.trim();
}
// A merge that must stop on a conflict, not on anything else: MERGE_HEAD is there afterwards.
export function conflictingMerge(cwd,branch,message){
 const result=gitRun(cwd,'merge','--no-edit',branch);
 assert.notEqual(result.status,0,message);
 assert.equal(gitRun(cwd,'rev-parse','-q','--verify','MERGE_HEAD').status,0,`${message}: the merge is in progress\n${result.stdout}${result.stderr}`);
}
export function linkedTarget(root){
 const primary=path.join(root,'primary 日本語'),target=path.join(root,'outside worktree');fs.mkdirSync(primary);
 git(primary,'init');fs.writeFileSync(path.join(primary,'marker.txt'),'PRIMARY');git(primary,'add','marker.txt');git(primary,'commit','-m','primary');
 git(primary,'worktree','add','-b','review-target',target);
 fs.writeFileSync(path.join(target,'marker.txt'),'TARGET');git(target,'commit','-am','target');
 return {primary:fs.realpathSync(primary),target:fs.realpathSync(target),head:git(target,'rev-parse','HEAD')};
}

// The diff is attached because a Reviewer limited to Read/Glob/Grep cannot run git; its hash binds what was reviewed.
export function changedTarget(root){
 const linked=linkedTarget(root),{primary,target}=linked;
 fs.writeFileSync(path.join(target,'marker.txt'),'UNCOMMITTED');fs.writeFileSync(path.join(target,'new file.txt'),'UNTRACKED');
 fs.writeFileSync(path.join(target,'.gitignore'),'ignored.txt\n');fs.writeFileSync(path.join(target,'ignored.txt'),'IGNORED');
 return {...linked,base:git(primary,'rev-parse','HEAD')};
}

// The subagent route uses only the distributed definition; the CLI checks it and writes the request with the diff.
export function subagentFixture(t){
 const {root,options}=fixture(t,'claude');const changed=changedTarget(root);
 const configDirectory=path.join(root,'claude-config');fs.mkdirSync(configDirectory);
 const opts={host:'claude-subagent',cwd:changed.target,name:options.name,promptFile:options.promptFile,outputDir:options.outputDir,diffBase:changed.base,diffPaths:[],ephemeral:false,timeout:900000,parentCwd:changed.primary,configDirectory};
 const definition=dir=>path.join(dir,REVIEW_AGENT_PATH);
 const install=(dir,bytes=reviewAgentBytes())=>{fs.mkdirSync(path.dirname(definition(dir)),{recursive:true});fs.writeFileSync(definition(dir),bytes);};
 return {root,options:opts,...changed,configDirectory,definition,install};
}

// Completion copies the subagent's own response from Claude Code's record; the parent's transcription is never used.
// Claude Code adds known shapes of its own (#2193): a SubagentHandback reminder after the request with the final report
// in that tool's call, and a call to a tool the agent lacks, refused and never run. `rejected` names such calls,
// `handback` uses the report shape (true, or {reminder,result,isMeta,rowSource} to vary it).
export const HANDBACK_REMINDER='<system-reminder>\nYour final report is delivered through SubagentHandback: when your work is complete, call SubagentHandback({message: <your full report>}). The call ends your run, so make it your last step. Only a SubagentHandback call reaches your caller as your result; plain text you write at the end is not delivered.\n</system-reminder>';
export const unavailable=name=>`Error: No such tool available: ${name}. ${name} is not among the tools available here. Continue with the tools you have.`;
export function subagentRecord(f,prepared,{agentId='a0123456789abcdef',agentType='asc-independent-reviewer',tools=['Read'],prompt=`${prepared.request} を読んで従う`,cwd=f.primary,finished=true,text='SUBAGENT REVIEW',stop='end_turn',rejected=[],handback=false}={}){
 const dir=path.join(f.configDirectory,'projects','-p',`session-${agentId}`,'subagents');fs.mkdirSync(dir,{recursive:true});
 const time=new Date(Date.parse(prepared.startedAt)+1000).toISOString(),base={agentId,isSidechain:true,cwd,sessionId:'s'};
 const lines=[{...base,type:'user',timestamp:time,message:{role:'user',content:prompt}}];
 const hb=handback===true?{}:handback||null;
 if(hb&&hb.reminder!==null)lines.push({...base,type:'user',timestamp:time,isMeta:'isMeta' in hb?hb.isMeta:true,rowSource:'rowSource' in hb?hb.rowSource:'harness',message:{role:'user',content:hb.reminder??HANDBACK_REMINDER}});
 rejected.forEach((name,i)=>{
  lines.push({...base,type:'assistant',timestamp:time,message:{id:`r${i}`,model:'m',stop_reason:'tool_use',content:[{type:'tool_use',id:`x${i}`,name,input:{command:'git rev-parse HEAD'}}]}});
  lines.push({...base,type:'user',timestamp:time,toolUseResult:unavailable(name),message:{role:'user',content:[{type:'tool_result',tool_use_id:`x${i}`,is_error:true,content:`<tool_use_error>${unavailable(name)}</tool_use_error>`}]}});
 });
 tools.forEach((name,i)=>{
  lines.push({...base,type:'assistant',timestamp:time,message:{id:`m${i}`,model:'m',stop_reason:'tool_use',content:[{type:'tool_use',id:`t${i}`,name,input:{file_path:name==='Read'&&i===0?prepared.request:'x'}}]}});
  lines.push({...base,type:'user',timestamp:time,message:{role:'user',content:[{type:'tool_result',tool_use_id:`t${i}`,content:'ok'}]}});
 });
 if(hb){
  lines.push({...base,type:'assistant',timestamp:time,message:{id:'final',model:'m',stop_reason:'tool_use',content:[{type:'tool_use',id:'h',name:'SubagentHandback',input:{message:text}}]}});
  lines.push({...base,type:'user',timestamp:time,toolUseResult:hb.result??{success:true,message:'Report delivered to your caller.'},message:{role:'user',content:[{type:'tool_result',tool_use_id:'h',content:[{type:'text',text:JSON.stringify(hb.result??{success:true,message:'Report delivered to your caller.'})}]}]}});
 }else lines.push({...base,type:'assistant',timestamp:time,message:{id:'final',model:'m',stop_reason:stop,content:[{type:'text',text}]}});
 fs.writeFileSync(path.join(dir,`agent-${agentId}.jsonl`),lines.map(line=>JSON.stringify(line)).join('\n')+'\n');
 fs.writeFileSync(path.join(dir,`agent-${agentId}.meta.json`),JSON.stringify({agentType,finished}));
 return agentId;
}

// Review evidence and re-checks (review.md「重要度別の是正と再レビュー」): the verdict line goes into status.json, and
// --previous-review continues a completed review with its findings and the remediation diff since its HEAD.
export const sha=data=>createHash('sha256').update(data).digest('hex');
export function recheckFixture(t,host='claude'){
 const f=fixture(t,host);const linked=linkedTarget(f.root);
 const branch=git(linked.primary,'rev-parse','--abbrev-ref','HEAD');
 let n=0;
 const review=async(text,extra={})=>{
  fs.writeFileSync(path.join(f.root,'review.txt'),text);
  const outputDir=path.join(f.root,`review-${++n}`);
  const result=await runHostSession({...f.options,cwd:linked.target,diffPaths:[],previousReviews:[],outputDir,...extra});
  // #2315: a review host-session split has its index (split.json) in place of status.json.
  return {result,outputDir,status:JSON.parse(fs.readFileSync(path.join(outputDir,fs.existsSync(path.join(outputDir,'status.json'))?'status.json':'split.json'),'utf8')),sent:host==='claude'?fs.readFileSync(path.join(f.root,'input'),'utf8').split('Review the specified worktree.').at(-1):null};
 };
 const commit=(file,text,message='fix')=>{fs.writeFileSync(path.join(linked.target,file),text);git(linked.target,'add',file);git(linked.target,'commit','-m',message);return git(linked.target,'rev-parse','HEAD');};
 return {...f,...linked,branch,review,commit};
}
// #2179 (v0.5.408 bench): 2 of 20 parents launched a re-check on a commit whose tests failed. Before a re-check ASC runs
// the declared testCommand once at HEAD; a failure stops before any output and uses no round.
export function gateFixture(t,host='claude'){
 const f=recheckFixture(t,host),log=path.join(f.root,'gate.log');
 fs.mkdirSync(path.join(f.target,'.agent-skill-chain'));
 f.commit('check.mjs',`import fs from 'node:fs';
fs.appendFileSync(process.argv[2],'run\\n');
const mode=fs.readFileSync('mode.txt','utf8').trim();
if(mode==='slow')setTimeout(()=>{},60000);
else if(mode==='slow-untracked'){fs.writeFileSync('report.out','x');setTimeout(()=>{},60000);}
else if(mode==='untracked')fs.writeFileSync('report.out','x');
else if(mode==='tracked')fs.writeFileSync('marker.txt','CHANGED BY TEST\\n');
else if(mode!=='pass'){console.log('first line');console.error('marker is '+mode);process.exit(1);}
`);
 f.commit('mode.txt','pass\n');
 f.commit('.agent-skill-chain/light-path.json',JSON.stringify({enabled:false,testCommand:['node','check.mjs',log]}));
 const runs=()=>fs.existsSync(log)?fs.readFileSync(log,'utf8').split('\n').filter(Boolean).length:0;
 const launches=()=>fs.existsSync(path.join(f.root,'input'))?fs.readFileSync(path.join(f.root,'input'),'utf8').split('Review the specified worktree.').length-1:0;
 return {...f,log,runs,launches};
}
export const CLEAN='ok\nASC-REVIEW high=0 medium=0 low=0\n';
// The base changes shared.txt (which the PR changed too: a conflict) and base.txt (a clean base change); the PR resolves by hand.
export function conflictMerge(f,baseText='BASE VERSION\n',resolved='PR AND BASE\n'){
 fs.writeFileSync(path.join(f.primary,'shared.txt'),baseText);fs.writeFileSync(path.join(f.primary,'base.txt'),`BASE ONLY ${baseText}`);
 git(f.primary,'add','shared.txt','base.txt');git(f.primary,'commit','-m','base');
 conflictingMerge(f.target,f.branch,'The merge conflicts on shared.txt');
 fs.writeFileSync(path.join(f.target,'shared.txt'),resolved);git(f.target,'add','shared.txt','base.txt');git(f.target,'commit','--no-edit');
 return git(f.target,'rev-parse','HEAD');
}
export const noteOfResult=dir=>fs.readFileSync(path.join(dir,'result.txt'),'utf8').trimEnd().split('\n').at(-2);
