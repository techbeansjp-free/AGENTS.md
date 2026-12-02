/** #2028 C4: a PreToolUse hook for file edits (Claude Code Edit/Write/MultiEdit, Codex apply_patch). It returns the ASC
 * guidance section that applies to the edited paths (the same choice as start, src/start-guidance.mjs) as
 * additionalContext, only once per section in a session, and nothing for edits of ASC or Host files. It never blocks the
 * edit: any failure gives no output and exit 0. It reads the hook input and a small state file in the OS temp directory
 * (the sections already given in the session, in a directory of the OS user); no Git, no network. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {sectionFor,guidanceOf,GUIDANCE_MAX_BYTES} from './start-guidance.mjs';

// ASC and Host files at any depth (also inside a worktree under the session's cwd) get no guidance.
const UNMATCHED=/(?:^|\/)\.(?:agent-skill-chain|claude|agents|codex|git)(?:\/|$)/;
// The edited paths of one hook input, relative to its cwd when inside it.
export function editedPaths(input){
 const t=input?.tool_input??{},cwd=typeof input?.cwd==='string'?input.cwd:null;
 const raw=[];
 if(typeof t.file_path==='string')raw.push(t.file_path);
 if(typeof t.notebook_path==='string')raw.push(t.notebook_path);
 const patch=typeof t.command==='string'?t.command:typeof t.patch==='string'?t.patch:typeof t.input==='string'?t.input:'';
 for(const m of patch.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$|^\*\*\* Move to: (.+)$/gm))raw.push((m[1]??m[2]).trim());
 return raw.map(p=>{
  if(cwd&&path.isAbsolute(p)){const r=path.relative(cwd,p);return r.startsWith('..')||path.isAbsolute(r)?p:r;}
  return p;
 }).map(p=>p.split(path.sep).join('/').replace(/^\.\//,''));
}
// The state directory of this OS user (a shared temp directory is not written through another user's directory or a link).
const uid=()=>typeof process.getuid==='function'?process.getuid():null;
const defaultStateDir=()=>path.join(os.tmpdir(),`asc-edit-context-${uid()??'user'}`);
function ownDir(dir){
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const st=fs.lstatSync(dir);
 if(!st.isDirectory()||st.isSymbolicLink()||(uid()!==null&&st.uid!==uid()))throw new Error('state directory is not this user\'s own directory');
}
const stateFile=(input,dir)=>path.join(dir,createHash('sha256').update(`${input?.session_id??''}\0${input?.cwd??''}`).digest('hex').slice(0,32)+'.json');
// {output: JSON string or '', section}. stateDir holds the sections given per session.
export function editContext(input,{stateDir=defaultStateDir(),packageRoot}={}){
 const paths=editedPaths(input).filter(p=>!UNMATCHED.test(p));
 if(!paths.length||!input?.session_id)return {output:'',section:null};
 const section=sectionFor(paths),file=stateFile(input,stateDir);
 let given=[];try{given=JSON.parse(fs.readFileSync(file,'utf8'));}catch{given=[];}
 if(!Array.isArray(given))given=[];
 if(given.includes(section.id))return {output:'',section:null};
 const g=guidanceOf(section,...(packageRoot?[packageRoot]:[]));
 if(!g)return {output:'',section:null};
 // A path outside the session's cwd is shown by its file name only (no personal absolute path in the context).
 const shown=paths.map(p=>path.isAbsolute(p)?path.basename(p):p);
 const text=`ASCの案内（${g.source}。編集するpath ${shown.slice(0,3).join(', ')}${paths.length>3?' 等':''} に当てはまる節。このsessionでは1回だけ示す）\n${g.text}`;
 const output=JSON.stringify({hookSpecificOutput:{hookEventName:'PreToolUse',additionalContext:text}});
 if(Buffer.byteLength(output)>GUIDANCE_MAX_BYTES+400)return {output:'',section:null};
 ownDir(stateDir);
 // A new temp file renamed over the state (no partial file; a concurrent hook may still give the section twice).
 const tmp=`${file}.${process.pid}.${Date.now()}.tmp`;
 fs.writeFileSync(tmp,JSON.stringify([...given,section.id]),{mode:0o600,flag:'wx'});
 fs.renameSync(tmp,file);
 return {output,section:section.id};
}
