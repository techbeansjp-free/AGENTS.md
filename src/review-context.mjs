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
//  4. the tracked file list (the ASC install excluded) of a small repository.
// What is left out is named at the end, for the Reviewer to read with a tool when it needs it. The prototype's bound of
// 40k characters let three rule files and one changed file of a large diff (11 files, 81k characters) fill the section;
// here a long file never goes in whole and the bound is small (the bench's sections were 3.2k-8.8k).
// Every Git call and the whole build share a time bound: past it, or on any error, there is no section and the review
// runs as before (fail-open: the review is launched either way).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {projectContext} from './project-context.mjs';
import {GIT_NULL_DEVICE,gitPathOutput} from './source-limits.mjs';

export const REVIEW_CONTEXT_LIMITS=Object.freeze({
 max:16000, // the whole section
 file:6000, // a file given whole (a changed file, a file that mentions a changed name)
 rule:4000, // a rule file (only short ones; a long one stays named in the instruction)
 excerpt:4000, // the changed lines of a longer changed file
 contextLines:20,refLines:3,
 refFiles:8, // a name found in more files than this is too common to point anywhere
 names:30,list:150,
 timeMs:5000, // the whole build, every Git call included
});
const INSTALL=/^(?:\.agent-skill-chain|\.claude|\.agents|\.codex)\//;
// Changed files of these kinds are documents or data: their names are not searched in files of the same kind.
const DOCUMENT=/^(?:md|markdown|txt|rst|adoc|json|jsonl|ndjson|lock|ya?ml|toml|csv|tsv|log|svg|png|jpe?g|gif|webp|pdf)$/i;
class OutOfTime extends Error{}

const isRegularFile=file=>{try{return fs.lstatSync(file).isFile();}catch{return false;}};
function readText(file){
 let buf;try{if(!isRegularFile(file))return null;buf=fs.readFileSync(file);}catch{return null;}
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
function block(title,body){const f='`'.repeat(Math.max(3,...(body.match(/`+/g)??[]).map(r=>r.length+1)));return `#### ${title}\n${f}\n${body}\n${f}\n`;}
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
  if(body[i]!=='\\'){bytes.push(...Buffer.from(body[i]));continue;}
  const octal=/^[0-7]{3}/.exec(body.slice(i+1));
  if(octal){bytes.push(parseInt(octal[0],8));i+=3;}else{bytes.push(escapes[body[i+1]]??body.charCodeAt(i+1));i++;}
 }
 return Buffer.from(bytes).toString('utf8');
}
/** New-side line spans of each file's hunks in a unified diff. */
export function hunkSpans(diffText){
 const out=new Map();let file=null;
 for(const line of diffText.split('\n')){
  if(line.startsWith('+++ ')){const name=diffPath(line.slice(4));file=name.startsWith('b/')?name.slice(2):null;continue;}
  const h=/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
  if(h&&file){const start=Number(h[1]),count=h[2]===undefined?1:Number(h[2]);(out.get(file)??out.set(file,[]).get(file)).push([start,start+Math.max(count,1)-1]);}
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
 * {text, record}: the section (or '' with record.attached false and the reason). `diff` is reviewDiff's {text,record}
 * (paths relative to the repository top level); `rulePaths` are relative to targetDirectory (the instruction's list).
 * `now` is for tests.
 */
export function reviewContextSection({targetDirectory,targetHead,diff,rulePaths=[],limits:given={},now=Date.now}){
 const limits={...REVIEW_CONTEXT_LIMITS,...given},start=now();
 const none=reason=>({text:'',record:{attached:false,reason,elapsedMs:now()-start}});
 if(!diff?.record?.coveredPathList?.length||!diff.text)return none('no diff');
 const left=()=>{const ms=limits.timeMs-(now()-start);if(ms<=0)throw new OutOfTime();return ms;};
 const git=(cwd,args,codes=[0])=>{
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^(?:GIT_|HOME$|XDG_CONFIG_HOME$)/i.test(key)));
  Object.assign(env,{HOME:os.tmpdir(),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:GIT_NULL_DEVICE,GIT_ATTR_NOSYSTEM:'1',GIT_TERMINAL_PROMPT:'0',GIT_NO_LAZY_FETCH:'1',GIT_NO_REPLACE_OBJECTS:'1'});
  const r=spawnSync('git',['-c','core.fsmonitor=false','-c',`core.hooksPath=${GIT_NULL_DEVICE}`,'-c',`core.attributesFile=${GIT_NULL_DEVICE}`,'-c',`core.excludesFile=${GIT_NULL_DEVICE}`,...args],{cwd,env,encoding:'utf8',maxBuffer:32*1024*1024,timeout:left()});
  if(r.error?.code==='ETIMEDOUT'||r.signal)throw new OutOfTime();
  if(r.error||!codes.includes(r.status))throw Error('Git command failed');
  left();return r.stdout;
 };
 try{
  const top=fs.realpathSync(gitPathOutput(git(targetDirectory,['rev-parse','--show-toplevel'])));
  // A subdirectory target is read only under itself (the Claude Reviewer's launch directory), and its paths differ from
  // the diff's: no section, as before.
  if(top!==fs.realpathSync(targetDirectory))return none('subdirectory target');
  const parts=[],omitted=[],given=[],seen=new Set();let used=0;
  const add=(text,name,kind)=>{if(used+text.length>limits.max){omitted.push({path:name,kind,reason:'section limit'});return false;}parts.push(text);used+=text.length;given.push({path:name,kind});seen.add(name);return true;};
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
  const spans=hunkSpans(git(top,['-c','core.quotePath=false','diff','--no-color','--no-ext-diff','--no-textconv','--no-renames','-U0',diff.record.mergeBase,'--',...diff.record.coveredPathList]));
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
  const complete=!omitted.some(item=>item.kind.startsWith('changed'));
  const tracked=complete?git(top,['ls-files','-z']).split('\0').filter(f=>f&&!INSTALL.test(f)):[],small=tracked.length<=limits.list;
  // 3. files that mention a changed name, searched only in files of the changed code's kinds (in this repository the
  // evidence and documents are most of the 110 MB: all files took 3.8 s for 30 names, the .mjs files 0.8 s).
  const names=complete?changedNames(diff.text).filter(n=>small||specificName(n)).slice(0,limits.names):[];
  const kinds=[...new Set(diff.record.coveredPathList.map(rel=>/(?<=[^/.])\.([A-Za-z0-9]+)$/.exec(rel)?.[1]).filter(ext=>ext&&!DOCUMENT.test(ext)))];
  if(names.length&&kinds.length&&used<limits.max){
   // -o prints each match as path:line:name, so a name's files are counted without matching again.
   const args=['-c','core.quotePath=false','grep','-n','-o','-w','-F','-I','--full-name'];for(const n of names)args.push('-e',n);
   const hits=[],filesOf=new Map();
   for(const line of git(top,[...args,'--',...kinds.map(ext=>`*.${ext}`)],[0,1]).split('\n')){
    const m=/^(.+):(\d+):([^:]*)$/.exec(line);if(!m||INSTALL.test(m[1]))continue;
    hits.push({file:m[1],line:Number(m[2]),name:m[3]});(filesOf.get(m[3])??filesOf.set(m[3],new Set()).get(m[3])).add(m[1]);
   }
   left();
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
  // 4. the tracked file list of a small repository
  if(complete&&small)add(`#### Tracked files (${tracked.length}; the ASC install under .agent-skill-chain/, .claude/, .agents/, .codex/ is not listed)\n${tracked.map(shown).join('\n')}\n`,'(tracked file list)','list');
  left();
  if(!given.some(item=>item.kind==='rule'||item.kind.startsWith('changed')))return none('nothing short enough');
  // Only the files the Reviewer reads on every path are named as left out; a file that mentions a name is not one, and
  // neither is one that resolves outside the repository (the record keeps it with its reason).
  const named=omitted.filter(item=>(item.kind==='rule'||item.kind.startsWith('changed'))&&item.reason!==OUTSIDE).map(item=>item.path);
  const head=`\n\n## ASC review context\nGenerated by ASC from the files in targetDirectory when it wrote this request (HEAD ${targetHead}, with the uncommitted changes the diff shows), with line numbers as Read shows them; paths are relative to targetDirectory. A file marked "whole" is given in full: treat it as read, do not read it again, and cite file:line from it. A file marked "only" shows only those lines: read the rest of it yourself if you need it. Read anything else yourself as before${named.length?', including the files named at the end':''}.\n`;
  const tail=named.length?`\nNot included (read them yourself if you need them): ${named.map(item=>JSON.stringify(item)).join(', ')}\n`:'';
  const text=head+parts.join('\n')+tail;
  return {text,record:{attached:true,chars:text.length,given,omitted,elapsedMs:now()-start}};
 }catch(error){return none(error instanceof OutOfTime?'time limit':'error');}
}

/** The rule files the instruction lists for these paths (projectContext references), relative to targetDirectory. */
export function contextRulePaths(targetDirectory,paths){
 try{return projectContext(targetDirectory,paths??[]).references.map(item=>item.path);}catch{return [];}
}
