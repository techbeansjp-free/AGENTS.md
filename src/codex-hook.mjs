/** Adapt the ASC hooks to Codex's native tool event protocol. */
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import {readHookInput,LATE_INPUT_WAIT_MS} from './resume-context.mjs';
import {switchedOff} from './external-change-guard.mjs';
import {startTrace} from './hook-trace.mjs';
// (#2380 D3) The tool hooks (edit-context, spec-check) are imported only for a tool event: a Stop or a prompt never
// loads them.

const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));

function edits(input){
 if(input.tool_name==='Bash')return [input];
 if(input.tool_name!=='apply_patch'||typeof input.tool_input?.command!=='string')return [];
 const patch=input.tool_input.command;
 const files=[...patch.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm)].map(match=>match[1]);
 files.push(...[...patch.matchAll(/^\*\*\* Move to: (.+)$/gm)].map(match=>match[1]));
 return [...new Set(files)].map(file_path=>({...input,tool_name:'Edit',tool_input:{file_path,new_string:patch}}));
}

/** The ASC hooks on a Codex tool event: the first deny of the hook (ASC never asks; the Host's approval decides what is
 * dangerous), else the joined additionalContext, else null. */
export function codexToolHook(input,{edit,spec}={}){
 const event=input?.hook_event_name;
 const outputs=edits(input).map(item=>event==='PreToolUse'?edit(item):spec(item,{projectDir:input.cwd})).filter(Boolean).map(text=>JSON.parse(text).hookSpecificOutput).filter(Boolean);
 const decision=outputs.find(output=>output.permissionDecision==='deny');
 if(decision)return {hookSpecificOutput:{hookEventName:event,permissionDecision:decision.permissionDecision,permissionDecisionReason:decision.permissionDecisionReason+(decision.additionalContext?`\n${decision.additionalContext}`:'')}};
 const context=[...new Set(outputs.map(output=>output.additionalContext).filter(Boolean))].join('\n\n');
 if(context)return {hookSpecificOutput:{hookEventName:event,additionalContext:context}};
 return null;
}

// --- #2380 D3: the Stop pre-filter ---
/**
 * Whether a Stop can be blocked by `delegation-stop --hook` (src/delegation-stop.mjs), decided from the Stop
 * input and a few file reads, with no Git call. Codex runs every hook through Node (this adapter); without this, each
 * Stop also started `asc-v05.mjs delegation-stop --hook`, which loads every hook module, when nothing could block. It holds the Claude Code shell pre-filter (DELEGATION_STOP_HOOK_COMMAND of src/project-assets.mjs) in
 * JavaScript: the Host's second stop, the filing words, and an origin record of worktree-create under the common Git
 * directory.
 *
 * false only when no block is possible whatever delegation-stop's other inputs (the local record, delegation-check, the
 * review state, per-session markers) hold: each condition is one that both decisions need before they read anything
 * else. Anything it cannot read for certain (an unreadable .git file, an error other than a missing directory, Git
 * directory variables) answers true: delegation-stop then runs and decides as before.
 */
const off=switchedOff;
// A superset of FILING (src/delegation-stop.mjs), as the shell's words: 起票, issue化・issueを (one optional space),
// and "a issue", "an issue", "new issue" anywhere (so "file an issue", "open a new issue"). A test holds the superset.
export const FILING_CANDIDATE=/起票|issue ?[化を]|(?:a|an|new) issue/i;
// The origin record of worktree-create (STATE_DIR of src/review-evidence.mjs, ORIGIN_FILE of src/session-request.mjs),
// written here and not imported (#2445): those modules load the review record and the markdown parser, which a Stop must
// not load (#2380 D3). test/test_codex_stop_prefilter.mjs writes it with recordOrigin and reads it with stopMayBlock.
const ORIGIN=path.join('asc-review','origin.json');
// What Git accepts as a repository directory: HEAD, and objects and refs (a linked worktree's own directory names them
// through commondir instead). A .git directory without them is passed over and Git looks further up (CodeRabbit on 2385).
const isFile=p=>{try{return fs.statSync(p).isFile();}catch(error){if(error?.code==='ENOENT'||error?.code==='ENOTDIR')return false;throw error;}};
const isDir=p=>{try{return fs.statSync(p).isDirectory();}catch(error){if(error?.code==='ENOENT'||error?.code==='ENOTDIR')return false;throw error;}};
// HEAD as Git validates it: a symbolic link into refs/, or a file holding "ref: refs/..." or an object name. Git passes
// over a directory whose HEAD is anything else (CodeRabbit on 2385); an error other than a missing file throws (delegate).
const validHead=p=>{
 let st;try{st=fs.lstatSync(p);}catch(error){if(error?.code==='ENOENT'||error?.code==='ENOTDIR')return false;throw error;}
 if(st.isSymbolicLink())return fs.readlinkSync(p).startsWith('refs/');
 if(!st.isFile())return false;
 const text=fs.readFileSync(p,'utf8').replace(/\r?\n$/,'');
 return /^ref: refs\//.test(text)||/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(text);
};
const gitRepositoryDir=p=>validHead(path.join(p,'HEAD'))&&(isFile(path.join(p,'commondir'))||isDir(path.join(p,'objects'))&&isDir(path.join(p,'refs')));

/** The common Git directory of the repository holding `dir`, as Git finds it, or null outside a repository. Throws
 * where it cannot tell (an unreadable .git file). */
export function commonGitDir(dir){
 // (review r0-Q1) Git walks up from the real path: a cwd through a symbolic link is resolved first (an error throws).
 for(let d=fs.realpathSync(path.resolve(dir));;){
  const dotGit=path.join(d,'.git');let st=null;
  try{st=fs.statSync(dotGit);}catch(error){if(error?.code!=='ENOENT'&&error?.code!=='ENOTDIR')throw error;}
  let gitDir=null;
  // Git passes over a .git directory that is not a repository (no HEAD) and looks further up.
  if(st?.isDirectory()&&gitRepositoryDir(dotGit))gitDir=dotGit;
  else if(st?.isFile()){
   // A linked worktree or a submodule: "gitdir: <path>", relative to the directory of the file; CRLF from Git for Windows.
   const line=fs.readFileSync(dotGit,'utf8').split('\n')[0].replace(/\r$/,'');
   if(!line.startsWith('gitdir: '))throw Error('unreadable .git file');
   gitDir=path.resolve(d,line.slice('gitdir: '.length));
  }
  // A bare repository: the directory itself, as Git finds it, also when a .git there was passed over (CodeRabbit on 2385).
  if(gitDir===null&&!st?.isFile()&&gitRepositoryDir(d))gitDir=d;
  if(gitDir!==null){
   // A linked worktree's directory names the common one in commondir; any other is common itself.
   // Only the line end is removed: a valid path may end in a space.
   try{return path.resolve(gitDir,fs.readFileSync(path.join(gitDir,'commondir'),'utf8').replace(/\r?\n$/,''));}
   catch(error){if(error?.code==='ENOENT')return gitDir;throw error;}
  }
  const parent=path.dirname(d);
  if(parent===d)return null;
  d=parent;
 }
}

/** Whether a linked worktree of the repository has worktree-create's origin record (what reviewStopDecision reads). */
function originRecorded(common){
 let names;
 try{names=fs.readdirSync(path.join(common,'worktrees'));}catch(error){if(error?.code==='ENOENT')return false;throw error;}
 return names.some(name=>fs.existsSync(path.join(common,'worktrees',name,ORIGIN)));
}

/** Whether delegation-stop may block this parsed Stop input (true: run it; false: no block is possible). */
export function stopMayBlock(input,{env=process.env,cwd=process.cwd()}={}){
 try{
  if(!input||typeof input!=='object'||Array.isArray(input))return true;
  // Both decisions let the Host's second stop happen.
  if(input.stop_hook_active===true)return false;
  // The filing decision needs the filing words in the last answer.
  const message=input.last_assistant_message;
  if(!off(env.ASC_DELEGATION_STOP)&&typeof message==='string'&&FILING_CANDIDATE.test(message))return true;
  // The review decision needs a session id and a worktree-create origin record in the repository of the session.
  if(off(env.ASC_REVIEW_STOP)||typeof input.session_id!=='string'||!input.session_id)return false;
  // Git directory variables move what `git rev-parse --git-common-dir` answers: let delegation-stop ask Git.
  if(env.GIT_DIR||env.GIT_COMMON_DIR)return true;
  const dir=typeof input.cwd==='string'&&path.isAbsolute(input.cwd)?input.cwd:cwd;
  const common=commonGitDir(dir);
  return common!==null&&originRecorded(common);
 }catch{return true;}
}

const EVENTS={'edit-context':'PreToolUse','spec-check':'PostToolUse','resume-context':'SessionStart','secret-guard':'UserPromptSubmit','prompt-context':'UserPromptSubmit','delegation-stop':'Stop'};
const INPUT_LIMITS={'edit-context':8*1024*1024,'spec-check':8*1024*1024,'secret-guard':4*1024*1024,'prompt-context':1024*1024,'delegation-stop':1024*1024,'resume-context':65536};
/** spawn(args, options): starts the CLI for the hooks run by asc-v05.mjs (a test passes a fake). */
export async function runCodexHook(kind,stream=process.stdin,write=text=>process.stdout.write(text),{spawn=(args,options)=>spawnSync(process.execPath,args,options),env=process.env}={}){
 if(!Object.hasOwn(EVENTS,kind))return;
 // (#2380) ASC_HOOK_TRACE: this adapter writes the one line; the CLI it starts gets the trace turned off (no second line).
 const trace=startTrace(kind,{env,host:'codex'});
 if(!trace)return codexHook(kind,stream,write,{spawn,env});
 let decision;
 try{decision=await codexHook(kind,stream,trace.wrap(write),{spawn,env:{...env,ASC_HOOK_TRACE:''},childEnv:true});}
 finally{trace.end(decision);}
}
// The Codex form of a PreToolUse deny that the Claude Code hook gives (unreadHookOutput of src/edit-context.mjs).
const codexDeny=out=>{const o=JSON.parse(out).hookSpecificOutput;return JSON.stringify({hookSpecificOutput:{hookEventName:'PreToolUse',permissionDecision:o.permissionDecision,permissionDecisionReason:o.permissionDecisionReason}})+'\n';};
async function codexHook(kind,stream,write,{spawn,env,childEnv=false}){
 const pre=kind==='edit-context';
 let raw,text,head=null;
 // #2829 (D1): a PreToolUse input the hook cannot read whole (over the bound, cut off, invalid) or judge gets no decision
 // (Codex's approval decides), except the deny of a Bash call whose readable text holds a merge's words
 const unread=async readable=>{
  if(!pre)return 'error';
  try{const out=(await import('./edit-context.mjs')).unreadHookOutput(readable,env);if(out){write(codexDeny(out));return;}}catch{/* no decision */}
  return 'error';
 };
 try{
  text=await readHookInput(stream,{timeoutMs:LATE_INPUT_WAIT_MS,maxBytes:INPUT_LIMITS[kind],untilJson:true,...pre?{onOver:t=>{head=t;}}:{}});
  raw=JSON.parse(text);
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||raw.hook_event_name!==EVENTS[kind])throw Error('Invalid hook event');
 }catch{
  return unread(head??text);
 }
 const input={...raw,asc_host:'codex'};
 try{
  if(pre||kind==='spec-check'){
   // A Bash request over the reader's bound (1 MiB, as the Claude Code hook reads) is not judged, as there: the Host
   // decides it. A structured apply_patch is not a shell command.
   // #2829 (D1): except the deny of one whose command holds a merge's words
   if(pre&&input.tool_name==='Bash'&&Buffer.byteLength(text)>1024*1024){
    const out=(await import('./edit-context.mjs')).unreadMergeOutput(typeof input.tool_input?.command==='string'?input.tool_input.command:text,env);
    if(out)write(codexDeny(out));
    return;
   }
   const tools=pre?{edit:(await import('./edit-context.mjs')).preToolUse}:{spec:(await import('./spec-check.mjs')).specCheckHookOutput};
   let result;
   try{result=codexToolHook(input,tools);}
   catch(error){if(pre&&input.tool_name==='Bash')return unread(text);throw error;}
   if(result)write(JSON.stringify(result)+'\n');
   return;
  }
  // (#2380 D3) A Stop that delegation-stop could not block does not start it: the shell pre-filter of Claude Code's entry.
  if(kind==='delegation-stop'&&!stopMayBlock(input,{env}))return;
  // #2594: a new Codex session gets the short list of the ways to write before its first command (Claude Code's
  // SessionStart shell prints the same text from src/write-guidance-index.txt).
  // The child is told so (ASC_WRITE_GUIDANCE_GIVEN=1) and does not print it again.
  const listed=kind==='resume-context'&&raw.source==='startup';
  if(listed)write(`${(await import('./write-guidance.mjs')).writeGuidanceIndex({host:'codex'})}\n`);
  const childOptions=childEnv||listed?{env:{...(childEnv?env:process.env),...(listed?{ASC_WRITE_GUIDANCE_GIVEN:'1'}:{})}}:{};
  const child=spawn([cli,kind,'--hook'],{input:kind==='prompt-context'||kind==='delegation-stop'?JSON.stringify(input):text,encoding:'utf8',timeout:25000,maxBuffer:1024*1024,...childOptions});
  if(child.status===0&&child.stdout)write(child.stdout);
  else if(child.status!==0)return 'error';
 }catch{
  return 'error';
 }
}
// #2807: the modules the hook imports after this (edit-context and its guards) are read from Node's compile cache
// (src/compile-cache.mjs; a failure, also a missing file, leaves it off and the hook runs as before)
if(process.argv[2]&&Object.hasOwn(EVENTS,process.argv[2])){try{(await import('./compile-cache.mjs')).enableHookCompileCache();}catch{/* no cache */}await runCodexHook(process.argv[2]);}
