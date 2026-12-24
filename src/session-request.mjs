/**
 * The user's request as the Claude Code session recorded it (requestCaptured): the session that made the worktree
 * (`asc-review/origin.json`, written by worktree-create) and what its user said there. review-run compares a review's
 * request with it, and the edit guidance reads it; it is below both.
 */
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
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
 * Written once (wx): a later call never moves the start.
 */
export const ORIGIN_FILE='origin.json',ORIGIN_SCHEMA='asc-review-origin/v1',ORIGIN_LOG='origins.jsonl';
export function readOrigin(stateDir){const o=readJson(path.join(stateDir,ORIGIN_FILE));return o?.schema===ORIGIN_SCHEMA&&Number.isFinite(o.createdAt)?o:null;}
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
 if(earlier.length)parts.push(`### それより前の発話（同じ会話で、この作業場所を作る前のもの。別の件を含み得る。古い順${dropped>0?`。さらに古い${dropped}件は省いた`:''}）`,'',earlier.join('\n\n---\n\n'),'');
 parts.push(...additionParts(additions,'### その後の利用者の発話（追記。古い順）'));
 return {ok:true,text:parts.join('\n'),start,startDigest:digest(start),additions,earlier,dropped,nextStart,lastAt:Math.max(origin.createdAt,...additions.map(e=>e.at))};
}
/** The start prompt of the session's next worktree: its last prompt after this worktree was made, up to that one (null when none). */
export function nextStartOf(entries,{origin,until=Infinity}={}){
 if(!origin||!Number.isFinite(origin.createdAt)||!Number.isFinite(until))return null;
 return entries.filter(e=>Number.isFinite(e.at)&&e.at>origin.createdAt&&e.at<=until).at(-1)??null;
}
/**
 * The user's prompts after the first review, which a re-check adds to its request only where the working Agent chose them
 * by number (--include-utterance). Nothing is chosen from the record by itself: a subagent's Bash gets the parent's session
 * id and no agent id, so the record cannot tell this work's prompts from the parent's other matters, and every clue
 * tried (the times of the worktrees, the Issues a prompt names) left cases out. The Agent knows its work; the CLI copies
 * the prompts it names from the record, one character unchanged, and keeps their hash.
 * A prompt is one row of the record (one uuid): its text blocks are one prompt with one number.
 */
export const UTTERANCES_FILE='utterances.json',UTTERANCES_SCHEMA='asc-review-utterances/v1',INCLUDE_NONE='none';
export const ADDITIONS_FILE='request-additions.md',ADDITIONS_SEPARATOR='\n\n---\n\n';
export const ADDITIONS_HEADING='### 初回のレビューの後の利用者の発話（作業するAgentが番号で選び、review-runが会話の記録から一字も変えずに写した原文。元要求への追記として扱う。古い順）';
const keyOf=e=>e.uuid!=null?`u:${e.uuid}`:`t:${e.at}:${createHash('sha256').update(e.text).digest('hex')}`;
/** The prompts of a list of text blocks, oldest first: {key, at, text} with the blocks of one row joined (the first time of them). */
export function utterancesOf(entries){
 const byKey=new Map();
 for(const e of entries){if(!Number.isFinite(e.at))continue;const key=keyOf(e),u=byKey.get(key);if(u){if(e.uuid!=null)u.texts.push(e.text);continue;}byKey.set(key,{key,at:e.at,texts:[e.text]});}
 return [...byKey.values()].map(({key,at,texts})=>({key,at,text:texts.join('\n\n')})).sort((a,b)=>a.at-b.at);
}
const textHash=text=>createHash('sha256').update(text).digest('hex');
/** The numbers given to prompts in this worktree: {schema, entries:[{n, key, at, sha256, state, shown}]}. state: listed
 * (numbered, not decided), included (in a request of a completed run), declined (shown, then left out by a run that
 * completed without it, or by `none` at a HEAD already reviewed). shown: its line was printed to the Agent by a call that
 * kept the mark; only a shown prompt can be declined. A number is never given again to another prompt. */
export function readUtterances(stateDir){
 const file=path.join(stateDir,UTTERANCES_FILE);
 if(!fs.existsSync(file))return {schema:UTTERANCES_SCHEMA,entries:[]};
 const ledger=readJson(file);
 const ok=ledger?.schema===UTTERANCES_SCHEMA&&Array.isArray(ledger.entries)&&ledger.entries.every((e,i)=>e&&e.n===i+1&&typeof e.key==='string'&&typeof e.sha256==='string'&&['listed','included','declined'].includes(e.state)&&(e.shown===undefined||typeof e.shown==='boolean'));
 // A ledger that is there but cannot be read is never taken for an empty one: numbering again from 1 would make a number
 // already shown point at another prompt.
 if(!ok)throw Object.assign(Error(`${file} cannot be read as the numbers of this worktree's prompts; it is left as it is`),{code:'ASC_UTTERANCES_UNREADABLE'});
 return ledger;
}
export function writeUtterances(stateDir,ledger){
 const file=path.join(stateDir,UTTERANCES_FILE),tmp=`${file}.${process.pid}.tmp`;
 fs.mkdirSync(stateDir,{recursive:true,mode:0o700});fs.writeFileSync(tmp,JSON.stringify(ledger)+'\n',{mode:0o600});fs.renameSync(tmp,file);
}
/**
 * One change of the ledger by `change` (it edits the ledger it is given): the ledger is read again under a lock and
 * written before the lock is let go, so two calls in one worktree (another session, a resumed work) never give one
 * number to two prompts or put back a state the other wrote. Throws when the lock is held or the ledger cannot be
 * read or written; the caller stops (nothing is shown or decided from a ledger that was not kept).
 */
export function updateUtterances(stateDir,change){
 fs.mkdirSync(stateDir,{recursive:true,mode:0o700});
 const lock=path.join(stateDir,`${UTTERANCES_FILE}.lock`);
 let fd;
 // (CodeRabbit on e99122821) A lock is never taken over: two calls that judged the same old lock could both remove it
 // and each take one, and an age does not show that its owner ended. A lock older than a minute (a change takes
 // milliseconds) is named, with the way on; the release removes the lock only while it still holds this call's token.
 const token=`${process.pid}-${randomUUID()}`;
 // (CodeRabbit on e8ad9bf3e) The whole token is written (writeFileSync on the fd writes it all or throws), and a failed
 // write removes the lock this call made, so the release's comparison never meets a partial token.
 try{fd=fs.openSync(lock,'wx',0o600);fs.writeFileSync(fd,token);}catch(error){
  if(error.code!=='EEXIST'){if(fd!==undefined){fs.closeSync(fd);fs.rmSync(lock,{force:true});}throw error;}
  let age=null;try{age=Date.now()-fs.statSync(lock).mtimeMs;}catch{/* gone since: the next call takes it */}
  throw Object.assign(Error(age!==null&&age>60000
   ?`a lock of ${path.join(stateDir,UTTERANCES_FILE)} is left (${lock}, ${Math.round(age/1000)} s old); when no other review-run runs in this worktree, remove that file and run the same command`
   :`another review-run call is changing ${path.join(stateDir,UTTERANCES_FILE)}`),{code:'ASC_UTTERANCES_BUSY'});
 }
 try{const ledger=readUtterances(stateDir);change(ledger);writeUtterances(stateDir,ledger);return ledger;}
 finally{fs.closeSync(fd);let own=false;try{own=fs.readFileSync(lock,'utf8')===token;}catch{/* gone */}if(own)fs.rmSync(lock,{force:true});}
}
/** Numbers for the prompts not numbered yet, after the highest one (oldest first): the ledger, and whether it changed. */
export function numberUtterances(ledger,utterances){
 const known=new Set(ledger.entries.map(e=>e.key));let changed=false;
 for(const u of utterances)if(!known.has(u.key)){ledger.entries.push({n:ledger.entries.length+1,key:u.key,at:u.at,sha256:textHash(u.text),state:'listed',shown:false});known.add(u.key);changed=true;}
 return changed;
}
/** The ledger with the given prompts (by number) marked as shown to the Agent. */
export function markShown(ledger,numbers){
 const given=new Set(numbers);for(const e of ledger.entries)if(given.has(e.n))e.shown=true;
 return ledger;
}
/** --include-utterance: 'none', or the numbers (1,3 or repeated flags), each once. */
export function parseInclude(values){
 if(!values?.length)return null;
 if(values.includes(INCLUDE_NONE)){if(values.length>1)throw Error(`--include-utterance ${INCLUDE_NONE} is given with numbers; give the numbers, or ${INCLUDE_NONE} alone`);return INCLUDE_NONE;}
 const numbers=values.flatMap(v=>String(v).split(',')).map(s=>s.trim());
 if(numbers.some(s=>!/^[1-9]\d{0,5}$/.test(s)))throw Error(`--include-utterance takes the numbers review-run listed (1,3) or ${INCLUDE_NONE}`);
 return [...new Set(numbers.map(Number))].sort((a,b)=>a-b);
}
/**
 * What a re-check does with the prompts after its chain's last request: {pending, chosen, declined, unknown, changed, stale}.
 * pending: the numbered prompts after it not decided yet; chosen: the prompts the numbers name (texts from the record,
 * not included yet); unknown: numbers this worktree never gave; stale: numbers whose prompt is no longer in the record as
 * it was numbered. Declined: the pending ones not chosen that were shown. unseen: the pending ones never shown (whichever
 * call numbered them), chosen or not: the Agent that gave the numbers has not read them, so they are neither declined nor
 * included.
 */
export function chooseUtterances(ledger,{later,all,include}){
 const byKey=new Map(all.map(u=>[u.key,u])),byN=new Map(ledger.entries.map(e=>[e.n,e]));
 const pending=later.map(u=>({...u,entry:ledger.entries.find(e=>e.key===u.key)})).filter(u=>u.entry&&u.entry.state==='listed').map(u=>({n:u.entry.n,key:u.key,at:u.at,text:u.text,shown:u.entry.shown===true})).sort((a,b)=>a.n-b.n);
 const numbers=Array.isArray(include)?include:[],unknown=numbers.filter(n=>!byN.has(n)),stale=[],chosen=[],already=[],unread=[];
 for(const n of numbers){
  const e=byN.get(n);if(!e)continue;
  if(e.state==='included'){already.push(n);continue;}
  const u=byKey.get(e.key);if(!u||textHash(u.text)!==e.sha256){stale.push(n);continue;}
  // A number whose text was never shown (or whose mark was not kept) is not taken: the Agent has not read it.
  if(e.shown!==true){unread.push(n);continue;}
  chosen.push({n,key:e.key,at:u.at,text:u.text});
 }
 const picked=new Set([...chosen.map(u=>u.n),...unread]);
 const unseen=include===null?[]:pending.filter(u=>!u.shown&&(!picked.has(u.n)||unread.includes(u.n)));
 return {pending,chosen,already,unknown,stale,unseen,declined:include===null?[]:pending.filter(u=>u.shown&&!picked.has(u.n))};
}
/** The ledger after a completed run (or `none` at a reviewed HEAD): the chosen prompts included, the declined ones decided. */
export function settleUtterances(ledger,{chosen=[],declined=[]}){
 // By number and prompt (the ledger is read again before this): a state another call wrote is not put back.
 const state=new Map([...declined.map(u=>[u.n,['declined',u.key]]),...chosen.map(u=>[u.n,['included',u.key]])]);
 for(const e of ledger.entries){const s=state.get(e.n);if(s&&s[1]===e.key&&(e.state==='listed'||s[0]==='included'&&e.state==='declined'))e.state=s[0];}
 return ledger;
}
/** The text of request-additions.md: the chosen prompts as the record holds them, oldest first. */
export const additionsText=chosen=>[...chosen].sort((a,b)=>a.at-b.at).map(u=>u.text).join(ADDITIONS_SEPARATOR)+'\n';
/** One line per prompt: its number and its first words. */
export const utteranceLines=list=>list.map(u=>`  [${u.n}] 「${clip(u.text,60)}」`);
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
export function requestCapture(worktree,{session=sessionEntries}={}){
 try{
  const stateDir=reviewStateDir(worktree),origin=stateDir?readOrigin(stateDir):null;
  if(!origin?.sessionId)return {ok:false,reason:null};
  const r=sessionRequest({origin,session:session({sessionId:origin.sessionId}),boundary:originBoundary(worktree,origin)});
  return r.ok?{ok:true,reason:null}:{ok:false,reason:r.kind==='unidentified'?r.reason:null};
 }catch{return {ok:false,reason:null};}
}
export const digest=text=>createHash('sha256').update(bare(text)).digest('hex');

