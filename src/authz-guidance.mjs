/** #2161: the authorization rules, given only to a change that touches authorization. A change whose changed lines name
 * authorization (authzLine in src/authz-line.mjs, outside documents) gets the review rules (skills/asc/references/review.md
 * 認可を変える差分) appended to the independent review request that host-session writes, and the implementation and
 * review rules in risk-check's output. Other changes get nothing (no text, no cost). The rule text is read from the
 * packaged references (one source); a missing reference or heading gives nothing for it. Detection is by words, so it
 * is over-inclusive on purpose and never decides that a change is safe. */
import fs from 'node:fs';
import path from 'node:path';
import {namesAuthorization,authorizationHits} from './authz-line.mjs';
import {guidanceOf,defaultPackageRoot,isAuthzPath,isTestPath} from './guidance-section.mjs';

export const AUTHZ_REVIEW_SECTION={heading:'認可を変える差分',file:'skills/asc/references/review.md'};
export const AUTHZ_IMPLEMENTATION_SECTION={heading:'認可を変えるとき',file:'skills/asc/references/implementation.md'};

/** Paths of the files whose changed lines name authorization (files as risk-check's localFiles or diffFiles give them),
 * or whose whole text names it (#2179: only localFiles and merge-check give the text; a diff text has none).
 * M3 of the #2323 consultation: a review of a diff text adds the paths risk-check found from the text of the same
 * committed change (host-session records them as authorizationPaths), so the request, risk-check's note and the
 * remediation rules share one detection. */
export const authorizationPaths=files=>files.filter(touchesAuthorization).map(f=>f.path);
/** #2661 (design point 6): a code file whose path names authorization (isAuthzPath: src/access.mjs, src/permissions.mjs,
 * app/policies/) is also given the rules, though neither a changed line nor its text names it (a condition without a
 * name changed in it). It only adds: a plain name never takes a file out. changesAuthorization and namesAuthorization
 * (the light path's gate) do not read it. */
export const touchesAuthorization=f=>namesAuthorization(f)||isAuthzPath(f.path);
/** The path of an `enclosed` entry: a path, or a hit of localAuthorizationHits ({path, by, word}). */
const enclosedPath=e=>typeof e==='string'?e:e.path;
/** The paths of a diff text that touch authorization, with the paths found from the files' text (`enclosed`). */
export const reviewAuthorizationPaths=(diffText,enclosed=[])=>[...new Set([...authorizationPaths(diffFiles(diffText)),...enclosed.map(enclosedPath)])];
/** #2661: how a file that touches authorization was found, for the location in the request: by its changed lines
 * (`by: 'line'`, the hits), by its whole text only (`'file'`, the word), or by its path's name only (`'path'`); null when
 * it does not touch authorization. */
export function authorizationFinding(f){
 const h=authorizationHits(f);
 if(h.lines.length)return {path:f.path,by:'line',word:h.lines[0].word,lines:h.lines};
 if(h.fileWord!==null)return {path:f.path,by:'file',word:h.fileWord};
 return isAuthzPath(f.path)?{path:f.path,by:'path'}:null;
}

// A path as git prints it in a diff header (core.quotePath): a name with a byte that needs it is in double quotes, with C
// escapes (\" \\ \t \n ...) and every other byte (non-ASCII UTF-8 included) as a 3-digit octal escape. The escapes are
// bytes, so they are collected and read as UTF-8 together; an unquoted path is returned as is.
const C_ESCAPES={a:7,b:8,t:9,n:10,v:11,f:12,r:13,'"':34,'\\':92};
function gitUnquote(p){
 const m=/^"((?:[^"\\]|\\.)*)"$/s.exec(p);if(!m)return p;
 const bytes=[];
 for(const part of m[1].match(/\\[0-7]{3}|\\.|[^\\]+/gs)??[]){
  if(part[0]!=='\\')bytes.push(...Buffer.from(part,'utf8'));
  else if(/^\\[0-7]{3}$/.test(part))bytes.push(parseInt(part.slice(1),8)&255);
  else bytes.push(C_ESCAPES[part[1]]??part.charCodeAt(1));
 }
 return Buffer.from(bytes).toString('utf8');
}
const QUOTED='"(?:[^"\\\\]|\\\\.)*"';
// The path from `diff --git a/P b/P`, used until a later header line names it. Without a rename both sides are the same,
// so P is the first half; a quoted pair ("a/x y" "b/x y") is read by its quotes. host-session's diffs keep git's rename
// detection, so a renamed file has unequal sides (a/old b/new): its path comes from `rename to` or `+++ b/` instead.
function gitPath(header){
 const s=header.slice('diff --git '.length);
 const q=new RegExp(`^${QUOTED} (${QUOTED})$`).exec(s);if(q)return gitUnquote(q[1]).replace(/^b\//,'');
 return s.length%2===1&&s.startsWith('a/')&&s.slice(2,(s.length-1)/2)===s.slice((s.length+5)/2)?s.slice(2,(s.length-1)/2):s.replace(/^a\//,'');
}
// The new side's name from `rename to P` or `+++ b/P` (a deleted file has no b/ side). git ends a `+++` name that has
// a space with a TAB (for GNU patch); the TAB separates, so it is left out while the spaces of the name are kept.
function namedPath(line){
 const r=/^rename to (.+)$/.exec(line);if(r)return gitUnquote(r[1]);
 const plus=/^\+\+\+ (.+?)\t?$/.exec(line);if(!plus)return null;
 const p=gitUnquote(plus[1]);return p.startsWith('b/')?p.slice(2):null;
}
/** The files of a unified git diff text (also several diffs one after another) with their added and removed lines. */
export const diffFiles=text=>numberedDiffFiles(text).map(({path,addedLines,removedLines})=>({path,addedLines,removedLines}));
/** #2661: diffFiles with each changed line's number (addedAt: the new side, removedAt: the old side, from the hunk
 * header) and change block (addedBlock, removedBlock: changed lines without a context line between them share one), so
 * a location can be named without copying the line. A hunk header that cannot be read leaves the numbers out. */
export function numberedDiffFiles(text){
 const files=[];let cur=null,inHunk=false,oldAt=NaN,newAt=NaN,block=-1,inBlock=false;
 const push=(lines,at,blocks,n,line)=>{lines.push(line);at.push(Number.isFinite(n)?n:undefined);if(!inBlock){block++;inBlock=true;}blocks.push(block);};
 for(const line of String(text).split(/\r?\n/)){
  if(line.startsWith('diff --git ')){cur={path:gitPath(line),addedLines:[],removedLines:[],addedAt:[],removedAt:[],addedBlock:[],removedBlock:[]};files.push(cur);inHunk=false;block=-1;inBlock=false;continue;}
  if(line.startsWith('@@')){inHunk=!!cur;inBlock=false;const m=/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);oldAt=m?Number(m[1]):NaN;newAt=m?Number(m[2]):NaN;continue;}
  if(!inHunk){
   // The new side's name (rename, or any file not deleted) is the path the Reviewer reads.
   const named=cur&&namedPath(line);
   if(named)cur.path=named;
   continue;
  }
  if(line.startsWith('+')){push(cur.addedLines,cur.addedAt,cur.addedBlock,newAt,line.slice(1));newAt++;}
  else if(line.startsWith('-')){push(cur.removedLines,cur.removedAt,cur.removedBlock,oldAt,line.slice(1));oldAt++;}
  // An empty line is a context line whose space was stripped (trimmed patch, CRLF conversion); it does not end the hunk,
  // so the changed lines after it are still read (closing here would miss authorization: fail-open).
  else if(line===''||line.startsWith(' ')){oldAt++;newAt++;inBlock=false;}
  else if(!line.startsWith('\\'))inHunk=false;
 }
 return files;
}

const given=(sections,packageRoot)=>sections.map(s=>guidanceOf(s,packageRoot)).filter(Boolean);

/** #2661: the most locations a review request names (the paths are all named above them, whatever their number). */
export const AUTHZ_LOCATION_MAX=20;
// (CodeRabbit on #2664) Each side's range of every change block in one pass, by a loop (no spread of the numbers: a
// block of 128,001 lines threw RangeError there and stopped the request).
function blockRanges(at,blocks){
 const out=new Map();
 (at??[]).forEach((n,i)=>{if(!Number.isFinite(n))return;const k=blocks?.[i],r=out.get(k);if(!r)out.set(k,{a:n,b:n});else{if(n<r.a)r.a=n;if(n>r.b)r.b=n;}});
 return out;
}
const rangeText=(sign,r)=>r?`${sign}${r.a===r.b?r.a:`${r.a}–${r.b}`}`:'';
const quoted=w=>`「${w}」`;
// (CodeRabbit on #2664) A path is the change's own data: one with a control character, a quote or a backslash (git
// decodes \n in a quoted name), or leading or trailing space, is written as JSON so it stays on its one line.
const shownPath=p=>/[\u0000-\u001f\u007f-\u009f\u2028\u2029"\\]|^\s|\s$/.test(p)?JSON.stringify(p):p;
/** The locations of the files that touch authorization, one line each: a change block of a file found by its changed
 * lines (`path −42 +42–44（語: owner）`, the old and the new side's lines; the lines are in the diff, not copied), a file
 * found by its text or its path only. Every file section of the diff counts (the same path twice, as a committed and an
 * uncommitted diff, gives the blocks of both). Files outside tests first, then tests, in the order of the diff. At most
 * `max` lines, then the number left out. */
export function authorizationLocations(diffText,enclosed=[],max=AUTHZ_LOCATION_MAX){
 const files=numberedDiffFiles(diffText),entries=[],named=new Set();
 const given=new Map(enclosed.map(e=>[enclosedPath(e),typeof e==='string'?{path:e,by:'file'}:e]));
 // In the diff's order; a file the diff text alone does not find (its text or its name did) takes the enclosed hit there.
 // A path whose changed lines name authorization in any section gets its blocks only (no second line for its name or text).
 const found=files.map(authorizationFinding),byLine=new Set(files.filter((f,i)=>found[i]?.by==='line').map(f=>f.path));
 files.forEach((f,i)=>{
  if(found[i]?.by==='line'){entries.push({found:found[i],file:f});named.add(f.path);}
  else if(!byLine.has(f.path)&&!named.has(f.path)&&(found[i]||given.has(f.path))){entries.push({found:given.get(f.path)??found[i],file:null});named.add(f.path);}
 });
 for(const p of byLine)named.add(p);
 for(const [p,found] of given)if(!named.has(p)){entries.push({found,file:null});named.add(p);}
 const order=entries.sort((a,b)=>Number(isTestPath(a.found.path))-Number(isTestPath(b.found.path)));
 const out=[];
 for(const {found,file} of order){
  const p=shownPath(found.path);
  if(found.by==='line'&&file){
   const blocks=new Map(),removed=blockRanges(file.removedAt,file.removedBlock),added=blockRanges(file.addedAt,file.addedBlock);
   for(const h of found.lines){const k=h.block??`${h.side}${h.at}`;if(!blocks.has(k))blocks.set(k,{block:h.block,words:new Set(),hits:[]});blocks.get(k).words.add(h.word);blocks.get(k).hits.push(h);}
   for(const b of blocks.values()){
    const where=b.block===undefined?b.hits.map(h=>Number.isFinite(h.at)?`${h.side==='-'?'−':'+'}${h.at}`:'').filter(Boolean).join(' '):[rangeText('−',removed.get(b.block)),rangeText('+',added.get(b.block))].filter(Boolean).join(' ');
    out.push(`- ${p}${where?` ${where}`:''}（語: ${[...b.words].slice(0,3).join('、')}）`);
   }
  }else if(found.by==='line')out.push(`- ${p}: 変えた行が${quoted(found.word)}を含む（行の位置は差分から読めない）`);
  else if(found.by==='file')out.push(`- ${p}: 変えた行には無く、fileの文字が${found.word?quoted(found.word):'認可の語'}を含む`);
  else out.push(`- ${p}: 変えた行・fileの文字には無く、pathの名前が認可を表す`);
 }
 return out.length>max?[...out.slice(0,max),`- ほか${out.length-max}か所を省いた（pathは上の一覧にすべてある）`]:out;
}

/** The block appended to a review request for a diff that touches authorization, or ''. #2661: with the locations
 * (authorizationLocations) between the paths and the rules. */
export function reviewAuthorizationSection(diffText,packageRoot=defaultPackageRoot(),enclosed=[]){
 const paths=reviewAuthorizationPaths(diffText,enclosed);
 if(!paths.length)return '';
 const g=given([AUTHZ_REVIEW_SECTION],packageRoot);
 if(!g.length)return '';
 const where=authorizationLocations(diffText,enclosed);
 return `\n\n## ASC authorization review\nThe diff changes lines that name authorization, or files whose text names it, in ${JSON.stringify(paths)}. Apply these rules (${g[0].source}) to every authorization function the diff changes, and report each path that returns allow with its verdict.\n\n該当した場所（−は変更前、+は変更後の行。行そのものは下の差分にある）:\n${where.join('\n')}\n\n${g[0].text}\n`;
}

/** risk-check's authorization field for files that touch authorization, or undefined. */
export function riskAuthorization(files,packageRoot=defaultPackageRoot()){
 const paths=authorizationPaths(files);
 if(!paths.length)return undefined;
 const g=given([AUTHZ_IMPLEMENTATION_SECTION,AUTHZ_REVIEW_SECTION],packageRoot);
 // The note and the rules come first, so an output cut after a few lines (grep -A, head) still shows them.
 return {note:'This change touches authorization: before the independent review, follow these rules (they are also sent to the Reviewer).',guidance:g.map(x=>`${x.source}\n${x.text}`),paths};
}

/* #2217: in the bench (main 124c65137, T4, 6 runs) the Reviewer reported the over-permissions but often as a Low "type
 * contract, record only", and the parent left each Low unfixed: it decides after the review is recorded, and the rule that
 * the label does not matter (review.md 重要度別の是正と再レビュー) never reached it (0 of 6 sessions). These blocks are
 * given at that moment: when an initial review of a diff that changes authorization is recorded. One source: the blocks of
 * review.md (guidanceOf leads); a missing block gives nothing. */
export const AUTHZ_REMEDIATION_SECTION={heading:'認可を変える差分',file:AUTHZ_REVIEW_SECTION.file,leads:[
 {heading:'重要度別の是正と再レビュー',lead:'認可の過剰な許可の指摘は'},
 {heading:'認可を変える差分',lead:'実装者は過剰な許可の指摘を'},
 {heading:'認可を変える差分',lead:'記録で残してよい型の契約は'}]};
/** The remediation rules as one text, or '' when the packaged reference lacks a block. */
export function authorizationRemediationText(packageRoot=defaultPackageRoot()){
 const g=guidanceOf(AUTHZ_REMEDIATION_SECTION,packageRoot);
 return g?`ASCの案内（認可を変える差分の独立レビューの記録に示す。${g.source}）\n${g.text}`:'';
}
/** Whether the diff a host-session output directory recorded (status.json's diff.file) changes authorization lines, or
 * the review recorded paths whose text names authorization (status.json's authorizationPaths). */
export function reviewChangesAuthorization(state){
 if(typeof state?.outputDir!=='string'||typeof state.diff?.file!=='string')return false;
 if(Array.isArray(state.authorizationPaths)&&state.authorizationPaths.length)return true;
 let text;try{text=fs.readFileSync(path.join(state.outputDir,path.basename(state.diff.file)),'utf8');}catch{return false;}
 return authorizationPaths(diffFiles(text)).length>0;
}
/** The rules for a completed initial review with findings (any severity) of a diff that changes authorization, else
 * undefined. A re-check is left out: its findings are fixed only when High or Medium (review.md), which the parent does. */
export function authorizationRemediation(state,packageRoot=defaultPackageRoot()){
 const v=state?.review?.verdict;
 if(state?.status!=='completed'||state.review?.kind!=='initial'||!v||v.high+v.medium+v.low===0)return undefined;
 return reviewChangesAuthorization(state)?authorizationRemediationText(packageRoot)||undefined:undefined;
}
