/** #2075: the decision of the PreToolUse hook on a recursive deletion in a Bash command (rm -r, find -delete, find -exec
 * rm, xargs rm -r). It refuses (deny) one that cannot be read as an explicit path (a variable not assigned in the same
 * command, a command substitution, a relative path after a cd that is not static, targets given by xargs) or that is a
 * root (/, home, /tmp, /var/tmp, the OS user temp directory, its contents, the repository root, .git), and asks for one
 * outside the working areas (the repository, the Claude project directory, sub-directories of /tmp, /var/tmp and the user
 * temp directory). The reasons tell the Agent how to go on. It reads the command text lexically (src/bash-writes.mjs;
 * here-document bodies and quoted words of other commands are data) and only stats `.git` upwards from cwd: no process,
 * no network. A command without rm/find/xargs gives null before lexing. Errors are the caller's: it fails open. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {lex,simpleCommands} from './bash-writes.mjs';

const P=path.posix;
// A Bash command without one of these words cannot delete recursively (checked before lexing).
const HINT=/\b(?:rm|find|xargs)\b/;
const WRAPPERS=new Set(['sudo','doas','command','builtin','exec','nohup','nice','time','!','{','}','do','then','else','elif','if','while','until']);
const SHELL=/^(?:ba|z|da|k)?sh$/;
// System directories whose removal (or of their contents) is never a cleanup.
const SYSTEM=['/','/tmp','/private/tmp','/var/tmp','/private/var/tmp','/var','/private/var','/private','/var/folders','/private/var/folders',
 '/Users','/home','/root','/Volumes','/System','/Library','/Applications','/usr','/etc','/opt','/bin','/sbin','/lib','/lib64','/dev','/proc','/sys','/boot','/mnt','/srv','/nix'];
// macOS per-user directories: /var/folders/xx, /var/folders/xx/yyyy and its T (temp), C (cache), 0 and X.
const MAC_USER=/^(?:\/private)?\/var\/folders(?:\/[^/]+){1,2}(?:\/[TC0X])?$/;
// An entry of a macOS user temp directory (also of another user's session than the hook's own TMPDIR).
const MAC_TEMP_ENTRY=/^(?:\/private)?\/var\/folders\/[^/]+\/[^/]+\/T\/./;
const TEMP_AREAS=['/tmp','/private/tmp','/var/tmp','/private/var/tmp'];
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
   if(st.isFile()){const m=/^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(P.join(dir,'.git'),'utf8'));const main=m&&/^(\/.+)\/\.git\/worktrees\/[^/]+$/.exec(P.normalize(m[1]));if(main)roots.push(main[1]);}
   return roots;
  }
  if(dir==='/')return roots;
 }
}
// The context of a decision. options: home, projectDir (CLAUDE_PROJECT_DIR), tempDirs (the OS temp directory), roots.
function contextOf(input,options){
 const cwd=strip(P.normalize(typeof input?.cwd==='string'&&P.isAbsolute(input.cwd)?input.cwd:process.cwd()));
 const home=strip(P.normalize(options.home??os.homedir()));
 const projectDir=options.projectDir!==undefined?options.projectDir:process.env.CLAUDE_PROJECT_DIR;
 const temps=(options.tempDirs??[os.tmpdir(),process.env.TMPDIR]).filter(t=>typeof t==='string'&&P.isAbsolute(t)).map(t=>strip(P.normalize(t)));
 let roots=null;
 const ctx={cwd,home,temps,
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
// A component made only of glob characters and dots (*, .*, *.*, ?) names all the entries of its directory.
const ALL=/^[*?.]*[*?][*?.]*$|^\[[^\]]*\][*?.]*$/;

/** {level: 'deny'|'ask', why} or null for one target path (absolute, normalised; a whole-directory glob is cut off). */
export function judgePath(abs,ctx,{selective=false}={}){
 const parts=abs.split('/');
 const cut=parts.findIndex((c,i)=>i>0&&ALL.test(c));
 const contents=cut>0;
 const base=contents?(strip(parts.slice(0,cut).join('/'))||'/'):abs;
 const what=contents?`${base} の中身全部`:base;
 if(protectedRoot(base,ctx)&&!(selective&&!contents))return {level:'deny',kind:'root',why:`${what}はsystem・home・一時dirの根である`};
 if(!contents&&!selective&&[...SYSTEM,ctx.home,...ctx.temps].some(r=>r!=='/'&&under(r,base)))return {level:'deny',kind:'root',why:`${base}はsystem・home・一時dirの根を含む`};
 for(const root of ctx.roots){
  if((base===root||under(root,base))&&!(selective&&!contents))return {level:'deny',kind:'root',why:`${what}はrepositoryの根${base===root?'':'を含むdir'}である`};
  if(base===`${root}/.git`)return {level:'deny',kind:'root',why:`${what}はrepositoryの.gitである`};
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
 if(!w.expand)return {values:[tilde(text,ctx)]};
 let values=[''];let unknown=null;
 const add=list=>{values=values.flatMap(v=>list.map(x=>v+x)).slice(0,64);};
 for(let i=0;i<text.length&&!unknown;){
  const c=text[i];
  if(c==='$'&&text[i+1]==='('||c==='`'){
   const end=c==='`'?text.indexOf('`',i+1):matchParen(text,i+1);
   const inner=text.slice(i+(c==='`'?1:2),end<0?text.length:end);
   if(/^\s*mktemp\b/.test(inner)){add([`${TEMP_AREAS[0]}/mktemp.XXXXXX`]);i=end<0?text.length:end+1;continue;}
   unknown=`command置換 ${text.slice(i,end<0?text.length:end+1)} を使う`;break;
  }
  if(c==='$'){
   const m=/^\$(?:\{([A-Za-z_]\w*|\d+|[@*#?$!-])([^}]*)\}|([A-Za-z_]\w*|\d|[@*#?$!-]))/.exec(text.slice(i));
   if(!m){add(['$']);i++;continue;}
   const n=m[1]??m[3];
   if(n==='$'){add(['1']);i+=m[0].length;continue;}
   const v=vars.get(n);
   if(!v||v.unknown){unknown=v?.unknown??`このcommandの中で値を入れていない変数 $${n} を使う（引き継いだTMPDIR・HOME等はsystemや利用者のdirを指すことがある）`;break;}
   add(v.values);i+=m[0].length;continue;
  }
  let j=i;while(j<text.length&&text[j]!=='$'&&text[j]!=='`')j++;
  add([text.slice(i,j)]);i=j;
 }
 return unknown?{unknown}:{values:values.map(v=>tilde(v,ctx))};
}
function matchParen(s,i){let d=0;for(;i<s.length;i++){if(s[i]==='(')d++;else if(s[i]===')'&&--d===0)return i;}return -1;}
const tilde=(p,ctx)=>p==='~'?ctx.home:p.startsWith('~/')?ctx.home+p.slice(1):p;
const absolute=(p,base)=>strip(P.normalize(P.isAbsolute(p)?p:P.join(base,p)));

// Assignments of a simple command (NAME=value words, export/local/declare/readonly/typeset, for NAME in ...).
function assign(cw,words,vars,ctx){
 const set=word=>{
  const k=word.v.indexOf('=');const n=word.v.slice(0,k);
  const r=expand({v:word.v.slice(k+1),expand:word.expand},vars,ctx);
  vars.set(n,r.unknown?{unknown:`値が静的に決まらない変数 $${n} を使う`}:{values:r.values});
 };
 for(const w of words){if(!/^[A-Za-z_]\w*=/.test(w.v))break;set(w);}
 if(!cw.length)return;
 if(['export','local','declare','readonly','typeset'].includes(cw[0].v)){for(const w of cw.slice(1))if(/^[A-Za-z_]\w*=/.test(w.v))set(w);}
 if((cw[0].v==='for'||cw[0].v==='select')&&cw[1]&&cw[2]?.v==='in'){
  const values=[];let unknown=null;
  for(const w of cw.slice(3)){const r=expand(w,vars,ctx);if(r.unknown){unknown=r.unknown;break;}values.push(...r.values);}
  vars.set(cw[1].v,unknown?{unknown:`繰返しの値が静的に決まらない変数 $${cw[1].v} を使う`}:{values});
 }
 else if(cw[0].v==='read'||cw[0].v==='mapfile'||cw[0].v==='readarray'){for(const w of cw.slice(1))if(/^[A-Za-z_]\w*$/.test(w.v))vars.set(w.v,{unknown:`入力から読んだ変数 $${w.v} を使う`});}
}
// The command words after assignments, wrappers and keywords (sudo, env, timeout N, if, do, ...).
function commandWords(words){
 let k=0;
 for(;;){
  while(k<words.length&&/^[A-Za-z_]\w*=/.test(words[k].v))k++;
  const w=words[k];if(!w)return [];
  if(WRAPPERS.has(w.v)){k++;while(words[k]?.v.startsWith('-')&&words[k].v.length>1)k++;continue;}
  if(w.v==='env'){k++;while(words[k]&&(words[k].v.startsWith('-')||/^[A-Za-z_]\w*=/.test(words[k].v)))k++;continue;}
  if(w.v==='timeout'){k++;while(words[k]?.v.startsWith('-'))k++;k++;continue;}
  return words.slice(k);
 }
}
// {targets: [word], selective} of a recursive deletion, {hidden: reason} or null.
function deletion(cw){
 const n=name(cw[0]),args=cw.slice(1);
 if(n==='rm'){
  const targets=[];let recursive=false,end=false;
  for(const a of args){if(!end&&a.v==='--'){end=true;continue;}if(!end&&/^-[^-]/.test(a.v)){if(/[rR]/.test(a.v))recursive=true;continue;}if(!end&&a.v==='--recursive'){recursive=true;continue;}if(!end&&a.v.startsWith('--'))continue;targets.push(a);}
  return recursive&&targets.length?{targets,selective:false}:null;
 }
 if(n==='find'){
  const del=args.some((a,i)=>a.v==='-delete'||(['-exec','-execdir','-ok','-okdir'].includes(a.v)&&args[i+1]&&name(args[i+1])==='rm'));
  if(!del)return null;
  let i=0;while(args[i]&&/^-[HLP]$/.test(args[i].v))i++;
  const targets=[];for(;i<args.length;i++){if(/^[-(!]/.test(args[i].v))break;targets.push(args[i]);}
  const selective=args.some(a=>/^-(?:i?name|i?path|i?wholename|i?regex)$/.test(a.v));
  return {targets:targets.length?targets:[{v:'.',expand:false}],selective};
 }
 if(n==='xargs'){
  const r=args.findIndex(a=>name(a)==='rm');
  if(r>=0&&args.slice(r+1).some(a=>/^-[^-]*[rR]/.test(a.v)||a.v==='--recursive'))return {hidden:'xargsで渡す対象はcommandの文字から分からない'};
 }
 return null;
}

/** null, or {decision: 'deny'|'ask', reason} of the first refused target (deny wins over ask) in a Bash command. */
export function checkDelete(command,ctx,depth=0,vars=new Map()){
 if(typeof command!=='string'||!HINT.test(command))return null;
 let ask=null,base=ctx.cwd;
 for(const cmd of simpleCommands(lex(command))){
  const cw=commandWords(cmd.words);
  assign(cw,cmd.words,vars,ctx);
  if(!cw.length)continue;
  const n=name(cw[0]);
  if(n==='cd'||n==='pushd'){
   const a=cw.slice(1).find(w=>!w.v.startsWith('-')||w.v==='-');
   if(!a){base=ctx.home;continue;}
   const r=a.v==='-'?{unknown:true}:expand(a,vars,ctx);
   base=r.unknown||r.values.length!==1||base===null?null:absolute(r.values[0],base??'/');
   continue;
  }
  if(n==='popd'){base=null;continue;}
  // Shell code run by sh -c, eval, or a shell reading a here-document/here-string is read the same way.
  const inner=[];
  if(SHELL.test(n)&&depth<3){
   const c=cw.findIndex((w,i)=>i>0&&/^-[a-z]*c[a-z]*$/.test(w.v));
   if(c>0&&cw[c+1])inner.push(cw[c+1].v);
   else if(!cw.slice(1).some(w=>!w.v.startsWith('-')))for(const r of cmd.redirs){if(r.heredoc!==undefined)inner.push(r.heredoc);else if(r.op==='<<<'&&r.target)inner.push(r.target.v);}
  }
  if(n==='eval'&&depth<3)inner.push(cw.slice(1).map(w=>w.v).join(' '));
  for(const code of inner){
   const d=checkDelete(code,{...ctx,cwd:base??ctx.cwd,roots:ctx.roots},depth+1,new Map(vars));
   if(d?.decision==='deny')return d;
   ask??=d;
  }
  const del=deletion(cw);
  if(!del)continue;
  if(del.hidden)return deny(`${del.hidden}`,'rewrite');
  for(const t of del.targets){
   const r=expand(t,vars,ctx);
   if(r.unknown)return deny(`対象 ${t.v} は、${r.unknown}`,'rewrite');
   for(const v of r.values){
    if(!P.isAbsolute(v)&&base===null)return deny(`対象 ${t.v} は、静的に決まらないcdの後の相対pathである`,'rewrite');
    const j=judgePath(absolute(v,base),ctx,{selective:del.selective});
    if(j?.level==='deny')return deny(`対象 ${t.v} は、${j.why}`,j.kind);
    if(j&&!ask)ask={decision:'ask',reason:`ASCの削除の確認：対象 ${t.v} は、${j.why}。再帰削除してよいか利用者が確かめる（確かめられない実行では行わない。Agentは作業場所の中の明示の絶対pathへ書き直すか、利用者に委ねる）。`};
   }
  }
 }
 return ask;
}
function deny(why,kind){
 const how=kind==='root'
  ?'この対象そのものは消さない。消すのは自分が作った個別のdir（例：/tmp/作業名、worktreeの中のbuild）だけにし、明示の絶対pathで書き直す。それ以外が本当に必要なら利用者に委ねる。'
  :'自分が作ったものの明示の絶対pathで書き直して続ける（例：rm -rf /tmp/作業名。mktemp -dの値を同じcommandで変数に入れて使うのは可）。';
 return {decision:'deny',reason:`ASCの削除の拒否：${why}。${how}`};
}

/** The hook decision on a tool call: null for anything but a recursive deletion in a Bash command. */
export function deleteDecision(input,options={}){
 if(input?.tool_name!=='Bash')return null;
 const command=input.tool_input?.command;
 if(typeof command!=='string'||!HINT.test(command))return null;
 return checkDelete(command,contextOf(input,options));
}
