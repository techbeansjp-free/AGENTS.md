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
import {REFUSED,MARKER,LOG,PINNED,GIT_BUILTIN,ROW_REASONS,gitCall,pushShape,shimShape,shimVerdict} from './exec-shim.mjs';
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

const realGit=(globals,gitArgs)=>{
 const r=spawnSync('git',[...globals,...gitArgs],{encoding:'utf8',timeout:3000,stdio:['ignore','pipe','ignore']});
 return r.status===0?r.stdout.trim():null;
};
// A git alias runs inside git (no second exec the shim could see): it is expanded here, as git would. An alias that
// starts with ! runs a shell, and git puts its own exec-path first on that shell's PATH, so a git inside it finds the
// real git, not the shim: its shell text (with the call's words appended, as git does) is returned to be judged here.
function expandAlias(words,depth=0){
 const g=gitCall(words);
 if(!g.sub||GIT_BUILTIN.has(g.sub)||depth>=5)return {words};
 const given=[...g.config].reverse().find(c=>c.toLowerCase().startsWith(`alias.${g.sub.toLowerCase()}=`));
 const value=given!==undefined?given.slice(given.indexOf('=')+1):realGit(g.global,['config','--get',`alias.${g.sub}`]);
 if(!value)return {words};
 if(value.startsWith('!'))return {words,shell:[value.slice(1),...g.rest.map(shellQuote)].join(' ')};
 // The words of the alias, quoted as git splits them (ASC's shell lexer; a value it cannot read as one plain command
 // is judged as its first word, unexpanded).
 let split;
 try{const c=simpleCommands(lex(value));split=c.length===1&&!c[0].words.some(w=>w.expand)?c[0].words.map(w=>w.v):null;}catch{split=null;}
 if(!split)return {words,shell:[value,...g.rest.map(shellQuote)].join(' ')};
 return expandAlias([...g.global,...split,...g.rest],depth+1);
}
const shellQuote=w=>/^[A-Za-z0-9_/.,:=@%+-]+$/.test(w)?w:`'${w.replace(/'/g,`'\\''`)}'`;
// The row 2–5 shape of the git and gh commands in an alias's shell text. A git command whose words are not all literal
// (a variable, a substitution) in a text that names push cannot be read: it is refused as a force push may be.
function shellShape(text){
 // A text that names push and holds code the words cannot show (a function, a variable, a substitution, a nested
 // shell) is not read further: refused.
 if(/push/.test(text)&&/[$`(){}]|\b(?:eval|sh|bash|zsh|dash|xargs|env)\b/.test(text))return 'aliasUnread';
 let commands;
 try{commands=simpleCommands(lex(text));}catch{return /push/.test(text)?'aliasUnread':null;}
 for(const c of commands){
  const name=c.words[0]?.v.split('/').at(-1);
  if(name!=='git'&&name!=='gh')continue;
  if(c.words.some(w=>w.expand)){if(/push/.test(text))return 'aliasUnread';continue;}
  const shape=shimShape(name,c.words.slice(1).map(w=>w.v));
  if(shape)return shape;
 }
 return null;
}
// The default branch of the remote a push names (refs/remotes/<remote>/HEAD), with main and master.
function defaultBranches(words){
 const g=gitCall(words),names=new Set(['main','master']);
 if(g.sub!=='push')return [...names];
 const remote=pushShape(g.rest).repository??'origin';
 if(/^[A-Za-z0-9._-]+$/.test(remote)){
  const head=realGit(g.global,['symbolic-ref','--quiet','--short',`refs/remotes/${remote}/HEAD`]);
  if(head?.startsWith(`${remote}/`))names.add(head.slice(remote.length+1));
 }
 return [...names];
}

function log(entry){
 try{fs.appendFileSync(path.join(dir,LOG),JSON.stringify({at:new Date().toISOString(),cwd:process.cwd(),program:prog,...entry})+'\n',{mode:0o600});}catch{/* the log never stops a call */}
}

async function main(){
 if(!dir||!path.isAbsolute(dir)||(prog!=='gh'&&prog!=='git'))throw Error('usage: exec-shim-judge.mjs <shim dir> <gh|git> <words…>');
 pin();
 const expanded=prog==='git'?expandAlias(args):{words:args};
 const words=expanded.words;
 const branches=prog==='git'?defaultBranches(words):undefined;
 // A shell alias: its text is judged as the Bash command it is, and its git and gh commands by the table.
 if(expanded.shell!==undefined){
  const shape=shellShape(expanded.shell);
  if(shape){log({action:'refused',row:shape,args});process.stderr.write(`${ROW_REASONS[shape]}\n`);return REFUSED;}
 }
 // Rows 2–5 need no guard: refuse before loading them.
 let decision=null;
 if(!shimShape(prog,words,{defaultBranches:branches})){
  const {toolDecision,startedCommandDecision}=await import('./edit-context.mjs');
  const decide=input=>toolDecision(input,{env:process.env});
  decision=expanded.shell!==undefined?decide({tool_name:'Bash',cwd:process.cwd(),tool_input:{command:expanded.shell}}):startedCommandDecision([prog,...words],process.cwd(),decide);
 }
 const verdict=shimVerdict({prog,args:words,decision,defaultBranches:branches});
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
