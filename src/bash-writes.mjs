/** Static reading of a Bash command for the #2039 C4改 hook: whether it runs the ASC `start` (and its --path values) and
 * which files it writes as far as the text shows. A quote-aware lexer of the POSIX/Bash subset agents write (quotes,
 * escapes, $()/``/${} kept inside a word, operators, redirections, here-documents and here-strings, comments); nothing is
 * run or expanded. Writes: output redirections, tee, sed -i, perl -i, cp/mv/install/ln/touch/truncate/rm/dd of=, patch and
 * git apply, sh/bash -c strings, and embedded interpreters (python/node/ruby/perl code given inline, by -c/-e or on
 * stdin) only when the code shows a write API or a write mode. A write whose target is not static gives a null path.
 * It also tells whether the command writes the text of a commit or a PR (#2076). A launcher (mise exec --, uv run,
 * setsid …) is read with the grammar of the external-change guard when the caller gives it ({launch}: launchStarts,
 * launchDirs, launchPlace and launchCodes of src/external-change-guard.mjs, which reads the LAUNCHERS table; this module
 * is below that guard, which imports its lexer, so it takes them as an argument), and the command it starts is read as
 * one written alone (#2694). Without {launch}, a launcher is read like every other program, as before. */

const OPS=['&&','||',';;','|&','>>','>|','&>>','&>','<<<','<<-','<<','<>','>&','<&','|',';','&','(',')','<','>'];
const REDIR=new Set(['>>','>|','&>>','&>','<<<','<<-','<<','<>','>&','<&','<','>']);
const SEP=new Set(['&&','||',';;','|&','|',';','&','(',')','\n']);
// #2186: the first characters of OPS; another character cannot start an operator, so OPS is not searched there (time).
const OP_START=new Set('&|;<>()');
const opAt=(s,i)=>OP_START.has(s[i])&&OPS.some(o=>s.startsWith(o,i));
// A run of characters that a word takes as they are (none ends the word, quotes, expands or globs): taken at once (time).
const PLAIN_RUN=/[^ \t\n&|;<>()\\'"$`*?[\]]+/y;
// Balanced $( ), ${ }, $(( )) and backquotes are kept in the word as written (not analysed). A $'…' in them is ANSI-C
// quoted (#2640 step 2: $'\'' does not end at its \').
// posix (#2640 step 2, re-check N4): the end as zsh, dash and bash in POSIX mode find it, where a ' and a $' in a ${…} in
// double-quoted text are characters (bash pairs them). lex compares both ends (dialect).
function skipBalanced(s,i,open,close,posix=false){return scanEnd(s,i,{k:'bal',open,close,depth:0},posix);}
// #2640 (step 2, new initial review 008 M1): the ends of skipBalanced, skipDouble and braceEnd, found in one pass with an
// explicit stack of the open constructs (bal: a balanced pair; dq: double-quoted text; brace: the body of a ${…} that is
// in double-quoted text, or that braceEnd was given): its time is linear in the text and it does not recurse, however
// deep "${a:-"${a:-…}"}" or $( "$( … )" ) nest (they recursed into each other before).
function scanEnd(s,i,first,posix){
 const stack=[first];
 const close=()=>{stack.pop();return stack.length===0;};
 for(;i<s.length;i++){
  const c=s[i],f=stack.at(-1);
  if(c==='\\'){i++;continue;}
  if(f.k==='dq'){
   if(c==='"'){if(close())return i;continue;}
   if(c==='$'&&s[i+1]==='('){stack.push({k:'bal',open:'(',close:')',depth:1});i++;continue;}
   if(c==='$'&&s[i+1]==='{'){stack.push({k:'brace',depth:1});i++;continue;}
   if(c==='`')i=backquote(s,i+1).end;
   continue;
  }
  if(f.k==='bal'){
   if(c==='$'&&s[i+1]==="'"){i=ansiC(s,i+2).end-1;continue;}
   if(c==="'"){const j=s.indexOf("'",i+1);if(j<0)return s.length;i=j;continue;}
   if(c==='"'){stack.push({k:'dq'});continue;}
   // the body of an unquoted ${…} (param): only a ${ nests; a bare { is a character in bash, dash and POSIX-mode bash
   // (echo ${X:-{}; rm -rf /tmp ends at the first }), and zsh nests it (posix: the ends differ, the word is a dialect)
   if(f.param){
    if(c==='$'&&s[i+1]==='{'){f.depth++;i++;continue;}
    if(c==='{'){if(posix)f.depth++;continue;}
    if(c==='}'&&--f.depth===0&&close())return i;
    continue;
   }
   if(c===f.open)f.depth++;
   else if(c===f.close&&--f.depth===0&&close())return i;
   continue;
  }
  if(!posix&&c==='$'&&s[i+1]==="'"){i=ansiC(s,i+2).end-1;continue;}
  if(!posix&&c==="'"){const j=s.indexOf("'",i+1);if(j<0)return s.length;i=j;continue;}
  if(c==='"'){stack.push({k:'dq'});continue;}
  if(c==='$'&&s[i+1]==='('){stack.push({k:'bal',open:'(',close:')',depth:1});i++;continue;}
  if(c==='`'){i=backquote(s,i+1).end;continue;}
  // CodeRabbit (PR #2679): only a ${ nests in the body of a ${…} in double-quoted text; a bare { is a character there in
  // every shell ("${X:-{}"; rm -rf /tmp ends at the first })
  if(c==='$'&&s[i+1]==='{'){f.depth++;i++;continue;}
  if(c==='}'&&--f.depth===0&&close())return i;
 }
 return s.length;
}
// #2186: a backquoted substitution whose text starts at i: the index of its closing ` (s.length if none) and its code. Inside
// backquotes a backslash keeps $, ` and \ from their meaning (\` is a nested backquote, not the end), and the shell runs
// the text with those backslashes removed, so `echo \`rm -rf ~\`` runs echo `rm -rf ~` (it ended at \` before).
function backquote(s,i){
 let j=i;
 while(j<s.length&&s[j]!=='`'){if(s[j]==='\\')j++;j++;}
 const end=Math.min(j,s.length);
 return {end,code:s.slice(i,end).replace(/\\([$`\\])/g,'$1')};
}
// The end of double-quoted text from i. A ${…} in it is skipped whole: a "…" in its body is quoted again (bash:
// "${R:-"$(echo o/r)"}" is one word), it does not end the text (#2640 step 2).
function skipDouble(s,i,posix=false){return scanEnd(s,i,{k:'dq'},posix);}
// The code of the command substitutions $(…) and `…` that run in raw text: double-quoted text (an escaped \$ or \` is
// data) or, with quotes, unquoted text such as ${…}, $((…)) and [[…]] (a single-quoted part is data). Read by
// expansionsIn, the one reading of the expansions in a text.
// Whether a word of the tokens ends elsewhere in bash than in zsh, dash and bash in POSIX mode (#2640 step 2, re-check N4).
export const dialectIn=tokens=>tokens.some(t=>t.dialect===true);
// #2700 (review M1): the texts a code in that form may hold, for the delete and merge guards to name its refusal by the
// words in it (never to pass it). unquoted pairs each $' with the next ', and a $' that one reading takes as a character
// (the form's own ${X:-$'}) pairs every later $'…' wrongly (g$'h' was read g$h). So the text is also read from just after
// each $', as if that $' were characters. More than DIALECT_STARTS of them: null (not known: the callers take every word).
const DIALECT_STARTS=16;
export function dialectTexts(code){
 const starts=[];for(let i=code.indexOf("$'");i>=0;i=code.indexOf("$'",i+2))starts.push(i+2);
 if(starts.length>DIALECT_STARTS)return null;
 return [unquoted(code),...starts.map(i=>unquoted(code.slice(i)))];
}
/** Whether a code in that form may hold a word of re in one of its texts (true when the texts are not known). */
export const dialectHolds=(code,re)=>{const texts=dialectTexts(code);return texts===null||texts.some(t=>re.test(t));};
export const substitutionsIn=(raw,quotes=false)=>expansionsIn(raw,{quoted:!quotes}).exps.filter(x=>x.kind==='cmd').map(x=>x.code);
// Whether the $( at i, whose ) is at e, is arithmetic $((…)): its inner ( closes just before e. bash runs $((echo a) ) as
// a command substitution of a subshell.
const arithmetic=(s,i,e)=>s[i+2]==='('&&skipBalanced(s,i+2,'(',')')===e-1;
// The end (the index of its }) of the ${ whose { is at i. A "…", a '…' and a $'…' in it are skipped as pairs, also in
// double-quoted text and here-documents (bash 3.2 and 5.2: "${X:-'}'}" is '}', "${X:-$'"'}"; gh pr merge 1 # }" ends at
// the " after its }, review N3 of #2640 step 2). With posix (only reached in double-quoted text) a ' and a $' are
// characters, as zsh, dash and bash in POSIX mode read them (review N4). Where the ' is a character for the expansion
// ("${X:-'$(echo a)'}" runs the substitution), expansionsIn reads the body again.
function braceEnd(s,i,posix=false){return scanEnd(s,i+1,{k:'brace',depth:1},posix);}
// The end of an unquoted ${…} whose { is at i (lex)
function paramEnd(s,i,posix=false){return scanEnd(s,i+1,{k:'bal',open:'{',close:'}',depth:1,param:true},posix);}
/**
 * #2640 (step 2, review N2): the expansions that the shell makes in the text raw, in order: the one reading of them, from
 * which lex records each word's (exps) and the guards read it (expansionsOf). Each is {kind ('var': a parameter $x, ${…};
 * 'cmd': a command substitution $(…) or `…`, with its code; 'arith': $((…)); 'ansi': a $'…' that another shell may read
 * otherwise), split (its value is split into words: outside double quotes and not in arithmetic), at (where it starts
 * in raw, plus off; one in the body of ${…} or $((…)) has the place of the outermost)}. Not inside a command substitution
 * (its code is lexed again by its reader). many: a parameter that gives a word per item also in double quotes ($@,
 * ${@…}, ${a[@]…}, ${!p@}, ${!a[@]}; not ${#a[@]}, $* or ${a[*]}). quoted: raw is double-quoted text or a here-document
 * (a quote is a character);
 * else unquoted text such as the body of ${…} (a single-quoted part is data, a double-quoted part is quoted, $'…' is
 * ANSI-C). slash: the place of the last literal / outside the expansions (-1: none).
 */
// the body of a ${…} that gives a word per item (${@}, ${@:2}, ${a[@]}, ${a[@]:1}, ${!p@}, ${!a[@]})
const MANY=/^(?:@|!?[A-Za-z_]\w*\[@\]|![A-Za-z_]\w*@)(?![\w[])/;
// #2640 (step 2, new initial review 008 M1): the levels of ${…}, $((…)) and "…" read into; below them a body is not read
// and is recorded as a command substitution of its text, split (the guards read it as code, and refuse a word of an
// operation filled by it): the time stays linear (each level reads the text once) and the recursion bounded.
const EXPANSION_LEVELS=16;
export function expansionsIn(raw,{quoted=false,split=!quoted,off=0,outer=null,level=0}={}){
 const exps=[];let slash=-1;
 const add=(kind,i,code)=>{const x={kind,split,at:outer??off+i};if(code!==undefined)x.code=code;exps.push(x);};
 const body=(text,i,more)=>{
  if(level>=EXPANSION_LEVELS){exps.push({kind:'cmd',split:true,at:outer??off+i,code:text});return;}
  for(const x of expansionsIn(text,{quoted,split,outer:outer??off+i,level:level+1,...more}).exps)exps.push(x);
 };
 for(let i=0;i<raw.length;i++){
  const c=raw[i];
  if(c==='\\'){i++;if(raw[i]==='/')slash=off+i;continue;}
  if(c==='/'){slash=off+i;continue;}
  // CodeRabbit (PR #2679): the last / of the single-quoted part, searched in that part only (linear in the text)
  if(!quoted&&c==="'"){const j=raw.indexOf("'",i+1),e=j<0?raw.length:j;for(let k=e-1;k>i;k--)if(raw[k]==='/'){slash=off+k;break;}i=e;continue;}
  if(!quoted&&c==='"'){
   const e=skipDouble(raw,i+1);
   if(level>=EXPANSION_LEVELS){exps.push({kind:'cmd',split:true,at:outer??off+i,code:raw.slice(i+1,e)});i=e;continue;}
   const r=expansionsIn(raw.slice(i+1,e),{quoted:true,split:false,off:off+i+1,outer,level:level+1});
   for(const x of r.exps)exps.push(x);if(r.slash>=0)slash=r.slash;i=e;continue;
  }
  if(c==='`'){const b=backquote(raw,i+1);add('cmd',i,b.code);i=b.end;continue;}
  if(c!=='$')continue;
  const d=raw[i+1]??'';
  if(!quoted&&d==="'"){const a=ansiC(raw,i+2);if(!a.exact)add('ansi',i);i=a.end-1;continue;}
  if(d==='('){
   const e=skipBalanced(raw,i+1,'(',')');
   if(arithmetic(raw,i,e)){add('arith',i);body(raw.slice(i+2,e),i,{split:false});}
   else add('cmd',i,raw.slice(i+2,e));
   i=e;continue;
  }
  if(d==='{'){const e=braceEnd(raw,i+1),b=raw.slice(i+2,e);add('var',i);if(MANY.test(b))exps.at(-1).many=true;body(b,i);i=e;continue;}
  if(/[\w@*#?$!-]/.test(d)){add('var',i);if(d==='@')exps.at(-1).many=true;i++;if(/[A-Za-z_]/.test(d))while(/\w/.test(raw[i+1]??''))i++;}
 }
 return {exps,slash};
}
/**
 * What the lexed word t expands, read from its record (lex: exps, slash) only: undefined when lex marks no expansion in
 * it, null when its record is not known (a token lexed otherwise: (( … )), [[ … ]], a process substitution; read as
 * expanding anything), else {any: it expands something; split: a value split into words (outside double quotes);
 * substitution: a command substitution split into words; command: a command substitution, quoted or not; tail: an
 * expansion after its last literal / (the name of a command run from a path: $(go env GOPATH)/bin/tool is not), or a
 * $'…' that another shell may read otherwise (its text, and the / in it, are not known); lead:
 * it starts with an expansion; many: a parameter that gives a word per item, quoted or not ("$@", "${a[@]}")}. split and substitution come from the same record: an unquoted ${X:-$(…)} splits, and
 * "${X:-$(…)}" and ${X:-"$(…)"} do not.
 */
export function expansionsOf(t){
 if(t?.expand!==true)return undefined;
 const e=t.exps;
 if(!Array.isArray(e))return null;
 return {any:e.length>0,split:e.some(x=>x.split),substitution:e.some(x=>x.kind==='cmd'&&x.split),command:e.some(x=>x.kind==='cmd'),
  tail:e.some(x=>x.kind==='ansi'||x.at>(t.slash??-1)),lead:e.some(x=>x.at===0),many:e.some(x=>x.many===true)};
}
// #2186, #2295: whether the text s may hold a word that re finds once it is lexed. A quote or a backslash ($'…' and $"…"
// included) can join the parts of a word (r'm', g\h, "gh", $'rm', a line continuation, the same nested in sh -c "…"), so a
// text with one of them may (the lexed words decide); a text without one holds the word as written or not at all. A test of
// the text before lexing only saves the lexing (the guards: src/external-change-guard.mjs, src/delete-guard.mjs,
// src/merge-guard.mjs). Brace expansion and variables are not read: lex does not expand them ($'…' escapes it decodes, ansiC).
export const QUOTED=/['"\\]/;
const SIMPLE_ESCAPES={a:'\x07',b:'\b',e:'\x1b',E:'\x1b',f:'\f',n:'\n',r:'\r',t:'\t',v:'\v','\\':'\\',"'":"'",'"':'"','?':'?'};
/**
 * The text of the ANSI-C quoted string $'…' whose body starts at from (after $'), as bash gives it, and the index after
 * its closing quote: \a \b \e \E \f \n \r \t \v \\ \' \" \?, \NNN (1 to 3 octal digits), \xHH (1 or 2 hex digits),
 * \uHHHH and \UHHHHHHHH (1 to 4 and 1 to 8), \cX (control-X); any other escape keeps its backslash, and a NUL ends the
 * text (bash drops the rest). A command named so ($'\x74erraform', $'\147h') is then read by the same rules as one
 * written plainly. exact is false when another shell or version may read it otherwise: an escape left with its backslash
 * (\z, \x{74}, \x without digits) or a NUL (bash ends the string there, zsh keeps it); lex then takes the word as not known.
 * nul records where an argv reading stops even if more text follows the quote.
 * keepNul (unquoted's fail-closed text): a NUL is a space and nothing is dropped.
 */
export function ansiC(s,from,{keepNul=false}={}){
 let t='',j=from,cut=false,exact=true;
 const add=x=>{if(cut)return;const k=keepNul?-1:x.indexOf('\0');if(k>=0){t+=x.slice(0,k);cut=true;exact=false;}else t+=keepNul?x.replaceAll('\0',' '):x;};
 const digits=(re,max)=>{let d='';while(d.length<max&&j<s.length&&re.test(s[j]))d+=s[j++];return d;};
 while(j<s.length&&s[j]!=="'"){
  if(s[j]!=='\\'){add(s[j++]);continue;}
  const e=s[j+1];j+=2;
  if(e===undefined)break;
  if(Object.hasOwn(SIMPLE_ESCAPES,e)){add(SIMPLE_ESCAPES[e]);continue;}
  if(/[0-7]/.test(e)){j--;add(String.fromCharCode(parseInt(digits(/[0-7]/,3),8)&0xff));continue;}
  if(e==='x'||e==='u'||e==='U'){
   const d=digits(/[0-9a-fA-F]/,e==='x'?2:e==='u'?4:8);
   if(!d){exact=false;add('\\'+e);continue;}
   const n=parseInt(d,16);add(e==='x'?String.fromCharCode(n):n<=0x10ffff?String.fromCodePoint(n):'');continue;
  }
  if(e==='c'&&j<s.length&&s[j]!=="'"&&s[j]!=='\\'){const x=s[j++];add(x==='?'?'\x7f':String.fromCharCode(x.toUpperCase().charCodeAt(0)&0x1f));continue;}
  exact=false;add('\\'+e);
 }
 return {text:t,end:j+1,exact,...cut?{nul:true}:{}};
}
// A brace expansion is taken apart to BRACE_LIMIT words at most (review: CodeRabbit, {,}{,}… doubles them); one with
// more, or nested, returns null. The argv reader keeps the bounded prefix
// and skips empty unquoted words without materializing every alternative.
const BRACE_LIMIT=64;
export function braceWords(v,budget={}){
 budget.left??=BRACE_LIMIT;
 const m=/^([^{}]*)\{([^{}]*)\}(.*)$/.exec(v);
 if(!m)return null;
 // A product of entirely empty lists also emits no argv, however many
 // combinations it denotes. Only collapse it when the whole word vanishes.
 if(budget.argv&&budget.left===BRACE_LIMIT&&!m[1]&&m[3]&&v.endsWith('}')&&
    v.slice(1,-1).split('}{').every(group=>group&&!group.replaceAll(',','')))return [];
 const out=[];
 for(let start=0,end;start<=m[2].length;start=end+1){
  end=m[2].indexOf(',',start);
  if(end<0)end=m[2].length;
  const candidate=m[1]+m[2].slice(start,end)+m[3];
  if(budget.argv&&!candidate)continue;
  // Charge the first result before descending to bound the stack too.
  if(--budget.left<0)return budget.argv?out:null;
  const r=braceWords(candidate,budget)??[candidate];
  if(!budget.argv){
   budget.left-=r.length-1;
   if(budget.left<0)return null;
  }
  out.push(...r);
  if(budget.left<0)break;
 }
 return out;
}
export const mayHold=(re,s)=>re.test(s)||QUOTED.test(s);
// #2186, #2330: the text of nested code that a guard does not read as commands (below the depth it reads to), with every
// line continuation, backslash and quote removed, and the $ of $'…' and $"…" (any deeper level may spell a word r"m", r\m,
// r$'m' or m$"erge"). The delete and merge guards refuse such code when this text holds their word (fail-closed).
export const unquoted=s=>s.replace(/\$'((?:\\[\s\S]|[^'\\])*)'?/g,(m,b)=>ansiC(b+"'",0,{keepNul:true}).text).replace(/\\\n/g,'').replace(/\\/g,'').replace(/\$(?=['"])/g,'').replace(/['"]/g,'');
// #2295 (carried from #2186 and PR #2304): the one contract of "these words are data, not run", for the three guards
// (src/external-change-guard.mjs, src/delete-guard.mjs, src/merge-guard.mjs). The arguments of a bare echo or printf
// print and run nothing only while (1) the names echo and printf are still the shell's own in every shell that reads a
// part of the Bash command, (2) printf sets nothing (-v, or a numeric format: zsh and ksh evaluate its argument as
// arithmetic, which assigns), (3) a shell started by the command reads no code before its own (BASH_ENV, ENV, ZDOTDIR,
// HOME, --rcfile, -i) and (4) for sealed, nothing in the command can read what they print. Listing the ways to break one
// of these and refusing them missed some (review H1: {ali,}as, BASH_ALIASES[echo]=, galiases[echo]=, a . after an
// assignment), so the test is the other way round: printData gives the data reading only to a Bash command made of the
// permitted simple form, and every other command is read as before #2295 (all its words may run). The form is tested on
// the whole text with its quotes and backslashes removed, in no order and at no depth: a word is what the text holds
// between blanks (space, tab, newline) and the operators ; & | < >, wherever it stands (the command of a nested sh -c is
// made of the same characters; whether a character is quoted, and at which depth, is not asked, so a quoted blank or
// operator ends a word here too, and no rule below relies on an operator to end a command). The permitted form:
// - no $, backquote, <<, backslash before a newline (it joins two lines in one shell and not in the one that reads \\
//   before it) or control character (but newline and tab) anywhere in the text as written;
// - every word is {} or made only of letters, digits, _ . / : = @ % + , - and characters above ASCII (so no brace, glob,
//   bracket, tilde, parenthesis, #, ! or ^: nothing expands into another word, defines a function or is a comment);
// - no word holds "alias" or "function" (any case), and no word is a builtin or a reserved word of bash, zsh, ksh or dash
//   (SHELL_WORDS) other than the ones that change no name and set no variable wherever they stand (HARMLESS; also : and
//   zsh's -, which runs the word after it; not wait, whose -p sets a variable in bash 5.1). A lone . is permitted right
//   after the word find (its starting point) only, with no < or > anywhere before it in the text (after a redirection
//   whose target ends in find, the . is the command);
// - the word after a shell (sh, bash, zsh, dash, ksh and the like: SHELL_NAME, also by a path or with a version) is -c,
//   and the one after that is no option and starts no redirection (an option may follow the redirection);
// - the word after printf does not start with - and starts no redirection, and with a printf anywhere every % is %s or %%;
// - a word with = stands only among the arguments of a bare echo or printf of the Bash command itself (so no assignment,
//   no env NAME=value).
// sealed: the text also has no | or > (what is printed goes to the Bash tool's output only).
// inert (re-check H-new): sealed, or what is printed can reach only programs that run nothing they read and write no file.
// A pipe or a file may carry it to code that runs it (xargs -I % sh -c %, parallel, a shell, a loop that reads, xargs -a
// f), so each | and each < or > of the text without quotes and backslashes (inertRoutes) is one of:
// - a | whose next word is a bare name of INERT_READERS (not a path, not after a line break, a redirection or &);
// - an || as written (not after a backslash; \|| and '|'| are a pipe after an argument | and are refused);
// - a copy of a stream or a closed one: < or >, then &, then a word of digits only or - (2>&1, >&2, >&-). A target that
//   is a file (> f, >> f, >& f, &> f, >| f, < f, <> f, also the null device) is refused.
// INERT_READERS: cat, head, tail, grep, wc. None has an option or an operand that runs a command or writes a file
// (checked: the manual pages of macOS 26 for the five, the GNU coreutils manual for cat, head, tail and wc, and the
// options of GNU grep 3.11). Left out on purpose: tee and uniq (an output file), sort (-o, --compress-program), sed (w,
// e), awk, less and more (a shell escape), xargs, env and every other name.
// Not tested (the environment the command starts in is the user's own): an alias or a function for these names made
// before the command, the startup files of the user's shells, and the files that a program of the command reads.
export const PRINTS=new Set(['echo','printf']);
const SHELL_WORDS=new Set(('alias autoload bg bind bindkey break builtin bye caller cap case cd chdir clone command compadd comparguments compcall compctl '
 +'compdescribe compfiles compgen compgroups complete compopt compquote compset comptags comptry compvalues continue coproc declare dirs disable disown do '
 +'done echo echotc echoti elif else emulate enable end enum esac eval exec exit export false fc fg fi float for foreach function functions getcap getln '
 +'getopts hash help hist history if in integer jobs kill let limit local log login logout mapfile newgrp nocorrect noglob popd print printf private pushd '
 +'pushln pwd r read readarray readonly rehash repeat return sched select set setcap setopt shift shopt sleep source stat strftime suspend syserror sysopen '
 +'sysread sysseek syswrite test then time times trap true ttyctl type typeset ulimit umask unalias unfunction unhash unlimit unset unsetopt until vared '
 +'vmap vpath wait whence where which while zcompile zcurses zformat zftp zgdbmpath zle zmodload zparseopts zprof zpty zregexparse zselect zsocket zstat '
 +'zstyle zsystem ztcp ztie zuntie alarm pcre_compile pcre_match pcre_study').split(' '));
const HARMLESS=new Set('echo printf cd chdir pushd popd dirs pwd true false exit kill sleep type which where whence if then else elif fi while until do done in'.split(' '));
const DATA_WORD=/^[\w./:=@%+,\-\u0080-\u{10FFFF}]+$/u,NAME_FAMILY=/alias|function/,SHELL_NAME=/^(?:r?ba|r?z|da|a|m?k|pdk|c|tc|fi|ya)?sh[\d.-]*$/;
const WORD_END=new Set(';&|<>\n');
const INERT_READERS=new Set('cat head tail grep wc'.split(' '));
const flat=s=>s.replace(/['"\\]/g,'');
// the blanks of the shell only: another space (a no-break space) is a character of its word
const flatWords=s=>flat(s).match(/[;&|<>\n]|[^ \t\n;&|<>]+/g)??[];
// The shell takes a redirection and its target out before it reads the words of a command, so a word "after" another may
// stand behind one (printf 2>f -v HOME x; <find . f and >'a b find' . f, where . is the command). optionAt: whether the
// word at j may be an option: it starts with -, or a redirection starts there (<, >, a number or & before one), whatever
// follows it.
const REDIRECTS=new Set('<>');
const optionAt=(words,j)=>{const t=words[j];return t!==undefined&&(t.startsWith('-')||REDIRECTS.has(t)||(t==='&'||/^\d+$/.test(t))&&REDIRECTS.has(words[j+1]));};
// Whether every pipe and redirection of the text is one of the routes of inert (above).
function inertRoutes(command){
 const words=flatWords(command.replace(/(?<!\\)\|\|/g,';'));
 for(let i=0;i<words.length;i++){
  const t=words[i];
  if(t==='|'&&!INERT_READERS.has(words[i+1]))return false;
  if(REDIRECTS.has(t)&&(words[i+1]!=='&'||!/^(?:\d+|-)$/.test(words[i+2]??'')))return false;
 }
 return true;
}
/** null, or {sealed, inert} when the Bash command has the permitted form (above): then the arguments of each bare echo
 * and printf in it (printsOnly), at any depth, are data. Time linear in the command. */
export function printData(command){
 if(/[$`\x00-\x08\x0b-\x1f\x7f]|<<|\\\n/.test(command))return null;
 const words=flatWords(command);let printf=false,redirected=false;
 for(let i=0;i<words.length;i++){
  const t=words[i];
  if(REDIRECTS.has(t))redirected=true;
  if(WORD_END.has(t)||t==='{}')continue;
  if(!DATA_WORD.test(t))return null;
  const w=t.toLowerCase();
  if(NAME_FAMILY.test(w))return null;
  if(w==='.'){if(words[i-1]!=='find'||redirected)return null;continue;}
  if(SHELL_WORDS.has(w)&&!HARMLESS.has(w))return null;
  if(SHELL_NAME.test(w.slice(w.lastIndexOf('/')+1))&&(words[i+1]!=='-c'||optionAt(words,i+2)))return null;
  if(w==='printf'){printf=true;if(optionAt(words,i+1))return null;}
 }
 if(printf&&/%(?![s%])/.test(flat(command).replace(/%%/g,'')))return null;
 // The text without the arguments of its own bare echo and printf commands: a word with = may stand only among them.
 let live='',at=0,head=null,target=false;
 for(const t of lex(command)){
  if(t.t==='op'){head=null;continue;}
  if(t.t==='redir'){target=true;continue;}
  if(target){target=false;continue;}
  if(head===null){head=t.v;continue;}
  if(PRINTS.has(head)&&t.start!==undefined){live+=command.slice(at,t.start)+' ';at=t.adjacent;}
 }
 if(flat(live+command.slice(at)).includes('='))return null;
 const sealed=!/[|>]/.test(command);
 return {sealed,inert:sealed||inertRoutes(command)};
}
/** Whether the first word of a command (lexed words, or their values) is a bare echo or printf (not a path, not after a
 * wrapper or an assignment) without a -v among its words. Its arguments are data where printData says so. */
export const printsOnly=words=>{const v=w=>typeof w==='string'?w:w.v;return words.length>0&&PRINTS.has(v(words[0]))&&!words.some(w=>v(w).startsWith('-v'));};
// Tokens: {t:'w', v (quotes removed), expand (a $ or ` outside single quotes), subs (the code of the command and
// process substitutions that run), exps and slash (the record of its expansions, places in v: expansionsIn; a word
// lexed by word() only), start? and adjacent (its offsets in s), open? (a quote, substitution or ${ } in it
// does not close before the end of s), dialect? (#2640 step 2, re-check N4: a ' or $' in a ${…} in double-quoted text
// ends it in bash elsewhere than in zsh, dash and bash in POSIX mode: where the word ends is not known; the guards refuse
// or ask, dialectIn)} | {t:'op', v} | {t:'redir', v, fd, heredoc?}.
// A here-document's redir also has at (the offset of << in s), delimAt and delimEnd (the place of its delimiter word) and, when its
// delimiter line is found, body {from, to} (from its first line to past that line) (#2817).
export function lex(s){
 const out=[],pending=[];let i=0;
 const word=()=>{
  let v='',expand=false,any=false,bracket=false,open=false,dialect=false,slash=-1;const subs=[],globs=[],exps=[];
  // the literal text t is added to v (its / are literal)
  const lit=t=>{const k=t.lastIndexOf('/');if(k>=0)slash=v.length+k;v+=t;};
  while(i<s.length){
   PLAIN_RUN.lastIndex=i;const run=PLAIN_RUN.exec(s);
   if(run){lit(run[0]);i+=run[0].length;any=true;continue;}
   const c=s[i];
   if(c===' '||c==='\t'||c==='\n'||opAt(s,i))break;
   any=true;
   if(c==='\\'){if(s[i+1]==='\n'){i+=2;continue;}lit(s[i+1]??'');i+=2;continue;}
   if(c==="'"){const j=s.indexOf("'",i+1);const e=j<0?s.length:j;if(j<0)open=true;lit(s.slice(i+1,e));i=e+1;continue;}
   // #2186 (review M1): $"…" (a translated string) is read as "…": r$"m" is rm to the shell.
   if(c==='$'&&s[i+1]==='"'){i++;continue;}
   // A $'…' that another shell may read otherwise is not known, as an expansion is (the guards ask about such a name).
   if(c==='$'&&s[i+1]==="'"){const a=ansiC(s,i+2);if(!a.exact){expand=true;exps.push({kind:'ansi',split:true,at:v.length,...a.nul?{nulAt:v.length+a.text.length}:{}});}lit(a.text);i=a.end;continue;}
   if(c==='"'){
    const e=skipDouble(s,i+1),inner=s.slice(i+1,e);if(e>=s.length)open=true;if(skipDouble(s,i+1,true)!==e)dialect=true;
    // the places in v of the record: the text before them with its escapes removed
    // (CodeRabbit, PR #2679: from the last place on, so many expansions in one word are placed in linear time; a place
    // before it is counted from the start, once: the last /)
    const unescape=t=>t.replace(/\\([$`"\\\n])/g,(m,x)=>x==='\n'?'':x),from=v.length;let lastK=0,lastN=0;
    const place=k=>{if(k<lastK)return from+unescape(inner.slice(0,k)).length;lastN+=unescape(inner.slice(lastK,k)).length;lastK=k;return from+lastN;};
    if(/[$`]/.test(inner)){
     expand=true;const r=expansionsIn(inner,{quoted:true});
     for(const x of r.exps){if(x.kind==='cmd')subs.push(x.code);exps.push({...x,at:place(x.at)});}
     if(r.slash>=0)slash=place(r.slash);
    }else{const k=inner.lastIndexOf('/');if(k>=0)slash=place(k);}
    v+=unescape(inner);i=e+1;continue;
   }
   // Keep unquoted ] too: it can end the nonliteral part of a bracket glob.
   if(c==='[')bracket=true;
   if('*?[$`'.includes(c)||(bracket&&c===']'))globs.push(v.length);
   if(c==='$'){
    expand=true;
    if(s[i+1]==='('||s[i+1]==='{'){
     const end=posix=>s[i+1]==='('?skipBalanced(s,i+1,'(',')',posix):paramEnd(s,i+1,posix);
     const e=end(false);if(e>=s.length)open=true;
     if(end(true)!==e)dialect=true;
     // one reading of the expansion and its body (expansionsIn), its places those of v
     for(const x of expansionsIn(s.slice(i,e+1)).exps){if(x.kind==='cmd')subs.push(x.code);exps.push({...x,at:v.length});}
     v+=s.slice(i,e+1);i=e+1;continue;
    }
    if(/[\w@*#?$!-]/.test(s[i+1]??''))exps.push({kind:'var',split:true,at:v.length,...s[i+1]==='@'?{many:true}:{}});
    v+=c;i++;continue;
   }
   if(c==='`'){expand=true;const b=backquote(s,i+1);if(b.end>=s.length)open=true;subs.push(b.code);exps.push({kind:'cmd',split:true,at:v.length,code:b.code});v+=s.slice(i,b.end+1);i=b.end+1;continue;}
   v+=c;i++;
  }
  return any?{t:'w',v,expand,subs,globs,exps,slash,...open?{open}:{},...dialect?{dialect}:{}}:null;
 };
 const readHeredocs=()=>{
  for(const h of pending.splice(0)){
   let body='';const from=i,closed=()=>{h.tok.body={from,to:Math.min(i,s.length),closed:true};};
   for(;;){
    if(i>=s.length)break;
    let e=s.indexOf('\n',i);if(e<0)e=s.length;
    const line=s.slice(i,e);i=e+1;
    if((h.strip?line.replace(/^\t+/,''):line)===h.delim){closed();break;}
    body+=line+'\n';
   }
   h.tok.heredoc=body;
  }
 };
 while(i<s.length){
  const c=s[i];
  if(c===' '||c==='\t'){i++;continue;}
  if(c==='\\'&&s[i+1]==='\n'){i+=2;continue;}
  if(c==='\n'){i++;out.push({t:'op',v:'\n'});if(pending.length)readHeredocs();continue;}
  if(c==='#'){while(i<s.length&&s[i]!=='\n')i++;continue;}
  // Arithmetic (( … )) and the test [[ … ]] are kept as one word: their < and > compare, they do not redirect.
  if(c==='('&&s[i+1]==='('){const e=skipBalanced(s,i,'(',')');out.push({t:'w',v:s.slice(i,e+1),expand:true,subs:substitutionsIn(s.slice(i+2,e-1),true),adjacent:e+1,...skipBalanced(s,i,'(',')',true)!==e?{dialect:true}:{}});i=e+1;continue;}
  if(c==='['&&s[i+1]==='['&&/[ \t]/.test(s[i+2]??'')){let e=s.indexOf(']]',i+2);while(e>0&&!/[ \t]/.test(s[e-1]))e=s.indexOf(']]',e+1);e=e<0?s.length:e+2;out.push({t:'w',v:s.slice(i,e),expand:true,subs:substitutionsIn(s.slice(i+2,e-2),true),adjacent:e});i=e;continue;}
  // Process substitution <(…) / >(…) is a word (not a redirection); its code is kept in subs and not analysed here.
  if((c==='<'||c==='>')&&s[i+1]==='('){const e=skipBalanced(s,i+1,'(',')');out.push({t:'w',v:s.slice(i,e+1),expand:true,subs:[s.slice(i+2,e)],adjacent:e+1,...skipBalanced(s,i+1,'(',')',true)!==e?{dialect:true}:{}});i=e+1;continue;}
  const op=OP_START.has(c)?OPS.find(o=>s.startsWith(o,i)):undefined;
  if(op){
   i+=op.length;
   if(REDIR.has(op)){
    const prev=out.at(-1);let fd=null;
    if(prev?.t==='w'&&/^\d+$/.test(prev.v)&&prev.adjacent===i-op.length){fd=Number(prev.v);out.pop();}
    const tok={t:'redir',v:op,fd};out.push(tok);
    if(op==='<<'||op==='<<-'){
     tok.at=i-op.length;
     while(s[i]===' '||s[i]==='\t')i++;
     const start=i,w=word();
     if(w){tok.delim=w.v;tok.delimAt=start;tok.delimEnd=i;pending.push({delim:w.v,strip:op==='<<-',tok});tok.quotedDelim=/['"\\]/.test(s.slice(start,i));}
    }
    continue;
   }
   out.push({t:'op',v:op});continue;
  }
  const start=i,w=word();
  // start..adjacent: the word as written (src/merge-guard.mjs tells `$A` from a quoted or escaped `$`, #2224).
  if(w){w.start=start;w.adjacent=i;out.push(w);}else i++;
 }
 return out;
}
// A shell option value is not a script name. With -s, positional arguments leave stdin as code.
export function shellCode(cw,redirs=[]){
 const input=()=>redirs.flatMap(r=>r.heredoc!==undefined?[r.heredoc]:r.op==='<<<'&&r.target?[r.target.v]:[]);
 // When option boundaries are uncertain, any of the words or stdin could be code.
 const candidates=()=>[...cw.slice(1),...input()];
 let stdin=false,command=false,i=1;
 for(;i<cw.length;i++){
  const v=cw[i];
  if(v==='--'||v==='-'){i++;break;}
  if(v==='--rcfile'||v==='--init-file'){if(++i>=cw.length)return candidates();continue;}
  if(/^--(?:noprofile|norc|posix|restricted|login|noediting|verbose|debugger)$/.test(v))continue;
  if(!/^[-+]/.test(v)){
   if(!command&&/[$`]/.test(v))return candidates();
   break;
  }
  if(!/^[-+][abcefhiklmnoprstuvxBCEHOPT]+$/.test(v))return candidates();
  if(v.startsWith('-')&&v.includes('c'))command=true;
  if(v.startsWith('-')&&v.includes('s'))stdin=true;
  for(const flag of v){
   if(flag!=='o'&&flag!=='O')continue;
   if(!/^\w[\w-]*$/.test(cw[++i]??''))return candidates();
  }
 }
 if(command)return i<cw.length?[cw[i]]:candidates();
 // Keep checking a possible -c missed at an ambiguous script/option boundary.
 if(cw[i]?.startsWith('-')||cw.slice(1).some(v=>/^-[a-z]*c[a-z]*$/.test(v)))return candidates();
 return stdin||i===cw.length?input():[];
}

// Simple commands: {words:[{v,expand}], redirs:[{op, fd, target?:{v,expand}, heredoc?}]}.
export function simpleCommands(tokens){
 const cmds=[];let cur={words:[],redirs:[]};
 const push=()=>{if(cur.words.length||cur.redirs.length)cmds.push(cur);cur={words:[],redirs:[]};};
 for(let k=0;k<tokens.length;k++){
  const t=tokens[k];
  if(t.t==='op'&&SEP.has(t.v)){push();continue;}
  if(t.t==='redir'){
   const r={op:t.v,fd:t.fd};
   if(t.v==='<<'||t.v==='<<-'){r.heredoc=t.heredoc??'';r.quoted=t.quotedDelim;}
   else{const n=tokens[k+1];if(n?.t==='w'){r.target={v:n.v,expand:n.expand};k++;}}
   cur.redirs.push(r);continue;
  }
  if(t.t==='w')cur.words.push({v:t.v,expand:t.expand});
 }
 push();
 return cmds;
}

export const DEVICE=/^\/dev\/(?:null|stdout|stderr|tty|fd\/\d+)$/;
const WRAPPERS=new Set(['sudo','command','exec','nohup','time','nice','builtin','doas']);
const base=w=>w.v.split('/').at(-1);
// Write signs of inline code; a string literal right after the call is taken as its path.
const CODE_WRITES={
 python:[/\.open\s*\(\s*(?:mode\s*=\s*)?['"](?:[wax]b?\+?|r\+b?|rb\+)['"]\s*[,)]/,/\bopen\s*\([^()]*,\s*mode\s*=\s*['"](?:[wax]b?\+?|r\+b?|rb\+)['"]/,/\bopen\s*\(\s*(?:(['"])([^'"]*)\1\s*(?=,)|(?:[^()]|\([^()]*\))*?),\s*(?:mode\s*=\s*)?['"][rbt]*[wax+][rbtwax+]*['"]/,/\.(?:write_text|write_bytes|touch|unlink)\s*\(/,/\bPath\s*\([^()]*\)\.(?:rename|replace)\s*\(/,/\bshutil\.(?:copy\w*|move|rmtree)\s*\(/,/\bos\.(?:rename|replace|remove|unlink)\s*\(/],
 node:[/\b(?:writeFile|appendFile|copyFile|rename|unlink|rm|truncate)(?:Sync)?\s*\(\s*(?:(['"`])(.*?)\1)?/,/\bcreateWriteStream\s*\(\s*(?:(['"`])(.*?)\1)?/,/\bcpSync\s*\(/],
 ruby:[/\b(?:File|IO)\.write\s*\(\s*(?:(['"])(.*?)\1)?/,/\bFile\.open\s*\(\s*(?:(['"])(.*?)\1|[^,()]*)\s*,\s*['"][wa]/,/\bFileUtils\./],
 perl:[/\bopen\s*\(?\s*(?:my\s+)?\$?\w+\s*,\s*['"]\s*(?:>|\+<)/,/\bopen\s*\(?\s*\w+\s*,\s*['"]>/,/\b(?:unlink|rename)\s*\(/],
};
const langOf=name=>/^python(?:\d+(?:\.\d+)*)?$/.test(name)?'python':/^(?:node|nodejs|deno|bun)$/.test(name)?'node':name==='ruby'?'ruby':name==='perl'?'perl':null;
// {wrote: boolean, paths: [string|null]} of inline code; a sign without a literal path gives null.
export function codeWrites(lang,code){
 const paths=[];
 for(const re of CODE_WRITES[lang]??[]){
  for(const m of code.matchAll(new RegExp(re.source,'g'))){const lit=m[2];paths.push(lit&&!/[${}]/.test(lit)?lit:null);}
 }
 return paths;
}
const nonOptions=args=>{const r=[];let end=false;for(const a of args){if(!end&&a.v==='--'){end=true;continue;}if(!end&&a.v.startsWith('-')&&a.v!=='-')continue;r.push(a);}return r;};
// The command words after env assignments and wrappers (sudo, env, nohup, timeout N, ...).
export function commandWords(words){
 let k=0;
 for(;;){
  while(k<words.length&&/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[k].v))k++;
  const w=words[k];if(!w)return [];
  if(WRAPPERS.has(w.v)){k++;while(words[k]?.v.startsWith('-'))k++;continue;}
  if(w.v==='env'){k++;while(words[k]&&(words[k].v.startsWith('-')||/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[k].v)))k++;continue;}
  if(w.v==='timeout'){k++;while(words[k]?.v.startsWith('-'))k++;k++;continue;}
  return words.slice(k);
 }
}
// The ASC CLI's bin names, and the scripts of the package and of a project's managed runtime.
const ASC_BIN=/^(?:agent-skill-chain|asc-v05)$/,ASC_SCRIPT=/^(?:asc|asc-v05)\.mjs$/;
// The launcher options that take their value as the next word (`--import tsx`, `--package agent-skill-chain`); the
// `--option=value` form is one word.
const VALUE_OPTIONS={
 node:new Set(['-r','--require','--import','--loader','--experimental-loader','-C','--conditions','--env-file','--env-file-if-exists','--input-type','--title']),
 npm:new Set(['--package','-c','--call','-w','--workspace','--registry','--cache','--prefix','--userconfig','--loglevel']),
 pnpm:new Set(['-C','--dir','-F','--filter','--package','--reporter','--loglevel']),
 yarn:new Set(['-p','--package','--cwd']),
};
// npx takes -p for --package; npm exec reads -p as --parseable (no value).
VALUE_OPTIONS.npx=new Set([...VALUE_OPTIONS.npm,'-p']);
const skipOptions=(v,k,values)=>{while(v[k]?.startsWith('-'))k+=values.has(v[k])?2:1;return k;};
/** The words the ASC CLI receives (their indexes in a command's words, strings after wrappers; the first is the
 * subcommand), or null when the command does not run the ASC CLI: node …/asc.mjs|asc-v05.mjs <sub>, the installed bin
 * (asc-v05, agent-skill-chain), also through npx, pnpm/yarn [exec|dlx] and npm exec|x (options with their values and
 * `--` before the bin are skipped). npx and a `--` before the bin pass every later word to the bin, a later `--`
 * included. `npm exec|x <bin> …` without a `--` before the bin keeps parsing npm's own options after the bin, up to a
 * `--`, which ends them: the bin gets only the other words, and a `--path` there is npm's, not the CLI's
 * (measured with npm 10.5). Shared by the start reading here and the host-session reading of src/merge-guard.mjs. */
export function ascArgs(v){
 const n=v.length?v[0].split('/').at(-1):'';let k=1;
 const rest=from=>[...v.keys()].slice(from);
 if(langOf(n)==='node'){k=skipOptions(v,k,VALUE_OPTIONS.node);return v[k]&&ASC_SCRIPT.test(v[k].split('/').at(-1))?rest(k+1):null;}
 if(n==='npm'){if(v[k]!=='exec'&&v[k]!=='x')return null;k++;}
 else if(n==='npx'||n==='pnpm'||n==='yarn'){if(v[k]==='exec'||v[k]==='dlx')k++;}
 else return ASC_BIN.test(n)?rest(1):null;
 const from=k;k=skipOptions(v,k,VALUE_OPTIONS[n]);
 if(!ASC_BIN.test(v[k]??''))return null;
 if(n!=='npm'||v.slice(from,k).includes('--'))return rest(k+1);
 const args=[];
 for(let j=k+1;j<v.length;j++){
  if(v[j]==='--'){args.push(...rest(j+1));break;}
  if(v[j].startsWith('-')){if(VALUE_OPTIONS.npm.has(v[j]))j++;continue;}
  args.push(j);
 }
 return args;
}
/** The index of the ASC CLI's subcommand in a command's words (ascArgs), v.length when it has none, or -1 when the
 * command does not run the ASC CLI. */
export function ascCommandAt(v){const a=ascArgs(v);return a?a[0]??v.length:-1;}
// The ASC start command (ascArgs): {dir, paths of --path}, or null.
// #2179: worktree-create runs the start of the worktree it makes ({create: true}). It names the Skill as start does, so the
// edit-context hook marks the ASC entry line given; alone it gives only the list before writing, and nothing when its type
// is docs (a document-only task would pay for the code sections). The check before a change comes with the first read of code (reads below) or the first change.
function ascStart(cw){
 const a=ascArgs(cw.map(w=>w.v));
 const sub=a?cw[a[0]]?.v:null;
 // #2179: its type (the third argument: feature, fix... or docs) says whether the work is on documents only.
 if(sub==='worktree-create')return {dir:null,paths:[],create:true,docs:cw[a[3]]?.v==='docs'};
 if(sub!=='start')return null;
 const rest=a.slice(1).map(i=>cw[i]),paths=[];let dir=null;
 for(let j=0;j<rest.length;j++){
  const w=rest[j];
  if(w.v==='--path'){const p=rest[++j];if(p)paths.push(p.expand?null:p.v);continue;}
  if(w.v.startsWith('--path=')){paths.push(w.expand?null:w.v.slice(7));continue;}
  if(w.v.startsWith('-'))continue;
  if(dir===null)dir=w.expand?null:w.v;
 }
 return {dir,paths};
}
// The text people read that this command writes (#2076): 'commit' for git commit (not one that writes no new message), 'pr' for gh pr create|new|edit|comment, 'issue' for gh issue create|new|edit|comment (#2179: the whole writing rules come there, a commit gets their brief); else null. Git options before the subcommand are skipped.
const GIT_OPTION_ARG=new Set(['-C','-c','--git-dir','--work-tree','--namespace']);
// A commit that writes no new message: --dry-run (always), --no-edit, reusing a message (-C, --reuse-message) or a plain
// --fixup (not --fixup=amend:|reword: or --fixup amend:|reword:, which write one); with those but --dry-run, a message
// given (-m, -F, -e/--edit) still writes one.
const NO_MESSAGE=/^(?:--no-edit|--dry-run|-C.*|--reuse-message(?:=.*)?|--fixup(?:=(?!amend:|reword:).*)?)$/;
const MESSAGE=/^(?:-[mFe].*|--message(?:=.*)?|--file(?:=.*)?|--edit)$/;
function textOf(cw){
 const n=base(cw[0]);let k=1;
 if(n==='git'){
  while(cw[k]?.v.startsWith('-')){if(GIT_OPTION_ARG.has(cw[k].v))k++;k++;}
  const rest=cw.slice(k+1);
  if(cw[k]?.v!=='commit'||rest.some(a=>a.v==='--dry-run'))return null;
  const reuse=rest.some((a,j)=>NO_MESSAGE.test(a.v)&&!(a.v==='--fixup'&&/^(?:amend|reword):/.test(rest[j+1]?.v??'')));
  return rest.some(a=>MESSAGE.test(a.v))||!reuse?'commit':null;
 }
 if(n==='gh'){
  while(cw[k]?.v.startsWith('-')){if(cw[k].v==='-R'||cw[k].v==='--repo')k++;k++;}
  if(cw[k]?.v==='pr')return ['create','new','edit','comment'].includes(cw[k+1]?.v)?'pr':null;
  return cw[k]?.v==='issue'&&['create','new','edit','comment'].includes(cw[k+1]?.v)?'issue':null;
 }
 return null;
}
// perl -i in a switch cluster (-pi, -i.bak); a switch that takes an argument (-I, -M, -e, …) ends the cluster.
function perlInPlace(a){
 if(!/^-[^-]/.test(a))return false;
 for(const ch of a.slice(1)){if(ch==='i')return true;if(!/[a-zA-Z]/.test(ch)||'IMmeExCdD0'.includes(ch))return false;}
 return false;
}
// #2179: commands that only read the files they name (the reads of code before the first change; src/edit-context.mjs
// gives the check before a change with them). The literal operands count (the caller keeps only paths of code); the value
// of an option (READER_OPTIONS) and the search pattern of grep/rg or the program of awk (the first operand unless
// -e/-f gives it) do not: `grep -n 'foo.mjs' README.md` reads no code (review: CodeRabbit). A word not known as an option
// value may still count; it only gives the sections early.
const READERS=new Set(['cat','head','tail','less','more','nl','bat','wc','diff','grep','egrep','fgrep','rg','awk']);
// short: the letters taking a value (the rest of the word or the next word); long: the long options taking one (`=` or the
// next word; not grep's --color, whose value is optional); given: the letters and long options that give the pattern or the program (the first operand is then a file).
const GREP={short:'efABCmdD',long:new Set(['regexp','file','include','exclude','exclude-dir','exclude-from','context','after-context','before-context','max-count','devices','directories','label','binary-files']),given:'ef',givenLong:new Set(['regexp','file']),first:true};
const READER_OPTIONS={grep:GREP,egrep:GREP,fgrep:GREP,
 rg:{short:'efgtTABCmMjdEr',long:new Set(['regexp','file','glob','iglob','type','type-not','type-add','type-clear','after-context','before-context','context','max-count','max-columns','threads','max-depth','encoding','replace','sort','sortr','pre','pre-glob','ignore-file','max-filesize','colors','color','context-separator','field-context-separator','field-match-separator','path-separator','engine','dfa-size-limit','regex-size-limit']),given:'ef',givenLong:new Set(['regexp','file']),first:true},
 awk:{short:'fvF',long:new Set(['file','assign','field-separator']),given:'f',givenLong:new Set(['file']),first:true},
 head:{short:'nc',long:new Set(['lines','bytes'])},tail:{short:'nc',long:new Set(['lines','bytes'])}};
// The operands a reader reads (words; the caller drops the ones with an expansion).
function readerFiles(name,args){
 const o=READER_OPTIONS[name];
 const files=[];let end=false,given=false;
 for(let j=0;j<args.length;j++){
  const v=args[j].v;
  if(end||v==='-'||!v.startsWith('-')){if(!(name==='awk'&&/^[A-Za-z_]\w*=/.test(v)))files.push(args[j]);continue;}
  if(v==='--'){end=true;continue;}
  if(!o)continue;
  if(v.startsWith('--')){const n=v.slice(2).split('=')[0];if(o.givenLong?.has(n))given=true;if(o.long.has(n)&&!v.includes('='))j++;continue;}
  for(let i=1;i<v.length;i++){const c=v[i];if(o.short.includes(c)){if(o.given?.includes(c))given=true;if(i===v.length-1)j++;break;}}
 }
 return o?.first&&!given?files.slice(1):files;
}
// sed's arguments: {inPlace, files: the words it reads or rewrites}. The script (the first operand unless -e/-f gives
// it) and the values of its options are not files.
function sedFiles(args){
 let inPlace=false,script=false;const files=[];
 for(let j=0;j<args.length;j++){
  const a=args[j].v;
  if(a==='-i'||a==='--in-place'){inPlace=true;if(args[j+1]?.v==='')j++;continue;}
  if(/^--in-place=/.test(a)||/^-[nErsuz]*i/.test(a)){inPlace=true;continue;}
  if(a==='-e'||a==='-f'||a==='--expression'||a==='--file'){script=true;j++;continue;}
  // A script joined to its option (-e'1,20p', -ne1p, --expression=p) or in a cluster ending with it (-ne '1p'; review: CodeRabbit).
  if(/^--(?:expression|file)=/.test(a)||/^-[nErsuz]*[ef]/.test(a)){script=true;if(/^-[nErsuz]*[ef]$/.test(a))j++;continue;}
  if(a.startsWith('-'))continue;
  files.push(args[j]);
 }
 return {inPlace,files:script?files:files.slice(1)};
}
// {starts: [{dir, paths}], writes: [path|null], reads: [path], texts: ['commit'|'pr'|'issue'], cd} for one simple command.
function analyse(cmd,depth,ctx){
 const writes=[],starts=[],texts=[],reads=[],lwrites=[];
 for(const r of cmd.redirs){
  if(['>','>>','>|','&>','&>>','<>'].includes(r.op)&&r.target){
   if(r.target.v.startsWith('&')||(/^\d+$/.test(r.target.v)&&r.op==='>&'))continue;
   if(DEVICE.test(r.target.v))continue;
   writes.push(r.target.expand?{v:r.target.v,expand:true}:r.target.v);
  }
  if(r.op==='>&'&&r.target&&!/^\d+$|^-$/.test(r.target.v)&&!DEVICE.test(r.target.v))writes.push(r.target.expand?{v:r.target.v,expand:true}:r.target.v);
 }
 const cw=commandWords(cmd.words);
 if(!cw.length)return {writes,starts,texts,reads,lwrites,cd:null};
 const name=base(cw[0]),args=cw.slice(1);
 const lit=a=>a.expand?{v:a.v,expand:true}:a.v;
 const st=ascStart(cw);if(st)starts.push(st);
 const text=textOf(cw);if(text)texts.push(text);
 // #2694: the command a launcher starts (mise exec -- rm -rf ./build) writes as the same command written alone; its writes
 // are given apart (lwrites: launched in readCommand), so a decision that reads the writes stays as it was.
 const ln=st||!ctx.launch?null:launchedReading(cw,cmd.redirs,depth,ctx);
 if(ln){reads.push(...ln.reads);starts.push(...ln.starts);texts.push(...ln.texts);lwrites.push(...ln.writes);return {writes,starts,texts,reads,lwrites,cd:null};}
 // cd's options (-L, -P, -e, -@, --) are not the directory; `cd -` (the previous directory) is not static (review: CodeRabbit).
 if(name==='cd'){
  let k=0;while(args[k]&&/^-[LPe@]+$/.test(args[k].v))k++;
  if(args[k]?.v==='--')k++;
  const d=args[k];
  // A bare `cd` is the home directory, written `~` (readCommand keeps a directory from `~` as written; the caller resolves it).
  return {writes,starts,texts,reads,lwrites,cd:!d?'~':d.v==='-'?{v:'-',expand:true}:lit(d)};
 }
 if(READERS.has(name)){for(const a of readerFiles(name,args))if(!a.expand)reads.push(a.v);}
 else if(name==='tee'){for(const a of nonOptions(args))if(!DEVICE.test(a.v))writes.push(lit(a));}
 else if(name==='sed'||name==='gsed'){
  const {inPlace,files}=sedFiles(args);
  if(inPlace)for(const f of files)writes.push(lit(f));
  else for(const f of files)if(!f.expand)reads.push(f.v);
 }
 else if(name==='perl'&&args.some(a=>perlInPlace(a.v))){
  const files=[];for(let j=0;j<args.length;j++){const a=args[j].v;if(/^-[a-zA-Z]*[eE]$/.test(a)){j++;continue;}if(a.startsWith('-'))continue;files.push(args[j]);}
  for(const f of files)writes.push(lit(f));
 }
 else if(['cp','mv','install','ln'].includes(name)){
  const t=args.findIndex(a=>a.v==='-t'||a.v==='--target-directory');
  const files=nonOptions(args);
  if(t>=0&&args[t+1])writes.push(lit(args[t+1]));
  else if(files.length>=2){if(name==='mv')for(const f of files.slice(0,-1))writes.push(lit(f));writes.push(lit(files.at(-1)));}
 }
 else if(['touch','truncate','rm','unlink','shred'].includes(name)){for(const a of nonOptions(args))if(!/^\d+[KMG]?$/.test(a.v))writes.push(lit(a));}
 else if(name==='dd'){for(const a of args)if(a.v.startsWith('of='))writes.push(a.expand?{v:a.v.slice(3),expand:true}:a.v.slice(3));}
 else if(name==='patch'||(name==='git'&&args[0]?.v==='apply'&&!args.some(a=>a.v==='--check'||a.v==='--stat'))){writes.push(null);}
 else if(/^(?:ba|z|da|k)?sh$/.test(name)&&depth<3){
  const c=args.findIndex(a=>/^-[a-z]*c$/.test(a.v));
  if(c>=0&&args[c+1]?.expand&&/^\$(?:\{[^}]*\}|\w+|\([^)]*\))$/.test(args[c+1].v.trim()))writes.push({v:args[c+1].v,expand:true});
  else if(c>=0&&args[c+1]){const inner=readAt(args[c+1].v,depth+1,ctx);
   for(const w of inner.writes)(w.launched?lwrites:writes).push(innerWrite(w));
   // The reads too, from the inner cwd (review: CodeRabbit; `bash -c 'cat src/a.mjs'`).
   for(const r of inner.reads)reads.push(/^[/~]/.test(r.path)||r.base==='.'?r.path:`${r.base}/${r.path}`);
   starts.push(...inner.starts);texts.push(...inner.texts);}
 }
 else{
  const lang=langOf(name);
  if(lang){
   const code=[];let file=false;
   for(let j=0;j<args.length;j++){
    const a=args[j].v;
    if(['-c','-e','-E','--eval'].includes(a)||(lang==='node'&&(a==='-p'||a==='--print'))||(lang==='perl'&&/^-[a-zA-Z]*[eE]$/.test(a))){if(args[j+1]){code.push(args[j+1].v);j++;}continue;}
    if(a==='-')continue;
    if(a.startsWith('-'))continue;
    if(!code.length)file=true;break;
   }
   if(!code.length&&!file)for(const r of cmd.redirs){if(r.heredoc!==undefined)code.push(r.heredoc);if(r.op==='<<<'&&r.target)code.push(r.target.v);}
   for(const c of code)writes.push(...codeWrites(lang,c));
  }
 }
 return {writes,starts,texts,reads,lwrites,cd:null};
}
// A write of readCommand of inner code as analyse gives it (relative to the directory the code runs in).
const innerWrite=w=>w.path===null||w.base===null?{v:w.expand??'',expand:true}:/^[/~]/.test(w.path)||w.base==='.'?w.path:`${w.base}/${w.path}`;
const innerRead=r=>/^[/~]/.test(r.path)||r.base==='.'?r.path:`${r.base}/${r.path}`;
// #2694: what the command that a launcher cw[0] starts writes, reads, starts and texts, read as that command written alone
// (analyse), with the grammar of the external-change guard (launchStarts, launchDirs, launchPlace, launchCodes: the
// LAUNCHERS table, not a list of its own), or null where cw[0] is not a launcher (or its subcommand starts none). Each
// place where the command may start is read (an option not known may take the next word: both are read). The values of
// its options that it runs as shell code (mise exec -c CODE) and the words of one that joins them as code (sg) are read
// as sh -c code. A path is moved to the directory of its option (mise exec --cd d, uv run --directory d); where that
// directory is not known (more than one, an expansion) or the launcher runs in one not surely the shell's (place 'cwd':
// pnpm exec, pixi run), a relative path is not static (a write gives null, a read is not given). One that runs the
// command under another root, host or user (place 'root': ssh, chroot) writes no file of this checkout as written:
// nothing. Too many places to read, launchers nested past LAUNCH_DEPTH (counted apart from the shell's depth of sh -c),
// or more than LAUNCH_READS places read in one
// command (each place of each launcher counts: nested launchers that each may start at many words stay linear): one
// write that is not static. The package runners (npm exec, npx, bunx, pnpx: runner) are read too, in a directory not
// surely the shell's (their place is 'cwd'), as the delete guard reads them. A cd there runs
// in the launched process and does not move the shell. Only the shell's here-documents and here-strings go to the
// command (its output redirections were read already).
const LAUNCH_DEPTH=8,LAUNCH_READS=64;
const launchBudget=()=>({left:LAUNCH_READS});
function launchedReading(cw,redirs,depth,ctx){
 const {launchStarts,launchDirs,launchPlace,launchCodes}=ctx.launch,budget=ctx.budget;
 const v=cw.map(w=>w.v),ls=launchStarts(v,[],{runners:true});
 if(!ls)return null;
 const out={writes:[],reads:[],starts:[],texts:[]};
 const ldepth=ctx.ldepth??0;
 if(ls.cut||ldepth>=LAUNCH_DEPTH||(budget.left-=Math.max(ls.starts.length,1))<0){out.writes.push(null);return out;}
 const {place}=launchPlace(v);
 if(place==='root')return out;
 const input=redirs.filter(r=>r.heredoc!==undefined||r.op==='<<<');
 // the launcher's own options (its code options and its directory options) are read up to its -- (also after the tools
 // of mise exec, whose options may follow them: mise x node@24 -C d -c CODE); the words after the -- are the command's.
 // The code options are read once, in the directories of all of them; the command at k, in those before k.
 const sub={...ctx,ldepth:ldepth+1};
 const adder=dirs=>{
  const at=p=>/^[/~]/.test(p)||!dirs.length?p:dirs.length>1||dirs[0]==='$'?null:`${dirs[0]}/${p}`;
  return r=>{
   for(const w of [...r.writes,...r.lwrites])out.writes.push(typeof w==='string'?at(w):w);
   for(const p of r.reads){const q=at(p);if(q!==null)out.reads.push(q);}
   for(const s of r.starts)out.starts.push(s.dir===null?s:{...s,dir:at(s.dir)});
   out.texts.push(...r.texts);
  };
 };
 const dirsAt=k=>place==='cwd'?['$']:launchDirs(v,k);
 const code=(c,add)=>{const inner=readAt(c,depth+1,sub);add({writes:inner.writes.map(innerWrite),lwrites:[],reads:inner.reads.map(innerRead),starts:inner.starts.map(s=>s.base==='.'||s.dir===null||/^[/~]/.test(s.dir)?s:{...s,dir:s.base===null?null:`${s.base}/${s.dir}`}),texts:inner.texts});};
 {const add=adder(dirsAt(v.length));for(const c of launchCodes(v,v.length))code(c,add);}
 for(const k of ls.starts){
  if(k>=v.length)continue;
  const add=adder(dirsAt(k));
  if(ls.join)code(v.slice(k).join(' '),add);
  // the shell's depth (sh -c in sh -c) is not used up by launchers: they are counted apart (ldepth)
  else add(analyse({words:cw.slice(k),redirs:input},depth,sub));
 }
 // the places a launcher may start its command at can give the same command (setsid mise exec -- …: mise, and exec):
 // each write, read, start and text once
 const once=xs=>[...new Map(xs.map(x=>[JSON.stringify(x),x])).values()];
 return {writes:once(out.writes),reads:once(out.reads),starts:once(out.starts),texts:once(out.texts)};
}
// #2179 (v0.5.408 bench): 6 of 20 parents on macOS ran `sed -i 's/…/…/' file`. BSD sed reads the word after a bare `-i`
// as the backup suffix, so the script was taken as a file name and nothing changed. True when a `sed` command (not gsed)
// has a bare `-i` whose next word looks like a script (a `/`, `;`, `|`, brace or blank, or `s`/`y` and a delimiter): not
// `-i ''`, not `-i.bak`, not `-i -e …` (BSD runs that one, with a `-e` backup file), not a suffix word, and not a command
// that gives its script with -e/-f. Nested shells are not read: a miss gives no note, and nothing is refused.
const SED_SCRIPT_WORD=v=>/[/;|{}\s]/.test(v)||/^[sy][^\w\s]/.test(v);
export function bareSedInPlaceScript(command){
 for(const cmd of simpleCommands(lex(String(command)))){
  const cw=commandWords(cmd.words);
  if(!cw.length||base(cw[0])!=='sed')continue;
  const args=cw.slice(1).map(a=>a.v),end=args.indexOf('--'),opts=end<0?args:args.slice(0,end);
  if(opts.some(a=>/^(?:-[nErsuz]*[ef].*|--(?:expression|file)(?:=.*)?)$/.test(a)))continue;
  const at=opts.indexOf('-i'),next=args[at+1];
  if(at>=0&&typeof next==='string'&&next!==''&&!next.startsWith('-')&&!next.startsWith('.')&&SED_SCRIPT_WORD(next))return true;
 }
 return false;
}
// #2179: the text of a command without the words that are paths by their position: what it writes (here-documents,
// here-strings, the arguments of echo/printf, the scripts of sed, grep, awk and inline interpreters, a commit message...),
// for the sections chosen by what an edit writes (src/edit-context.mjs editBody). A path is told by where the word
// stands, never by how it is spelled (absolute, relative, ~, a variable, quoted): a redirection's target, the directory
// of cd/pushd, the operands of the commands that take only files (PATH_OPERANDS), the files of sed, perl -e, grep, rg
// and awk, the directory options of git, and the literal path of an inline interpreter's write. So a sed address
// ('/x/d') or a regular expression or a division in a here-document is never taken for a path. Of any other command, a
// word that holds a slash and only characters of a path (no blank or quote) is left out as a path; its other words stay
// (a bare word may be a directory there: an accepted extra hit). sh -c, a script on a shell's stdin, xargs and find -exec
// are read as the commands they run. Pieces are joined by line; a here-document keeps its lines. Nothing is run.
const PATH_OPERANDS=new Set(['mkdir','rmdir','ls','stat','chmod','chown','touch','truncate','rm','unlink','shred','cp','mv','install','ln','tee','cat','head','tail','less','more','nl','bat','wc','diff','source','.']);
// One pass each (a word of slashes and one other character must not backtrack).
const PATH_CHARS=/^[\w.@~+\-/*?[\]{}$:%=,]+$/,isPathWord=v=>v.startsWith('~')||(v.includes('/')&&PATH_CHARS.test(v));
const GIT_DIR_OPTION=new Set(['-C','--git-dir','--work-tree']);
const XARGS_VALUE=new Set(['-n','-P','-I','-L','-s','-d','-E','-a']);
const CODE_OPTION=(lang,a)=>['-c','-e','-E','--eval'].includes(a)||(lang==='node'&&(a==='-p'||a==='--print'))||(lang==='perl'&&/^-[a-zA-Z]*[eE]$/.test(a));
// Inline code without the literal paths of its writes (codeWrites): each is cut where the write names it, and the same
// characters elsewhere in the code stay (`open('x','w').write(x_table)`).
function withoutWrittenPaths(lang,code){
 const cuts=new Map();
 for(const re of CODE_WRITES[lang]??[]){
  for(const m of code.matchAll(new RegExp(re.source,'g'))){
   const q=m[1],lit=m[2];if(!q||!lit||/[${}]/.test(lit))continue;
   const at=m[0].indexOf(q+lit+q);if(at>=0)cuts.set(m.index+at+1,lit.length);
  }
 }
 for(const [at,len] of [...cuts].sort((a,b)=>b[0]-a[0]))code=code.slice(0,at)+code.slice(at+len);
 return code;
}
// {launch}: the launcher grammar (as readCommand takes it); without it a launcher's words are kept as written.
export function commandBody(command,{launch=null}={}){return bodyAt(command,0,{launch,budget:launchBudget()});}
// ctx.budget: the places of launchers that one command may still read (LAUNCH_READS), shared with the code nested in it.
function bodyAt(command,depth,ctx){
 const out=[];
 for(const cmd of simpleCommands(lex(String(command)))){
  const keep=[],nested=[];
  const other=w=>{if(!isPathWord(w.v))keep.push(w.v);};
  // cx: ctx, with the launchers nested so far (ldepth) where read is reading the command a launcher starts
  const read=(cw,cx=ctx)=>{
   if(!cw.length)return null;
   const name=base(cw[0]),args=cw.slice(1);
   other(cw[0]);
   // #2694: the command a launcher starts (mise exec -- python -c CODE, bun x python -c CODE: before the interpreters) is
   // read as the same command written alone (launchedReading reads its writes so). The launcher's own words (its
   // options and their values: uv run --directory tax) are not kept, as they are not in the command alone; its code
   // options (up to its --) and the words of one that joins them (sg) are read as shell code, and each place where the
   // command may start is read. Within LAUNCH_READS places for the whole command, the code nested in it included
   // (budget), and LAUNCH_DEPTH launchers nested (counted apart from the shell's depth).
   const v=cw.map(w=>w.v),ls=cx.launch?.launchStarts(v,[],{runners:true});
   if(ls&&!ls.cut&&(cx.ldepth??0)<LAUNCH_DEPTH&&(cx.budget.left-=Math.max(ls.starts.length,1))>=0){
    const sub={...cx,ldepth:(cx.ldepth??0)+1};
    const codes=cx.launch.launchCodes(v,v.length);
    for(const c of codes)nested.push(bodyAt(c,depth+1,sub));
    const first=ls.starts.length?Math.min(...ls.starts):v.length;
    if(ls.join){if(first<v.length)nested.push(bodyAt(v.slice(first).join(' '),depth+1,sub));return null;}
    let kind=null;
    // a code value read above is not kept again as a word of a place where the command may start (mise x node@24 -c CODE)
    for(const k of ls.starts){const from=cw.slice(k).filter(w=>!codes.includes(w.v)),words=commandWords(from);for(const w of from.slice(0,from.length-words.length))other(w);kind=read(words,sub)??kind;}
    return kind;
   }
   if(name==='cd'||name==='pushd'||name==='dd')return null;
   if(name==='echo'||name==='printf'){for(const a of args)keep.push(a.v);return null;}
   if(name==='sed'||name==='gsed'){const files=new Set(sedFiles(args).files);for(const a of args)if(!files.has(a))keep.push(a.v);return null;}
   if(READER_OPTIONS[name]?.first){const files=new Set(readerFiles(name,args));for(const a of args)if(!files.has(a))keep.push(a.v);return null;}
   if(PATH_OPERANDS.has(name)){for(const a of args)if(a.v.startsWith('-'))other(a);return null;}
   if(name==='xargs'){let k=0;while(args[k]?.v.startsWith('-'))k+=XARGS_VALUE.has(args[k].v)?2:1;return read(args.slice(k),cx);}
   if(name==='find'){
    for(let j=0;j<args.length;j++){
     if(!/^-(?:exec|execdir|ok|okdir)$/.test(args[j].v)){other(args[j]);continue;}
     let e=j+1;while(e<args.length&&args[e].v!==';'&&args[e].v!=='+')e++;
     read(args.slice(j+1,e).filter(a=>a.v!=='{}'),cx);j=e;
    }
    return null;
   }
   if(name==='git'){for(let j=0;j<args.length;j++){if(GIT_DIR_OPTION.has(args[j].v)){j++;continue;}other(args[j]);}return null;}
   if(/^(?:ba|z|da|k)?sh$/.test(name)){
    const codes=depth<3?shellCode(cw.map(w=>w.v),cmd.redirs):[];
    for(const a of args){if(codes.includes(a.v))nested.push(bodyAt(a.v,depth+1,cx));else other(a);}
    return {shell:codes};
   }
   const lang=langOf(name);
   if(lang){
    const inline=args.some(a=>CODE_OPTION(lang,a.v));
    for(let j=0;j<args.length;j++){
     const a=args[j].v;
     if(CODE_OPTION(lang,a)){if(args[j+1])keep.push(withoutWrittenPaths(lang,args[++j].v));continue;}
     // perl -e …: its operands are the files it reads or rewrites.
     if(lang==='perl'&&inline&&!a.startsWith('-'))continue;
     other(args[j]);
    }
    return {lang};
   }
   for(const a of args)other(a);
   return null;
  };
  const cw=commandWords(cmd.words);
  for(const w of cmd.words.slice(0,cmd.words.length-cw.length))other(w);
  const kind=read(cw);
  out.push(keep.join(' '),...nested);
  for(const r of cmd.redirs){
   const text=r.heredoc!==undefined?r.heredoc:r.op==='<<<'&&r.target?r.target.v:null;
   if(text===null)continue;
   out.push(kind?.shell?.includes(text)?bodyAt(text,depth+1,ctx):kind?.lang?withoutWrittenPaths(kind.lang,text):text);
  }
 }
 return out.filter(Boolean).join('\n');
}
// {starts: [{dir, paths}], writes: [{path, base, launched?}], reads: [{path, base}] (literal paths only), texts: ['commit'|'pr'|'issue'] (each once)}: path is the literal target (null when not static); launched: a write of the command a launcher starts (#2694); base is the
// directory of the preceding literal `cd`s of the same command (null when one was not static), relative to the Host cwd.
// #2179 (review M1): a path or a directory from the home directory is kept as written, starting with `~` (`~`, `~/x`,
// also `~user`, `~+`, `~-`), and `$HOME/x`, `${HOME}/x` with a static rest are given as `~/x`: static, but only the
// caller knows the home directory, so it resolves them (a project is usually below the home directory, so such a
// path is neither inside nor outside the project by its spelling). A relative path after `cd ~/x` has the base `~/x`.
const HOME_VAR=/^(?:\$HOME(?!\w)|\$\{HOME\})(?=\/|$)/;
const homeForm=v=>{const m=HOME_VAR.exec(v);if(!m)return null;const rest=v.slice(m[0].length);return /[$`]/.test(rest)?null:'~'+rest;};
// {launch}: the launcher grammar of the external-change guard (see the head of this file); without it a launcher is read
// like every other program.
export function readCommand(command,{launch=null}={}){return readAt(command,0,{launch,budget:launchBudget()});}
function readAt(command,depth,ctx){
 const starts=[],writes=[],reads=[],texts=new Set();let cdBase='.';
 for(const cmd of simpleCommands(lex(String(command)))){
  const r=analyse(cmd,depth,ctx);
  const write=(w,launched)=>{
   const mark=launched?{launched:true}:{};
   const home=w!==null&&typeof w==='object'?homeForm(w.v):null;
   if(home===null&&(w===null||typeof w==='object')){writes.push({path:null,expand:w?.v??null,base:cdBase,...mark});return;}
   writes.push({path:home??w,base:cdBase,...mark});
  };
  for(const w of r.writes)write(w,false);
  for(const w of r.lwrites)write(w,true);
  for(const s of r.starts)starts.push({...s,base:cdBase});
  if(cdBase!==null)for(const p of r.reads)reads.push({path:p,base:cdBase});
  for(const t of r.texts)texts.add(t);
  if(r.cd!==null){
   const d=typeof r.cd==='string'?r.cd:homeForm(r.cd.v);
   cdBase=typeof d==='string'&&cdBase!==null?(/^[/~]/.test(d)?d:`${cdBase}/${d}`):null;
  }
 }
 // cd: the directory the shell is in after the command as written ('.' when no cd; null when it cannot be read).
 return {starts,writes,reads,texts:[...texts],cd:cdBase};
}
