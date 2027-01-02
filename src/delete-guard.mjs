/** #2075: the decision of the PreToolUse hook on a recursive deletion in a Bash command (rm -r, find -delete, find -exec
 * rm, xargs rm -r). It refuses (deny) one that cannot be read as an explicit path (a variable not assigned in the same
 * command, a command substitution, a relative path after a cd that is not static, targets given by xargs) or that is a
 * root (/, home, /tmp, /var/tmp, the OS user temp directory, its contents, the repository root, .git). It never asks: a
 * deletion elsewhere is left to the Host's permissions and sandbox. The reasons tell the Agent how to go on. It reads the command text lexically (src/bash-writes.mjs;
 * here-document bodies and quoted words of other commands are data), locates `.git`, resolves existing symlinks and reads package.json:
 * no process, no network. The deletion tools rimraf, del, del-cli and shx rm are read as rm -r (TOOLS), and a script of
 * package.json that a package manager runs (npm run x, pnpm x, yarn x, bun run x) is read from that package.json and
 * judged as its code (scriptRun). A command without one of these names and without a quote or a backslash gives null
 * before lexing. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {lex,substitutionsIn,shellCode,mayHold,printsOnly,printData,unquoted} from './bash-writes.mjs';
import {guided,howOf} from './write-guidance.mjs';
import {launchStarts,launchDirs,launchPlace,launchCodes,commandReadings,envSplitCode,runnerCode,runnerArgv,runsString} from './external-change-guard.mjs';

const P=path.posix;
// A Bash command without one of these words cannot delete recursively (checked before lexing). #2295: the lexed words
// decide; a quote or a backslash may join one (r'm', r\m, "rm", $'rm', a line continuation), so such a text is lexed
// (mayHold, the same test as src/external-change-guard.mjs).
// The deletion tools (TOOLS below: rimraf, del, del-cli, shx rm) are named here too.
const HINT=/\b(?:rm|find|xargs|rimraf|del|del-cli|shx)\b/;
// A command that names a package manager may run a script of package.json (scriptRun): it is lexed too.
const RUNS=/\b(?:npm|pnpm|yarn|bun)\b/;
// A shell keyword is not looked up by path (/x/if is a command named if).
const KEYWORDS=new Set(['!','{','}','do','then','else','elif','if','while','until']);
// #2295 (carried from PR #2304, 4): zsh's precommand modifiers noglob, nocorrect and - run the next word as the command
// (bash has no such command); a cd after one is read as not known (commandWords: it runs cd in zsh, not in bash).
const WRAPPERS=new Set(['sudo','doas','command','builtin','exec','nohup','nice','time','env','timeout','noglob','nocorrect','-','!','{','}','do','then','else','elif','if','while','until']);
// The options of the wrappers are read with the external-change guard's getopt tables (commandReadings, WRAPPER_OPTIONS
// of src/external-change-guard.mjs: long options, a value in the next word or after =, the options that move the place
// such as env -C and sudo -D), as the merge guard reads them, not with a table of this guard (wrapperReading).
// xargs and the package runners are read here (deletion, LAUNCHERS), so the shared reading stops at them.
const OWN_READING=new Set(['xargs','npx','bunx','pnpx']);
const SHELL=/^(?:ba|z|da|k)?sh$/;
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
// stay unknown and are refused as before.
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
  // A launcher read whole (mise exec -- rm, uv run rm) is followed to the command it starts: the shell expands the
  // words before the launcher runs, so the inherited values are the same as without it.
  let at=0,n=0;for(let l;!assigns&&n<LAUNCH_DEPTH&&(l=launch(cmd.words.slice(at)))?.k&&!l.code;n++)at+=l.k;
  if(n>=LAUNCH_DEPTH)return false;
  // (a launcher that only runs the code of its option, npx -c CODE, starts no command: not plain)
  if(assigns||!cmd.words[at]||!PLAIN.has(name(cmd.words[at])))return false;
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
 const ctx={cwd,home,temps,inherited,...options.script?{script:{unread:null}}:{},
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
  return values?{values:values.map(v=>tilde(v,ctx)),brace:true}:{unknown:`brace展開 ${text} を使う`};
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
// At most LAUNCH_DEPTH launchers in a row are read (setsid setsid … rm): past them the words are kept as not read whole
// (seen.unread: refused when they name a deletion), so the reading stays linear in the words.
const LAUNCH_DEPTH=16;
const pastDepth=w=>{const p=launchPlace([w.v]);return p&&{k:0,join:false,place:null,label:p.label};};
function commandWords(words,top,seen={}){
 let k=0,launches=0;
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
  if(!WRAPPERS.has(v)){
   // A launcher (mise exec --, uv run, setsid …: LAUNCHERS of src/external-change-guard.mjs) is read with that grammar
   // and its command is judged as one written alone. It runs the command as a program (a cd there does not move this
   // shell), in the directory of its option (seen.dirs), or as shell code joined from its words (ssh, sg: seen.code).
   // One whose words are not read whole (an option not known, more than one place where the command may start) or that
   // runs it under another root, host or user (place 'root') is kept as the command, and its words are given in
   // seen.unread (the caller refuses one that names a deletion). One that runs it in a directory not surely the shell's
   // (place 'cwd': pnpm exec, npx) or whose directory option is not known (mise exec --cd "$D") gives seen.unknownAt.
   const l=launches<LAUNCH_DEPTH?launch(words.slice(k)):pastDepth(words[k]);
   if(!l){
    // A program that runs a string (STRING_RUNNERS of src/external-change-guard.mjs): one that starts the command after
    // its file (flock file command, BSD script file command: runnerArgv) is read as a launcher in the shell's directory;
    // one whose code is not in its words (it reads its input: su without -c) is kept as the command, as before. Its code
    // (flock -c, watch, su -c, trap) is read by runCode.
    if(!runsString(v))return words.slice(k);
    const vs=words.slice(k).map(x=>x.v),user=OTHER_USER.test(v)?userArgv(vs):-1,at=user>0?user:runnerArgv(vs);
    if(at>0&&launches<LAUNCH_DEPTH){
     launches++;seen.program=true;k+=at;
     // runuser -u user command: run as that user (where it runs is not read, as for su -c)
     if(user>0)seen.guessAt={by:v};
     continue;
    }
    return words.slice(k);
   }
   launches++;
   seen.program=true;
   if(!l.k){seen.unread=words.slice(k);seen.unreadJoin=l.join;seen.unreadAt=l;return words.slice(k);}
   // the values of the launcher's own options that it runs as shell code (mise exec -c CODE, doppler run --command CODE,
   // npm exec -c CODE: launchCodes, as the external-change guard reads them)
   (seen.code??=[]).push(...l.opts);
   if(l.place==='cwd'||l.dirs?.includes('$'))seen.unknownAt={by:l.label,dir:l.place!=='cwd'};
   if(l.code){seen.code.push(l.code);return words.slice(k);}
   (seen.dirs??=[]).push(...l.dirs);
   k+=l.k;
   // Each word that the launcher starts is read as shell code too (yarn exec 'rm -rf ~' runs its word in a shell; which
   // launcher does so is not known for all of them): a word of several words that may hold a deletion is judged as code
   // in the launcher's directory (a quoted message that holds rm -rf / behind a launcher is refused)
   seen.code.push(...words.slice(k).map(x=>x.v).filter(v=>/\s/.test(v)&&mayHold(HINT,v)));
   continue;
  }
  if(!(w.v==='builtin'||KEYWORDS.has(w.v)&&w.adjacent-w.start===w.v.length))seen.program=true;
  if(KEYWORDS.has(w.v)){k++;continue;}
  const r=wrapperReading(words.slice(k));
  // too many readings: its words are not read whole (refused when they name a deletion)
  if(!r.k){seen.unread=words.slice(k);seen.unreadJoin=false;seen.unreadAt={k:0,place:null,label:v};return words.slice(k);}
  // more than one place where the command may start (an option not known may take the next word or not): the first
  // reading is the command, and each other one is judged too, for a refusal only (seen.alts: checkDelete)
  for(const a of r.alts)(seen.alts??=[]).push(words.slice(k+a));
  (seen.code??=[]).push(...r.code);
  if(r.dirs.length)(seen.dirs??=[]).push(...r.dirs);
  if(r.guess)seen.guessAt={by:v};
  k+=r.k;
 }
}
// The reading of the wrappers at words[0] (sudo, env, timeout … and those after them): {k} the index of the command
// that the first reading starts (words.length where it starts none; the first reading is the earliest start: an
// option not known taking no value), {alts} where the other readings start, {dirs} where it runs, {guess} the place is not read (a
// value that is not static, sudo -i and --login: the target user's home, sudo -R and --chroot: another root, readings
// that disagree), {code} the strings env -S runs (envSplitCode); {k: 0} where the readings are too many.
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
 return {k,alts:starts.slice(1),dirs:guess?[]:dirs,guess,code:envSplitCode(cw.slice(k),lead)};
}
// The command that a launcher in words[0] starts, read with the external-change guard's grammar (launchStarts, the
// package runners included): {k} the index where it starts (the end of the words where it starts none but runs the code
// of an option: npx -c CODE), with {dirs} (launchDirs: '$' not known; ['$'] for place 'cwd') or {code} (join: its words
// as shell code), {opts} (launchCodes) and {place, label} (launchPlace); {k: 0} where its words are not read whole (cut,
// not one place to start, or plain fails) or it runs the command under another root, host or user (place 'root':
// chroot, nsenter, ssh, systemd-run, pkexec, firejail); null for a program that is not a launcher.
function launch(words){
 const cw=words.map(w=>w.v),ls=launchStarts(cw,[],{runners:true,one:j=>oneWord(words[j])});
 if(!ls)return null;
 const {place,label}=launchPlace(cw);
 const k=ls.cut||ls.starts.length>1||place==='root'?0:ls.starts[0]??(ls.plain(cw.length)&&launchCodes(cw,cw.length).length?cw.length:0);
 if(k<1||!ls.plain(cw[k-1]==='--'?k-1:k))return {k:0,join:ls.join===true,place,label};
 const opts=launchCodes(cw,k),dirs=place==='cwd'?['$']:launchDirs(cw,k);
 return ls.join?{k,opts,code:cw.slice(k).join(' '),place,label}:{k,opts,dirs,place,label};
}
// Whether the lexed word is one word as the shell gives it: no unquoted expansion that splits, no "$@" or "${a[@]}" (zero
// or more words: many), no glob, brace or ~ (a quoted "$D", 'rm -rf x').
// A token of the lexer that is not a word as written (<(…), (( … )), [[ … ]]: no globs or exps) is not one.
const oneWord=w=>!!w&&Array.isArray(w.globs)&&Array.isArray(w.exps)&&w.globs.length===0&&w.exps.every(e=>!e.split&&!e.many)&&!/[{}]/.test(w.v)&&!w.v.startsWith('~');
// Whether the words of a launcher not read whole (seen.unread) name a deletion after it (the command it starts is not
// known, so each of them may be it): a word naming rm, find or xargs; a word that deletes when it is run as shell code
// (the value of an option of the launcher may be code: mise exec -c 'rm -rf /', pnpm exec -c 'rm -rf ~', bun exec
// 'rm -rf /'; which option takes code is not known for such a launcher, so every word is read so: a quoted message that
// holds a recursive deletion, git commit -m "drop rm -rf old", is refused too); the code that a shell or eval among
// them runs (sh -c 'rm -rf x'); and the words of a launcher that joins them as code (ssh h 'rm -rf x').
// The rest of the words after a shell or eval is read as code for the first LAUNCH_CODE_READS of them; past those the
// command is taken as one that deletes (read then only for a root written in it), so the reading stays linear in the
// words (each read is of the whole rest: pkexec sh -c "rm x0" sh -c "rm x1" … was quadratic, review 010 L1).
// known: only a deletion that the words name counts; past the reads the command is then not taken as one that deletes
// (a find whose action is such a command has its start points judged only when it is known to delete: review 013 M2).
const LAUNCH_CODE_READS=8;
function launchDeletes(seen,known=false){
 const ws=seen.unread,code=i=>codeDeletes(ws.slice(i).map(w=>w.v).join(' '),1,false);
 let reads=0;
 return ws.some((w,i)=>i>0&&(/^(?:rm|find|xargs|shx)$/.test(name(w))||isTool(w)||codeDeletes(w.v,1,false)||(SHELL.test(name(w))||name(w)==='eval')&&(++reads>LAUNCH_CODE_READS?!known:code(i))))||seen.unreadJoin===true&&code(1);
}
// The index of the last word that the find primary at j takes as its operands (its -exec command to the terminator, the
// value of a test), or j for a primary without them. Without a terminator find fails, so nothing is skipped.
// The terminator after each index is found once for the words (a pass from the end, kept for that array): a find whose
// actions have no terminator, as a find run by another find's action has not (its terminator ends the outer action), was
// scanned to the end at each action, quadratic in its words (review 015 M3).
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
function skipOperands(args,j){
 if(['-exec','-execdir','-ok','-okdir'].includes(args[j].v)){
  const k=nextTerminator(args,j+1);
  return k<0?j:k;
 }
 if(args[j].v==='-fprintf')return j+2;
 if(/^-(?:i?(?:name|path|wholename|regex|lname)|[ac]?newer|newer[A-Za-z]{2}|printf|fprint0?|fls|samefile)$/.test(args[j].v))return j+1;
 return j;
}
// The actions of find that run a command (-exec, -execdir, -ok, -okdir: their index and the index of their terminator),
// only find's own: the words of an action (a find that it runs, with its own actions) are not this find's (review 015 M3).
function findExecs(args){const out=[];for(let j=0;j<args.length;j++){const n=skipOperands(args,j);if(EXEC_ACTIONS.has(args[j].v))out.push({i:j,end:n});j=n>j?n:EXEC_ACTIONS.has(args[j].v)?args.length:n;}return out;}
// The commands that find's actions run (words: the command, args: its words after find), each with dir (-execdir, -okdir
// run it in the directory of each entry found); none where an action has no terminator (find fails before it runs any:
// a find run by the action of a find has none, review 017).
function findRuns(words,args){const ex=findExecs(args);return ex.some(e=>e.end===e.i)?[]:ex.map(({i,end})=>({c:words.slice(i+2,end+1),dir:args[i].v.endsWith('dir')}));}
// The words of find's expression that are primaries, operators or starting points (not an operand of a primary).
function findActs(args){const out=[];for(let j=0;j<args.length;j++){const n=skipOperands(args,j);if(n===j)out.push(args[j]);j=n;}return out;}
// The deletion tools other than rm that remove their operands recursively as rm -r does (the package's own help):
// rimraf (rimraf [options] path…; up to v3 it reads each operand as a glob, from v4 with -g/--glob), del-cli (del and
// del-cli [options] pattern…; globs, a pattern that starts with ! excludes; --dry-run/-d deletes nothing) and shx rm (the
// rm of ShellJS: shx [options] rm [-rf] path…, with globs). A version after the name (npx rimraf@5) is the same tool.
// trash and trash-put move to the trash, which can be undone: not a deletion here. Every word of theirs that is not an
// option is read as a target (an option that takes the next word, or one not known, then only adds a target to judge).
const TOOLS=new Set(['rimraf','del','del-cli']);
const toolName=w=>name(w).replace(/^(@[^/@]+\/)?([^@]+)@[^/]*$/,'$1$2');
const isTool=w=>TOOLS.has(toolName(w));
// Whether the command removes what it is given: rm, a deletion tool, or shx rm (its words: cw).
const removes=cw=>name(cw[0])==='rm'||isTool(cw[0])||name(cw[0])==='shx'&&cw.find((a,i)=>i>0&&!a.v.startsWith('-'))?.v==='rm';
// The words of the command that xargs runs: after its own options (GNU and BSD xargs: -I, -L, -n, -P, -s, -E, -d, -a, -J,
// -R, -S and their long forms take the next word; -i, -l and -e take only a value attached to them, as their long forms
// --replace, --max-lines and --eof take one after =), or [] where it runs none.
function xargsCommand(args){
 let j=0;
 for(;j<args.length;j++){
  const v=args[j].v;
  if(v==='--'){j++;break;}
  if(!v.startsWith('-')||v==='-')break;
  if(/^-[ILnPsEdaJRS]$/.test(v)||/^--(?:max-args|max-procs|max-chars|delimiter|arg-file|process-slot-var)$/.test(v))j++;
 }
 return commandWords(args.slice(j),null,{});
}
// A target of a tool that reads it as a glob: its glob characters are active even when quoted (rimraf '/*' globs).
const globbed=w=>w.expand?w:{...w,globs:[...w.v].flatMap((c,i)=>/[*?[]/.test(c)?[i]:[])};
// {targets: [word], selective} of a recursive deletion, {hidden: reason} or null.
// data: the arguments of echo and printf below a shell's code are data (codeDeletes).
// #2762: GNU parallel runs its command with each item after ::: (parallel rm -rf ::: ~ is rm -rf ~). Only the plain form
// is read whole: known options, a command that is a deletion tool named first, items after ::: written in the text, and
// no replacement string ({}, {//} …) in the command. Any other form whose words may hold a deletion (a wrapper or a
// shell as its command, no command, an option not known, items from a file (::::, -a) or from the input, a replacement
// string) is refused as one whose targets the text does not show, as xargs is. fd -x and -X run their command on each
// path found, as find -exec does; fd's pattern is a regular expression, so only -e (an extension) narrows what it finds.
const APPLET_RUNNERS=new Set(['busybox','toybox','chronic']),CHRONIC_OPTION=/^-[ev]+$/;
const PARALLELS=new Set(['parallel','sem','env_parallel']),PARALLEL_ITEMS=new Set([':::',':::+']),PARALLEL_FILES=new Set(['::::','::::+']);
const PARALLEL_VALUE=new Set(['-j','-P','-N','-n','-L','--jobs','--max-args','--max-lines']),PARALLEL_FLAG=new Set(['-k','--keep-order','-q','--quote','--will-cite','--bar','--progress','--eta','-v','--verbose','--line-buffer','--group','-u','--ungroup','--dry-run','--no-notice']);
function parallelCommand(cw){
 const args=cw.slice(1);let i=0;
 while(i<args.length&&args[i].v.startsWith('-')&&!PARALLEL_ITEMS.has(args[i].v)&&!PARALLEL_FILES.has(args[i].v)){
  const a=args[i].v;
  if(PARALLEL_VALUE.has(a)){i+=2;continue;}
  if(PARALLEL_FLAG.has(a)||/^(?:-[jPNnL]\d+|--(?:jobs|max-args|max-lines)=\S+)$/.test(a)){i++;continue;}
  return {hidden:true,unknown:true};
 }
 const end=args.findIndex((a,j)=>j>=i&&(PARALLEL_ITEMS.has(a.v)||PARALLEL_FILES.has(a.v)));
 const cmd=args.slice(i,end<0?args.length:end),items=end<0?[]:args.slice(end+1);
 if(!cmd.length)return {hidden:true,empty:true};
 if(end<0||PARALLEL_FILES.has(args[end].v)||items.some(a=>PARALLEL_FILES.has(a.v)))return {hidden:true};
 if(!cmd.length||cmd.some(a=>a.v.includes('{'))||!(name(cmd[0])==='rm'||isTool(cmd[0])))return {hidden:true,cmd,items:end>=0};
 // without -q parallel joins its words and runs them as shell code: only words that the shell keeps as they are (no
 // space, quote, expansion, ~, glob or operator) are read as written (review 002 N1)
 if(!args.slice(0,i).some(a=>/^(?:-q|--quote)$/.test(a.v))&&[...cmd,...items].some(a=>!/^[\w@%+=:,./-]+$/.test(a.v)))return {hidden:true};
 return {words:[...cmd,...items.filter(a=>!PARALLEL_ITEMS.has(a.v))]};
}
// the words of parallel's command (after its options, to ::: or ::::), for the fed mode of a script run
function parallelRange(cw){
 let from=1;while(from<cw.length&&cw[from].v.startsWith('-')&&!PARALLEL_ITEMS.has(cw[from].v)&&!PARALLEL_FILES.has(cw[from].v))from+=PARALLEL_VALUE.has(cw[from].v)?2:1;
 let to=from;while(to<cw.length&&!PARALLEL_ITEMS.has(cw[to].v)&&!PARALLEL_FILES.has(cw[to].v))to++;
 return {from,to};
}
const FD_NAMES=new Set(['fd','fdfind']),FD_EXEC=new Set(['-x','-X','--exec','--exec-batch']);
const FD_VALUE=new Set(['-e','--extension','-t','--type','-E','--exclude','-d','--max-depth','--min-depth','--exact-depth','-S','--size','-j','--threads','--changed-within','--changed-before','--owner','--max-results','--ignore-file','--base-directory','--search-path','--batch-size','-c','--color']);
const FD_FLAG=/^(?:-[HIuisgFaLp0lq1]+|--(?:hidden|no-ignore|no-ignore-vcs|unrestricted|case-sensitive|ignore-case|glob|regex|fixed-strings|absolute-path|follow|full-path|print0|list-details|quiet|one-file-system|show-errors|prune))$/;
function fdExec(cw){
 const x=cw.findIndex((a,i)=>i>0&&FD_EXEC.has(a.v));
 if(x<0)return null;
 let e=x+1;while(e<cw.length&&cw[e].v!==';')e++;
 return {x,e};
}
function fdAsFind(cw){
 const ex=fdExec(cw);
 if(!ex)return null;
 const pos=[],paths=[],names=[];
 // the words after the terminator ; are fd's too (fd -x rm -rf ';' . ~ searches ~: review 002 N3)
 for(let i=1;i<cw.length;i++){
  if(i===ex.x){i=ex.e;continue;}
  const a=cw[i].v;
  if(/^--(?:search-path|base-directory)$/.test(a)&&cw[i+1]){paths.push(cw[++i]);continue;}
  if(/^--(?:search-path|base-directory)=/.test(a)){paths.push({...cw[i],v:a.slice(a.indexOf('=')+1)});continue;}
  if(/^(?:-e|--extension)$/.test(a)&&cw[i+1]){names.push('*.'+cw[++i].v.replace(/^\./,''));continue;}
  if(FD_VALUE.has(a)){i++;continue;}
  if(/^--[\w-]+=/.test(a)&&FD_VALUE.has(a.slice(0,a.indexOf('='))))continue;
  if(FD_FLAG.test(a))continue;
  if(a.startsWith('-'))return {hidden:true};
  pos.push(cw[i]);
 }
 const cmd=cw.slice(ex.x+1,ex.e);
 if(!cmd.length)return null;
 const at=paths.length?paths:pos.slice(1);
 const mk=v=>({...cw[0],v});
 const tests=names.length===1?[mk('-name'),mk(names[0])]:[];
 return {words:[mk('find'),...(at.length?at:[mk('.')]),...tests,mk('-exec'),...cmd,mk('{}'),mk(';')]};
}
// Whether a reading of deletion() is known to delete: not one that is hidden only because it may (unknown: the command of
// parallel or fd is not read, or a find whose hidden actions are not known to delete; review 014 M1). A caller that only
// asks whether it may delete reads any result as before.
const known=r=>!!r&&!r.unknown;
// Whether the command that parallel or fd runs on what it is given (its words: cw) is known to delete: it removes, or a
// shell's code deletes (parallel echo rm ::: {} only names rm: not known). Another runner there is not read again, so a
// nesting of runners stays linear in its words (it is not known to delete).
const runDeletes=(cw,data)=>cw.length>0&&(removes(cw)||SHELL.test(name(cw[0]))&&shellDeletes(cw,data));
// #2681 (review 017): a find run by the action of a find (directly, or by a runner there: xargs, parallel, fd, shx) is
// not read for whether it deletes: nested is set for the reading of a find's actions, and a find read then is taken as not
// known to delete (unknown where its words name a deletion, else null), so it refuses nothing and the outer find's start
// points are not judged by it. Only the outer find's own actions are judged, by the shared reading of their commands
// (commandWords, findActs, removes, a shell whose code deletes). The roots written in a nested find's own words are still
// read as a command of their own (checkDelete's fed reading and writtenRoot's -exec reading, to WRITTEN_DEPTH). Known
// misses, as with WRITTEN_DEPTH ("too deep refuses nothing"): a nested find that deletes what the outer one finds
// (find / -exec find {} -delete \;) has the outer start points unjudged, and a root written below WRITTEN_DEPTH levels.
// A second reading by position below a bound (review 015-017) disagreed with the shared one each round (M4-M6).
const EXEC_ACTIONS=new Set(['-exec','-execdir','-ok','-okdir']);
function deletion(cw,data=false,nested=false){
 if(nested&&name(cw[0])==='find')return mayHold(HINT,cw.slice(1).map(a=>a.v).join(' '))?{hidden:true,unknown:true}:null;
 return readDeletion(cw,data,nested);
}
function readDeletion(cw,data,nested){
 const n=name(cw[0]),args=cw.slice(1);
 if(PARALLELS.has(n)){
  const c=parallelCommand(cw);
  // without a command its items are the commands: a package runner there may run a script that deletes
  // (parallel ::: 'npm run clean': review 002 N2; a command that is one is read in fed mode, as xargs's is)
  // A package runner is read in fed mode (its script by name) only where the options are all known and the command
  // names the script itself (parallel npm test ::: a); one whose script name may come from the items (parallel npm run
  // ::: clean) or after an option not known (parallel --retries 3 npm run clean ::: a) is refused (review 003 N2).
  if(c.hidden){
   const t=cw.slice(1).map(a=>a.v).join(' ');
   if(mayHold(HINT,t)){const r=parallelRange(cw);return runDeletes(cw.slice(r.from,r.to),data)?{hidden:true}:{hidden:true,unknown:true};}
   if(!RUNS.test(t))return null;
   // the script is named in the command itself (scriptRun reads a name there, not a bare install), and no item may
   // become an option of the manager (parallel npm test ::: --prefix=sub: review 004 M1)
   let run;try{run=!c.unknown&&!c.empty&&c.cmd?scriptRun(c.cmd,'/',''):null;}catch{run=null;}
   const items=cw.slice(cw.findIndex((a,j)=>j>0&&PARALLEL_ITEMS.has(a.v))+1);
   const named=run&&typeof run.main==='string'&&run.main!==''&&c.cmd.every(a=>/^[\w@%+=:,./-]+$/.test(a.v))&&!items.some(a=>a.v.startsWith('-'));
   return named?null:{hidden:true,unknown:true};
  }
  return deletion(c.words,data,nested);
 }
 if(FD_NAMES.has(n)){
  const c=fdAsFind(cw);
  if(!c)return null;
  if(c.hidden){
   if(!mayHold(HINT,cw.slice(1).map(a=>a.v).join(' ')))return null;
   const x=fdExec(cw);return x&&runDeletes(cw.slice(x.x+1,x.e),data)?{hidden:true}:{hidden:true,unknown:true};
  }
  // the find that fd is read as is fd itself, not a find run by an action: read as one (its actions are nested)
  return readDeletion(c.words,data,nested);
 }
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
  return deletion([{...args[i],v:'rm'},...args.slice(i+1).map(globbed)],data,nested);
 }
 if(n==='rm'){
  const targets=[];let recursive=false,end=false;
  for(const a of args){if(!end&&a.v==='--'){end=true;continue;}if(!end&&/^-[^-]/.test(a.v)){if(/[rR]/.test(a.v))recursive=true;continue;}if(!end&&a.v==='--recursive'){recursive=true;continue;}if(!end&&a.v.startsWith('--'))continue;targets.push(a);}
  return recursive&&targets.length?{targets,selective:false}:null;
 }
 if(n==='find'){
  // The command of -exec after its wrappers (-exec sudo rm …).
  // Each action reads its own words, to its terminator (; or {} +; without one find fails: the rest), with its own record
  // of the launchers (one action's launcher is not another's).
  // Only this find's own actions: the words of an action, a find run by -exec with its own actions among them, are not
  // this find's (a find that an action runs is not read for whether it deletes: review 017, see deletion).
  const acts=[];
  for(let i=0;i<args.length;i++){
   const end=skipOperands(args,i);
   if(!EXEC_ACTIONS.has(args[i].v)){i=end;continue;}
   // an action without a terminator: find parses its whole expression before it runs anything and fails ("missing
   // argument to -exec"), so it deletes nothing. A find run by the action of a find has none, as the first terminator
   // ends the outer action (find / -exec find / -exec echo -delete {} \;: review 017 M6).
   if(end===i)return null;
   const seen={},ws=args.slice(i+1,end);
   // found: the action is given what find finds ({} in a word; -execdir and -okdir run in its directory)
   acts.push({c:commandWords(ws,null,seen),seen,found:/dir$/.test(args[i].v)||ws.some(w=>w.v.includes('{}'))});
   i=end;
  }
  // an action that deletes from where the text does not show makes the find hidden; when an action is known to delete
  // (-delete, one that removes, or a hidden one given what find finds whose own words delete) its start points are still
  // judged as written (find / -exec pkexec rm x \; -delete: review 011 M1; find / -exec pkexec rm -rf {} +: review 013 M2),
  // so the reading goes on to them. A hidden action not given what find finds (find . -exec sh -c 'find / -name x -delete'
  // \;) deletes elsewhere, and past the reads of a launcher's words (known) an action is not known to delete.
  const execs=acts.map(a=>a.c).filter(c=>c.length);
  // Each reading of an action is made once (review 015 M3); with k only
  // what is known to delete counts.
  const once=(a,key,f)=>key in a?a[key]:(a[key]=f());
  const dl=a=>once(a,'del',()=>a.c.length?deletion(a.c,data,true):null);
  const hides=(a,k)=>a.seen.unread&&once(a,k?'lk':'lh',()=>launchDeletes(a.seen,k))||once(a,'code',()=>!!a.seen.code?.some(c=>codeDeletes(c,1,data)))
   ||a.c.length>0&&(once(a,'sh',()=>SHELL.test(name(a.c[0]))&&shellDeletes(a.c,data))||(a.seen.dirs?.length||name(a.c[0])==='find')&&(k?known(dl(a)):!!dl(a)));
  const hidden=acts.some(a=>hides(a,false));
  // (hidden: a launcher that moves the command, mise exec --cd d or pnpm exec, reads the paths that find gives in another
  // directory; #2186 review H1: a find run by -exec, find . -exec find / -delete \;, deletes from where the text does not
  // show: the words after -exec are not this find's primaries)
  // #2186 (CodeRabbit): -delete as the value of a test (find /tmp -name -delete -print) is a pattern, not the action.
  const del=findActs(args).some(a=>a.v==='-delete')||execs.some(removes)||acts.some(a=>a.found&&(hidden&&hides(a,true)
   ||a.c.length&&mayHold(HINT,a.c.map(w=>w.v).join(' '))&&known(dl(a))));
  // hidden with -delete, an action that removes (-exec rm -rf {} +: review 012 M1) or a hidden one given what it finds: the
  // start points are judged too. So is an action given what it finds that any runner deletion() reads deletes with
  // (parallel rm -rf ::: {}, xargs rm -rf {}, fd . {} -x rm -rf: review 014 M1), named by its words (a script that a
  // runner may run, parallel npm run clean ::: {}, is not known to delete)
  if(hidden&&!del)return acts.some(a=>hides(a,true))?{hidden:true}:{hidden:true,unknown:true};
  if(!del)return null;
  // .git chosen by a name, path or regex test is the repository's history wherever find starts.
  // (-path, -regex and an all-entries -name are not selective: their start is judged whole, .git included.)
  if(args.some((a,i)=>/^-i?name$/.test(a.v)&&!ALL.test(args[i+1]?.v??'*')&&globMatches(a.v,args[i+1]?.v??'',['.git'])))return {root:'.gitを名前で選んで消す'};
  let i=0;while(args[i]&&/^-[HLP]$/.test(args[i].v))i++;
  let followTest=false;
  for(let j=i;j<args.length;j++){
   // Skip predicate operands, including one that looks like another predicate.
   // The words of an -exec command are not predicates. Without a terminator find fails, so nothing is skipped.
   const k=skipOperands(args,j);
   if(k!==j){j=k;continue;}
   if(args[j].v==='-follow'){followTest=true;break;}
  }
  const follow=['-H','-L'].includes(args[i-1]?.v)||followTest;
  const targets=[];for(;i<args.length;i++){if(/^[-(!]/.test(args[i].v))break;targets.push(args[i]);}
  // Selective: a -name test whose pattern is not all entries (or -empty), without a negation, an alternative or a
  // comma. -path, -wholename and -regex match whole paths and are not read as selective.
  // Only the tests before the first action narrow it (find evaluates left to right: find . -delete -name x deletes all).
  const action=args.findIndex(a=>a.v==='-delete'||['-exec','-execdir','-ok','-okdir'].includes(a.v));
  const tests=action<0?args:args.slice(0,action);
  const selective=!args.some(a=>['!','-not','-o','-or',','].includes(a.v))&&tests.some((a,i)=>a.v==='-empty'||/^-i?name$/.test(a.v)&&!ALL.test(tests[i+1]?.v??'*'));
  const names=tests.flatMap((a,i)=>/^-i?name$/.test(a.v)&&tests[i+1]?[[a.v,tests[i+1].v]]:[]);
  // Paths that -exec rm deletes besides the found ones ({}).
  const extra=execs.filter(removes).flatMap(c=>{const r=[];for(const w of c.slice(name(c[0])==='shx'?c.findIndex((a,i)=>i>0&&a.v==='rm')+1:1)){if(w.v===';'||w.v==='+')break;if(!w.v.startsWith('-')&&!w.v.includes('{}'))r.push(w);}return r;});
  return {targets:targets.length?targets:[{v:'.',expand:false}],selective,names,extra,follow,...hidden?{hidden:true}:{}};
 }
 if(n==='xargs'){
  const r=args.findIndex(a=>name(a)==='rm');
  if(r>=0&&args.slice(r+1).some(a=>/^-[^-]*[rR]/.test(a.v)||a.v==='--recursive'))return {hidden:true};
  const run=xargsCommand(args);
  if(run.length&&(isTool(run[0])||name(run[0])==='shx'&&deletion(run,data,nested)))return {hidden:true};
  // #2186 (review H1): a find that xargs runs with its input as the starting points (echo / | xargs find -delete).
  // (a find there that is not known to delete, one run by the action of a find above all, keeps that: review 017)
  let fr=null;
  if(args.some((a,i)=>name(a)==='find'&&(fr=deletion(args.slice(i),data,nested))))return known(fr)?{hidden:true}:{hidden:true,unknown:true};
  const sh=args.findIndex(a=>SHELL.test(name(a)));
  if(sh>=0&&shellDeletes(args.slice(sh),data))return {hidden:true};
 }
 return null;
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
// Whether shell -c code given by find -exec or xargs deletes recursively (its targets come from find or the input): rm,
// and find or xargs that delete (deletion; #2186 review M1).
// #2295: the text is tested as before, and code that may hold rm once lexed (mayHold) is read as commands too: an rm with
// a recursive option among its words (r"m" -rf, r\m -rf), also in the code that it runs (to INNER_DEPTH; below it, unread).
// #2295 (carried from PR #2304, 2): the text test is made on the code given to the shell (depth 1) only. Below it, each
// command is tested in its words, redirections and here-documents (the words after quote removal: what that shell runs),
// so an rm that the code only prints (sh -c 'sh -c echo\ r\m\ -rf') is data, and an rm that xargs, env or a pipe into a
// shell runs is still found. The arguments of echo and printf (not printf -v, which sets a variable) are left out only
// when data is set (deleteDecision: the Bash command has the permitted form of printData and no pipe or redirection, so
// what they print goes to the Bash tool's output, where nothing runs it).
// #2186: the depth to which nested code (sh -c, eval, $(…), `…`, <(…), a here-document into a shell) is read as commands
// (bounded: each level reads its code again). #2681: code below it is not read and refuses nothing.
const INNER_DEPTH=3;
const rmRecursive=s=>{
 // RM_RECURSIVE (/\brm\b[^;&|]*\s-(?:-recursive|[^-\s]*[rR])/) in time linear in s (carried from PR #2304, 1): that form
 // tried every rm to the end of its part between ;, & and |. The first rm of a part has the longest tail, so each part is
 // scanned once from it: to a separator (the next part) or to a recursive option (found).
 const RM=/\brm\b/g,TAIL=/[;&|]|\s-(?:-recursive|[^-\s]*[rR])/g;
 for(let at=0;;){
  RM.lastIndex=at;const m=RM.exec(s);if(!m)return false;
  TAIL.lastIndex=m.index+2;const t=TAIL.exec(s);if(!t)return false;
  if(t[0].length>1)return true;
  at=t.index+1;
 }
};
// The words of each command are tested at the entry too (ls | xargs r"m" -rf passed there): there the arguments of echo
// and printf stay data as before (their text is tested above).
const shellDeletes=(cw,data)=>shellCode(cw.map(w=>w.v)).some(code=>codeDeletes(code,1,data));
function codeDeletes(code,depth,data){
 if(depth===1&&rmRecursive(code))return true;
 if(!mayHold(HINT,code))return false;
 return commands(lex(code)).some(cmd=>{
  if(cmd.scope)return false;
  const seen={},cw=commandWords(cmd.words,null,seen);
  if(seen.unread&&launchDeletes(seen))return true;
  // printsOnly (src/bash-writes.mjs): a bare echo or printf as the first word (a wrapper's option may take a value that
  // looks like one: time -o echo rm -rf x)
  const k=(depth===1||data)&&printsOnly(cmd.words)?1:cmd.words.length;
  // The code a shell or eval receives is read below by its own words (innerCode), not as one text here; at the last
  // depth it is not read below, so there it stays in the text (and its unread code is tested by unread).
  const n=cw.length?name(cw[0]):'';
  const fed=depth<INNER_DEPTH?(n==='eval'?new Set(cw.slice(1).map(w=>w.v)):SHELL.test(n)?new Set(shellCode(cw.map(w=>w.v),cmd.redirs)):null):null;
  const runs=[...cmd.words.slice(0,k).filter(w=>!fed?.has(w.v)).map(w=>w.v),...cmd.words.slice(k).flatMap(w=>w.subs??[]),...cmd.redirs.map(r=>r.heredoc??r.target?.v??'')];
  if(rmRecursive(runs.join(' ')))return true;
  if(n==='rm'){
   const end=cw.findIndex(a=>a.v==='--');
   if((end<0?cw:cw.slice(0,end)).slice(1).some(a=>/^-[^-]*[rR]/.test(a.v)||a.v==='--recursive'))return true;
  }
  // #2186 (review M1) every other recursive deletion the shell runs (find -delete, find -exec rm, xargs rm, and the shells
  // they run in turn): its targets come from find or the input, so the text does not show them. It passed when only rm
  // was looked for (find . -exec sh -c 'find / -delete' \;).
  if(cw.length&&deletion(cw,data))return true;
  const inner=nestedCode(cmd,cw,seen);
  return depth>=INNER_DEPTH?inner.some(c=>HINT.test(unquoted(c))):inner.some(c=>codeDeletes(c,depth+1,data));
 });
}

// The code nested in a command, as every reading collects it: its substitutions and here-documents, the code of a
// shell or eval it runs, and the code of a launcher's option or words (seen of commandWords).
const nestedCode=(cmd,cw,seen)=>[...innerCode(cmd,cw),...seen.code??[]];
// Inspect the same substitutions and embedded shell commands for both link creation and deletion.
// #2186: the code is collected at every depth; the callers read it as commands only above INNER_DEPTH (unread below).
const innerCode=(cmd,cw)=>[...substitutionCode(cmd),...runCode(cmd,cw)];
// The substitutions of the words, redirection targets and unquoted here-documents (run by this shell).
const substitutionCode=cmd=>[...[...cmd.words,...cmd.redirs.map(r=>r.target).filter(Boolean)].flatMap(w=>w.subs??[]),
 ...cmd.redirs.filter(r=>r.heredoc!==undefined&&!r.quoted).flatMap(r=>substitutionsIn(r.heredoc))];
// The code that the command runs: a shell's code, eval's words, or the string that a program of the external-change
// guard's STRING_RUNNERS runs (flock -c, watch, su -c, runuser -c, script -c, trap: runnerCode, as the merge guard reads it).
function runCode(cmd,cw){
 const n=cw.length?name(cw[0]):'';
 if(SHELL.test(n))return shellCode(cw.map(w=>w.v),cmd.redirs);
 if(n==='eval')return [cw.slice(1).map(w=>w.v).join(' ')];
 if(runsString(n)){
  const vs=cw.map(w=>w.v),code=runnerCode(vs).filter(c=>c!==null);
  return code.length||!OTHER_USER.test(n)?code:userArgs(vs);
 }
 return [];
}
// su and runuser without -c. runuser -u user [--] command runs the command and its arguments (userArgv: the index of
// the command, read as a launcher's command in commandWords, -1 for another form). The words after -- of su (and of
// runuser without -u) are the arguments of the user's shell (su - root -- -c CODE: userArgs, the code it runs).
function userOptions(vs){
 let user=false,i=1,dashes=false;
 for(;i<vs.length;i++){
  const v=vs[i];
  if(v==='--'){i++;dashes=true;break;}
  if(/^-[A-Za-z]*c/.test(v)&&!v.startsWith('--')||/^--(?:command|session-command)(?:=|$)/.test(v))return null;
  if(/^-[A-Za-z]*u$/.test(v)||v==='--user')user=true;
  if(/^-[A-Za-z]*[sgGwu]$/.test(v)||/^--(?:shell|group|supp-group|whitelist-environment|user)$/.test(v)){i++;continue;}
  if(/^--user=/.test(v)){user=true;continue;}
  if(v.startsWith('-')&&v!=='-')continue;
  // a positional word: the command of runuser -u; the user (and a dash) of su
  if(user)break;
 }
 return {user,dashes,i};
}
function userArgv(vs){
 const o=userOptions(vs);
 return o?.user&&o.i<vs.length&&name({v:vs[0]})==='runuser'?o.i:-1;
}
function userArgs(vs){
 const o=userOptions(vs);
 if(!o||o.user||!o.dashes||o.i>=vs.length)return [];
 return shellCode(['sh',...vs.slice(o.i)],[]);
}
// su and runuser run their code as another user (su - and -l in that user's home): where it runs is not read
// (guess). trap runs its code later (at a signal or the exit): it is judged where it is written and again at the end
// of the command (checkDelete: the directory and the variables after the commands that follow it), except the
// variables that the shell expands in trap's word now (trap "rm -rf $T" EXIT: $T keeps the value it has now; a name
// also written where it expands later, "$T"'$T', is not one of them).
const OTHER_USER=/^(?:su|runuser)$/,LATER=/^trap$/;
function expandedNow(cw,code){
 const w=cw.find(x=>x.v===code);
 const names=(w?.exps??[]).map(e=>/^\$\{?([A-Za-z_]\w*)/.exec(w.v.slice(e.at??0))?.[1]).filter(Boolean);
 return new Set(names.filter(n=>(w.v.match(new RegExp(`\\$\\{?${n}(?!\\w)`,'g'))??[]).length===names.filter(x=>x===n).length));
}
// A relative target that names the place itself or above it, or every entry of it (., .., ../x, *, .*): where the place
// is not read (guess), it may be a root, the home or the working area's root.
const PLACE_ITSELF=v=>{const n=P.normalize(v),head=n.split('/')[0];return n==='.'||head==='..'||ALL_CHARS.test(head);};


// A script of package.json that a package manager runs (npm run NAME, npm test, pnpm run NAME, pnpm NAME, yarn NAME,
// yarn run NAME, bun run NAME, bun NAME, and the lifecycle scripts of npm install, ci, pack, publish…): {main, names,
// dir, args} or null. The manager reads the package.json nearest to the
// directory it runs in (dir: the shell's, or its static directory option: npm --prefix, pnpm -C/--dir, yarn and bun
// --cwd; '$' where that option's value is not static), and the words after the name are given to the script (npm run x
// -- ~ runs "x's script ~"). A form that runs the script of a package not known from the words (a workspace selector:
// npm -w/--workspace/--workspaces, pnpm -F/--filter/-r/--recursive/-w/--workspace-root, yarn workspace(s), bun
// --filter), an option that is not known (it may take the next word), or a word that is not as written gives null: what
// it runs is not read, and it is not refused for that alone (no package.json, no such script likewise).
// The lifecycle scripts that a manager runs for its own commands (npm's documentation of scripts: install, ci and the
// commands that install run the install and prepare scripts; rebuild the install scripts; pack and publish the pack and
// publish scripts; install-test those of install and then test), read as the scripts it runs.
const lifecycle=(install,rebuild,pack,publish,installTest)=>Object.fromEntries([
 ...install.split(' ').filter(Boolean).map(c=>[c,['preinstall','install','postinstall','prepublish','preprepare','prepare','postprepare']]),...rebuild.split(' ').filter(Boolean).map(c=>[c,['preinstall','install','postinstall','prepare']]),
 ...pack.split(' ').filter(Boolean).map(c=>[c,['prepack','prepare','postpack']]),...publish.split(' ').filter(Boolean).map(c=>[c,['prepublishOnly','prepack','prepare','postpack','prepublish','publish','postpublish']]),
 ...installTest.split(' ').filter(Boolean).map(c=>[c,[...['preinstall','install','postinstall','prepublish','preprepare','prepare','postprepare'],'pretest','test','posttest']])]);
const SCRIPT_PM={
 npm:{run:/^(?:run|run-script|rum|urn)$/,own:{test:'test',t:'test',tst:'test',start:'start',stop:'stop',restart:'restart'},
  fallback:{restart:['prerestart','prestop','stop','poststop','prestart','start','poststart','postrestart']},
  life:lifecycle('install i in ins inst insta instal isnt isntal isntall add ci clean-install ic install-clean isntall-clean','rebuild rb','pack','publish','install-test it install-ci-test cit'),
  dir:/^(?:-C|--prefix)$/,select:/^(?:-w|--workspace|-ws|--workspaces)(?:=|$)/,
  flag:/^(?:-s|-q|--silent|--quiet|--if-present|--ignore-scripts|--foreground-scripts|-d|-dd|-ddd|--loglevel=\w+)$/},
 pnpm:{run:/^(?:run|run-script)$/,own:{test:'test',t:'test',tst:'test',start:'start'},life:lifecycle('install i add','rebuild rb','pack','publish','install-test it'),dir:/^(?:-C|--dir)$/,
  select:/^(?:-F|--filter|-r|--recursive|-w|--workspace-root|--filter-prod)(?:=|$)/,
  flag:/^(?:-s|--silent|--if-present|--parallel|--stream|--sequential|--reporter=\w+|--shell-mode)$/,
  builtin:'add install i update up upgrade remove rm uninstall un link ln unlink import rebuild rb prune fetch install-test it patch patch-commit patch-remove audit list ls outdated why licenses exec dlx create init publish pack env setup store server root bin config c cache doctor deploy approve-builds self-update help recursive multi m catalog x'},
 yarn:{run:/^run$/,own:{test:'test',start:'start'},bare:'install',life:lifecycle('install add','rebuild','pack','publish',''),dir:/^--cwd$/,select:/^(?:workspace|workspaces)$/,flag:/^(?:-s|--silent)$/,
  builtin:'add install remove up upgrade upgrade-interactive dlx exec workspace workspaces info why init pack publish npm config cache bin set plugin version link unlink node constraints dedupe explain rebuild patch patch-commit unplug search stage login logout list outdated global generate-lock-entry import licenses owner tag team check autoclean audit create policies help'},
 bun:{run:/^run$/,own:{},life:lifecycle('install i add a','','pack','publish',''),dir:/^--cwd$/,select:/^(?:-F|--filter|--workspaces)(?:=|$)/,flag:/^(?:--silent|--if-present|--bun|-b)$/,
  builtin:'install i add a remove rm update upgrade link unlink pm x exec create init build test outdated publish patch patch-commit audit info why repl run c completions help'},
};
function scriptRun(cw,at,command){
 // a manager named by its path (/opt/homebrew/bin/npm) or a version (pnpm@9), or started by corepack, is that manager
 if(cw.length>1&&toolName(cw[0])==='corepack')return scriptRun(cw.slice(1),at,command);
 const n=cw.length?toolName(cw[0]):'',pm=Object.hasOwn(SCRIPT_PM,n)?SCRIPT_PM[n]:undefined;
 if(!pm)return null;
 let dir=at,i=1;
 const literal=w=>oneWord(w)&&!w.expand&&!w.v.startsWith('~');
 // a directory option (its value, or not static: '$'); false for a word that is not one
 const dirOption=(w,next)=>{
  if(pm.dir.test(w.v)){const d=next();dir=d&&literal(d)?(dir===null&&!P.isAbsolute(d.v)?null:absolute(d.v,dir??'/')):'$';return true;}
  const g=/^(--prefix|--dir|--cwd|-C)=?(.+)$/s.exec(w.v);
  if(g&&(w.v.includes('=')||g[1]==='-C')&&pm.dir.test(g[1])){dir=dir===null&&!P.isAbsolute(g[2])?null:absolute(g[2],dir??'/');return true;}
  return false;
 };
 // the manager's options before the subcommand, and before the name after run (bun run --cwd d x): true at a word
 // that is not an option, 'end' at the end of the words, false for a form not read
 const options=()=>{
  for(;i<cw.length;i++){
   const w=cw[i];
   if(!literal(w)||pm.select.test(w.v))return false;
   if(dirOption(w,()=>cw[++i]))continue;
   if(pm.flag.test(w.v))continue;
   if(w.v.startsWith('-'))return false;
   return true;
  }
  return 'end';
 };
 const o=options();
 if(!o)return null;
 // the scripts the manager runs: a script that is named, or the lifecycle scripts of its own command (npm install runs
 // preinstall, install, postinstall and prepare; a bare yarn installs)
 const sub=o===true?cw[i].v:pm.bare;
 let names,main,from;
 if(sub===undefined)return null;
 if(o===true&&pm.run.test(sub)){i++;if(options()!==true||!literal(cw[i]))return null;main=cw[i].v;names=[`pre${main}`,main,`post${main}`];from=i+1;}
 else if(Object.hasOwn(pm.life,sub)){names=pm.life[sub];main=null;from=i+1;}
 else if(Object.hasOwn(pm.own,sub)){main=pm.own[sub];names=[`pre${main}`,main,`post${main}`];from=i+1;}
 else if(pm.builtin&&!pm.builtin.split(' ').includes(sub)&&/^[\w:.@/-]+$/.test(sub)){main=sub;names=[`pre${main}`,main,`post${main}`];from=i+1;}
 else return null;
 // npm reads its own options after the name too, up to a -- (npm run x -w a runs the script of the workspace a; npm run
 // x --prefix d runs the script of d)
 const rest=cw.slice(from),dash=rest.findIndex(w=>w.v==='--');
 if(n==='npm'){
  const own=dash<0?rest:rest.slice(0,dash);
  for(let j=0;j<own.length;j++){if(pm.select.test(own[j].v))return null;dirOption(own[j],()=>own[++j]);}
 }
 if(dir===null||dir==='$')return null;
 // --ignore-scripts: no lifecycle script runs, nor the pre and post scripts of a named one; a global install runs none
 // of the project's
 // (npm reads true or false after a Boolean option as its value: --ignore-scripts false runs them; a global install
 // without a package, or of a local directory, installs the package here and runs its scripts)
 const words=cw.slice(1,from+(dash<0?rest.length:dash)).map(w=>w.v);
 const ig=words.findIndex(v=>v==='--ignore-scripts'||v==='--ignore-scripts=true');
 const fb=words.includes('--ignore-scripts=false')||ig>=0&&words[ig]==='--ignore-scripts'&&words[ig+1]==='false';
 if(ig>=0&&!fb){if(main===null)return null;names=[main];}
 const pkgs=rest.slice(0,dash<0?rest.length:dash).map(w=>w.v).filter(v=>!v.startsWith('-')&&!/^(?:true|false)$/.test(v));
 if(main===null&&words.some(v=>/^(?:-g|--global|--location=global)$/.test(v))&&pkgs.length&&!pkgs.some(v=>/^(?:\.{1,2}(?:\/|$)|\/|~|file:)/.test(v)))return null;
 const args=n==='npm'&&dash>=0?rest.filter((w,j)=>j!==dash):rest;
 if(args.some(w=>w.start===undefined))return null;
 return {main,names,fallback:ig>=0&&!fb?undefined:pm.fallback?.[sub],dir:strip(P.normalize(dir)),args:main===null?'':args.map(w=>command.slice(w.start,w.adjacent)).join(' ')};
}
// The scripts that a script run runs, from the nearest package.json: [[code, dir]] (the arguments after the script that
// is named), [] where none is read (no package.json, not JSON, none of those scripts).
function scriptCodes(run){
 for(let d=run.dir;;d=P.dirname(d)){
  let text=null;try{text=fs.readFileSync(P.join(d,'package.json'),'utf8');}catch{/* not here */}
  if(text!==null){
   let scripts;try{scripts=JSON.parse(text)?.scripts;}catch{return [];}
   if(!scripts||typeof scripts!=='object')return [];
   // npm restart without a restart script runs stop and start
   const names=run.fallback&&!Object.hasOwn(scripts,run.main)?run.fallback:run.names;
   return [...new Set(names)].filter(k=>Object.hasOwn(scripts,k)&&typeof scripts[k]==='string')
    .map(k=>[k===run.main&&run.args?`${scripts[k]} ${run.args}`:scripts[k],d]);
  }
  if(d==='/'||P.dirname(d)===d)return [];
 }
}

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
 * ctx.cwd null: the directory is not known (code run after a cd that is not static). */
export function checkDelete(command,ctx,depth=0,vars=new Map()){
 if(typeof command!=='string'||!mayHold(HINT,command)&&!mayHold(RUNS,command))return null;
 let base=ctx.cwd,traps;const scopes=[];
 // the refusal of trap codes run now, in base, with the variables now except those its word
 // expanded when it ran
 const laterTraps=list=>{
  if(depth<INNER_DEPTH)for(const t of list){
   const end=new Map(vars);for(const n of t.now){if(t.vars.has(n))end.set(n,t.vars.get(n));else end.delete(n);}
   const r=checkDelete(t.code,{...ctx,cwd:base},depth+1,end);
   if(r)return r;
  }
  return null;
 };
 const list=commands(lex(command));
 for(const cmd of list){
  if(cmd.scope==='('){scopes.push([base,traps?.length??0]);continue;}
  // A trap set in a subshell runs when that subshell ends: judged in its directory before the scope closes.
  if(cmd.scope===')'){
   if(!scopes.length)continue;
   const [b,n]=scopes.pop(),r=laterTraps(traps?.splice(n)??[]);
   if(r)return r;
   base=b;continue;
  }
  const seen={},cw=commandWords(cmd.words,true,seen);
  if(seen.unread&&launchDeletes(seen)){
   // the substitutions run in this shell (base) and are read as such; the launcher's words are read for a root written in
   // them (any quoted word may be code there)
   if(depth<INNER_DEPTH)for(const code of substitutionCode(cmd)){const r=checkDelete(code,{...ctx,cwd:base},depth+1,new Map(vars));if(r)return r;}
   const r=writtenRoot(cmd.words,cmd.redirs,ctx,depth,{all:true});if(r)return r;continue;
  }
  // the other readings of a wrapper whose option is not known (sudo --x y rm -rf ~): refused where one of them is
  for(const alt of seen.alts??[]){
   if(!alt.length||depth>=INNER_DEPTH)continue;
   const r=checkDelete(command.slice(alt[0].start,alt.at(-1).adjacent),{...ctx,cwd:base},depth+1,new Map(vars));
   if(r?.decision==='deny')return r;
  }
  // The directory of this command: a launcher's option moves it (mise exec --cd d, uv run --directory d); one not known
  // ('$') or more than one is not known.
  const d=seen.dirs??[],at=!d.length?base:d.length>1||d[0]==='$'||base===null&&!P.isAbsolute(d[0])?null:absolute(d[0],base);
  // The substitutions in the command's words, redirections and here-documents run in this shell (base); the code that the
  // started program runs (a shell's code, a launcher's joined words) runs in its directory (at).
  const inner=[...substitutionCode(cmd).map(code=>[code,base]),...runCode(cmd,cw).map(code=>{
    if(!cw.length)return [code,at];
    if(OTHER_USER.test(name(cw[0])))return [code,at,{guess:{by:name(cw[0])}}];
    if(LATER.test(name(cw[0])))(traps??=[]).push({code,now:expandedNow(cw,code),vars:new Map(vars)});
    return [code,at];
   }),
   ...(seen.code??[]).map(code=>[code,at])];
  // below the bound the code is not read (#2681: it refuses nothing)
  if(depth<INNER_DEPTH)for(const [code,cwd,extra] of inner){
   const r=checkDelete(code,{...ctx,cwd,roots:ctx.roots,...extra},depth+1,new Map(vars));
   if(r)return r;
  }
  else for(const [code,cwd] of inner){const r=writtenRootIn(code,ctx,0,{at:cwd});if(r)return r;}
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
  // A script of package.json that the command runs is judged as the code written there, in the package's directory
  // (a new shell: the variables of this command are not its own; the inherited ones only where it is plain)
  // The command that find -exec or xargs runs (its words to the terminator of the action) is read as code of its own in
  // fed mode (ctx.fed): there a script run is judged by its scripts (also behind a cd, a shell or another find or xargs in
  // that code), and one whose script deletes is refused, for its targets come from find or the input (deletions written
  // there are judged by deletion() of find and xargs as before). -execdir and -okdir run it in the directory of each
  // entry found, which the text does not show (cwd null: a script run there is refused, as its package is not known).
  if(n==='find'||n==='xargs'||FD_NAMES.has(n)||PARALLELS.has(n)){
   const fx=FD_NAMES.has(n)?fdExec(cw):null,pc=PARALLELS.has(n)?parallelRange(cw):null;
   // (the words after find are sliced once: a slice for each action made a find of many actions quadratic, review 013)
   const rest=cw.slice(1);
   const acts=pc?[{c:cw.slice(pc.from,pc.to),dir:false}]:FD_NAMES.has(n)?(fx?[{c:cw.slice(fx.x+1,fx.e),dir:false}]:[]):n==='xargs'?[{c:xargsCommand(rest),dir:false}]:findRuns(cw,rest);
   // (to WRITTEN_DEPTH: a find nested in the actions of finds is read once at each level, so the levels are bounded too)
   if(depth<WRITTEN_DEPTH)for(const {c,dir} of acts){
    if(!c.length||c.some(w=>w.start===undefined))continue;
    const r=checkDelete(command.slice(c[0].start,c.at(-1).adjacent),{...ctx,cwd:dir?null:at,fed:true},depth+1,new Map(vars));
    if(r)return r;
   }
  }
  const run=scriptRun(cw,at,command);
  if(run)for(const [code,dir] of scriptCodes(run)){
   // A script is a file, not code nested in the command: a script that another one runs is read at the same depth, once
   // for each package directory, name and arguments (ctx.scripts: the chain of scripts ends, a loop a: npm run a too),
   const key=`${dir}\0${code}`;
   if((ctx.scripts??=new Set()).has(key))continue;
   ctx.scripts.add(key);
   const r=checkDelete(code,{...ctx,cwd:dir,inherited:plainCommand(code)?ctx.inherited:new Map()},depth,new Map());
   if(r)return r;
  }
  // a command that find -exec or xargs runs (fed), or one whose targets come from its input (hidden): only a root written
  // in its words is read
  if(ctx.fed){const r=writtenRoot(cw,[],ctx,depth,{at});if(r)return r;continue;}
  const del=deletion(cw,ctx.data);
  if(!del)continue;
  if(del.hidden){const r=writtenRoot(cw,cmd.redirs,ctx,depth,{at});if(r)return r;continue;}
  if(del.root)return deny(del.root);
  // -H follows only the starting point. -L and -follow can leave it via any descendant.
  for(const t of [...del.targets,...(del.extra??[])]){
   const selective=del.selective&&!del.extra?.includes(t);
   const r=expand(t,vars,ctx);
   if(r.otherHome)return deny(`対象 ${t.v} は、他の利用者のhomeそのものを指す`);
   if(r.unknown)continue;
   // X='.g*'; rm -r "$X" does not expand a partial glob. Keep the original whole-directory
   // and symlink checks on the expanded value, including for quoted variables.
   const variable=t.expand&&t.globs?.length===0&&/^\$(?:\{(\w+)\}|(\w+))$/.exec(t.v);
   const quotedAssignment=variable&&vars.get(variable[1]??variable[2])?.fixed;
   for(const v of r.values){
    // where the place is not read (env -C "$D", sudo -i, su -c), a relative target is judged in the shell's directory,
    // and one that names the place itself (., .., *) is refused: it may be a root, the home or the working area's root
    if((seen.guessAt??ctx.guess)&&!P.isAbsolute(v)&&PLACE_ITSELF(v)||!P.isAbsolute(v)&&at===null)continue;
    const raw=absolute(v,at),abs=strip(P.normalize(raw));
    // From an inherited $HOME: home itself, an entry right under it or a path outside it stays refused as before (#2186);
    // a deeper path (a cache such as $HOME/.npm/_cacache) is judged as the same absolute path.
    // (a script's code: the same, read as home: a refusal that is not only for a value not read)
    if(r.home&&!(under(abs,r.home)&&P.dirname(abs)!==r.home))return deny(`対象 ${t.v} は、引き継いだ$HOME（${r.home}）そのもの・直下・外を指す`);
    // rm unlinks a final symlink itself. find -H/-L also traverses a link at the starting path.
    const patterns=r.brace||!P.isAbsolute(v)&&GLOB.test(at)?undefined:pathPatterns(t);
    const resolved=resolvedTarget(raw,del.follow&&!del.extra.includes(t),patterns);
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
 // The code of a trap runs later: judged again in the directory and with the variables at the end of the command (the
 // variables that trap's word expanded when it ran keep those values).
 const last=laterTraps(traps??[]);
 if(last)return last;
 return null;
}
// #2681 (the coordinator's decision, comment 8290078809): a form or a value that is not read (a target from a variable
// not known, a launcher's words, a place not known, nesting too deep, a dialect) refuses nothing and does not stop the
// reading, so a deletion read after it (rm -rf "$X"/a; rm -rf /) is still refused. Only a target read as home, root, a
// system or temporary root, the root of a repository or its .git is refused (delete.root).
// #2681 review (H1, M1): a form that is not read whole (a launcher's words not read, the command find -exec, xargs or
// parallel run, code past the nesting bound) still holds a recursive deletion whose target is written in the text as a
// root: every rm, find or deletion tool among its words is judged by its written targets (absolute, or relative to a
// directory the text fixes: `cd / && rm -rf *`); a value from a variable not known, a relative path in a place not known,
// a range brace stays not read and passes. The code it runs is read the same way: its substitutions, the code of a shell
// or eval among its words (sh -c, eval), the words parallel joins as code, and, for a launcher not read whole
// (opts.all), every quoted word (which option takes code is not known there: mise exec -qc 'rm -rf /'). A quoted word
// that a program only reads (xargs grep 'rm -rf ~') is data. So `pkexec rm -rf /`, `ls | xargs rm -rf /`, `find . -exec
// find / -delete \;` and `eval eval eval eval rm -rf ~` are refused, as a root written directly is.
const WRITTEN_DEPTH=8;
function writtenRoot(words,redirs,ctx,depth=0,opts={}){
 if(depth>WRITTEN_DEPTH)return null;
 const at=typeof opts.at==='string'?opts.at:null;
 // the first deletion tool and the first shell, eval or parallel of the command take the words after them as their own
 // arguments or code, so each is read once (linear in the words: rm rm rm … is one rm)
 const codes=[];let del0=false,code0=false,find0=false;
 for(let i=0;i<words.length;i++){
  const w=words[i],n=name(w);
  if(!del0&&(n==='rm'||n==='find'||n==='shx'||isTool(w))){
   del0=true;
   const del=deletion(words.slice(i));
   if(del?.root)return deny(del.root);
   for(const t of [...del?.targets??[],...del?.extra??[]]){
    const r=expand(t,new Map(),ctx);
    if(r.otherHome)return deny(`対象 ${t.v} は、他の利用者のhomeそのものを指す`);
    if(r.unknown)continue;
    for(const v of r.values){
     if(!P.isAbsolute(v)&&at===null)continue;
     // a selective find (-name, -empty) is judged as written directly: an entry below its starting point (review 004 N2)
     const selective=del.selective&&!del.extra?.includes(t);
     const abs=strip(P.normalize(absolute(v,at)));
     // from the root of a repository (or above), a -name test also reaches into .git, as written directly (review 005 M1)
     if(selective&&del.names?.some(([test,pattern])=>matchesGitName(test,pattern))&&ctx.roots.some(root=>abs===root||under(root,abs)))
      return deny(`対象 ${t.v} は、repositoryの根からの-nameで、.gitの中の名前（objects・refs・logs・*.pack等）も選ぶ`);
     const check=judgePath(abs,ctx,{selective,patterns:r.brace||!P.isAbsolute(v)?undefined:pathPatterns(t)});
     if(check)return deny(`対象 ${t.v} は、${check.why}`);
    }
   }
  }
  codes.push(...w.subs??[]);
  // the commands of find's -exec actions (to their terminator), each read as a command of its own (review 006 H1)
  if(n==='find'&&!find0){
   find0=true;
   for(let j=i+1;j<words.length;j++){
    if(!['-exec','-execdir','-ok','-okdir'].includes(words[j].v))continue;
    let e=j+1;while(e<words.length&&words[e].v!==';'&&!(words[e].v==='+'&&words[e-1]?.v==='{}'))e++;
    // without a terminator find fails before it runs any action (review 017)
    if(e>=words.length)break;
    const r=writtenRoot(words.slice(j+1,e),[],ctx,depth+1,{all:opts.all});if(r)return r;
    j=e;
   }
  }
  // a launcher not read whole (opts.all): every quoted word may be code, at every depth (review 006 M2)
  if(opts.all&&/\s/.test(w.v))codes.push(w.v,...(/^-[^=\s]*=/.test(w.v)?[w.v.slice(w.v.indexOf('=')+1)]:[]));
  if(code0)continue;
  if(SHELL.test(n)){code0=true;codes.push(...shellCode(words.slice(i).map(x=>x.v)));}
  else if(n==='eval'){code0=true;codes.push(words.slice(i+1).map(x=>x.v).join(' '));}
  else if(PARALLELS.has(n)&&(code0=true))codes.push(...words.slice(i+1).filter(x=>/\s/.test(x.v)).map(x=>x.v),words.slice(i+1).filter(x=>!PARALLEL_ITEMS.has(x.v)).map(x=>x.v).join(' '));
 }
 const shell=words.some(w=>SHELL.test(name(w)));
 for(const r of redirs??[])codes.push(...r.target?.subs??[],...shell&&r.heredoc!==undefined?[r.heredoc]:[]);
 // each code once (a quoted word is also the code of the shell before it)
 for(const code of new Set(codes)){const r=writtenRootIn(code,ctx,depth+1,{all:opts.all});if(r)return r;}
 return null;
}
// the commands of code read for a root written in them; a literal absolute cd fixes the directory of the later ones
function writtenRootIn(code,ctx,depth=0,opts={}){
 if(typeof code!=='string'||depth>WRITTEN_DEPTH||!mayHold(HINT,code))return null;
 let at=typeof opts.at==='string'?opts.at:null;
 for(const cmd of commands(lex(code))){
  if(cmd.scope)continue;
  const w=cmd.words;
  if(w.length&&(name(w[0])==='cd'||name(w[0])==='pushd')){const d=w[1];at=d&&!d.expand&&P.isAbsolute(d.v)&&w.length===2?strip(P.normalize(d.v)):d&&!d.expand&&at!==null&&w.length===2&&!d.v.startsWith('-')?strip(P.normalize(absolute(d.v,at))):null;continue;}
  const r=writtenRoot(w,cmd.redirs,ctx,depth,{...opts,at});if(r)return r;
 }
 return null;
}
function deny(why){return guided('deny','delete.root',`ASCの削除の拒否：${why}。${howOf('delete.root')}`);}

/** #2681 review (M1 of part 3): the words given past the bounds to code that is not read are not judged one by one;
 * a recursive deletion written among them with a root as its target is still refused (the text as written, its quoted
 * code words and substitutions). */
export function writtenRootDecision(input,text,options={}){
 if(typeof text!=='string'||!mayHold(HINT,text))return null;
 // the words are given to code that is not read, so each quoted word may be code (as for a launcher not read whole)
 return writtenRootIn(text,contextOf(input,options),0,{all:true});
}
/** The hook decision on a tool call: null for anything but a recursive deletion in a Bash command. */
export function deleteDecision(input,options={}){
 if(input?.tool_name!=='Bash')return null;
 const command=input.tool_input?.command;
 if(typeof command!=='string'||!mayHold(HINT,command)&&!mayHold(RUNS,command))return null;
 const ctx=contextOf(input,options);
 if(!plainCommand(command))ctx.inherited=new Map();
 // #2295: the arguments of echo and printf below a shell's code (codeDeletes) are data only in a Bash command of the
 // permitted form whose output nothing reads (printData, src/bash-writes.mjs); any other command is read as before
 ctx.data=printData(command)?.sealed===true;
 // a script file's code: $HOME and $TMPDIR are those the script inherits (read from the hook's environment as for a plain
 // command), so "$HOME" is read as home; the code is still read as written (its assignments, cd, functions)
 if(ctx.script)ctx.inherited=contextOf(input,{...options,script:undefined}).inherited;
 // a script file's code: the literal words of its call are its arguments ($1 …); one not given, or a call whose words
 // are not literal, stays a value not known (rm -rf "$1" run with no words deletes nothing: not read as the cwd)
 const vars=new Map();
 if(ctx.script&&Array.isArray(options.script.args))options.script.args.slice(0,9).forEach((v,i)=>{if(v!=='')vars.set(String(i+1),{values:[v]});});
 const d=checkDelete(command,ctx,0,vars);
 return d;
}
