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
 * the permission decisions (DECISIONS: a refused recursive deletion, src/delete-guard.mjs; an asked external change and a refused unnamed separate session,
 * src/external-change-guard.mjs; a refused or asked `gh pr merge`, src/merge-guard.mjs, which also gives the merge sections, and the
 * sections of a PR creation and of a `host-session` launch, which reach the model with the call's result). Input and decision
 * failures ask for confirmation. Guidance failures give no guidance. It reads the hook input, the packaged reference, its marker directory (OS temp, per user) and, only while a section is still to be given on the main thread, the session's transcript (transcript_path: a section the model already read whole is not given again, alreadyRead, #2179);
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
// #2807: the request record, the test declaration and the review record are read only by a `git commit` in an ASC
// worktree and by the next-step note of an ASC worktree, so they are loaded there, not on every Bash call: required where
// first used (Node loads an ES module so from 20.19 and 22.12 on, the one instance import gives), and the code using them
// stays synchronous. Where Node cannot (process.features.require_module is not true), they are imported here, as the
// static import did. A module loaded so must have no top-level await in its graph (test_hook_load checks each), and
// nothing may require this module (it has one).
const REQUIRE_ESM=process.features?.require_module===true,requireHere=createRequire(import.meta.url);
const lazyModule=(specifier,preloaded)=>{let loaded=preloaded;return ()=>loaded??=requireHere(specifier);};
const sessionRequest=lazyModule('./session-request.mjs',REQUIRE_ESM?undefined:await import('./session-request.mjs'));
const riskCheck=lazyModule('./risk-check.mjs',REQUIRE_ESM?undefined:await import('./risk-check.mjs'));
const reviewRecord=lazyModule('./review-record.mjs',REQUIRE_ESM?undefined:await import('./review-record.mjs'));
import {readCommand,bareSedInPlaceScript,commandBody,lex,commandWords,ascArgs,DEVICE} from './bash-writes.mjs';
import {validNoticeId,noticeThread,validNoticeContext,noticeState,pendingContent,readMarker,publishNotice,publicationOutcome,removeIfSame} from './notice-delivery.mjs';
import {deleteDecision} from './delete-guard.mjs';
import {memoryWriteDecision} from './memory-write.mjs';
import {guided,howOf,kindsOf,askGuidance,withoutRepeats} from './write-guidance.mjs';
import {literalVariants} from './literal-vars.mjs';
// #2730: the external-change guard reads a variable that the text sets to fixed text as that text, a value built from
// such variables too (B=/abs; A=$B/x), in the words and the redirection targets
const LITERAL=code=>literalVariants(code,{chain:true,targets:true});
import {externalChangeDecision,launchedCommand,launcherNamed,commandReadings,launchReadings,runnerCode,launchStarts,launchDirs,launchPlace,launchCodes} from './external-change-guard.mjs';
// #2694: the launcher grammar of the external-change guard, given to the static reading of a Bash command
// (src/bash-writes.mjs readCommand, commandBody) so that a launched command gets the guidance of the same command alone.
const LAUNCH={launchStarts,launchDirs,launchPlace,launchCodes};
import {externalExemption} from './external-change-allow-read.mjs';
import {waitLoopGuidance} from './wait-loop.mjs';
import {mergeEvidenceDecision} from './merge-evidence.mjs';
import {queryFileReader} from './gh-query-file.mjs';
import {shellOf,ghWriteDecision,mergeDecision,mergeGuidance,submitGuidance,reviewLaunchGuidance,reviewCompleteGuidance,stepGuidance,grantGuidance,modelGuidance,entryGuidance,ruleGate} from './merge-guard.mjs';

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
// The hook input on stdin (at most 1 MiB, 2 seconds).
function readInput(stream,{timeoutMs=2000,maxBytes=1<<20}={}){
 return new Promise(resolve=>{
  const chunks=[];let size=0,done=false;
  // oversized: the input went past maxBytes (not a timeout or a read error)
  const finish=(incomplete=false,oversized=false)=>{
   if(done)return;
   done=true;clearTimeout(timer);stream.removeAllListeners?.('data');stream.pause?.();stream.unref?.();stream.destroy?.();
   const text=Buffer.concat(chunks).toString('utf8');noteHookInput(text);
   resolve({text,incomplete,oversized});
  };
  const fail=()=>finish(true);
  const timer=setTimeout(fail,timeoutMs);
  stream.on('data',chunk=>{
   const bytes=typeof chunk==='string'?Buffer.from(chunk):chunk;
   if(size+bytes.length>maxBytes){chunks.push(bytes.subarray(0,maxBytes-size));finish(true,true);return;}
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
/** #2313: the Reviewer model host-session recorded when it prepared the request the prompt names (status.json agentModel),
 * or null (no prepared request, an older record without it, anything unreadable). */
export function preparedReviewerModel(prompt){const m=preparedStatus(prompt)?.agentModel;return typeof m==='string'&&m.trim()?m.trim():null;}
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
/** #2326 (commitChainDecision): the hook's check of the chain after an edit (commitChain of src/guidance-section.mjs):
 * `review-run <wt> --pre-commit && git -C <wt> add -A && git -C <wt> commit -F <file> && review-run <wt>`.
 * - The add and commit are the Host's own Bash, so the Host judges them like every other command (its permission rules, the
 *   settings of the session's start directory, the user's PreToolUse hooks, the default ask). They name the worktree with
 *   -C, so the chain holds from any shell directory (a Claude Code subagent's shell returns to its start directory at
 *   every call).
 * - What review-run --pre-commit's check of the shell's directory prevented before (#2313): a `git add -A && git commit`
 *   after it that stages and commits the shell's checkout, not the tested worktree. That is read here from the command's
 *   text instead: after a `review-run … --pre-commit` in the same call, each `git add` or `git commit` must carry one
 *   `-C` naming the same worktree as written there (no variable, no --git-dir or --work-tree). Otherwise the call is
 *   refused, with the chain to write. Where the commit message comes from is not judged (owner decision on #2335: a
 *   message file left in the worktree shows in the reviewed diff; reading every way a shell feeds -F kept missing cases).
 * - Limits: only the top level of the command is read (not code inside sh -c, eval or $(…)), and a Host without the hook
 *   keeps the written chain only. This stops a mistaken chain, not an Agent that means to commit elsewhere. */
const HEREDOC=new Set(['<<','<<-']);
const SHELL_KEYWORDS=new Set(['if','then','elif','else','do','while','until','!','{']);
const MOVES=new Set(['cd','pushd','popd']);
const GIT_ENV=/\bGIT_[A-Z_]+/;
// Whether a simple command that is not git (keywords skipped) names a Git environment variable.
const namesGitEnv=words=>{let k=0;while(k<words.length&&SHELL_KEYWORDS.has(words[k].v))k++;const own=words.slice(k);return own.length>0&&!ascArgs(commandWords(own).map(w=>w.v))&&(own[0].v!=='git'||own[0].expand)&&own.some(w=>GIT_ENV.test(w.v));};
const RUNS_GIT=/(?:^|[\s/;&|(`'"])git(?:$|[\s;&|)`'"])/;
// The words of the `git commit` that a launcher runs (mise exec -- git commit), read with the external-change guard's
// grammar of launchers (launchedCommand), so the commit is judged as the same commit written alone. Anything else is
// left as written and judged as it is now: a launcher not read whole (a word with an expansion or a Git variable
// before the command, a launcher named by a path, one launchedCommand does not read), and a launcher whose command is
// not a literal `git commit` (mise exec -- custom-wrapper git commit, mise exec -- git add -A: a stage behind a
// launcher may fail to start while the commit after it still runs, so only the commit is read).
// waits (the chain): only a launcher that waits for the commit's end and exit status (launchedCommand: not setsid without -w);
// 'any': setsid with or without -w (to name a plain setsid in the chain's refusal).
function launched(own,waits=false){
 let run=own;
 for(let d=0;d<3&&run.length;d++){
  const k=launchedCommand(run.map(w=>w.v),{waits});
  if(k===null||run[0].v.includes('/')||run.slice(0,k).some(w=>w.expand||GIT_ENV.test(w.v)))break;
  run=run.slice(k);
 }
 return run!==own&&run[0]?.v==='git'&&!run[0].expand&&gitCall(run).sub==='commit'?run:own;
}
// In a chain, a launcher is read only where nothing but the check and git came before it in the call (the owner's
// decision); every other command (cd, true, :, set, an edit, export, source…) may change the environment the launcher
// reads (MISE_ENV loads another mise.toml).
const checkOrGit=own=>own.length>0&&!own[0].expand&&(Boolean(preCommitCheck(own))||own[0].v==='git'||launched(own,true)!==own);
// The simple commands of the top level, in order: {words (lexed, redirection targets left out), op (the operator after
// it: &&, |, ;, a newline…, or null at the end)}.
// writes: an output redirection to a file (`>f`, `>>f`, `&>f`, `>&f`; not a duplication such as `2>&1` or `>&-`, nor a
// device that DEVICE in bash-writes names: the null device, stdout, stderr, the tty, /dev/fd/N).
const OUTPUT_REDIRS=new Set(['>','>>','>|','&>','&>>','<>','>&']);
function simpleCommandsWithOps(command){
 const out=[];let cur=[],skip=false,writes=false,target=null;
 for(const t of lex(command)){
  if(t.t==='w'){
   if(skip){skip=false;if(target&&!(target==='>&'&&/^(?:\d+|-)$/.test(t.v))&&(t.expand||!DEVICE.test(t.v)))writes=true;target=null;continue;}
   cur.push(t);continue;
  }
  if(t.t==='redir'){skip=!HEREDOC.has(t.v);target=OUTPUT_REDIRS.has(t.v)?t.v:null;continue;}
  // A redirection alone (`>f && …`) is kept as a command without words: it writes the file.
  if(cur.length||writes){out.push({words:cur,op:t.v,writes});writes=false;}
  // Operators with no command between them: a newline after an operator continues it (`&&⏎git …`), and a parenthesis
  // only groups (`&& (git …)`): the operator that joins the commands is kept.
  // A `)` is replaced by what follows it (`(…)⏎git …` is joined by the newline).
  else if(out.length&&(out.at(-1).op===')'||t.v!=='\n'&&t.v!=='('&&(out.at(-1).op==='\n'||out.at(-1).op==='&&'&&t.v!=='&&')))out.at(-1).op=t.v;
  cur=[];skip=false;
 }
 if(cur.length||writes)out.push({words:cur,op:null,writes});
 return out;
}
// Whether a top-level `set` turns pipefail on (set -o pipefail, set -euo pipefail) or off (+o).
function pipefailOf(words,on){
 if(words[0]?.v!=='set')return on;
 for(let i=1;i<words.length;i++){const a=words[i].v;if(/^[-+][a-z]*o$/.test(a)&&words[i+1]?.v==='pipefail')on=a.startsWith('-');}
 return on;
}
// #2603: the operators from `review-run … --pre-commit` to the first git add or commit after it: a commit runs only if the
// check passed when every one is && (a pipe too, after a top-level `set -o pipefail`). Otherwise the commit runs when the
// check fails (`review-run … --pre-commit | tee f && git commit` takes tee's 0; `;`, `||`, a newline do not wait for it).
// Inside a compound command opened after the check (`&& if …; then git commit …; fi`), a `;` or newline runs only when
// the && before the compound did: allowed there. `cmds`: the simple commands from the check to the commit.
const PIPE_READERS=new Set(['tail','head','grep','cat']);
// Whether `file` is outside the directory `dir` (a name inside it that starts with `..`, such as `..log`, is inside).
const outside=(dir,file)=>{const rel=path.relative(dir,file);return rel==='..'||rel.startsWith(`..${path.sep}`)||path.isAbsolute(rel);};
const OPENS=new Set(['if','while','until','for','case','{']),CLOSES=new Set(['fi','done','esac','}']);
// A pipe matters only on the check's own pipeline (before the first &&): one after it cannot hide the check's failure.
// #2698: `staged` (the index in cmds of the chain's first git add or commit, or -1): from it to the commit, only && joins
// (and a pipe that feeds the commit its message, `feeds(i)`): a `;`, `||`, `&`, newline or other pipe there runs the
// commit when the stage failed, so it records the index staged before, not the tested tree.
// A `!` inverts a status: the && after it runs the commit when the check or stage failed. Which command it inverts is not
// read (a `! ( … )` group is split into its own entry), so every `!` up to the commit is refused, at any depth (fail closed).
// On the commit itself (`&& ! git commit … && review-run`), the review after it runs only when the commit failed.
const inverted=words=>{for(const w of words){if(w.v==='!')return true;if(!SHELL_KEYWORDS.has(w.v))return false;}return false;};
function chainOperatorProblem(cmds,pipefail,staged=-1,feeds=()=>false){
 let depth=0,joined=false;
 for(const [i,{words,op}] of cmds.entries()){
  if(i>0){const first=words[0]?.v;if(OPENS.has(first))depth++;else if(CLOSES.has(first))depth=Math.max(0,depth-1);}
  if(op==='&&'){joined=true;continue;}
  if(op==='(')continue;
  if(staged>=0&&i>=staged){
   if((op==='|'||op==='|&')&&feeds(i))continue;
   return `\`git add\`と\`git commit\`の間が\`&&\`でなく\`${op==='\n'?'改行':op}\`でつながっている（stageが失敗してもcommitが進み、確認した内容と違う前のindexをcommitし得る）`;
  }
  if((op===';'||op==='\n')&&depth>0)continue;
  if((op==='|'||op==='|&')&&(pipefail||joined))continue;
  return op==='|'||op==='|&'?`\`review-run --pre-commit\`の出力をpipe（\`${op}\`）で流している。pipeの終了値は最後の命令（teeなど）の値なので、確認が失敗してもcommitが進む`:`\`review-run --pre-commit\`とcommitの間が\`&&\`でなく\`${op==='\n'?'改行':op}\`でつながっている（確認が失敗してもcommitが進む）`;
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
const sameDir=(cwd,a,b)=>path.resolve(cwd,a)===path.resolve(cwd,b);
// #2603 (review M6): the word after `review-run` of a call of the ASC CLI's `review-run … --pre-commit` (found by
// ascArgs at the command's own position, commandWords: after env, nice, time… with their options), or null. Words that
// only name it (`echo review-run … --pre-commit`, `env echo …`, `x.sh echo …`) are not the check, nor is a script the
// hook cannot read that runs it (its exit code need not be the check's).
function preCommitCheck(own){
 const words=commandWords(own),a=ascArgs(words.map(w=>w.v));
 if(!a)return null;
 const args=a.map(j=>words[j]);
 return args[0]?.v==='review-run'&&args.some(w=>w.v==='--pre-commit')?args[1]??{v:'',expand:true}:null;
}
// The refusal of a chain, with the chain to write.
// how null (#2603): the chain's operators, not its worktree; false: a command between the check and the commit.
function chainDeny(wt,why,how){
 const q=shellArg(wt.v||'<worktree>'),chain=`review-run ${q} --pre-commit && git -C ${q} add -A && git -C ${q} commit -F <worktreeの外のfile> && review-run ${q}`;
 if(how===false)return guided('deny','commit.between',`ASCの鎖：${why}。${howOf('commit.between')}: ${chain}`);
 if(how===null)return guided('deny','commit.operators',`ASCの鎖：${why}。確認の終了値で判定するように、${howOf('commit.operators')}: ${chain}`);
 return guided('deny','commit.chain',`ASCの鎖：\`review-run --pre-commit\`の後の${why}。testした内容を同じworktreeでcommitするように、${how}${howOf('commit.chain')}: ${chain}`);
}
export function commitChainDecision(input,options={}){
 if(input?.tool_name!=='Bash')return null;
 const command=String(input.tool_input?.command??'');
 if(!/\breview-run\b/.test(command)||!command.includes('--pre-commit'))return null;
 const cwd=typeof input.cwd==='string'&&path.isAbsolute(input.cwd)?input.cwd:'/';
 let wt=null,committing=false,envBefore=false,exported=false,moved=false,pipefail=false,preAt=-1,linked=false,stagedAt=-1,between=null,piped=false,committed=false;const ran=[];
 const cmds=simpleCommandsWithOps(command);
 const isChainGit=ws=>ws[0]?.v==='git'&&!ws[0].expand&&['add','commit'].includes(gitCall(ws).sub);
 const ownOf=j=>launched(cmds[j]?.words.filter(w=>!SHELL_KEYWORDS.has(w.v))??[],true);
 // #2698: a pipe from a command that is not the chain's git into the chain's git commit (`cat m | git -C <wt> commit -F -`).
 const feedsAt=j=>(cmds[j].op==='|'||cmds[j].op==='|&')&&!isChainGit(ownOf(j))&&isChainGit(ownOf(j+1))&&gitCall(ownOf(j+1)).sub==='commit';
 for(const [index,{words,writes}] of cmds.entries()){
  const check=wt===null?preCommitCheck(words.filter(w=>!SHELL_KEYWORDS.has(w.v))):null;
  if(wt===null)pipefail=pipefailOf(words.filter(w=>!SHELL_KEYWORDS.has(w.v)),pipefail);
  if(check)preAt=index;
  // #2326 (review M1, initial 4): a Git environment variable set by a command that is not git before the chain
  // (export GIT_DIR=…; review-run …) is inherited by its git too; a chain that stages or commits after it is refused.
  {const ws=words.filter(w=>!SHELL_KEYWORDS.has(w.v));if(MOVES.has(ws[0]?.v)||MOVES.has(commandWords(ws)[0]?.v))moved=true;}
  const leaves=exported;
  {const ws=words.filter(w=>!SHELL_KEYWORDS.has(w.v));if(writes||!checkOrGit(ws))exported=true;}
  if(wt===null){if(check)wt=check;else if(namesGitEnv(words))envBefore=true;continue;}
  // #2326 (review M1, re-check): fail-closed, not a list of wrappers. A Git environment variable named by a command
  // that is not git after --pre-commit (GIT_DIR=… git, export GIT_DIR) is refused; a git behind a keyword is read as written; any other command
  // whose name expands, or with a word that runs git (a wrapper with its values, `nice -n 5 git`, `xargs git`, a path
  // `/usr/bin/git`, code for `sh -c 'git …'`), cannot be bound here and is refused.
  let k=0;while(k<words.length&&SHELL_KEYWORDS.has(words[k].v))k++;
  const as=words.slice(k),own=leaves?as:launched(as,true);
  // #2699: util-linux setsid without -w forks and exits 0 at once when it leads a process group (job control on in the
  // shell: set -m, an rc, BASH_ENV), so the && after it runs before the commit ends, and after a commit that failed.
  if(!leaves&&own===as&&launched(as,'any')!==as)return chainDeny(wt,'gitの前の`setsid`に`-w`が無い（util-linuxの`setsid`は、job controlの有効なshell等でprocess groupのleaderとして動くと、子を作ってすぐ0で終わり、commitの終わりと終了値を待たない。`&&`の後のレビューがcommitの前や失敗の後に進み得る）','`setsid -w`にするか`setsid`を外して');
  // #2603 (review N2): the check tested the tree as it was; a command between it and the commit (a formatter, a
  // fix-up, an output redirection) may change what is committed. Only the check's own pipeline (`| tee f`), `set`,
  // `true`/`:` and the chain's git add and commit come between.
  piped=piped&&(cmds[index-1]?.op==='|'||cmds[index-1]?.op==='|&');
  if(index===preAt+1)piped=cmds[preAt].op==='|'||cmds[preAt].op==='|&';
  const chainGit=isChainGit(own);
  // What feeds the commit's message (`cat m | git -C <wt> commit -F -`) is the Host's matter (owner decision on #2335).
  const next=launched(cmds[index+1]?.words.filter(w=>!SHELL_KEYWORDS.has(w.v))??[],true),feeds=(cmds[index].op==='|'||cmds[index].op==='|&')&&isChainGit(next);
  // review N2 (new first review): a write to a file (not a device) anywhere from the check to the commit, the chain's
  // git included, and a pipeline command after the check other than one that only reads (tail, head, grep, cat) or a
  // tee to files outside the worktree.
  const pipeOk=piped&&(PIPE_READERS.has(path.basename(own[0]?.v??''))&&!own.slice(1).some(w=>w.expand)||path.basename(own[0]?.v??'')==='tee'&&own.slice(1).every(w=>!w.expand&&(w.v.startsWith('-')||DEVICE.test(w.v)||(path.isAbsolute(w.v)||!moved)&&Boolean(wt.v)&&!wt.expand&&outside(path.resolve(cwd,wt.v),path.resolve(cwd,w.v)))));
  if(!committed&&between===null&&(writes||own.length&&(piped?!pipeOk:!chainGit&&!feeds&&!['set','true',':',...MOVES].includes(own[0].v)&&!ascArgs(commandWords(own).map(w=>w.v)))))between=own.map(w=>w.v).join(' ')||'（出力の向け先）';
  if(!own.length)continue;
  // review M1 (initial 6): the ASC CLI's own arguments (--uncertain '… git …', --test-command 'git diff …') run no git here.
  if(ascArgs(commandWords(own).map(w=>w.v)))continue;
  if(own[0].v!=='git'||own[0].expand){
   // Only outside git's own words (review N1: a commit message or -F path that names GIT_DIR is git's argument).
   if(namesGitEnv(own))return chainDeny(wt,'gitの環境変数（GIT_DIR等）が書かれている（gitが別のrepositoryやindexを読む）','その変数を使わずに');
   // #2603 (review M6): code from an expansion (eval "$C", sh -c "$C") may commit too.
   if(/\bcommit\b/.test(command)&&hiddenCommit(own))return chainDeny(wt,'gitが、代入・wrapper・path・変数・別のshell・evalの付いた形で書かれている（どのcheckoutでstage・commitするかを読めない）','前に何も付けずに');
   if(own[0].expand||commandWords(own)[0]?.expand||own.some(w=>RUNS_GIT.test(w.v)))return chainDeny(wt,'gitが、代入・wrapper・path・変数・別のshellの付いた形で書かれている（どのcheckoutでstage・commitするかを読めない）','前に何も付けずに');
   continue;
  }
  const g=gitCall(own);
  if(g.sub!=='add'&&g.sub!=='commit')continue;
  // #2693: a commit whose recorded tree is not read (-p, --interactive, -i, -o, a pathspec, an option not listed) may
  // record another tree than the one the check tested.
  if(g.sub==='commit'){const f=readCommitForm(g.rest,command);if(f.form==='unknown')return chainDeny(wt,`\`git commit\`が、記録する内容を読めない形（${String(f.option).slice(0,40)}）で書かれている（-p・--interactive・-i・-o・pathspec・知らないoptionや省略形は、testした作業treeと違う内容を記録し得る）`,'その形を使わずに');}
  committing=true;
  if(!linked){linked=true;stagedAt=index;}
  // A `||` before the check may skip it (`x || review-run … --pre-commit && git add -A && git commit`): the commit runs
  // without the check. Which part it skips is not read, so every `||` before the check is refused, at any depth
  // (`( x || y ); review-run … --pre-commit` too: it fails closed).
  if(cmds.slice(0,preAt).some(c=>c.op==='||'))return chainDeny(wt,'`review-run --pre-commit`より前に`||`がある（その前の命令が成功すると確認が飛ばされ、確認していない内容がcommitされ得る）',null);
  if(cmds.slice(0,index+1).some(c=>inverted(c.words)))return chainDeny(wt,'commitまでに`!`があり、終了値を反転している（確認かstageが失敗したときにcommitが進み得る。commitに付けば、commitが成功したときに後のレビューが動かない）',null);
  {const problem=chainOperatorProblem(cmds.slice(preAt,index),pipefail,stagedAt===index?-1:stagedAt-preAt,i=>feedsAt(preAt+i));if(problem)return chainDeny(wt,problem,null);}
  if(between!==null&&!committed)return chainDeny(wt,`\`review-run --pre-commit\`とcommitの間に別の命令（${between.slice(0,80)}）がある（確認した後に作業treeを変え得るので、commitする内容が確認した内容と違い得る）`,false);
  if(g.sub==='commit')committed=true;
  // CodeRabbit on #2335: a rule written with the chain's own arguments (Bash(git commit -F /tmp/m.txt)) is matched too.
  ran.push(['git',g.sub,...g.rest.map(w=>w.v)].join(' '));
  if(envBefore)return chainDeny(wt,'gitの環境変数（GIT_DIR等）が鎖の前に書かれている（鎖のgitが別のrepositoryやindexを読む）','その変数を使わずに');
  const dir=g.dirs.length===1?g.dirs[0]:null;
  // #2326 (review M2): an empty worktree or -C resolves to the shell's own directory and would match; it is refused.
  const bound=dir&&!dir?.expand&&!wt.expand&&!g.redirected&&Boolean(dir.v)&&Boolean(wt.v)&&sameDir(cwd,dir.v,wt.v);
  // review L1 (initial 5): after a cd in the call, a relative worktree or -C is read from another directory than here.
  if(moved&&[wt.v,dir?.v].some(x=>typeof x==='string'&&!path.isAbsolute(x)))return chainDeny(wt,'`cd`の後のgitが相対pathを使っている（どのdirectoryから解くかがhookと違う）','');
  if(bound)continue;
  const why=`\`git ${g.sub}\`が\`git -C <review-runと同じworktree>\`で書かれていない（-Cの無い\`git add\`・\`git commit\`は、shellの場所（サブエージェントでは開始のdirectory）のcheckoutでstage・commitする。testしたworktreeとは限らない）`;
  return chainDeny(wt,why,'');
 }
 // #2326 (review M1, re-check): Claude Code matches a rule written as `Bash(git commit:*)` against the command's start,
 // so it does not stop the chain's `git -C <wt> commit`. A deny or ask rule that would stop a bare git add or commit in
 // any settings file the Host reads is applied here to the chain (an unreadable settings file asks).
 // Only for a chain that stages or commits (review L1); a relative worktree is read from the shell's directory (review M1).
 if(committing&&wt&&!wt.expand&&wt.v)return commitRuleDecision(cwd,path.resolve(cwd,wt.v),{...options.commitRules,commands:ran});
 return null;
}
/** #2603 (commitRecordDecision): a `git commit` in a worktree made by worktree-create (its origin record) whose tree
 * the last `review-run --pre-commit` did not pass is refused, with the chain to run: the check failed, passed on another
 * tree, or was not run. Refused, never asked (an ask would add a prompt to every such commit).
 * - The tree is the one the commit records (readCommitForm): the index for `git commit` and `--amend`, the index with the
 *   tracked changes for `-a`, the `git add -A` tree after a `git add -A` of the same worktree in the call (with or
 *   without -a); a form whose tree is not read (readCommitForm: -p, --interactive, a pathspec, -i, -o, an option not
 *   listed) passes only when the index and the whole working tree are both HEAD's, and is refused with the forms to
 *   write instead.
 * - Not judged: a commit after a `review-run … --pre-commit` in the same call (commitChainDecision reads that chain's
 *   operators); a Host other than Claude Code (Codex does not use the chain); a directory outside such a worktree (no
 *   origin record: the lookup reads files only, no git); a tree that is HEAD's (a message-only amend, nothing to commit).
 * - The worktree is the one a top-level `git commit` names: its -C, else the shell's directory after a literal `cd`. A
 *   commit whose place cannot be read (a variable, a wrapper, a path to git, sh -c, a `cd` to a variable) is refused when
 *   the shell's directory is in such a worktree, and not judged elsewhere.
 * - A tree that cannot be read in time is refused too (it cannot be shown to be the tested one). */
const RECORD_REASONS={failed:'直前のcommit前の確認（review-run --pre-commit）が失敗した（pipeで流すと、確認の失敗でもpipeの終了値は0になる）',changed:'commit前の確認（review-run --pre-commit）が合格した内容と、このcommitが記録する内容が違う（合格の後に変えた、合格の前にstageした、またはpathを指定したcommit）',missing:'今の作業treeに対して、commit前の確認（review-run --pre-commit）が走っていない',unreadable:'作業treeの内容を時間内に読めないので、commit前の確認（review-run --pre-commit）が合格した内容か確かめられない',place:'このgit commitがどのworktreeでcommitするかを読めない（変数・wrapper・gitのpath・別のshell・eval・変数への`cd`）',edited:'同じBashでcommitの前に別の命令を実行している（hookは命令の前の作業treeしか読めず、その命令が変えた内容は確認に合格したか分からない。commit messageのfileは前のBashで書く）'};
// #2693: a commit whose recorded tree is not read (readCommitForm): the word, and the forms to write instead.
const formReason=option=>`このcommitが記録する内容を読めない（${String(option??'').slice(0,40)}。-p・--interactiveは作業treeから選んだ変更を、-i・-o・pathspec・--pathspec-from-fileは指定したpathを記録する。知らないoptionと、一つに決まらない省略形も読まない）。変更をstageしてから、-m・-F・-a等だけで書いたcommitにする`;
// The Git directory of `dir` from the files alone (a .git directory, or a worktree's `gitdir:` file), walking up.
function gitDirOf(dir){
 for(let d=dir;;){
  const g=path.join(d,'.git');let st=null;
  try{st=fs.statSync(g);}catch{/* not here */}
  if(st?.isDirectory())return {gitDir:g,top:d};
  if(st?.isFile()){const m=/^gitdir:\s*(.+)$/m.exec(fs.readFileSync(g,'utf8'));return m?{gitDir:path.resolve(d,m[1].trim()),top:d}:null;}
  const up=path.dirname(d);if(up===d)return null;d=up;
 }
}
// The worktree made by worktree-create that holds `dir` ({gitDir, top, origin}), or null.
function ascWorktreeOf(dir){
 if(typeof dir!=='string'||!path.isAbsolute(dir))return null;
 try{const found=gitDirOf(dir);if(!found)return null;const origin=JSON.parse(fs.readFileSync(path.join(found.gitDir,STATE_DIR,ORIGIN_FILE),'utf8'));return origin?.schema===ORIGIN_SCHEMA?{...found,origin}:null;}
 catch{return null;}
}
// #2693: the tree a `git commit` with these words (after the subcommand) records, read with git's grammar of options
// (parse-options, as `git commit -h` lists them): {form, option}. form: 'index' (the index as it is: `git commit`,
// `--amend`), 'tracked' (the index with the tracked changes: -a), or 'unknown' (option: the word it cannot tell from).
// Only the options known to leave the recorded tree as it is are read (a closed list: the message, author, date, sign,
// hook, status and amend options); every other option is 'unknown', also one git takes: -p, --patch, --interactive
// (they pick changes of the working tree), -i, -o, --pathspec-from-file, a pathspec, and an option not listed, an
// ambiguous prefix or one written with a value it takes none of.
// - A bundle of one-letter options (-am x, -vsa) is read letter by letter: a letter that takes a value (-m, -F, -c, -C,
//   -t) takes the rest of the word, else the next word; -u and -S take an optional value, the rest of the word only
//   (-uall is -u with `all`, -Sabc a key `abc`: neither is -a).
// - A long option is read by the one its unique prefix names (--mess is --message); its value is after `=` or, for one
//   that takes a value, the next word; --untracked-files and --gpg-sign take theirs after `=` only.
// - A word the shell may split or glob into more words, or an option's name from an expansion, is 'unknown' (it may
//   become an option or a pathspec); a quoted value from an expansion (-m "$(cat …)", -F "$S/msg") is read as one
//   value, an unquoted one or a glob there is not.
const COMMIT_FLAGS=new Set(['q','v','s','e','n','z','h']);
const COMMIT_VALUED_SHORT=new Set(['m','F','C','c','t']);
const COMMIT_OPTIONAL_SHORT=new Set(['u','S']);
// The long options that keep the tree, by the value they take (none, the next word or `=`, `=` only).
const COMMIT_KEEP_PLAIN=new Set(['--quiet','--verbose','--reset-author','--signoff','--edit','--status','--no-verify','--verify','--dry-run','--short','--branch','--ahead-behind','--porcelain','--long','--null','--amend','--no-post-rewrite','--post-rewrite','--allow-empty','--allow-empty-message',
 ...'quiet verbose reset-author signoff edit status dry-run short branch ahead-behind porcelain long null amend gpg-sign untracked-files message file author date reedit-message reuse-message fixup squash template cleanup'.split(' ').map(n=>`--no-${n}`)]);
const COMMIT_KEEP_VALUED=new Set(['--message','--file','--author','--date','--reedit-message','--reuse-message','--fixup','--squash','--trailer','--template','--cleanup']);
const COMMIT_KEEP_OPTIONAL=new Set(['--gpg-sign','--untracked-files']);
// Every long option of git commit (git commit -h), with its --no- form where git has one, so that a prefix is read as
// git reads it: a unique prefix names its option; an ambiguous or unknown one is not read.
const COMMIT_LONG=(()=>{
 const negatable='ahead-behind all amend author branch cleanup date dry-run edit file fixup gpg-sign include interactive long message null only patch pathspec-file-nul pathspec-from-file porcelain quiet reedit-message reset-author reuse-message short signoff squash status template untracked-files verbose'.split(' ');
 return [...negatable.flatMap(n=>[`--${n}`,`--no-${n}`]),...'allow-empty allow-empty-message no-post-rewrite post-rewrite no-verify verify trailer'.split(' ').map(n=>`--${n}`)];
})();
const commitLong=a=>{const name=a.split('=')[0];if(COMMIT_LONG.includes(name))return name;const m=COMMIT_LONG.filter(n=>n.startsWith(name));return m.length===1?m[0]:null;};
// A word the shell may turn into more words, also as an option's value (-F $S/msg): an expansion outside double
// quotes, "$@" and "${a[@]}", an unquoted brace list ({a,b}, {1..3}) and a glob that may name several files. Read
// from the word as written in the command (src) with the merge guard's reading of words (shellOf: quotes, $'…', escapes),
// not with one of this guard (review N3); a word without its text counts as all of them. In an ordinary call such a
// variable is assigned in the same call, which refuses the commit already (edited).
const splits=(w,src)=>{const s=shellOf(w,src);return s.split||s.brace||s.globs||(w.exps??[]).some(x=>x.split||x.many);};
// The word after an option that takes a value: not read when it is missing (git refuses the call: review L1) or may
// become more words.
const valueUnread=(rest,i,src)=>i>=rest.length||splits(rest[i],src);
function readCommitForm(rest,src){
 let form='index';
 const unknown=option=>({form:'unknown',option});
 for(let i=0;i<rest.length;i++){
  const w=rest[i],a=w.v;
  if(splits(w,src))return unknown(a);
  if(a==='--')return rest.length>i+1?unknown(rest[i+1].v):{form,option:null};
  if(a.startsWith('--')){
   const eq=a.indexOf('='),name=eq<0?a:a.slice(0,eq);
   // the name is literal (an expansion only in the value after =)
   if(!/^--[a-z][a-z-]*$/.test(name)||w.expand&&(eq<0||a.indexOf('$')<eq))return unknown(a);
   const o=commitLong(a);
   if(o==='--all'||o==='--no-all'){if(eq>=0)return unknown(a);form=o==='--all'?'tracked':'index';continue;}
   if(COMMIT_KEEP_PLAIN.has(o)){if(eq>=0)return unknown(a);continue;}
   if(COMMIT_KEEP_OPTIONAL.has(o))continue;
   if(COMMIT_KEEP_VALUED.has(o)){if(eq<0&&valueUnread(rest,++i,src))return unknown(rest[i]?.v??a);continue;}
   return unknown(a);
  }
  if(a.startsWith('-')&&a.length>1){
   for(let k=1;k<a.length;k++){
    const c=a[k];
    if(c==='a'){form='tracked';continue;}
    if(COMMIT_FLAGS.has(c))continue;
    if(COMMIT_OPTIONAL_SHORT.has(c))break;
    if(COMMIT_VALUED_SHORT.has(c)){if(k===a.length-1&&valueUnread(rest,++i,src))return unknown(rest[i]?.v??a);break;}
    return unknown(a);
   }
   continue;
  }
  return unknown(a);
 }
 return {form,option:null};
}
const ASSIGNMENT=/^[A-Za-z_][A-Za-z0-9_]*=/;
// A git commit this hook cannot place: a command name that expands ($G commit), a path to git (/usr/bin/git commit), a
// wrapper before git (command, env, nice, sudo, xargs…), and any eval or shell -c code (in a call whose text names
// commit: its code is not read for what it runs). Words that are only data (echo 'git commit', a PR body) are not.
// A launcher (mise, uv, stdbuf…) is one too where launched does not read it whole.
const WRAPPERS=new Set(['command','builtin','exec','env','nice','nohup','time','sudo','doas','xargs','noglob','timeout','chronic','npx']);
const SHELLS=new Set(['sh','bash','zsh','dash','ksh']);
const isGit=w=>!w.expand&&(w.v==='git'||/\/git$/.test(w.v));
// #2714: a launcher whose words are read whole, with one place where its command starts (flock /tmp/l echo git commit:
// echo), is not refused for a git or commit among its words: the command it starts is read below (startsCommit)
const launchReadWhole=own=>{
 if(own.some(w=>w.expand))return false;
 const ls=launchStarts(own.map(w=>w.v));
 return !!ls&&!ls.cut&&!ls.join&&ls.starts.length===1&&ls.plain(ls.starts[0]);
};
// review M6: code that comes from an expansion (eval, a shell's -c, a command name that expands) is refused as a whole
// (the call's text names commit: commitRecordDecision's prefilter), not read for the words it might hold.
function hiddenCommit(own){
 const name=path.basename(own[0].v);
 if(own[0].expand||name==='eval')return true;
 if(SHELLS.has(name)&&own.some(w=>/^-[a-z]*c/.test(w.v)))return true;
 if(isGit(own[0]))return own.some(w=>w.v==='commit');
 // a word that expands may be git too (uv run --directory /x $G commit), and a shell -c or eval it runs may hold the commit
 if((WRAPPERS.has(name)||launcherNamed(name)&&!launchReadWhole(own))&&(own.some(w=>w.expand||isGit(w))&&own.some(w=>w.v==='commit')||own.slice(1).some((w,i)=>w.v==='eval'||SHELLS.has(path.basename(w.v))&&own.slice(i+2).some(x=>/^-[a-z]*c/.test(x.v)))))return true;
 return startsCommit(own);
}
// #2693: a git commit that another program starts from its arguments (flock f git commit, script f git commit, nice
// flock f git commit) or runs as shell code (flock f -c 'git commit', script -c, su -c, watch, a shell -c or eval behind
// them), found with the external-change guard's readings of wrappers and launchers (commandReadings, launchReadings:
// the readings the merge guard takes too) and its reading of the programs that run a string (runnerCode), not with a
// list of this guard. They over-read, so they only refuse (the place of such a commit is not read); a commit it reads
// whole is judged as written (launched). Code that names commit, or that holds an expansion or a command substitution
// (flock f -c "$C": its code is not read), is refused unread (review N1), as sh -c "$C" is.
const namesCommit=code=>code===null||/\bcommit\b|[$`]/.test(code);
function startsCommit(own){
 const words=own.map(w=>w.v),rds=commandReadings(words);
 // review N2: readings too many to read are not read for what they start (the call names commit: the prefilter)
 if(rds.cut||!launchReadings(rds))return true;
 return rds.some(({cw})=>{
  if(!cw.length)return false;
  const n=path.basename(cw[0]);
  if(cw.length<words.length&&n==='git'&&cw.includes('commit'))return true;
  if(runnerCode(cw).some(namesCommit))return true;
  return (n==='eval'||SHELLS.has(n)&&cw.some(w=>/^-[a-z]*c/.test(w)))&&cw.slice(1).some(namesCommit);
 });
}
// The top-level `git commit` calls of `command`: {dir (null: the place cannot be read), form, fallback (the directory
// the shell is in, for a place that cannot be read)}. Commits after a `review-run … --pre-commit` are the chain's.
// #2698: a `git add -A` counts as staged for a later commit only while `&&` joins every command from it to the commit
// (`(` only groups). Joined by `;`, `||`, `&`, a newline or a pipe, the commit runs whether or not the stage succeeded (an
// index.lock left makes it fail), so it may record the index staged before or the `git add -A` tree: both are judged.
// A `!` before a command inverts its status: the && after it runs when the command failed (`! git add -A && git commit`,
// `! ( git add -A ) && git commit`). Which command it inverts is not read: after every `!` (at any depth), the stage is unknown.
// A `||` makes what follows it conditional: `cd /tmp || git add -A && git commit` and `x || ( y && git add -A ) && git
// commit` run the commit with the stage skipped. Which part it skips is not read either: after every `||` (at any depth), the
// stage is unknown as well.
function commitTargets(command,cwd){
 const out=[],all=new Map();let dir=cwd,chain=false,edited=false,op=null,unsure=false;
 for(const {words,writes,op:next} of simpleCommandsWithOps(command)){
  let k=0;while(k<words.length&&SHELL_KEYWORDS.has(words[k].v))k++;
  unsure||=inverted(words)||op==='||';
  const waits=(op===null||op==='&&'||op==='(')&&!unsure;op=next;
  if(!waits)for(const at of all.keys())all.set(at,'maybe');
  let own=words.slice(k);
  if(preCommitCheck(own)){chain=true;continue;}
  // review M1 (re-check 2): before a commit only a `cd` and exactly `git add -A` keep what the hook read; any other
  // command, and any output redirection, may change the tree after the hook read it.
  // A write on the commit itself (`git commit -am x >f`) happens before git reads the tree, as one before it.
  if(writes)edited=true;
  if(!own.length)continue;
  if(own[0].v==='set')continue;
  if(MOVES.has(own[0].v)){dir=own[0].v==='cd'&&own.length===2&&!own[1].expand&&dir?path.resolve(dir,own[1].v):null;continue;}
  // An assignment before git (HUSKY=0 git commit) keeps the place, unless it names Git's own (GIT_DIR=…).
  let gitEnvSet=false,assigned=false;while(own.length>1&&ASSIGNMENT.test(own[0].v)){if(/^GIT_/.test(own[0].v))gitEnvSet=true;assigned=true;own=own.slice(1);}
  const plain=own;if(!assigned)own=launched(own);
  if(own[0].v!=='git'||own[0].expand){
   if(hiddenCommit(own))out.push({dir:null,form:'unknown',fallback:dir??cwd});
   else edited=true;
   continue;
  }
  const g=gitCall(own);
  const at=g.redirected||gitEnvSet||!dir||g.dirs.some(w=>!w||w.expand)?null:g.dirs.reduce((d,w)=>path.resolve(d,w.v),dir);
  // Exactly `git add -A` (no pathspec) stages the whole tree the hook computes; it is recorded, not counted as a change.
  if(g.sub==='add'&&at&&g.rest.length===1&&(g.rest[0].v==='-A'||g.rest[0].v==='--all')){all.set(at,'staged');continue;}
  if(g.sub!=='commit'){edited=true;continue;}
  if(chain)continue;
  const {form,option}=readCommitForm(g.rest,command);
  // A launcher's commit is not matched by the Host's rules (they match the command's start): its git words as written
  // (with -C, as the Host matches a plain `git -C <wt> commit`) are judged here.
  // #2693: after a `git add -A` the index is the whole tree, so -a (its tracked changes are staged already) records it too.
  const target={dir:at,form,option,fallback:dir??cwd,edited,launched:own!==plain?own.map(w=>w.v).join(' '):null},staged=at&&(form==='index'||form==='tracked')?all.get(at):undefined;
  if(staged==='staged')target.form='all';
  out.push(target);
  if(staged==='maybe')out.push({...target,form:'all'});
 }
 return out;
}
export function commitRecordDecision(input,options={}){
 if(input?.tool_name!=='Bash'||input.asc_host==='codex')return null;
 const command=String(input.tool_input?.command??'');
 if(!/\bcommit\b/.test(command))return null;
 const cwd=typeof input.cwd==='string'&&path.isAbsolute(input.cwd)?input.cwd:null;
 // review M4 (re-check): one deadline for every commit of the call; the same worktree and form is judged once.
 const clock=options.clock??Date.now,deadline=clock()+(options.budget??7000),judged=new Set();let asked=null;
 for(const target of commitTargets(command,cwd)){
  const wt=ascWorktreeOf(target.dir??target.fallback);
  // A commit behind a launcher that the record lets through still gets the deny or ask of a Host rule for git commit.
  const ruled=()=>{const d=target.launched&&cwd?commitRuleDecision(cwd,wt?.top??target.dir??target.fallback,{...options.commitRules,commands:[target.launched],exact:true,at:'launcherの後ろの`git commit`',guard:'ASC'}):null;if(d?.decision==='deny')return d;asked??=d;return null;};
  if(!wt){const d=ruled();if(d)return d;continue;}
  let state=target.dir?target.edited?'edited':null:'place';
  if(!state){
   const key=`${wt.top}\0${target.form}`;if(judged.has(key)){const d=ruled();if(d)return d;continue;}judged.add(key);
   try{state=(options.preCommitState??reviewRecord().preCommitState)({worktree:wt.top,stateDir:path.join(wt.gitDir,STATE_DIR),index:path.join(wt.gitDir,'index'),form:target.form,budget:deadline-clock(),clock});}
   catch{state='unreadable';}
   if(state==='passed'||state==='unchanged'){const d=ruled();if(d)return d;continue;}
  }
  const issue=Number.isSafeInteger(wt.origin.issue)&&wt.origin.issue>0?` --issue ${wt.origin.issue}`:'';
  const why=state==='changed'&&target.form==='unknown'&&target.dir?formReason(target.option):RECORD_REASONS[state]??RECORD_REASONS.missing;
  return guided('deny','commit.record',`ASC：このcommitは止めた。${why}。確認に合格した内容だけをcommitするように、${howOf('commit.record')}（確認の出力をpipeで流すなら先頭に\`set -o pipefail; \`を付ける。${NO_CD_IN_CHAIN}。baseのlight-path.jsonにtestCommandが無ければ、2つのreview-runに--test-command '<testの命令>'を足す）: ${commitChain(ascCli(options.packageRoot),wt.top,{platform:options.platform,args:issue})}`);
 }
 return asked;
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
/** #2326: the deny or ask a settings rule gives a bare git add or commit, applied to the chain's git -C form (and to a
 * commit behind a launcher, options.at); null if none. */
export function commitRuleDecision(cwd,worktree,options={}){
 // A launcher's commit is matched as the plain commit the Host matches: its own text only (options.exact).
 const commands=[...(options.exact?[]:['git add','git add -A','git commit','git commit -F x','git commit -m x']),...(options.commands??[])];
 let ask=null;
 for(const file of options.files??commitSettingsFiles(cwd,worktree,options)){
  let json;
  try{json=JSON.parse(fs.readFileSync(file,'utf8'));}
  catch(error){if(error?.code==='ENOENT'||error?.code==='ENOTDIR')continue;ask??=`Hostの設定（${file}）を読めない（${error?.code??'JSONでない'}）。そのpermissionの規則が\`git commit\`を止めるかを確かめられない`;continue;}
  for(const kind of ['deny','ask']){
   const list=json?.permissions?.[kind];
   if(list===undefined)continue;
   if(!Array.isArray(list)){ask??=`Hostの設定（${file}）のpermissions.${kind}が配列でない`;continue;}
   const hit=list.find(rule=>bashRuleMatches(rule,commands));
   if(!hit)continue;
   const reason=`${options.guard??'ASCの鎖'}：Hostの設定（${file}）の${kind}の規則「${hit}」は\`git add\`・\`git commit\`に当たるが、Claude Codeは命令の先頭で照合するので、${options.at??'鎖の`git -C <worktree> commit`'}には効かない。その規則のとおりに扱う`;
   if(kind==='deny')return guided('deny','commit.rule',`${reason}（commitしない）。`);
   ask??=reason;
  }
 }
 return ask?guided('ask','commit.rule',`${ask}。commitしてよいか確かめる。`):null;
}

// The permission decisions of the hook, in order; the first deny wins, and the asks of one call are combined (each
// reason, in order: an ask does not hide another, #2116 review L1): the refusal of a recursive deletion (#2075),
// then the refusal of an unnamed separate session (#2098: a deny comes before an ask, so the rewritten command is asked
// if it still needs it), then the merge guard (#2116: a deny of `gh pr merge` without the expected HEAD, an ask for
// --admin; src/merge-guard.mjs), then the confirmation of an external change (#2062; both in src/external-change-guard.mjs). Each is a function (input, options) ->
// null | {decision: 'deny'|'ask', reason}, without network or process (#2603: commitRecordDecision runs git, only for a
// top-level `git commit` in a worktree whose origin record it found by reading files). A failure asks once, without hiding another deny.
// #2314: after the merge guard, a `gh pr merge` bound to a HEAD without passed merge-check evidence is refused
// (src/merge-evidence.mjs).
// #2326: commitChainDecision refuses a git add or commit after review-run --pre-commit that does not name its worktree.
// #2603: commitRecordDecision refuses a git commit in an ASC worktree whose tree the last --pre-commit did not pass.
// #2593: memoryWriteDecision refuses a Bash write into the Claude Code memory with the Write/Edit guidance (src/memory-write.mjs).
export const DECISIONS=[deleteDecision,memoryWriteDecision,mergeDecision,mergeEvidenceDecision,ghWriteDecision,commitChainDecision,commitRecordDecision,externalChangeDecision];
// the guards that judge the code of a script file run as written directly (toolDecision): merge, delete and gh api
const SCRIPT_DECISIONS=[deleteDecision,mergeDecision,mergeEvidenceDecision,ghWriteDecision];
// the kinds of a decision given only because a value or a form in the code is not read (a deletion target from a variable
// not known, an operation chosen by a value, nesting too deep, a dialect): in a script file they keep the decision the
// Bash command had without the script's code (the owner's decision: code that only cannot be read is not refused), so a
// script that deletes its own "$D/slot$i" or runs gh "$@" with words not known is not newly stopped. A merge, a deletion
// of a root, home or a place outside the worktree, and a gh api write read as such keep their decision.
const UNREAD_KINDS=new Set(['delete.rewrite','merge.chosen','merge.deep','merge.dialect','merge.queue.unreadable','merge.queue.deep','ghapi.unread','shell.dialect']);
export const FAILED_CHECK=guided('ask','check.failed','ASCの安全判定ができなかった。操作を確かめてから許可する');
// #2295 (carried from PR #2304, 6): an input over the hook's limit (a Bash command of about 1 MB or more) is asked as
// before; the reason names the limit and how the Agent goes on (an unattended run gets only the reason).
export const OVERSIZED_CHECK=guided('ask','check.oversized',`ASCの安全判定ができなかった：hookへの入力が上限（1 MiB）を超え、commandの全体を読めない。${howOf('check.oversized')}。そのまま行うなら操作を確かめてから許可する`);
// #2281: the guards answer null both for a call they do not apply to and for an input they cannot read, so the shape of
// what they read is checked here first: a wrong shape asks (FAILED_CHECK) instead of passing as "not applicable".
// A tool name the guards do not read (Read, an MCP tool under a wider matcher) is not judged; optional fields stay optional.
// #2716: only the tools something in the hook reads are stopped for a wrong shape or a broken agent_id (JUDGED_TOOLS:
// Bash and Monitor for the decisions, Agent and Task for the model-selection gate of preToolUse, as oversizedUnjudged).
// Any other tool named by a string passes, as every decision passes it. An input whose tool name cannot be read is not
// trusted and still asks.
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
// #2609 (C): how deep the commands that wrappers' "$@" run (bash w.sh bash w.sh …) are judged; deeper ones are refused.
const POSITIONAL_DEPTH=4;
// #2756 (the L2 of PR #2745's review): the ask for a command or script that only the reading with the fixed values read,
// where written directly it is refused: the reason says it asks, and gives the refusal's reason as that of the command
// written directly (not as this decision)
const valuesAsk=reason=>`ASCの確認：次の命令は、変数を字句の値として読み直した時にだけ読んだもので、値を直接書いた命令はASCが拒否する。実行してよいか利用者が確かめる（確かめられない実行では行わない。Agentは自分では実行せず、利用者に委ねる）。直接書いた場合の理由：${reason}`;
// The real git that the external-change guard reads a push's destination with (exec-shim.mjs gitContext, as the exec-time
// judge reads it), in the directory the push starts in: {status, stdout}, or null when it could not run (no such
// directory, no git, the time out).
export function hookGit(dir,globals,args){
 try{const r=spawnSync('git',[...globals,...args],{cwd:dir,encoding:'utf8',timeout:3000,stdio:['ignore','pipe','ignore']});return r.error?null:{status:r.status,stdout:r.stdout,signal:r.signal};}catch{return null;}
}
export function toolDecision(input,options={}){
 // #2186: an edit tool (Edit, Write, MultiEdit, NotebookEdit) is never refused or asked here, whatever a decision says:
 // a wrong stop there leaves the user unable to implement at all.
 if(EDIT_TOOLS.has(input?.tool_name))return null;
 try{if(malformedInput(input))return FAILED_CHECK;}catch{return FAILED_CHECK;}
 const asks=[],positional=[],scripts=[],depth=Number.isSafeInteger(options.positionalDepth)?options.positionalDepth:0;
 let refused=null;
 // #2756: a command judged for the merge, delete and gh api guards only (options.guardsOnly): those guards, and the
 // external-change guard only for the scripts and "$@" commands it reads (its own decision is not used); a decision that
 // only says a form was not read (UNREAD_KINDS) adds nothing, as for the scripts. The Bash command with the values
 // written in itself (options.valuesTop; the coordinator's decision (b)) is read only by the external-change guard: the
 // values add no decision of the guards on the command as written, only those on its scripts and "$@" commands
 const guardsOnly=options.guardsOnly===true;
 for(const decide of guardsOnly?options.valuesTop===true?[externalChangeDecision]:[...SCRIPT_DECISIONS,externalChangeDecision]:DECISIONS){
  try{
   if(guardsOnly){
    const d=decide(input,decide===externalChangeDecision?{...options,positional,scripts,exempt:undefined,literal:LITERAL}:options);
    if(decide===externalChangeDecision||!d||kindsOf(d).every(k=>UNREAD_KINDS.has(k)))continue;
    if(d.decision==='deny')return d;
    asks.push(d);continue;
   }
   // positional: the external-change guard gives the commands that a wrapper's "$@" runs with the literal words of its call
   // #2678: the project's exemptions apply only to the Bash command of the hook (options.exemptions), not to the
   // commands a wrapper's "$@" runs (depth > 0), the exec shim's calls or the commands ASC starts itself
   const d=decide(input,decide===externalChangeDecision?{gitRun:hookGit,...options,positional,scripts,exempt:options.exemptions&&depth===0?options.exemptions:undefined,literal:LITERAL,queryReader:queryFileReader}:options);
   // #2640 (step 2): where the external-change guard refuses a wrapper whose "$@" makes commands, those commands are
   // judged first, so a refusal of one of them is given as the command written directly gives it (bash w.sh merge 1 with
   // gh `true` pr "$@": the merge guard's merge.chosen, as for gh `true` pr merge 1); else the guard's own refusal
   if(d?.decision==='deny'&&decide===externalChangeDecision&&(positional.length||scripts.length)){refused=d;break;}
   if(d?.decision==='deny')return d;
   if(d)asks.push(d);
  }catch{if(!asks.includes(FAILED_CHECK))asks.push(FAILED_CHECK);}
 }
 // #2609 (C): each command a wrapper's "$@" runs is judged by every guard as if written directly where the wrapper runs
 // (bash w.sh gh pr merge 1 as gh pr merge 1), so reading the wrapper's "$@" does not let a merge or deletion through
 for(const x of positional){
  // #2681: the words given to code that is not read (x.unread), which may run them
  // #2708: x.via names where the command comes from (the interpreter code that starts it or deletes recursively)
  const at=x.via?`${x.via}（${x.command}）`:x.unread?`読み切れないcodeに渡す語が実行し得る命令（${x.command}）`:`wrapperのscriptが"$@"で実行する命令（${x.command}）`;
  // more words than are judged: one not judged may start a merge or a deletion (the refusing side)
  // #2730 (review 012 M1): a command only the reading with the fixed values read (x.fromValues) is asked where it would
  // be refused: the first reading asked there, and the values add no refusal
  const stop=(decision,kinds,reason)=>{if(decision==='deny'&&!x.fromValues)return guided('deny',kinds,reason);asks.push(guided('ask',kinds,decision==='deny'?valuesAsk(reason):reason));return null;};
  // #2756 (the coordinator's decision (b)): the Bash command with the values the text fixes written in (x.guardsOnly:
  // R=<dir>; bash "$R/w.sh" gh pr merge 1 as R=<dir>; bash <dir>/w.sh gh pr merge 1) is read whole where the hook's
  // command runs, so its scripts are read as the direct form reads them (the writes, chmods, redirections, pipes and cd
  // before them); its scripts and "$@" commands are judged by the merge, delete and gh api guards only (guardsOnly): the
  // values add no confirmation of the other guards and none for a form not read; past the depth it is not judged
  if(x.guardsOnly){
   // (review 007 M1) it stands for the hook's command, so it is judged at that depth: the commands its "$@" makes are as
   // deep as in the direct form (it is made only from the hook's own command, not inside its own reading, so this ends)
   if(depth>=POSITIONAL_DEPTH)continue;
   const d=toolDecision({...input,tool_name:'Bash',tool_input:{...input.tool_input,command:x.command}},{...options,exemptions:undefined,positionalDepth:depth,guardsOnly:true,valuesTop:true});
   const why=`変数を字句の値として読んだ命令（${x.command}）`;
   // where the command as written asks already (x.firstAsked: the external-change guard's first reading; #2730 reads it
   // with the values to take back that ask), a refusal of what the values read is asked, as #2730 decided (review 012 M1:
   // the values add no refusal there)
   if(d?.decision==='deny'&&x.firstAsked===true){asks.push(guided('ask',kindsOf(d),valuesAsk(`${why}：${d.reason}`)));continue;}
   if(d?.decision==='deny')return guided('deny',kindsOf(d),`${why}：${d.reason}`);
   if(d)asks.push(guided(d.decision,kindsOf(d),`${why}：${d.reason}`));
   continue;
  }
  // (judged for those guards only: words past the bounds or the depth add no refusal there)
  if(guardsOnly&&(x.over||depth+1>=POSITIONAL_DEPTH))continue;
  if(x.over){const r=stop('deny','external.tails',`ASCの外部変更の確認：読み切れないcodeに渡す語が多すぎて、それが実行し得る命令をすべては読まない。`);if(r)return r;continue;}
  if(depth+1>=POSITIONAL_DEPTH){const r=stop('deny','external.deep',`ASCの外部変更の確認：${at}は、wrapperの入れ子が深すぎて読まない。`);if(r)return r;continue;}
  // CodeRabbit (#2681): the command made is a shell command, judged as Bash also when the call was a Monitor's (the
  // delete and merge guards judge Bash only)
  // #2716: where the place of the command is not known (no x.cwd), the git of the call's cwd is not its git: a push
  // there is judged by its words alone (no reader of git)
  const d=toolDecision({...input,tool_name:'Bash',...(x.cwd?{cwd:x.cwd}:{}),tool_input:{...input.tool_input,command:x.command}},{...options,...(x.cwd?{}:{gitRun:null}),exemptions:undefined,positionalDepth:depth+1,valuesTop:false,...x.unread?{unreadTail:true}:{}});
  if(d?.decision==='deny'){const r=stop('deny',kindsOf(d),`${at}：${d.reason}`);if(r)return r;continue;}
  if(d)asks.push(guided(d.decision,kindsOf(d),`${at}：${d.reason}`));
 }
 // the code of each shell script file run (read by the external-change guard: from disk, or written in the Bash command)
 // is judged by the merge, delete and gh api guards as the same code written directly where it runs (bash m.sh holding
 // gh pr merge 1 --admin as gh pr merge 1 --admin), after the commands a wrapper's "$@" runs (their own reason first);
 // a script not read gives nothing, so its decision stays as before
 for(const x of scripts){
  // a command made of words given to code not read: which word starts a command there is not known (a document named as
  // such a word, v05/USAGE.md, is not a script that runs); only a file run by its path that may be executed is judged
  if(options.unreadTail&&!x.exec)continue;
  const at=`${x.written?'同じBash commandの中で書いて実行するfile':'実行するscript file'}（${x.path}）の中の命令`;
  for(const decide of SCRIPT_DECISIONS){
   let d;
   try{d=decide({...input,tool_name:'Bash',...(x.cwd?{cwd:x.cwd}:{}),tool_input:{...input.tool_input,command:x.command}},{...options,script:{args:x.args}});}
   catch{if(!asks.includes(FAILED_CHECK))asks.push(FAILED_CHECK);continue;}
   if(!d||kindsOf(d).every(k=>UNREAD_KINDS.has(k)))continue;
   // #2730 r0-Q1: keep confirmation for the current content of a script a wildcard write may replace.
   if(d.decision==='deny'&&x.possible){asks.push(guided('ask',kindsOf(d),`${at}：${d.reason}`));continue;}
   // #2730 (review 012 M1): a script only the reading with the fixed values read is asked where it would be refused
   if(d.decision==='deny'&&!x.fromValues)return guided('deny',kindsOf(d),`${at}：${d.reason}`);
   asks.push(guided(d.decision==='deny'?'ask':d.decision,kindsOf(d),d.decision==='deny'?valuesAsk(`${at}：${d.reason}`):`${at}：${d.reason}`));
  }
 }
 if(refused)return refused;
 // #2678: the hint for the Agent of an ask (agentHint: how a project's exemption applies) is kept when asks are joined
 const hints=asks.map(d=>d.agentHint).filter(Boolean);
 return asks.length<2?asks[0]??null:guided('ask',asks.flatMap(kindsOf),withoutRepeats(asks.map(d=>d.reason).join('\n')),hints.length?{agentHint:hints.join('\n')}:{});
}
/**
 * The guards' judgement of a command ASC starts itself, not through the Bash tool, so no PreToolUse hook saw it: a test
 * command (--test-command, or the testCommand of .agent-skill-chain/light-path.json that review-run, host-session's
 * re-check and local-check run). command: shell text, or argv words (quoted as one Bash command). Nobody can confirm
 * inside the CLI, so the caller stops before it starts anything when this gives a decision (deny or ask); a judgement that
 * fails is an ask. null: the command runs as before.
 */
export function startedCommandDecision(command,cwd,decide=toolDecision){
 const text=Array.isArray(command)?command.map(x=>shellArg(String(x),'linux')).join(' '):String(command);
 try{return decide({tool_name:'Bash',cwd,tool_input:{command:text}});}catch{return guided('ask','check.failed','guardの判定に失敗した');}
}
// Whether a section given once per session (or subagent) is still to be given; it marks it given with the same
// exclusive marker as the edit guidance. Without a session id, or when the marker cannot be made for another reason
// than an existing one, it is given (a lost marker repeats a section; it never drops one). With mark false (an asked
// call: refused, it runs nothing and its guidance reaches no one) it only reads the marker, so a refusal does not use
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
 // response may run before the model reads that call's result (sameResponse).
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
   // state(), which stays 'unknown', so it still asks (#2325).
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
const RESPONSE_TAIL=1<<20,RESPONSE_WAITS=[100,100,100,200];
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
/** #2179: whether the tool_use `current` may be in the same assistant response as the tool_use `earlier` (so the model has
 * not read earlier's result yet), read from the end (RESPONSE_TAIL bytes) of the transcript.
 * - Where the Host records its API requests (Claude Code 2.1.339 writes a record of type `api-request` when it sends one,
 *   after every result of a response is in): the same response unless such a record follows earlier's tool_use. The
 *   records of a response are written after its calls' hooks (x2179j), so the message ids of the current response cannot
 *   tell it from the last one.
 * - Else: earlier's message id equals current's, or, while current's record is not written (waited for, RESPONSE_WAITS,
 *   0.5 s at most), the last assistant record's (this may take the first call of the next response for one of the same:
 *   one more refusal, never a missed one).
 * Anything not found or not readable: false. */
export function sameResponse(transcript,earlier,current,{waits=RESPONSE_WAITS,sidechain=false}={}){
 if(typeof current!=='string'||!current)return null;
 try{
  if(typeof transcript!=='string'||!path.isAbsolute(transcript)||!earlier||!current||earlier===current)return false;
  for(let k=0;;k++){
   const r=responseIds(transcript,earlier,current,sidechain);
   if(!r.first)return false;
   if(r.requests)return !r.requestAfter;
   if(r.now||k>=waits.length)return (r.now??r.last)===r.first;
   Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,waits[k]);
  }
 }catch{return false;}
}
// Codex logs response completion and individual call results. A response generated after the
// earlier result is evidence that another model response could see the rule.
export function codexSameResponse(transcript,earlier,current){
 if(typeof current!=='string'||!current)return null;
 if(earlier&&earlier===current)return true;
 if(typeof transcript!=='string'||!path.isAbsolute(transcript)||!earlier||!current)return false;
 try{
  const fd=fs.openSync(transcript,'r');let raw;
  try{const size=fs.fstatSync(fd).size,from=Math.max(0,size-RESPONSE_TAIL),buf=Buffer.alloc(size-from);fs.readSync(fd,buf,0,buf.length,from);raw=buf.toString('utf8');}finally{fs.closeSync(fd);}
  let result=false;
  for(const line of raw.split('\n')){
   let r;try{r=JSON.parse(line);}catch{continue;}
   const item=r.payload;
   if(r.type==='response_item'&&['function_call_output','custom_tool_call_output'].includes(item?.type)&&item.call_id===earlier)result=true;
   if(result&&r.type==='event_msg'&&item?.type==='raw_response_completed')return false;
  }
  return result;
 }catch{return false;}
}
function responseIds(transcript,earlier,current,sidechain=false){
 const fd=fs.openSync(transcript,'r');let raw;
 try{const size=fs.fstatSync(fd).size,from=Math.max(0,size-RESPONSE_TAIL),buf=Buffer.alloc(size-from);fs.readSync(fd,buf,0,buf.length,from);raw=buf.toString('utf8');}finally{fs.closeSync(fd);}
 let first,now,last,requests=false,requestAfter=false;
 for(const line of raw.split('\n')){
  const request=line.includes('"api-request"');
  if(!request&&!line.includes('"assistant"'))continue;
  let r;try{r=JSON.parse(line);}catch{continue;}
  if(r?.type==='api-request'){requests=true;if(first)requestAfter=true;continue;}
  // (astra H2) A subagent's own records are sidechain records of its own file: read those there, the main thread's elsewhere.
  if(r?.type!=='assistant'||Boolean(r.isSidechain)!==sidechain||typeof r.message?.id!=='string')continue;
  last=r.message.id;
  for(const b of Array.isArray(r.message.content)?r.message.content:[]){
   if(b?.type!=='tool_use')continue;
   if(b.id===earlier){first=last;requestAfter=false;}else if(b.id===current)now=last;
  }
 }
 return {first,now,last,requests,requestAfter};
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
const OPERATION_GUIDANCE=[entryGuidance,grantGuidance,mergeGuidance,submitGuidance,reviewLaunchGuidance,reviewCompleteGuidance,reviewUnpreparedGuidance,stepGuidance,modelGuidance,bsdSedGuidance,reviewNextGuidance,waitLoopGuidance];
function operationText(input,options,mark=true){
 const stateDir=options.stateDir??defaultStateDir();let read=null;
 // The transcript is read only when a rule is about to be given (alreadyRead; lazily, once per call).
 const o={env:options.decision?.env,packageRoot:options.packageRoot,platform:options.platform,once:onceGiven(input,stateDir,mark,options.storageReady),read:text=>(read??=alreadyRead(input,{stateDir,storageReady:options.storageReady}))(text)};
 return OPERATION_GUIDANCE.map(give=>{try{return give(input,o);}catch{return '';}}).filter(Boolean).join('\n\n');
}
// The whole hook output for one tool call: a decision alone (it does not use up the guidance: the call may not run, and
// the rewritten or confirmed command gets it), else the guidance as before (byte for byte: a call without a decision
// gives exactly editContext's output). A `gh pr merge` adds the merge sections (#2116), and a PR creation or a
// `host-session` launch adds theirs: to an ask (the confirmed call runs with them) and before the edit guidance of the
// same call; a deny stays the decision alone. Without a decision the context reaches the model with the call's result.
// An ask gives the once-per-session sections not given yet without marking them: a refused call does not use them up.
function permissionOutput(d,additionalContext=''){
 return JSON.stringify({hookSpecificOutput:{hookEventName:'PreToolUse',permissionDecision:d.decision,permissionDecisionReason:d.reason,...(additionalContext?{additionalContext}:{})}});
}
// #2179 (owner decision 2026-12-15): the model-selection rule comes before the first model-naming launch of a session,
// as a refusal whose reason holds the rule (ruleGate of src/merge-guard.mjs; #2716: the merge rule is not gated, it comes
// from merge-check). With another refusal of the same
// call both reasons come at once (one retry); an ask is replaced by the refusal and comes again with the retry.
function gateOf(input,options){
 if(EDIT_TOOLS.has(input?.tool_name))return null;
 try{
  const stateDir=options.stateDir??defaultStateDir();let read=null;
  return ruleGate(input,{env:options.decision?.env,packageRoot:options.packageRoot,preparedModel:preparedReviewerModel,once:onceGiven(input,stateDir,true,options.storageReady),read:text=>(read??=alreadyRead(input,{stateDir,storageReady:options.storageReady}))(text),sameResponse:earlier=>{const t=responseTranscript(input);return input.asc_host==='codex'?codexSameResponse(t.file,earlier,input?.tool_use_id):sameResponse(t.file,earlier,input?.tool_use_id,{sidechain:t.sidechain});}});
 }catch{return null;}
}
export function preToolUse(input,options={}){
 const original=options;let ready;
 options=Object.defineProperty(Object.create(Object.getPrototypeOf(original),Object.getOwnPropertyDescriptors(original)),'storageReady',{
  value:()=>{ready??=storageCapability(original.stateDir??defaultStateDir());return ready();},enumerable:true,configurable:true,
 });
 // #2678: the hook reads the project's exemptions from the merge target (options.decision.exemptions replaces the reader)
 const d0=toolDecision(input,{exemptions:externalExemption,...options.decision});
 const gate=d0===FAILED_CHECK||d0===OVERSIZED_CHECK?null:gateOf(input,options);
 const d=gate?guided(d0?.decision==='deny'?'deny':gate.decision,[...kindsOf(d0),...kindsOf(gate)],d0?`${d0.reason}\n\n${gate.reason}`:gate.reason,d0?.agentHint?{agentHint:d0.agentHint}:{}):d0;
 if(d?.decision==='deny')return permissionOutput(d);
 try{
  const merge=operationText(input,options,!d);
  // #2594: an ask's reason reaches the person only; the way to write it without the ask comes to the model as context.
  if(d){const how=[askGuidance(d),d.decision==='ask'?d.agentHint:''].filter(Boolean).join('\n');return permissionOutput(d,how&&merge?`${how}\n\n${merge}`:how||merge);}
  const output=editContext(input,options).output;
  if(!merge)return output;
  const edit=output?JSON.parse(output).hookSpecificOutput.additionalContext:'';
  return JSON.stringify({hookSpecificOutput:{hookEventName:'PreToolUse',additionalContext:edit?`${merge}\n\n${edit}`:merge}});
 }catch{return d?permissionOutput(d):'';}
}
// On overflow, timeout or read error, recognise an edit only from a complete top-level header before tool_input. A tool_name inside
// the payload (or a string in a Bash command) must never exempt the call.
// #2716: the same header also lets through a tool that nothing in the hook judges (not in JUDGED_TOOLS: the
// model-selection gate reads the model of Agent and Task, which may be in the unread part).
function oversizedUnjudged(text){
 const at=text.search(/"tool_input"\s*:/);
 if(at<0)return false;
 try{const tool=JSON.parse(text.slice(0,at)+'"tool_input":null}').tool_name;return typeof tool==='string'&&tool!==''&&(EDIT_TOOLS.has(tool)||!JUDGED_TOOLS.has(tool));}
 catch{return false;}
}
// The CLI and the project launcher both exit 0, including when confirmation is needed.
export async function runEditContextHook(stream=process.stdin,options={},stdout=process.stdout){
 let output;
 try{
  const {text,incomplete,oversized}=await readInput(stream);
  if(incomplete&&oversizedUnjudged(text))return;
  const failed=oversized?OVERSIZED_CHECK:FAILED_CHECK;
  output=incomplete?permissionOutput(failed,askGuidance(failed)):preToolUse(JSON.parse(text),options);
 }catch{output=permissionOutput(FAILED_CHECK,askGuidance(FAILED_CHECK));}
 if(output)stdout.write(output+'\n');
}
