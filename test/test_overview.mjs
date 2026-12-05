import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {SETTINGS_HOOKS} from '../src/project-assets.mjs';

// The one-page summary for people (v05/OVERVIEW.md) must follow the defaults `project-assets --apply` adds, stay one
// page, and stay out of what Agents read at their entry.
const OVERVIEW='v05/OVERVIEW.md';
// About one A4 page: some 1,600 full-width characters (3 bytes each in UTF-8) with ASCII identifiers mixed in.
const OVERVIEW_MAX_BYTES=6000;
const bytes=fs.readFileSync(OVERVIEW),text=bytes.toString('utf8'),plain=text.replaceAll('\\|','|');

test('the overview names every default settings hook with its event, matcher and opt-out flag',()=>{
 const keys=Object.keys(SETTINGS_HOOKS);
 assert.ok(keys.length>=3,keys.join());
 for(const key of keys){
  const {name,event,flag,entry}=SETTINGS_HOOKS[key];
  for(const word of [name,event,flag,entry().matcher])assert.ok(plain.includes(`\`${word}\``),`${OVERVIEW} lacks \`${word}\` of ${key}`);
 }
 for(const word of ['--no-read-trigger','uninstall <dir>','--apply'])assert.ok(text.includes(word),word);
});

test('the overview names only switches the code reads',()=>{
 const guard=fs.readFileSync('src/external-change-guard.mjs','utf8'),names=[...text.matchAll(/\b(ASC_[A-Z_]+)=0/g)].map(m=>m[1]);
 assert.ok(names.length>=1);
 for(const name of names)assert.ok(guard.includes(`.${name}`),name);
});

test('the overview stays about one page',()=>{
 assert.ok(bytes.length<=OVERVIEW_MAX_BYTES,`${OVERVIEW} is ${bytes.length} bytes (cap ${OVERVIEW_MAX_BYTES})`);
});

test('the overview is distributed, reached from README, its links resolve, and no Agent entry links it',()=>{
 const inventory=new Set(JSON.parse(fs.readFileSync('src/runtime-files.json','utf8')));
 assert.ok(inventory.has(OVERVIEW)&&inventory.has('README.md'));
 assert.ok(fs.readFileSync('README.md','utf8').split('\n').slice(0,5).join('\n').includes(`](${OVERVIEW})`));
 for(const [,target] of text.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g)){
  const file=path.posix.normalize(path.posix.join('v05',target));
  assert.ok(inventory.has(file),`${target} is not distributed`);
 }
 const entries=['AGENTS.md','CLAUDE.md'];
 const walk=dir=>{for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.posix.join(dir,e.name);if(e.isDirectory())walk(p);else if(p.endsWith('.md'))entries.push(p);}};
 walk('skills');
 for(const file of entries)if(fs.existsSync(file))assert.ok(!fs.readFileSync(file,'utf8').includes('OVERVIEW.md'),file);
});
