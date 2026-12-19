import fs from 'node:fs';
import path from 'node:path';
let sequence=0;
// Explicitly model the Host recording hook output for tests of delivered-once behavior.
// Tests of absent/cancelled delivery use the real functions without this fixture.
export function deliveredNotice(fn,{object=false,prompt=false}={}){
 return (input,options={})=>{
  if(!input||Object.getOwnPropertyDescriptor(options,'stateDir')?.get)return fn(input,options);
  if(input.transcript_path||!options.stateDir||!fs.existsSync(path.dirname(options.stateDir)))return fn(input,options);
  const id=`fixture-${++sequence}`,file=path.join(path.dirname(options.stateDir),`delivery-${String(input.session_id)}-${String(input.agent_id??'main')}.jsonl`);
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
