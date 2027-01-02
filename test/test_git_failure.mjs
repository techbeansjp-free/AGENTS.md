import {tempDir} from './helpers/temp-dir.mjs';
import {writeNodeExecutable} from './helpers/node-executable.mjs';
import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
import {LOCAL_GIT_TIMEOUT_MILLISECONDS,gitFailureMessage,gitFailureReason,gitPathOutput,readGitOnce,oneGitReadPass,oneGitInvocation,pinnedInCall} from '../src/source-limits.mjs';
import {Controller} from '../src/controller.mjs';import {assertWorkLocation} from '../src/migration.mjs';import {commitCandidate} from '../src/candidate.mjs';import {createVerificationGit} from '../src/verification-git.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

test('failure reason tells a timeout, a buffer overflow, a spawn error, a signal and an exit status apart',()=>{
 assert.equal(LOCAL_GIT_TIMEOUT_MILLISECONDS,20000);
 for(const [result,reason] of [
  [{error:Object.assign(Error('spawnSync git ETIMEDOUT'),{code:'ETIMEDOUT'}),signal:'SIGTERM',status:null},'timed out after 20000 ms'],
  [{error:Object.assign(Error('spawnSync git ENOBUFS'),{code:'ENOBUFS'}),signal:'SIGTERM',status:null},'output exceeded the buffer limit'],
  [{error:Object.assign(Error('spawnSync git ENOENT'),{code:'ENOENT'}),signal:null,status:null},'could not run: ENOENT'],
  [{error:null,signal:'SIGKILL',status:null},'terminated by SIGKILL'],
  [{error:null,signal:null,status:128},'exit status 128'],
 ])assert.equal(gitFailureReason(result),reason);
});

test('a real spawnSync timeout is reported as a timeout with the limit that was applied',()=>{
 const result=spawnSync(process.execPath,['-e','setTimeout(()=>{},10000)'],{timeout:200});
 assert.equal(gitFailureReason(result,200),'timed out after 200 ms');
 assert.equal(gitFailureMessage('Git observation failed',result,200),'Git observation failed (timed out after 200 ms)');
});

// #1734: Git quotes repo-local config values and remote URLs in its stderr, and a message reaches the Agent that runs
// the CLI. No redaction of free text is complete, so the message names only how the child failed.
test('a failure message names only the failure kind and never carries stderr',()=>{
 const stderr=Buffer.from("fatal: bad config value 'first\nerror: SYNTHETIC_SECRET' https://u:SYNTHETIC_SECRET@example.invalid/\n");
 assert.equal(gitFailureMessage('Candidate Git operation failed',{error:null,signal:null,status:128,stderr}),'Candidate Git operation failed (exit status 128)');
 assert.equal(gitFailureMessage('Git observation failed',{error:null,signal:'SIGKILL',status:null,stderr}),'Git observation failed (terminated by SIGKILL)');
});

// The value shapes that leaked through the redaction this replaces (#1696, #1734): a URL with a password, and a
// multi-line value whose later line starts like a Git message. Real Git must still quote them, or the test proves nothing.
const leakingValues=['https://u:SYNTHETIC_SECRET@example.invalid/x',"first\nerror: SYNTHETIC_SECRET it's"];
test('real Git quotes a malformed repo-local config value, and the Controller message leaves it out',{skip:process.platform==='win32'},t=>{
 const {c,repo,git}=repository(t);
 for(const value of leakingValues){
  git('config','core.compression',value);
  // The precondition runs Git with the Controller's options and environment (src/controller.mjs gitOutput).
  const env={PATH:process.env.PATH,HOME:os.tmpdir(),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_NO_REPLACE_OBJECTS:'1',GIT_NO_LAZY_FETCH:'1',GIT_ALLOW_PROTOCOL:'',GIT_TERMINAL_PROMPT:'0'};
  const raw=spawnSync('git',['-c','core.fsmonitor=false','-c','core.hooksPath=/dev/null','-c','protocol.allow=never','rev-parse','HEAD'],{cwd:repo,env,encoding:'utf8'});
  assert.equal(raw.status,128);assert.match(raw.stderr,/SYNTHETIC_SECRET/);
  assert.throws(()=>c.git('rev-parse','HEAD'),{message:'Git observation failed (exit status 128)'});
  git('config','--unset','core.compression');
 }
});

test('a commit identity that Git rejects is named by its exit status, and an empty one is refused before Git',{skip:process.platform==='win32'},t=>{
 const {c,root}=repository(t);
 const workspace=path.join(root,'worker');fs.mkdirSync(workspace);fs.writeFileSync(path.join(workspace,'code.txt'),'after');
 assert.throws(()=>commitCandidate(c,workspace,{name:'<>',email:'owner@example.com'}),{message:'Candidate Git operation failed (exit status 128)'});
 assert.throws(()=>commitCandidate(c,workspace,{name:'',email:'owner@example.com'}),/Invalid commit identity/);
 assert.throws(()=>commitCandidate(c,workspace,{name:'Owner',email:''}),/Invalid commit identity/);
});

function repository(t){
 const root=tempDir('asc-git-failure-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');fs.mkdirSync(repo);
 const git=(...args)=>execFileSync('git',args,{cwd:repo,encoding:'utf8',stdio:'pipe'}).trim();
 git('init','-q');git('config','user.name','Fixture');git('config','user.email','fixture@example.invalid');
 fs.writeFileSync(path.join(repo,'code.txt'),'before');git('add','.');git('commit','-qm','base');
 const contract={intent:'Change code',criteria:['after'],allowedPaths:['code.txt'],testArgv:['/bin/true'],riskTestArgv:[],requiredChecks:['test'],policyRevision:'owner',risks:[],unresolved:[],requiresDesign:false,design:''};
 return {root,repo,git,contract,c:new Controller({repo,base:git('rev-parse','HEAD'),contract,implementer:'worker'})};
}
// Fail only the named Git subcommand and pass every other call to the real Git, like test_project_assets.mjs.
let toolCount=0;
function withFailingGit(root,subcommand,body,run){
 const tools=path.join(root,`tools-${++toolCount}`),realGit=execFileSync('which',['git'],{encoding:'utf8'}).trim(),originalPath=process.env.PATH;fs.mkdirSync(tools);
 writeNodeExecutable(path.join(tools,'git'),`import {spawnSync} from 'node:child_process';\nconst args=process.argv.slice(2);if(args.includes(${JSON.stringify(subcommand)})){${body}}const r=spawnSync(${JSON.stringify(realGit)},args,{stdio:'inherit'});process.exit(r.status??1);\n`,0o755);
 process.env.PATH=tools+path.delimiter+originalPath;
 try{return run();}finally{process.env.PATH=originalPath;}
}
const exitWithSecret="process.stderr.write(\"fatal: cannot reach https://user:s3cr3t@example.invalid/\\n\");process.exit(3);";
const killSelf="process.kill(process.pid,'SIGKILL');";

test('Controller Git observation names the exit status or signal, without stderr',{skip:process.platform==='win32'},t=>{
 const {c,root}=repository(t);
 assert.throws(()=>c.git('rev-parse','--verify','missing^{commit}'),{message:'Git observation failed (exit status 128)'});
 withFailingGit(root,'ls-tree',exitWithSecret,()=>assert.throws(()=>c.git('ls-tree','HEAD'),{message:'Git observation failed (exit status 3)'}));
 withFailingGit(root,'ls-tree',killSelf,()=>assert.throws(()=>c.git('ls-tree','HEAD'),{message:'Git observation failed (terminated by SIGKILL)'}));
 // gitLarge sends stdout to a file descriptor; its failure is named the same way.
 withFailingGit(root,'diff',exitWithSecret,()=>assert.throws(()=>c.gitLarge('diff','HEAD','HEAD'),{message:'Git observation failed (exit status 3)'}));
});

test('candidate Git operation names the exit status or signal of the failed step',{skip:process.platform==='win32'},t=>{
 const {c,root,repo,git}=repository(t);const head=git('rev-parse','HEAD');
 const workspace=path.join(root,'worker');fs.mkdirSync(workspace);fs.writeFileSync(path.join(workspace,'code.txt'),'after');
 withFailingGit(root,'commit-tree',exitWithSecret,()=>assert.throws(()=>commitCandidate(c,workspace),{message:'Candidate Git operation failed (exit status 3)'}));
 withFailingGit(root,'commit-tree',killSelf,()=>assert.throws(()=>commitCandidate(c,workspace),{message:'Candidate Git operation failed (terminated by SIGKILL)'}));
 assert.equal(git('rev-parse','HEAD'),head);assert.equal(fs.readFileSync(path.join(repo,'code.txt'),'utf8'),'before');
});

test('verification Git index names the exit status or signal of read-tree',{skip:process.platform==='win32'},t=>{
 const {c,root,git}=repository(t);const head=git('rev-parse','HEAD'),commit=c.git('cat-file','commit',head),blobs=c.blobs(head);
 for(const [index,[body,message]] of Object.entries( [[exitWithSecret,'Verification Git index failed (exit status 3)'],[killSelf,'Verification Git index failed (terminated by SIGKILL)']])){
  const view=path.join(root,`view-${index}`);fs.mkdirSync(view);
  withFailingGit(root,'read-tree',body,()=>assert.throws(()=>createVerificationGit(view,head,commit,blobs),{message}));
 }
});

test('a migration Git failure names the exit status',t=>{
 const root=tempDir('asc-migration-git-failure-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 // The first rev-parse fails the way a non-Git start did without a reason before (#1688). A .git file that names a
 // missing directory stops Git at this directory, so the result does not depend on whether os.tmpdir() is inside a
 // repository (#1702); the migration Git env is fixed, so GIT_CEILING_DIRECTORIES cannot be set instead.
 // The target sits inside a repository on purpose, as when os.tmpdir() is inside one.
 execFileSync('git',['init','-q',root]);const inner=path.join(root,'inner');fs.mkdirSync(inner);
 fs.writeFileSync(path.join(inner,'.git'),`gitdir: ${path.join(root,'missing')}\n`);
 // Not asserted on purpose (#1702): that migration passes its 120000 ms bound to the helper. Only a real timeout shows
 // it, which takes two minutes; the reason text for any bound is covered by the gitFailureReason tests above.
 assert.throws(()=>assertWorkLocation(inner),{message:'Migration Git operation failed (exit status 128)'});
});

test('local Git children take the null device from one place (#1711)',async()=>{
 const {GIT_NULL_DEVICE}=await import('../src/source-limits.mjs');
 assert.equal(GIT_NULL_DEVICE,process.platform==='win32'?'NUL':'/dev/null');
 // host-masked-paths stats the POSIX device on purpose: it identifies Linux sandbox mounts, not a Git path. wait-loop
 // reads the text of an agent's Bash command, where /dev/null is a file the shell names (#2246), not a Git path: only
 // its comments, advice text and the one comparison of shell words are let through, so a Git call there is still caught.
 // external-change-guard reads a Bash command the same way: only its one test of a redirection's target (#2186 rev2186f).
 // #2295 (CodeRabbit, carried from #2186): that comparison alone is taken out of its line, once, and the rest of the line
 // is still checked (another /dev/null or 'NUL' added there is caught).
 const allowed=new Set(['source-limits.mjs','host-masked-paths.mjs']);
 const shellText=(name,line)=>name==='wait-loop.mjs'&&(/^\s*(?:\/\/|\*)/.test(line)||/\.includes\('\/dev\/null'\)\|\|c\.redirs\.some\(r=>r\.op==='<'&&r\.target==='\/dev\/null'\)/.test(line)||/^const FIX=|`\/dev\/null`を読む/.test(line));
 const ALLOWED_COMPARISON={'external-change-guard.mjs':"r.target.v==='/dev/null'"};
 const src=new URL('../src/',import.meta.url),spelled=[],taken=new Set();
 const checked=(name,line)=>{
  const allowedText=ALLOWED_COMPARISON[name];
  if(allowedText===undefined||taken.has(name)||!line.includes(allowedText))return line;
  taken.add(name);return line.replace(allowedText,'');
 };
 for(const name of fs.readdirSync(src).filter(n=>n.endsWith('.mjs')&&!allowed.has(n)))
  // A POSIX shell redirect in a Claude Code hook command (`2>/dev/null`) is not a Git path.
  for(const [i,line] of fs.readFileSync(new URL(name,src),'utf8').split('\n').entries())if(!shellText(name,line)&&/\/dev\/null|['"`]NUL['"`]|=NUL\b/.test(checked(name,line).replaceAll('2>/dev/null','')))spelled.push(`${name}:${i+1}`);
 assert.deepEqual(spelled,[]);
 // the comparison is found where it is allowed (else the check above would let a renamed one through unnoticed)
 assert.deepEqual([...taken],Object.keys(ALLOWED_COMPARISON));
});

test('a Git path keeps trailing spaces and loses only its line ending (#1731)',()=>{
 assert.equal(gitPathOutput('/srv/meta \n'),'/srv/meta ');
 assert.equal(gitPathOutput(Buffer.from('C:/repo/.git\r\n')),process.platform==='win32'?'C:/repo/.git':'C:/repo/.git\r');
 assert.equal(gitPathOutput('/srv/meta'),'/srv/meta');
 assert.equal(gitPathOutput('/srv/meta\n\n'),'/srv/meta\n','only one line ending is removed');
});

// #2421: where a checkout's Git files are is asked once while the same .git stays at the same place; a failure, a moved
// worktree and a new repository at the old path are asked again.
test('#2421: a repository path answer is reused only for the same checkout, and a failure is asked again',{skip:process.platform==='win32'},t=>{
 const {root,repo,git}=repository(t);
 const counted=cwd=>{const calls=[];return {calls,ask:args=>readGitOnce(cwd,args,{test:1},()=>{calls.push(args.join(' '));return spawnSync('git',args,{cwd,encoding:'utf8'});})};};
 const main=counted(repo);
 const top=main.ask(['rev-parse','--show-toplevel']).stdout;
 assert.equal(main.ask(['rev-parse','--show-toplevel']).stdout,top);
 assert.deepEqual(main.calls,['rev-parse --show-toplevel'],'the second question is answered from the first');
 const raw=readGitOnce(repo,['rev-parse','--show-toplevel'],{buffer:true},()=>assert.fail('asked again'));
 assert(Buffer.isBuffer(raw.stdout));assert.equal(raw.stdout.toString(),top,'another caller gets the same answer, as a Buffer when it reads one');
 assert.equal(main.ask(['rev-parse','--show-prefix']).stdout,'\n');assert.equal(main.ask(['rev-parse','--show-prefix']).stdout,'\n');
 assert.equal(main.calls.filter(c=>c==='rev-parse --show-prefix').length,1,'the empty prefix of the top level is an answer too');
 main.ask(['rev-parse','--verify','HEAD']);main.ask(['rev-parse','--verify','HEAD']);
 assert.equal(main.calls.filter(c=>c==='rev-parse --verify HEAD').length,2,'HEAD is read again every time');
 const plain=path.join(root,'plain');fs.mkdirSync(plain);
 const outside=counted(plain);
 assert.notEqual(outside.ask(['rev-parse','--show-toplevel']).status,0);assert.notEqual(outside.ask(['rev-parse','--show-toplevel']).status,0);
 assert.equal(outside.calls.length,2,'a failed answer is not kept');
 const wt=path.join(root,'wt');git('worktree','add','-q','-b','side',wt);
 const linked=counted(wt),first=linked.ask(['rev-parse','--absolute-git-dir']).stdout;
 linked.ask(['rev-parse','--absolute-git-dir']);assert.equal(linked.calls.length,1);
 git('worktree','move',wt,path.join(root,'moved'));
 fs.mkdirSync(wt);execFileSync('git',['init','-q'],{cwd:wt});
 const now=linked.ask(['rev-parse','--absolute-git-dir']).stdout;
 assert.equal(linked.calls.length,2,'a new repository at the path of a moved worktree is asked again');
 assert.notEqual(now,first);
 assert.equal(fs.realpathSync(gitPathOutput(now)),fs.realpathSync(path.join(wt,'.git')));
});

test('#2421: inside one Git read pass a read is done once; other options and an unrun read are read again',()=>{
 let n=0;const read=(options={},result={status:0,stdout:'x'})=>readGitOnce('/srv',['status','--porcelain'],options,()=>(n++,result));
 read();read();assert.equal(n,2,'outside a pass every read runs');
 n=0;oneGitReadPass(()=>{read();read();read({other:1});oneGitReadPass(()=>read());});
 assert.equal(n,2,'a nested pass joins the outer one; other options are another read');
 n=0;const failed={error:Object.assign(Error('spawnSync git ETIMEDOUT'),{code:'ETIMEDOUT'})};
 oneGitReadPass(()=>{read({},failed);read({},failed);});assert.equal(n,2,'a read that did not run is not kept');
 assert.throws(()=>oneGitReadPass(async()=>read()),/synchronous/);
 n=0;read();assert.equal(n,1,'the pass ended even when it threw');
});

test('#2421: a question only full commit ids decide is asked once per repository, only with replace objects off',{skip:process.platform==='win32'},t=>{
 const {repo,git}=repository(t);
 const a=git('rev-parse','HEAD');fs.writeFileSync(path.join(repo,'code.txt'),'after');git('commit','-qam','next');const b=git('rev-parse','HEAD');
 let n=0;const ask=(args,options)=>readGitOnce(repo,args,options,()=>(n++,spawnSync('git',args,{cwd:repo,encoding:'utf8'})));
 for(const args of [['merge-base',a,b],['--no-replace-objects','merge-base','--is-ancestor',b,a]]){
  n=0;const first=ask(args,{isolated:args[0]!=='--no-replace-objects'});const again=ask(args,{isolated:args[0]!=='--no-replace-objects'});
  assert.equal(n,1,args.join(' '));assert.equal(again.stdout,first.stdout);assert.equal(again.status,first.status);
 }
 assert.equal(ask(['--no-replace-objects','merge-base','--is-ancestor',b,a],{}).status,1,'not an ancestor, kept as such');
 n=0;ask(['merge-base',a,b],{});ask(['merge-base',a,b],{});assert.equal(n,2,'replace objects may apply: asked each time');
 n=0;ask(['merge-base','main',b],{isolated:true});ask(['merge-base','main',b],{isolated:true});assert.equal(n,2,'a branch name is asked each time');
 n=0;ask(['diff','--name-only','--no-renames','-z',b,'--'],{isolated:true});ask(['diff','--name-only','--no-renames','-z',b,'--'],{isolated:true});assert.equal(n,2,'the working tree is read each time');
 // CodeRabbit on #2423: configuration (diff.ignoreSubmodules) changes which paths differ between two commits, so that
 // answer is not kept for the process (a read pass still reads it once).
 n=0;ask(['diff','--name-only','--no-renames','-z',a,b,'--'],{isolated:true});ask(['diff','--name-only','--no-renames','-z',a,b,'--'],{isolated:true});assert.equal(n,2,'the paths between two commits are asked each time');
 // #2504: the tree of a commit id is asked once; a commit Git does not have, a name and replace objects are asked each time.
 const tree=['--no-replace-objects','rev-parse','--verify',`${b}^{tree}`];
 n=0;const found=ask(tree,{});assert.equal(ask(tree,{}).stdout,found.stdout);assert.equal(n,1,'a found tree is kept');
 const missing=['--no-replace-objects','rev-parse','--verify',`${'0'.repeat(40)}^{tree}`];
 n=0;assert.notEqual(ask(missing,{}).status,0);ask(missing,{});assert.equal(n,2,'a tree Git could not find is asked again');
 n=0;ask(['--no-replace-objects','rev-parse','--verify','HEAD^{tree}'],{});ask(['--no-replace-objects','rev-parse','--verify','HEAD^{tree}'],{});assert.equal(n,2,'HEAD is asked each time');
 n=0;ask(['rev-parse','--verify',`${b}^{tree}`],{});ask(['rev-parse','--verify',`${b}^{tree}`],{});assert.equal(n,2,'replace objects may apply: asked each time');
});

// #2919: one review-run read the base's light-path.json 9 to 14 times (a listing and a show each). Within one call
// (oneGitInvocation) a blob read by its id is read once; a listing, a name, another form, a read that failed and the
// next call read again. pinnedInCall keeps a value for the call only, and reads nothing outside a call. A commit id
// names a commit once per repository.
test('#2919: inside one call a blob is read once; a listing, a failure and another call read again',{skip:process.platform==='win32'},async t=>{
 const {repo,git}=repository(t);
 const head=git('rev-parse','HEAD'),blob=git('rev-parse','HEAD:code.txt');
 let n=0;const ask=(args,options={})=>readGitOnce(repo,args,options,()=>(n++,spawnSync('git',args,{cwd:repo,encoding:'utf8'})));
 const text=['cat-file','blob',blob];
 n=0;ask(text);ask(text);assert.equal(n,2,'outside a call every read runs');
 n=0;await oneGitInvocation(async()=>{
  assert.equal(ask(text).stdout,'before');await null;assert.equal(ask(text).stdout,'before');oneGitInvocation(()=>ask(text));
 });
 assert.equal(n,1,'across an await, and in a nested call, it is read once');
 n=0;oneGitInvocation(()=>ask(text));oneGitInvocation(()=>ask(text));assert.equal(n,2,'the next call reads again');
 for(const [args,why] of [[['ls-tree','-z','--full-tree',head,'--','code.txt'],'a listing'],[['cat-file','blob','HEAD:code.txt'],'a name'],[['cat-file','blob','0'.repeat(40)],'a blob Git does not have'],[['cat-file','-p',blob],'another form']]){
  n=0;oneGitInvocation(()=>{ask(args);ask(args);});assert.equal(n,2,`${why} is read each time`);
 }
 // A commit named by its id (host-session resolves the base once and asks again), kept as the tree of a commit id is.
 const commit=['rev-parse','--verify','--quiet',`${head}^{commit}`];
 n=0;ask(commit,{isolated:true});assert.equal(ask(commit,{isolated:true}).stdout.trim(),head);assert.equal(n,1,'a found commit is kept');
 for(const [args,why] of [[['rev-parse','--verify','--quiet','HEAD^{commit}'],'HEAD'],[['rev-parse','--verify','--quiet',`${'0'.repeat(40)}^{commit}`],'a commit Git does not have']]){
  n=0;ask(args,{isolated:true});ask(args,{isolated:true});assert.equal(n,2,`${why} is asked each time`);
 }
 n=0;ask(commit);ask(commit);assert.equal(n,2,'replace objects may apply: asked each time');
 let reads=0;const pin=()=>pinnedInCall('k',()=>(reads++,'v'));
 assert.equal(pin(),undefined);assert.equal(reads,0,'outside a call nothing is read');
 oneGitInvocation(()=>{assert.equal(pin(),'v');assert.equal(pin(),'v');pinnedInCall('none',()=>(reads++,undefined));pinnedInCall('none',()=>(reads++,undefined));});
 assert.equal(reads,3,'a value is read once a call; undefined is read again');
 oneGitInvocation(()=>pin());assert.equal(reads,4,'the next call reads again');
});

// CodeRabbit on #2423: Git looks past a `.git` directory that is no Git directory, and core.worktree moves the top level
// while the `.git` stays the same: neither may give back an earlier answer.
test('#2421: a location answer is not kept past an empty .git directory, nor past a configuration change',{skip:process.platform==='win32'},t=>{
 const {root,repo,git}=repository(t);
 const counted=cwd=>{const calls=[];return {calls,ask:args=>readGitOnce(cwd,args,{test:2},()=>{calls.push(args.join(' '));return spawnSync('git',args,{cwd,encoding:'utf8'});})};};
 const sub=path.join(repo,'sub');fs.mkdirSync(path.join(sub,'.git'),{recursive:true});
 const inSub=counted(sub);
 assert.equal(fs.realpathSync(gitPathOutput(inSub.ask(['rev-parse','--show-toplevel']).stdout)),fs.realpathSync(repo),'Git looks past the empty .git');
 const before=fs.statSync(path.join(sub,'.git')).ino;
 execFileSync('git',['init','-q'],{cwd:sub});assert.equal(fs.statSync(path.join(sub,'.git')).ino,before,'the same .git directory');
 assert.equal(fs.realpathSync(gitPathOutput(inSub.ask(['rev-parse','--show-toplevel']).stdout)),fs.realpathSync(sub),'the new repository, not the kept parent');
 assert.equal(inSub.calls.length,2);
 const main=counted(repo);
 main.ask(['rev-parse','--show-toplevel']);main.ask(['rev-parse','--show-toplevel']);assert.equal(main.calls.length,1);
 const elsewhere=path.join(root,'elsewhere');fs.mkdirSync(elsewhere);git('config','core.worktree',elsewhere);
 const moved=main.ask(['rev-parse','--show-toplevel']);
 assert.equal(main.calls.length,2,'a configuration change asks again');
 assert.equal(fs.realpathSync(gitPathOutput(moved.stdout)),fs.realpathSync(elsewhere));
});

// #2504: in a Git directory itself (the `.git` of a checkout, a linked worktree's Git directory) where it is and its common
// directory are asked once while the same directory with the same commondir file stays there; other questions run each time.
test('#2504: a Git directory gives its location answers once, and again after it is replaced or its commondir changes',{skip:process.platform==='win32'},t=>{
 const {root,repo,git}=repository(t);
 const counted=cwd=>{const calls=[];return {calls,ask:args=>readGitOnce(cwd,args,{test:2504},()=>{calls.push(args.join(' '));return spawnSync('git',args,{cwd,encoding:'utf8'});})};};
 const common=['rev-parse','--path-format=absolute','--git-common-dir'],dotGit=path.join(repo,'.git');
 const inGit=counted(dotGit);
 const first=inGit.ask(common).stdout;assert.equal(inGit.ask(common).stdout,first);
 inGit.ask(['rev-parse','--absolute-git-dir']);inGit.ask(['rev-parse','--absolute-git-dir']);
 assert.deepEqual(inGit.calls,[common.join(' '),'rev-parse --absolute-git-dir'],'each location question is asked once');
 assert.equal(fs.realpathSync(gitPathOutput(first)),fs.realpathSync(dotGit));
 inGit.ask(['rev-parse','--verify','HEAD']);inGit.ask(['rev-parse','--verify','HEAD']);
 assert.equal(inGit.calls.filter(c=>c==='rev-parse --verify HEAD').length,2,'HEAD is read again every time');
 const wt=path.join(root,'wt');git('worktree','add','-q','-b','side',wt);
 const linkedDir=gitPathOutput(execFileSync('git',['rev-parse','--absolute-git-dir'],{cwd:wt,encoding:'utf8'}));
 const linked=counted(linkedDir);
 assert.equal(fs.realpathSync(gitPathOutput(linked.ask(common).stdout)),fs.realpathSync(dotGit));linked.ask(common);
 assert.equal(linked.calls.length,1);
 // Another common directory named by the commondir file: asked again.
 const other=path.join(root,'other');execFileSync('git',['init','-q','--bare',other]);
 fs.writeFileSync(path.join(linkedDir,'commondir'),`${other}\n`);
 assert.equal(fs.realpathSync(gitPathOutput(linked.ask(common).stdout)),fs.realpathSync(other),'the new common directory, not the kept one');
 assert.equal(linked.calls.length,2);
 // A repository made again at the same path is another directory: asked again.
 const again=path.join(root,'again');execFileSync('git',['init','-q',again]);
 const inAgain=counted(path.join(again,'.git'));inAgain.ask(common);inAgain.ask(common);assert.equal(inAgain.calls.length,1);
 fs.rmSync(path.join(again,'.git'),{recursive:true,force:true});execFileSync('git',['init','-q'],{cwd:again});
 inAgain.ask(common);assert.equal(inAgain.calls.length,2,'a new Git directory at the same path is asked again');
 // CodeRabbit on #2507: a directory Git does not take as a Git directory (a HEAD it rejects) keeps nothing, and a
 // commondir that names a link gives another answer when the link leads elsewhere.
 const bare=path.join(repo,'bare');execFileSync('git',['init','-q','--bare',bare]);
 const head=fs.readFileSync(path.join(bare,'HEAD'),'utf8');fs.writeFileSync(path.join(bare,'HEAD'),'not a head\n');
 const inBare=counted(bare);
 assert.equal(fs.realpathSync(gitPathOutput(inBare.ask(common).stdout)),fs.realpathSync(dotGit),'Git looks past it to the parent');
 fs.writeFileSync(path.join(bare,'HEAD'),head);
 assert.equal(fs.realpathSync(gitPathOutput(inBare.ask(common).stdout)),fs.realpathSync(bare),'the repaired directory itself, not a kept parent');
 assert.equal(inBare.calls.length,2);
 // A configuration Git refuses (an unknown extension) makes the question fail, and putting it back asks again (CodeRabbit on #2507).
 inBare.ask(common);assert.equal(inBare.calls.length,2,'kept while the configuration stays the same');
 const config=fs.readFileSync(path.join(bare,'config'),'utf8');
 fs.writeFileSync(path.join(bare,'config'),config.replace('repositoryformatversion = 0','repositoryformatversion = 1')+'[extensions]\n\tunknownExtensionForTest = true\n');
 assert.notEqual(inBare.ask(common).status,0,'Git refuses the repository now');
 fs.writeFileSync(path.join(bare,'config'),config);
 assert.equal(inBare.ask(common).status,0);assert.equal(inBare.calls.length,4,'each configuration is asked about');
 const linkedAgain=path.join(root,'wt2');git('worktree','add','-q','-b','side2',linkedAgain);
 const linkedAgainDir=gitPathOutput(execFileSync('git',['rev-parse','--absolute-git-dir'],{cwd:linkedAgain,encoding:'utf8'}));
 const second=path.join(root,'second');execFileSync('git',['init','-q','--bare',second]);
 const link=path.join(root,'common-link');fs.symlinkSync(dotGit,link);fs.writeFileSync(path.join(linkedAgainDir,'commondir'),`${link}\n`);
 const viaLink=counted(linkedAgainDir);
 assert.equal(fs.realpathSync(gitPathOutput(viaLink.ask(common).stdout)),fs.realpathSync(dotGit));viaLink.ask(common);assert.equal(viaLink.calls.length,1);
 fs.unlinkSync(link);fs.symlinkSync(second,link);
 assert.equal(fs.realpathSync(gitPathOutput(viaLink.ask(common).stdout)),fs.realpathSync(second),'the link leads elsewhere now: asked again');
 assert.equal(viaLink.calls.length,2);
 // The same for a checkout whose `.git` has a HEAD Git rejects: Git looks past it to the parent, and the repaired one is
 // asked again (review r0-b185e1a68 Q1).
 const nested=path.join(repo,'nested');execFileSync('git',['init','-q',nested]);
 const nestedHead=fs.readFileSync(path.join(nested,'.git','HEAD'),'utf8');fs.writeFileSync(path.join(nested,'.git','HEAD'),'not a head\n');
 const inNested=counted(nested);
 assert.equal(fs.realpathSync(gitPathOutput(inNested.ask(['rev-parse','--show-toplevel']).stdout)),fs.realpathSync(repo),'Git looks past it to the parent');
 fs.writeFileSync(path.join(nested,'.git','HEAD'),nestedHead);
 assert.equal(fs.realpathSync(gitPathOutput(inNested.ask(['rev-parse','--show-toplevel']).stdout)),fs.realpathSync(nested),'the repaired checkout, not the kept parent');
 assert.equal(inNested.calls.length,2);
});

// #2421 r0-Q1: `.git/shallow` cuts a shallow clone's history, and another process may deepen it during a run, so no
// answer is kept there; a linked worktree finds the shallow file in the common directory.
test('#2421: in a shallow clone a commit-id question is asked each time, so deepening gives the new answer',{skip:process.platform==='win32'},t=>{
 const {root,repo,git}=repository(t);
 const old=git('rev-parse','HEAD');git('tag','old');fs.writeFileSync(path.join(repo,'code.txt'),'after');git('commit','-qam','next');const tip=git('rev-parse','HEAD');
 const shallow=path.join(root,'shallow'),linked=path.join(root,'linked');
 execFileSync('git',['clone','-q','--depth','1',`file://${repo}`,shallow],{stdio:'pipe'});
 const inShallow=(...args)=>execFileSync('git',args,{cwd:shallow,encoding:'utf8',stdio:'pipe'});
 inShallow('fetch','-q','--depth','1','origin','tag','old');inShallow('worktree','add','-q','--detach',linked,tip);
 const args=['--no-replace-objects','merge-base','--is-ancestor',old,tip];
 let n=0;const ask=cwd=>readGitOnce(cwd,args,{},()=>(n++,spawnSync('git',args,{cwd,encoding:'utf8'}))).status;
 assert.equal(ask(shallow),1,'the cut history does not reach the old commit');assert.equal(ask(shallow),1);assert.equal(ask(linked),1);
 assert.equal(n,3,'nothing kept in a shallow clone');
 inShallow('fetch','-q','--unshallow');
 assert.equal(fs.existsSync(path.join(shallow,'.git','shallow')),false);
 assert.equal(ask(shallow),0,'deepened: the new answer, not a kept one');assert.equal(ask(linked),0,'the linked worktree too');
});

test('#2421: with grafts a commit-id question is asked each time',{skip:process.platform==='win32'},t=>{
 const {repo,git}=repository(t);
 const a=git('rev-parse','HEAD');fs.writeFileSync(path.join(repo,'code.txt'),'after');git('commit','-qam','next');const b=git('rev-parse','HEAD');
 fs.mkdirSync(path.join(repo,'.git','info'),{recursive:true});fs.writeFileSync(path.join(repo,'.git','info','grafts'),`${b}\n`);
 let n=0;const args=['merge-base',a,b];const ask=()=>readGitOnce(repo,args,{isolated:true},()=>(n++,spawnSync('git',args,{cwd:repo,encoding:'utf8'})));
 ask();ask();assert.equal(n,2);
});
