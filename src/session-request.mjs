/**
 * The user's request as the Claude Code session recorded it (requestCaptured): the session that made the worktree
 * (`asc-review/origin.json`, written by worktree-create) and what its user said there. review-run compares a review's
 * request with it, and the edit guidance reads it; it is below both.
 */
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {STATE_DIR,gitPath,readJson,reviewStateDir} from './review-record.mjs';
import {claudeConfigDirectory} from './session-location.mjs';
import {ORIGIN_FILE,ORIGIN_SCHEMA,ORIGIN_LOG} from './review-names.mjs';

/**
 * #2179: the user's prompts of this conversation as Claude Code recorded them, in order, to check a --request-file
 * against (CLAUDE_CODE_SESSION_ID, which Claude Code gives its Bash tool). Read only; nothing is copied or kept.
 * {texts} or {texts:null, reason} when there is no record to read (another Host, no session id, no file).
 * Not counted (independent review M3): the tasks a parent wrote for its subagents (a subagent's Bash gets the parent's
 * session id and no agent id, checked on Claude Code 2.1.337, so the caller cannot be told apart and a parent's own
 * summary would pass), the compaction summaries (records without an origin, written by the model) and the rows Claude
 * Code adds itself (rowSource harness or hook). Not `local`: a headless `claude -p` prompt is recorded as local (and the
 * local rows of an interactive session are slash commands and their output, which start with a tag).
 * A pasted block of a prompt (`<pasted_content id="…">…</pasted_content id="…">`, as the VS Code extension records a paste)
 * is the user's text: its content is kept, so a long pasted request is not taken for an injected tag and left out.
 */
// #2179 (astra A-H6, B-H4): a row Claude Code wrote itself starts with one of its own tags (a slash command and its output,
// a reminder, a notification). Only these are left out: a prompt of the user that starts with another tag
// (「<form>を修正する」) is the user's request. A text that is one element from its first to its last character
// (`<ide_opened_file>…</ide_opened_file>`) is a block a client attached, not a sentence of the user.
const WHOLE_ELEMENT=/^\s*<([A-Za-z][\w-]*)\b[^>]*>[\s\S]*<\/\1>\s*$/;
const HARNESS_TAG=/^\s*<(?:command-(?:name|message|args|contents)|local-command-(?:stdout|stderr|caveat)|bash-(?:input|stdout|stderr)|system-reminder|task-notification|user-prompt-submit-hook|agent-message|tools-used-before-summary)\b/;
export const SESSION_ID=/^[A-Za-z0-9_-]{8,128}$/,MAX_TRANSCRIPT=256*1024*1024,MIN_TEXT=20;
const textsOf=content=>typeof content==='string'?[content]:Array.isArray(content)?content.filter(c=>c?.type==='text'&&typeof c.text==='string').map(c=>c.text):[];
const unpasted=text=>text.replace(/<pasted_content(?:\s[^>]*)?>([\s\S]*?)<\/pasted_content(?:\s[^>]*)?>/g,'$1');
const humanTexts=record=>record?.type==='user'&&!record.isMeta&&!record.isSidechain&&!record.toolUseResult&&!record.isCompactSummary&&!record.isVisibleInTranscriptOnly
 &&record.rowSource!=='harness'&&record.rowSource!=='hook'&&(!record.origin||record.origin.kind==='human')
 ?textsOf(record.message?.content).map(unpasted).filter(t=>t.trim()&&!HARNESS_TAG.test(t)&&!WHOLE_ELEMENT.test(t)):[];
// #2379: a slash command the user typed (`/asc ASCを最新にして`) is recorded as one row of the command's own tags
// (`<command-message>`, `<command-name>`, `<command-args>`, in either order), which HARNESS_TAG leaves out. Its arguments
// are the user's text when the command sent a prompt to the model: the next row is then its companion, a meta row linked to
// it (parentUuid, or the same promptId) that no tool use made (no sourceToolUseID) and that is not a tag (the Skill's body).
// A local command (/rename, /model, /compact) has no such companion (its output is a <local-command-stdout> row) and is
// still left out. The arguments the model passes to the Skill tool are never taken: that is an assistant tool_use, then a
// tool result and a meta row with sourceToolUseID, and no command row (checked on Claude Code 2.1.336).
// The whole row is one or more <command-message|name|args> elements and whitespace. Scanned element by element (each
// closes at its first closing tag) in linear time: a regular expression with a repeated lazy body backtracks
// exponentially on a row that almost matches (CodeRabbit on #2381).
const COMMAND_OPEN=/<command-(message|name|args)>/y,COMMAND_ARGS=/<command-args>([\s\S]*?)<\/command-args>/;
const commandRow=text=>{
 let i=0,elements=0;
 for(;;){
  while(i<text.length&&/\s/.test(text[i]))i++;
  if(i===text.length)return elements>0;
  COMMAND_OPEN.lastIndex=i;const open=COMMAND_OPEN.exec(text);if(!open)return false;
  const close=text.indexOf(`</command-${open[1]}>`,COMMAND_OPEN.lastIndex);if(close<0)return false;
  i=close+`</command-${open[1]}>`.length;elements++;
 }
};
const plainRow=record=>record?.type==='user'&&!record.isMeta&&!record.isSidechain&&!record.toolUseResult&&!record.isCompactSummary&&!record.isVisibleInTranscriptOnly
 &&record.rowSource!=='harness'&&record.rowSource!=='hook'&&(!record.origin||record.origin.kind==='human');
// Only a non-empty id links two rows (fail-closed): a row without one, or '' on both, is no companion.
const idOf=v=>typeof v==='string'&&v.trim()!=='';
const promptCompanion=(row,next)=>next?.type==='user'&&next.isMeta===true&&!next.sourceToolUseID&&!next.toolUseResult&&!next.isSidechain
 &&((idOf(row.uuid)&&next.parentUuid===row.uuid)||(idOf(row.promptId)&&next.promptId===row.promptId))
 &&textsOf(next.message?.content).some(t=>t.trim()&&!/^\s*</.test(t));
const commandArgs=(record,next)=>{
 if(!plainRow(record))return [];
 const texts=textsOf(record.message?.content);
 if(texts.length!==1||!commandRow(texts[0])||!promptCompanion(record,next))return [];
 const args=unpasted(texts[0].match(COMMAND_ARGS)?.[1]??'').trim();
 return args&&!HARNESS_TAG.test(args)&&!WHOLE_ELEMENT.test(args)?[args]:[];
};
// A prompt the user sent while the model was working is recorded as an attachment row (`queued_command`), not a user
// row: origin.kind 'human' and commandMode 'prompt' mark it; a task notification queued the same way has another origin
// and mode and is never taken (checked on Claude Code 2.1.336).
const queuedTexts=record=>{
 const a=record?.type==='attachment'&&!record.isSidechain&&!record.isMeta?record.attachment:null;
 if(!a||a.type!=='queued_command'||a.commandMode!=='prompt'||a.origin?.kind!=='human')return [];
 return textsOf(a.prompt).map(unpasted).filter(t=>t.trim()&&!HARNESS_TAG.test(t)&&!WHOLE_ELEMENT.test(t));
};
const entriesOf=(record,next)=>[...humanTexts(record),...queuedTexts(record),...commandArgs(record,next)].map(text=>({text,at:Date.parse(record.timestamp??''),uuid:typeof record.uuid==='string'?record.uuid:null}));
/**
 * The lines of a file of `size` bytes, read from its end in chunks (split on the byte 0x0A, so a character is never cut at a
 * chunk's edge). visit(line, read) is called newest first (read: the bytes read so far) and stops the reading when it
 * returns true; without a stop every line is read, as a whole read would give them. {lines (file order, including the one
 * that stopped it), whole, more}: more(visit) goes on from where it stopped (the older lines, in file order), so the rest
 * is never read twice.
 */
const CHUNK=1<<20;
export function linesFromEnd(file,size,visit=()=>false,chunk=CHUNK){
 const state={pos:size,tail:[],rest:null};
 const go=see=>{
  const lines=[];let fd=null;
  try{
   const emit=parts=>{const line=(parts.length===1?parts[0]:Buffer.concat(parts)).toString('utf8');lines.push(line);return see(line,size-state.pos);};
   for(;;){
    // The part of a chunk left where the last call stopped is scanned first; then the chunks before it.
    let buf=state.rest;state.rest=null;
    if(buf===null){
     if(state.pos<=0)break;
     const len=Math.min(chunk,state.pos),from=state.pos-len;fd??=fs.openSync(file,'r');
     buf=Buffer.allocUnsafe(len);let got=0;while(got<len){const n=fs.readSync(fd,buf,got,len-got,from+got);if(n<=0)throw Error('short read');got+=n;}
     state.pos=from;
    }
    let end=buf.length;
    for(let i=buf.lastIndexOf(0x0a,end-1);i>=0;i=end>0?buf.lastIndexOf(0x0a,end-1):-1){
     const parts=[buf.subarray(i+1,end),...state.tail];state.tail=[];end=i;
     if(emit(parts)){state.rest=buf.subarray(0,end);return {lines:lines.reverse(),whole:false};}
    }
    state.tail=[buf.subarray(0,end),...state.tail];
   }
   emit(state.tail);state.tail=[];
   return {lines:lines.reverse(),whole:true};
  }finally{if(fd!==null)fs.closeSync(fd);}
 };
 const first=go(visit);
 return {...first,more:(see=()=>false)=>first.whole?{lines:[],whole:true}:go(see)};
}
/**
 * #2842: where reading the record from its end may stop for sessionRequest ({after: boundary, upTo: origin.createdAt}):
 * it needs every prompt after `after` and the last prompt at or before `upTo` (which may be older than `after`). The
 * record is appended to in time order; a queued prompt's attachment and its typed row, and a command row's companion, are
 * taken to lie within SLACK of each other (the record of Claude Code writes them together), so reading goes on SLACK past
 * the later of the two points. Reading past LIMIT bytes stops once the last prompt is read: the prompts older than that
 * are not read, and the result says so (truncated). Without the last prompt the whole file is read (the start and whether
 * it is taken depend on it).
 */
const SLACK=10*60*1000;
export const TAIL_LIMIT=32*1024*1024;
const stopAt=({after=0,upTo=null}={},limit=TAIL_LIMIT)=>{
 let last=Number.isFinite(upTo)?null:Infinity;const sources=new Set(),state={truncated:false};
 state.stop=(r,read)=>{
  const at=Date.parse(r?.timestamp??'');
  for(const x of queuedTexts(r).length?[r.attachment.source_uuid]:[])if(idOf(x))sources.add(x);
  // Only a row that gives a prompt by itself marks it (a typed row a newer attachment names is dropped, so it does not).
  if(last===null&&Number.isFinite(at)&&at<=upTo&&(queuedTexts(r).length||(humanTexts(r).length&&!(idOf(r.uuid)&&sources.has(r.uuid)))))last=at;
  if(last===null||!Number.isFinite(at))return false;
  if(at<Math.min(after,last)-SLACK)return true;
  if(read>limit&&at<last-SLACK){state.truncated=true;return true;}
  return false;
 };
 return state;
};
/** The prompts of one record file's rows, in order. */
function recordEntries(records){
 // #2379: a command row's companion is the next user row; any number of attachment or system rows (hook output and
 // the like) may lie between, and an assistant row ends the search (r0-Q1).
 const companion=i=>{for(let j=i+1;j<records.length;j++){const x=records[j];if(x?.type==='user')return x;if(x?.type==='assistant')return undefined;}return undefined;};
 // A queued prompt may also be written again as a typed row: the attachment names that row by source_uuid. Only that
 // id link drops the row (CodeRabbit on #2381); two inputs of the same text without the link are both kept.
 const queuedSources=new Set(records.filter(r=>queuedTexts(r).length).map(r=>r.attachment.source_uuid).filter(idOf)),entries=[];
 records.forEach((r,i)=>{if(r?.type==='user'&&idOf(r.uuid)&&queuedSources.has(r.uuid))return;entries.push(...entriesOf(r,r?.type==='user'?companion(i):undefined));});
 return entries;
}
const parsed=into=>line=>{if(!line)return null;try{const r=JSON.parse(line);into.push(r);return r;}catch{return null;}};
/** The user's prompts of this session in order: {sessionId, entries:[{text, at (ms, NaN when the record has no time), uuid}]},
 * or {sessionId, entries:null, reason} when there is no record to read. #2842: with `window` ({after, upTo}: stopAt) the
 * record is read from its end only as far as sessionRequest needs. Such a result has partial:true when it stopped before
 * the start of a file (truncated:true when it stopped at TAIL_LIMIT before `after`), and more() gives the result of the
 * whole record, reading only the part not read yet. */
export function sessionEntries({sessionId=process.env.CLAUDE_CODE_SESSION_ID,configDirectory=claudeConfigDirectory(),window=null,limit=TAIL_LIMIT}={}){
 const none=reason=>({sessionId:sessionId??null,entries:null,reason});
 if(!sessionId)return none('CLAUDE_CODE_SESSION_ID が無い');
 if(!SESSION_ID.test(sessionId))return none('session idの形が想定外');
 const projects=path.join(configDirectory,'projects');
 let dirs;try{dirs=fs.readdirSync(projects,{withFileTypes:true}).filter(d=>d.isDirectory());}catch{return none('Claude Codeの記録のdirectoryを読めない');}
 const files=[];let found=false;
 for(const dir of dirs){
  const file=path.join(projects,dir.name,`${sessionId}.jsonl`);
  try{const st=fs.statSync(file);if(!st.isFile()||st.size>MAX_TRANSCRIPT)continue;
   found=true;const records=[],stop=window?stopAt(window,limit):null,take=parsed(records);
   const read=linesFromEnd(file,st.size,(line,n)=>{const r=take(line);return r!==null&&stop!==null&&stop.stop(r,n);});
   records.reverse();files.push({records,read,truncated:Boolean(stop?.truncated)});
  }catch{continue;}
 }
 if(!found)return none('このsessionの記録fileが無い');
 const result=list=>{const entries=list.flatMap(x=>recordEntries(x.records));return entries.length?{sessionId,entries}:none('記録に利用者の発話が無い');};
 const out=result(files);
 if(!files.some(x=>!x.read.whole))return out;
 // The rest of each file, read once: the older rows before the ones read.
 let whole=null;
 const more=()=>whole??=result(files.map(x=>{if(x.read.whole)return x;const older=[],take=parsed(older);try{x.read.more(line=>{take(line);return false;});}catch{return x;}older.reverse();return {records:[...older,...x.records]};}));
 return {...out,partial:true,...files.some(x=>x.truncated)?{truncated:true}:{},more};
}
// #2179 (astra A-M1): texts are compared with each run of whitespace as one space, never removed (「a b」 is not 「ab」).
// A line break between two non-ASCII characters is a wrapped line of Japanese text (no space belongs there) and is dropped.
export const norm=s=>String(s).replace(/\s+/g,' ').trim(),flat=s=>norm(String(s).replace(/([^\x00-\x7f])[ \t]*\r?\n\s*(?=[^\x00-\x7f])/g,'$1')),bare=flat;
export const sentences=s=>String(s).split(/(?<=[。．.!?！？])\s*|\n+/).map(norm).filter(x=>x.length>=4);
/** A text on one line within max characters (… where cut). */
export const clip=(text,max)=>{const s=String(text??'').replace(/\s+/g,' ').trim();return [...s].length>max?[...s].slice(0,max-1).join('')+'…':s;};
/**
 * The Issue references of a text, in order: {text, number, repository}. repository is null for #N (no repository named:
 * the worktree's), {host:null, repo} for owner/repo#N (the same host), {host, repo} for a URL …/owner/repo/issues/N, and
 * false where a repository is named in a form not read here (a URL inside another, a path before #N, …/issues/N with
 * no host): such a reference is never taken for the worktree's.
 */
// Every part has a bound (a name, a host, user information, what comes before #N): no run of characters with no space
// is read again from each position (linear time).
const ISSUE_REF=/(\S{0,256}?)(?:(#)|\/issues\/)([1-9]\d{0,9})\b/g,NAME='[A-Za-z0-9_.-]{1,100}';
const OWNER_REPO=new RegExp(`(?:^|[^A-Za-z0-9_./-])(${NAME})\\/(${NAME})$`),ISSUE_URL=new RegExp(`^(?:https?:\\/\\/)?(?:[^@\\s/]+@)?([A-Za-z0-9][A-Za-z0-9.-]*)(:\\d+)?\\/(${NAME})\\/(${NAME})$`,'i');
const namedRepository=(before,hash)=>{
 if(hash){if(!before.includes('/'))return null;const m=OWNER_REPO.exec(before);return m?{host:null,repo:`${m[1]}/${m[2]}`}:false;}
 const scheme=before.search(/https?:\/\//i),url=scheme>=0?before.slice(scheme):before.replace(/^[^A-Za-z0-9]+/,'');
 // A URL with a port names a service the worktree's host and repository cannot be matched against (false).
 const m=ISSUE_URL.exec(url);return m&&m[1].includes('.')&&!m[2]?{host:m[1].toLowerCase(),repo:`${m[3]}/${m[4]}`}:false;
};
export const issueRefs=text=>[...String(text).matchAll(ISSUE_REF)].map(m=>({text:m[0],number:m[3],repository:namedRepository(m[1],Boolean(m[2]))}));
/**
 * #2179 (astra H7, H6): where the work of a worktree started. worktree-create writes `<git-dir>/asc-review/origin.json`
 * (the session that ran it, the time, the base and the Issue), so review-run takes the request from the conversation's
 * record itself: the user's prompt that was the last one when the worktree was made starts the work, the prompts after
 * it are additions. Not the longest prompt (a longer unrelated one was taken, and this task's own short one refused),
 * and not a file the parent writes (2 of 3 measured sessions lost a turn to a file that lacked a sentence).
 * Written once (wx): a later call never moves the start. The names are defined in src/review-names.mjs (#2807: the
 * edit-time hook reads them without this module).
 */
export {ORIGIN_FILE,ORIGIN_SCHEMA,ORIGIN_LOG};
export function readOrigin(stateDir){const o=readJson(path.join(stateDir,ORIGIN_FILE));return o?.schema===ORIGIN_SCHEMA&&Number.isFinite(o.createdAt)?o:null;}
/**
 * The base a review of the worktree starts from: the branch worktree-create recorded, or the default base (the merge
 * target) once that branch has been merged into it (its tip is in the default base). merge-check takes a first review
 * that starts at the merge base of the PR's base and HEAD; a worktree made from another change's branch (a registration
 * of a quality contract, then its application) is a PR to the default base once that branch is in it, so review-run and
 * the Stop hook take the same start. The start is never later than that merge base and skips no commit of the work: the
 * commits between the two starts are all in the default base, which the PR does not change. The same holds for the
 * local default branch (`main`) behind `origin/main` after main moved and HEAD took it in. A default base that is not
 * there, and a recorded branch with commits the default base lacks, keep the recorded one. A recorded branch that is gone (deleted
 * after its merge and pruned) gives the default base: a PR whose base branch is deleted no longer targets it, and the
 * default base's start skips only commits already in it.
 * `git(args)` gives the trimmed stdout, or null where git exits other than 0.
 */
export function reviewBase(recorded,defaultBase,git){
 if(!recorded||!defaultBase||recorded===defaultBase)return recorded||defaultBase||null;
 if(!git(['rev-parse','--verify','--quiet',`${defaultBase}^{commit}`]))return recorded;
 const tip=git(['rev-parse','--verify','--quiet',`${recorded}^{commit}`]);
 return !tip||git(['merge-base','--is-ancestor',tip,defaultBase])!==null?defaultBase:recorded;
}
/**
 * #2791: who ran the worktree-create that made `worktree`: 'subagent' when the call is in a subagent's record of the
 * origin's session (`<session>/subagents/agent-*.jsonl`), 'self' when it is in the session's own record, null when it is
 * in neither or in both (another Host, an older record, a file not read: the caller keeps its rule as before). A
 * subagent's Bash runs with its parent's session id (checked on Claude Code 2.1.337 and 2.1.353), so origin.json alone
 * cannot tell the two apart, and the parent's prompt before it is not plainly the subagent's work.
 * The call is a Bash tool_use whose command names worktree-create, started at or before the origin's time, whose result
 * names the worktree's path; while worktree-create itself asks (requestCapture), its result is not written yet, so a call
 * with no result counts only where no call has a result naming the path. A file last written more than CALL_WINDOW before
 * the origin cannot hold that call and is not read; #2842: nor are the rows of a file older than that, so a call started
 * more than CALL_WINDOW before the origin (one cancelled without a result long before) no longer counts.
 * {by: 'subagent'|'self', task}: task is the text the parent gave that subagent (the first row of its record; the
 * parent's words, never the user's), or null.
 */
/** #2791: the line that names the parent's text a subagent was given as a request file (its worktree, no Issue). */
export const DELEGATION_HINT='このworktreeは親が作業を委ねたsubagentが作った。元要求のIssueが無ければ、親から受けた委任の本文を一字も変えずに書いたworktreeの外のfileを--request-fileで渡してもよい（利用者の発話ではない本文として、見出しで分けて依頼に入る）。';
const CALL_WINDOW=10*60*1000;
/**
 * #2842: the lines of a record worktreeMaker reads: from its end back to the first row older than CALL_WINDOW before the
 * origin (the call it looks for started at or before the origin, within CALL_WINDOW of it: a file last written earlier
 * is not read at all). Of those, the lines that name worktree-create, and each line naming tool_result that holds the id
 * of a call those lines start as JSON writes it, in file order; the others cannot give a call or its result.
 */
const TIME=/"timestamp":"([^"\\]{1,64})"/;
function makerLines(file,size,since){
 // The row's own time decides (a nested object may hold a time of its own): parsed only where a time in the line is older.
 const older=line=>{const m=TIME.exec(line);if(!m||!(Date.parse(m[1])<since))return false;try{return Date.parse(JSON.parse(line)?.timestamp??'')<since;}catch{return false;}};
 const {lines}=linesFromEnd(file,size,older);
 const ids=[];
 for(const line of lines){if(!line.includes('worktree-create'))continue;try{const r=JSON.parse(line);for(const c of Array.isArray(r?.message?.content)?r.message.content:[])if(c?.type==='tool_use'&&typeof c.id==='string')ids.push(JSON.stringify(c.id));}catch{/* no call */}}
 return lines.filter(line=>line.includes('worktree-create')||(line.includes('tool_result')&&ids.some(id=>line.includes(id))));
}
/** The first line of a file that holds more than blanks ('' when none), read from its start. */
function firstLine(file){
 const fd=fs.openSync(file,'r');
 try{
  const parts=[];let pos=0;
  for(;;){
   const buf=Buffer.allocUnsafe(CHUNK),n=fs.readSync(fd,buf,0,CHUNK,pos);if(n<=0)break;pos+=n;
   let from=0;
   for(let i=buf.indexOf(0x0a,0);i>=0&&i<n;i=buf.indexOf(0x0a,from)){
    const line=Buffer.concat([...parts,buf.subarray(from,i)]).toString('utf8');parts.length=0;from=i+1;
    if(line.trim())return line;
   }
   parts.push(Buffer.from(buf.subarray(from,n)));
  }
  const line=Buffer.concat(parts).toString('utf8');return line.trim()?line:'';
 }finally{fs.closeSync(fd);}
}
export function worktreeMaker({worktree,origin,configDirectory=claudeConfigDirectory()}){
 if(!worktree||!origin?.sessionId||!SESSION_ID.test(origin.sessionId)||!Number.isFinite(origin.createdAt))return null;
 const names=new Set([String(worktree),path.resolve(worktree)]);try{names.add(fs.realpathSync(worktree));}catch{/* the path as given */}
 // The result's text (worktree-create prints JSON, so the path may stand escaped as a JSON string: C:\\r on Windows).
 const named=text=>[...names].some(n=>text.includes(n)||text.includes(JSON.stringify(n).slice(1,-1)));
 const resultText=content=>typeof content==='string'?content:Array.isArray(content)?content.map(c=>typeof c==='string'?c:typeof c?.text==='string'?c.text:'').join('\n'):'';
 let dirs;try{dirs=fs.readdirSync(path.join(configDirectory,'projects'),{withFileTypes:true}).filter(d=>d.isDirectory());}catch{return null;}
 const byPath=new Map(),pending=new Map();
 for(const dir of dirs){
  const base=path.join(configDirectory,'projects',dir.name),sub=path.join(base,origin.sessionId,'subagents');
  const files=[[path.join(base,`${origin.sessionId}.jsonl`),'self']];
  try{for(const f of fs.readdirSync(sub))if(/^agent-[A-Za-z0-9_-]+\.jsonl$/.test(f))files.push([path.join(sub,f),'subagent']);}catch{/* no subagents */}
  for(const [file,kind] of files){
   let lines;try{const st=fs.statSync(file);if(!st.isFile()||st.size>MAX_TRANSCRIPT||st.mtimeMs<origin.createdAt-CALL_WINDOW)continue;lines=makerLines(file,st.size,origin.createdAt-CALL_WINDOW);}catch{continue;}
   if(!lines.length)continue;
   const calls=new Map();let task=null;
   if(kind==='subagent'){try{const r=JSON.parse(firstLine(file));if(r?.type==='user'&&r.isSidechain){const t=textsOf(r.message?.content).join('\n\n');if(t.trim())task=t;}}catch{/* no task */}}
   for(const line of lines){
    if(!line.includes('worktree-create')&&!line.includes('tool_result'))continue;
    let r;try{r=JSON.parse(line);}catch{continue;}
    const content=Array.isArray(r?.message?.content)?r.message.content:[];
    for(const c of content){
     if(r.type==='assistant'&&c?.type==='tool_use'&&c.name==='Bash'&&typeof c.id==='string'&&/\bworktree-create\b/.test(String(c.input?.command??''))&&Date.parse(r.timestamp??'')<=origin.createdAt)calls.set(c.id,null);
     else if(r.type==='user'&&c?.type==='tool_result'&&calls.has(c.tool_use_id))calls.set(c.tool_use_id,resultText(c.content));
    }
   }
   const add=(map,value)=>{if(!map.has(kind))map.set(kind,new Set());map.get(kind).add(value);};
   for(const result of calls.values()){if(result===null)add(pending,task);else if(named(result))add(byPath,task);}
  }
 }
 const found=byPath.size?byPath:pending;
 if(found.size!==1)return null;
 const [[by,tasks]]=[...found];
 return {by,task:by==='subagent'&&tasks.size===1?[...tasks][0]:null};
}
/** The time the same session made its previous worktree in this repository (0 when none): prompts before it belong to that work. */
export function originBoundary(worktree,origin){
 if(!origin?.sessionId)return 0;
 return Math.max(0,...sessionOrigins(worktree,origin.sessionId).filter(at=>at<origin.createdAt));
}
/** The times the session made a worktree of this repository: the worktrees there (origin.json) and, #2448, the common
 * log recordOrigin appends to (worktrees removed since). [] when the repository cannot be read. */
export function sessionOrigins(worktree,sessionId){
 const common=gitPath(worktree,['rev-parse','--path-format=absolute','--git-common-dir']);if(!common)return [];
 let names;try{names=fs.readdirSync(path.join(common,'worktrees'));}catch{names=[];}
 const others=[readOrigin(path.join(common,STATE_DIR)),...names.map(n=>readOrigin(path.join(common,'worktrees',n,STATE_DIR)))];
 let lines;try{lines=fs.readFileSync(path.join(common,STATE_DIR,ORIGIN_LOG),'utf8').split('\n').map(l=>l.trim()).filter(Boolean);}catch{lines=[];}
 const logged=lines.map(l=>{try{return JSON.parse(l);}catch{return null;}});
 return [...others,...logged].filter(x=>x&&x.sessionId===sessionId&&Number.isFinite(x.createdAt)).map(x=>x.createdAt);
}
export const EARLIER_MAX=8000,CAPTURED='この会話の記録からreview-runが取り込んだ。親は書いていない';
/**
 * The request of this work from the session's record: {ok:true, text, start, startDigest, additions, earlier, lastAt}, or
 * {ok:false, kind, reason}. kind 'no-record': there is no record to read (another Host); 'unidentified': the record is
 * there but the start cannot be told (no origin, a worktree made by another session, no prompt before it).
 * The prompts between the session's previous worktree (boundary) and the start are kept as context, the newest within
 * EARLIER_MAX characters: an answer such as 「はい、進めて」 starts a work whose requirement is the prompt before it.
 */
/** #2448: a prompt whose every sentence is a question (「あとどれくらいで終わりそう？」「進捗は？」). */
export const questionsOnly=text=>{const parts=String(text).split(/(?<=[。．.!?！？])\s*|\n+/).map(x=>x.trim()).filter(Boolean);return parts.length>0&&parts.every(x=>/[?？]$/.test(x));};
export const UNSURE_HEADING='### 別の作業場所を作った後・別のsessionでの利用者の発話（この作業への追記か別の件かを記録から決められない。古い順）';
export function sessionRequest({origin,session,boundary=0,until=Infinity,resumed=[],maker=null}){
 if(!session?.entries)return {ok:false,kind:'no-record',reason:session?.reason??'記録が無い'};
 const no=reason=>({ok:false,kind:'unidentified',reason});
 if(!origin)return no('このworktreeにworktree-createの記録が無い（worktree-create以外で作ったか、記録を残す前の版で作った）');
 if(!origin.sessionId||origin.sessionId!==session.sessionId)return no('このworktreeを作ったsessionの記録を読めていない（別のsessionの記録）');
 const timed=session.entries.filter(e=>Number.isFinite(e.at));
 const before=timed.filter(e=>e.at<=origin.createdAt);
 if(!before.length)return no('worktree-createより前の利用者の発話が記録に無い');
 const last=before.at(-1),same=e=>e.uuid!==null?e.uuid===last.uuid:e===last;
 const start=before.filter(same).map(e=>e.text).join('\n\n');
 if(!norm(start))return no('作業開始の発話が空');
 // #2448: the prompt before worktree-create is this work's start only where the record ties it to this work; where it
 // does not, the start is not identified (never another prompt in its place, never the text the parent gave a subagent:
 // that is the parent's, not the user's). Not tied: the session made another worktree after the prompt and the user said
 // nothing since (the agent began this work itself: a parent that delegates, an Issue it filed), unless the prompt names
 // this worktree's Issue; the prompt names Issues and not this one; the prompt is questions only (a progress question).
 // A request said as a question stops too: the parent passes --issue, or the prompt itself in --request-file.
 // A reference of the worktree's Issue number counts whatever repository it names: which repository is judged later
 // (foreignIssue, with the worktree's remote), not here.
 const named=Number.isSafeInteger(origin.issue)&&origin.issue>0?[...new Set(issueRefs(start).map(r=>r.number))]:[];
 const ownIssue=named.includes(String(origin.issue)),head=`「${clip(start,40)}」`;
 // #2791: a worktree a subagent made (worktreeMaker): the prompt before it is the parent's conversation with its user (a
 // progress request such as 「現状報告をして」 is not told apart by its form), unless it names this worktree's Issue.
 if((typeof maker==='string'?maker:maker?.by)==='subagent'&&!ownIssue)return no(`worktree-createの直前の利用者の発話${head}は親の会話のもので、このworktreeは親が作業を委ねたsubagentが作った（この発話を委ねた作業の依頼と決められない）`);
 if(last.at<=boundary&&!ownIssue)return no(`worktree-createの直前の利用者の発話${head}は、同じsessionが前のworktreeを作るより前のもので、その後に利用者の発話が無い（この作業の依頼と決められない）`);
 if(named.length&&!ownIssue)return no(`worktree-createの直前の利用者の発話${head}は別のIssue（${named.map(n=>`#${n}`).join('、')}）を挙げ、このworktreeのIssue #${origin.issue} を挙げない（この作業の依頼と決められない）`);
 if(!ownIssue&&questionsOnly(start))return no(`worktree-createの直前の利用者の発話${head}は質問だけで、この作業の依頼と決められない`);
 // The prompt just before the start is always kept whole (a long request, then 「はい、進めて」: the request is that one);
 // older ones while they fit, and the number left out is said.
 let room=EARLIER_MAX;const earlier=[],older=before.filter(e=>!same(e)&&e.at>boundary).reverse();
 for(const e of older){if(earlier.length&&e.text.length>room)break;room-=e.text.length;earlier.unshift(e.text);}
 const dropped=older.length-earlier.length;
 // After the start: this work's additions up to the start prompt of the session's next worktree (that prompt is the other
 // work's request and is left out); what comes after it, and what another session said (a resumed work), cannot be told
 // apart from another matter and is given under its own heading, never dropped.
 const after=timed.filter(e=>e.at>origin.createdAt),nextStart=nextStartOf(timed,{origin,until});
 const sameAs=(e,x)=>x!==null&&(e.uuid!==null?e.uuid===x.uuid:e===x);
 const own=after.filter(e=>e.at<=until&&!sameAs(e,nextStart));
 const unsure=[...after.filter(e=>e.at>until),...resumed.filter(e=>Number.isFinite(e.at)&&e.at>origin.createdAt).map(e=>({...e,resumed:true}))].map(e=>({...e,unsure:true}));
 const additions=[...own,...unsure];
 const parts=['### 作業開始の発話（worktree-createの直前の利用者の発話）','',start,''];
 // #2842: a record read from its end to TAIL_LIMIT (session.truncated) holds no prompt older than that: said, not counted.
 const unread=session.truncated?`。記録の末尾${TAIL_LIMIT/1024/1024} MBより前の発話は読んでいない`:'';
 if(earlier.length)parts.push(`### それより前の発話（同じ会話で、この作業場所を作る前のもの。別の件を含み得る。古い順${dropped>0?`。さらに古い${dropped}件は省いた`:''}${unread}）`,'',earlier.join('\n\n---\n\n'),'');
 else if(unread)parts.push(`### それより前の発話（同じ会話で、この作業場所を作る前のもの${unread}）`,'');
 parts.push(...additionParts(additions,'### その後の利用者の発話（追記。古い順）'));
 return {ok:true,text:parts.join('\n'),start,startDigest:digest(start),additions,earlier,dropped,nextStart,lastAt:Math.max(origin.createdAt,...additions.map(e=>e.at))};
}
/** The start prompt of the session's next worktree: its last prompt after this worktree was made, up to that one (null when none). */
export function nextStartOf(entries,{origin,until=Infinity}={}){
 if(!origin||!Number.isFinite(origin.createdAt)||!Number.isFinite(until))return null;
 return entries.filter(e=>Number.isFinite(e.at)&&e.at>origin.createdAt&&e.at<=until).at(-1)??null;
}
/**
 * #2474: which of the user's prompts after the last request a re-check adds to it. The record a subagent's call reads is
 * the parent's, so the same line as the start's (#2448) is drawn: a prompt from before this worktree was made, a prompt
 * naming other Issues and not this one, the start prompt of the origin session's next worktree (next, as sessionRequest
 * leaves it out) and a prompt of the origin session after it made that worktree (until) are another work's; a prompt
 * naming this worktree's Issue is this one's. A prompt of another session (resumed: the work went on there) is not
 * bounded by the origin session's next worktree. What is left out is counted by reason, never dropped in silence:
 * {kept, left:{before, other, next, later}}. Without an origin nothing can be placed and all are kept.
 * (CodeRabbit on 42963e18) A prompt of several text blocks (one uuid) is one prompt: the Issues it names are those of all
 * its blocks in `all` (the record before any other filter), so a block is never judged apart from the rest. A reference
 * naming a repository is this work's only where isOwn(ref) says so (the worktree's repository: an Issue of another
 * repository with the same number is another work's); by default only #N is.
 */
export function recheckScope(entries,{origin,until=Infinity,next=null,all=entries,isOwn=ref=>ref.repository===null}={}){
 const left={before:0,other:0,next:0,later:0};
 const isNext=e=>next!==null&&!e.resumed&&(e.uuid!=null&&next.uuid!=null?e.uuid===next.uuid:e.at===next.at&&e.text===next.text);
 if(!origin||!Number.isFinite(origin.createdAt))return {kept:[...entries],left};
 const issue=Number.isSafeInteger(origin.issue)&&origin.issue>0?String(origin.issue):null,kept=[];
 const counted={before:new Set(),other:new Set(),next:new Set(),later:new Set()};
 const blocks=e=>e.uuid!=null?[e,...all.filter(x=>x!==e&&x.uuid===e.uuid)]:[e];
 for(const e of entries){
  const refs=blocks(e).flatMap(x=>issueRefs(x.text));
  if(issue!==null&&refs.some(r=>r.number===issue&&isOwn(r))){kept.push(e);continue;}
  const why=e.at<=origin.createdAt?'before':refs.length&&issue!==null?'other':isNext(e)?'next':!e.resumed&&e.at>until?'later':null;
  if(!why){kept.push(e);continue;}
  // Counted once per prompt (review M3): its blocks are one prompt the user reads the count of.
  const key=e.uuid??e;if(!counted[why].has(key)){counted[why].add(key);left[why]++;}
 }
 return {kept,left};
}
/** The line that says how many prompts recheckScope left out and why ('' when none), naming the request file the next
 * re-check reads (this run's): a prompt left out is not read again, so an addition among them goes in that file. */
/** The number of the user's prompts in a list of text blocks: the blocks of one prompt (one uuid) count once (review M3). */
export const promptCount=list=>new Set(list.map(e=>e.uuid??e)).size;
/** The heading the user puts a left-out original back under: a heading the request of a new first review carries
 * (restartRequestText), so the original is not lost there (CodeRabbit on 42963e18). */
export const RESTORED_HEADING='### 初回のレビューの後の利用者の発話（利用者が戻した原文）';
export function recheckLeftLine({before=0,other=0,next=0,later=0},requestFile){
 const n=before+other+next+later;if(!n)return '';
 const why=[before&&`このworktreeを作る前の発話${before}件`,other&&`別のIssueだけを挙げる発話${other}件`,next&&`同じsessionの次のworktreeの開始の発話${next}件`,later&&`同じsessionが次のworktreeを作った後の発話${later}件`].filter(Boolean).join('、');
 return `ASC review-run: 前回の依頼の後の利用者の発話のうち${n}件は、この作業の追記と決められないため再確認の依頼に入れなかった（${why}）。この作業への追記なら、その原文を、次の再確認が読む依頼file（${requestFile}）の末尾に「${RESTORED_HEADING}」の見出しを付けて足し、commitを足した次の再確認で読ませる（同じHEADで同じ命令を実行し直しても、前回の判定を再提示するだけで足した原文を読まない）。`;
}
/** The sections of the user's later prompts: this work's own under `heading`, the unsure ones under UNSURE_HEADING. */
export function additionParts(additions,heading){
 const own=additions.filter(e=>!e.unsure),unsure=additions.filter(e=>e.unsure),parts=[];
 if(own.length)parts.push(heading,'',own.map(e=>e.text).join('\n\n---\n\n'),'');
 if(unsure.length)parts.push(UNSURE_HEADING,'',unsure.map(e=>e.text).join('\n\n---\n\n'),'');
 return parts;
}
/**
 * #2179: whether review-run will take the request of this worktree from the conversation's record, asked by worktree-create
 * right after it wrote the origin, to print the next command with or without a request argument. The same reading and
 * the same rule as review-run's own (sessionRequest), so the line and the later call agree: a session id alone is not a
 * record (a Host that sets none, a record file that is not there, no prompt of the user before this call).
 */
export function requestCaptured(worktree,options){return requestCapture(worktree,options).ok;}
/** requestCaptured with the reason when not: {ok, reason} (#2448: the next line says which prompt was not taken). */
export function requestCapture(worktree,{session=sessionEntries,configDirectory}={}){
 try{
  const stateDir=reviewStateDir(worktree),origin=stateDir?readOrigin(stateDir):null;
  if(!origin?.sessionId)return {ok:false,reason:null};
  const maker=worktreeMaker({worktree,origin,...configDirectory?{configDirectory}:{}});
  // #2842: only the end of the record, up to the last prompt by the start (and SLACK before it). Whether the start is taken
  // and why not depend on that prompt alone; the older ones fill only the text of the request, which is not asked here.
  const r=sessionRequest({origin,session:session({sessionId:origin.sessionId,window:{after:Infinity,upTo:origin.createdAt}}),boundary:originBoundary(worktree,origin),maker});
  // #2791 (review 001 H1): a subagent's worktree: the next line names the text its parent gave it as a request file too.
  return r.ok?{ok:true,reason:null}:{ok:false,reason:r.kind==='unidentified'?r.reason:null,delegated:maker?.by==='subagent'};
 }catch{return {ok:false,reason:null};}
}
export const digest=text=>createHash('sha256').update(bare(text)).digest('hex');

