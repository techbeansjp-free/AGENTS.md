/** Adapt the ASC hooks to Codex's native tool event protocol. */
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {preToolUse} from './edit-context.mjs';
import {specCheckHookOutput} from './spec-check.mjs';
import {readHookInput} from './resume-context.mjs';

const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));

function edits(input){
 if(input.tool_name==='Bash')return typeof input.tool_input?.command==='string'&&typeof input.cwd==='string'?[input]:[];
 if(input.tool_name!=='apply_patch'||typeof input.tool_input?.command!=='string')return [];
 const patch=input.tool_input.command;
 const files=[...patch.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm)].map(match=>match[1]);
 files.push(...[...patch.matchAll(/^\*\*\* Move to: (.+)$/gm)].map(match=>match[1]));
 return [...new Set(files)].map(file_path=>({...input,tool_name:'Edit',tool_input:{file_path,new_string:patch}}));
}

/** Codex cannot ask through PreToolUse. An ask must stop the pending call; never silently treat it as permission. */
export function codexToolHook(input,{edit=preToolUse,spec=specCheckHookOutput}={}){
 const event=input?.hook_event_name;
 const outputs=edits(input).map(item=>event==='PreToolUse'?edit(item):spec(item,{projectDir:input.cwd})).filter(Boolean).map(text=>JSON.parse(text).hookSpecificOutput).filter(Boolean);
 const decision=outputs.find(output=>['deny','ask'].includes(output.permissionDecision));
 if(decision)return {hookSpecificOutput:{hookEventName:event,permissionDecision:'deny',permissionDecisionReason:decision.permissionDecisionReason+(decision.permissionDecision==='ask'?' Codex does not support a hook permission prompt. Ask the owner to run the confirmed operation in their own terminal.':'')}};
 const context=[...new Set(outputs.map(output=>output.additionalContext).filter(Boolean))].join('\n\n');
 if(context)return {hookSpecificOutput:{hookEventName:event,additionalContext:context}};
 return null;
}

const EVENTS={'edit-context':'PreToolUse','spec-check':'PostToolUse','resume-context':'SessionStart','secret-guard':'UserPromptSubmit','prompt-context':'UserPromptSubmit','delegation-stop':'Stop'};
export async function runCodexHook(kind,stream=process.stdin,write=text=>process.stdout.write(text)){
 try{
  const raw=JSON.parse(await readHookInput(stream,{untilJson:true}));
  const input=raw&&{...raw,asc_host:'codex'};
  if(!input||!Object.hasOwn(EVENTS,kind)||input.hook_event_name!==EVENTS[kind])return;
  if(kind==='edit-context'||kind==='spec-check'){
   const result=codexToolHook(input);
   if(result)write(JSON.stringify(result)+'\n');
   return;
  }
  const child=spawnSync(process.execPath,[cli,kind,'--hook'],{input:JSON.stringify(input),encoding:'utf8',timeout:25000,maxBuffer:1024*1024});
  if(child.status===0&&child.stdout)write(child.stdout);
 }catch{/* A hook failure does not block unrelated work. */}
}
if(process.argv[2]&&Object.hasOwn(EVENTS,process.argv[2]))await runCodexHook(process.argv[2]);
