/** #2161: the authorization rules, given only to a change that touches authorization. A change whose changed lines name
 * authorization (risk-check's authzLine, outside documents) gets the review rules (skills/asc/references/review.md
 * 認可を変える差分) appended to the independent review request that host-session writes, and the implementation and
 * review rules in risk-check's output. Other changes get nothing (no text, no cost). The rule text is read from the
 * packaged references (one source); a missing reference or heading gives nothing for it. Detection is by words, so it
 * is over-inclusive on purpose and never decides that a change is safe. */
import {changesAuthorization} from './risk-check.mjs';
import {guidanceOf,defaultPackageRoot} from './guidance-section.mjs';

export const AUTHZ_REVIEW_SECTION={heading:'認可を変える差分',file:'skills/asc/references/review.md'};
export const AUTHZ_IMPLEMENTATION_SECTION={heading:'認可を変えるとき',file:'skills/asc/references/implementation.md'};

/** Paths of the files whose changed lines name authorization (files as risk-check's localFiles or diffFiles give them). */
export const authorizationPaths=files=>files.filter(changesAuthorization).map(f=>f.path);

// `diff --git a/P b/P`: without renames (host-session diffs with --no-renames, also for a new or deleted file) both
// sides name the same path, so P is the first half; a quoted pair ("a/x y" "b/x y") is read by its quotes.
function gitPath(header){
 const s=header.slice('diff --git '.length);
 const q=/^"a\/(.*)" "b\/(.*)"$/.exec(s);if(q)return q[2];
 return s.length%2===1&&s.startsWith('a/')?s.slice(2,(s.length-1)/2):s.replace(/^a\//,'');
}
/** The files of a unified git diff text (also several diffs one after another) with their added and removed lines. */
export function diffFiles(text){
 const files=[];let cur=null,inHunk=false;
 for(const line of String(text).split('\n')){
  if(line.startsWith('diff --git ')){cur={path:gitPath(line),addedLines:[],removedLines:[]};files.push(cur);inHunk=false;continue;}
  if(line.startsWith('@@')){inHunk=!!cur;continue;}
  if(!inHunk)continue;
  if(line.startsWith('+'))cur.addedLines.push(line.slice(1));
  else if(line.startsWith('-'))cur.removedLines.push(line.slice(1));
  else if(!line.startsWith(' ')&&!line.startsWith('\\'))inHunk=false;
 }
 return files;
}

const given=(sections,packageRoot)=>sections.map(s=>guidanceOf(s,packageRoot)).filter(Boolean);

/** The block appended to a review request for a diff that touches authorization, or ''. */
export function reviewAuthorizationSection(diffText,packageRoot=defaultPackageRoot()){
 const paths=authorizationPaths(diffFiles(diffText));
 if(!paths.length)return '';
 const g=given([AUTHZ_REVIEW_SECTION],packageRoot);
 if(!g.length)return '';
 return `\n\n## ASC authorization review\nThe diff changes lines that name authorization in ${JSON.stringify(paths)}. Apply these rules (${g[0].source}) to every authorization function the diff changes, and report each path that returns allow with its verdict.\n\n${g[0].text}\n`;
}

/** risk-check's authorization field for files that touch authorization, or undefined. */
export function riskAuthorization(files,packageRoot=defaultPackageRoot()){
 const paths=authorizationPaths(files);
 if(!paths.length)return undefined;
 const g=given([AUTHZ_IMPLEMENTATION_SECTION,AUTHZ_REVIEW_SECTION],packageRoot);
 // The note and the rules come first, so an output cut after a few lines (grep -A, head) still shows them.
 return {note:'This change touches authorization: before the independent review, follow these rules (they are also sent to the Reviewer).',guidance:g.map(x=>`${x.source}\n${x.text}`),paths};
}
