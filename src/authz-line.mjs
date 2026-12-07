/** #2161: which changed lines name authorization, shared by risk-check (light path gate) and authz-guidance (the rules
 * sent with such a change). A module of its own, so neither imports the other in a cycle. */
export const DOCS=/\.(md|mdx|txt|rst|adoc)$/i;
// Authorization logic can live in any file (src/doc.mjs with canEdit): a changed line naming it makes the change normal
// (#2116 pilot: an authorization change in src/access.mjs passed the path list). Over-inclusive on purpose.
const AUTHZ_WORDS=new Set(['admin','admins','administrator','owner','owners','ownership','permission','permissions','perm','perms','role','roles','editor','editors','viewer','viewers','collaborator','collaborators','acl','acls','rbac','abac','authz','authorize','authorise','authorized','authorised','authorization','authorisation','privilege','privileges','access','policy','policies','grant','grants','granted','deny','denied','forbid','forbidden','allow','allowed','allowlist','tenant','tenants','staff','superuser','sudo','auth','principal','user','users','actor','account','permit','permits','permitted','privileged','accessible','accessed','administration','administrative','authorizer','authorizes','authorises','denies','denylist','blocklist','forbids','grantee','tenancy','superadmin','isadmin','userperms']);
// Each identifier is split at _ - and camelCase, so is_admin, userIsAdmin, hasPermission and editor_ids are seen; a compound
// starting with can (canEdit, can_delete) names a capability. Comment lines are not read.
const words=id=>id.replace(/([A-Z]+)([A-Z][a-z])/g,'$1_$2').replace(/([a-z])([A-Z0-9])/g,'$1_$2').replace(/([0-9])([A-Za-z])/g,'$1_$2').toLowerCase().split(/[_0-9]+/).filter(Boolean);
const authzLine=l=>{const code=l.replace(/\/\*.*?\*\//g,' ');if(/^\s*(?:\/\/|#(?:\s|$)|\*(?:\s|$)|\/\*)/.test(code))return false;
 return (code.match(/[A-Za-z][A-Za-z0-9_]*/g)??[]).some(id=>{const parts=words(id);return parts.some(w=>AUTHZ_WORDS.has(w))||parts.some((w,i)=>w==='can'&&i<parts.length-1);})||/\.can\s*\(/.test(code);};
/** Whether a changed file (not a document) has a changed line naming authorization (risk-check and authz-guidance). */
export const changesAuthorization=f=>!DOCS.test(f.path)&&[...(f.addedLines??[]),...(f.removedLines??[])].some(authzLine);
