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
// A comment between /* and */ on one line is taken out in one pass (CodeRabbit on #2323: the pattern /\/\*.*?\*\// looked
// for the end again from each /*, quadratic on a line of unclosed /*). A line that only ends a comment (`*/`) is one too.
export const withoutBlockComments=l=>{
 if(!l.includes('/*'))return l;
 let out='',i=0;
 for(;;){const a=l.indexOf('/*',i);if(a<0)break;const b=l.indexOf('*/',a+2);if(b<0)break;out+=`${l.slice(i,a)} `;i=b+2;}
 return out+l.slice(i);
};
// A line that only ends a comment (`*/`) is a comment line; code after the mark on its line is read (CodeRabbit on
// b4a3c6497: `*/ export function canEdit(user, doc) {`).
const codeOf=l=>{const code=withoutBlockComments(l);return /^\s*(?:\/\/|#(?:\s|$)|\*(?:\s|$|\/\s*$)|\/\*)/.test(code)?'':code;};
// CodeRabbit on #2323: the lines inside a comment that a line starting with /* opens and a later line closes (text at
// any indent, the closing mark alone at the start of a line) are comment lines: they enclose nothing and end no body.
// Only a /* at the start of a line opens one, so a '/*' in a string or a glob never hides code; nor does one inside a
// template literal over several lines (CodeRabbit on b4a3c6497): a backtick left open on a line, outside the strings
// closed on it and outside a comment (CodeRabbit on d82d0e5a3: `// Format is \`name`), starts one, and the next
// unescaped backtick ends it. A /* opens a comment only when a later line has the closing mark, so a '/*' that opens
// nothing (in a string the tracking missed) never hides the rest of the file. The closing line is a comment line only
// when nothing follows the mark on it.
const STRING_MARKS=/\\.|`/g;
function blockCommentLines(lines,strings=true){
 const inside=new Uint8Array(lines.length);let open=false,string=false,lastClose=-1;
 for(let i=lines.length-1;i>=0;i--)if(lines[i].includes('*/')){lastClose=i;break;}
 for(let i=0;i<lines.length;i++){
  const l=lines[i];
  if(open){const end=l.indexOf('*/');if(end<0){inside[i]=1;continue;}open=false;if(!l.slice(end+2).trim()){inside[i]=1;continue;}}
  else if(!string&&i<lastClose&&/^\s*\/\*/.test(l)&&withoutBlockComments(l).includes('/*')){inside[i]=1;open=true;continue;}
  // The template literals that open on this line and do not close on it (a line over AUTHZ_LINE_MAX is not followed).
  if(!strings||l.length>AUTHZ_LINE_MAX)continue;
  const text=string?l:codeOf(noStrings(l)).replace(/\/\/.*$/,'');
  for(const m of text.matchAll(STRING_MARKS))if(m[0]==='`')string=!string;
 }
 return inside;
}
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
// A line that continues the line before it at its indent: one that starts with a closing bracket, or an opening bracket alone.
const BRACKET_LINE=/^\s*(?:[)\]}]|[{([]\s*$)/;
/** The lines that enclose the given lines of a text, by indentation: each nearest line above with a smaller indent, up to
 * the top level (function canDelete(user, doc) {, class X, an if). A line that starts with a closing bracket (`) {`,
 * `} else {`) is followed up to the line that opened it, so a signature over several lines is found. Comment lines
 * and empty lines enclose nothing. Code without indentation (minified, one-line functions) gives nothing. */
export const enclosingLines=(text,lineNumbers)=>[...new Set(enclosingAt(text,lineNumbers).map(j=>j.line))];
/* CodeRabbit on #2323 found a new way to misread comments on each pass (a comment line at indent 0 closing canEdit, a
 * '/*' in a template literal, a backtick in a line comment). Which lines are comments is a guess, and a wrong guess must
 * never lose an enclosing line: the lines are read under three readings (no comment lines; block comments opened by a
 * '/*' at the start of a line; the same, not inside a template literal), and the enclosing lines of all of them are
 * taken. A reading that is the same as an earlier one is not read again. */
const MASK_KINDS=[null,false,true];
const sameMask=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
function commentReadings(lines){
 const masks=[];
 for(const kind of MASK_KINDS){const m=kind===null?new Uint8Array(lines.length):blockCommentLines(lines,kind);if(!masks.some(x=>sameMask(x,m)))masks.push(m);}
 return masks;
}
function enclosingAt(text,lineNumbers){
 const wanted=new Set(lineNumbers);if(!wanted.size)return [];
 const lines=String(text).split('\n'),out=[];
 // An entry keeps every reading that reached it, so its body and its call are read under each of them too.
 const byAt=new Map();
 for(const comment of commentReadings(lines))for(const j of enclosingPass(lines,comment,wanted,lineNumbers)){
  const had=byAt.get(j.at);if(had){had.comments.push(comment);continue;}
  const entry={line:j.line,at:j.at,lines,indent:j.indent,comments:[comment]};byAt.set(j.at,entry);out.push(entry);
 }
 return out;
}
function enclosingPass(lines,comment,wanted,lineNumbers){
 // One pass (review M6: a walk to the top per changed line was quadratic on a regenerated lockfile). `open` holds the
 // code lines that can still enclose a later line, with indents strictly rising: a line takes out the ones at its
 // indent or deeper. The line that encloses a line is the last of them with a smaller indent (found by bisection, so a
 // comment line, which encloses nothing, is looked up without changing `open`).
 const indent=[],above=[],first=new Map(),open=[];
 const last=limit=>{let lo=0,hi=open.length;while(lo<hi){const mid=(lo+hi)>>1;if(indent[open[mid]]<limit)lo=mid+1;else hi=mid;}return lo?open[lo-1]:-1;};
 for(let i=0;i<lines.length;i++){
  const l=lines[i];if(!l.trim())continue;
  const k=indent[i]=indentOf(l);
  if(wanted.has(i+1))first.set(i+1,last(k));
  if(comment[i]||!codeOf(l))continue;
  // A line that starts with a closing bracket (`) {`, `} else {`), and an opening bracket alone on its line (Allman,
  // PSR-12, C#: `public bool CanDelete(User u, Doc d)` then `{`; review M1), is followed up to the line before it at
  // its indent, the line that it continues.
  above[i]=last(BRACKET_LINE.test(l)?k+1:k);
  while(open.length&&indent[open.at(-1)]>=k)open.pop();
  open.push(i);
 }
 // In the order of the given line numbers, as before; a line reached once has its own enclosing lines in already.
 // One entry per line position (CodeRabbit on #2323: two calls that start with the same text have other arguments
 // below them); callers take out repeated texts where they give the lines.
 const out=[],seen=new Set();
 for(const no of lineNumbers)for(let j=first.get(no)??-1;j>=0&&!seen.has(j);j=above[j]){seen.add(j);out.push({line:lines[j],at:j,indent});}
 return out;
}
// Review recheck N2: the body of an enclosing line that names saving (the lines below it with a larger indent, and the
// closing brackets at its indent) is read for a write of data, so a change of a record inside writeState is seen when
// fs.writeFileSync(F, JSON.stringify(rec)) is a line beside it. Only for those lines, each body once.
const writesInBody=({at,lines,indent,comments})=>comments.some(comment=>writesInBodyUnder(at,lines,indent,comment));
function writesInBodyUnder(at,lines,indent,comment){
 for(let i=at+1;i<lines.length;i++){
  const l=lines[i];if(!l.trim()||comment[i])continue;
  const code=codeOf(l);
  if(indentOf(l)<=indent[at]){if(!code||BRACKET_LINE.test(l))continue;return false;}
  if(code&&writesData(code))return true;
 }
 return false;
}
/* #2323 consultation M2: a call whose arguments start on the next lines (`await prisma.post.create(` then `{data: {..}}`,
 * `redis.set(key,` then `JSON.stringify(v)`) is read as one line with them, so a changed field is linked to the save.
 * Joined: a line (an enclosing line, or a changed line) whose code ends with `(` or `,` inside an unclosed call, with the
 * code lines below it until the call closes. Not joined past a line that opens a body (`(req, res) => {`, function):
 * the code of a handler given as an argument is no argument of the save (that line is the last one joined, so `) {`
 * still tells a declaration). Strings are taken out and a comment at the end of a line (`create( // c`) is left out.
 * Bounded by MAX_CALL_LINES and AUTHZ_LINE_MAX. */
const MAX_CALL_LINES=200,TRAILING_COMMENT=/\s*(?:\/\/|\s#\s).*$/;
const parenDepth=s=>{let d=0;for(const c of s){if(c==='(')d++;else if(c===')')d--;}return d;};
function openCall(lines,at,comment){
 if(comment[at])return null;
 const first=codeOf(lines[at]??'');if(!first||first.length>AUTHZ_LINE_MAX)return null;
 const plain=noStrings(first).replace(TRAILING_COMMENT,'');
 if(!/[(,]\s*$/.test(plain)||OPENS_BODY.test(plain))return null;
 let depth=parenDepth(plain);if(depth<=0)return null;
 const parts=[plain.trim()];let size=first.length;
 for(let i=at+1;i<lines.length&&i<=at+MAX_CALL_LINES&&depth>0;i++){
  if(comment[i])continue;
  const code=codeOf(lines[i]);if(!code||!code.trim())continue;
  if(size+code.length>AUTHZ_LINE_MAX)break;
  const rest=noStrings(code).replace(TRAILING_COMMENT,'');
  parts.push(rest.trim());size+=code.length+1;depth+=parenDepth(rest);
  // The line that opens a body ends the join with it, so `) {` still tells a declaration (async save(\n {title},\n) {).
  if(OPENS_BODY.test(rest))break;
 }
 return parts.length>1?parts.join(' '):null;
}
/** The enclosing lines of a changed file: of its added lines in the new text and of its removed lines in the old text.
 * enclosingWrites: those of them that name saving and whose body writes data (a file, a serialization, a save call).
 * enclosingCalls: the calls over several lines that an enclosing line or a changed line opens, each as one line. */
export const enclosingOf=(f,oldText,newText)=>{
 const all=[...enclosingAt(newText,f.addedAt??[]),...enclosingAt(oldText,f.removedAt??[])];
 const writes=new Set(all.filter(j=>savingWordOf(j.line)&&writesInBody(j)).map(j=>j.line));
 // A call that a changed line opens is read under every comment reading (CodeRabbit on #2323: a block comment between
 // its arguments that holds `function x() {}` ended the join under the reading without comment lines); that reading
 // is one of them, so a changed line is still read as code.
 const sides=[[String(newText).split('\n'),f.addedAt??[]],[String(oldText).split('\n'),f.removedAt??[]]].filter(([,at])=>at.length).map(([lines,at])=>[lines,at,commentReadings(lines)]);
 const calls=[...all.flatMap(j=>j.comments.map(comment=>openCall(j.lines,j.at,comment))),...sides.flatMap(([lines,at,readings])=>readings.flatMap(comment=>at.map(no=>openCall(lines,no-1,comment))))].filter(Boolean);
 return {enclosingLines:[...new Set(all.map(j=>j.line))],enclosingWrites:[...writes],enclosingCalls:[...new Set(calls)]};
};
// A name that encloses a change: the words of a changed line, without the ones that name whom the code is about rather
// than a decision (function renderProfile(user), class AccountView, openEditor), and with visibility.
const NOT_A_DECISION=new Set(['user','users','account','actor','principal','editor','editors','viewer','viewers','collaborator','collaborators','staff']);
const INSIDE_WORDS=new Set([...[...AUTHZ_WORDS].filter(w=>!NOT_A_DECISION.has(w)),'visible','visibility']);
// Review M5: an enclosing line that opens an HTML or JSX element is read without what only describes the element, so a
// text changed inside <div role="alert"> or <a href="/privacy-policy"> stays light. Taken out, inside a tag only: the
// string value of an attribute that holds an address, a text or a style name (href, src, alt, title, class, className,
// id, placeholder, aria-*, data-*), and role="..." of an element whose name is in lower case (an HTML element; the
// ARIA role). Still read: a component's role (<Gate role="admin">), an expression ({!canEdit}), every other attribute.
// A tag is `<name` followed by a space, `/` or `>` (`return <div role="alert">`; not `i<n;`).
const TAG=/<[A-Za-z][\w.-]*(?=[\s/>])[^<>]*/g,DISPLAY_ATTRIBUTE=/(\s)(?:href|src|alt|title|class|className|id|placeholder|aria-[\w-]+|data-[\w-]+)\s*=\s*(?:"[^"\n]*"|'[^'\n]*')/g,HTML_ROLE=/(\s)role\s*=\s*(?:"[^"\n]*"|'[^'\n]*')/g;
const enclosingCode=l=>l.length>AUTHZ_LINE_MAX?l:l.replace(TAG,tag=>{const t=tag.replace(DISPLAY_ATTRIBUTE,'$1');return /^<[a-z]/.test(tag)?t.replace(HTML_ROLE,'$1'):t;});
/** Whether a changed line of the file (not a document) is inside a declaration or block naming authorization. */
export const insideAuthorization=f=>!DOCS.test(f.path)&&(f.enclosingLines??[]).some(l=>namesAuthz(enclosingCode(l),INSIDE_WORDS));
/* Review M2: a changed line that reads visibility (`return doc.visibility !== 'private'` -> `return true`, also in a
 * one-line function at the top level, which has no enclosing line). Read by the light path gate only (riskGate): not in
 * AUTHZ_WORDS, which also decides when the authorization rules are given. visible is not read (setVisible, isVisible
 * of the UI). Not read: style sheets, and the expressions of a display switch (DISPLAY_VISIBILITY). Only those
 * expressions are taken out of a line (#2323 consultation M1: taking out the whole line left
 * `if (d.visibility === 'private') { row.style.opacity = '0.5'; ... }` light), so what is left is read: doc.visibility
 * === 'hidden' compares the property of a record, and so does post.visibility = Visibility.PRIVATE.
 * A display switch: the CSS property (el.style.visibility, el.style['visibility']), a style written on the line
 * (row.style.opacity), the CSS value written in a JSX style or sx attribute (style={{visibility: 'hidden'}}),
 * Android (x.visibility = View.GONE, setVisibility(View.GONE)),
 * WPF (x.Visibility = Visibility.Collapsed; not Visibility.Hidden and Visibility.Visible, which a record's enum may
 * name: doc.Visibility == Visibility.Hidden is read), Flutter's Visibility(visible: ...) widget, and the Page Visibility
 * API (document.visibilityState).
 * Read (independent reviews on #2323, two counterexamples of a style word on the line): an object that holds visibility
 * anywhere else, as it may be a query or a type of records (Post.findAll({where: {visibility: 'visible'}}),
 * db.styles.find({visibility: 'hidden'})); a style object (const css = { visibility: 'hidden' }, StyleSheet.create)
 * is read too, and goes the normal way. */
const STYLE_SHEET=/\.(?:css|scss|sass|less|styl)$/i;
const DISPLAY_VISIBILITY=new RegExp([
 String.raw`\bstyle\s*(?:\?\.|\.)\s*[A-Za-z_$][\w$]*|\bstyle\s*\[\s*(?:'[^'\n]*'|"[^"\n]*")\s*\]`,
 String.raw`(?:[\w$]+\s*(?:\?\.|\.)\s*)*visibility\s*(?:[!=]==?|=)\s*View\s*\.\s*(?:GONE|VISIBLE|INVISIBLE)\b|\bsetVisibility\s*\(\s*View\s*\.\s*(?:GONE|VISIBLE|INVISIBLE)\b`,
 String.raw`(?:[\w$]+\s*(?:\?\.|\.)\s*)*Visibility\s*(?:[!=]==?|=)\s*Visibility\s*\.\s*Collapsed\b`,
 String.raw`(?<![\w$.])Visibility\s*\(\s*visible\s*:`,
 String.raw`\bdocument\s*(?:\?\.|\.)\s*visibilityState\b`,
].join('|'),'g');
const CSS_VALUE=/\bvisibility\s*:\s*['"](?:hidden|visible|collapse)['"]/g,STYLE_ATTRIBUTE=/\b(?:style|sx)\s*=\s*\{\{[^{}]*\}\}/g;
const displayFree=code=>code.replace(STYLE_ATTRIBUTE,a=>a.replace(CSS_VALUE,' ')).replace(DISPLAY_VISIBILITY,' ');
export const changesVisibility=f=>!DOCS.test(f.path)&&!STYLE_SHEET.test(f.path)&&[...(f.addedLines??[]),...(f.removedLines??[])].some(l=>{const code=codeOf(l);return Boolean(code)&&idWords(code.length>AUTHZ_LINE_MAX?code:displayFree(code)).includes('visibility');});

/** The words of a path: its segments split like identifiers (src/userApi.ts -> src user api ts). */
export const pathWords=p=>String(p).split(/[^A-Za-z0-9]+/).flatMap(words);
const idWords=l=>(l.match(/[A-Za-z][A-Za-z0-9_]*/g)??[]).flatMap(words);

/* Review M4: a sign-in, a session, a token and a refusal are read by the light path gate only (riskGate), on the changed
 * lines and the lines that enclose them. They are not in AUTHZ_WORDS: that set also decides when the authorization
 * rules are given (authz-guidance: the review request, the edit-context hook), and token and session are in much code
 * that decides no access (a lexer, a chat session). On the gate a word alone cannot tell, so the change is normal.
 * A word with un- is read as the word (Unauthorized, unauthenticated, unprivileged). A sign-in written as two words of
 * one identifier is read as a pair (signIn, sign_in, logIn, isLoggedIn, signedOut, signUp; not logInfo). 401 and 403
 * as numbers of their own (not 4030, 1.403, #403). */
const ACCESS_WORDS=new Set(['session','sessions','login','logins','logout','signin','signout','signup','token','tokens','authenticate','authenticated','authenticates','authentication','authn','jwt']);
const SIGN=new Set(['sign','signed','log','logged']),IN_OUT=new Set(['in','out','up']);
const REFUSAL_STATUS=/(?<![\w.#])(?:401|403)(?![\w.])/;
const accessWord=l=>{
 const code=codeOf(l);if(!code)return null;
 for(const id of code.match(/[A-Za-z][A-Za-z0-9_]*/g)??[]){
  const parts=words(id);
  const w=parts.find((w,i)=>ACCESS_WORDS.has(w)||w.startsWith('un')&&(ACCESS_WORDS.has(w.slice(2))||AUTHZ_WORDS.has(w.slice(2)))||SIGN.has(w)&&IN_OUT.has(parts[i+1]));
  if(w)return SIGN.has(w)?id:w;
 }
 return REFUSAL_STATUS.exec(code)?.[0]??null;
};
/** The reasons a changed file (not a document) needs the independent review for a sign-in, a session, a token or a
 * refusal, on its changed lines or the lines that enclose them. The caller leaves test files out. */
export function accessReasons(f){
 if(DOCS.test(f.path))return [];
 const find=lines=>{for(const l of lines){const w=accessWord(l);if(w)return w;}return null;};
 // The address or text of an HTML attribute names no check (<a href="/login">), on a changed line too.
 const on=find([...(f.addedLines??[]),...(f.removedLines??[])].map(enclosingCode)),inside=on?null:find((f.enclosingLines??[]).map(enclosingCode));
 return on?[`changes a line naming a sign-in, a session, a token or a refusal (${on})`]:inside?[`changes code inside a block naming a sign-in, a session, a token or a refusal (${inside})`]:[];
}
// Words that name an amount of money wherever they are, and words that do so only with a calculation (total, rate, cost
// and round are in most code: a total of files, a rate limit, a review round).
const MONEY_WORDS=new Set(['tax','taxes','taxed','taxable','vat','gst','price','prices','priced','pricing','discount','discounts','discounted','coupon','coupons','currency','currencies','money','monetary','fee','fees','invoice','invoices','invoiced','billing','billed','payment','payments','pay','paid','unpaid','payable','payout','payouts','refund','refunds','refunded','cents','subtotal','salary','salaries','payroll','wage','wages','ledger','revenue','surcharge','rebate','tariff','usd','jpy','eur','yen','dollar','dollars','purchase','purchases','royalty','deposit','withdraw','withdrawal','cash','cashback','profit','earnings']);
const AMOUNT_WORDS=new Set(['amount','amounts','total','totals','rate','rates','cost','costs','balance','balances','charge','charges','charged','credit','credits','debit','debits','budget','commission','interest','quote','quotes','cart','basket','order','orders','percent','percentage','pct','qty','quantity','sum','gross','shipping']);
const ROUNDING=/\bMath\.(?:round|floor|ceil|trunc)\b|\.toFixed\s*\(|\b(?:round|floor|ceil|trunc|truncate|number_format|setScale|quantize|intdiv)\s*\(|\bROUND_[A-Z_]+\b|\bRoundingMode\b|\b(?:Big)?Decimal\b/;
// A multiplication, division or remainder, or a decimal number, outside string literals ('src/a', "1.2").
// A line over AUTHZ_LINE_MAX keeps its strings (the pattern is quadratic on a long line of unclosed quotes): read as is.
// An escape and the other characters do not both take a backslash (review r4 M1: `"` and 60 backslashes with no closing
// quote backtracked exponentially).
const noStrings=l=>l.length>AUTHZ_LINE_MAX?l:l.replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g,'""');
const ARITHMETIC=/[\w)\]]\s*[*/%]\s*[\w(.]|\d\.\d/;
// Review M3: what else changes an amount, read by its form and not by more names: a sum or a difference (`a + b`,
// `x -= y`), a number, and a comparison (`amount > limit`), outside string literals. Not the unit step of a counter
// (`total += 1`, `total++`), and not the numbers 0 and 1. Read on a line that names an amount, and on every changed
// line when the path or an enclosing line names one (`return 500` inside shippingFor(cart)).
// Taken out first, with the strings, as no sum and no comparison: the unit step, a whole HTML or JSX tag (<p>, </p>,
// <i aria-label="x" />: only a name and attributes, so `i<n&&j>m` is kept), an attribute name with hyphens before `=`
// (aria-label=), and a keyword before a sign (`return -x`).
// A line over AUTHZ_LINE_MAX only loses the unit step (the other patterns are slow on a long line of a-a-a-).
const UNIT_STEP=/\+\+|--|[+-]=\s*1(?![\w.])/g,NO_SUM=new RegExp(`${UNIT_STEP.source}|<\\/?[A-Za-z][\\w.-]*(?:\\s+[\\w:-]+(?:=(?:""|\\{[^{}]*\\}))?)*\\s*\\/?>|\\b[a-z]+(?:-[a-z]+)+(?==)|\\b(?:return|case|yield|await|typeof|in|of)\\b`,'g');
const SUM_NUMBER_COMPARISON=/[\w)\]]\s*[+-]=?\s*[\w(.]|(?<![\w.])(?![01](?![\w.]))\d|[\w)\]]\s*[<>]=?\s*[\w(.-]/;
function moneyReason(path,changed,around){
 const outside=[...pathWords(path),...around.flatMap(idWords)],all=[...outside,...changed.flatMap(idWords)];
 const word=all.find(w=>MONEY_WORDS.has(w));
 if(word)return `changes code that names an amount of money (${word})`;
 const amount=all.find(w=>AMOUNT_WORDS.has(w));
 if(!amount)return null;
 if(changed.some(l=>ROUNDING.test(l)))return `changes a rounding in code that names an amount (${amount})`;
 // The word may be in the path or an enclosing line only (src/quote.mjs: `return net * 0.1` -> `return net * 0.08`).
 if(changed.some(l=>ARITHMETIC.test(noStrings(l))))return `changes a calculation of an amount (${amount})`;
 const everywhere=outside.find(w=>AMOUNT_WORDS.has(w));
 for(const l of changed){
  const named=everywhere??idWords(l).find(w=>AMOUNT_WORDS.has(w));
  if(named&&SUM_NUMBER_COMPARISON.test(noStrings(l).replace(l.length>AUTHZ_LINE_MAX?UNIT_STEP:NO_SUM,';')))return `changes a sum, a number or a comparison of an amount (${named})`;
 }
 return null;
}
// Stored data: words of a stored form and its conversion, storage APIs and SQL statements on a changed line, a file
// write together with a serialization among the changed lines, and a change inside a declaration that names saving.
const STORED_WORD=/^(?:schemas?|migrat\w*|persist\w*|(?:de)?seriali[sz]\w*)$/,SAVING_WORD=/^(?:sav(?:e|es|ed|ing)|writ(?:e|es|ing)|insert\w*|upsert\w*|persist\w*|(?:de)?seriali[sz]\w*|migrat\w*|stor(?:e|es|ed|ing|age)|schemas?)$/;
// Review M2: a call that saves, read by its form: the name has a word of saving (repo.save, prisma.user.update,
// insertOne, writeState, put) and its arguments hold an object or a list written out (`{`, or `[` at the start of an
// argument), or a serialization; a name with set counts only with a serialization (redis.set(k, JSON.stringify(v)),
// not setState({open}) or map.set(k, v)). A plain call (view.update(), fs.writeFileSync(out, text)) is not one, and
// the `{` of a function given as an argument (onUpdate(() => {, put('/x', function (req) {) is no object.
const SAVE_VERB=/^(?:sav(?:e|es|ed|ing)|insert\w*|upsert\w*|updat(?:e|es|ed|ing)|writ(?:e|es|ing)|persist\w*|put)$/;
// A declaration that gives the stored form by its name (toJSON, fromJSON, to_json, to_dict).
const FORM_NAME=/\b(?:to|from)_?(?:JSON|Json|json|dict)\b/;
// The arguments are the text up to the bracket that closes the call (to the end of the line when it is closed later):
// the `{` of a body is outside them (function updateTitle(el) {). A line over AUTHZ_LINE_MAX is read as one whole.
function argumentsOf(rest){
 let depth=1;
 for(let i=0;i<rest.length;i++){if(rest[i]==='(')depth++;else if(rest[i]===')'&&--depth===0)return rest.slice(0,i);}
 return rest;
}
/* Review recheck N1: the calls of an ORM or a document store that create or add a record, read by their form too.
 * - create, add, set and values as the whole name, after a receiver (. ?. :: ->), with an argument that starts with an
 *   object or a list, or a keyword argument: prisma.post.create({data}), Post.create!(title: t),
 *   Post.objects.create(title=t), docRef.set({title}), batch.set(ref, {title}), collection.add({title}),
 *   db.update(t).set({a}), db.insert(t).values({a}). Not: React.createElement, document.createElement, createTheme({}),
 *   setState({}) (not the whole name), map.set(k, v), set.add(x), classList.add('x') (no argument that starts with an
 *   object), Object.values(x ?? {}) (the object is not where an argument starts), and the receivers StyleSheet, axios,
 *   Object and Reflect (a style sheet, an HTTP client, a prototype). Accepted as normal (the same form as a record):
 *   map.set(k, {v}), cache.set(k, {v}), res.set({header}), moment().add({days}).
 * - Names of their own without a receiver: createMany, bulkCreate (bulk_create), findOrCreate, getOrCreate, setDoc,
 *   addDoc, replaceOne, replaceMany, findOneAndReplace, findByIdAndReplace. insertOne, insertMany, updateOne, updateDoc,
 *   bulkWrite and putItem are read by SAVE_VERB.
 * - A save called on a record built on the same line: new Post({title}).save(), Post.build({a}).save(),
 *   Post(title=t).save(), Post.new(title: t).save!, db.get('posts').push({id}).write().
 * Not read (decided): push (arr.push({id}), router.push({path}), errors.push({..}) are everywhere; Firebase's
 * ref.push({..}) is missed), a record built on one line and saved on another (const p = new Post({..}); then
 * await p.save();), and a save that is a call of another library's own name. */
const RECEIVER_SAVE=/^(?:create|add|set|values)$/,NAMED_SAVE=/^(?:createmany|bulkcreate|findorcreate|getorcreate|setdoc|adddoc|replaceone|replacemany|findoneandreplace|findbyidandreplace)$/;
const RECEIVER=/(?:\.|::|->)\s*$/,NOT_A_STORE=/\b(?:StyleSheet|axios|Object|Reflect)\s*(?:\?\.|\.)\s*$/;
// An argument that starts with an object or a list, or a keyword argument (title=t, title: t; not == or ::).
const ARGUMENT_LITERAL=/(?:^|,)\s*(?:[{[]|[A-Za-z_]\w*\s*(?:=(?![=>])|:(?!:)))/;
const WRITTEN=/(?<!(?:=>|\))\s*)\{|(?:^|,)\s*\[/;
function saveCall(line){
 const code=noStrings(line),long=line.length>AUTHZ_LINE_MAX;
 let whole=null;
 for(const m of code.matchAll(/([A-Za-z_$][\w$]*)[!?]?\s*\(/g)){
  const name=m[1],parts=words(name),saves=parts.some(w=>SAVE_VERB.test(w)),before=code.slice(Math.max(0,m.index-12),m.index);
  // Review r4 M2: a name of its own (bulkCreate, createMany) is read like a save verb, with an object anywhere in its
  // arguments (rows.map((r) => ({..}))); a receiver's create, add, set and values still need one where an argument starts.
  const received=RECEIVER.test(before),named=NAMED_SAVE.test(name.replace(/_/g,'').toLowerCase()),creates=received&&RECEIVER_SAVE.test(name)&&!NOT_A_STORE.test(before)||named;
  if(!saves&&!creates&&!parts.includes('set'))continue;
  const after=code.slice(m.index+m[0].length),args=long?code:argumentsOf(after);
  // A declaration is no call (function SaveButton({onSave}) {, save({id}) {, def save(self, rec={}):).
  if(!long&&(/\b(?:function\*?|def|fn|func)\s*$/.test(before)||!received&&/^\)\s*(?::[^;{}=()]*)?\{/.test(after.slice(args.length))))continue;
  const found=long?whole??={serialized:SERIALIZATION.test(code),written:/[{[]/.test(code)}:{serialized:SERIALIZATION.test(args),written:(saves||named)&&WRITTEN.test(args)||(creates||saves&&received)&&ARGUMENT_LITERAL.test(args)};
  if(found.serialized||(saves||creates)&&found.written)return name;
 }
 // A save called on what a call returns: the arguments of that call (back to its opening bracket).
 for(const m of code.matchAll(/\)\s*(?:\?\.|\.|::|->)\s*([A-Za-z_$][\w$]*)/g)){
  if(!words(m[1]).some(w=>SAVE_VERB.test(w)))continue;
  if(long)return /[{[]/.test(code)?m[1]:null;
  let depth=0,i=m.index;
  for(;i>=0;i--){if(code[i]===')')depth++;else if(code[i]==='('&&--depth===0)break;}
  const args=i<0?'':code.slice(i+1,m.index);
  if(WRITTEN.test(args)||ARGUMENT_LITERAL.test(args))return m[1];
 }
 return null;
}
const STORAGE_API=/\b(?:localStorage|sessionStorage|indexedDB|AsyncStorage)\b|\b(?:INSERT\s+INTO|DELETE\s+FROM|ALTER\s+TABLE|CREATE\s+(?:TABLE|INDEX|UNIQUE\s+INDEX)|DROP\s+(?:TABLE|COLUMN|INDEX))\b|\bUPDATE\s+\S+\s+SET\b/i;
// Second review M1: the file writes and serializations of .NET and Java too (File.WriteAllText, JsonSerializer.Serialize,
// JsonConvert.SerializeObject, Files.write, objectMapper.writeValue).
const FILE_WRITE=/\b(?:writeFile(?:Sync)?|appendFile(?:Sync)?|createWriteStream|writeSync|write_text|write_bytes|(?:Write|Append)All(?:Text|Bytes|Lines)(?:Async)?|Files\.(?:write|writeString|newBufferedWriter))\b|\b(?:json|pickle|yaml|toml)\.(?:safe_)?dump\b|\.to_(?:csv|json|parquet)\s*\(/;
const SERIALIZATION=/\bJSON\.(?:stringify|parse)\b|\bJsonSerializer\.(?:Serialize|Deserialize)\w*|\bJsonConvert\.(?:SerializeObject|DeserializeObject)\b|\.(?:writeValue(?:AsString|AsBytes)?|readValue)\s*\(|\b(?:json|pickle|yaml|toml|csv)\.(?:safe_)?(?:dumps?|loads?)\b/;
/** Whether a line of code writes data: a file write, a serialization, a storage call or SQL, or a call that saves. */
function writesData(code){return FILE_WRITE.test(code)||SERIALIZATION.test(code)||STORAGE_API.test(code)||Boolean(saveCall(code));}
/* Review recheck N2: a word of saving on an enclosing line is also a word of display and of the DOM (writeUsage(out)
 * with out.write('Usage: ...'), insertBanner(el), SaveButton, renderStoreHours, PersistentHeader, isSaving), so it counts
 * only with a sign of stored data in the same declaration: a changed or enclosing line that writes data (writesData) or
 * writes out an object or a list (`const rec = {`, `items: state.items,`, `[a, b]`), or a body that writes data
 * (enclosingWrites, from enclosingOf). Text, a tag and a condition changed inside it stay light. Without enclosingWrites
 * (an input that did not read the body) the word counts as before. Counted with no such sign, as they name the stored
 * form itself: schema, migrat*, (de)serializ* and toJSON/fromJSON/to_dict (FORM_NAME). */
const GATED_SAVING=/^(?:sav(?:e|es|ed|ing)|writ(?:e|es|ing)|insert\w*|upsert\w*|persist\w*|stor(?:e|es|ed|ing|age))$/;
function savingWordOf(line){
 const code=codeOf(enclosingCode(line));
 return code?idWords(code).find(w=>GATED_SAVING.test(w))??null:null;
}
// An object or a list written out: `{` or `[` after =, :, (, ',', [, ?, or return, or a line that is a field
// (`seen: state.seen,`, `"a": 1,`; not else:, default:). Strings, HTML/JSX tags (onClick={save}), => and the comparisons
// are taken out first: the body of `(x) => {`, `if (a) {` and `} else {` is no object.
const LITERAL=/(?:[=:(,[?]|\breturn)\s*[{[]|^\s*(?!(?:else|try|finally|default|case)\s*:)(?:""|[A-Za-z_$][\w$]*)\s*:(?!:)/;
const OPENS_BODY=/(?:\)|=>)\s*\{\s*$|\b(?:function|def|fn|func)\b/;
const writesOut=code=>LITERAL.test(noStrings(code.length>AUTHZ_LINE_MAX?code:code.replace(TAG,' ')).replace(/(?<![=!<>])=>|[=!<>]=+/g,' '));
function storedReason(changed,around,writes,calls=[]){
 const word=changed.flatMap(idWords).find(w=>STORED_WORD.test(w));
 if(word)return `changes code that names stored data or its form (${word})`;
 if(changed.some(l=>STORAGE_API.test(l)))return 'changes a storage call or an SQL statement';
 if(changed.some(l=>FILE_WRITE.test(l))&&changed.some(l=>SERIALIZATION.test(l)))return 'changes serialized data written to a file';
 for(const l of [...changed,...calls]){const call=saveCall(l);if(call)return `changes the arguments of a call that saves data (${call})`;}
 const form=around.flatMap(idWords).find(w=>SAVING_WORD.test(w)&&!GATED_SAVING.test(w))??around.map(l=>FORM_NAME.exec(l)?.[0]).find(Boolean);
 if(form)return `changes code inside a declaration naming stored data (${form})`;
 // A declaration or a block that encloses the change is read for a write of data, not for an object: its parameters
 // (function SaveButton({onSave}) {, items.map(({id}) => {) are no record.
 const sign=!writes||changed.some(l=>writesData(l)||writesOut(l))||around.some(l=>writesData(l)||!OPENS_BODY.test(l)&&writesOut(l));
 for(const l of around){
  const saving=idWords(l).find(w=>GATED_SAVING.test(w));
  if(saving&&(sign||writes.has(l)))return `changes code inside a declaration naming stored data (${saving})`;
 }
 for(const l of around){const call=saveCall(l);if(call)return `changes code inside a call that saves data (${call})`;}
 return null;
}
/** The reasons a changed file (not a document) needs the independent review for amounts of money or stored data, read
 * from its path, its changed lines and the lines that enclose them. The caller leaves test files out. */
export function requiredReviewReasons(f){
 if(DOCS.test(f.path))return [];
 const aroundOf=lines=>lines.map(l=>codeOf(enclosingCode(l))).filter(Boolean);
 const changed=[...(f.addedLines??[]),...(f.removedLines??[])].map(codeOf).filter(Boolean),around=aroundOf(f.enclosingLines??[]);
 const writes=f.enclosingWrites?new Set(aroundOf(f.enclosingWrites)):null;
 return [moneyReason(f.path,changed,around),storedReason(changed,around,writes,f.enclosingCalls??[])].filter(Boolean);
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
  const code=withoutBlockComments(line);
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
