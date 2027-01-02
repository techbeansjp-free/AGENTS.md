// The merge refusals these tests hold are on only with ASC_MERGE_GUARD=1 (off by default).
process.env.ASC_MERGE_GUARD='1';
/**
 * flock (util-linux flock(1)) is a launcher of the shared table (LAUNCHERS of src/external-change-guard.mjs): flock
 * [options] file command runs the command where the shell is, so the merge guard judges it as the command written without
 * flock; flock file -c code runs the code as shell code. The delete guard does not read behind it (#2681). An unknown option or a word not read whole is not read as written.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deleteDecision} from '../src/delete-guard.mjs';
import {launchedCommand,launcherNamed} from '../src/external-change-guard.mjs';
import {mergeDecision} from '../src/merge-guard.mjs';

const REPO='/r/repo',HOME='/Users/u';
const options={home:HOME,projectDir:null,tempDirs:['/var/folders/qc/sqx/T'],roots:[REPO],env:{ASC_MERGE_GUARD:'1'}};
const del=command=>deleteDecision({tool_name:'Bash',cwd:REPO,tool_input:{command}},options)?.decision??'pass';
const merge=command=>mergeDecision({tool_name:'Bash',cwd:REPO,tool_input:{command}},{env:{ASC_MERGE_GUARD:'1'}})?.decision??'pass';
const FLOCKS=['flock /tmp/l','flock -w 5 /tmp/l','flock -nw 5 /tmp/l','flock -w5 /tmp/l','flock --timeout=5 /tmp/l','flock --wait 5 /tmp/l',
 'flock -E 3 /tmp/l','flock -E3 /tmp/l','flock --conflict-exit-code 3 /tmp/l','flock -s /tmp/l','flock -x -n /tmp/l','flock -o /tmp/l',
 'flock -F /tmp/l','flock --verbose /tmp/l','flock -u /tmp/l','flock /tmp/l --'];

test('flock is a launcher of the shared table; launchedCommand reads its lock file and options as written (fails before the fix)',()=>{
 assert.equal(launcherNamed('flock'),true);
 for(const f of FLOCKS){const cw=`${f} git commit -m x`.split(' ');assert.equal(cw[launchedCommand(cw)],'git',f);}
 // the second operand is the command (/tmp/m), not git
 assert.equal(launchedCommand('flock /tmp/l /tmp/m git commit'.split(' ')),2);
 // not read as written: an unknown option, -c (code), a value glued to --command, no command
 for(const c of ['flock -Z /tmp/l git commit','flock /tmp/l -c git','flock --command=x /tmp/l git commit','flock 9'])
  assert.equal(launchedCommand(c.split(' ')),null,c);
});

// #2681 (PR #2869 comment 8298161721): the delete guard does not read what a launcher starts: behind flock, a deletion
// passes (left to the Host's own checks); written alone it is refused
test('the delete guard does not read a deletion behind flock; written alone it is refused',()=>{
 for(const f of FLOCKS)for(const c of ['rm -rf ~','rm -rf /'])assert.equal(del(`${f} ${c}`),'pass',`${f} ${c}`);
 for(const c of ["flock /tmp/l -c 'rm -rf ~'","flock -Z /tmp/l rm -rf ~",'flock /tmp/l rimraf ~'])assert.equal(del(c),'pass',c);
 for(const c of ['rm -rf /','rm -rf ~','flock /tmp/l ls; rm -rf ~'])assert.equal(del(c),'deny',c);
});

test('merge behind flock is refused as before',()=>{
 for(const f of FLOCKS)assert.equal(merge(`${f} gh pr merge 12`),'deny',f);
});
