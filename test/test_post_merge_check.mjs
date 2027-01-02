import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';
import {postMergeCheck,readOnlyGit,defaultGitRunner,parseStatus,parseWorktreeList} from '../src/post-merge-check.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();
const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
// #2003 K4: the post-merge cleanup check against real Git repositories. Each test changes one fact of a merged PR.
const ENV={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_'))),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',
 GIT_AUTHOR_NAME:'t',GIT_AUTHOR_EMAIL:'t@example.invalid',GIT_COMMITTER_NAME:'t',GIT_COMMITTER_EMAIL:'t@example.invalid'};
function g(cwd,...args){
 const p=spawnSync('git',['-c','init.defaultBranch=main','-c','commit.gpgsign=false',...args],{cwd,encoding:'utf8',env:ENV});
 if(p.status!==0)throw Error(`git ${args.join(' ')}: ${p.stderr}`);
 return p.stdout.trim();
}
// POSIX shell words as the printed commands quote them: bare words, or '…' with '\'' for a quote (CodeRabbit on #2020:
// a temporary directory with a space must still pass).
const sh=v=>/^[A-Za-z0-9_./@:+-]+$/.test(v)?v:`'${v.replace(/'/g,`'\\''`)}'`;
function words(command){
 const out=[];let m;const re=/'((?:[^']|'\\'')*)'|(\S+)/g;
 while((m=re.exec(command)))out.push(m[1]!==undefined?m[1].replace(/'\\''/g,"'"):m[2]);
 return out;
}
function write(file,text){fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);}

/**
 * A remote, the user's clone (main checked out, behind the remote after the merge) and the PR worktree
 * `.worktrees/wt` on feature/1-x. `merge` is how the forge merged the PR: 'merge' or 'squash'.
 */
function fixture({merge='merge',upstream=true}={}){
 const dir=tempDir('asc post-merge '),remote=path.join(dir,'remote.git'),repo=path.join(dir,'repo');
 g(dir,'init','--bare','-q',remote);
 g(dir,'clone','-q',remote,repo);
 write(path.join(repo,'.gitignore'),'node_modules/\ntmp/\n.DS_Store\n');write(path.join(repo,'a.txt'),'a\n');
 g(repo,'add','.');g(repo,'commit','-qm','base');g(repo,'push','-q','origin','main');
 const wt=path.join(repo,'.worktrees','wt');
 g(repo,'worktree','add','-q','-b','feature/1-x',wt,'main');
 write(path.join(wt,'b.txt'),'b\n');g(wt,'add','.');g(wt,'commit','-qm','feature');
 g(wt,'push','-q',...(upstream?['-u']:[]),'origin','feature/1-x');
 const head=g(wt,'rev-parse','HEAD'),before=g(repo,'rev-parse','main');
 // The forge merges the PR: main is unchanged since the branch point, so the merged tree is the PR HEAD tree.
 const tree=g(repo,'rev-parse',`${head}^{tree}`);
 const mergeCommit=g(repo,'commit-tree',tree,'-p',before,...(merge==='merge'?['-p',head]:[]),'-m',merge==='merge'?'Merge PR':'Squash PR');
 g(repo,'push','-q','origin',`${mergeCommit}:refs/heads/main`);
 g(repo,'fetch','-q','origin');
 // A dependency directory and OS metadata are ignored and removed with the worktree.
 write(path.join(wt,'node_modules','x','index.js'),'x');write(path.join(wt,'.DS_Store'),'x');
 return {dir,remote,repo,wt,head,mergeCommit,before,options:{repo,head,mergeCommit,base:'main',worktrees:[wt]}};
}
const check=(f,extra={},runner)=>postMergeCheck({...f.options,...extra},runner?{runner}:{});
const itemOf=(result,name,index=0)=>result.worktrees[index].items.find(i=>i.name===name);
// Everything the check could change: refs, worktrees, index files and the working trees' status.
function snapshot(f){
 // --no-optional-locks: the snapshot's own git status must not refresh an index (Linux CI saw that as a change).
 return [g(f.repo,'for-each-ref'),g(f.repo,'worktree','list','--porcelain'),g(f.repo,'--no-optional-locks','status','--porcelain','--ignored'),g(f.wt,'--no-optional-locks','status','--porcelain','--ignored'),
  fs.statSync(path.join(f.repo,'.git','index')).mtimeMs,fs.statSync(path.join(f.repo,'.git','worktrees','wt','index')).mtimeMs].join('\n');
}

test('a merged, clean PR worktree passes with only read-only Git calls and prints the commands in order',()=>{
 const f=fixture(),before=snapshot(f),log=[];
 const result=check(f,{},(cwd,args)=>{log.push(args);return defaultGitRunner(cwd,args);});
 assert.equal(result.passed,true,JSON.stringify(result,null,1));
 assert.equal(snapshot(f),before,'the check changed nothing');
 // Written independently of the implementation: no call can write a ref, the index, a worktree or the network.
 const allowed=['worktree list','status','rev-parse','merge-base','cat-file','for-each-ref','ls-files','check-ref-format'];
 for(const args of log)assert(allowed.includes(args[0]==='worktree'?`worktree ${args[1]}`:args[0]),args.join(' '));
 assert.equal(result.deletionAuthorized,false);
 assert.deepEqual(itemOf(result,'workingTree').dependencies,['node_modules/']);
 // The sync names the checked SHA and keeps ignored files the fast-forward would overwrite (CodeRabbit on #2020).
 assert.deepEqual(result.commands,[`git -C ${sh(f.repo)} merge --ff-only --no-overwrite-ignore ${f.mergeCommit}`,`git -C ${sh(f.repo)} worktree remove ${sh(f.wt)}`,`git -C ${sh(f.repo)} branch -d feature/1-x`]);
 // The printed commands do what the check said, without --force.
 for(const c of result.commands){const [git,flag,cwd,...args]=words(c);assert.deepEqual([git,flag],['git','-C']);g(cwd,...args);}
 assert.equal(fs.existsSync(f.wt),false);
 assert.equal(g(f.repo,'rev-parse','main'),f.mergeCommit);
 assert.equal(g(f.repo,'branch','--list','feature/1-x'),'');
});

test('each representative violation fails its item, the whole check, and drops the removal command',()=>{
 const cases=[
  ['uncommitted change','workingTree',f=>write(path.join(f.wt,'b.txt'),'changed\n')],
  ['staged rename','workingTree',f=>g(f.wt,'mv','b.txt','c.txt')],
  ['untracked file','workingTree',f=>write(path.join(f.wt,'notes.md'),'x')],
  ['ignored own data','workingTree',f=>write(path.join(f.wt,'tmp','result.json'),'{}')],
  ['merge in progress','workingTree',f=>write(path.join(f.repo,'.git','worktrees','wt','MERGE_HEAD'),`${f.head}\n`)],
  ['unpushed commit','headInPr',f=>{write(path.join(f.wt,'d.txt'),'d');g(f.wt,'add','.');g(f.wt,'commit','-qm','later');}],
  ['other branch checked out','headInPr',f=>{g(f.wt,'checkout','-q','-b','feature/2-y');write(path.join(f.wt,'e.txt'),'e');g(f.wt,'add','.');g(f.wt,'commit','-qm','other');}],
  ['locked worktree','registered',f=>g(f.repo,'worktree','lock',f.wt)]
 ];
 for(const [label,name,change] of cases){
  const f=fixture();change(f);
  const result=check(f);
  assert.equal(result.passed,false,label);
  assert.notEqual(itemOf(result,name).status,'pass',`${label}: ${JSON.stringify(result.worktrees[0].items)}`);
  assert.equal(result.worktrees[0].removable,false,label);
  assert(!result.commands.some(c=>c.includes('worktree remove')),label);
 }
});

test('another work\'s worktree, the main worktree and an unknown path are never removal candidates',()=>{
 const f=fixture();
 // Created from main before the merge and never committed to: its HEAD is an ancestor of the PR HEAD, but holds no PR commit.
 const fresh=path.join(f.repo,'.worktrees','fresh');g(f.repo,'worktree','add','-q','-b','feature/3-z',fresh,'main');
 const result=check(f,{worktrees:[fresh,f.repo,path.join(f.dir,'missing'),f.wt]});
 assert.equal(result.passed,false);
 assert.equal(itemOf(result,'headInPr',0).status,'pass');
 assert.equal(itemOf(result,'ownWork',0).status,'fail');
 assert.equal(itemOf(result,'registered',1).status,'fail');
 assert.equal(itemOf(result,'registered',2).status,'fail');
 assert.equal(result.worktrees[3].removable,true,'one failure does not hold the other targets');
 assert.deepEqual(result.commands.filter(c=>c.includes('worktree remove')),[`git -C ${sh(f.repo)} worktree remove ${sh(f.wt)}`]);
});

test('a HEAD that does not match, or objects that were not fetched, fail without judging the worktree',()=>{
 const f=fixture();
 const wrong=check(f,{head:'e'.repeat(40)});
 assert.equal(wrong.passed,false);assert.equal(wrong.items.find(i=>i.name==='prHead').status,'fail');
 assert.match(wrong.items.find(i=>i.name==='prHead').detail,/refs\/pull\/<PR>\/head/);
 assert.equal(wrong.worktrees[0].removable,false);assert.deepEqual(wrong.commands,[]);
 // A PR HEAD that exists locally but is not the worktree's history (squash: no second parent to pair with).
 const sq=fixture({merge:'squash'}),other=f.before;
 const mismatch=check(sq,{head:sq.before});
 assert.equal(mismatch.passed,false);assert.equal(itemOf(mismatch,'headInPr').status,'fail');assert.equal(mismatch.worktrees[0].removable,false);
 // A stale remote-tracking ref: the merge commit is not on origin/main yet.
 g(f.repo,'update-ref','refs/remotes/origin/main',other);
 const stale=check(f);
 assert.equal(stale.passed,false);assert.equal(stale.items.find(i=>i.name==='mergeOnRemote').status,'fail');
});

test('unreadable Git fails closed and a write subcommand never reaches the runner',()=>{
 const f=fixture();
 const broken=check(f,{},(cwd,args)=>args[0]==='status'?{status:128,stdout:'',stderr:'fatal'}:defaultGitRunner(cwd,args));
 assert.equal(broken.passed,false);assert.equal(itemOf(broken,'workingTree').status,'unreadable');
 const missing=check(f,{},(cwd,args)=>args[0]==='merge-base'?{status:null,stdout:'',stderr:'',error:{code:'ENOENT'}}:defaultGitRunner(cwd,args));
 assert.equal(missing.passed,false);
 let called=false;const git=readOnlyGit(()=>{called=true;return {status:0,stdout:''};});
 for(const args of [['worktree','remove','x'],['branch','-d','x'],['fetch','origin'],['update-ref','refs/heads/main','x'],['merge','--ff-only','x']])assert.throws(()=>git('/',args),/not read-only/);
 assert.equal(called,false);
 assert.throws(()=>check({options:{...f.options,repo:f.dir}}),/failed|exit/);
});

test('the merge target is fast-forwarded only from a clean worktree and never over local commits',()=>{
 const synced=fixture();g(synced.repo,'merge','-q','--ff-only','origin/main');
 const s=check(synced);assert.equal(s.baseSync.status,'pass');assert(!s.commands.some(c=>c.includes('--ff-only')));
 const dirty=fixture();write(path.join(dirty.repo,'a.txt'),'local edit\n');
 const d=check(dirty);assert.equal(d.passed,false);assert.equal(d.baseSync.status,'fail');assert(!d.commands.some(c=>c.includes('--ff-only')));
 assert.equal(d.worktrees[0].removable,true,'a held merge target does not hold the worktree');
 const ahead=fixture();write(path.join(ahead.repo,'f.txt'),'f');g(ahead.repo,'add','.');g(ahead.repo,'commit','-qm','local');
 const a=check(ahead);assert.equal(a.baseSync.status,'fail');assert.match(a.baseSync.detail,/diverged|local commits/);
 // Not checked out anywhere: a compare-and-swap update-ref from the old value.
 const free=fixture();g(free.repo,'checkout','-q','--detach');
 const r=check(free);assert.equal(r.baseSync.status,'pass');
 const old=g(free.repo,'rev-parse','main');
 assert.equal(r.commands[0],`git -C ${sh(free.repo)} update-ref refs/heads/main ${free.mergeCommit} ${old}`);
});

test('ignored paths: --allow-ignored accepts checked data but not a nested repository',()=>{
 const f=fixture();write(path.join(f.wt,'tmp','cache.bin'),'x');
 assert.equal(check(f).passed,false);
 const allowed=check(f,{allowIgnored:['tmp']});
 assert.equal(allowed.passed,true,JSON.stringify(allowed.worktrees[0].items));
 g(path.join(f.wt,'tmp'),'init','-q','nested');
 const nested=check(f,{allowIgnored:['tmp']});
 assert.equal(nested.passed,false);assert.match(itemOf(nested,'workingTree').detail,/nested repositories: tmp\/nested\/.git/);
 for(const bad of ['../x','/abs','tmp/','a/./b',''])assert.throws(()=>check(f,{allowIgnored:[bad]}),/--allow-ignored/);
});

test('without an upstream, branch -d is judged by the HEAD where it runs (CodeRabbit on #2020)',()=>{
 // The main worktree is detached on the old base: update-ref moves main but not that HEAD, so branch -d would refuse.
 const detached=fixture({upstream:false});g(detached.repo,'checkout','-q','--detach');
 const a=check(detached);assert.equal(itemOf(a,'branchDelete').status,'fail');assert(!a.commands.some(c=>c.includes('branch -d')));
 // The main worktree holds main, but the sync is held (a tracked change): branch -d would compare with the old HEAD.
 const held=fixture({upstream:false});write(path.join(held.repo,'a.txt'),'edit\n');
 const b=check(held);assert.equal(b.baseSync.status,'fail');assert.equal(itemOf(b,'branchDelete').status,'fail');assert(!b.commands.some(c=>c.includes('branch -d')));
 // The sync passes: after it, branch -d in the main worktree succeeds.
 const synced=fixture({upstream:false});
 const c=check(synced);assert.equal(c.passed,true,JSON.stringify(c.worktrees[0].items));
 for(const command of c.commands){const [,,cwd,...args]=words(command);g(cwd,...args);}
 assert.equal(g(synced.repo,'branch','--list','feature/1-x'),'');
});

test('a squash merge keeps the local branch when git branch -d would refuse it',()=>{
 const f=fixture({merge:'squash',upstream:false});
 const result=check(f);
 assert.equal(result.worktrees[0].removable,true,JSON.stringify(result.worktrees[0].items));
 assert.equal(itemOf(result,'branchDelete').status,'fail');assert.match(itemOf(result,'branchDelete').detail,/branch -d would refuse/);
 assert.equal(result.passed,false);
 assert(!result.commands.some(c=>c.includes('branch -d')));assert(!result.commands.some(c=>/-D|--force/.test(c)));
});

test('parsers read NUL-separated Git output and reject what they do not know',()=>{
 assert.deepEqual(parseStatus(' M a\0R  new\0old\0?? u\0!! node_modules/\0'),{tracked:['a','new'],untracked:['u'],ignored:['node_modules/']});
 assert.throws(()=>parseStatus('garbage\0'),/unexpected git status entry/);
 const list=parseWorktreeList('worktree /r\0HEAD a\0branch refs/heads/main\0\0worktree /r/w\0HEAD b\0detached\0locked why\0\0');
 assert.deepEqual(list.map(w=>[w.path,w.branch,w.detached,w.locked]),[['/r','main',false,false],['/r/w',null,true,true]]);
});

test('the CLI exits 0 when everything passes, 2 when an item fails and 1 on invalid arguments',()=>{
 const f=fixture(),run=(...args)=>spawnSync(process.execPath,[cli,'post-merge-check',...args],{encoding:'utf8',env:ENV});
 const args=[f.repo,'--head',f.head,'--merge-commit',f.mergeCommit,'--base','main','--worktree',f.wt];
 const ok=run(...args);assert.equal(ok.status,0,ok.stderr);assert.equal(JSON.parse(ok.stdout).schema,'asc-post-merge-check/v1');
 write(path.join(f.wt,'notes.md'),'x');
 const held=run(...args);assert.equal(held.status,2);assert.equal(JSON.parse(held.stdout).passed,false);
 for(const bad of [[f.repo,'--head',f.head,'--base','main','--worktree',f.wt],[f.repo,'--head',f.head,'--merge-commit',f.mergeCommit,'--base','main'],[...args,'--head',f.head],[...args,'--force','x'],[...args,'--worktree']]){
  const r=run(...bad);assert.equal(r.status,1,bad.join(' '));
 }
 const help=spawnSync(process.execPath,[cli,'post-merge-check','--help'],{encoding:'utf8'});assert.equal(help.status,0);assert.match(help.stdout,/post-merge-check/);
});

// Independent review of PR K4 (Medium 1, Low 1 and Low 3): each case below must fail closed or judge the merge method right.
test('a repository inside a dependency directory holds the worktree',()=>{
 const f=fixture();g(path.join(f.wt,'node_modules'),'init','-q','editable');
 const result=check(f);
 assert.equal(result.passed,false);assert.match(itemOf(result,'workingTree').detail,/nested repositories: node_modules\/editable\/.git/);
 assert(!result.commands.some(c=>c.includes('worktree remove')));
});

test('a rebase merge is judged by the PR HEAD and the first parent, and a wrong pairing of a merge commit fails',()=>{
 const f=fixture({merge:'squash'});// one rebased commit has the same shape as a squash: a single parent on the old base
 const r=check(f);
 assert.equal(r.items.find(i=>i.name==='pairing').status,'info');assert.equal(r.worktrees[0].removable,true,JSON.stringify(r.worktrees[0].items));
 const fresh=path.join(f.repo,'.worktrees','fresh');g(f.repo,'worktree','add','-q','-b','feature/3-z',fresh,f.before);
 assert.equal(itemOf(check(f,{worktrees:[fresh]}),'ownWork').status,'fail');
 const m=fixture();
 const wrong=check(m,{head:m.before});
 assert.equal(wrong.passed,false);assert.equal(wrong.items.find(i=>i.name==='pairing').status,'fail');
});

test('missing refs and objects, a nested worktree, a removed worktree directory and a submodule fail',()=>{
 const noRemote=fixture();g(noRemote.repo,'update-ref','-d','refs/remotes/origin/main');
 const a=check(noRemote);assert.equal(a.passed,false);assert.equal(a.items.find(i=>i.name==='remoteRef').status,'fail');assert.deepEqual(a.commands,[]);
 const noMerge=fixture();
 const b=check(noMerge,{mergeCommit:'f'.repeat(40)});assert.equal(b.passed,false);assert.equal(b.items.find(i=>i.name==='mergeCommit').status,'fail');
 const nested=fixture();g(nested.repo,'worktree','add','-q','-b','feature/4-n',path.join(nested.wt,'inner'),'main');
 const c=check(nested);assert.equal(itemOf(c,'otherWorktrees').status,'fail');
 const gone=fixture();const other=path.join(gone.repo,'.worktrees','gone');g(gone.repo,'worktree','add','-q','-b','feature/5-g',other,gone.head);fs.rmSync(other,{recursive:true});
 const d=check(gone,{worktrees:[gone.wt,other]});assert.equal(d.passed,false);assert.equal(d.worktrees[1].removable,false);assert.match(itemOf(d,'registered',1).detail,/does not exist/);
 const sub=fixture(),lib=path.join(sub.dir,'lib');g(sub.dir,'init','-q',lib);write(path.join(lib,'x'),'x');g(lib,'add','.');g(lib,'commit','-qm','lib');
 g(sub.wt,'-c','protocol.file.allow=always','submodule','add','-q',lib,'lib');g(sub.wt,'commit','-qm','add lib');
 const e=check(sub);assert.equal(e.passed,false);assert.match(itemOf(e,'workingTree').detail,/^initialized submodules: lib$/);
 const seq=fixture();fs.mkdirSync(path.join(seq.repo,'.git','worktrees','wt','sequencer'));
 assert.match(itemOf(check(seq),'workingTree').detail,/in progress: sequencer/);
});

// The post-merge procedure points at the CLI, keeps the rules it cannot observe, and names only flags the CLI accepts.
test('post-merge.md uses post-merge-check and keeps the unobservable checks for the Agent',()=>{
 const post=fs.readFileSync(new URL('../skills/asc/references/post-merge.md',import.meta.url),'utf8');
 const help=spawnSync(process.execPath,[cli,'post-merge-check','--help'],{encoding:'utf8'}).stdout;
 const usage=/`post-merge-check ([^`]+)`/.exec(post)?.[1];assert(usage,'post-merge.md names post-merge-check');
 for(const flag of usage.match(/--[a-z-]+/g))assert(help.includes(flag),flag);
 for(const phrase of ['出力は削除の許可ではない','継続中のAgent・プロセス・別Issueの利用。','は確認し、あれば保持する','読めない項目を無いと扱わない','`--force`・`-D`・一括削除は使わない'])assert(post.includes(phrase),phrase);
});
