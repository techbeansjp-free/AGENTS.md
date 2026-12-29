/**
 * #2719 (#2681 item 9): the values that the text of a Bash command fixes for its variables, for the decisions of the gh
 * guards (src/merge-guard.mjs). A reference ($NAME, ${NAME}, ${NAME:?}) is replaced by the value only where the shell
 * surely gives it that value, so that the word is then judged as if the value were written in it (no exemption for
 * variables: the readers that judge written words judge it). Read from the text only (no file, process or environment).
 *
 * A name is fixed when its only places in the whole text, besides such references, are one of:
 * - an assignment of fixed text (NAME=value, export NAME=value: no expansion), a command of assignments only, outside
 *   any ( … ), { … }, if, loop or case, that starts the list or follows ; or a line break, or follows && where every
 *   command from it to the use is joined by && (the use then runs only after it), and does not run in a pipeline or in
 *   the background; it fixes the name for the commands after it;
 * - `for NAME in <words>` whose words are fixed text without a glob, brace or tilde: the name takes each word in turn,
 *   for the commands of the loop's body only (each value is a variant of the command, at most VARIANT_BOUND).
 * Nothing is fixed in a text that may set a variable whose name the text does not show, or run code that may set one:
 * eval, source or ., a function, let, (( … )), $[ … ], ${!…}, declare/typeset/local/readonly (also -n names), IFS,
 * case (its patterns are read as parentheses), read, mapfile, readarray, getopts, unset, export or printf -v with a
 * name not written as fixed text, wait -p.
 * A reference is replaced only in a word whose expansions are all such references (no command substitution, backquote,
 * ANSI-C quote, other parameter form), with no glob, brace or tilde outside quotes, and, outside double quotes, only by a
 * value without white space or a glob, brace or tilde character (the shell would split it or name files), never by an
 * empty one, and not before [ or : (zsh's subscript and modifiers). Any other word stays as written. Only the commands
 * of this text are read: the code of another shell (sh -c '…$H') does not inherit an unexported variable.
 */
import {lex} from './bash-writes.mjs';
import {commands} from './external-change-guard.mjs';

export const VARIANT_BOUND=16;
const NAME=/^[A-Za-z_]\w*$/;
const ASSIGN=/^([A-Za-z_]\w*)=/;
// Text that may set a variable the text does not name, or run code that may set one, wherever it is (also quoted:
// the hook does not follow quotes into code a command may run): arithmetic, ${!…}, zsh's ${(…)…} flags (P names a
// variable by a value), an ANSI-C quote (its escapes may spell a name: read $'\x48'), IFS.
const HIDDEN=/\(\(|\$\[|\$\{!|\$\{\(|\$'|\bIFS\b/;
// Commands (a word in command position, also after command or builtin, quoted or not) that may set a variable whose
// name the text does not show, define code that may, or run such code (bash and zsh builtins).
const HIDDEN_COMMANDS=new Set(['eval','source','.','let','declare','typeset','local','readonly','integer','float','mapfile','readarray',
 'getopts','function','coproc','case','alias','enable','trap','zparseopts','sysread','vared','zstyle','strftime','getln','zformat',
 'zregexparse','pcre_match','zle','compadd','zmodload','autoload','emulate','setopt','unsetopt','zcompile','noglob','repeat','foreach']);
// Commands whose arguments name variables to set or unset: a name not written as fixed text is a hidden one.
const SETTERS=new Set(['read','unset','export']);
// print (zsh) and printf set the variable of -v: refused when an option may be -v or is not written as fixed text.
const PRINTERS=new Set(['print','printf']);
// wait -p NAME (bash) sets it.
const WAITERS=new Set(['wait']);
// Names the shell itself sets or ties to other state (bash and zsh): never fixed by an assignment.
const SPECIAL=/^(?:_.*|[A-Z_]*PWD|RANDOM|SRANDOM|SECONDS|LINENO|REPLY|reply|OPTARG|OPTIND|OPTERR|BASH\w*|ZSH\w*|PIPESTATUS|pipestatus|status|FUNCNAME|HISTCMD|EPOCH\w*|COLUMNS|LINES|PPID|UID|EUID|GID|EGID|USERNAME|MATCH|match|MBEGIN|MEND|mbegin|mend|argv|ARGC|path|PATH|cdpath|CDPATH|fpath|FPATH|manpath|MANPATH|psvar|HOME|SHLVL|PS\d|TMOUT|ERRNO|TTYIDLE|options|parameters|commands|functions|aliases|history|historywords|jobstates|jobtexts|jobdirs|modules|nameddirs|termcap|terminfo|userdirs|widgets|zsh_eval_context|signals|IFS|HISTFILE|COMP\w*|KEYMAP|BUFFER|CURSOR|LBUFFER|RBUFFER|TRY_BLOCK_\w+|LANG|LC_\w+)$/;
const RUN_PREFIX=new Set(['command','builtin','if','while','until','{','!','time','do','then','else','elif']);
const KEYWORDS=new Set(['do','then','else','elif','!','time']);
const OPEN={for:'done',select:'done',while:'done',until:'done',if:'fi','{':'}'};
const CLOSE=new Set(['done','fi','}']);
const UNQUOTED_SAFE=/^[^\s*?[\]{}~]+$/;
const identity=list=>({variantsOf:i=>list[i]?[list[i]]:[]});

/** The variants of each simple command of code (commands(lex(code)) order, with the scopes): {variantsOf(i)}, each
 * a list of the command with its references to fixed names replaced (one per combination of loop values; the command as
 * written when it holds none, or more combinations than VARIANT_BOUND). */
export function literalVariants(code){
 const list=typeof code==='string'?commands(lex(code)):[];
 if(typeof code!=='string'||!code.includes('$')||HIDDEN.test(code))return identity(list);
 const raw=w=>Number.isInteger(w?.start)&&Number.isInteger(w?.adjacent)?code.slice(w.start,w.adjacent):null;
 // The definitions: name -> {at (the place of its word), from (the first command it holds for), to (past the last),
 // values, chain (an assignment after &&: the commands from it to the use must be joined by &&)}.
 const defs=new Map(),bad=new Set();
 const define=(name,d)=>{if(defs.has(name))bad.add(name);else defs.set(name,d);};
 const blocks=[];let depth=0;
 for(let i=0;i<list.length;i++){
  const cmd=list[i];
  if(cmd.scope){depth+=cmd.scope==='('?1:-1;if(depth<0)return identity(list);continue;}
  const words=cmd.words;
  // a word as written without quotes, escapes or expansions (a quoted keyword, "for", is a command name; H\=x and
  // H"="x are no assignments), or null
  const bare=w=>!w.expand&&raw(w)===w.v?w.v:null;
  const assignment=w=>{const r=raw(w);return r!==null&&ASSIGN.test(r)?ASSIGN.exec(r)[1]:null;};
  // read, unset or export (anywhere in the command: while read …) naming a variable by an expansion
  for(let j=0;j<words.length;j++){
   if(!SETTERS.has(words[j].v))continue;
   if(words[j].expand||words.slice(j+1).some(w=>raw(w)===null||w.expand&&!(words[j].v==='export'&&assignment(w))))return identity(list);
  }
  let k=0;while(k<words.length&&KEYWORDS.has(bare(words[k])))k++;
  const head=bare(words[k]??{});
  // the command that runs: eval, source, a function (a name followed by an empty ( )), … refuse the whole text
  let c=k;while(c<words.length&&(RUN_PREFIX.has(words[c].v)||assignment(words[c])))c++;
  const run=words[c];
  if(run&&(run.expand||HIDDEN_COMMANDS.has(run.v)))return identity(list);
  if(run&&(PRINTERS.has(run.v)||WAITERS.has(run.v))){
   // the options before the first operand: one that expands, or holds v (print, printf) or p (wait)
   for(const w of words.slice(c+1)){
    if(w.expand)return identity(list);
    if(w.v==='--'||!w.v.startsWith('-'))break;
    if(/^-[^-]*[vp]/.test(w.v)||w.v.startsWith('--'))return identity(list);
   }
  }
  if(list[i+1]?.scope==='('&&list[i+2]?.scope===')')return identity(list);
  if(CLOSE.has(head)){const b=blocks.pop();if(!b||b.close!==head)return identity(list);if(b.loop)b.loop.to=i;}
  if(Object.hasOwn(OPEN,head)){
   const b={close:OPEN[head]};
   const name=bare(words[k+1]??{});
   if((head==='for'||head==='select')&&bare(words[k+2]??{})==='in'&&NAME.test(name??'')){
    const values=words.slice(k+3).map(w=>!w.expand&&raw(w)!==null&&!/[*?[\]{}~]/.test(raw(w))?w.v:null);
    if(head==='for'&&values.length&&!values.includes(null)&&!SPECIAL.test(name))define(name,b.loop={at:words[k+1].start,from:i+1,to:list.length,values});
    else bad.add(name);
   }
   blocks.push(b);
   continue;
  }
  const exported=bare(words[0]??{})==='export';
  const assigns=exported?words.slice(1):words;
  if(!assigns.length||!assigns.every(w=>assignment(w)))continue;
  const plain=k===0&&!blocks.length&&!depth&&!cmd.redirs.length&&[undefined,';','\n','&&'].includes(cmd.start)&&!['|','&','|&'].includes(cmd.end);
  for(const w of assigns){
   const name=assignment(w);
   if(!plain||w.expand||SPECIAL.test(name)){bad.add(name);continue;}
   define(name,{at:w.start,from:i+1,to:list.length,values:[w.v.slice(name.length+1)],chain:cmd.start==='&&'?i:null});
  }
 }
 if(blocks.length||depth)return identity(list);
 // Every place of a defined name in the text must be its definition or a reference $NAME, ${NAME} or ${NAME:?}.
 for(const [name,d] of defs){
  const places=[...code.matchAll(new RegExp(`(?<![\\w$]|\\$\\{|\\$\\{#)${name}(?!\\w)`,'g'))].map(m=>m.index);
  // ${NAME=…}, ${NAME:=…} and zsh's ${NAME::=…} assign it: a braced form with = before its first } is refused; any
  // other form only reads it (not replaced: the word stays as written)
  const braced=[...code.matchAll(new RegExp(`\\$\\{${name}(?!\\w)`,'g'))].every(m=>!/^[^}]*=/.test(code.slice(m.index+name.length+2)));
  if(bad.has(name)||places.length!==1||places[0]!==d.at||!braced)defs.delete(name);
 }
 const holds=(d,i)=>{
  if(i<d.from||i>=d.to)return false;
  if(d.chain===null||d.chain===undefined)return true;
  for(let j=d.chain;j<i;j++)if(list[j].scope||list[j].end!=='&&')return false;
  return !list[i].scope;
 };
 const memo=new Map();
 return {variantsOf(i){
  const cmd=list[i];
  if(!cmd)return [];
  if(cmd.scope||!defs.size)return [cmd];
  if(memo.has(i))return memo.get(i);
  // the fixed names the command refers to, and the combinations of their values
  const names=new Set();
  for(const w of cmd.words)if(w.expand)for(const m of (raw(w)??'').matchAll(/\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*))/g)){const n=m[1]??m[2];const d=defs.get(n);if(d&&holds(d,i))names.add(n);}
  let combos=[new Map()];
  for(const n of names){combos=combos.flatMap(c=>defs.get(n).values.map(v=>new Map([...c,[n,v]])));if(combos.length>VARIANT_BOUND){combos=null;break;}}
  const out=!names.size||!combos?[cmd]:combos.map(vals=>({...cmd,words:cmd.words.map(w=>{if(!w.expand)return w;const v=resolveWord(raw(w),vals);return v===null?w:{...w,v,expand:false,resolved:true,subs:[]};})}));
  memo.set(i,out);
  return out;
 }};
}

// The text of a word as written (raw) with its references replaced by vals, or null (a part not fixed).
function resolveWord(raw,vals){
 if(raw===null)return null;
 let out='',q=null,i=0;
 for(;i<raw.length;i++){
  const c=raw[i];
  if(q==="'"){if(c==="'")q=null;else out+=c;continue;}
  if(c==='\\'){
   const n=raw[i+1];if(n===undefined)return null;
   if(q==='"'){if('$`"\\\n'.includes(n)){if(n!=='\n')out+=n;}else out+=c+n;}else if(n!=='\n')out+=n;
   i++;continue;
  }
  if(c==='`')return null;
  if(c==='$'){
   const m=/^\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*)(:\?)?\})/.exec(raw.slice(i));
   if(!m)return null;
   const name=m[1]??m[2],v=vals.get(name);
   if(v===undefined||v==='')return null;
   if(m[1]&&/^[[:]/.test(raw.slice(i+m[0].length)))return null;
   if(q===null&&!UNQUOTED_SAFE.test(v))return null;
   out+=v;i+=m[0].length-1;continue;
  }
  if(q==='"'){if(c==='"')q=null;else out+=c;continue;}
  if(c==="'"||c==='"'){q=c;continue;}
  if('*?[]{}~'.includes(c)||c==='='&&!out&&i===0)return null;
  out+=c;
 }
 return q===null?out:null;
}
