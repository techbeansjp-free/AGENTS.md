/** Notices stay pending until matching model-visible text proves delivery. Missing or
 * inconclusive transcript evidence is unknown: ordinary guidance may be shown again;
 * safety-sensitive rules require Host confirmation. Explicit cancellation permits retry.
 * Atomic publication prevents concurrent readers from observing incomplete markers. */
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';

const ID=/^[\w-]{1,200}$/,PROBE=80,TAIL=2<<20,CLOCK_SLACK=1000;
export const validNoticeId=value=>typeof value==='string'&&ID.test(value);
// Absence denotes the main thread. A present invalid identifier never denotes it.
export function noticeThread(input){
 if(input===null||typeof input!=='object'||!('agent_id' in input))return {valid:true,agentId:null};
 return validNoticeId(input.agent_id)?{valid:true,agentId:input.agent_id}:{valid:false,agentId:null};
}
export function validNoticeContext(input,{requireTool=false}={}){
 return validNoticeId(input?.session_id)&&noticeThread(input).valid&&
  (!(requireTool||'tool_use_id' in input)||validNoticeId(input.tool_use_id));
}
// The probe of a notice: the start of its own text (one line at most), which the output that gives it holds verbatim.
export const probeOf=text=>typeof text==='string'?text.split('\n').find(l=>l.trim())?.slice(0,PROBE)??'':'';
const toolOf=input=>validNoticeId(input?.tool_use_id)?input.tool_use_id:'';
/** The content of a marker made by the hook of `input` for a notice whose text starts with `text`. A plain tool_use_id
 * Every new notice is pending, including Hosts without a readable transcript. */
export function pendingContent(input,text){
 const tool=toolOf(input);
 return JSON.stringify({pending:tool,at:Date.now(),generation:randomUUID(),probe:probeOf(text)});
}
// Publish the fully written notice under its final name in one exclusive operation. A concurrent reader can
// only observe an absent marker or the complete content, never a marker still being written.
function publishComplete(file,content){
 const staging=path.join(path.dirname(file),`.notice-${randomUUID()}`);
 const fd=fs.openSync(staging,'wx',0o600);
 try{
  try{fs.writeFileSync(fd,content);}finally{fs.closeSync(fd);}
  fs.linkSync(staging,file);
 }finally{try{fs.unlinkSync(staging);}catch{/* the published marker is already complete */}}
}
// Every writer/remover uses the same short critical section. A crashed owner leaves
// an unavailable lock: never infer delivery or automatically delete another owner's lock.
export function withNoticeLock(file,action,receipt={}){
 receipt.releaseFailed=false;
 const lock=file+'.notice-lock';
 for(let attempt=0;attempt<9;attempt++){
  try{publishComplete(lock,JSON.stringify({pid:process.pid,owner:randomUUID(),at:Date.now()}));break;}
  catch(error){
   if(error?.code!=='EEXIST')throw error;
   if(attempt===8){const busy=new Error('notice record is busy or interrupted; confirmation is required');busy.code='EBUSY';throw busy;}
   Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,5);
  }
 }
 let value,actionError,actionFailed=false;
 try{value=action();}catch(error){actionFailed=true;actionError=error;}
 try{fs.unlinkSync(lock);}catch(releaseError){
  const error=actionFailed?actionError:releaseError;
  receipt.releaseFailed=true;
  throw error;
 }
 if(actionFailed)throw actionError;
 return value;
}
// Ownership is diagnostic only: dead/unknown owners require confirmation, never auto-reaping.
function lockedState(file){
 try{
  const owner=JSON.parse(fs.readFileSync(file+'.notice-lock','utf8'));
  if(!Number.isSafeInteger(owner.pid)||owner.pid<1||!Number.isFinite(owner.at)||Date.now()-owner.at>1000||owner.at>Date.now()+1000)return 'unknown';
  try{process.kill(owner.pid,0);return 'pending';}catch(error){return error?.code==='EPERM'?'pending':'unknown';}
 }catch(error){return error?.code==='ENOENT'?null:'unknown';}
}
const publicationFailures=new WeakMap();
// Publication outcome belongs to this invocation, not the liveness of a leftover own lock.
export const publicationOutcome=error=>error&&typeof error==='object'?publicationFailures.get(error)??null:null;
export function publishNotice(file,content){
 let outcome='not-attempted';const receipt={};
 try{return withNoticeLock(file,()=>{
  try{publishComplete(file,content);outcome='published';}
  catch(error){outcome=error?.code==='EEXIST'?'conflict':'failed';throw error;}
 },receipt);}catch(error){if(error&&typeof error==='object')publicationFailures.set(error,{state:outcome,releaseFailed:receipt.releaseFailed===true});throw error;}
}

/** Decode notice markers. Legacy, malformed, and unreadable markers are unverified. */
export function readMarker(file){
 let raw;try{raw=fs.readFileSync(file,'utf8');}catch(e){return e?.code==='ENOENT'?null:{tool:'',pending:false,unverified:true,raw:null};}
 if(!raw.startsWith('{'))return {tool:ID.test(raw)?raw:'',pending:false,unverified:true,raw};
 try{
  const m=JSON.parse(raw);
  if(m?.fact===true)return {tool:'',pending:false,fact:true,raw};
  if(typeof m?.delivered==='string')return {tool:ID.test(m.delivered)?m.delivered:'',pending:false,raw};
  if(typeof m?.pending==='string'&&Number.isFinite(m.at)&&typeof m.probe==='string')return {tool:ID.test(m.pending)?m.pending:'',pending:true,at:m.at,probe:m.probe,raw};
 }catch{/* malformed: unverified */}
 return {tool:'',pending:false,unverified:true,raw};
}
// The end of the transcript, cached for the hook's process (one read for every marker a call checks): {lines, cut} (cut:
// the file is longer than the part read), or null.
let cache=null;
function tailLines(file){
 try{
  const st=fs.statSync(file);
  if(!st.isFile())return null;
  const key=`${file}\0${st.size}\0${st.mtimeMs}`;
  if(cache?.key===key)return cache.tail;
  const fd=fs.openSync(file,'r');let raw;
  try{const from=Math.max(0,st.size-TAIL),buf=Buffer.alloc(st.size-from);fs.readSync(fd,buf,0,buf.length,from);raw=buf.toString('utf8');}finally{fs.closeSync(fd);}
  cache={key,tail:{lines:raw.split('\n'),cut:st.size>TAIL}};
  return cache.tail;
 }catch{return null;}
}
const texts=c=>typeof c==='string'?[c]:Array.isArray(c)?c.flatMap(x=>typeof x==='string'?[x]:typeof x?.text==='string'?[x.text]:typeof x?.content==='string'?[x.content]:[]):[];
const holds=(c,probe)=>texts(c).some(t=>t.includes(probe));
const time=r=>{const t=Date.parse(r?.timestamp);return Number.isFinite(t)?t:null;};
/** Match model-visible notice text to its call. Cancellation is lost; completed or
 * truncated records without proof are unknown; a call still running is pending. */
export function deliveryOf(lines,m,{cut=false}={}){
 // The transcript is only appended to: when the first record of the part read (its first line may be cut) is not later
 // than the marker, the part holds every record written since the marker, as the whole file would (review M1 of the
 // third initial review: a call cancelled in a long transcript was taken as unknown, so as delivered).
 if(cut&&m.tool){for(const line of lines){let r;try{r=JSON.parse(line);}catch{continue;}const t=time(r);if(t===null)continue;if(t<=m.at)cut=false;break;}}
 let cancelled=false,seen=false,finished=false,later=false;
 for(const line of lines){
  // The text only narrows the lines read; a record is the call's own only by its ids (CodeRabbit: a result that quotes
  // the id is another call's).
  if(m.tool?!(line.includes(m.tool)||(!later&&line.includes('tool_result'))):!(line.includes('UserPromptSubmit')||line.includes('"assistant"')))continue;
  let r;try{r=JSON.parse(line);}catch{continue;}
  if(r?.type==='attachment'){
   const a=r.attachment;
   const mine=m.tool?a?.toolUseID===m.tool:a?.hookEvent==='UserPromptSubmit'&&(time(r)??0)>=m.at-CLOCK_SLACK;
   if(!mine)continue;
   if(m.tool)seen=true;
   if(a.type==='hook_additional_context'&&m.probe&&holds(a.content,m.probe))return 'delivered';
   if(a.type==='hook_cancelled')cancelled=true;
  }else if(m.tool&&r?.type==='user'&&Array.isArray(r.message?.content)){
   for(const b of r.message.content){
    if(b?.type!=='tool_result')continue;
    if(b.tool_use_id!==m.tool){
     // Another call's result written after the marker (review M1).
     if((time(r)??0)>m.at)later=true;
     continue;
    }
    seen=true;
    if(m.probe&&holds(b.content,m.probe))return 'delivered';
    finished=true;
   }
  }else if(r?.type==='assistant'){
   if(m.tool){if(Array.isArray(r.message?.content)&&r.message.content.some(b=>b?.type==='tool_use'&&b.id===m.tool))seen=true;}
   else if((time(r)??0)>m.at)finished=true;
  }
 }
 // A cancellation is lost whatever was read. The call never recorded is inferred only from the whole file (CodeRabbit:
 // in a cut tail its records may be before the part read).
 if(cancelled||(m.tool&&!seen&&later&&!cut))return 'lost';
 // Prompt hooks and completed calls without matching notice text remain unconfirmed.
 if(!m.tool||finished)return 'unknown';
 return cut&&!seen?'unknown':'pending';
}
/** Codex's rollout records model-visible outputs differently from Claude's transcript.
 * A matching call output or trusted developer-context message must contain the notice itself. */
export function codexDeliveryOf(lines,m,{cut=false}={}){
 let finished=false,callSeen=false,callAt=null,callResponseEnd=null,laterBoundary=null,progressed=false,unrecordedProgress=false;
 for(const line of lines){
  let record;try{record=JSON.parse(line);}catch{continue;}
  const item=record?.payload,observedAt=time(record),after=observedAt!==null&&observedAt>m.at;
  if(record?.type==='event_msg'){
   // A completed or aborted turn after the notice is unconfirmed, never delivery proof.
   if(after&&['task_complete','turn_aborted'].includes(item?.type))progressed=true;
   if(item?.type==='raw_response_completed'&&observedAt!==null){
    // For a known call, the end of its issuing response alone is not enough: parallel calls can still be running.
    if(after&&(!m.tool||callResponseEnd!==null&&observedAt>callResponseEnd))progressed=true;
    if(after){
     if(laterBoundary!==null&&observedAt>laterBoundary)unrecordedProgress=true;
     laterBoundary=Math.max(laterBoundary??observedAt,observedAt);
    }
    if(callSeen&&callResponseEnd===null&&(callAt===null||observedAt>=callAt))callResponseEnd=observedAt;
   }
   continue;
  }
  if(record?.type!=='response_item')continue;
  if(m.tool&&['function_call','custom_tool_call'].includes(item?.type)&&item.call_id===m.tool){callSeen=true;callAt??=observedAt;}
  if((observedAt??0)<m.at-CLOCK_SLACK)continue;
  if(['function_call_output','custom_tool_call_output'].includes(item?.type)){
   if(m.tool&&item.call_id===m.tool){
    if(m.probe&&holds(item.output,m.probe))return 'delivered';
    finished=true;
   }else if(typeof item.call_id==='string'&&item.call_id&&laterBoundary!==null&&after&&observedAt>laterBoundary)unrecordedProgress=true;
  }
  // Hook context is supplied to the model as developer context; user text is not evidence.
  if(item?.type==='message'&&item.role==='developer'&&m.probe&&holds(item.content,m.probe))return 'delivered';
 }
 // When no matching call is recorded, completed progress followed by another result gives uncertainty,
 // not delivery. Preserve pending for a known live call with only its issuing response and sibling results.
 return finished?'lost':cut||progressed||!callSeen&&unrecordedProgress?'unknown':'pending';
}

/** Compare and retire a generation without taking any other generation off its public name.
 * The boolean records retirement; receipt separately records lock-release failure.
 * Callers always re-read state before claiming a notice. */
export function removeIfSame(file,raw,receipt={}){
 let removed=false;
 try{withNoticeLock(file,()=>{
  if(raw===null||fs.readFileSync(file,'utf8')!==raw)return;
  fs.unlinkSync(file);removed=true;
 },receipt);}catch{/* Preserve actual retirement even if releasing its lock failed. */}
 receipt.removed=removed;
 return removed;
}
/** The state of the notice marker `file` for the hook of `input`: 'none' (not given, or lost: the lost marker is
 * removed so that this call may give it again), 'delivered', 'unknown' (unconfirmed), or
 * 'pending' (the giving call may still be running). transcript: the absolute path of the transcript holding the calls of this thread. */
export function noticeState(file,input,transcript,m=readMarker(file),recovery={}){
 // Record uncertainty from locking/generation checks never authorizes retiring a payload.
 // Only uncertainty established from this observed payload's delivery evidence can do so.
 recovery.canRetire=false;
 recovery.releaseFailed=false;
 const lockState=lockedState(file);
 if(lockState!==null)return lockState;
 if(!m)return 'none';
 const currentState=state=>{
  const validate=()=>withNoticeLock(file,()=>readMarker(file)?.raw===m.raw?state:'unknown',recovery);
  try{return validate();}catch{
   if(recovery.releaseFailed)return 'unknown';
   const locked=lockedState(file);
   if(locked!==null)return locked;
   // A normal release raced with observation. Revalidate, never use the old snapshot as proof.
   try{return validate();}catch{return 'unknown';}
  }
 };
 if(m.unverified){recovery.canRetire=m.raw!==null;return 'unknown';}
 if(!m.pending)return currentState('delivered');
 const proof=file+'-proof-'+createHash('sha256').update(m.raw).digest('hex');
 try{if(fs.readFileSync(proof,'utf8')===m.raw)return currentState('delivered');}catch{/* not proved */}
 if(m.tool&&m.tool===toolOf(input))return currentState('pending');
 const tail=typeof transcript==='string'&&path.isAbsolute(transcript)?tailLines(transcript):null;
 // Lack of readable evidence never implies delivery. Callers choose advisory retry or Host confirmation.
 // #2380 D4: noTranscript says the Host gave no transcript at all (Codex: transcript_path null), so no later call can
 // read a delivery either: an advisory caller gives the notice once per session instead of on every call.
 if(!tail){recovery.canRetire=true;recovery.noTranscript=!(typeof transcript==='string'&&path.isAbsolute(transcript))&&m.pending===true;return 'unknown';}
 const d=input?.asc_host==='codex'?codexDeliveryOf(tail.lines,m,{cut:tail.cut}):deliveryOf(tail.lines,m,{cut:tail.cut});
 if(d==='unknown'){recovery.canRetire=true;return 'unknown';}
 if(d==='delivered'){try{publishNotice(proof,m.raw);}catch{/* proof is tied only to the observed generation */}return currentState('delivered');}
 if(d==='lost'){
  // Removed only while it is still the marker read (another hook may have made a new one since).
  removeIfSame(file,m.raw,recovery);
  if(recovery.releaseFailed)return 'unknown';
  return readMarker(file)?'unknown':'none';
 }
 return currentState('pending');
}
