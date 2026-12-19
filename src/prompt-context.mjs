/** #2179: a Claude Code UserPromptSubmit hook (advisory only: it never blocks a prompt) that gives the two rules that left
 * the entry before any command, when the user's prompt speaks of them (PROMPT_WORDS of src/rule-delivery.mjs):
 * the merge-grant rule (merge, release, permission...) and the model-selection rule (subagents, delegation...). The
 * agent must know the stages of a grant before it asks (one bundled question) or merges, and the model rule before its
 * first launch; a PreToolUse hook's text comes with the result of the call, too late for that call.
 * Each rule is given once per session, sharing its marker with the PreToolUse hook (onceGiven of src/edit-context.mjs:
 * a rule given here is not given again at `gh pr` or a launch, and the reverse), and again after compaction or /clear
 * (forgetGiven). A prompt the secret guard blocks (src/secret-guard.mjs) gives nothing and uses nothing up. A block the model already read whole in this session is left out (alreadyRead). Any error, a missing
 * session id or a prompt without the words gives no output and exit 0 (fail-open). ASC_PROMPT_CONTEXT=0 (or off, false,
 * no) turns it off for one person. Reads only the hook input, the packaged references, the marker directory and the
 * session's transcript; no Git, no network. */
import {readStdin,onceGiven,alreadyRead,defaultStateDir} from './edit-context.mjs';
import {switchedOff} from './external-change-guard.mjs';
import {ruleText,PROMPT_WORDS,promptWants} from './rule-delivery.mjs';
import {detectSecrets,secretGuardOff} from './secret-guard.mjs';

const MOMENT={
 'merge-grant':'mergeや許可に触れる入力に、このsessionで1回だけ示す。mergeの許可を求める・mergeする前に従う',
 'model-selection':'委譲に触れる入力に、このsessionで1回だけ示す。サブエージェントを起動する前に従う',
};
/** The hook output (a JSON string) for one prompt, or ''. */
export function promptContext(input,{stateDir=defaultStateDir(),packageRoot,env=process.env}={}){
 try{
  if(switchedOff(env.ASC_PROMPT_CONTEXT))return '';
  const prompt=input?.prompt,sid=input?.session_id;
  if(typeof prompt!=='string'||!prompt||typeof sid!=='string'||!sid)return '';
  // review r4 M2: a prompt the secret guard blocks never reaches the model, nor does this context: the rule is not used up.
  if(!secretGuardOff(env)&&detectSecrets(prompt).length)return '';
  const ids=Object.keys(PROMPT_WORDS).filter(id=>promptWants(id,prompt));
  if(!ids.length)return '';
  const once=onceGiven(input,stateDir);let read=null;
  const texts=[];
  for(const id of ids){
   if(once.given(id))continue;
   let text;try{text=ruleText(id,{moment:MOMENT[id],read:t=>(read??=alreadyRead(input,{stateDir}))(t),packageRoot});}catch{continue;}
   if(once(id,text,{delivered:!text})!==false&&text)texts.push(text);
  }
  return texts.length?JSON.stringify({hookSpecificOutput:{hookEventName:'UserPromptSubmit',additionalContext:texts.join('\n\n')}}):'';
 }catch{return '';}
}
/** The CLI entry (`prompt-context --hook`): never fails, never blocks. */
export async function runPromptContextHook(stream=process.stdin,options={}){
 try{const output=promptContext(JSON.parse(await readStdin(stream)),options);if(output)process.stdout.write(output+'\n');}
 catch{/* no context: the prompt goes on */}
}
