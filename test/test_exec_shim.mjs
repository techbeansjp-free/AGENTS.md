/**
 * The exec-time shim for gh and git (opt-in): the launcher judges the words the program is really started with, so a
 * wrapper the static hook cannot read does not get past what the hook stops, and rows 2–5 of the table (gh pr merge
 * --admin, a force push, a push to the default branch, gh repo delete) are stopped at exec time.
 *
 * Every call here reaches only fakes: gh is a script that records its words, and git is a script that records them and
 * runs the real git for everything but a call that may write another repository (push, send-pack, http-push,
 * receive-pack, remote-<helper>, svn, p4: recorded, never sent; their destinations are paths that do not exist and
 * example.invalid). Each test first checks that the program the
 * launcher resolves is the fake.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {toolDecision,FAILED_CHECK} from '../src/edit-context.mjs';
import {guided} from '../src/write-guidance.mjs';
import {writeEvidence,revokeEvidence,EVIDENCE_TTL_MS} from '../src/merge-evidence.mjs';
import {launcherText,shimShape,shimVerdict,mayBeStopped,pushShape,gitCall,impliedPush,pushRemote,pushesWhereFetched,writesBranch,envConfigWords,GIT_FAST_CONFIG,ROW_REASONS,MARKER,LOG,REFUSED,failedJudgeReason,unknownLeadingOption,configListRead} from '../src/exec-shim.mjs';
import {writeShimDir,sessionStart,envLine,pinnedEnv,codexShim,STALE_MS} from '../src/exec-shim-session.mjs';
import {projectAssets,uninstallProjectAssets,SETTINGS_HOOKS,EXEC_SHIM_HOOK_COMMAND} from '../src/project-assets.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const REAL_GIT=spawnSync('sh',['-c','command -v git'],{encoding:'utf8'}).stdout.trim();
const H='0123456789abcdef0123456789abcdef01234567',OTHER='f'.repeat(40);
const BASE_ENV={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_')&&!k.startsWith('ASC_')&&k!=='CLAUDE_PROJECT_DIR')),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',
 GIT_AUTHOR_NAME:'t',GIT_AUTHOR_EMAIL:'t@example.invalid',GIT_COMMITTER_NAME:'t',GIT_COMMITTER_EMAIL:'t@example.invalid'};

// The fakes: they record "<name> <words>" (one call per line), copy stdin to stdout, write to stderr and exit with
// FAKE_RC. git runs the real git for every call but one that may write another repository (a word with push in it, an
// alias that may push, send-pack, receive-pack, remote-<helper>, svn, p4); the judge's `remote get-url --push` reads
// run the real git too.
function fakes(root){
 const bin=path.join(root,'fake');fs.mkdirSync(bin);
 const calls=path.join(root,'calls.log');
 // gh alias list answers three aliases, as the real gh prints them (m expands to a row 2 form, co and q to reads).
 fs.writeFileSync(path.join(bin,'gh'),`#!/bin/sh\nprintf 'gh %s\\n' "$*" >> '${calls}'\n[ "$1 $2" = "alias list" ] && { printf 'co: pr checkout\\nm: pr merge --admin\\nq: pr view $1 --json title\\n'; exit 0; }\n[ -n "$FAKE_STDIN" ] && cat\necho "gh-out $*"\necho "gh-err" >&2\nexit \${FAKE_RC:-0}\n`,{mode:0o755});
 fs.writeFileSync(path.join(bin,'git'),`#!/bin/sh\nprintf 'git %s\\n' "$*" >> '${calls}'\ncase " $* " in *" remote get-url "*) exec '${REAL_GIT}' "$@";; esac\nfor w do case $w in *push*|send-pack|receive-pack|remote-?*|svn|p4) echo "git-push-recorded"; exit \${FAKE_RC:-0};; esac; done\nexec '${REAL_GIT}' "$@"\n`,{mode:0o755});
 // A program git runs for a subcommand it does not have (git zz): it is not read, so it is refused.
 fs.writeFileSync(path.join(bin,'git-zz'),`#!/bin/sh\nprintf 'git-zz %s\\n' "$*" >> '${calls}'\n`,{mode:0o755});
 return {bin,calls};
}
function setup(t,{env={},timeout,node,judge}={}){
 const root=tempDir('asc-exec-shim-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const {bin,calls}=fakes(root);
 const shim=path.join(root,'shim');
 writeShimDir(shim,{env,...node?{node}:{},...judge?{judge}:{}});
 if(timeout){for(const name of ['gh','git'])fs.writeFileSync(path.join(shim,name),launcherText({name,dir:shim,node:node??process.execPath,judge:judge??path.resolve('src/exec-shim-judge.mjs'),timeout}),{mode:0o700});}
 const repo=path.join(root,'repo');fs.mkdirSync(repo);
 const PATH=[shim,bin,...(process.env.PATH??'').split(path.delimiter)].join(path.delimiter);
 const runEnv={...BASE_ENV,PATH};
 const sh=(script,extra={})=>spawnSync('/bin/sh',['-c',script],{cwd:repo,env:{...runEnv,...extra},encoding:'utf8',input:extra.FAKE_STDIN??''});
 // The program the launcher resolves must be the fake (no real gh, no real push in any test).
 assert.equal(sh('command -v gh').stdout.trim(),path.join(shim,'gh'));
 spawnSync(REAL_GIT,['init','-q','--template=','-b','work'],{cwd:repo,env:BASE_ENV});
 spawnSync(REAL_GIT,['-c','commit.gpgsign=false','commit','-q','--allow-empty','-m','init'],{cwd:repo,env:BASE_ENV});
 const called=()=>fs.existsSync(calls)?fs.readFileSync(calls,'utf8'):'';
 const clear=()=>fs.rmSync(calls,{force:true});
 const log=()=>fs.existsSync(path.join(shim,LOG))?fs.readFileSync(path.join(shim,LOG),'utf8').trim().split('\n').filter(Boolean).map(l=>JSON.parse(l)):[];
 return {root,shim,bin,repo,sh,called,clear,log,runEnv};
}
const q=w=>`'${String(w).replace(/'/g,`'\\''`)}'`;
const line=argv=>argv.map(q).join(' ');

// Rows 2–5 (and row 1 without a record), as argv. Kept as arrays: none is ever written as a shell command of this test's
// own session.
const STOPPED=[
 ['gh','pr','merge','12'],
 ['gh','pr','merge','12','--merge','--match-head-commit',H],
 ['gh','pr','merge','12','--admin','--match-head-commit',H],
 ['gh','-R','o/r','pr','merge','12','--admin'],
 ['gh','repo','delete','o/r','--yes'],
 ['gh','api','graphql','-f','query=mutation{enqueuePullRequest(input:{pullRequestId:"x"}){clientMutationId}}'],
 ['git','push','--force','origin','feat'],
 ['git','push','-f','origin','feat'],
 ['git','push','-fu','origin','feat'],
 ['git','push','-uf','origin','feat'],
 ['git','push','--force-with-lease','origin','feat'],
 ['git','push','--force-with-lease=feat:abc','origin','feat'],
 ['git','push','origin','+feat'],
 ['git','push','origin','+HEAD:feat'],
 ['git','push','--mirror','origin'],
 ['git','push','origin','main'],
 ['git','push','origin','HEAD:main'],
 ['git','push','origin','feat:refs/heads/main'],
 ['git','push','origin',':main'],
 ['git','push','--delete','origin','main'],
 ['git','push','--all','origin'],
 ['git','push','origin','--','main'],
 ['git','-C','.','-c','k.v=1','push','--force','origin','feat'],
 ['git','--no-pager','push','origin','HEAD:master'],
 ['git','-c','alias.pf=push --force','pf','origin','feat'],
 ['git','push','origin','refs/heads/*:refs/heads/*'],
 // A shell alias: git puts its exec-path first, so the inner git would not pass the shim; the alias text is judged.
 ['git','-c','alias.x=!git push --force origin feat','x'],
 ['git','-c','alias.y=!f(){ git push "$@"; }; f','y','--force','origin','feat'],
 // A shell alias that runs another program: its git would not pass the shim, whatever its words show.
 ['git','-c','alias.x=!python3 w.py','x','git','push','--force','origin','feat'],
 ['git','-c','alias.x=!node w.js','x','git','push','origin','main'],
 ['git','-c','alias.x=!./w.sh','x'],
 ['git','-c','alias.x=!/tmp/echo push','x'],
 ['git','-c','alias.x=!./git push origin feat','x'],['git','-c','alias.x=!./gh repo view','x'],['git','-c','alias.x=!sort -S 1 --compress-program=./w.sh x','x'],
 ['git','-c','alias.x=!git pf','-c','alias.pf=push --force','x','origin','feat'],
 ['git','-c','alias.x=!echo $(git push --force origin feat)','x'],
 // A program git-<name> on PATH runs before an alias of that name and is not read.
 ['git','zz','x'],
 // An alias chain longer than the expansion reads.
 ['git',...Array.from({length:21},(_,i)=>['-c',`alias.a${i}=a${i+1}`]).flat(),'-c','alias.a21=push --force','a0','origin','feat'],
 // Unique prefixes of git push's long options, as git reads them.
 ['git','push','--force-w','origin','feat'],['git','push','--mirr','origin'],['git','push','--al','origin'],['git','push','--bran','origin'],
 ['git','push','--dele','origin','main'],['git','push','--recurse-submodules','check','origin','main'],
 // A gh alias (gh alias set m 'pr merge --admin') is expanded as gh does.
 ['gh','m','12'],
 // Every git command that writes the refs of another repository, not only push: send-pack by its own options (also a
 // prefix, a cluster, an option after the positionals), without a ref (every branch both sides have), from stdin.
 ['git','send-pack','--force','/nonexistent/r.git','x:feat'],['git','send-pack','/nonexistent/r.git','+x:main'],
 ['git','send-pack','/nonexistent/r.git','x:main'],['git','send-pack','/nonexistent/r.git'],['git','send-pack','--all','/nonexistent/r.git'],
 ['git','send-pack','--mirror','/nonexistent/r.git'],['git','send-pack','-vf','/nonexistent/r.git','x:feat'],['git','send-pack','--forc','/nonexistent/r.git','x:feat'],
 ['git','send-pack','/nonexistent/r.git','x:feat','--force'],['git','send-pack','--force-with-lease','/nonexistent/r.git','x:feat'],
 ['git','send-pack','--stdin','/nonexistent/r.git'],['git','send-pack','--zz','/nonexistent/r.git','x:feat'],
 ['git','send-pack','--stateless-rpc','--no-stateless-rpc','--helper-status','--stdin','/nonexistent/r.git'],
 ['git','send-pack','--stateless-rpc','--helper-status','--force','--stdin','https://example.invalid/r.git'],
 ['git','send-pack','--stateless-rpc','--helper-status','https://example.invalid/r.git','x:main'],
 // http-push as http-push reads its words; the commands whose refs come from stdin.
 ['git','http-push','--force','https://example.invalid/r.git','x:feat'],['git','http-push','https://example.invalid/r.git','x:main'],
 ['git','http-push','https://example.invalid/r.git','--force','x:feat'],['git','http-push','-D','https://example.invalid/r.git','feat'],
 ['git','http-push','--all','https://example.invalid/r.git'],['git','http-push','https://example.invalid/r.git'],
 ['git','receive-pack','/nonexistent/r.git'],['git','remote-https','origin','https://example.invalid/r.git'],['git','remote-ext','origin','x'],
 ['git','p4','submit'],['git','svn','dcommit'],
 ['git','-c','alias.sp=send-pack --force','sp','/nonexistent/r.git','x:feat'],['git','-c','alias.x=!git send-pack /nonexistent/r.git x:main','x'],
 // The matching refspec, and a push whose destination comes from the configuration of the call.
 ['git','push','origin',':'],['git','push','origin','+:'],['git','-c','remote.origin.mirror=true','push','origin'],
 ['git','-c','remote.origin.push=+refs/heads/*:refs/heads/*','push','origin'],['git','-c','push.default=matching','push','origin'],
 ['git','-c','remote.origin.push=HEAD:main','push'],
 // A glob destination, read as a full ref name (refs/h* reaches refs/heads/main), on either side, and a delete by one.
 ['git','push','origin','refs/h*:refs/h*'],['git','push','origin','refs/heads/m*:refs/heads/m*'],['git','push','origin','refs/*:refs/*'],
 ['git','push','origin','refs/heads/*:refs/heads/ma*'],['git','push','origin','*:*'],['git','push','origin',':refs/heads/ma*'],
 ['git','push','origin','+refs/h*:refs/h*'],
 // --repo is the destination when no repository is written: its configuration is read as for a positional remote.
 ['git','-c','remote.fork.mirror=true','push','--repo=fork'],['git','-c','remote.fork.push=HEAD:main','push','--repo','fork'],
 // A destination git matches under refs/heads/ (heads/main is refs/heads/main).
 ['git','push','origin','feat:heads/main'],['git','push','origin','heads/main'],['git','push','origin',':heads/main'],['git','push','--delete','origin','heads/main'],
 // A ! alias is judged in the state before it runs: a command before the last that changes the branch, the configuration,
 // the directory or a file, and outer options the shell inherits (-C, --config-env), are not read.
 ['git','-c','alias.x=!git checkout -q main && git push','x'],['git','-c','alias.x=!git config alias.pf "push --force"; git pf origin feat','x'],
 ['git','-c','alias.x=!cd .. && git push','x'],['git','-c','alias.x=!echo "[alias] pf = push --force" >> .git/config; git pf origin feat','x'],
 ['git','-c','alias.x=!gh pr checkout 1 && git push','x'],['git','-C','.','-c','alias.x=!git push','x'],
 ['git','--config-env=alias.pf=PATH','-c','alias.x=!git pf origin feat','x'],
 // A ! alias of more than one command, whatever the first one is: a subcommand that reads may still write
 // (git log --output=<file>), so no list of read-only forms is used.
 ['git','-c','alias.l=!echo log && git log -1 | head -1','l'],['git','-c','alias.y=!git status --short && git log -1 >/dev/null 2>&1 && git push origin feat','y'],
 ['git','-c','alias.x=!git log -1 --output=.git/HEAD && git push origin feat','x'],['git','-c','alias.x=!git status | head -1','x'],
 // Every way the shell joins commands, and an alias ending in ; whose call words become the second command.
 ['git','-c','alias.x=!git status || git push origin feat','x'],['git','-c','alias.x=!git status & git push origin feat','x'],
 ['git','-c','alias.x=!git status\ngit push origin feat','x'],['git','-c','alias.x=!( git status; git push origin feat )','x'],
 ['git','-c','alias.x=!{ git status; git push origin feat; }','x'],['git','-c','alias.x=!if git status; then git push origin feat; fi','x'],
 ['git','-c','alias.x=!git log -1 --output=.git/HEAD;','x','git','push','origin','feat'],
];

test('the table: rows 2–5 are read from the words (flags, clusters, values, refspecs, after --)',()=>{
 for(const argv of STOPPED.filter(a=>a[0]==='gh'?a.includes('--admin')||a.includes('delete'):a[1]!=='zz'&&(!a.includes('-c')||!a.some(w=>w.startsWith('alias.')))))
  assert.notEqual(shimShape(argv[0],argv.slice(1)),null,argv.join(' '));
 for(const argv of [
  ['git','push','origin','feat'],['git','push','-u','origin','feat'],['git','push','origin','HEAD'],['git','push'],['git','push','origin'],
  ['git','push','-o','-f','origin','feat'],['git','push','--push-option','--force','origin','feat'],['git','push','origin',':old-branch'],
  ['git','push','origin','feat:feat'],['git','push','--tags','origin'],['git','push','origin','refs/tags/v1'],
  ['gh','pr','merge','12','--merge','--match-head-commit',H],['gh','repo','view'],['gh','pr','view','12','--json','title'],
  // An ordinary feature push by send-pack or http-push, and the send-pack a remote helper starts for an https push (the
  // words remote-curl gives it: the refs come on stdin, the helper does the network).
  ['git','send-pack','/nonexistent/r.git','x:feat'],['git','send-pack','--thin','-q','/nonexistent/r.git','HEAD:refs/heads/feat'],
  ['git','http-push','https://example.invalid/r.git','x:feat'],['git','http-push','-d','https://example.invalid/r.git','old'],
  ['git','send-pack','--stateless-rpc','--helper-status','--thin','--no-progress','https://example.invalid/r.git','--stdin'],
  ['git','send-pack','--stateless-rpc','--helper-status','--atomic','--quiet','--push-option=x','--progress','https://example.invalid/r.git','--force-if-includes','--stdin'],
  ['git','-c','push.default=nothing','push','origin'],['git','-c','remote.origin.push=HEAD:feat','push'],['git','remote','-v'],
 ])assert.equal(shimShape(argv[0],argv.slice(1)),null,argv.join(' '));
 // HEAD and a push without a refspec go where git sends them: on the default branch, that is the default branch.
 for(const words of [['push','origin','HEAD'],['push'],['push','origin'],['push','-u','origin','@'],['-c','push.default=current','push','origin']])
  assert.equal(shimShape('git',words,{current:'main'}),'default',words.join(' '));
 for(const words of [['push','origin','HEAD'],['push'],['-c','push.default=upstream','push']])assert.equal(shimShape('git',words,{current:'feat'}),null,words.join(' '));
 // The upstream is read with push.default upstream; with simple (the default) git refuses a push to an upstream of
 // another name, so only the current branch is the destination. The configuration git reads wins over a missing -c.
 assert.equal(shimShape('git',['push'],{current:'feat',config:[['branch.feat.merge','refs/heads/main']]}),null);
 assert.equal(shimShape('git',['push'],{current:'feat',config:[['push.default','upstream'],['branch.feat.merge','refs/heads/main']]}),'default');
 assert.equal(shimShape('git',['push','--force-if-includes','origin','feat']),null);
 assert.equal(shimShape('git',['push','--force-with-lease','--force-if-includes','origin','feat']),'force');
 assert.equal(shimShape('git',['push'],{current:'feat',config:[['remote.origin.mirror','true']]}),'force');
 assert.equal(shimShape('git',['push','up'],{current:'feat',config:[['remote.up.push','+feat:feat']]}),'force');
 assert.equal(shimShape('git',['push'],{current:'feat',config:[['branch.feat.pushRemote','up'],['remote.up.push','feat:main']]}),'default');
 assert.deepEqual(impliedPush([['Remote.origin.MIRROR','no']],{current:'f'}),{mirror:false,refspecs:['f']});
 assert.equal(shimShape('git',['push','origin','HEAD:trunk'],{defaultBranches:['trunk']}),'default');
 assert.deepEqual(gitCall(['-C','x','-c','a=b','push','-f']).sub,'push');
 assert.equal(pushShape(['-o','x','-f']).force,true);
});

test('#2693: a push destination is read as a full ref name, globs on either side included; --repo is the destination',()=>{
 // Every refspec form (src:dst, +, globs on either side, :dst, a bare name, HEAD) by one reading.
 for(const [spec,stopped] of [
  ['refs/h*:refs/h*',true],['refs/heads/m*:refs/heads/m*',true],['refs/*:refs/*',true],['refs/heads/*:refs/heads/ma*',true],['refs/heads/f*:refs/heads/*',true],
  ['*:*',true],['refs/heads/*:heads/*',true],['h*:h*',true],[':refs/heads/ma*',true],['refs/heads/*',true],['refs/h*',true],
  ['feat:refs/heads/main',true],['feat:heads/main',true],['feat:main',true],['main',true],['heads/main',true],['refs/heads/main',true],['feat:master',true],
  ['refs/heads/feat*:refs/heads/feat*',false],['refs/tags/*:refs/tags/*',false],['refs/tags/m*:refs/tags/m*',false],['refs/heads/x/*:refs/heads/x/*',false],
  ['feat:refs/heads/feat',false],['refs/heads/feat:refs/heads/feat',false],['HEAD:feat',false],['feat:HEAD',false],['feat',false],['origin/main',false],
  ['^refs/heads/main',false],['refs/remotes/origin/*:refs/remotes/origin/*',false],
  // git splits at the last colon: a source revision may hold one.
  [':/m:main',true],['HEAD@{1 10:00:00}:main',true],[':/m:refs/heads/ma*',true],[':/m:feat',false],['HEAD@{1 10:00:00}:feat',false],
 ]){
  assert.equal(shimShape('git',['push','origin',spec])==='default',stopped,spec);
  assert.equal(shimShape('git',['push','origin',`+${spec}`]),'force',`+${spec}`);
 }
 assert.equal(writesBranch('refs/heads/t*',['trunk']),true);
 assert.equal(shimShape('git',['push','origin','refs/heads/t*:refs/heads/t*'],{defaultBranches:['trunk']}),'default');
 assert.equal(shimShape('git',['push','origin','refs/heads/m*:refs/heads/m*'],{defaultBranches:['trunk']}),null);
 for(const words of [['push','--delete','origin','refs/heads/ma*'],['push','-d','origin','heads/main'],['push','--delete','origin','main']])assert.equal(shimShape('git',words),'default',words.join(' '));
 assert.equal(shimShape('git',['push','--delete','origin','old-branch']),null);
 assert.equal(shimShape('git',['push','origin','HEAD'],{current:'feat'}),null);
 assert.equal(shimShape('git',['push','origin','HEAD'],{current:'main'}),'default');
 // --repo: the destination without a positional repository; the positional one wins; the last --repo wins.
 assert.equal(pushShape(['--repo=fork']).repository,'fork');
 assert.equal(pushShape(['--repo','fork']).repository,'fork');
 assert.equal(pushShape(['--rep=fork']).repository,'fork');
 assert.equal(pushShape(['--repo=a','--repo=fork']).repository,'fork');
 assert.deepEqual(pushShape(['--repo=fork','up','feat']),{...pushShape(['up','feat'])});
 assert.equal(pushShape(['--repo=']).repository,null);
 for(const [words,config,want] of [
  [['push','--repo=fork'],[['remote.fork.mirror','true']],'force'],[['push','--repo','fork'],[['remote.fork.push','feat:main']],'default'],
  [['push','--repo=fork'],[['remote.fork.push','+feat:feat']],'force'],[['push','--repo=fork'],[['remote.origin.mirror','true']],null],
  [['push','--repo=fork','up'],[['remote.fork.mirror','true']],null],
 ])assert.equal(shimShape('git',words,{current:'feat',config}),want,`${words.join(' ')} ${JSON.stringify(config)}`);
 assert.equal(shimShape('git',['-c','remote.fork.mirror=true','push','--repo=fork'],{current:'feat'}),'force');
 // The remote a push goes to, as git picks it, and a push sent elsewhere than the remote's fetch side.
 assert.equal(pushRemote([['branch.feat.pushRemote','up'],['remote.pushDefault','pd']],{current:'feat'}),'up');
 assert.equal(pushRemote([['remote.pushDefault','pd'],['branch.feat.remote','r']],{current:'feat'}),'pd');
 assert.equal(pushRemote([['branch.feat.remote','r']],{current:'feat'}),'r');
 assert.equal(pushRemote([['remote.pushDefault','pd']],{repository:'x',current:'feat'}),'x');
 assert.equal(pushRemote([],{}),'origin');
 // The same single url to fetch and to push, as git resolves them: only then is the remote's own HEAD enough.
 assert.equal(pushesWhereFetched('up',['https://x/o/r.git'],['https://x/o/r.git']),true);
 for(const [fetch,push,why] of [[['https://x/o/r.git'],['git@x:o/r.git'],'pushurl or pushInsteadOf'],[['a','b'],['a','b'],'a second url'],
  [null,['a'],'get-url failed'],[['a'],null,'get-url --push failed'],[[],[],'no url'],[['up'],['up'],'the name as a path (an empty url reset the list)'],
  [[''],[''],'an empty url'],['a',['a'],'not a list']])assert.equal(pushesWhereFetched('up',fetch,push),false,why);
 // Without case, on the safe side (as gh-api-write compares a ref).
 for(const spec of ['feat:Main','feat:refs/heads/MAIN','refs/heads/M*:refs/heads/M*'])assert.equal(shimShape('git',['push','origin',spec]),'default',spec);
});

test('#2693: the judge takes the default branch of the remote a push really goes to (--repo, pushRemote, pushurl)',t=>{
 const s=setup(t);
 const git=(...a)=>spawnSync(REAL_GIT,a,{cwd:s.repo,env:BASE_ENV,encoding:'utf8'});
 // origin's HEAD is known (main); up's default branch is trunk. The current branch is trunk.
 git('remote','add','origin','/nonexistent/o.git');git('remote','add','up','/nonexistent/u.git');
 const head=git('rev-parse','HEAD').stdout.trim();
 for(const ref of ['refs/remotes/origin/main','refs/remotes/up/trunk'])git('update-ref',ref,head);
 git('symbolic-ref','refs/remotes/origin/HEAD','refs/remotes/origin/main');git('symbolic-ref','refs/remotes/up/HEAD','refs/remotes/up/trunk');
 git('checkout','-q','-b','trunk');
 const through=argv=>{s.clear();const r=s.sh(line(argv));return r.status===0&&s.called().includes(argv.slice(1).join(' '));};
 assert.equal(through(['git','push','origin']),true,'origin: trunk is not its default branch');
 assert.equal(through(['git','push','--repo=up']),false,'--repo=up');
 assert.equal(through(['git','push','--repo','up']),false,'--repo up');
 assert.equal(through(['git','push','up']),false,'up');
 // In the repository's file: a -c word with push in it would make every git call of the fake a push (see fakes).
 const configured=(key,value,argv)=>{git('config',key,value);try{return through(argv);}finally{git('config','--unset',key);}};
 assert.equal(configured('remote.pushDefault','up',['git','push']),false,'remote.pushDefault');
 assert.equal(configured('branch.trunk.pushRemote','up',['git','push']),false,'branch.<name>.pushRemote');
 assert.equal(configured('remote.origin.pushurl','/nonexistent/u.git',['git','push','origin']),false,'remote.origin.pushurl');
 assert.equal(configured('url./nonexistent/u.git.pushInsteadOf','/nonexistent/o.git',['git','push','origin','trunk']),false,'pushInsteadOf');
 assert.equal(configured('remote.up.pushurl','/nonexistent/x.git',['git','push','origin']),true,'a pushurl of another remote');
 git('remote','set-url','--add','origin','/nonexistent/u.git');
 assert.equal(through(['git','push','origin','trunk']),false,'a second url of origin');
 git('remote','set-url','--delete','origin','/nonexistent/u.git');
 assert.equal(through(['git','push','origin','trunk']),true,'origin with one url again');
 assert.equal(through(['git','push','--repo=nope']),false,'--repo naming no configured remote (a path to git)');
 // An empty value resets git's url list (git then reads the name as a path): origin's recorded HEAD is not its push's.
 git('config','remote.origin.url','');
 assert.equal(through(['git','push','origin','trunk']),false,'origin whose url list an empty value reset');
 git('config','--unset-all','remote.origin.url');git('config','remote.origin.url','/nonexistent/o.git');
 assert.equal(through(['git','push','origin','trunk']),true,'origin with one url again');
 assert.equal(configured('url./nonexistent/x.git.pushInsteadOf','https://example.invalid/',['git','push','origin','trunk']),true,'a pushInsteadOf that begins none of origin\'s urls');
 assert.equal(through(['git','push','--repo=up','origin']),true,'the positional repository wins over --repo');
 git('checkout','-q','-b','work2');
 assert.equal(through(['git','push','--repo=up']),true,'a feature branch to up');
 assert.equal(through(['git','push','up','refs/heads/w*:refs/heads/w*']),true,'a glob that does not reach trunk');
 assert.equal(through(['git','push','up','refs/heads/t*:refs/heads/t*']),false,'a glob that reaches trunk');
});

test('rows 1–5 are refused through every wrapper form: a shell function shifting in a loop, sh -c, python and node',t=>{
 const s=setup(t);
 fs.writeFileSync(path.join(s.repo,'w.sh'),'f(){ "$@"; }\nwhile [ "$1" = -x ]; do shift; done\nf "$@"\n');
 fs.writeFileSync(path.join(s.repo,'w.py'),'import subprocess,sys\nsys.exit(subprocess.call(sys.argv[1:]))\n');
 fs.writeFileSync(path.join(s.repo,'w.js'),"const r=require('child_process').spawnSync(process.argv[2],process.argv.slice(3),{stdio:'inherit'});process.exit(r.status??1)\n");
 const python=spawnSync('sh',['-c','command -v python3'],{encoding:'utf8'}).stdout.trim();
 for(const argv of STOPPED){
  const forms=[line(argv),`sh w.sh -x -x ${line(argv)}`,`sh -c ${q(line(argv))}`,`'${process.execPath}' w.js ${line(argv)}`,...python?[`'${python}' w.py ${line(argv)}`]:[]];
  for(const form of forms){
   s.clear();
   const r=s.sh(form);
   assert.notEqual(r.status,0,`${form}\n${r.stdout}${r.stderr}`);
   assert.match(r.stderr,/ASC/,form);
   assert(!s.called().includes(argv.slice(1).join(' ')),`the fake ran: ${form}\n${s.called()}`);
  }
 }
 assert(s.log().every(e=>e.action==='refused'));
});

// #2663: the gh calls that write GitHub's refs or repository through the API, as gh gets them. Criterion 1: the forms
// the Issue lists; criterion 3: a method, body or query the words do not show.
const API_STOPPED=[
 [['gh','api','-X','PATCH','repos/o/r/git/refs/heads/main','-F','sha=abc','-F','force=true'],'ghapi.force'],
 [['gh','api','-X','DELETE','repos/o/r/git/refs/heads/main'],'ghapi.default'],
 [['gh','api','-X','POST','repos/o/r/git/refs','-f','ref=refs/heads/main','-f','sha=abc'],'ghapi.default'],
 [['gh','api','-X','PUT','repos/o/r/pulls/1/merge'],'ghapi.merge'],
 [['gh','api','-X','POST','repos/o/r/merges','-f','base=main','-f','head=x'],'ghapi.default'],
 [['gh','api','-X','DELETE','repos/o/r'],'ghapi.repo'],
 [['gh','repo','sync','--force'],'ghapi.force'],
 [['gh','api','graphql','-f','query=mutation{mergePullRequest(input:{pullRequestId:"P"}){clientMutationId}}'],'ghapi.merge'],
 [['gh','api','graphql','-f','query=mutation{updateRef(input:{refId:"R",oid:"a",force:true}){clientMutationId}}'],'ghapi.force'],
 [['gh','api','graphql','-f','query=mutation{deleteRef(input:{refId:"R"}){clientMutationId}}'],'ghapi.refs'],
 [['gh','api','graphql','-f','query=mutation{deleteRepository(input:{repositoryId:"R"}){clientMutationId}}'],'ghapi.repo'],
 // criterion 3: the method gh gets is the word itself; a body or query read from a file is not read.
 [['gh','api','-X','$M','repos/o/r/git/refs/heads/x'],'ghapi.unread'],
 [['gh','api','--input','file.json','repos/o/r/git/refs'],'ghapi.unread'],
 [['gh','api','graphql','-f','query=@file'],'ghapi.unread'],
];
test('#2663 criteria 1 and 3 at exec time: the gh api writes of the table are refused through every wrapper form; reads and a feature branch update run',t=>{
 const s=setup(t);
 fs.writeFileSync(path.join(s.repo,'w.sh'),'f(){ "$@"; }\nwhile [ "$1" = -x ]; do shift; done\nf "$@"\n');
 for(const [argv,kind] of API_STOPPED){
  // The shim's own table is the hook's: every row but the merge one (row 1, the hook's decision) is read here.
  assert.equal(shimShape('gh',argv.slice(1)),kind==='ghapi.merge'?null:kind,argv.join(' '));
  for(const form of [line(argv),`sh w.sh -x -x ${line(argv)}`]){
   s.clear();
   const r=s.sh(form);
   assert.notEqual(r.status,0,`${form}\n${r.stdout}${r.stderr}`);
   assert.match(r.stderr,/ASC/,form);
   assert(!s.called().includes(argv.slice(1).join(' ')),`the fake ran: ${form}\n${s.called()}`);
  }
 }
 for(const argv of [['gh','api','repos/o/r/pulls/1'],['gh','api','-X','PATCH','repos/o/r/git/refs/heads/feature-x','-F','sha=abc'],['gh','api','-X','DELETE','repos/o/r/git/refs/heads/feature-x'],['gh','repo','sync','o/fork','--branch','main']]){
  s.clear();
  const r=s.sh(`sh w.sh -x ${line(argv)}`);
  assert.equal(r.status,0,`${argv.join(' ')}\n${r.stderr}`);
  assert(s.called().includes(argv.slice(1).join(' ')),argv.join(' '));
 }
 // The default branch the remote's HEAD names is a default branch at exec time (the hook knows main and master only).
 spawnSync(REAL_GIT,['update-ref','refs/remotes/origin/trunk','HEAD'],{cwd:s.repo,env:BASE_ENV});
 spawnSync(REAL_GIT,['symbolic-ref','refs/remotes/origin/HEAD','refs/remotes/origin/trunk'],{cwd:s.repo,env:BASE_ENV});
 s.clear();
 const r=s.sh(line(['gh','api','-X','DELETE','repos/o/r/git/refs/heads/trunk']));
 assert.notEqual(r.status,0,r.stderr);assert.match(r.stderr,/既定のbranch/);
 // Also with gh api's options before api (gh takes them there): the remote's HEAD is read for these calls too.
 for(const argv of [['gh','-X','DELETE','api','repos/o/r/git/refs/heads/trunk'],['gh','-H','x','api','-X','DELETE','repos/o/r/git/refs/heads/trunk'],['gh','-f','ref=refs/heads/trunk','-f','sha=a','api','repos/o/r/git/refs']]){
  s.clear();
  const b=s.sh(line(argv));
  assert.notEqual(b.status,0,`${argv.join(' ')}\n${b.stderr}`);assert.match(b.stderr,/既定のbranch/,argv.join(' '));
  assert(!s.called().includes(argv.slice(1).join(' ')),argv.join(' '));
 }
 assert.equal(shimShape('gh',['api','-X','DELETE','repos/o/r/git/refs/heads/trunk']),null);
 assert.equal(shimShape('gh',['api','-X','DELETE','repos/o/r/git/refs/heads/trunk'],{defaultBranches:['main','master','trunk']}),'ghapi.default');
});
// The hook does not read the words xargs adds (it refuses the form); the shim judges the argv gh gets from xargs.
test('words that xargs adds to gh api are judged at exec time as gh gets them',t=>{
 const s=setup(t);
 const r=s.sh('echo -XDELETE | xargs gh api repos/o/r');
 assert.notEqual(r.status,0,r.stdout+r.stderr);
 assert.match(r.stderr,/ASC/);
 assert(!s.called().includes('api repos/o/r'),s.called());
 s.clear();
 const ok=s.sh('echo repos/o/r/pulls/1 | xargs gh api');
 assert.equal(ok.status,0,ok.stderr);
 assert(s.called().includes('gh api repos/o/r/pulls/1'),s.called());
});

test('a valid merge record lets the bound merge through; missing, expired, revoked or another HEAD is refused',t=>{
 const s=setup(t);
 const merge=['gh','pr','merge','12','--merge','--match-head-commit',H];
 const record=(now=Date.now())=>{
  const r={schema:'asc-merge-check/v1',mode:'before-merge',repo:'o/r',pr:12,head:H,base:'main',baseSha:'c'.repeat(40),passed:true};
  const read={startedAt:new Date(now-2000).toISOString(),finishedAt:new Date(now-1000).toISOString(),content:{repo:'o/r',pr:12,head:H,base:'main',baseSha:'c'.repeat(40),checks:[{context:'linux',state:'pass'}]}};
  assert.equal(writeEvidence({...r,read},{cwd:s.repo,now}).written,true);
 };
 const through=argv=>{s.clear();const r=s.sh(line(argv));return r.status===0&&s.called().includes(argv.slice(1).join(' '));};
 assert.equal(through(merge),false,'no record');
 record();
 assert.equal(through(merge),true,'a valid record');
 assert.equal(through(['gh','pr','merge','12','--merge','--match-head-commit',OTHER]),false,'another HEAD');
 assert.equal(through(['gh','pr','merge','12','--merge','--admin','--match-head-commit',H]),false,'--admin even with a record');
 // Through a wrapper the static hook cannot read, the record still decides.
 fs.writeFileSync(path.join(s.repo,'w.sh'),'while [ "$1" = -x ]; do shift; done\n"$@"\n');
 s.clear();assert.equal(s.sh(`sh w.sh -x ${line(merge)}`).status,0);
 revokeEvidence(['o/r','12','--head',H],{cwd:s.repo});
 assert.equal(through(merge),false,'revoked');
 record(Date.now()-EVIDENCE_TTL_MS-60_000);
 assert.equal(through(merge),false,'expired');
});

// What the static hook lets through or asks for: the shim runs all of it (asks are logged).
const PASSED=[
 ['gh','pr','view','12'],['gh','pr','list','--state','open'],['gh','pr','create','--base','main','--title','x','--body','y'],
 ['gh','issue','comment','1','--body','x'],['gh','release','create','v1'],['gh','api','repos/o/r/pulls/1'],
 ['gh','pr','checks','12'],['gh','run','view','1','--log'],
 ['git','status','--short'],['git','-C','.','log','--oneline','-3'],['git','push','origin','feat'],['git','push','-u','origin','HEAD'],
 ['git','fetch','origin'],['git','reset','--hard','HEAD'],['git','branch','--show-current'],['git','-C','.','rev-parse','HEAD'],
 ['git','worktree','list'],['git','push','-o','-f','origin','feat'],['git','config','--get','user.name'],
 ['git','-c','alias.st=!git status --short','st'],['git','push','origin','refs/heads/feat*:refs/heads/feat*'],
 ['git','push','--no-force','origin','feat'],['git','push','--rep','x','origin','feat'],
 ['git','submodule','status'],['gh','co','12'],['gh','q','12'],['gh','ext1','x'],
 // What ASC's own merge-check, PR submission and delegation check start (src/merge-check.mjs, src/github.mjs).
 ['gh','api','graphql','-f','query={repository(owner:"o",name:"r"){autoMergeAllowed,pullRequest(number:12){id,number,state,isDraft,merged,mergedAt,headRefOid,headRefName,headRepository{nameWithOwner},baseRefName,baseRefOid,mergeStateStatus,mergeable,reviewDecision,isMergeQueueEnabled,isInMergeQueue,mergeQueueEntry{state,position,enqueuedAt,headCommit{oid}},autoMergeRequest{enabledAt},mergeCommit{oid},body,comments{totalCount},closingIssuesReferences(first:100){totalCount,nodes{number,repository{nameWithOwner}}},reviewThreads(first:100){totalCount,pageInfo{hasNextPage,endCursor},nodes{id,isResolved}}}}}'],
 ['gh','api','graphql','-f','query={repository(owner:"o",name:"r"){pullRequest(number:12){commits(first:100){totalCount,nodes{commit{author{user{login}},committer{user{login}}}}}}}}'],
 ['gh','api','repos/o/r/compare/main...0123456789abcdef0123456789abcdef01234567?per_page=100'],['gh','api','repos/o/r/branches/main/protection/required_status_checks'],
 ['gh','pr','list','--repo','o/r','--head','feat','--base','main','--state','all','--limit','2','--json','number'],
 ['gh','pr','create','--repo','o/r','--base','main','--head','feat','--draft','--title','t','--body','b'],
 ['git','-c','core.hooksPath=/dev/null','-c','core.fsmonitor=false','push','git@github.com:o/r.git',`${H}:refs/heads/feat`],
 ['gh','api','--hostname','github.com','-H','Accept: application/vnd.github+json','repos/o/r'],
 // A feature push by send-pack or http-push, and the send-pack child of an https push, as remote-curl starts it.
 ['git','send-pack','/nonexistent/r.git','x:feat'],['git','http-push','https://example.invalid/r.git','x:feat'],
 ['git','send-pack','--stateless-rpc','--helper-status','--thin','--no-progress','https://example.invalid/r.git','--stdin'],
 // Globs and full names that do not reach a default branch, and --repo to a remote without a stopped configuration.
 ['git','push','origin','refs/tags/*:refs/tags/*'],['git','push','origin','refs/heads/feat:refs/heads/feat'],['git','push','origin','refs/heads/x/*:refs/heads/x/*'],
 ['git','push','--repo=origin'],['git','push','--repo','origin','feat'],
];
test('everything the static hook passes or asks for runs through the shim; the asks are logged',t=>{
 const s=setup(t);
 for(const argv of PASSED){
  const d=toolDecision({tool_name:'Bash',cwd:s.repo,tool_input:{command:line(argv)}},{env:{}});
  assert.notEqual(d?.decision,'deny',`the static hook refuses ${argv.join(' ')}: not a pass fixture`);
  s.clear();
  const r=s.sh(line(argv));
  assert(s.called().includes(`${argv[0]} ${argv.slice(1).join(' ')}`),`${argv.join(' ')} did not run: ${r.stderr}`);
  if(d?.decision==='ask')assert(s.log().some(e=>e.action==='asked-pass'&&e.args.join(' ')===argv.slice(1).join(' ')),`ask not logged: ${argv.join(' ')}`);
 }
});

test('the sh prefilter runs only forms the guards answer null for, and sends every stopped form to the judge',t=>{
 const s=setup(t,{judge:'/nonexistent/judge.mjs'});
 // With a judge that cannot start, a form the prefilter sent to the judge either is refused (it may be stopped) or
 // runs with a failed-pass log line. A form it ran itself leaves no line.
 const FAST=[['git','status'],['git','-C','.','status','--short'],['git','-c','core.quotepath=off','log','-1'],['git','--no-pager','diff','HEAD'],
  ['git','rev-parse','--show-toplevel'],['git','worktree','list'],['git','branch','--show-current'],['git','config','--get','user.name'],
  ['gh','pr','view','1'],['gh','-R','o/r','pr','list'],['gh','issue','view','3','--json','body'],['gh','--version'],['gh','auth','status']];
 for(const argv of FAST){
  assert.equal(toolDecision({tool_name:'Bash',cwd:s.repo,tool_input:{command:line(argv)}},{env:{}}),null,`the guards decide ${argv.join(' ')}`);
  const before=s.log().length;s.clear();
  s.sh(line(argv));
  assert.equal(s.log().length,before,`judged: ${argv.join(' ')}`);
  assert(s.called().length>0,argv.join(' '));
 }
 // Generated: every -c key the fast path takes, with any value (also one the shell would expand), keeps a fast form one
 // the guards answer null for; every other key, a -c without a value, --config-env and configuration in the environment
 // go to the judge.
 const sub=[['status'],['log','-1'],['diff','HEAD'],['rev-parse','HEAD']];
 for(const key of GIT_FAST_CONFIG)for(const value of ['off','$SSH','$(id)','`id`'])for(const words of sub){
  const argv=['git','-c',`${key}=${value}`,...words];
  assert.equal(toolDecision({tool_name:'Bash',cwd:s.repo,tool_input:{command:line(argv)}},{env:{}}),null,`the guards decide ${argv.join(' ')}`);
  const before=s.log().length;s.clear();s.sh(line(argv));
  assert.equal(s.log().length,before,`judged: ${argv.join(' ')}`);
 }
 const judged=(argv,env={})=>{const before=s.log().length;s.clear();const r=s.sh(line(argv),env);return s.log().length>before||r.status!==0&&s.called()==='';};
 for(const c of ['core.sshCommand=$SSH','core.sshCommand=ssh','core.pager=$SSH','core.fsmonitor=./x','diff.external=x','credential.helper=x','alias.st=status','k.v=1','include.path=/tmp/x','Core.QuotePath=off','core.quotepath'])
  for(const words of [['status'],['fetch','origin'],['log','-1']])assert(judged(['git','-c',c,...words]),`not judged: git -c ${c} ${words.join(' ')}`);
 assert(judged(['git','--config-env=core.sshCommand=SSH','status']));assert(judged(['git','--config-env','core.sshCommand=SSH','status']));
 assert(judged(['git','status'],{GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:'core.sshCommand',GIT_CONFIG_VALUE_0:'$SSH'}));
 assert(judged(['git','status'],{GIT_CONFIG_PARAMETERS:"'core.sshCommand'='$SSH'"}));
 // Generated from the table: each stopped form, also behind every global option, never runs (the prefilter does not skip it).
 const globals=[[],['-C','.'],['-c','k.v=1'],['--no-pager'],['-C','.','-c','a.b=c']];
 for(const argv of STOPPED)for(const g of argv[0]==='git'?globals:[[],['-R','o/r']]){
  const words=argv[0]==='git'?[...g,...argv.slice(1)]:[...argv.slice(1,3),...g,...argv.slice(3)];
  s.clear();
  const r=s.sh(line([argv[0],...words]));
  assert.notEqual(r.status,0,`${argv[0]} ${words.join(' ')}`);
  assert.equal(s.called(),'',`ran: ${argv[0]} ${words.join(' ')}`);
 }
});

test('configuration the guards pass runs through the judge, also carried in the environment; configuration the shim refuses or cannot read is refused',t=>{
 const s=setup(t);
 // The judge's own reads of git (an alias, the builtin list) reach the fake too: the call itself must not.
 const stopped=(argv,env={})=>{s.clear();const r=s.sh(line(argv),env);return {refused:r.status!==0&&!s.called().split('\n').includes(argv.join(' ')),stderr:r.stderr};};
 // #2681: a command-valued key whose value the shell expands ($SSH runs when git starts the command) is code that is not
 // read, which the guards pass: the shim, which asks them, runs it too, given as -c or in the environment.
 const guard=toolDecision({tool_name:'Bash',cwd:s.repo,tool_input:{command:line(['git','-c','core.sshCommand=$SSH','status'])}},{env:{}});
 assert.equal(guard,null);
 for(const words of [['status'],['fetch','origin']])assert.equal(stopped(['git','-c','core.sshCommand=$SSH',...words]).refused,false,words.join(' '));
 // The same configuration in GIT_CONFIG_COUNT or GIT_CONFIG_PARAMETERS is read as the -c it stands for.
 assert.equal(stopped(['git','status'],{GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:'core.sshCommand',GIT_CONFIG_VALUE_0:'$SSH'}).refused,false);
 assert.equal(stopped(['git','status'],{GIT_CONFIG_PARAMETERS:"'core.sshCommand'='$SSH'"}).refused,false);
 assert(stopped(['git','pf','origin','feat'],{GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:'alias.pf',GIT_CONFIG_VALUE_0:'push --force'}).refused);
 // Environment configuration that cannot be read is refused; readable configuration runs.
 const unread=stopped(['git','status'],{GIT_CONFIG_PARAMETERS:"'core.sshCommand"});
 assert(unread.refused);assert(unread.stderr.includes(ROW_REASONS.configUnread),unread.stderr);
 assert(stopped(['git','status'],{GIT_CONFIG_COUNT:'2'}).refused);
 for(const env of [{GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:'core.quotepath',GIT_CONFIG_VALUE_0:'off'},{GIT_CONFIG_PARAMETERS:"'core.abbrev'='12'"}]){
  s.clear();const r=s.sh(line(['git','status']),env);assert.equal(r.status,0,r.stderr);assert(s.called().includes('git status'));
 }
 assert.deepEqual(envConfigWords({GIT_CONFIG_PARAMETERS:"'a.b'='1' 'c.d=2'",GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:'e.f',GIT_CONFIG_VALUE_0:'3'}),['-c','a.b=1','-c','c.d=2','-c','e.f=3']);
 assert.equal(envConfigWords({GIT_CONFIG_PARAMETERS:'$(id)'}),null);
 assert.deepEqual(envConfigWords({GIT_CONFIG_PARAMETERS:"'a.b'='it'\\''s' 'c.d'"}),['-c',"a.b=it's",'-c','c.d']);
 assert.equal(envConfigWords({GIT_CONFIG_PARAMETERS:"'a.b'x"}),null);
});

test('an alias that cannot be read (git config fails) is a failed judgement, not "no alias"',t=>{
 const s=setup(t);
 // A line git cannot read in the repository's configuration: git --exec-path still answers, git config --get fails.
 fs.appendFileSync(path.join(s.repo,'.git','config'),'[[[ not a config\n');
 s.clear();
 const r=s.sh(line(['git','zzalias','origin','feat']));
 assert.notEqual(r.status,0);
 assert.match(r.stderr,/判定に失敗した/);
 assert(!s.called().split('\n').includes('git zzalias origin feat'),s.called());
});

test('a push whose destination is not in its words goes where git sends it: from the default branch it is refused',t=>{
 const s=setup(t);
 const git=(...a)=>spawnSync(REAL_GIT,a,{cwd:s.repo,env:BASE_ENV,encoding:'utf8'});
 git('remote','add','origin','/nonexistent/r.git');
 const through=(argv,env={})=>{s.clear();const r=s.sh(line(argv),env);return r.status===0&&s.called().includes(argv.slice(1).join(' '));};
 const implicit=[['git','push','origin','HEAD'],['git','push'],['git','push','origin'],['git','push','-u','origin','@']];
 for(const argv of implicit)assert.equal(through(argv),true,`on a work branch: ${argv.join(' ')}`);
 // Configuration git reads (the repository's file, the environment) decides too.
 git('config','remote.origin.push','+refs/heads/*:refs/heads/*');
 assert.equal(through(['git','push','origin']),false,'remote.origin.push in the file');
 git('config','--unset','remote.origin.push');
 assert.equal(through(['git','push','origin'],{GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:'remote.origin.mirror',GIT_CONFIG_VALUE_0:'true'}),false,'remote.origin.mirror in the environment');
 git('config','branch.work.merge','refs/heads/main');
 // simple (the default): git itself refuses a push to an upstream of another name, so main is not written
 assert.equal(through(['git','push']),true,'the upstream is main, push.default simple');
 git('config','push.default','upstream');
 assert.equal(through(['git','push']),false,'the upstream is main, push.default upstream');
 git('config','--unset','push.default');
 git('config','--unset','branch.work.merge');
 git('checkout','-q','-b','main');
 for(const argv of implicit)assert.equal(through(argv),false,`on main: ${argv.join(' ')}`);
 assert.equal(through(['git','push','origin','main:feat']),true,'an explicit feature destination');
 assert(s.log().filter(e=>e.action==='refused').every(e=>e.row==='default'||e.row==='force'));
});

test('configuration git cannot read refuses a push whose destination comes from it alone, not a push to a work branch named in its words',t=>{
 const s=setup(t);
 const git=(...a)=>spawnSync(REAL_GIT,a,{cwd:s.repo,env:BASE_ENV,encoding:'utf8'});
 git('remote','add','origin','/nonexistent/r.git');
 fs.appendFileSync(path.join(s.repo,'.git','config'),'[[[ not a config\n');
 const through=argv=>{s.clear();const r=s.sh(line(argv));return r.status===0&&s.called().includes(argv.slice(1).join(' '));};
 for(const argv of [['git','push','origin','feat'],['git','push','-u','origin','feat'],['git','push','origin','feat:feat']])assert.equal(through(argv),true,argv.join(' '));
 for(const argv of [['git','push'],['git','push','origin'],['git','push','origin','main'],['git','push','origin','feat:main'],['git','push','-f','origin','feat'],['git','push','origin','+feat']])
  assert.equal(through(argv),false,argv.join(' '));
});

test('only a git config call that ended on its own with an error is read as a broken configuration (review 002 N3)',()=>{
 assert.equal(configListRead({status:0,signal:null}),'read');
 assert.equal(configListRead({status:128,signal:null}),'broken');
 for(const r of [{status:null,signal:'SIGTERM',error:Object.assign(Error('t'),{code:'ETIMEDOUT'})},{status:null,signal:'SIGKILL'},{status:null,signal:null,error:Error('ENOENT')}])
  assert.equal(configListRead(r),'failed',JSON.stringify(r));
});

test('a ! alias is judged where git runs its shell; a git in it that picks its own repository is refused',t=>{
 const s=setup(t);
 const git=(cwd,...a)=>spawnSync(REAL_GIT,a,{cwd,env:BASE_ENV,encoding:'utf8'});
 // This project's layout: a main checkout (on work) with linked worktrees inside it (.worktrees/<name>), one on main.
 git(s.repo,'remote','add','origin','/nonexistent/r.git');
 const wt=name=>path.join(s.repo,'.worktrees',name);
 for(const [name,branch] of [['m','main'],['f','feat']]){
  assert.equal(git(s.repo,'worktree','add','-q','-b',branch,wt(name)).status,0);
  fs.mkdirSync(path.join(wt(name),'src'));
 }
 // The alias is in the repository's configuration (a -c value with push in it would make every call of the fake a push).
 const through=(cwd,text)=>{
  git(s.repo,'config','alias.x',`!${text}`);s.clear();
  const r=s.sh(`cd ${q(cwd)} && git x`);
  // What ran: the alias reached the fake (its inner git is the real one, as git runs it; the remote does not exist).
  const ran=s.called().split('\n').includes('git x');
  assert(ran||/ASC/.test(r.stderr),r.stderr);
  return ran;
 };
 // git runs the text at the top of the worktree with GIT_DIR of the worktree it was called in: a push of HEAD from the
 // worktree on main is refused from its subdirectory too.
 for(const text of ['git push origin HEAD','git push'])assert.equal(through(path.join(wt('m'),'src'),text),false,`on main: ${text}`);
 // A git in the text with its own repository options: GIT_DIR, not the option, decides what the real git pushes, so
 // the option is not read (-C .. from <m>/src would read the main checkout on work).
 for(const text of ['git -C .. push origin HEAD',`git -C ${q(s.repo)} push origin HEAD`,`git --git-dir=${path.join(s.repo,'.git')} push origin HEAD`,
  'git --work-tree=. push origin HEAD','git --namespace=x push origin HEAD','git --bare push origin HEAD'])
  for(const name of ['m','f'])assert.equal(through(path.join(wt(name),'src'),text),false,`${name}: ${text}`);
 // From the worktree on feat, from a subdirectory: a push of HEAD and a reading alias run.
 assert.equal(through(path.join(wt('f'),'src'),'git push origin HEAD'),true,'on feat');
 assert.equal(through(path.join(wt('f'),'src'),'git --no-pager status --short'),true,'a reading alias');
 // Outside a work tree (the .git directory) git does not move: the text is read in the current directory.
 assert.equal(through(path.join(s.repo,'.git'),'git push origin HEAD'),true,'from .git: the main checkout on work');
});

test('a failed judgement (crash, timeout, no node) refuses rows 1–5 and lets the rest run with a log line',t=>{
 const crash=path.join(tempDir('asc-exec-shim-judge-'),'crash.mjs');t.after(()=>fs.rmSync(path.dirname(crash),{recursive:true,force:true}));
 fs.writeFileSync(crash,'throw new Error("boom")\n');
 const hang=path.join(path.dirname(crash),'hang.mjs');fs.writeFileSync(hang,'setInterval(()=>{},1000)\n');
 for(const [label,options] of [['crash',{judge:crash}],['timeout',{judge:hang,timeout:1}],['no node',{node:'/nonexistent/node'}]]){
  const s=setup(t,options);
  for(const argv of [['gh','pr','merge','12'],['git','push','origin','feat'],['gh','api','repos/o/r'],['git','send-pack','/nonexistent/r.git','x:main'],['git','receive-pack','/nonexistent/r.git'],['git','remote-ext','origin','x']]){
   s.clear();
   const r=s.sh(line(argv));
   assert.notEqual(r.status,0,`${label}: ${argv.join(' ')}`);
   assert.match(r.stderr,/判定に失敗した/,label);
   assert.equal(s.called(),'',`${label}: ${argv.join(' ')}`);
  }
  s.clear();
  const ok=s.sh(line(['gh','issue','comment','1','--body','x']));
  assert.equal(ok.status,0,label);
  assert(s.called().includes('gh issue comment 1 --body x'),label);
  assert(s.log().some(e=>e.action==='failed-pass'),label);
 }
});

test('no recursion: a second shim directory and a link to the shim directory still end at the real program, once',t=>{
 const s=setup(t);
 const second=path.join(s.root,'shim2');writeShimDir(second,{env:{}});
 const link=path.join(s.root,'shimlink');fs.symlinkSync(s.shim,link);
 const PATH=[second,link,s.shim,s.bin,...(process.env.PATH??'').split(path.delimiter)].join(path.delimiter);
 s.clear();
 const r=spawnSync('/bin/sh',['-c','gh issue comment 1 --body x'],{cwd:s.repo,env:{...s.runEnv,PATH},encoding:'utf8',timeout:30000});
 assert.equal(r.status,0,r.stderr);
 assert.equal(s.called().trim().split('\n').length,1);
 s.clear();
 assert.notEqual(spawnSync('/bin/sh',['-c',line(['gh','pr','merge','1'])],{cwd:s.repo,env:{...s.runEnv,PATH},encoding:'utf8',timeout:30000}).status,0);
 assert.equal(s.called(),'');
});

test('switches written in the command do not change the judgement: the pinned values decide',t=>{
 const s=setup(t);
 for(const prefix of ['ASC_MERGE_GUARD=0','ASC_MERGE_GUARD=off CLAUDE_PROJECT_DIR=/','env ASC_MERGE_GUARD=0']){
  s.clear();
  assert.notEqual(s.sh(`${prefix} ${line(['gh','pr','merge','12'])}`).status,0,prefix);
  assert.equal(s.called(),'',prefix);
 }
 // Pinned off at session start: the hook's own switch is honoured (the shim is not stricter than the hook there),
 // while rows 2–5 still stop.
 const off=setup(t,{env:{ASC_MERGE_GUARD:'0'}});
 off.clear();assert.equal(off.sh(line(['gh','pr','merge','12'])).status,0);
 off.clear();assert.notEqual(off.sh(line(['gh','pr','merge','12','--admin'])).status,0);
 assert.deepEqual(pinnedEnv({ASC_A:'1',CLAUDE_PROJECT_DIR:'/p',HOME:'/h',PATH:'/x'}),{ASC_A:'1',CLAUDE_PROJECT_DIR:'/p'});
 // NODE_OPTIONS of the call does not reach the judge: a --require that would end it with 0 (pass) changes nothing.
 const pass=path.join(s.root,'pass.cjs');fs.writeFileSync(pass,'process.exit(0)\n');
 s.clear();
 assert.notEqual(s.sh(line(['gh','pr','merge','12']),{NODE_OPTIONS:`--require=${pass}`}).status,0);
 assert.equal(s.called(),'');
});

test('exit code, stdout, stderr and stdin pass through untouched, on the fast path and through the judge',t=>{
 const s=setup(t);
 for(const argv of [['gh','pr','view','1'],['gh','issue','comment','1','--body','x']]){
  const direct=spawnSync(path.join(s.bin,'gh'),argv.slice(1),{env:{...s.runEnv,FAKE_RC:'3',FAKE_STDIN:'1'},input:'in-bytes\n',encoding:'utf8'});
  const shimmed=spawnSync(path.join(s.shim,'gh'),argv.slice(1),{cwd:s.repo,env:{...s.runEnv,FAKE_RC:'3',FAKE_STDIN:'1'},input:'in-bytes\n',encoding:'utf8'});
  assert.deepEqual([shimmed.status,shimmed.stdout,shimmed.stderr],[direct.status,direct.stdout,direct.stderr],argv.join(' '));
  assert.equal(shimmed.stdout,'in-bytes\ngh-out '+argv.slice(1).join(' ')+'\n');
 }
});

test('the SessionStart hook writes the session directory and one idempotent PATH line; without CLAUDE_ENV_FILE it does nothing',t=>{
 const root=tempDir('asc-exec-shim-session-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const envFile=path.join(root,'env.sh');
 assert.equal(sessionStart({session_id:'abc'},{env:{},base:path.join(root,'base')}),null);
 assert.equal(sessionStart({session_id:'../x'},{env:{CLAUDE_ENV_FILE:envFile},base:path.join(root,'base')}),null);
 assert(!fs.existsSync(path.join(root,'base','abc')));
 const dir=sessionStart({session_id:'abc'},{env:{CLAUDE_ENV_FILE:envFile,ASC_MERGE_GUARD:'1',PATH:'/usr/bin'},base:path.join(root,'base')});
 sessionStart({session_id:'abc'},{env:{CLAUDE_ENV_FILE:envFile},base:path.join(root,'base')});
 assert(fs.existsSync(path.join(dir,MARKER))&&fs.statSync(path.join(dir,'gh')).mode&0o100);
 const r=spawnSync('/bin/sh',['-c',`. '${envFile}'; printf %s "$PATH"`],{env:{PATH:'/usr/bin:/bin'},encoding:'utf8'});
 assert.equal(r.stdout,`${dir}:/usr/bin:/bin`);
 assert.equal(envLine(dir).split('\n').length,2);
 assert.equal((fs.statSync(dir).mode&0o777),0o700);
 // A parent that is a link (another user's directory on a shared /tmp, for example) is not used.
 const elsewhere=path.join(root,'elsewhere');fs.mkdirSync(elsewhere);const linked=path.join(root,'linked');fs.symlinkSync(elsewhere,linked);
 assert.throws(()=>sessionStart({session_id:'abc'},{env:{CLAUDE_ENV_FILE:envFile},base:linked}),/not a directory/);
 assert.equal(fs.existsSync(path.join(elsewhere,'abc')),false);
 // A directory of a session that ended long ago is removed at the next start; other files are left alone.
 const old=path.join(root,'base','old');writeShimDir(old,{env:{}});const past=(Date.now()-STALE_MS-1000)/1000;fs.utimesSync(old,past,past);
 const other=path.join(root,'base','not-a-shim');fs.mkdirSync(other);fs.utimesSync(other,past,past);
 // A directory whose launcher ran recently is in use, however old the directory itself is.
 const used=path.join(root,'base','used');writeShimDir(used,{env:{}});
 assert.equal(spawnSync('/bin/sh',[path.join(used,'git'),'--version'],{encoding:'utf8'}).status,0);
 fs.utimesSync(used,past,past);
 sessionStart({session_id:'abc'},{env:{CLAUDE_ENV_FILE:envFile},base:path.join(root,'base')});
 assert.equal(fs.existsSync(old),false);assert.equal(fs.existsSync(other),true);assert.equal(fs.existsSync(dir),true);assert.equal(fs.existsSync(used),true);
});

test('opt-in: project-assets offers the SessionStart entry but adds it only with --exec-shim-hook; off changes nothing',t=>{
 const hook=SETTINGS_HOOKS.execShimHook;
 assert.equal(hook.optIn,'--exec-shim-hook');
 assert.equal(hook.event,'SessionStart');
 assert.match(EXEC_SHIM_HOOK_COMMAND,/exec-shim --hook/);
 const root=tempDir('asc-exec-shim-assets-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=(...a)=>spawnSync(REAL_GIT,['-c','commit.gpgsign=false',...a],{cwd:path.join(root,'repo'),env:BASE_ENV,encoding:'utf8'});
 fs.mkdirSync(path.join(root,'repo'));git('init','-q');fs.writeFileSync(path.join(root,'repo','a.txt'),'a');git('add','.');git('commit','-qm','a');
 git('worktree','add','-qb','task',path.join(root,'work'));
 const pkg=path.join(root,'package');fs.mkdirSync(pkg);
 for(const name of ['v05','skills','src','bin','vendor','migration_inspect.mjs','README.md','package.json'])fs.cpSync(name,path.join(pkg,name),{recursive:true});
 const base={packageRoot:pkg,registerClaudeSkill:true,noSpecHook:true,noResumeHook:true,noSecretHook:true,noNotifyHook:true,noDelegationStopHook:true,noPromptHook:true,noEditHook:true};
 const repo=path.join(root,'work');
 const plan=projectAssets(repo,base);
 assert.equal(plan.execShimHook.onApply,null);
 assert.equal(plan.execShimHook.optIn,'--exec-shim-hook');
 projectAssets(repo,{...base,apply:true});
 const settings=path.join(repo,'.claude/settings.json');
 const text=fs.existsSync(settings)?fs.readFileSync(settings,'utf8'):'';
 assert(!text.includes('exec-shim'),'a plain --apply does not add the shim');
 const applied=projectAssets(repo,{...base,apply:true,execShimHook:true});
 assert(JSON.parse(fs.readFileSync(settings,'utf8')).hooks.SessionStart.some(e=>e.hooks.some(h=>h.command===EXEC_SHIM_HOOK_COMMAND)));
 assert(applied.notices.some(n=>n.includes('exec-time shim')));
 // uninstall takes the recorded entry out again.
 uninstallProjectAssets(repo,{apply:true,packageRoot:pkg});
 const after=fs.existsSync(settings)?fs.readFileSync(settings,'utf8'):'';
 assert(!after.includes('exec-shim'),'uninstall removes the exec-shim entry');
});

test('Codex: the entry carries a literal PATH with the shim first (Codex does not expand $PATH)',t=>{
 const root=tempDir('asc-exec-shim-codex-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const r=codexShim({env:{PATH:'/usr/bin:/bin',ASC_X:'1'},dir:path.join(root,'codex')});
 assert.equal(r.path,`${path.join(root,'codex')}:/usr/bin:/bin`);
 assert.match(r.toml,/^\[shell_environment_policy\]\nset = \{ PATH = ".*\/codex:\/usr\/bin:\/bin" \}\n$/);
 assert(!r.toml.includes('$PATH'));
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root,'codex','pinned.json'),'utf8')).env,{ASC_X:'1'});
});

test('the refusal code is distinct from a failed judgement',()=>{assert.equal(REFUSED,77);});

test('fail-closed verdicts: a deny, a malformed answer and a failed ask of a stoppable call refuse; only null passes',()=>{
 const issue=['issue','comment','1','--body','x'];
 assert.equal(shimVerdict({prog:'gh',args:issue,decision:null}).action,'pass');
 assert.equal(shimVerdict({prog:'gh',args:issue,decision:undefined}).action,'pass');
 for(const decision of [{decision:'deny',reason:'r'},{decision:'deny'},{decision:'block'},{},'deny',1,{decision:undefined}])
  assert.equal(shimVerdict({prog:'gh',args:issue,decision}).action,'refuse',JSON.stringify(decision));
 // #2675 (1): the decisions the guards really give (guided, FAILED_CHECK), not objects written here.
 assert.equal(shimVerdict({prog:'gh',args:issue,decision:guided('ask','external.ask','r')}).action,'log');
 assert.deepEqual(shimVerdict({prog:'gh',args:['pr','merge','1'],decision:guided('ask','check.failed','r')}),{action:'refuse',row:'failed',reason:failedJudgeReason('gh')});
 assert.equal(shimVerdict({prog:'gh',args:['pr','merge','1'],decision:FAILED_CHECK}).row,'failed');
 assert.equal(shimVerdict({prog:'gh',args:['pr','merge','1'],decision:guided('ask',['external.ask','check.failed'],'r')}).row,'failed');
 assert.equal(shimVerdict({prog:'gh',args:issue,decision:guided('ask','check.failed','r')}).action,'log');
 assert.equal(shimShape('sh',['x']),null);assert.equal(mayBeStopped('sh',[]),true);
});

test('the ASC flow runs through the shim without a stop: worktree, pre-commit, commit, push, PR, merge record, bound merge, cleanup',t=>{
 const root=tempDir('asc-exec-shim-flow-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const remote=path.join(root,'remote.git'),repo=path.join(root,'repo'),bin=path.join(root,'fake'),calls=path.join(root,'calls.log');
 const g=(cwd,...a)=>{const r=spawnSync(REAL_GIT,['-c','commit.gpgsign=false',...a],{cwd,env:BASE_ENV,encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 g(root,'init','-q','--bare','-b','main',remote);g(root,'clone','-q',remote,repo);
 fs.writeFileSync(path.join(repo,'a.txt'),'a\n');g(repo,'add','.');g(repo,'commit','-qm','init');g(repo,'push','-q','origin','HEAD:main');g(repo,'remote','set-head','origin','main');
 fs.mkdirSync(bin);fs.writeFileSync(path.join(bin,'gh'),`#!/bin/sh\nprintf 'gh %s\\n' "$*" >> '${calls}'\ncase "$1 $2" in "pr create") echo https://github.com/o/r/pull/7;; esac\nexit 0\n`,{mode:0o755});
 const shim=path.join(root,'shim');writeShimDir(shim,{env:{}});
 // CLAUDECODE=1: review-run --pre-commit runs as in a Claude Code Bash call (CI runs outside Claude Code).
 const env={...BASE_ENV,CLAUDECODE:'1',PATH:[shim,bin,...(process.env.PATH??'').split(path.delimiter)].join(path.delimiter)};
 const run=(cwd,file,args)=>{const r=spawnSync(file,args,{cwd,env,encoding:'utf8',timeout:240000});assert.equal(r.status,0,`${[file,...args].join(' ')}\n${r.stdout}\n${r.stderr}`);return r.stdout;};
 const cli=args=>run(repo,process.execPath,[path.resolve('bin/asc-v05.mjs'),...args]);
 const created=JSON.parse(cli(['worktree-create',repo,'7','feature','flow','main']));
 const wt=created.repo;
 fs.writeFileSync(path.join(wt,'b.txt'),'b\n');
 // The shim is in the way: before the pre-commit check, the hook's own refusal of the commit applies at exec time too.
 run(wt,'git',['-C',wt,'add','-A']);
 const early=spawnSync('git',['-C',wt,'commit','-m','add b'],{cwd:wt,env,encoding:'utf8',timeout:240000});
 assert.notEqual(early.status,0,early.stdout);assert.match(early.stderr,/commit/);
 cli(['review-run',wt,'--pre-commit','--no-test','fixture without tests']);
 run(wt,'git',['-C',wt,'add','-A']);
 run(wt,'git',['-C',wt,'commit','-m','add b']);
 run(wt,'git',['-C',wt,'push','-u','origin','feature/7-flow']);
 run(wt,'gh',['pr','create','--base','main','--title','b','--body','Closes #7']);
 const head=g(wt,'rev-parse','HEAD'),now=Date.now();
 const r={schema:'asc-merge-check/v1',mode:'before-merge',repo:'o/r',pr:7,head,base:'main',baseSha:g(repo,'rev-parse','HEAD'),passed:true};
 assert.equal(writeEvidence({...r,read:{startedAt:new Date(now-2000).toISOString(),finishedAt:new Date(now-1000).toISOString(),content:{...r,checks:[{context:'linux',state:'pass'}]}}},{cwd:wt,now}).written,true);
 run(wt,'gh',['pr','merge','7','--repo','o/r','--merge','--match-head-commit',head]);
 assert.match(fs.readFileSync(calls,'utf8'),new RegExp(`gh pr merge 7 --repo o/r --merge --match-head-commit ${head}`));
 // The merge on the host is simulated by a fast-forward of main on the remote; then the post-merge sync and cleanup.
 g(repo,'push','-q','origin',`${head}:refs/heads/main`);
 run(repo,'git',['-C',repo,'fetch','origin']);
 run(repo,'git',['-C',repo,'merge','--ff-only','origin/main']);
 run(repo,'git',['-C',repo,'worktree','remove',wt]);
 assert.equal(fs.existsSync(wt),false);
 const refused=fs.existsSync(path.join(shim,LOG))?fs.readFileSync(path.join(shim,LOG),'utf8').split('\n').filter(l=>l.includes('"refused"')):[];
 // Only the early commit (before the check) was refused: nothing of the flow itself.
 assert.equal(refused.length,1);assert.match(refused[0],/"commit","-m","add b"/);
});

// #2675 (2): an option before the subcommand that the shim does not know may take the next word as its value, so what
// the subcommand is cannot be told. When the words may make a stopped operation, the call is refused; option tables are
// not extended. Known options and a call without such words read as before.
test('an unknown option before the subcommand of a call that may be stopped is refused, not read past',()=>{
 const shape=(prog,args)=>shimShape(prog,args,{defaultBranches:['main'],config:[],current:'topic'});
 const force=['push','--force','origin','topic'];
 assert.equal(shape('git',force),'force','control');
 assert.equal(shape('git',['-C','/tmp/d',...force]),'force','a known global option');
 for(const before of [['--shallow-file','/tmp/s'],['--shallow-file=/tmp/s'],['-x'],['--unknown-flag']])
  assert.equal(shape('git',[...before,...force]),'optionUnread',before.join(' '));
 assert.equal(shape('git',['--shallow-file','/tmp/s','push','origin','topic']),'optionUnread','a push that is not forced: which word is the subcommand cannot be told');
 assert.equal(shape('git',['--version']),null);assert.equal(shape('gh',['--version']),null,'only options: no subcommand is hidden');
 // Decision A: every option before the subcommand that the table does not hold refuses, whatever follows it.
 assert.equal(shape('git',['--unknown-flag','status']),'optionUnread');
 // An alias or an external git-<name> after the option (git runs it after taking the option's value): the word is none of
 // git's own commands, so it may be a push (review M1). The option's value is such a word too, so the value form refuses.
 for(const args of [['--shallow-file','/tmp/s','pf','origin','topic'],['--unknown-flag','pf','origin','topic'],['--shallow-file','/tmp/s','foo'],['--shallow-file','/tmp/s','status']])
  assert.equal(shape('git',args),'optionUnread',args.join(' '));
 // gh: an alias or an extension after the option (a command that is none of gh's own).
 assert.equal(shape('gh',['-t','x','myalias','1']),'optionUnread','gh alias after an unknown option');
 const admin=['merge','1','--admin'];
 assert.equal(shape('gh',['pr',...admin]),'admin','control');
 assert.equal(shape('gh',['-R','o/r','pr',...admin]),'admin','a known option');
 for(const args of [['pr','-t','x',...admin],['-t','x','pr',...admin],['pr','--title','x','merge','1'],['--unknown','x','repo','delete','o/r'],['pr','-t','x','api','repos/o/r/git/refs/heads/main','-X','DELETE']])
  assert.equal(shape('gh',args),'optionUnread',args.join(' '));
 assert.equal(shape('gh',['--repo=o/r','pr',...admin]),'admin','a value given with = takes no next word');
 assert.equal(shape('gh',['pr','-t','x','view','1']),'optionUnread','decision A: also without a word of a stopped operation');
 assert.equal(shape('gh',['-t','pr','myalias']),'optionUnread','an option that takes a command name as its value (review M2)');
 assert.equal(shape('gh',['pr','--title=x','merge','1']),'optionUnread','an option with its value joined');
 assert.equal(shape('gh',['api','-X','PATCH','repos/o/r/git/refs/heads/main','-F','sha=abc','-F','force=true']),'ghapi.force','the flags of gh api are its own, read by its table');
 assert.notEqual(shape('gh',['-H','x','api','repos/o/r/git/refs/heads/main','-X','DELETE']),null,'an unknown option before gh api: its table or optionUnread');
 assert.equal(shape('gh',['-H','x','api','repos/o/r/pulls/1/merge','-X','PUT']),'optionUnread','the table gives no row of its own');
 assert.equal(shape('gh',['pr','merge','1','-t','x','--admin']),'admin','an option after the subcommand');
 const v=shimVerdict({prog:'gh',args:['pr','-t','x',...admin],decision:null,defaultBranches:['main'],config:[],current:'topic'});
 assert.deepEqual([v.action,v.row],['refuse','optionUnread']);
 assert(v.reason.includes('`-t`')&&v.reason.includes('subcommandの後に書く'),v.reason);
 assert.equal(shimVerdict({prog:'git',args:['--shallow-file','/tmp/s',...force],decision:null,defaultBranches:['main'],config:[],current:'topic'}).action,'refuse');
});

// #2675 decision A: one rule (unknownLeadingOption) for an option before the subcommand that the tables do not hold.
// shimShape refuses by it, the launcher's fast path never runs such a form itself (it goes to the judge), and the judge
// refuses it naming the option; a known option, an option after the subcommand and an option-only call run as before.
test('#2675 decision A: the rule, shimShape, the launcher fast path and the judge agree on an option before the subcommand',t=>{
 const s=setup(t);
 const forms=[[['git','--unknown-flag','status'],true],[['git','--shallow-file','/tmp/s','status'],true],[['git','--version'],false],
  [['git','--no-pager','status'],false],[['git','-C','.','status'],false],
  [['gh','-t','pr','view','1'],true],[['gh','pr','-t','x','view','1'],true],[['gh','--title=x','pr','view','1'],true],[['gh','--version'],false],
  [['gh','-R','o/r','pr','view','1'],false],[['gh','--repo=o/r','pr','view','1'],false],[['gh','pr','view','1','-t','x'],false]];
 const fast=name=>{const text=launcherText({name,dir:'/nonexistent',node:'/nonexistent/node',judge:'/nonexistent/judge.mjs'});return text.slice(text.indexOf('asc_scan() {'),text.indexOf('\nif asc_fast'));};
 for(const [argv,refused] of forms){
  const [prog,...args]=argv,label=argv.join(' '),option=unknownLeadingOption(prog,args);
  assert.equal(option!==null,refused,`rule: ${label}`);
  assert.equal(shimShape(prog,args)==='optionUnread',refused,`shimShape: ${label}`);
  const f=spawnSync('sh',['-c',`${fast(prog)}\nasc_fast "$@"`,'sh',...args],{encoding:'utf8'});
  if(refused)assert.equal(f.status,1,`the fast path sends it to the judge: ${label}`);
  s.clear();
  const r=s.sh(line(argv));
  if(refused){
   assert.notEqual(r.status,0,`${label}\n${r.stderr}`);
   assert(r.stderr.includes(`\`${option}\``)&&r.stderr.includes('subcommandの後に書く'),`${label}\n${r.stderr}`);
   assert(!s.called().includes(args.join(' ')),`the real program ran: ${label}`);
  }else assert.equal(r.status,0,`${label}\n${r.stderr}`);
 }
});

// #2675 (new initial review M1): when the judge cannot start or fails, the launcher's asc_risky and the judge's
// mayBeStopped read an option before the subcommand that the tables do not hold as a possible stopped operation.
test('#2675 a failed judgement refuses an option before the subcommand that the tables do not hold (asc_risky, mayBeStopped)',t=>{
 const risky=name=>{const text=launcherText({name,dir:'/nonexistent',node:'/nonexistent/node',judge:'/nonexistent/judge.mjs'});const i=text.indexOf('asc_risky() {');return text.slice(i,text.indexOf('\n}\n',i)+2);};
 const stopped=[['gh','-t','pr','myalias'],['gh','-t','pr','view','1'],['gh','pr','-t','x','view','1'],['gh','--title=x','pr','view','1'],
  ['git','--shallow-file','status','pf','origin','topic'],['git','--unknown','status'],['git','-C','.','--unknown','status']];
 const unchanged=[['gh','-R','o/r','pr','view','1'],['gh','--repo=o/r','pr','view','1'],['gh','-Ro/r','issue','comment','1','--body','x'],
  ['gh','issue','comment','1','--body','x'],['gh','pr','view','1','-t','x'],['git','-C','.','status'],['git','--no-pager','log'],['git','--git-dir=.git','status']];
 for(const [argv,expected] of [...stopped.map(a=>[a,true]),...unchanged.map(a=>[a,false])]){
  const [prog,...args]=argv,label=argv.join(' ');
  assert.equal(spawnSync('sh',['-c',`${risky(prog)}\nasc_risky "$@"`,'sh',...args],{encoding:'utf8'}).status,expected?0:1,`asc_risky: ${label}`);
  assert.equal(mayBeStopped(prog,args),expected,`mayBeStopped: ${label}`);
 }
 // The whole launcher with no Node: such a form is refused, the others run as before.
 const s=setup(t,{node:'/nonexistent/node'});
 for(const argv of stopped){
  s.clear();
  const r=s.sh(line(argv));
  assert.notEqual(r.status,0,`no node: ${argv.join(' ')}`);
  assert.match(r.stderr,/判定に失敗した/,argv.join(' '));
  assert.equal(s.called(),'',`no node: ${argv.join(' ')}`);
 }
 for(const argv of [['gh','-R','o/r','issue','comment','1','--body','x'],['gh','issue','comment','1','--body','x'],['gh','--version'],['git','--version'],['git','-C','.','status']]){
  const r=s.sh(line(argv));
  assert.equal(r.status,0,`no node: ${argv.join(' ')}\n${r.stderr}`);
 }
});
