/**
 * The hook asks before exactly three kinds of git push, by the table and the destination reading of the exec-time shim
 * (src/exec-shim.mjs hookPushShape, shimShape, gitContext): a force push, a push whose destination may be a default
 * branch (from the refspecs and from the configuration: push.default, the upstream, remote.<name>.push), and the
 * deletion of a default branch. Every other push (a work branch, its deletion) gets no new ask or deny.
 * The default branches: main, master and the HEAD of the remote the push goes to (refs/remotes/<remote>/HEAD).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {toolDecision,hookGit} from '../src/edit-context.mjs';
import {externalChangeDecision} from '../src/external-change-guard.mjs';
import {gitContext,hookPushShape,shimShape} from '../src/exec-shim.mjs';
import {kindsOf} from '../src/write-guidance.mjs';

const git=(dir,...args)=>{const r=spawnSync('git',['-C',dir,...args],{encoding:'utf8',env:{...process.env,GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'}});assert.equal(r.status,0,`git ${args.join(' ')}: ${r.stderr}`);return r.stdout.trim();};
// A bare remote whose HEAD is `head`, a clone on fix/x (upstream origin/fix/x) and a clone on main.
function repos(t,{head='main'}={}){
 const root=tempDir('asc-push-guard-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const remote=path.join(root,'remote.git'),seed=path.join(root,'seed'),work=path.join(root,'work'),onMain=path.join(root,'main');
 spawnSync('git',['init','-q','--bare','-b',head,remote]);
 spawnSync('git',['init','-q','-b',head,seed]);
 for(const [k,v] of [['user.email','t@example.invalid'],['user.name','t'],['commit.gpgsign','false']])git(seed,'config',k,v);
 fs.writeFileSync(path.join(seed,'a'),'a\n');git(seed,'add','a');git(seed,'commit','-q','-m','a');
 if(head!=='main')git(seed,'branch','main');
 git(seed,'remote','add','origin',remote);git(seed,'push','-q','origin','--all');
 for(const dir of [work,onMain]){spawnSync('git',['clone','-q',remote,dir]);git(dir,'config','push.default','simple');}
 git(work,'switch','-q','-c','fix/x');git(work,'push','-q','-u','origin','fix/x');
 git(onMain,'switch','-q','main');
 return {root,remote,work,onMain};
}
const decide=(command,cwd,input={})=>toolDecision({tool_name:'Bash',cwd,tool_input:{command},...input},{env:{}});
const asked=(command,cwd)=>{const d=decide(command,cwd);return d?.decision==='ask'&&kindsOf(d).includes('external.ask')&&/git push/.test(d.reason)?d.reason:null;};

test('1. a force push is asked, in every form of the shim table (also a +refspec); --force-if-includes alone is no force push',t=>{
 const {work}=repos(t);
 for(const c of ['git push --force origin fix/x','git push -f','git push -fu origin fix/x','git push --force-with-lease origin fix/x',
  'git push --force-with-lease=fix/x origin fix/x','git push --force-with-lease --force-if-includes origin fix/x','git push origin +fix/x','git push origin +HEAD:fix/x',
  'git push --mirror origin','git push --force-w origin fix/x'])
  assert.match(asked(c,work)??'',/force push/,c);
 // git-push(1): --force-if-includes is a no-op without --force-with-lease
 assert.equal(decide('git push --force-if-includes origin fix/x',work),null);
});

test('2. a push whose refspec names a default branch is asked (main, master, the remote HEAD, a full ref, --all, :)',t=>{
 const {work}=repos(t,{head:'develop'});
 for(const c of ['git push origin main','git push origin HEAD:main','git push origin fix/x:refs/heads/main','git push origin fix/x:master',
  'git push origin develop','git push origin HEAD:develop','git push --all origin','git push origin :','git push origin "refs/heads/*:refs/heads/*"'])
  assert.match(asked(c,work)??'',/既定のbranch/,c);
});

test('2. a push whose configuration makes its destination a default branch is asked (push.default, upstream, remote.<name>.push)',t=>{
 const {work,onMain}=repos(t);
 // on main: simple and current push main to main
 for(const c of ['git push','git push origin','git push origin HEAD','git push -u origin HEAD','git -c push.default=current push'])
  assert.match(asked(c,onMain)??'',/既定のbranch/,c);
 // on fix/x: push.default=upstream with main as its upstream; matching; remote.origin.push
 for(const c of ['git -c push.default=upstream -c branch.fix/x.merge=refs/heads/main push','git -c push.default=matching push',
  'git -c remote.origin.push=HEAD:main push','git -c remote.origin.push=refs/heads/fix/x:refs/heads/main push origin'])
  assert.match(asked(c,work)??'',/既定のbranch/,c);
 // the same from the repository's own configuration
 git(work,'config','remote.origin.push','HEAD:refs/heads/main');
 assert.match(asked('git push',work)??'',/既定のbranch/);
 git(work,'config','--unset','remote.origin.push');
 git(work,'config','push.default','upstream');git(work,'config','branch.fix/x.merge','refs/heads/main');
 assert.match(asked('git push',work)??'',/既定のbranch/);
});

test('3. deleting a default branch is asked (--delete, -d, :main)',t=>{
 const {work}=repos(t);
 for(const c of ['git push --delete origin main','git push -d origin main','git push origin --delete master','git push origin :main','git push origin :refs/heads/main'])
  assert.match(asked(c,work)??'',/既定のbranch/,c);
});

test('launchers, wrappers and git -C: read by the shared readings, in the directory the push runs in',t=>{
 const {root,work,onMain}=repos(t);
 for(const [c,cwd] of [['mise exec -- git push --force origin fix/x',work],['mise exec node@24 -- git push origin main',work],['env git push origin HEAD:main',work],
  ['env -C main git push',root],[`git -C ${onMain} push`,root],[`cd ${onMain} && git push`,root],['timeout 60 git push -f',work],['sudo -u x git push origin main',work],
  ['bash -c "git push --force origin fix/x"',work],[`sh -c 'cd ${onMain} && git push'`,root]])
  assert.ok(asked(c,cwd),c);
 // the same launchers in front of a push to a work branch pass
 for(const [c,cwd] of [['mise exec -- git push -u origin fix/x',work],['env git push origin fix/x',work],['env -C work git push',root],[`git -C ${work} push`,root],[`cd ${work} && git push -u origin HEAD`,root]])
  assert.equal(decide(c,cwd),null,c);
});

test('a push to a work branch, and deleting one, pass: no new ask or deny',t=>{
 const {work}=repos(t);
 for(const c of ['git push','git push -u origin fix/x','git push origin fix/x','git push origin HEAD','git push -u origin HEAD','git push --set-upstream origin fix/x',
  'git push origin fix/x:fix/y','git push --delete origin fix/old','git push origin :fix/old','git push --tags origin','git push -q origin fix/x 2>&1 | tail -1',
  'git push --no-force origin fix/x','git push origin fix/x && gh pr create --fill'])
  assert.equal(decide(c,work),null,c);
});

test('a dry run (--dry-run, -n, -nf, a prefix) writes nothing and is not asked',t=>{
 const {work}=repos(t);
 for(const c of ['git push --dry-run --force origin fix/x','git push -n origin main','git push -nf origin fix/x','git push --dry origin HEAD:main','git push --dry-run --delete origin main'])
  assert.equal(decide(c,work),null,c);
 assert.ok(asked('git push --no-dry-run --force origin fix/x',work));
 // --no-dry-run (or a prefix) after a dry run turns it off again: the last one wins
 for(const c of ['git push --dry-run --no-dry-run --force origin main','git push -n --no-dry-run origin main','git push -n --no-dry --force origin fix/x'])assert.ok(asked(c,work),c);
 assert.equal(decide('git push --no-dry-run --dry-run --force origin fix/x',work),null);
});

test('push.default simple: an upstream of another name is not a destination (git refuses that push); upstream mode reads it',t=>{
 const {remote,root}=repos(t);
 const y=path.join(root,'y');spawnSync('git',['clone','-q',remote,y]);
 git(y,'checkout','-q','-b','fix/y','origin/main');
 assert.equal(git(y,'config','branch.fix/y.merge'),'refs/heads/main');
 for(const c of ['git push','git push origin'])assert.equal(decide(c,y),null,c);
 assert.match(asked('git -c push.default=upstream push',y)??'',/既定のbranch/);
});

test('a command before the push that may change the branch or its configuration: the push is judged by its words alone',t=>{
 const {onMain}=repos(t);
 for(const c of ['gh pr checkout 12 && git push','git branch -m main fix/z && git push','git branch -u origin/fix/x && git push','git config push.default current && git push',
  'git remote set-url origin x && git push','git symbolic-ref HEAD refs/heads/fix/x && git push','git switch -c fix/n && git push -u origin HEAD'])
  // (gh pr checkout writes content from outside before a later command: that existing ask stays; no git push ask is added)
  assert.equal(asked(c,onMain),null,c);
 for(const c of ['gh pr checkout 12 && git push -f','gh pr checkout 12 && git push origin main'])assert.ok(asked(c,onMain),c);
 // a push with -u sets the upstream of the current branch: a later push reads another configuration
 for(const c of ['git push -u origin HEAD:fix/z && git push','git push --set-upstream origin HEAD:fix/z; git push',
  // git takes a unique prefix of --set-upstream (--set, --se), as it takes every long option (#2716 L2)
  'git push --set origin HEAD:fix/z && git push','git push --se origin HEAD:fix/z && git push','git push -vu origin HEAD:fix/z && git push'])
  assert.equal(asked(c,onMain),null,c);
 // --no-set-upstream after it turns it off again: the later push still reads main's configuration
 assert.ok(asked('git push --set --no-set origin HEAD:fix/z && git push',onMain));
 // a command that only reads, before the push, keeps the context: on main, git push is asked
 for(const c of ['git status && git push','git log -1 && git push origin HEAD'])assert.ok(asked(c,onMain),c);
});

test('an ambiguous option prefix stops git push before it pushes (git: "ambiguous option"): it is not asked; a unique prefix is read',t=>{
 const {work,onMain}=repos(t);
 // --fo: --force-if-includes or --follow-tags; --f: also --force…; --no-d: --no-delete or --no-dry-run; --s: --set-upstream or --signed
 for(const c of ['git push --fo origin fix/x','git push --f origin fix/x','git push --forc origin fix/x','git push --s origin main','git push -n --no-d --force origin main','git push --no-v origin main'])
  assert.equal(decide(c,work),null,c);
 for(const c of ['git push --force-w origin fix/x','git push --force-wi=fix/x origin fix/x'])assert.match(asked(c,work)??'',/force push/,c);
 assert.match(asked('git push --se origin main',work)??'',/既定のbranch/);
 assert.match(asked('git push --no-verify origin main',work)??'',/既定のbranch/);
 // an exact negation is no prefix (git's parse_long_opt takes the exact name first): --no-force is read, not ambiguous
 for(const c of ['git push --no-force origin main','git push --no-force-with-lease origin HEAD:main'])assert.match(asked(c,work)??'',/既定のbranch/,c);
 assert.match(asked('git push --no-force --force-with-lease origin fix/x',work)??'',/force push/);
 assert.ok(asked('git push --no-force',onMain));
 assert.equal(decide('git push --no-force origin fix/x',work),null);
 assert.equal(decide('git push --no-f origin main',work),null);
 // a negation clears only its own option, and the last word wins (git: --force is a bit that --no-force clears)
 for(const c of ['git push --force --no-force origin fix/x','git push -f --no-force origin fix/x','git push --force-with-lease --no-force-with-lease origin fix/x',
  'git push --mirror --no-mirror origin fix/x','git push --delete --no-delete origin fix/x',
  // git: --mirror sets MIRROR|FORCE, so --no-mirror also clears an earlier -f/--force
  'git push --force --no-mirror origin fix/x','git push -f --no-mirror origin fix/x'])assert.equal(decide(c,work),null,c);
 for(const c of ['git push --no-force --force origin fix/x','git push --force-with-lease --no-force origin fix/x','git push -f --no-force-with-lease origin fix/x',
  'git push --force --no-force origin +fix/x','git push --no-mirror --force origin fix/x','git push --mirror --no-force origin'])assert.match(asked(c,work)??'',/force push/,c);
 assert.match(asked('git push --delete --no-delete origin main',work)??'',/既定のbranch/);
 // --end-of-options ends the options as -- does (parse_options_step): the words after it are the repository and refspecs
 for(const c of ['git push --end-of-options origin main','git push --end-of-options origin :main','git push -- origin HEAD:main'])assert.match(asked(c,work)??'',/既定のbranch/,c);
 assert.match(asked('git push -f --end-of-options origin fix/x',work)??'',/force push/);
 assert.equal(decide('git push --end-of-options origin fix/x',work),null);
 // a word git stops at: the exec-time shim still reads the words after it (git pushes nothing, so either is safe)
 assert.equal(shimShape('git',['push','--unknown-option','origin','main'],{current:'fix/x'}),'default');
 assert.ok(asked('git push',onMain));
});

test('a push whose context cannot be read is judged by its words alone: no confirmation that is not needed',t=>{
 const {root,work,onMain}=repos(t);
 const gone=path.join(root,'gone');
 // the place or the configuration cannot be read (a directory a variable gives, one that does not exist, a branch
 // switched earlier in the command): what only the configuration decides is not asked
 for(const [c,cwd] of [['cd "$D" && git push',work],['cd "$D" && git push origin HEAD',work],[`git -C ${gone} push`,root],[`git -C ${gone} push -u origin fix/x`,root],
  ['git -C "$W" push',work],['git -C "$W" push -u origin fix/x',work],['git switch main && git push',work],['git push',gone],[`GIT_DIR=${onMain}/.git git push`,root]])
  assert.equal(decide(c,cwd),null,c);
 // …but the forms its words show are asked
 for(const [c,cwd] of [['cd "$D" && git push --force',work],['cd "$D" && git push origin main',work],[`git -C ${gone} push origin HEAD:main`,root],['git -C "$W" push --delete origin main',work],['git switch main && git push -f',work]])
  assert.ok(asked(c,cwd),c);
 // a word that a variable or a substitution fills is read as written
 for(const c of ['git push origin "$B"','git push $OPTS origin fix/x','git push -u origin "${BRANCH:?}"'])assert.equal(decide(c,work),null,c);
 assert.ok(asked('git push --force origin "$B"',work));
 // a substitution that prints the current branch is read as HEAD: a work branch passes, main is asked
 for(const c of ['git push -u origin "$(git branch --show-current)"','git push origin $(git rev-parse --abbrev-ref HEAD)','git push -u origin "$(git symbolic-ref --short HEAD)"'])assert.equal(decide(c,work),null,c);
 assert.match(asked('git push -u origin "$(git branch --show-current)"',onMain)??'',/既定のbranch/);
 // words given to code that is not read, whose place is not known (after a cd to a directory that does not exist): not
 // read with the git of the call's directory
 assert.equal(decide(`cd ${gone} && while false; do :; done; bash "$X" git push origin HEAD`,onMain),null);
 assert.ok(asked(`bash "$X" git push --force origin fix/x`,onMain));
 // without the hook's reader of git (a caller of the guard alone), the same: by the words alone
 const alone=c=>externalChangeDecision({tool_name:'Bash',cwd:onMain,tool_input:{command:c}},{env:{}})?.decision??null;
 assert.equal(alone('git push'),null);
 assert.equal(alone('git push origin main'),'ask');
});

test('the hook reads the destination by the same rule and context as the exec-time shim',t=>{
 const {work,onMain}=repos(t,{head:'develop'});
 const ctx=(dir,words)=>gitContext(words,(globals,args)=>hookGit(dir,globals,args));
 assert.deepEqual([...ctx(work,['push']).defaultBranches].sort(),['develop','main','master']);
 assert.equal(ctx(work,['push']).current,'fix/x');
 assert.equal(ctx(onMain,['push']).current,'main');
 assert.throws(()=>gitContext(['push'],()=>({status:1,stdout:''})),/config --list failed/);
 for(const [dir,words] of [[work,['push','--force-with-lease','--force-if-includes','origin','fix/x']],[work,['push','--force-if-includes','origin','fix/x']],[work,['push','origin','develop']],[onMain,['push']],[work,['push']],[work,['push','--delete','origin','main']],[work,['push','-u','origin','fix/x']]]){
  const c=ctx(dir,words);
  assert.equal(hookPushShape(words,c),shimShape('git',words,c),words.join(' '));
 }
});

test('CodeRabbit (PR #2752): git\'s own rules for --force-with-lease=, --tags, the only remote, a dry-run -u, git --namespace',t=>{
 const {work,onMain,remote}=repos(t);
 // an empty --force-with-lease= is one more lease entry, for no ref (add_cas_entry): the earlier lease of every ref
 // stays; alone it forces nothing (review 012 M1)
 assert.match(asked('git push --force-with-lease --force-with-lease= origin fix/x',work)??'',/force push/);
 assert.equal(decide('git push --force-with-lease= origin fix/x',work),null);
 assert.match(asked('git push --force-with-lease=fix/x origin fix/x',work)??'',/force push/);
 // --tags appends refs/tags/* to the refspecs: without a refspec only the tags are pushed, not the current branch
 assert.equal(decide('git push --tags origin',onMain),null);
 assert.match(asked('git push --tags origin main',work)??'',/既定のbranch/);
 assert.equal(shimShape('git',['push','--tags','origin'],{current:'main',config:[['remote.origin.push','+HEAD:main']]}),null);
 // the only remote of the configuration is the push's remote when the branch names none (remotes_remote_for_branch)
 const solo=path.join(path.dirname(remote),'solo');
 spawnSync('git',['clone','-q','-o','up',remote,solo]);
 git(solo,'switch','-q','-c','topic');git(solo,'config','remote.up.push','topic:main');
 assert.match(asked('git push',solo)??'',/既定のbranch/);
 // a dry run with -u sets no upstream: a later push is still read with the configuration
 assert.ok(asked('git push -n -u origin HEAD:topic && git push',onMain));
 // a branch switch after a global option with a value (git --namespace ns switch): the later push is read by its words
 assert.equal(asked('git --namespace ns switch fix/x && git push',onMain),null);
});

test('本番の変更・取り消せない削除の確認が残る（push の確認を足しても）',t=>{
 const {work}=repos(t);
 for(const c of ['terraform apply','aws ecs update-service --cluster c --service s','gh release delete v1 --yes','git worktree remove --force .worktrees/x'])
  assert.equal(decide(c,work)?.decision,'ask',c);
 assert.equal(decide('rm -rf /',work)?.decision,'deny');
 assert.equal(decide('gh pr merge 1 --merge',work)?.decision,'deny');
 // a push in the same command does not hide them
 assert.equal(decide('git push -u origin fix/x && terraform apply',work)?.decision,'ask');
 assert.equal(decide('git push -u origin fix/x; rm -rf /',work)?.decision,'deny');
});

test('guard-replay stub: git config --list gives the command\'s own -c values, as git does with no configuration file',async()=>{
 const {replayGit}=await import('../scripts/guard-replay.mjs');
 const stub=replayGit(false);
 assert.deepEqual(stub('/x',['-c','remote.origin.push=HEAD:main','-cpush.default=current','-c','a.flag'],['config','-z','--list']),
  {status:0,stdout:'remote.origin.push\nHEAD:main\0push.default\ncurrent\0a.flag\0'});
 assert.equal(stub('/x',[],['symbolic-ref','HEAD']).status,1);
 // the push's -c remote.origin.push is read in the stub as it is with the real git
 const d=externalChangeDecision({tool_name:'Bash',tool_input:{command:'git -c remote.origin.push=HEAD:main push'},cwd:'/x'},{env:{},gitRun:stub});
 assert.equal(d?.decision,'ask');
});

test('#2821: a push whose destination a variable the text fixes gives is read with its value (B=main; git push origin $B)',t=>{
 const {work}=repos(t);
 // the same ask as the push written directly
 for(const c of ['B=main; git push origin $B','B=main; git push origin "$B"','B=main; git push origin HEAD:$B','B=main; git push origin "HEAD:refs/heads/$B"',
  'B=main; git push origin ${B}','B=main; git push --delete origin $B','B=master; git push origin $B','B=master; git push origin "HEAD:refs/heads/$B"','B=master; git push origin ${B}',
  'B=master; git push --delete origin $B','B=main && git push origin $B','B=master && git push origin "$B"','B=main; git push origin x:$B','B=main; git push origin ${B}:${B}',
  'for B in dev main; do git push origin "$B"; done',
  // (review 001 M1) push spelled with quotes, a backslash or a variable the text fixes
  "B=main; git pu''sh origin $B",'B=main; git "push" origin "$B"','B=main; git p\\ush origin $B','S=pu; B=main; git ${S}sh origin $B'])
  assert.match(asked(c,work)??'',/既定のbranch/,c);
 // a +refspec is a force push in the words as written (asked before this change too)
 assert.match(asked('B=fix/x; git push origin +$B',work)??'',/force push/);
 // (review 001 Q1) only the push to a default branch is taken from the values (criterion 3): a force option that a
 // variable gives is read as written, as before
 assert.equal(decide('F=--force; git push $F origin fix/x',work),null);
 // (CodeRabbit on bb96d0ec1) a push to a default branch is asked also where the same push or an earlier one forces
 for(const c of ['F=--force; B=main; git push $F origin $B','F=--force; B=main; git push $F origin fix/x; git push origin $B','B=main; git push origin +$B'])
  assert.match(asked(c,work)??'',/既定のbranch|force push/,c);
 assert.equal(decide('F=--force; B=fix/x; git push $F origin $B',work),null);
 // a mirror push that a value gives writes every ref, a default branch too: asked as such (review 004 M1); --no-mirror
 // after it clears it
 assert.match(asked('M=--mirror; git push $M origin',work)??'',/既定のbranch/);
 assert.equal(decide('M=--mirror; git push $M --no-mirror origin fix/x',work),null);
 // a value that is no default branch, and a variable that the text does not fix, pass as before (not read: no new stop)
 for(const c of ['B=feature; git push origin $B','B=fix/x; git push origin "HEAD:refs/heads/$B"','git push origin "$B"','git push origin $B','for B in a b; do git push origin $B; done',
  'R=origin; B=fix/x; git push $R $B',"B=feature; git pu''sh origin $B",'B=main; echo push $B','B=main; git log $B && git push origin fix/x'])
  assert.equal(decide(c,work),null,c);
 // also where the reading with the values takes back the ask of a script run by a variable's path (#2730)
 fs.writeFileSync(path.join(work,'ok.sh'),'echo ok\n');
 for(const c of [`R=${work}; cd "$R" && bash ok.sh; B=main; git push origin $B`,`R=${work}; cd "$R" && bash ok.sh; for B in dev main; do git push origin $B; done`])
  assert.match(asked(c,work)??'',/既定のbranch/,c);
 assert.equal(decide(`R=${work}; cd "$R" && bash ok.sh; B=fix/x; git push origin $B`,work),null);
});

test('#2821 (review 001 M2): the replay reads a command with the values the text fixes, as the hook does',async t=>{
 const {work}=repos(t);
 const {loadGuard,decide:replay}=await import('../scripts/guard-replay.mjs');
 const mod=await loadGuard(path.resolve(path.dirname(new URL(import.meta.url).pathname),'..'),{realFs:true});
 assert.equal(replay(mod,{command:'B=main; git push origin $B',cwd:work},{realFs:true}).decision,'ask');
 assert.equal(replay(mod,{command:'B=fix/x; git push origin $B',cwd:work},{realFs:true}).decision,'pass');
});
