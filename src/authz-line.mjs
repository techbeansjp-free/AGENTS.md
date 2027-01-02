/** #2161: which changed lines name authorization, shared by risk-check (light path gate) and authz-guidance (the rules
 * sent with such a change). A module of its own, so neither imports the other in a cycle. */
export const DOCS=/\.(md|mdx|txt|rst|adoc)$/i;
// Authorization logic can live in any file (src/doc.mjs with canEdit): a changed line naming it makes the change normal
// (#2116 pilot: an authorization change in src/access.mjs passed the path list). Over-inclusive on purpose.
const AUTHZ_WORDS=new Set(['admin','admins','administrator','owner','owners','ownership','permission','permissions','perm','perms','role','roles','editor','editors','viewer','viewers','collaborator','collaborators','acl','acls','rbac','abac','authz','authorize','authorise','authorized','authorised','authorization','authorisation','privilege','privileges','access','policy','policies','grant','grants','granted','deny','denied','forbid','forbidden','allow','allowed','allowlist','tenant','tenants','staff','superuser','sudo','auth','principal','user','users','actor','account','permit','permits','permitted','privileged','accessible','accessed','administration','administrative','authorizer','authorizes','authorises','denies','denylist','blocklist','forbids','grantee','tenancy','superadmin','isadmin','userperms',
 // #2882: authentication, once api, route, endpoint and model paths can be small-code (a login check removed from
 // routes/items.js must stay normal). Not token or session: usage tokens and host sessions are in most of ASC's own code.
 'authenticate','authenticated','authenticates','authentication','authenticator','unauthenticated','login','logins','logout','logged','signin','signout','jwt','bearer','password','passwords','passwd','credential','credentials','secret','secrets','oauth','csrf']);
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
 const relisted=relistedImports(f.addedLines,f.removedLines);
 for(const [side,list,at,block] of [['+',f.addedLines,f.addedAt,f.addedBlock],['-',f.removedLines,f.removedAt,f.removedBlock]])
  (list??[]).forEach((l,i)=>{if(relisted.has(l))return;const word=authzLineWord(l);if(word!==null)lines.push({side,at:at?.[i],block:block?.[i],word});});
 let fileWord=null;
 if(!lines.length)for(const t of [f.oldText,f.newText])if(typeof t==='string'&&(fileWord=authzEditWord(t))!==null)break;
 return {path:f.path,lines,fileWord};
}
/** #2882 (cause 3): the bindings of a one-line import or export-from, as `kind|type|imported|local|specifier` strings, or
 * null when the line is not one this reads (a multi-line import, a require, a comment after it: they are read as every
 * other line is). kind is import, export or from (Python); type is type for a type-only binding (`import type {a}`,
 * `{type a}`), else value, so turning an export into an import or a type import into a value import is a change.
 * ES: import d, {a as b, type c} from 's'; import * as n from 's'; export {a as b} from 's'; export * from 's'.
 * Python: from s import a, b as c. A line with no binding (import 's') is null. */
const BINDING=/^(type\s+)?([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/;
function importBindings(line){
 let m=/^\s*(import|export)\s+(type\s+)?(.+?)\s+from\s+(['"])([^'"]+)\4\s*;?\s*$/.exec(line),kind,spec,parts=[];
 if(m){
  kind=m[1];spec=m[5];const all=m[2]?'type':null;let clause=m[3].trim();
  const named=/\{([^{}]*)\}/.exec(clause);
  if(named){for(const n of named[1].split(',').map(x=>x.trim()).filter(Boolean)){const a=BINDING.exec(n);if(!a)return null;parts.push([all??(a[1]?'type':'value'),a[2],a[3]??a[2]]);}clause=clause.replace(named[0],'');}
  for(const piece of clause.split(',').map(x=>x.trim()).filter(Boolean)){
   const ns=/^\*(?:\s+as\s+([A-Za-z_$][\w$]*))?$/.exec(piece);
   if(ns){parts.push([all??'value','*',ns[1]??'*']);continue;}
   if(!/^[A-Za-z_$][\w$]*$/.test(piece))return null;
   parts.push([all??'value','default',piece]);
  }
 }
 else if((m=/^\s*from\s+([\w.]+)\s+import\s+([\w\s,]+?)\s*$/.exec(line))){
  kind='from';spec=m[1];
  for(const n of m[2].split(',').map(x=>x.trim()).filter(Boolean)){const a=/^(\w+)(?:\s+as\s+(\w+))?$/.exec(n);if(!a)return null;parts.push(['value',a[1],a[2]??a[1]]);}
 }
 else return null;
 return parts.length?parts.map(([t,i,l])=>`${kind}|${t}|${i}|${l}|${spec}`):null;
}
/** The changed import lines that only list again what the other side imports: each binding naming authorization (its
 * imported or local name, or its module specifier, names it by the wide set) is on the other side with the same imported
 * statement kind, type, imported name, local name and specifier (#2881 added riskCheck to a line importing localAuthorizationHits). A newly imported
 * name, a renamed binding (`{x as isAdmin}` -> `{isAdmin}`, a default -> a named import) and a changed specifier
 * (`isAdmin` from './strict' -> './lax') still count. */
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
/** #2882 (review H1): whether a changed line of an API, route, endpoint or model file may attach or check authentication,
 * read wider than the authorization words (the path no longer keeps such a file normal, so the line has to): a session,
 * a token, a cookie, a guard, a protect or a middleware (`if(!session)`, verifyToken, requireSession, protect), a 401 or
 * 403, a decorator line (@login_required, @UseGuards, @PreAuthorize), and a line that registers a route or a middleware
 * (router.get('/',anyName,list), app.use(x)), where a check of any name is attached. Comment lines are not read. */
const AUTHN_WORDS=new Set(['session','sessions','token','tokens','cookie','cookies','jwt','bearer','passport','auth','authn','login','logged','protect','protected','guard','guards','middleware','middlewares','unauthorized','unauthenticated','forbidden','apikey','signed','verify','verified']);
const ROUTE_REGISTRATION=/\b(?:app|router|route|routes|server|api|fastify|hono|r)\s*\.\s*(?:use|all|get|post|put|patch|delete|del|options|head|route|register|group|middleware)\s*\(/i;
export function authenticationLine(l){
 const code=String(l).replace(/\/\*.*?\*\//g,' ');
 if(/^\s*(?:\/\/|#(?:\s|$)|\*(?:\s|$)|\/\*)/.test(code)||!code.trim())return false;
 if(/^\s*@[A-Za-z]/.test(code)||/\b40[13]\b/.test(code)||ROUTE_REGISTRATION.test(code))return true;
 return (code.match(/[A-Za-z][A-Za-z0-9_]*/g)??[]).some(id=>words(id).some(w=>AUTHN_WORDS.has(w)));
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
