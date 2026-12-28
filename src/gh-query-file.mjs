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
 * - it is relative and the directory the command runs in is not known: no cwd, or a word in the command that may move
 *   it (cd, pushd, popd, env -C, sudo, a --chdir or --directory option, and other -C options, on the safe side);
 * - the same Bash command names the file elsewhere (its last part, or its directory as written, outside the field
 *   `query=@<path>` itself): it may write, move or link it before gh runs (`cat > q.graphql`, `cp`, `mv`, `ln`, `tee`,
 *   a copy into its directory);
 * - it is not a regular file when opened (missing, a directory, a symlink, a FIFO or a device; opened without following
 *   a link and without blocking), cannot be read, or is larger than QUERY_FILE_MAX bytes.
 * Not read (a limit, as for the rest of the merge guard): a program that writes the file without naming it in the
 * command (a script, a build), and a change made by another process between the hook and gh.
 */
import fs from 'node:fs';
import path from 'node:path';

export const QUERY_FILE_MAX=1<<20;
const UNSURE_PATH=/[\0\n$`~*?[\]{}\\]/;
// Words that may move the directory the command runs in (a relative path is then not read).
const MOVES=/(?:^|[^\w.-])(?:cd|pushd|popd|chdir|sudo|doas|su)(?![\w.-])|(?:^|\s)-[A-Za-z]*C|--chdir|--directory/;
// A character that may be part of a file name next to the one looked for (so a.q.graphql is not q.graphql).
const NAME_CHAR='[\\w.+%~-]';
const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

/** A reader of query files for one Bash command (its whole text) run in cwd: path => the text gh will send, or null. */
export function queryFileReader(command,cwd){
 const text=typeof command==='string'?command:'';
 const moves=MOVES.test(text);
 const known=new Map();
 return p=>{
  if(!known.has(p))known.set(p,readQuery(p));
  return known.get(p);
 };
 function readQuery(p){
  if(typeof p!=='string'||p===''||p==='-'||UNSURE_PATH.test(p))return null;
  if(!path.isAbsolute(p)&&(moves||typeof cwd!=='string'||!path.isAbsolute(cwd)))return null;
  if(named(text,p))return null;
  return regularText(path.resolve(typeof cwd==='string'?cwd:'/',p));
 }
}

// Whether the command names the file p outside its query field(s): its last part, or its directory as written.
function named(command,p){
 const rest=command.split(`query=@${p}`).join(' ');
 const slash=p.lastIndexOf('/');
 const last=p.slice(slash+1),dir=slash>0?p.slice(0,slash):'';
 if(last===''||last==='.'||last==='..')return true;
 if(new RegExp(`(?<!${NAME_CHAR})${escape(last)}(?!${NAME_CHAR})`).test(rest))return true;
 // The directory, alone or with a slash after it (cp -r src/. dir/, mv other dir), not a file under it (dir/other.json).
 return dir!==''&&dir!=='.'&&new RegExp(`(?<!${NAME_CHAR}|/)${escape(dir)}/?(?!${NAME_CHAR}|/)`).test(rest);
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
