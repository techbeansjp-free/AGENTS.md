/** The Claude Code auto-memory and Bash. Claude Code asks the user before a Bash command writes outside the session's
 * working directories, and its auto-memory (<config>/projects/<project>/memory/) is outside them; its Write and Edit
 * tools are exempt for that directory. So a memory update written with Bash (a heredoc, echo >>, tee, sed -i, cp, mv)
 * stops for the user's approval each time, and the Agent is told the right way only after it is asked.
 * memoryWriteDecision refuses such a command with that guidance (never ask, never allow: the user is not involved and no
 * permission widens), and MEMORY_WRITE_LINE gives the same text before the first command (the SessionStart hook).
 * Derived from the hook input's transcript_path (<config>/projects/<project>/<session>.jsonl); a session started in a
 * worktree has its own <project> while the memory lives under the repository's, so any <project>/memory/ under the same
 * projects directory is the memory. Without an absolute transcript_path in that layout (Codex, a missing field, a
 * directory that cannot be read) nothing changes. A deletion (rm, unlink, shred, the source of mv) is left to the Host:
 * Write and Edit cannot delete, so the guidance would not hold. Reads only the command text and the directory's
 * existence; no process, no network. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {readCommand,simpleCommands,lex,commandWords} from './bash-writes.mjs';

// One text for both the note before the first command and the refusal after it.
export const MEMORY_WRITE_GUIDANCE='Claude Codeのmemory（…/projects/*/memory/）はWrite・Editの道具で書く。Bashで書くと利用者の承認が要るので、ASCはその命令を拒否する。';
export const MEMORY_WRITE_LINE=`ASC: ${MEMORY_WRITE_GUIDANCE}`;

/** The Claude Code projects directory the session's transcript is in, or null (not that layout, or not readable). */
export function claudeProjectsDir(transcriptPath){
 if(typeof transcriptPath!=='string'||!path.isAbsolute(transcriptPath)||!transcriptPath.endsWith('.jsonl'))return null;
 const projects=path.dirname(path.dirname(path.resolve(transcriptPath)));
 if(path.basename(projects)!=='projects')return null;
 try{if(!fs.statSync(projects).isDirectory())return null;}catch{return null;}
 return projects;
}
const real=p=>{try{return fs.realpathSync(p);}catch{return null;}};
// Whether p (absolute, normalized) is a project's memory directory under projects, or below it.
function inMemory(p,projects){
 for(const root of new Set([projects,real(projects)].filter(Boolean))){
  const rel=path.relative(root,p);
  if(!rel||rel.startsWith('..')||path.isAbsolute(rel))continue;
  const parts=rel.split(path.sep);
  if(parts.length>=2&&parts[1]==='memory')return true;
 }
 return false;
}
// The nearest existing ancestor resolved through symlinks, with the rest appended (a link into the memory is the memory).
function resolved(p){
 let head=p;const tail=[];
 while(head!==path.dirname(head)){const r=real(head);if(r)return path.join(r,...tail);tail.unshift(path.basename(head));head=path.dirname(head);}
 return p;
}
const REMOVERS=new Set(['rm','unlink','shred','rmdir','trash']);
// A command that removes a file, or moves one out of a memory directory: left as before (the Write and Edit tools
// cannot delete or rename). A relative source of mv after a cd, or one with an expansion, counts as such a move.
function removes(command,inside,cwd,home,moved){
 for(const cmd of simpleCommands(lex(command))){
  const cw=commandWords(cmd.words);
  const name=Array.isArray(cw)&&cw[0]?String(cw[0].v).split('/').at(-1):'';
  if(REMOVERS.has(name))return true;
  if(name!=='mv')continue;
  const args=cw.slice(1),files=[];let end=false,target=false;
  for(const a of args){if(!end&&a.v==='--'){end=true;continue;}if(!end&&/^-(?:t|-target-directory(?:=.*)?)$/.test(a.v)){target=!a.v.includes('=');continue;}if(target){target=false;continue;}if(!end&&a.v.startsWith('-'))continue;files.push(a);}
  const sources=args.some(a=>/^-(?:t|-target-directory)/.test(a.v))?files:files.slice(0,-1);
  for(const s of sources){
   if(s.expand)return true;
   if(!/^[/~]/.test(s.v)&&moved)return true;
   const p=absolute({path:s.v,base:'.'},cwd,home);
   if(p===null||inside(p))return true;
  }
 }
 return false;
}
const absolute=(w,cwd,home)=>{
 if(typeof w.path!=='string'||typeof w.base!=='string')return null;
 const expand=p=>p==='~'?home:p.startsWith('~/')?path.join(home,p.slice(2)):p;
 const base=path.resolve(cwd,expand(w.base));
 return path.resolve(base,expand(w.path));
};

/** The PreToolUse decision on a Bash command that writes into a Claude Code memory directory: a deny with the guidance,
 * or null. Any failure gives null (an ask would bring back the approval this removes). */
export function memoryWriteDecision(input,{home=os.homedir()}={}){
 try{
  if(input?.tool_name!=='Bash'||input?.asc_host==='codex')return null;
  const command=input.tool_input?.command;
  if(typeof command!=='string'||!/memory/.test(command))return null;
  const projects=claudeProjectsDir(input.transcript_path);
  if(!projects)return null;
  const cwd=typeof input.cwd==='string'&&path.isAbsolute(input.cwd)?input.cwd:null;
  if(!cwd)return null;
  const inside=p=>inMemory(p,projects)||inMemory(resolved(p),projects);
  const {writes,cd}=readCommand(command);
  const hit=writes.some(w=>{const p=absolute(w,cwd,home);return p!==null&&inside(p);});
  if(!hit||removes(command,inside,cwd,home,cd!=='.'))return null;
  return {decision:'deny',reason:`${MEMORY_WRITE_GUIDANCE}同じ内容をWrite（新しいfile・全体の書換え）かEdit（一部の書換え）で書き直す。`};
 }catch{return null;}
}
