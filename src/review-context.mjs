// #2179 (x2179shape arm P): a first review's request carries the files the Reviewer reads on every path, so it reads them
// without tools. In the fixed-diff bench (24 runs against 40) this halved the Reviewer's calls (median 4 -> 2, Glob 84 ->
// 0) and cut its median cost 0.167 -> 0.122 USD without losing a planted defect. The Reviewer itself is unchanged (model,
// Read/Glob/Grep, read-only launch, rules, verdict format): this only moves reads it would make into the request, which
// is written to the cache once instead of growing the context call by call.
//
// Only what the Reviewer reads on every path goes in, in this order, while the section stays within its bound:
//  1. the rule files the instruction names (projectContext references) that are short;
//  2. the changed files as they are now (whole when short; a longer file gives its changed lines +-CONTEXT_LINES when
//     that excerpt is short, else only its name);
//  3. the files that mention a name the diff defines at the top level or exports (fixed-string word match; a name found
//     in many files is too common to point anywhere), whole when short, else the hits +-REF_LINES lines;
//  4. (#2179 one call) the files the change depends on without naming them: the tracked files a changed file imports or
//     names by a relative or repository path, the test files that import a changed file, and the manifest (package.json
//     and the like) nearest to a changed file, whole when short;
//  5. the rest of a tiny repository, within a small bound: with all of it the section is the whole repository and says
//     so; with a few files past the bound left out, it names them as not given;
//  6. where each changed name is found (the word search of step 3, every hit by file:line, also the names found nowhere
//     else), so the Reviewer does not search again for what ASC already searched;
//  7. the tracked file list (the ASC install excluded) of a small repository.
// Steps 4-6 exist because the Reviewer of a small change made three calls in every measured trial, each resending the
// whole request: one to read the unchanged files of the list (an imported module, the manifest, the other tests), one
// to search the names ASC had already searched, and the verdict. The implementer and the Reviewer share these facts;
// only the judgment is the Reviewer's own. Its tools and its right to read anything else are unchanged.
// What is left out is named at the end, for the Reviewer to read with a tool when it needs it. The prototype's bound of
// 40k characters let three rule files and one changed file of a large diff (11 files, 81k characters) fill the section;
// here a long file never goes in whole and the bound is small (the bench's sections were 3.2k-8.8k).
// Rule selection, every Git call and the whole build share a time bound: past it, or on any error, there is no section and the review
// runs as before (fail-open: the review is launched either way).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {projectContext} from './project-context.mjs';
import {GIT_NULL_DEVICE,gitPathOutput,readGitOnce,DIFF_SUBMODULES} from './source-limits.mjs';
import {ascInstallScope} from './project-assets.mjs';
import {fenceOf} from './review-evidence.mjs';

export const REVIEW_CONTEXT_LIMITS=Object.freeze({
 max:16000, // the whole section
 file:6000, // a file given whole (a changed file, a file that mentions a changed name)
 rule:4000, // a rule file (only short ones; a long one stays named in the instruction)
 excerpt:4000, // the changed lines of a longer changed file
 contextLines:20,refLines:3,
 refFiles:8, // a name found in more files than this is too common to point anywhere
 names:30,list:150,
 related:12, // files of step 4 (imported, tests of a changed file, manifests)
 rest:4000, // step 5: the other tracked files together
 restLeft:3, // step 5: at most this many of them may be left out (and named); with more, none is given
 nameHits:12, // step 6: hits listed for one name; a name with more gives their number
 timeMs:5000, // the whole build, every Git call included
});
/**
 * #2179 review A-M4: what is left out of the search and the file list is only the ASC install as project-assets writes
 * it (ascInstallScope, as ascInstallNote of host-session.mjs): its copy under .agent-skill-chain/, its Skill entries and
 * its review agent. What the project owns there and under .claude/, .agents/ or .codex/ (its hooks, its own Skills,
 * .agent-skill-chain/project/) is searched and listed like any other file. No catalog: nothing is left out.
 */
function installTest(scope){
 if(!scope)return ()=>false;
 const names=[...scope.copy,...scope.hosts.flatMap(host=>scope.skills.map(name=>`${host}/skills/${name}/`)),scope.agent];
 const dirs=names.filter(name=>name.endsWith('/')),files=new Set(names.filter(name=>!name.endsWith('/')));
 return rel=>files.has(rel)||dirs.some(dir=>rel.startsWith(dir));
}
// Changed files of these kinds are documents or data: their names are not searched in files of the same kind.
const DOCUMENT=/^(?:md|markdown|txt|rst|adoc|json|jsonl|ndjson|lock|ya?ml|toml|csv|tsv|log|svg|png|jpe?g|gif|webp|pdf)$/i;
// A file with one of these names, in the directory of a changed file or above it, says how the change is built and tested.
const MANIFESTS=['package.json','pyproject.toml','go.mod','Cargo.toml','deno.json'];
const TEST_FILE=/(?:^|\/)(?:tests?|__tests__|spec|e2e)\/|[._-](?:test|spec)\.[A-Za-z0-9]+$|(?:^|\/)test_[^/]+$/;
const IMPORT_SUFFIXES=['','.mjs','.js','.cjs','.ts','.tsx','.jsx','.json','.py','/index.mjs','/index.js','/index.ts'];
class OutOfTime extends Error{}

const isRegularFile=file=>{try{return fs.lstatSync(file).isFile();}catch{return false;}};
const sizeOf=file=>{try{const stat=fs.lstatSync(file);return stat.isFile()?stat.size:null;}catch{return null;}};
// UTF-8 takes at most 3 bytes for one UTF-16 code unit (a 4-byte character is 2 units), and an invalid sequence becomes
// one U+FFFD: a file of more than 4 bytes per character of a bound is longer than the bound, and is not read for it.
const pastBySize=(bytes,max)=>bytes>4*max;
/** The text of `file`, or null when it is not a regular file, is binary, or (with `max`) is past it by its size. */
function readText(file,max=Infinity){
 let buf;try{const bytes=sizeOf(file);if(bytes===null||pastBySize(bytes,max))return null;buf=fs.readFileSync(file);}catch{return null;}
 if(buf.includes(0))return null; // binary
 const text=buf.toString('utf8');
 return text.endsWith('\n')?text.slice(0,-1):text;
}
const OUTSIDE='outside the repository';
/**
 * Where `abs` resolves, every link on the way followed: {real, name}, name being the path under `top` or null when it
 * resolves outside (a file there would hand the Reviewer what it cannot read itself); null when it does not resolve.
 */
function resolveInTop(top,abs){
 let real;try{real=fs.realpathSync(abs);}catch{return null;}
 const name=path.relative(top,real).split(path.sep).join('/');
 return {real,name:!name||name==='..'||name.startsWith('../')||path.isAbsolute(name)?null:name};
}
// A path is written as it is unless it has a control or line-separator character, which could end the line and start a
// heading of its own: such a path is written as a JSON string with those characters escaped.
const CONTROL=/[\p{Cc}\p{Zl}\p{Zp}]/u;
const shown=name=>CONTROL.test(name)?JSON.stringify(name).replace(new RegExp(CONTROL.source,'gu'),c=>`\\u${c.charCodeAt(0).toString(16).padStart(4,'0')}`):name;
// Read's format: right-aligned line number, a tab, the line.
const numbered=(lines,from=1)=>lines.map((line,i)=>`${String(from+i).padStart(6)}\t${line}`).join('\n');
function block(title,body){const f=fenceOf(body);return `#### ${title}\n${f}\n${body}\n${f}\n`;}
function merge(spans,total){
 const merged=[];
 for(const [a,b] of spans.map(([a,b])=>[Math.max(1,a),Math.min(total,b)]).filter(([a,b])=>a<=b).sort((x,y)=>x[0]-y[0])){
  const last=merged.at(-1);if(last&&a<=last[1]+1)last[1]=Math.max(last[1],b);else merged.push([a,b]);
 }
 return merged;
}
const excerpt=(lines,spans)=>spans.map(([a,b])=>`[lines ${a}-${b} of ${lines.length}]\n${numbered(lines.slice(a-1,b),a)}`).join('\n...\n');

// Git writes a path with a quote, a backslash or a control character (and, without core.quotePath=false, any non-ASCII
// byte) as a C string, and may end a name that has a space with a tab.
function diffPath(raw){
 const name=raw.replace(/\t$/,'');
 if(!name.startsWith('"'))return name;
 const bytes=[],body=name.slice(1,-1),escapes={a:7,b:8,t:9,n:10,v:11,f:12,r:13,'"':34,'\\':92};
 for(let i=0;i<body.length;i++){
  if(body[i]!=='\\'){
   const next=body.indexOf('\\',i),end=next<0?body.length:next;
   bytes.push(...Buffer.from(body.slice(i,end)));i=end-1;continue;
  }
  const octal=/^[0-7]{3}/.exec(body.slice(i+1));
  if(octal){bytes.push(parseInt(octal[0],8));i+=3;}else{bytes.push(escapes[body[i+1]]??body.charCodeAt(i+1));i++;}
 }
 return Buffer.from(bytes).toString('utf8');
}
/** New-side line spans of each file's hunks in a unified diff; with addedOnly, a hunk that only removes lines (+N,0) adds
 * no span (otherwise it names the line before the removal); its file is still listed. With includeRenames, a rename
 * with no hunks is listed at its destination with an empty set of spans. */
export function hunkSpans(diffText,{addedOnly=false,includeRenames=false}={}){
 const out=new Map();let file=null;
 for(const line of diffText.split('\n')){
  if(includeRenames&&line.startsWith('rename to ')){const name=diffPath(line.slice(10));if(!out.has(name))out.set(name,[]);continue;}
  if(line.startsWith('+++ ')){const name=diffPath(line.slice(4));file=name.startsWith('b/')?name.slice(2):null;continue;}
  const h=/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
  if(h&&file){const start=Number(h[1]),count=h[2]===undefined?1:Number(h[2]);if(addedOnly&&count===0){if(!out.has(file))out.set(file,[]);continue;}(out.get(file)??out.set(file,[]).get(file)).push([start,start+Math.max(count,1)-1]);}
 }
 return out;
}
const NAME_PATTERNS=[/\b(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/g,/\b(?:const|let|var|class)\s+([A-Za-z_$][\w$]*)/g,/^\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/g,/\bdef\s+([A-Za-z_]\w*)/g];
const KEYWORDS=/^(?:if|for|while|switch|catch|return|function|const|let|var|new|this|true|false|null|undefined|else|async|await)$/;
function namesIn(text,names){
 for(const re of NAME_PATTERNS){re.lastIndex=0;for(const m of text.matchAll(re))names.add(m[1]);}
 for(const m of text.matchAll(/\bexport\s*\{([^}]*)\}/g))for(const part of m[1].split(','))names.add(part.trim().split(/\s+as\s+/).at(-1));
}
/**
 * Names the diff defines or exports on its added or removed lines, and the names of the functions its hunks are in (the
 * text after a hunk's @@, as Git finds it). A common name is dropped later by the number of files it is found in.
 */
export function changedNames(diffText){
 const names=new Set();
 for(const line of diffText.split('\n')){
  const hunk=/^@@ [^@]* @@ ?(.*)$/.exec(line);if(hunk){namesIn(hunk[1],names);continue;}
  if(!/^[+-]/.test(line)||/^(?:\+\+\+|---) /.test(line))continue;
  namesIn(line.slice(1),names);
 }
 return [...names].filter(n=>n&&n.length>=3&&!KEYWORDS.test(n));
}
// A plain short word (text, lines, result) is found in most files of a large repository and made its word search take
// 10-60 s: there only a compound name (camelCase, snake_case, a capital run) or a long one is searched.
export const specificName=n=>n.length>=10||(n.length>=4&&/[a-z0-9][A-Z]|[A-Za-z0-9]_[A-Za-z0-9]|[A-Z]{2}/.test(n));

/**
 * The tracked files `text` (the file `rel`) names in a quoted string: a relative specifier (./x, ../x, resolved from the
 * file's directory, with the usual suffixes) or a path from the repository top. Only a string that is a tracked file
 * counts, so prose and URLs give nothing.
 */
export function referencedFiles(text,rel,tracked){
 const out=new Set(),dir=path.posix.dirname(rel);
 for(const m of text.matchAll(/['"`]([^'"`\s\\]{2,200})['"`]/g)){
  const spec=m[1];
  if(/^\.{1,2}\//.test(spec)){
   const base=path.posix.normalize(path.posix.join(dir,spec));
   if(base.startsWith('../')||base==='..')continue;
   const found=IMPORT_SUFFIXES.map(suffix=>base+suffix).find(name=>tracked.has(name));if(found)out.add(found);
  }else if(tracked.has(spec))out.add(spec);
 }
 out.delete(rel);return [...out];
}

// Only the files the Reviewer reads on every path are named as left out; a file that mentions a name is not one, and
// neither is one that resolves outside the repository (the record keeps it with its reason).
const namedOf=omitted=>omitted.filter(item=>(item.kind==='rule'||item.kind.startsWith('changed'))&&item.reason!==OUTSIDE).map(item=>item.path);
const headText=(targetHead,named,complete)=>`\n\n## ASC review context\nGenerated by ASC from the files in targetDirectory when it wrote this request (HEAD ${targetHead}, with the uncommitted changes the diff shows), with line numbers as Read shows them; paths are relative to targetDirectory. A file marked "whole" is given in full: treat it as read, do not read it again, and cite file:line from it. A file marked "only" shows only those lines: read the rest of it yourself if you need it. Read anything else yourself as before${named?', including the files named at the end':''}.${complete?' Every tool call sends this whole request again: when what is given here is enough for a judgment, make it from here, and read or search only what is not given.':''}\n`;
const tailText=named=>named.length?`\nNot included (read them yourself if you need them): ${named.map(item=>JSON.stringify(item)).join(', ')}\n`:'';

/**
 * {text, record}: the section (or '' with record.attached false and the reason). `diff` is reviewDiff's {text,record}
 * (paths relative to the repository top level); `rulePaths` are relative to targetDirectory (the instruction's list).
 * `selectRulePaths` resolves that list within the same time bound when the caller has not selected it yet.
 * `now` is for tests.
 */
export function reviewContextSection({targetDirectory,targetHead,diff,rulePaths=[],selectRulePaths,limits:given={},now=Date.now,installScope}){
 const limits={...REVIEW_CONTEXT_LIMITS,...given},start=now();
 let isInstall;try{isInstall=installTest(installScope===undefined?ascInstallScope():installScope);}catch{isInstall=()=>false;}
 const none=reason=>({text:'',record:{attached:false,reason,elapsedMs:now()-start}});
 if(!diff?.record?.coveredPathList?.length||!diff.text)return none('no diff');
 const left=()=>{const ms=limits.timeMs-(now()-start);if(ms<=0)throw new OutOfTime();return ms;};
 const git=(cwd,args,codes=[0])=>{
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^(?:GIT_|HOME$|XDG_CONFIG_HOME$)/i.test(key)));
  Object.assign(env,{HOME:os.tmpdir(),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:GIT_NULL_DEVICE,GIT_ATTR_NOSYSTEM:'1',GIT_TERMINAL_PROMPT:'0',GIT_NO_LAZY_FETCH:'1',GIT_NO_REPLACE_OBJECTS:'1'});
  const r=readGitOnce(cwd,args,{isolated:true,context:true},()=>spawnSync('git',['-c','core.fsmonitor=false','-c',`core.hooksPath=${GIT_NULL_DEVICE}`,'-c',`core.attributesFile=${GIT_NULL_DEVICE}`,'-c',`core.excludesFile=${GIT_NULL_DEVICE}`,...args],{cwd,env,encoding:'utf8',maxBuffer:32*1024*1024,timeout:left()}));
  if(r.error?.code==='ETIMEDOUT'||r.signal)throw new OutOfTime();
  if(r.error||!codes.includes(r.status))throw Error('Git command failed');
  left();return r.stdout;
 };
 try{
  if(selectRulePaths){
   left();
   rulePaths=selectRulePaths();
   left();
  }
  const top=fs.realpathSync(gitPathOutput(git(targetDirectory,['rev-parse','--show-toplevel'])));
  // A subdirectory target is read only under itself (the Claude Reviewer's launch directory), and its paths differ from
  // the diff's: no section, as before.
  if(top!==fs.realpathSync(targetDirectory))return none('subdirectory target');
  const parts=[],omitted=[],given=[],seen=new Set();let used=0;
  // #2179 review A-M5: the bound is on the final text. A part is added only when the longest head, the separators, the
  // list of what is left out so far and the part fit; the final text is checked again below.
  let complete=true;
  const fits=size=>{const named=namedOf(omitted);return headText(targetHead,named.length>0,complete).length+tailText(named).length+used+parts.length+size<=limits.max;};
  const add=(text,name,kind)=>{if(!fits(text.length)){omitted.push({path:name,kind,reason:'section limit'});return false;}parts.push(text);used+=text.length;given.push({path:name,kind});seen.add(name);return true;};
  const skip=(name,kind,reason)=>{omitted.push({path:name,kind,reason});seen.add(name);};
  const covered=new Set(diff.record.coveredPathList);
  // 1. short rule files
  for(const rel of rulePaths){
   // Only a file inside the target (a link to another file inside is read as that file).
   const where=resolveInTop(top,path.join(targetDirectory,rel));if(!where)continue;
   if(!where.name){skip(rel,'rule',OUTSIDE);continue;}
   const name=where.name;if(seen.has(name))continue;
   const text=readText(where.real);if(text===null)continue;
   // A long rule file the diff changes is left to step 2, which gives its changed lines or leaves it out as changed.
   if(text.length>limits.rule){if(!covered.has(name))skip(name,'rule','long rule file');continue;}
   const lines=text.split('\n');add(block(`${shown(name)} (rule file named in the instruction; whole, ${lines.length} lines)`,numbered(lines)),name,'rule');
  }
  left();
  // 2. changed files: the line numbers of the working tree come from one diff of it against the merge base.
  const spans=hunkSpans(git(top,['-c','core.quotePath=false','diff','--no-color','--no-ext-diff','--no-textconv',DIFF_SUBMODULES,'--no-renames','-U0',diff.record.mergeBase,'--',...diff.record.coveredPathList]));
  const givenNames=new Set(given.map(item=>item.path));
  for(const rel of diff.record.coveredPathList){
   if(givenNames.has(rel))continue;
   const abs=path.join(top,rel);
   if(!isRegularFile(abs))continue; // deleted, a link or not a file: the diff shows it
   // A directory on the way that is a link: Git does not track a file through it, so what it reaches is not this file.
   const where=resolveInTop(top,abs);if(!where)continue;
   if(where.name!==rel){skip(rel,'changed',where.name?'reached through a linked directory':OUTSIDE);continue;}
   const text=readText(abs);if(text===null)continue; // binary: the diff names it
   const lines=text.split('\n');
   if(text.length<=limits.file){add(block(`${shown(rel)} (changed; whole, ${lines.length} lines)`,numbered(lines)),rel,'changed');continue;}
   // An untracked file has no hunk in the -U0 diff: it is new, so all of it is changed.
   const own=spans.get(rel)??[[1,lines.length]];
   const body=excerpt(lines,merge(own.map(([a,b])=>[a-limits.contextLines,b+limits.contextLines]),lines.length));
   if(body.length>limits.excerpt){skip(rel,'changed','long changed parts');continue;}
   add(block(`${shown(rel)} (changed; ${lines.length} lines: only the changed lines +-${limits.contextLines})`,body),rel,'changed part');
  }
  // 3 and 4 are not on every path: only a diff whose changed files all went in gets them. A larger one leaves the
  // Reviewer reading with tools anyway, where they would only add input.
  complete=!omitted.some(item=>item.kind.startsWith('changed'));
  const all=complete?git(top,['ls-files','-z']).split('\0').filter(Boolean):[],tracked=all.filter(rel=>!isInstall(rel)),small=tracked.length<=limits.list;
  const installed=all.length-tracked.length;
  // 3. files that mention a changed name, searched only in files of the changed code's kinds (in this repository the
  // evidence and documents are most of the 110 MB: all files took 3.8 s for 30 names, the .mjs files 0.8 s).
  // #2179 one call: also the names a changed file given whole exports. A hunk inside such a function changes what its
  // callers get without its name being on a changed line (the Reviewer searched these names itself in every trial).
  const exported=new Set();
  if(complete)for(const item of given)if(item.kind==='changed'){const text=readText(path.join(top,item.path));if(text!==null)for(const m of text.matchAll(/^export\s+(?:default\s+)?(?:async\s+)?(?:function\s*\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm))exported.add(m[1]);}
  // A name not searched (a short one in a large repository, or past the bound) is named in step 6, not left out silently.
  const candidates=complete?[...new Set([...changedNames(diff.text),...exported])]:[];
  const names=candidates.filter(n=>small||specificName(n)).slice(0,limits.names),notSearched=candidates.filter(n=>!names.includes(n));
  const kinds=[...new Set(diff.record.coveredPathList.map(rel=>/(?<=[^/.])\.([A-Za-z0-9]+)$/.exec(rel)?.[1]).filter(ext=>ext&&!DOCUMENT.test(ext)))];
  let nameHits=null;
  if(names.length&&kinds.length&&used<limits.max){
   // -o prints each match as path:line:name, so a name's files are counted without matching again.
   const args=['-c','core.quotePath=false','grep','-n','-o','-w','-F','-I','--full-name'];for(const n of names)args.push('-e',n);
   const hits=[],filesOf=new Map();
   for(const line of git(top,[...args,'--',...kinds.map(ext=>`*.${ext}`)],[0,1]).split('\n')){
    const m=/^(.+):(\d+):([^:]*)$/.exec(line);if(!m||isInstall(m[1]))continue;
    hits.push({file:m[1],line:Number(m[2]),name:m[3]});(filesOf.get(m[3])??filesOf.set(m[3],new Set()).get(m[3])).add(m[1]);
   }
   left();nameHits=hits;
   // A name found in many files is too common to point anywhere; the other hits, by file in the order Git lists them.
   const byFile=new Map();
   for(const hit of hits)if((filesOf.get(hit.name)?.size??0)<=limits.refFiles)(byFile.get(hit.file)??byFile.set(hit.file,[]).get(hit.file)).push(hit.line);
   for(const [rel,useful] of byFile){
    if(seen.has(rel))continue;
    const abs=path.join(top,rel);if(!isRegularFile(abs))continue;
    const where=resolveInTop(top,abs);if(!where)continue;
    if(where.name!==rel){skip(rel,'mentions',where.name?'reached through a linked directory':OUTSIDE);continue;}
    const text=readText(abs);if(text===null)continue;const lines=text.split('\n');
    if(text.length<=limits.file){add(block(`${shown(rel)} (mentions a changed name; whole, ${lines.length} lines)`,numbered(lines)),rel,'mentions');continue;}
    add(block(`${shown(rel)} (mentions a changed name; ${lines.length} lines: only the hits +-${limits.refLines} lines)`,excerpt(lines,merge(useful.map(n=>[n-limits.refLines,n+limits.refLines]),lines.length))),rel,'mentions part');
   }
  }
  // Steps 4-6 are extras: when they run out of time, what steps 1-3 gave stays (the time is checked no more).
  // 7 (written first as well). The claim of the whole repository is made only when it is true of the final text: every
  // tracked file outside the ASC install given whole, every changed name searched, and the search and this list given.
  // `left`: the few files named as not given (step 5). With them the claim is of the others only, and says so.
  // `partial`: files given only in part (the changed lines, or the lines that mention a name); marked so, not "not given"
  // (independent review L1: they were marked "not given" although their lines are above, and counted against restLeft).
  const listText=(claim,left=[],partial=[])=>`#### Tracked files (${tracked.length}${installed?`; the ${installed} files of the ASC install are not listed`:''})\n${!claim?'':left.length||partial.length?`Every one of them is given whole above except those marked ${[left.length?'"not given"':'',partial.length?'"only part given"':''].filter(Boolean).join(' or ')} (read those yourself if you need them).\n`:'Every one of them is given whole above: outside the ASC install, this section is the whole repository, and a search of it finds nothing that is not here.\n'}${tracked.map(rel=>claim&&left.includes(rel)?`${shown(rel)} (not given)`:claim&&partial.includes(rel)?`${shown(rel)} (only part given)`:shown(rel)).join('\n')}\n`;
  const notWhole=()=>tracked.filter(rel=>!given.some(item=>item.path===rel&&!item.kind.endsWith('part')));
  const partOnly=rel=>given.some(item=>item.path===rel&&item.kind.endsWith('part'));
  let everything=false,search=null,extrasLate=false,notGiven=[];
  try{
  // 4. what the change depends on without naming it (see the head of this file). Not on every path of a large change,
  // so nothing of it is named as left out.
  // (CodeRabbit on 3fc827db8) Only the paths of the changed files and the files they name are kept, not their text: each
  // is read within the time bound and only up to 4 times limits.file in bytes, as steps 4 and 5 read (a larger one names
  // no file here; it is a changed file still).
  const trackedSet=new Set(tracked),changedFiles=new Set();
  // Each file is read only within the time bound and when its size does not already put it past limits.file.
  const whole=(rel,kind,label)=>{
   if(seen.has(rel)||!trackedSet.has(rel))return false;
   const abs=path.join(top,rel);if(!isRegularFile(abs))return false;
   const where=resolveInTop(top,abs);if(!where||where.name!==rel)return false;
   left();const text=readText(abs,limits.file);if(text===null||text.length>limits.file)return false;
   const lines=text.split('\n');return add(block(`${shown(rel)} (${label}; whole, ${lines.length} lines)`,numbered(lines)),rel,kind);
  };
  if(complete){
   let related=0;const more=(rel,kind,label)=>{if(related<limits.related&&whole(rel,kind,label))related++;};
   const named=[];
   for(const rel of diff.record.coveredPathList){
    const abs=path.join(top,rel);if(!isRegularFile(abs))continue;
    left();const text=readText(abs,limits.file);
    if(text!==null)named.push([rel,referencedFiles(text,rel,trackedSet)]);
    if(text!==null||pastBySize(sizeOf(abs)??0,limits.file))changedFiles.add(rel);
   }
   for(const [rel,names] of named)for(const name of names)more(name,'imported',`named by the changed file ${shown(rel)}`);
   left();
   // The test files that import a changed file: found by the words an import of it can end with (its file name, the
   // name without the extension, and for an index file the name of its directory) in the files of the changed kinds (as
   // step 3, all files are too slow in a large repository), kept when a quoted path resolves to it.
   const bases=[...new Set([...changedFiles].filter(rel=>!TEST_FILE.test(rel)).flatMap(rel=>{
    const file=path.posix.basename(rel),stem=file.replace(/(?<=[^.])\.[^.]+$/,''),dir=path.posix.basename(path.posix.dirname(rel));
    return [file,stem,...(stem==='index'&&dir!=='.'?[dir]:[])];
   }))];
   if(bases.length&&related<limits.related){
    const args=['-c','core.quotePath=false','grep','-l','-w','-F','-I','--full-name','-z'];for(const b of bases)args.push('-e',b);
    for(const rel of kinds.length?git(top,[...args,'--',...kinds.map(ext=>`*.${ext}`)],[0,1]).split('\0'):[]){
     if(related>=limits.related)break;
     if(!rel||isInstall(rel)||seen.has(rel)||!TEST_FILE.test(rel))continue;
     left();const text=readText(path.join(top,rel),limits.file);if(text===null)continue;
     const target=referencedFiles(text,rel,trackedSet).find(name=>changedFiles.has(name));
     if(target)more(rel,'test',`test that imports the changed file ${shown(target)}`);
    }
    left();
   }
   const manifests=new Set();
   for(const rel of diff.record.coveredPathList)for(let dir=path.posix.dirname(rel);;dir=path.posix.dirname(dir)){
    const found=MANIFESTS.map(name=>dir==='.'?name:`${dir}/${name}`).find(name=>trackedSet.has(name));
    if(found){manifests.add(found);break;}
    if(dir==='.')break;
   }
   for(const rel of manifests)more(rel,'manifest','manifest of the changed files');
  }
  // 6 (written first: step 5 counts it). Where the changed names are: every hit of the search of step 3, also in the
  // files given above, and the names that were not searched.
  let searchText=null;
  const notSearchedLine=()=>`Not searched (${notSearched.length} names): ${notSearched.slice(0,limits.names).join(', ')}${notSearched.length>limits.names?', …':''}`;
  if(!nameHits&&!names.length&&notSearched.length&&kinds.length){
   // Every changed name was too short to search here (or past the bound): no search ran, and the names are still named,
   // so the Reviewer knows they were not searched rather than found nowhere.
   searchText=`#### Where the changed names are found\nASC did not search the changed names below (in a repository of more than ${limits.list} tracked files only compound or long names are searched); search them yourself if you need where they are.\n${notSearchedLine()}\n`;
  }else if(nameHits){
   const lines=[];
   for(const name of names){
    const hits=nameHits.filter(hit=>hit.name===name);
    if(!hits.length){lines.push(`${name}: no hit`);continue;}
    if(hits.length>limits.nameHits){lines.push(`${name}: ${hits.length} hits in ${new Set(hits.map(hit=>hit.file)).size} files (not listed)`);continue;}
    const byFile=new Map();for(const hit of hits)(byFile.get(hit.file)??byFile.set(hit.file,[]).get(hit.file)).push(hit.line);
    lines.push(`${name}: ${[...byFile].map(([file,at])=>`${shown(file)}:${[...new Set(at)].join(',')}`).join('; ')}`);
   }
   if(notSearched.length)lines.push(notSearchedLine());
   searchText=`#### Where the changed names are found\nASC searched the tracked ${kinds.map(ext=>`*.${ext}`).join(', ')} files (the ASC install excluded; files of other kinds were not searched) for each name the diff defines and each name a changed file exports${notSearched.length?' (except those named as not searched)':''}, as a whole word, and lists every hit as file:line. A name with "no hit" is in no searched file (only in removed lines, or in files of other kinds).\n${lines.join('\n')}\n`;
  }
  // 5. the rest of a tiny repository, only when it fits with the search and the list after it. The smallest files
  // first, within the bound of the rest; a few files past it (restLeft: one long settings file, say) are left out and
  // named in the list, so that one of them does not take the others away (a measured trial: the project's
  // .claude/settings.json with the hook entries was past the bound, and the Reviewer read every other file itself).
  // With more left out, none is given, as before.
  if(complete&&small){
   // By size first (the smallest first, as before): a file is read only while the time lasts, while it can still fit by
   // its size, and while no more than restLeft are left out (past that none is given, so nothing more is read).
   const rest=[],out=[];let size=0;
   const sizes=tracked.filter(rel=>!seen.has(rel)).map(rel=>{const abs=path.join(top,rel),where=isRegularFile(abs)?resolveInTop(top,abs):null;return [rel,where?.name===rel?sizeOf(abs):null];});
   for(const [rel,bytes] of [...sizes].sort((a,b)=>(a[1]??Infinity)-(b[1]??Infinity))){
    if(out.length>limits.restLeft||bytes===null||pastBySize(bytes,Math.min(limits.file,limits.rest-size))){out.push(rel);continue;}
    left();const text=readText(path.join(top,rel));
    if(text===null||text.length>limits.file||size+text.length>limits.rest){out.push(rel);continue;}
    size+=text.length;const lines=text.split('\n');rest.push([rel,block(`${shown(rel)} (not changed and not named by the change; whole, ${lines.length} lines)`,numbered(lines))]);
   }
   const order=new Map(sizes.map(([rel],index)=>[rel,index]));rest.sort((a,b)=>order.get(a[0])-order.get(b[0]));
   const after=[...rest.map(([,text])=>text),...(searchText?[searchText]:[]),listText(true,out)];
   if(out.length<=limits.restLeft&&fits(after.reduce((sum,text)=>sum+text.length,0)+after.length-1))for(const [rel,text] of rest)add(text,rel,'rest');
  }
  left();
  if(searchText&&add(searchText,'(name search)','search'))search={names:names.length,kinds,hits:nameHits?.length??0,...(notSearched.length?{notSearched:notSearched.length}:{})};
  }catch(error){if(!(error instanceof OutOfTime))throw error;extrasLate=true;}
  if(complete&&small){
   // The claim is made of the final state: nothing left out (the whole repository), or the few named files left out.
   const sound=!extrasLate&&!notSearched.length&&(!nameHits||!!search),missing=notWhole();
   const partial=missing.filter(partOnly),absent=missing.filter(rel=>!partOnly(rel));
   everything=sound&&!missing.length;
   // The few named files (restLeft) are the ones not given at all; a file given in part is marked as such, not counted.
   // (CodeRabbit 5th on cddaf73c3) Also when no other file of the rest was given (one long README.md is all that is left):
   // the few left out are named all the same, as the request's rule says, so the list never hides an omission.
   const some=sound&&missing.length>0&&absent.length<=limits.restLeft;
   if(!add(listText(everything||some,some?absent:[],some?partial:[]),'(tracked file list)','list'))everything=false;
   else if(some&&absent.length)notGiven=absent;
  }
  if(!extrasLate)left();
  // The final text: a part is added only within the bound, but a later omission lengthens the list of what is left out;
  // past the bound, the last parts are taken out (and named, when the Reviewer reads them on every path) until it fits.
  let text;
  for(;;){
   if(!given.some(item=>item.kind==='rule'||item.kind.startsWith('changed')))return none('nothing short enough');
   const named=namedOf(omitted);
   text=headText(targetHead,named.length>0,complete)+parts.join('\n')+tailText(named);
   if(text.length<=limits.max)break;
   parts.pop();const item=given.pop();omitted.push({...item,reason:'section limit'});everything=false;notGiven=[];
   if(item.kind==='search')search=null;
  }
  return {text,record:{attached:true,chars:text.length,given,omitted,...(search?{search}:{}),wholeRepository:everything,...(notGiven.length?{notGiven}:{}),...(extrasLate?{extras:'time limit'}:{}),elapsedMs:now()-start}};
 }catch(error){return none(error instanceof OutOfTime?'time limit':'error');}
}

/** The rule files the instruction lists for these paths (projectContext references), relative to targetDirectory. */
export function contextRulePaths(targetDirectory,paths){
 try{return projectContext(targetDirectory,paths??[]).references.map(item=>item.path);}catch{return [];}
}
