/** The Claude Code auto-memory and Bash. Claude Code asks the user before a Bash command writes outside the session's
 * working directories, and its auto-memory (<config>/projects/<project>/memory/) is outside them; its Write and Edit
 * tools are exempt for that directory. So a memory update written with Bash (a heredoc, echo >>, tee, sed -i, cp, mv)
 * stops for the user's approval each time, and the Agent is told the right way only after it is asked.
 * memoryWriteDecision refuses such a command with that guidance (never ask, never allow: the user is not involved and no
 * permission widens), and the memory line of the short list of the ways to write (GUIDANCE_GROUPS.memory of
 * src/write-guidance.mjs, printed by the SessionStart hook) tells it before the first command.
 * Derived from the hook input's transcript_path (<config>/projects/<project>/<session>.jsonl) and cwd: the memory of the
 * transcript's <project>, of the working directory's and of its main checkout's (a session started in a worktree has
 * its own <project> while Claude Code keeps the memory under the repository's), and the autoMemoryDirectory of the user's
 * settings; another project's memory is not judged.
 * Without an absolute transcript_path in that layout (Codex, a missing field, a
 * directory that cannot be read) nothing changes. A deletion (rm, unlink, shred, the source of mv) is left to the Host:
 * Write and Edit cannot delete, so the guidance would not hold. Reads only the command text and the directory's
 * existence, and the .git entries above the working directory; no process, no network. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {readCommand,simpleCommands,lex,commandWords} from './bash-writes.mjs';
import {guided,howOf} from './write-guidance.mjs';

// One text for both the note before the first command and the refusal after it.
// The text is the way to write of the kind memory.bash (src/write-guidance.mjs), cited by the refusal and the short list.
export const MEMORY_WRITE_GUIDANCE=howOf('memory.bash');

/** The Claude Code projects directory the session's transcript is in, or null (not that layout, or not readable). */
export function claudeProjectsDir(transcriptPath){
 if(typeof transcriptPath!=='string'||!path.isAbsolute(transcriptPath)||!transcriptPath.endsWith('.jsonl'))return null;
 const projects=path.dirname(path.dirname(path.resolve(transcriptPath)));
 if(path.basename(projects)!=='projects')return null;
 try{if(!fs.statSync(projects).isDirectory())return null;}catch{return null;}
 return projects;
}
const real=p=>{try{return fs.realpathSync(p);}catch{return null;}};
// macOS and Windows disks ignore case by default: Memory/ is memory/ there.
const fold=p=>process.platform==='darwin'||process.platform==='win32'?p.toLowerCase():p;
// Claude Code's directory name for a project: its path with every character but an ASCII letter or digit as '-'.
const slug=p=>p.replace(/[^A-Za-z0-9]/g,'-');
// The main checkout of the repository dir is in (a linked worktree's .git file names <main>/.git/worktrees/<name>), or null.
function mainCheckout(dir){
 for(let d=dir;;d=path.dirname(d)){
  const git=path.join(d,'.git');
  try{
   const st=fs.statSync(git);
   if(st.isDirectory())return d;
   const m=/^gitdir:\s*(.+)$/m.exec(fs.readFileSync(git,'utf8'));if(!m)return null;
   const g=path.resolve(d,m[1].trim()),i=g.lastIndexOf(`${path.sep}.git${path.sep}worktrees${path.sep}`);
   return i>=0?g.slice(0,i):null;
  }catch{/* not here: the parent */}
  if(d===path.dirname(d))return null;
 }
}
/** The memory directories of this session's project (the transcript's, the working directory's and its main checkout's:
 * Claude Code keeps a worktree's memory under the repository's project), folded for comparison. */
export function sessionMemoryDirs(transcriptPath,cwd,home=os.homedir()){
 const projects=claudeProjectsDir(transcriptPath);
 if(!projects||typeof cwd!=='string'||!path.isAbsolute(cwd))return [];
 const names=new Set([path.basename(path.dirname(path.resolve(transcriptPath))),slug(cwd)]);
 const main=mainCheckout(cwd);if(main)names.add(slug(main));
 const roots=new Set([projects,real(projects)].filter(Boolean));
 const dirs=[...roots].flatMap(r=>[...names].map(n=>path.join(r,n,'memory')));
 // autoMemoryDirectory (an absolute path or ~/…) in the user's settings moves the memory there. The project's files
 // (.claude/settings.json and a settings.local.json that may be committed) are not read: a file the repository supplies
 // must not decide which folders this hook refuses Bash writes to. A memory moved only there is left to the Host.
 let v;try{v=JSON.parse(fs.readFileSync(path.join(path.dirname(projects),'settings.json'),'utf8'))?.autoMemoryDirectory;}catch{v=null;}
 if(typeof v==='string'){
  const d=v.startsWith('~/')?path.join(home,v.slice(2)):v;
  if(path.isAbsolute(d)){dirs.push(path.resolve(d));const r=real(d);if(r)dirs.push(r);}
 }
 return [...new Set(dirs.map(fold))];
}
const within=(p,dirs)=>{const f=fold(p);return dirs.some(d=>f===d||f.startsWith(d+path.sep));};
// The nearest existing ancestor resolved through symlinks, with the rest appended (a link into the memory is the memory).
function resolved(p){
 let head=p;const tail=[];
 while(head!==path.dirname(head)){const r=real(head);if(r)return path.join(r,...tail);tail.unshift(path.basename(head));head=path.dirname(head);}
 return p;
}
const expandHome=(p,home)=>p==='~'?home:p.startsWith('~/')?path.join(home,p.slice(2)):p;
const absolute=(w,cwd,home)=>{
 if(typeof w.path!=='string'||typeof w.base!=='string')return null;
 return path.resolve(path.resolve(cwd,expandHome(w.base,home)),expandHome(w.path,home));
};
const REMOVERS=new Set(['rm','unlink','shred','rmdir','trash']);
// Whether the command removes a file of the memory or moves one out of it (rm and the like on it, a source of mv in it):
// left as before, as the Write and Edit tools cannot delete or rename. The directory follows each literal cd; an operand
// that cannot be placed (an expansion, a relative path after a cd that is not literal, after pushd or popd, or anywhere
// in a command with a subshell or grouping, whose cd the word list cannot scope) counts as in the memory.
function removesMemory(command,inside,cwd,home){
 const scoped=/[()]/.test(command);
 let base=scoped?null:cwd;
 for(const cmd of simpleCommands(lex(command))){
  const cw=commandWords(cmd.words);
  const name=Array.isArray(cw)&&cw[0]?String(cw[0].v).split('/').at(-1):'';
  const args=Array.isArray(cw)?cw.slice(1):[];
  const at=a=>a.expand||(base===null&&!/^[/~]/.test(a.v))?null:path.resolve(base??cwd,expandHome(a.v,home));
  if(name==='pushd'||name==='popd'||(name==='cd'&&scoped)){base=null;continue;}
  if(name==='cd'){
   const d=args.find(a=>!/^-[LPe@]*$/.test(a.v));
   base=!d?home:d.v==='-'||d.expand?null:at(d);
   continue;
  }
  if(!REMOVERS.has(name)&&name!=='mv')continue;
  const files=[];let end=false,target=false,targetGiven=false;
  for(const a of args){
   if(target){target=false;continue;}
   if(!end&&a.v==='--'){end=true;continue;}
   if(!end&&(a.v==='-t'||a.v==='--target-directory')){target=true;targetGiven=true;continue;}
   if(!end&&a.v.startsWith('--target-directory=')){targetGiven=true;continue;}
   if(!end&&a.v.startsWith('-'))continue;
   files.push(a);
  }
  const operands=name==='mv'&&!targetGiven?files.slice(0,-1):files;
  if(operands.some(a=>{const p=at(a);return p===null||inside(p);}))return true;
 }
 return false;
}

/** #2681: whether ASC_MEMORY_GUARD turns the refusal on (1, on, true, yes); off by default (the coordinator's decision,
 * comment 8290078809: the Host's own confirmation of the write stays, and the memory line of the ways to write tells it). */
export const memoryGuardOn=(env=process.env)=>/^(?:1|on|true|yes)$/i.test(String((env??process.env).ASC_MEMORY_GUARD??'').trim());
// Whether the Bash command writes into this session's Claude Code memory (not a removal or a move out of it).
function writesMemory(input,home){
 if(input?.tool_name!=='Bash'||input?.asc_host==='codex')return false;
 const command=input.tool_input?.command;
 if(typeof command!=='string'||!/memory/i.test(command))return false;
 const cwd=typeof input.cwd==='string'&&path.isAbsolute(input.cwd)?input.cwd:null;
 const dirs=sessionMemoryDirs(input.transcript_path,cwd,home);
 if(!dirs.length)return false;
 const inside=p=>within(p,dirs)||within(resolved(p),dirs);
 const hit=readCommand(command).writes.some(w=>{const p=absolute(w,cwd,home);return p!==null&&inside(p);});
 return hit&&!removesMemory(command,inside,cwd,home);
}
/** The PreToolUse decision on a Bash command that writes into this session's Claude Code memory: a deny with the
 * guidance, or null (always null unless ASC_MEMORY_GUARD is on). Any failure gives null (an ask would bring back the
 * approval this removes). */
export function memoryWriteDecision(input,{home=os.homedir(),env=process.env}={}){
 try{
  if(!memoryGuardOn(env)||!writesMemory(input,home))return null;
  return guided('deny','memory.bash',`${MEMORY_WRITE_GUIDANCE}同じ内容をWrite（新しいfile・全体の書換え）かEdit（一部の書換え）で書き直す。`);
 }catch{return null;}
}
/** #2681: with the guard off (the default), the same command is not refused; the way to write comes with its result
 * instead, once per session (options.once), as a note that refuses nothing (a new session is not given the list of the
 * ways to write any more, #2681 PR B, so without it nothing would tell the Agent before the next write). '' otherwise. */
export function memoryWriteGuidance(input,options={}){
 try{
  if(memoryGuardOn(options.env??process.env)||!writesMemory(input,options.home??os.homedir()))return '';
  return (options.once?.('memory-bash',MEMORY_WRITE_GUIDANCE)??true)?MEMORY_WRITE_GUIDANCE:'';
 }catch{return '';}
}
