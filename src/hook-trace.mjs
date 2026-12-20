/**
 * (#2380 criterion 4) An opt-in record of ASC's hook decisions, so ASC's part in a turn can be told without the Host's
 * logs. ASC_HOOK_TRACE=1 (or on, true, yes) appends one JSON line per hook run to
 * <XDG_STATE_HOME, else ~/.local/state>/asc/hook-trace/<session>.jsonl;
 * an absolute path appends to that file. Unset or any other value: nothing is read, written or wrapped.
 *
 * A line holds identifiers and the kind of decision only (never the prompt, a file's content, a reason or a secret):
 * time, host, kind, event, session_id, turn_id, decision (block, deny, ask, inject, none or error) and ms.
 * Every failure here is swallowed: the trace never changes a hook's result.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {switchedOn} from './external-change-guard.mjs';

const uid=typeof process.getuid==='function'?process.getuid():null;
export const traceOn=value=>typeof value==='string'&&(switchedOn(value)||path.isAbsolute(value));

/** The file the line goes to, or null (off). A session id names the default file only when it is a plain file name. */
// The user's own state directory, not a shared temporary one: another local user could create the directory there first
// and so silence the trace (review 003-004 M1).
const stateHome=env=>typeof env.XDG_STATE_HOME==='string'&&path.isAbsolute(env.XDG_STATE_HOME)?env.XDG_STATE_HOME:path.join(os.homedir(),'.local','state');
export function traceFile(value,session,env=process.env){
 if(!traceOn(value))return null;
 if(path.isAbsolute(value))return value;
 const name=typeof session==='string'&&/^[A-Za-z0-9._-]{1,128}$/.test(session)&&!/^\.+$/.test(session)?session:'unknown';
 return path.join(stateHome(env),'asc','hook-trace',`${name}.jsonl`);
}

/** The decision a hook's stdout carries to the Host. */
export function classify(output){
 const text=String(output??'').trim();
 if(!text)return 'none';
 const kinds=text.split('\n').map(line=>{
  try{
   const value=JSON.parse(line);
   if(value?.decision==='block')return 'block';
   const permission=value?.hookSpecificOutput?.permissionDecision;
   if(['deny','ask'].includes(permission))return permission;
   return value?.hookSpecificOutput?.additionalContext||value?.systemMessage?'inject':'none';
  }catch{return 'inject';}
 });
 return ['block','deny','ask','inject'].find(kind=>kinds.includes(kind))??'none';
}

// The input of the running hook, given by the stdin readers (readHookInput, edit-context's readInput) while a trace is on.
let active=null;
/** Called by the hook input readers; keeps the first input only while a trace is active. */
export function noteHookInput(text){if(active&&active.input===undefined)active.input=text;}

const fields=input=>{
 if(typeof input==='string'){try{input=JSON.parse(input);}catch{input=null;}}
 return input&&typeof input==='object'?input:{};
};
const id=value=>typeof value==='string'?value.slice(0,200):null;

/** Append one line; never throws. */
export function writeTrace({env=process.env,host,kind,input,output,ms,decision}){
 try{
  const v=fields(input);
  const file=traceFile(env.ASC_HOOK_TRACE,v.session_id,env);
  if(!file)return;
  const line={time:new Date().toISOString(),host:v.asc_host==='codex'?'codex':host,kind,event:id(v.hook_event_name),
   session_id:id(v.session_id),turn_id:id(v.turn_id),decision:decision??classify(output),ms:Math.round(ms)};
  append(file,JSON.stringify(line)+'\n',{shared:!path.isAbsolute(env.ASC_HOOK_TRACE)});
 }catch{/* fail open */}
}

/**
 * Append without following a link and only to a file this user owns. The default directory is used only when this
 * user owns it and no one else can write it.
 */
function append(file,text,{shared}){
 const dir=path.dirname(file);
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 if(shared&&uid!==null){const st=fs.lstatSync(dir);if(!st.isDirectory()||st.uid!==uid||(st.mode&0o022))return;}
 // Where O_NOFOLLOW is missing (Windows), a link at the default file is refused before the open.
 if(shared){let st=null;try{st=fs.lstatSync(file);}catch(error){if(error?.code!=='ENOENT')return;}if(st&&!st.isFile())return;}
 // O_NONBLOCK: a FIFO with no reader fails at once instead of holding the hook (CodeRabbit on #2396).
 const {O_WRONLY,O_APPEND,O_CREAT,O_NOFOLLOW=0,O_NONBLOCK=0}=fs.constants;
 const fd=fs.openSync(file,O_WRONLY|O_APPEND|O_CREAT|O_NOFOLLOW|O_NONBLOCK,0o600);
 try{const st=fs.fstatSync(fd);if(st.isFile()&&(uid===null||st.uid===uid))fs.writeSync(fd,text);}
 finally{fs.closeSync(fd);}
}

/**
 * Start a trace around one hook run. Returns null when off (no wrapping, no I/O). On: returns wrap(write), which passes
 * every call through unchanged and keeps a copy of the output, and end(decision?), which writes the line once
 * (decision: the word for a run that gave no output, such as error).
 */
export function startTrace(kind,{env=process.env,host='claude'}={}){
 if(!traceOn(env.ASC_HOOK_TRACE))return null;
 const started=performance.now(),out=[],state={input:undefined};let ended=false;
 active=state;
 return {
  state,
  wrap:write=>function(chunk,...rest){try{out.push(String(chunk));}catch{/* keep the write */}return write.call(this,chunk,...rest);},
  end(decision,input){
   if(ended)return;ended=true;
   if(active===state)active=null;
   // What the Host got decides; error (or the caller's word) only when the hook gave nothing.
   let returned='none';try{returned=classify(out.join(''));}catch{/* none */}
   writeTrace({env,host,kind,input:input??state.input,ms:performance.now()-started,decision:returned!=='none'?returned:decision??'none'});
  },
 };
}

/**
 * The Claude Code entries (`asc-v05.mjs <kind> --hook`, the project launcher): trace the process's stdout and write the
 * line at exit. Returns the trace (or undefined) so a caller that swallows a failure can end it as error first.
 */
export function traceHookProcess(kind,{env=process.env,proc=process}={}){
 try{
  const trace=startTrace(kind,{env});
  if(!trace)return undefined;
  proc.stdout.write=trace.wrap(proc.stdout.write);
  proc.once('exit',code=>trace.end(code===0?undefined:'error'));
  return trace;
 }catch{return undefined;}
}
