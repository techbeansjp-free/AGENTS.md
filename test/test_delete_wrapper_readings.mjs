/**
 * The delete guard reads the words before a deletion with the readings the external-change guard and the commit guard
 * use, not with tables of its own: the options of a wrapper (sudo, doas, env, nice, timeout, time, exec, command,
 * nohup …) by their getopt tables (WRAPPER_OPTIONS, commandReadings: long options, values in the next word or after =,
 * the options that move the place, env -C and sudo -D, applied to resolving the target), the launchers by LAUNCHERS
 * (flock file command, mise exec -- …), and the programs that run a string as shell code (flock -c, watch, su -c,
 * runuser -c, script -c, trap) by runnerCode. A deletion behind any of them is judged as the same deletion written
 * without it. Words that may hold a recursive deletion but cannot be read whole (an option not known: more than one
 * place where the command may start) are refused. Ordinary commands behind them stay as they were, and the
 * confirmations before a change of production and an irreversible deletion stay.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deleteDecision} from '../src/delete-guard.mjs';
import {externalChangeDecision} from '../src/external-change-guard.mjs';

const REPO='/r/repo',HOME='/Users/u';
const options={home:HOME,projectDir:null,tempDirs:['/var/folders/qc/sqx/T'],roots:[REPO],env:{}};
const decide=(command,cwd=REPO)=>deleteDecision({tool_name:'Bash',cwd,tool_input:{command}},options)?.decision??'pass';
const external=command=>externalChangeDecision({tool_name:'Bash',cwd:REPO,tool_input:{command}},{env:{}})?.decision??'pass';

// Deletions with each decision when written alone (deny: a root, a variable not assigned; ask: outside the working
// areas; pass: inside them, or not recursive).
const ALONE={deny:['rm -rf /','rm -rf ~','rm -rf "$DIR"','rm -rf .git','find / -delete'],
 ask:['rm -rf /opt/homebrew/var/x','rm -rf ~/other/build','rm -rf /etc/ssl'],pass:['rm -rf ./build','rm -rf /tmp/asc-x','rm -f "$DIR/x"']};
// Wrappers whose options are read by getopt (WRAPPER_OPTIONS of src/external-change-guard.mjs): long options with the
// value in the next word or after =, short ones glued or apart, and the program named by its path.
const WRAPPED=['sudo --user root','sudo --user=root','sudo -u root','sudo -uroot','sudo -n -u root','sudo --non-interactive --user root',
 'sudo --group wheel','sudo -g wheel','sudo --prompt x','doas -u root','nice -n 5','nice --adjustment 5','nice --adjustment=5',
 'timeout --signal KILL 5','timeout --signal=KILL 5','timeout -s KILL 5','timeout --kill-after 1 5','timeout -k1 5','timeout --preserve-status 5',
 '/usr/bin/time -o /tmp/t','/usr/bin/time --output /tmp/t','/usr/bin/time --output=/tmp/t','/usr/bin/time -f %e','/usr/bin/time --format %e',
 'time -p','env -u X','env --unset X','env --unset=X','env -i','env X=1','exec -a x','command','nohup','sudo --user root env -u X',
 'nice -n 5 timeout --signal KILL 5','/usr/bin/sudo --user root','/usr/bin/env -u X'];
// The launcher of a file lock (LAUNCHERS) and the programs that run a string (runnerCode), for the deletion as their
// code or the command they start.
const RUNS=[c=>`flock /tmp/l ${c}`,c=>`flock -w 5 /tmp/l ${c}`,c=>`flock /tmp/l -c '${c}'`,c=>`flock -c '${c}' /tmp/l`,c=>`flock 9 -c '${c}'`,
 c=>`watch '${c}'`,c=>`watch -n 5 '${c}'`,c=>`watch -- ${c}`,c=>`script -q -c '${c}' /dev/null`];

test('the reported forms are judged as the deletion written without the launcher (all listed at once)',()=>{
 const wrong=[['flock /tmp/l rm -rf ~','rm -rf ~'],["flock /tmp/l -c 'rm -rf ~'",'rm -rf ~'],["watch 'rm -rf ~'",'rm -rf ~'],["su -c 'rm -rf ~'",'rm -rf ~'],
  ['sudo --user root rm -rf /','rm -rf /'],['timeout --signal KILL 5 rm -rf ~','rm -rf ~'],['/usr/bin/time -o /tmp/t rm -rf ~','rm -rf ~'],
  ['env -C /etc rm -rf ssl','rm -rf /etc/ssl']].filter(([c,alone])=>decide(c)!==decide(alone)).map(([c,alone])=>`${c}: ${decide(c)} (alone ${decide(alone)})`);
 assert.deepEqual(wrong,[]);
});

test('a deletion behind a wrapper is judged as the deletion written without it, with each option read by getopt',()=>{
 for(const [want,list] of Object.entries(ALONE))for(const c of list){
  assert.equal(decide(c),want,`alone: ${c}`);
  for(const w of WRAPPED)assert.equal(decide(`${w} ${c}`),want,`${w} ${c}`);
 }
});

test('the place that a wrapper option moves the command to (env -C, sudo -D) resolves the target',()=>{
 for(const w of ['env -C /etc','env --chdir /etc','env --chdir=/etc','env -C/etc','sudo -D /etc','sudo --chdir /etc','sudo --chdir=/etc','sudo -u root -D /etc'])
  assert.equal(decide(`${w} rm -rf ssl`),decide('rm -rf /etc/ssl'),w);
 assert.equal(decide('rm -rf /etc/ssl'),'ask');
 assert.equal(decide('env -C / rm -rf etc'),decide('rm -rf /etc'));
 assert.equal(decide('env -C / rm -rf .'),'deny');
 // a place inside the working areas: as there
 assert.equal(decide(`env -C ${REPO} rm -rf build`),decide(`rm -rf ${REPO}/build`));
 assert.equal(decide(`env -C ${REPO} rm -rf build`),'pass');
 // a place not read: a relative target is judged in the shell's directory, as before (no new confirmation); one that
 // names the place itself, above it or every entry of it is refused (it may be a root, the home or the working area)
 for(const w of ['env -C "$D"','sudo -D "$D"','sudo -i','sudo --login','sudo -R /c']){
  assert.equal(decide(`${w} rm -rf build`),decide('rm -rf build'),w);
  for(const t of ['.','..','../x','*','./'])assert.equal(decide(`${w} rm -rf ${t}`),'deny',`${w} ${t}`);
  assert.equal(decide(`${w} rm -rf ~`),'deny',w);
 }
 assert.equal(decide('env -C "$D" rm -rf /tmp/asc-x'),'pass');
 // the next command is read in the shell's directory again
 assert.equal(decide('env -C /etc true && rm -rf build'),'pass');
});

test('a deletion that a launcher starts or a program runs as a string is judged as the deletion written alone',()=>{
 for(const [want,list] of Object.entries(ALONE))for(const c of list){
  if(c.includes("'"))continue;
  for(const r of RUNS)assert.equal(decide(r(c)),want,r(c));
 }
 // su and runuser run the code as another user (su - and -l in that user's home): the place is not read, so a relative
 // target is judged in the shell's directory and one that names the place itself is refused
 for(const r of ['su -c','su root -c','su - root -c','su -l root -c','su --command','runuser -l root -c']){
  assert.equal(decide(`${r} 'rm -rf ~'`),'deny',r);
  assert.equal(decide(`${r} 'rm -rf /'`),'deny',r);
  assert.equal(decide(`${r} 'rm -rf /etc/ssl'`),'ask',r);
  assert.equal(decide(`${r} 'rm -rf build'`),'pass',r);
  assert.equal(decide(`${r} 'rm -rf .'`),'deny',r);
 }
 assert.equal(decide("su --command='rm -rf /'"),'deny');
 // su and runuser without -c: runuser -u runs the command after its user, the words after su's -- go to the user's
 // shell; judged as that code run as that user (review 002 N2)
 for(const c of ['runuser -u root -- rm -rf /','runuser -u root rm -rf ~','runuser --user=root -- rm -rf /',"su - root -- -c 'rm -rf /'",
  "su root -- -c 'rm -rf ~'","runuser -l root -- -c 'rm -rf /'","runuser -u root -- sh -c 'rm -rf /'","runuser -u root -- bash -c 'rm -rf ~'",
  "runuser -u root -- env sh -c 'rm -rf /'","runuser -u root sh -c 'rm -rf /'",'runuser -u root -- rm -rf $HOME','runuser -u root rm -rf /*',
  "watch -x sh -c 'rm -rf /'","watch --exec bash -c 'rm -rf ~'","watch -n 2 -x rm -rf ~"])assert.equal(decide(c),'deny',c);
 // a variable target is judged as written alone (review 004 M1)
 assert.equal(decide('runuser -u root -- rm -rf "$DIR"'),decide('rm -rf "$DIR"'));
 assert.equal(decide('runuser -u root -- rm -rf "$(pwd)"'),decide('rm -rf "$(pwd)"'));
 for(const c of ['runuser -u root -- ls','watch -x make test','watch -n 5 -x ls -la','runuser -u root -- rm -rf build',"runuser -u root -- sh -c 'make test'","runuser -u root -- echo 'rm -rf /'","su - root -- -c 'make test'",'su root','su -'])assert.equal(decide(c),'pass',c);
 // trap runs its code later: it is judged where it is written and as written at the end of the command (the worse of
 // the two), with the values that trap's word expanded when it ran
 const RANK={pass:0,ask:1,deny:2},worse=(...cs)=>cs.map(c=>decide(c)).sort((x,y)=>RANK[y]-RANK[x])[0];
 for(const [c,now,end] of [["trap 'rm -rf ~' EXIT",'rm -rf ~','rm -rf ~'],["trap 'rm -rf /etc/ssl' EXIT",'rm -rf /etc/ssl','rm -rf /etc/ssl'],
  ["trap 'rm -rf /tmp/asc-x' EXIT",'rm -rf /tmp/asc-x','rm -rf /tmp/asc-x'],["trap 'rm -rf build' EXIT",'rm -rf build','rm -rf build'],
  ["trap 'rm -rf build' EXIT; cd ~/other",'rm -rf build','cd ~/other; rm -rf build'],["trap 'rm -rf build' EXIT; pushd /etc",'rm -rf build','pushd /etc; rm -rf build'],
  ["trap 'rm -rf build' EXIT; cd \"$X\"",'rm -rf build','cd "$X"; rm -rf build'],
  ["D=/tmp/asc-x; trap 'rm -rf \"$D\"' EXIT; D=~",'D=/tmp/asc-x; rm -rf "$D"','D=~; rm -rf "$D"'],
  ["D=/tmp/asc-x; trap 'rm -rf \"$D\"' EXIT; read D",'D=/tmp/asc-x; rm -rf "$D"','read D; rm -rf "$D"'],
  ["D=/tmp/asc-x; trap 'rm -rf \"$D\"' EXIT; make test",'D=/tmp/asc-x; rm -rf "$D"','D=/tmp/asc-x; make test; rm -rf "$D"'],
  ['T=$(mktemp -d); trap "rm -rf $T" EXIT; T=~','T=$(mktemp -d); rm -rf "$T"','T=$(mktemp -d); rm -rf "$T"'],
  ["T=$(mktemp -d); trap 'rm -rf \"$T\"' EXIT",'T=$(mktemp -d); rm -rf "$T"','T=$(mktemp -d); rm -rf "$T"'],
  ["T=$(mktemp -d); trap 'rm -rf \"$T\"' EXIT; T=/",'T=$(mktemp -d); rm -rf "$T"','T=/; rm -rf "$T"']])
  assert.equal(decide(c),worse(now,end),c);
 for(const [c,want] of [["trap 'rm -rf build' EXIT; cd ~/other",'ask'],["D=/tmp/asc-x; trap 'rm -rf \"$D\"' EXIT; D=~",'deny'],
  ["trap -- 'rm -rf ~' INT TERM",'deny'],['T=$(mktemp -d); trap "rm -rf $T" EXIT','pass'],["trap 'echo done' EXIT; rm -rf ./build",'pass']])assert.equal(decide(c),want,c);
 // a trap set in a subshell runs when the subshell ends, in its directory (review 002 N1)
 for(const [c,want] of [["( trap 'rm -rf build' EXIT; cd ~/other )",decide('cd ~/other; rm -rf build')],["( trap 'rm -rf .' EXIT; cd / ); make",'deny'],
  ["( trap 'rm -rf build' EXIT; make ); cd ~/other",'pass'],["( cd /tmp/asc-x; trap 'rm -rf build' EXIT )",'pass']])assert.equal(decide(c),want,c);
 assert.equal(decide("( trap 'rm -rf build' EXIT; cd ~/other )"),'ask');
});

test('the same readings hold in nested code, in find -exec and after another wrapper',()=>{
 for(const c of ['sh -c "sudo --user root rm -rf /"','bash -c "timeout --signal KILL 5 rm -rf ~"','eval "env -C /etc rm -rf ssl"',
  'sh -c "watch \'rm -rf ~\'"','nice -n 5 flock /tmp/l -c "rm -rf ~"','sudo --user root su -c "rm -rf /"','echo $(sudo --user root rm -rf /)'])
  assert.notEqual(decide(c),'pass',c);
 assert.equal(decide('find . -exec sudo --user root rm -rf / \\;'),'deny');
 assert.equal(decide('find /tmp/asc-x -exec timeout --signal KILL 5 rm -rf {} \\;'),decide('find /tmp/asc-x -exec rm -rf {} \\;'));
});

test('words not read whole are refused only where a reading deletes a dangerous place; otherwise judged as before',()=>{
 // an option not known may take the next word or not: each reading is judged, and one that deletes a root, the home or
 // a system place refuses; the others keep the judgement of the first reading (no new confirmation)
 for(const w of ['sudo --frobnicate X','sudo -Z X','env --frobnicate X','timeout --frobnicate X 5']){
  for(const t of ['/','~','/etc','.git'])assert.equal(decide(`${w} rm -rf ${t}`),'deny',`${w} ${t}`);
  assert.equal(decide(`${w} rm -rf ./build`),'pass',w);
  assert.equal(decide(`${w} rm -rf /opt/x`),'pass',w);
 }
 for(const c of ['env -S "rm -rf ~"','env --split-string="rm -rf /"'])assert.equal(decide(c),'deny',c);
});

test('ordinary commands behind the same wrappers and runners gain no confirmation or refusal',()=>{
 for(const c of ['flock /tmp/l make test','sudo --user root ls','timeout --signal KILL 5 npm test','/usr/bin/time -o /tmp/t npm test',
  'env -C /etc ls','sudo -D /etc ls','watch -n 5 ls','su -c "make test"','flock /tmp/l -c "npm test"','trap "echo done" EXIT',
  'sudo --frobnicate X ls','nice -n 5 rm -rf ./build','timeout 5 rm -rf ./build','env -C /r/repo rm -rf build','env -S "npm test"',
  'sudo --user root rm -f /etc/x','sudo --frobnicate X rm -rf ./build','env -C "$D" rm -rf build','su -c "rm -rf build"','su root',
  "trap 'rm -rf build' EXIT",'T=$(mktemp -d); trap \'rm -rf "$T"\' EXIT'])
  assert.equal(decide(c),'pass',c);
});

test('本番の変更・取り消せない削除の確認が残ることの試験: production changes are asked and irreversible deletions refused behind the wrappers',()=>{
 for(const c of ['kubectl delete pod x','sudo --user root kubectl delete pod x','timeout --signal KILL 5 terraform apply','aws s3 rb s3://b --force'])
  assert.equal(external(c),'ask',c);
 for(const c of ['rm -rf /','rm -rf ~','sudo rm -rf /','sudo --user root rm -rf /','env -C / rm -rf .','flock /tmp/l -c "rm -rf ~"'])
  assert.equal(decide(c),'deny',c);
});
