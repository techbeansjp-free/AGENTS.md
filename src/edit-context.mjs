/** #2039 C4改: a Claude Code PreToolUse hook that gives the ASC guidance sections applying to a change just before it, as
 * additionalContext (every matching section not given yet; the common 変更前の確認 once, with the first change of more than
 * documents; #2056), at (a) an Edit/Write/MultiEdit, (b) a Bash command running the ASC `start` (paths from
 * its --path) or (c) a Bash command that statically writes a file (src/bash-writes.mjs; a write whose path is not static
 * gives the general section), and (e) inside ASC work only, a Bash command that writes nothing and reads code of the project
 * (cat, sed -n, grep...; #2179, the owner's decision: the check before a change and the general section come with that
 * read's result, before the first write; the sections of the written paths stay with the write). The rules for text people read (#2076) come with a text document and with (d) a Bash
 * command that writes the text of a commit or a PR (git commit, gh pr create|edit); code only gives none of them. Each section is given once per session (per subagent with agent_id; again after compaction or /clear, see forgetGiven): its marker file is created with the exclusive flag
 * `wx` first, and only the hook that created it prints. Paths are normalised lexically against the session's cwd; paths
 * outside it (temp files, $HOME) and ASC/Host files at any depth give nothing. Before the guidance, the same process makes
 * the permission decisions (DECISIONS, deny only; #2681: by default only a recursive deletion of an explicit root,
 * src/delete-guard.mjs, and a user's own Host deny rule for git add or commit in the -C form; a `gh pr merge`, a gh api
 * write and a Bash memory write only when switched on; src/merge-guard.mjs also gives the merge sections, and the
 * sections of a PR creation and of a `host-session` launch, which reach the model with the call's result). It never asks: an operation outside those rules, and an input or a decision that fails, get no decision and
 * (#2829 D1: except a Bash call of those whose readable text holds a merge's words, refused as merge.unread)
 * are left to the Host's permissions, its sandbox and the protection of the system operated on. Guidance failures give no guidance. It reads the hook input, the packaged reference, its marker directory (OS temp, per user) and, only while a section is still to be given on the main thread, the session's transcript (transcript_path: a section the model already read whole is not given again, alreadyRead, #2179);
 * no Git, no network, and of the project only the names of its top-level files and of directories two levels down, for the Docker and workspace paragraphs of 実装と検証の実行 (projectFacts, #2179 C5; unreadable gives them). #2179: the authorization section (認可を変えるとき) also comes with the first
 * edit of code whose own text (the edit tool's input, or the Bash command that statically writes the file) names
 * authorization (editAuthzWord); it reaches the model with the edit's result, so before the edits after it. The entry is light (node built-ins and a few small modules) because Bash calls are frequent. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {setTimeout,clearTimeout} from 'node:timers';
import {DOCKER_WORD,changesCode,sectionsFor,textSectionsFor,guidanceOf,SECTIONS,WRITING_FULL,skillFile,isCodePath,storedDataWord,moneyWord,decisionWord} from './guidance-section.mjs';
import {authzEditWord} from './authz-line.mjs';
import {spawnSync} from 'node:child_process';
import {noteHookInput} from './hook-trace.mjs';
import {ascCli,shellArg,commitChain,NO_CD_IN_CHAIN,TEST_PLACEHOLDER,TEST_PLACEHOLDER_NOTE} from './guidance-section.mjs';
import {STATE_DIR,ORIGIN_FILE,ORIGIN_SCHEMA} from './review-names.mjs';
import {createRequire} from 'node:module';
// #2807: the request record and the test declaration are read only by the next-step note of an ASC worktree, so they
// are loaded there, not on every Bash call: required where
// first used (Node loads an ES module so from 20.19 and 22.12 on, the one instance import gives), and the code using them
// stays synchronous. Where Node cannot (process.features.require_module is not true), they are imported here, as the
// static import did. A module loaded so must have no top-level await in its graph (test_hook_load checks each), and
// nothing may require this module (it has one).
const REQUIRE_ESM=process.features?.require_module===true,requireHere=createRequire(import.meta.url);
const lazyModule=(specifier,preloaded)=>{let loaded=preloaded;return ()=>loaded??=requireHere(specifier);};
const sessionRequest=lazyModule('./session-request.mjs',REQUIRE_ESM?undefined:await import('./session-request.mjs'));
const riskCheck=lazyModule('./risk-check.mjs',REQUIRE_ESM?undefined:await import('./risk-check.mjs'));
import {readCommand,bareSedInPlaceScript,commandBody,lex} from './bash-writes.mjs';
import {validNoticeId,noticeThread,validNoticeContext,noticeState,pendingContent,readMarker,publishNotice,publicationOutcome,removeIfSame} from './notice-delivery.mjs';
import {deleteDecision} from './delete-guard.mjs';
import {memoryWriteDecision,memoryWriteGuidance} from './memory-write.mjs';
import {guided,kindsOf} from './write-guidance.mjs';
import {literalVariants} from './literal-vars.mjs';
// #2730: the external-change guard reads a variable that the text sets to fixed text as that text, a value built from
// such variables too (B=/abs; A=$B/x), in the words and the redirection targets
const LITERAL=code=>literalVariants(code,{chain:true,targets:true});
import {externalChangeDecision,switchedOff,launchStarts,launchDirs,launchPlace,launchCodes,launchedCommand} from './external-change-guard.mjs';
// #2694: the launcher grammar of the external-change guard, given to the static reading of a Bash command
// (src/bash-writes.mjs readCommand, commandBody) so that a launched command gets the guidance of the same command alone.
const LAUNCH={launchStarts,launchDirs,launchPlace,launchCodes};
import {waitLoopGuidance} from './wait-loop.mjs';
import {mergeEvidenceDecision} from './merge-evidence.mjs';
import {queryFileReader} from './gh-query-file.mjs';
import {ghWriteDecision,mergeDecision,mergeGuardOn,mergeGuardOff,mergeGuidance,submitGuidance,reviewLaunchGuidance,reviewCompleteGuidance,stepGuidance,grantGuidance,modelGuidance,entryGuidance} from './merge-guard.mjs';

const P=path.posix;
// ASC and Host files at any depth (also inside a worktree under the session's cwd) get no guidance.
const UNMATCHED=/(?:^|\/)\.(?:agent-skill-chain|claude|agents|codex|git)(?:\/|$)/;
const EDIT_TOOLS=new Set(['Edit','Write','MultiEdit','NotebookEdit']);
// A Bash command without any of these words or a '>' cannot start ASC or write statically (checked before lexing).
const BASH_HINT=/>|\b(?:cat|head|tail|less|more|nl|bat|wc|diff|e?f?grep|rg|awk|tee|g?sed|perl|cp|mv|install|ln|touch|truncate|rm|unlink|shred|dd|patch|git|gh|start|worktree-create|python[\d.]*|node(?:js)?|deno|bun|ruby|(?:ba|z|da|k)?sh)\b/;
// A target that is not static and names the temp directory is outside the project.
const OUTSIDE_VAR=/^\$\{?(?:TMPDIR|TMP|TEMP)\b/;
const slash=p=>process.platform==='win32'?p.replaceAll('\\','/'):p;
// #2179 (review M1): the home directory is not outside the project by its name: a project is usually below it
// (`cd ~/projects/app` with cwd /Users/u/projects/app writes inside the project). A path or directory written from it
// (`~`, `~/x`; readCommand gives `$HOME/x` so too) is resolved with the real home directory and then read like the same
// absolute path. What cannot be resolved (`~user`, `~+`, `~-`, an unknown home directory) is not known: null, and the
// caller gives the default sections (never "outside").
const homeOf=()=>{try{return os.homedir();}catch{return null;}};
const homeDir=home=>typeof home==='string'&&P.isAbsolute(slash(home))?P.normalize(slash(home)):null;
const atHome=(p,home)=>typeof p!=='string'||!p.startsWith('~')?p:/^~(?:\/|$)/.test(p)&&homeDir(home)?P.join(homeDir(home),p.slice(1)):null;
// A target that is not static and starts at the home directory (`~/x/$f`, `$HOME/.cache/$name`): outside the project
// only when its static directory is neither cwd, nor above it, nor below it; else it is not known.
const HOME_START=/^(?:~|\$HOME(?!\w)|\$\{HOME\})(?=\/|$)/;
function homeOutside(word,cwd,home){
 const m=HOME_START.exec(word),h=homeDir(home);
 if(!m||!h||typeof cwd!=='string'||!P.isAbsolute(slash(cwd)))return false;
 const rest=word.slice(m[0].length),cut=rest.search(/[$`*?[]/);
 const trim=d=>d.replace(/(?<=.)\/+$/,''),dir=trim(P.join(h,cut<0?rest:rest.slice(0,rest.lastIndexOf('/',cut)+1))),root=trim(P.normalize(slash(cwd)));
 const under=(a,b)=>a===b||b==='/'||a.startsWith(b+'/');
 return !under(root,dir)&&!under(dir,root);
}
// A file shown to the model: relative to cwd when inside it (shorter), else absolute.
const realDir=d=>{try{return fs.realpathSync(d);}catch{return d;}};
const shown=(cwd,file)=>{const r=typeof cwd==='string'&&path.isAbsolute(cwd)?path.relative(realDir(cwd),realDir(path.dirname(file))+path.sep+path.basename(file)):null;return r&&!r.startsWith('..')&&!path.isAbsolute(r)?r:file;};
// The path relative to cwd after lexical normalisation, or null when it is outside cwd (or cwd is unknown for an absolute path).
export function projectPath(cwd,base,p){
 if(typeof p!=='string'||!p||p.startsWith('~'))return null;
 p=slash(p);
 const root=typeof cwd==='string'&&P.isAbsolute(slash(cwd))?P.normalize(slash(cwd)):null;
 const abs=P.isAbsolute(p)?P.normalize(p):P.normalize(P.join(base&&P.isAbsolute(base)?base:P.join(root??'',base??'.'),p));
 const rel=root?P.relative(root,abs):P.isAbsolute(abs)?null:abs;
 if(rel===null||rel===''||rel==='..'||rel.startsWith('../')||P.isAbsolute(rel))return null;
 return rel;
}
// #2179: a relative write after a `cd` whose directory is a glob (`cd /r/.worktrees/*-7-gcd && cat >> src/math.mjs`, 3 of 13
// bench trials) is not static: when the cwd was already that worktree, it read as outside cwd and gave nothing, so the first
// change got no section. The written path is read relative to the globbed directory (its own name, src/math.mjs) only
// when that directory can be cwd itself: the part before the first glob segment is an ancestor of cwd (not the root
// directory) and the glob segments match cwd's remaining segments one by one. A directory written from ~ or a
// variable, a glob from the root, or one that cannot name cwd gives nothing, as before (a glob below cwd is inside it
// and projectPath reads it).
const GLOB=/[*?[]/;
const segmentPattern=g=>{let r='';for(let i=0;i<g.length;i++){const c=g[i];
 if(c==='*')r+='[^/]*';else if(c==='?')r+='[^/]';
 else if(c==='['){const e=g.indexOf(']',i+2);if(e<0){r+='\\[';continue;}let body=g.slice(i+1,e);if(body[0]==='!')body='^'+body.slice(1);r+='['+body.replace(/[\\\]]/g,'\\$&')+']';i=e;}
 else r+=c.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');}
 try{return new RegExp('^'+r+'$');}catch{return null;}};
export function globbedPath(cwd,base,p){
 if(typeof base!=='string'||!GLOB.test(base)||/^[~$]/.test(base)||typeof p!=='string'||!p||P.isAbsolute(slash(p))||p.startsWith('~')||GLOB.test(p))return null;
 if(typeof cwd!=='string'||!P.isAbsolute(slash(cwd)))return null;
 // A trailing slash (`cd /r/.worktrees/*-8-*/`, a T2 bench trial) is not a segment of its own.
 const root=P.normalize(slash(cwd)).replace(/(?<=.)\/+$/,''),abs=P.normalize(P.isAbsolute(slash(base))?slash(base):P.join(root,slash(base))).replace(/(?<=.)\/+$/,'');
 const segs=abs.split('/'),g=segs.findIndex(x=>GLOB.test(x));
 if(g<=1)return null;
 const fixed=segs.slice(0,g).join('/'),pattern=segs.slice(g);
 if(!root.startsWith(fixed+'/'))return null;
 const rest=root.slice(fixed.length+1).split('/');
 if(rest.length!==pattern.length||pattern.some((x,i)=>x==='..'||!segmentPattern(x)?.test(rest[i])))return null;
 const r=P.normalize(slash(p));
 return r==='..'||r.startsWith('../')||r==='.'?null:r;
}
// {trigger: 'edit'|'start'|'write'|'read'|'text'|null, paths: [cwd-relative], unknown: a write or start without a static path
// (also next to static ones),
// worktree (trigger 'read'): a read path or cwd is inside an ASC worktree (.worktrees/),
// texts (only when the command writes the text of a commit or a PR): ['commit'|'pr'|'issue']}. 'text': such a command that
// neither starts ASC nor writes a file.
// home: the home directory that `~` and `$HOME` in a Bash command name (the real one; given by tests).
export function hookTargets(input,{home=homeOf()}={}){
 const tool=input?.tool_name,t=input?.tool_input??{},cwd=input?.cwd;
 const none={trigger:null,paths:[],unknown:false};
 if(EDIT_TOOLS.has(tool)){
  const paths=[t.file_path,t.notebook_path].filter(p=>typeof p==='string').map(p=>projectPath(cwd,'.',p)).filter(p=>p!==null&&!UNMATCHED.test(p));
  return paths.length?{trigger:'edit',paths,unknown:false}:none;
 }
 if(tool!=='Bash'||typeof t.command!=='string'||!BASH_HINT.test(t.command))return none;
 let {starts,writes,reads,texts}=readCommand(t.command,{launch:LAUNCH});
 const withTexts=r=>texts.length?{...r,texts}:r;
 const textOnly=texts.length?{trigger:'text',paths:[],unknown:false,texts}:none;
 // #2179: worktree-create marks the entry line (create); its start gives no section of the kind of work here (alone and
 // not of the type docs it gives the list before writing: see the end of this function).
 const create=starts.some(s=>s.create),createDocs=starts.some(s=>s.create&&s.docs);starts=starts.filter(s=>!s.create);
 // (CodeRabbit 5th on cddaf73c3) The type docs goes with it, so a later read of code is not taken for work on code.
 const withCreate=r=>create?{...r,create:true,...(createDocs?{createDocs:true}:{})}:r;
 const startPaths=[];let startUnknown=false;
 for(const s of starts){
  // --path is relative to the project directory given to start (a later worktree, also outside cwd).
  if(!s.paths.length||s.paths.some(p=>p===null)){startUnknown=true;}
  for(const p of s.paths){if(p===null)continue;const r=P.normalize(slash(p));if(!r.startsWith('../')&&r!=='..'&&!P.isAbsolute(r)&&!UNMATCHED.test(r))startPaths.push(r);}
 }
 if(starts.length)return withCreate(startPaths.length||startUnknown?withTexts({trigger:'start',paths:startPaths,unknown:startUnknown}):textOnly);
 const paths=[];let unknown=false;
 for(const w of writes){
  if(w.path===null||w.base===null){if(!(w.expand&&(OUTSIDE_VAR.test(w.expand)||homeOutside(w.expand,cwd,home))))unknown=true;continue;}
  // From the home directory: the same as the absolute path it names; not resolvable is not known.
  const p=atHome(w.path,home),b=p!==null&&P.isAbsolute(slash(p))?'.':atHome(w.base,home);
  if(p===null||b===null){unknown=true;continue;}
  const r=projectPath(cwd,b,p)??globbedPath(cwd,b,p);
  if(r!==null&&!UNMATCHED.test(r))paths.push(r);
 }
 if(paths.length||unknown)return withCreate(withTexts({trigger:'write',paths:[...new Set(paths)],unknown}));
 // #2179: a command that writes nothing and reads code of the project (cat, sed -n, grep...): the check before a change
 // comes with its result, before the first change (editContext gives it only inside ASC work: readGuidance).
 const read=[];
 for(const r of reads){
  // A read from the home directory that cannot be resolved gives nothing (a read only gives sections early).
  const rp=atHome(r.path,home),rb=rp!==null&&P.isAbsolute(slash(rp))?'.':atHome(r.base,home);
  if(rp===null||rb===null)continue;
  const p=projectPath(cwd,rb,rp)??globbedPath(cwd,rb,rp);
  if(p!==null&&!UNMATCHED.test(p)&&isCodePath(p))read.push(p);
 }
 if(read.length){
  const worktree=read.some(p=>WORKTREE.test(p))||(typeof cwd==='string'&&WORKTREE.test(slash(cwd)));
  return withCreate(withTexts({trigger:'read',paths:[...new Set(read)],unknown:false,worktree}));
 }
 // #2179: worktree-create with nothing else to give a section for, and not for documents: the list before writing comes
 // with its result, so before any read (the Read tool has no hook) and any change ('create').
 return create&&!createDocs&&!texts.length?{trigger:'create',paths:[],unknown:false,create:true}:withCreate(textOnly);
}
// An ASC worktree (worktree-create makes them under .worktrees/ of the repository).
const WORKTREE=/(?:^|\/)\.worktrees\/[^/]+/;
// The marker directory of this OS user (a shared temp directory is not written through another user's directory or a link).
const uid=()=>typeof process.getuid==='function'?process.getuid():null;
export const defaultStateDir=()=>path.join(os.tmpdir(),`asc-edit-context-${uid()??'user'}`);
function ownDir(dir){
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const st=fs.lstatSync(dir);
 if(!st.isDirectory()||st.isSymbolicLink()||(uid()!==null&&st.uid!==uid()))throw new Error('state directory is not this user\'s own directory');
}
// Capability is checked only when state is needed, once per caller. Successful cleanup
// is part of the proof: an uncertain probe must never authorize reading cached state.
function storageCapability(dir){
 let ready;
 return ()=>{
  if(ready!==undefined)return ready;
  ready=false;let file,fd,created=false;
  try{
   ownDir(dir);file=path.join(dir,`.asc-state-probe-${randomUUID()}`);
   fd=fs.openSync(file,'wx',0o600);created=true;fs.writeSync(fd,'asc');fs.closeSync(fd);fd=undefined;
   fs.unlinkSync(file);file=undefined;ready=true;
  }catch{/* Current facts and ordinary guidance remain available without state. */}
  finally{
   if(fd!==undefined)try{fs.closeSync(fd);}catch{/* capability remains unavailable */}
   if(file&&created)try{fs.unlinkSync(file);}catch{/* only our unique failed probe remains; state is unavailable */}
  }
  return ready;
 };
}
// A subagent (agent_id in the hook input, absent on the main thread) has its own Context: it gets the sections once itself.
const markerOf=(sessionId,dir,id,agentId)=>{
 if(!validNoticeId(sessionId)||agentId!==undefined&&!validNoticeId(agentId))throw Error('Invalid notice identity');
 return path.join(dir,`${createHash('sha256').update(agentId===undefined?sessionId:`${sessionId}\0${agentId}`).digest('hex').slice(0,32)}.${id}`);
};
// #2380: the Stop hook's blocks (src/delegation-stop.mjs) are once per session and condition, in the same marker
// directory. They are no section given: a compaction keeps them (forgetGiven), or each compaction of a goal
// continuation would start the block again. claim: whether this call created the marker (an exclusive create; false
// when it is there already); without claim: whether it is there. A marker that cannot be read counts as there.
// Throws when the session id is not usable or the directory is not this user's own.
const STOP_MARK='stop-';
export function stopMark(sessionId,id,{stateDir=defaultStateDir(),claim=false}={}){
 if(!/^[a-z]+-[0-9a-f]{16,64}$/.test(id))throw Error('Invalid stop mark');
 const file=markerOf(sessionId,stateDir,STOP_MARK+id);
 if(!claim)return readMarker(file)!==null;
 ownDir(stateDir);
 try{publishNotice(file,JSON.stringify({fact:true}));return true;}catch(e){if(e?.code==='EEXIST')return false;throw e;}
}
// After compaction the Context no longer holds what was given before (#2116): forget the once-per-session markers of
// the main thread of that session, so each section (and the once-only guidance of the other hooks) is given again when
// next needed. Only this user's own marker directory and only plain files named for that session are removed; a
// subagent's markers (another hash) are kept, and so are the marks of the work (WORK, DOCS, CREATED: not sections given;
// #2179 review M-2). Returns the number removed; never throws.
export function forgetGiven(sessionId,{stateDir=defaultStateDir()}={}){
 if(!validNoticeId(sessionId))return 0;
 const prefix=createHash('sha256').update(sessionId).digest('hex').slice(0,32)+'.';
 let removed=0;
 try{
  const st=fs.lstatSync(stateDir);
  if(!st.isDirectory()||st.isSymbolicLink()||(uid()!==null&&st.uid!==uid()))return 0;
  for(const name of fs.readdirSync(stateDir)){
   if(!name.startsWith(prefix)||!/^[0-9a-f]{32}\.[A-Za-z0-9-]+$/.test(name)||[NO_DEDUPE,WORK,DOCS,CREATED].some(id=>name===prefix+id)||name.startsWith(prefix+STOP_MARK))continue;
   const file=path.join(stateDir,name);
   try{if(fs.lstatSync(file).isFile()){fs.unlinkSync(file);removed++;}}catch{/* gone or not ours: keep going */}
  }
 }catch{/* no directory yet: nothing was given */}
 // #2179: the transcript still holds what was read before; the Context does not. From now on in this session every
 // section is given, whatever the transcript holds (alreadyRead is not used). Made also when nothing was given yet (the
 // directory is created): a read before the compaction must not count after it.
 try{ownDir(stateDir);fs.closeSync(fs.openSync(path.join(stateDir,prefix+NO_DEDUPE),'wx',0o600));}catch{/* there already (EEXIST), or not our directory: alreadyRead also stops at a compaction in the transcript */}
 return removed;
}
// #2179: the sections the model already has whole in its Context, so the hook does not give them again (a full read of
// implementation.md before the first edit duplicated about 5 KB in T1 of the bench). The only signal used is the
// session's own transcript (transcript_path of the hook input, written by Claude Code): the text of the tool results
// and user messages of the main thread (Read's line numbers removed), where a section counts only when its whole text
// appears in one of them. A cut read (`head -80`) or a read in the same call does not count. Every doubt gives the
// section as before: a subagent (its Context is not the parent's), a compaction or /clear in this session (forgetGiven's
// marker, or a compact boundary in the transcript), a transcript that is missing, not a regular file, over
// TRANSCRIPT_LIMIT bytes or unreadable, and any error. The transcript keeps what the Context may no longer hold (Claude Code
// clears old tool results in a long session without a compact boundary), so only the last RECENT_RECORDS user records
// count: the read right before the first change, the case this is for. Returns a function text -> boolean.
const NO_DEDUPE='nodedupe',TRANSCRIPT_LIMIT=4<<20,RECENT_RECORDS=20;
const LINE_NUMBER=/^ *\d+[\t\u2192]/gm,HAS_LINE_NUMBER=/^ *\d+[\t\u2192]/m;
export function alreadyRead(input,{stateDir=defaultStateDir(),storageReady=storageCapability(stateDir)}={}){
 const none=()=>false;
 try{
  const sid=input?.session_id,file=input?.transcript_path;
  if(!validNoticeContext(input)||noticeThread(input).agentId!==null||typeof file!=='string'||!path.isAbsolute(file))return none;
  if(!storageReady())return none;
  // Any entry by that name counts (lstat: a link is not followed), and so does an error other than its absence.
  try{fs.lstatSync(markerOf(sid,stateDir,NO_DEDUPE));return none;}catch(e){if(e?.code!=='ENOENT')return none;}
  const st=fs.statSync(file);
  if(!st.isFile()||st.size>TRANSCRIPT_LIMIT)return none;
  const raw=fs.readFileSync(file,'utf8');
  if(raw.includes('compact_boundary'))return none;
  const texts=[],lines=raw.split('\n');
  const add=t=>{if(typeof t==='string'&&t){texts.push(t);if(HAS_LINE_NUMBER.test(t))texts.push(t.replace(LINE_NUMBER,''));}};
  for(let i=lines.length-1,seen=0;i>=0&&seen<RECENT_RECORDS;i--){
   const line=lines[i];
   if(!line.includes('"user"'))continue;
   let r;try{r=JSON.parse(line);}catch{continue;}
   if(r?.type!=='user'||r.isSidechain)continue;
   seen++;
   const c=r.message?.content;
   if(typeof c==='string'){add(c);continue;}
   if(!Array.isArray(c))continue;
   for(const b of c){
    if(b?.type==='text')add(b.text);
    else if(b?.type==='tool_result'){if(typeof b.content==='string')add(b.content);else if(Array.isArray(b.content))for(const x of b.content)if(x?.type==='text')add(x.text);}
   }
  }
  return text=>typeof text==='string'&&!!text&&texts.some(t=>t.includes(text));
 }catch{return none;}
}
// The marker of the line naming where the ASC procedure is (not a section id).
const ENTRY='entry',WORK='work',DOCS='docs',CREATED='created';
// The Host's read-only subagent types (hook input agent_type): they investigate, a read of theirs is not ASC work.
const READ_ONLY_AGENTS=new Set(['Explore','Plan']);
const LABEL={edit:'編集するpath',start:'startの--path',write:'Bashで書き込むpath'};
// #2179: the sections a read of code gives, before the first change (the owner's decision: the check comes before the write).
const READ_SECTIONS=['precheck','method','implementation'];
// #2179: the one section worktree-create alone gives (the kind of the work is not known yet, so not the others: review M2).
const CREATE_SECTION='method';
const TEXT_LABEL={commit:'commit message',pr:'PR本文',issue:'Issue・comment'};
// Said once before the writing sections: the text of this very call is written already.
// #2179 (v0.5.408 bench): a parent amended a reviewed commit, so probe post and the re-check refused it and the whole review
// ran again: a commit that a review or `probe pre` saw is not rewritten.
const WRITING_NOTE='次は以後に書く文章（報告・PR本文・commit message・文書）すべての規則。この操作で書いた文章も沿わなければ直す（pushの前のcommitは`git commit --amend`。ただし独立レビューか`probe pre`を受けたcommitは書き換えず、内容は新しいcommitで直し、messageの不足はPR本文で補う。PRは`gh pr edit`）。\n';
// #2179: the identifier of an Edit/Write/MultiEdit/NotebookEdit's own text (old_string, new_string, content, edits[],
// new_source), or of a Bash command that statically writes the file (a here-document, sed -i...; a real-host run wrote
// src/doc.mjs with `cat > src/doc.mjs <<'E'`), that names authorization by the narrow set of src/authz-line.mjs (canEdit,
// .can(, permission, role...), for an edit of code (tests too; not documents), or null. Reads the tool input only, never the file; texts over
// EDIT_TEXT_LIMIT characters together are not read (null). It only adds guidance: no decision depends on it.
const AUTHZ='authz',EDIT_TEXT_LIMIT=65536;
export function editAuthzWord(input,paths){
 if(!paths.some(isCodePath))return null;
 const t=input?.tool_input??{},texts=input?.tool_name==='Bash'?[t.command]:[t.old_string,t.new_string,t.content,t.new_source];
 if(Array.isArray(t.edits))for(const e of t.edits)texts.push(e?.old_string,e?.new_string);
 const strings=texts.filter(x=>typeof x==='string');
 if(strings.reduce((n,x)=>n+x.length,0)>EDIT_TEXT_LIMIT)return null;
 for(const x of strings){const w=authzEditWord(x);if(w)return w;}
 return null;
}

// #2179 (C5): what decides the Docker, logs and snapshot paragraphs of 実装と検証の実行 (impl-* of src/guidance-section.mjs):
// {docker, workspace, text}. docker/workspace: true or false by the project's top-level entries (and those two levels of
// directories down, for Docker), null when the project cannot be read (the paragraph is then given: fail-open).
// text: the edit's own text (the edit tool's input, or the Bash command), null when it cannot be read.
const DOCKER_ENTRY=/^(?:Dockerfile(?:\..*)?|.*\.Dockerfile|\.?dockerignore|\.devcontainer(?:\.json)?|(?:docker-)?compose(?:\..+)?\.ya?ml)$/i;
const WORKSPACE_ENTRY=/^(?:pnpm-workspace\.yaml|pnpm-lock\.yaml|lerna\.json|nx\.json|rush\.json|go\.work|turbo\.json)$/;
const SMALL=262144;
// A file of the project read for a word (package.json scripts and a Makefile run Docker without a file of their own), at most SMALL bytes; unreadable or larger gives null.
const readSmall=file=>{const st=fs.statSync(file);return st.isFile()&&st.size<=SMALL?fs.readFileSync(file,'utf8'):null;};
const SKIP_DIR=/^(?:node_modules|\.git|\.worktrees|\.agent-skill-chain|\.claude|\.agents|\.codex|dist|build|vendor)$/;
function projectFacts(cwd){
 if(typeof cwd!=='string'||!path.isAbsolute(cwd))return {docker:null,workspace:null};
 try{
  // The project root: cwd, or the nearest ancestor holding .git (at most 6 levels up).
  let root=cwd;for(let d=cwd,i=0;i<6;i++,d=path.dirname(d)){if(fs.existsSync(path.join(d,'.git'))){root=d;break;}if(path.dirname(d)===d)break;}
  const entries=fs.readdirSync(root,{withFileTypes:true});
  // Three states each: found (true), looked everywhere and none (false), or not everywhere looked (null: given, fail-open).
  let docker=entries.some(e=>DOCKER_ENTRY.test(e.name)),workspace=entries.some(e=>WORKSPACE_ENTRY.test(e.name)),dockerUnknown=false,workspaceUnknown=false;
  // Two levels down (services/api/Dockerfile), at most 60 directories per level; a directory that cannot be read, and the
  // ones past the limit, are not looked at (unknown, not "none").
  const scan=(dir,depth)=>{
   let items;try{items=fs.readdirSync(dir,{withFileTypes:true});}catch{dockerUnknown=true;return false;}
   if(items.some(e=>DOCKER_ENTRY.test(e.name)))return true;
   if(depth<=0)return false;
   const dirs=items.filter(e=>e.isDirectory()&&!SKIP_DIR.test(e.name));
   if(dirs.length>60)dockerUnknown=true;
   return dirs.slice(0,60).some(e=>scan(path.join(dir,e.name),depth-1));
  };
  if(!docker){
   const dirs=entries.filter(e=>e.isDirectory()&&!SKIP_DIR.test(e.name));
   if(dirs.length>60)dockerUnknown=true;
   docker=dirs.slice(0,60).some(e=>scan(path.join(root,e.name),1));
  }
  // package.json: workspaces, and a docker word in its scripts; a Makefile: a docker or compose word. A file that cannot
  // be read (too large, not JSON) leaves what it decides unknown unless it was found already.
  if(entries.some(e=>e.name==='package.json')){
   let raw=null;try{raw=readSmall(path.join(root,'package.json'));}catch{raw=null;}
   if(raw===null){dockerUnknown=true;workspaceUnknown=true;}
   else{
    if(/docker/i.test(raw))docker=true;
    try{if(JSON.parse(raw)?.workspaces)workspace=true;}catch{workspaceUnknown=true;}
   }
  }
  const make=entries.find(e=>/^(?:GNUmakefile|Makefile|makefile)$/.test(e.name));
  if(make){let t=null;try{t=readSmall(path.join(root,make.name));}catch{t=null;}if(t===null)dockerUnknown=true;else if(/docker|compose/i.test(t))docker=true;}
  if(entries.some(e=>e.name==='Cargo.toml')){let c=null;try{c=readSmall(path.join(root,'Cargo.toml'));}catch{c=null;}if(c===null)workspaceUnknown=true;else if(/^\[workspace\]/m.test(c))workspace=true;}
  return {docker:docker?true:dockerUnknown?null:false,workspace:workspace?true:workspaceUnknown?null:false};
 }catch{return {docker:null,workspace:null};}
}
// A file an edit writes that decides a fact (the project's Docker or workspace files; the file does not exist yet when the hook
// runs, so the edit itself says so): {docker?:true, workspace?:true}. Cached negative facts are replaced by it (projectFactsOf).
const CONFIG_TOUCH=(paths,text)=>{
 const out={};
 for(const p of paths??[]){
  const b=path.posix.basename(String(p));
  if(DOCKER_ENTRY.test(b)||/^(?:GNUmakefile|Makefile|makefile)$/.test(b)&&DOCKER_WORD.test(text??''))out.docker=true;
  if(WORKSPACE_ENTRY.test(b)||(b==='package.json'&&/workspaces/.test(text??''))||(b==='Cargo.toml'&&/\[workspace\]/.test(text??'')))out.workspace=true;
  if(b==='package.json'&&DOCKER_WORD.test(text??''))out.docker=true;
 }
 return out;
};
function editText(input){
 try{
  const t=input?.tool_input??{},texts=input?.tool_name==='Bash'?[t.command]:[t.file_path,t.old_string,t.new_string,t.content,t.new_source];
  if(Array.isArray(t.edits))for(const e of t.edits)texts.push(e?.old_string,e?.new_string);
  const strings=texts.filter(x=>typeof x==='string');
  return strings.reduce((n,x)=>n+x.length,0)>EDIT_TEXT_LIMIT?null:strings.join('\n');
 }catch{return null;}
}
const CONDITIONAL=['impl-docker','impl-logs','impl-workspace'];
// #2179: the sections also chosen by what an edit writes (a migration of stored data, a calculation of money, a decision,
// match or parse of input; storedDataWord, moneyWord and decisionWord of src/guidance-section.mjs), and that text: the edit tool's strings without its path, or the Bash command that statically
// writes the file without the words that are paths by their position (commandBody of src/bash-writes.mjs: the target of a
// redirection, the directory of cd, the files of sed, cat, cp...; a directory named tax-service or …-migration-fix is not
// what is written, however it is spelled). The text is never searched for something that looks like a path (review M1: only
// absolute paths were removed, so a relative or ~ path counted, and a sed address such as '/x/d' was removed as one).
// null when it cannot be read or is over the cap: then only the path decides (nothing more is given).
const BY_BODY=['storage','money','decision'];
// Review L1: what the header of a section chosen by the text says (its word, and what to do now that the edit is made).
const BODY_HEADER={
 storage:{word:storedDataWord,names:'保存済みデータの移し替えの語',then:'移し替えの処理を書いた・変えたなら、続く変更の前に「書く前に」のscenarioをtestにする'},
 money:{word:moneyWord,names:'金額の計算の語',then:'金額の計算を書いた・変えたなら、続く変更の前に下の点を確かめ、「書く前に」のscenarioをtestにする'},
 decision:{word:decisionWord,names:'判定・照合・解析の記述',then:'判定・照合・解析を書いた・変えたなら、続く変更の前に「書く前に」のscenarioをtestにする'},
};
// #2179 (x2179h): the BY_BODY sections a read of code chooses: by the paths read, and by their text (regular files under
// cwd, together at most EDIT_TEXT_LIMIT characters; a file over it is not read). Any error chooses by the paths only.
function readSections(cwd,paths){
 let body='';
 try{
  if(typeof cwd==='string'&&path.isAbsolute(cwd))for(const p of paths){
   const file=path.resolve(cwd,p),st=fs.statSync(file,{throwIfNoEntry:false});
   if(!st?.isFile()||body.length+st.size>EDIT_TEXT_LIMIT)continue;
   body+=fs.readFileSync(file,'utf8')+'\n';
  }
 }catch{body='';}
 try{return sectionsFor(paths,[],false,{body:body||null}).filter(s=>BY_BODY.includes(s.id));}catch{return [];}
}
function editBody(input){
 try{
  const t=input?.tool_input??{},bash=input?.tool_name==='Bash',texts=bash?[t.command]:[t.old_string,t.new_string,t.content,t.new_source];
  if(Array.isArray(t.edits))for(const e of t.edits)texts.push(e?.old_string,e?.new_string);
  const strings=texts.filter(x=>typeof x==='string');
  if(strings.reduce((n,x)=>n+x.length,0)>EDIT_TEXT_LIMIT)return null;
  return bash?strings.map(x=>commandBody(x,{launch:LAUNCH})).join('\n'):strings.join('\n');
 }catch{return null;}
}
// Facts select guidance from this call's current project, never persisted state.
function projectFactsOf(cwd,probe,touch={}){
 const facts=probe(cwd);
 return {docker:touch.docker?true:facts.docker,workspace:touch.workspace?true:facts.workspace};
}
// {output: JSON string or '', section}. stateDir holds one marker file per session and section.
export function editContext(input,{stateDir=defaultStateDir(),packageRoot,probe=projectFacts,...rest}={}){
 const sid=input?.session_id;
 if(typeof sid!=='string'||!sid)return {output:'',section:null};
 // Pure target discovery precedes any state capability check. A create may still
 // record work facts even when it contributes no guidance of its own.
 let target=hookTargets(input,'home' in rest?{home:rest.home}:{});
 if(!target.trigger&&!target.create&&!target.createDocs)return {output:'',section:null};
 // Validate storage before any notice observation can create a lock or retire a record.
 const capability=rest.storageReady??storageCapability(stateDir);
 const recordable=()=>validNoticeContext(input)&&capability();
 // Every section given already: nothing to read or lex.
 const aid=input?.agent_id;
 // #2325: a section counts as given when its marker says delivered, or while the call that gave it is not over (a lost
 // one is given again: src/notice-delivery.mjs). Marks of the work (WORK, DOCS, CREATED) are plain markers: present.
 let transcript;const tr=()=>transcript??=responseTranscript(input).file;
 // A failed release of our own lock is uncertain for the rest of this call.
 const unavailable=new Set();
 const given=id=>{
  if(!recordable()||unavailable.has(id))return false;
  const file=markerOf(sid,stateDir,id,aid),m=readMarker(file),recovery={};
  if(m?.fact)return true;
  let state=noticeState(file,input,tr(),m,recovery);
  if(state==='unknown'&&!recovery.releaseFailed){
   if(m&&recovery.canRetire)removeIfSame(file,m.raw,recovery);
   if(!recovery.releaseFailed)state=noticeState(file,input,tr(),undefined,recovery);
  }
  if(recovery.releaseFailed){unavailable.add(id);return false;}
  return state==='pending'||state==='delivered';
 };
 if(SECTIONS.every(s=>given(s.id)))return {output:'',section:null};
 // #2179: a main-thread worktree-create names the Skill (its output holds the start): the entry line is not added later.
 if(recordable()&&target.create&&!(typeof aid==='string'&&aid)){try{ownDir(stateDir);publishNotice(markerOf(sid,stateDir,ENTRY,aid),JSON.stringify({fact:true}));}catch{/* unmarked: the line may come once */}}
 const mark=id=>{if(!recordable())return;try{ownDir(stateDir);publishNotice(markerOf(sid,stateDir,id,aid),JSON.stringify({fact:true}));}catch{/* there already, or unmarked: a read in a worktree still counts */}};
 // The mark of a worktree made (CREATED, below), also when the call does nothing else (review M-3).
 // (CodeRabbit 5th on cddaf73c3) worktree-create of the type docs marks the work as documents (DOCS), as a start of
 // documents only does: a read of code to check a document gives no code sections; a start of code (WORK) or an edit
 // still gives them.
 if(target.create)mark(CREATED);
 if(target.createDocs)mark(DOCS);
 if(!target.trigger)return {output:'',section:null};
 // #2179: a read of code gives the check before a change only inside ASC work on code: a start of code in this call or
 // before it (WORK; a start whose paths are not documents only), or, unless a start of documents only came before
 // (DOCS; review M-1: a document-only task in a worktree that reads code to check it does not pay for the code sections),
 // worktree-create in this call or before it (CREATED) or a path or cwd in an ASC worktree. An investigation or a review
 // elsewhere, and a read-only subagent (Explore, Plan) anywhere, get nothing. The marks stay after a compaction
 // (forgetGiven; review M-2): they are the state of the work, not sections given.
 if(target.trigger==='start')mark(changesCode(target.paths,[],target.unknown)?WORK:DOCS);
 const has=id=>recordable()&&([WORK,DOCS,CREATED].includes(id)?readMarker(markerOf(sid,stateDir,id,aid))!==null:given(id));
 const work=()=>!READ_ONLY_AGENTS.has(input?.agent_type)&&(has(WORK)||(!has(DOCS)&&(target.create||target.worktree||has(CREATED))));
 // A read that gives no section of its own (outside ASC work, or both given already) still writes the text of a commit
 // or a PR of the same command: that text gets the writing sections as without the read (review: CodeRabbit).
 // #2179 (x2179h): a read also gives the sections chosen by what the code read is about (money, stored data, a decision:
 // by its paths, and by the text of the files read), not given yet: they say what to decide before the change, so with
 // the write's result they came after it. The text is read only while one of them is not given.
 const readChosen=target.trigger==='read'&&work()&&BY_BODY.some(id=>!has(id))?readSections(input.cwd,target.paths).filter(s=>!has(s.id)):[];
 if(target.trigger==='read'&&(!work()||(READ_SECTIONS.every(has)&&!readChosen.length))){
  if(!target.texts)return {output:'',section:null};
  target={trigger:'text',paths:[],unknown:false,texts:target.texts};
 }
 // The authorization section by the edit's own text (#2179), read only while that section is not given; an error in
 // reading it gives no such section (fail-open), never fewer of the others.
 let authzWord=null;
 if((target.trigger==='edit'||target.trigger==='write')&&!given(AUTHZ)){try{authzWord=editAuthzWord(input,target.paths);}catch{authzWord=null;}}
 // Every section of the paths not given yet in this session (or subagent); the common one comes with the first.
 // Conditional guidance uses the current project observation once in this call and the edit's own text.
 // No persisted facts are consulted. Text-only calls and already delivered paragraphs need no project probe.
 const wantFacts=target.trigger!=='text'&&target.trigger!=='read'&&target.trigger!=='create'&&CONDITIONAL.some(id=>!given(id));
 let facts;try{facts=wantFacts?{...projectFactsOf(input.cwd,probe,CONFIG_TOUCH(target.paths,editText(input))),text:editText(input)}:{docker:false,workspace:false,text:''};}catch{facts={docker:null,workspace:null,text:null};}
 // #2179: what the edit writes, read only at an edit or a static write and while a section chosen by it is not given
 // (so also after every conditional paragraph was given).
 if((target.trigger==='edit'||target.trigger==='write')&&BY_BODY.some(id=>!given(id)))facts={...facts,body:editBody(input)};
 // A read: the sections every change of code gets (READ_SECTIONS), whole as at a write; the sections of the paths
 // written (tests, stored data, boundaries, authorization) and the conditional paragraphs stay with the write.
 const matched=target.trigger==='create'?SECTIONS.filter(s=>s.id===CREATE_SECTION):target.trigger==='text'?textSectionsFor(target.texts):target.trigger==='read'?[...SECTIONS.filter(s=>READ_SECTIONS.includes(s.id)||readChosen.includes(s)),...(target.texts?textSectionsFor(target.texts):[])]:sectionsFor(target.paths,target.texts??[],target.unknown,facts);
 const byText=s=>s.id===AUTHZ&&!!authzWord&&!matched.includes(s);
 // Review L1: the word of a section that only the written text chose (the path alone would not give it), else null.
 // An error here leaves the plain header; it never drops a section.
 let byPath=matched;
 if(typeof facts.body==='string'&&matched.some(s=>BY_BODY.includes(s.id))){try{byPath=sectionsFor(target.paths,target.texts??[],target.unknown,{...facts,body:null});}catch{byPath=matched;}}
 const bodyWord=s=>{try{return BODY_HEADER[s.id]&&!byPath.includes(s)?String(BODY_HEADER[s.id].word(facts.body)??'').replace(/[`\s]+/g,' ').slice(0,60)||null:null;}catch{return null;}};
 const given0=given;
 // #2179: the brief of a commit is not given when the whole writing sections are given already or come in this call.
 const whole=WRITING_FULL.every(id=>given0(id)||matched.some(s=>s.id===id));
 const pending=SECTIONS.filter(s=>matched.includes(s)||byText(s)).filter(s=>!(s.brief&&whole)).filter(s=>!given0(s.id));
 // start names the Skill itself: a main-thread start marks the entry line given even when it has no new section (a start
 // of documents after a commit), so a later change of code does not add the line.
 const mainThread=!(typeof aid==='string'&&aid);
 if(recordable()&&target.trigger==='start'&&mainThread){try{ownDir(stateDir);publishNotice(markerOf(sid,stateDir,ENTRY,aid),JSON.stringify({fact:true}));}catch{/* unmarked: the line may come once more */}}
 if(!pending.length)return {output:'',section:null};
 const found=pending.map(s=>({s,g:guidanceOf(s,...(packageRoot?[packageRoot]:[]))})).filter(x=>x.g);
 if(!found.length)return {output:'',section:null};
 // #2179: a section the model read whole in this session is marked given without giving it again (alreadyRead).
 const read=recordable()?alreadyRead(input,{stateDir,storageReady:recordable}):()=>false;
 const seen=found.filter(({g})=>{try{return (g.matches??g.parts).every(t=>read(t));}catch{return false;}});
 if(recordable()&&seen.length){try{ownDir(stateDir);for(const {s} of seen){try{publishNotice(markerOf(sid,stateDir,s.id,aid),JSON.stringify({delivered:input?.tool_use_id??''}));}catch{/* given already */}}}catch{/* unmarked: checked again next time */}}
 const toGive=found.filter(x=>!seen.includes(x));
 if(!toGive.length)return {output:'',section:null,read:seen.map(({s})=>s.id)};
 const where=target.trigger==='create'?'worktree-createで作った作業場所でコードを書く前に読む':target.trigger==='read'?`Bashで読んだコード ${target.paths.slice(0,3).join(', ')}${target.paths.length>3?' 等':''} を変える前に読む${target.texts?`節と、${target.texts.map(x=>TEXT_LABEL[x]).join('・')}を書く操作に当てはまる`:''}`:target.trigger==='text'?`${target.texts.map(x=>TEXT_LABEL[x]).join('・')}を書く操作に当てはまる`:target.paths.length?`${LABEL[target.trigger]} ${target.paths.slice(0,3).join(', ')}${target.paths.length>3?' 等':''} に当てはまる`:`${target.trigger==='start'?'startに--pathが無い':'書き込むpathを静的に決められない'}ので既定の`;
 // (The writing sections of an earlier commit or PR do not count: they say nothing of the ASC procedure.)
 // The first guidance of a main-thread session that did not come from start also says where the ASC procedure is: a
 // change request without Issue/PR words may not have reached it (start's own output already names it; a subagent works
 // inside its coordinator's ASC work).
 // A change of documents gives only the writing sections (#2076), so the line has its own marker: given with them, it
 // is not given again with the first change of code.
 const first=(target.trigger==='edit'||target.trigger==='write'||target.trigger==='read')&&mainThread&&!given(ENTRY)&&!SECTIONS.some(s=>!s.writing&&given(s.id));
 // #2179 (C6): the Skill tool first (the model that reads the file directly went on to explore with more requests); the path for a Host without it.
 const entry=first?`変更を伴う作業のASCの手順（作業場所の決定と\`start\`から）は\`asc\` Skillにある（このsessionで呼ぶか読んでいれば繰り返さない。Skillツールが無ければ${shown(input.cwd,skillFile('skills/asc/SKILL.md',...(packageRoot?[packageRoot]:[])))}）。\n`:'';
 // The exclusive create is the once-per-session decision: of concurrent hooks only the one that created a marker prints
 // that section.
 // An existing claim suppresses this call. Lock uncertainty shows ordinary guidance without
 // recording delivery; safety rules separately request Host confirmation. Other storage failures remain advisory.
 // #2325: the marker is pending (this call's id and the start of the section's text) until a later call finds the text
 // in what reached the model (src/notice-delivery.mjs).
 const claim=(id,text,content=pendingContent(input,text))=>{if(recordable()&&!unavailable.has(id))publishNotice(markerOf(sid,stateDir,id,aid),content);};
 const mine=toGive.filter(({s,g})=>{
  if(!recordable()||unavailable.has(s.id))return true;
  const file=markerOf(sid,stateDir,s.id,aid),content=pendingContent(input,g.text);
  try{claim(s.id,g.text,content);return true;}
  catch(error){
   // Own publication failure must not be mistaken for a live peer merely because its lock remains.
   const publication=publicationOutcome(error);
   if(publication&&(publication.releaseFailed||['failed','published'].includes(publication.state)))return true;
   if(readMarker(file)?.raw===content)return true;
   return !['pending','delivered'].includes(noticeState(file,input,tr()));
  }
 });
 if(!mine.length)return {output:'',section:null};
 if(first){try{claim(ENTRY,entry);}catch{/* unmarked: the line may come once more */}}
 const note=mine.findIndex(({s})=>s.writing);
 // #2179: the operation (where) and the once-per-session note are said once, in a line before the sections; each section
 // then names only its source (with what of it comes elsewhere). The authorization section by the edit's text keeps its
 // own header (it says why it comes and that it comes after the edit), and so do the stored-data and money sections
 // chosen by the edit's text alone (review L1: their rules say "before writing it", and they arrive after it).
 const late=(source,names,word,then)=>`ASCの案内（${source}。書き込む内容に${names}（\`${word}\`）があるので示す節。この案内はその編集の後に届く。${then}。このsessionでは1回だけ示す）`;
 const header=(s,g)=>{
  if(byText(s))return late(g.source,'認可の語',authzWord,'認可の関数を変えたなら、続く変更の前に下の反例をtestにする');
  const w=bodyWord(s);
  return w?late(g.source,BODY_HEADER[s.id].names,w,BODY_HEADER[s.id].then):`【${g.source}${s.common?'。変更の前に1回':''}】`;
 };
 const top=mine.some(({s})=>!byText(s)&&!bodyWord(s))?`ASCの案内（${where}節。各節はこのsessionで1回だけ示す）\n`:'';
 const text=entry+top+mine.map(({s,g},i)=>`${i===note?WRITING_NOTE:''}${header(s,g)}\n${g.text}`).join('\n\n');
 const output=JSON.stringify({hookSpecificOutput:{hookEventName:'PreToolUse',additionalContext:text}});
 const specific=mine.find(({s})=>!s.common)??mine[0];
 return {output,section:specific.s.id,sections:mine.map(({s})=>s.id),...(seen.length?{read:seen.map(({s})=>s.id)}:{})};
}
// The hook input on stdin (at most maxBytes, 2 seconds).
function readInput(stream,{timeoutMs=2000,maxBytes=1<<20}={}){
 return new Promise(resolve=>{
  const chunks=[];let size=0,done=false;
  const finish=(incomplete=false)=>{
   if(done)return;
   done=true;clearTimeout(timer);stream.removeAllListeners?.('data');stream.pause?.();stream.unref?.();stream.destroy?.();
   const text=Buffer.concat(chunks).toString('utf8');noteHookInput(text);
   resolve({text,incomplete});
  };
  const fail=()=>finish(true);
  const timer=setTimeout(fail,timeoutMs);
  stream.on('data',chunk=>{
   const bytes=typeof chunk==='string'?Buffer.from(chunk):chunk;
   if(size+bytes.length>maxBytes){chunks.push(bytes.subarray(0,maxBytes-size));finish(true);return;}
   chunks.push(bytes);size+=bytes.length;
  });
  stream.on('end',()=>finish());stream.on('error',fail);
 });
}
export async function readStdin(stream=process.stdin,options){
 const {text,incomplete}=await readInput(stream,options);
 return incomplete?'':text;
}
// The distributed reviewer subagent (Agent/Task, subagent_type asc-independent-reviewer) is recognised by its prepared
// request (an absolute .../request.md whose sibling status.json says prepared, written by `host-session claude-subagent`):
// the model-selection gate does not stop the model host-session chose for it, and an unprepared launch gets a note.
// #2716: the refusal of a background or unprepared launch (reviewWaitDecision, off by default since #2186,
// ASC_REVIEW_WAIT=1 turned it on) is gone: `host-session claude-subagent --complete` holds the review to its request.
const REVIEWER='asc-independent-reviewer',REVIEW_DOC='skills/asc/references/host-session-details.md#claude-codeのサブエージェントで行う';
// A candidate is an absolute path that starts at a slash (or a drive letter, C:\ or C:/) and ends at request.md before
// the end, a space or a closing mark (a quote, bracket, comma...; a sentence's full stop may follow), never before a
// character a file name continues with (request.md~). Starts after the start of a line, a space or an opening mark come
// first, so a full path with non-ASCII directories (/tmp/会社/資料/request.md) is not crowded out by its suffixes; starts
// after any other character no path part holds (a Japanese word) follow; it may hold spaces (/Users/Jane Doe/...), like
// host-session's own check (prompt.includes(request)). Backslashes are read as slashes to find it, and the prompt's own text is checked.
// Occurrences are read from the last (the path a parent writes after examples). Bounded: the first 64 KiB of the prompt,
// 8 occurrences, 8 candidates each, 4096 characters back, and a regular status.json of at most 64 KiB that records this
// request (the same text, the same path with either separator, or the same file through a link) as prepared.
const PROMPT_LIMIT=65536,OCCURRENCE_LIMIT=8,CANDIDATE_LIMIT=8,STATUS_LIMIT=65536,PATH_LIMIT=4096;
const sameSeparators=p=>p.replaceAll('\\','/');
export function requestCandidates(prompt){
 const raw=String(prompt??'').slice(0,PROMPT_LIMIT),text=sameSeparators(raw),found=[];
 const opens=i=>i<0||!/[\w./:-]/.test(text[i]),strictOpens=i=>i<0||/[\s"'`(（<「『【[*=、。,;：]/.test(text[i]);
 for(let at=text.lastIndexOf('/request.md'),seen=0;at>=0&&seen<OCCURRENCE_LIMIT;at=at?text.lastIndexOf('/request.md',at-1):-1){
  const end=at+'/request.md'.length;
  const next=text[end];
  if(next!==undefined&&!/[\s"'`)）>」』】\]*,;:!?、。]/.test(next)&&!(next==='.'&&!/\w/.test(text[end+1]??'')))continue;
  seen++;
  const line=Math.max(text.lastIndexOf('\n',at)+1,at-PATH_LIMIT);
  for(const open of [strictOpens,opens]){
   for(let p=at,n=0;p>=line&&n<CANDIDATE_LIMIT;p--){
    if(text[p]!=='/')continue;
    const start=p>=2&&text[p-1]===':'&&/[A-Za-z]/.test(text[p-2])?p-2:p;
    if(start===p&&text[p-1]===':')continue;
    if((start===line||open(start-1))&&!found.includes(raw.slice(start,end))){found.push(raw.slice(start,end));n++;}
   }
  }
 }
 return found;
}
export function preparedRequest(prompt){return Boolean(preparedStatus(prompt));}
function preparedStatus(prompt){
 for(const request of requestCandidates(prompt)){
  try{
   const file=path.join(path.dirname(request),'status.json'),st=fs.lstatSync(file);
   if(!st.isFile()||st.size>STATUS_LIMIT)continue;
   const s=JSON.parse(fs.readFileSync(file,'utf8'));
   if(s?.status!=='prepared'||typeof s.request!=='string')continue;
   if(s.request===request||sameSeparators(s.request)===sameSeparators(request)||fs.realpathSync(s.request)===fs.realpathSync(request))return s;
  }catch{/* not a prepared directory: try the next candidate */}
 }
 return null;
}
// Git's global options before the subcommand: {dirs (the -C words), redirected (a Git or work tree named apart), sub, rest}.
const GIT_VALUED=new Set(['-c','--exec-path','--namespace','--config-env','--super-prefix','--list-cmds','--attr-source']);
function gitCall(words){
 const dirs=[];let redirected=false,i=1;
 for(;i<words.length&&words[i].v.startsWith('-');i++){
  const a=words[i].v;
  if(a==='-C'){dirs.push(words[i+1]);i++;continue;}
  if(a==='--git-dir'||a==='--work-tree'){redirected=true;i++;continue;}
  if(a.startsWith('--git-dir=')||a.startsWith('--work-tree='))redirected=true;
  // #2326 (review M1): a configured work tree or Git directory names another place too.
  else if(a==='-c'||a==='--config-env'){if(/^core\.(?:worktree|bare)\b/i.test(words[i+1]?.v??'')||words[i+1]?.expand)redirected=true;i++;}
  else if(GIT_VALUED.has(a))i++;
 }
 return {dirs,redirected,sub:words[i]?.v,rest:words.slice(i+1)};
}
/** #2326: the Claude Code settings files whose permission rules judge a Bash call: the user's, the session start
 * directory's, the worktree's and its main checkout's (shared and local), CLAUDE_PROJECT_DIR's and the managed one. */
export function commitSettingsFiles(cwd,worktree,{env=process.env,platform=process.platform,managed:managedFile}={}){
 const roots=new Set([cwd,worktree]);
 try{const m=/^gitdir:\s*(.+)$/m.exec(fs.readFileSync(path.join(worktree,'.git'),'utf8'));if(m){const g=path.resolve(worktree,m[1].trim());const i=g.lastIndexOf(`${path.sep}.git${path.sep}worktrees${path.sep}`);if(i>=0)roots.add(g.slice(0,i));}}catch{/* a main checkout, or no worktree: its own root is read */}
 if(typeof env.CLAUDE_PROJECT_DIR==='string'&&path.isAbsolute(env.CLAUDE_PROJECT_DIR))roots.add(env.CLAUDE_PROJECT_DIR);
 const config=env.CLAUDE_CONFIG_DIR||path.join(os.homedir(),'.claude');
 const managed=managedFile??(platform==='darwin'?'/Library/Application Support/ClaudeCode/managed-settings.json':platform==='win32'?'C:\\Program Files\\ClaudeCode\\managed-settings.json':'/etc/claude-code/managed-settings.json');
 // CodeRabbit on #2335: the managed-settings.d/ drop-ins beside the managed file (*.json, no dotfiles, in name order).
 let dropIns=[];
 try{const d=path.join(path.dirname(managed),'managed-settings.d');dropIns=fs.readdirSync(d).filter(n=>n.endsWith('.json')&&!n.startsWith('.')).sort().map(n=>path.join(d,n));}catch{/* none */}
 return [...new Set([path.join(config,'settings.json'),...[...roots].flatMap(r=>[path.join(r,'.claude','settings.json'),path.join(r,'.claude','settings.local.json')]),managed,...dropIns])];
}
/** Whether a Claude Code permission rule (`Bash`, `Bash(<pattern>)` with `*` and a legacy `:*` prefix) matches one of the
 * commands. A rule that is not a Bash rule does not; the matching leans to "matches" (a wider pattern stops the commit). */
export function bashRuleMatches(rule,commands){
 if(typeof rule!=='string')return false;
 const r=rule.trim();
 if(r==='Bash')return true;
 const m=/^Bash\((.*)\)$/s.exec(r);if(!m)return false;
 let p=m[1].trim();const prefix=p.endsWith(':*');if(prefix)p=p.slice(0,-2);
 let re=p.split('*').map(x=>x.replace(/[.+?^${}()|[\]\\]/g,'\\$&')).join('.*');
 if(prefix)re+='(?:\\s.*)?';else if(re.endsWith(' .*'))re=`${re.slice(0,-3)}(?: .*)?`;
 const rx=new RegExp(`^${re}$`,'s');
 return commands.some(c=>rx.test(c));
}
/** #2326: the deny a settings rule gives a bare git add or commit, applied to the chain's git -C form (and to a
 * commit behind a launcher, options.at); null if none. An ask rule of the settings is the Host's own and not judged here
 * (the hook never asks), nor is a settings file that cannot be read (options.failClosed: it throws, check.failed). */
export function commitRuleDecision(cwd,worktree,options={}){
 // A launcher's commit is matched as the plain commit the Host matches: its own text only (options.exact).
 const commands=[...(options.exact?[]:['git add','git add -A','git commit','git commit -F x','git commit -m x']),...(options.commands??[])];
 for(const file of options.files??commitSettingsFiles(cwd,worktree,options)){
  let json;
  // CodeRabbit on cf9247bdd: with no Host behind the call (options.failClosed) a settings file that exists but cannot be
  // read or parsed is a judgement that failed (check.failed), as main stopped it; the hook skips it (the Host decides)
  try{json=JSON.parse(fs.readFileSync(file,'utf8'));}catch(error){if(options.failClosed===true&&error?.code!=='ENOENT'&&error?.code!=='ENOTDIR')throw error;continue;}
  const list=json?.permissions?.deny;
  if(!Array.isArray(list))continue;
  const hit=list.find(rule=>bashRuleMatches(rule,commands));
  if(hit)return guided('deny','commit.rule',`${options.guard??'ASCの鎖'}：Hostの設定（${file}）のdenyの規則「${hit}」は\`git add\`・\`git commit\`に当たるが、Claude Codeは命令の先頭で照合するので、${options.at??'鎖の`git -C <worktree> commit`'}には効かない。その規則のとおりに扱う（commitしない）。`);
 }
 return null;
}

// #2681 (the coordinator's decision, comment 8290078809): a Host deny rule for git add or commit, applied to a top-level
// `git -C <dir> add|commit` and to a `git commit` that a launcher read as written starts (setsid, stdbuf, mise exec --,
// flock: launchedCommand). Claude Code matches a rule such as `Bash(git commit:*)` against the command's start, so these
// forms would pass it; the rule is the user's own, so it is applied here (commit.rule). The chain's form (review-run
// --pre-commit && git add && git commit && review-run) is a recommendation and is not judged.
const LEADING_WORDS=new Set(['if','then','elif','else','while','until','do','!','{','time']),LAUNCH_ROW=16;
export function commitFormRuleDecision(input,options={}){
 if(input?.tool_name!=='Bash')return null;
 const command=String(input.tool_input?.command??'');
 if(!/\bgit\b/.test(command)||!/\b(?:add|commit)\b/.test(command))return null;
 const cwd=typeof input.cwd==='string'&&path.isAbsolute(input.cwd)?input.cwd:null;
 if(!cwd)return null;
 let words=[];const cmds=[];
 // a redirection and its target word are not words of the command (git -C d 2>/dev/null commit is one command: CodeRabbit)
 const toks=lex(command);
 for(let i=0;i<toks.length;i++){
  const t=toks[i];
  if(t.t==='w'){words.push(t);continue;}
  if(t.t==='redir'){if(t.v!=='<<'&&t.v!=='<<-'&&toks[i+1]?.t==='w')i++;continue;}
  if(words.length)cmds.push(words);words=[];
 }
 if(words.length)cmds.push(words);
 // the rule is matched on the command as the Host would match its plain form (exact: not on fixed add and commit forms,
 // so a rule on git add -A does not stop git -C d add src/a.js: CodeRabbit)
 const rule=(dir,texts,at)=>commitRuleDecision(cwd,dir,{...options.commitRules,commands:texts,exact:true,at,guard:'ASC',failClosed:options.failClosed});
 for(const all of cmds){
  // a command in a compound form (if … then, while … do, !, {) starts after its reserved words
  let ws=all;while(ws.length>1&&!ws[0].expand&&LEADING_WORDS.has(ws[0].v))ws=ws.slice(1);
  // launchers in a row (setsid flock /tmp/l git commit), each read as written, up to LAUNCH_ROW (CodeRabbit)
  let k=0;
  for(let n=0;n<LAUNCH_ROW&&ws[k]&&ws[k].v!=='git';n++){const j=launchedCommand(ws.slice(k).map(w=>w.v));if(!j)break;k+=j;}
  if(ws[k]?.v!=='git')continue;
  const g=gitCall(ws.slice(k));
  // the words the rule is matched on up to the subcommand are read as written; the message and paths after it may expand
  // (a -C whose value is not written: review of #2681, part 1 M2)
  const dirWords=new Set(g.dirs);
  if(ws.slice(0,ws.length-g.rest.length).some(w=>w.expand&&!dirWords.has(w))||g.dirs.some(w=>!w))continue;
  // each -C is taken relative to the one before it, as Git does (git -C a -C b: a/b); where a -C value is not written,
  // the rules are read from the shell's directory (the user's, the managed and that directory's settings)
  const dir=!g.dirs.length?null:g.dirs.some(w=>w.expand||!w.v)?cwd:path.resolve(cwd,...g.dirs.map(w=>w.v)),shown=g.dirs.map(w=>`-C ${w.v}`).join(' ');
  if(k>0){
   // a launcher's commit, with or without -C, in the directory it names or the shell's
   if(g.sub!=='commit')continue;
   // matched as written and as the plain form without -C (mise exec -- git -C d commit as git commit: CodeRabbit)
   const d=rule(dir??cwd,[ws.slice(k).map(w=>w.v).join(' '),['git',g.sub,...g.rest.map(w=>w.v)].join(' ')],'launcherの後ろの`git commit`');
   if(d)return d;continue;
  }
  if(!dir||(g.sub!=='add'&&g.sub!=='commit'))continue;
  const d=rule(dir,[['git',g.sub,...g.rest.map(w=>w.v)].join(' ')],`\`git ${shown} ${g.sub}\``);
  if(d)return d;
 }
 return null;
}

// The permission decisions of the hook, in order; the first deny wins. The hook never asks: an operation that is
// dangerous outside ASC's own rules is left to the Host's permissions, its sandbox and the protection of what it changes
// (branch protection, rulesets, least privilege). #2681 (the coordinator's decision, comment 8290078809): by default the
// only refusals are a recursive deletion of an explicit root (/, home, the temp roots, the repository root, .git; #2075,
// src/delete-guard.mjs) and a user's own Host deny rule for git add or commit in the -C form (commitFormRuleDecision).
// Opt-in: a `gh pr merge` without the expected HEAD or without passed merge-check evidence (ASC_MERGE_GUARD=1; #2116,
// #2314: src/merge-guard.mjs, src/merge-evidence.mjs), a gh api write that forces a ref, writes a default branch or
// deletes the repository (ASC_GH_WRITE_GUARD=1; src/gh-api-write.mjs) and a Bash write into the Claude Code memory
// (ASC_MEMORY_GUARD=1; #2593). The external-change guard (src/external-change-guard.mjs) is not one of them: it refuses
// nothing, and toolDecision uses it to read the scripts and the wrapper "$@" commands the command runs, so the guards
// above judge them. Each is a function
// (input, options) -> null | {decision: 'deny', reason}, without network or process. A decision that fails gives
// nothing: the call is left to the Host (#2829 D1: but a Bash merge's words are refused, unreadMergeDecision, opt-in).
export const DECISIONS=[deleteDecision,memoryWriteDecision,mergeDecision,mergeEvidenceDecision,ghWriteDecision,commitFormRuleDecision];
// the guards that judge the code of a script file run as written directly (toolDecision): merge and gh api (#2681: not
// the delete guard, which judges only a root written in the Bash command itself: PR #2869 comment 8298161721)
const SCRIPT_DECISIONS=[mergeDecision,mergeEvidenceDecision,ghWriteDecision];
// the kinds of a decision given only because a value or a form in the code is not read (a deletion target from a variable
// not known, an operation chosen by a value, nesting too deep, a dialect): in a script file they keep the decision the
// Bash command had without the script's code (the owner's decision: code that only cannot be read is not refused), so a
// script that deletes its own "$D/slot$i" or runs gh "$@" with words not known is not newly stopped. A merge, a deletion
// of a root, home or a place outside the worktree, and a gh api write read as such keep their decision.
const UNREAD_KINDS=new Set(['merge.chosen','merge.deep','merge.dialect','merge.queue.unreadable','merge.queue.deep','ghapi.unread']);
// #2281: the guards answer null both for a call they do not apply to and for an input they cannot read, so the shape of
// what they read is checked here first: a wrong shape is not judged (nothing in the hook reads it; the Host decides).
// A tool name the guards do not read (Read, an MCP tool under a wider matcher) is not judged; optional fields stay optional.
// #2716: only the tools something in the hook reads are checked for a wrong shape or a broken agent_id (JUDGED_TOOLS:
// Bash and Monitor for the decisions, Agent and Task for the model-selection gate of preToolUse).
export const JUDGED_TOOLS=new Set(['Bash','Monitor','Agent','Task']);
const plainObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const optional=(v,type)=>v===undefined||typeof v===type;
function malformedInput(input){
 if(!plainObject(input)||typeof input.tool_name!=='string'||!input.tool_name)return true;
 const tool=input.tool_name,t=input.tool_input;
 if(!JUDGED_TOOLS.has(tool))return false;
 if(!noticeThread(input).valid||!optional(input.cwd,'string'))return true;
 if(tool==='Bash')return !plainObject(t)||typeof t.command!=='string'||!t.command.trim()||!optional(t.run_in_background,'boolean');
 if(tool==='Agent'||tool==='Task')return !plainObject(t)||!optional(t.prompt,'string')||!optional(t.subagent_type,'string')||!optional(t.run_in_background,'boolean');
 return false;
}
// #2829 (D1, the coordinator's decision (a)): a Bash call the hook could not read whole (over the input limit, cut off,
// a shape it cannot read) or whose judgement threw is refused only when its readable text holds the words of a merge
// (gh … pr … merge, gh … api … merge, enqueuePullRequest, mergePullRequest), as the merge rule is ASC's own work rule;
// anything else gets no decision (the Host decides). Only the words are looked for: nothing is lexed. Each word is
// searched for after the one before it (linear in the text, as merge-guard's `after`).
const follows=(...res)=>s=>{let at=0;for(const re of res){re.lastIndex=at;const m=re.exec(s);if(!m)return false;at=m.index+m[0].length;}return true;};
const MERGE_WORDS=[follows(/\bgh\b/g,/\bpr\b/g,/\bmerge\b/g),follows(/\bgh\b/g,/\bapi\b/g,/\bmerges?\b|enqueuePullRequest|mergePullRequest/g),s=>/enqueuePullRequest|mergePullRequest/.test(s)];
/** Whether a text holds the words of a merge (#2829 D1; the words only, nothing lexed). */
export const mergeWordsIn=text=>typeof text==='string'&&MERGE_WORDS.some(t=>t(text));
const UNREAD_MERGE_REASON='ASCのhookの読取り：mergeの語を含むBashの命令を読み切れなかった（入力が上限を超えた・形を読めない・判定に失敗した）ので、merge-checkを経たmergeか確かめられない。';
/** The deny of a Bash call the hook could not read or judge whose text holds a merge's words (#2829 D1), else null.
 * env (default process.env): on only with ASC_MERGE_GUARD=1, as the rest of the merge refusals (mergeGuardOn). */
export function unreadMergeDecision(text,env=process.env){return mergeGuardOn(env)&&mergeWordsIn(text)?guided('deny','merge.unread',UNREAD_MERGE_REASON):null;}
// The readable text of a Bash call's input that the hook could not read as a whole: its command, else the input as JSON.
// (An input whose fields throw when read gives null.)
const bashText=input=>{
 try{
  if(input?.tool_name!=='Bash')return null;
  const t=input.tool_input;if(typeof t?.command==='string')return t.command;
  return JSON.stringify(t)??null;
 }catch{return null;}
};
// The hook's raw input that it could not parse (cut at the limit, a time-out, invalid JSON): a Bash call (its tool_name,
// which the Host writes before tool_input) with a merge's words is refused; anything else gets nothing.
// A JSON string escape (\n, \t, \", \\, \uXXXX) is read as a space, so a word after a new line or a tab is a word.
const RAW_BASH=/"tool_name"\s*:\s*"Bash"/,JSON_ESCAPE=/\\(?:u[0-9a-fA-F]{4}|.)/g;
/** The PreToolUse output of unreadMergeDecision for a Bash command (#2829 D1): a deny, or ''. */
export function unreadMergeOutput(command,env=process.env){const d=unreadMergeDecision(command,env);return d?permissionOutput(d):'';}
/** The PreToolUse output for a raw hook input that could not be read whole (#2829 D1): a deny, or ''. */
export function unreadHookOutput(text,env=process.env){
 const d=typeof text==='string'&&RAW_BASH.test(text)?unreadMergeDecision(text.replace(JSON_ESCAPE,' '),env):null;
 return d?permissionOutput(d):'';
}
// #2829 (D1): the hook judges an input of at most INPUT_LIMIT bytes; a longer one is read up to SCAN_LIMIT (the Codex
// adapter's bound) only to look for a merge's words in its Bash command.
const INPUT_LIMIT=1<<20,SCAN_LIMIT=8<<20;
// #2609 (C): how deep the commands that wrappers' "$@" run (bash w.sh bash w.sh …) are judged; deeper ones are refused.
const POSITIONAL_DEPTH=4;
/** The hook's decision on a tool call: a deny (guided, ASC's own rules above), or null. */
export function toolDecision(input,options={}){
 // #2186: an edit tool (Edit, Write, MultiEdit, NotebookEdit) is never refused here, whatever a decision says: a wrong
 // stop there leaves the user unable to implement at all.
 if(EDIT_TOOLS.has(input?.tool_name))return null;
 // #2829 (D1): a shape the hook cannot read gives no decision, except a Bash call holding a merge's words
 const env=options.env??process.env;
 try{if(malformedInput(input))return unreadMergeDecision(bashText(input),env);}catch{return unreadMergeDecision(bashText(input),env);}
 const positional=[],scripts=[],depth=Number.isSafeInteger(options.positionalDepth)?options.positionalDepth:0;
 let failed=false;
 // #2756: a command judged for the merge and gh api guards only (options.guardsOnly): those guards; a decision
 // that only says a form was not read (UNREAD_KINDS) adds nothing, as for the scripts. The Bash command with the values
 // written in itself (options.valuesTop; the coordinator's decision (b)) is only read: the values add no decision of the
 // guards on the command as written, only those on its scripts and "$@" commands
 const guardsOnly=options.guardsOnly===true;
 for(const decide of guardsOnly?options.valuesTop===true?[]:SCRIPT_DECISIONS:DECISIONS){
  // #2681: a command that a wrapper's "$@" runs (depth above 0) is not the Bash command itself: not judged for deletion
  if(decide===deleteDecision&&depth>0)continue;
  try{
   const d=decide(input,options);
   if(!d||guardsOnly&&kindsOf(d).every(k=>UNREAD_KINDS.has(k)))continue;
   if(d.decision==='deny')return d;
  }catch{failed=true;/* a decision that fails gives nothing in the hook (the call is left to the Host), except a merge's words (#2829 D1); see failClosed */}
 }
 // the reader (src/external-change-guard.mjs; #2681: it refuses nothing itself): the scripts the command runs and the
 // commands that a wrapper's "$@" runs with the literal words of its call, judged below
 try{externalChangeDecision(input,{...options,positional,scripts,literal:LITERAL,...guardsOnly?{}:{queryReader:queryFileReader}});}catch{failed=true;}
 // #2609 (C): each command a wrapper's "$@" runs is judged by every guard but the delete guard (#2681) as if written
 // directly where the wrapper runs (bash w.sh gh pr merge 1 as gh pr merge 1), so reading the wrapper's "$@" does not let
 // a merge through
 for(const x of positional){
  // #2681: the words given to code that is not read (x.unread), which may run them
  // #2708: x.via names where the command comes from (the interpreter code that starts it or deletes recursively)
  const at=x.via?`${x.via}（${x.command}）`:x.unread?`読み切れないcodeに渡す語が実行し得る命令（${x.command}）`:`wrapperのscriptが"$@"で実行する命令（${x.command}）`;
  // #2756 (the coordinator's decision (b)): the Bash command with the values the text fixes written in (x.guardsOnly:
  // R=<dir>; bash "$R/w.sh" gh pr merge 1 as R=<dir>; bash <dir>/w.sh gh pr merge 1) is read whole where the hook's
  // command runs, so its scripts are read as the direct form reads them (the writes, chmods, redirections, pipes and cd
  // before them); its scripts and "$@" commands are judged by the merge and gh api guards only (guardsOnly): the
  // values add no refusal for a form not read; past the depth it is not judged
  if(x.guardsOnly){
   // (review 007 M1) it stands for the hook's command, so it is judged at that depth: the commands its "$@" makes are as
   // deep as in the direct form (it is made only from the hook's own command, not inside its own reading, so this ends)
   if(depth>=POSITIONAL_DEPTH)continue;
   const d=toolDecision({...input,tool_name:'Bash',tool_input:{...input.tool_input,command:x.command}},{...options,positionalDepth:depth,guardsOnly:true,valuesTop:true});
   if(d?.decision==='deny')return guided('deny',kindsOf(d),`変数を字句の値として読んだ命令（${x.command}）：${d.reason}`);
   continue;
  }
  // words past the bounds or the depth are not judged one by one (#2681: code that only cannot be read is not refused,
  // nor a deletion there: PR #2869 comment 8298161721); with the merge guard, a merge written among them is still refused
  if(x.over||depth+1>=POSITIONAL_DEPTH){
   // (the merge words are looked for in the whole command, as for a call the hook could not read: merge guard only)
   let d=null;try{d=unreadMergeDecision(String(input.tool_input?.command??''),env);}catch{failed=true;}
   if(d?.decision==='deny')return d;
   continue;
  }
  // CodeRabbit (#2681): the command made is a shell command, judged as Bash also when the call was a Monitor's (the
  // delete and merge guards judge Bash only)
  const d=toolDecision({...input,tool_name:'Bash',...(x.cwd?{cwd:x.cwd}:{}),tool_input:{...input.tool_input,command:x.command}},{...options,positionalDepth:depth+1,valuesTop:false,...x.unread?{unreadTail:true}:{}});
  if(d?.decision==='deny')return guided('deny',kindsOf(d),`${at}：${d.reason}`);
 }
 // the code of each shell script file run (read by the external-change guard: from disk, or written in the Bash command)
 // is judged by the merge and gh api guards as the same code written directly where it runs (bash m.sh holding
 // gh pr merge 1 as gh pr merge 1), after the commands a wrapper's "$@" runs (their own reason first); a script not read
 // gives nothing, so its decision stays as before
 for(const x of scripts){
  // a command made of words given to code not read: which word starts a command there is not known (a document named as
  // such a word, v05/USAGE.md, is not a script that runs); only a file run by its path that may be executed is judged
  if(options.unreadTail&&!x.exec)continue;
  const at=`${x.written?'同じBash commandの中で書いて実行するfile':'実行するscript file'}（${x.path}）の中の命令`;
  for(const decide of SCRIPT_DECISIONS){
   let d;
   try{d=decide({...input,tool_name:'Bash',...(x.cwd?{cwd:x.cwd}:{}),tool_input:{...input.tool_input,command:x.command}},{...options,script:{args:x.args}});}
   catch{failed=true;continue;}
   if(!d||kindsOf(d).every(k=>UNREAD_KINDS.has(k)))continue;
   if(d.decision==='deny')return guided('deny',kindsOf(d),`${at}：${d.reason}`);
  }
 }
 // options.failClosed: a caller with no Host behind it (a command ASC starts itself, the exec-time shim) is refused when a
 // guard could not judge it, so a failing guard does not let a merge or a deletion run there unconfirmed
 // #2829 (D1): in the hook, a judgement that failed refuses a Bash call holding a merge's words only
 return (!failed?null:options.failClosed===true?guided('deny','check.failed','ASCのguardの判定に失敗した。Hostの確認が無い所で起動する命令なので、実行しない。'):unreadMergeDecision(bashText(input),env));
}
/**
 * The guards' judgement of a command ASC starts itself, not through the Bash tool, so no PreToolUse hook saw it: a test
 * command (--test-command, or the testCommand of .agent-skill-chain/light-path.json that review-run, host-session's
 * re-check and local-check run). command: shell text, or argv words (quoted as one Bash command). The caller stops before
 * it starts anything when this gives a deny; a judgement that fails is a deny too (check.failed: no Host decides here).
 * The merge refusals are on here whatever ASC_MERGE_GUARD says, except its explicit off (0, off, false, no): a Bash
 * merge is left to the Host's permissions and the branch protection, but no Host permission sees a command ASC starts.
 * null: the command runs as before.
 */
// #2681: the gh api write refusals (ASC_GH_WRITE_GUARD, off in the hook) are on here too unless switched off explicitly.
export const startedEnv=(env=process.env)=>({...env,...mergeGuardOff(env)?{}:{ASC_MERGE_GUARD:'1'},...switchedOff(String(env.ASC_GH_WRITE_GUARD??'').trim())?{}:{ASC_GH_WRITE_GUARD:'1'}});
export function startedCommandDecision(command,cwd,decide=toolDecision){
 const text=Array.isArray(command)?command.map(x=>shellArg(String(x),'linux')).join(' '):String(command);
 try{return decide({tool_name:'Bash',cwd,tool_input:{command:text}},{failClosed:true,env:startedEnv()});}catch{return guided('deny','check.failed','ASCのguardの判定に失敗した。');}
}
// Whether a section given once per session (or subagent) is still to be given; it marks it given with the same
// exclusive marker as the edit guidance. Without a session id, or when the marker cannot be made for another reason
// than an existing one, it is given (a lost marker repeats a section; it never drops one). With mark false (a refused
// call: it runs nothing and its guidance reaches no one) it only reads the marker, so a refusal does not use
// up the section.
// State is observed only after the lazy storage-capability check; no factory call creates state.
export function onceGiven(input,stateDir=defaultStateDir(),mark=true,storageReady=storageCapability(stateDir)){
 const sid=input?.session_id;
 if(!validNoticeContext(input))return Object.assign(()=>null,{given:()=>false,state:()=>'unknown',source:()=>null});
 const recordable=storageReady;
 const at=id=>markerOf(sid,stateDir,`once-${id}`,input?.agent_id);
 // #2325: state(id) is 'none' (never given, or lost: given by a call whose output did not reach the model), 'pending'
 // (given by a call not over yet) or 'delivered' (src/notice-delivery.mjs); given(id) is pending or delivered.
 let transcript;const observedSources=new Map(),unavailable=new Set();
 const state=id=>{
  if(!recordable()||unavailable.has(id)){observedSources.set(id,null);return 'unknown';}
  const marker=readMarker(at(id)),recovery={};
  const result=noticeState(at(id),input,transcript??=responseTranscript(input).file,marker,recovery);
  if(recovery.releaseFailed){unavailable.add(id);observedSources.set(id,null);return 'unknown';}
  observedSources.set(id,marker?.tool??null);return result;
 };
 const given=id=>['pending','delivered'].includes(state(id));
 // #2179: the marker holds the tool_use_id of the call that gave the section (none for a prompt): a call of the same
 // response may run before the model reads that call's result.
 const source=id=>observedSources.get(id)??null;
 if(!mark)return Object.assign(id=>!given(id),{given,source,state});
 // once(id, text): text is the notice's own text (its start is the probe the delivery is checked by); delivered: true
 // only when no text remains because existing Context evidence already contains the whole rule.
 // Future CLI output is pending until its own recorded result proves delivery.
 return Object.assign((id,text,{delivered=false}={})=>{
  if(!recordable()||unavailable.has(id))return null;
  try{
   ownDir(stateDir);
   const observed=readMarker(at(id)),recovery={};
   const observedState=noticeState(at(id),input,transcript??=responseTranscript(input).file,observed,recovery);
   // #2380 D4: without a transcript the marker of an earlier call stays (once per session); the safety gate reads
   // state(), which stays 'unknown', so the call is left to the Host (#2325, #2829).
   if(observedState==='unknown'&&observed&&recovery.noTranscript&&!recovery.releaseFailed)return false;
   if(observedState==='unknown'&&observed&&recovery.canRetire)removeIfSame(at(id),observed.raw,recovery);
   if(recovery.releaseFailed){unavailable.add(id);return null;}
   const c=delivered?JSON.stringify({delivered:typeof input?.tool_use_id==='string'?input.tool_use_id:''}):pendingContent(input,text);
   publishNotice(at(id),c);
   return true;
  }catch(e){
   if(publicationOutcome(e)?.releaseFailed){unavailable.add(id);return null;}
   // Only confirmed pending/delivered records suppress advisory text. Missing or
   // unconfirmed state (including retirement after EEXIST) retains the display fallback.
   return e?.code==='EEXIST'&&['pending','delivered'].includes(state(id))?false:null;
  }
 },{given,source,state});
}
/** (astra H2) The transcript that holds the calls of this hook's thread: a subagent's (agent_id in the hook input) is its
 * own file, `<session>/subagents/agent-<agent_id>.jsonl` beside the session's transcript (as Claude Code 2.1.347 writes
 * it; its assistant records are sidechain records, and its API requests are recorded there too), or the Host's
 * agent_transcript_path when given. The main thread's is transcript_path. */
export function responseTranscript(input){
 const thread=noticeThread(input);
 if(!validNoticeContext(input))return {file:null,sidechain:thread.agentId!==null||!thread.valid};
 const aid=thread.agentId,main=input?.transcript_path;
 if(aid===null)return {file:main,sidechain:false};
 if(typeof input.agent_transcript_path==='string'&&path.isAbsolute(input.agent_transcript_path))return {file:input.agent_transcript_path,sidechain:true};
 if(!/^[\w-]{1,200}$/.test(aid)||typeof main!=='string'||!path.isAbsolute(main)||!main.endsWith('.jsonl'))return {file:null,sidechain:true};
 return {file:path.join(main.slice(0,-'.jsonl'.length),'subagents',`agent-${aid}.jsonl`),sidechain:true};
}
// The sections of the operation in a Bash command (src/merge-guard.mjs): `gh pr merge`, a PR creation (`gh pr create`)
// and a `host-session` launch, joined, or '' (fail-open: an error in one gives none of it).
// #2186: with the refusal off (the default), a reviewer launched without a prepared request is not stopped; this short note
// (once per session or subagent) says that its result is no review evidence (`--complete` accepts only a prepared
// directory, src/host-session.mjs) and how to prepare one. It reaches the model with the subagent's result.
const REVIEW_UNPREPARED_NOTE=`ASCの案内：このasc-independent-reviewerの起動は、\`host-session claude-subagent\`で用意した依頼（status.jsonがpreparedのrequest.md）を示していないため、結果は\`--complete\`で照合できず、独立レビューの証拠にしない。この経路は、経路1（\`host-session claude\`）が\`unsupported-version\`か\`authentication\`で失敗したときだけ使う。その場合に証拠にするには、依頼fileを書いて\`host-session claude-subagent <worktree> --name '<Issue> 独立レビュー' --diff-base <base> --prompt-file <依頼file>\`で用意し（導入先のCLIは\`node .agent-skill-chain/bin/asc.mjs\`）、status.jsonのrequestの絶対pathだけを依頼文に書いて起動し、終わったら\`host-session claude-subagent --complete <directory> --agent-id <agentId>\`を実行する（${REVIEW_DOC}）。`;
export function reviewUnpreparedGuidance(input,options={}){
 if(input?.tool_name!=='Agent'&&input?.tool_name!=='Task')return '';
 const t=input.tool_input;
 if(t?.subagent_type!==REVIEWER||preparedRequest(t.prompt))return '';
 return (options.once?.('review-unprepared',REVIEW_UNPREPARED_NOTE)??true)?REVIEW_UNPREPARED_NOTE:'';
}
// #2179 (v0.5.408 bench): a bare `sed -i <script>` on macOS (src/bash-writes.mjs bareSedInPlaceScript). A note only, once
// per session or subagent, with the call's result: GNU sed on the PATH takes the same form, so the call is never refused.
const BSD_SED_NOTE='ASCの案内：macOS標準のsedは`sed -i \'\' …`の形（裸の`-i`は次の引数を拡張子として読み、失敗する）。Editツールで直すか、実行後に差分を確かめる。';
export function bsdSedGuidance(input,options={}){
 if(input?.tool_name!=='Bash'||(options.platform??process.platform)!=='darwin')return '';
 const command=input.tool_input?.command;
 if(typeof command!=='string'||!command.includes('sed')||!bareSedInPlaceScript(command))return '';
 return (options.once?.('bsd-sed',BSD_SED_NOTE)??true)?BSD_SED_NOTE:'';
}
// #2179 (x2179all, N=5): 2 of 5 parents split the step after the edit (one ran the tests alone first, one committed in a
// call of its own), each about 31k tokens more: the line of worktree-create that says "one Bash call" is two or three
// turns back by then. So the hook says it in this worktree's work, when that call does not run review-run itself. Once
// per session; a note only (no call is refused: a refusal would cost the same turn).
// #2179 (x2179h): with the first Bash read of code in the worktree (hookTargets 'read'), so it comes before the call
// that writes; given with the write's result (4 of 4 in x2179fix) the turn was already split. The first write still
// gives it when no read came first (the Read tool has no hook). On macOS the note on `sed -i` comes with it (before the
// first write, once: bsdSedGuidance then gives nothing more).
// Only the Git directory's origin record is read (one `git rev-parse`, and none once the note was given).
// A Bash call writes when the static reading of the command (readCommand, the same reading the other edit guidance
// uses) finds a write: not by words (independent review L2: `git diff --patch` and a redirect to the null device were
// taken for writes and used up the one note before the first edit).
// The directory a Bash write lands in, when the text shows it (an absolute target, or a relative one after an absolute
// `cd`): a `cd <worktree> && cat > f` run from the main checkout writes in the worktree, not in its cwd.
const bashWrites=command=>{try{return readCommand(command,{launch:LAUNCH}).writes;}catch{return [];}};
// A directory the write makes may not be there yet: the nearest one that is (Git is asked from it).
const existingDir=dir=>{for(let d=dir;;d=path.dirname(d)){try{if(fs.statSync(d).isDirectory())return d;}catch{/* not yet */}if(path.dirname(d)===d)return null;}};
const writeDir=w=>{
 if(typeof w?.path==='string'&&path.isAbsolute(w.path))return existingDir(path.dirname(w.path));
 if(typeof w?.base==='string'&&path.isAbsolute(w.base))return existingDir(path.resolve(w.base,typeof w.path==='string'?path.dirname(w.path):'.'));
 return null;
};
const REVIEW_NEXT_START='ASCの案内：このworktreeの編集は';
export function reviewNextGuidance(input,options={}){
 const tool=input?.tool_name,command=tool==='Bash'?String(input.tool_input?.command??''):'';
 const writes=tool==='Bash'?bashWrites(command):[];
 if(tool==='Bash'&&/\breview-run\b/.test(command))return '';
 const sid=input?.session_id;if(typeof sid!=='string'||!sid)return '';
 let read=null;
 if(!(EDIT_TOOLS.has(tool)||writes.length)){
  if(tool!=='Bash')return '';
  let t;try{t=hookTargets(input,options.home?{home:options.home}:{});}catch{return '';}
  if(t.trigger!=='read'||!t.paths.length)return '';
  read=t.paths[0];
 }
 if(options.once?.given?.('review-next'))return '';
 const target=EDIT_TOOLS.has(tool)?input.tool_input?.file_path??input.tool_input?.notebook_path:null;
 // A target in a directory not made yet is looked up from the nearest one there, as a Bash write (CodeRabbit on 16956f325).
 // A read names its paths relative to cwd (a `cd <worktree> && cat src/x` from the repository's root): the worktree is
 // the read file's, not cwd's.
 const dir=typeof target==='string'&&path.isAbsolute(target)?existingDir(path.dirname(target)):writes.length?writes.map(writeDir).find(Boolean)??input.cwd
  :read&&typeof input.cwd==='string'&&path.isAbsolute(input.cwd)?path.dirname(path.resolve(input.cwd,read)):input.cwd;
 if(typeof dir!=='string'||!path.isAbsolute(dir))return '';
 const r=(options.git??((cwd,args)=>spawnSync('git',['-C',cwd,...args],{encoding:'utf8',timeout:3000})))(dir,['rev-parse','--absolute-git-dir','--show-toplevel']);
 if(r.error||r.status!==0)return '';
 const [gitDir,top]=r.stdout.trim().split('\n');
 let origin;try{origin=JSON.parse(fs.readFileSync(path.join(gitDir,STATE_DIR,ORIGIN_FILE),'utf8'));}catch{return '';}
 if(origin?.schema!==ORIGIN_SCHEMA||origin.sessionId!==sid||!top)return '';
 if(!(options.once?.('review-next',REVIEW_NEXT_START)??true))return '';
 const sed=(options.platform??process.platform)==='darwin'&&(options.once?.('bsd-sed',BSD_SED_NOTE)??true)?`\n${BSD_SED_NOTE}`:'';
 // (CodeRabbit 5th on cddaf73c3) The same branch as worktree-create's next: where review-run cannot take the request from
 // the conversation's record, the command has the request file and says the Issue may stand in for it.
 // #2448: the reason is in worktree-create's own next line; this note (for an output that was cut) names both kinds.
 const captured=options.captured??sessionRequest().requestCaptured(top),skipped='会話の記録が無いか、直前の発話をこの作業の依頼と決められない';
 // #2448: the Issue the worktree was made for (origin.issue) is named where the record gives no request.
 const issue=Number.isSafeInteger(origin.issue)&&origin.issue>0?origin.issue:null;
 const request=captured?'':`。このworktreeでは会話の記録から依頼の原文を取り込めない（${skipped}）。`+(issue?`元要求はこのworktreeのIssue #${issue} の本文として渡す。取り込まなかった発話がこの作業の依頼なら（見つけた問題を起票して直す依頼等）、その発話を一字も変えずに書いたworktreeの外のfileを--request-file <file>で--issue ${issue}に足す。Issueを読めない（ghが無い等）なら、--issueを外して利用者の依頼の原文のfileだけを渡す`:'<原文の絶対path>は利用者の依頼の原文を一字も変えずに書いたworktreeの外のfile（取り込まなかった発話がこの作業の依頼なら、その発話を含めて）。元要求が本文を読めるIssueなら代わりに--issue <N>');
 // #2313: the chain has no `cd`; #2326: nor a `cd` before it (each git of the chain names the worktree with -C, so a
 // subagent, whose shell returns to its start directory, gets the same note).
 // (PR #2313 initial review part-02 L1) As worktree-create's next: the --test-command placeholder where the base the
 // worktree was made from declares no testCommand (review-run would stop for it after the edit); none when it cannot be read.
 let testDeclared=options.testDeclared;
 // The base review-run reads the declaration from (reviewBase: the default base once the recorded branch is merged into it).
 // Read with Git itself, as localConfig reads the base (options.git answers this hook's own lookups).
 const gitOut=args=>{const g=spawnSync('git',['-C',top,...args],{encoding:'utf8',timeout:3000});return g.error||g.status!==0?null:String(g.stdout).trim();};
 if(testDeclared===undefined){try{const c=riskCheck().localConfig(top,typeof origin.base==='string'&&origin.base&&!origin.base.startsWith('-')?sessionRequest().reviewBase(origin.base,'origin/main',gitOut):'origin/main');testDeclared=c?.invalid?true:riskCheck().hasTestCommand(c);}catch{testDeclared=true;}}
 const test=testDeclared?'':TEST_PLACEHOLDER;
 return `${REVIEW_NEXT_START}、同じBashの末尾に続けて（Edit等で編集したなら次の1回のBashで）commitと独立レビューまで行う（利用者がcommitを禁じていれば実行せず報告する）: ${commitChain(ascCli(options.packageRoot),top,{platform:options.platform,args:`${captured?'':issue?` --issue ${issue}`:" --request-file '<原文の絶対path>'"}${test}`})}（${NO_CD_IN_CHAIN}。test→git commit（このworktreeの変更）→レビューの順に走り、testが落ちればcommitせず落ちたtestを示す。testを先に別のBashで走らせない${test?`。${TEST_PLACEHOLDER_NOTE.slice(0,-1)}`:''}${request}）${sed}`;
}
// #2179: the merge-grant rule comes first (the read of a PR before the merge sections), the model-selection rule with a launch.
// #2246: the advice on a wait loop that never ends (src/wait-loop.mjs) comes last; it never refuses the call.
// #2179: the entry rules of a worktree-create whose output is cut come first (entryGuidance).
const OPERATION_GUIDANCE=[entryGuidance,grantGuidance,mergeGuidance,submitGuidance,reviewLaunchGuidance,reviewCompleteGuidance,reviewUnpreparedGuidance,stepGuidance,modelGuidance,memoryWriteGuidance,bsdSedGuidance,reviewNextGuidance,waitLoopGuidance];
function operationText(input,options,mark=true){
 const stateDir=options.stateDir??defaultStateDir();let read=null;
 // The transcript is read only when a rule is about to be given (alreadyRead; lazily, once per call).
 const o={env:options.decision?.env,home:options.decision?.home,packageRoot:options.packageRoot,platform:options.platform,once:onceGiven(input,stateDir,mark,options.storageReady),read:text=>(read??=alreadyRead(input,{stateDir,storageReady:options.storageReady}))(text)};
 return OPERATION_GUIDANCE.map(give=>{try{return give(input,o);}catch{return '';}}).filter(Boolean).join('\n\n');
}
// The whole hook output for one tool call: a decision alone (it does not use up the guidance: the call may not run, and
// the rewritten or confirmed command gets it), else the guidance as before (byte for byte: a call without a decision
// gives exactly editContext's output). A `gh pr merge` adds the merge sections (#2116), and a PR creation or a
// `host-session` launch adds theirs, before the edit guidance of the same call; a deny stays the decision alone (the
// hook never asks). Without a decision the context reaches the model with the call's result.
function permissionOutput(d,additionalContext=''){
 return JSON.stringify({hookSpecificOutput:{hookEventName:'PreToolUse',permissionDecision:d.decision,permissionDecisionReason:d.reason,...(additionalContext?{additionalContext}:{})}});
}
// #2681 (the coordinator's decision, comment 8290078809): the model-selection rule is not given by refusing the first
// model-naming launch any more (ruleGate, which cost a retry); it comes with that launch's result (modelGuidance of
// src/merge-guard.mjs, in OPERATION_GUIDANCE), and the prompt hook gives it when the request names delegation.
export function preToolUse(input,options={}){
 const original=options;let ready;
 options=Object.defineProperty(Object.create(Object.getPrototypeOf(original),Object.getOwnPropertyDescriptors(original)),'storageReady',{
  value:()=>{ready??=storageCapability(original.stateDir??defaultStateDir());return ready();},enumerable:true,configurable:true,
 });
 // an input whose shape the hook cannot read gets nothing from it: no decision, no guidance (the Host decides), except
 // the deny of a Bash call holding a merge's words (#2829 D1)
 const env=original.decision?.env??process.env;
 const unread=()=>{const d=unreadMergeDecision(bashText(input),env);return d?permissionOutput(d):'';};
 try{if(malformedInput(input))return unread();}catch{return unread();}
 const d=toolDecision(input,options.decision);
 if(d)return permissionOutput(d);
 try{
  const merge=operationText(input,options);
  const output=editContext(input,options).output;
  if(!merge)return output;
  const edit=output?JSON.parse(output).hookSpecificOutput.additionalContext:'';
  return JSON.stringify({hookSpecificOutput:{hookEventName:'PreToolUse',additionalContext:edit?`${merge}\n\n${edit}`:merge}});
 }catch{return '';}
}
// The CLI and the project launcher both exit 0, also when the call is refused.
export async function runEditContextHook(stream=process.stdin,options={},stdout=process.stdout){
 let output;
 try{
  const {text,incomplete}=await readInput(stream,{maxBytes:SCAN_LIMIT});
  // an input the hook cannot read whole (over the limit, a time-out, a read error) or cannot parse gets nothing: the
  // Host decides the call as it would without ASC; #2829 (D1): except the deny of a Bash call holding a merge's words
  // (its command when it parses, else the text read)
  let input;const env=options.decision?.env??process.env;
  if(!incomplete){try{input=JSON.parse(text);}catch{input=undefined;}}
  if(input===undefined)output=unreadHookOutput(text,env);
  else if(Buffer.byteLength(text)>INPUT_LIMIT)output=unreadMergeOutput(bashText(input),env);
  else{
   try{output=preToolUse(input,options);}
   catch{const d=unreadMergeDecision(bashText(input),env);output=d?permissionOutput(d):'';}
  }
 }catch{output='';}
 if(output)stdout.write(output+'\n');
}
