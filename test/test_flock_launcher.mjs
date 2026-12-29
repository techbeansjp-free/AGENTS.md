/**
 * flock (util-linux flock(1)) is a launcher of the shared table (LAUNCHERS of src/external-change-guard.mjs): flock
 * [options] file command runs the command where the shell is, so every guard judges it as the command written without
 * flock (the commit guard reads it as written, the delete guard reads the deletion behind it); flock file -c code runs
 * the code as shell code. An unknown option or a word not read whole is not read as written.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deleteDecision} from '../src/delete-guard.mjs';
import {externalChangeDecision,launchedCommand,launcherNamed} from '../src/external-change-guard.mjs';
import {mergeDecision} from '../src/merge-guard.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {tempDir} from './helpers/temp-dir.mjs';

const REPO='/r/repo',HOME='/Users/u';
const options={home:HOME,projectDir:null,tempDirs:['/var/folders/qc/sqx/T'],roots:[REPO],env:{}};
const del=command=>deleteDecision({tool_name:'Bash',cwd:REPO,tool_input:{command}},options)?.decision??'pass';
const external=command=>externalChangeDecision({tool_name:'Bash',cwd:REPO,tool_input:{command}},{env:{}})?.decision??'pass';
const merge=command=>mergeDecision({tool_name:'Bash',cwd:REPO,tool_input:{command}},{env:{}})?.decision??'pass';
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

test('the delete guard judges a deletion behind flock as the deletion written alone, also in its -c code (fails before the fix)',()=>{
 for(const f of FLOCKS){
  for(const c of ['rm -rf ~','rm -rf /','rm -rf "$X"'])assert.equal(del(`${f} ${c}`),'deny',`${f} ${c}`);
  assert.equal(del(`${f} rm -rf /opt/x`),'ask',f);
  assert.equal(del(`${f} rm -rf dist`),'pass',f);
 }
 for(const c of ["flock /tmp/l -c 'rm -rf ~'","flock /tmp/l --command 'rm -rf /'","flock -w 5 /tmp/l -c 'rm -rf ~'","flock -Z /tmp/l rm -rf ~","flock \"$L\" rm -rf ~"])assert.equal(del(c),'deny',c);
 assert.equal(del("flock /tmp/l -c 'rm -rf /opt/x'"),'ask');
 for(const c of ["flock /tmp/l -c 'rm -rf dist'",'flock /tmp/l ls','flock 9','flock -u 9'])assert.equal(del(c),'pass',c);
});

test('merge and the external change behind flock are refused and asked as before',()=>{
 for(const f of FLOCKS)assert.equal(merge(`${f} gh pr merge 12`),'deny',f);
 for(const f of ['flock /tmp/l','flock -w 5 /tmp/l'])assert.equal(external(`${f} terraform apply`),'ask',f);
});

// 本番の変更・取り消せない削除の確認が残ることの試験
test('the confirmation before a change of production and before an irreversible deletion stays',()=>{
 for(const c of ['terraform apply','kubectl delete deployment web','gh release create v1','npm publish','flock /tmp/l npm publish'])assert.equal(external(c),'ask',c);
 for(const c of ['rm -rf /','rm -rf ~','flock /tmp/l rm -rf ~'])assert.equal(del(c),'deny',c);
 for(const c of ['rm -rf /opt/x','flock /tmp/l rm -rf /opt/x'])assert.equal(del(c),'ask',c);
});

// With the reading of delete tools and package.json scripts (#2703): a script or a delete tool behind flock is judged as
// the same command written without flock
test('a package.json script and a delete tool behind flock are judged as the command written alone',()=>{
 const repo=path.join(tempDir('asc-flock-scripts-'),'repo');
 fs.mkdirSync(repo);
 fs.mkdirSync(path.join(repo,'.git'));
 fs.writeFileSync(path.join(repo,'package.json'),JSON.stringify({scripts:{nuke:'rm -rf ~',clean:'rm -rf dist',wide:'rm -rf /opt/x',test:'echo ok'}}));
 const opts={...options,roots:[repo]};
 const judge=command=>deleteDecision({tool_name:'Bash',cwd:repo,tool_input:{command}},opts)?.decision??'pass';
 const bare=['npm run nuke','npm run clean','npm run wide','npm test','pnpm run nuke','yarn nuke','bun run nuke','rimraf ~','rimraf dist',
  'rimraf /opt/x','npx rimraf /','del-cli ~','shx rm -rf ~','shx rm -rf dist'];
 for(const f of FLOCKS)for(const c of bare)assert.equal(judge(`${f} ${c}`),judge(c),`${f} ${c}`);
 for(const c of ['flock /tmp/l npm run nuke','flock /tmp/l rimraf ~','flock -nw 5 /tmp/l rimraf /'])assert.equal(judge(c),'deny',c);
 for(const c of ['flock /tmp/l npm run wide','flock /tmp/l rimraf /opt/x'])assert.equal(judge(c),'ask',c);
 for(const c of ['flock /tmp/l npm run clean','flock /tmp/l npm test','flock /tmp/l rimraf dist'])assert.equal(judge(c),'pass',c);
 // in flock's -c code too
 assert.equal(judge(`flock /tmp/l -c 'npm run nuke'`),'deny');
 assert.equal(judge(`flock /tmp/l -c 'npm run clean'`),'pass');
});
