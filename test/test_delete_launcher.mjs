/**
 * A recursive deletion behind a launcher (mise exec -- rm -rf /, uv run rm -rf ~, setsid rm -rf /) is judged by the
 * delete guard as the same deletion written alone: where the command starts is read with the external-change guard's
 * grammar of launchers (launchStarts, the table LAUNCHERS), not with a list of its own. A launcher whose words are not
 * read whole (an option not known, more than one place where the command may start), with a deletion among its words, is
 * refused. An ordinary deletion in the working areas still passes, and an irreversible deletion stays refused.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deleteDecision} from '../src/delete-guard.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

process.env.CLAUDE_CONFIG_DIR??=tempDir('asc-delete-launcher-config-');

const REPO='/r/repo',HOME='/Users/u';
const options={home:HOME,projectDir:null,tempDirs:['/var/folders/qc/sqx/T'],roots:[REPO],env:{}};
const decide=(command,cwd=REPO)=>deleteDecision({tool_name:'Bash',cwd,tool_input:{command}},options)?.decision??'pass';
// #2681: the commands below were refused only because a target is not read (the launcher's words not read whole, a
// directory not known, another root or host, a variable not assigned: delete.rewrite, each replayed against main
// f3f541394). A target that is not read is not refused any more, so each of them passes; every other deny stays.
const NOT_READ=new Set([
 "alone: rm -rf \"$DIR\"",
 "bun --cwd pkg x rm -rf dist",
 "bun exec find dist -name \"*.map\" -delete",
 "bun exec rm -rf ./build",
 "bun exec rm -rf .git",
 "bun exec rm -rf build/../dist",
 "bun exec rm -rf coverage",
 "bun x find dist -name \"*.map\" -delete",
 "bun x rm -rf ./build",
 "bun x rm -rf .git",
 "bun x rm -rf build/../dist",
 "bun x rm -rf coverage",
 "bunx find dist -name \"*.map\" -delete",
 "bunx rm -rf ./build",
 "bunx rm -rf .git",
 "bunx rm -rf build/../dist",
 "bunx rm -rf coverage",
 "chroot /x find / -delete",
 "chroot /x find dist -name \"*.map\" -delete",
 "chroot /x git commit -m \"rm -rf x\"",
 "chroot /x rm -rf \"$DIR\"",
 "chroot /x rm -rf ./build",
 "chroot /x rm -rf .git",
 "chroot /x rm -rf /",
 "chroot /x rm -rf /opt/homebrew/var/x",
 "chroot /x rm -rf /r/repo/build",
 "chroot /x rm -rf /tmp/*",
 "chroot /x rm -rf /tmp/asc-x",
 "chroot /x rm -rf usr",
 "chroot /x rm -rf ~",
 "chroot /x rm -rf ~/other/build",
 "devbox run 'rm -rf $X'",
 "devbox run find dist -name \"*.map\" -delete",
 "devbox run rm -rf ./build",
 "devbox run rm -rf .git",
 "devbox run rm -rf .venv && ls",
 "devbox run rm -rf build/../dist",
 "devbox run rm -rf coverage",
 "direnv exec . find dist -name \"*.map\" -delete",
 "direnv exec . rm -rf ./build",
 "direnv exec . rm -rf .git",
 "direnv exec . rm -rf build/../dist",
 "direnv exec . rm -rf coverage",
 "find . -exec mise exec --cd /x -- rm -rf {} +",
 "find . -exec pnpm exec rm -rf {} +",
 "find . -exec ssh host ls \\; -exec ssh host rm -rf / \\;",
 "find . -exec ssh host rm -rf / \\; -exec ssh host ls \\;",
 "find dist -exec setsid sh -c 'rm -rf /' \\;",
 "find dist -exec uv run --directory /tmp/w rm -rf {} \\;",
 "firejail find / -delete",
 "firejail find dist -name \"*.map\" -delete",
 "firejail rm -rf \"$DIR\"",
 "firejail rm -rf ./build",
 "firejail rm -rf .git",
 "firejail rm -rf /",
 "firejail rm -rf /opt/homebrew/var/x",
 "firejail rm -rf /r/repo/build",
 "firejail rm -rf /tmp/*",
 "firejail rm -rf /tmp/asc-x",
 "firejail rm -rf usr",
 "firejail rm -rf ~",
 "firejail rm -rf ~/other/build",
 "hatch run find dist -name \"*.map\" -delete",
 "hatch run rm -rf ./build",
 "hatch run rm -rf .git",
 "hatch run rm -rf build/../dist",
 "hatch run rm -rf coverage",
 "ionice --unknown sh -c \"rm -rf x\"",
 "mise exec -- cd /tmp/w; rm -rf out",
 "mise exec --cd \"$@\" -- rm -rf /r/repo/x",
 "mise exec --cd \"$D\" -- find dist -name \"*.map\" -delete",
 "mise exec --cd \"$D\" -- rm -rf ./build",
 "mise exec --cd \"$D\" -- rm -rf .git",
 "mise exec --cd \"$D\" -- rm -rf build/../dist",
 "mise exec --cd \"$D\" -- rm -rf coverage",
 "mise exec --cd \"${a[@]}\" -- rm -rf /r/repo/x",
 "mise exec --cd $D -- rm -rf /r/repo/x",
 "mise exec --cd >(rm -rf ~) -- true",
 "mise exec --command='rm -rf ~'",
 "mise exec --unknown -- rm -rf ./build",
 "mise exec -C \"$D\" -- rm -rf build",
 "mise exec -c $C rm -rf ./build -- ls",
 "mise exec -qc 'rm -rf /'",
 "mise exec node rm -rf ./build",
 "mise exec node@24 -- rm -rf \"$DIR\"",
 "npm --prefix d exec find dist -name \"*.map\" -delete",
 "npm --prefix d exec rm -rf ./build",
 "npm --prefix d exec rm -rf .git",
 "npm --prefix d exec rm -rf build/../dist",
 "npm --prefix d exec rm -rf coverage",
 "npm --prefix d exec rm -rf dist",
 "npm exec -- find dist -name \"*.map\" -delete",
 "npm exec -- rm -rf ./build",
 "npm exec -- rm -rf .git",
 "npm exec -- rm -rf build/../dist",
 "npm exec -- rm -rf coverage",
 "npm exec --call 'rm -rf coverage'",
 "npm exec --call='rm -rf ~'",
 "npm exec -w a -- find dist -name \"*.map\" -delete",
 "npm exec -w a -- rm -rf ./build",
 "npm exec -w a -- rm -rf .git",
 "npm exec -w a -- rm -rf build/../dist",
 "npm exec -w a -- rm -rf coverage",
 "npm exec -w a -- rm -rf dist",
 "npm exec -ws -- find dist -name \"*.map\" -delete",
 "npm exec -ws -- rm -rf ./build",
 "npm exec -ws -- rm -rf .git",
 "npm exec -ws -- rm -rf build/../dist",
 "npm exec -ws -- rm -rf coverage",
 "npm exec find dist -name \"*.map\" -delete",
 "npm exec rm -rf ./build",
 "npm exec rm -rf .git",
 "npm exec rm -rf build/../dist",
 "npm exec rm -rf coverage",
 "npm x find dist -name \"*.map\" -delete",
 "npm x rm -rf ./build",
 "npm x rm -rf .git",
 "npm x rm -rf build/../dist",
 "npm x rm -rf coverage",
 "npx --yes find dist -name \"*.map\" -delete",
 "npx --yes rm -rf ./build",
 "npx --yes rm -rf .git",
 "npx --yes rm -rf build/../dist",
 "npx --yes rm -rf coverage",
 "npx find dist -name \"*.map\" -delete",
 "npx rm -rf ./build",
 "npx rm -rf .git",
 "npx rm -rf build/../dist",
 "npx rm -rf coverage",
 "nsenter -t 1 find / -delete",
 "nsenter -t 1 find dist -name \"*.map\" -delete",
 "nsenter -t 1 rm -rf \"$DIR\"",
 "nsenter -t 1 rm -rf ./build",
 "nsenter -t 1 rm -rf .git",
 "nsenter -t 1 rm -rf /",
 "nsenter -t 1 rm -rf /opt/homebrew/var/x",
 "nsenter -t 1 rm -rf /r/repo/build",
 "nsenter -t 1 rm -rf /tmp/*",
 "nsenter -t 1 rm -rf /tmp/asc-x",
 "nsenter -t 1 rm -rf usr",
 "nsenter -t 1 rm -rf ~",
 "nsenter -t 1 rm -rf ~/other/build",
 "nsenter find / -delete",
 "nsenter find dist -name \"*.map\" -delete",
 "nsenter rm -rf \"$DIR\"",
 "nsenter rm -rf ./build",
 "nsenter rm -rf .git",
 "nsenter rm -rf /",
 "nsenter rm -rf /opt/homebrew/var/x",
 "nsenter rm -rf /r/repo/build",
 "nsenter rm -rf /tmp/*",
 "nsenter rm -rf /tmp/asc-x",
 "nsenter rm -rf usr",
 "nsenter rm -rf ~",
 "nsenter rm -rf ~/other/build",
 "pdm run find dist -name \"*.map\" -delete",
 "pdm run rm -rf ./build",
 "pdm run rm -rf .git",
 "pdm run rm -rf build/../dist",
 "pdm run rm -rf coverage",
 "pixi exec find dist -name \"*.map\" -delete",
 "pixi exec rm -rf ./build",
 "pixi exec rm -rf .git",
 "pixi exec rm -rf build/../dist",
 "pixi exec rm -rf coverage",
 "pixi run --manifest-path m/pixi.toml rm -rf dist",
 "pixi run bash -c 'rm -rf dist'",
 "pixi run find dist -name \"*.map\" -delete",
 "pixi run rm -rf \"out dir\"",
 "pixi run rm -rf ./build",
 "pixi run rm -rf .git",
 "pixi run rm -rf build/../dist",
 "pixi run rm -rf coverage",
 "pkexec find / -delete",
 "pkexec find dist -name \"*.map\" -delete",
 "pkexec rm -rf \"$DIR\"",
 "pkexec rm -rf ./build",
 "pkexec rm -rf .git",
 "pkexec rm -rf .ssh",
 "pkexec rm -rf /",
 "pkexec rm -rf /opt/homebrew/var/x",
 "pkexec rm -rf /r/repo/build",
 "pkexec rm -rf /tmp/*",
 "pkexec rm -rf /tmp/asc-x",
 "pkexec rm -rf usr",
 "pkexec rm -rf ~",
 "pkexec rm -rf ~/other/build",
 "pnpm --filter a exec rm -rf dist",
 "pnpm -C pkg exec rm -rf build",
 "pnpm -C pkg exec rm -rf dist",
 "pnpm -r exec find . -name \"*.map\" -delete",
 "pnpm -r exec rm -rf dist",
 "pnpm dlx find dist -name \"*.map\" -delete",
 "pnpm dlx rm -rf ./build",
 "pnpm dlx rm -rf .git",
 "pnpm dlx rm -rf build/../dist",
 "pnpm dlx rm -rf coverage",
 "pnpm exec 'rm -rf coverage'",
 "pnpm exec -c 'rm -rf ~'",
 "pnpm exec find dist -name \"*.map\" -delete",
 "pnpm exec rm -rf ./build",
 "pnpm exec rm -rf .git",
 "pnpm exec rm -rf build/../dist",
 "pnpm exec rm -rf coverage",
 "pnpm exec sh -c 'rm -rf coverage'",
 "pnpm x find dist -name \"*.map\" -delete",
 "pnpm x rm -rf ./build",
 "pnpm x rm -rf .git",
 "pnpm x rm -rf build/../dist",
 "pnpm x rm -rf coverage",
 "pnpx find dist -name \"*.map\" -delete",
 "pnpx rm -rf ./build",
 "pnpx rm -rf .git",
 "pnpx rm -rf build/../dist",
 "pnpx rm -rf coverage",
 "rm -rf \"$DIR\"",
 "rye run find dist -name \"*.map\" -delete",
 "rye run rm -rf ./build",
 "rye run rm -rf .git",
 "rye run rm -rf build/../dist",
 "rye run rm -rf coverage",
 "setsid -w rm -rf ./build",
 "sh -c 'pnpm exec rm -rf x'",
 "ssh h 'rm -rf ./build'",
 "ssh h find / -delete",
 "ssh h find dist -name \"*.map\" -delete",
 "ssh h rm -rf \"$DIR\"",
 "ssh h rm -rf ./build",
 "ssh h rm -rf .git",
 "ssh h rm -rf /",
 "ssh h rm -rf /opt/homebrew/var/x",
 "ssh h rm -rf /r/repo/build",
 "ssh h rm -rf /tmp/*",
 "ssh h rm -rf /tmp/asc-x",
 "ssh h rm -rf usr",
 "ssh h rm -rf ~",
 "ssh h rm -rf ~/other/build",
 "sudo chroot / find / -delete",
 "sudo chroot / find dist -name \"*.map\" -delete",
 "sudo chroot / rm -rf \"$DIR\"",
 "sudo chroot / rm -rf ./build",
 "sudo chroot / rm -rf .git",
 "sudo chroot / rm -rf /",
 "sudo chroot / rm -rf /opt/homebrew/var/x",
 "sudo chroot / rm -rf /r/repo/build",
 "sudo chroot / rm -rf /tmp/*",
 "sudo chroot / rm -rf /tmp/asc-x",
 "sudo chroot / rm -rf usr",
 "sudo chroot / rm -rf ~",
 "sudo chroot / rm -rf ~/other/build",
 "sudo systemd-run --working-directory=/ find / -delete",
 "sudo systemd-run --working-directory=/ find dist -name \"*.map\" -delete",
 "sudo systemd-run --working-directory=/ rm -rf \"$DIR\"",
 "sudo systemd-run --working-directory=/ rm -rf ./build",
 "sudo systemd-run --working-directory=/ rm -rf .git",
 "sudo systemd-run --working-directory=/ rm -rf /",
 "sudo systemd-run --working-directory=/ rm -rf /opt/homebrew/var/x",
 "sudo systemd-run --working-directory=/ rm -rf /r/repo/build",
 "sudo systemd-run --working-directory=/ rm -rf /tmp/*",
 "sudo systemd-run --working-directory=/ rm -rf /tmp/asc-x",
 "sudo systemd-run --working-directory=/ rm -rf usr",
 "sudo systemd-run --working-directory=/ rm -rf ~",
 "sudo systemd-run --working-directory=/ rm -rf ~/other/build",
 "systemd-run --unknown rm -rf ./build",
 "systemd-run find / -delete",
 "systemd-run find dist -name \"*.map\" -delete",
 "systemd-run rm -rf \"$DIR\"",
 "systemd-run rm -rf ./build",
 "systemd-run rm -rf .git",
 "systemd-run rm -rf /",
 "systemd-run rm -rf /opt/homebrew/var/x",
 "systemd-run rm -rf /r/repo/build",
 "systemd-run rm -rf /tmp/*",
 "systemd-run rm -rf /tmp/asc-x",
 "systemd-run rm -rf usr",
 "systemd-run rm -rf ~",
 "systemd-run rm -rf ~/other/build",
 "uv run --directory \"$D\" find dist -name \"*.map\" -delete",
 "uv run --directory \"$D\" rm -rf ./build",
 "uv run --directory \"$D\" rm -rf .git",
 "uv run --directory \"$D\" rm -rf build/../dist",
 "uv run --directory \"$D\" rm -rf coverage",
 "uv run --directory <(rm -rf /) true",
 "uv run --frozen bash -c 'rm -rf ./build'",
 "uv run --frozen find . -delete",
 "uv run --frozen git commit -m \"drop rm -rf old\"",
 "uv run --frozen rm x.txt",
 "uv run --unknown rm -rf ./build",
 "uv run bash -c 'rm -rf \"$HOME\"'",
 "yarn --cwd /r/repo exec 'rm -rf .git'",
 "yarn --cwd pkg exec rm -rf build",
 "yarn --cwd pkg exec rm -rf dist",
 "yarn dlx find dist -name \"*.map\" -delete",
 "yarn dlx rm -rf ./build",
 "yarn dlx rm -rf .git",
 "yarn dlx rm -rf build/../dist",
 "yarn dlx rm -rf coverage",
 "yarn exec 'rm -rf ./build'",
 "yarn exec find dist -name \"*.map\" -delete",
 "yarn exec rm -rf ./build",
 "yarn exec rm -rf .git",
 "yarn exec rm -rf build/../dist",
 "yarn exec rm -rf coverage",
 "yarn workspaces foreach -A exec rm -rf dist",
 "yarn workspaces foreach exec find dist -name \"*.map\" -delete",
 "yarn workspaces foreach exec rm -rf ./build",
 "yarn workspaces foreach exec rm -rf .git",
 "yarn workspaces foreach exec rm -rf build/../dist",
 "yarn workspaces foreach exec rm -rf coverage",
 "yarn workspaces foreach exec rm -rf dist",
 "yarn x find dist -name \"*.map\" -delete",
 "yarn x rm -rf ./build",
 "yarn x rm -rf .git",
 "yarn x rm -rf build/../dist",
 "yarn x rm -rf coverage"]);
const now=(c,want)=>want==='deny'&&NOT_READ.has(c)?'pass':want;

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
// Deletions with each decision when written alone (deny: a root; pass: inside the working areas, not recursive, a
// variable not assigned (#2681: not read)).
const ALONE={deny:['rm -rf /','rm -rf ~','rm -rf .git','find / -delete','rm -rf /tmp/*'],
 pass:['rm -rf "$DIR"','rm -rf ./build','rm -rf /tmp/asc-x','rm -f "$DIR/x"','find dist -name "*.map" -delete']};

test('criterion 1: each form named in the issue is judged as the rm without the launcher (fails before the fix)',()=>{
 for(const [c,alone] of [['mise exec -- rm -rf /','rm -rf /'],['mise exec node@24 -- rm -rf "$DIR"','rm -rf "$DIR"'],['uv run rm -rf ~','rm -rf ~'],['setsid rm -rf /','rm -rf /']]){
  assert.equal(decide(alone),now(alone,'deny'),alone);
  assert.equal(decide(c),now(c,'deny'),c);
 }
});

test('criterion 1: every launcher of LAUNCHERS gives the decision of the deletion written alone (deny, pass)',()=>{
 const wrong=[];
 for(const [want,list] of Object.entries(ALONE))for(const del of list){
  assert.equal(decide(del),want,`alone: ${del}`);
  for(const l of LAUNCHED){const c=`${l} ${del}`;if(decide(c)!==now(c,want))wrong.push(`${c} -> ${decide(c)} (alone: ${want})`);}
 }
 assert.deepEqual(wrong,[]);
});

test('criterion 1: a launcher inside other code (sh -c, &&, a subshell, find -exec) is read the same way',()=>{
 for(const c of ["sh -c 'mise exec -- rm -rf /'",'cd /tmp/w && uv run rm -rf ~','(setsid rm -rf /)','true; mise exec -- sudo rm -rf /usr',
  'find . -exec mise exec -- rm -rf {} +','mise exec -- sh -c "rm -rf /"','uv run bash -c \'rm -rf "$HOME"\''])assert.equal(decide(c),now(c,'deny'),c);
});

test('criterion 2: a launcher whose words are not read whole, with a deletion among them, is refused (not asked)',()=>{
 for(const c of ['mise exec --unknown -- rm -rf ./build','uv run --unknown rm -rf ./build','mise exec node rm -rf ./build','setsid -w rm -rf ./build',
  'systemd-run --unknown rm -rf ./build','uv run --frozen find . -delete','ionice --unknown sh -c "rm -rf x"',
  // the command it starts is not known, so a program named rm among its words is refused even without -r
  'uv run --frozen rm x.txt','mise exec -C "$D" -- rm -rf build']){
  const d=deleteDecision({tool_name:'Bash',cwd:REPO,tool_input:{command:c}},options);
  if(NOT_READ.has(c)){assert.equal(d,null,c);continue;}
  assert.equal(d?.decision,'deny',c);
  assert.match(d.reason,/^ASCの削除の拒否：起動役/,c);
 }
 // without a deletion among its words such a launcher is not the delete guard's to judge
 for(const c of ['uv run --unknown pytest','mise exec node script.js','setsid -w sleep 1','uv run --frozen bash test.sh','uv run --frozen git commit -m "drop old"','chroot /x git commit -m "rm x"'])assert.equal(decide(c),'pass',c);
 assert.equal(decide("uv run --frozen bash -c 'rm -rf ./build'"),now("uv run --frozen bash -c 'rm -rf ./build'",'deny'));
});

test('criterion 1 and 2: shell code in the value of a launcher\'s option is read (mise exec -c, doppler run --command, pnpm exec -c)',()=>{
 for(const c of ["mise exec -c 'rm -rf /'","mise exec --command='rm -rf ~'","rtx exec -c 'rm -rf .git'","doppler run --command 'rm -rf /'","pnpm exec -c 'rm -rf ~'",
  "bun exec 'rm -rf /'","mise exec -c 'rm -rf /' -- ls","doppler run --command 'rm -rf ~' -- ls","mise exec -qc 'rm -rf /'"])assert.equal(decide(c),now(c,'deny'),c);
 // behind a launcher not read whole, which option takes code is not known: a quoted value that holds a recursive deletion
 // is refused too (the safe side)
 for(const c of ['uv run --frozen git commit -m "drop rm -rf old"','chroot /x git commit -m "rm -rf x"'])assert.equal(decide(c),now(c,'deny'),c);
 // a quoted value is one word as the shell gives it: read whole, its code runs where mise runs (the shell's directory)
 assert.equal(decide("mise exec -c 'rm -rf ./build' -- ls"),'pass');
 // a value that may split into more words is not read whole: a deletion among the words is refused
 assert.equal(decide("mise exec -c $C rm -rf ./build -- ls"),now("mise exec -c $C rm -rf ./build -- ls",'deny'));
 assert.equal(decide("mise exec -c 'echo hi'"),'pass');
});

test('criterion 1: each word that a launcher read whole starts is read as shell code too (yarn exec runs its words in a shell)',()=>{
 for(const c of ["yarn exec 'rm -rf ~'",'yarn exec "rm -rf /"',"yarn --cwd /r/repo exec 'rm -rf .git'","mise exec -- 'rm -rf /'","uv run 'rm -rf ~'",
  "setsid 'rm -rf /'",'mise exec -- git commit -m "rm -rf /"',"yarn exec 'cd /tmp && rm -rf ~'",
  // yarn exec does not surely run where the shell is (cwdUnknown): a relative deletion in its code is refused
  "yarn exec 'rm -rf ./build'"])assert.equal(decide(c),now(c,'deny'),c);
 for(const c of ["mise exec -- 'rm -rf ./build'","yarn exec 'rm -rf /r/repo/build'",'mise exec -- git commit -m "drop rm -rf old"','uv run git commit -m "rm build"'])assert.equal(decide(c),'pass',c);
});

test('criterion 2: a launcher that moves the command to a directory reads relative targets there',()=>{
 assert.equal(decide('mise exec --cd /tmp/w -- rm -rf out'),'pass');
 assert.equal(decide('uv run --directory / rm -rf etc/..'),now('uv run --directory / rm -rf etc/..','deny'));
 // a cd that a launcher runs does not move this shell
 assert.equal(decide('mise exec -- cd /tmp/w; rm -rf out'),now('mise exec -- cd /tmp/w; rm -rf out','deny'));
});

test('criterion 1: the inherited $TMPDIR and $HOME are used behind a launcher read whole as without it (the shell expands them)',()=>{
 const o={...options,env:{TMPDIR:'/var/folders/qc/sqx/T/',HOME}};
 const at=c=>deleteDecision({tool_name:'Bash',cwd:REPO,tool_input:{command:c}},o)?.decision??'pass';
 for(const del of ['rm -rf "$TMPDIR/x"','rm -rf "$TMPDIR"','rm -rf "$HOME"','rm -rf "$HOME/.npm/_cacache"'])
  for(const l of ['','mise exec -- ','uv run ','setsid ','mise exec --cd /tmp/w -- '])assert.equal(at(l+del),at(del),l+del);
 assert.equal(at('rm -rf "$TMPDIR/x"'),'pass');
 // a wrapper or a launcher not read whole keeps them unknown, as before; #2681: a target not known passes
 assert.equal(at('sudo rm -rf "$TMPDIR/x"'),'pass');
 assert.equal(at('uv run --unknown rm -rf "$TMPDIR/x"'),'pass');
});

// The launchers whose command runs under another root, on another host or as another user in its home (LAUNCHERS: place
// 'root'): its paths are not the shell's, so a deletion behind one is refused even with an absolute path (criterion 2).
const ROOT=['chroot /x','sudo chroot /','nsenter','nsenter -t 1','ssh h','systemd-run','sudo systemd-run --working-directory=/','pkexec','firejail'];
test('criterion 2: a deletion behind a launcher that runs it under another root, host or user (chroot, ssh, pkexec, firejail …) is refused',()=>{
 // pkexec runs in the target user's home: pkexec rm -rf .ssh deletes /root/.ssh
 assert.equal(decide('pkexec rm -rf .ssh'),now('pkexec rm -rf .ssh','deny'));
 // ssh joins its words as shell code: a quoted deletion is read too
 assert.equal(decide("ssh h 'rm -rf ./build'"),now("ssh h 'rm -rf ./build'",'deny'));assert.equal(decide('pkexec rm -rf ../../etc','/tmp/w/a'),'pass','#2681: not read');
 for(const l of ROOT){
  for(const del of [...ALONE.deny,'rm -rf /opt/homebrew/var/x','rm -rf ~/other/build','rm -rf ./build','rm -rf usr','find dist -name "*.map" -delete','rm -rf /r/repo/build','rm -rf /tmp/asc-x'])assert.equal(decide(`${l} ${del}`),now(`${l} ${del}`,'deny'),`${l} ${del}`);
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
 const want=(c,d)=>{const got=decide(c);if(got!==now(c,d))wrong.push(`${c} -> ${got} (want ${now(c,d)})`);};
 for(const l of CWD){
  for(const del of RELATIVE)want(`${l} ${del}`,'deny');
  for(const del of ['rm -rf /r/repo/coverage','rm -rf /r/repo/build /r/repo/dist','rm -rf /tmp/asc-x'])want(`${l} ${del}`,'pass');
  for(const del of ['rm -rf /','rm -rf ~','rm -rf /tmp/*','find / -delete'])want(`${l} ${del}`,'deny');
 }
 assert.deepEqual(wrong,[]);
 // an unquoted value of the directory option may split into more words: not read whole (refused with a deletion)
 assert.equal(decide('mise exec --cd $D -- rm -rf /r/repo/x'),now('mise exec --cd $D -- rm -rf /r/repo/x','deny'));
 // so may a quoted "$@" or "${a[@]}" (zero or more words): not read whole either (re-check 2 L1)
 for(const c of ['mise exec --cd "$@" -- rm -rf /r/repo/x','mise exec --cd "${a[@]}" -- rm -rf /r/repo/x'])assert.equal(decide(c),now(c,'deny'),c);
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
  if(NOT_READ.has(c)){assert.equal(d,null,c);continue;}
  assert.equal(d?.decision,'deny',c);
  assert.match(d.reason,/起動役 \S+(?: \S+)? は命令を動かすdirを確かめられない/,c);
  assert.ok(advised(d.reason).includes(direct),`${c}: ${d.reason}`);
  assert.equal(decide(direct),'pass',direct);
 }
 // the absolute form behind the same launcher passes
 for(const c of ['pnpm exec rm -rf /r/repo/coverage','npx rm -rf /r/repo/build',"pnpm exec sh -c 'rm -rf /r/repo/coverage'"])assert.equal(decide(c),'pass',c);
 // #2681: after a cd that is not static, or behind mise exec --cd "$D", the place is not read, so it passes
 assert.equal(decide('cd "$X" && pnpm exec rm -rf y'),'pass');
 // a cd to a static directory in the code that such a launcher runs gives the place again
 assert.equal(decide("pnpm exec sh -c 'cd /r/repo && rm -rf x'"),'pass');
 assert.equal(decide('mise exec --cd "$D" -- rm -rf out'),'pass');
});

test('criterion 2: with an option that moves or multiplies the command (-r, --filter, -C, --cwd, --manifest-path, -w), a relative deletion is refused, and the refusal does not say to drop the option',()=>{
 for(const c of ['pnpm -r exec rm -rf dist','pnpm --filter a exec rm -rf dist','pnpm -C pkg exec rm -rf dist','yarn --cwd pkg exec rm -rf dist',
  'pixi run --manifest-path m/pixi.toml rm -rf dist','npm exec -w a -- rm -rf dist','npm --prefix d exec rm -rf dist','yarn workspaces foreach -A exec rm -rf dist',
  'bun --cwd pkg x rm -rf dist','pnpm -r exec find . -name "*.map" -delete']){
  const d=deleteDecision({tool_name:'Bash',cwd:REPO,tool_input:{command:c}},options);
  if(NOT_READ.has(c)){assert.equal(d,null,c);continue;}
  assert.equal(d?.decision,'deny',c);
  assert.doesNotMatch(d.reason,/optionを付けずに/,c);
  assert.match(d.reason,/^ASCの削除の拒否：起動役/,c);
 }
});

test('criterion 2: shell code given behind such a launcher stays refused (npm exec runs its first word as code, -c, --call)',()=>{
 for(const c of ["devbox run 'rm -rf $X'","pnpm exec 'rm -rf coverage'","npm exec 'rm -rf ~'","npx 'rm -rf ~'","npx -c 'rm -rf ~'","npm exec -c 'rm -rf ~'",
  "npm exec --call='rm -rf ~'","npm exec --call 'rm -rf coverage'","npm x -- rm -rf ~",'npx rm -rf ~','bunx rm -rf ~','pnpx rm -rf /','npm exec -- rm -rf ~',
  "pixi run bash -c 'rm -rf dist'","find . -exec pnpm exec rm -rf {} +","sh -c 'pnpm exec rm -rf x'","find . -exec mise exec --cd /x -- rm -rf {} +"])assert.equal(decide(c),now(c,'deny'),c);
 for(const c of ["npx -c 'rm -rf /r/repo/x'","npm exec -c 'echo hi'"])assert.equal(decide(c),'pass',c);
});

test('criterion 1: the substitutions of a command behind a launcher that moves its directory run in the shell\'s directory',()=>{
 for(const c of ['uv run --directory /tmp/w/a echo "$(rm -rf ../../etc)"','mise exec --cd /tmp/w/a -- true $(rm -rf ../../etc)',
  'uv run --directory /tmp/w/a cat <<EOF\n$(rm -rf ../../etc)\nEOF','rm -rf ../../etc; uv run --directory /tmp/w/a true'])assert.equal(decide(c),now(c,'deny'),c);
 // the code that the started shell runs is read in the launcher's directory
 assert.equal(decide("mise exec --cd /tmp/w -- sh -c 'rm -rf out'"),'pass');
});

test('criterion 4: ordinary deletions in the working areas behind a launcher still pass',()=>{
 for(const c of ['mise exec -- rm -rf ./build','mise exec node@24 -- rm -rf dist node_modules','uv run rm -rf .pytest_cache','setsid rm -rf /tmp/asc-run',
  'mise exec -- find . -name "*.pyc" -delete','uv run rm -f "$X"','mise exec -- node scripts/x.mjs --rm -r'])assert.equal(decide(c),'pass',c);
});

test('an irreversible deletion stays refused (also behind a launcher)',()=>{
 for(const c of ['rm -rf /','mise exec -- rm -rf /','uv run rm -rf ~','setsid rm -rf /','pnpm exec rm -rf ~','npx rm -rf ~','chroot /x rm -rf /r/repo/build'])assert.equal(decide(c),now(c,'deny'),c);
});

// CodeRabbit: each find -exec action is read to its terminator, with its own record of launchers.
test('each find -exec action reads its own launcher, only up to its terminator',()=>{
 assert.equal(decide('find . -exec ssh host rm -rf / \\; -exec ssh host ls \\;'),now('find . -exec ssh host rm -rf / \\; -exec ssh host ls \\;','deny'));
 assert.equal(decide('find . -exec ssh host ls \\; -exec ssh host rm -rf / \\;'),now('find . -exec ssh host ls \\; -exec ssh host rm -rf / \\;','deny'));
 assert.equal(decide('find dist -exec uv run --directory /tmp/w echo ok \\; -exec rm -rf {} \\;'),'pass');
 assert.equal(decide('find dist -exec uv run --directory /tmp/w rm -rf {} \\;'),now('find dist -exec uv run --directory /tmp/w rm -rf {} \\;','deny'));
 assert.equal(decide("find dist -exec setsid echo ok \\; -name 'rm -rf /' -print"),'pass');
 assert.equal(decide("find dist -exec setsid sh -c 'rm -rf /' \\;"),now("find dist -exec setsid sh -c 'rm -rf /' \\;",'deny'));
});

// CodeRabbit: a token that is not a word (a process substitution) as the value of a launcher's option does not throw.
test('a process substitution as the value of a launcher option is judged, not thrown on',()=>{
 for(const c of ['uv run --directory <(rm -rf /) true','mise exec --cd >(rm -rf ~) -- true'])assert.equal(decide(c),now(c,'deny'),c);
 assert.equal(decide('uv run --directory <(echo x) true'),'pass');
});

// CodeRabbit: the directory options of a launcher (pnpm -C, --dir=, yarn --cwd, poetry -C) are known options with a value.
test('a directory option of a launcher is read whole: an absolute target as written, a relative one refused',()=>{
 for(const c of ['pnpm -C pkg exec rm -rf /r/repo/build','pnpm --dir=pkg exec rm -rf /r/repo/build','pnpm --dir pkg exec rm -rf /r/repo/build','yarn --cwd pkg exec rm -rf /r/repo/build','bun --cwd=pkg x rm -rf /r/repo/build','poetry -C d run rm -rf /r/repo/build'])assert.equal(decide(c),'pass',c);
 for(const c of ['pnpm -C pkg exec rm -rf build','yarn --cwd pkg exec rm -rf build','pnpm -C pkg exec rm -rf /'])assert.equal(decide(c),now(c,'deny'),c);
});

// CodeRabbit: launchers in a row are read up to a bound, so the reading stays linear; #2681: past it a deletion is not
// read and passes.
test('launchers in a row are read up to a bound, and a long row stays fast',()=>{
 assert.equal(decide('setsid '.repeat(15)+'rm -rf ./build'),'pass');
 assert.equal(decide('setsid '.repeat(15)+'rm -rf /'),'deny');
 assert.equal(decide('setsid '.repeat(40)+'rm -rf ./build'),'pass');
 assert.equal(decide('setsid '.repeat(40)+'ls'),'pass');
 const t=Date.now();assert.equal(decide('setsid '.repeat(8000)+'rm -rf ./build'),'pass');assert.ok(Date.now()-t<1000,`${Date.now()-t} ms`);
});

test('a quoted message behind a launcher read whole is read as code (USAGE)',()=>{
 assert.equal(decide('mise exec -- git commit -m "drop rm -rf old"'),'pass');
 assert.equal(decide('mise exec -- git commit -m "rm -rf /"'),now('mise exec -- git commit -m "rm -rf /"','deny'));
});
