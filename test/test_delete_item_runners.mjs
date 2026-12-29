/**
 * #2762: a recursive deletion that busybox, toybox, chronic, gtimeout, GNU parallel or fd -x runs is judged as the same
 * deletion written alone (busybox rm -rf ~ as rm -rf ~, parallel rm -rf ::: ~ as rm -rf ~, fd . / -x rm -rf as
 * find / -exec rm -rf {} ;). A deletion in the working areas through them still passes, and so does a command that
 * deletes nothing. The confirmations before a change of production and an irreversible deletion stay.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deleteDecision} from '../src/delete-guard.mjs';

const REPO='/r/repo',HOME='/Users/u';
const options={home:HOME,projectDir:null,tempDirs:['/var/folders/qc/sqx/T'],roots:[REPO],env:{}};
const decide=command=>deleteDecision({tool_name:'Bash',cwd:REPO,tool_input:{command}},options)?.decision??'pass';

test('#2762: a deletion of home or root through busybox, toybox, chronic, gtimeout, parallel or fd -x stops as written alone',()=>{
 for(const [command,alone] of [
  ['busybox rm -rf ~','rm -rf ~'],
  ['toybox rm -rf ~','rm -rf ~'],
  ['chronic rm -rf ~','rm -rf ~'],
  ['gtimeout 5 rm -rf ~','timeout 5 rm -rf ~'],
  ['parallel rm -rf ::: ~','rm -rf ~'],
  ['parallel -j 4 rm -rf ::: /','rm -rf /'],
  ['fd . / -x rm -rf','find / -exec rm -rf {} +'],
  ['fd . ~ -X rm -rf','find ~ -exec rm -rf {} +'],
  ['fd -e log . / -x rm -rf','find / -name *.log -exec rm -rf {} ;'],
 ]){
  assert.notEqual(decide(alone),'pass',alone);
  assert.equal(decide(command),decide(alone),command);
 }
});

test('#2762 (review 001 H1, H2, M1, Q1): a form of parallel or chronic not read whole, whose words may hold a deletion, stops',()=>{
 for(const command of [
  'parallel rm -rf :::: ./items.txt','parallel rm -rf ::::+ ./items.txt','parallel -a ./items.txt rm -rf',
  'parallel sudo rm -rf ::: /','parallel timeout 5 rm -rf ::: ~',"parallel bash -c 'rm -rf {}' ::: ~","parallel ::: 'rm -rf ~'",
  'parallel --retries 3 rm -rf ::: ~','parallel --halt now,fail=1 rm -rf ::: ~','parallel rm -rf {//} ::: /etc/passwd',
 ])assert.notEqual(decide(command),'pass',command);
 for(const command of ['chronic -e rm -rf ~','chronic -v rm -rf ~','chronic -ev rm -rf ~'])
  assert.equal(decide(command),decide('rm -rf ~'),command);
});

test('#2762 (review 001 H3): the pattern of fd is a regular expression, not a glob: it does not narrow a deletion at the root',()=>{
 for(const command of ["fd -u '^\\.git$' -x rm -rf",'fd -HI git -x rm -rf','fd -u . -x rm -rf'])
  assert.equal(decide(command),decide('find . -exec rm -rf {} +'),command);
 assert.notEqual(decide('find . -exec rm -rf {} +'),'pass');
 assert.notEqual(decide('fd --unknown-flag x . ~ -x rm -rf'),'pass');
});

test('#2762: parallel without ::: reads its items from the input, as xargs does',()=>{
 assert.equal(decide('echo ~ | parallel rm -rf'),decide('echo ~ | xargs rm -rf'));
 assert.notEqual(decide('echo ~ | parallel rm -rf'),'pass');
});

test('#2762: a deletion in the working areas, or a command that deletes nothing, through them does not newly stop',()=>{
 for(const command of [
  'parallel rm -rf ::: ./build/a','busybox rm -rf ./build','fd -e log -x cat','busybox ls','chronic make',
  'gtimeout 5 rm -rf ./build','fd -e tmp -x rm -f','toybox echo rm -rf ~','chronic -v make','parallel -j 4 rm -rf ::: ./build/a',
  'parallel -k echo ::: a b','fd -H -e log -x cat',
 ])assert.equal(decide(command),'pass',command);
});
