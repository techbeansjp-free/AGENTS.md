/**
 * Whether a GitHub Actions workflow can run because a change is merged, read from the structure of its `on:` (events,
 * branch and path filters), and which workflows deploy or release on that merge. risk-check and merge-check --light
 * share this one judgement, so both decide the same change the same way.
 *
 * Fail closed throughout: an `on:` this small reader does not fully understand (anchors, tags, block scalars, multi-line
 * flow collections, a second document, tabs, unknown filter keys, glob characters beyond `*`, `**` and a leading `!`),
 * a filter whose result needs a fact that is missing (the merge target branch, the changed paths), and any event not
 * known to stay idle on a merge all count as "may run".
 */

export const DEPLOY=/\b(deploy\w*|release\w*|publish\w*|gh-pages|actions-gh-pages|pages-deploy|rsync|s3 sync|wrangler|vercel|netlify|flyctl|semantic-release|helm upgrade|kubectl apply|terraform apply|docker push|twine upload|cargo publish|gem push|npm publish|gh release)\b/i;

export const FAIL=Symbol('unreadable');
class Unreadable extends Error{}
const bail=()=>{throw new Unreadable();};

// A plain key of a block mapping (a quoted one is read by quotedScalar).
const PLAIN_KEY=/^([A-Za-z0-9_][\w./-]*)\s*:(?:\s+(.*))?$/;

/** The text of a line without its comment (a `#` at the start or after a space, outside quotes). */
function stripComment(line){
 let q=null;
 for(let i=0;i<line.length;i++){
  const c=line[i];
  if(q){if(c===q){if(q==="'"&&line[i+1]==="'"){i++;continue;}q=null;}else if(c==='\\'&&q==='"')bail();continue;}
  if((c==='"'||c==="'")&&(i===0||/[\s[{,:]/.test(line[i-1])))q=c;
  else if(c==='#'&&(i===0||/\s/.test(line[i-1])))return line.slice(0,i).trimEnd();
 }
 if(q)bail(); // a quoted scalar over more than one line
 return line.trimEnd();
}

/** A key at the start of `s` (plain, or quoted on one line): [key, rest after the colon] or null. */
function keyOf(s){
 const qm=/^(?:"([^"\\]*)"|'((?:[^']|'')*)')\s*:(?:\s+(.*))?$/.exec(s);
 if(qm)return [qm[1]??qm[2].replace(/''/g,"'"),qm[3]??''];
 const m=PLAIN_KEY.exec(s);
 return m?[m[1],m[2]??'']:null;
}

/** A scalar on one line: a string, or null for an empty value, `~` or `null`. */
function scalar(s){
 s=s.trim();
 if(s===''||s==='~'||/^(?:null|Null|NULL)$/.test(s))return null;
 if(s[0]==='"'){const m=/^"([^"\\]*)"$/.exec(s);if(!m)bail();return m[1];}
 if(s[0]==="'"){const m=/^'((?:[^']|'')*)'$/.exec(s);if(!m)bail();return m[1].replace(/''/g,"'");}
 // Indicators this reader does not take: anchors, aliases, tags, block scalars, directives, complex keys, a nested entry.
 if(/^[&*!|>%@`?]|^-(?:\s|$)/.test(s)||/:\s|:$/.test(s))bail();
 return s;
}

/** A flow collection (`[...]` or `{...}`) on one line, read whole. */
function flow(s){
 let i=0;
 const ws=()=>{while(s[i]===' ')i++;};
 const value=()=>{
  ws();
  if(s[i]==='['){
   i++;const out=[];ws();
   while(s[i]!==']'){out.push(value());ws();if(s[i]===',')i++;else if(s[i]!==']')bail();ws();}
   i++;return out;
  }
  if(s[i]==='{'){
   i++;const out=new Map();ws();
   while(s[i]!=='}'){
    const k=value();if(typeof k!=='string'||out.has(k))bail();ws();
    let v=null;if(s[i]===':'){i++;v=value();ws();}
    out.set(k,v);
    if(s[i]===',')i++;else if(s[i]!=='}')bail();ws();
   }
   i++;return out;
  }
  if(s[i]==='"'||s[i]==="'"){
   const q=s[i],start=i++;
   for(;;){if(i>=s.length)bail();if(s[i]===q){if(q==="'"&&s[i+1]==="'"){i+=2;continue;}break;}i++;}
   i++;return scalar(s.slice(start,i));
  }
  const start=i;
  while(i<s.length&&!/[,[\]{}]/.test(s[i])&&!(s[i]===':'&&(i+1>=s.length||/[\s,[\]{}]/.test(s[i+1]))))i++;
  if(i===start)bail(); // an empty entry or value (`[a,,b]`, `{push: }`)
  return scalar(s.slice(start,i));
 };
 const v=value();ws();
 if(i!==s.length)bail();
 return v;
}

const inline=s=>/^[[{]/.test(s.trim())?flow(s.trim()):scalar(s);

/** Lines of a block, each `- x` split into a `-` and `x` one column further in, so a sequence entry is a nested block. */
function blockItems(lines){
 const items=[];
 for(const raw of lines){
  if(/\t/.test(/^\s*/.exec(raw)[0]))bail();
  const text=stripComment(raw);
  if(!text.trim())continue;
  let indent=text.length-text.trimStart().length,rest=text.trimStart();
  for(let m;(m=/^-(\s+|$)/.exec(rest));){
   items.push({indent,text:'-'});
   indent+=1+m[1].length;rest=rest.slice(1+m[1].length); // `-` alone leaves nothing: the entry is the block below it
  }
  if(rest)items.push({indent,text:rest});
 }
 return items;
}

/** A block node starting at items[i] (its indent): [value, next index]. */
function block(items,i){
 const indent=items[i].indent;
 if(items[i].text==='-'){
  const out=[];
  while(i<items.length&&items[i].indent===indent&&items[i].text==='-'){
   i++;
   if(i<items.length&&items[i].indent>indent){const [v,n]=block(items,i);out.push(v);i=n;}else out.push(null);
  }
  if(i<items.length&&items[i].indent>indent)bail();
  return [out,i];
 }
 if(keyOf(items[i].text)){
  const out=new Map();
  while(i<items.length&&items[i].indent===indent){
   if(items[i].text==='-')break; // a sequence at the indent of its key, ended by the caller
   const kv=keyOf(items[i].text);if(!kv||out.has(kv[0]))bail();
   i++;
   let v;
   if(kv[1].trim()){v=inline(kv[1]);if(i<items.length&&items[i].indent>indent)bail();}
   else if(i<items.length&&(items[i].indent>indent||(items[i].indent===indent&&items[i].text==='-'))){[v,i]=block(items,i);}
   else v=null;
   out.set(kv[0],v);
  }
  if(i<items.length&&items[i].indent>indent)bail();
  return [out,i];
 }
 // A scalar or flow collection alone on its line (a sequence entry's value).
 const v=inline(items[i].text);i++;
 if(i<items.length&&items[i].indent>indent)bail();
 return [v,i];
}

/** The value of the top-level `on:` of a workflow's text, or FAIL when this reader cannot take it whole. */
export function workflowOn(text){
 try{
  if(typeof text!=='string')bail();
  const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/);
  let found=null,seen=false;
  for(let i=0;i<lines.length;i++){
   const line=lines[i];
   if(!line.trim()||/^\s*#/.test(line))continue;
   if(/^\s/.test(line))continue; // inside a top-level key's block (only `on:`'s block is read)
   if(/^---(?:\s|$)/.test(line)){if(seen)bail();seen=true;if(line.slice(3).trim()&&!/^\s+#/.test(line.slice(3)))bail();continue;}
   seen=true;
   if(/^-(?:\s|$)/.test(line))continue; // a sequence at column 0 under the key above it
   const kv=keyOf(stripComment(line));
   if(!kv)bail(); // a top-level line this reader does not take (a flow mapping, `...`, a directive, a complex key)
   if(kv[0]!=='on')continue;
   if(found)bail();
   const body=[];
   for(let j=i+1;j<lines.length;j++){
    const l=lines[j];
    if(l.trim()&&!/^\s/.test(l)&&!/^#/.test(l)&&!/^-(?:\s|$)/.test(l))break;
    body.push(l);
   }
   const items=blockItems(body);
   if(kv[1].trim()){if(items.length)bail();found={value:inline(kv[1])};}
   else if(!items.length)found={value:null};
   else{const [v,n]=block(items,0);if(n!==items.length)bail();found={value:v};}
  }
  if(!found)bail();
  return found.value;
 }catch(e){if(e instanceof Unreadable)return FAIL;throw e;}
}

/** The events of an `on:` value as a Map of event to its configuration, or FAIL. */
function events(on){
 if(on===FAIL||on===null)return FAIL;
 const isName=s=>typeof s==='string'&&/^[a-z_]+$/.test(s);
 if(typeof on==='string')return isName(on)?new Map([[on,null]]):FAIL;
 if(Array.isArray(on))return on.length&&on.every(isName)?new Map(on.map(e=>[e,null])):FAIL;
 if(on instanceof Map)return on.size&&[...on.keys()].every(isName)?on:FAIL;
 return FAIL;
}

/** A filter value as a list of non-empty strings, or FAIL. */
const list=v=>typeof v==='string'&&v?[v]:Array.isArray(v)&&v.length&&v.every(s=>typeof s==='string'&&s)?v:FAIL;

/**
 * A GitHub filter pattern as a matcher ({test(name)}), or FAIL for characters whose meaning this reader does not take.
 * `*` matches any characters but `/`, `**` any characters (a newline too), and `**`/ also no directory at all (`**`/a.md
 * matches a.md at the root). Matched by one pass over the name per pattern part (no backtracking): a pattern of many
 * `**` parts stays linear in the name for each part.
 */
export function globMatcher(pattern){
 if(typeof pattern!=='string'||!pattern||/[?+[\]\\{}!]/.test(pattern))return FAIL;
 const parts=[];
 for(let i=0;i<pattern.length;){
  if(pattern.startsWith('**/',i)){parts.push('**/');i+=3;}
  else if(pattern.startsWith('**',i)){parts.push('**');i+=2;}
  else if(pattern[i]==='*'){parts.push('*');i++;}
  else{parts.push({c:pattern[i]});i++;}
 }
 const test=name=>{
  const n=name.length;let dp=new Array(n+1).fill(false);dp[0]=true;
  for(const part of parts){
   const next=new Array(n+1).fill(false);
   if(typeof part==='object'){for(let k=0;k<n;k++)if(dp[k]&&name[k]===part.c)next[k+1]=true;}
   else if(part==='*'){for(let k=0;k<=n;k++)next[k]=dp[k]||(k>0&&next[k-1]&&name[k-1]!=='/');}
   else if(part==='**'){for(let k=0;k<=n;k++)next[k]=dp[k]||(k>0&&next[k-1]);}
   else{let seen=false;for(let k=0;k<=n;k++){next[k]=dp[k]||(seen&&name[k-1]==='/');seen=seen||dp[k];}}
   dp=next;
  }
  return dp[n];
 };
 return {test};
}

/**
 * Whether an include list (later `!` patterns exclude, later plain ones include again) takes `name`; FAIL for a pattern
 * it cannot read or a list of `!` patterns only.
 */
const trimSlashes=s=>{let e=s.length;while(e>0&&s[e-1]==='/')e--;return s.slice(0,e);};
function included(patterns,name){
 let hit=false,positive=false;
 for(const p of patterns){
  const neg=p.startsWith('!'),body=neg?p.slice(1):p,re=globMatcher(body);
  if(re===FAIL)return FAIL;
  if(!neg)positive=true;
  if(re.test(name))hit=!neg;
  // A plain pattern naming a directory of the path (`docs`, `docs/`): whether GitHub takes it as the whole directory is
  // not read here, and taking it as not matching would drop the workflow, so it is unreadable.
  else if(!neg&&name.startsWith(`${trimSlashes(body)}/`))return FAIL;
 }
 return positive?hit:FAIL;
}
/** Whether an ignore list matches `name`; FAIL for a pattern it cannot read (`!` included: its effect is not read here). */
function ignored(patterns,name){
 let hit=false;
 for(const p of patterns){const re=globMatcher(p);if(re===FAIL)return FAIL;if(re.test(name))hit=true;}
 return hit;
}

const PUSH_KEYS=new Set(['branches','branches-ignore','paths','paths-ignore','tags','tags-ignore']);
/** Whether a `push` with this configuration can run on a merge into one of `branches` that changes `paths`. */
function pushMayRun(cfg,{branches,paths}){
 if(cfg===null)return true;
 if(!(cfg instanceof Map)||![...cfg.keys()].every(k=>PUSH_KEYS.has(k)))return true;
 // A tag filter: the workflow can also run for tags a merge-triggered job pushes (with a token that triggers workflows).
 if(cfg.has('tags')||cfg.has('tags-ignore'))return true;
 // No branch filter: GitHub runs it for tag pushes as well, and does not apply path filters to them, so the same chain
 // (a tag a merge-triggered job pushes) can start it whatever paths the merge changes.
 if(!cfg.has('branches')&&!cfg.has('branches-ignore'))return true;
 if(cfg.has('branches')&&cfg.has('branches-ignore'))return true;
 if(cfg.has('paths')&&cfg.has('paths-ignore'))return true;
 const known=xs=>Array.isArray(xs)&&xs.length>0&&xs.every(x=>typeof x==='string'&&x);
 let branchRuns=true;
 for(const key of ['branches','branches-ignore']){
  if(!cfg.has(key))continue;
  const ps=list(cfg.get(key));
  if(ps===FAIL||!known(branches))return true;
  const each=branches.map(b=>key==='branches'?included(ps,b):ignored(ps,b));
  if(each.includes(FAIL))return true;
  branchRuns=key==='branches'?each.some(Boolean):each.some(x=>!x);
 }
 if(!branchRuns)return false;
 for(const key of ['paths','paths-ignore']){
  if(!cfg.has(key))continue;
  const ps=list(cfg.get(key));
  if(ps===FAIL||!known(paths))return true;
  const each=paths.map(p=>key==='paths'?included(ps,p):ignored(ps,p));
  if(each.includes(FAIL))return true;
  return key==='paths'?each.some(Boolean):each.some(x=>!x);
 }
 return true;
}

// Events that do not follow a merge into the branch: run by hand, on a clock, by another workflow's `uses:` (that caller
// is judged itself, and a callee it uses counts as its own text), by activity on Issues, comments and reviews, or by a
// merge queue's check of the change before it is merged (merge_group: the checks of the queue, as before this reader).
const IDLE_ON_MERGE=new Set(['merge_group','workflow_call','workflow_dispatch','schedule','issues','issue_comment','pull_request_review','pull_request_review_comment','discussion','discussion_comment','label','milestone','watch','fork','gollum']);
/** Whether a pull_request(_target) with this configuration reacts to `closed` (a merged PR is closed). */
function prMayRun(cfg){
 if(cfg===null)return false; // default types: opened, synchronize, reopened
 if(!(cfg instanceof Map))return true;
 if(!cfg.has('types'))return false;
 const ts=list(cfg.get('types'));
 return ts===FAIL||ts.includes('closed');
}

/**
 * Whether a workflow's text can run because of a merge into one of `branches` (the merge target's names; empty or
 * missing: unknown) that changes `paths` (both sides of a rename; empty or missing: unknown). True when unreadable.
 */
export function mayRunOnMerge(text,{branches,paths}={}){
 const evs=events(workflowOn(text));
 if(evs===FAIL)return true;
 for(const [event,cfg] of evs){
  if(IDLE_ON_MERGE.has(event))continue;
  if(event==='pull_request'||event==='pull_request_target'){if(prMayRun(cfg))return true;continue;}
  if(event==='push'){if(pushMayRun(cfg,{branches,paths}))return true;continue;}
  return true; // workflow_run, release, delete, status, and any other event: can follow the merge
 }
 return false;
}

// `uses:` in a block or a flow mapping, its key plain or quoted; the callee name ends at a space, a quote, `@`, `#`, or
// a flow indicator.
const UNRESOLVED_CALL=/["']?\buses["']?\s*:\s*(?:[>|*&!]|"[^"\n]*\\|'[^'\n]*'')/;
const LOCAL_CALL=/["']?\buses["']?\s*:\s*["']?\.\/(\.github\/workflows\/[^\s"'@#,}\]]+)/g;
/** #2882 (cause 4): the text without its comments: a whole `#` (YAML, shell) or `//` (a script's) comment line is
 * dropped, and a ` #` comment at its end outside quotes is cut. A quote left open at a line end stays open on the next
 * lines (`echo "Notes:` then `# heading" && npm publish` is one string, not a comment: CodeRabbit on PR #2884), so those
 * lines are kept whole up to its close (fail closed). A comment that names a release (`# scripts/release.mjs waits for
 * this run`) does not make a workflow deploy. A double quote, and a single quote opened at the start of a token (after a
 * line start, a space or one of `:=([{,$;|>&-`), stay open past their line (`git tag -m"Notes:` too: #2882 re-check 5
 * Q1): only the apostrophe inside a word (`name: Don't run on forks` in a plain YAML scalar) keeps just the rest of its
 * own line (as before), or every comment after it would be read (#2882 re-check 4 N4); a shell's `-m'Notes:` continued
 * to a `#` line is so missed, the accepted remainder. A `#` inside `${...}` is not a comment (CodeRabbit on PR #2884). */
const QUOTE_OPENS_AFTER=/[\s:=([{,$;|>&-]/;
function withoutComments(text){
 let q=null;
 return String(text).split(/\r?\n/).map(line=>{
  if(!q&&/^\s*(?:#|\/\/)/.test(line))return '';
  let carried=q!==null;
  for(let i=0;i<line.length;i++){
   const c=line[i];
   if(q){if(c==='\\'&&q==='"'){i++;continue;}if(c===q)q=null;continue;}
   if(c==='"'||c==="'"){q=c;carried=c==='"'||i===0||QUOTE_OPENS_AFTER.test(line[i-1]);}
   // A shell parameter expansion (`${NOTE:- # none}`) holds a `#` that is no comment; it ends on its line.
   else if(c==='$'&&line[i+1]==='{'){q='}';carried=false;i++;}
   else if(c==='#'&&i>0&&/\s/.test(line[i-1]))return line.slice(0,i);
  }
  if(!carried)q=null;
  return line;
 }).join('\n');
}
/** The text DEPLOY is read in: without comments, a method call `.release(` (os.release() of a probe) and an object key
 * right after `{` or `,` written without a space (`{arch:x,release:y}` of a `node -e`; a YAML key has a space or a line
 * end after its colon, so `release:` of a job or an event stays). `npm run deploy:prod` and `secrets.DEPLOY_HOOK` stay. */
export const deployText=text=>withoutComments(text).replace(/\.release\s*\(/gi,'(').replace(/([{,]\s*)release:(?=\S)/gi,'$1:');
/** Whether a workflow's text, or a local reusable workflow it calls (and so on), looks like deploy or release. */
function deploys(entry,byName,seen=new Set()){
 if(seen.has(entry.name))return false;
 seen.add(entry.name);
 if(DEPLOY.test(deployText(entry.text)))return true;
 // A `uses:` value this reader cannot take as a literal path names a callee it does not follow, so it may deploy: a
 // block scalar (`>`, `|`), an alias (`*`), an anchor (`&`), a tag (`!`), a double-quoted value with an escape, or a
 // single-quoted value with an escaped quote.
 if(UNRESOLVED_CALL.test(entry.text))return true;
 for(const m of entry.text.matchAll(LOCAL_CALL)){const callee=byName.get(m[1]);if(callee&&deploys(callee,byName,seen))return true;}
 return false;
}

/**
 * Names of the workflows (as {name,text}, name the repository path) that can run on this merge and deploy or release:
 * such a merge ships the change. `context` gives the merge target branch names and the changed paths; without them a
 * filter on them counts as matching.
 */
export function deployWorkflows(entries,context={}){
 const byName=new Map(entries.map(e=>[e.name,e]));
 return entries.filter(e=>mayRunOnMerge(e.text,context)&&deploys(e,byName)).map(e=>e.name);
}

/** The reasons risk-check and merge-check --light give for the workflows of deployWorkflows, one a workflow. */
export function deployReasons(entries,context={}){
 const into=Array.isArray(context.branches)&&context.branches.length?context.branches.join(' or '):'the base (no branch name: a branch filter counts as matching)';
 return deployWorkflows(entries,context).map(w=>`${w}: can run on a merge into ${into} (its events, branch and path filters) and deploys or releases (deploy on merge)`);
}
/** Whether a path of `.github/workflows` is a workflow GitHub runs: a .yml or .yaml file directly in that directory. */
export const isWorkflowFile=p=>/^\.github\/workflows\/[^/]+\.ya?ml$/.test(p);
