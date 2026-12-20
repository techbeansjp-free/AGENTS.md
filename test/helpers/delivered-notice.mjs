import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {tempDir} from './temp-dir.mjs';
let sequence=0,transcriptRoot;
function transcriptFor(stateDir,input){
 // A fresh process directory prevents reused fixture call IDs from matching a
 // previous process. A separate scoped key keeps sibling state directories and
 // subagents isolated while retaining proof for subsequent calls in that scope.
 if(!transcriptRoot){
  transcriptRoot=tempDir('asc-delivered-notice-');
  process.once('exit',()=>fs.rmSync(transcriptRoot,{recursive:true,force:true}));
 }
 const key=createHash('sha256').update(JSON.stringify([path.resolve(stateDir),input.session_id??null,input.agent_id??null])).digest('hex');
 return path.join(transcriptRoot,`${key}.jsonl`);
}
// Explicitly model the Host recording hook output for tests of delivered-once behavior.
// Tests of absent/cancelled delivery use the real functions without this fixture.
export function deliveredNotice(fn,{object=false,prompt=false}={}){
 return (input,options={})=>{
  if(!input||Object.getOwnPropertyDescriptor(options,'stateDir')?.get)return fn(input,options);
  if(input.transcript_path||!options.stateDir||!fs.existsSync(path.dirname(options.stateDir)))return fn(input,options);
  const id=`fixture-${++sequence}`,file=transcriptFor(options.stateDir,input);
  if(!fs.existsSync(file))fs.writeFileSync(file,'');
  const call={...input,transcript_path:file,tool_use_id:id,...(input.agent_id?{agent_transcript_path:file}:{}),...(prompt?{hook_event_name:'UserPromptSubmit'}:{})};
  const result=fn(call,options),output=object?result.output:result;
  if(output){
   const hook=JSON.parse(output).hookSpecificOutput,text=[hook.additionalContext,hook.permissionDecisionReason].filter(Boolean).join('\n');
   if(text)fs.appendFileSync(file,JSON.stringify({type:'attachment',timestamp:new Date().toISOString(),attachment:{type:'hook_additional_context',toolUseID:id,hookEvent:prompt?'UserPromptSubmit':'PreToolUse',content:[text]}})+'\n');
  }
  return result;
 };
}
