import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {SETTINGS_HOOKS,readTriggerText,reviewAgentBytes} from '../src/project-assets.mjs';

// The one-page summary for people (v05/OVERVIEW.md) must follow the defaults `project-assets --apply` adds, stay one
// page, and stay out of what Agents read at their entry.
const OVERVIEW='v05/OVERVIEW.md';
// About one A4 page: some 1,600 full-width characters (3 bytes each in UTF-8) with ASCII identifiers mixed in.
const OVERVIEW_MAX_BYTES=6000;
const bytes=fs.readFileSync(OVERVIEW),text=bytes.toString('utf8'),plain=text.replaceAll('\\|','|');

// Opt-in hooks (optIn: their flag) are not default: the overview lists them as not installed by default, with the flag.
// Retired hooks (#2681) are neither default nor opt-in: an update only removes the entry an earlier release added.
const live=Object.keys(SETTINGS_HOOKS).filter(key=>!SETTINGS_HOOKS[key].retired);
const hookKeys=live.filter(key=>!SETTINGS_HOOKS[key].optIn),optInKeys=live.filter(key=>SETTINGS_HOOKS[key].optIn);
const rows=plain.split('\n').filter(line=>line.startsWith('| `'));
const optional=plain.split('\n').find(line=>line.startsWith('既定で入らないもの'))??'';

test('the overview names every default settings hook with its event, matcher and opt-out flag on its own table row',()=>{
 assert.ok(hookKeys.length>=1);
 for(const key of hookKeys){
  const {name,event,flag,entry}=SETTINGS_HOOKS[key];
  const row=rows.filter(line=>line.startsWith(`| \`${name}\` |`));
  assert.equal(row.length,1,`${OVERVIEW} needs one table row for \`${name}\` (${key})`);
  for(const word of [event,flag,entry().matcher].filter(Boolean))assert.ok(row[0].includes(`\`${word}\``),`the \`${name}\` row of ${OVERVIEW} lacks \`${word}\``);
  // No other hook's event or matcher on the row, so a hook without a matcher cannot show a wrong one.
  for(const other of hookKeys.filter(k=>k!==key)){
   const o=SETTINGS_HOOKS[other];
   for(const word of [o.event,o.entry().matcher].filter(w=>w&&w!==event&&w!==entry().matcher))assert.ok(!row[0].includes(`\`${word}\``),`the \`${name}\` row of ${OVERVIEW} shows \`${word}\` of ${o.name}`);
  }
 }
 for(const word of ['--no-read-trigger','uninstall <dir>','--apply'])assert.ok(text.includes(word),word);
 for(const key of optInKeys){
  const {name,optIn}=SETTINGS_HOOKS[key];
  assert.ok(!rows.some(line=>line.startsWith(`| \`${name}\` |`)),`${name} is opt-in; ${OVERVIEW} must not show it in the default table`);
  assert.ok(optional.includes(`\`${name}\``)&&optional.includes(`\`${optIn}\``),`${OVERVIEW} must list the opt-in ${name} as not installed by default, with \`${optIn}\``);
 }
});

test('the overview names exactly the default hooks: their opt-out flags and their count',()=>{
 const flags=[...new Set([...text.matchAll(/--no-[a-z-]+-hook\b/g)].map(m=>m[0]))].sort();
 assert.deepEqual(flags,hookKeys.map(key=>SETTINGS_HOOKS[key].flag).sort());
 const counts=[...text.matchAll(/既定の(\d+)つのhook/g)].map(m=>Number(m[1]));
 assert.ok(counts.length>=1,`${OVERVIEW} states no hook count`);
 for(const count of counts)assert.equal(count,hookKeys.length,`${OVERVIEW} says ${count} hooks; SETTINGS_HOOKS has ${hookKeys.length}`);
});

// Words for what each default hook does. The not-installed line must not use them, even in prose without backticks.
const HOOK_WORDS={'edit-context':['案内','再帰削除','外部','別セッション'],'spec-check':['仕様'],'resume-context':['現在地','compaction'],'secret-guard':['秘密'],notify:['通知','確認待ち','入力待ち'],'delegation-stop':['起票','委任'],'prompt-context':['規則']};
test('what the overview lists as not installed by default is not a default hook',()=>{
 const words=[...optional.matchAll(/`([a-z][a-z-]*)`/g)].map(m=>m[1]);
 assert.ok(words.length>=1,`${OVERVIEW} has no list of what is not installed by default`);
 for(const key of hookKeys){
  const hook=SETTINGS_HOOKS[key],commands=hook.entry().hooks.map(h=>h.command).join('\n');
  for(const word of words){
   const named=hook.name===word||new RegExp(`(?:^|[\\s"'/])${word}(?![\\w-])`).test(commands);
   assert.ok(!named,`${key} runs \`${word}\` by default, but ${OVERVIEW} lists it as not installed by default; move it to the default table`);
  }
  const described=HOOK_WORDS[hook.name];
  assert.ok(described,`HOOK_WORDS lacks the default hook ${hook.name}`);
  for(const word of [hook.name,hook.event,hook.flag,...described])assert.ok(!optional.includes(word),`${OVERVIEW} lists "${word}" (${hook.name}, installed by default) as not installed by default`);
 }
});

test('the overview names only switches the code reads',()=>{
 // Read as process.env.NAME / env.NAME in a module, or as ${NAME-} in a hook command written into the settings.
 const source=fs.readdirSync('src').filter(n=>n.endsWith('.mjs')).map(n=>fs.readFileSync(path.join('src',n),'utf8')).join('\n');
 const names=[...text.matchAll(/\b(ASC_[A-Z_]+)=0/g)].map(m=>m[1]);
 assert.ok(names.length>=1);
 for(const name of names)assert.ok(new RegExp(`\\.${name}(?![A-Z0-9_])`).test(source)||source.includes(`{${name}-}`),name);
 // And the other way: every switch a settings hook command reads is named in the overview.
 for(const key of live)for(const h of SETTINGS_HOOKS[key].entry().hooks)for(const [,name] of h.command.matchAll(/\{(ASC_[A-Z_]+)-\}/g))assert.ok(text.includes(name),`${OVERVIEW} does not name ${name}, which the ${SETTINGS_HOOKS[key].name} hook reads`);
});

test('the overview stays about one page',()=>{
 assert.ok(bytes.length<=OVERVIEW_MAX_BYTES,`${OVERVIEW} is ${bytes.length} bytes (cap ${OVERVIEW_MAX_BYTES})`);
});

// The overview lives in the repository, not in the package: package.json `files` is a protected quality contract, and
// the page is for people deciding on or using ASC, who read it on GitHub. README (distributed) links it by its GitHub URL.
const OVERVIEW_URL=`https://github.com/techbeansjp-free/AGENTS.md/blob/main/${OVERVIEW}`;
test('the overview is reached from README by URL, its links resolve, it is not distributed, and no Agent entry links it',()=>{
 const inventory=new Set(JSON.parse(fs.readFileSync('src/runtime-files.json','utf8')));
 assert.ok(!inventory.has(OVERVIEW)&&inventory.has('README.md'));
 assert.ok(fs.readFileSync('README.md','utf8').split('\n').slice(0,5).join('\n').includes(`](${OVERVIEW_URL})`));
 for(const [,target] of text.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g)){
  const file=path.posix.normalize(path.posix.join('v05',target));
  assert.ok(fs.existsSync(file),`${target} does not exist`);
 }
 const entries=['AGENTS.md','CLAUDE.md'];
 const walk=dir=>{for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.posix.join(dir,e.name);if(e.isDirectory())walk(p);else if(p.endsWith('.md'))entries.push(p);}};
 walk('skills');
 for(const file of entries)if(fs.existsSync(file))assert.ok(!fs.readFileSync(file,'utf8').includes('OVERVIEW.md'),file);
 // Entries the code writes into a project: the generated 00_利用案内.md, the Host Skill entries (entryBytes), the
 // review agent definition and the CLAUDE.md read-trigger block.
 const source=fs.readFileSync('src/project-assets.mjs','utf8');
 const generated={
  '00_利用案内.md':/assets\.set\(prefix\+'00_利用案内\.md',Buffer\.from\(`([^`]*)`\)\)/.exec(source)?.[1],
  entryBytes:/\nfunction entryBytes\([\s\S]*?\n}\n/.exec(source)?.[0],
  reviewAgent:reviewAgentBytes().toString(),
  readTrigger:readTriggerText(),
 };
 for(const [name,body] of Object.entries(generated)){
  assert.ok(typeof body==='string'&&body.length>40,`cannot find the generated ${name} in src/project-assets.mjs`);
  assert.ok(!body.includes('OVERVIEW'),name);
 }
});
