/** #2325: a once-per-session notice (a section of the edit guidance, a rule) counts as given only when the session's
 * transcript shows that it reached the model. The Host cancels a hook at its timeout (10 seconds) even when the hook
 * has written its output already (seen once on Claude Code 2.1.337 under load: the Bash ran, the text was lost), so
 * neither the order "mark, then print" nor "print, then mark" makes the marker true. The marker is made in two steps:
 * - pending: the hook that gives the notice makes the marker (exclusive create, as before: of concurrent hooks only one
 *   gives it) holding the tool_use_id of its call (none for a prompt), the time and a short probe of the notice's text;
 * - delivered: a later hook reads the transcript (the records of that call) and finds the probe in what reached the
 *   model: the hook's additional context (an attachment of type hook_additional_context with that toolUseID) or the
 *   result of the call (a refusal's reason is the tool_result's text). The marker is then rewritten as delivered.
 * When the call's records show that its output did not arrive (the Host's hook_cancelled for it, or the call never
 * recorded while a later call's result is) the notice is lost: the marker is removed and the next call gives the
 * notice again (deliveryOf). A result without the text and without a cancellation counts as delivered. While neither shows
 * (the call is still running, or its records are not written yet) the marker stays pending: a guidance section is not
 * given twice in the meantime, and a gated rule (merge, model selection) does not let a call through on it.
 * A marker without a call (a prompt hook) is matched by the probe in a UserPromptSubmit hook's additional context
 * written after it; a cancelled prompt hook after it means lost; anything else counts as delivered (never pending).
 * Where no transcript can be read (a Host without transcript_path, or a missing file) the delivery cannot be checked:
 * the marker counts as delivered, as before #2325 (a check that can never succeed would give the notice, or refuse a
 * gated call, at every call). Lengthening the hook's timeout is not the fix (completion criterion 4).
 * Reads only the marker file and the end of the transcript (TAIL bytes); never throws. */
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

const ID=/^[\w-]{1,200}$/,PROBE=80,TAIL=2<<20,CLOCK_SLACK=1000;
// The probe of a notice: the start of its own text (one line at most), which the output that gives it holds verbatim.
export const probeOf=text=>typeof text==='string'?text.split('\n').find(l=>l.trim())?.slice(0,PROBE)??'':'';
const toolOf=input=>typeof input?.tool_use_id==='string'&&ID.test(input.tool_use_id)?input.tool_use_id:'';
const transcriptOf=input=>typeof input?.transcript_path==='string'&&path.isAbsolute(input.transcript_path);
/** The content of a marker made by the hook of `input` for a notice whose text starts with `text`. A plain tool_use_id
 * (or nothing) is a delivered marker, as before #2325: written when the delivery could never be checked (no transcript,
 * or a tool hook without its call's id). */
export function pendingContent(input,text){
 const tool=toolOf(input);
 if(input?.asc_host!=='codex'&&(!transcriptOf(input)||(!tool&&input?.hook_event_name!=='UserPromptSubmit')))return tool;
 return JSON.stringify({pending:tool,at:Date.now(),probe:probeOf(text)});
}
// Publish the fully written notice under its final name in one exclusive operation. A concurrent reader can
// only observe an absent marker or the complete content, never a marker still being written.
export function publishNotice(file,content){
 const staging=path.join(path.dirname(file),`.notice-${randomUUID()}`);
 const fd=fs.openSync(staging,'wx',0o600);
 try{
  try{fs.writeFileSync(fd,content);}finally{fs.closeSync(fd);}
  fs.linkSync(staging,file);
 }finally{try{fs.unlinkSync(staging);}catch{/* the published marker is already complete */}}
}
const deliveredContent=m=>JSON.stringify({delivered:m.tool});
/** null (no marker) | {tool, pending, at, probe, raw}. A marker of another form (an empty file, a tool_use_id, a mark of
 * the work) counts as delivered. */
export function readMarker(file){
 let raw;try{raw=fs.readFileSync(file,'utf8');}catch(e){return e?.code==='ENOENT'?null:{tool:'',pending:false,raw:null};}
 if(!raw.startsWith('{'))return {tool:ID.test(raw)?raw:'',pending:false,raw};
 try{
  const m=JSON.parse(raw);
  if(typeof m?.delivered==='string')return {tool:ID.test(m.delivered)?m.delivered:'',pending:false,raw};
  if(typeof m?.pending==='string'&&Number.isFinite(m.at)&&typeof m.probe==='string')return {tool:ID.test(m.pending)?m.pending:'',pending:true,at:m.at,probe:m.probe,raw};
 }catch{/* not ours: as delivered */}
 return {tool:'',pending:false,raw};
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
/** 'delivered' | 'lost' | 'pending' | 'unknown' for a pending marker m, read from the transcript's lines.
 * Lost only on a record that the output did not arrive (review M2: a Host that records no hook context must not get the
 * notice again at every call): the Host's hook_cancelled for that call (for a prompt: a cancelled prompt hook after the
 * marker), or the call never recorded while a later call's result is (review M1: the Host quit during the hook; the
 * records of a response are written before any result of it, so a result after the marker means the call's own
 * records were due). A call whose result is in without the text and without a cancellation counts as delivered (the
 * text may be recorded in another form): as before #2325. 'unknown': the marker's call is not in the lines, nothing
 * shows it lost, and they are only the end of the file (cut): its records may be before them. */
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
   if(a.type==='hook_additional_context'&&(!m.probe||holds(a.content,m.probe)))return 'delivered';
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
 // A prompt's rule (no call): only a cancelled prompt hook after it shows it lost. The prompt hook's records may not be
 // written yet at the first call of the response (or carry no timestamp), and a pending rule would refuse that call
 // with the wrong reason (review M1 of the restarted review): delivered, as before #2325.
 if(!m.tool)return 'delivered';
 if(finished)return 'delivered';
 return cut&&!seen?'unknown':'pending';
}
/** Codex's rollout records model-visible outputs differently from Claude's transcript.
 * A matching call output or trusted developer-context message must contain the notice itself. */
export function codexDeliveryOf(lines,m,{cut=false}={}){
 let finished=false;
 for(const line of lines){
  let record;try{record=JSON.parse(line);}catch{continue;}
  if(record?.type!=='response_item'||(time(record)??0)<m.at-CLOCK_SLACK)continue;
  const item=record.payload;
  if(m.tool&&['function_call_output','custom_tool_call_output'].includes(item?.type)&&item.call_id===m.tool){
   if(m.probe&&holds(item.output,m.probe))return 'delivered';
   finished=true;
  }
  // Hook context is supplied to the model as developer context; user text is not evidence.
  if(item?.type==='message'&&item.role==='developer'&&m.probe&&holds(item.content,m.probe))return 'delivered';
 }
 return finished?'lost':cut?'unknown':'pending';
}

/** Removes the marker `file` only while it holds `raw` (CodeRabbit: a concurrent hook may have made a new one since the
 * read). The marker is taken aside by an atomic rename first; one that is not the marker read is put back unless a newer
 * one took its place meanwhile (a link never replaces a file). Never throws. */
export function removeIfSame(file,raw){
 const aside=`${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.lost`;
 try{fs.renameSync(file,aside);}catch{return;}
 try{
  if(fs.readFileSync(aside,'utf8')!==raw){try{fs.linkSync(aside,file);}catch{/* a newer marker is there: it stays */}}
 }catch{/* unreadable: removed */}
 try{fs.unlinkSync(aside);}catch{/* gone */}
}
/** The state of the notice marker `file` for the hook of `input`: 'none' (not given, or lost: the lost marker is
 * removed so that this call may give it again), 'delivered', or 'pending' (given by a call whose result is not known
 * yet, this call included). transcript: the absolute path of the transcript holding the calls of this thread. */
export function noticeState(file,input,transcript){
 const m=readMarker(file);
 if(!m)return 'none';
 if(!m.pending)return 'delivered';
 if(m.tool&&m.tool===toolOf(input))return 'pending';
 const tail=typeof transcript==='string'&&path.isAbsolute(transcript)?tailLines(transcript):null;
 // Not checkable (no transcript, or the call's records out of the part read): as before #2325. A gated rule pending for
 // ever would refuse every later call.
 if(!tail)return 'delivered';
 const d=input?.asc_host==='codex'?codexDeliveryOf(tail.lines,m,{cut:tail.cut}):deliveryOf(tail.lines,m,{cut:tail.cut});
 if(d==='unknown')return 'delivered';
 if(d==='delivered'){try{fs.writeFileSync(file,deliveredContent(m),{mode:0o600});}catch{/* checked again next time */}return 'delivered';}
 if(d==='lost'){
  // Removed only while it is still the marker read (another hook may have made a new one since).
  removeIfSame(file,m.raw);
  return readMarker(file)?'pending':'none';
 }
 return 'pending';
}
