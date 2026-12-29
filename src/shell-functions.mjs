/**
 * #2673: the shell functions that a Bash command (or a script) defines, read with their calls: each call of a function
 * defined in the same text, whose words are literals, is replaced by the function's body with the call's words in place
 * of its positional parameters ("$@", "$1", "${@:2}", $#), so the guards judge the command that the call runs as if it
 * were written directly (f(){ gh "$@"; }; f pr merge 1 as gh pr merge 1, f release delete v1 as gh release delete v1,
 * f pr view 1 as gh pr view 1). The definitions are replaced by `:`.
 *
 * Only an exact reading is given; anything else gives null, and the text is judged as before (the body's "$@" is a value
 * not known: the guards ask or refuse). Not read: a definition that is not at the top level before every other command
 * (in an if, a group, a subshell, after && or ||, after a command that is not a definition), defined twice, or a body
 * that is not a { … } group (f() ( … ), zsh's f() cmd); a body with shift, set, local, return, eval, source, ., alias,
 * declare, typeset, readonly, unset, getopts, trap, a here-document, a command or process substitution, or a positional
 * parameter in another form ("$*", ${1:-x}, ${#}, "x$@"); a name of a defined function used other than as the command of
 * a call (xargs f, command f, trap f, echo f), a call with an assignment before it, a word that is not a literal, or a
 * redirection among its words; eval, source, ., alias, trap, declare or export -f anywhere; a command whose name
 * expands ($F pr merge 1); calls nested deeper than CALL_DEPTH (a function that calls itself).
 * passThrough (a script's text): a call whose only word is "$@" gives the body as it is (its "$@" is the script's).
 */
import {lex} from './bash-writes.mjs';

const NAME=/^[A-Za-z_][\w-]*$/;
const CALL_DEPTH=8;
// the texts of a body or a command that this reading does not follow
const BODY_HIDES=/(?:^|[\s;&|(){}`!])(?:shift|set|local|return|eval|source|alias|declare|typeset|readonly|unset|getopts|trap|function|export|\.)(?=$|[\s;&|()])|[\w.:-]\s*\(\s*\)|<<|\$\(|`|<\(|>\(/m;
const TEXT_HIDES=new Set(['eval','source','.','alias','trap','declare','typeset','export','unset','readonly']);
const OPENS=new Set(['if','while','until','for','case','select','{']),CLOSES=new Set(['fi','done','esac','}']);
const KEYWORDS=new Set(['if','then','elif','else','do','while','until','!','{','time']);
const SAFE=/^[\w@%+=:,./-]+$/;
const LITERAL=/^(?:[\w@%+=:,./-]|'[^']*'|"[^"$`\\!]*")+$/;
const quoted=w=>SAFE.test(w)?w:`'${w.replaceAll("'","'\\''")}'`;
// "…" text: the characters that keep their meaning inside double quotes are escaped
const inDouble=w=>w.replace(/[\\"$`]/g,c=>`\\${c}`);

// The body s with the call's words (args: the values of its words) in place of its positional parameters, or null.
// args null (passThrough): the call's only word is "$@", so the body runs with the script's own parameters: s as it is,
// "${@}" and "${@:1}" written as "$@".
function bind(s,args){
 let out='',i=0,dq=false;
 const through=args===null,all=through?'"$@"':args.map(quoted).join(' ');
 while(i<s.length){
  const c=s[i];
  if(!dq&&c==="'"){const e=s.indexOf("'",i+1);if(e<0)return null;out+=s.slice(i,e+1);i=e+1;continue;}
  if(c==='\\'){out+=s.slice(i,i+2);i+=2;continue;}
  if(c==='"'){
   // "$@", "${@}", "${@:N}": the call's words from the Nth, each a word of its own
   const m=!dq&&/^"\$(?:@|\{@\}|\{@:([1-9]\d?)\})"/.exec(s.slice(i));
   // passed through: "${@}" and "${@:1}" are "$@"; "${@:2}" stays as written
   if(m){out+=through?m[1]&&m[1]!=='1'?m[0]:all:m[1]?args.slice(Number(m[1])-1).map(quoted).join(' '):all;i+=m[0].length;continue;}
   dq=!dq;out+=c;i++;continue;
  }
  if(!dq&&c==='#'&&(i===0||/[\s;&|(]/.test(s[i-1]))){const e=s.indexOf('\n',i);const j=e<0?s.length:e;out+=s.slice(i,j);i=j;continue;}
  if(c==='$'&&!through){
   if(s[i+1]==="'"&&!dq)return null;
   const m=/^\$(?:([1-9])|\{([1-9])\}|(#)|\{(#)\})/.exec(s.slice(i));
   if(m){
    const n=m[1]??m[2],v=n?args[Number(n)-1]??'':String(args.length);
    // unquoted, a value split or globbed by the shell is not read; an empty one leaves no word
    if(dq)out+=inDouble(v);else if(v===''||SAFE.test(v))out+=v;else return null;
    i+=m[0].length;continue;
   }
   // any other positional parameter or special form ($@ unquoted or in a longer quoted text, $*, $0, ${@…}, ${1…}, ${#…})
   if(/^\$(?:[@*0]|\{[@*#!]|\{\d)/.test(s.slice(i)))return null;
  }
  out+=c;i++;
 }
 return dq?null:out;
}

// The top-level structure of text t: the function definitions and the other commands, from the lexer's tokens.
function definitions(t){
 const tokens=lex(t),defs=new Map(),spans=[];
 const raw=k=>tokens[k].start!==undefined?t.slice(tokens[k].start,tokens[k].adjacent):tokens[k].v;
 let i=0,prev=null,others=false;
 // a word at a command's start: after an operator, or after a keyword that is at one (then {, do {, ! {, { {)
 const starts=[];
 for(let k=0;k<tokens.length;k++)starts[k]=k===0||tokens[k-1].t==='op'||tokens[k-1].t==='w'&&starts[k-1]&&KEYWORDS.has(raw(k-1));
 const startOf=k=>starts[k];
 while(i<tokens.length){
  const x=tokens[i];
  if(x.t!=='w'||!startOf(i)){prev=x.t==='op'?x.v:prev;i++;continue;}
  // function NAME [()] { …; }   or   NAME () { …; }
  let k=i,name=null;
  if(raw(k)==='function'&&tokens[k+1]?.t==='w'){name=raw(k+1);k+=2;if(tokens[k]?.v==='('&&tokens[k+1]?.v===')')k+=2;}
  else if(tokens[k+1]?.t==='op'&&tokens[k+1].v==='('&&tokens[k+2]?.t==='op'&&tokens[k+2].v===')'){name=raw(k);k+=3;}
  if(name===null){
   // a command that is not a definition: definitions after it are not read
   others=true;
   while(i<tokens.length&&tokens[i].t!=='op')i++;
   prev=tokens[i]?.v??null;i++;continue;
  }
  if(!NAME.test(name)||others||defs.has(name)||![null,';','\n'].includes(prev))return null;
  if(tokens[k]?.t!=='w'||raw(k)!=='{')return null;
  // the body: up to the } that closes the group, at a command's start
  let depth=1,j=k+1;
  for(;j<tokens.length;j++){
   const y=tokens[j];
   if(y.t==='w'&&y.open)return null;
   if(y.t!=='w'||!startOf(j))continue;
   const w=raw(j);
   if(OPENS.has(w))depth++;else if(CLOSES.has(w)&&--depth===0)break;
  }
  if(j>=tokens.length||raw(j)!=='}')return null;
  // what follows the definition is a separator (not a redirection of it, a pipe or &&)
  const after=tokens[j+1];
  if(after&&!(after.t==='op'&&[';','\n'].includes(after.v)))return null;
  const body=t.slice(tokens[k].adjacent,tokens[j].start);
  if(BODY_HIDES.test(body))return null;
  defs.set(name,body);
  spans.push([tokens[i].start,tokens[j].adjacent]);
  i=j+1;prev=null;
 }
 return {defs,spans};
}

// The calls of the functions in defs in text s replaced by their bodies (depth: the calls already followed), or null.
function expand(s,defs,passThrough,depth){
 if(depth>CALL_DEPTH)return null;
 const tokens=lex(s);
 const raw=k=>tokens[k].start!==undefined?s.slice(tokens[k].start,tokens[k].adjacent):tokens[k].v;
 let out='',at=0,cmd=[];
 const end=()=>{
  const ws=cmd;cmd=[];
  let k=0;while(k<ws.length&&ws[k].t==='w'&&KEYWORDS.has(raw(ws[k].i)))k++;
  // the assignments before the name (a=1 b="$2" cmd, or a command of assignments only)
  let n=k;while(n<ws.length&&ws[n].t==='w'&&/^[A-Za-z_]\w*=/.test(raw(ws[n].i)))n++;
  // a command whose name expands may be a function
  if(ws[n]?.t==='w'&&tokens[ws[n].i].expand)return false;
  const name=ws[n]?.t==='w'?raw(ws[n].i):null;
  // a name that bash expands to other words ({f,}, a glob such as ? or [f] matching a file f) may be a defined function
  if(name!==null&&!['[','[[','}','{'].includes(name)&&/[{}*?[\]]/.test(name.replace(/\\.|'[^']*'|"(?:\\.|[^"\\])*"/gs,'_')))return false;
  // a defined name as another word (xargs f, command f, echo f) is not read
  if(ws.some((w,j)=>j!==n&&w.t==='w'&&defs.has(raw(w.i))))return false;
  if(name!==null&&TEXT_HIDES.has(name))return false;
  if(name===null||!defs.has(name))return true;
  // an assignment before the call is not read (it holds for the function's run only)
  if(n>k)return false;
  const words=[];let last=k;
  for(let j=k+1;j<ws.length;j++){
   if(ws[j].t==='redir')break;
   const x=tokens[ws[j].i];
   if(x.t!=='w')return false;
   words.push({raw:raw(ws[j].i),v:x.v,expand:x.expand});last=j;
  }
  // a redirection among its words (f >log a) is not read; after them it applies to the group
  if(ws.slice(last+1).some((w,j,a)=>w.t==='w'&&a[j-1]?.t!=='redir'))return false;
  let args;
  if(passThrough&&words.length===1&&/^"\$(?:@|\{@\}|\{@:1\})"$/.test(words[0].raw))args=null;
  else if(words.every(w=>!w.expand&&LITERAL.test(w.raw)))args=words.map(w=>w.v);
  else return false;
  const body=bind(defs.get(name),args);
  if(body===null)return false;
  const inner=expand(body,defs,passThrough,depth+1);
  if(inner===null)return false;
  const from=tokens[ws[k].i].start,to=tokens[ws[last].i].adjacent;
  out+=`${s.slice(at,from)}{ ${inner}\n}`;at=to;
  return true;
 };
 for(let j=0;j<tokens.length;j++){
  const x=tokens[j];
  if(x.t==='w'&&x.open)return null;
  if(x.t==='op'){if(end()===false)return null;continue;}
  cmd.push({t:x.t,i:j});
  // the code of a substitution in a word: a call there is not read
  if(x.t==='w'&&(x.subs??[]).some(c=>lex(c).some(y=>y.t==='w'&&defs.has(y.v))))return null;
 }
 if(end()===false)return null;
 return out+s.slice(at);
}

// The names of functions that the shell itself calls (not from a command of the text): bash's and zsh's handler of a
// command not found, zsh's hook functions and TRAP<signal> functions.
const CALLED_BY_SHELL=/^(?:command_not_found_handler?|precmd|preexec|chpwd|periodic|zshexit|zshaddhistory|TRAP[A-Z0-9]+)$/;
// Whether a word of s (and of the code of its substitutions, to SUB_LEVELS) is one of names as the shell reads it (quotes
// removed: "f", \f, f'' are f), or s holds a here-document (its body's substitutions are not lexed as words).
const SUB_LEVELS=16;
// Whether a defined name stands in the text s as a name of its own (not a part of a longer name), wherever it is: in a
// quoted value (PS4='$(f)', x='$(f)'; : "${x@P}", x='a[$(f)]'; : $((x))), a brace (`{f,}`) or any other place. The text
// bash may run from a value is not lexed as words, so every such place counts.
const escapeRe=n=>n.replace(/[.*+?^${}()|[\]\\-]/g,'\\$&');
const mentions=(s,names)=>[...names].some(n=>new RegExp(`(?<![\\w-])${escapeRe(n)}(?![\\w-])`).test(s));
function namesAny(s,names,level=0){
 if(level>SUB_LEVELS)return true;
 for(const x of lex(s)){
  if(x.t==='redir'&&(x.heredoc||x.v.startsWith('<<')))return true;
  if(x.t!=='w')continue;
  if(names.has(x.v))return true;
  for(const c of x.subs??[])if(namesAny(c,names,level+1))return true;
 }
 return false;
}

/** The text t with the calls of the functions it defines replaced by their bodies (see above), or null where t defines
 * none or a part is not read exactly. A definition is dropped only where every way it can run is a call read here: a
 * defined name left anywhere in the result as a name of its own (a quoted or escaped name, an argument, a substitution's
 * code, a quoted value that bash may run, a brace), a command name that bash expands (a brace, a glob), a here-document,
 * or a name that the shell calls by itself gives null. */
export function inlineFunctions(t,{passThrough=false}={}){
 if(typeof t!=='string'||!/\(\s*\)|\bfunction\b/.test(t))return null;
 const d=definitions(t);
 if(!d||!d.defs.size)return null;
 if([...d.defs.keys()].some(n=>CALLED_BY_SHELL.test(n)))return null;
 // the text without the definitions (each one left as `:`)
 let rest='',at=0;
 for(const [a,b] of d.spans){rest+=`${t.slice(at,a)}:`;at=b;}
 rest+=t.slice(at);
 const out=expand(rest,d.defs,passThrough,0);
 const names=new Set(d.defs.keys());
 return out===null||namesAny(out,names)||mentions(out,names)?null:out;
}
