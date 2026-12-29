/**
 * #2693 (item 1 and the supplement in #2702): the tree a `git commit` records is read with git's grammar of options
 * (bundles of one-letter options, options with a value attached or in the next word, -u and -S with an optional value,
 * unique prefixes of long options). Only the options known to keep the recorded tree are read; -p, --interactive, -i,
 * -o, a pathspec, an option not listed, an ambiguous prefix and a word the shell may split or glob are not, and such a
 * commit is refused unless it records HEAD's tree. After a `git add -A`, -a records the whole tree. A git commit that
 * another program starts (flock f git commit) is found with the external-change guard's readings of launchers.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tempDir} from './helpers/temp-dir.mjs';
import {git,setup} from './helpers/review-run-fixtures.mjs';
import {commitChainDecision,commitRecordDecision,toolDecision} from '../src/edit-context.mjs';
import {recordOrigin} from '../src/review-run.mjs';

process.env.CLAUDE_CONFIG_DIR??=tempDir('asc-commit-form-config-');
const RULES={env:{CLAUDE_CONFIG_DIR:process.env.CLAUDE_CONFIG_DIR},platform:'linux',managed:path.join(process.env.CLAUDE_CONFIG_DIR,'no-managed.json')};
const call=(command,cwd)=>({session_id:'s',cwd,tool_name:'Bash',tool_input:{command}});
const decide=(c,cwd)=>commitRecordDecision(call(c,cwd),{commitRules:RULES});
// #2714: flock (its lock file and options) is read as written too
const LAUNCHERS=['','mise exec -- ','setsid ','flock /tmp/l ','flock -nw 5 /tmp/l '];
function ascRepo(t){
 const f=setup(t,{testCommand:true});
 recordOrigin(f.repo,{base:'main',issue:7,sessionId:null});
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a;\n');
 return f;
}

test('-p, --patch, --interactive, -i, -o, a pathspec and an option not read are refused (nothing staged: the index is HEAD)',async t=>{
 const f=ascRepo(t),inside=path.join(f.repo,'lib');
 assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 const unread=['-p','--patch','-p -m x','-vp -m x','-m x -p','--interactive','--inter -m x','--pat -m x','--pa -m x','--no-patch -m x',
  '--pathspec-from-file=/tmp/p -m x','--pathspec-from /tmp/p -m x','-i lib/calc.mjs -m x','-o lib/calc.mjs -m x','-m x lib/calc.mjs','-m x -- lib/calc.mjs',
  '-x -m x','-U3 -p -m x','--unknown -m x','--all=1 -m x','--quiet=1 -m x','$F -m x','-a$X -m x','-m x $M','-m x lib/*.mjs','-F /tmp/m*','-m $M','-F $S/msg.txt','--message $M',
  // a brace expansion and an expansion of many words give git more words than written
  '-m {x,lib/calc.mjs}','-F /tmp/{m,lib/calc.mjs}','-m x lib/{a..c}.mjs','-m "$@"','-m "${a[@]}"',"-m $'\\''{x,lib/calc.mjs}",
  // review L1: an option without its value (git refuses it) is named in the reason
  '-m','--message','-vm'];
 for(const l of LAUNCHERS)for(const o of unread){
  const c=`${l}git commit ${o}`,d=decide(c,inside);
  assert.equal(d?.decision,'deny',c);
  assert.match(d.reason,/このcommitが記録する内容を読めない/,c);
  assert.match(d.reason,/変更をstageしてから/,c);assert.doesNotMatch(d.reason,/undefined/,c);
 }
 // the same through the hook's decisions, from outside with -C
 assert.equal(toolDecision(call(`git -C ${f.repo} commit -p -m x`,f.root),{commitRules:RULES})?.decision,'deny');
 // nothing to commit in any form (the whole tree is HEAD's): not refused
 git(f.repo,'checkout','--','lib/calc.mjs');
 for(const o of ['-p','--interactive','-m x -- lib/calc.mjs'])assert.equal(decide(`git commit ${o}`,inside),null,o);
 // review M1: a change staged and then undone in the working tree: the whole tree is HEAD's, but -p, --interactive and
 // -i start from the index, which records the untested change
 const original=fs.readFileSync(path.join(f.repo,'lib/calc.mjs'),'utf8');
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>a+b+0;\n');git(f.repo,'add','lib/calc.mjs');
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),original);
 for(const o of ['-p','--interactive','-i lib/calc.mjs -m x','-m x -- lib/calc.mjs']){
  const d=decide(`git commit ${o}`,inside);
  assert.equal(d?.decision,'deny',o);assert.match(d.reason,/このcommitが記録する内容を読めない/,o);
 }
 // the plain commit records that index too: refused as a tree that differs from the passed one
 assert.match(decide('git commit -m x',inside)?.reason??'',/記録する内容が違う/);
});

test('the options that keep the tree pass on the passed tree: message, file, author, sign, hooks, status, amend, -u and -S values',async t=>{
 const f=ascRepo(t),inside=path.join(f.repo,'lib');
 assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 git(f.repo,'add','-A');
 const kept=["-m $'{a,b}'",'-m "feat: {x}"','-m "a,{b,c}"',"-m 'q{a,b}'",'-m a\\{b,c}','-m x','-F /tmp/m','-F - <<\'E\'\nx\nE','-m "$MSG"','-m"$MSG"','-F "$S/msg.txt"','-q -F "$S"/m.txt','-m "$(cat <<\'EOF\'\nfix: x\nEOF\n)"','--message=x','--mess x','-qsvn -m x','-e -m x','--no-edit --amend',
  '--amend -m x','-S -m x','-Sabc -m x','--gpg-sign=a1 -m x','--no-gpg-sign -m x','-uall -m x','-uno -m x','-u -m x','--untracked-files=all -m x',
  '--author "a <a@b>" -m x','--author="a <a@b>" -m x','--date now -m x','--trailer "A: b" -m x','--cleanup=strip -m x','-C HEAD','-c HEAD','--fixup HEAD',
  '--squash=HEAD','--allow-empty -m x','--allow-empty-message -m ""','--no-verify -m x','--verify -m x','--status -m x','--no-status -m x','-t /tmp/t','--dry-run','-h','-m x --'];
 for(const l of LAUNCHERS)for(const o of kept){const c=`${l}git commit ${o}`;assert.equal(decide(c,inside),null,c);}
 // -a with nothing more to stage, and git add -A before the commit: the passed tree
 for(const c of ['git commit -am x','git commit -a -m x','git commit --all -m x',`git -C ${f.repo} add -A && git -C ${f.repo} commit -m x`])assert.equal(decide(c,inside),null,c);
});

test('-u and -S take the rest of their word: -uall and -S<key with a> are not -a (the index is read)',async t=>{
 const f=ascRepo(t),inside=path.join(f.repo,'lib');
 // B is staged, then the tree is changed to A and A passes the check: the index (B) differs from the passed tree
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>a+b+0;\n');git(f.repo,'add','-A');
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a;\n');
 assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 for(const l of LAUNCHERS)for(const o of ['-uall -m x','-vuall -m x','-Sabc -m x','-Sa -m x','-ma','-uall --mess=a','-c HEAD','-mfix-a']){
  const c=`${l}git commit ${o}`,d=decide(c,inside);
  assert.equal(d?.decision,'deny',c);assert.match(d.reason,/記録する内容が違う/,c);
 }
 // -a itself, also in a bundle and after a value-taking option's word: the tracked changes (A), the passed tree
 for(const l of LAUNCHERS)for(const o of ['-am x','-vam x','-a -uall -m x','-a -Sabc -m x','-m x -a','-sa -m x'])assert.equal(decide(`${l}git commit ${o}`,inside),null,`${l}${o}`);
});

test('git add -A then -a records the whole tree: an untracked file added after the pass is refused, joined by && or not',async t=>{
 const f=ascRepo(t),add=`git -C ${f.repo} add -A`;
 assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 for(const o of ['-am x','-a -m x','--all -m x'])assert.equal(decide(`${add} && git -C ${f.repo} commit ${o}`,f.root),null,`the passed tree: ${o}`);
 fs.writeFileSync(path.join(f.repo,'lib/new.mjs'),'export const n=1;\n');
 for(const l of LAUNCHERS)for(const op of [' && ','; ','\n']){
  const c=`${add}${op}${l}git -C ${f.repo} commit -am x`,d=decide(c,f.root);
  assert.equal(d?.decision,'deny',JSON.stringify(c));assert.match(d.reason,/記録する内容が違う/,c);
 }
 // without the git add -A, -a leaves the new file out: it records the tracked changes, the tree that passed
 assert.equal(decide(`git -C ${f.repo} commit -am x`,f.root),null,'-a alone: the tracked changes, the passed tree');
 // after a pass with the new file, both pass
 assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 assert.equal(decide(`${add} && git -C ${f.repo} commit -am x`,f.root),null);
});

test('a git commit that another program starts (script, sudo flock, flock not read whole) is refused as one whose place is not read',async t=>{
 const f=ascRepo(t),inside=path.join(f.repo,'lib');
 assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 // #2714: flock with its lock file and options is a launcher read as written: the commit is judged as written alone
 for(const [c,alone] of [['flock /tmp/l git commit -am x','git commit -am x'],['flock -w 5 /tmp/l git commit -am x','git commit -am x'],['flock --timeout=5 -E 3 /tmp/l git commit -am x','git commit -am x'],
  ['flock -n /tmp/l git -C . commit -m x','git -C . commit -m x'],['flock -x /tmp/l git commit -p -m x','git commit -p -m x']])assert.deepEqual(decide(c,inside),decide(alone,inside),c);
 assert.equal(decide('flock /tmp/l git commit -am x',inside),null);
 for(const c of ['flock /tmp/l /tmp/m git commit -am x','flock -Z /tmp/l git commit -am x','flock "$L" git commit -am x','sudo flock /tmp/l git commit -am x','nice flock /tmp/l git commit -am x','script -q /dev/null git commit -am x']){
  const d=decide(c,inside);
  assert.equal(d?.decision,'deny',c);assert.match(d.reason,/どのworktreeでcommitするかを読めない/,c);
 }
 // review M2: the code a program runs from a string (flock -c, script -c, su -c, watch, a shell -c behind a launcher)
 for(const c of ["flock /tmp/l -c 'git commit -p -m x'","flock /tmp/l --command 'git commit -am x'","flock -w 5 /tmp/l -c 'git commit -am x'","script -qc 'git commit -am x' /dev/null","su -c 'git commit -am x' u","runuser -u u -c 'git commit -am x'","watch git commit -am x","flock /tmp/l sh -c 'git commit -am x'","setsid bash -c 'git commit -am x'","nice flock /tmp/l -c 'git commit -am x'",
  // review N1: code from an expansion is not read (the call names commit in its assignment)
  `C='git commit -am x'; flock /tmp/l -c "$C"`,`C='git commit -am x'; flock /tmp/l eval "$C"`,`C='git commit -am x'; flock /tmp/l sh -c "$C"`,`C='git commit -am x'; script -qc "$C" /dev/null`,
  `C='git commit -am x'; su -c "$C" u`,`C='git commit -am x'; nice flock /tmp/l -c "$C"`,`C='git commit -am x'; flock /tmp/l -c "$(echo $C)"`,
  // review N2: readings too many to read (a launcher with more starts than are read) are not passed unread
  `C='git commit -am x'; mise exec "$V" ${Array.from({length:17},(_,i)=>`t${i}`).join(' ')} -- flock /tmp/l -c "$C"`]){
  const d=decide(c,inside);
  assert.equal(d?.decision,'deny',c);assert.match(d.reason,/どのworktreeでcommitするかを読めない/,c);
 }
 // data that names git commit, and a program that does not start it, are not judged; outside an ASC worktree neither
 for(const c of ['flock /tmp/l echo git commit','echo flock /tmp/l git commit','grep -r "git commit" lib','gh pr create --body "flock f git commit"','flock /tmp/l npm test # commit',"flock /tmp/l -c 'npm test' # commit","script -qc 'npm test' /dev/null # commit"])assert.equal(decide(c,inside),null,c);
 assert.equal(decide('flock /tmp/l git commit -am x',f.root),null,'outside an ASC worktree');
});

test('the chain: a commit whose recorded tree is not read is refused with the chain to write; the plain forms pass',()=>{
 const WT='/r/repo/.worktrees/20261229_000000-1-x',rr=`node /pkg/bin/asc-v05.mjs review-run ${WT}`,add=`git -C ${WT} add -A`;
 const chain=c=>commitChainDecision(call(c,'/r/repo'),{commitRules:RULES});
 for(const o of ['-F /tmp/m','-m x','-am x','-F /tmp/m -S','--amend --no-edit','-uall -F /tmp/m'])assert.equal(chain(`${rr} --pre-commit && ${add} && git -C ${WT} commit ${o} && ${rr}`),null,o);
 for(const o of ['-p -F /tmp/m','--interactive','-F /tmp/m -- lib','-o lib -m x','--pat -m x','-x -m x']){
  const d=chain(`${rr} --pre-commit && ${add} && git -C ${WT} commit ${o} && ${rr}`);
  assert.equal(d?.decision,'deny',o);assert.match(d.reason,/記録する内容を読めない形/,o);
  assert(d.reason.includes(`review-run ${WT} --pre-commit && git -C ${WT} add -A && git -C ${WT} commit -F`),d.reason);
 }
});
