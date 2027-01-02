/** #2075: the decision of the PreToolUse hook on a recursive deletion in a Bash command (rm -r, find -delete, and the
 * deletion tools rimraf, del, del-cli and shx rm, read as rm -r: TOOLS). #2681 (the owner's decision, PR #2869 comment
 * 8298161721): it refuses (deny, delete.root) only a root written in the command as the target of such a deletion: /,
 * home, another user's home itself, /tmp, /var/tmp, the OS user temp directory, their contents, the repository root and
 * .git (a target written with a variable that the same command assigns, $HOME, ~, a static cd before it, a brace of plain
 * words or a glob is read as the shell gives it). A deletion whose targets are not written in its own words, or that is
 * not read as a command of this shell, is not judged and passes, left to the Host's own checks (its permissions, auto mode,
 * the sandbox): the command that find -exec, xargs, parallel or fd runs, a find run by another find, shell code (sh -c,
 * eval, $(…), a here-document, trap), the command a launcher starts (mise exec, pkexec, ssh …) and the scripts of
 * package.json. A wrapper before the command (sudo, env, timeout, nice …: the external-change guard's getopt tables) is
 * read through, as the command it runs is written in the same words. It never asks. It reads the command text lexically
 * (src/bash-writes.mjs), locates `.git` and resolves existing symlinks: no process, no network. A command without one of
 * the names in HINT gives null before lexing. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {lex,mayHold} from './bash-writes.mjs';
import {guided,howOf} from './write-guidance.mjs';
import {commandReadings} from './external-change-guard.mjs';

const P=path.posix;
// A Bash command without one of these words cannot delete recursively (checked before lexing). #2295: the lexed words
// decide; a quote or a backslash may join one (r'm', r\m, "rm", $'rm', a line continuation), so such a text is lexed
// (mayHold, the same test as src/external-change-guard.mjs).
// The deletion tools (TOOLS below: rimraf, del, del-cli, shx rm) are named here too.
const HINT=/\b(?:rm|find|rimraf|del|del-cli|shx)\b/;
// A shell keyword is not looked up by path (/x/if is a command named if).
const KEYWORDS=new Set(['!','{','}','do','then','else','elif','if','while','until']);
// #2295 (carried from PR #2304, 4): zsh's precommand modifiers noglob, nocorrect and - run the next word as the command
// (bash has no such command); a cd after one is read as not known (commandWords: it runs cd in zsh, not in bash).
const WRAPPERS=new Set(['sudo','doas','command','builtin','exec','nohup','nice','time','env','timeout','noglob','nocorrect','-','!','{','}','do','then','else','elif','if','while','until']);
// The options of the wrappers are read with the external-change guard's getopt tables (commandReadings, WRAPPER_OPTIONS
// of src/external-change-guard.mjs: long options, a value in the next word or after =, the options that move the place
// such as env -C and sudo -D), as the merge guard reads them, not with a table of this guard (wrapperReading).
// The shared reading stops at xargs and the package runners (a command they run is not read here).
const OWN_READING=new Set(['xargs','npx','bunx','pnpx']);
// System directories whose removal (or of their contents) is never a cleanup.
const SYSTEM=['/','/tmp','/private/tmp','/var/tmp','/private/var/tmp','/var','/private/var','/private','/var/folders','/private/var/folders',
 '/Users','/home','/root','/Volumes','/System','/Library','/Applications','/usr','/etc','/opt','/bin','/sbin','/lib','/lib64','/dev','/proc','/sys','/boot','/mnt','/srv','/nix'];
// macOS per-user directories: /var/folders/xx, /var/folders/xx/yyyy and its T (temp), C (cache), 0 and X.
const MAC_USER=/^(?:\/private)?\/var\/folders(?:\/[^/]+){1,2}(?:\/[TC0X])?$/;
const TEMP_AREAS=['/tmp','/private/tmp','/var/tmp','/private/var/tmp'];
const MAC_USER_TEMP=/^(?:\/private)?\/var\/folders\/[^/]+\/[^/]+\/T$/;
// #2186: the inherited $TMPDIR and $HOME are used only in a plain command: every simple command starts with one of
// these names or holds assignments only (no assignment before a command, wrapper such as sudo or env, keyword, function, eval, source, unset, printf -v, inner shell
// or xargs), and there is no command or process substitution and no here-document. Anything else may change or not
// share the values (sudo resets them; sh -c, BASH_ENV, a sourced file or a quoted name can set them), so the variables
// stay unknown: a deletion of them is not judged (#2681).
const PLAIN=new Set(['rm','rimraf','del','del-cli','shx','rmdir','mkdir','ls','echo','cd','pushd','popd','pwd','true','false',':','test','[','find','touch','cp','mv','cat','du','git','npm','pnpm','yarn','node','mktemp']);
function plainCommand(command){
 // A function definition (name() …) can replace a listed command.
 if(/[\w:.[-]\s*\(\s*\)/.test(command))return false;
 // IFS splits an unquoted value elsewhere; {NAME}>, (( )), $(( )), $[ ] and ${...=...} can assign a variable.
 if(/\bIFS=|\{[A-Za-z_]\w*\}\s*[<>]|\(\(|\$\[|\$\{[^}]*=/.test(command))return false;
 for(const cmd of commands(lex(command))){
  if(cmd.scope)continue;
  if(cmd.redirs.some(r=>r.heredoc!==undefined||r.op==='<<<'))return false;
  if([...cmd.words,...cmd.redirs.map(r=>r.target).filter(Boolean)].some(w=>w.subs?.length||/[`]|\$\(/.test(w.v)))return false;
  // A command of assignments only (X=value; read by the lexer as the shell does) is followed through vars.
  // An assignment before a command (X=/rm unset TMPDIR) is not plain: its word is never read as the command name.
  const assigns=cmd.words.filter(w=>/^[A-Za-z_]\w*=/.test(w.v)).length;
  if(assigns===cmd.words.length)continue;
  if(assigns||!PLAIN.has(name(cmd.words[0])))return false;
 }
 return true;
}
const strip=p=>p.length>1?p.replace(/\/+$/,''):p;
const under=(p,dir)=>dir==='/'?p!=='/':p.startsWith(dir+'/');
const name=w=>w.v.split('/').at(-1);

// The repository roots of cwd: the directory holding .git and, for a linked worktree, also its main repository.
export function repositoryRoots(cwd){
 const roots=[];
 for(let dir=cwd;;dir=P.dirname(dir)){
  let st=null;try{st=fs.lstatSync(P.join(dir,'.git'));}catch{/* not here */}
  if(st){
   roots.push(dir);
   // A relative gitdir (worktree.useRelativePaths) is relative to the .git file's directory (CodeRabbit 2nd on #2313,
   // the same cause as the Stop hook's reading of the admin gitdir).
   if(st.isFile()){const m=/^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(P.join(dir,'.git'),'utf8'));const main=m&&/^(\/.+)\/\.git\/worktrees\/[^/]+$/.exec(P.resolve(dir,m[1]));if(main)roots.push(main[1]);}
   return roots;
  }
  // #2186: stop where the parent no longer changes. A cwd that is not a POSIX absolute path (Windows C:\...) reaches
  // '.', whose parent is itself; ending only at '/' looped there until the hook's timeout.
  if(dir==='/'||P.dirname(dir)===dir)return roots;
 }
}
// The context of a decision. options: home, projectDir (CLAUDE_PROJECT_DIR), tempDirs (the OS temp directory), roots.
function contextOf(input,options){
 const cwd=strip(P.normalize(typeof input?.cwd==='string'&&P.isAbsolute(input.cwd)?input.cwd:process.cwd()));
 const home=strip(P.normalize(options.home??os.homedir()));
 const projectDir=options.projectDir!==undefined?options.projectDir:process.env.CLAUDE_PROJECT_DIR;
 const env=options.env??process.env;
 const temps=(options.tempDirs??[os.tmpdir(),env?.TMPDIR]).filter(t=>typeof t==='string'&&P.isAbsolute(t)).map(t=>strip(P.normalize(t)));
 let roots=null;
 // #2186: $TMPDIR and $HOME not assigned in the command take the hook's own value (the Bash tool inherits the same
 // environment from the Host), only when it is an absolute path other than the root without white space. The value is
 // used as the shell has it (a trailing slash kept for ${TMPDIR}x); the checks use its normalised directory.
 const inherited=new Map();
 for(const n of ['TMPDIR','HOME']){const v=env?.[n];if(typeof v==='string'&&P.isAbsolute(v)&&!/\s/.test(v)&&strip(P.normalize(v))!=='/')inherited.set(n,{value:v,dir:strip(P.normalize(v))});}
 // The Bash tool may hold another $TMPDIR than the hook (a shell rc file): only a value that is itself a usual temp
 // directory (/tmp, /var/tmp, a macOS user T, or below them) is used.
 const t=inherited.get('TMPDIR');
 if(t&&!(TEMP_AREAS.some(a=>t.dir===a||under(t.dir,a))||MAC_USER_TEMP.test(t.dir)))inherited.delete('TMPDIR');
 const ctx={cwd,home,temps,inherited,
  // Lazily: only a recursive deletion with a target needs the repository (a few stats upwards).
  get roots(){
   if(roots===null){
    roots=[...(options.roots??repositoryRoots(cwd))];
    if(typeof projectDir==='string'&&P.isAbsolute(projectDir)){const d=strip(P.normalize(projectDir));if(!options.roots)for(const r of repositoryRoots(d))if(!roots.includes(r))roots.push(r);if(!roots.includes(d))roots.push(d);}
    roots=roots.filter(r=>!protectedRoot(r,ctx));
   }
   return roots;
  }};
 return ctx;
}
const protectedRoot=(p,ctx)=>SYSTEM.includes(p)||p===ctx.home||ctx.temps.includes(p)||MAC_USER.test(p);
// A component made only of glob characters, bracket expressions and dots (*, .*, *.*, ?, .[!.]*) names all the entries
// of its directory.
const ALL_CHARS=/^[*?.]*[*?][*?.]*$/;
const ALL={test:c=>ALL_CHARS.test(c.replace(/\[[^\]]*\]/g,'?'))};

/** {level: 'deny', kind, why} or null for one target path (absolute, normalised; a whole-directory glob is cut off). */
export function judgePath(abs,ctx,{selective=false,patterns,quotedAssignment=false}={}){
 const parts=abs.split('/'),glob=patterns?.(parts)??parts;
 // At a repository root, */dist or **/__pycache__ selects individual targets. Keep the
 // whole-directory checks for .git, system and home paths and patterns such as ./**/*.
 const cut=glob.findIndex((c,i)=>i>0&&ALL.test(c));
 const prefix=cut>0?(parts.slice(0,cut).join('/')||'/'):abs;
 // Shell startup files can make even * select .git. Only allow the exception after checking the filesystem.
 const namedChild=cut>0&&!parts[cut].startsWith('.')&&ctx.roots.includes(prefix)&&!parts.includes('.git',cut+1)
  &&glob.slice(cut+1).some(c=>!ALL.test(c))&&!possibleDotTarget(prefix,parts.slice(cut),glob.slice(cut));
 const contents=cut>0&&!namedChild;
 const base=contents?prefix:abs;
 const what=contents?`${base} の中身全部`:base;
 if(protectedRoot(base,ctx)&&!(selective&&!contents))return {level:'deny',kind:'root',why:`${what}はsystem・home・一時dirの根である`};
 if(!contents&&!selective&&[...SYSTEM,ctx.home,...ctx.temps].some(r=>r!=='/'&&under(r,base)))return {level:'deny',kind:'root',why:`${base}はsystem・home・一時dirの根を含む`};
 for(const root of ctx.roots){
  if((base===root||under(root,base))&&!(selective&&!contents))return {level:'deny',kind:'root',why:`${what}はrepositoryの根${base===root?'':'を含むdir'}である`};
  if(base===`${root}/.git`)return {level:'deny',kind:'root',why:`${what}はrepositoryの.gitである`};
  if(quotedAssignment||!under(base,root))continue;
  // A partial glob can select .git even when the rest of the path is absent.
  // A leading ** can consume zero directories. Other whole globs were checked above.
  let i=root.split('/').length;
  while(glob[i]==='**')i++;
  const part=glob[i];
  if(GLOB.test(part)&&!ALL.test(part)&&matchesProtectedEntry(part)){
   if(i===parts.length-1||contents&&i===cut-1)return {level:'deny',kind:'root',why:`${what}はrepositoryの.gitか親に一致し得る`};
  }
 }
 return null;
}

// The values a word can take: {values: [string]} or {unknown: reason}. vars: name -> {values} | {fresh: true} | {unknown}.
// The words a brace expansion of plain text gives ({a,b}, nested in sequence, not {1..3}); null when it is not such a
// word (a variable, a substitution, a quote, a glob, a range or more than 64 values).
function braceWords(text){
 if(/[$`'"\\[]/.test(text))return null;
 let out=[text];
 for(let n=0;n<8;n++){
  const next=[];let changed=false;
  for(const t of out){
   const m=/\{([^{}]*)\}/.exec(t);
   if(!m){next.push(t);continue;}
   if(!m[1].includes(','))return null;
   changed=true;
   for(const alt of m[1].split(','))next.push(t.slice(0,m.index)+alt+t.slice(m.index+m[0].length));
  }
  if(next.length>64)return null;
  out=next;
  if(!changed)return out;
 }
 return null;
}
function expand(w,vars,ctx){
 const text=w.v;
 // Brace expansion ({a,b}, {1..3}; not ${…}) gives other paths than the text: read as not static. A quoted brace is
 // refused too (the lexer drops quotes), which is rare in a deletion target.
 // #2681 review M3: a brace of plain words with commas and no variable is expanded as the shell does (at most 64 values),
 // so a root written in it (/tmp{,}, {/tmp,/var/tmp}/*) is judged; another brace (a range, a nested one, with a variable)
 // stays not read.
 if(/(?:^|[^$])\{[^{}]*(?:,|\.\.)[^{}]*\}/.test(text)){
  const values=braceWords(text);
  if(!values)return {unknown:`brace展開 ${text} を使う`};
  // each value is judged: another user's home itself in one (~root{,}, {~root,/tmp/x}) is refused as that home
  // (CodeRabbit); a value below another home ({~root/x,/}) is not read, and the other values still are (review 019 N1)
  const home=values.find(v=>/^~[A-Za-z_][\w.-]*\/?$/.test(v));
  if(home)return {otherHome:home,unknown:`他の利用者のhome ${home} を使う`};
  const rest=values.filter(v=>!/^~[^/]/.test(v));
  return rest.length?{values:rest.map(v=>tilde(v,ctx)),brace:true}:{unknown:`他の利用者のhomeの下 ${text} を使う`};
 }
 // another user's home itself (~root, ~u/) is a home wherever it is; a path below it stays not read
 if(/^~[^/]/.test(text))return /^~[A-Za-z_][\w.-]*\/?$/.test(text)?{otherHome:text,unknown:`他の利用者のhome ${text} を使う`}:{unknown:`他の利用者のhome ${text.split('/')[0]} を使う`};
 if(!w.expand)return {values:[tilde(text,ctx)]};
 let values=[''];let unknown=null,fromHome=null;
 // More than 64 combinations are not judged one by one: the value is read as not static.
 const add=list=>{values=values.flatMap(v=>list.map(x=>v+x));if(values.length>64)unknown=`値の組合せが多すぎる ${text} を使う`;};
 for(let i=0;i<text.length&&!unknown;){
  const c=text[i];
  if(c==='$'&&text[i+1]==='('||c==='`'){
   const end=c==='`'?text.indexOf('`',i+1):matchParen(text,i+1);
   const inner=text.slice(i+(c==='`'?1:2),end<0?text.length:end);
   if(/^\s*mktemp(?:\s+[^\s;&|<>$`()]+)*\s*$/.test(inner)){add([`${TEMP_AREAS[0]}/mktemp.XXXXXX`]);i=end<0?text.length:end+1;continue;}
   unknown=`command置換 ${text.slice(i,end<0?text.length:end+1)} を使う`;break;
  }
  if(c==='$'){
   const m=/^\$(?:\{([A-Za-z_]\w*|\d+|[@*#?$!-])([^}]*)\}|([A-Za-z_]\w*|\d|[@*#?$!-]))/.exec(text.slice(i));
   if(!m){add(['$']);i++;continue;}
   const n=m[1]??m[3];
   if(n==='$'){add(['1']);i+=m[0].length;continue;}
   let v=vars.get(n);
   // An inherited $TMPDIR or $HOME (#2186). A target from $HOME is refused where it is home itself, an entry right under
   // it or a path outside it (checkDelete).
   if(!v&&ctx.inherited?.has(n)){const e=ctx.inherited.get(n);v={values:[e.value]};if(n==='HOME')fromHome=e.dir;}
   // A variable assigned from the inherited $HOME keeps that origin (H="$HOME"; then $H/x).
   else if(v?.home)fromHome=v.home;
   if(!v||v.unknown){unknown=v?.unknown??`このcommandの中で値を入れていない変数 $${n} を使う（引き継いだTMPDIR・HOME等はsystemや利用者のdirを指すことがある）`;break;}
   // A modifier (${X%/*}, ${X:0:4}, ${X/a/b}, ${#X}) changes the value; only a default of a set variable keeps it.
   if(m[2]&&!/^:?[-=]/.test(m[2])){unknown=`値を変える展開 ${m[0]} を使う`;break;}
   // A value with white space splits into several words (unquoted) and is not one static path.
   if(v.values.some(x=>/\s/.test(x))){unknown=`空白を含む値の変数 $${n} を使う`;break;}
   add(v.values);i+=m[0].length;continue;
  }
  let j=i;while(j<text.length&&text[j]!=='$'&&text[j]!=='`')j++;
  add([text.slice(i,j)]);i=j;
 }
 return unknown?{unknown}:{values:values.map(v=>tilde(v,ctx)),...(fromHome?{home:fromHome}:{})};
}
function matchParen(s,i){let d=0;for(;i<s.length;i++){if(s[i]==='(')d++;else if(s[i]===')'&&--d===0)return i;}return -1;}
const tilde=(p,ctx)=>p==='~'?ctx.home:p.startsWith('~/')?ctx.home+p.slice(1):p;
// Keep .. until after resolving symlinks: link/../x can name a different x from the lexical one.
const absolute=(p,base)=>P.isAbsolute(p)?p:`${base}/${p}`;
const GLOB=/[*?[]/;
// The shell can ignore case.
function matchesProtectedEntry(part){
 return globMatches('-iname',part,['.git','..']);
}
// A literal component has an empty pattern. Keep its unescaped spelling for filesystem lookups.
// Match from the end because realpath can replace a literal prefix with any number of directories.
function pathPatterns(w){
 // Even a quoted variable may hold the result of a glob in a for/select list.
 if(!w.globs||w.expand||!GLOB.test(w.v))return;
 if(!w.globs.length)return parts=>parts.map(()=>'');
 const active=new Set(w.globs);
 const names=[],patterns=[];
 let offset=0;
 for(const name of w.v.split('/')){
  let wildcard=false,bracket=false;
  // The value is already unquoted, so a backslash in it is a literal one.
  const pattern=name.replace(/[*?[\]\\]/g,(c,i)=>{
   if(c==='\\')return '\\\\';
   if(c===']'&&!bracket)return c;
   if(active.has(offset+i)){
    wildcard=true;
    if(c==='[')bracket=true;
    return c;
   }
   return '\\'+c;
  });
  offset+=name.length+1;
  if(!name||name==='.')continue;
  names.push(name);patterns.push(wildcard?pattern:'');
 }
 return parts=>{
  const result=parts.slice();
  for(let i=parts.length-1,j=names.length-1;i>=0&&j>=0;i--){
   if(!parts[i]||parts[i]==='.')continue;
   if(names[j]===parts[i])result[i]=patterns[j];
   j--;
  }
  return result;
 };
}
const GLOB_BUDGET=16384;
// Consider every dot entry at the root, then match the remaining components, including hidden names.
// Follow directory symlinks here so a match through a hidden alias counts. An incomplete
// scan cannot rule out a match. A leading ** can keep consuming directories below the dot entry.
function possibleDotTarget(dir,parts,glob){
 const pending=[[dir,0]];
 const isDirectory=(file,st)=>st.isDirectory()||st.isSymbolicLink()&&fs.statSync(file,{throwIfNoEntry:false})?.isDirectory();
 let budget=GLOB_BUDGET;
 try{
  while(pending.length){
   const [base,i]=pending.pop(),pattern=glob[i],part=parts[i],last=i===parts.length-1;
   if(--budget<0)return true;
   if(!GLOB.test(pattern)){
    const next=P.join(base,part),st=fs.lstatSync(next,{throwIfNoEntry:false});
    if(!st)continue;
    if(last)return true;
    if(isDirectory(next,st))pending.push([next,i+1]);
    continue;
   }
   const root=base===dir;
   if(!root&&pattern==='**'&&!last)pending.push([base,i+1]);
   const entries=fs.opendirSync(base);
   try{
    for(let e;(e=entries.readSync());){
     if(--budget<0)return true;
     if(root){
      if(!e.name.startsWith('.'))continue;
     }else if(pattern!=='*'&&pattern!=='**'&&!globMatches('-name',pattern,[e.name]))continue;
     if(last)return true;
     const next=P.join(base,e.name);
     if(isDirectory(next,e))pending.push([next,pattern==='**'?i:i+1]);
    }
   }finally{entries.closeSync();}
  }
  return false;
 }catch{return true;}
}
function resolvedTarget(raw,follow,patterns){
 const parts=raw.split('/'),glob=patterns?.(parts)??parts,leaf=follow?'':parts.pop();
 let dir='/';
 for(const [i,part] of parts.entries()){
  if(!part||part==='.')continue;
  if(part==='..'){dir=P.dirname(dir);continue;}
  if(GLOB.test(glob[i]))return {real:P.join(dir,...parts.slice(i).filter(Boolean),leaf)};
  const next=P.join(dir,part);
  try{
   const st=fs.lstatSync(next,{throwIfNoEntry:false});
   dir=st?.isSymbolicLink()?fs.realpathSync.native(next):next;
  }catch(e){
   // A dangling or cyclic link is unresolvable. An I/O or permission failure is a hook failure.
   if(['ENOENT','ELOOP','ENOTDIR'].includes(e.code))return null;
   return {real:null};
  }
 }
 return {real:P.join(dir,leaf)};
}

// Assignments of a simple command (NAME=value words, export/local/declare/readonly/typeset, for NAME in ...).
function assign(cw,words,vars,ctx){
 const set=word=>{
  const k=word.v.indexOf('=');const n=word.v.slice(0,k);
  const r=expand({v:word.v.slice(k+1),expand:word.expand},vars,ctx);
  vars.set(n,r.unknown?{unknown:`値が静的に決まらない変数 $${n} を使う`}:{values:r.values,fixed:!word.expand,...(r.home?{home:r.home}:{})});
 };
 // NAME=value before a command is only that command's environment (expanded after its words): it persists alone.
 if(!cw.length){for(const w of words)if(/^[A-Za-z_]\w*=/.test(w.v))set(w);return;}
 if(['export','local','declare','readonly','typeset'].includes(cw[0].v)){for(const w of cw.slice(1))if(/^[A-Za-z_]\w*=/.test(w.v))set(w);}
 if((cw[0].v==='for'||cw[0].v==='select')&&cw[1]&&cw[2]?.v==='in'){
  const values=[];let unknown=null,home=null;
  for(const w of cw.slice(3)){const r=expand(w,vars,ctx);if(r.unknown){unknown=r.unknown;break;}values.push(...r.values);home??=r.home??null;}
  vars.set(cw[1].v,unknown?{unknown:`繰返しの値が静的に決まらない変数 $${cw[1].v} を使う`}:{values,...(home?{home}:{})});
 }
 else if(cw[0].v==='read'||cw[0].v==='mapfile'||cw[0].v==='readarray'){for(const w of cw.slice(1))if(/^[A-Za-z_]\w*$/.test(w.v))vars.set(w.v,{unknown:`入力から読んだ変数 $${w.v} を使う`});}
}
// The command words after assignments, wrappers and keywords (sudo, env, timeout N, if, do, ...).
// seen.program: a skipped word may run the command as a program, not in this shell (#2295 H1). Only a keyword written as
// is and builtin surely run a cd here. env, sudo, doas, nohup, nice, timeout, exec, a wrapper named by its path and a
// quoted keyword (a command named if) run a program; command and time run the builtin in some shells only (bash's
// `command cd` moves, zsh's does not; time is a keyword in bash and zsh, /usr/bin/time in sh), and so do noglob,
// nocorrect and - (zsh's cd; bash finds no such command).
// Any other program (a launcher such as mise exec or pkexec among them) is the command: what it starts is not read.
function commandWords(words,top,seen={}){
 let k=0;
 for(;;){
  while(k<words.length&&/^[A-Za-z_]\w*=/.test(words[k].v))k++;
  const w=words[k];if(!w)return [];
  // Without (), the first command in "function name { ...; }" shares the header's words (read so in the Bash command).
  if(top&&w.v==='function'&&words[k+2]?.v==='{'){k+=2;continue;}
  // #2295: a wrapper named by its path (/usr/bin/sudo, /usr/bin/env) is that wrapper, as in src/external-change-guard.mjs.
  const v=w.v.includes('/')&&!KEYWORDS.has(name(w))?name(w):w.v;
  // #2762: busybox and toybox run their applet (busybox rm -rf ~), chronic runs its command, and gtimeout is GNU timeout
  if(APPLET_RUNNERS.has(v)&&words[k+1]){
   let j=k+1;
   if(v==='chronic')while(words[j]&&CHRONIC_OPTION.test(words[j].v))j++;
   if(words[j]&&!words[j].v.startsWith('-')){seen.program=true;k=j;continue;}
  }
  if(v==='gtimeout'){words=[...words];words[k]={...w,v:'timeout'};continue;}
  if(!WRAPPERS.has(v))return words.slice(k);
  if(!(w.v==='builtin'||KEYWORDS.has(w.v)&&w.adjacent-w.start===w.v.length))seen.program=true;
  if(KEYWORDS.has(w.v)){k++;continue;}
  const r=wrapperReading(words.slice(k));
  // too many readings: the words are not read (the command is the wrapper's: it is not judged)
  if(!r.k)return words.slice(k);
  // more than one place where the command may start (an option not known may take the next word or not): the first
  // reading is the command, and each other one is judged too, for a refusal only (seen.alts: checkDelete)
  for(const a of r.alts)(seen.alts??=[]).push(words.slice(k+a));
  if(r.dirs.length)(seen.dirs??=[]).push(...r.dirs);
  if(r.guess)seen.guessAt={by:v};
  k+=r.k;
 }
}
// The reading of the wrappers at words[0] (sudo, env, timeout … and those after them): {k} the index of the command
// that the first reading starts (words.length where it starts none; the first reading is the earliest start: an
// option not known taking no value), {alts} where the other readings start, {dirs} where it runs, {guess} the place is not read (a
// value that is not static, sudo -i and --login: the target user's home, sudo -R and --chroot: another root, readings
// that disagree); {k: 0} where the readings are too many.
// A place written with an expansion, a glob, braces or ~ (env -C "$D"), or empty, is not known.
const UNKNOWN_PLACE=/[$`*?[\]{}~]|^$/;
function wrapperReading(words){
 const cw=words.map(w=>w.v),rds=commandReadings(cw,false,{stop:OWN_READING});
 if(rds.cut||!rds.length)return {k:0};
 // the first reading: the earliest start (an option not known taking no value, as this guard read it before)
 const starts=[...new Set(rds.map(x=>cw.length-x.cw.length))].sort((x,y)=>x-y),k=starts[0],lead=cw.slice(0,k);
 const first=rds.filter(x=>cw.length-x.cw.length===k),ways=new Set(first.map(x=>JSON.stringify(x.dirs)));
 const chroot=lead.some(x=>name({v:x})==='sudo')&&lead.some((x,i)=>i>0&&/^(?:--chr|-[A-Za-z]*R)/.test(x));
 const dirs=ways.size!==1||chroot?[]:first[0].dirs;
 const guess=ways.size!==1||chroot||dirs.some(d=>d==='~'||d==='$'||UNKNOWN_PLACE.test(d));
 return {k,alts:starts.slice(1),dirs:guess?[]:dirs,guess};
}
// The index of the last word that the find primary at j takes as its operands (its -exec command to the terminator, the
// value of a test), or j for a primary without them; -1 for an action without a terminator (find fails before it runs
// any: it deletes nothing). The terminator after each index is found once for the words (a pass from the end, kept for
// that array), so the reading is linear in the words (review 015 M3).
const TERMINATORS=new WeakMap();
function nextTerminator(args,k){
 let t=TERMINATORS.get(args);
 if(!t){
  t=new Int32Array(args.length+1).fill(-1);
  for(let x=args.length-1;x>=0;x--)t[x]=args[x].v===';'||args[x].v==='+'&&x>0&&args[x-1].v==='{}'?x:t[x+1];
  TERMINATORS.set(args,t);
 }
 return k<args.length?t[k]:-1;
}
const EXEC_ACTIONS=new Set(['-exec','-execdir','-ok','-okdir']);
function skipOperands(args,j){
 if(EXEC_ACTIONS.has(args[j].v))return nextTerminator(args,j+1);
 if(args[j].v==='-fprintf')return j+2;
 if(/^-(?:i?(?:name|path|wholename|regex|lname)|[ac]?newer|newer[A-Za-z]{2}|printf|fprint0?|fls|samefile)$/.test(args[j].v))return j+1;
 return j;
}
// The words of find's expression that are primaries, operators or starting points (not an operand of a primary, not a
// word of an action's command); null where an action has no terminator.
function findActs(args){const out=[];for(let j=0;j<args.length;j++){const n=skipOperands(args,j);if(n<0)return null;if(n===j)out.push(args[j]);j=n;}return out;}
// The deletion tools other than rm that remove their operands recursively as rm -r does (the package's own help):
// rimraf (rimraf [options] path…; up to v3 it reads each operand as a glob, from v4 with -g/--glob), del-cli (del and
// del-cli [options] pattern…; globs, a pattern that starts with ! excludes; --dry-run/-d deletes nothing) and shx rm (the
// rm of ShellJS: shx [options] rm [-rf] path…, with globs). A version after the name (npx rimraf@5) is the same tool.
// trash and trash-put move to the trash, which can be undone: not a deletion here. Every word of theirs that is not an
// option is read as a target (an option that takes the next word, or one not known, then only adds a target to judge).
const TOOLS=new Set(['rimraf','del','del-cli']);
const toolName=w=>name(w).replace(/^(@[^/@]+\/)?([^@]+)@[^/]*$/,'$1$2');
const isTool=w=>TOOLS.has(toolName(w));
// A target of a tool that reads it as a glob: its glob characters are active even when quoted (rimraf '/*' globs).
const globbed=w=>w.expand?w:{...w,globs:[...w.v].flatMap((c,i)=>/[*?[]/.test(c)?[i]:[])};
// busybox and toybox run their applet, chronic its command (commandWords).
const APPLET_RUNNERS=new Set(['busybox','toybox','chronic']),CHRONIC_OPTION=/^-[ev]+$/;
// {targets: [word], selective, names, follow} of a recursive deletion whose targets are its own words, {root: why}, or null.
// find deletes only by its own -delete (a -delete that is the value of a test is a pattern: find /tmp -name -delete
// -print, #2186 CodeRabbit); what its -exec actions run is not read (#2681).
function deletion(cw){
 const n=name(cw[0]),args=cw.slice(1);
 if(isTool(cw[0])){
  const targets=[];let end=false;
  for(const a of args){
   if(!end&&a.v==='--'){end=true;continue;}
   if(!end&&a.v.startsWith('-')&&a.v.length>1){if(toolName(cw[0])!=='rimraf'&&/^(?:-[A-Za-z]*d[A-Za-z]*|--dry-run)$/.test(a.v))return null;continue;}
   if(toolName(cw[0])!=='rimraf'&&a.v.startsWith('!'))continue;
   targets.push(globbed(a));
  }
  return targets.length?{targets,selective:false}:null;
 }
 // shx [options] rm …: the rm after shx's own options, with globs
 if(n==='shx'){
  const i=args.findIndex(a=>!a.v.startsWith('-'));
  if(i<0||args[i].v!=='rm')return null;
  return deletion([{...args[i],v:'rm'},...args.slice(i+1).map(globbed)]);
 }
 if(n==='rm'){
  const targets=[];let recursive=false,end=false;
  for(const a of args){if(!end&&a.v==='--'){end=true;continue;}if(!end&&/^-[^-]/.test(a.v)){if(/[rR]/.test(a.v))recursive=true;continue;}if(!end&&a.v==='--recursive'){recursive=true;continue;}if(!end&&a.v.startsWith('--'))continue;targets.push(a);}
  return recursive&&targets.length?{targets,selective:false}:null;
 }
 if(n!=='find')return null;
 if(!findActs(args)?.some(a=>a.v==='-delete'))return null;
 // .git chosen by a name, path or regex test is the repository's history wherever find starts.
 // (-path, -regex and an all-entries -name are not selective: their start is judged whole, .git included.)
 if(args.some((a,i)=>/^-i?name$/.test(a.v)&&!ALL.test(args[i+1]?.v??'*')&&globMatches(a.v,args[i+1]?.v??'',['.git'])))return {root:'.gitを名前で選んで消す'};
 let i=0;while(args[i]&&/^-[HLP]$/.test(args[i].v))i++;
 let followTest=false;
 for(let j=i;j<args.length;j++){
  // Skip predicate operands, including one that looks like another predicate (and the words of an -exec command).
  const k=skipOperands(args,j);
  if(k!==j){j=k;continue;}
  if(args[j].v==='-follow'){followTest=true;break;}
 }
 const follow=['-H','-L'].includes(args[i-1]?.v)||followTest;
 const targets=[];for(;i<args.length;i++){if(/^[-(!]/.test(args[i].v))break;targets.push(args[i]);}
 // Selective: a -name test whose pattern is not all entries (or -empty), without a negation, an alternative or a
 // comma. -path, -wholename and -regex match whole paths and are not read as selective.
 // Only the tests before the first action narrow it (find evaluates left to right: find . -delete -name x deletes all).
 const action=args.findIndex(a=>a.v==='-delete'||EXEC_ACTIONS.has(a.v));
 const tests=action<0?args:args.slice(0,action);
 const selective=!args.some(a=>['!','-not','-o','-or',','].includes(a.v))&&tests.some((a,i)=>a.v==='-empty'||/^-i?name$/.test(a.v)&&!ALL.test(tests[i+1]?.v??'*'));
 const names=tests.flatMap((a,i)=>/^-i?name$/.test(a.v)&&tests[i+1]?[[a.v,tests[i+1].v]]:[]);
 return {targets:targets.length?targets:[{v:'.',expand:false}],selective,names,follow};
}

// The simple commands of the tokens as in simpleCommands (src/bash-writes.mjs), with '(' and ')' kept as scope marks so
// that a cd inside a subshell does not move the paths after it.
const SEP=new Set(['&&','||',';;','|&','|',';','&','\n']);
function commands(tokens){
 const out=[];let cur={words:[],redirs:[]};
 const push=()=>{if(cur.words.length||cur.redirs.length)out.push(cur);cur={words:[],redirs:[]};};
 for(let k=0;k<tokens.length;k++){
  const t=tokens[k];
  if(t.t==='op'&&(t.v==='('||t.v===')')){push();out.push({scope:t.v});continue;}
  if(t.t==='op'&&SEP.has(t.v)){push();continue;}
  if(t.t==='redir'){
   const r={op:t.v};
   if(t.v==='<<'||t.v==='<<-'){r.heredoc=t.heredoc??'';r.quoted=t.quotedDelim;}
   else{const n=tokens[k+1];if(n?.t==='w'){r.target={v:n.v,expand:n.expand,subs:n.subs};k++;}}
   cur.redirs.push(r);continue;
  }
  if(t.t==='w')cur.words.push(t);
 }
 push();
 return out;
}

// Shells and find can disagree on bracket syntax, so bracket expressions are not parsed. Everything from the first
// unquoted [ to the last ] (to the end when no ] follows) stands for any string; the parts before and after it are
// matched exactly (* and ?). This can only widen the match: a [ after the last ] is unclosed, so it is a literal.
// A closed span of only ASCII letters, digits, [ and ] has no range, class or negation: wherever its brackets close,
// it can match only characters written in it, so it stands for any string of those characters.
function globMatches(test,pattern,names){
 const exact=s=>{
  let re="";
  for(let i=0;i<s.length;i++){
   const c=s[i];
   if(c==="*")re+=".*";
   else if(c==="?")re+=".";
   else re+=(c==="\\"?s[++i]??"":c).replace(/[.*+?^{}$()|[\]\\]/g,"\\$&");
  }
  return re;
 };
 let open=-1;
 for(let i=0;i<pattern.length;i++){if(pattern[i]==="\\"){i++;continue;}if(pattern[i]==="["){open=i;break;}}
 let close=-1;
 if(open>=0)for(let i=open+1;i<pattern.length;i++){if(pattern[i]==="\\"){i++;continue;}if(pattern[i]==="]")close=i;}
 const span=close<0?"":pattern.slice(open,close+1);
 const any=/^[A-Za-z0-9[\]]+$/.test(span)?"[\\[\\]"+span.replace(/[[\]]/g,"")+"]*":".*";
 const re=open<0?exact(pattern):exact(pattern.slice(0,open))+any+(close<0?"":exact(pattern.slice(close+1)));
 try{const r=new RegExp("^(?:"+re+")$",test==="-iname"?"is":"s");return names.some(n=>r.test(n));}
 catch{return true;}
}
// Names inside a .git directory that a -name test from the main checkout's root would also select.
const GIT_NAMES=['objects','refs','logs','hooks','info','index','HEAD','ORIG_HEAD','FETCH_HEAD','packed-refs','config','description',
 'COMMIT_EDITMSG','worktrees','modules','lfs','heads','tags','remotes','pack','pack-0123456789abcdef0123456789abcdef01234567.pack','pack-0123456789abcdef0123456789abcdef01234567.idx','pack-0123456789abcdef0123456789abcdef01234567.rev','pack-0123456789abcdef0123456789abcdef01234567.keep','index.lock','ab','0123456789abcdef0123456789abcdef012345'];
// The x in these suffix examples is a placeholder. A pattern without * cannot
// reach a longer example: e.g. x[ cannot select x.idx by its prefix alone.
const SUFFIX_EXAMPLES=['x.idx','x.rev','x.keep'];
function matchesGitName(test,pattern){
 const examples=SUFFIX_EXAMPLES.filter(n=>pattern.includes('*')||pattern.length>=n.length);
 return globMatches(test,pattern,[...GIT_NAMES,...examples]);
}
// The depth to which the other readings of a wrapper (seen.alts) are judged.
const INNER_DEPTH=3;
// A relative target that names the place itself or above it, or every entry of it (., .., ../x, *, .*): where the place
// is not read (guess), it may be a root, the home or the working area's root.
const PLACE_ITSELF=v=>{const n=P.normalize(v),head=n.split('/')[0];return n==='.'||head==='..'||ALL_CHARS.test(head);};

// The directory after a cd or pushd (cw, its launcher's marks in seen) run in base: null when it is not known.
function changedDir(cw,seen,base,vars,ctx){
 if(seen.program||cw[0].v.includes('/'))return null;
 const a=cw.slice(1).find(w=>!w.v.startsWith('-')||w.v==='-');
 // Without an argument cd goes to $HOME: the value the command assigned, if any.
 if(!a){const h=vars.get('HOME');return !h?ctx.home:h.unknown||h.values.length!==1?null:absolute(tilde(h.values[0],ctx),base??'/');}
 const r=a.v==='-'?{unknown:true}:expand(a,vars,ctx);
 // A cd into the inherited $HOME (or a path from it) leaves the directory unknown, as before #2186: relative targets
 // after it would escape the home checks.
 return r.unknown||r.home||r.values.length!==1||(!P.isAbsolute(r.values[0])&&base===null)?null:absolute(r.values[0],base);
}

/** null, or {decision: 'deny', reason} of the first refused target in a Bash command.
 * ctx.cwd null: the directory is not known (after a cd that is not static). */
export function checkDelete(command,ctx,depth=0,vars=new Map()){
 if(typeof command!=='string'||!mayHold(HINT,command))return null;
 let base=ctx.cwd;const scopes=[];
 for(const cmd of commands(lex(command))){
  if(cmd.scope==='('){scopes.push(base);continue;}
  if(cmd.scope===')'){if(scopes.length)base=scopes.pop();continue;}
  const seen={},cw=commandWords(cmd.words,true,seen);
  // the other readings of a wrapper whose option is not known (sudo --x y rm -rf ~): refused where one of them is
  for(const alt of seen.alts??[]){
   if(!alt.length||depth>=INNER_DEPTH)continue;
   const r=checkDelete(command.slice(alt[0].start,alt.at(-1).adjacent),{...ctx,cwd:base},depth+1,new Map(vars));
   if(r?.decision==='deny')return r;
  }
  // The directory of this command: a wrapper's option moves it (env -C d, sudo -D d); one not known ('$') or more than
  // one is not known.
  const d=seen.dirs??[],at=!d.length?base:d.length>1||d[0]==='$'||base===null&&!P.isAbsolute(d[0])?null:absolute(d[0],base);
  assign(cw,cmd.words,vars,ctx);
  if(!cw.length)continue;
  const n=name(cw[0]);
  if(n==='cd'||n==='pushd'){
   // A cd run as a program (env cd, /usr/bin/cd, sudo cd) does not move this shell; after command or time it may or may
   // not. Either way the directory is read as not known (#2295 H1): keeping the old one would let `env cd /etc; rm -rf x`
   // pass.
   base=changedDir(cw,seen,base,vars,ctx);
   continue;
  }
  if(n==='popd'){base=null;continue;}
  const del=deletion(cw);
  if(!del)continue;
  if(del.root)return deny(del.root);
  // -H follows only the starting point. -L and -follow can leave it via any descendant.
  for(const t of del.targets){
   const selective=del.selective;
   const r=expand(t,vars,ctx);
   if(r.otherHome)return deny(`対象 ${t.v} は、他の利用者のhomeそのものを指す`);
   if(r.unknown)continue;
   // X='.g*'; rm -r "$X" does not expand a partial glob. Keep the original whole-directory
   // and symlink checks on the expanded value, including for quoted variables.
   const variable=t.expand&&t.globs?.length===0&&/^\$(?:\{(\w+)\}|(\w+))$/.exec(t.v);
   const quotedAssignment=variable&&vars.get(variable[1]??variable[2])?.fixed;
   for(const v of r.values){
    // where the place is not read (env -C "$D", sudo -i), a relative target that names the place itself (., .., *) is
    // not judged, nor a relative one where the directory is not known
    if(seen.guessAt&&!P.isAbsolute(v)&&PLACE_ITSELF(v)||!P.isAbsolute(v)&&at===null)continue;
    const raw=absolute(v,at),abs=strip(P.normalize(raw));
    // From an inherited $HOME: home itself, an entry right under it or a path outside it stays refused as before (#2186);
    // a deeper path (a cache such as $HOME/.npm/_cacache) is judged as the same absolute path.
    if(r.home&&!(under(abs,r.home)&&P.dirname(abs)!==r.home))return deny(`対象 ${t.v} は、引き継いだ$HOME（${r.home}）そのもの・直下・外を指す`);
    // rm unlinks a final symlink itself. find -H/-L also traverses a link at the starting path.
    const patterns=r.brace||!P.isAbsolute(v)&&GLOB.test(at)?undefined:pathPatterns(t);
    const resolved=resolvedTarget(raw,del.follow,patterns);
    if(!resolved)continue;
    for(const target of new Set([abs,resolved.real??abs])){
     // From the root of a repository (or above), a -name test also reaches into .git.
     if(selective&&del.names.some(([test,pattern])=>matchesGitName(test,pattern))&&ctx.roots.some(r=>target===r||under(r,target)))
      return deny(`対象 ${t.v} は、repositoryの根からの-nameで、.gitの中の名前（objects・refs・logs・*.pack等）も選ぶ`);
     const check=judgePath(target,ctx,{selective,patterns,quotedAssignment});
     if(check)return deny(`対象 ${t.v} は、${check.why}`);
    }
   }
  }
 }
 return null;
}
function deny(why){return guided('deny','delete.root',`ASCの削除の拒否：${why}。${howOf('delete.root')}`);}

/** The hook decision on a tool call: null for anything but a recursive deletion in a Bash command. */
export function deleteDecision(input,options={}){
 if(input?.tool_name!=='Bash')return null;
 const command=input.tool_input?.command;
 if(typeof command!=='string'||!mayHold(HINT,command))return null;
 const ctx=contextOf(input,options);
 if(!plainCommand(command))ctx.inherited=new Map();
 return checkDelete(command,ctx,0,new Map());
}
