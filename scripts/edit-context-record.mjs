#!/usr/bin/env node
/**
 * A Claude Code PreToolUse hook for this repository's own sessions, record only. Development only: not in the
 * distributed package (package.json "files"), and registered only by the owner in this repository's .claude/settings.json
 * (git-ignored), so users' ASC is not affected. It gives the hook input to the distributed `edit-context --hook` of this
 * checkout and records its decision, one JSON line per call, but returns nothing to the Host: it never asks, denies or adds
 * context, so it does not stop twice with this repository's own hooks. The record holds the commands: it is written to
 * .claude/edit-context-record.jsonl (git-ignored; ASC_EDIT_RECORD_FILE changes it) and never committed.
 * ASC_RECORD_ASC_ROOT names another checkout whose bin/asc-v05.mjs decides (the real-Host check uses it).
 * Read the record with: jq -c 'select(.decision!="pass" and .decision!="context")' .claude/edit-context-record.jsonl
 */
import {spawnSync} from 'node:child_process';
import {readFileSync,appendFileSync,mkdirSync} from 'node:fs';
import path from 'node:path';
const root=process.env.CLAUDE_PROJECT_DIR||process.cwd();
const log=process.env.ASC_EDIT_RECORD_FILE||path.join(root,'.claude','edit-context-record.jsonl');
let text='';try{text=readFileSync(0,'utf8');}catch{/* no input */}
try{
 const r=spawnSync(process.execPath,[path.join(process.env.ASC_RECORD_ASC_ROOT||root,'bin','asc-v05.mjs'),'edit-context','--hook'],{input:text,encoding:'utf8',timeout:9000,cwd:root});
 let input={};try{input=JSON.parse(text);}catch{/* unreadable input: recorded as such */}
 let out=null;try{out=r.stdout.trim()?JSON.parse(r.stdout):null;}catch{out={unparsed:true};}
 const h=out?.hookSpecificOutput;
 mkdirSync(path.dirname(log),{recursive:true});
 appendFileSync(log,JSON.stringify({at:new Date().toISOString(),session:input.session_id??null,tool:input.tool_name??null,
  command:typeof input.tool_input?.command==='string'?input.tool_input.command.slice(0,2000):null,
  decision:h?.permissionDecision??(h?.additionalContext?'context':'pass'),reason:(h?.permissionDecisionReason??'').slice(0,300),
  exit:r.status,error:r.error?.code??null})+'\n');
}catch{/* a record that fails is no reason to stop the call */}
process.exit(0);
