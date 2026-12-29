/**
 * The judge the exec-time shim starts (src/exec-shim.mjs launcherText): node exec-shim-judge.mjs <shim dir> <gh|git>
 * <words…>. Exit 0 runs the program, REFUSED refuses it (the reason on stderr); any other end is a failed judgement,
 * which the launcher handles (rows 1–5 refused, the rest run and logged).
 *
 * What it reads is fixed when the session started: the switches (ASC_*, CLAUDE_PROJECT_DIR) come from pinned.json in
 * the shim directory, never from the environment of the call, so `ASC_MERGE_GUARD=0 gh pr merge 1` changes nothing.
 * The git it starts itself (aliases, the remote's default branch) and every program the guards start find the real
 * binary: the shim directories are taken out of PATH first, so the judge never starts the launcher again.
 */
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {REFUSED,MARKER,LOG,PINNED,GIT_BUILTIN,GH_COMMANDS,ROW_REASONS,configPair,configListRead,gitCall,ghCall,pushRemote,pushesWhereFetched,remoteWriteShape,shimShape,shimVerdict,envConfigWords,unknownLeadingOption} from './exec-shim.mjs';
import {lex,simpleCommands} from './bash-writes.mjs';

const FAILED=70;
const [dir,prog,...args]=process.argv.slice(2);

function pin(){
 const pinned=JSON.parse(fs.readFileSync(path.join(dir,PINNED),'utf8'));
 if(pinned?.schema!=='asc-exec-shim/v1'||pinned.env===null||typeof pinned.env!=='object')throw Error('pinned.json is not asc-exec-shim/v1');
 for(const key of Object.keys(process.env))if(/^ASC_/.test(key)||key==='CLAUDE_PROJECT_DIR')delete process.env[key];
 for(const [key,value] of Object.entries(pinned.env))if(typeof value==='string')process.env[key]=value;
 // No shim directory on PATH for anything the judge or the guards start.
 process.env.PATH=(process.env.PATH??'').split(path.delimiter).filter(d=>{try{return !fs.existsSync(path.join(d||'.',MARKER));}catch{return true;}}).join(path.delimiter);
}

const real=(name,globals,progArgs)=>{
 const r=spawnSync(name,[...globals,...progArgs],{encoding:'utf8',timeout:3000,stdio:['ignore','pipe','ignore']});
 return r.status===0?r.stdout.trim():null;
};
const realGit=(globals,gitArgs)=>real('git',globals,gitArgs);
// The directory git runs the shell of a ! alias in: the top of the work tree (core.worktree and GIT_WORK_TREE included,
// as git reads them), or the current directory when there is no work tree (outside a repository, in a .git directory
// or one under it, a bare repository: git 2.50.1 does not move there). The commands in the text are judged there; a git
// in it with options that pick a repository is refused (shellGlobals). A rev-parse that does not end (no status) is a
// failed judgement, not "no work tree".
function aliasShellDir(config){
 // An alias value does not move the work tree: only the other -c values (core.worktree, …) are passed.
 const r=spawnSync('git',[...config.filter(c=>!/^alias\./i.test(c)).flatMap(c=>['-c',c]),'rev-parse','--show-toplevel'],{encoding:'utf8',timeout:3000,stdio:['ignore','pipe','ignore']});
 if(r.status===null)throw Error('git rev-parse --show-toplevel failed');
 return r.status===0&&r.stdout.trim()?r.stdout.trim():process.cwd();
}
const startDir=process.cwd();
const ALIAS_DEPTH=20;
let builtins;
// Whether git runs the subcommand as its builtin (the list the real git gives; an alias of that name is never used).
function isBuiltin(sub,globals){
 if(GIT_BUILTIN.has(sub))return true;
 builtins??=new Set((realGit(globals,['--list-cmds=builtins'])??'').split('\n').filter(Boolean));
 return builtins.has(sub);
}
// Where git finds the program git-<sub> it runs for a subcommand that is not a builtin (before an alias of that name):
// 'exec' in its own exec-path, 'path' on PATH, null for none. An exec-path git cannot report is read as on PATH.
function external(sub,globals){
 const execPath=realGit(globals,['--exec-path']);
 const found=d=>{try{const f=path.join(d||'.',`git-${sub}`);return fs.statSync(f).isFile()&&(fs.accessSync(f,fs.constants.X_OK),true);}catch{return false;}};
 if(execPath===null)return 'path';
 if(found(execPath))return 'exec';
 return (process.env.PATH??'').split(path.delimiter).some(found)?'path':null;
}
/**
 * A git call as git runs it: {words} (what runs), with shell and config (the text of a ! alias and the -c values its git
 * commands get) or refuse (a row) when its words do
 * not show what runs. An alias runs inside git (no second exec the shim could see): it is expanded here, as git would.
 * A program git starts itself (the shell of a ! alias, an external git-<name>) finds git's exec-path first on PATH, so a
 * git it starts does not pass the shim: such a program passes only when what it runs is read here.
 */
function resolveGit(words,depth=0){
 // #2675: a call with an option before the subcommand that the table does not hold is not expanded (which word is the
 // alias cannot be told); shimShape refuses it (unknownLeadingOption).
 if(unknownLeadingOption('git',words))return {words};
 const g=gitCall(words);
 if(!g.sub||isBuiltin(g.sub,g.global))return {words};
 const where=external(g.sub,g.global);
 // git-lfs pushes large-file objects, not refs. Git's own external commands are read by their words (a push among them
 // is refused); another program on PATH is not read.
 if(where==='path')return g.sub==='lfs'?{words}:{words,refuse:'programUnread'};
 // A command of git's own that writes the refs of another repository (http-push, remote-<helper>) is read by the table.
 if(where==='exec')return remoteWriteShape(g.sub,g.rest)||!words.some(w=>w.includes('push'))?{words}:{words,refuse:'programUnread'};
 const given=[...g.config].reverse().find(c=>c.toLowerCase().startsWith(`alias.${g.sub.toLowerCase()}=`));
 let value=given?.slice(given.indexOf('=')+1);
 if(given===undefined){
  // git config --get ends with 1 when the key is not set; any other failure is not "no alias": the judgement fails.
  const r=spawnSync('git',[...g.global,'config','--get',`alias.${g.sub}`],{encoding:'utf8',timeout:3000,stdio:['ignore','pipe','ignore']});
  if(r.status!==0&&r.status!==1)throw Error(`git config --get alias.${g.sub} failed`);
  value=r.status===0?r.stdout.trim():null;
 }
 // Neither a command nor an alias: git refuses it.
 if(!value)return {words};
 // git stops a loop of aliases itself; a chain this long or a loop is not read further.
 if(depth>=ALIAS_DEPTH)return {words,refuse:'aliasUnread'};
 // The -c values of the call reach the git commands in the shell too (git passes them on in GIT_CONFIG_PARAMETERS).
 // The shell runs with what the outer options set (-C, --git-dir, --work-tree, --config-env, …) in its working directory
 // and environment, which the judge does not reproduce: only -c (passed on as it is) and options that change no
 // repository or configuration are read.
 if(value.startsWith('!')){
  if(!shellGlobals(g.global))return {words,refuse:'aliasUnread'};
  return {words,shell:[value.slice(1),...g.rest.map(shellQuote)].join(' '),config:g.config};
 }
 // The words of the alias, quoted as git splits them (ASC's shell lexer). A value it cannot read as one plain command is
 // not read further.
 let split;
 try{const c=simpleCommands(lex(value));split=c.length===1&&!c[0].words.some(w=>w.expand)&&!c[0].redirs.length?c[0].words.map(w=>w.v):null;}catch{split=null;}
 if(!split)return {words,refuse:'aliasUnread'};
 return resolveGit([...g.global,...split,...g.rest],depth+1);
}
const SHELL_GLOBAL=/^(?:-p|--paginate|-P|--no-pager|--no-replace-objects|--no-lazy-fetch|--literal-pathspecs|--glob-pathspecs|--noglob-pathspecs|--icase-pathspecs|--no-optional-locks|--no-advice)$/;
// Global options of a git that are read as the judge runs it: -c values (as they are) and options that change no
// repository or configuration. Any other (-C, --git-dir, --work-tree, --namespace, --bare, …) is not read.
const shellGlobals=global=>global.every((w,i)=>w==='-c'||global[i-1]==='-c'||SHELL_GLOBAL.test(w));
const shellQuote=w=>/^[A-Za-z0-9_/.,:=@%+-]+$/.test(w)?w:`'${w.replace(/'/g,`'\\''`)}'`;
// The commands a ! alias may run besides git and gh: shell builtins and text filters with no option that starts a program
// (sort is not one: --compress-program).
const INERT=new Set(['echo','printf','true','false',':','test','[','cd','cat','head','tail','wc','uniq','cut','tr']);
/**
 * The row of a ! alias's shell text, or null. It passes only when every command in it is read: literal words (no
 * variable, substitution or function), each a git or gh command (judged by the table, a git alias in it expanded) or a
 * command of INERT. Anything else may start a git that does not pass the shim: refused.
 * The text is judged in the state before it runs, so it is one command: with a second one (a list, a pipeline), the
 * first may change the branch, the configuration, the directory or a file the second runs on, and no name of a
 * subcommand tells which do (git log --output=<file> writes). One rule for every form, not a list of read-only ones.
 */
function shellShape(text,depth,config=[]){
 let commands;
 try{commands=simpleCommands(lex(text));}catch{return 'aliasUnread';}
 if(commands.length>1)return 'aliasUnread';
 for(const c of commands){
  if(c.words.some(w=>w.expand)||c.redirs.some(r=>r.target?.expand||r.heredoc!==undefined))return 'aliasUnread';
  if(!c.words.length)continue;
  // Every command by its bare name only: a bare git is the real git (git's exec-path is first), a bare gh the shim; a
  // path (./git, /tmp/echo) may be any program.
  const name=c.words[0].v,rest=c.words.slice(1).map(w=>w.v);
  if(name==='git'){
   // git gives the shell its repository in the environment (GIT_DIR, absolute in a linked worktree, and
   // GIT_IMPLICIT_WORK_TREE), which the judge does not reproduce: a git in the text that picks another directory or
   // repository by its own options would be read in one the real git does not use. Only the options above are read.
   const inner=gitCall(rest);
   if(inner.option!==undefined||!shellGlobals(inner.global))return 'aliasUnread';
   const r=resolveGit([...config.flatMap(c=>['-c',c]),...rest],depth+1);
   const shape=r.refuse??(r.shell!==undefined?shellShape(r.shell,depth+1,r.config):shimShape('git',r.words,gitContext(r.words)));
   if(shape)return shape;
   continue;
  }
  // gh in the shell finds the shim (git puts only its own directory first).
  if(name==='gh'){
   const shape=shimShape('gh',rest);if(shape)return shape;
   continue;
  }
  if(!INERT.has(name))return 'programUnread';
 }
 return null;
}
// A gh alias (gh alias set) is expanded inside gh, as an alias of git is: {words} as gh runs them, with refuse when
// they cannot be read. A shell alias (!) and an extension (gh-<name>) start their gh again from PATH, so the shim sees it.
function resolveGh(words){
 // #2675: as for git (resolveGit): not expanded, refused by shimShape.
 if(unknownLeadingOption('gh',words))return {words};
 const g=ghCall(words);
 if(!g.cmd||GH_COMMANDS.has(g.cmd))return {words};
 const listed=real('gh',[],['alias','list']);
 if(listed===null)throw Error('gh alias list failed');
 let value=null;
 for(const l of listed.split('\n')){
  const m=/^([^\s:]+):\s(.*)$/.exec(l);
  if(m?.[1]===g.cmd){value=m[2];break;}
 }
 if(value===null)return {words};
 // The YAML quoting gh alias list prints for a value with ' or !.
 if(/^'.*'$/.test(value))value=value.slice(1,-1).replace(/''/g,"'");
 if(value.startsWith('!'))return {words};
 const at=words.indexOf(g.cmd),before=words.slice(0,at),after=words.slice(at+1),used=new Set();
 const text=value.replace(/\$(\d+)/g,(m,n)=>{const k=Number(n)-1;if(k<0||k>=after.length)return m;used.add(k);return shellQuote(after[k]);});
 let split;
 try{const c=simpleCommands(lex(text));split=c.length===1&&!c[0].words.some(w=>w.expand)&&!c[0].redirs.length?c[0].words.map(w=>w.v):null;}catch{split=null;}
 if(!split)return {words,refuse:'aliasUnread'};
 return {words:[...before,...split,...after.filter((_,k)=>!used.has(k))]};
}
// What the table needs to read a git call that writes the refs of another repository: the default branches of its
// destination (main, master and refs/remotes/<remote>/HEAD of the remote a push goes to, as git picks it: its words
// (also --repo), else pushRemote's configuration; for a URL, a path, a remote whose HEAD is not known, or one that git
// does not resolve to the same single url to fetch and to push (pushesWhereFetched), the HEAD of every remote), and, for
// a push, the current branch and the configuration git reads (git config --list: the files, the environment and -c).
function gitContext(words){
 const g=gitCall(words),names=new Set(['main','master']);
 const shape=remoteWriteShape(g.sub,g.rest);
 if(!shape||shape.unread)return {defaultBranches:[...names]};
 const out={};
 let remote=null;
 if(g.sub==='push'){
  out.current=realGit(g.global,['symbolic-ref','--quiet','--short','HEAD']);
  const listed=spawnSync('git',[...g.global,'config','-z','--list'],{encoding:'utf8',timeout:3000,stdio:['ignore','pipe','ignore']});
  // Unread configuration is a failed judgement (the launcher refuses the push) only for a push whose destination comes
  // from it alone (no refspec: push.default, remote.<name>.push and the upstream pick it). A push that names its refspecs
  // is read from its words with the -c values (a work branch is not refused for it; one that names a default branch
  // or forces is refused by its words).
  // Only git ending on its own with an error (a broken config) is read that way: a call that did not end (timeout,
  // signal, spawn error) is a failed judgement, since the real git may read the configuration.
  const read=configListRead(listed);
  if(read!=='read'){
   if(read==='failed'||!shape.refspecs.length&&!shape.all&&!shape.mirror)throw Error('git config --list failed');
   out.config=g.config.map(configPair);
  }
  else out.config=listed.stdout.split('\0').filter(Boolean).map(e=>{const n=e.indexOf('\n');return n<0?[e,undefined]:[e.slice(0,n),e.slice(n+1)];});
  remote=pushRemote(out.config,{repository:shape.repository,current:out.current});
 }
 // The urls as git resolves them, with the same global options as the push (a failed call is null: not the same).
 const urls=args=>{const t=realGit(g.global,['remote','get-url',...args,'--',remote]);return t===null?null:t.split('\n').filter(Boolean);};
 const named=remote&&/^[A-Za-z0-9._-]+$/.test(remote)&&pushesWhereFetched(remote,urls(['--all']),urls(['--push','--all']));
 const head=named?realGit(g.global,['symbolic-ref','--quiet','--short',`refs/remotes/${remote}/HEAD`]):null;
 if(head?.startsWith(`${remote}/`))names.add(head.slice(remote.length+1));
 else for(const name of (realGit(g.global,['for-each-ref','--format=%(symref:lstrip=3)','refs/remotes/*/HEAD'])??'').split('\n'))if(name)names.add(name);
 return {defaultBranches:[...names],...out};
}
// The default branches a gh api call or gh repo sync must not write: main, master and the HEAD of every remote of the
// repository the call is started in (gh fills {owner}/{repo} from it; another repository named in the words may have
// one of these names, so they are all kept: stricter, never looser).
function ghContext(words){
 // Not by ghCall's command: gh takes the options of api before it too (gh -X DELETE api …), so ghCall may name a value
 // as the command. A call that is gh api or gh repo sync has the word api or repo itself in its argv.
 if(!words.includes('api')&&!words.includes('repo'))return {};
 const names=new Set(['main','master']);
 for(const name of (realGit([],['for-each-ref','--format=%(symref:lstrip=3)','refs/remotes/*/HEAD'])??'').split('\n'))if(name)names.add(name);
 return {defaultBranches:[...names]};
}

function log(entry){
 try{fs.appendFileSync(path.join(dir,LOG),JSON.stringify({at:new Date().toISOString(),cwd:startDir,program:prog,...entry})+'\n',{mode:0o600});}catch{/* the log never stops a call */}
}

async function main(){
 if(!dir||!path.isAbsolute(dir)||(prog!=='gh'&&prog!=='git'))throw Error('usage: exec-shim-judge.mjs <shim dir> <gh|git> <words…>');
 pin();
 // Configuration carried in the environment is read as -c words before the call's own (git reads it first).
 const carried=prog==='git'?envConfigWords(process.env):[];
 const refuse=row=>{log({action:'refused',row,args});process.stderr.write(`${ROW_REASONS[row]}\n`);return REFUSED;};
 if(carried===null)return refuse('configUnread');
 const resolved=prog==='git'?resolveGit([...carried,...args]):resolveGh(args);
 const words=resolved.words;
 if(resolved.refuse)return refuse(resolved.refuse);
 const context=prog==='git'?gitContext(words):ghContext(words);
 // #2671: a query file (-F query=@<path>) is read here, as gh will read it next, from the directory gh runs in (the
 // reader is loaded only for such a call).
 if(prog==='gh'&&words.some(w=>w.includes('query=@')))context.query=(await import('./gh-query-file.mjs')).queryFileReader(['gh',...words].join(' '),process.cwd());
 // A shell alias: its git and gh commands by the table, then its text as the Bash command it is.
 const shell=resolved.shell;
 if(shell!==undefined){
  // Everything the text runs is read where git runs it (its git, the guards' cwd below).
  process.chdir(aliasShellDir(resolved.config));
  const shape=shellShape(shell,0,resolved.config);
  if(shape)return refuse(shape);
 }
 // Rows 2–5 need no guard: refuse before loading them.
 let decision=null;
 if(!shimShape(prog,words,context)){
  const {toolDecision,startedCommandDecision}=await import('./edit-context.mjs');
  const decide=input=>toolDecision(input,{env:process.env});
  decision=shell!==undefined?decide({tool_name:'Bash',cwd:process.cwd(),tool_input:{command:shell}}):startedCommandDecision([prog,...words],process.cwd(),decide);
 }
 const verdict=shimVerdict({prog,args:words,decision,...context});
 if(verdict.action==='refuse'){
  log({action:'refused',row:verdict.row,args});
  process.stderr.write(`${verdict.reason}\n`);
  return REFUSED;
 }
 if(verdict.action==='log')log({action:'asked-pass',args,reason:verdict.reason});
 return 0;
}

let code;
try{code=await main();}catch(error){try{process.stderr.write(`ASCのshim：判定に失敗した：${error?.message??error}\n`);}catch{/* nothing */}code=FAILED;}
process.exit(code);
