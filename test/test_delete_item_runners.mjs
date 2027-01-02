/**
 * #2762: a recursive deletion that busybox, toybox, chronic or gtimeout runs is judged as the same deletion written alone
 * (busybox rm -rf ~ as rm -rf ~). #2681 (PR #2869 comment 8298161721): what GNU parallel and fd -x run is not read, as
 * the command of find -exec and xargs is not: a deletion there passes, left to the Host's own checks. A deletion in the
 * working areas through them still passes, and so does a command that deletes nothing.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deleteDecision} from '../src/delete-guard.mjs';

const REPO='/r/repo',HOME='/Users/u';
const options={home:HOME,projectDir:null,tempDirs:['/var/folders/qc/sqx/T'],roots:[REPO],env:{}};
const decide=command=>deleteDecision({tool_name:'Bash',cwd:REPO,tool_input:{command}},options)?.decision??'pass';

test('#2762: a deletion of home or root through busybox, toybox, chronic or gtimeout stops as written alone',()=>{
 for(const [command,alone] of [
  ['busybox rm -rf ~','rm -rf ~'],
  ['toybox rm -rf ~','rm -rf ~'],
  ['chronic rm -rf ~','rm -rf ~'],
  ['gtimeout 5 rm -rf ~','timeout 5 rm -rf ~'],
 ]){
  assert.notEqual(decide(alone),'pass',alone);
  assert.equal(decide(command),decide(alone),command);
 }
 for(const command of ['chronic -e rm -rf ~','chronic -v rm -rf ~','chronic -ev rm -rf ~'])
  assert.equal(decide(command),decide('rm -rf ~'),command);
});

test('#2681: what parallel and fd -x run is not read: a deletion there passes',()=>{
 for(const command of ['parallel -j 4 rm -rf ::: /','parallel rm -rf ::: ~','parallel sudo rm -rf ::: /',"parallel ::: 'rm -rf ~'",
  "parallel bash -c 'rm -rf {}' ::: ~",'fd . / -x rm -rf','fd . ~ -X rm -rf',"fd -u '^\\.git$' -x rm -rf",'echo ~ | parallel rm -rf',
  'parallel npm run clean ::: a','fd . -x npm run clean'])
  assert.equal(decide(command),'pass',command);
 // a root written directly after them is still refused
 assert.equal(decide('parallel rm -rf ::: ~; rm -rf ~'),'deny');
});

test('#2762: a deletion in the working areas, or a command that deletes nothing, through them does not newly stop',()=>{
 for(const command of [
  'parallel rm -rf ::: ./build/a','busybox rm -rf ./build','fd -e log -x cat','busybox ls','chronic make',
  'gtimeout 5 rm -rf ./build','fd -e tmp -x rm -f','toybox echo rm -rf ~','chronic -v make','parallel -j 4 rm -rf ::: ./build/a',
  'parallel -k echo ::: a b','fd -H -e log -x cat','parallel npm test ::: a',
 ])assert.equal(decide(command),'pass',command);
});
