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
 * Nothing is fixed unless the whole text is of a grammar that sets no other variable: every command that runs is a
 * program, an assignment, the literal for loop, export of fixed names, or echo, cd, pwd, true, false or : (no other
 * builtin, not command, builtin or time before one), a program word that is only a reference to fixed names whose
 * every value is a program (#2766: G=gh; $G pr merge 12; not X=read; $X H), or eval whose words, with the values, are
 * only such commands with no assignment, keyword, expansion or parenthesis (#2739: C='gh pr view 1'; eval "$C"; not
 * eval 'H=x'); every $ is a plain reference, a command substitution or a special
 * parameter (outside single quotes, read with the nesting of $( … ): shellParts); no ( is attached to a word; no
 * (( … )), $[ … ], ANSI-C quote, IFS or {fd}> (see FIXED_BUILTINS). The builtins and the names the shells set or tie
 * (PARAMETERS: never fixed) are the shells' own lists. The single resolver of literal assignments (#2730 reuses it):
 * literalVariants(code).variantsOf(i) gives the command at position i of commands(lex(code)) with the values.
 * A caller keeps judging the command as written where a value would remove a call (src/merge-guard.mjs, mergeCalls).
 * A reference is replaced only in a word whose expansions are all such references (no command substitution, backquote,
 * ANSI-C quote, other parameter form), with no glob, brace or tilde outside quotes, and, outside double quotes, only by a
 * value without white space or a glob, brace or tilde character (the shell would split it or name files), never by an
 * empty one, and not before [ or : (zsh's subscript and modifiers). #2739: a word that is only an unquoted reference
 * ($C) to a value with white space and no glob, brace, tilde, quote, backslash or $ is read both as its split words
 * (bash, sh) and as one word (zsh), each a variant. Any other word stays as written. Only the commands
 * of this text are read: the code of another shell (sh -c '…$H') does not inherit an unexported variable.
 */
import {lex} from './bash-writes.mjs';
import {commands} from './external-change-guard.mjs';

export const VARIANT_BOUND=16;
const NAME=/^[A-Za-z_]\w*$/;
const ASSIGN=/^([A-Za-z_]\w*)=/;
// Text that may set a variable the text does not name, or run code that may set one, wherever it is (also quoted:
// the hook does not follow quotes into code a command may run): arithmetic, ${!…}, zsh's ${(…)…} flags (P names a
// variable by a value), an ANSI-C quote (its escapes may spell a name: read $'\x48'), IFS, a redirection that assigns
// a file descriptor to a name ({fd}>file).
const HIDDEN=/\(\(|\$\[|\$\{!|\$\{\(|\$'|\bIFS\b|\{[A-Za-z_]\w*\}\s*[<>]/;
// #2719 review 002 (H4) and the CodeRabbit findings of PR #2732 (${X:F=1}, printf %n, command -- read, [[ 1 -eq F=1 ]],
// zsh's shift 'F=0'), the design escalation: the text is read by a grammar that allows, not by listing the ways a
// variable can be set. Only the shell itself sets its variables (an external program cannot), and it may do so in any
// arithmetic (offsets, subscripts, the numeric operands of [[, test, shift, …), in a builtin's arguments or format, or
// in a zsh glob qualifier. So the text fixes its variables only when every command that runs is a program (a word not
// a builtin or keyword of bash or zsh), an assignment, the literal for loop, or one of FIXED_BUILTINS, which neither
// set a variable nor evaluate their arguments; every $ is a plain reference ($NAME, ${NAME}, ${NAME:?}), a command
// substitution (a subshell) or a special parameter; and no ( is attached to a word (a glob qualifier, an extglob, a
// process substitution). Anything else leaves every reference as written. A function or an alias that shadows a
// program is not read (as everywhere in the hook).
// The builtins, reserved words and parameters of the shells, as they print them (bash 3.2 and 5 by compgen -b, -k and
// -v in an empty environment; zsh 5.9 by ${(k)builtins}, ${(k)reswords} and ${(k)parameters} with every module loaded),
// and test/test_merge_literal_head.mjs checks that the shells installed where it runs print nothing outside them.
const SHELL_BUILTINS=[
 '!','-','.',':','[','[[',']]','alias','autoload','bg','bind','bindkey','break','builtin','bye','caller','cap','case',
 'cd','chdir','chgrp','chmod','chown','clone','command','compadd','comparguments','compcall','compctl','compdescribe',
 'compfiles','compgen','compgroups','complete','compopt','compquote','compset','comptags','comptry','compvalues',
 'continue','coproc','declare','dirs','disable','disown','do','done','echo','echotc','echoti','elif','else','emulate',
 'enable','end','esac','eval','example','exec','exit','export','false','fc','fg','fi','float','for','foreach',
 'function','functions','getcap','getln','getopts','hash','help','history','if','in','integer','jobs','kill','let',
 'limit','ln','local','log','logout','mapfile','mkdir','mv','nocorrect','noglob','pcre_compile','pcre_match',
 'pcre_study','popd','print','printf','private','pushd','pushln','pwd','r','read','readarray','readonly','rehash',
 'repeat','return','rm','rmdir','sched','select','set','setcap','setopt','shift','shopt','source','stat','strftime',
 'suspend','sync','syserror','sysopen','sysread','sysseek','syswrite','test','then','time','times','trap','true',
 'ttyctl','type','typeset','ulimit','umask','unalias','unfunction','unhash','unlimit','unset','unsetopt','until',
 'vared','wait','whence','where','which','while','zcompile','zcurses','zdelattr','zf_chgrp','zf_chmod','zf_chown',
 'zf_ln','zf_mkdir','zf_mv','zf_rm','zf_rmdir','zf_sync','zformat','zftp','zgetattr','zle','zlistattr','zmodload',
 'zparseopts','zprof','zpty','zregexparse','zselect','zsetattr','zsocket','zstat','zstyle','zsystem','ztcp','{','}',
];
const SHELL_PARAMETERS=[
 'ARGC','BASH','BASHOPTS','BASHPID','BASH_ALIASES','BASH_ARGC','BASH_ARGV','BASH_ARGV0','BASH_CMDS','BASH_COMMAND',
 'BASH_EXECUTION_STRING','BASH_LINENO','BASH_LOADABLES_PATH','BASH_MONOSECONDS','BASH_SOURCE','BASH_SUBSHELL',
 'BASH_VERSINFO','BASH_VERSION','CDPATH','COLUMNS','COMP_WORDBREAKS','CPUTYPE','DIRSTACK','EGID','EPOCHREALTIME',
 'EPOCHSECONDS','EUID','FIGNORE','FPATH','FUNCNEST','GID','GROUPS','HISTCHARS','HISTCMD','HISTSIZE','HOME','HOST',
 'HOSTNAME','HOSTTYPE','IFS','KEYBOARD_HACK','KEYTIMEOUT','LINENO','LINES','LISTMAX','LOGCHECK','LOGNAME','MACHTYPE',
 'MAILCHECK','MAILPATH','MANPATH','MODULE_PATH','NULLCMD','OLDPWD','OPTARG','OPTERR','OPTIND','OSTYPE','PATH','PPID',
 'PROMPT','PROMPT2','PROMPT3','PROMPT4','PS1','PS2','PS3','PS4','PSVAR','PWD','RANDOM','READNULLCMD','SAVEHIST',
 'SECONDS','SHELL','SHELLOPTS','SHLVL','SPROMPT','SRANDOM','TERM','TIMEFMT','TMPPREFIX','TRY_BLOCK_ERROR',
 'TRY_BLOCK_INTERRUPT','TTY','TTYIDLE','UID','USERNAME','VENDOR','WATCH','WATCHFMT','WORDCHARS','ZCURSES_COLORS',
 'ZCURSES_COLOR_PAIRS','ZFTP_PREFS','ZFTP_SESSION','ZFTP_TMOUT','ZFTP_VERBOSE','ZSH_ARGZERO','ZSH_EVAL_CONTEXT',
 'ZSH_EXECUTION_STRING','ZSH_NAME','ZSH_PATCHLEVEL','ZSH_SUBSHELL','ZSH_VERSION','_','aliases','argv','builtins',
 'cdpath','commands','dirstack','dis_aliases','dis_builtins','dis_functions','dis_functions_source','dis_galiases',
 'dis_patchars','dis_reswords','dis_saliases','epochtime','errnos','exarr','exint','exstr','fignore','fpath',
 'funcfiletrace','funcsourcetrace','funcstack','functions','functions_source','functrace','galiases','histchars',
 'history','historywords','jobdirs','jobstates','jobtexts','keymaps','langinfo','mailpath','manpath','mapfile',
 'module_path','modules','nameddirs','options','parameters','patchars','path','pipestatus','prompt','psvar',
 'reswords','saliases','signals','status','sysparams','termcap','terminfo','userdirs','usergroups','watch','widgets',
 'zcurses_attrs','zcurses_colors','zcurses_keycodes','zcurses_windows','zle_bracketed_paste','zsh_eval_context',
 'zsh_scheduled_events',
];
const MORE_BUILTINS=['alias','bg','bind','break','builtin','caller','cd','command','compgen','complete','compopt','continue','declare',
 'dirs','disown','echo','enable','eval','exec','exit','export','false','fc','fg','getopts','hash','help','history','jobs','kill','let','local',
 'logout','mapfile','popd','printf','pushd','pwd','read','readarray','readonly','return','set','shift','shopt','source','suspend','test',
 'times','trap','true','type','typeset','ulimit','umask','unalias','unset','wait','.',':','[','[[','function','coproc','case','select','time',
 // zsh
 'always','autoload','bindkey','bye','cap','chdir','clone','comparguments','compcall','compctl','compdescribe','compfiles','compgroups','compquote',
 'comptags','comptry','compvalues','compadd','compset','disable','echotc','echoti','emulate','float','functions','getcap','getln','hashinfo',
 'integer','limit','log','noglob','print','private','pushln','r','rehash','sched','setcap','setopt','stat','strftime','sysread','syswrite',
 'syserror','sysopen','sysseek','ttyctl','unfunction','unhash','unlimit','unsetopt','vared','whence','where','which','zcompile','zformat',
 'zftp','zle','zmodload','zparseopts','zprof','zpty','zregexparse','zsocket','zstyle','ztcp','zselect','zsystem','pcre_compile','pcre_match',
 'pcre_study','zcurses','zgdbm_open','zgdbm_get','zgdbm_set','repeat','foreach','nocorrect','zstat','zmathfunc','zargs','zcalc','zed','zmv','-','ztie','zuntie','zgdbmpath'];
// The words this file reads as the structure of the text (not as a command that runs), and the builtins of zsh's
// zsh/files module (rm, mkdir, …: loaded only on request, and they set no variable).
const STRUCTURE=new Set(['for','in','do','done','if','then','else','elif','fi','while','until','{','}','!']);
const ZSH_FILES=new Set(['chgrp','chmod','chown','ln','mkdir','mv','rm','rmdir','sync']);
export const BUILTINS=new Set([...SHELL_BUILTINS,...MORE_BUILTINS].filter(w=>!STRUCTURE.has(w)&&!ZSH_FILES.has(w)));
// Names the shells set themselves or tie to other state (a value read from them may not be the one assigned): never fixed.
export const PARAMETERS=new Set(SHELL_PARAMETERS);
const FIXED_BUILTINS=new Set(['echo','cd','pwd','true','false',':']);
// A $ that is not one of these (an operator form ${X:…}, ${X=…}, ${#…}, $((…)), $[…], zsh's $=X, $~X, $^X, $+X, a
// subscript $X[…]) leaves every reference as written.
const PLAIN_DOLLAR=/^\$(?:[A-Za-z_]\w*(?![\w[])|\{[A-Za-z_]\w*(?::\?)?\}|\((?!\()|[?$#!@*0-9-]|["\s)|;&]|$)/;
const ATTACHED_PAREN=/[^\s$(|&;`]\(/;
// The parts of code the parent shell may expand ($: outside single quotes) and may read as a pattern or a word's (
// (outside any quote: quoted text is a placeholder of the same length that is no space, so "/"( stays attached to
// its word). Text in single quotes is passed as written (a program or a subshell reads it, not this shell).
// With a here-document or a comment (a quote in either is not one) the whole text is used.
function shellParts(code,word=false){
 // #2732 review 003 H1: quotes nest inside a command substitution ("$(echo "'")"): the reading follows $( … ) as a new
 // level (its quotes are its own). With a backquote, case (its patterns end in a )), a here-document, a comment, or a
 // reading that does not end at the top level, the whole text is used.
 const whole={expands:code,bare:code};
 // (one word as lex read it holds no here-document, comment or case: only a backquote is not followed)
 if((word?/`/:/<<|(?:^|[\s;&|(])#|`|\bcase\b|\besac\b/).test(code))return whole;
 let expands='',bare='';
 // the stack of levels: 'u' (unquoted; the top, or the code of a $( … ) with its open parentheses), 'd' (double quotes),
 // 's' (single quotes)
 const stack=[{k:'u',depth:0}];
 for(let i=0;i<code.length;i++){
  const c=code[i],top=stack[stack.length-1];
  if(top.k==='s'){if(c==="'")stack.pop();expands+=' ';bare+='q';continue;}
  if(c==='\\'){const n=code[i+1]??'';expands+=c+n;bare+=top.k==='d'?'qq':c+n;i++;continue;}
  if(c==='$'&&code[i+1]==='('){stack.push({k:'u',depth:1,sub:true});expands+='$(';bare+='$(';i++;continue;}
  if(top.k==='d'){if(c==='"')stack.pop();expands+=c;bare+='q';continue;}
  // top.k==='u'
  if(c==="'"){stack.push({k:'s'});expands+=' ';bare+='q';continue;}
  if(c==='"'){stack.push({k:'d'});expands+=c;bare+='q';continue;}
  if(top.sub&&c==='(')top.depth++;
  if(top.sub&&c===')'&&--top.depth===0)stack.pop();
  expands+=c;bare+=c;
 }
 return stack.length===1?{expands,bare}:whole;
}
// Names the shell itself sets or ties to other state (bash and zsh): never fixed by an assignment.
const SPECIAL=/^(?:_.*|[A-Z_]*PWD|RANDOM|SRANDOM|SECONDS|LINENO|REPLY|reply|OPTARG|OPTIND|OPTERR|BASH\w*|ZSH\w*|PIPESTATUS|pipestatus|status|FUNCNAME|HISTCMD|EPOCH\w*|COLUMNS|LINES|PPID|UID|EUID|GID|EGID|USERNAME|MATCH|match|MBEGIN|MEND|mbegin|mend|argv|ARGC|path|PATH|cdpath|CDPATH|fpath|FPATH|manpath|MANPATH|psvar|HOME|SHLVL|PS\d|TMOUT|ERRNO|TTYIDLE|options|parameters|commands|functions|aliases|history|historywords|jobstates|jobtexts|jobdirs|modules|nameddirs|termcap|terminfo|userdirs|widgets|zsh_eval_context|signals|IFS|HISTFILE|COMP\w*|KEYMAP|BUFFER|CURSOR|LBUFFER|RBUFFER|TRY_BLOCK_\w+|LANG|LC_\w+)$/;
const RUN_PREFIX=new Set(['if','while','until','{','!','do','then','else','elif']);
const KEYWORDS=new Set(['do','then','else','elif','!']);
const OPEN={for:'done',select:'done',while:'done',until:'done',if:'fi','{':'}'};
const CLOSE=new Set(['done','fi','}']);
const UNQUOTED_SAFE=/^[^\s*?[\]{}~]+$/;
const identity=list=>({variantsOf:i=>list[i]?[list[i]]:[]});

// A pipe excludes only its own commands. A trailing & applies to the entire
// &&/|| list, so wait for its end before marking any command. If a compound is
// unfamiliar we cannot tell which subsequent separators belong to its body.
const SIMPLE_BUILTINS=new Set([...FIXED_BUILTINS,'export','eval','[','test','read','printf']);
export function foregroundLists(code,list,{allowProgramRefs=false}={}){
 const foreground=Array(list.length).fill(false),groups=[],pending=[];
 const raw=w=>Number.isInteger(w?.start)&&Number.isInteger(w.adjacent)?code.slice(w.start,w.adjacent):'';
 const bare=w=>w&&!w.expand&&!w.open&&raw(w).replace(/\\\n/g,'')===w.v?w.v:null;
 function understood({words,end},next){
  // commands() separates a keyword from a following subshell, e.g. then (a).
  const subshell=end===undefined&&next?.scope==='(';
  for(let k=0;k<words.length;k++){
   const w=words[k];
   if(ASSIGN.test(raw(w)))continue;
   const v=bare(w);
   if(CLOSE.has(v)){
    const expected=groups.pop();
    return k===0&&words.length===1&&(expected===v||v==='fi'&&expected==='branch');
   }
   if(v==='{'){groups.push('}');continue;}
   if(v==='if'){groups.push('then');continue;}
   // Each then body can end with elif, else or fi. Only fi closes the if.
   if(v==='elif'||v==='else'){
    if(k||groups.pop()!=='branch')return false;
    groups.push(v==='elif'?'then':'fi');
    continue;
   }
   if(v==='while'||v==='until'){groups.push('do');continue;}
   if(v==='for'){
    if(!NAME.test(bare(words[++k])??''))return false;
    // The optional in list can start on the next line. Without it, do
    // can also immediately follow the name.
    if(!words[k+1]){groups.push('in');return true;}
    const part=bare(words[++k]);
    if(part==='do'){groups.push('done');continue;}
    if(part!=='in')return false;
    groups.push('do');
    return true;
   }
   if(v==='in'){
    if(k||groups.pop()!=='in')return false;
    groups.push('do');
    return true;
   }
   if(v==='then'||v==='do'){
    const expected=groups.pop();
    if(k||expected!==v&&!(v==='do'&&expected==='in'))return false;
    groups.push(v==='then'?'branch':'done');
    continue;
   }
   if(v==='!'||v==='time'){
    if(v==='time'&&bare(words[k+1])==='-p')k++;
    if(v==='time'&&bare(words[k+1])==='--')k++;
    if(!words[k+1])return subshell||v==='!'&&end==='\n'&&next?'prefix':false;
    continue;
   }
   // Only the unambiguous short forms with a simple body.
   if(v==='repeat'||v==='coproc'){
    if(v==='repeat'&&!/^\d+$/.test(bare(words[++k])??''))return false;
    return k+2===words.length&&FIXED_BUILTINS.has(bare(words[k+1]));
   }
   // After a known simple command name, its arguments cannot open a group.
   // literalVariants verifies every resolved program word before using
   // any values. A standalone cd check cannot assume a reference is safe.
   if(w.expand)return allowProgramRefs&&REF_WORD.test(raw(w));
   return !w.open&&(SIMPLE_BUILTINS.has(w.v)||!STRUCTURE.has(v)&&!BUILTINS.has(w.v)&&!/[{}*?[\]]/.test(raw(w)));
  }
  return subshell&&RUN_PREFIX.has(bare(words.at(-1)))?'prefix':true;
 }
 const isPipe=op=>op==='|'||op==='|&';
 for(let i=0;i<list.length;i++){
  const {scope,start,end}=list[i];
  const next=list[i+1];
  if(scope==='('){groups.push(')');continue;}
  if(scope===')'){
   if(groups.pop()!==')')break;
   // commands() puts redirections after ) in a separate, wordless entry.
   if(end===undefined&&next?.redirs?.length&&!next.words.length)continue;
  }else{
   if(!groups.length&&!isPipe(start)&&!isPipe(end))pending.push(i);
   const form=understood(list[i],next);
   if(!form)break;
   if(form==='prefix')continue;
  }
  if(end===undefined&&next&&(groups.at(-1)!==')'||next.scope!==')'))break;
  if(groups.length)continue;
  if(end==='&&'||end==='||'||isPipe(end))continue;
  if(end!==undefined&&end!==';'&&end!=='\n'&&end!=='&')break;
  if(end!=='&')for(const j of pending)foreground[j]=true;
  pending.length=0;
 }
 return foreground;
}

// #2826: end offset of the complete top-level command containing each simple command.
// Keep a compound together: a later setter in a loop may run before the next iteration.
// With an uncertain boundary keep the whole text. literalVariants still checks the prefix itself.
export function commandEnds(code,list){
 const ends=Array(list.length).fill(code.length),stack=[];
 let from=0;
 for(let i=0;i<list.length;i++){
  const c=list[i];
  if(c.scope){
   if(c.scope==='(')stack.push(')');
   else if(stack.pop()!==')')break;
   continue;
  }
  const bare=w=>w&&!w.expand&&code.slice(w.start,w.adjacent)===w.v?w.v:null;
  let k=0;while(KEYWORDS.has(bare(c.words[k])))k++;
  const head=bare(c.words[k]);
  if(Object.hasOwn(OPEN,head))stack.push(OPEN[head]);
  else if(CLOSE.has(head)&&stack.pop()!==head)break;
  if(stack.length)continue;
  let end=c.words.at(-1)?.adjacent;
  for(const r of c.redirs)end=Math.max(end,r.target?.adjacent??code.length);
  if(c.end&&Number.isInteger(end))ends.fill(end,from,i+1);
  from=i+1;
 }
 return ends;
}

// #2817: the body of a here-document whose delimiter is quoted (<<'EOF', <<"EOF", <<\EOF) goes to its command as
// written: the shell neither expands nor parses it, so it sets no variable of this text and holds no reference. It is
// blanked with its operator and delimiter word (each character but a line break becomes a space, so every offset
// stays) before the text is read for what may set a variable (HIDDEN, shellParts, ATTACHED_PAREN), as a single-quoted
// string is read. The places are the lexer's (lex: a << inside quotes or a comment is no operator). A here-document
// whose delimiter is not quoted is expanded and stays read; one whose delimiter line is not found keeps the text as
// written. null: a delimiter word holds a $, read otherwise by another shell (the text fixes no value).
export function blankQuotedHeredocs(code,toks=lex(code)){
 const spans=[];
 for(const t of toks){
  if(t.t!=='redir'||t.heredoc===undefined&&t.delim===undefined)continue;
  // review 2817-001 M1: a delimiter word with a $ ($"E", $'\x45') is read otherwise by another shell (zsh has no $"…"):
  // where its here-document ends is not known, and the whole text is kept unread (literalVariants then fixes nothing)
  if(!Number.isInteger(t.delimAt)||/\$/.test(code.slice(t.delimAt,t.delimEnd)))return null;
  if(!t.quotedDelim)continue;
  if(!t.body?.closed||!Number.isInteger(t.at)||!Number.isInteger(t.delimEnd))return code;
  spans.push([t.at,t.delimEnd],[t.body.from,t.body.to]);
 }
 if(!spans.length)return code;
 let out='';
 // offsets are of UTF-16 code units: blank by them
 const blank=new Uint8Array(code.length);
 for(const [a,b] of spans)for(let j=a;j<b&&j<code.length;j++)if(code[j]!=='\n')blank[j]=1;
 for(let j=0;j<code.length;j++)out+=blank[j]?' ':code[j];
 return out;
}
/** The variants of each simple command of code (commands(lex(code)) order, with the scopes): {variantsOf(i)}, each
 * a list of the command with its references to fixed names replaced (one per combination of loop values; the command as
 * written when it holds none, or more combinations than VARIANT_BOUND). options.chain (#2730): an assignment whose value
 * is built only from names fixed before it (B=/abs; A=$B/x) fixes its name too; without it (the merge guards) such a name
 * is not fixed. options.targets (#2730): the redirection targets are replaced too (cat > "$S/f"). */
export function literalVariants(code,options={}){
 const toks=typeof code==='string'?lex(code):[],list=typeof code==='string'?commands(toks):[];
 if(typeof code!=='string'||!code.includes('$'))return identity(list);
 const read=blankQuotedHeredocs(code,toks);
 if(read===null||HIDDEN.test(read))return identity(list);
 const parts=shellParts(read);
 if(ATTACHED_PAREN.test(parts.bare))return identity(list);
 for(let j=parts.expands.indexOf('$');j>=0;j=parts.expands.indexOf('$',j+1))if(!PLAIN_DOLLAR.test(parts.expands.slice(j)))return identity(list);
 const raw=w=>Number.isInteger(w?.start)&&Number.isInteger(w?.adjacent)?code.slice(w.start,w.adjacent):null;
 // The definitions: name -> {at (the place of its word), from (the first command it holds for), to (past the last),
 // values, chain (an assignment after &&: the commands from it to the use must be joined by &&)}.
 const defs=new Map(),bad=new Set(),setters=new Map();
 const bump=name=>setters.set(name,(setters.get(name)??0)+1);
 const define=(name,d)=>{if(defs.has(name))bad.add(name);else defs.set(name,d);};
 const blocks=[];let depth=0,foreground=options.foreground;
 // the commands whose program word is a reference or eval (#2766, #2739): {i (the command), c (the place of the word), eval}
 const runs=[],tests=[];
 // whether the definition d holds for the command i (after it, and joined by && from it when it follows &&)
 const holds=(d,i)=>{
  if(i<d.from||i>=d.to)return false;
  if(d.chain===null||d.chain===undefined)return true;
  for(let j=d.chain;j<i;j++)if(list[j].scope||list[j].end!=='&&')return false;
  return !list[i].scope;
 };
 for(let i=0;i<list.length;i++){
  const cmd=list[i];
  if(cmd.scope){depth+=cmd.scope==='('?1:-1;if(depth<0)return identity(list);continue;}
  const words=cmd.words;
  // the places that may set a name: a word NAME=…, NAME+=… or NAME[…] anywhere (an assignment, also one before a command
  // or an argument that only looks like one), the name of a for or select, and the names given to read, unset or export
  for(const w of words){const m=/^([A-Za-z_]\w*)(?:\+?=|\[)/.exec(w.v);if(m)bump(m[1]);}
  // a word as written without quotes, escapes or expansions (a quoted keyword, "for", is a command name; H\=x and
  // H"="x are no assignments), or null
  const bare=w=>!w.expand&&raw(w)===w.v?w.v:null;
  const assignment=w=>{const r=raw(w);return r!==null&&ASSIGN.test(r)?ASSIGN.exec(r)[1]:null;};
  let k=0;while(k<words.length&&KEYWORDS.has(bare(words[k])))k++;
  const head=bare(words[k]??{});
  // the command that runs (after command, builtin, keywords and assignments): a program, or a builtin judged above
  let c=k;while(c<words.length&&(RUN_PREFIX.has(words[c].v)||assignment(words[c])))c++;
  const run=words[c];
  if(run){
   const r=raw(run);
   // #2766: a program word that is only a reference to a name (G=gh; $G pr merge 12, ${G}, "$G") is judged when the
   // definitions are known (checkRuns below): each of its values must be a program, never a builtin or keyword (#2756:
   // a path, "$S" after S=./m.sh, is such a program: it runs a file and sets no name)
   if(run.expand&&r!==null&&REF_WORD.test(r))runs.push({i,c,eval:false});
   else if(run.expand||r===null||run.v!=='['&&run.v!=='[['&&/[{}*?[\]]/.test(r))return identity(list);
   // #2739: eval is read only where its code, with the values, sets no variable (checkRuns below)
   else if(bare(run)==='eval')runs.push({i,c,eval:true});
   // Only the merge HEAD prefix retry admits restricted string and file tests.
   else if(options.tests===true&&(bare(run)==='['||bare(run)==='test'))tests.push({i,words:words.slice(c)});
   // export with bare NAME or NAME=value only (it sets those names); any other builtin, also command, builtin and time
   // before it, is refused
   else if(run.v==='export'){
    if(!words.slice(c+1).every(w=>{const b=bare(w);return b!==null&&(NAME.test(b)||assignment(w)&&NAME.test(assignment(w)));}))return identity(list);
    for(const w of words.slice(c+1))if(NAME.test(w.v))bump(w.v);
   }else if(BUILTINS.has(run.v)&&!FIXED_BUILTINS.has(run.v))return identity(list);
  }
  if(list[i+1]?.scope==='('&&list[i+2]?.scope===')')return identity(list);
  if(CLOSE.has(head)){const b=blocks.pop();if(!b||b.close!==head)return identity(list);if(b.loop)b.loop.to=i;}
  if(Object.hasOwn(OPEN,head)){
   const b={close:OPEN[head]};
   const name=bare(words[k+1]??{});
   if((head==='for'||head==='select')&&words[k+1])bump(words[k+1].v);
   if((head==='for'||head==='select')&&bare(words[k+2]??{})==='in'&&NAME.test(name??'')){
    const values=words.slice(k+3).map(w=>!w.expand&&raw(w)!==null&&!/[*?[\]{}~]/.test(raw(w))?w.v:null);
    if(head==='for'&&values.length&&!values.includes(null)&&!SPECIAL.test(name)&&!PARAMETERS.has(name))define(name,b.loop={at:words[k+1].start,from:i+1,to:list.length,values,loop:true});
    else bad.add(name);
   }
   blocks.push(b);
   continue;
  }
  const exported=bare(words[0]??{})==='export';
  const assigns=exported?words.slice(1):words;
  if(!assigns.length||!assigns.every(w=>assignment(w)))continue;
  foreground??=foregroundLists(code,list,{allowProgramRefs:true});
  const plain=k===0&&!blocks.length&&!depth&&!cmd.redirs.length&&[undefined,';','\n','&&'].includes(cmd.start)&&foreground[i];
  for(const w of assigns){
   const name=assignment(w);
   if(!plain||SPECIAL.test(name)||PARAMETERS.has(name)){bad.add(name);continue;}
   // #2730 (options.chain): a value built only from names fixed here (B=/abs; A=$B/x) is fixed too, as long as those
   // names stay fixed (deps: checked after every place is counted); any other expansion leaves the name not fixed
   let value=w.v.slice(name.length+1),deps=[];
   if(w.expand&&options.chain!==true){bad.add(name);continue;}
   if(w.expand){
    const r=raw(w)?.slice(name.length+1)??null,vals=new Map();
    for(const m of (r??'').matchAll(/\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*))/g)){
     const n=m[1]??m[2],d=defs.get(n);
     if(!d||d.loop||d.values.length!==1||!holds(d,i)){deps=null;break;}
     vals.set(n,d.values[0]);deps.push(n);
    }
    value=r!==null&&deps?.length?resolveWord(r,vals):null;
    if(value===null){bad.add(name);continue;}
   }
   define(name,{at:w.start,from:i+1,to:list.length,values:[value],chain:cmd.start==='&&'?i:null,deps});
  }
 }
 if(blocks.length||depth)return identity(list);
 // A defined name must have no place that may set it besides its definition. Only the builtins above can set a variable
 // (a program cannot), and they name it by such a word; a word that only holds the name (o/r, a commit message) sets
 // nothing.
 for(const name of [...defs.keys()]){
  // ${NAME=…}, ${NAME:=…} and zsh's ${NAME::=…} assign it: a braced form with = before its first } is refused; any
  // other form only reads it (not replaced: the word stays as written)
  const braced=[...code.matchAll(new RegExp(`\\$\\{${name}(?!\\w)`,'g'))].every(m=>!/^[^}]*=/.test(code.slice(m.index+name.length+2)));
  if(bad.has(name)||setters.get(name)!==1||!braced)defs.delete(name);
 }
 // a value built from a name that is not fixed in the end is not fixed either
 for(let changed=true;changed;){changed=false;for(const [name,d] of defs)if(d.deps?.some(n=>!defs.has(n))){defs.delete(name);changed=true;}}
 // A later setter may have invalidated a reference in an earlier test.
 for(const {i,words} of tests)if(!fixedTest(words,raw,name=>{
  const d=defs.get(name);
  return d&&holds(d,i)&&d.values.every(v=>UNQUOTED_SAFE.test(v));
 }))return identity(list);
 const memo=new Map();
 const variantsOf=i=>{
  const cmd=list[i];
  if(!cmd)return [];
  if(cmd.scope||!defs.size)return [cmd];
  if(memo.has(i))return memo.get(i);
  // the fixed names the command refers to, and the combinations of their values
  const names=new Set();
  // #2730: the target of a redirection (cat > "$S/f") is a word of the command too
  const targets=options.targets===true?cmd.redirs.map(r=>r.target).filter(Boolean):[];
  for(const w of [...cmd.words,...targets])if(w.expand)for(const m of (raw(w)??'').matchAll(/\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*))/g)){const n=m[1]??m[2];const d=defs.get(n);if(d&&holds(d,i))names.add(n);}
  let combos=[new Map()];
  for(const n of names){combos=combos.flatMap(c=>defs.get(n).values.map(v=>new Map([...c,[n,v]])));if(combos.length>VARIANT_BOUND){combos=null;break;}}
  const word=(w,v)=>({...w,v,expand:false,resolved:true,subs:[],exps:[]});
  const fix=vals=>w=>{if(!w.expand)return w;const v=resolveWord(raw(w),vals);return v===null?w:word(w,v);};
  // #2739: a word that is only an unquoted reference ($C) to a value with white space is read both ways: split into its
  // words (bash, and sh: C='gh pr merge 12'; $C runs gh) and as one word (zsh without SH_WORD_SPLIT runs the program
  // named "gh pr merge 12"). Only a value whose words hold no glob, brace, tilde, quote, backslash or $ (the shell
  // passes them as written) is split; any other stays as written.
  const ways=vals=>w=>{
   const m=w.expand?SPLIT_WORD.exec(raw(w)??''):null,v=m?vals.get(m[1]??m[2]):undefined;
   if(v===undefined||!/\s/.test(v)||!SPLITTABLE.test(v)||!v.trim())return [[fix(vals)(w)]];
   return [v.trim().split(/\s+/).map(x=>word(w,x)),[word(w,v)]];
  };
  let out=[cmd];
  if(names.size&&combos){
   out=[];
   for(const vals of combos){
    let lists=[[]];
    for(const w of cmd.words){lists=lists.flatMap(l=>ways(vals)(w).map(x=>[...l,...x]));if(lists.length>VARIANT_BOUND)break;}
    const redirs=options.targets===true?cmd.redirs.map(r=>r.target?{...r,target:fix(vals)(r.target)}:r):cmd.redirs;
    for(const words of lists)out.push({...cmd,words,redirs});
    if(out.length>VARIANT_BOUND||lists.length>VARIANT_BOUND){out=[cmd];break;}
   }
  }
  memo.set(i,out);
  return out;
 };
 // #2766, #2739: a program word that is a reference, and eval, are read only where every variant holds them resolved to
 // what sets no variable: a program word whose value is a program (not a builtin, keyword or the structure of the text:
 // X=read; $X H would set H), and eval code that, with the values, is only commands of programs or of FIXED_BUILTINS with
 // no assignment, expansion, keyword or parenthesis (eval 'H=x' sets H). Otherwise nothing is fixed, as before.
 for(const {i,c,eval:ev} of runs)for(const v of variantsOf(i)){
  const w=v.words[c];
  if(!w||!w.resolved&&!ev)return identity(list);
  if(!ev&&(BUILTINS.has(w.v)&&!FIXED_BUILTINS.has(w.v)||STRUCTURE.has(w.v)||RUN_PREFIX.has(w.v)))return identity(list);
  if(ev&&!plainCode(v.words.slice(c+1)))return identity(list);
 }
 return {variantsOf};
}

const REF_WORD=/^(?:\$[A-Za-z_]\w*|\$\{[A-Za-z_]\w*(?::\?)?\}|"\$[A-Za-z_]\w*"|"\$\{[A-Za-z_]\w*(?::\?)?\}")$/;
const SPLIT_WORD=/^\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*)(?::\?)?\})$/;
const SPLITTABLE=/^[^*?[\]{}~'"\\`$]+$/;
// In bash 3.2/5 and zsh 5.9 these exact arities and literal operators only compare
// strings or inspect a file. No operand is a variable name or an arithmetic expression
// to evaluate (unlike -v, -t or -eq). Keep each operand one word so it cannot supply a
// different operator. A quoted $(...) runs in a subshell and cannot set a parent variable.
function fixedTest(words,raw,fixed){
 const bracket=words[0].v==='[';
 if(bracket&&raw(words.at(-1))!==']')return false;
 const args=words.slice(1,bracket?-1:undefined);
 const operand=w=>{
  const r=raw(w);
  if(!r||w.open||w.dialect)return false;
  if(!w.expand)return resolveWord(r,new Map())!==null;
  const ref=SPLIT_WORD.exec(r);
  if(ref)return fixed(ref[1]??ref[2]);
  // Compare with the lexer's value to exclude concatenations such as "x"$X"".
  return r.startsWith('"')&&r.endsWith('"')&&!w.exps.some(e=>e.split||e.many)&&
   r.slice(1,-1).replace(/\\([$\x60"\\\n])/g,(m,x)=>x==='\n'?'':x)===w.v;
 };
 if(args.length===2)return /^-[znefdsrwxL]$/.test(raw(args[0]))&&operand(args[1]);
 return args.length===3&&['=','!=','=='].includes(raw(args[1]))&&operand(args[0])&&operand(args[2]);
}

// The words of eval (resolved or written without expansion) as code that sets no variable (see above), or false.
function plainCode(words){
 if(!words.length||words.some(w=>w.expand))return false;
 const code=words.map(w=>w.v).join(' ');
 if(/[$`()]/.test(code)||HIDDEN.test(code))return false;
 const cmds=commands(lex(code));
 return cmds.length>0&&cmds.every(c=>{
  if(c.scope||!c.words.length||c.words.some(w=>w.expand||/^[A-Za-z_]\w*(?:\+?=|\[)/.test(w.v)))return false;
  const n=c.words[0].v;
  return !(BUILTINS.has(n)&&!FIXED_BUILTINS.has(n))&&!STRUCTURE.has(n)&&!RUN_PREFIX.has(n);
 });
}

/* #2739 (the coordinator's decision on re-check 005: a list of the ways allowed, not of the ways refused): the text of
 * code (own) whose command a value names at run time (eval "$X", sh -c "$X", $X), with the text that may reach it
 * through the names it refers to, or the whole text (src) where that cannot be told. The text is followed only where
 * - every $ of own and of each value followed is a named variable ($X, ${X}) or a command substitution (its code is in
 *   the text), and the name is not one the shell sets (REPLY, PWD, …);
 * - every command of src either sets no variable to text (a program, one of TEXTLESS, the words of the structure) or sets
 *   names only in one of these ways, whose values are then the text of the name:
 *   - a literal assignment (X=…, X=(a b), also before a command or after export, local, declare, readonly, typeset
 *     without options),
 *   - the list of for X in …,
 *   - read (-r, -s) from a here-string (read -r X <<< …) or from a pipe of plain commands (… | read X,
 *     … | while read -r X; do …; done, … done <<< …),
 *   and code not read itself (eval "$c", $X, at any place): it may set any name, so its words and its input join the
 *   text of every name (at: the start of the command whose code own is, whose own setting comes from this text);
 * - the input of a command is a here-string, a pipe from a plain command (its words and its own input), the input of
 *   the loop or group around it, or none written (the session's); a value or own holding a substitution ($(cat))
 *   brings the input of its command too.
 * whole: the command the hook was given. Where src is the code of another shell in it (sh -c '…', $(…)), the setters of
 * whole are read too (export X=…; sh -c 'eval "$X"': the shell inherits them). Anything else is the whole text, as for
 * the code of a runner (flock -c "$X", whose reading uses whole too): a positional parameter ($1, $@), ${!N}, ${X:-…}
 * and every other form of $ in what is followed, a $ form literalVariants does not allow anywhere in src (${X=…}, zsh's
 * ${X::=…}) and a ( attached to a word (a glob qualifier), a for without in, case, any other builtin (source, printf -v, mapfile, declare -n, set -A,
 * …), X[0]=…, another input (a file, < <(…), a here-document, another descriptor). A name no command sets comes from
 * the environment: no text of the command. */
const NAMED_DOLLAR=/^\$(?:([A-Za-z_]\w*)(?![\w[])|\{([A-Za-z_]\w*)(?::\?)?\}|\((?!\())/;
const READ_OPTION=/^-[rs]+$/;
// The builtins that set no variable to text (at most a number or the shell's state: [ … -gt …], wait, exit), with
// no -v or -p option (printf -v X, wait -p X); also command -v or -V, time before a command, and cd (PWD, OLDPWD: the
// directories its words name).
const TEXTLESS=new Set([...FIXED_BUILTINS,'printf','test','[','exit','break','wait']);
const DECLARE=new Set(['export','local','declare','readonly','typeset']);
const SUBSTITUTION=/\$\(|`/;
// A ${…} that only reads (${X:-…}, ${X+…}, ${#X}, ${X[@]}, ${X%…}, ${X/…}, ${X:1}): its body's own $ are read apart. Any
// other (${X=…}, ${X:=…}, zsh's ${X::=…}, flags ${(…)…}, ${!…}) is not allowed.
const READ_DOLLAR=/^\$\{#?(?:[A-Za-z_]\w*|[0-9@*#?$!-])(?:\[[^\]]*\])?(?:\}|:?[-+?]|%{1,2}|#{1,2}|\/{1,2}|:(?![:=]))/;
function setters(src,at){
 // re-check 006 M1: a $ form that may set a name anywhere in the text (${X=…}, zsh's ${X::=…}, ${(A)X=…}) or a ( attached
 // to a word (a zsh glob qualifier *(e:'X=…':) runs code): each word as written (and each here-document the shell
 // expands) is read with the grammar literalVariants allows, else the whole text
 const list=commands(lex(src));
 const raw=w=>Number.isInteger(w?.start)&&Number.isInteger(w?.adjacent)?src.slice(w.start,w.adjacent):null;
 const plain=t=>{for(let j=t.indexOf('$');j>=0;j=t.indexOf('$',j+1))if(!PLAIN_DOLLAR.test(t.slice(j))&&!READ_DOLLAR.test(t.slice(j)))return false;return true;};
 for(let i=0;i<list.length;i++){
  const c=list[i];
  if(c.scope)continue;
  // a ( right after a word (lexed as a subshell with no operator before it): only X=(…) and a function's f() are
  // read, else it may be a glob qualifier
  const n=list[i+1];
  if(n?.scope==='('&&!n.start&&c.words.length&&!/^[A-Za-z_]\w*\+?=$/.test(c.words.at(-1).v)&&list[i+2]?.scope!==')')return null;
  for(const w of [...c.words,...c.redirs.map(r=>r.target).filter(Boolean)]){
   const r=raw(w);
   if(r===null)return null;
   const p=shellParts(r,true);
   if(ATTACHED_PAREN.test(p.bare)||!plain(p.expands))return null;
  }
  if(c.redirs.some(r=>typeof r.heredoc==='string'&&!r.quoted&&!plain(r.heredoc)))return null;
 }

 // the compound (loop, if, group, subshell) each command is in: the index of the command that opens it, or -1
 const around=[],open=[];
 const opens=c=>{if(c.scope)return c.scope==='(';const ws=c.words.map(w=>w.v);let k=0;while(KEYWORDS.has(ws[k]))k++;return !!OPEN[ws[k]];};
 for(let i=0;i<list.length;i++){
  const c=list[i];
  if(c.scope===')'||!c.scope&&CLOSE.has(c.words[0]?.v)){around.push(open.length?open[open.length-1]:-1);open.pop();continue;}
  around.push(open.length?open[open.length-1]:-1);
  if(opens(c))open.push(i);
 }
 // the redirections of a compound: those of its done, fi or }, or of the (empty) command after a subshell's )
 const closer=o=>{
  for(let j=o+1;j<list.length;j++)if(around[j]===o&&(list[o].scope?list[j].scope===')':!list[j].scope&&CLOSE.has(list[j].words[0]?.v)))
   return list[o].scope?(list[j+1]&&!list[j+1].scope&&!list[j+1].words.length?list[j+1]:{redirs:[]}):list[j];
  return null;
 };
 // the text of the input a command may read, or null where it is not one listed: the here-strings of fd 0 on it, the
 // words of plain commands piped into it (and their input), and the input of the compounds around it (the redirections
 // of their done, fi or }, the pipe into them); [] where none is written (the session's)
 const join=(...ts)=>ts.includes(null)?null:ts.flat();
 const written=c=>c.redirs.some(r=>r.heredoc!==undefined||/^</.test(r.op)&&!(r.op==='<<<'&&(r.fd===0||r.fd==null)))?null:c.redirs.flatMap(r=>r.op==='<<<'&&r.target?[r.target.v]:[]);
 const piped=i=>{
  const c=list[i];
  if(c.start!=='|'&&c.start!=='|&')return [];
  const p=list[i-1];
  return !p||p.scope||!p.words.length||CLOSE.has(p.words[0].v)?null:join(p.words.map(w=>w.v),input(i-1));
 };
 const compound=o=>{const end=closer(o);return end?join(written(end),piped(o),around[o]<0?[]:compound(around[o])):null;};
 const input=i=>{const c=list[i],o=!c.scope&&opens(c)?i:around[i];return join(written(c),piped(i),o<0?[]:compound(o));};
 const values=new Map(),anyName=[];
 let selfInput=[],bad=false;
 // a value holding a substitution ($(cat), `cat`) reads the input of the command it is in
 const add=(n,vs,i)=>{
  if(!values.has(n))values.set(n,[]);
  values.get(n).push(...vs);
  if(vs.some(v=>SUBSTITUTION.test(v))){const t=input(i);if(t)values.get(n).push(...t);else bad=true;}
 };
 for(let i=0;i<list.length;i++){
  const c=list[i];
  if(c.scope)continue;
  // the input of the command whose code own is (a substitution in own reads it)
  if(at!==undefined&&c.words[0]?.start===at)selfInput=input(i);
  const ws=c.words.map(w=>w.v);
  let k=0;while(KEYWORDS.has(ws[k])||RUN_PREFIX.has(ws[k])||ws[k]==='time'||ws[k]==='-p'&&ws[k-1]==='time')k++;
  // case (its patterns end in a ) that is no subshell) is not followed
  if(ws[k]==='case')return null;
  for(;k<ws.length;k++){
   const m=/^([A-Za-z_]\w*)\+?=/.exec(ws[k]);
   if(!m)break;
   // an array written out (X=(a b)): the words up to its )
   if(ws[k]===m[0]&&k===ws.length-1&&list[i+1]?.scope==='('){
    let j=i+2;
    for(;j<list.length&&!list[j].scope;j++)add(m[1],list[j].words.map(w=>w.v),i);
    if(list[j]?.scope!==')')return null;
    i=j;break;
   }
   add(m[1],[ws[k].slice(m[0].length)],i);
  }
  if(k<ws.length&&/^[A-Za-z_]\w*\[/.test(ws[k]))return null;
  const run=c.words[k];
  if(!run||CLOSE.has(run.v))continue;
  if(run.expand||run.v==='eval'){
   const text=input(i);
   if(!text)return null;
   // (not the command whose code this is: what it sets comes from its own code, which is this text)
   if(c.words[0]?.start!==at)anyName.push(...c.words.slice(k).map(w=>w.v),...text);
   continue;
  }
  if(run.v==='for'||run.v==='select'){
   if(ws[k+2]!=='in'||!NAME.test(ws[k+1]??''))return null;
   add(ws[k+1],ws.slice(k+3),i);
   continue;
  }
  if(run.v==='read'){
   const names=ws.slice(k+1).filter(w=>!READ_OPTION.test(w));
   const text=input(i);
   // read from the session's input (none written) is not one listed
   if(!names.length||!names.every(n=>NAME.test(n))||!text?.length)return null;
   for(const n of names)add(n,text,i);
   continue;
  }
  if(DECLARE.has(run.v)){
   for(const w of ws.slice(k+1)){
    const m=/^([A-Za-z_]\w*)(?:\+?=|$)/.exec(w);
    if(!m)return null;
    add(m[1],[w.slice(m[0].length)],i);
   }
   continue;
  }
  // cd sets PWD and OLDPWD to the directories its words name
  if(run.v==='cd'||run.v==='pushd'||run.v==='popd'){add('PWD',ws.slice(k+1),i);add('OLDPWD',ws.slice(k+1),i);continue;}
  if(run.v==='command'?!/^-[vV]$/.test(ws[k+1]??''):BUILTINS.has(run.v)&&(!TEXTLESS.has(run.v)||ws.slice(k+1).some(w=>/^-\w*[vp]/.test(w))))return null;
 }
 return bad?null:{values,anyName,selfInput};
}
export function valueText(own,src,at,whole=src){
 if(typeof src!=='string')return own;
 // the setters of the code, and in the code of another shell those of the command around it too (X=… sh -c 'eval "$X"',
 // export X=…: the shell inherits them)
 const inner=setters(src,at),outer=whole===src?inner:setters(whole);
 if(!inner||!outer)return whole;
 const values=new Map(inner.values),anyName=[...inner.anyName,...(outer===inner?[]:outer.anyName)];
 if(outer!==inner)for(const [n,vs] of outer.values)values.set(n,[...values.get(n)??[],...vs]);
 // own holding a substitution (eval "$(cat)") reads the input of its command
 const first=SUBSTITUTION.test(own)?inner.selfInput:[];
 if(!first)return whole;
 const parts=[own,...first],seen=new Set(),todo=[own,...first];
 while(todo.length){
  const t=todo.pop();
  for(let i=t.indexOf('$');i>=0;i=t.indexOf('$',i+1)){
   const m=NAMED_DOLLAR.exec(t.slice(i));
   if(!m)return whole;
   const n=m[1]??m[2];
   if(!n||seen.has(n))continue;
   if((SPECIAL.test(n)||PARAMETERS.has(n))&&n!=='PWD'&&n!=='OLDPWD')return whole;
   seen.add(n);
   const vs=[...values.get(n)??[],...anyName];
   parts.push(...vs);todo.push(...vs);
  }
 }
 return parts.join('\n');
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
