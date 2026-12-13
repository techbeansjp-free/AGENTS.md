/** #2161: which changed lines name authorization, shared by risk-check (light path gate) and authz-guidance (the rules
 * sent with such a change). A module of its own, so neither imports the other in a cycle. */
export const DOCS=/\.(md|mdx|txt|rst|adoc)$/i;
// Authorization logic can live in any file (src/doc.mjs with canEdit): a changed line naming it makes the change normal
// (#2116 pilot: an authorization change in src/access.mjs passed the path list). Over-inclusive on purpose.
const AUTHZ_WORDS=new Set(['admin','admins','administrator','owner','owners','ownership','permission','permissions','perm','perms','role','roles','editor','editors','viewer','viewers','collaborator','collaborators','acl','acls','rbac','abac','authz','authorize','authorise','authorized','authorised','authorization','authorisation','privilege','privileges','access','policy','policies','grant','grants','granted','deny','denied','forbid','forbidden','allow','allowed','allowlist','tenant','tenants','staff','superuser','sudo','auth','principal','user','users','actor','account','permit','permits','permitted','privileged','accessible','accessed','administration','administrative','authorizer','authorizes','authorises','denies','denylist','blocklist','forbids','grantee','tenancy','superadmin','isadmin','userperms']);
// Each identifier is split at _ - and camelCase, so is_admin, userIsAdmin, hasPermission and editor_ids are seen; a compound
// starting with can (canEdit, can_delete) names a capability. Comment lines are not read.
export const words=id=>id.replace(/([A-Z]+)([A-Z][a-z])/g,'$1_$2').replace(/([a-z])([A-Z0-9])/g,'$1_$2').replace(/([0-9])([A-Za-z])/g,'$1_$2').toLowerCase().split(/[_0-9]+/).filter(Boolean);
// The code of a line ('' for a comment line), and whether it names authorization by the given set of words.
const codeOf=l=>{const code=l.replace(/\/\*.*?\*\//g,' ');return /^\s*(?:\/\/|#(?:\s|$)|\*(?:\s|$)|\/\*)/.test(code)?'':code;};
const namesAuthz=(l,set)=>{const code=codeOf(l);if(!code)return false;
 return (code.match(/[A-Za-z][A-Za-z0-9_]*/g)??[]).some(id=>{const parts=words(id);return parts.some(w=>set.has(w))||parts.some((w,i)=>w==='can'&&i<parts.length-1);})||/\.can\s*\(/.test(code);};
const authzLine=l=>namesAuthz(l,AUTHZ_WORDS);
/** Whether a changed file (not a document) has a changed line naming authorization (risk-check and authz-guidance). */
export const changesAuthorization=f=>!DOCS.test(f.path)&&[...(f.addedLines??[]),...(f.removedLines??[])].some(authzLine);

/* #2179: changes that need the independent review (authorization, amounts, stored data) and were light because the
 * changed lines and the path did not name them: `return doc.visibility !== 'private'` -> `return true` inside canDelete,
 * a rounding changed in src/quote.mjs, a record's fields changed inside save(). The lines that enclose a changed line
 * (the declarations and blocks it is nested in) are read as well. Detection is by words, over-inclusive, and never
 * decides that a change is safe. Not read: comment lines, and identifiers that are not ASCII (a Japanese name). */
/** The 1-based line numbers a unified diff changes (any context size): added lines on the new side, removed on the old. */
export function changedLineNumbers(patchLines){
 const addedAt=[],removedAt=[];let o=0,n=0,inHunk=false;
 for(const l of patchLines){
  const m=/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(l);
  if(m){o=Number(m[1]);n=Number(m[2]);inHunk=true;continue;}
  if(!inHunk||l.startsWith('\\'))continue;
  if(l.startsWith('+'))addedAt.push(n++);else if(l.startsWith('-'))removedAt.push(o++);else{o++;n++;}
 }
 return {addedAt,removedAt};
}
const indentOf=l=>/^\s*/.exec(l)[0].length;
/** The lines that enclose the given lines of a text, by indentation: each nearest line above with a smaller indent, up to
 * the top level (function canDelete(user, doc) {, class X, an if). A line that starts with a closing bracket (`) {`,
 * `} else {`) is followed up to the line that opened it, so a signature over several lines is found. Comment lines
 * and empty lines enclose nothing. Code without indentation (minified, one-line functions) gives nothing. */
export function enclosingLines(text,lineNumbers){
 const lines=String(text).split('\n'),out=new Set();
 for(const no of lineNumbers){
  const at=lines[no-1];if(at===undefined||!at.trim())continue;
  let cur=indentOf(at);
  for(let j=no-2;j>=0&&cur>0;j--){
   const l=lines[j];if(!l.trim()||!codeOf(l))continue;
   const k=indentOf(l);if(k>=cur)continue;
   out.add(l);cur=/^\s*[)\]}]/.test(l)?k+1:k;
  }
 }
 return [...out];
}
/** The enclosing lines of a changed file: of its added lines in the new text and of its removed lines in the old text. */
export const enclosingOf=(f,oldText,newText)=>({enclosingLines:[...new Set([...enclosingLines(newText,f.addedAt??[]),...enclosingLines(oldText,f.removedAt??[])])]});
// A name that encloses a change: the words of a changed line, without the ones that name whom the code is about rather
// than a decision (function renderProfile(user), class AccountView, openEditor), and with visibility.
const NOT_A_DECISION=new Set(['user','users','account','actor','principal','editor','editors','viewer','viewers','collaborator','collaborators','staff']);
const INSIDE_WORDS=new Set([...[...AUTHZ_WORDS].filter(w=>!NOT_A_DECISION.has(w)),'visible','visibility']);
/** Whether a changed line of the file (not a document) is inside a declaration or block naming authorization. */
export const insideAuthorization=f=>!DOCS.test(f.path)&&(f.enclosingLines??[]).some(l=>namesAuthz(l,INSIDE_WORDS));

/** The words of a path: its segments split like identifiers (src/userApi.ts -> src user api ts). */
export const pathWords=p=>String(p).split(/[^A-Za-z0-9]+/).flatMap(words);
const idWords=l=>(l.match(/[A-Za-z][A-Za-z0-9_]*/g)??[]).flatMap(words);
// Words that name an amount of money wherever they are, and words that do so only with a calculation (total, rate, cost
// and round are in most code: a total of files, a rate limit, a review round).
const MONEY_WORDS=new Set(['tax','taxes','taxed','taxable','vat','gst','price','prices','priced','pricing','discount','discounts','discounted','coupon','coupons','currency','currencies','money','monetary','fee','fees','invoice','invoices','invoiced','billing','billed','payment','payments','pay','paid','unpaid','payable','payout','payouts','refund','refunds','refunded','cents','subtotal','salary','salaries','payroll','wage','wages','ledger','revenue','surcharge','rebate','tariff','usd','jpy','eur','yen','dollar','dollars','purchase','purchases','royalty','deposit','withdraw','withdrawal','cash','cashback','profit','earnings']);
const AMOUNT_WORDS=new Set(['amount','amounts','total','totals','rate','rates','cost','costs','balance','balances','charge','charges','charged','credit','credits','debit','debits','budget','commission','interest','quote','quotes','cart','basket','order','orders','percent','percentage','pct','qty','quantity','sum','gross']);
const ROUNDING=/\bMath\.(?:round|floor|ceil|trunc)\b|\.toFixed\s*\(|\b(?:round|floor|ceil|trunc|truncate|number_format|setScale|quantize|intdiv)\s*\(|\bROUND_[A-Z_]+\b|\bRoundingMode\b|\b(?:Big)?Decimal\b/;
// A multiplication, division or remainder, or a decimal number, outside string literals ('src/a', "1.2").
// A line over AUTHZ_LINE_MAX keeps its strings (the pattern is quadratic on a long line of unclosed quotes): read as is.
const noStrings=l=>l.length>AUTHZ_LINE_MAX?l:l.replace(/(['"`])(?:\\.|(?!\1).)*\1/g,'""');
const ARITHMETIC=/[\w)\]]\s*[*/%]\s*[\w(.]|\d\.\d/;
function moneyReason(path,changed,around){
 const all=[...pathWords(path),...changed.flatMap(idWords),...around.flatMap(idWords)];
 const word=all.find(w=>MONEY_WORDS.has(w));
 if(word)return `changes code that names an amount of money (${word})`;
 const amount=all.find(w=>AMOUNT_WORDS.has(w));
 if(!amount)return null;
 if(changed.some(l=>ROUNDING.test(l)))return `changes a rounding in code that names an amount (${amount})`;
 // The word may be in the path or an enclosing line only (src/quote.mjs: `return net * 0.1` -> `return net * 0.08`).
 return changed.some(l=>ARITHMETIC.test(noStrings(l)))?`changes a calculation of an amount (${amount})`:null;
}
// Stored data: words of a stored form and its conversion, storage APIs and SQL statements on a changed line, a file
// write together with a serialization among the changed lines, and a change inside a declaration that names saving.
const STORED_WORD=/^(?:schemas?|migrat\w*|persist\w*|(?:de)?seriali[sz]\w*)$/,SAVING_WORD=/^(?:sav(?:e|es|ed|ing)|persist\w*|(?:de)?seriali[sz]\w*|migrat\w*|stor(?:e|es|ed|ing|age)|schemas?)$/;
const STORAGE_API=/\b(?:localStorage|sessionStorage|indexedDB|AsyncStorage)\b|\b(?:INSERT\s+INTO|DELETE\s+FROM|ALTER\s+TABLE|CREATE\s+(?:TABLE|INDEX|UNIQUE\s+INDEX)|DROP\s+(?:TABLE|COLUMN|INDEX))\b|\bUPDATE\s+\S+\s+SET\b/i;
const FILE_WRITE=/\b(?:writeFile(?:Sync)?|appendFile(?:Sync)?|createWriteStream|writeSync|write_text|write_bytes)\b|\b(?:json|pickle|yaml|toml)\.(?:safe_)?dump\b|\.to_(?:csv|json|parquet)\s*\(/;
const SERIALIZATION=/\bJSON\.(?:stringify|parse)\b|\b(?:json|pickle|yaml|toml|csv)\.(?:safe_)?(?:dumps?|loads?)\b/;
function storedReason(changed,around){
 const word=changed.flatMap(idWords).find(w=>STORED_WORD.test(w));
 if(word)return `changes code that names stored data or its form (${word})`;
 if(changed.some(l=>STORAGE_API.test(l)))return 'changes a storage call or an SQL statement';
 if(changed.some(l=>FILE_WRITE.test(l))&&changed.some(l=>SERIALIZATION.test(l)))return 'changes serialized data written to a file';
 const saving=around.flatMap(idWords).find(w=>SAVING_WORD.test(w));
 return saving?`changes code inside a declaration naming stored data (${saving})`:null;
}
/** The reasons a changed file (not a document) needs the independent review for amounts of money or stored data, read
 * from its path, its changed lines and the lines that enclose them. The caller leaves test files out. */
export function requiredReviewReasons(f){
 if(DOCS.test(f.path))return [];
 const changed=[...(f.addedLines??[]),...(f.removedLines??[])].map(codeOf).filter(Boolean),around=(f.enclosingLines??[]).map(codeOf).filter(Boolean);
 return [moneyReason(f.path,changed,around),storedReason(changed,around)].filter(Boolean);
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
