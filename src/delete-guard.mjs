/** #2075: the decision of the PreToolUse hook on a recursive deletion in a Bash command (rm -r, find -delete, find -exec
 * rm, xargs rm -r). It refuses (deny) one that cannot be read as an explicit path (a variable not assigned in the same
 * command, a command substitution, a relative path after a cd that is not static, targets given by xargs) or that is a
 * root (/, home, /tmp, /var/tmp, the OS user temp directory, its contents, the repository root, .git), and asks for one
 * outside the working areas (the repository, the Claude project directory, sub-directories of /tmp, /var/tmp and the user
 * temp directory). The reasons tell the Agent how to go on. It reads the command text lexically (src/bash-writes.mjs;
 * here-document bodies and quoted words of other commands are data), locates `.git`, resolves existing symlinks and reads package.json:
 * no process, no network. The deletion tools rimraf, del, del-cli and shx rm are read as rm -r (TOOLS), and a script of
 * package.json that a package manager runs (npm run x, pnpm x, yarn x, bun run x) is read from that package.json and
 * judged as its code (scriptRun). A command without one of these names and without a quote or a backslash gives null
 * before lexing. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {lex,substitutionsIn,shellCode,mayHold,printsOnly,printData,unquoted,dialectIn,dialectHolds} from './bash-writes.mjs';
import {guided,howOf} from './write-guidance.mjs';
import {launchStarts,launchDirs,launchPlace,launchCodes,commandReadings,envSplitCode,runnerCode,runnerArgv,runsString} from './external-change-guard.mjs';

const P=path.posix;
// A Bash command without one of these words cannot delete recursively (checked before lexing). #2295: the lexed words
// decide; a quote or a backslash may join one (r'm', r\m, "rm", $'rm', a line continuation), so such a text is lexed
// (mayHold, the same test as src/external-change-guard.mjs).
// The deletion tools (TOOLS below: rimraf, del, del-cli, shx rm) are named here too.
const HINT=/\b(?:rm|find|xargs|rimraf|del|del-cli|shx)\b/,LINKS=/\b(?:ln|cp|mv)\b/;
// A command that names a package manager may run a script of package.json (scriptRun): it is lexed too, at the entry only
// (code below the bound of the reading that names one is refused only where a script it runs deletes: deepScriptDeletes).
const RUNS=/\b(?:npm|pnpm|yarn|bun)\b/;
// A shell keyword is not looked up by path (/x/if is a command named if).
const KEYWORDS=new Set(['!','{','}','do','then','else','elif','if','while','until']);
// #2295 (carried from PR #2304, 4): zsh's precommand modifiers noglob, nocorrect and - run the next word as the command
// (bash has no such command); a cd after one is read as not known (commandWords: it runs cd in zsh, not in bash).
const WRAPPERS=new Set(['sudo','doas','command','builtin','exec','nohup','nice','time','env','timeout','noglob','nocorrect','-','!','{','}','do','then','else','elif','if','while','until']);
// The options of the wrappers are read with the external-change guard's getopt tables (commandReadings, WRAPPER_OPTIONS
// of src/external-change-guard.mjs: long options, a value in the next word or after =, the options that move the place
// such as env -C and sudo -D), as the commit guard reads them, not with a table of this guard (wrapperReading).
// xargs and the package runners are read here (deletion, LAUNCHERS), so the shared reading stops at them.
const OWN_READING=new Set(['xargs','npx','bunx','pnpx']);
const SHELL=/^(?:ba|z|da|k)?sh$/;
// System directories whose removal (or of their contents) is never a cleanup.
const SYSTEM=['/','/tmp','/private/tmp','/var/tmp','/private/var/tmp','/var','/private/var','/private','/var/folders','/private/var/folders',
 '/Users','/home','/root','/Volumes','/System','/Library','/Applications','/usr','/etc','/opt','/bin','/sbin','/lib','/lib64','/dev','/proc','/sys','/boot','/mnt','/srv','/nix'];
// macOS per-user directories: /var/folders/xx, /var/folders/xx/yyyy and its T (temp), C (cache), 0 and X.
const MAC_USER=/^(?:\/private)?\/var\/folders(?:\/[^/]+){1,2}(?:\/[TC0X])?$/;
// An entry of a macOS user temp directory (also of another user's session than the hook's own TMPDIR).
const MAC_TEMP_ENTRY=/^(?:\/private)?\/var\/folders\/[^/]+\/[^/]+\/T\/./;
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

/** {level: 'deny'|'ask', why} or null for one target path (absolute, normalised; a whole-directory glob is cut off). */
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
   return {level:'ask',why:`${what}はrepositoryの.gitか親の中を指し得る`};
  }
 }
 const target=selective&&!contents?`${base}/x`:base;
 if(ctx.roots.some(r=>under(target,`${r}/.git`)))return {level:'ask',why:`${what}は.gitの中である`};
 const areas=[...ctx.roots,...TEMP_AREAS,...ctx.temps];
 if(areas.some(a=>under(target,a))||MAC_TEMP_ENTRY.test(target))return null;
 return {level:'ask',why:`${what}は作業場所（repository・/tmp・/var/tmp・利用者用一時dirの中）の外である`};
}

// The values a word can take: {values: [string]} or {unknown: reason}. vars: name -> {values} | {fresh: true} | {unknown}.
function expand(w,vars,ctx){
 const text=w.v;
 // Brace expansion ({a,b}, {1..3}; not ${…}) gives other paths than the text: read as not static. A quoted brace is
 // refused too (the lexer drops quotes), which is rare in a deletion target.
 if(/(?:^|[^$])\{[^{}]*(?:,|\.\.)[^{}]*\}/.test(text))return {unknown:`brace展開 ${text} を使う`};
 if(/^~[^/]/.test(text))return {unknown:`他の利用者のhome ${text.split('/')[0]} を使う`};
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
   // An inherited $TMPDIR or $HOME (#2186). A target from $HOME is asked at the least (checkDelete): it is not judged
   // a working area even inside a repository.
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
// Inspect only candidate parents, never descending through a link. ** may match zero or more directories.
// Bound the work even with repeated ** or a very large tree. An incomplete scan calls for confirmation.
function uncertainGlob(dir,parts,glob){
 const pending=[[dir,0]];
 let budget=GLOB_BUDGET;
 try{
  while(pending.length){
   const [base,i]=pending.pop(),pattern=glob[i],part=parts[i];
   if(!part)continue;
   if(--budget<0||part==='..')return true;
   if(!GLOB.test(pattern)){
    const next=P.join(base,part),st=fs.lstatSync(next,{throwIfNoEntry:false});
    if(st?.isSymbolicLink())return true;
    if(st?.isDirectory())pending.push([next,i+1]);
    continue;
   }
   if(pattern==='**')pending.push([base,i+1]);
   const entries=fs.opendirSync(base);
   try{
    for(let e;(e=entries.readSync());){
     if(--budget<0)return true;
     if(e.name.startsWith('.')&&!part.startsWith('.'))continue;
     if(!e.isSymbolicLink()&&!e.isDirectory())continue;
     if(pattern!=='*'&&pattern!=='**'&&!globMatches('-name',pattern,[e.name]))continue;
     if(e.isSymbolicLink())return true;
     if(e.isDirectory())pending.push([P.join(base,e.name),pattern==='**'?i:i+1]);
    }
   }finally{entries.closeSync();}
  }
  return false;
 }catch{return true;}
}
function resolvedTarget(raw,follow,patterns){
 const parts=raw.split('/'),glob=patterns?.(parts)??parts,leaf=follow?'':parts.pop();
 let dir='/',missing=false,why=null;
 for(const [i,part] of parts.entries()){
  if(!part||part==='.')continue;
  if(part==='..'){dir=P.dirname(dir);missing=false;continue;}
  if(GLOB.test(glob[i])){
   const parents=parts.slice(i).filter(Boolean);
   const parentGlobs=glob.slice(i,parts.length).filter((_,j)=>parts[i+j]);
   if(!missing&&uncertainGlob(dir,parents,parentGlobs))why='親のglobがsymlinkを経由しないと確認できない';
   return {real:P.join(dir,...parents,leaf),why};
  }
  const next=P.join(dir,part);
  try{
   const st=fs.lstatSync(next,{throwIfNoEntry:false});
   missing=!st;
   dir=st?.isSymbolicLink()?fs.realpathSync.native(next):next;
  }catch(e){
   // A dangling or cyclic link is unresolvable. An I/O or permission failure is a hook failure.
   if(['ENOENT','ELOOP','ENOTDIR'].includes(e.code))return null;
   return {real:null,why:'実際のpathを読み取れない'};
  }
 }
 return {real:P.join(dir,leaf),why};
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
function commandWords(words,links,seen={}){
 let k=0,launches=0;
 for(;;){
  while(k<words.length&&/^[A-Za-z_]\w*=/.test(words[k].v))k++;
  const w=words[k];if(!w)return [];
  // The lexer also marks [[ ... ]] and (( ... )) as expansions, but their command is known.
  const unknown=w.expand&&!w.v.startsWith('[[')&&!w.v.startsWith('((');
  if(links&&(unknown||/^(?:for|while|until|select|function)$/.test(w.v))){
   links.unordered=true;
   // Without (), the first command in "function name { ...; }" shares the header's words.
   if(w.v==='function'&&words[k+2]?.v==='{'){k+=2;continue;}
  }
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
function launchDeletes(seen){
 const ws=seen.unread,code=i=>codeDeletes(ws.slice(i).map(w=>w.v).join(' '),1,false);
 return ws.some((w,i)=>i>0&&(/^(?:rm|find|xargs|shx)$/.test(name(w))||isTool(w)||codeDeletes(w.v,1,false)||(SHELL.test(name(w))||name(w)==='eval')&&code(i)))||seen.unreadJoin===true&&code(1);
}
// The refusals behind a launcher. The way they name passes at once: the command without the launcher (written in the
// shell's directory), or its targets as absolute paths in the working areas; dropping only an option (pnpm -r, --filter,
// -C) would change what is deleted, so it is not named.
const UNREAD_LAUNCH=seen=>seen.unreadAt?.place==='root'
 ?`起動役 ${seen.unreadAt.label} は命令を別のroot・host・利用者で動かすため、後ろの削除の対象を確かめられない（起動役を外し、このshellの命令として、作業場所の中の絶対pathで書く）`
 :`起動役 ${seen.unreadAt?.label??seen.unread[0].v} の語を読み切れない（知らないoption・静的に読めない語・命令の始まりが1つに決まらない）ため、後ろの削除の命令を読めない（起動役を外し、このshellの命令として、対象を作業場所の中の絶対pathで書く。複数のdir・packageで動かす形なら、それぞれの対象を並べる）`;
// A relative target behind a launcher whose directory is not known (u: seen.unknownAt, or ctx.launcher for the code it
// runs; direct: the command without the launcher, as written).
const UNKNOWN_AT=(t,u)=>u.dir
 ?`起動役 ${u.by} のdirの指定が静的に決まらないため、相対path ${t} の場所が分からない（作業場所の中の絶対pathで書く）`
 :`起動役 ${u.by} は命令を動かすdirを確かめられないため、相対path ${t} の場所が分からない（起動役を外して \`${u.direct}\` と書くか、作業場所の中の絶対pathで書く）`;
// The index of the last word that the find primary at j takes as its operands (its -exec command to the terminator, the
// value of a test), or j for a primary without them. Without a terminator find fails, so nothing is skipped.
function skipOperands(args,j){
 if(['-exec','-execdir','-ok','-okdir'].includes(args[j].v)){
  const end=args.findIndex((a,k)=>k>j&&(a.v===';'||a.v==='+'&&args[k-1].v==='{}'));
  return end>=0?end:j;
 }
 if(args[j].v==='-fprintf')return j+2;
 if(/^-(?:i?(?:name|path|wholename|regex|lname)|[ac]?newer|newer[A-Za-z]{2}|printf|fprint0?|fls|samefile)$/.test(args[j].v))return j+1;
 return j;
}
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
const PARALLEL_HIDDEN='parallelで動かす命令の対象はcommandの文字から分からない';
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
 if(!args.slice(0,i).some(a=>/^(?:-q|--quote)$/.test(a.v))&&[...cmd,...items].some(a=>!/^[\w@%+=:,.\/-]+$/.test(a.v)))return {hidden:true};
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
function deletion(cw,data=false){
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
   if(mayHold(HINT,t))return {hidden:PARALLEL_HIDDEN};
   if(!RUNS.test(t))return null;
   // the script is named in the command itself (scriptRun reads a name there, not a bare install), and no item may
   // become an option of the manager (parallel npm test ::: --prefix=sub: review 004 M1)
   let run=null;try{run=!c.unknown&&!c.empty&&c.cmd?scriptRun(c.cmd,'/',''):null;}catch{run=null;}
   const items=cw.slice(cw.findIndex((a,j)=>j>0&&PARALLEL_ITEMS.has(a.v))+1);
   const named=run&&typeof run.main==='string'&&run.main!==''&&c.cmd.every(a=>/^[\w@%+=:,.\/-]+$/.test(a.v))&&!items.some(a=>a.v.startsWith('-'));
   return named?null:{hidden:PARALLEL_HIDDEN};
  }
  return deletion(c.words,data);
 }
 if(FD_NAMES.has(n)){
  const c=fdAsFind(cw);
  if(!c)return null;
  if(c.hidden)return mayHold(HINT,cw.slice(1).map(a=>a.v).join(' '))?{hidden:'fd -xで動かす命令の対象はcommandの文字から分からない'}:null;
  return deletion(c.words,data);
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
  return deletion([{...args[i],v:'rm'},...args.slice(i+1).map(globbed)],data);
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
  const acts=args.flatMap((a,i)=>{
   if(!['-exec','-execdir','-ok','-okdir'].includes(a.v))return [];
   const end=skipOperands(args,i),seen={};
   return [{c:commandWords(args.slice(i+1,end>i?end:args.length),null,seen),seen}];
  });
  const execs=acts.map(a=>a.c).filter(c=>c.length),unread=acts.find(a=>a.seen.unread&&launchDeletes(a.seen));
  if(unread)return {hidden:UNREAD_LAUNCH(unread.seen)};
  if(acts.some(a=>a.seen.code?.some(c=>codeDeletes(c,1,data))))return {hidden:'find -execの起動役がshellに渡す対象はcommandの文字から分からない'};
  // a launcher that moves the command (mise exec --cd d, pnpm exec) reads the paths that find gives in another directory
  if(acts.some(a=>a.seen.dirs?.length&&a.c.length&&deletion(a.c,data)))return {hidden:'find -execの起動役が命令を動かすdirは、findが渡すpathのdirと違い得る'};
  if(execs.some(c=>SHELL.test(name(c[0]))&&shellDeletes(c,data)))return {hidden:'find -execのshellに渡す対象はcommandの文字から分からない'};
  // #2186 (review H1): a find run by -exec (find . -exec find / -delete \;; the words after -exec are not this find's
  // primaries) deletes from where the text does not show.
  if(execs.some(c=>name(c[0])==='find'&&deletion(c,data)))return {hidden:'find -execで動かすfindの削除の対象はcommandの文字から分からない'};
  // #2186 (CodeRabbit): -delete as the value of a test (find /tmp -name -delete -print) is a pattern, not the action.
  const del=findActs(args).some(a=>a.v==='-delete')||execs.some(removes);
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
  const traverse=args[i-1]?.v==='-L'||followTest;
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
  return {targets:targets.length?targets:[{v:'.',expand:false}],selective,names,extra,follow,traverse};
 }
 if(n==='xargs'){
  const r=args.findIndex(a=>name(a)==='rm');
  if(r>=0&&args.slice(r+1).some(a=>/^-[^-]*[rR]/.test(a.v)||a.v==='--recursive'))return {hidden:'xargsで渡す対象はcommandの文字から分からない'};
  const run=xargsCommand(args);
  if(run.length&&(isTool(run[0])||name(run[0])==='shx'&&deletion(run,data)))return {hidden:'xargsで渡す対象はcommandの文字から分からない'};
  // #2186 (review H1): a find that xargs runs with its input as the starting points (echo / | xargs find -delete).
  if(args.some((a,i)=>name(a)==='find'&&deletion(args.slice(i),data)))return {hidden:'xargsで動かすfindの削除の対象はcommandの文字から分からない'};
  const sh=args.findIndex(a=>SHELL.test(name(a)));
  if(sh>=0&&shellDeletes(args.slice(sh),data))return {hidden:'xargsのshellに渡す対象はcommandの文字から分からない'};
 }
 return null;
}

// The simple commands of the tokens as in simpleCommands (src/bash-writes.mjs), with '(' and ')' kept as scope marks so
// that a cd inside a subshell does not move the paths after it.
const SEP=new Set(['&&','||',';;','|&','|',';','&','\n']);
function commands(tokens,links){
 const out=[];let cur={words:[],redirs:[]};
 const push=()=>{if(cur.words.length||cur.redirs.length)out.push(cur);cur={words:[],redirs:[]};};
 for(let k=0;k<tokens.length;k++){
  const t=tokens[k];
  if(links&&t.t==='op'){
   // A background job or a function body can run later. An empty array assignment also contains ().
   const emptyParens=t.v==='('&&tokens[k+1]?.t==='op'&&tokens[k+1].v===')';
   if(t.v==='&'||emptyParens&&!/^[A-Za-z_]\w*\+?=$/.test(tokens[k-1]?.v))links.unordered=true;
  }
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
// (bounded: each level reads its code again). Code below it is not passed as "nothing found" (it was, so four levels of
// $(…), eval or sh -c around rm -rf ~ passed): if its text, with every quote, backslash and line continuation removed
// (any deeper level may spell r"m", r\m or r$'m'), holds the word, the command is refused (fail-closed; a shallower rewrite
// always exists). Deep code without the word passes. A word made at run time ($X, $'\x72m', a decoded string) is not
// read here, as at any depth: such a target is not shown by the text and is refused by its own test where it is read.
const INNER_DEPTH=3;
// The $ of $'…' and $"…" goes with the quotes (r$'m' is rm once read; review of the probe: it passed at 4 levels).
// (unquoted: src/bash-writes.mjs, shared with the merge guard, #2330.)
const unread=(codes,re)=>codes.some(c=>re.test(unquoted(c)));
// #2640 (step 2, re-check N4) and #2700: a word that ends elsewhere in bash than in zsh, dash and POSIX-mode bash hides
// the commands after it from one of the readings, so every guard would refuse it (fail-closed), and the first of DECISIONS
// (this guard) did, as a deletion, also for a command without one. The refusal stays (not one command of this code is
// read), and names what the code's text may hold, as the deep code is tested (unquoted: every quote and backslash
// removed; dialectHolds, src/bash-writes.mjs, reads it also from after each $'): a deletion's word (HINT) keeps the deletion's refusal; gh adds the merge way (merge.dialect; gh alone, as
// the merge guard reads xargs gh or gh $S as a possible merge); neither is the shared shell.dialect, with no deletion
// example. A wrong match only changes which way is shown, never whether the command is refused.
const DIALECT_WHY='二重引用符の中の`${…}`にある`\'`・`$\'`のため、語の終わりがbashとzsh・dash・POSIX modeのbashとで違い、その後ろの命令を読めない';
function dialectRefusal(code){
 const gh=dialectHolds(code,/\bgh\b/);
 if(dialectHolds(code,HINT))return guided('deny',['delete.rewrite',...gh?['merge.dialect']:[]],`ASCの削除の拒否：削除を含み得るcodeで、${DIALECT_WHY}${gh?'':'（`\'`・`$\'`をそこに置かない）'}。${howOf('delete.rewrite')}`);
 if(gh)return guided('deny','merge.dialect',`ASCのmergeの期待HEAD拘束：${DIALECT_WHY}。\`gh pr merge\`を含み得るので、期待HEADの拘束とmerge-checkの記録を確かめられず、実行しない。`);
 return guided('deny','shell.dialect',`ASCのhookの読取り：${DIALECT_WHY}。読めない命令が何を変えるかを確かめられないので、実行しない。`);
}
const DEEP='削除を含み得るcodeが、入れ子（sh -c・eval・$(…)・`…`等）の読む深さ（3段）を超えて読み切れない（入れ子を浅くする）';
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
  return depth>=INNER_DEPTH?unread(inner,HINT):inner.some(c=>codeDeletes(c,depth+1,data));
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
// guard's STRING_RUNNERS runs (flock -c, watch, su -c, runuser -c, script -c, trap: runnerCode, as the commit guard reads it).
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

// Link options apply to the whole command. Other copies/moves matter only where paths overlap.
function copyOperands(cw){
 const cp=name(cw[0])==='cp';
 const files=[];let dest,end=false;
 for(let i=1;i<cw.length;i++){
  const w=cw[i],a=w.v;
  if(end||!a.startsWith('-')||a==='-'){files.push(w);continue;}
  if(a==='--'){end=true;continue;}
  if(a==='--target-directory'){dest=cw[++i];continue;}
  if(a.startsWith('--target-directory=')){dest={...w,v:a.slice(a.indexOf('=')+1)};continue;}
  if(a==='--suffix'){i++;continue;}
  // -t and -S consume the rest of a short option group or the following word.
  if(cp&&['--symbolic-link','--link'].includes(a))return {link:true};
  if(a.startsWith('--'))continue;
  for(let j=1;j<a.length;j++){
   if(cp&&(a[j]==='s'||a[j]==='l'))return {link:true};
   if(a[j]!=='t'&&a[j]!=='S')continue;
   const value=j+1<a.length?{...w,v:a.slice(j+1)}:cw[++i];
   if(a[j]==='t')dest=value;
   break;
  }
 }
 dest??=files.pop();
 return {dest,source:files.length===1?files[0]:null};
}
function staticPath(w,base,ctx){
 if(!w?.v||w.expand||GLOB.test(w.v))return null;
 const v=expand(w,new Map(),ctx).values?.[0];
 return v&&(P.isAbsolute(v)||base!==null&&!GLOB.test(base))?absolute(v,base):null;
}
// A moved directory can contain links even if it isn't one. Only exempt deletion of the entry itself.
function affected(target,moves){
 if(!moves.size)return false;
 if(moves.has(null)||moves.get(target)===false)return true;
 for(let dir=P.dirname(target);;dir=P.dirname(dir)){
  if(moves.has(dir))return true;
  if(dir===P.dirname(dir))break;
 }
 if(GLOB.test(target)){
  const parts=target.split('/');
  for(const dest of moves.keys()){
   const components=dest.split('/');
   let i=0;
   while(i<components.length&&i<parts.length&&parts[i]!=='**'&&globMatches('-name',parts[i],[components[i]]))i++;
   if(i===components.length||parts[i]==='**')return true;
  }
 }
 return false;
}
function recordCopy(cw,base,ctx,links){
 const {link,dest,source}=copyOperands(cw);
 if(link){links.explicit=true;return;}
 const raw=staticPath(dest,base,ctx),src=name(cw[0])==='mv'&&staticPath(source,base,ctx);
 let ordinary=false;
 if(src&&!affected(strip(P.normalize(src)),links.moves)){
  try{ordinary=!fs.lstatSync(strip(src)).isSymbolicLink();}catch{/* unknown source */}
 }
 // Compare both spellings, as for the deletion (a parent may already be a symlink).
 const paths=raw?[strip(P.normalize(raw)),resolvedTarget(raw,true)?.real]:[null];
 for(const p of paths)if(p!==undefined)links.moves.set(p,ordinary&&links.moves.get(p)!==false);
}
// The state of the links (cp, mv and ln recorded so far): a script is read again only when it changed. It changes a
// finite number of times (explicit only turns on, a path of moves only turns to false, and the paths come from the text).
const linkState=links=>`${links.explicit?1:0}\0${[...links.moves].map(([p,o])=>`${p}=${o}`).sort().join('\0')}`;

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
// Whether code below the bound of the reading (not read as commands: depth INNER_DEPTH) runs a script of package.json
// whose code deletes, also through the code of a shell or eval in it (at most DEEP_SHELLS levels; past them, code that
// names a package manager is refused unread): the scripts read from the directory where the code runs (at).
const DEEP_SHELLS=16;
// The scripts that a script runs in turn are followed too, once each (seen).
function deepScriptDeletes(code,at,ctx,level=0,seen=new Set()){
 if(!mayHold(RUNS,code))return false;
 if(level>=DEEP_SHELLS)return true;
 // the directory moves as above the bound: cd and pushd (changedDir), popd to one not known, ( ) restores it
 const vars=new Map(),scopes=[];
 for(const cmd of commands(lex(code))){
  if(cmd.scope==='('){scopes.push(at);continue;}
  if(cmd.scope===')'){if(scopes.length)at=scopes.pop();continue;}
  const found={},cw=commandWords(cmd.words,null,found);
  // a launcher's directory option moves the command (one static directory is followed, any other is not known)
  const d=found.dirs??[],here=at===null||!d.length?at:d.length>1||d[0]==='$'?null:absolute(d[0],at);
  const r=cw.length&&here!==null?scriptRun(cw,here,code):null;
  if(r&&scriptCodes(r).some(([c,dir])=>{
   const key=`${dir}\0${c}`;
   if(seen.has(key))return false;
   seen.add(key);
   return codeDeletes(c,1,false)||deepScriptDeletes(c,dir,ctx,level,seen);
  }))return true;
  // the nested code, collected as the reading above the bound collects it (nestedCode: substitutions, here-documents,
  // a shell's or eval's code, a launcher's code)
  // (substitutions run in this shell's directory, the code the command runs in its own)
  const subs=new Set(substitutionCode(cmd));
  if(nestedCode(cmd,cw,found).some(c=>deepScriptDeletes(c,subs.has(c)?at:here,ctx,level+1,seen)))return true;
  assign(cw,cmd.words,vars,ctx);
  if(!cw.length)continue;
  const n=name(cw[0]);
  if(n==='cd'||n==='pushd')at=changedDir(cw,found,at,vars,ctx);
  else if(n==='popd')at=null;
 }
 return false;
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

/** null, or {decision: 'deny'|'ask', reason} of the first refused target (deny wins over ask) in a Bash command.
 * ctx.cwd null: the directory is not known (code run after a cd that is not static). */
export function checkDelete(command,ctx,depth=0,vars=new Map(),links={moves:new Map()}){
 if(typeof command!=='string'||!mayHold(HINT,command)&&!mayHold(RUNS,command)&&!(depth&&LINKS.test(command)))return null;
 // launched: the launcher whose unknown directory base is (ctx.launcher: this is the code it runs), until a cd moves it
 let ask=null,base=ctx.cwd,deep=false,launched=ctx.cwd===null?ctx.launcher:undefined,traps;const scopes=[];
 // the worse judgement of trap codes run now, in base and launched, with the variables now except those its word
 // expanded when it ran
 const laterTraps=list=>{
  let worst=null;
  if(depth<INNER_DEPTH)for(const t of list){
   const end=new Map(vars);for(const n of t.now){if(t.vars.has(n))end.set(n,t.vars.get(n));else end.delete(n);}
   const r=checkDelete(t.code,{...ctx,cwd:base,launcher:launched},depth+1,end,links);
   if(r?.decision==='deny')return r;
   worst??=r;
  }
  return worst;
 };
 const toks=lex(command);
 // #2640 (step 2, re-check N4): a word that ends elsewhere in bash than in zsh, dash and POSIX-mode bash hides the commands
 // after it from one of the readings: refused, named by what the code may hold (dialectRefusal, #2700)
 if(dialectIn(toks)){const d=dialectRefusal(command);if(!ctx.script)return d;ctx.script.unread??=d;}
 const list=commands(toks,links);
 for(const cmd of list){
  if(cmd.scope==='('){scopes.push([base,launched,traps?.length??0]);continue;}
  // A trap set in a subshell runs when that subshell ends: judged in its directory before the scope closes.
  if(cmd.scope===')'){
   if(!scopes.length)continue;
   const [b,l,n]=scopes.pop(),r=laterTraps(traps?.splice(n)??[]);
   if(r?.decision==='deny')return r;
   ask??=r;[base,launched]=[b,l];continue;
  }
  const seen={},cw=commandWords(cmd.words,links,seen);
  if(seen.unread&&launchDeletes(seen)){if(!ctx.script)return deny(UNREAD_LAUNCH(seen),'rewrite');unreadIn(ctx,UNREAD_LAUNCH(seen));continue;}
  // the other readings of a wrapper whose option is not known (sudo --x y rm -rf ~): refused where one of them is
  for(const alt of seen.alts??[]){
   if(!alt.length||depth>=INNER_DEPTH)continue;
   const r=checkDelete(command.slice(alt[0].start,alt.at(-1).adjacent),{...ctx,cwd:base,launcher:launched},depth+1,new Map(vars),{moves:new Map(links.moves)});
   if(r?.decision==='deny')return r;
  }
  // the command without its launcher, as written (named by a refusal of a relative target behind it)
  const direct=cw.length?command.slice(cw[0].start,cw.at(-1).adjacent):'';
  // The directory of this command: a launcher's option moves it (mise exec --cd d, uv run --directory d); one not known
  // ('$') or more than one is not known.
  const d=seen.dirs??[],at=!d.length?base:d.length>1||d[0]==='$'||base===null&&!P.isAbsolute(d[0])?null:absolute(d[0],base);
  // The substitutions in the command's words, redirections and here-documents run in this shell (base); the code that the
  // started program runs (a shell's code, a launcher's joined words) runs in its directory (at).
  // A launcher whose directory is not known (seen.unknownAt) is named by a refusal in that code too, with the code
  // without the launcher (a shell's command as written, or the code it is given). Where the shell's own directory is not
  // known either (after cd "$X"), the form without the launcher would not pass: only the launcher that made it unknown
  // (launched) is named, else none.
  const by=direct=>at!==null?undefined:base!==null&&seen.unknownAt?{...seen.unknownAt,direct}:base===null?launched:undefined;
  const inner=[...substitutionCode(cmd).map(code=>[code,base,base===null?launched:undefined]),...runCode(cmd,cw).map(code=>{
    if(!cw.length)return [code,at,by(direct)];
    if(OTHER_USER.test(name(cw[0])))return [code,at,by(direct),{guess:{by:name(cw[0])}}];
    if(LATER.test(name(cw[0])))(traps??=[]).push({code,now:expandedNow(cw,code),vars:new Map(vars)});
    return [code,at,by(direct)];
   }),
   ...(seen.code??[]).map(code=>[code,at,by(code)])];
  // #2186: below the bound the code is not read; one that may delete refuses the command once the rest is read.
  // (code there that runs a script of package.json whose code deletes refuses it too: deepScriptDeletes)
  if(depth>=INNER_DEPTH){if(unread(inner.map(([c])=>c),HINT)||inner.some(([c,cwd])=>deepScriptDeletes(c,cwd,ctx)))deep=true;}
  else for(const [code,cwd,launcher,extra] of inner){
   const r=checkDelete(code,{...ctx,cwd,roots:ctx.roots,launcher,...extra},depth+1,new Map(vars),links);
   if(r?.decision==='deny')return r;
   ask??=r;
  }
  assign(cw,cmd.words,vars,ctx);
  if(!cw.length)continue;
  const n=name(cw[0]);
  if(n==='ln')links.explicit=true;
  if(n==='cp'||n==='mv')recordCopy(cw,at,ctx,links);
  if(n==='cd'||n==='pushd'){
   // A cd run as a program (env cd, /usr/bin/cd, sudo cd) does not move this shell; after command or time it may or may
   // not. Either way the directory is read as not known (#2295 H1): keeping the old one would let `env cd /etc; rm -rf x`,
   // asked so far, pass.
   launched=undefined;
   base=changedDir(cw,seen,base,vars,ctx);
   continue;
  }
  if(n==='popd'){base=null;launched=undefined;continue;}
  // A script of package.json that the command runs is judged as the code written there, in the package's directory
  // (a new shell: the variables of this command are not its own; the inherited ones only where it is plain)
  // The command that find -exec or xargs runs (its words to the terminator of the action) is read as code of its own in
  // fed mode (ctx.fed): there a script run is judged by its scripts (also behind a cd, a shell or another find or xargs in
  // that code), and one whose script deletes is refused, for its targets come from find or the input (deletions written
  // there are judged by deletion() of find and xargs as before). -execdir and -okdir run it in the directory of each
  // entry found, which the text does not show (cwd null: a script run there is refused, as its package is not known).
  if(n==='find'||n==='xargs'||FD_NAMES.has(n)||PARALLELS.has(n)){
   const fx=FD_NAMES.has(n)?fdExec(cw):null,pc=PARALLELS.has(n)?parallelRange(cw):null;
   const acts=pc?[{c:cw.slice(pc.from,pc.to),dir:false}]:FD_NAMES.has(n)?(fx?[{c:cw.slice(fx.x+1,fx.e),dir:false}]:[]):n==='xargs'?[{c:xargsCommand(cw.slice(1)),dir:false}]:cw.slice(1).flatMap((a,i)=>{
    if(!['-exec','-execdir','-ok','-okdir'].includes(a.v))return [];
    const end=skipOperands(cw.slice(1),i);
    return [{c:cw.slice(i+2,end>i?end+1:cw.length),dir:a.v.endsWith('dir')}];
   });
   for(const {c,dir} of acts){
    if(!c.length||c.some(w=>w.start===undefined))continue;
    const r=checkDelete(command.slice(c[0].start,c.at(-1).adjacent),{...ctx,cwd:dir?null:at,launcher:undefined,fed:true},depth+1,new Map(vars),links);
    if(r?.decision==='deny')return r;
    ask??=r;
   }
  }
  const run=scriptRun(cw,at,command);
  if(ctx.fed&&scriptRun(cw,'/',command)){
   const u=run===null&&at===null?`find -execdir・xargs等が動かすpackage.jsonのscript（${direct}）は、動くdirが命令の文字から分からない`
    :run&&scriptCodes(run).some(([code])=>codeDeletes(code,1,false))?`find -exec・xargsが動かすpackage.jsonのscript（${direct}）の削除の対象はcommandの文字から分からない`:null;
   if(u){if(!ctx.script)return deny(u,'rewrite');unreadIn(ctx,u);}
  }
  if(run)for(const [code,dir] of scriptCodes(run)){
   // A script is a file, not code nested in the command: a script that another one runs is read at the same depth, once
   // for each package directory, name and arguments (ctx.scripts: the chain of scripts ends, a loop a: npm run a too),
   // and again after a cp, mv or ln has changed the links (linkState: a later run may delete through them)
   const key=`${dir}\0${code}\0${linkState(links)}`;
   if((ctx.scripts??=new Set()).has(key))continue;
   ctx.scripts.add(key);
   const r=checkDelete(code,{...ctx,cwd:dir,launcher:undefined,inherited:plainCommand(code)?ctx.inherited:new Map()},depth,new Map(),links);
   if(r?.decision==='deny')return r;
   ask??=r;
  }
  const del=ctx.fed?null:deletion(cw,ctx.data);
  if(!del)continue;
  if(del.hidden){if(!ctx.script)return deny(del.hidden,'rewrite');unreadIn(ctx,del.hidden);continue;}
  if(del.root)return deny(del.root,'root');
  links.targets??=new Set();
  // -H follows only the starting point. -L and -follow can leave it via any descendant.
  if(del.traverse)ask??=guided('ask','delete.ask','ASCの削除の確認：findの-L・-followは始点の下のsymlinkも辿るため、削除範囲を利用者が確かめる（確かめられない実行では行わない）。');
  for(const t of [...del.targets,...(del.extra??[])]){
   const selective=del.selective&&!del.extra?.includes(t);
   const r=expand(t,vars,ctx);
   if(r.unknown){if(!ctx.script)return deny(`対象 ${t.v} は、${r.unknown}`,'rewrite');unreadIn(ctx,`対象 ${t.v} は、${r.unknown}`);continue;}
   // X='.g*'; rm -r "$X" does not expand a partial glob. Keep the original whole-directory
   // and symlink checks on the expanded value, including for quoted variables.
   const variable=t.expand&&t.globs?.length===0&&/^\$(?:\{(\w+)\}|(\w+))$/.exec(t.v);
   const quotedAssignment=variable&&vars.get(variable[1]??variable[2])?.fixed;
   for(const v of r.values){
    // where the place is not read (env -C "$D", sudo -i, su -c), a relative target is judged in the shell's directory,
    // and one that names the place itself (., .., *) is refused: it may be a root, the home or the working area's root
    const guess=seen.guessAt??ctx.guess;
    if(guess&&!P.isAbsolute(v)&&PLACE_ITSELF(v)){
     const why=`${guess.by} が命令を動かすdirを確かめられないため、相対path ${t.v} がそのdir自身・上・中身全部のどこを指すか分からない（作業場所の中の絶対pathで書く）`;
     if(!ctx.script)return deny(why,'rewrite');
     unreadIn(ctx,why);continue;
    }
    if(!P.isAbsolute(v)&&at===null){
     const u=by(direct),why=u?UNKNOWN_AT(t.v,u):`対象 ${t.v} は、静的に決まらないcd（起動役のdirの指定を含む）の後の相対pathである`;
     if(!ctx.script)return deny(why,'rewrite');
     unreadIn(ctx,why);continue;
    }
    const raw=absolute(v,at),abs=strip(P.normalize(raw));
    // From an inherited $HOME: home itself, an entry right under it or a path outside it stays refused as before (#2186);
    // a deeper path (a cache such as $HOME/.npm/_cacache) is asked at the least.
    // (a script's code: the same, read as home: a refusal that is not only for a value not read)
    if(r.home&&!(under(abs,r.home)&&P.dirname(abs)!==r.home))return deny(`対象 ${t.v} は、引き継いだ$HOME（${r.home}）そのもの・直下・外を指す`,ctx.script?'root':'rewrite');
    // rm unlinks a final symlink itself. find -H/-L also traverses a link at the starting path.
    const patterns=!P.isAbsolute(v)&&GLOB.test(at)?undefined:pathPatterns(t);
    const resolved=resolvedTarget(raw,del.follow&&!del.extra.includes(t),patterns);
    if(!resolved){if(!ctx.script)return deny(`対象 ${t.v} の実際のpathを解決できない`,'rewrite');unreadIn(ctx,`対象 ${t.v} の実際のpathを解決できない`);continue;}
    let j=resolved.why?{level:'ask',why:resolved.why}:null;
    for(const target of new Set([abs,resolved.real??abs])){
     // From the root of a repository (or above), a -name test also reaches into .git.
     if(selective&&del.names.some(([test,pattern])=>matchesGitName(test,pattern))&&ctx.roots.some(r=>target===r||under(r,target)))
      return deny(`対象 ${t.v} は、repositoryの根からの-nameで、.gitの中の名前（objects・refs・logs・*.pack等）も選ぶ`,'root');
     const check=judgePath(target,ctx,{selective,patterns,quotedAssignment});
     if(check?.level==='deny')return deny(`対象 ${t.v} は、${check.why}`,check.kind);
     j??=check;
     links.targets.add(target);
     if(!j&&affected(target,links.moves))j={level:'ask',why:'先行するcp・mvで対象かその親にリンクが置かれる可能性がある'};
    }
    if(!j&&r.home)j={level:'ask',why:`${abs}は引き継いだ$HOMEの下である`};
    if(j&&!ask)ask=guided('ask','delete.ask',`ASCの削除の確認：対象 ${t.v} は、${j.why}。再帰削除してよいか利用者が確かめる（確かめられない実行では行わない）。`);
   }
  }
 }
 // The code of a trap runs later: judged again in the directory and with the variables at the end of the command (the
 // variables that trap's word expanded when it ran keep those values).
 const last=laterTraps(traps??[]);
 if(last?.decision==='deny')return last;
 ask??=last;
 if(deep){if(!ctx.script)return deny(DEEP,'rewrite');unreadIn(ctx,DEEP);}
 if(links.targets&&links.explicit)ask??=guided('ask','delete.ask','ASCの削除の確認：同じcommandのln・cpでリンクを作成・張り替える可能性がある。再帰削除してよいか利用者が確かめる（確かめられない実行では行わない）。');
 // Recheck across nested code once all destinations are known, including later loop iterations.
 if(!depth&&!ask&&links.unordered&&links.targets)for(const target of links.targets){
  if(affected(target,links.moves))return guided('ask','delete.ask',`ASCの削除の確認：同じcommandのcp・mvで削除前に ${target} かその親にリンクが置かれる可能性がある。再帰削除してよいか利用者が確かめる（確かめられない実行では行わない）。`);
 }
 return ask;
}
// A script file's code (ctx.script: toolDecision judges the code of a script file run as written directly): a form or a
// value that is not read (a target from a variable not known, a launcher's words, a place not known, nesting too deep)
// does not stop the reading, so a deletion read after it (rm -rf "$X"/a; rm -rf /) is still refused; it is kept as the
// first one (ctx.script.unread, delete.rewrite) and given only where nothing else is found (the caller drops it: code that
// only cannot be read is not refused). A target read as home, root, a system directory or the root of a repository is
// refused (delete.root), and one outside the working places asked, as written directly.
function unreadIn(ctx,why){ctx.script.unread??=deny(why,'rewrite');}
function deny(why,kind){
 const k=kind==='root'?'delete.root':'delete.rewrite';
 return guided('deny',k,`ASCの削除の拒否：${why}。${howOf(k)}`);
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
 return d??ctx.script?.unread??null;
}
