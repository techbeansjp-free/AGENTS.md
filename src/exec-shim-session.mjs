/**
 * Puts the exec-time shim (src/exec-shim.mjs) in place (opt-in; nothing here runs unless the owner turned it on).
 * - Claude Code: the SessionStart hook (`exec-shim --hook`, added by project-assets --exec-shim-hook) writes a shim
 *   directory for the session and appends one PATH line to CLAUDE_ENV_FILE, so the Bash tool (also a subagent's) finds
 *   the launchers first. The harness's own git calls do not read that file and are not judged.
 * - Codex: `exec-shim --codex` writes one directory for the user and prints the shell_environment_policy.set entry to
 *   put into the Codex configuration by hand (Codex takes the value literally: "$PATH" is not expanded).
 * The switches the judge applies (ASC_*, CLAUDE_PROJECT_DIR) are copied now into pinned.json: what a command later sets
 * in its own environment does not change them.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {MARKER,PINNED,LOG,ALIVE,launcherText} from './exec-shim.mjs';

export const JUDGE_PATH=path.join(path.dirname(fileURLToPath(import.meta.url)),'exec-shim-judge.mjs');
const uid=()=>{try{return os.userInfo().uid;}catch{return null;}};
export const sessionBase=()=>path.join(os.tmpdir(),`asc-exec-shim-${uid()??'user'}`);
export function codexDir(env=process.env){
 const state=typeof env.XDG_STATE_HOME==='string'&&path.isAbsolute(env.XDG_STATE_HOME)?env.XDG_STATE_HOME:path.join(os.homedir(),'.local','state');
 return path.join(state,'asc-exec-shim','codex');
}

/** The switches the judge reads, taken from env. */
export function pinnedEnv(env){
 return Object.fromEntries(Object.entries(env).filter(([key,value])=>typeof value==='string'&&(/^ASC_/.test(key)||key==='CLAUDE_PROJECT_DIR')).sort(([a],[b])=>a<b?-1:a>b?1:0));
}

const writeAtomic=(file,text,mode)=>{
 const temp=`${file}.${process.pid}.tmp`;
 fs.writeFileSync(temp,text,{mode});fs.chmodSync(temp,mode);fs.renameSync(temp,file);
};
/** Writes (or rewrites) a shim directory: the marker, pinned.json and the gh and git launchers. */
export function writeShimDir(dir,{env=process.env,node=process.execPath,judge=JUDGE_PATH}={}){
 if(!path.isAbsolute(dir))throw Error('the shim directory must be absolute');
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const stat=fs.lstatSync(dir);
 if(!stat.isDirectory()||stat.isSymbolicLink())throw Error(`${dir} is not a directory`);
 const own=uid();if(own!==null&&stat.uid!==own)throw Error(`${dir} belongs to another user`);
 fs.chmodSync(dir,0o700);
 writeAtomic(path.join(dir,MARKER),'ASC exec-time shim directory\n',0o600);
 writeAtomic(path.join(dir,PINNED),JSON.stringify({schema:'asc-exec-shim/v1',env:pinnedEnv(env)},null,1)+'\n',0o600);
 for(const name of ['gh','git'])writeAtomic(path.join(dir,name),launcherText({name,dir,node,judge}),0o700);
 return dir;
}

const shQuote=s=>`'${String(s).replace(/'/g,`'\\''`)}'`;
/** The line appended to CLAUDE_ENV_FILE: puts the directory first on PATH once (a second SessionStart does not repeat it). */
export const envLine=dir=>`case ":$PATH:" in *:${shQuote(dir)}:*) ;; *) export PATH=${shQuote(dir)}:"$PATH";; esac\n`;

// Session directories of sessions that ended long ago are removed at the next session start (only directories that hold
// the marker). A live session's directory stays recent: it is rewritten at each of its SessionStart events, and the
// launcher renews its ALIVE file at every call.
export const STALE_MS=14*24*60*60*1000;
const lastUse=(dir,st)=>Math.max(st.mtimeMs,...[ALIVE,LOG].map(f=>{try{return fs.statSync(path.join(dir,f)).mtimeMs;}catch{return 0;}}));
function pruneStale(base,keep,now){
 for(const name of fs.readdirSync(base)){
  const dir=path.join(base,name);
  if(dir===keep)continue;
  try{const st=fs.lstatSync(dir);if(st.isDirectory()&&!st.isSymbolicLink()&&fs.existsSync(path.join(dir,MARKER))&&now-lastUse(dir,st)>STALE_MS)fs.rmSync(dir,{recursive:true,force:true});}catch{/* another session's cleanup */}
 }
}
/** The Claude Code SessionStart hook. input: the hook's JSON. Returns the directory, or null when nothing was done. */
export function sessionStart(input,{env=process.env,base=sessionBase(),node,judge,now=Date.now()}={}){
 const id=typeof input?.session_id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(input.session_id)?input.session_id:null;
 const envFile=env.CLAUDE_ENV_FILE;
 if(!id||typeof envFile!=='string'||!path.isAbsolute(envFile))return null;
 fs.mkdirSync(base,{recursive:true,mode:0o700});
 // The parent too must be this user's own, not a link, and closed to others: on a shared /tmp another user could make
 // it first and put their own gh and git in it.
 const st=fs.lstatSync(base),own=uid();
 if(!st.isDirectory()||st.isSymbolicLink())throw Error(`${base} is not a directory`);
 if(own!==null&&st.uid!==own)throw Error(`${base} belongs to another user`);
 if(st.mode&0o022)fs.chmodSync(base,0o700);
 const dir=writeShimDir(path.join(base,id),{env,...node?{node}:{},...judge?{judge}:{}});
 fs.appendFileSync(envFile,envLine(dir));
 try{pruneStale(base,dir,now);}catch{/* pruning never stops the session */}
 return dir;
}

export async function runExecShimHook(stream=process.stdin,{env=process.env}={}){
 let text='';
 for await(const chunk of stream){text+=chunk;if(text.length>1<<20)break;}
 try{sessionStart(JSON.parse(text),{env});}
 // On stdout: the registered command discards stderr, and SessionStart's stdout reaches the session.
 catch(error){process.stdout.write(`ASCのshim：このsessionではshimを入れられなかった（${error?.message??error}）。gh・gitの起動時の確認は効かない。\n`);}
}

const tomlString=s=>`"${String(s).replace(/\\/g,'\\\\').replace(/"/g,'\\"').replace(/[\u0000-\u001f]/g,c=>`\\u${c.charCodeAt(0).toString(16).padStart(4,'0')}`)}"`;
/** Codex: writes the user's shim directory and returns the configuration entry to add by hand. */
export function codexShim({env=process.env,dir=codexDir(env),node,judge}={}){
 writeShimDir(dir,{env,...node?{node}:{},...judge?{judge}:{}});
 const rest=(env.PATH??'').split(path.delimiter).filter(d=>d&&!fs.existsSync(path.join(d,MARKER)));
 const value=[dir,...rest].join(path.delimiter);
 return {dir,path:value,toml:`[shell_environment_policy]\nset = { PATH = ${tomlString(value)} }\n`};
}
