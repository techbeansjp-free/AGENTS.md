/**
 * #2663: the one table of the `gh` calls that write the refs or the repository of GitHub, or merge, through the API
 * (`gh api`) or `gh repo sync --force`, with the reading of the words of a `gh api` call it needs. Both moments that
 * stop a call import ghWriteShape: the PreToolUse hook (src/merge-guard.mjs ghWriteDecision, from the lexed Bash
 * command) and the exec-time shim (src/exec-shim.mjs shimShape, on the argv as gh gets it, with no shell descriptor and
 * the default branches the remotes' HEAD names). It reads words only: no file, process, network or environment (a query
 * file is read by the reader the caller passes, src/gh-query-file.mjs).
 *
 * The kinds are those #2637 decided for the shim (row 1: a merge without evidence, row 3: force, row 4: the default
 * branch, row 5: deleting the repository), and a form whose effect cannot be read from its words, which is stopped:
 * - REST: DELETE repos/O/R (5); PATCH (any write method) git/refs/<ref> with force (3) or of a default branch (4);
 *   DELETE git/refs/<ref> of a default branch (4); POST git/refs creating a default branch (4); POST merges into a
 *   default branch (4); any write to pulls/<n>/merge (1). A feature branch is updated without force, created and deleted
 *   as `git push` does (the shim's rows): those pass, its force update stops.
 * - GraphQL mutations (by name, aliases keep it): mergePullRequest and enablePullRequestAutoMerge (1), deleteRepository
 *   (5), updateRef with force (3), createRef of a default branch and mergeBranch into one (4); updateRef without force,
 *   deleteRef and updateRefs name the ref by an id the words do not show, so they stop as not read. A document is read by
 *   its tokens (graphqlTokens, the GraphQL spec's lexical grammar); one that names mutation and cannot be split into
 *   tokens, and a createRef or mergeBranch whose name or base is not read, stop as not read. enqueuePullRequest is
 *   not judged here: the merge guard compares it with the evidence of a passed merge-check (src/merge-guard.mjs
 *   queueCalls, src/merge-evidence.mjs), which ASC's own merge procedure uses.
 * - `gh repo sync --force` (3).
 * - Not read: a method, body (--input, a value read from a file, a field the shell may change) or query that the words
 *   do not show (#2671: a query read from a file, -F query=@<path>, is read through the reader the caller passes,
 *   options.query), where the readable part leaves one of the kinds possible. Without -f, -F, --input and -X a call is a GET
 *   and passes. A quoted variable in the endpoint is read as standing for a name or an id
 *   ("repos/$R/pulls/1/comments" is a comment): the route words (git/refs, merge, merges) and the repository root are
 *   read from the literal text; an endpoint whose literal text names no route that rules them out (repos/o/r/$RESOURCE)
 *   is not read for a write. A word the shell may cut into more words, of which one may be an option (an unquoted
 *   variable in the endpoint or in an option's value, a brace), a second positional after the endpoint, and, in the
 *   hook, words that xargs, find -exec, env -S and the like add, are not read on any route, also as a read (#2671: except
 *   the values of fields other than the query that an xargs in replace mode fills, xargsReplacement, read as quoted
 *   variables).
 * The default branches are main, master and those the caller passes (the shim reads the remote's HEAD; the hook reads
 * no Git).
 */

// gh options that take the next word before or after the subcommands (the gh pr merge table; src/merge-guard.mjs re-exports it).
export const VALUE_OPTION=/^(?:-R|--repo|-b|--body|-F|--body-file|-t|--subject|-A|--author-email|--match-head-commit)$/;
export const ENQUEUE='enqueuePullRequest';
export const API_VALUE=new Set(['--cache','-F','--field','-H','--header','--hostname','--input','-q','--jq','-X','--method','-p','--preview','-f','--raw-field','-t','--template']);
export const API_FLAG=new Set(['--allow-escape-sequences','-i','--include','--paginate','--silent','--slurp','--verbose']);
export const GRAPHQL=/(?:^|\/)graphql\/?(?:[?#].*)?$/i;
export const MAY_BE_API=w=>w==='api'||GRAPHQL.test(w)||w.includes(ENQUEUE)||/^(?:-[fF]|--(?:field|raw-field|input)(?:=|$))/.test(w)||/^-[^-]*[fF]/.test(w);
// A clue of a gh api call that writes without a body: a method option (-X DELETE, --method=PATCH, -iXPUT).
const METHOD_CLUE=w=>/^(?:-[^-]*X|--method(?:=|$))/.test(w);
const METHODS=new Set(['GET','HEAD','POST','PATCH','PUT','DELETE','OPTIONS','?']);
export const DEFAULT_BRANCHES=Object.freeze(['main','master']);
const base=v=>v.split('/').at(-1);
// An option word whose name (before = in a long one, up to the letter that takes a value in a short one) has a glob
// character: the files it names may be other options (-[X]DELETE).
const optionGlob=w=>{
 if(w.startsWith('--'))return /[*?[]/.test(w.split('=')[0]);
 for(let j=1;j<w.length;j++){if('*?['.includes(w[j]))return true;if(API_VALUE.has(`-${w[j]}`))return false;}
 return false;
};

/**
 * The words of a `gh api` call: {endpoint{text, expand, split}, method[], fields[{typed, text, expand}], input, unknown}, or null (not gh api,
 * or help), or {unreadable, bodyless?} (a subcommand the shell may change, see below). cw: the words from gh on. shell: per word,
 * what the shell may still do to it ({expand, split, brace, glob, globs}; src/merge-guard.mjs shellOf reads it from the
 * Bash text); a word without one is literal (the argv the shim gets). A word the shell may change (an expansion, a brace,
 * and in a field or option value a glob) is not read.
 */
export function apiWords(cw,shell=[]){
 if(!cw.length||base(cw[0])!=='gh')return null;
 // changed: the shell may change the word; splits: it may also become no word or several (an unquoted expansion, a
 // brace, a glob), so a value it is taken as may bring more options (call.unknown).
 const changed=k=>shell[k]?.expand||shell[k]?.brace||shell[k]?.glob;
 const splits=k=>shell[k]?.split||shell[k]?.brace||shell[k]?.globs;
 // gh takes the options of api before it too (gh -H x api …, gh --hostname h api …): the options before the
 // subcommand are skipped with the gh pr merge and the gh api tables, and read below with the others.
 let i=1,shifted=false;
 for(;i<cw.length&&cw[i].startsWith('-')&&!changed(i);i++){
  if(cw[i]==='-h'||cw[i]==='--help')return null;
  // A quoted value ("$HOST") stays one word, so the word after it is still the subcommand.
  if(VALUE_OPTION.test(cw[i])||API_VALUE.has(cw[i])){i++;if(splits(i))shifted=true;}
 }
 // A subcommand the shell may change (gh $X api …, gh "$S" …, gh ap? …, a glob may name a file api), or the value of
 // an option before it that may vanish or split into words (gh $A -f …, gh -t $X graphql …): where the subcommand is
 // is not known. A literal api after it is read
 // as the subcommand. Without one, the call is not read when a later word may be part of gh api with a body (graphql,
 // the name, a field or --input) or may itself be changed; else it is not gh api with an enqueue (gh "$S" view 12).
 // What the variable itself holds is a command built at run time.
 if(changed(i)||shifted){
  // (A value that may split before a literal api: the api is the word at i, gh -H $H api ….)
  const k=cw[i]==='api'&&!changed(i)?i:cw.indexOf('api',i+1);
  // A method option without a body clue may be gh api that writes without a body (bodyless: it is no enqueue).
  if(k<0){
   const after=cw.slice(i+1);
   return after.some((w,n)=>MAY_BE_API(w)||changed(i+1+n))?{unreadable:true}:after.some(METHOD_CLUE)?{unreadable:true,bodyless:true}:null;
  }
  i=k;
 }
 else if(cw[i]!=='api')return null;
 // The words before the subcommand are read as gh api's: the subcommand is moved to the front.
 const order=[0,i,...cw.keys()].filter((k,n)=>n<2||k!==0&&k!==i);
 if(i>1){cw=order.map(k=>cw[k]);shell=order.map(k=>shell[k]);}
 i=1;
 const call={endpoint:null,method:[],fields:[],input:false,unknown:false};
 const take=(name,text,expand)=>{
  if(name==='-X'||name==='--method')call.method.push({text,expand});
  else if(name==='-f'||name==='--raw-field'||name==='-F'||name==='--field')call.fields.push({typed:name==='-F'||name==='--field',text,expand});
  else if(name==='--input')call.input=true;
 };
 let rest=false;
 // apart: a word after api that the shell may cut into more words, of which a later one may be an option or a second
 // endpoint (an unquoted expansion or a brace anywhere: -H $H with H='x -XDELETE', -H {x,-XDELETE}; a glob that gives
 // the first character of a value, or one in the name of an option: -H [-]XDELETE, -[X]DELETE). A glob after a literal
 // first character (--jq .[].name, -q=.[0]) gives words that begin with it: the first is the value, a later one a
 // positional (globbed), which gh refuses as a second endpoint and which is not read without one.
 const apart=(k,option)=>shell[k]?.split||shell[k]?.brace||shell[k]?.globs&&(option?optionGlob(cw[k]):shell[k]?.lead);
 const value=k=>{if(apart(k,false))call.apart=call.unknown=true;else if(splits(k))call.globbed=true;};
 for(i++;i<cw.length;i++){
  const w=cw[i];
  // A word the shell may change may be any option, except as the endpoint (the first word that is not an option; any
  // glob there may name a file graphql). An option with a glob that names at most one file (--jq=.data[0]) keeps its
  // name; a later word that is not an option with any glob may name a file --input=q.json ([-]-input=q.json).
  const endpoint=call.endpoint===null&&!w.startsWith('-');
  if(endpoint||!rest&&!w.startsWith('-')?changed(i):splits(i)||shell[i]?.expand){
   if(endpoint)call.endpoint={text:w,expand:true,split:Boolean(shell[i]?.split),brace:Boolean(shell[i]?.brace),lead:Boolean(shell[i]?.lead)};
   else{call.unknown=true;if(rest||!w.startsWith('-'))call.extra=true;if(apart(i,!rest&&w.startsWith('-')))call.apart=true;}
   continue;
  }
  if(rest||w==='-'||!w.startsWith('-')){if(call.endpoint===null)call.endpoint={text:w,expand:false,lead:Boolean(shell[i]?.lead)};else call.extra=true;continue;}
  if(w==='--'){rest=true;continue;}
  if(w==='-h'||w==='--help')return null;
  // gh's options of the gh pr merge table before api (gh -R o/r api …, skipped above) keep their value word.
  if(!API_VALUE.has(w)&&VALUE_OPTION.test(w)){if(i+1<cw.length){i++;value(i);}continue;}
  if(w.startsWith('--')){
   const eq=w.indexOf('='),name=eq<0?w:w.slice(0,eq);
   if(API_FLAG.has(name))continue;
   if(!API_VALUE.has(name)){call.unknown=true;continue;}
   if(eq>=0){value(i);take(name,w.slice(eq+1),changed(i));}
   else if(i+1<cw.length){i++;value(i);take(name,cw[i],changed(i));}
   continue;
  }
  // Short options, also joined (-ifquery=…, -f=query=…, as pflag reads them).
  for(let j=1;j<w.length;j++){
   const name=`-${w[j]}`;
   if(name==='-h')return null;
   if(API_FLAG.has(name))continue;
   if(!API_VALUE.has(name)){call.unknown=true;break;}
   const joined=w.slice(j+1).replace(/^=/,'');
   if(joined){value(i);take(name,joined,changed(i));}
   else if(i+1<cw.length){i++;value(i);take(name,cw[i],changed(i));}
   break;
  }
 }
 return call;
}
/** One field's key and value ({key, value}; value null when it cannot be read: the shell may change it, or a typed
 * value is read from a file or stdin), or null when its key cannot be read either. */
export const fieldOf=f=>{
 const eq=f.text.indexOf('='),key=eq<0?f.text:f.text.slice(0,eq);
 // A word the shell may change keeps its key only when the key is a plain name (no expansion, brace or glob in it).
 if(f.expand&&!/^[A-Za-z_]\w*$/.test(key))return null;
 if(eq<0)return {key,value:null,missing:true,typed:f.typed};
 const value=f.text.slice(eq+1);
 return {key,value:f.expand||f.typed&&value.startsWith('@')?null:value,typed:f.typed};
};

/** #2671: the fields of a call with each typed query read from a file (-F query=@<path>, --field query=@<path>, also
 * joined) replaced by the text gh sends, which query(path) gives (src/gh-query-file.mjs, in the hook and the shim), or
 * left as it is (not read) when query gives no string or is no function. Only a typed field reads a file (gh's -f sends
 * @<path> as written); @- (stdin) is never read. The caller passes the reader: this module reads no file. */
export function queryFromFiles(fields,query){
 if(typeof query!=='function')return fields;
 return fields.map(f=>{
  const m=f.typed&&!f.expand?/^query=@([\s\S]+)$/.exec(f.text):null;
  if(!m||m[1]==='-')return f;
  const text=query(m[1]);
  return typeof text==='string'?{typed:false,text:`query=${text}`,expand:false}:f;
 });
}

/* #2671: the replacement string of an xargs that runs gh in replace mode (-I R, -IR, and GNU's -i, -iR, --replace,
 * --replace=R; the last one given; the hook's readings of the wrapper also take the next word as the value of a bare -i
 * or --replace, so those two pass only where every reading finds gh), when every option of that xargs is read: with it xargs appends no input, and each
 * word that holds the string becomes one word with the input line in it (GNU and BSD xargs). null when the words
 * before gh hold another xargs, a word between that xargs and gh that is no option, or an option that is not one of
 * these: the flags -0, -r, -t, -x, -p, -o (and their long names) and the options that take a value -d, -a, -E, -P, -s,
 * -R, -S (and their long names). Left out: -n, -L, -l, --max-args and --max-lines (GNU then drops the replace mode, so
 * the input is appended), BSD's -J (it puts the input in as several words), abbreviated long names and any other. */
const XARGS_FLAG=new Set(['0','r','t','x','p','o']),XARGS_VALUE=new Set(['d','a','E','P','s','R','S']);
const XARGS_LONG_FLAG=new Set(['--null','--no-run-if-empty','--verbose','--exit','--interactive','--open-tty']);
const XARGS_LONG_VALUE=new Set(['--delimiter','--arg-file','--max-procs','--max-chars','--process-slot-var']);
// A word of the xargs as written that the shell leaves as it is: no expansion, glob, brace list, tilde or zsh's =.
const XARGS_LITERAL=w=>/^[\w@%+=:,./{}-]+$/.test(w)&&!w.startsWith('=')&&!/\{[^}]*(?:,|\.\.)[^}]*\}/.test(w);
export function xargsReplacement(lead){
 const at=lead.findIndex(w=>base(w)==='xargs');
 if(at<0||lead.slice(at+1).some(w=>base(w)==='xargs')||!lead.slice(at).every(XARGS_LITERAL))return null;
 let rep=null;
 for(let k=at+1;k<lead.length;k++){
  const w=lead[k];
  if(w==='--'){if(k!==lead.length-1)return null;break;}
  if(!w.startsWith('-')||w==='-')return null;
  if(w.startsWith('--')){
   const eq=w.indexOf('='),name=eq<0?w:w.slice(0,eq);
   if(name==='--replace'){rep=eq<0?'{}':w.slice(eq+1);continue;}
   if(XARGS_LONG_FLAG.has(name)&&eq<0)continue;
   if(XARGS_LONG_VALUE.has(name)){if(eq<0&&++k>=lead.length)return null;continue;}
   return null;
  }
  for(let j=1;j<w.length;j++){
   const c=w[j],glued=w.slice(j+1);
   if(XARGS_FLAG.has(c))continue;
   if(c==='I'){if(glued)rep=glued;else if(k+1<lead.length)rep=lead[++k];else return null;break;}
   if(c==='i'){rep=glued||'{}';break;}
   if(XARGS_VALUE.has(c)){if(!glued&&++k>=lead.length)return null;break;}
   return null;
  }
 }
 return rep||null;
}
// Whether every word of cw that holds rep is the value of a -f, -F, --field or --raw-field field, as the word after the
// option, whose key is a plain name before rep, other than query. Anywhere else (gh, the subcommand, the endpoint, an
// option, a key, the query, a path read with @, and a value joined to its option, which apiWords reads as an option the
// shell may change) the input may choose what the call does.
function fieldValuesOnly(cw,rep){
 const keyed=v=>{const m=/^([A-Za-z_]\w*)=/.exec(v);return m!==null&&m[1]!=='query'&&!m[1].includes(rep);};
 return cw.every((w,k)=>!w.includes(rep)||['-f','-F','--field','--raw-field'].includes(cw[k-1])&&keyed(w));
}
/** #2671: the shell descriptors of the words of a gh call that an xargs in replace mode before it (lead: the words
 * before cw) fills: a word holding its replacement string is read as a quoted variable (one word, its value not known).
 * {shell, rep}: rep null when there is no such xargs (shell as given). */
export function xargsFilled(cw,shell,lead){
 const rep=Array.isArray(lead)&&lead.some(w=>base(String(w))==='xargs')?xargsReplacement(lead.map(String)):null;
 if(rep===null)return {shell,rep};
 return {shell:cw.map((w,k)=>String(w).includes(rep)?{...shell[k]??{},expand:true}:shell[k]),rep};
}

// --- the table ---
/** The kind of each row in src/write-guidance.mjs: the way to write the call, which the hook and the shim both give. */
export const WRITE_KINDS=Object.freeze({merge:'ghapi.merge',force:'ghapi.force',default:'ghapi.default',repoDelete:'ghapi.repo',refs:'ghapi.refs',unread:'ghapi.unread'});
/** The kinds, each with the reason the moment that stops a call gives (the hook adds the way to write it). */
export const WRITE_ROWS=Object.freeze({
 merge:'`gh api`でmergeの経路を直接呼ぶ（RESTの`pulls/<番号>/merge`、GraphQLの`mergePullRequest`・`enablePullRequestAutoMerge`）と、合格したmerge-checkの記録と確認済みHEADとを照合できない',
 force:'refを強制で書き換える（RESTの`git/refs/<ref>`の`force`、GraphQLの`updateRef`の`force: true`、`gh repo sync --force`）と、remoteの履歴を書き換える',
 default:'既定のbranch（main・master等）のrefを直接書き換える（RESTの`git/refs`の作成・更新・削除、`merges`へのmerge、GraphQLの`createRef`・`mergeBranch`）と、PRとmergeの手順を通らない',
 repoDelete:'repositoryを消す（RESTの`DELETE repos/<owner>/<repo>`、GraphQLの`deleteRepository`）と、取り消せない',
 refs:'GraphQLの`updateRef`（forceなし）・`deleteRef`・`updateRefs`は、書き換えるrefをidで指し、どのbranchか・forceかを命令の文字から読めない',
 unread:'`gh api`のmethod・endpoint・本文（`--input`、fileから読む値、shellが変え得る値）・GraphQLのquery、または`xargs`等が足す語を命令の文字から読めず、mergeの経路・refの書換え・repositoryの削除に当たるかを確かめられない',
});
/**
 * The tokens of a GraphQL document as the GraphQL spec (October 2021, 2 Language: Source Text) splits it, or null when
 * it cannot be split (a character with no token, an unterminated string, a number followed by a name start or a dot,
 * an escape the spec has not, a line terminator in a string). The ignored tokens are left out: the byte order mark,
 * white space (tab, space), line terminators (LF, CRLF, CR), comments (# to the next LF or CR) and commas. Each token
 * is {kind: 'punct'|'name'|'int'|'float'|'string'|'block', text (as written), escaped (a string with a backslash)}.
 * A block string ends at the first """ not escaped as \""". Values are not decoded: a reader that needs a string's value
 * takes only a string without escapes (escaped false), and reads any other as not read.
 */
export function graphqlTokens(doc){
 if(typeof doc!=='string')return null;
 const out=[],n=doc.length;
 const nameStart=c=>/[_A-Za-z]/.test(c??''),nameChar=c=>/[_0-9A-Za-z]/.test(c??'');
 for(let i=0;i<n;){
  const c=doc[i];
  if(c==='\uFEFF'||c===' '||c==='\t'||c==='\n'||c==='\r'||c===','){i++;continue;}
  if(c==='#'){while(i<n&&doc[i]!=='\n'&&doc[i]!=='\r')i++;continue;}
  if(c==='.'){if(doc.startsWith('...',i)){out.push({kind:'punct',text:'...'});i+=3;continue;}return null;}
  if('!$&()[]{}:=@|'.includes(c)){out.push({kind:'punct',text:c});i++;continue;}
  if(nameStart(c)){let j=i+1;while(nameChar(doc[j]))j++;out.push({kind:'name',text:doc.slice(i,j)});i=j;continue;}
  if(c==='-'||/[0-9]/.test(c)){
   const m=/^-?(?:0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?/.exec(doc.slice(i));
   if(!m)return null;
   const j=i+m[0].length;
   // A number is not followed by a digit (a leading 0), a name start or a dot.
   if(/[0-9.]/.test(doc[j]??'')||nameStart(doc[j]))return null;
   out.push({kind:m[1]!==undefined||m[2]!==undefined?'float':'int',text:m[0]});i=j;continue;
  }
  if(c==='"'){
   if(doc.startsWith('"""',i)){
    let j=i+3,escaped=false;
    for(;;){
     if(j>=n)return null;
     if(doc.startsWith('\\"""',j)){escaped=true;j+=4;continue;}
     if(doc.startsWith('"""',j))break;
     j++;
    }
    out.push({kind:'block',text:doc.slice(i,j+3),escaped});i=j+3;continue;
   }
   let j=i+1,escaped=false;
   for(;;){
    const d=doc[j];
    if(d===undefined||d==='\n'||d==='\r')return null;
    if(d==='"')break;
    if(d==='\\'){
     escaped=true;
     const e=doc[j+1];
     if(e==='u'){
      if(/^[0-9A-Fa-f]{4}$/.test(doc.slice(j+2,j+6))){j+=6;continue;}
      const v=/^\{([0-9A-Fa-f]+)\}/.exec(doc.slice(j+2));
      if(v&&parseInt(v[1],16)<=0x10ffff){j+=2+v[0].length;continue;}
      return null;
     }
     if(e===undefined||!'"\\/bfnrt'.includes(e))return null;
     j+=2;continue;
    }
    j++;
   }
   out.push({kind:'string',text:doc.slice(i,j+1),escaped});i=j+1;continue;
  }
  return null;
 }
 return out;
}
const isPunct=(t,p)=>t?.kind==='punct'&&t.text===p;
const isName=(t,s)=>t?.kind==='name'&&(s===undefined||t.text===s);
// The index of the punctuator that closes the one at k (( with ), { with }, [ with ]), or -1.
function closing(toks,k){
 const pair={'(':')','{':'}','[':']'},stack=[];
 for(let j=k;j<toks.length;j++){
  const t=toks[j];
  if(t.kind!=='punct')continue;
  if(pair[t.text])stack.push(pair[t.text]);
  else if(')}]'.includes(t.text)){if(stack.pop()!==t.text)return -1;if(!stack.length)return j;}
 }
 return -1;
}
// A literal value at token k: a string without escapes (not a block string), true, false or null ({value}), a variable
// ({variable}), or null when it is any other value.
function literalAt(toks,k){
 const t=toks[k];
 if(t?.kind==='string'&&!t.escaped)return {value:t.text.slice(1,-1)};
 if(isName(t)&&['true','false','null'].includes(t.text))return {value:t.text};
 if(isPunct(t,'$')&&isName(toks[k+1]))return {variable:toks[k+1].text};
 return null;
}
// Whether the name at k names a field that runs: not a variable ($x), a directive (@x), a fragment spread or a type
// condition (...x, ... on X), an operation or fragment name, or an alias or an input key (followed by :).
// depth: the number of brackets open before each token (an operation or fragment name is at depth 0).
function fieldAt(toks,k,depth){
 const before=toks[k-1];
 if(isPunct(before,'$')||isPunct(before,'@')||isPunct(before,'...'))return false;
 if(isName(before)&&depth[k-1]===0&&['mutation','query','subscription','fragment'].includes(before.text))return false;
 if(isName(before,'on')&&isPunct(toks[k-2],'...'))return false;
 return !isPunct(toks[k+1],':');
}
const MUTATIONS=new Map([
 ['mergePullRequest','merge'],['enablePullRequestAutoMerge','merge'],['deleteRepository','repoDelete'],
 ['updateRef','updateRef'],['deleteRef','refs'],['updateRefs','refs'],['createRef','createRef'],['mergeBranch','mergeBranch'],
]);
/**
 * Every value of an input key in the arguments of a mutation call (the tokens from..to, inside its parentheses):
 * {absent}, {unread} or {values} (literal strings, or a variable's value read by vars). The key is a name followed by :
 * at any depth of the arguments; a value that is not a plain literal or a variable is not read, and neither is an
 * input given whole by one variable (input: $in).
 */
function inputValues(toks,from,to,key,vars){
 const values=[];
 for(let k=from;k<to;k++){
  if(!isName(toks[k])||!isPunct(toks[k+1],':'))continue;
  if(toks[k].text==='input'&&isPunct(toks[k+2],'$'))return {unread:true};
  if(toks[k].text!==key)continue;
  const v=literalAt(toks,k+2);
  if(!v)return {unread:true};
  if(v.variable===undefined){values.push(v.value);continue;}
  const r=vars(v.variable);
  if(r.unread)return r;
  if(!r.absent)values.push(r.value);
 }
 return values.length?{values}:{absent:true};
}
// The branch a ref names: git and GitHub read heads/main and refs/heads/main as the branch main. The GitHub API takes
// no glob, so the name is enough here (the shim reads a push's destinations, globs included, as full ref names:
// writesBranch in src/exec-shim.mjs).
const branchOf=ref=>ref.replace(/^\+/,'').replace(/^refs\//,'').replace(/^heads\//,'');
// gh fills {owner}, {repo} and {branch} in the endpoint and in -F values from the repository of the directory: {branch}
// is the current branch, which may be a default one.
const PLACEHOLDER_BRANCH=/\{branch\}/;
// Compared without case, on the safe side (a host on a file system without case may take Main for main).
const isDefault=(ref,names)=>{const b=branchOf(ref).toLowerCase();return names.some(n=>n.toLowerCase()===b);};
// A force value given: only a literal false (typed, or the GraphQL word) or none is not a force.
const forced=v=>v.absent?false:v.unread?null:v.values.some(x=>!(x==='false'||x==='null'));

/** The GraphQL kind of the query documents of a call: a row, or null. fields: the fields read (fieldOf). Each document
 * is read by its tokens (graphqlTokens); one that names mutation and cannot be split into tokens is not read. */
function graphqlShape(docs,fields,names){
 // A variable's value: the field that gives it, else the default of its definition in the document ($n:String="x").
 const vars=(name,toks)=>{
  const given=fields.filter(f=>f.key===name&&!f.missing);
  if(given.length>1||given.length&&(given[0].value===null||PLACEHOLDER_BRANCH.test(given[0].value)))return {unread:true};
  if(given.length)return {value:given[0].value};
  // Each operation of the document may define the variable with its own default: which one applies is not read, so
  // every default counts (two that differ are not read). A definition is $name : Type (names, [, ], !) = value.
  const defaults=new Set();
  for(let k=0;k<toks.length;k++){
   if(!isPunct(toks[k],'$')||!isName(toks[k+1],name)||!isPunct(toks[k+2],':'))continue;
   let j=k+3;
   while(isName(toks[j])||isPunct(toks[j],'[')||isPunct(toks[j],']')||isPunct(toks[j],'!'))j++;
   if(!isPunct(toks[j],'='))continue;
   const v=literalAt(toks,j+1);
   if(!v||v.variable!==undefined)return {unread:true};
   defaults.add(v.value);
  }
  return defaults.size>1?{unread:true}:defaults.size?{value:[...defaults][0]}:{absent:true};
 };
 let found=null;
 // merge is last: ASC_MERGE_GUARD=0 leaves out the merge row only, so a document that also forces a ref (or holds any
 // other row) must keep that row.
 const worse=r=>{const order=['repoDelete','force','default','refs','unread','merge'];if(found===null||order.indexOf(r)<order.indexOf(found))found=r;};
 for(const doc of docs){
  // A mutation operation needs the name mutation (a name has no escapes): a document without it only reads.
  if(!doc.includes('mutation'))continue;
  const toks=graphqlTokens(doc);
  if(toks===null){worse('unread');continue;}
  if(!toks.some((t,k)=>isName(t,'mutation')&&!isPunct(toks[k-1],'$')))continue;
  const depth=[];
  for(let k=0,d=0;k<toks.length;k++){depth.push(d);if(toks[k].kind==='punct'){if('({['.includes(toks[k].text))d++;else if(')}]'.includes(toks[k].text))d--;}}
  // Every field of the table, wherever it is in the document (also in a fragment that a mutation may spread).
  for(let k=0;k<toks.length;k++){
   const kind=isName(toks[k])?MUTATIONS.get(toks[k].text):undefined;
   if(kind===undefined||!fieldAt(toks,k,depth))continue;
   if(['merge','repoDelete','refs'].includes(kind)){worse(kind);continue;}
   // The arguments: the tokens inside the parentheses after the name ((…) matched on punctuators), none without them.
   let from=k+1,to=k+1;
   if(isPunct(toks[k+1],'(')){
    const e=closing(toks,k+1);
    // Arguments that do not close are not read (the document is not valid GraphQL).
    if(e<0){worse('unread');continue;}
    from=k+2;to=e;
   }
   const read=name=>vars(name,toks);
   if(kind==='updateRef'){const f=forced(inputValues(toks,from,to,'force',read));worse(f===false?'refs':f===null?'unread':'force');continue;}
   // A createRef or mergeBranch whose name or base is not found is not read.
   const v=inputValues(toks,from,to,kind==='createRef'?'name':'base',read);
   if(v.unread||v.absent){worse('unread');continue;}
   if(v.values.some(x=>isDefault(x,names)))worse('default');
  }
 }
 return found;
}
// The route of a REST endpoint: {route: 'refs'|'ref'|'merge'|'merges'|'root'|'other'|'unknown', ref?, refKnown?}.
// text: the endpoint as written; expand: the shell may change it (a variable is read as a name or an id, see above).
const VARIABLE=/\$\{[^}]*\}|\$\([^)]*\)|`[^`]*`|\$[A-Za-z_]\w*|\$[@*#?$!0-9-]/g;
const VAR='\u0000';
function routeOf(text,expand){
 let t=text;
 if(expand){t=t.replace(VARIABLE,VAR);if(/[$`]/.test(t))return {route:'unknown'};}
 // A full URL (gh api https://api.github.com/repos/…, a GitHub Enterprise host with api/v3) is read by its path.
 t=t.replace(/^[a-z][\w+.-]*:\/\/[^/]*/i,'').replace(/^\/+/,'').replace(/^api\/v3\//i,'');
 t=t.replace(/[?#].*$/s,'');
 let segs;
 // An encoded / (git%2Frefs) is read as a separator, as a server that decodes the path before routing would; a . or ..
 // segment, which a server may resolve, is not read.
 try{segs=t.split('/').flatMap(s=>s.includes(VAR)?[VAR]:decodeURIComponent(s).split('/')).filter(s=>s!=='');}catch{return {route:'unknown'};}
 if(segs.some(s=>s==='.'||s==='..'))return {route:'unknown'};
 // GitHub also takes repositories/<id> for repos/<owner>/<repo> (the same routes below it).
 if(segs[0]?.toLowerCase()==='repositories'&&segs.length>=2)segs=['repos',segs[1],segs[1],...segs.slice(2)];
 const lower=segs.map(s=>s.toLowerCase());
 const vars=segs.filter(s=>s===VAR).length;
 // No literal word besides repos: a variable may name any route.
 if(vars&&lower.every(s=>s===VAR||s==='repos'))return {route:'unknown'};
 const at=lower.findIndex((s,k)=>s==='git'&&lower[k+1]==='refs');
 if(at>=0){
  const ref=segs.slice(at+2);
  if(!ref.length)return {route:'refs'};
  const known=!ref.includes(VAR)&&!ref.some(s=>PLACEHOLDER_BRANCH.test(s));
  return {route:'ref',ref:ref.join('/'),refKnown:known};
 }
 const last=lower.at(-1);
 if(last==='merge'&&(lower.at(-3)==='pulls'||lower.slice(0,-1).includes(VAR)))return {route:'merge'};
 if(last==='merges')return {route:'merges'};
 // The repository itself: repos/<owner>/<repo>. A variable may stand for owner/repo or for one of them.
 if(lower[0]==='repos'){
  const rest=segs.slice(1),literal=rest.filter(s=>s!==VAR).length;
  if(!vars&&rest.length===2||vars&&literal<=1&&rest.length<=3)return {route:'root'};
  // The words that name the resource under the repository: after owner/repo, or after a variable that may stand for
  // both. None of them literal (repos/o/r/$RESOURCE): the variable may name any route.
  if(vars&&!(rest[0]===VAR?rest.slice(1):rest.slice(2)).some(s=>s!==VAR))return {route:'unknown'};
 }
 // A variable after a literal resource word (repos/o/r/issues/$N) is read as an id or a name (see above).
 return {route:'other'};
}

/**
 * The kind of one gh call: {row, what} (a key of WRITE_ROWS; what names the form), or null (not one of them, or the
 * merge queue, which the merge guard judges). cw: the words from gh on. options.shell: per word, what the shell may do
 * to it (as apiWords; none for argv); options.defaultBranches: more names of default branches (main and master always);
 * options.lead: the words before gh (the hook); options.query: a reader of query files (path => text or null, #2671
 * queryFromFiles), without which a query read from a file is not read.
 */
export function ghWriteShape(cw,options){
 // Options that are not an object (null, a string) are read as none.
 let {shell=[],defaultBranches=[],lead=[],query}=options!==null&&typeof options==='object'?options:{};
 if(!Array.isArray(cw))return null;
 const fed=fedShape(cw.map(String),Array.isArray(lead)?lead.map(String):[]);
 if(fed)return fed;
 if(!cw.length||base(String(cw[0]))!=='gh')return null;
 cw=cw.map(String);
 // A descriptor list that is not one reads every word as literal; a name of a default branch that is not a plain
 // non-empty string is left out (main and master stay).
 if(!Array.isArray(shell))shell=[];
 // #2671: the words that an xargs in replace mode fills (fedShape let it through) are read as quoted variables.
 const filled=xargsFilled(cw,shell,lead);
 shell=filled.shell;
 const names=[...new Set([...DEFAULT_BRANCHES,...(Array.isArray(defaultBranches)?defaultBranches:[]).filter(n=>typeof n==='string'&&n.trim()!=='')])];
 const sync=repoSync(cw,shell);
 if(sync)return sync;
 const call=apiWords(cw,shell);
 if(call?.unreadable)return {row:'unread',what:'gh api'};
 // #2671: the endpoint that xargs fills (gh api -H -f x={} …: x={} is the endpoint) is not read; a query read from a file
 // is read as written (queryFromFiles, the reader the caller passes).
 if(filled.rep!==null&&call?.endpoint?.text.includes(filled.rep))return {row:'unread',what:'xargs … gh'};
 if(call?.fields)call.fields=queryFromFiles(call.fields,query);
 // A word that may be cut into more words, an option among them, may also bring the endpoint (gh api -H $H), as may a
 // value's glob where no endpoint is written (gh api -X DELETE -H repos/o/* with a directory repos/o).
 if(call?.apart||call?.globbed&&call.endpoint===null)return {row:'unread',what:`gh api ${call.endpoint?.text??''}`.trim()};
 if(!call||call.endpoint===null)return null;
 // The method gh sends: the last -X (pflag keeps the last), else POST with a body, else GET.
 const last=call.method.at(-1);
 // Hole A (the decision on PR #2666, comment 8130094447): the endpoint the shell may change is read only when the shell
 // cannot turn it into an option or more words. It is an allow-list: the word is read when it splits by nothing but a
 // glob after a literal first character (repos/o/r/issues/comments?since=…: a file it may name begins with r, so it is
 // no option), or when its only expansions are quoted ("repos/$R/pulls/1/comments",
 // judged as hole B below; one at the start ("$URL") stays one word, an option only with a second positional, below).
 // Any other word is not read, on any route, also a read: an unquoted variable may split into
 // words that bring a method, a body and another endpoint (repos/$R/pulls/1/comments with R='o/r -X DELETE --jq'); a
 // brace splits it the same way ({-XDELETE,repos/o/r}); a first character from a glob ([-]XDELETE, ?XDELETE with a
 // file -XDELETE), a tilde, zsh's = or an unquoted expansion ($'\x2d'…) may make it an option.
 const ep=call.endpoint;
 if(ep.lead||ep.expand&&(ep.split||ep.brace))return {row:'unread',what:`gh api ${ep.text}`};
 // gh api takes one endpoint: a second word that is no option means a word read as the endpoint is an option to gh
 // ("$R" repos/o/r with R='-XDELETE'). A single quoted "$URL" stays one word and is read as hole B below.
 if(call.extra)return {row:'unread',what:`gh api ${ep.text}`};
 // A method that is not a word of HTTP gh knows is not read.
 const r=routeOf(call.endpoint.text,call.endpoint.expand);
 let method=call.unknown||last?.expand?'?':last?last.text.toUpperCase():call.fields.length||call.input?'POST':'GET';
 if(!METHODS.has(method))method='?';
 if(method==='GET'||method==='HEAD')return null;
 const read=call.fields.map(fieldOf);
 const keyUnread=read.some(f=>f===null);
 const what=`gh api ${method==='?'?'-X <読めないmethod>':`-X ${method}`} ${call.endpoint.text}`;
 // gh sends the query as written: a query read from a file (-F query=@f; -f query=@f is read so too, on the safe side),
 // the body from --input, or a field whose key or value is not read may be any mutation.
 const graphql=()=>{
  if(call.input||call.unknown||keyUnread||read.some(f=>f.key==='query'&&!f.missing&&(f.value===null||f.value.startsWith('@'))))return 'unread';
  return graphqlShape(read.filter(f=>f.key==='query'&&!f.missing).map(f=>f.value),read.filter(f=>f.key!=='query'),names);
 };
 if(!call.endpoint.expand&&GRAPHQL.test(call.endpoint.text)){const row=graphql();return row?{row,what:'gh api graphql'}:null;}
 const body=key=>{
  if(call.input||keyUnread)return {unread:true};
  const given=read.filter(f=>f.key===key&&!f.missing);
  if(!given.length)return {absent:true};
  const v=given.at(-1);
  return v.value===null||PLACEHOLDER_BRANCH.test(v.value)?{unread:true}:{value:v.value,typed:v.typed};
 };
 // The default branch named by a body key: a row, or null.
 const named=key=>{const b=body(key);return b.unread?'unread':b.value!==undefined&&isDefault(b.value,names)?'default':null;};
 const row=routed();
 if(row!==null||!call.endpoint.expand)return row;
 // Hole B (the same decision): a quoted variable may still hold a route (R='o/r/git/refs/heads/main', a # or ? that
 // ends the path), so a write whose route the literal text does not name is judged by its method: DELETE, PATCH and PUT
 // are not read; a POST is stopped only when it may reach a route of the table that takes a POST (creating a ref,
 // merging branches, GraphQL), which needs a ref, base or query key, or when its body cannot be read (--input, a key
 // not read, a value read from a file). An ordinary POST (repos/o/r/issues/$N/comments -f body=…) passes.
 if(method==='OPTIONS')return null;
 if(method!=='POST')return {row:'unread',what};
 const bodyUnread=call.input||call.unknown||keyUnread||read.some(f=>f.typed&&!f.missing&&typeof f.value==='string'&&f.value.startsWith('@'))||call.fields.some(f=>f.typed&&/^[^=]*=@/.test(f.text));
 // The keys are read as on the routes they reach: a query that is no mutation of the table, a ref or base that is not a
 // default branch, pass (a feature branch is created and merged into as git push does).
 if(bodyUnread)return {row:graphql()??named('ref')??named('base')??'unread',what};
 const reach=read.some(f=>['ref','base','query'].includes(f.key))?graphql()??named('ref')??named('base'):null;
 return reach?{row:reach,what}:null;
 function routed(){
 if(r.route==='other')return null;
 if(method==='?')return {row:'unread',what};
 if(r.route==='unknown'){
  // An endpoint not read may be any route: a POST is judged as each route GitHub takes a POST on (graphql, creating a
  // ref, merging branches) by its body; PATCH, PUT and DELETE (updating or deleting a ref, merging a PR, deleting the
  // repository) are not read.
  if(method==='OPTIONS')return null;
  if(method!=='POST')return {row:'unread',what};
  const row=graphql()??named('ref')??named('base');
  return row?{row,what}:null;
 }
 if(r.route==='root')return method==='DELETE'?{row:'repoDelete',what}:null;
 if(r.route==='merge')return {row:'merge',what};
 if(r.route==='merges'||r.route==='refs'){const row=named(r.route==='merges'?'base':'ref');return row?{row,what}:null;}
 // r.route==='ref': delete as git push --delete (a default branch stops), any other write as an update.
 if(method==='DELETE')return !r.refKnown?{row:'unread',what}:isDefault(r.ref,names)?{row:'default',what}:null;
 // -f sends a string: "false" is not the typed false (only -F force=false and -F force=null are not a force).
 const given=body('force'),f=given.value!==undefined?!given.typed||forced({values:[given.value]}):forced(given);
 if(f)return {row:'force',what};
 if(f===null||!r.refKnown)return {row:'unread',what};
 return isDefault(r.ref,names)?{row:'default',what}:null;
 }
}
/* The hook only (options.lead: the wrapper words before the command; the shim gets the argv itself): a gh call whose
 * words come in part from outside the text is not read, also as a read. xargs appends its input or puts it in a word
 * (echo -XDELETE | xargs gh api repos/o/r), find -exec/-execdir/-ok/-okdir and fd -x/-X put file names in, parallel
 * its arguments or input, and env -S splits a string the hook does not split (env -S 'gh api -XDELETE' repos/o/r). A
 * gh with api or repo after it among those words (also in a shell's code: xargs sh -c 'gh api …'), or a gh with no
 * subcommand there (its input may give one), is {row:'unread'}. */
const GH_CALL=/(?:^|[\s;&|(`'"/])gh\s(?:[\s\S]*\s)?(?:api|repo)(?=[\s'";&|)]|$)/;
const RUNS={find:/^-(?:exec|execdir|ok|okdir)$/,fd:/^(?:-x|-X|--exec|--exec-batch)$/};
function fedShape(cw,lead){
 const unread=by=>({row:'unread',what:`${by} … gh`});
 const holds=ws=>GH_CALL.test(ws.join(' '))||ws.length>0&&base(ws[0])==='gh'&&ws.slice(1).every(w=>w.startsWith('-'));
 const e=lead.findIndex(w=>base(w)==='env');
 if(e>=0)for(let k=e+1;k<lead.length&&lead[k].startsWith('-')&&lead[k]!=='--';k++){
  const v=lead[k],name=v.startsWith('--')?v.slice(2).split('=')[0]:null;
  if(name===null?!/^-[^-]*S/.test(v):name.length<1||!'split-string'.startsWith(name))continue;
  if(holds([v.replace(name===null?/^-[^-]*S/:/^--[^=]*=?/,''),...lead.slice(k+1),...cw].filter(Boolean)))return unread('env -S');
 }
 // #2671: an xargs in replace mode whose input fills only the values of fields other than the query appends nothing
 // (xargsReplacement): ghWriteShape reads those values as quoted variables.
 if(lead.some(w=>base(w)==='xargs')&&holds(cw)){const rep=xargsReplacement(lead);if(rep===null||!fieldValuesOnly(cw,rep))return unread('xargs');}
 const name=cw.length?base(cw[0]):'';
 if(name==='parallel'&&holds(cw.slice(1)))return unread('parallel');
 if(Object.hasOwn(RUNS,name)){const k=cw.findIndex(w=>RUNS[name].test(w));if(k>=0&&holds(cw.slice(k+1)))return unread(`${name} ${cw[k]}`);}
 return null;
}
// gh repo sync --force: a hard reset of the destination's branch (row 3). A word the shell may change may be --force.
function repoSync(cw,shell){
 // pos: the words that are not options, with ANY for a word the shell may change (it may be repo, sync or --force);
 // split: such a word may also become several words (it may bring sync and --force itself).
 const ANY=Symbol('any'),pos=[];let force=false,changed=false,split=false;
 for(let i=1;i<cw.length;i++){
  const w=cw[i];
  const value=/^--(?:repo|branch|source|hostname)=/.test(w);
  const splits=k=>shell[k]?.split||shell[k]?.brace||shell[k]?.globs;
  // A value joined to its option (--branch="$B") keeps the option's name unless it may split into more words.
  if(shell[i]?.expand||shell[i]?.brace||shell[i]?.glob){if(value&&!splits(i))continue;changed=true;if(splits(i))split=true;if(!value)pos.push(ANY);continue;}
  if(w==='-h'||w==='--help')return null;
  // The value an option takes may split into more words (--branch $B, B='x --force'): they are not read.
  if(w==='-R'||w==='--repo'||w==='-b'||w==='--branch'||w==='-s'||w==='--source'||w==='--hostname'){i++;if(splits(i))changed=split=true;continue;}
  if(w==='--force'||/^--force=(?!false$)/.test(w))force=true;
  else if(!w.startsWith('-'))pos.push(w);
 }
 const is=(k,name)=>pos[k]===name||pos[k]===ANY||pos[k]===undefined&&split&&pos.slice(0,k).includes(ANY);
 if(!is(0,'repo')||!is(1,'sync'))return null;
 if(pos[0]==='repo'&&pos[1]==='sync')return force?{row:'force',what:'gh repo sync --force'}:changed?{row:'unread',what:'gh repo sync'}:null;
 // The words the shell may change may spell repo sync (gh $S sync --force, gh repo "$C" --force, gh repo $C): with
 // --force, or with a word that may bring it, the call is not read.
 return force||split?{row:'unread',what:'gh repo sync'}:null;
}

/* #2822 (the coordinator's decision under the owner's words, recorded on the Issue): a gh api call that writes a
 * repository's or an organization's ruleset or a branch's protection, the last guard on GitHub's side of merging and of
 * pushing to a default branch, is asked by the hook (src/external-change-guard.mjs externalOperation: a listed
 * operation, so the exec-time shim runs it and logs it, as it does for every ask). Only a call read as one asks: a
 * literal method (-X, --method; else POST with a body) that writes (POST, PUT, PATCH, DELETE) and an endpoint whose
 * resource right after repos/<owner>/<repo>, repositories/<id> or orgs/<org> is rulesets, or a branches/<branch>/…/
 * protection path of a repository (and below it); or a GraphQL query written in the command that is a mutation calling one of
 * PROTECTION_MUTATIONS. A method, endpoint or query that is not read is no sign of one (the owner: not reading alone
 * adds no stop), and a read (GET) passes. Returns the operation's words for the ask, or null. */
const PROTECTION_MUTATIONS=new Set(['createBranchProtectionRule','updateBranchProtectionRule','deleteBranchProtectionRule',
 'createRepositoryRuleset','updateRepositoryRuleset','deleteRepositoryRuleset']);
export function protectionWrite(cw,{query}={}){
 const call=Array.isArray(cw)?apiWords(cw.map(String)):null;
 if(!call||call.endpoint===null)return null;
 const last=call.method.at(-1);
 const method=last?last.text.toUpperCase():call.fields.length||call.input?'POST':'GET';
 if(!['POST','PUT','PATCH','DELETE'].includes(method))return null;
 const ep=call.endpoint.text;
 if(GRAPHQL.test(ep)){
  // (review 001 M1) a query read from a file that the hook's reader reads (#2671 queryFromFiles) is read as written
  const docs=queryFromFiles(call.fields,query).map(fieldOf).filter(f=>f&&f.key==='query'&&typeof f.value==='string'&&!f.value.startsWith('@')).map(f=>f.value);
  for(const doc of docs){
   const toks=graphqlTokens(doc);
   if(!toks)continue;
   // (CodeRabbit on 9426dc010) a mutation operation: the word mutation that starts a definition (at depth 0, first or
   // after the } that ends the one before it), not an operation name (query mutation { … }) or a variable; and a field
   // of PROTECTION_MUTATIONS that runs (fieldAt: not an alias, an operation or fragment name, a variable or an input key),
   // wherever it is (also in a fragment the mutation may spread), as graphqlShape reads its table
   const depth=[];
   for(let k=0,d=0;k<toks.length;k++){depth.push(d);if(toks[k].kind==='punct'){if('({['.includes(toks[k].text))d++;else if(')}]'.includes(toks[k].text))d--;}}
   const mutation=toks.some((t,k)=>isName(t,'mutation')&&depth[k]===0&&(k===0||isPunct(toks[k-1],'}')));
   if(mutation&&toks.some((t,k)=>isName(t)&&PROTECTION_MUTATIONS.has(t.text)&&fieldAt(toks,k,depth)))return 'gh api graphql（rulesetかbranchの保護を変えるmutation）';
  }
  return null;
 }
 let segs;
 try{segs=ep.replace(/^[a-z][\w+.-]*:\/\/[^/]*/i,'').replace(/^\/+/,'').replace(/^api\/v3\//i,'').replace(/[?#].*$/s,'').split('/').flatMap(s=>decodeURIComponent(s).split('/')).filter(Boolean).map(s=>s.toLowerCase());}catch{return null;}
 // (review 001 M2) a . or .. segment is resolved as a client or server that normalizes the path would (repos/o/r/./rulesets,
 // repos/o/r/issues/../branches/main/protection)
 {const out=[];for(const x of segs){if(x==='.')continue;if(x==='..'){out.pop();continue;}out.push(x);}segs=out;}
 // The resource word right after the repository (repos/<owner>/<repo>, also one variable for owner/repo: repos/$R;
 // repositories/<id>) or the organization (orgs/<org>): a file, ref or repository named rulesets is none.
 const named=k=>segs[k]==='rulesets'||segs[k]==='branches';
 const top=segs[0],at=top==='repos'?(!named(3)&&segs[1]?.includes('$')&&named(2)?2:3):top==='repositories'||top==='orgs'?2:-1;
 if(at<0)return null;
 const ruleset=segs[at]==='rulesets';
 // (CodeRabbit on 9426dc010) a branch name may hold / (written, or as %2F): GitHub routes branches/<branch>/… by its end,
 // so a path that ends in rename renames the branch (branches/feature%2Fprotection/rename), whatever the name holds
 const protection=top!=='orgs'&&segs[at]==='branches'&&segs.at(-1)!=='rename'&&segs.indexOf('protection',at+2)>=0;
 return ruleset||protection?`gh api -X ${method} ${ep}（${ruleset?'ruleset':'branchの保護'}の変更）`:null;
}
