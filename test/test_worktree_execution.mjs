import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';import path from 'node:path';import {spawnSync} from 'node:child_process';
import {worktreeFixture as fixture} from './helpers/worktree-fixture.mjs';
import {writeNodeExecutable} from './helpers/node-executable.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {startWorktree,verifyWorktree,quotePath} from '../src/worktree-execution.mjs';
test('standard worktree verifies actual project with large pnpm-shaped dependencies without inventory or copies',t=>{
 const f=fixture(t),store=path.join(f.work,'node_modules/.pnpm/pkg/node_modules/pkg'),frontend=path.join(f.work,'src/frontend/node_modules');fs.mkdirSync(store,{recursive:true});fs.mkdirSync(frontend,{recursive:true});
 fs.writeFileSync(path.join(store,'index.js'),'module.exports=42;');fs.symlinkSync(process.platform==='win32'?store:path.relative(frontend,store),path.join(frontend,'pkg'),process.platform==='win32'?'junction':'dir');
 const bulk=path.join(f.work,'node_modules/bulk');fs.mkdirSync(bulk);for(let i=0;i<50001;i++)fs.writeFileSync(path.join(bulk,String(i)),'');
 const fd=fs.openSync(path.join(bulk,'large'),'w');fs.ftruncateSync(fd,560000000);fs.closeSync(fd);
 f.contract.commands=[[process.execPath,'-e',"require('assert').equal(require('./src/frontend/node_modules/pkg'),require('./feature.cjs'));require('fs').mkdirSync('build');require('fs').writeFileSync('build/result','42');"]];f.save();
 const info=startWorktree(f.work);assert.equal(info.snapshot,false);assert.equal(info.providerLaunch,false);
 const r=verifyWorktree(f.work,f.base,f.owner);assert.equal(r.passed,true);assert.equal(r.head,f.git(f.work,'rev-parse','HEAD'));assert.equal(r.independentReview,'required');assert.equal(fs.readFileSync(path.join(f.work,'build/result'),'utf8'),'42');assert.equal(fs.realpathSync(path.join(frontend,'pkg')),fs.realpathSync(store));
});
test('worktree verification refuses unrelated changes and invalidates source changed by tests',t=>{
 const f=fixture(t);f.contract.allowedPaths=['other'];f.save();assert.throws(()=>verifyWorktree(f.work,f.base,f.owner),/scope/);
 f.contract.allowedPaths=['feature.cjs'];f.contract.commands=[[process.execPath,'-e',"require('fs').writeFileSync('feature.cjs','module.exports=9;')"]];f.save();assert.throws(()=>verifyWorktree(f.work,f.base,f.owner),/invalid/);
});
test('worktree failure is not success or review approval',t=>{
 const f=fixture(t);f.contract.commands=[[process.execPath,'-e','process.exit(7)']];f.save();const r=verifyWorktree(f.work,f.base,f.owner);assert.equal(r.passed,false);assert.equal(r.results[0].exit,7);assert.equal(r.deliveryAuthorized,false);
 assert.throws(()=>startWorktree(f.repo),/dedicated/);
});
test('snapshot CLI requires explicit selection before reading requests or invoking any provider',()=>{
 for(const command of ['run','review','run-adaptive','run-goal','run-issues','restart-goal','goal-propose']){
  const r=spawnSync(process.execPath,['bin/asc-v05.mjs',command,'/nonexistent-owner.json'],{encoding:'utf8'});assert.equal(r.status,1);assert.match(r.stderr,/explicit --snapshot/);
 }
});

test('owner edits during a command invalidate verification',t=>{
 const f=fixture(t);f.contract.commands=[[process.execPath,'-e',"require('fs').writeFileSync(process.argv[1],'{}')",f.owner]];f.save();assert.throws(()=>verifyWorktree(f.work,f.base,f.owner),/Owner contract changed/);
});

for(const flag of ['--assume-unchanged','--skip-worktree'])test(`hidden index flag ${flag} cannot bind different source to HEAD`,t=>{
 const f=fixture(t);f.git(f.work,'update-index',flag,'feature.cjs');fs.writeFileSync(path.join(f.work,'feature.cjs'),'module.exports=99;');
 assert.equal(f.git(f.work,'status','--porcelain'),'');assert.throws(()=>verifyWorktree(f.work,f.base,f.owner),/Hidden index/);
});

test('verification handles tracked and changed path lists larger than the default Git output buffer',t=>{
 const f=fixture(t),names=Array.from({length:12000},(_,i)=>`${String(i).padStart(5,'0')}-${'x'.repeat(80)}.txt`);
 for(const name of names)fs.writeFileSync(path.join(f.work,name),'');
 f.git(f.work,'add','.');f.git(f.work,'commit','-qm','many changed paths');
 assert(Buffer.byteLength(names.join('\0'))>1024*1024);
 f.contract.allowedPaths.push(...names);f.save();
 assert.equal(verifyWorktree(f.work,f.base,f.owner).passed,true);
 f.contract.allowedPaths.pop();f.save();
 assert.throws(()=>verifyWorktree(f.work,f.base,f.owner),/scope/);
});

test('foreign Git environment cannot redirect internal observations while commands inherit it',t=>{
 const f=fixture(t),saved={...process.env};
 f.contract.commands.push([process.execPath,'-e',"const assert=require('node:assert/strict');assert.equal(process.env.GIT_DIR,process.argv[1]);assert.equal(process.env.GIT_OBJECT_DIRECTORY,process.argv[2]);",path.join(f.repo,'.git'),path.join(f.root,'missing-objects')]);f.save();
 try{
  process.env.GIT_DIR=path.join(f.repo,'.git');process.env.GIT_WORK_TREE=f.repo;process.env.GIT_INDEX_FILE=path.join(f.root,'wrong-index');
  process.env.GIT_OBJECT_DIRECTORY=path.join(f.root,'missing-objects');
  const result=verifyWorktree(f.work,f.base,f.owner);assert.equal(result.passed,true);
  assert.notEqual(result.head,f.base);assert.equal(fs.realpathSync.native(result.repo),fs.realpathSync.native(f.work));
  assert.equal(result.results[1].exit,0);
 }finally{for(const key of Object.keys(process.env))if(!Object.hasOwn(saved,key))delete process.env[key];Object.assign(process.env,saved);}
});

test('verification preserves Host Git configuration without applying it to internal observations',t=>{
 const f=fixture(t),saved={...process.env};
 const code="const {execFileSync}=require('node:child_process');require('node:assert/strict').equal(execFileSync('git',['config','--get','asc.fixture'],{encoding:'utf8'}).trim(),'host-value');";
 f.contract.commands=[[process.execPath,'-e',code]];f.save();
 try{
  process.env.GIT_CONFIG_COUNT='1';process.env.GIT_CONFIG_KEY_0='asc.fixture';process.env.GIT_CONFIG_VALUE_0='host-value';
  assert.equal(verifyWorktree(f.work,f.base,f.owner).passed,true);
 }finally{for(const key of Object.keys(process.env))if(!Object.hasOwn(saved,key))delete process.env[key];Object.assign(process.env,saved);}
});


test('verification selects permitted path rules, discovers nested rules and ignores unrelated scope',t=>{
 const f=fixture(t);
 const write=(name,body)=>{const file=path.join(f.work,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,body);};
 write('src/ui/view.cjs','module.exports=1;');
 write('src/ui/AGENTS.md','UI contract');
 write('rules/ui.md','UI rule');
 write('rules/api.md','API rule');
 write('.agent-skill-chain/project/context.json',JSON.stringify({schema:'asc-project-context/v1',rules:[{path:'rules/ui.md',appliesTo:['src/ui']},{path:'rules/api.md',appliesTo:['src/api']}]}));
 f.git(f.work,'add','.');f.git(f.work,'commit','-qm','scoped contracts');const base=f.git(f.work,'rev-parse','HEAD');
 write('src/ui/view.cjs','module.exports=2;');f.git(f.work,'commit','-qam','UI change');
 f.contract.allowedPaths=['src/ui/view.cjs'];f.save();
 const open=fs.openSync,reads=[],realWork=fs.realpathSync.native(f.work);
 t.mock.method(fs,'openSync',function(file,...args){if(typeof file==='string')reads.push(path.relative(realWork,fs.realpathSync.native(file)).split(path.sep).join('/'));return open.call(fs,file,...args);});
 const verified=verifyWorktree(f.work,base,f.owner);assert.equal(verified.passed,true);assert.equal(verified.contextSha256,startWorktree(f.work,f.contract.allowedPaths).context.digest);
 assert.ok(reads.includes('src/ui/AGENTS.md'));assert.ok(reads.includes('rules/ui.md'));assert.ok(!reads.includes('rules/api.md'));
 // A selected missing rule must still fail before running commands.
 fs.unlinkSync(path.join(f.work,'rules/ui.md'));
 assert.throws(()=>verifyWorktree(f.work,base,f.owner),/ENOENT/);
});

test('verification invalidates ignored project rules changed by a command',t=>{
 const f=fixture(t);
 fs.appendFileSync(path.join(f.work,'.gitignore'),'AGENTS.md\n');f.git(f.work,'commit','-qam','local owner rule may remain untracked');
 fs.writeFileSync(path.join(f.work,'AGENTS.md'),'Original local requirement');
 f.contract.allowedPaths.push('.gitignore');
 f.contract.commands=[[process.execPath,'-e',"require('fs').writeFileSync('AGENTS.md','Changed local requirement')"],[process.execPath,'-e',"require('fs').writeFileSync('AGENTS.md','Original local requirement')"]];f.save();
 assert.throws(()=>verifyWorktree(f.work,f.base,f.owner),/Project context changed/);
 assert.equal(fs.readFileSync(path.join(f.work,'AGENTS.md'),'utf8'),'Changed local requirement','must stop before the next command can restore the rule');
});

test('owner mask permission does not require masks outside the sandbox or exempt ordinary files',t=>{
 const f=fixture(t);f.contract.hostMaskedPaths=['.claude/settings.json'];f.save();
 const plain=verifyWorktree(f.work,f.base,f.owner);assert.equal(plain.passed,true);assert.equal(plain.hostMaskedPaths,undefined);
 fs.mkdirSync(path.join(f.work,'.claude'));fs.writeFileSync(path.join(f.work,'.claude/settings.json'),'uncommitted owner settings');
 assert.throws(()=>verifyWorktree(f.work,f.base,f.owner),/Commit intended changes/);
});

// #1734: Git's stderr can quote repo-local config values, and the CLI prints the message to the Agent that runs it.
test('a worktree Git failure names its kind and never shows Git stderr, in the module or the CLI',{skip:process.platform==='win32'},t=>{
 const f=fixture(t),realGit=spawnSync('which',['git'],{encoding:'utf8'}).stdout.trim(),originalPath=process.env.PATH;
 // Fail only the worktree execution call (its argv starts with core.hooksPath), and pass every other call to the real Git.
 const failing=(name,subcommand)=>{
  const tools=path.join(f.root,name);fs.mkdirSync(tools);
  writeNodeExecutable(path.join(tools,'git'),`import {spawnSync} from 'node:child_process';\nconst args=process.argv.slice(2);if(String(args[1]).startsWith('core.hooksPath=')&&args.includes(${JSON.stringify(subcommand)})){process.stderr.write("fatal: bad numeric config value 'first\\nerror: SYNTHETIC_SECRET' for 'core.compression'\\n");process.exit(128);}const r=spawnSync(${JSON.stringify(realGit)},args,{stdio:'inherit'});process.exit(r.status??1);\n`,0o755);
  return tools+path.delimiter+originalPath;
 };
 const start=failing('tools-start','rev-parse'),verify=failing('tools-verify','ls-files');
 try{
  process.env.PATH=start;assert.throws(()=>startWorktree(f.work),{message:'Worktree Git operation failed (exit status 128)'});
  process.env.PATH=verify;assert.throws(()=>verifyWorktree(f.work,f.base,f.owner),{message:'Worktree Git operation failed (exit status 128)'});
 }finally{process.env.PATH=originalPath;}
 const cli=spawnSync(process.execPath,['bin/asc-v05.mjs','start',f.work],{encoding:'utf8',env:{...process.env,PATH:start}});
 assert.equal(cli.status,1,cli.stderr);assert.match(cli.stderr,/Worktree Git operation failed \(exit status 128\)/);
 assert.equal(/SYNTHETIC_SECRET/.test(cli.stdout+cli.stderr),false,cli.stderr);
});

test('worktree verification names a base that is not a commit or not an ancestor, without Git stderr (#1734)',t=>{
 const f=fixture(t);
 assert.throws(()=>verifyWorktree(f.work,'f'.repeat(40),f.owner),{message:'Base is not a commit in this repository (exit status 128)'});
 const head=f.git(f.work,'rev-parse','HEAD');f.git(f.work,'checkout','-q','--orphan','unrelated');f.git(f.work,'commit','-q','--allow-empty','-m','unrelated');
 const unrelated=f.git(f.work,'rev-parse','HEAD');f.git(f.work,'checkout','-q',head);
 assert.throws(()=>verifyWorktree(f.work,unrelated,f.owner),{message:'Base is not an ancestor of HEAD (exit status 1)'});
});
// #2179: start on the main checkout still refuses it, and names the exact worktree-create call (repo root, current
// branch as base, the types and slug form), so the Agent does not look up the usage on the common path.
test('start on the main checkout names the worktree-create call for this repository',t=>{
 const f=fixture(t),repo=fs.realpathSync.native(f.repo);
 const branch=spawnSync('git',['symbolic-ref','--short','HEAD'],{cwd:repo,encoding:'utf8'}).stdout.trim();
 assert.throws(()=>startWorktree(f.repo),e=>e.message.startsWith('Use a dedicated Git worktree, or explicitly select isolated-clone. ')
  &&e.message.includes(`worktree-create ${quotePath(repo)} <issue> <type> <slug> ${branch} `)&&e.message.includes('feature|fix|refactor|test|docs|chore')
  &&/references[\\/]workspace\.md/.test(e.message));
 assert.equal(quotePath('C:\\a b\\repo','win32'),'"C:\\a b\\repo"');
 assert.equal(quotePath('/a b/repo','linux'),'"/a b/repo"');
});

// (CodeRabbit 5th on cddaf73c3) worktree-create whose start of the work could not be recorded: the worktree's path stays,
// the failure and the way on are said, and no next command is given (it would take another base and no request).
test('worktree-create without its recorded start keeps the worktree path, says the failure and gives no next command',async()=>{
 const {createdWithOrigin}=await import('../src/worktree-execution.mjs');
 const created={repo:'/r/.worktrees/20261215_000000-7-x',branch:'feature/7-x',base:'abc',issue:7,slug:'x',mode:'worktree',repositoryRoot:'/r',gitCommonDir:'/r/.git'};
 const start={guidance:{path:'/p/implementation.md',sections:['a']},context:null};
 let asked=0;const next=()=>{asked++;return 'NEXT';};
 const failed=createdWithOrigin(created,start,null,next,{base:'release',issue:'7'});
 assert.equal(failed.repo,created.repo);assert.equal(failed.next,undefined);assert.equal(asked,0,'next is not built');
 assert.match(failed.originError,/^The start of this work \(base release, Issue 7\) could not be recorded in the Git directory of the worktree \/r\/\.worktrees\/20261215_000000-7-x: .*No next command is given\. .*remove this new worktree and its branch feature\/7-x/);
 const ok=createdWithOrigin(created,start,{schema:'asc-review-origin/v1'},next,{base:'release',issue:'7'});
 assert.equal(ok.next,'NEXT');assert.equal(ok.originError,undefined);
});

// (review L) The same through the CLI: bin/asc-v05.mjs worktree-create, whose new worktree's Git directory cannot hold
// origin.json (a file stands where its state directory goes), ends with exit 2, keeps the path, says originError and
// gives no next command.
test('the worktree-create CLI that cannot write origin.json exits 2 with the worktree path, originError and no next',{skip:process.platform==='win32'},t=>{
 const root=tempDir('asc-origin-cli-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');fs.mkdirSync(repo);
 // (CodeRabbit on 3fc827db8) The fixture's commit does not inherit the user's Git configuration, signing or hooks.
 const gitEnv={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_'))),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:os.devNull};
 const g=(...a)=>{const r=spawnSync('git',['-c','commit.gpgsign=false','-c','core.hooksPath='+os.devNull,...a],{cwd:repo,encoding:'utf8',env:gitEnv});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 g('init','-q','-b','main');g('config','user.email','t@example.com');g('config','user.name','t');
 fs.writeFileSync(path.join(repo,'a.txt'),'a\n');g('add','a.txt');g('commit','-q','-m','init');
 const realGit=spawnSync('which',['git'],{encoding:'utf8'}).stdout.trim(),tools=path.join(root,'tools');fs.mkdirSync(tools);
 // The real Git, and after `worktree add` a file named asc-review in the new worktree's Git directory.
 writeNodeExecutable(path.join(tools,'git'),`import {spawnSync} from 'node:child_process';import fs from 'node:fs';import path from 'node:path';
const args=process.argv.slice(2),r=spawnSync(${JSON.stringify(realGit)},args,{stdio:'inherit'});
const at=args.indexOf('worktree');
if(r.status===0&&at>=0&&args[at+1]==='add'){const dest=args[args.indexOf('--')+1];const dir=spawnSync(${JSON.stringify(realGit)},['-C',dest,'rev-parse','--absolute-git-dir'],{encoding:'utf8'}).stdout.trim();fs.writeFileSync(path.join(dir,'asc-review'),'not a directory\\n');}
process.exit(r.status??1);\n`,0o755);
 const env={...process.env,PATH:tools+path.delimiter+process.env.PATH};delete env.CLAUDECODE;
 const cli=spawnSync(process.execPath,['bin/asc-v05.mjs','worktree-create',repo,'7','feature','x','main'],{encoding:'utf8',env});
 assert.equal(cli.status,2,cli.stdout+cli.stderr);
 const view=JSON.parse(cli.stdout.trim().split('\n')[0]);
 assert(view.repo.startsWith(path.join(repo,'.worktrees')+path.sep)&&fs.existsSync(view.repo),view.repo);
 assert.match(view.originError,/^The start of this work \(base main, Issue 7\) could not be recorded .*No next command is given\./);
 assert.equal(view.next,undefined);assert(!('next' in view));
});
