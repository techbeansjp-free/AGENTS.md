/**
 * A git commit behind a launcher (mise exec -- git commit, uv run git commit) is judged by the commit guards as the same
 * commit written alone: the launcher's words are read with the external-change guard's grammar of launchers
 * (launchedCommand), not with a list of its own. A launcher that is not read whole, a git that names another place, and a
 * launch from a variable, eval or another shell are refused as before.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {tempDir} from './helpers/temp-dir.mjs';
import {setup} from './helpers/review-run-fixtures.mjs';
import {commitChainDecision,commitRecordDecision,toolDecision} from '../src/edit-context.mjs';
import {launchedCommand} from '../src/external-change-guard.mjs';
import {recordOrigin} from '../src/review-run.mjs';

process.env.CLAUDE_CONFIG_DIR??=tempDir('asc-commit-launcher-config-');
const RULES={env:{CLAUDE_CONFIG_DIR:process.env.CLAUDE_CONFIG_DIR},platform:'linux',managed:path.join(process.env.CLAUDE_CONFIG_DIR,'no-managed.json')};
const call=(command,cwd)=>({session_id:'s',cwd,tool_name:'Bash',tool_input:{command}});
const LAUNCHED=['mise exec --','mise exec node@24 --','mise x --','mise x node@24 --','setsid','stdbuf','setsid --','mise exec -- setsid'];
// In the chain, only the launchers that wait for the commit's end and exit status: util-linux setsid without -w forks and
// returns 0 at once when it is a process group's leader (a shell with job control on), so the review after it would run
// before the commit ends, and after a commit that failed. setsid -w is read in the chain only.
const CHAIN_LAUNCHED=[...LAUNCHED.filter(l=>!/setsid(?: --)?$/.test(l)),'setsid -w','setsid --wait','setsid -w --','mise exec -- setsid -w'];
function ascRepo(t){
 const f=setup(t,{testCommand:true});
 recordOrigin(f.repo,{base:'main',issue:7,sessionId:null});
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a;\n');
 return f;
}
// The decision's kind and the reason's kind (the first words of the reason after the guard's name), not its text.
const kind=d=>d?`${d.decision}:${/^ASC[^：]*：(?:このcommitは止めた。)?([^。（]*)/.exec(d.reason)?.[1]}`:null;

test('launchedCommand reads the command a launcher starts with the grammar of LAUNCHERS',()=>{
 const at=s=>launchedCommand(s.split(' '));
 assert.equal(at('mise exec -- git commit -am x'),3);
 assert.equal(at('setsid git commit -am x'),1);assert.equal(at('stdbuf git commit'),1);
 assert.equal(at('mise exec node@24 -- git commit'),4);
 // the wait option is read in the chain only (waits)
 assert.equal(at('setsid -w git commit'),null);assert.equal(at('setsid --wait -- git commit'),null);
 // waits: only a launcher that waits for the command's end and exit status (setsid with -w; stdbuf and mise exec do)
 const waits=s=>launchedCommand(s.split(' '),{waits:true});
 assert.equal(waits('setsid git commit'),null);assert.equal(waits('setsid -- git commit'),null);
 assert.equal(waits('setsid -w git commit'),2);assert.equal(waits('setsid --wait git commit'),2);assert.equal(waits('stdbuf git commit'),1);assert.equal(waits('mise exec -- git commit'),3);
 for(const s of ['git commit','uv run git commit','uv run -- git commit','mise exec node@24 git commit','mise exec --unknown -- git commit','uv run --unknown git commit','mise exec -C d -- git commit','mise -C d exec -- git commit','uv run --directory d git commit','pnpm -C d exec git commit','pnpm dlx git commit','uvx git commit','uv tool run git commit','uv run --python 3.12 git commit','uv run --env-file ./e git commit','op run --env-file ./e -- git commit','doppler run -- git commit','ssh h git commit','chroot d git commit','systemd-run git commit','setsid -f git commit','setsid -w -f git commit','setsid -wf git commit','setsid -c git commit','setsid --ctty git commit','stdbuf -oL git commit','pixi run git commit','pdm run git commit','pipenv run git commit','poetry run git commit'])assert.equal(at(s),null,s);
});

test('a separate git commit behind a launcher is judged as git commit: passes after a pass, the same refusal after a failure',async t=>{
 const f=ascRepo(t),inside=path.join(f.repo,'lib');
 const commits=[`git -C ${f.repo} commit -am x`,'git commit -am x'];
 f.failTests(true);assert.equal((await f.run(['--pre-commit'])).exitCode,2);
 for(const c of commits){
  const plain=commitRecordDecision(call(c,inside));
  assert.equal(plain?.decision,'deny',c);assert.match(plain.reason,/失敗した/);
  for(const l of LAUNCHED)assert.equal(kind(commitRecordDecision(call(`${l} ${c}`,inside))),kind(plain),`${l} ${c}`);
 }
 f.failTests(false);assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 for(const c of commits){
  assert.equal(commitRecordDecision(call(c,inside)),null,c);
  for(const l of LAUNCHED){assert.equal(commitRecordDecision(call(`${l} ${c}`,inside)),null,`${l} ${c}`);assert.equal(toolDecision(call(`${l} ${c}`,inside))?.decision==='deny',false,`${l} ${c}`);}
 }
});

test('a launcher not read whole, a git that names another place, and a variable, eval or shell launch are refused',async t=>{
 const f=ascRepo(t),inside=path.join(f.repo,'lib');
 assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 const refused=[
  // the grammar is not read whole: an option not known, a -- that is not read statically, a word with an expansion
  'uv run --unknown git commit -am x','uv run --unknown -- git commit -am x','mise exec --unknown -- git commit -am x','mise exec "$T" -- git commit -am x','uv run $O git commit -am x','mise exec node@24 git commit -am x',
  // an option of the launcher (it may load an environment from a file: GIT_DIR, GIT_INDEX_FILE), a package runner
  'uv run --env-file ./e git commit -am x','uv run --env-file=./e git commit -am x','op run --env-file ./e -- git commit -am x','dotenvx run -- git commit -am x','uv run --python 3.12 git commit -am x',
  'uv tool run git commit -am x','uvx git commit -am x','pixi exec git commit -am x',
  // a launcher that looks the name up as a task or script of the project first, or runs its words as shell code
  'uv run git commit -am x','uv run -- git commit -am x','mise exec -- uv run git commit -am x','pixi run git commit -am x','poetry run git commit -am x','bundle exec git commit -am x','setsid -f git commit -am x','setsid -w git commit -am x','setsid --wait git commit -am x','stdbuf -oL git commit -am x','rtx exec -- git commit -am x','pdm run git commit -am x','pipenv run git commit -am x','hatch run git commit -am x','devbox run git commit -am x','rye run git commit -am x','bun exec git commit -am x','entr git commit -am x','pnpm dlx git commit -am x','bun x git commit -am x',
  // an environment variable that does what a refused option does, or loads another config
  'UV_ENV_FILE=./e uv run git commit -am x','UV_WORKING_DIRECTORY=/elsewhere uv run git commit -am x','MISE_ENV=x mise exec -- git commit -am x',
  // the launcher moves the command
  'mise exec -C /elsewhere -- git commit -am x','uv run --directory /elsewhere git commit -am x','poetry -C /elsewhere run git commit -am x',
  // a launcher named by a path, one that runs elsewhere
  '/opt/bin/uv run git commit -am x','systemd-run git commit -am x','chroot / git commit -am x',
  // a variable, eval or another shell
  '$L exec -- git commit -am x','mise exec -- $G commit -am x','uv run --directory /x $G commit -am x','mise exec -- custom-wrapper git commit -am x',"mise exec -- sh -c 'git commit -am x'",'mise exec -- eval "git commit -am x"',"uv run bash -c 'git commit -am x'",
 ];
 for(const c of refused){const d=commitRecordDecision(call(c,inside));assert.equal(d?.decision,'deny',c);assert.match(d.reason,/どのworktreeでcommitするかを読めない/,c);}
 // git after the launcher with -C elsewhere, --git-dir or GIT_DIR is judged as for git alone (not the tested worktree)
 for(const g of ['git --git-dir=/x/.git commit -am x','GIT_DIR=/x/.git git commit -am x']){
  const plain=commitRecordDecision(call(g,inside));assert.equal(plain?.decision,'deny',g);
  // (a launcher starts a program, so an assignment after it is given to env)
  for(const l of ['mise exec --'])assert.equal(kind(commitRecordDecision(call(`${l} ${g.startsWith('GIT_')?'env ':''}${g}`,inside))),kind(plain),`${l} ${g}`);
  assert.equal(commitRecordDecision(call(`mise exec -- git -C /elsewhere/x commit -am x`,f.root))?.decision??null,commitRecordDecision(call('git -C /elsewhere/x commit -am x',f.root))?.decision??null);
 }
 assert.equal(commitRecordDecision(call('mise exec -E GIT_DIR=/x/.git -- git commit -am x',inside))?.decision,'deny');
});

test('the chain: setsid without -w is refused with the forms that wait; setsid -w and no setsid pass',()=>{
 const WT='/r/repo/.worktrees/20261228_000000-1-x',rr=`node /pkg/bin/asc-v05.mjs review-run ${WT}`;
 const decide=c=>commitChainDecision(call(c,'/r/repo'),{commitRules:RULES});
 // nested: a plain setsid behind a setsid -w (setsid -w setsid, setsid -w stdbuf setsid) is read at its own level and refused
 for(const l of ['setsid','setsid --','mise exec -- setsid','stdbuf setsid','setsid -- setsid -w','setsid -w setsid','setsid -w stdbuf setsid','setsid -w -- setsid','setsid --wait stdbuf setsid'])for(const c of [
  `${rr} --pre-commit && git -C ${WT} add -A && ${l} git -C ${WT} commit -F /tmp/m && ${rr}`,
  `${rr} --pre-commit && ${l} git -C ${WT} commit -am x && ${rr}`,
 ]){
  const d=decide(c);assert.equal(d?.decision,'deny',c);
  assert.match(d.reason,/setsid -w/,c);assert.match(d.reason,/待たない/,c);
 }
 // a launcher with options before the nested setsid (stdbuf -oL) is not read: refused as before
 assert.equal(decide(`${rr} --pre-commit && git -C ${WT} add -A && setsid -w stdbuf -oL setsid git -C ${WT} commit -F /tmp/m && ${rr}`)?.decision,'deny');
 // after a command that is not the check or git (set, a pipe's reader) no launcher is read at all: refused as before
 assert.equal(decide(`set -o pipefail; ${rr} --pre-commit | tail -3 && git -C ${WT} add -A && setsid git -C ${WT} commit -F /tmp/m && ${rr}`)?.decision,'deny');
 // the stage behind setsid is the same: its end is not waited for, so the commit may record the index before it
 assert.equal(decide(`${rr} --pre-commit && setsid git -C ${WT} add -A && git -C ${WT} commit -F /tmp/m && ${rr}`)?.decision,'deny');
 for(const l of ['','setsid -w','setsid --wait','setsid -w --','mise exec -- setsid -w','setsid -w stdbuf','setsid -w -w','setsid -w --wait'])
  assert.equal(decide(`${rr} --pre-commit && git -C ${WT} add -A && ${l?`${l} `:''}git -C ${WT} commit -F /tmp/m && ${rr}`),null,l);
});

test('the chain: a launcher before git commit is read only where nothing but the check and git came before it',()=>{
 const WT='/r/repo/.worktrees/20261228_000000-1-x',rr=`node /pkg/bin/asc-v05.mjs review-run ${WT}`;
 const decide=c=>commitChainDecision(call(c,'/r/repo'),{commitRules:RULES});
 for(const l of CHAIN_LAUNCHED){
  assert.equal(decide(`${rr} --pre-commit && git -C ${WT} add -A && ${l} git -C ${WT} commit -F /tmp/m && ${rr}`),null,l);
  assert.equal(decide(`${rr} --pre-commit && ${l} git -C ${WT} commit -am x && ${rr}`),null,l);
  assert.equal(kind(decide(`${rr} --pre-commit && git add -A && ${l} git commit -F /tmp/m`)),kind(decide(`${rr} --pre-commit && git add -A && git commit -F /tmp/m`)),l);
 }
 for(const c of [
  // a stage behind a launcher may fail to start while the commit after it runs: only the commit is read
  `mise exec -- git -C ${WT} add -A && mise exec -- git -C ${WT} commit -F /tmp/m`,
  `uv run git -C ${WT} commit -F /tmp/m`,`uv run --unknown git -C ${WT} commit -F /tmp/m`,`mise exec -C /x -- git -C ${WT} commit -F /tmp/m`,`mise exec -- git -C /elsewhere commit -F /tmp/m`,
  `mise exec -- git -C ${WT} --git-dir=/x/.git commit -F /tmp/m`,`mise exec -- sh -c 'git -C ${WT} commit -F /tmp/m'`,`$L exec -- git -C ${WT} commit -F /tmp/m`,
  `mise exec -E GIT_DIR=/x -- git -C ${WT} commit -F /tmp/m`,`MISE_ENV=x mise exec -- git -C ${WT} commit -F /tmp/m`,`mise exec -- custom-wrapper git -C ${WT} commit -F /tmp/m`,
 ])assert.equal(decide(`${rr} --pre-commit && ${c}`)?.decision,'deny',c);
 // any command other than the check and git before the launcher (cd, true, :, set, an edit, export, source…)
 const edit=`cat > ${WT}/a.mjs <<'E'\nx\nE\n`;
 for(const pre of ['export MISE_ENV=x; ','MISE_ENV=x; export MISE_ENV; ','source /tmp/e; ','set -a; . /tmp/e; ','eval "$E"; ','builtin export MISE_ENV=x; ','command export MISE_ENV=x; ','A=1 export MISE_ENV=x; ','command . /tmp/e; ','./setup.sh; ','set -Ca; : ${MISE_ENV:=x}; ','set -o pipefail; ','true; ',': ; ',`cd ${WT}; `,edit])
  assert.equal(decide(`${pre}${rr} --pre-commit && git -C ${WT} add -A && mise exec -- git -C ${WT} commit -F /tmp/m`)?.decision,'deny',pre);
 assert.equal(decide(`${edit}${rr} --pre-commit && git -C ${WT} add -A && git -C ${WT} commit -F /tmp/m && ${rr}`),null,'the chain without a launcher still passes after an edit');
 // a message fed by a pipe: a command before the launcher too, so it is refused; without the launcher it passes
 assert.equal(decide(`${rr} --pre-commit && git -C ${WT} add -A && cat /tmp/m | git -C ${WT} commit -F -`),null);
 const piped=decide(`${rr} --pre-commit && git -C ${WT} add -A && cat /tmp/m | mise exec -- git -C ${WT} commit -F -`);
 assert.equal(piped?.decision,'deny');assert.doesNotMatch(piped.reason,/commitの間に別の命令/,'refused for the launcher, not as a command between');
});

test('a change to production and an irreversible delete behind a launcher still ask or are refused, also after a commit that passes',async t=>{
 const f=ascRepo(t),inside=path.join(f.repo,'lib');
 assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 const commit='mise exec -- git commit -am x';
 assert.equal(toolDecision(call(commit,inside)),null,'the commit alone passes');
 for(const c of ['mise exec -- terraform apply','mise x -- kubectl apply -f prod.yaml','mise exec node@24 -- npm publish','mise exec -- gh release create v1']){
  for(const command of [c,`${commit} && ${c}`]){const d=toolDecision(call(command,inside));assert.equal(d?.decision,'ask',command);}
 }
 // an irreversible delete in the same call as a commit behind a launcher is refused as without the commit
 for(const c of ['rm -rf "$DIR"','rm -rf ~','rm -rf /']){
  for(const command of [c,`${commit} && ${c}`,`${commit}; ${c}`])assert.equal(toolDecision(call(command,inside))?.decision,'deny',command);
 }
});

test('a separate Bash: a stage behind a launcher is not read as git add -A, so the commit after it is judged on what was staged before',async t=>{
 const f=ascRepo(t),inside=path.join(f.repo,'lib');
 assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 for(const sep of ['; ',' && '])assert.equal(commitRecordDecision(call(`mise exec -- git -C ${f.repo} add -A${sep}git -C ${f.repo} commit -m x`,inside))?.decision,'deny',sep);
 assert.equal(commitRecordDecision(call(`git -C ${f.repo} add -A && mise exec -- git -C ${f.repo} commit -m x`,inside)),null);
});

test('--no-all after -a commits the index: a staged change that differs from the tested tree is refused, behind a launcher too',async t=>{
 const f=ascRepo(t),inside=path.join(f.repo,'lib');
 // B is staged, then the tree is changed to A and A passes the check
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>a+b+0;\n');
 spawnSync('git',['-C',f.repo,'add','-A']);
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a;\n');
 assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 // the commit records the index B: refused; a unique prefix names its option (--mess -a: -a is the message)
 for(const l of ['','mise exec -- '])for(const c of ['git commit -a --no-all -m x','git commit --all --no-all -m x','git commit -a --no-a -m x','git commit --mess -a','git commit --auth "a <a@b>" --mess x','git commit --fix HEAD -m x'])assert.equal(commitRecordDecision(call(`${l}${c}`,inside))?.decision,'deny',`${l}${c}`);
 // the commit records the tested tree A: passes; an ambiguous or unknown long option is not read
 for(const l of ['','mise exec -- ']){
  for(const c of ['git commit --no-all -a -m x','git commit -a --mess --no-all','git commit -a --message=--no-all','git commit -a --no-verify -m x'])assert.equal(commitRecordDecision(call(`${l}${c}`,inside)),null,`${l}${c}`);
  for(const c of ['git commit -a --al -m x','git commit -a --unknown-option -m x'])assert.equal(commitRecordDecision(call(`${l}${c}`,inside))?.decision,'deny',`${l}${c}`);
 }
});

test('a Host rule that denies or asks for git commit gives a separate launcher commit the same outcome (Claude Code matches the start)',async t=>{
 const f=ascRepo(t),inside=path.join(f.repo,'lib');
 assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 const config=tempDir('asc-commit-launcher-rule-'),rules={env:{CLAUDE_CONFIG_DIR:config},platform:'linux',managed:path.join(config,'no-managed.json')};
 const settings=p=>fs.writeFileSync(path.join(config,'settings.json'),JSON.stringify({permissions:p}));
 const decide=c=>commitRecordDecision(call(c,inside),{commitRules:rules});
 for(const [p,want] of [[{deny:['Bash(git commit:*)']},'deny'],[{ask:['Bash(git commit*)']},'ask'],[{deny:['Bash(git commit -am*)']},'deny']]){
  settings(p);
  for(const l of LAUNCHED){
   const d=decide(`${l} git commit -am x`);
   assert.equal(d?.decision,want,`${JSON.stringify(p)} ${l}`);assert.match(d.reason,/Hostの設定/);
   // the Host does not match a plain git -C <wt> commit with these rules, so the launcher's one is not stopped either
   assert.equal(decide(`${l} git -C ${f.repo} commit -am x`),null,`${JSON.stringify(p)} ${l} -C`);
  }
 }
 settings({deny:['Bash(git -C *)']});
 for(const l of LAUNCHED)assert.equal(decide(`${l} git -C ${f.repo} commit -am x`)?.decision,'deny',l);
 // a rule that stops neither, and no rule: the launcher commit passes as the plain one does
 settings({deny:['Bash(git push:*)'],ask:['Bash(npm publish*)']});
 for(const l of LAUNCHED)assert.equal(decide(`${l} git commit -am x`),null,l);
 // only the commit's own text is matched, as the Host matches a plain commit: no git add, no other commit form
 settings({deny:['Bash(git add*)','Bash(git commit -m*)']});
 for(const l of LAUNCHED)for(const c of ['git commit -am x','git commit -a -F f'])assert.equal(decide(`${l} ${c}`),null,`${l} ${c}`);
 assert.equal(decide('mise exec -- git commit -m x -a')?.decision,'deny');
 // a second launcher commit of the same worktree and form is matched too
 settings({deny:['Bash(git commit -a -F*)']});
 assert.equal(decide('mise exec -- git commit -am x; mise exec -- git commit -a -F f')?.decision,'deny');
 fs.rmSync(path.join(config,'settings.json'));
 for(const l of LAUNCHED)assert.equal(decide(`${l} git commit -am x`),null,l);
 // the plain commit is left to the Host's own matching (no extra read); a launcher commit after it is still judged
 settings({deny:['Bash(git commit:*)']});
 assert.equal(decide('git commit -am x'),null);
 assert.equal(decide('git commit -am x; mise exec -- git commit -am y')?.decision,'deny');
 // an ask does not hide a later refusal of the record
 settings({ask:['Bash(git commit:*)']});
 assert.equal(decide(`mise exec -- git commit -am x; git -C ${f.repo} commit -am y >out`)?.decision,'deny');
});

// #2699: why the chain reads setsid with -w only, on a Linux host with util-linux setsid (skipped elsewhere): with job
// control on (set -m), the && after a plain setsid runs before the program ends and gets 0 for a program that failed;
// with -w it waits and gets the program's status.
const utilSetsid=process.platform==='linux'&&/util-linux/.test(spawnSync('setsid',['--version'],{encoding:'utf8'}).stdout??'');
test('util-linux setsid without -w does not wait under job control; setsid -w does',{skip:!utilSetsid&&'util-linux setsid on Linux only'},()=>{
 const run=s=>spawnSync('bash',['-c',`set -m; ${s} sh -c 'sleep 1; echo CHILD; exit 3' && echo NEXT; echo END; sleep 2`],{encoding:'utf8'}).stdout.trim().split('\n');
 assert.deepEqual(run('setsid'),['NEXT','END','CHILD']);
 assert.deepEqual(run('setsid -w'),['CHILD','END']);
});

// #2714 (review 004 M1): flock waits for the commit and returns its exit status, so it is read in the chain; with -E
// (--conflict-exit-code) it may end with 0 without running the commit when the lock is busy, so the chain refuses it
test('the chain: flock is read as the commit written alone; flock with -E or --conflict-exit-code is refused',()=>{
 const WT='/r/repo/.worktrees/20261228_000000-1-x',rr=`node /pkg/bin/asc-v05.mjs review-run ${WT}`;
 const decide=c=>commitChainDecision(call(c,'/r/repo'),{commitRules:RULES});
 const chain=l=>[`${rr} --pre-commit && git -C ${WT} add -A && ${l}git -C ${WT} commit -F /tmp/m && ${rr}`,`${rr} --pre-commit && ${l}git -C ${WT} commit -am x && ${rr}`];
 for(const l of ['flock /tmp/l ','flock -w 5 /tmp/l ','flock -n /tmp/l ','flock -x -n /tmp/l ','setsid -w flock /tmp/l ','flock /tmp/l -- '])
  for(const c of chain(l))assert.equal(decide(c),decide(c.replace(l,'')),c);
 for(const l of ['flock -n -E 0 /tmp/l ','flock -nE0 /tmp/l ','flock -E0 -n /tmp/l ','flock --conflict-exit-code=0 -w 1 /tmp/l ',
  'flock --conflict-exit-code 0 -n /tmp/l ','flock -n -E 256 /tmp/l ','flock -n -E 3 /tmp/l '])
  for(const c of chain(l))assert.equal(decide(c)?.decision,'deny',c);
 // a separate commit reads -E as before (the lock's exit status is not read by anything after it)
 assert.equal(launchedCommand(['flock','-E','3','/tmp/l','git','commit']),4);
 assert.equal(launchedCommand(['flock','-n','-E','0','/tmp/l','git','commit'],{waits:true}),null);
 assert.equal(launchedCommand(['flock','-w','5','/tmp/l','git','commit'],{waits:true}),4);
});
