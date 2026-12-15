/** #2161: the authorization rules, given only to a change that touches authorization. A change whose changed lines name
 * authorization (authzLine in src/authz-line.mjs, outside documents) gets the review rules (skills/asc/references/review.md
 * 認可を変える差分) appended to the independent review request that host-session writes, and the implementation and
 * review rules in risk-check's output. Other changes get nothing (no text, no cost). The rule text is read from the
 * packaged references (one source); a missing reference or heading gives nothing for it. Detection is by words, so it
 * is over-inclusive on purpose and never decides that a change is safe. */
import fs from 'node:fs';
import path from 'node:path';
import {changesAuthorization,insideAuthorization} from './authz-line.mjs';
import {guidanceOf,defaultPackageRoot} from './guidance-section.mjs';

export const AUTHZ_REVIEW_SECTION={heading:'認可を変える差分',file:'skills/asc/references/review.md'};
export const AUTHZ_IMPLEMENTATION_SECTION={heading:'認可を変えるとき',file:'skills/asc/references/implementation.md'};

/** Paths of the files whose changed lines name authorization (files as risk-check's localFiles or diffFiles give them),
 * or are inside a declaration that names it (#2179: only localFiles gives the enclosing lines; a diff text has none).
 * #2323 consultation M3: a review of a diff text adds the paths risk-check found from the enclosing lines of the same
 * committed change (host-session records them as authorizationPaths), so the request, risk-check's note and the
 * remediation rules share one detection. */
export const authorizationPaths=files=>files.filter(f=>changesAuthorization(f)||insideAuthorization(f)).map(f=>f.path);
/** The paths of a diff text that touch authorization, with the paths found from enclosing lines (`enclosed`). */
export const reviewAuthorizationPaths=(diffText,enclosed=[])=>[...new Set([...authorizationPaths(diffFiles(diffText)),...enclosed])];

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
export function diffFiles(text){
 const files=[];let cur=null,inHunk=false;
 for(const line of String(text).split(/\r?\n/)){
  if(line.startsWith('diff --git ')){cur={path:gitPath(line),addedLines:[],removedLines:[]};files.push(cur);inHunk=false;continue;}
  if(line.startsWith('@@')){inHunk=!!cur;continue;}
  if(!inHunk){
   // The new side's name (rename, or any file not deleted) is the path the Reviewer reads.
   const named=cur&&namedPath(line);
   if(named)cur.path=named;
   continue;
  }
  if(line.startsWith('+'))cur.addedLines.push(line.slice(1));
  else if(line.startsWith('-'))cur.removedLines.push(line.slice(1));
  // An empty line is a context line whose space was stripped (trimmed patch, CRLF conversion); it does not end the hunk,
  // so the changed lines after it are still read (closing here would miss authorization: fail-open).
  else if(line!==''&&!line.startsWith(' ')&&!line.startsWith('\\'))inHunk=false;
 }
 return files;
}

const given=(sections,packageRoot)=>sections.map(s=>guidanceOf(s,packageRoot)).filter(Boolean);

/** The block appended to a review request for a diff that touches authorization, or ''. */
export function reviewAuthorizationSection(diffText,packageRoot=defaultPackageRoot(),enclosed=[]){
 const paths=reviewAuthorizationPaths(diffText,enclosed);
 if(!paths.length)return '';
 const g=given([AUTHZ_REVIEW_SECTION],packageRoot);
 if(!g.length)return '';
 return `\n\n## ASC authorization review\nThe diff changes lines that name authorization, or lines inside a declaration that names it, in ${JSON.stringify(paths)}. Apply these rules (${g[0].source}) to every authorization function the diff changes, and report each path that returns allow with its verdict.\n\n${g[0].text}\n`;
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
 * the review recorded paths found inside a declaration naming authorization (status.json's authorizationPaths). */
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
