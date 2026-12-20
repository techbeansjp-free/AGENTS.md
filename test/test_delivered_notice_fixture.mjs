import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tempDir} from './helpers/temp-dir.mjs';
import {deliveredNotice} from './helpers/delivered-notice.mjs';

test('delivered-notice fixtures share proof only for the same state directory, session and agent',t=>{
 const root=tempDir('asc-delivery-fixture-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const first=path.join(root,'state-a'),second=path.join(root,'state-b');
 const seen=[];
 const deliver=deliveredNotice(input=>{
  seen.push(input.transcript_path);
  return JSON.stringify({hookSpecificOutput:{additionalContext:input.noticeText}});
 });
 const call=(stateDir,noticeText,session_id='same',agent_id)=>deliver({session_id,agent_id,noticeText},{stateDir});
 call(first,'first delivery');call(second,'different state delivery');call(first,'second delivery');
 call(first,'different session','other');call(first,'different agent','same','worker');
 assert.equal(seen[0],seen[2],'same scope shares its delivered context');
 assert.equal(new Set(seen).size,4,'different state directories, sessions and agents never share a transcript');
 const contents=file=>fs.readFileSync(file,'utf8').trim().split('\n').map(line=>JSON.parse(line).attachment.content[0]);
 assert.deepEqual(contents(seen[0]),['first delivery','second delivery']);
 assert.deepEqual(contents(seen[1]),['different state delivery']);
 assert.deepEqual(contents(seen[3]),['different session']);
 assert.deepEqual(contents(seen[4]),['different agent']);
});
