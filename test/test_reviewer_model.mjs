// #2260: host-session decides the Reviewer model (the parent may only raise it) and gives the Claude Reviewer a 5-minute
// prompt-cache TTL in the child environment only. The fake Hosts record the actual launch arguments and environment.
import {tempDir} from './helpers/temp-dir.mjs';
import {writeNodeExecutable} from './helpers/node-executable.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {sessionOptions,runHostSession,claudeModelRank,reviewModelChoice,reviewModelSetting,REVIEW_MODEL_CONFIG} from '../src/host-session.mjs';

delete process.env.CODEX_SANDBOX;

function git(cwd,...args){
 const result=spawnSync('git',['-c','user.name=ASC Test','-c','user.email=test@example.invalid','-c','core.hooksPath=/dev/null',...args],{cwd,encoding:'utf8',env:{...process.env,GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',GIT_CONFIG_NOSYSTEM:'1'}});
 assert.equal(result.status,0,result.stderr);return result.stdout.trim();
}

/** A repository whose base commit optionally holds the project setting, a branch commit, and a fake Host. */
function fixture(t,host,{setting,branchSetting,remote=true}={}){
 const root=tempDir('asc-model-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');fs.mkdirSync(repo);git(repo,'init','-q');
 fs.writeFileSync(path.join(repo,'a.txt'),'base\n');
 if(setting!==undefined){fs.mkdirSync(path.join(repo,'.agent-skill-chain'));fs.writeFileSync(path.join(repo,REVIEW_MODEL_CONFIG),setting);}
 git(repo,'add','-A');git(repo,'commit','-qm','base');const base=git(repo,'rev-parse','HEAD');
 // The base is in the history of the remote default branch, as after a clone (origin/HEAD -> origin/main).
 if(remote){git(repo,'update-ref','refs/remotes/origin/main',base);git(repo,'symbolic-ref','refs/remotes/origin/HEAD','refs/remotes/origin/main');}
 git(repo,'checkout','-qb','work');fs.writeFileSync(path.join(repo,'a.txt'),'change\n');
 // A branch cannot lower its own review: a setting it commits is not read.
 if(branchSetting!==undefined){fs.mkdirSync(path.join(repo,'.agent-skill-chain'),{recursive:true});fs.writeFileSync(path.join(repo,REVIEW_MODEL_CONFIG),branchSetting);}
 git(repo,'add','-A');git(repo,'commit','-qm','work');
 const executable=path.join(root,'host'),record=path.join(root,'calls');
 const claude=`
 if(process.argv.includes('--help')){console.log(['--restricted','--no-session-persistence','--tools','--permission-mode','--strict-mcp-config','--settings','--session-id','--append-system-prompt','-n, --name'].join('\\n'));process.exit(0);}
 if(process.argv[2]==='auth'){console.log(JSON.stringify({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty'}));process.exit(0);}
 const args=process.argv.slice(2);
 fs.appendFileSync(${JSON.stringify(record)},JSON.stringify({args,ttl:process.env.CLAUDE_CODE_PROMPT_CACHE_TTL??null})+'\\n');
 let input='';process.stdin.on('data',d=>{input+=d;});process.stdin.on('end',()=>{
  if(args.includes('--resume')){console.log(JSON.stringify({type:'result',is_error:false,num_turns:0,local_command:'rename',result:'ok'}));return;}
  console.log(JSON.stringify({type:'result',session_id:args[args.indexOf('--session-id')+1],is_error:false,subtype:'success',stop_reason:'end_turn',terminal_reason:'completed',result:'REVIEW\\nASC-REVIEW high=0 medium=0 low=0'}));
 });`;
 const codex=`
 import {createInterface} from 'node:readline';
 if(process.argv.includes('--version')){console.log('codex-cli 0.171.0');process.exit(0);}
 const send=m=>console.log(JSON.stringify(m));
 createInterface({input:process.stdin}).on('line',line=>{
  const m=JSON.parse(line);if(m.method==='initialized')return;
  fs.appendFileSync(${JSON.stringify(record)},JSON.stringify({method:m.method,params:m.params??null,ttl:process.env.CLAUDE_CODE_PROMPT_CACHE_TTL??null})+'\\n');
  if(m.method==='initialize')return send({id:m.id,result:{}});
  if(m.method==='thread/start')return send({id:m.id,result:{thread:{id:'t1'},activePermissionProfile:{id:m.params.permissions,extends:null}}});
  if(m.method==='thread/name/set')return send({id:m.id,result:{}});
  if(m.method==='turn/start'){send({id:m.id,result:{turn:{id:'u1'}}});send({method:'item/completed',params:{threadId:'t1',item:{type:'agentMessage',text:'REVIEW\\nASC-REVIEW high=0 medium=0 low=0'}}});return send({method:'turn/completed',params:{threadId:'t1',turn:{id:'u1',status:'completed'}}});}
 });`;
 writeNodeExecutable(executable,`import fs from 'node:fs';\n${host==='codex'?codex:claude}`,0o700);
 const promptFile=path.join(root,'request.txt');fs.writeFileSync(promptFile,'Review the change.');
 const options={host,cwd:repo,name:'2260 model',promptFile,outputDir:path.join(root,'result'),executable,ephemeral:false,timeout:60000,diffBase:base};
 const calls=()=>fs.readFileSync(record,'utf8').trim().split('\n').map(line=>JSON.parse(line));
 return {root,repo,base,options,calls};
}
const modelOf=args=>args[args.indexOf('--model')+1];

test('Claude model names are ranked fable > opus > sonnet > haiku; other names are unknown',()=>{
 for(const [name,rank] of [['haiku',1],['sonnet',2],['opus',3],['fable',4],['claude-opus-5-5',3],['opus[1m]',3],['claude-3-5-sonnet-20241022',2],['claude-fable-5-2',4],['us.anthropic.claude-opus-4-1-20250805-v1:0',3],['claude-opus-4-1@20250805',3],['claude-haiku-4-5',1]])assert.equal(claudeModelRank(name),rank,name);
 for(const name of ['opusplan','default','best','test-model','m','','gpt-5','haiku.opus','opus.haiku'])assert.equal(claudeModelRank(name),null,name);
});

test('--model is optional for claude and codex; an empty --model is refused',()=>{
 assert.equal(sessionOptions(['claude','/w','--name','n','--prompt-file','p','--diff-base','main']).model,undefined);
 assert.equal(sessionOptions(['codex','/w','--name','n','--prompt-file','p']).model,undefined);
 assert.throws(()=>sessionOptions(['claude','/w','--name','n','--model',' ','--prompt-file','p']),/omit --model/);
});

test('the choice: default, raised, stronger, unknown, project setting; codex without an order',()=>{
 assert.deepEqual(reviewModelChoice({host:'claude',requested:undefined}),{model:'opus',requested:null,source:'default',setting:'no-base',settingBase:null,notice:null});
 assert.equal(reviewModelChoice({host:'claude',requested:'fable'}).model,'fable');
 assert.match(reviewModelChoice({host:'claude',requested:'sonnet'}).notice,/weaker than the Reviewer floor; using opus/);
 assert.match(reviewModelChoice({host:'claude',requested:'opusplan'}).notice,/not a Claude model ASC can rank; using opus/);
 const project={state:'set',model:'sonnet'};
 assert.equal(reviewModelChoice({host:'claude',requested:undefined,setting:project}).model,'sonnet');
 assert.equal(reviewModelChoice({host:'claude',requested:'haiku',setting:project}).model,'sonnet');
 assert.equal(reviewModelChoice({host:'claude',requested:'opus',setting:project}).model,'opus');
 // Within the floor's family only the floor passes: a versioned ID may be an older generation.
 for(const older of ['claude-opus-4-1','claude-3-opus-20240229','claude-opus-5-5','claude-fable-5-2'])assert.match(reviewModelChoice({host:'claude',requested:older}).notice,/versioned ID.*; using opus/,older);
 // A versioned ID of a stronger family may still be an older generation: claude-3-opus is weaker than the current sonnet.
 assert.equal(reviewModelChoice({host:'claude',requested:'claude-3-opus-20240229',setting:project}).model,'sonnet');
 assert.equal(reviewModelChoice({host:'claude',requested:'opus[1m]',setting:project}).model,'opus[1m]','An alias of a stronger family passes');
 assert.equal(reviewModelChoice({host:'claude',requested:'claude-3-sonnet-20240229',setting:{state:'set',model:'haiku'}}).model,'haiku');
 assert.match(reviewModelChoice({host:'claude',requested:undefined,setting:{state:'untrusted',reason:'y'}}).notice,/ignored \(y\)/);
 assert.match(reviewModelChoice({host:'claude',requested:undefined,setting:{state:'invalid',reason:'x'}}).notice,/ignored \(x\)/);
 assert.equal(reviewModelChoice({host:'claude-subagent',requested:undefined}).model,'opus');
 assert.equal(reviewModelChoice({host:'codex',requested:'any-codex-model'}).model,'any-codex-model');
 assert.equal(reviewModelChoice({host:'codex',requested:undefined,setting:{state:'set',model:'cx'}}).model,'cx');
 assert.throws(()=>reviewModelChoice({host:'codex',requested:undefined}),/needs --model <model>, or "codex"/);
});

test('the decided model passed back as --model (the printed re-check command) is kept without a notice',()=>{
 for(const [host,requested,setting] of [['claude',undefined,{state:'no-base'}],['claude','fable',{state:'absent'}],['claude',undefined,{state:'set',model:'claude-sonnet-4-5'}],['claude','opus',{state:'set',model:'sonnet'}],['claude','claude-opus-4-1',{state:'absent'}],['codex',undefined,{state:'set',model:'cx'}]]){
  const first=reviewModelChoice({host,requested,setting}),again=reviewModelChoice({host,requested:first.model,setting});
  assert.equal(again.model,first.model,`${host} ${requested}`);assert.equal(again.notice,null,`${host} ${requested}`);
 }
});

const before=process.env.CLAUDE_CODE_PROMPT_CACHE_TTL;
for(const [label,given,setup,expected,notice] of [
 ['omitted --model uses the strong default',undefined,{},'opus',null],
 ['a weaker --model is raised with a notice','sonnet',{},'opus',/weaker/],
 ['a stronger --model is used','fable',{},'fable',null],
 ['an unknown name falls back to the default with a notice','test-model',{},'opus',/not a Claude model ASC can rank/],
 ['the project setting at the base lowers the floor',undefined,{setting:'{"claude":"sonnet"}'},'sonnet',null],
 ['a weaker --model than the project setting is raised to it','haiku',{setting:'{"claude":"sonnet"}'},'sonnet',/weaker/],
 ['a setting committed on the branch is not read',undefined,{branchSetting:'{"claude":"haiku"}'},'opus',null],
 ['an invalid setting at the base keeps the default with a notice',undefined,{setting:'not json'},'opus',/ignored/],
 ['a setting at a base outside a remote default branch is not read',undefined,{setting:'{"claude":"haiku"}',remote:false},'opus',/no remote default branch is known.*git remote set-head <remote> --auto/],
 ['a versioned ID is replaced by the floor','claude-opus-4-1',{},'opus',/versioned ID/],
])test(`claude: ${label}`,async t=>{
 const f=fixture(t,'claude',setup);if(given!==undefined)f.options.model=given;
 const result=await runHostSession(f.options);
 assert.equal(result.status,'completed',result.error);
 const [review,rename]=f.calls();
 assert.equal(modelOf(review.args),expected,'The Reviewer is launched with the decided model');
 assert.equal(modelOf(rename.args),expected,'The rename resumes with the same model');
 assert.equal(review.ttl,'5m','The Reviewer child gets the 5-minute cache TTL');assert.equal(rename.ttl,'5m');
 assert.equal(process.env.CLAUDE_CODE_PROMPT_CACHE_TTL,before,'The parent environment is unchanged');
 const status=JSON.parse(fs.readFileSync(path.join(f.options.outputDir,'status.json'),'utf8'));
 assert.equal(status.model,expected);assert.equal(status.modelChoice.requested,given??null);assert.equal(status.promptCacheTtl,'5m');
 if(notice)assert.match(status.modelChoice.notice,notice);else assert.equal(status.modelChoice.notice,null);
});

test('claude: --diff-base HEAD does not read a setting the branch committed',async t=>{
 const f=fixture(t,'claude',{branchSetting:'{"claude":"haiku"}'});
 const result=await runHostSession({...f.options,diffBase:'HEAD'});assert.equal(result.status,'completed',result.error);
 assert.equal(modelOf(f.calls()[0].args),'opus');assert.equal(result.modelChoice.setting,'untrusted');assert.match(result.modelChoice.notice,/not in the history of every remote default branch \(not in origin\)/);
});

test('claude: a re-check reads the setting from the first review\'s base',async t=>{
 const f=fixture(t,'claude',{setting:'{"claude":"sonnet"}'});const first=await runHostSession(f.options);
 assert.equal(first.status,'completed',first.error);
 fs.writeFileSync(path.join(f.repo,'a.txt'),'fix\n');git(f.repo,'commit','-qam','fix');
 const {diffBase:omitted,...rest}=f.options;assert(omitted);
 const recheck=await runHostSession({...rest,outputDir:f.options.outputDir+'-2',previousReviews:[first.outputDir]});
 assert.equal(recheck.status,'completed',recheck.error);assert.equal(recheck.model,'sonnet');assert.equal(recheck.modelChoice.setting,'set');
});

test('claude: a re-check reads the setting from the commit the first review read, not the moved base ref',async t=>{
 const f=fixture(t,'claude',{setting:'{"claude":"sonnet"}'});const first=await runHostSession({...f.options,diffBase:'origin/main'});
 assert.equal(first.status,'completed',first.error);assert.equal(first.model,'sonnet');assert.equal(first.modelChoice.settingBase,f.base);
 // A later fetch moves origin/main to a commit without the setting.
 git(f.repo,'checkout','-q','--detach',f.base);git(f.repo,'rm','-q',REVIEW_MODEL_CONFIG);git(f.repo,'commit','-qm','drop setting');
 git(f.repo,'update-ref','refs/remotes/origin/main',git(f.repo,'rev-parse','HEAD'));git(f.repo,'checkout','-q','work');
 fs.writeFileSync(path.join(f.repo,'a.txt'),'fix\n');git(f.repo,'commit','-qam','fix');
 const {diffBase:omitted,...rest}=f.options;assert(omitted);
 const recheck=await runHostSession({...rest,model:first.model,outputDir:f.options.outputDir+'-2',previousReviews:[first.outputDir]});
 assert.equal(recheck.status,'completed',recheck.error);assert.equal(recheck.model,'sonnet');assert.equal(recheck.modelChoice.notice,null);assert.equal(recheck.modelChoice.settingBase,f.base);
});

/** A repository with a top-level and a pkg/ setting, and the remotes given (name -> whether its HEAD contains the base). */
function settingRepo(t,{top,sub,remotes}){
 const repo=tempDir('asc-model-setting-');t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));git(repo,'init','-q');
 fs.mkdirSync(path.join(repo,'pkg'));fs.writeFileSync(path.join(repo,'pkg','a.txt'),'a\n');
 for(const [dir,value] of [[repo,top],[path.join(repo,'pkg'),sub]])if(value!==undefined){fs.mkdirSync(path.join(dir,'.agent-skill-chain'),{recursive:true});fs.writeFileSync(path.join(dir,REVIEW_MODEL_CONFIG),value);}
 git(repo,'add','-A');git(repo,'commit','-qm','root');const root=git(repo,'rev-parse','HEAD');
 fs.writeFileSync(path.join(repo,'pkg','b.txt'),'b\n');git(repo,'add','-A');git(repo,'commit','-qm','base');const base=git(repo,'rev-parse','HEAD');
 for(const [name,contains] of Object.entries(remotes)){git(repo,'update-ref',`refs/remotes/${name}/main`,contains?base:root);git(repo,'symbolic-ref',`refs/remotes/${name}/HEAD`,`refs/remotes/${name}/main`);}
 return {repo,base};
}

test('the setting is read where the target reads its project rules: a subdirectory target reads its own, not the top one',t=>{
 const {repo,base}=settingRepo(t,{top:'{"claude":"haiku"}',sub:'{"claude":"sonnet"}',remotes:{origin:true}});
 assert.deepEqual(reviewModelSetting(path.join(repo,'pkg'),base,'claude'),{state:'set',model:'sonnet',base});
 assert.deepEqual(reviewModelSetting(repo,base,'claude'),{state:'set',model:'haiku',base});
 const only=settingRepo(t,{top:'{"claude":"haiku"}',remotes:{origin:true}});
 assert.deepEqual(reviewModelSetting(path.join(only.repo,'pkg'),only.base,'claude'),{state:'absent',base:only.base},'The top setting does not lower a subdirectory target');
});

test('the base must be in every remote default branch: a fork\'s own default branch alone does not lower the floor',t=>{
 const fork=settingRepo(t,{top:'{"claude":"haiku"}',remotes:{origin:true,upstream:false}});
 const setting=reviewModelSetting(fork.repo,fork.base,'claude');
 assert.equal(setting.state,'untrusted');assert.match(setting.reason,/not in the history of every remote default branch \(not in upstream\)/);
 assert.equal(reviewModelChoice({host:'claude',requested:undefined,setting}).model,'opus');
 const both=settingRepo(t,{top:'{"claude":"haiku"}',remotes:{origin:true,upstream:true}});
 assert.equal(reviewModelSetting(both.repo,both.base,'claude').model,'haiku');
});

test('codex without a base: the error says the setting is read only with --diff-base',()=>{
 assert.throws(()=>reviewModelChoice({host:'codex',requested:undefined}),/at the base \(read only with --diff-base <base>\)/);
 assert.throws(()=>reviewModelChoice({host:'codex',requested:undefined,setting:{state:'absent'}}),err=>!/read only with/.test(err.message));
});

test('the CLI prints the notice of a raised --model before the summary line',t=>{
 const f=fixture(t,'claude');
 const cli=spawnSync(process.execPath,[path.resolve('bin/asc-v05.mjs'),'host-session','claude',f.repo,'--name','n','--model','haiku','--prompt-file',f.options.promptFile,'--diff-base',f.base,'--output-dir',f.options.outputDir,'--executable',f.options.executable],{encoding:'utf8'});
 assert.equal(cli.status,0,cli.stderr);
 const lines=cli.stderr.trim().split('\n');
 assert.match(lines.at(-2),/^ASC model: --model haiku is weaker than the Reviewer floor; using opus/);assert.match(lines.at(-1),/^ASC host-session: completed/);
});

for(const [label,given,setting,expected] of [['a given --model passes through','any-codex-model',undefined,'any-codex-model'],['the project setting is used without --model',undefined,'{"codex":"cx-model"}','cx-model']])test(`codex: ${label}, and no TTL is set`,async t=>{
 const f=fixture(t,'codex',{setting});if(given!==undefined)f.options.model=given;
 const result=await runHostSession(f.options);assert.equal(result.status,'completed',result.error);
 const start=f.calls().find(call=>call.method==='thread/start');
 assert.equal(start.params.model,expected);assert.equal(start.ttl,null,'The cache TTL is a Claude Code setting only');
});

test('codex: without --model or a project setting, it stops before any output',async t=>{
 const f=fixture(t,'codex');
 await assert.rejects(runHostSession(f.options),/needs --model <model>, or "codex"/);assert(!fs.existsSync(f.options.outputDir));
});

test('claude-subagent: the prepared request records the decided model and the next step names it',async t=>{
 const f=fixture(t,'claude',{setting:'{"claude":"sonnet"}'});
 const {preparedNextStep}=await import('../src/host-session.mjs');
 assert.match(preparedNextStep({model:'sonnet',request:'/r/request.md',outputDir:'/r'}),/model には sonnet をAgentツールが受ける名前で/);
 assert.equal(sessionOptions(['claude-subagent',f.repo,'--name','n','--prompt-file','p','--diff-base','main']).model,undefined);
});
