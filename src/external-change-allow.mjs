/**
 * The operations a project has judged safe to run without the external-change ask (src/external-change-guard.mjs), as
 * rules on given text and values: the shape of the project's file (.agent-skill-chain/external-change.json, read at the
 * merge target by src/external-change-allow-read.mjs) and the match of one Bash command against its entries. No file,
 * process, network or environment is touched here.
 *
 * The match is structural and exact, so a form that is not read to the end keeps the ask:
 * - the whole Bash command is one simple command of plain words (letters, digits, _ . / = -, separated by spaces or
 *   tabs): no quote, backslash, variable, substitution, glob, brace, redirection, separator, comment, line break or
 *   leading assignment, and its first word is the bare program name (gh or git, no path or wrapper);
 * - only the kinds below can be named; an entry naming another operation (terraform apply, aws …, gh repo delete,
 *   gh release delete, git push --delete, …) makes the file invalid, so production changes and other deletions stay
 *   asked whatever the file says;
 * - any word that the kind does not list (another repository, inputs, another place, a second force) is not matched.
 *
 * Kinds:
 * - gh workflow run: `gh workflow run <file> [--ref <ref> | --ref=<ref> | -r <ref>]`. <file> is the workflow file
 *   name, equal to the entry's workflow (not a workflow name, an ID or a path). Without ref in the entry no --ref is
 *   matched (GitHub then runs the file of the default branch, the one reviewed); ref "any" matches every ref, and a
 *   list matches only those refs (a ref of a branch in progress runs that branch's copy of the workflow file).
 * - git worktree remove --force: `git worktree remove (--force|-f) <path>` (either order), an irreversible delete
 *   of the worktree's uncommitted changes, so the entry must say irreversible: true, and the path must lie inside the
 *   directory `under` names (relative to the repository's main checkout; the reader checks the real path).
 */

export const ALLOW_FILE='.agent-skill-chain/external-change.json';
export const ALLOW_SCHEMA='agent-skill-chain/external-change/v1';
export const ALLOW_MAX_BYTES=64*1024;
export const ALLOW_MAX_ENTRIES=64;
export const KINDS=Object.freeze(['gh workflow run','git worktree remove --force']);

// the characters of a plain command (exemptShape trims it first, so it starts and ends with a word)
const PLAIN=/^[A-Za-z0-9_./= \t-]+$/;
const WORKFLOW_FILE=/^[A-Za-z0-9_][A-Za-z0-9_.-]*\.ya?ml$/;
const REF=/^[A-Za-z0-9_][A-Za-z0-9_./-]*$/;
const UNDER=/^[A-Za-z0-9_.][A-Za-z0-9_./-]*$/;
const ENTRY_KEYS={'gh workflow run':['operation','workflow','ref','reason'],'git worktree remove --force':['operation','under','irreversible','reason']};
const plainObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const shown=v=>{const s=JSON.stringify(v)??String(v);return s.length>60?`${s.slice(0,59)}…`:s;};

function entryProblem(e,i){
 const at=`allow[${i}]`;
 if(!plainObject(e))return `${at}がobjectでない`;
 if(typeof e.operation!=='string')return `${at}.operationが文字列でない`;
 if(!KINDS.includes(e.operation))return `${at}.operation ${shown(e.operation)}は確認から外せない操作（外せるのは${KINDS.join('・')}だけ。本番の変更と、ほかの取り消せない削除は外せない）`;
 const extra=Object.keys(e).filter(k=>!ENTRY_KEYS[e.operation].includes(k));
 if(extra.length)return `${at}に${e.operation}で使えない項目がある（${extra.join('、')}）`;
 if(typeof e.reason!=='string'||!e.reason.trim())return `${at}.reason（確認から外す理由）が無い`;
 if(e.operation==='gh workflow run'){
  if(typeof e.workflow!=='string'||!WORKFLOW_FILE.test(e.workflow))return `${at}.workflowがworkflowのfile名（例：check.yml）でない`;
  if(e.ref!==undefined&&e.ref!=='any'&&!(Array.isArray(e.ref)&&e.ref.length&&e.ref.every(r=>typeof r==='string'&&REF.test(r))))return `${at}.refは"any"か、branch等の名前の空でない配列`;
  return null;
 }
 if(e.irreversible!==true)return `${at}は取り消せない削除なので、irreversible: trueが要る`;
 if(typeof e.under!=='string'||!UNDER.test(e.under)||e.under.split('/').some(s=>s===''||s==='.'||s==='..'))return `${at}.underがrepositoryの中の相対path（例：.worktrees）でない`;
 return null;
}

/** The entries of the file's text, or {problem} when anything in it is not of the shape (the whole file is then unused). */
export function parseAllowConfig(text){
 if(typeof text!=='string')return {problem:'読めない'};
 if(Buffer.byteLength(text)>ALLOW_MAX_BYTES)return {problem:`${ALLOW_MAX_BYTES} byteを超える`};
 let c;try{c=JSON.parse(text);}catch{return {problem:'JSONとして読めない'};}
 if(!plainObject(c))return {problem:'objectでない'};
 const extra=Object.keys(c).filter(k=>!['#','schemaVersion','allow'].includes(k));
 if(extra.length)return {problem:`知らない項目がある（${extra.join('、')}）`};
 if(c.schemaVersion!==ALLOW_SCHEMA)return {problem:`schemaVersionが${ALLOW_SCHEMA}でない`};
 if(!Array.isArray(c.allow))return {problem:'allowが配列でない'};
 if(c.allow.length>ALLOW_MAX_ENTRIES)return {problem:`allowが${ALLOW_MAX_ENTRIES}件を超える`};
 for(let i=0;i<c.allow.length;i++){const p=entryProblem(c.allow[i],i);if(p)return {problem:p};}
 return {entries:c.allow};
}

/** The kind of one Bash command that an entry could exempt, with its words, or null (the command keeps the guard's decision). */
export function exemptShape(command){
 if(typeof command!=='string')return null;
 const t=command.trim();
 if(!PLAIN.test(t))return null;
 const w=t.split(/[ \t]+/);
 if(w[0]==='gh'&&w[1]==='workflow'&&w[2]==='run')return {kind:'gh workflow run',args:w.slice(3)};
 if(w[0]==='git'&&w[1]==='worktree'&&w[2]==='remove')return {kind:'git worktree remove --force',args:w.slice(3)};
 return null;
}

// gh workflow run: one workflow file and at most one ref, in the spellings gh reads (--ref X, --ref=X, -r X)
function workflowCall(args){
 let workflow,ref,i=0;
 for(;i<args.length;i++){
  const a=args[i];
  if(a==='--ref'||a==='-r'){if(ref!==undefined||i+1>=args.length)return null;ref=args[++i];continue;}
  if(a.startsWith('--ref=')){if(ref!==undefined)return null;ref=a.slice(6);continue;}
  if(a.startsWith('-'))return null;
  if(workflow!==undefined)return null;
  workflow=a;
 }
 if(workflow===undefined||ref!==undefined&&!REF.test(ref))return null;
 return {workflow,ref};
}
// git worktree remove: exactly one force and one path
function removeCall(args){
 const force=args.filter(a=>a==='--force'||a==='-f'),rest=args.filter(a=>a!=='--force'&&a!=='-f');
 if(force.length!==1||rest.length!==1||rest[0].startsWith('-')||rest[0]==='--')return null;
 return {path:rest[0]};
}

/**
 * The entry that exempts the shape, or null. For git worktree remove --force the result carries the path as written
 * and the entry's under; the reader checks that the real path lies inside it.
 */
export function matchEntry(shape,entries){
 if(!shape||!Array.isArray(entries))return null;
 if(shape.kind==='gh workflow run'){
  const call=workflowCall(shape.args);if(!call)return null;
  const entry=entries.find(e=>e.operation==='gh workflow run'&&e.workflow===call.workflow&&(call.ref===undefined||e.ref==='any'||Array.isArray(e.ref)&&e.ref.includes(call.ref)));
  return entry?{entry}:null;
 }
 const call=removeCall(shape.args);if(!call)return null;
 const found=entries.filter(e=>e.operation==='git worktree remove --force');
 return found.length?{entries:found,path:call.path}:null;
}

/** Whether `target` (a normalized absolute path) lies strictly inside `dir` (a normalized absolute path). */
export function strictlyInside(target,dir){
 return typeof target==='string'&&typeof dir==='string'&&dir.length>1&&target.startsWith(dir.endsWith('/')?dir:`${dir}/`)&&target.length>dir.length+1;
}
