/**
 * #2671: the text of a GraphQL query that `gh api` reads from a file (`-F query=@<path>`, `--field query=@<path>`), read
 * when the hook judges the Bash command, so the judgements of src/gh-api-write.mjs (ghWriteShape) and
 * src/merge-guard.mjs (queueCalls) read the query gh will send instead of refusing it as not read. gh sends the bytes of
 * the file as the query string, with no placeholder filled and no type given (cli/cli pkg/cmd/api/fields.go,
 * magicFieldValue), so the text is read as a query written in the command.
 *
 * A path is read only when what the hook reads is what gh will read, as far as the command text shows. It is not read
 * (null: the callers refuse the call as before) when:
 * - the path is empty or `-` (stdin), or holds a character the shell or gh may change or that names no one file as
 *   written (`$`, a backquote, `~`, a glob or brace character, a backslash, a newline or a NUL);
 * - it is relative and the hook's cwd is not known (without the cwd, any relative word of another command is taken as
 *   one that may name the file's directory), or the command holds a word that may move the directory the
 *   commands run in (cd, pushd, popd, env -C, sudo, a --chdir or --directory option, and other -C options, on the safe
 *   side): a later word is then not resolved where it runs;
 * - the same Bash command may write, move, link or copy over the file before gh runs (mayWrite): a word of any other
 *   command, a redirection target or a nested shell's code, read as a path from the cwd (with symlinks resolved), that
 *   is the file or one of its directories up to the root (`cp -r src/. .`, `rsync -a gen/ ./`, `mv x q/`), whose path
 *   holds the file's name (`cat > /tmp/x/q.graphql`, `ln -s y q.graphql`), or a glob that may name one of them; a
 *   word of another command the shell may still change (a variable, a substitution, a brace list, `~`); code that is
 *   not read (nested deeper than the merge guard reads, a lexing error);
 * - it is not a regular file when opened (missing, a directory, a symlink, a FIFO or a device; opened without following
 *   a link and without blocking), cannot be read, or is larger than QUERY_FILE_MAX bytes.
 * The words of gh itself may expand (`-f item="$ID"`), and those of gh api are not read as paths: gh api writes no file. Not read (a limit, as the merge
 * guard does not read a script's code either): a program that writes into a directory it does not name (a script, a
 * build, `tar -x` or `unzip` into the directory it runs in), and a change made by another process between the hook and
 * gh.
 */
import fs from 'node:fs';
import path from 'node:path';
import {lex} from './bash-writes.mjs';
import {commands,commandReadings,innerCode,INNER_DEPTH} from './external-change-guard.mjs';
import {apiWords} from './gh-api-write.mjs';

export const QUERY_FILE_MAX=1<<20;
const UNSURE_PATH=/[\0\n$`~*?[\]{}\\]/;
// Words that may move the directory the commands run in.
const MOVES=/(?:^|[^\w.-])(?:cd|pushd|popd|chdir|sudo|doas|su)(?![\w.-])|(?:^|\s)-[A-Za-z]*C|--chdir|--directory/;
const base=v=>v.split('/').at(-1);

/** A reader of query files for one Bash command (its whole text) run in cwd: path => the text gh will send, or null. */
export function queryFileReader(command,cwd){
 const text=typeof command==='string'?command:'';
 const dir=typeof cwd==='string'&&path.isAbsolute(cwd)?cwd:null;
 const moves=MOVES.test(text);
 const known=new Map();
 return p=>{
  if(!known.has(p))known.set(p,readQuery(p));
  return known.get(p);
 };
 function readQuery(p){
  if(typeof p!=='string'||p===''||p==='-'||UNSURE_PATH.test(p)||moves)return null;
  if(!path.isAbsolute(p)&&dir===null)return null;
  const file=path.resolve(dir??'/',p);
  if(mayWrite(text,dir,file,p))return null;
  return regularText(file);
 }
}

// The real path of p: the longest part of it that exists, with symlinks resolved, and the rest as written.
function real(p){
 let head=p;const rest=[];
 for(;;){
  try{return path.join(fs.realpathSync(head),...rest);}catch{/* not there: go up */}
  const up=path.dirname(head);
  if(up===head)return p;
  rest.unshift(path.basename(head));head=up;
 }
}
// A glob of one path (*, ? and […] within one part) as a regular expression.
function globRe(g){
 let re='';
 for(let i=0;i<g.length;i++){
  const c=g[i];
  if(c==='*')re+='[^/]*';
  else if(c==='?')re+='[^/]';
  else if(c==='['){const j=g.indexOf(']',i+2);if(j<0){re+='\\[';continue;}re+=`[${g.slice(i+1,j).replace(/^!/,'^').replace(/\\/g,'\\\\')}]`;i=j;}
  else re+=c.replace(/[.+^${}()|\\]/g,'\\$&');
 }
 return new RegExp(`^${re}/?$`);
}

/* Whether the command may write, move, link or copy over the file (see the header). p: the path as the query field
 * names it; file: resolved from dir (the hook's cwd, or null). */
function mayWrite(command,dir,file,p){
 const realFile=real(file);
 const targets=new Set();
 for(const f of [file,realFile])for(let d=f;;d=path.dirname(d)){targets.add(d);if(path.dirname(d)===d)break;}
 const name=path.basename(file);
  const resolved=new Map();
 const hits=v=>{
  // The parts of a word that may be paths: the whole word and what follows =, : , or @ (--output=dir, host:dir, k=@f).
  for(const c of new Set([v,...v.split(/[=:,@]/)])){
   if(c==='')continue;
   if(c.split('/').includes(name))return true;
   const glob=/[*?[]/.test(c);
   // Without the cwd a relative word may name any directory, one of the file's among them.
   if(dir===null&&!path.isAbsolute(c))return true;
   const at=path.resolve(dir??'/',c);
   if(glob){const re=globRe(at);if([...targets].some(t=>re.test(t)))return true;continue;}
   if(!resolved.has(at))resolved.set(at,real(at));
   if(targets.has(at)||targets.has(resolved.get(at)))return true;
  }
  return false;
 };
 // A word of a command other than gh: the shell may still change it (an expansion, a brace list, ~).
 const unsure=t=>t.expand||/^~/.test(t.v)||/\{[^}]*(?:,|\.\.)[^}]*\}/.test(t.v);
 const visit=(code,level)=>{
  let toks;
  try{toks=lex(code);}catch{return true;}
  for(const cmd of commands(toks)){
   if(cmd.scope)continue;
   const words=cmd.words.map(w=>w.v);
   const rds=commandReadings(words[0]==='do'?words.slice(1):words);
   if(rds.cut)return true;
   // The words that are gh's in every reading (after its wrappers and their options), and whether that gh is gh api,
   // which writes no file (its words, as --jq ., are not paths it writes).
   const ghFrom=rds.length&&rds.every(r=>r.cw.length&&base(r.cw[0])==='gh')?Math.max(...rds.map(r=>words.length-r.cw.length)):words.length;
   // gh api by the position of its subcommand, read as the guards read it (apiWords: gh -R x api … too); a reading
   // that is not surely gh api (another subcommand, one the shell may change) keeps every word read as a path.
   const api=ghFrom<words.length&&rds.every(r=>{const c=apiWords(r.cw);return c!==null&&!c.unreadable;});
   // Every other word (wrappers, any other command, gh other than gh api: gh release download -D "$OUT") is read as a
   // path it may write.
   for(let k=0;k<cmd.words.length;k++){
    const t=cmd.words[k];
    if(k>=ghFrom&&api)continue;
    if(unsure(t)||hits(t.v))return true;
   }
   for(const r of cmd.redirs){
    if(!r.target)continue;
    if(unsure(r.target)||hits(r.target.v))return true;
   }
   for(const inner of new Set(rds.flatMap(({cw})=>innerCode(cmd,cw)))){
    if(level>=INNER_DEPTH)return true;
    if(visit(inner,level+1))return true;
   }
  }
  return false;
 };
 return visit(command,0);
}

// The text of a regular file of at most QUERY_FILE_MAX bytes, or null.
function regularText(file){
 let fd;
 try{
  fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW??0)|(fs.constants.O_NONBLOCK??0));
  const st=fs.fstatSync(fd);
  if(!st.isFile()||st.size>QUERY_FILE_MAX)return null;
  // Read at most one byte more than the bound: a file that grew after fstat is not read either.
  const buf=Buffer.alloc(QUERY_FILE_MAX+1);
  let n=0;
  for(let r;n<buf.length&&(r=fs.readSync(fd,buf,n,buf.length-n,n))>0;)n+=r;
  return n>QUERY_FILE_MAX?null:buf.toString('utf8',0,n);
 }catch{return null;}
 finally{if(fd!==undefined)try{fs.closeSync(fd);}catch{/* closed */}}
}
