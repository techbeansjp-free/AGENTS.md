/**
 * A deletion tool (rimraf, del-cli, shx rm) or a script of package.json (npm run NAME) behind a launcher or a wrapper
 * (flock file, timeout, sudo, nice, time, env -u, mise exec --, setsid, env -C) is judged as the same command written
 * without it: the delete guard reads the launcher with the shared readings and then the tool or the script as it does
 * alone. env -C reads the script of the package.json in the directory it moves to.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {deleteDecision} from '../src/delete-guard.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const fixture=t=>{
 const root=tempDir('asc-delete-launcher-tools-'),repo=path.join(root,'repo');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.mkdirSync(path.join(repo,'.git'),{recursive:true});fs.mkdirSync(path.join(repo,'other'));
 fs.writeFileSync(path.join(repo,'package.json'),JSON.stringify({scripts:{nuke:'rm -rf ~',clean:'rimraf dist',opt:'rimraf /opt/x',test:'node --test'}}));
 fs.writeFileSync(path.join(repo,'other','package.json'),JSON.stringify({scripts:{clean:'rm -rf ~'}}));
 return repo;
};
const decider=repo=>(command,cwd=repo)=>deleteDecision({tool_name:'Bash',cwd,tool_input:{command}},{home:'/Users/u',projectDir:null,tempDirs:[],roots:[repo],env:{}})?.decision??'pass';
const BARE=['npm run nuke','npm run clean','npm run opt','npm test','rimraf ~','rimraf /opt/x','rimraf dist','shx rm -rf ~','del-cli /'];
const BEFORE=['flock /tmp/l','flock -w 5 /tmp/l','timeout 5','timeout --signal KILL 5','sudo --user root','nice -n 5','/usr/bin/time -o /tmp/t',
 'env -u X','mise exec --','setsid'];

test('a deletion tool or a script behind a launcher or a wrapper is judged as the bare form',t=>{
 const decide=decider(fixture(t));
 assert.deepEqual(BARE.map(b=>decide(b)),['deny','pass','ask','pass','deny','ask','pass','deny','deny']);
 for(const p of BEFORE)for(const b of BARE)assert.equal(decide(`${p} ${b}`),decide(b),`${p} ${b}`);
 for(const b of ['npm run nuke','rimraf ~'])assert.equal(decide(`flock /tmp/l -c "${b}"`),decide(b),b);
});

test('env -C reads the tool and the script in the directory it moves to',t=>{
 const repo=fixture(t),decide=decider(repo);
 assert.equal(decide(`env -C ${repo}/other npm run clean`),decide('npm run clean',path.join(repo,'other')));
 assert.equal(decide(`env -C ${repo}/other npm run clean`),'deny');
 assert.equal(decide('env -C /etc rimraf ssl'),decide('rimraf /etc/ssl'));
 assert.equal(decide('env -C /etc rimraf ssl'),'ask');
 assert.equal(decide(`env -C ${repo} rimraf dist`),'pass');
});
