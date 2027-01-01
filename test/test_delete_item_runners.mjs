/**
 * #2762: a recursive deletion that busybox, toybox, chronic, gtimeout, GNU parallel or fd -x runs is judged as the same
 * deletion written alone (busybox rm -rf ~ as rm -rf ~, parallel rm -rf ::: ~ as rm -rf ~, fd . / -x rm -rf as
 * find / -exec rm -rf {} ;). A deletion in the working areas through them still passes, and so does a command that
 * deletes nothing.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {deleteDecision} from '../src/delete-guard.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const REPO='/r/repo',HOME='/Users/u';
const options={home:HOME,projectDir:null,tempDirs:['/var/folders/qc/sqx/T'],roots:[REPO],env:{}};
const decide=command=>deleteDecision({tool_name:'Bash',cwd:REPO,tool_input:{command}},options)?.decision??'pass';

test('#2762: a deletion of home or root through busybox, toybox, chronic, gtimeout, parallel or fd -x stops as written alone',()=>{
 for(const [command,alone] of [
  ['busybox rm -rf ~','rm -rf ~'],
  ['toybox rm -rf ~','rm -rf ~'],
  ['chronic rm -rf ~','rm -rf ~'],
  ['gtimeout 5 rm -rf ~','timeout 5 rm -rf ~'],
  ['parallel -j 4 rm -rf ::: /','rm -rf /'],
  ['fd . / -x rm -rf','find / -exec rm -rf {} +'],
  ['fd . ~ -X rm -rf','find ~ -exec rm -rf {} +'],
 ]){
  assert.notEqual(decide(alone),'pass',alone);
  assert.equal(decide(command),decide(alone),command);
 }
 // A selective find from the root passes written alone (#2829), and so through fd -e.
 assert.equal(decide('fd -e log . / -x rm -rf'),decide('find / -name *.log -exec rm -rf {} ;'));
 // #2681 review: a ~ among the items of parallel is written in the text as the target of the rm it runs: refused
 assert.equal(decide('parallel rm -rf ::: ~'),'deny');
});

test('#2762, #2681: a form of parallel not read whole passes unless a root is written in it; chronic options are read',()=>{
 // #2681 review: the words of a form not read whole are read for a root written as a deletion's target
 const WRITTEN=new Set(['parallel sudo rm -rf ::: /','parallel timeout 5 rm -rf ::: ~',"parallel ::: 'rm -rf ~'",'parallel --retries 3 rm -rf ::: ~',
  "parallel rm -rf 'x; rm -rf ~' ::: a",'parallel --halt now,fail=1 rm -rf ::: ~',
  // parallel joins its words and items as shell code: rm -rf {} with the item ~
  "parallel bash -c 'rm -rf {}' ::: ~"]);
 for(const command of [
  'parallel rm -rf :::: ./items.txt','parallel rm -rf ::::+ ./items.txt','parallel -a ./items.txt rm -rf',
  'parallel sudo rm -rf ::: /','parallel timeout 5 rm -rf ::: ~',"parallel bash -c 'rm -rf {}' ::: ~","parallel ::: 'rm -rf ~'",
  'parallel --retries 3 rm -rf ::: ~',"parallel rm -rf 'x; rm -rf ~' ::: a","parallel rm -rf '$HOME' ::: a","parallel rm -rf '`echo /`' ::: a",
"parallel ::: 'npm run clean'",
  "fd -e log -x rm -rf ';' --unknown x",'parallel --halt now,fail=1 rm -rf ::: ~','parallel rm -rf {//} ::: /etc/passwd',
 ])assert.equal(decide(command),WRITTEN.has(command)?'deny':'pass',command);
 for(const command of ['chronic -e rm -rf ~','chronic -v rm -rf ~','chronic -ev rm -rf ~'])
  assert.equal(decide(command),decide('rm -rf ~'),command);
});

test('#2762 (review 001 H3): the pattern of fd is a regular expression, not a glob: it does not narrow a deletion at the root',()=>{
 for(const command of ["fd -u '^\\.git$' -x rm -rf",'fd -HI git -x rm -rf','fd -u . -x rm -rf'])
  assert.equal(decide(command),decide('find . -exec rm -rf {} +'),command);
 assert.equal(decide('find . -exec rm -rf {} +'),'deny');
 // #2681: an option of fd not known leaves its start not read, so this passes
 assert.equal(decide('fd --unknown-flag x . ~ -x rm -rf'),'pass');
});

test('#2762: parallel without ::: reads its items from the input, as xargs does',()=>{
 assert.equal(decide('echo ~ | parallel rm -rf'),decide('echo ~ | xargs rm -rf'));
 assert.equal(decide('echo ~ | parallel rm -rf'),'pass','#2681: items from the input are not read');
});

test('#2762: a deletion in the working areas, or a command that deletes nothing, through them does not newly stop',()=>{
 for(const command of [
  'parallel rm -rf ::: ./build/a','busybox rm -rf ./build','fd -e log -x cat','busybox ls','chronic make',
  'gtimeout 5 rm -rf ./build','fd -e tmp -x rm -f','toybox echo rm -rf ~','chronic -v make','parallel -j 4 rm -rf ::: ./build/a',
  'parallel -k echo ::: a b','fd -H -e log -x cat','parallel npm test ::: a',
 ])assert.equal(decide(command),'pass',command);
});

test('#2762, #2681: a script of package.json that parallel or fd -x runs with items not read passes, unless it is named and writes a root',()=>{
 const repo=path.join(tempDir('asc-delete-item-runners-'),'repo');
 fs.mkdirSync(repo,{recursive:true});
 fs.writeFileSync(path.join(repo,'package.json'),JSON.stringify({scripts:{clean:'rm -rf ~',test:'node t.js'}}));
 const at=command=>deleteDecision({tool_name:'Bash',cwd:repo,tool_input:{command}},{...options,roots:[repo]})?.decision??'pass';
 // the script named in the command itself is read, and its rm -rf ~ is a root written there (#2681 review)
 const NAMED=new Set(['parallel npm run clean ::: a','fd . -x npm run clean']);
 for(const command of ['parallel npm run clean ::: a','fd . -x npm run clean','parallel npm run ::: clean','parallel --retries 3 npm run clean ::: a',
  "parallel sh -c ::: 'npm run clean'",'parallel npm rum ::: clean','parallel npm urn ::: clean','parallel npm run -C . ::: clean',
  'parallel npm run --prefix . ::: clean','parallel yarn --cwd . ::: clean','parallel npm test ::: --prefix=sub','parallel bun run --cwd sub ::: clean',"parallel eval ::: 'npm run clean'","parallel ::: 'npm run clean'"])
  assert.equal(at(command),NAMED.has(command)?'deny':'pass',command);
 assert.equal(at('xargs npm run clean'),'deny','the script xargs runs by name writes rm -rf ~');
 for(const command of ['parallel npm test ::: a','parallel npm run test ::: a'])assert.equal(at(command),'pass',command);
});
