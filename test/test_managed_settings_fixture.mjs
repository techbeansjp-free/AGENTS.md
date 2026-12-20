import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';
import {managedSettingsArgs,managedSettingsEnv} from './helpers/managed-settings.mjs';
import {MANAGED_SETTINGS_DIRS} from '../src/project-assets.mjs';

test('child managed-settings fixture redirects only the documented reads without a real-filesystem fallback',t=>{
 const managed=MANAGED_SETTINGS_DIRS[process.platform];if(!managed){t.skip('no managed directory on this platform');return;}
 const dir=tempDir('asc-managed-fixture-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const fixture=path.join(dir,'managed');fs.mkdirSync(path.join(fixture,'managed-settings.d'),{recursive:true});
 fs.writeFileSync(path.join(fixture,'managed-settings.json'),'synthetic-main');
 fs.writeFileSync(path.join(fixture,'managed-settings.d','20-hooks.json'),'synthetic-drop-in');
 const ordinary=path.join(dir,'ordinary');fs.writeFileSync(ordinary,'ordinary-data');
 const instrumentation=path.join(dir,'instrumentation.mjs');
 fs.writeFileSync(instrumentation,"globalThis.ascManagedOptionsProbe='existing-preload';\n");
 const priorOptions=`--no-warnings --import=${pathToFileURL(instrumentation).href}`;
 const syntheticEnv=Object.fromEntries(Object.keys(process.env).filter(key=>key.toUpperCase()!=='NODE_OPTIONS').map(key=>[key,process.env[key]]));
 syntheticEnv.NODE_OPTIONS=priorOptions;
 const inherited=managedSettingsEnv(syntheticEnv,fixture);
 const script=`
 import assert from 'node:assert/strict';import fs,{readFileSync} from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';
 const root=${JSON.stringify(managed)},fixture=${JSON.stringify(fixture)},ordinary=${JSON.stringify(ordinary)};
 assert.equal(globalThis.ascManagedOptionsProbe,'existing-preload');
 assert.equal(readFileSync(path.join(root,'managed-settings.json'),'utf8'),'synthetic-main');
 assert.deepEqual(fs.readdirSync(path.join(root,'managed-settings.d')),['20-hooks.json']);
 assert.equal(fs.readFileSync(path.join(root,'managed-settings.d','20-hooks.json'),'utf8'),'synthetic-drop-in');
 assert.throws(()=>fs.readFileSync(path.join(root,'managed-settings.d','missing.json')),error=>error.code==='ENOENT'&&error.path===path.join(fixture,'managed-settings.d','missing.json'));
 assert.throws(()=>fs.readFileSync(path.join(root,'unrecognized.json')),/Unexpected managed-settings fixture read/);
 assert.equal(fs.readFileSync(ordinary,'utf8'),'ordinary-data');
 const nested=spawnSync(process.execPath,['--input-type=module','-e',\`import assert from 'node:assert/strict';import fs from 'node:fs';assert.equal(globalThis.ascManagedOptionsProbe,'existing-preload');process.stdout.write(fs.readFileSync(\${JSON.stringify(path.join(root,'managed-settings.json'))},'utf8'));\`],{encoding:'utf8'});
 assert.equal(nested.status,0,nested.stderr);assert.equal(nested.stdout,'synthetic-main');
 `;
 const result=spawnSync(process.execPath,[...managedSettingsArgs(fixture),'--input-type=module','-e',script],{encoding:'utf8',env:inherited});
 assert.equal(result.status,0,result.stderr);assert.equal(result.stdout,'');
 assert.equal(inherited.NODE_OPTIONS,`${priorOptions} --import=${managedSettingsArgs(fixture)[1]}`);
});
