/** #2161: which changed lines name authorization, shared by risk-check (light path gate) and authz-guidance (the rules
 * sent with such a change). A module of its own, so neither imports the other in a cycle. */
export const DOCS=/\.(md|mdx|txt|rst|adoc)$/i;
// Authorization logic can live in any file (src/doc.mjs with canEdit): a changed line naming it makes the change normal
// (outside a test file since #2896: risk-check) (#2116 pilot: an authorization change in src/access.mjs passed the path
// list). Over-inclusive on purpose.
const AUTHZ_WORDS=new Set(['admin','admins','administrator','owner','owners','ownership','permission','permissions','perm','perms','role','roles','editor','editors','viewer','viewers','collaborator','collaborators','acl','acls','rbac','abac','authz','authorize','authorise','authorized','authorised','authorization','authorisation','privilege','privileges','access','policy','policies','grant','grants','granted','deny','denied','forbid','forbidden','allow','allowed','allowlist','tenant','tenants','staff','superuser','sudo','auth','principal','user','users','actor','account','permit','permits','permitted','privileged','accessible','accessed','administration','administrative','authorizer','authorizes','authorises','denies','denylist','blocklist','forbids','grantee','tenancy','superadmin','isadmin','userperms']);
// Each identifier is split at _ - and camelCase, so is_admin, userIsAdmin, hasPermission and editor_ids are seen; a compound
// starting with can (canEdit, can_delete) names a capability. Comment lines are not read.
const words=id=>id.replace(/([A-Z])(?=[A-Z][a-z])/g,'$1_').replace(/([a-z])([A-Z0-9])/g,'$1_$2').replace(/([0-9])([A-Za-z])/g,'$1_$2').toLowerCase().split(/[_0-9]+/).filter(Boolean);
/** The first identifier of a changed line (not a comment) that names authorization by the wide set, a can-compound, or
 * `.can(`; null when none does. changesAuthorization and the hits below are this one reading, so they never differ. */
const authzLineWord=l=>{const code=l.replace(/\/\*.*?\*\//g,' ');if(/^\s*(?:\/\/|#(?:\s|$)|\*(?:\s|$)|\/\*)/.test(code))return null;
 for(const id of code.match(/[A-Za-z][A-Za-z0-9_]*/g)??[]){const parts=words(id);if(parts.some(w=>AUTHZ_WORDS.has(w))||parts.some((w,i)=>w==='can'&&i<parts.length-1))return id;}
 return /\.can\s*\(/.test(code)?'.can(':null;};
/** #2661: where a changed file names authorization, for the location the Reviewer is given. `lines`: each changed line
 * that names it (side '-' or '+', its line number and change block when the file came from diffFiles, the word);
 * `fileWord`: when no changed line does, the identifier of the file's text before or after the change that names it by
 * the narrow set (authzEditWord), else null. A document has neither. changesAuthorization and namesAuthorization are
 * read from these hits, so the detection and the location cannot differ. */
export function authorizationHits(f){
 const lines=[];
 if(DOCS.test(f.path))return {path:f.path,lines,fileWord:null};
 const relisted=ONE_MODULE.test(f.path)?relistedImports(f.addedLines,f.removedLines):new Set();
 for(const [side,list,at,block] of [['+',f.addedLines,f.addedAt,f.addedBlock],['-',f.removedLines,f.removedAt,f.removedBlock]])
  (list??[]).forEach((l,i)=>{if(relisted.has(l))return;const word=authzLineWord(l);if(word!==null)lines.push({side,at:at?.[i],block:block?.[i],word});});
 let fileWord=null;
 if(!lines.length)for(const t of [f.oldText,f.newText])if(typeof t==='string'&&(fileWord=authzEditWord(t))!==null)break;
 return {path:f.path,lines,fileWord};
}
/** #2882 (cause 3): the bindings of a one-line ES import or export-from, as `kind|type|imported|local|specifier`
 * strings, or null when the line is not one this reads (a multi-line import, a require, a Python import, a comment after
 * it: they count as every other changed line does). kind is import or export; type is type for a type-only binding
 * (`import type {a}`, `{type a}`), else value, so turning an export into an import or a type import into a value import
 * is a change. ES: import d, {a as b, type c} from 's'; import * as n from 's'; export {a as b} from 's'; export * from
 * 's'. A line with no binding (import 's') is null. Only an unindented ES import of a file that is one ES module
 * (ONE_MODULE) is read: there its bindings do not depend on the order or place of the statements. A Python import rebinds
 * a name from where it runs (review 007 N5, CodeRabbit on PR #2884), an HTML, Vue or Svelte file holds one module per
 * `<script>` and an indented import may be in one of them or in a TypeScript `declare module` (review 008 N6): those count
 * as every other changed line does. */
const ONE_MODULE=/\.(?:[cm]?js|jsx|[cm]?ts|tsx)$/i;
const BINDING=/^(type\s+)?([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/;
// The specifier at the line end; `(?<=\S)` starts a match only at the first space of a run, so a long run of spaces with
// no `from` after it is read in linear time (CodeRabbit on PR #2884).
const FROM_TAIL=/(?<=\S)\s+from\s+(['"])([^'"]+)\1\s*(?:;\s*)?$/;
function importBindings(line){
 const head=/^(import|export)\s+/.exec(line),tail=head&&FROM_TAIL.exec(line);
 if(!tail||tail.index<head[0].length)return null;
 const kind=head[1],spec=tail[2];let clause=line.slice(head[0].length,tail.index);
 const typed=/^type\s+/.exec(clause),all=typed?'type':null,parts=[];
 if(typed)clause=clause.slice(typed[0].length);
 clause=clause.trim();
 const named=/\{([^{}]*)\}/.exec(clause);
 if(named){for(const n of named[1].split(',').map(x=>x.trim()).filter(Boolean)){const a=BINDING.exec(n);if(!a)return null;parts.push([all??(a[1]?'type':'value'),a[2],a[3]??a[2]]);}clause=clause.replace(named[0],'');}
 for(const piece of clause.split(',').map(x=>x.trim()).filter(Boolean)){
  const ns=/^\*(?:\s+as\s+([A-Za-z_$][\w$]*))?$/.exec(piece);
  if(ns){parts.push([all??'value','*',ns[1]??'*']);continue;}
  if(!/^[A-Za-z_$][\w$]*$/.test(piece))return null;
  parts.push([all??'value','default',piece]);
 }
 return parts.length?parts.map(([t,i,l])=>`${kind}|${t}|${i}|${l}|${spec}`):null;
}
/** The changed ES import lines that only list again what the other side imports: each binding naming authorization (its
 * imported or local name, or its module specifier, names it by the wide set) is on the other side with the same
 * statement kind, type, imported name, local name and specifier (#2881 added riskCheck to a line importing
 * localAuthorizationHits). A newly imported name, a renamed binding (`{x as isAdmin}` -> `{isAdmin}`, a default -> a
 * named import) and a changed specifier (`isAdmin` from './strict' -> './lax') still count. */
function relistedImports(added,removed){
 const side=list=>(list??[]).map(l=>[l,importBindings(l)]),a=side(added),r=side(removed);
 const all=entries=>new Set(entries.flatMap(([,b])=>b??[]));
 const aAll=all(a),rAll=all(r),out=new Set();
 for(const [entries,other] of [[a,rAll],[r,aAll]])for(const [l,b] of entries){
  if(!b||authzLineWord(l)===null)continue;
  if(b.every(x=>x.split('|').every(part=>authzLineWord(part.replace(/[^A-Za-z0-9_]+/g,' '))===null)||other.has(x)))out.add(l);
 }
 return out;
}
/** Whether a changed file (not a document) has a changed line naming authorization (risk-check and authz-guidance). */
export const changesAuthorization=f=>authorizationHits(f).lines.length>0;
/** #2179 (design C): whether the Reviewer and the implementer get the authorization rules for a changed file: a changed
 * line names authorization (above), or the file's whole text before or after the change (oldText, newText: given by
 * risk-check's localFiles and merge-check, absent from a diff text) names it by the narrow set below. The narrow set,
 * not the light path's file-wide names: user, account and access are in most backend files, and the rules would come
 * with nearly every review. */
export function namesAuthorization(f){
 const h=authorizationHits(f);return h.lines.length>0||h.fileWord!==null;
}

/* #2179: a narrow set of words for the implementation rules (implementation.md 認可を変えるとき) given by the edit-context
 * hook while authorization is being written, and for paths that name it. Not authzLine's set: user, account, access,
 * allow and auth are in most backend code, and the rules (822 B) would come with nearly every session. Here: a compound
 * starting with can (canEdit, can_delete, userCanEdit), `.can(`, and the words below as parts of an identifier. Words
 * inside a longer word do not count (canvas, cancel, scan, oracle, miracle). Decided misses, pinned by tests: comment
 * lines (as authzLine), an HTML/JSX role attribute (role="button"), hyphenated HTTP header names (Content-Security-Policy,
 * Permissions-Policy) and policy after a word that names no authorization (retryPolicy, cachePolicy). */
const AUTHZ_EDIT_WORDS=new Set(['permission','permissions','role','roles','acl','acls','rbac','abac','authz','authorize','authorise','authorized','authorised','authorizes','authorises','authorization','authorisation','authorizer','policy','policies','privilege','privileges','privileged']);
const NOT_AUTHZ_POLICY=new Set(['retry','cache','caching','eviction','backoff','restart','referrer','security','password','retention','rotation','lifecycle','scaling','update','pull','rate','naming','merge','error']);
const authzEditPart=(parts,i)=>AUTHZ_EDIT_WORDS.has(parts[i])&&!(/^polic(?:y|ies)$/.test(parts[i])&&i>0&&NOT_AUTHZ_POLICY.has(parts[i-1]));
const COMMENT_LINE=/^\s*(?:\/\/|#(?:\s|$)|\*(?:\s|$)|\/\*|<!--)/;
// A header name is cut at its last word before -Policy (Content-Security-Policy leaves Content-, no authorization word).
// The role attribute only inside a tag (<div role="button">); an assignment (user.role = 'admin') is read (#2195 review).
const ROLE_ATTRIBUTE=/(<[A-Za-z][^<>]*?\s)role\s*=\s*(?:"[^"\n]*"|'[^'\n]*'|\{[^}\n]*\})/g,HEADER_NAME=/\b[A-Za-z]+-Policy\b/g;
// A line longer than this is not read (minified code, generated data): the patterns stay fast on any input (#2179 review
// L4: a 65,536-character line of a-a-a- took 28 s with the earlier header pattern).
export const AUTHZ_LINE_MAX=4000;
/** The first identifier (or `.can(`) of the text that names authorization by the narrow set, or null. Known extra hits,
 * accepted (one more guidance of about 0.8 KB in the session): can-compounds outside authorization (canUndo, can_retry)
 * and a chat message's role ({role: 'assistant'}). */
export function authzEditWord(text){
 for(const line of String(text).split('\n')){
  if(line.length>AUTHZ_LINE_MAX)continue;
  const code=line.replace(/\/\*.*?\*\//g,' ');
  if(COMMENT_LINE.test(code))continue;
  const rest=code.replace(ROLE_ATTRIBUTE,'$1 ').replace(HEADER_NAME,' ');
  if(/\.can\s*\(/.test(rest))return '.can(';
  for(const id of rest.match(/[A-Za-z][A-Za-z0-9_]*/g)??[]){
   const parts=words(id);
   if(parts.some((w,i)=>w==='can'&&i<parts.length-1||authzEditPart(parts,i)))return id;
  }
 }
 return null;
}
/** Whether a path names authorization by the same narrow set (src/permissions.mjs, app/policies/post_policy.rb,
 * src/auth/rbac.ts, UserPolicy.php), or is access.<ext>, an access/ directory or access-control (src/access.mjs of #2116;
 * not data-access/ or accessibility). The caller limits it to code. */
export function authzPathName(p){
 return String(p).split('/').some(segment=>{
  const stem=segment.replace(/\.[^.]*$/,''),parts=stem.split(/[-._ ]+/).flatMap(words);
  return /^access$/i.test(stem)||parts.some((w,i)=>w==='access'&&parts[i+1]==='control'||authzEditPart(parts,i));
 });
}
