import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';

// #2462: the synthetic consumer journey's server (test/fixtures/consumer-user-management).
const server=path.join(path.dirname(fileURLToPath(import.meta.url)),'fixtures','consumer-user-management','server.mjs');
const environment=extra=>({...Object.fromEntries(Object.entries(process.env).filter(([key])=>key!=='DATA_FILE')),...extra});

test('the fixture server without DATA_FILE exits and writes nothing to its directory',t=>{
 const dir=tempDir('asc-fixture-server-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const r=spawnSync(process.execPath,[server],{cwd:dir,encoding:'utf8',timeout:60000,env:environment({})});
 assert.equal(r.status,2,r.stderr);assert.match(r.stderr,/DATA_FILE is required/);
 assert.deepEqual(fs.readdirSync(dir),[]);
});

test('the fixture server signs in only the two fixed dummy sessions',async t=>{
 const dir=tempDir('asc-fixture-server-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const child=spawn(process.execPath,[server],{cwd:dir,env:environment({DATA_FILE:path.join(dir,'users.sqlite')}),stdio:['ignore','pipe','inherit']});
 t.after(()=>{if(child.exitCode===null)child.kill('SIGKILL');});
 const [chunk]=await once(child.stdout,'data');const {port}=JSON.parse(chunk);
 const status=async headers=>(await globalThis.fetch(`http://127.0.0.1:${port}/api/users`,{headers})).status;
 for(const session of ['','__proto__','constructor','toString','hasOwnProperty','Dummy-Admin'])
  assert.equal(await status({'x-fixture-session':session}),401,JSON.stringify(session));
 assert.equal(await status({}),401,'no header');
 for(const session of ['dummy-admin','dummy-reader'])assert.equal(await status({'x-fixture-session':session}),200,session);
 child.kill('SIGTERM');await once(child,'exit');
});
