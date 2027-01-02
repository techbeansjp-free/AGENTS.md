// #2260: host-session decides the Claude Reviewer model (opus; the parent may only raise it to a stronger alias) and gives the Claude Reviewer a 5-minute
// prompt-cache TTL in the child environment only. The fake Hosts record the actual launch arguments and environment.
import {tempDir} from './helpers/temp-dir.mjs';
import {writeNodeExecutable} from './helpers/node-executable.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {CHILD_BOUND_MS} from './helpers/load-bounds.mjs';
import {sessionOptions,runHostSession,claudeModelRank,reviewModelChoice,preparedNextStep} from '../src/host-session.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

delete process.env.CODEX_SANDBOX;

function git(cwd,...args){
 const result=spawnSync('git',['-c','user.name=ASC Test','-c','user.email=test@example.invalid','-c','core.hooksPath=/dev/null',...args],{cwd,encoding:'utf8',env:{...process.env,GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',GIT_CONFIG_NOSYSTEM:'1'}});
 assert.equal(result.status,0,result.stderr);return result.stdout.trim();
}

/** A repository with a base commit and a branch commit, and a fake Host that records its arguments and environment. */
function fixture(t,host){
 const root=tempDir('asc-model-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');fs.mkdirSync(repo);git(repo,'init','-q');
 fs.writeFileSync(path.join(repo,'a.txt'),'base\n');git(repo,'add','-A');git(repo,'commit','-qm','base');const base=git(repo,'rev-parse','HEAD');
 git(repo,'checkout','-qb','work');fs.writeFileSync(path.join(repo,'a.txt'),'change\n');git(repo,'commit','-qam','work');
 const executable=path.join(root,'host'),record=path.join(root,'calls');
 const claude=`
 const probe=kind=>fs.appendFileSync(${JSON.stringify(record)},JSON.stringify({probe:kind,ttl:process.env.CLAUDE_CODE_PROMPT_CACHE_TTL??null})+'\\n');
 if(process.argv.includes('--help')){probe('help');console.log(['--restricted','--no-session-persistence','--tools','--permission-mode','--strict-mcp-config','--settings','--session-id','--append-system-prompt','-n, --name'].join('\\n'));process.exit(0);}
 if(process.argv[2]==='auth'){probe('auth');console.log(JSON.stringify({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty'}));process.exit(0);}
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
 const options={host,cwd:repo,name:'2260 model',promptFile,outputDir:path.join(root,'result'),executable,ephemeral:false,timeout:CHILD_BOUND_MS,diffBase:base}; // #2438: only the bound for a stuck fake Host; the Host reports reaching it as 'Host command timeout'
 const calls=()=>fs.readFileSync(record,'utf8').trim().split('\n').map(line=>JSON.parse(line));
 return {root,repo,base,options,calls};
}
const modelOf=args=>args[args.indexOf('--model')+1];

test('Claude model names are ranked fable > opus > sonnet > haiku; other names are unknown',()=>{
 for(const [name,rank] of [['haiku',1],['sonnet',2],['opus',3],['fable',4],['claude-opus-5-5',3],['opus[1m]',3],['claude-3-5-sonnet-20241022',2],['claude-fable-5-2',4],['us.anthropic.claude-opus-4-1-20250805-v1:0',3],['claude-opus-4-1@20250805',3],['claude-haiku-4-5',1]])assert.equal(claudeModelRank(name),rank,name);
 for(const name of ['opusplan','default','best','test-model','m','','gpt-5','haiku.opus','opus.haiku'])assert.equal(claudeModelRank(name),null,name);
});

test('--model is optional for claude, required for codex; an empty --model is refused',()=>{
 assert.equal(sessionOptions(['claude','/w','--name','n','--prompt-file','p','--diff-base','main']).model,undefined);
 assert.throws(()=>sessionOptions(['codex','/w','--name','n','--prompt-file','p']),/Missing host-session model: host-session codex needs --model <model>/);
 assert.throws(()=>sessionOptions(['claude','/w','--name','n','--model',' ','--prompt-file','p']),/omit --model/);
});

test('the choice: default opus, raised, stronger alias, unknown, versioned; codex as given',()=>{
 assert.deepEqual(reviewModelChoice({host:'claude',requested:undefined}),{model:'opus',requested:null,source:'default',notice:null});
 assert.equal(reviewModelChoice({host:'claude',requested:'fable'}).model,'fable');
 assert.equal(reviewModelChoice({host:'claude',requested:'opus[1m]'}).model,'opus','opus[1m] is not stronger than opus');
 for(const weaker of ['sonnet','haiku','sonnet[1m]'])assert.match(reviewModelChoice({host:'claude',requested:weaker}).notice,/weaker than the Reviewer default; using opus/,weaker);
 assert.match(reviewModelChoice({host:'claude',requested:'opusplan'}).notice,/not a Claude model ASC can rank; using opus/);
 // A versioned ID may be an older generation, so it goes to opus even in a stronger family.
 for(const versioned of ['claude-opus-4-1','claude-3-opus-20240229','claude-opus-5-5','claude-fable-5-2'])assert.match(reviewModelChoice({host:'claude',requested:versioned}).notice,/versioned ID.*; using opus/,versioned);
 // An alias is passed on in its canonical form.
 for(const [given,model] of [[' fable','fable'],['FABLE','fable'],['Fable[1M]','fable[1m]'],[' opus ','opus']])assert.deepEqual([reviewModelChoice({host:'claude',requested:given}).model,reviewModelChoice({host:'claude',requested:given}).notice],[model,null],given);
 assert.deepEqual(reviewModelChoice({host:'codex',requested:'any-codex-model'}),{model:'any-codex-model',requested:'any-codex-model',source:'requested',notice:null});
});

test('the decided model passed back as --model (the printed re-check command) is kept without a notice',()=>{
 for(const [host,requested] of [['claude',undefined],['claude','fable'],['claude',' FABLE'],['claude','sonnet'],['claude','claude-opus-4-1'],['codex','cx']]){
  const first=reviewModelChoice({host,requested}),again=reviewModelChoice({host,requested:first.model});
  assert.equal(again.model,first.model,`${host} ${requested}`);assert.equal(again.notice,null,`${host} ${requested}`);
 }
});

const before=process.env.CLAUDE_CODE_PROMPT_CACHE_TTL;
for(const [label,given,expected,notice] of [
 ['omitted --model uses opus',undefined,'opus',null],
 ['a weaker --model is raised with a notice','sonnet','opus',/weaker/],
 ['a stronger alias is used','fable','fable',null],
 ['an unknown name falls back to opus with a notice','test-model','opus',/not a Claude model ASC can rank/],
 ['a versioned ID is replaced by opus','claude-opus-4-1','opus',/versioned ID/],
])test(`claude: ${label}`,async t=>{
 const f=fixture(t,'claude');if(given!==undefined)f.options.model=given;
 const result=await runHostSession(f.options);
 assert.equal(result.status,'completed',result.error);
 const calls=f.calls(),[review,rename]=calls.filter(call=>call.args);
 // --help and auth status run with the parent's environment: the TTL is only for the Reviewer and the rename.
 assert.deepEqual(calls.filter(call=>call.probe).map(call=>[call.probe,call.ttl]),[['help',before??null],['auth',before??null]]);
 assert.equal(modelOf(review.args),expected,'The Reviewer is launched with the decided model');
 assert.equal(modelOf(rename.args),expected,'The rename resumes with the same model');
 assert.equal(review.ttl,'5m','The Reviewer child gets the 5-minute cache TTL');assert.equal(rename.ttl,'5m');
 assert.equal(process.env.CLAUDE_CODE_PROMPT_CACHE_TTL,before,'The parent environment is unchanged');
 const status=JSON.parse(fs.readFileSync(path.join(f.options.outputDir,'status.json'),'utf8'));
 assert.equal(status.model,expected);assert.equal(status.modelChoice.requested,given??null);assert.equal(status.promptCacheTtl,'5m');
 if(notice)assert.match(status.modelChoice.notice,notice);else assert.equal(status.modelChoice.notice,null);
});

test('#2224: claude: a CLAUDE_CODE_PROMPT_CACHE_TTL the user has set is kept for the Reviewer; an empty one gets the default',async t=>{
 const saved=process.env.CLAUDE_CODE_PROMPT_CACHE_TTL;t.after(()=>{if(saved===undefined)delete process.env.CLAUDE_CODE_PROMPT_CACHE_TTL;else process.env.CLAUDE_CODE_PROMPT_CACHE_TTL=saved;});
 for(const [parent,expected] of [['1h','1h'],['','5m']]){
  process.env.CLAUDE_CODE_PROMPT_CACHE_TTL=parent;
  const f=fixture(t,'claude');const result=await runHostSession(f.options);
  assert.equal(result.status,'completed',result.error);
  const [review,rename]=f.calls().filter(call=>call.args);
  assert.equal(review.ttl,expected);assert.equal(rename.ttl,expected);
  assert.equal(process.env.CLAUDE_CODE_PROMPT_CACHE_TTL,parent,'The parent environment is unchanged');
  assert.equal(JSON.parse(fs.readFileSync(path.join(f.options.outputDir,'status.json'),'utf8')).promptCacheTtl,expected);
 }
});

test('claude: a re-check passes the decided model and gets it without a notice',async t=>{
 const f=fixture(t,'claude');const first=await runHostSession({...f.options,model:'fable'});
 assert.equal(first.status,'completed',first.error);assert.equal(first.model,'fable');
 fs.writeFileSync(path.join(f.repo,'a.txt'),'fix\n');git(f.repo,'commit','-qam','fix');
 const {diffBase:omitted,...rest}=f.options;assert(omitted);
 const recheck=await runHostSession({...rest,model:first.model,outputDir:f.options.outputDir+'-2',previousReviews:[first.outputDir]});
 assert.equal(recheck.status,'completed',recheck.error);assert.equal(recheck.model,'fable');assert.equal(recheck.modelChoice.notice,null);
});

test('the CLI prints the notice of a raised --model before the summary line',t=>{
 const f=fixture(t,'claude');
 const cli=spawnSync(process.execPath,[path.resolve('bin/asc-v05.mjs'),'host-session','claude',f.repo,'--name','n','--model','haiku','--prompt-file',f.options.promptFile,'--diff-base',f.base,'--output-dir',f.options.outputDir,'--executable',f.options.executable],{encoding:'utf8'});
 assert.equal(cli.status,0,cli.stderr);
 const lines=cli.stderr.trim().split('\n');
 assert.match(lines.at(-2),/^ASC model: --model haiku is weaker than the Reviewer default; using opus/);assert.match(lines.at(-1),/^ASC host-session: completed/);
});

test('codex: the given --model passes through, and the parent\'s CLAUDE_CODE_PROMPT_CACHE_TTL is not changed',async t=>{
 // The fake Codex records what it inherits: with the variable unset it gets none, with a parent value the same value.
 const saved=process.env.CLAUDE_CODE_PROMPT_CACHE_TTL;t.after(()=>{if(saved===undefined)delete process.env.CLAUDE_CODE_PROMPT_CACHE_TTL;else process.env.CLAUDE_CODE_PROMPT_CACHE_TTL=saved;});
 for(const parent of [undefined,'1h']){
  if(parent===undefined)delete process.env.CLAUDE_CODE_PROMPT_CACHE_TTL;else process.env.CLAUDE_CODE_PROMPT_CACHE_TTL=parent;
  const f=fixture(t,'codex');f.options.model='any-codex-model';
  const result=await runHostSession(f.options);assert.equal(result.status,'completed',result.error);
  const start=f.calls().find(call=>call.method==='thread/start');
  assert.equal(start.params.model,'any-codex-model');assert.equal(start.ttl,parent??null,'The 5-minute TTL is given to the Claude Reviewer only');
 }
});

test('claude-subagent: the next step names the decided model, and the command takes no --model',()=>{
 // Route 2 follows a failed route 1, whose status.json holds the model it decided (fable when the user named it).
 assert.match(preparedNextStep({model:'opus',request:'/r/request.md',outputDir:'/r'}),/model には経路1のstatus\.jsonのmodel（経路1を起動していなければ opus）をAgentツールが受ける名前で/);
 assert.equal(sessionOptions(['claude-subagent','/w','--name','n','--prompt-file','p','--diff-base','main']).model,undefined);
});
