/**
 * A recursive deletion behind a launcher (mise exec -- rm -rf /, uv run rm -rf ~, setsid rm -rf /) is judged by the
 * delete guard as the same deletion written alone: where the command starts is read with the external-change guard's
 * grammar of launchers (launchStarts, the table LAUNCHERS), not with a list of its own. A launcher whose words are not
 * read whole (an option not known, more than one place where the command may start), with a deletion among its words, is
 * refused. An ordinary deletion in the working areas still passes, and the confirmations before a change of production
 * and an irreversible deletion stay.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {deleteDecision} from '../src/delete-guard.mjs';
import {externalChangeDecision,launcherNamed,launchedCommand} from '../src/external-change-guard.mjs';
import {commitRecordDecision} from '../src/edit-context.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {setup} from './helpers/review-run-fixtures.mjs';
import {recordOrigin} from '../src/review-run.mjs';

process.env.CLAUDE_CONFIG_DIR??=tempDir('asc-delete-launcher-config-');

const REPO='/r/repo',HOME='/Users/u';
const options={home:HOME,projectDir:null,tempDirs:['/var/folders/qc/sqx/T'],roots:[REPO],env:{}};
const decide=(command,cwd=REPO)=>deleteDecision({tool_name:'Bash',cwd,tool_input:{command}},options)?.decision??'pass';
const external=command=>externalChangeDecision({tool_name:'Bash',cwd:REPO,tool_input:{command}},{env:{}})?.decision??'pass';

// One plain form of every launcher in LAUNCHERS (the words before the command it starts) but those that run it elsewhere
// (ELSEWHERE).
const LAUNCHED=[
 'mise exec --','mise exec node@24 --','mise x --','rtx exec --','uv run','uv run --','conda run','mamba run',
 'micromamba run','poetry run','pipenv run','dotenvx run','pipx run','bundle exec','asdf exec','op run --',
 'doppler run --','aws-vault exec p','setsid','stdbuf','caffeinate','unbuffer','unshare','proxychains','proxychains4',
 'torsocks','tsocks','ltrace','valgrind','xvfb-run','dbus-run-session','setpriv','catchsegv','entr','chpst','ionice',
 'prlimit','numactl','strace','uvx','chrt 10','taskset 0x1','sg g','flock /tmp/l','flock -nw 5 /tmp/l','flock --timeout=5 -E 3 /tmp/l','mise exec -- uv run','nice mise exec --',
 'mise exec -- env',
];
// Deletions with each decision when written alone (deny: a root, a variable not assigned; ask: outside the working
// areas; pass: inside them, not recursive).
const ALONE={deny:['rm -rf /','rm -rf ~','rm -rf "$DIR"','rm -rf .git','find / -delete','rm -rf /tmp/*'],
 ask:['rm -rf /opt/homebrew/var/x','rm -rf ~/other/build'],pass:['rm -rf ./build','rm -rf /tmp/asc-x','rm -f "$DIR/x"','find dist -name "*.map" -delete']};

test('criterion 1: each form named in the issue is judged as the rm without the launcher (fails before the fix)',()=>{
 for(const [c,alone] of [['mise exec -- rm -rf /','rm -rf /'],['mise exec node@24 -- rm -rf "$DIR"','rm -rf "$DIR"'],['uv run rm -rf ~','rm -rf ~'],['setsid rm -rf /','rm -rf /']]){
  assert.equal(decide(alone),'deny',alone);
  assert.equal(decide(c),'deny',c);
 }
});

test('criterion 1: every launcher of LAUNCHERS gives the decision of the deletion written alone (deny, ask, pass)',()=>{
 const wrong=[];
 for(const [want,list] of Object.entries(ALONE))for(const del of list){
  assert.equal(decide(del),want,`alone: ${del}`);
  for(const l of LAUNCHED){const c=`${l} ${del}`;if(decide(c)!==want)wrong.push(`${c} -> ${decide(c)} (alone: ${want})`);}
 }
 assert.deepEqual(wrong,[]);
});

test('criterion 1: a launcher inside other code (sh -c, &&, a subshell, find -exec) is read the same way',()=>{
 for(const c of ["sh -c 'mise exec -- rm -rf /'",'cd /tmp/w && uv run rm -rf ~','(setsid rm -rf /)','true; mise exec -- sudo rm -rf /usr',
  'find . -exec mise exec -- rm -rf {} +','mise exec -- sh -c "rm -rf /"','uv run bash -c \'rm -rf "$HOME"\''])assert.equal(decide(c),'deny',c);
});

test('criterion 2: a launcher whose words are not read whole, with a deletion among them, is refused (not asked)',()=>{
 for(const c of ['mise exec --unknown -- rm -rf ./build','uv run --unknown rm -rf ./build','mise exec node rm -rf ./build','setsid -w rm -rf ./build',
  'systemd-run --unknown rm -rf ./build','uv run --frozen find . -delete','ionice --unknown sh -c "rm -rf x"',
  // the command it starts is not known, so a program named rm among its words is refused even without -r
  'uv run --frozen rm x.txt','mise exec -C "$D" -- rm -rf build']){
  const d=deleteDecision({tool_name:'Bash',cwd:REPO,tool_input:{command:c}},options);
  assert.equal(d?.decision,'deny',c);
  assert.match(d.reason,/^ASCの削除の拒否：起動役/,c);
 }
 // without a deletion among its words such a launcher is not the delete guard's to judge
 for(const c of ['uv run --unknown pytest','mise exec node script.js','setsid -w sleep 1','uv run --frozen bash test.sh','uv run --frozen git commit -m "drop old"','chroot /x git commit -m "rm x"'])assert.equal(decide(c),'pass',c);
 assert.equal(decide("uv run --frozen bash -c 'rm -rf ./build'"),'deny');
});

test('criterion 1 and 2: shell code in the value of a launcher\'s option is read (mise exec -c, doppler run --command, pnpm exec -c)',()=>{
 for(const c of ["mise exec -c 'rm -rf /'","mise exec --command='rm -rf ~'","rtx exec -c 'rm -rf .git'","doppler run --command 'rm -rf /'","pnpm exec -c 'rm -rf ~'",
  "bun exec 'rm -rf /'","mise exec -c 'rm -rf /' -- ls","doppler run --command 'rm -rf ~' -- ls","mise exec -qc 'rm -rf /'"])assert.equal(decide(c),'deny',c);
 // behind a launcher not read whole, which option takes code is not known: a quoted value that holds a recursive deletion
 // is refused too (the safe side)
 for(const c of ['uv run --frozen git commit -m "drop rm -rf old"','chroot /x git commit -m "rm -rf x"'])assert.equal(decide(c),'deny',c);
 // a quoted value is one word as the shell gives it: read whole, its code runs where mise runs (the shell's directory)
 assert.equal(decide("mise exec -c 'rm -rf ./build' -- ls"),'pass');
 assert.equal(decide("mise exec --cd /opt/x -c 'rm -rf ./build' -- ls"),'ask');
 // a value that may split into more words is not read whole: a deletion among the words is refused
 assert.equal(decide("mise exec -c $C rm -rf ./build -- ls"),'deny');
 assert.equal(decide("mise exec -c 'echo hi'"),'pass');
});

test('criterion 1: each word that a launcher read whole starts is read as shell code too (yarn exec runs its words in a shell)',()=>{
 for(const c of ["yarn exec 'rm -rf ~'",'yarn exec "rm -rf /"',"yarn --cwd /r/repo exec 'rm -rf .git'","mise exec -- 'rm -rf /'","uv run 'rm -rf ~'",
  "setsid 'rm -rf /'",'mise exec -- git commit -m "rm -rf /"',"yarn exec 'cd /tmp && rm -rf ~'",
  // yarn exec does not surely run where the shell is (cwdUnknown): a relative deletion in its code is refused
  "yarn exec 'rm -rf ./build'"])assert.equal(decide(c),'deny',c);
 for(const c of ["mise exec -- 'rm -rf ./build'","yarn exec 'rm -rf /r/repo/build'",'mise exec -- git commit -m "drop rm -rf old"','uv run git commit -m "rm build"'])assert.equal(decide(c),'pass',c);
 assert.equal(decide("yarn exec 'rm -rf /opt/x'"),'ask');
});

test('criterion 2: a launcher that moves the command to a directory reads relative targets there',()=>{
 assert.equal(decide('mise exec --cd /tmp/w -- rm -rf out'),'pass');
 assert.equal(decide('uv run --directory /opt/x rm -rf out'),'ask');
 assert.equal(decide('uv run --directory / rm -rf etc/..'),'deny');
 // a cd that a launcher runs does not move this shell
 assert.equal(decide('mise exec -- cd /tmp/w; rm -rf out'),'deny');
});

test('criterion 1: the inherited $TMPDIR and $HOME are used behind a launcher read whole as without it (the shell expands them)',()=>{
 const o={...options,env:{TMPDIR:'/var/folders/qc/sqx/T/',HOME}};
 const at=c=>deleteDecision({tool_name:'Bash',cwd:REPO,tool_input:{command:c}},o)?.decision??'pass';
 for(const del of ['rm -rf "$TMPDIR/x"','rm -rf "$TMPDIR"','rm -rf "$HOME"','rm -rf "$HOME/.npm/_cacache"'])
  for(const l of ['','mise exec -- ','uv run ','setsid ','mise exec --cd /tmp/w -- '])assert.equal(at(l+del),at(del),l+del);
 assert.equal(at('rm -rf "$TMPDIR/x"'),'pass');
 // a wrapper or a launcher not read whole keeps them unknown, as before
 assert.equal(at('sudo rm -rf "$TMPDIR/x"'),'deny');
 assert.equal(at('uv run --unknown rm -rf "$TMPDIR/x"'),'deny');
});

// The launchers whose command runs under another root, on another host or as another user in its home (LAUNCHERS: place
// 'root'): its paths are not the shell's, so a deletion behind one is refused even with an absolute path (criterion 2).
const ROOT=['chroot /x','sudo chroot /','nsenter','nsenter -t 1','ssh h','systemd-run','sudo systemd-run --working-directory=/','pkexec','firejail'];
test('criterion 2: a deletion behind a launcher that runs it under another root, host or user (chroot, ssh, pkexec, firejail …) is refused',()=>{
 // pkexec runs in the target user's home: pkexec rm -rf .ssh deletes /root/.ssh
 assert.equal(decide('pkexec rm -rf .ssh'),'deny');
 // ssh joins its words as shell code: a quoted deletion is read too
 assert.equal(decide("ssh h 'rm -rf ./build'"),'deny');assert.equal(decide('pkexec rm -rf ../../etc','/tmp/w/a'),'deny');
 for(const l of ROOT){
  for(const del of [...ALONE.deny,...ALONE.ask,'rm -rf ./build','rm -rf usr','find dist -name "*.map" -delete','rm -rf /r/repo/build','rm -rf /tmp/asc-x'])assert.equal(decide(`${l} ${del}`),'deny',`${l} ${del}`);
  for(const c of ['ls','git status','echo hi'])assert.equal(decide(`${l} ${c}`),'pass',`${l} ${c}`);
 }
});

// The launchers that run the command on this host and root, in a directory that is not surely the shell's (LAUNCHERS:
// place 'cwd': their documentation does not say, or says the project or workspace root; npm exec, npx and the like are
// among them). Their command is read as written alone; only a target whose place depends on the directory (a relative
// path of a recursive deletion) is refused. The same holds for a launcher whose directory option has a value that is not
// known (mise exec --cd "$D").
const CWD=['pnpm exec','pnpm dlx','pnpm x','yarn exec','yarn dlx','yarn x','yarn workspaces foreach exec','bun exec','bun x','pixi run','pixi exec',
 'hatch run','pdm run','rye run','devbox run','direnv exec .','npm exec','npm exec --','npm x','npm exec -ws --','npm --prefix d exec','npm exec -w a --',
 'npx','npx --yes','bunx','pnpx','mise exec --cd "$D" --','uv run --directory "$D"'];
const RELATIVE=['rm -rf coverage','rm -rf ./build','rm -rf build/../dist','find dist -name "*.map" -delete','rm -rf .git'];
test('criterion 2: behind a launcher whose directory is not known (pnpm exec, npx, mise exec --cd "$D" …), absolute targets are judged as written and only a relative recursive deletion is refused',()=>{
 const wrong=[];
 const want=(c,d)=>{const got=decide(c);if(got!==d)wrong.push(`${c} -> ${got} (want ${d})`);};
 for(const l of CWD){
  for(const del of RELATIVE)want(`${l} ${del}`,'deny');
  for(const del of ['rm -rf /r/repo/coverage','rm -rf /r/repo/build /r/repo/dist','rm -rf /tmp/asc-x'])want(`${l} ${del}`,'pass');
  for(const del of ALONE.ask)want(`${l} ${del}`,'ask');
  for(const del of ['rm -rf /','rm -rf ~','rm -rf "$DIR"','rm -rf /tmp/*','find / -delete'])want(`${l} ${del}`,'deny');
 }
 assert.deepEqual(wrong,[]);
 // an unquoted value of the directory option may split into more words: not read whole (refused with a deletion)
 assert.equal(decide('mise exec --cd $D -- rm -rf /r/repo/x'),'deny');
 // so may a quoted "$@" or "${a[@]}" (zero or more words): not read whole either (re-check 2 L1)
 for(const c of ['mise exec --cd "$@" -- rm -rf /r/repo/x','mise exec --cd "${a[@]}" -- rm -rf /r/repo/x'])assert.equal(decide(c),'deny',c);
});

test('criterion 4: a command that is not a deletion, or a deletion that is not recursive, behind such a launcher is judged as without it',()=>{
 const wrong=[];
 for(const l of CWD)for(const c of ['find . -name x','find . -print','grep -r rm src','pytest -k "rm -rf"','vitest run -t find','xargs echo','rm a.txt','rm -f x.log',
  'ls','git status','node scripts/x.mjs --rm -r','git commit -m "drop rm -rf old"']){
  const d=decide(c),got=decide(`${l} ${c}`);
  if(got!==d)wrong.push(`${l} ${c} -> ${got} (alone: ${d})`);
 }
 assert.deepEqual(wrong,[]);
 assert.equal(decide('pnpm exec find . -name x'),'pass');
});

// Takes the direct form that a refusal names (`…`) out of its reason.
const advised=r=>[...r.matchAll(/`([^`]+)`/g)].map(m=>m[1]);
test('criterion 2: the refusal behind such a launcher names the direct form and the absolute form, and each of them passes at once (round trip)',()=>{
 for(const [c,direct] of [['pnpm exec rm -rf coverage','rm -rf coverage'],['npx rm -rf ./build','rm -rf ./build'],['pixi run rm -rf "out dir"','rm -rf "out dir"'],
  ['yarn workspaces foreach exec rm -rf dist','rm -rf dist'],["pnpm exec sh -c 'rm -rf coverage'","sh -c 'rm -rf coverage'"],['devbox run rm -rf .venv && ls','rm -rf .venv']]){
  const d=deleteDecision({tool_name:'Bash',cwd:REPO,tool_input:{command:c}},options);
  assert.equal(d?.decision,'deny',c);
  assert.match(d.reason,/起動役 \S+(?: \S+)? は命令を動かすdirを確かめられない/,c);
  assert.ok(advised(d.reason).includes(direct),`${c}: ${d.reason}`);
  assert.equal(decide(direct),'pass',direct);
 }
 // the absolute form behind the same launcher passes
 for(const c of ['pnpm exec rm -rf /r/repo/coverage','npx rm -rf /r/repo/build',"pnpm exec sh -c 'rm -rf /r/repo/coverage'"])assert.equal(decide(c),'pass',c);
 // after a cd that is not static the form without the launcher is refused too, so it is not named
 const c=deleteDecision({tool_name:'Bash',cwd:REPO,tool_input:{command:'cd "$X" && pnpm exec rm -rf y'}},options);
 assert.equal(c?.decision,'deny');assert.ok(!advised(c.reason).includes('rm -rf y'),c.reason);
 // a cd to a static directory in the code that such a launcher runs gives the place again
 assert.equal(decide("pnpm exec sh -c 'cd /r/repo && rm -rf x'"),'pass');
 // mise exec --cd "$D": the direct form would run elsewhere, so only the absolute form is named
 const m=deleteDecision({tool_name:'Bash',cwd:REPO,tool_input:{command:'mise exec --cd "$D" -- rm -rf out'}},options);
 assert.equal(m?.decision,'deny');assert.match(m.reason,/起動役 mise exec のdirの指定が静的に決まらない/);assert.deepEqual(advised(m.reason).filter(x=>/^rm /.test(x)),[]);
});

test('criterion 2: with an option that moves or multiplies the command (-r, --filter, -C, --cwd, --manifest-path, -w), a relative deletion is refused, and the refusal does not say to drop the option',()=>{
 for(const c of ['pnpm -r exec rm -rf dist','pnpm --filter a exec rm -rf dist','pnpm -C pkg exec rm -rf dist','yarn --cwd pkg exec rm -rf dist',
  'pixi run --manifest-path m/pixi.toml rm -rf dist','npm exec -w a -- rm -rf dist','npm --prefix d exec rm -rf dist','yarn workspaces foreach -A exec rm -rf dist',
  'bun --cwd pkg x rm -rf dist','pnpm -r exec find . -name "*.map" -delete']){
  const d=deleteDecision({tool_name:'Bash',cwd:REPO,tool_input:{command:c}},options);
  assert.equal(d?.decision,'deny',c);
  assert.doesNotMatch(d.reason,/optionを付けずに/,c);
  assert.match(d.reason,/^ASCの削除の拒否：起動役/,c);
 }
});

test('criterion 2: shell code given behind such a launcher stays refused (npm exec runs its first word as code, -c, --call)',()=>{
 for(const c of ["devbox run 'rm -rf $X'","pnpm exec 'rm -rf coverage'","npm exec 'rm -rf ~'","npx 'rm -rf ~'","npx -c 'rm -rf ~'","npm exec -c 'rm -rf ~'",
  "npm exec --call='rm -rf ~'","npm exec --call 'rm -rf coverage'","npm x -- rm -rf ~",'npx rm -rf ~','bunx rm -rf ~','pnpx rm -rf /','npm exec -- rm -rf ~',
  "pixi run bash -c 'rm -rf dist'","find . -exec pnpm exec rm -rf {} +","sh -c 'pnpm exec rm -rf x'","find . -exec mise exec --cd /x -- rm -rf {} +"])assert.equal(decide(c),'deny',c);
 for(const c of ["npx -c 'rm -rf /r/repo/x'","npm exec -c 'echo hi'"])assert.equal(decide(c),'pass',c);
});

test('the external-change guard reads npm exec, npx, bunx and pnpx as before (they are cwd launchers for the delete guard only)',()=>{
 for(const c of ['npm exec -- terraform apply','npm --prefix d exec terraform apply','npx --yes terraform apply','bunx terraform apply','npm "$c"','npm exec $X'])assert.equal(external(c),'ask',c);
 for(const c of ['npm run "$c"','npm install https://github.com/a/b','npm exec "$c"','npx "$c"','npx $X','npm test'])assert.equal(external(c),'pass',c);
});

test('criterion 1: the substitutions of a command behind a launcher that moves its directory run in the shell\'s directory',()=>{
 for(const c of ['uv run --directory /tmp/w/a echo "$(rm -rf ../../etc)"','mise exec --cd /tmp/w/a -- true $(rm -rf ../../etc)',
  'uv run --directory /tmp/w/a cat <<EOF\n$(rm -rf ../../etc)\nEOF','rm -rf ../../etc; uv run --directory /tmp/w/a true'])assert.equal(decide(c),'deny',c);
 // the code that the started shell runs is read in the launcher's directory
 assert.equal(decide("mise exec --cd /tmp/w -- sh -c 'rm -rf out'"),'pass');
 assert.equal(decide("mise exec --cd /opt/x -- sh -c 'rm -rf out'"),'ask');
});

test('criterion 4: ordinary deletions in the working areas behind a launcher still pass',()=>{
 for(const c of ['mise exec -- rm -rf ./build','mise exec node@24 -- rm -rf dist node_modules','uv run rm -rf .pytest_cache','setsid rm -rf /tmp/asc-run',
  'mise exec -- find . -name "*.pyc" -delete','uv run rm -f "$X"','mise exec -- node scripts/x.mjs --rm -r'])assert.equal(decide(c),'pass',c);
});

// 本番の変更・取り消せない削除の確認が残ることの試験
test('the confirmation before a change of production and before an irreversible deletion stays (also behind a launcher)',()=>{
 for(const c of ['terraform apply','kubectl delete deployment web','gh release create v1','npm publish','aws s3 rm s3://b/k --recursive',
  'mise exec -- terraform apply','uv run kubectl apply -f k.yaml','setsid gh release delete v1'])assert.equal(external(c),'ask',c);
 for(const c of ['rm -rf /opt/homebrew/var/x','mise exec -- rm -rf /opt/x','uv run rm -rf ~/other/build','pnpm exec rm -rf /opt/x','npx rm -rf /opt/x'])assert.equal(decide(c),'ask',c);
 for(const c of ['rm -rf /','mise exec -- rm -rf /','uv run rm -rf ~','setsid rm -rf /','pnpm exec rm -rf ~','npx rm -rf ~','chroot /x rm -rf /r/repo/build'])assert.equal(decide(c),'deny',c);
});

// The package runners (npm, npx, bunx, pnpx) are in LAUNCHERS for the delete guard only (runner:true). The commit guard,
// whose launchers are out of this change's scope, still reads them as on main: not as launchers of the table (launcher(n)
// without runners), only with its own grammar of the package runners.
test('the package runners added to LAUNCHERS for the delete guard do not change the commit guard',async t=>{
 for(const n of ['npm','npx','bunx','pnpx'])assert.equal(launcherNamed(n),false,n);
 for(const c of ['npm exec -- git commit','npx git commit','bunx git commit','pnpx git commit'])assert.equal(launchedCommand(c.split(' ')),null,c);
 for(const n of ['mise','uv','setsid','pnpm','chroot'])assert.equal(launcherNamed(n),true,n);
 const f=setup(t,{testCommand:true});
 recordOrigin(f.repo,{base:'main',issue:7,sessionId:null});
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a;\n');
 assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 const inside=path.join(f.repo,'lib'),call=command=>({session_id:'s',cwd:inside,tool_name:'Bash',tool_input:{command}});
 // what main's commit guard decides for them, with its own grammar of the package runners (runnerCode): npm exec -- git
 // commit is read as the git commit (passes after a pass), npx, bunx and pnpx as a commit whose place is not read
 const d=c=>commitRecordDecision(call(c));
 assert.equal(d('npm exec -- git commit -am x'),null);
 for(const c of ['npx git commit -am x','bunx git commit -am x','pnpx git commit -am x']){assert.equal(d(c)?.decision,'deny',c);assert.match(d(c).reason,/どのworktreeでcommitするかを読めない/,c);}
});

// CodeRabbit: each find -exec action is read to its terminator, with its own record of launchers.
test('each find -exec action reads its own launcher, only up to its terminator',()=>{
 assert.equal(decide('find . -exec ssh host rm -rf / \\; -exec ssh host ls \\;'),'deny');
 assert.equal(decide('find . -exec ssh host ls \\; -exec ssh host rm -rf / \\;'),'deny');
 assert.equal(decide('find dist -exec uv run --directory /tmp/w echo ok \\; -exec rm -rf {} \\;'),'pass');
 assert.equal(decide('find dist -exec uv run --directory /tmp/w rm -rf {} \\;'),'deny');
 assert.equal(decide("find dist -exec setsid echo ok \\; -name 'rm -rf /' -print"),'pass');
 assert.equal(decide("find dist -exec setsid sh -c 'rm -rf /' \\;"),'deny');
});

// CodeRabbit: a token that is not a word (a process substitution) as the value of a launcher's option does not throw.
test('a process substitution as the value of a launcher option is judged, not thrown on',()=>{
 for(const c of ['uv run --directory <(rm -rf /) true','mise exec --cd >(rm -rf ~) -- true'])assert.equal(decide(c),'deny',c);
 assert.equal(decide('uv run --directory <(echo x) true'),'pass');
});

// CodeRabbit: the directory options of a launcher (pnpm -C, --dir=, yarn --cwd, poetry -C) are known options with a value.
test('a directory option of a launcher is read whole: an absolute target as written, a relative one refused',()=>{
 for(const c of ['pnpm -C pkg exec rm -rf /r/repo/build','pnpm --dir=pkg exec rm -rf /r/repo/build','pnpm --dir pkg exec rm -rf /r/repo/build','yarn --cwd pkg exec rm -rf /r/repo/build','bun --cwd=pkg x rm -rf /r/repo/build','poetry -C d run rm -rf /r/repo/build'])assert.equal(decide(c),'pass',c);
 for(const c of ['pnpm -C pkg exec rm -rf build','yarn --cwd pkg exec rm -rf build','pnpm -C pkg exec rm -rf /'])assert.equal(decide(c),'deny',c);
});

// CodeRabbit: launchers in a row are read up to a bound, so the reading stays linear; past it a deletion is refused.
test('launchers in a row are read up to a bound, and a long row stays fast',()=>{
 assert.equal(decide('setsid '.repeat(15)+'rm -rf ./build'),'pass');
 assert.equal(decide('setsid '.repeat(15)+'rm -rf /'),'deny');
 assert.equal(decide('setsid '.repeat(40)+'rm -rf ./build'),'deny');
 assert.equal(decide('setsid '.repeat(40)+'ls'),'pass');
 const t=Date.now();assert.equal(decide('setsid '.repeat(8000)+'rm -rf ./build'),'deny');assert.ok(Date.now()-t<1000,`${Date.now()-t} ms`);
});

test('a quoted message behind a launcher read whole is read as code (USAGE)',()=>{
 assert.equal(decide('mise exec -- git commit -m "drop rm -rf old"'),'pass');
 assert.equal(decide('mise exec -- git commit -m "rm -rf /"'),'deny');
});
