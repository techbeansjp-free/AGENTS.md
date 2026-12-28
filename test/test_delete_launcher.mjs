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
import {deleteDecision} from '../src/delete-guard.mjs';
import {externalChangeDecision} from '../src/external-change-guard.mjs';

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
 'prlimit','numactl','strace','uvx','chrt 10','taskset 0x1','sg g','yarn exec','mise exec -- uv run','nice mise exec --',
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
 // a value that is not a literal word is not read whole: a deletion in it is refused even in the working areas
 assert.equal(decide("mise exec -c 'rm -rf ./build' -- ls"),'deny');
 assert.equal(decide("mise exec -c 'echo hi'"),'pass');
});

test('criterion 1: each word that a launcher read whole starts is read as shell code too (yarn exec runs its words in a shell)',()=>{
 for(const c of ["yarn exec 'rm -rf ~'",'yarn exec "rm -rf /"',"yarn --cwd /r/repo exec 'rm -rf .git'","mise exec -- 'rm -rf /'","uv run 'rm -rf ~'",
  "setsid 'rm -rf /'",'mise exec -- git commit -m "rm -rf /"',"yarn exec 'cd /tmp && rm -rf ~'"])assert.equal(decide(c),'deny',c);
 for(const c of ["yarn exec 'rm -rf ./build'",'mise exec -- git commit -m "drop rm -rf old"','uv run git commit -m "rm build"'])assert.equal(decide(c),'pass',c);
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

// The launchers whose command runs under another root, on another host or in a directory its words do not give
// (LAUNCHERS: elsewhere): its paths are not the shell's, so a deletion behind one is refused (criterion 2).
const ELSEWHERE=['chroot /x','sudo chroot /','nsenter','nsenter -t 1','ssh h','systemd-run','sudo systemd-run --working-directory=/','pkexec','firejail',
 'pdm run','rye run','hatch run','devbox run','pixi run','pixi exec','direnv exec .','pnpm exec','pnpm dlx','pnpm x','yarn dlx','yarn x','bun exec','bun x'];
test('criterion 2: a deletion behind a launcher that runs it elsewhere or whose directory is not documented (chroot, ssh, pkexec, pnpm exec …) is refused',()=>{
 // pkexec runs in the target user's home: pkexec rm -rf .ssh deletes /root/.ssh
 assert.equal(decide('pkexec rm -rf .ssh'),'deny');
 // ssh joins its words as shell code: a quoted deletion is read too
 assert.equal(decide("ssh h 'rm -rf ./build'"),'deny');assert.equal(decide('pkexec rm -rf ../../etc','/tmp/w/a'),'deny');
 for(const l of ELSEWHERE){
  for(const del of [...ALONE.deny,...ALONE.ask,'rm -rf ./build','rm -rf usr','find dist -name "*.map" -delete'])assert.equal(decide(`${l} ${del}`),'deny',`${l} ${del}`);
  for(const c of ['ls','git status','echo hi'])assert.equal(decide(`${l} ${c}`),'pass',`${l} ${c}`);
 }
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
  'yarn exec rm -rf ./build','mise exec -- find . -name "*.pyc" -delete','uv run rm -f "$X"','mise exec -- node scripts/x.mjs --rm -r'])assert.equal(decide(c),'pass',c);
});

// 本番の変更・取り消せない削除の確認が残ることの試験
test('the confirmation before a change of production and before an irreversible deletion stays (also behind a launcher)',()=>{
 for(const c of ['terraform apply','kubectl delete deployment web','gh release create v1','npm publish','aws s3 rm s3://b/k --recursive',
  'mise exec -- terraform apply','uv run kubectl apply -f k.yaml','setsid gh release delete v1'])assert.equal(external(c),'ask',c);
 for(const c of ['rm -rf /opt/homebrew/var/x','mise exec -- rm -rf /opt/x','uv run rm -rf ~/other/build'])assert.equal(decide(c),'ask',c);
 for(const c of ['rm -rf /','mise exec -- rm -rf /','uv run rm -rf ~','setsid rm -rf /','pnpm exec rm -rf ~'])assert.equal(decide(c),'deny',c);
});
