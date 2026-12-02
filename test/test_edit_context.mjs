import {tempDir} from './helpers/temp-dir.mjs';
/**
 * #2028 C4: edit-context --hook gives the guidance section of the edited paths before an edit (Claude Code Edit/Write,
 * Codex apply_patch), once per section per session, nothing for ASC/Host files, and never blocks an edit.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {editContext,editedPaths} from '../src/edit-context.mjs';
import {startGuidance} from '../src/start-guidance.mjs';
const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
const ctx=out=>JSON.parse(out).hookSpecificOutput;

test('edited paths from Claude Code file_path and from a Codex patch, relative to cwd',()=>{
 assert.deepEqual(editedPaths({cwd:'/w',tool_input:{file_path:'/w/src/a.ts'}}),['src/a.ts']);
 assert.deepEqual(editedPaths({cwd:'/w',tool_input:{file_path:'/elsewhere/b.ts'}}),['/elsewhere/b.ts']);
 assert.deepEqual(editedPaths({cwd:'/w',tool_input:{command:'*** Begin Patch\n*** Add File: web/A.tsx\n+x\n*** Update File: ./docs/x.md\n*** Move to: docs/y.md\n*** End Patch'}}),['web/A.tsx','docs/x.md','docs/y.md']);
 assert.deepEqual(editedPaths({}),[]);
});

test('the section of the path once per session; a second section still comes; ASC/Host files and no session give nothing',t=>{
 const dir=tempDir('asc-edit-context-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const opts={stateDir:path.join(dir,'state')};
 const first=editContext({session_id:'s',cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/docs/db/tables.md'}},opts);
 assert.equal(first.section,'implementation');
 const c=ctx(first.output);assert.equal(c.hookEventName,'PreToolUse');assert(c.additionalContext.endsWith(startGuidance(['docs/db/tables.md']).text));
 assert(Buffer.byteLength(first.output)<=3400);
 assert.equal(editContext({session_id:'s',cwd:'/w',tool_input:{file_path:'/w/bin/x.mjs'}},opts).output,'','same section, same session: once');
 assert.equal(editContext({session_id:'s',cwd:'/w',tool_input:{command:'*** Begin Patch\n*** Update File: web/A.tsx\n*** End Patch'}},opts).section,'boundary');
 assert.equal(editContext({session_id:'s2',cwd:'/w',tool_input:{file_path:'/w/bin/x.mjs'}},opts).section,'implementation','another session gets it again');
 for(const p of ['.agent-skill-chain/skills/asc/SKILL.md','.claude/settings.json','.agents/skills/asc/SKILL.md','.codex/hooks.json'])
  assert.equal(editContext({session_id:'s3',cwd:'/w',tool_input:{file_path:`/w/${p}`}},opts).output,'',p);
 assert.equal(editContext({cwd:'/w',tool_input:{file_path:'/w/src/a.ts'}},opts).output,'','no session id: nothing');
 assert.equal(editContext({session_id:'s4',cwd:'/w',tool_input:{}},opts).output,'');
});

test('CLI: bad or empty input gives no output and exit 0 (the edit is never blocked)',()=>{
 for(const input of ['','not json','{"session_id":"x"}']){
  const r=spawnSync(process.execPath,[cli,'edit-context','--hook'],{encoding:'utf8',input});
  assert.equal(r.status,0);assert.equal(r.stdout,'');
 }
 assert.notEqual(spawnSync(process.execPath,[cli,'edit-context'],{encoding:'utf8'}).status,0);
});

test('review fixes: ASC/Host files at any depth give nothing; a path outside cwd is shown by its name only; the state directory must be the user\'s own',t=>{
 const dir=tempDir('asc-edit-context-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const opts={stateDir:path.join(dir,'state')};
 assert.equal(editContext({session_id:'d',cwd:'/w',tool_input:{file_path:'/w/.worktrees/x/.agent-skill-chain/skills/asc/SKILL.md'}},opts).output,'');
 const out=editContext({session_id:'o',cwd:'/w',tool_input:{file_path:'/Users/someone/private/notes.ts'}},opts).output;
 assert(out&&!out.includes('/Users/someone'),'no absolute path outside cwd');assert(ctx(out).additionalContext.includes('notes.ts'));
 const link=path.join(dir,'link');fs.mkdirSync(path.join(dir,'real'));fs.symlinkSync(path.join(dir,'real'),link);
 assert.throws(()=>editContext({session_id:'l',cwd:'/w',tool_input:{file_path:'/w/bin/x.mjs'}},{stateDir:link}),/own directory/);
});

test('CLI: a valid input gives the section once (a temp TMPDIR), then nothing in the same session',t=>{
 const dir=tempDir('asc-edit-context-cli-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const input=JSON.stringify({session_id:'cli',cwd:'/w',hook_event_name:'PreToolUse',tool_name:'Write',tool_input:{file_path:'/w/bin/count.mjs'}});
 const env={...process.env,TMPDIR:dir};
 const r=spawnSync(process.execPath,[cli,'edit-context','--hook'],{encoding:'utf8',input,env});
 assert.equal(r.status,0);assert.equal(ctx(r.stdout).hookEventName,'PreToolUse');assert.match(ctx(r.stdout).additionalContext,/^ASCの案内（skills\/asc\/references\/implementation\.md#/);
 const again=spawnSync(process.execPath,[cli,'edit-context','--hook'],{encoding:'utf8',input,env});
 assert.equal(again.status,0);assert.equal(again.stdout,'');
});
