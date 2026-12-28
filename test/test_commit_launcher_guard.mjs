/**
 * A git commit behind a launcher (mise exec -- git commit, uv run git commit) is judged by the commit guards as the same
 * commit written alone: the launcher's words are read with the external-change guard's grammar of launchers
 * (launchedCommand), not with a list of its own. A launcher that is not read whole, a git that names another place, and a
 * launch from a variable, eval or another shell are refused as before.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tempDir} from './helpers/temp-dir.mjs';
import {setup} from './helpers/review-run-fixtures.mjs';
import {commitChainDecision,commitRecordDecision,toolDecision} from '../src/edit-context.mjs';
import {launchedCommand} from '../src/external-change-guard.mjs';
import {recordOrigin} from '../src/review-run.mjs';

process.env.CLAUDE_CONFIG_DIR??=tempDir('asc-commit-launcher-config-');
const RULES={env:{CLAUDE_CONFIG_DIR:process.env.CLAUDE_CONFIG_DIR},platform:'linux',managed:path.join(process.env.CLAUDE_CONFIG_DIR,'no-managed.json')};
const call=(command,cwd)=>({session_id:'s',cwd,tool_name:'Bash',tool_input:{command}});
const LAUNCHED=['mise exec --','mise exec node@24 --','mise x --','mise x node@24 --','uv run','uv run --','mise exec -- uv run'];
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
 assert.equal(at('mise exec node@24 -- git commit'),4);
 assert.equal(at('uv run git commit'),2);
 for(const s of ['git commit','mise exec node@24 git commit','mise exec --unknown -- git commit','uv run --unknown git commit','mise exec -C d -- git commit','mise -C d exec -- git commit','uv run --directory d git commit','pnpm -C d exec git commit','pnpm dlx git commit','uvx git commit','uv tool run git commit','uv run --python 3.12 git commit','uv run --env-file ./e git commit','op run --env-file ./e -- git commit','doppler run -- git commit','ssh h git commit','chroot d git commit','systemd-run git commit','setsid -f git commit','pixi run git commit','pdm run git commit','pipenv run git commit','poetry run git commit'])assert.equal(at(s),null,s);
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
  'pixi run git commit -am x','poetry run git commit -am x','bundle exec git commit -am x','setsid git commit -am x','rtx exec -- git commit -am x','pdm run git commit -am x','pipenv run git commit -am x','hatch run git commit -am x','devbox run git commit -am x','rye run git commit -am x','bun exec git commit -am x','entr git commit -am x','pnpm dlx git commit -am x','bun x git commit -am x',
  // an environment variable that does what a refused option does, or loads another config
  'UV_ENV_FILE=./e uv run git commit -am x','UV_WORKING_DIRECTORY=/elsewhere uv run git commit -am x','MISE_ENV=x mise exec -- git commit -am x',
  // the launcher moves the command
  'mise exec -C /elsewhere -- git commit -am x','uv run --directory /elsewhere git commit -am x','poetry -C /elsewhere run git commit -am x',
  // a launcher named by a path, one that runs elsewhere
  '/opt/bin/uv run git commit -am x','systemd-run git commit -am x','chroot / git commit -am x',
  // a variable, eval or another shell
  '$L exec -- git commit -am x','mise exec -- $G commit -am x',"mise exec -- sh -c 'git commit -am x'",'mise exec -- eval "git commit -am x"',"uv run bash -c 'git commit -am x'",
 ];
 for(const c of refused){const d=commitRecordDecision(call(c,inside));assert.equal(d?.decision,'deny',c);assert.match(d.reason,/どのworktreeでcommitするかを読めない/,c);}
 // git after the launcher with -C elsewhere, --git-dir or GIT_DIR is judged as for git alone (not the tested worktree)
 for(const g of ['git --git-dir=/x/.git commit -am x','GIT_DIR=/x/.git git commit -am x']){
  const plain=commitRecordDecision(call(g,inside));assert.equal(plain?.decision,'deny',g);
  // (a launcher starts a program, so an assignment after it is given to env)
  for(const l of ['uv run','mise exec --'])assert.equal(kind(commitRecordDecision(call(`${l} ${g.startsWith('GIT_')?'env ':''}${g}`,inside))),kind(plain),`${l} ${g}`);
  assert.equal(commitRecordDecision(call(`mise exec -- git -C /elsewhere/x commit -am x`,f.root))?.decision??null,commitRecordDecision(call('git -C /elsewhere/x commit -am x',f.root))?.decision??null);
 }
 assert.equal(commitRecordDecision(call('mise exec -E GIT_DIR=/x/.git -- git commit -am x',inside))?.decision,'deny');
});

test('the chain: review-run --pre-commit && a launcher with git -C <wt> add/commit is read as the chain',()=>{
 const WT='/r/repo/.worktrees/20261228_000000-1-x',rr=`node /pkg/bin/asc-v05.mjs review-run ${WT}`;
 const decide=c=>commitChainDecision(call(c,'/r/repo'),{commitRules:RULES});
 for(const l of LAUNCHED)assert.equal(decide(`${rr} --pre-commit && ${l} git -C ${WT} add -A && ${l} git -C ${WT} commit -F /tmp/m && ${rr}`),null,l);
 for(const l of LAUNCHED)assert.equal(kind(decide(`${rr} --pre-commit && ${l} git add -A && ${l} git commit -F /tmp/m`)),kind(decide(`${rr} --pre-commit && git add -A && git commit -F /tmp/m`)),l);
 for(const c of [
  `uv run --unknown git -C ${WT} commit -F /tmp/m`,`mise exec -C /x -- git -C ${WT} commit -F /tmp/m`,`mise exec -- git -C /elsewhere commit -F /tmp/m`,
  `mise exec -- git -C ${WT} --git-dir=/x/.git commit -F /tmp/m`,`mise exec -- sh -c 'git -C ${WT} commit -F /tmp/m'`,`$L exec -- git -C ${WT} commit -F /tmp/m`,
  `mise exec -E GIT_DIR=/x -- git -C ${WT} commit -F /tmp/m`,`UV_ENV_FILE=/tmp/e uv run git -C ${WT} commit -F /tmp/m`,
 ])assert.equal(decide(`${rr} --pre-commit && ${c}`)?.decision,'deny',c);
 // a variable exported before the chain is inherited by the launcher
 for(const pre of ['export UV_ENV_FILE=/tmp/e; ','MISE_ENV=x; export MISE_ENV; ','declare -x UV_WORKING_DIRECTORY=/x; ','source /tmp/e; ','set -a; . /tmp/e; ','eval "$E"; ','builtin export UV_ENV_FILE=/tmp/e; ','command export MISE_ENV=x; ','A=1 export UV_ENV_FILE=/tmp/e; ','builtin source /tmp/e; ','command . /tmp/e; ','./setup.sh; '])for(const l of ['uv run','mise exec --'])assert.equal(decide(`${pre}${rr} --pre-commit && ${l} git -C ${WT} add -A && ${l} git -C ${WT} commit -F /tmp/m`)?.decision,'deny',`${pre}${l}`);
 // fail-closed: after any other command (an edit too) the launcher is not read; the chain without one still passes
 const edit=`cat > ${WT}/a.mjs <<'E'\nx\nE\n`;
 assert.equal(decide(`${edit}${rr} --pre-commit && mise exec -- git -C ${WT} add -A && mise exec -- git -C ${WT} commit -F /tmp/m`)?.decision,'deny');
 assert.equal(decide(`${edit}${rr} --pre-commit && git -C ${WT} add -A && git -C ${WT} commit -F /tmp/m && ${rr}`),null);
 assert.equal(decide(`set -o pipefail; ${rr} --pre-commit && mise exec -- git -C ${WT} add -A && mise exec -- git -C ${WT} commit -F /tmp/m && ${rr}`),null,'set without -a keeps the environment');
});

test('a change to production and an irreversible delete behind a launcher still ask or are refused, also after a commit that passes',async t=>{
 const f=ascRepo(t),inside=path.join(f.repo,'lib');
 assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 const commit='mise exec -- git commit -am x';
 assert.equal(toolDecision(call(commit,inside)),null,'the commit alone passes');
 for(const c of ['mise exec -- terraform apply','uv run kubectl apply -f prod.yaml','mise exec node@24 -- npm publish','uv run gh release create v1']){
  for(const command of [c,`${commit} && ${c}`]){const d=toolDecision(call(command,inside));assert.equal(d?.decision,'ask',command);}
 }
 // an irreversible delete in the same call as a commit behind a launcher is refused as without the commit
 for(const c of ['rm -rf "$DIR"','rm -rf ~','rm -rf /']){
  for(const command of [c,`${commit} && ${c}`,`${commit}; ${c}`])assert.equal(toolDecision(call(command,inside))?.decision,'deny',command);
 }
});
