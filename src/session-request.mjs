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
/** The user's prompts of this session in order: {sessionId, entries:[{text, at (ms, NaN when the record has no time), uuid}]},
 * or {sessionId, entries:null, reason} when there is no record to read. */
export function sessionEntries({sessionId=process.env.CLAUDE_CODE_SESSION_ID,configDirectory=claudeConfigDirectory()}={}){
 const none=reason=>({sessionId:sessionId??null,entries:null,reason});
 if(!sessionId)return none('CLAUDE_CODE_SESSION_ID が無い');
 if(!SESSION_ID.test(sessionId))return none('session idの形が想定外');
 const projects=path.join(configDirectory,'projects');
 let dirs;try{dirs=fs.readdirSync(projects,{withFileTypes:true}).filter(d=>d.isDirectory());}catch{return none('Claude Codeの記録のdirectoryを読めない');}
 const entries=[];let found=false;
 for(const dir of dirs){
  const file=path.join(projects,dir.name,`${sessionId}.jsonl`);
  try{const st=fs.statSync(file);if(!st.isFile()||st.size>MAX_TRANSCRIPT)continue;
   found=true;const records=[];for(const line of fs.readFileSync(file,'utf8').split('\n')){if(!line)continue;try{records.push(JSON.parse(line));}catch{continue;}}
   // #2379: a command row's companion is the next user row; any number of attachment or system rows (hook output and
   // the like) may lie between, and an assistant row ends the search (r0-Q1).
   const companion=i=>{for(let j=i+1;j<records.length;j++){const x=records[j];if(x?.type==='user')return x;if(x?.type==='assistant')return undefined;}return undefined;};
   // A queued prompt may also be written again as a typed row: the attachment names that row by source_uuid. Only that
   // id link drops the row (CodeRabbit on #2381); two inputs of the same text without the link are both kept.
   const queuedSources=new Set(records.filter(r=>queuedTexts(r).length).map(r=>r.attachment.source_uuid).filter(idOf));
   records.forEach((r,i)=>{if(r?.type==='user'&&idOf(r.uuid)&&queuedSources.has(r.uuid))return;entries.push(...entriesOf(r,r?.type==='user'?companion(i):undefined));});
  }catch{continue;}
 }
 if(!found)return none('このsessionの記録fileが無い');
 return entries.length?{sessionId,entries}:none('記録に利用者の発話が無い');
}
// #2179 (astra A-M1): texts are compared with each run of whitespace as one space, never removed (「a b」 is not 「ab」).
// A line break between two non-ASCII characters is a wrapped line of Japanese text (no space belongs there) and is dropped.
export const norm=s=>String(s).replace(/\s+/g,' ').trim(),flat=s=>norm(String(s).replace(/([^\x00-\x7f])[ \t]*\r?\n\s*(?=[^\x00-\x7f])/g,'$1')),bare=flat;
export const sentences=s=>String(s).split(/(?<=[。．.!?！？])\s*|\n+/).map(norm).filter(x=>x.length>=4);
/**
 * #2179 (astra H7, H6): where the work of a worktree started. worktree-create writes `<git-dir>/asc-review/origin.json`
 * (the session that ran it, the time, the base and the Issue), so review-run takes the request from the conversation's
 * record itself: the user's prompt that was the last one when the worktree was made starts the work, the prompts after
 * it are additions. Not the longest prompt (a longer unrelated one was taken, and this task's own short one refused),
 * and not a file the parent writes (2 of 3 measured sessions lost a turn to a file that lacked a sentence).
 * Written once (wx): a later call never moves the start.
 */
export const ORIGIN_FILE='origin.json',ORIGIN_SCHEMA='asc-review-origin/v1';
export function readOrigin(stateDir){const o=readJson(path.join(stateDir,ORIGIN_FILE));return o?.schema===ORIGIN_SCHEMA&&Number.isFinite(o.createdAt)?o:null;}
/** The time the same session made its previous worktree in this repository (0 when none): prompts before it belong to that work. */
export function originBoundary(worktree,origin){
 if(!origin?.sessionId)return 0;
 const common=gitPath(worktree,['rev-parse','--path-format=absolute','--git-common-dir']);if(!common)return 0;
 let names;try{names=fs.readdirSync(path.join(common,'worktrees'));}catch{names=[];}
 const others=[readOrigin(path.join(common,STATE_DIR)),...names.map(n=>readOrigin(path.join(common,'worktrees',n,STATE_DIR)))];
 return Math.max(0,...others.filter(x=>x&&x.sessionId===origin.sessionId&&x.createdAt<origin.createdAt).map(x=>x.createdAt));
}
export const EARLIER_MAX=8000,CAPTURED='この会話の記録からreview-runが取り込んだ。親は書いていない';
/**
 * The request of this work from the session's record: {ok:true, text, start, startDigest, additions, earlier, lastAt}, or
 * {ok:false, kind, reason}. kind 'no-record': there is no record to read (another Host); 'unidentified': the record is
 * there but the start cannot be told (no origin, a worktree made by another session, no prompt before it).
 * The prompts between the session's previous worktree (boundary) and the start are kept as context, the newest within
 * EARLIER_MAX characters: an answer such as 「はい、進めて」 starts a work whose requirement is the prompt before it.
 */
export const UNSURE_HEADING='### 別の作業場所を作った後・別のsessionでの利用者の発話（この作業への追記か別の件かを記録から決められない。古い順）';
export function sessionRequest({origin,session,boundary=0,until=Infinity,resumed=[]}){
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
 // The prompt just before the start is always kept whole (a long request, then 「はい、進めて」: the request is that one);
 // older ones while they fit, and the number left out is said.
 let room=EARLIER_MAX;const earlier=[],older=before.filter(e=>!same(e)&&e.at>boundary).reverse();
 for(const e of older){if(earlier.length&&e.text.length>room)break;room-=e.text.length;earlier.unshift(e.text);}
 const dropped=older.length-earlier.length;
 // After the start: this work's additions up to the start prompt of the session's next worktree (that prompt is the other
 // work's request and is left out); what comes after it, and what another session said (a resumed work), cannot be told
 // apart from another matter and is given under its own heading, never dropped.
 const after=timed.filter(e=>e.at>origin.createdAt),nextStart=Number.isFinite(until)?after.filter(e=>e.at<=until).at(-1)??null:null;
 const sameAs=(e,x)=>x!==null&&(e.uuid!==null?e.uuid===x.uuid:e===x);
 const own=after.filter(e=>e.at<=until&&!sameAs(e,nextStart));
 const unsure=[...after.filter(e=>e.at>until),...resumed.filter(e=>Number.isFinite(e.at)&&e.at>origin.createdAt)].map(e=>({...e,unsure:true}));
 const additions=[...own,...unsure];
 const parts=['### 作業開始の発話（worktree-createの直前の利用者の発話）','',start,''];
 if(earlier.length)parts.push(`### それより前の発話（同じ会話で、この作業場所を作る前のもの。別の件を含み得る。古い順${dropped>0?`。さらに古い${dropped}件は省いた`:''}）`,'',earlier.join('\n\n---\n\n'),'');
 parts.push(...additionParts(additions,'### その後の利用者の発話（追記。古い順）'));
 return {ok:true,text:parts.join('\n'),start,startDigest:digest(start),additions,earlier,dropped,lastAt:Math.max(origin.createdAt,...additions.map(e=>e.at))};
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
export function requestCaptured(worktree,{session=sessionEntries}={}){
 try{
  const stateDir=reviewStateDir(worktree),origin=stateDir?readOrigin(stateDir):null;
  return Boolean(origin?.sessionId)&&sessionRequest({origin,session:session({sessionId:origin.sessionId}),boundary:originBoundary(worktree,origin)}).ok;
 }catch{return false;}
}
export const digest=text=>createHash('sha256').update(bare(text)).digest('hex');

