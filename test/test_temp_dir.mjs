import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
const testRoot=path.dirname(fileURLToPath(import.meta.url)),helper=path.join(testRoot,'helpers','temp-dir.mjs');
// Oracle programs are copied into fixture projects and cannot import test helpers.
const skipped=new Set([helper,path.join(testRoot,'fixtures','complex-issues','oracle')]);
function sources(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{const p=path.join(dir,e.name);if(skipped.has(p))return [];return e.isDirectory()?sources(p):/\.m?js$/.test(e.name)?[p]:[];});}
test('tempDir returns a new directory by its real path',t=>{
 const dir=tempDir('asc-temp-dir-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 assert.equal(fs.realpathSync(dir),dir);assert.ok(fs.statSync(dir).isDirectory());assert.ok(path.basename(dir).startsWith('asc-temp-dir-'));
 assert.equal(path.dirname(dir),fs.realpathSync(os.tmpdir()));
});
test('tests create temporary directories only through tempDir',()=>{
 const direct=sources(testRoot).filter(file=>/\bmkdtemp(?:Sync)?\s*\(/.test(fs.readFileSync(file,'utf8'))).map(file=>path.relative(testRoot,file));
 assert.deepEqual(direct,[],'use tempDir from test/helpers/temp-dir.mjs');
});
// #2462: a bare `node --test` also runs the programs under test/fixtures, in the current directory. None may leave a file there.
test('the fixture programs leave no file in the directory a bare node --test runs them from',t=>{
 const root=tempDir('asc-fixture-run-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.cpSync(path.join(testRoot,'fixtures'),path.join(root,'test','fixtures'),{recursive:true});
 const files=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{const p=path.join(dir,e.name);return e.isDirectory()?files(p):[path.relative(root,p)];}).sort();
 const before=files(root);
 const r=spawnSync(process.execPath,['--test','--test-timeout=20000'],{cwd:root,encoding:'utf8',timeout:120000,env:Object.fromEntries(Object.entries(process.env).filter(([key])=>key!=='DATA_FILE'&&!key.startsWith('NODE_TEST')))});
 assert.equal(r.error,undefined,String(r.error));
 assert.deepEqual(files(root),before);
});
