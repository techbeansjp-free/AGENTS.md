/**
 * #2864: every git `diff`・`diff-tree`・`diff-index`・`diff-files` argument list in src/ must pass DIFF_SUBMODULES
 * (src/source-limits.mjs, '--ignore-submodules=untracked'), so that a repository's diff.ignoreSubmodules or
 * .gitmodules submodule.<name>.ignore cannot drop a gitlink change from what ASC reviews, compares or decides from.
 * Adding the flag by hand at each call site missed sites twice (review M1・M2, then M3); this check finds a missing one.
 *
 * How it reads the source: each quoted 'diff'/'diff-tree'/'diff-index'/'diff-files' literal in a src/ file is taken as a
 * git subcommand, and the rest of the enclosing argument list (from the literal to its closing `]` or `)`) must hold
 * `DIFF_SUBMODULES` as an element, or spread (`...name`) an array whose every `name=[…]` definition in the same file
 * does (one level of spread inside it is followed too). Fail closed: a literal that is not a git argument at all
 * (a set of command names, a key list) is a violation until it is on ALLOWED with its reason.
 *
 * ALLOWED entries name a file, a snippet of the argument list text (from the literal on) and `count`, the number of
 * sites it allows (1 when left out). An entry that matches another number of violations in a file that exists fails: a
 * fixed or removed site takes its entry with it (none), and a later git diff whose text holds the same snippet is not
 * allowed by an entry written for another site (more; #2864 review 003 L1).
 *
 * Not seen by this check: a git diff run through a shell string. src/ has none (#2864, checked with
 * `git grep -nE "git (diff|diff-tree)" -- src`: only messages and comments).
 *
 * Why this is not in scripts/check_source_quality.ts: that file is a trusted-quality protected file
 * (scripts/check_project_quality.ts PROTECTED_FILES), changed only by a proposal registered on the base first.
 * test/test_diff_submodules_check.mjs runs this check on the repository in `npm test`.
 */
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';

const SUBCOMMAND=/(['"])(diff|diff-tree|diff-index|diff-files)\1/g;
const FLAG='DIFF_SUBMODULES';

/** The list of allowed sites: {file, snippet, count?, reason}. */
export const ALLOWED=[
 {file:'src/bash-writes.mjs',snippet:"'diff','grep','egrep'",reason:'not a git argument: the set of shell readers (the diff command)'},
 {file:'src/bash-writes.mjs',snippet:"'diff','source','.'",reason:'not a git argument: the set of shell commands with path operands'},
 {file:'src/exec-shim.mjs',snippet:"'diff','difftool','fetch'",reason:'not a git argument: the set of git builtin command names'},
 {file:'src/exec-shim.mjs',snippet:"'verify-commit','verify-tag','whatchanged']",count:3,reason:'not a git argument: diff-tree, diff-index and diff-files in the set of git builtin command names'},
 {file:'src/review-evidence.mjs',snippet:"'diff')",reason:'not a git argument: the language of a Markdown code fence'},
 {file:'src/review-result.mjs',snippet:"'diff']",reason:'not a git argument: the key list of a review target'},
 {file:'src/probe.mjs',snippet:"'diff','--no-index'",reason:'--no-index: compares an untracked file with the null device, outside the index; no gitlink'},
 {file:'src/project-assets.mjs',snippet:"'diff','--no-index','--no-ext-diff','--no-textconv','--no-prefix'",reason:'--no-index in a scratch directory: compares two plain files'},
 {file:'src/project-assets.mjs',snippet:"'diff','--no-index','--no-ext-diff','--no-textconv','--binary'",reason:'--no-index in a scratch directory: compares two plain files'},
 {file:'src/review-ledger.mjs',snippet:"'diff-tree','-p',...PATCH,from,to]",reason:'scratch repository: probes GIT_ATTR_SOURCE on two blob trees it made; no gitlink, no config'},
 {file:'src/review-ledger.mjs',snippet:"'diff-tree','--stdin','-r','-p',...PATCH",reason:'PATCH already passes --ignore-submodules=none, which config cannot override; the patch bytes feed the patch id'},
 {file:'src/review-ledger.mjs',snippet:"'diff-tree','-p',...PATCH,parent,merge]",reason:'PATCH already passes --ignore-submodules=none, which config cannot override; the patch bytes feed the patch id'},
 {file:'src/distribution-match.mjs',snippet:"'diff-tree','-r','--name-only','--no-renames','--ignore-submodules=none'",reason:'passes --ignore-submodules=none, which config cannot override'},
];

/** The index just after the `]`/`)` that closes the list containing `from`, skipping strings and nested brackets; -1 if none. */
function closeOf(text,from){
 let depth=0;
 for(let i=from;i<text.length;i++){
  const c=text[i];
  if(c==="'"||c==='"'||c==='`'){for(i++;i<text.length&&text[i]!==c;i++)if(text[i]==='\\')i++;continue;}
  if(c==='['||c==='('||c==='{')depth++;
  else if(c===']'||c===')'||c==='}'){if(depth===0)return i+1;depth--;}
 }
 return -1;
}

/** Top-level elements of a list text (without its closing bracket). */
function elements(text){
 const out=[];let depth=0,start=0;
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(c==="'"||c==='"'||c==='`'){for(i++;i<text.length&&text[i]!==c;i++)if(text[i]==='\\')i++;continue;}
  if(c==='['||c==='('||c==='{')depth++;
  else if(c===']'||c===')'||c==='}')depth--;
  else if(c===','&&depth===0){out.push(text.slice(start,i).trim());start=i+1;}
 }
 out.push(text.slice(start).trim());
 return out.filter(Boolean);
}

/** The element lists of every `name=[…]` array definition in the file. */
function definitions(source,name){
 const found=[],re=new RegExp(`(?<![\\w$.])${name.replace(/\$/g,'\\$')}\\s*=\\s*\\[`,'g');
 for(const m of source.matchAll(re)){
  const open=m.index+m[0].length,close=closeOf(source,open);
  if(close>0)found.push(elements(source.slice(open,close-1)));
 }
 return found;
}

function carries(source,list,depth=0){
 return list.some(item=>{
  if(item===FLAG)return true;
  const spread=/^\.\.\.([\w$]+)$/.exec(item);
  if(!spread||depth>1)return false;
  const defs=definitions(source,spread[1]);
  return defs.length>0&&defs.every(def=>carries(source,def,depth+1));
 });
}

/** The line-numbered git diff argument lists in one file's source that do not carry DIFF_SUBMODULES. */
export function findMissing(source){
 const out=[];
 for(const m of source.matchAll(SUBCOMMAND)){
  const close=closeOf(source,m.index+m[0].length);
  const list=close<0?source.slice(m.index):source.slice(m.index,close);
  if(close>0&&carries(source,elements(list.slice(0,-1))))continue;
  out.push({line:source.slice(0,m.index).split('\n').length,text:list.replace(/\s+/g,' ')});
 }
 return out;
}

function sources(root){
 const top=path.join(root,'src'),files=[];
 const walk=dir=>{for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const full=path.join(dir,entry.name);if(entry.isDirectory())walk(full);else if(/\.(?:mjs|js|ts)$/.test(entry.name))files.push(full);}};
 if(fs.existsSync(top))walk(top);
 return files.map(file=>path.relative(root,file).split(path.sep).join('/')).sort();
}

/** {valid, errors}: a violation per list without DIFF_SUBMODULES and not on `allowed`, and a stale `allowed` entry. */
export function checkDiffSubmodules(root,allowed=ALLOWED){
 const errors=[],used=new Map();
 for(const file of sources(root)){
  for(const site of findMissing(fs.readFileSync(path.join(root,file),'utf8'))){
   const entry=allowed.find(item=>item.file===file&&site.text.includes(item.snippet));
   if(entry)used.set(entry,(used.get(entry)??0)+1);
   else errors.push(`${file}:${site.line}: git の差分の引数に ${FLAG} が無い（--ignore-submodules=untracked を付けるか、理由を付けて ALLOWED に載せる）: ${site.text.slice(0,160)}`);
  }
 }
 for(const entry of allowed){
  const seen=used.get(entry)??0,want=entry.count??1;
  if(seen===want||!fs.existsSync(path.join(root,entry.file)))continue;
  errors.push(seen===0?`${entry.file}: ALLOWED の項目に当たる差分が無い（直したか消したなら項目も消す）: ${entry.snippet}`
   :`${entry.file}: ALLOWED の項目が ${want} 件の差分のためのものなのに ${seen} 件に当たる（新しい差分に ${FLAG} を付けるか、その差分の項目を足す）: ${entry.snippet}`);
 }
 return {valid:errors.length===0,errors};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const root=path.resolve(process.argv[2]??process.cwd()),result=checkDiffSubmodules(root);
 process.stdout.write(`${JSON.stringify(result,null,1)}\n`);
 if(!result.valid)process.exitCode=1;
}
