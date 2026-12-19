/**
 * #2348: the exit side of the design questions. review-run --pre-commit names, as warnings that stop nothing, two kinds
 * of problem a machine finds in the changed code of a JavaScript/TypeScript project, each with its place:
 * - a regular expression whose time can grow with the square (or worse) of the input: a quantified token at the start of
 *   an unanchored pattern that something after it can reject (every start position reads the run again), and a
 *   quantified group that holds a quantifier with no fixed token between the repeats (nested quantifiers);
 * - a cycle of relative imports through a changed file, once per cycle, with its path, and whether an import the change
 *   added is on it.
 * A light static check in place of eslint-plugin-regexp and madge (not dependencies of this package): it reads regular
 * expression literals and RegExp('...') of the added lines only, and relative import/export specifiers. It may miss
 * kinds (overlapping alternatives, a quantified class that overlaps its separator, as (?:\w+\w)+) and may warn on a
 * pattern only ever run on short strings; the warning says what it saw and the writer decides. A form it cannot tell is
 * warned of (a warning stops nothing).
 * The check is linear in what it reads (each file read and scanned once, one import graph, its strongly connected
 * components), with bounds on the files, the bytes and the time; past a bound it says so in one line and stops checking.
 */
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {isCodePath,TEST_PATH} from './guidance-section.mjs';
import {hunkSpans} from './review-context.mjs';

export const SCRIPT_PATH=/\.(?:[cm]?[jt]sx?)$/i;
export const WARN_MAX=10;
const FILE_MAX=2_000_000;
/** The bounds of one check: files read, bytes read, milliseconds. */
export const DESIGN_LIMITS=Object.freeze({files:5000,bytes:50_000_000,ms:20_000});
const KEYWORD_BEFORE_REGEX=new Set(['return','typeof','case','do','else','in','of','new','delete','void','throw','yield','await','instanceof']);

/** Recognizes the literal specifier of a relative import, not an expression containing the word "from".
 * It consumes only the scanner's real code tokens, with strings and opaque template/regex text distinct from words. */
function importTracker(){
 const imports=[];let current=null,previous='';
 const found=spec=>{
  if(/^\.{1,2}\/[^'"\n]+$/.test(spec))imports.push({spec,line:current.line});
 };
 const transition=(kind,value)=>{
  const word=kind==='word',punct=kind==='punct',literal=kind==='string';
  const is=v=>punct&&value===v,keyword=v=>word&&value===v;
  const importing=current.kind==='import';
  switch(current.state){
   case 'start':
    if(importing&&literal)return 'found';
    if(importing&&is('('))return 'dynamic';
    if(is('{'))return 'named';
    if(is('*'))return 'star';
    if(keyword('type'))return 'type';
    return importing&&word?'default':null;
   case 'type':
    if(is('{'))return 'named';
    if(is('*'))return 'star';
    if(importing&&keyword('from'))return 'specifier';
    if(importing&&is(','))return 'more';
    return importing&&word?'default':null;
   case 'default':return is(',')?'more':keyword('from')?'specifier':null;
   case 'more':return is('{')?'named':is('*')?'star':null;
   case 'named':return is('}')?'clause':word||literal||is(',')?'named':null;
   case 'star':return keyword('as')?'alias':!importing&&keyword('from')?'specifier':null;
   case 'alias':return word||literal?'clause':null;
   case 'clause':return keyword('from')?'specifier':null;
   case 'specifier':return literal?'found':null;
   case 'dynamic':return literal?'argument':null;
   case 'argument':return is(')')||is(',')?'dynamicFound':null;
   default:return null;
  }
 };
 const feed=(kind,value,line)=>{
  // The streaming state is constant-sized; comments and whitespace do not consume its token transitions.
  const next=current&&transition(kind,value);
  if(next==='found'||next==='dynamicFound'){
   found(next==='found'?value:current.spec);current=null;
  }else if(next){
   current.state=next;
   if(next==='argument')current.spec=value;
  }else{
   current=null;
   if(kind==='word'&&previous!=='.'&&(value==='import'||value==='export'))current={kind:value,state:'start',line};
  }
  previous=kind==='punct'?value:'';
 };
 return {imports,feed};
}

/**
 * Walk JavaScript source once: strings, template literals (with ${} nested to any depth), comments and regular
 * expression literals. Returns {code (comments blanked, line breaks kept), regexes: [{line, pattern, flags}], imports}. A `/` is
 * a regular expression where an expression may begin (after an operator, an opening bracket, a comma or a keyword), not
 * right after `<` (a JSX closing tag `</b>`); else division. A `/` whose literal does not close on its line is division,
 * and the rest of that line is not read again for another opening `/` (linear time).
 */
export function scanScript(source){
 const s=String(source),out=[],regexes=[],opened=[],tracker=importTracker();
 const words=/(?:[$\p{ID_Continue}\u200c\u200d]|\\u(?:[\da-fA-F]{4}|\{[\da-fA-F]{1,6}\}))+/uy;
 let i=0,line=1,prev='',word='',depth=0,unclosed=-1;
 const push=(from,to)=>{out.push(s.slice(from,to));for(let k=from;k<to;k++)if(s.charCodeAt(k)===10)line++;};
 const blank=(from,to)=>{const t=s.slice(from,to);out.push(t.replace(/[^\n]/g,' '));for(let k=from;k<to;k++)if(s.charCodeAt(k)===10)line++;};
 // A template literal's text from `from` (after ` or the } that closes a ${): to its end `, or into the code of a ${.
 const template=from=>{
  tracker.feed('opaque','',line);
  let j=from;while(j<s.length&&s[j]!=='`'&&!(s[j]==='$'&&s[j+1]==='{'))j+=s[j]==='\\'?2:1;
  if(j<s.length&&s[j]==='$'){opened.push(depth);depth++;push(i,j+2);i=j+2;prev='{';word='';return;}
  const to=Math.min(j+1,s.length);push(i,to);i=to;prev='`';word='';
 };
 while(i<s.length){
  const c=s[i];
  if(c==='/'&&s[i+1]==='/'){const e=s.indexOf('\n',i);const to=e<0?s.length:e;blank(i,to);i=to;continue;}
  if(c==='/'&&s[i+1]==='*'){const e=s.indexOf('*/',i+2);const to=e<0?s.length:e+2;blank(i,to);i=to;continue;}
  if(c==='`'){template(i+1);continue;}
  if(c==='{'){tracker.feed('punct',c,line);depth++;prev=c;word='';push(i,i+1);i++;continue;}
  if(c==='}'){depth--;if(opened.length&&opened.at(-1)===depth){opened.pop();template(i+1);continue;}tracker.feed('punct',c,line);prev=c;word='';push(i,i+1);i++;continue;}
  if(c==='"'||c==="'"){
   let j=i+1;while(j<s.length&&s[j]!==c&&s[j]!=='\n')j+=s[j]==='\\'?2:1;
   const to=Math.min(j+1,s.length);
   // RegExp('...') with one plain string: the string is the pattern.
   if(/\bRegExp\s*\(\s*$/.test(s.slice(Math.max(0,i-40),i)))regexes.push({line,pattern:s.slice(i+1,j).replace(/\\([\s\S])/g,'$1'),flags:''});
   tracker.feed(s[j]===c?'string':'opaque',s.slice(i+1,j),line);
   push(i,to);i=to;prev=c;word='';continue;
  }
  if(c==='/'&&i>unclosed&&s[i-1]!=='<'&&(prev===''||'(,=:[!&|?{};+-*%<>~^'.includes(prev)||KEYWORD_BEFORE_REGEX.has(word))){
   let j=i+1,inClass=false;
   while(j<s.length&&s[j]!=='\n'&&(inClass||s[j]!=='/')){if(s[j]==='\\')j++;else if(s[j]==='[')inClass=true;else if(s[j]===']')inClass=false;j++;}
   if(j<s.length&&s[j]==='/'){
    let k=j+1;while(k<s.length&&/[a-z]/i.test(s[k]))k++;
    regexes.push({line,pattern:s.slice(i+1,j),flags:s.slice(j+1,k)});tracker.feed('opaque','',line);push(i,k);i=k;prev='/';word='';continue;
   }
   unclosed=j;
  }
  if(/\s/.test(c)){push(i,i+1);i++;continue;}
  words.lastIndex=i;const token=words.exec(s);
  if(token){
   word=token[0];const j=words.lastIndex;
   tracker.feed('word',word,line);
   prev='a';push(i,j);i=j;continue;
  }
  tracker.feed('punct',c,line);prev=c;word='';push(i,i+1);i++;
 }
 return {code:out.join(''),regexes,imports:tracker.imports};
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
   const head=m[1]??'';const kind=head==='?='||head==='?!'?'ahead':head==='?<='||head==='?<!'?'behind':'group',negative=head.endsWith('!');
   const inner=alt();if(p[i]===')')i++;return {kind,alt:inner,negative};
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
// What fixes where a match may start, only in the forms that can be told (#2348 review 3: the second counterexample of
// this judgement, so the direction is turned: anything else of zero width is taken to leave every position open and is
// warned of): ^ without the m flag; \b before a run of \w (only at a word's start); a negative lookbehind of the same one
// class as the run after it ((?<![\w.-])[\w.-]+: only at the run's start). ^ with m, other lookbehinds, \B, $ and
// lookaheads are read past.
const fixesStart=(it,next,multiline)=>{
 const a=it.atom,n=next?.atom;
 if(a.kind==='anchor'&&a.text==='^')return !multiline;
 if(a.kind==='anchor'&&a.text==='\\b')return n?.kind==='char'&&n.text==='\\w';
 if(a.kind==='behind'&&a.negative&&a.alt.alts.length===1&&a.alt.alts[0].items.length===1){
  const only=a.alt.alts[0].items[0];return !only.q&&only.atom.kind==='char'&&n?.kind==='char'&&only.atom.text===n.text;
 }
 return false;
};
const zeroWidth=it=>it.atom.kind==='anchor'||it.atom.kind==='ahead'||it.atom.kind==='behind';
// ^ without m is not read past: a group each alternative of which is fixed or matches a token ((?:^|\/)[^/]*) fixes it.
const canBeEmpty=(it,multiline)=>!(it.atom.kind==='anchor'&&it.atom.text==='^'&&!multiline)&&(zeroWidth(it)||Boolean(it.q&&it.q.min===0)
 ||it.atom.kind==='group'&&it.atom.alt.alts.some(a=>a.items.every(x=>canBeEmpty(x,multiline))));
/** The first unbounded run a search may start at any position, read past the items that can match nothing (also inside
 * a group), when something after it can reject the match; null when a fixed token or a start fixesStart can tell comes first. */
function leading(items,after,multiline){
 // after[k]: something after item k can reject the match; found once from the right (no copy of the rest per item).
 const rest=new Array(items.length);let later=after;
 for(let k=items.length-1;k>=0;k--){rest[k]=later;later=later||mandatory(items[k]);}
 for(let k=0;k<items.length;k++){
  const it=items[k],followed=()=>rest[k];
  if(fixesStart(it,items[k+1],multiline))return null;
  if(unbounded(it.q))return followed()?it:null;
  if(it.atom.kind==='group'){const f=followed();for(const s of it.atom.alt.alts){const r=leading(s.items,f,multiline);if(r)return r;}}
  // A lookahead reads on from each position too ((?=.*\d).{8,}); what follows inside it is all that can reject it.
  if(it.atom.kind==='ahead')for(const s of it.atom.alt.alts){const r=leading(s.items,false,multiline);if(r)return r;}
  if(!canBeEmpty(it,multiline))return null;
 }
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
// A longer pattern is not read: one line says so (the nesting of the checks is at most quadratic in the pattern).
export const PATTERN_MAX=4096;
export function regexProblems(pattern,flags=''){
 if(pattern.length>PATTERN_MAX)return [`${PATTERN_MAX}文字を超えるため検査していない`];
 const top=parsePattern(pattern),problems=[];
 for(const it of nested(top))problems.push(`入れ子の量指定子\`${clip(pattern.slice(it.from,it.to))}\`は、繰り返しの区切りが無く、指数か二乗の時間になり得る`);
 if(!flags.includes('y')){
  const lead=top.alts.map(s=>leading(s.items,false,flags.includes('m'))).find(Boolean);
  if(lead)problems.push(`先頭の\`${clip(pattern.slice(lead.from,lead.to))}\`を開始位置ごとに読み直し、入力長の二乗の時間になり得る（先頭をmの無い^で固定するか、(?<![…])で同じ文字の続きを除くか、1回の走査にする）`);
 }
 return problems;
}

/** Relative specifiers of import/export ... from, import '...' and import('...') in source, with their lines. */
export const relativeImports=source=>scanScript(source).imports;
const EXTENSIONS=['','.mjs','.js','.cjs','.ts','.tsx','.mts','.cts','.jsx','/index.mjs','/index.js','/index.ts'];
const within=(root,file)=>{
 const rel=path.relative(root,file);
 return rel!=='..'&&!rel.startsWith(`..${path.sep}`)&&!path.isAbsolute(rel);
};
function resolveImport(root,from,spec,reader){
 const base=path.resolve(path.dirname(from),spec);
 for(const extension of EXTENSIONS){
  const f=base+extension;
  if(!within(root,f))return null;
  if(reader.safe(f)){try{if(fs.statSync(f).isFile())return f;}catch(error){if(!['ENOENT','ENOTDIR'].includes(error?.code))reader.markIncomplete();}}
 }
 // A TypeScript source imported by its emitted name (./a.js for a.ts).
 const ts=base.replace(/\.([cm]?)js$/,'.$1ts');
 try{if(ts!==base&&reader.safe(ts)&&fs.statSync(ts).isFile())return ts;}catch(error){if(!['ENOENT','ENOTDIR'].includes(error?.code))reader.markIncomplete();}
 return null;
}
/** The text of a regular file of at most FILE_MAX bytes; null for a link, a device, a directory or a larger file. */
const readRegular=f=>{try{const st=fs.lstatSync(f);if(!st.isFile()||st.size>FILE_MAX)return null;return fs.readFileSync(f,'utf8');}catch{return null;}};
const cutReason=(kind,lim)=>kind==='files'?`file ${lim.files}件`:kind==='bytes'?`${lim.bytes} byte`:`${lim.ms / 1000}秒`;

/** One shared read/scan budget for both design checks. File names and their real paths must stay in the worktree. */
function scriptReader(root,{read=readRegular,lim,now,started}){
 let realRoot,incomplete=false;try{realRoot=fs.realpathSync(root);}catch{incomplete=true;}
 const markIncomplete=()=>{incomplete=true;};
 const safe=file=>{
  if(!realRoot||!within(root,file))return false;
  try{const inside=within(realRoot,fs.realpathSync(file));if(!inside)markIncomplete();return inside;}
  catch(error){if(!['ENOENT','ENOTDIR'].includes(error?.code))markIncomplete();return false;}
 };
 const cache=new Map();let bytes=0,files=0,cut=null;
 const get=file=>{
  if(cut)return null;
  if(now()-started>lim.ms){cut=cutReason('ms',lim);return null;}
  if(cache.has(file))return cache.get(file);
  if(files>=lim.files){cut=cutReason('files',lim);return null;}
  files++;
  const text=safe(file)?read(file):null;
  let scanned=null;
  if(text!==null){
   bytes+=Buffer.byteLength(text,'utf8');
   if(bytes>lim.bytes){cut=cutReason('bytes',lim);return null;}
   try{scanned=scanScript(text);}catch{/* a warning scan never prevents review */}
  }
  if(scanned===null)markIncomplete();
  cache.set(file,scanned);
  return scanned;
 };
 return {get,safe,markIncomplete,get incomplete(){return incomplete;},get cut(){return cut;}};
}

/**
 * The cycles of relative imports through the changed files (absolute paths), one per strongly connected component that
 * holds a changed file: {cycles: [{path: [{file, line}], added}], cut}. path is the shortest cycle from the first changed
 * file of the component back to it, or a cycle containing an added import if the first cycle omits it (the line of
 * the import in each file); added is whether an import on the displayed cycle is on an added line (added(file, line)). Each file is read once and the components are found once (Tarjan),
 * so the time is linear in the files and imports read. cut names the bound that stopped the reading, or null.
 */
export function importCycles(root,changed,{read=readRegular,added=()=>false,limits={},now=Date.now,started=now(),reader=scriptReader(root,{read,lim:{...DESIGN_LIMITS,...limits},now,started})}={}){
 const edges=new Map(),queue=[];
 const visit=f=>{if(!edges.has(f)){edges.set(f,null);queue.push(f);}};
 for(const f of changed)visit(path.resolve(f));
 for(let q=0;q<queue.length;q++){
  const f=queue[q],scanned=reader.get(f);
  if(reader.cut)break;
  if(scanned===null){edges.set(f,[]);continue;}
  const list=[];
  for(const {spec,line} of scanned.imports){const to=resolveImport(root,f,spec,reader);if(to&&SCRIPT_PATH.test(to)){list.push({to,line});visit(to);}}
  edges.set(f,list);
 }
 const out=e=>edges.get(e)??[];
 // Tarjan's strongly connected components, without recursion.
 const index=new Map(),low=new Map(),on=new Set(),stack=[],components=[];let n=0;
 const enter=v=>{index.set(v,n);low.set(v,n);n++;stack.push(v);on.add(v);};
 for(const v of edges.keys()){
  if(index.has(v))continue;
  enter(v);const work=[[v,0]];
  while(work.length){
   const top=work.at(-1),u=top[0],list=out(u);
   if(top[1]<list.length){
    const w=list[top[1]++].to;
    if(!index.has(w)){enter(w);work.push([w,0]);}else if(on.has(w))low.set(u,Math.min(low.get(u),index.get(w)));
    continue;
   }
   work.pop();
   if(work.length){const p=work.at(-1)[0];low.set(p,Math.min(low.get(p),low.get(u)));}
   if(low.get(u)===index.get(u)){const c=[];let w;do{w=stack.pop();on.delete(w);c.push(w);}while(w!==u);components.push(c);}
  }
 }
 const changedOrder=new Map([...new Set(changed.map(f=>path.resolve(f)))].map((f,k)=>[f,k]));
 const cycles=[];
 for(const c of components){
  const inside=new Set(c);
  if(c.length===1&&!out(c[0]).some(e=>e.to===c[0]))continue;
  const starts=c.filter(f=>changedOrder.has(f)).sort((a,b)=>changedOrder.get(a)-changedOrder.get(b));
  if(!starts.length)continue;
  // Prefer the shortest cycle from the first changed file. If it omits all added edges, start instead with an
  // added edge of the component and find the shortest way back to that edge's source.
  const findPath=(start,target)=>{
   const prev=new Map([[start,null]]),queueB=[start];let found=null;
   for(let q=0;q<queueB.length&&!found;q++){
    const f=queueB[q];
    for(const {to,line} of out(f)){
     if(!inside.has(to))continue;
     if(to===target){found={file:f,line};break;}
     if(!prev.has(to)){prev.set(to,{file:f,line});queueB.push(to);}
    }
   }
   const result=[];for(let at=found;at;at=prev.get(at.file))result.unshift(at);
   return result;
  };
  const start=starts[0];let cyclePath=findPath(start,start),made=cyclePath.some(({file,line})=>added(file,line));
  if(!made){
   for(const f of c){
    const edge=out(f).find(e=>inside.has(e.to)&&added(f,e.line));
    if(!edge)continue;
    cyclePath=[{file:f,line:edge.line},...(edge.to===f?[]:findPath(edge.to,f))];
    made=true;break;
   }
  }
  cycles.push({path:cyclePath,added:made});
 }
 return {cycles,cut:reader.cut};
}

/** The question line, given with any changed code: the answers go to the PR body and to the review (--uncertain). */
export const DESIGN_QUESTION='ASC review-run: 書く前の設計の問い（責務の層・境界、確立した方法、共通化、依存の向きと循環、securityの境界）への答えを1行ずつ、PR本文の「設計の確認」に書き、commitの後のreview-runに --uncertain \'設計: <問い>: <答え>\' で渡す（警告を残すなら、その理由も同じく渡す）。';
const notChecked=why=>[`ASC review-run: 設計の警告の検査をしていない（${why}）。止めない。`,DESIGN_QUESTION];
const unchecked=why=>({lines:notChecked(why),items:[],complete:false});
const warningKey=parts=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');

// The NUL-delimited status entries retain every destination path, even where Git emits no textual hunk.
function changedPaths(statusText){
 if(statusText==='')return [];
 if(typeof statusText!=='string'||!statusText.endsWith('\0'))return null;
 const fields=statusText.slice(0,-1).split('\0'),paths=[];
 for(let i=0;i<fields.length;){
  const status=fields[i++],rename=/^R\d{1,3}$/.test(status);
  if(!rename&&!['A','M'].includes(status))return null;
  if(rename&&!fields[i++])return null;
  const file=fields[i++];if(!file)return null;
  paths.push({file,rename,unchangedRename:status==='R100'});
 }
 return paths;
}

/** Check one diff scope using the caller's shared reader. The display remains bounded; the snapshot distinguishes an
 * empty result with no warnings from a scope whose inspection was incomplete or whose output was truncated. */
function inspectScope(worktree,base,git,{reader,exactBase=false}){
 let spans,others,changed;
 try{
  const from=git(worktree,['merge-base',base,'HEAD']);
  if(!from||exactBase&&from!==base)return unchecked('変更の起点を確かめられない');
  const diff=git(worktree,['-c','core.quotePath=false','diff','-U0','--no-color','--no-ext-diff','--no-textconv','--src-prefix=a/','--dst-prefix=b/','--find-renames','--diff-filter=AMR',from,'--']);
  changed=changedPaths(git(worktree,['diff','--no-color','--no-ext-diff','--no-textconv','--find-renames','--diff-filter=AMR','--name-status','-z',from,'--']));
  others=git(worktree,['ls-files','-z','--others','--exclude-standard']);
  if(diff===null||others===null||changed===null)return unchecked('変更の差分を読めない');
  // Only the lines the change added: a hunk that only removes lines (+N,0) adds none.
  spans=hunkSpans(diff,{addedOnly:true});
 }catch{return unchecked('変更の差分を読めない');}
 // A pure rename can have a known empty hunk scope. Missing textual scopes of other scripts are unknown, even if
 // there are no visible code changes. Renamed files remain roots for the import-cycle inspection.
 let missingScopes=0;
 for(const {file,rename,unchangedRename} of changed){
  if(spans.has(file))continue;
  if(!unchangedRename&&SCRIPT_PATH.test(file)&&isCodePath(file)&&!TEST_PATH.test(file))missingScopes++;
  if(rename)spans.set(file,[]);
 }
 const added=new Map();
 for(const [file,list] of spans)added.set(file,[...list].sort((x,y)=>x[0]-y[0]));
 for(const f of others.split('\0').filter(Boolean))added.set(f,'all');
 // In path order, so a cycle is named from the same file whether its files are committed or not.
 const code=[...added.keys()].filter(f=>isCodePath(f)&&!TEST_PATH.test(f)).sort();
 if(!code.length)return missingScopes?unchecked('変更したscriptの行範囲を読めない'):{lines:[],items:[],complete:true};
 const items=[],scripts=[];let cut=null,count=0,complete=missingScopes===0;
 const warn=(parts,line)=>{count++;if(items.length<WARN_MAX)items.push({key:warningKey(parts),line});};
 const isAdded=(rel,line)=>{
  const l=added.get(rel);if(l==='all')return true;if(!l)return false;
  let lo=0,hi=l.length-1;while(lo<=hi){const m=(lo+hi)>>1;if(l[m][1]<line)lo=m+1;else if(l[m][0]>line)hi=m-1;else return true;}
  return false;
 };
 for(const rel of code.filter(f=>SCRIPT_PATH.test(f))){
  const abs=path.join(worktree,rel),scanned=reader.get(abs);
  if(reader.cut){cut=reader.cut;break;}
  if(scanned===null){complete=false;continue;}
  scripts.push(abs);
  try{
   for(const r of scanned.regexes){
    if(!isAdded(rel,r.line))continue;
    if(r.pattern.length>PATTERN_MAX)complete=false;
    for(const p of regexProblems(r.pattern,r.flags))warn(['regex',rel,r.pattern,r.flags,p],`- ${rel}:${r.line} 正規表現 /${clip(r.pattern,80)}/${r.flags}：${p}`);
   }
  }catch{complete=false;}
 }
 if(!cut){
  try{
   const rels=f=>path.relative(worktree,f).split(path.sep).join('/');
   const r=importCycles(worktree,scripts,{reader,added:(f,line)=>isAdded(rels(f),line)});
   for(const {path:cycle,added:made} of r.cycles){
    const names=cycle.map(c=>rels(c.file)),shown=[...cycle.map(c=>`${rels(c.file)}:${c.line}`),names[0]].join(' → ');
    // The warning identity ignores line shifts, rotation and whether this scope added the edge; it retains the files of the path.
    warn(['cycle',...[...names].sort()],made?`- ${names[0]} import の循環（この変更で足したimportが載る。直すか、残す理由を書く）：${shown}`:`- ${names[0]} import の既存の循環（この変更で足したimportは載らない）：${shown}`);
   }
   cut=r.cut;
  }catch{complete=false;}
 }
 const lines=[];
 if(count)lines.push(`ASC review-run: 設計の警告（止めない。直すか、残す理由をPR本文の「設計の確認」に書く）${count>WARN_MAX?`。${count}件のうち${WARN_MAX}件`:''}:`,...items.map(item=>item.line));
 if(cut)lines.push(`ASC review-run: 設計の警告の検査を上限（${cut}）で打ち切った。以降は見ていない。止めない。`);
 if(missingScopes)lines.push(`ASC review-run: 設計の警告の検査で変更したscript ${missingScopes}件の行範囲を読めない。警告の消失は判定していない。止めない。`);
 lines.push(DESIGN_QUESTION);
 return {lines,items,complete:complete&&!cut&&!reader.incomplete&&count<=WARN_MAX};
}

/** A first check uses one scope. A re-check gives warnings for the remediation since its previous HEAD, and computes
 * the current full-PR observation for comparison. Both scopes share the same read/scan cache and total budget. */
export function designWarningScopes(worktree,base,previousHead,git,{now=Date.now,limits={}}={}){
 const lim={...DESIGN_LIMITS,...limits},started=now(),reader=scriptReader(worktree,{lim,now,started});
 const correction=previousHead?inspectScope(worktree,previousHead,git,{reader,exactBase:true}):null;
 const current=previousHead&&previousHead===base?correction:inspectScope(worktree,base,git,{reader});
 return {current,correction:correction??current};
}

/** The warnings for the changed code of a worktree over base, with the existing CLI output format. */
export function designWarnings(worktree,base,git,options={}){
 return designWarningScopes(worktree,base,null,git,options).current.lines;
}

/** A re-check describes the correction scope and compares observations from complete full-PR snapshots. A prior line
 * no longer observed is reported as a disappeared warning, not as proof of a correct fix or absence of all problems. */
export function compareDesignWarnings({correction,current,previous}){
 const lines=correction.lines.filter(line=>line!==DESIGN_QUESTION);
 if(!previous||!previous.complete||!current.complete||!correction.complete){
  lines.push('ASC review-run: 前回の設計警告との比較は未確認（機械記録が無い・検査が不完全・比較範囲が違う）。警告の消失は判定していない。');
  return lines;
 }
 // A stable key identifies the warning's meaning, not its particular line. Preserve the multiplicity of each key.
 const counts=new Map(),prior=new Map();
 for(const item of current.items)counts.set(item.key,(counts.get(item.key)??0)+1);
 for(const item of previous.items)(prior.get(item.key)??prior.set(item.key,[]).get(item.key)).push(item);
 for(const [key,items] of prior){
  const count=counts.get(key)??0;
  if(count>=items.length)continue;
  if(count===0){
   for(const item of items)lines.push(`- 前回の警告が現在の全変更の検査結果にない（消失、解消の判断はReviewer）：${item.line.slice(2)}`);
  }else{
   // When some identical warnings remain, a shifted line cannot show which old occurrence disappeared.
   lines.push(`- 同じ警告の観測数が減った（消失、解消の判断はReviewer）：消失${items.length-count}件（前回${items.length}件→今回${count}件。位置の対応は未確定。前回の例）：${items[0].line.slice(2)}`);
  }
 }
 return lines;
}
