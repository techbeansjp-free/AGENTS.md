/**
 * The delete guard reads the words before a deletion with the readings the external-change guard and the commit guard
 * use, not with tables of its own: the options of a wrapper (sudo, doas, env, nice, timeout, time, exec, command,
 * nohup …) by their getopt tables (WRAPPER_OPTIONS, commandReadings: long options, values in the next word or after =,
 * the options that move the place, env -C and sudo -D, applied to resolving the target). A deletion behind a wrapper is
 * judged as the same deletion written without it; where an option not known gives more than one place where the command
 * may start, a reading that deletes a root refuses. #2681 (PR #2869 comment 8298161721): what a launcher (flock file
 * command, mise exec -- …) starts and the string a program runs as shell code (flock -c, watch, su -c, runuser -c,
 * script -c, trap, env -S) are not read: a deletion there passes, left to the Host's own checks.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deleteDecision} from '../src/delete-guard.mjs';

const REPO='/r/repo',HOME='/Users/u';
const options={home:HOME,projectDir:null,tempDirs:['/var/folders/qc/sqx/T'],roots:[REPO],env:{}};
const decide=(command,cwd=REPO)=>deleteDecision({tool_name:'Bash',cwd,tool_input:{command}},options)?.decision??'pass';

// Deletions with each decision when written alone (deny: a root; pass: every other path, a variable not assigned
// (#2681: a target not read passes), or not recursive). The last three of pass asked on main (outside the working areas); #2829 lets them pass behind every wrapper.
const ALONE={deny:['rm -rf /','rm -rf ~','rm -rf .git','find / -delete'],
 pass:['rm -rf "$DIR"','rm -rf ./build','rm -rf /tmp/asc-x','rm -f "$DIR/x"','rm -rf /opt/homebrew/var/x','rm -rf ~/other/build','rm -rf /etc/ssl']};
// Wrappers whose options are read by getopt (WRAPPER_OPTIONS of src/external-change-guard.mjs): long options with the
// value in the next word or after =, short ones glued or apart, and the program named by its path.
const WRAPPED=['sudo --user root','sudo --user=root','sudo -u root','sudo -uroot','sudo -n -u root','sudo --non-interactive --user root',
 'sudo --group wheel','sudo -g wheel','sudo --prompt x','doas -u root','nice -n 5','nice --adjustment 5','nice --adjustment=5',
 'timeout --signal KILL 5','timeout --signal=KILL 5','timeout -s KILL 5','timeout --kill-after 1 5','timeout -k1 5','timeout --preserve-status 5',
 '/usr/bin/time -o /tmp/t','/usr/bin/time --output /tmp/t','/usr/bin/time --output=/tmp/t','/usr/bin/time -f %e','/usr/bin/time --format %e',
 'time -p','env -u X','env --unset X','env --unset=X','env -i','env X=1','exec -a x','command','nohup','sudo --user root env -u X',
 'nice -n 5 timeout --signal KILL 5','/usr/bin/sudo --user root','/usr/bin/env -u X'];
// The launcher of a file lock (LAUNCHERS) and the programs that run a string (runnerCode): not read (#2681).
const RUNS=[c=>`flock /tmp/l ${c}`,c=>`flock -w 5 /tmp/l ${c}`,c=>`flock /tmp/l -c '${c}'`,c=>`flock -c '${c}' /tmp/l`,c=>`flock 9 -c '${c}'`,
 c=>`watch '${c}'`,c=>`watch -n 5 '${c}'`,c=>`watch -- ${c}`,c=>`script -q -c '${c}' /dev/null`];

test('the reported wrapper forms are judged as the deletion written without the wrapper (all listed at once)',()=>{
 const wrong=[['sudo --user root rm -rf /','rm -rf /'],['timeout --signal KILL 5 rm -rf ~','rm -rf ~'],['/usr/bin/time -o /tmp/t rm -rf ~','rm -rf ~'],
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
 assert.equal(decide('env -C / rm -rf etc'),decide('rm -rf /etc'));
 assert.equal(decide('env -C / rm -rf .'),'deny');
 // a place inside the working areas: as there
 assert.equal(decide(`env -C ${REPO} rm -rf build`),decide(`rm -rf ${REPO}/build`));
 assert.equal(decide(`env -C ${REPO} rm -rf build`),'pass');
 // a place not read: a relative target is judged in the shell's directory, as before (no new confirmation); one that
 // names the place itself, above it or every entry of it is not read either, so it passes (#2681)
 for(const w of ['env -C "$D"','sudo -D "$D"','sudo -i','sudo --login','sudo -R /c']){
  assert.equal(decide(`${w} rm -rf build`),decide('rm -rf build'),w);
  for(const t of ['.','..','../x','*'])assert.equal(decide(`${w} rm -rf ${t}`),'pass',`${w} ${t}`);
  assert.equal(decide(`${w} rm -rf ~`),'deny',w);
 }
 assert.equal(decide('env -C "$D" rm -rf /tmp/asc-x'),'pass');
 // the next command is read in the shell's directory again
 assert.equal(decide('env -C /etc true && rm -rf build'),'pass');
});

test('#2681: a deletion that a launcher starts or a program runs as a string is not read (it passes)',()=>{
 for(const c of ALONE.deny)for(const r of RUNS)assert.equal(decide(r(c)),'pass',r(c));
 for(const c of ["su -c 'rm -rf ~'",'runuser -u root -- rm -rf /',"watch -x sh -c 'rm -rf /'","trap 'rm -rf ~' EXIT",'sh -c "sudo --user root rm -rf /"',
  'nice -n 5 flock /tmp/l -c "rm -rf ~"','echo $(sudo --user root rm -rf /)','find . -exec sudo --user root rm -rf / \\;','env -S "rm -rf ~"'])
  assert.equal(decide(c),'pass',c);
});

test('words not read whole are refused only where a reading deletes a dangerous place; otherwise judged as before',()=>{
 // an option not known may take the next word or not: each reading is judged, and one that deletes a root, the home or
 // a system place refuses; the others keep the judgement of the first reading (no new confirmation)
 for(const w of ['sudo --frobnicate X','sudo -Z X','env --frobnicate X','timeout --frobnicate X 5']){
  for(const t of ['/','~','/etc','.git'])assert.equal(decide(`${w} rm -rf ${t}`),'deny',`${w} ${t}`);
  assert.equal(decide(`${w} rm -rf ./build`),'pass',w);
  assert.equal(decide(`${w} rm -rf /opt/x`),'pass',w);
 }
});

test('ordinary commands behind the same wrappers and runners gain no confirmation or refusal',()=>{
 for(const c of ['flock /tmp/l make test','sudo --user root ls','timeout --signal KILL 5 npm test','/usr/bin/time -o /tmp/t npm test',
  'env -C /etc ls','sudo -D /etc ls','watch -n 5 ls','su -c "make test"','flock /tmp/l -c "npm test"','trap "echo done" EXIT',
  'sudo --frobnicate X ls','nice -n 5 rm -rf ./build','timeout 5 rm -rf ./build','env -C /r/repo rm -rf build','env -S "npm test"',
  'sudo --user root rm -f /etc/x','sudo --frobnicate X rm -rf ./build','env -C "$D" rm -rf build','su -c "rm -rf build"','su root',
  "trap 'rm -rf build' EXIT",'T=$(mktemp -d); trap \'rm -rf "$T"\' EXIT'])
  assert.equal(decide(c),'pass',c);
});

test('irreversible deletions stay refused behind the wrappers',()=>{
 for(const c of ['rm -rf /','rm -rf ~','sudo rm -rf /','sudo --user root rm -rf /','env -C / rm -rf .'])
  assert.equal(decide(c),'deny',c);
});
