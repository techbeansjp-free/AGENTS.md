/**
 * #2348: the exit side of the design questions. review-run --pre-commit names, as warnings that stop nothing, two kinds
 * of problem a machine finds in the changed code of a JavaScript/TypeScript project, each with its place:
 * - a regular expression whose time can grow with the square (or worse) of the input: a quantified token at the start of
 *   an unanchored pattern that something after it can reject (every start position reads the run again), and a
 *   quantified group that holds a quantifier with no fixed token between the repeats (nested quantifiers);
 * - a cycle of relative imports through a changed file, with its path.
 * A light static check in place of eslint-plugin-regexp and madge (not dependencies of this package): it reads regular
 * expression literals and RegExp('...') of the added lines only, and relative import/export specifiers. It may miss
 * kinds (overlapping alternatives, a quantified class that overlaps its separator, as (?:\w+\w)+) and may warn on a
 * pattern only ever run on short strings; the warning says what it saw and the writer decides.
 */
import fs from 'node:fs';
import path from 'node:path';
import {isCodePath,TEST_PATH} from './guidance-section.mjs';

export const SCRIPT_PATH=/\.(?:[cm]?[jt]sx?)$/i;
const WARN_MAX=10,GRAPH_MAX=5000,FILE_MAX=2_000_000;
const KEYWORD_BEFORE_REGEX=new Set(['return','typeof','case','do','else','in','of','new','delete','void','throw','yield','await','instanceof']);

/**
 * Walk JavaScript source once: strings, template literals, comments and regular expression literals.
 * Returns {code (comments blanked, line breaks kept), regexes: [{line, pattern, flags}]}. A `/` is a regular expression
 * where an expression may begin (after an operator, an opening bracket, a comma or a keyword); else division.
 */
export function scanScript(source){
 const s=String(source),out=[],regexes=[];let i=0,line=1,prev='',word='';
 const push=(from,to)=>{out.push(s.slice(from,to));for(let k=from;k<to;k++)if(s[k]==='\n')line++;};
 const blank=(from,to)=>{const t=s.slice(from,to);out.push(t.replace(/[^\n]/g,' '));for(const c of t)if(c==='\n')line++;};
 while(i<s.length){
  const c=s[i];
  if(c==='/'&&s[i+1]==='/'){const e=s.indexOf('\n',i);const to=e<0?s.length:e;blank(i,to);i=to;continue;}
  if(c==='/'&&s[i+1]==='*'){const e=s.indexOf('*/',i+2);const to=e<0?s.length:e+2;blank(i,to);i=to;continue;}
  if(c==='"'||c==="'"||c==='`'){
   let j=i+1;while(j<s.length&&s[j]!==c&&!(c!=='`'&&s[j]==='\n'))j+=s[j]==='\\'?2:1;
   const to=Math.min(j+1,s.length);
   // RegExp('...') with one plain string: the string is the pattern.
   if(c!=='`'&&/\bRegExp\s*\(\s*$/.test(s.slice(Math.max(0,i-40),i)))regexes.push({line,pattern:s.slice(i+1,j).replace(/\\([\s\S])/g,'$1'),flags:''});
   push(i,to);i=to;prev=c;word='';continue;
  }
  if(c==='/'&&(prev===''||'(,=:[!&|?{};+-*%<>~^'.includes(prev)||KEYWORD_BEFORE_REGEX.has(word))){
   let j=i+1,inClass=false;
   while(j<s.length&&s[j]!=='\n'&&(inClass||s[j]!=='/')){if(s[j]==='\\')j++;else if(s[j]==='[')inClass=true;else if(s[j]===']')inClass=false;j++;}
   if(j<s.length&&s[j]==='/'){
    let k=j+1;while(k<s.length&&/[a-z]/i.test(s[k]))k++;
    regexes.push({line,pattern:s.slice(i+1,j),flags:s.slice(j+1,k)});push(i,k);i=k;prev='/';word='';continue;
   }
  }
  if(/\s/.test(c)){push(i,i+1);i++;continue;}
  if(/[\w$]/.test(c)){let j=i;while(j<s.length&&/[\w$]/.test(s[j]))j++;word=s.slice(i,j);prev='a';push(i,j);i=j;continue;}
  prev=c;word='';push(i,i+1);i++;
 }
 return {code:out.join(''),regexes};
}

/** Parse a regular expression pattern into alternatives of sequences of items {atom, q, from, to}. Throws nothing: an
 * unbalanced pattern gives what was read. */
export function parsePattern(p){
 let i=0;
 const quant=()=>{
  let q=null;
  if(p[i]==='*'){q={min:0,max:Infinity};i++;}
  else if(p[i]==='+'){q={min:1,max:Infinity};i++;}
  else if(p[i]==='?'){q={min:0,max:1};i++;}
  else if(p[i]==='{'){const m=/^\{(\d+)(,(\d*))?\}/.exec(p.slice(i));if(m){q={min:Number(m[1]),max:m[2]?(m[3]?Number(m[3]):Infinity):Number(m[1])};i+=m[0].length;}}
  if(q&&p[i]==='?')i++;
  return q;
 };
 const atom=()=>{
  const c=p[i];
  if(c==='^'||c==='$'){i++;return {kind:'anchor',text:c};}
  if(c==='\\'){
   const d=p[i+1]??'';
   if(d==='b'||d==='B'){i+=2;return {kind:'anchor',text:'\\'+d};}
   let j=i+2;
   if((d==='u'||d==='p'||d==='P'||d==='k')&&/[{<]/.test(p[j]??'')){const e=p.indexOf(p[j]==='{'?'}':'>',j);j=e<0?p.length:e+1;}
   else if(d==='u')j+=4;else if(d==='x')j+=2;else if(d==='c')j+=1;
   const text=p.slice(i,j);i=j;return {kind:'char',text,wide:/^\\[SWD]$/.test(text)};
  }
  if(c==='['){
   let j=i+1;if(p[j]==='^')j++;if(p[j]===']')j++;
   while(j<p.length&&p[j]!==']')j+=p[j]==='\\'?2:1;
   const text=p.slice(i,j+1);i=j+1;return {kind:'char',text,wide:text.startsWith('[^')};
  }
  if(c==='('){
   const m=/^\((\?(?::|=|!|<=|<!|<[A-Za-z_$][\w$]*>))?/.exec(p.slice(i));i+=m[0].length;
   const head=m[1]??'';const kind=head==='?='||head==='?!'?'ahead':head==='?<='||head==='?<!'?'behind':'group';
   const inner=alt();if(p[i]===')')i++;return {kind,alt:inner};
  }
  i++;return {kind:'char',text:c,wide:c==='.'};
 };
 const seq=()=>{
  const items=[];
  while(i<p.length&&p[i]!=='|'&&p[i]!==')'){const from=i,a=atom(),q=a.kind==='anchor'?null:quant();items.push({atom:a,q,from,to:i});}
  return {items};
 };
 const alt=()=>{const alts=[seq()];while(p[i]==='|'){i++;alts.push(seq());}return {alts};};
 const top=alt();
 return top;
}

const unbounded=q=>Boolean(q)&&q.max===Infinity;
const holdsUnbounded=alt=>alt.alts.some(s=>s.items.some(it=>unbounded(it.q)||it.atom.alt&&holdsUnbounded(it.atom.alt)));
const mandatory=it=>it.atom.kind==='anchor'?it.atom.text!=='^':!(it.q&&it.q.min===0);
// A token every repeat of the group must match and the quantifier beside it cannot take over (not ., \S, [^...]).
// A group every alternative of which holds such a token is one too ((?:then|else)\s+).
const separator=it=>!unbounded(it.q)&&!(it.q&&it.q.min===0)&&(it.atom.kind==='char'&&!it.atom.wide||it.atom.kind==='group'&&it.atom.alt.alts.every(a=>a.items.some(separator)));
// A run of ., \S, \W or \D: it takes the separator too ((?:.*,)+), unlike a negated class that excludes it ((?:[^,]*,)+).
const anyRun=it=>unbounded(it.q)&&it.atom.kind==='char'&&/^(?:\.|\\[SWD])$/.test(it.atom.text);
function leading(seq,after){
 const items=seq.items;if(!items.length)return null;
 const first=items[0],followed=after||items.slice(1).some(mandatory);
 if(first.atom.kind==='anchor'||first.atom.kind==='behind'||first.atom.kind==='ahead')return null;
 if(unbounded(first.q))return followed?first:null;
 if(first.atom.kind==='group'&&(!first.q||first.q.min>=1))for(const s of first.atom.alt.alts){const r=leading(s,followed);if(r)return r;}
 return null;
}
function nested(alt,found=[]){
 for(const s of alt.alts)for(const it of s.items){
  if(!it.atom.alt)continue;
  if(it.atom.kind==='group'&&unbounded(it.q)&&holdsUnbounded(it.atom.alt)&&it.atom.alt.alts.some(a=>holdsUnbounded({alts:[a]})&&(!a.items.some(separator)||a.items.some(anyRun))))found.push(it);
  nested(it.atom.alt,found);
 }
 return found;
}
const clip=(t,n=60)=>t.length>n?`${t.slice(0,n)}…`:t;
/** The reasons a pattern may take time that grows with the square of the input or faster; [] if none was seen. */
export function regexProblems(pattern,flags=''){
 const top=parsePattern(pattern),problems=[];
 for(const it of nested(top))problems.push(`入れ子の量指定子\`${clip(pattern.slice(it.from,it.to))}\`は、繰り返しの区切りが無く、指数か二乗の時間になり得る`);
 if(!flags.includes('y')){
  const lead=top.alts.map(s=>leading(s,false)).find(Boolean);
  if(lead)problems.push(`先頭の\`${clip(pattern.slice(lead.from,lead.to))}\`を開始位置ごとに読み直し、入力長の二乗の時間になり得る（先頭を^・後読みで固定するか、1回の走査にする）`);
 }
 return problems;
}

const IMPORT_FROM=/\b(?:import|export)\b[^;'"]*?\bfrom\s*(['"])(\.{1,2}\/[^'"\n]+)\1|\bimport\s*\(?\s*(['"])(\.{1,2}\/[^'"\n]+)\3/g;
/** Relative specifiers of import/export ... from, import '...' and import('...') in code without comments. */
export function relativeImports(code){
 const out=[];for(const m of String(code).matchAll(IMPORT_FROM)){const spec=m[2]??m[4];out.push({spec,line:code.slice(0,m.index).split('\n').length});}
 return out;
}
const EXTENSIONS=['','.mjs','.js','.cjs','.ts','.tsx','.mts','.cts','.jsx','/index.mjs','/index.js','/index.ts'];
function resolveImport(root,from,spec){
 const base=path.resolve(path.dirname(from),spec);
 for(const e of EXTENSIONS){const f=base+e;const rel=path.relative(root,f);if(rel.startsWith('..')||path.isAbsolute(rel))return null;try{if(fs.statSync(f).isFile())return f;}catch{/* next extension */}}
 // A TypeScript source imported by its emitted name (./a.js for a.ts).
 const ts=base.replace(/\.([cm]?)js$/,'.$1ts');
 try{if(ts!==base&&fs.statSync(ts).isFile())return ts;}catch{/* not found */}
 return null;
}
const readCode=f=>{try{const st=fs.statSync(f);if(st.size>FILE_MAX)return null;return scanScript(fs.readFileSync(f,'utf8')).code;}catch{return null;}};
/** The shortest cycle of relative imports from file back to it: [{file, line}] (the line of the import in each), or null. */
export function importCycle(root,file,read=readCode){
 const start=path.resolve(file),prev=new Map([[start,null]]),queue=[start];
 const edges=f=>{const code=read(f);if(code===null)return [];return relativeImports(code).flatMap(({spec,line})=>{const to=resolveImport(root,f,spec);return to&&SCRIPT_PATH.test(to)?[{to,line}]:[];});};
 while(queue.length&&prev.size<GRAPH_MAX){
  const f=queue.shift();
  for(const {to,line} of edges(f)){
   if(to===start){const pathOf=[];let at={file:f,line};while(at){pathOf.unshift(at);const p=prev.get(at.file);at=p&&{file:p.file,line:p.line};}return pathOf;}
   if(!prev.has(to)){prev.set(to,{file:f,line});queue.push(to);}
  }
 }
 return null;
}

/** Lines added by the working tree over base, per file: Map(relative path → Set of line numbers), and the untracked files (all lines). */
function addedLines(worktree,base,git){
 const diff=git(worktree,['diff','-U0','--no-color','--no-ext-diff','--diff-filter=AMR',base,'--'])??'';
 const added=new Map();let file=null;
 for(const l of diff.split('\n')){
  const f=/^\+\+\+ b\/(.*)$/.exec(l);if(f){file=f[1];added.set(file,new Set());continue;}
  const h=/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(l);
  if(h&&file){const from=Number(h[1]),n=h[2]===undefined?1:Number(h[2]);for(let k=0;k<n;k++)added.get(file).add(from+k);}
 }
 for(const f of (git(worktree,['ls-files','--others','--exclude-standard'])??'').split('\n').filter(Boolean))added.set(f,'all');
 return added;
}

/**
 * The warnings for the changed code of worktree over base (a ref; its merge base with HEAD is used): lines for the
 * review-run output, [] when there is no changed code. Never throws: a read that fails gives no warning for it.
 */
export function designWarnings(worktree,base,git){
 let added;
 try{const from=git(worktree,['merge-base',base,'HEAD'])??base;added=addedLines(worktree,from,git);}catch{return [];}
 const code=[...added.keys()].filter(f=>isCodePath(f)&&!TEST_PATH.test(f));
 if(!code.length)return [];
 const warnings=[];
 for(const rel of code.filter(f=>SCRIPT_PATH.test(f))){
  const abs=path.join(worktree,rel);let text;
  try{if(fs.statSync(abs).size>FILE_MAX)continue;text=fs.readFileSync(abs,'utf8');}catch{continue;}
  const lines=added.get(rel),{regexes}=scanScript(text);
  for(const r of regexes){
   if(lines!=='all'&&!lines.has(r.line))continue;
   for(const p of regexProblems(r.pattern,r.flags))warnings.push(`- ${rel}:${r.line} 正規表現 /${clip(r.pattern,80)}/${r.flags}：${p}`);
  }
  try{
   const cycle=importCycle(worktree,abs);
   if(cycle)warnings.push(`- ${rel} import の循環：${[...cycle.map(c=>`${path.relative(worktree,c.file)}:${c.line}`),rel].join(' → ')}`);
  }catch{/* no warning */}
 }
 const lines=[];
 if(warnings.length){
  lines.push(`ASC review-run: 設計の警告（止めない。直すか、残す理由をPR本文の「設計の確認」に書く）${warnings.length>WARN_MAX?`。${warnings.length}件のうち${WARN_MAX}件`:''}:`,...warnings.slice(0,WARN_MAX));
 }
 lines.push('ASC review-run: PR本文の「設計の確認」に、書く前の設計の問い（責務の層・境界、確立した方法、共通化、依存の向きと循環、securityの境界）への答えを1行ずつ書く。');
 return lines;
}
