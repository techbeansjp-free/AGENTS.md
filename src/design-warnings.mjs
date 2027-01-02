/**
 * #2348: the exit side of the design questions. review-run --pre-commit names, as warnings that stop nothing, two kinds
 * of problem a machine finds in the changed code of a JavaScript/TypeScript project, each with its place:
 * - a regular expression whose time can grow with the square (or worse) of the input: a quantified token at the start of
 *   an unanchored pattern that something after it can reject (every start position reads the run again), and a
 *   quantified group that holds a quantifier with no fixed token between the repeats (nested quantifiers);
 * - a cycle of relative imports through a changed file, once per cycle, with its path, and whether an import the change
 *   added is on it.
 * The bundled Babel and regexpp parsers recognize JavaScript/TypeScript source and regular expression syntax. The
 * heuristic reads regular expression literals and RegExp('...') on added lines, and relative import/export specifiers. It may miss
 * kinds (overlapping alternatives, a quantified class that overlaps its separator, as (?:\w+\w)+) and may warn on a
 * pattern only ever run on short strings; the warning says what it saw and the writer decides. A form it cannot tell is
 * warned of (a warning stops nothing).
 * Each file is read and parsed once, one import graph is built, and its strongly connected components found. File,
 * byte and elapsed-time bounds stop further inspection; a parser failure or unknown syntax makes the result incomplete.
 */
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import path from 'node:path';
import {isCodePath,TEST_PATH} from './guidance-section.mjs';
import {hunkSpans} from './review-context.mjs';
import {DIFF_SUBMODULES} from './source-limits.mjs';

// Node >=22.13 can load this synchronous ESM bundle on demand. Ordinary CLI commands do not load parsers.
const requireParser=createRequire(import.meta.url);

export const SCRIPT_PATH=/\.(?:[cm]?[jt]sx?)$/i;
export const WARN_MAX=10;
const FILE_MAX=2_000_000;
/** The bounds of one check: files read, bytes read, milliseconds. */
export const DESIGN_LIMITS=Object.freeze({files:5000,bytes:50_000_000,ms:20_000});
/** Extract literal expressions from established syntax trees. Unsupported or erroneous source is an incomplete
 * observation. With no filename, callers inspecting standalone snippets may use either JS or TS syntax. */
export function scanScript(source,file){
 const text=String(source),regexes=[],imports=[];
 const parsers=file?[(/\.[cm]?tsx?$/i.test(file)?'babel-ts':'babel')]:['babel','babel-ts'];
 let ast=null;
 for(const parser of parsers){
  try{const {scriptParsers}=requireParser('../vendor/design-parser.mjs');const candidate=scriptParsers[parser].parse(text,{filepath:file});ast=candidate;if(!candidate.errors.length)break;}catch{/* try the other syntax when the caller supplied no filename */}
 }
 if(!ast)return {code:text,regexes,imports,complete:false,importsComplete:false};
 let complete=ast.errors.length===0;
 // #2640 (CodeRabbit): whether every import was read, apart from the regular expressions (a RegExp with flags that are not
 // a literal leaves the imports read); an import whose specifier is not a literal is not read
 let importsComplete=complete;
 // Git hunks number LF-delimited physical lines. Babel also counts CR, U+2028 and U+2029 as line breaks.
 // Its UTF-16 offsets refer to the original source, so map those offsets to Git lines for both checks.
 const lineStarts=[0];
 for(let i=text.indexOf('\n');i!==-1;i=text.indexOf('\n',i+1))lineStarts.push(i+1);
 const lineAt=offset=>{
  if(!Number.isInteger(offset)||offset<0||offset>=text.length){complete=false;return null;}
  let lo=0,hi=lineStarts.length;
  while(lo<hi){
   const mid=Math.floor((lo+hi)/2);
   if(lineStarts[mid]<=offset)lo=mid+1;else hi=mid;
  }
  return lo;
 };
 const recordImport=(node,spec)=>{
  if(typeof spec!=='string'||!/^\.{1,2}\/[^\n]+$/.test(spec))return;
  const line=lineAt(node.start);
  if(line!==null)imports.push({spec,line});else importsComplete=false;
 };
 const recordRegex=(node,pattern,flags)=>{
  const line=lineAt(node.start),endLine=lineAt(node.end-1);
  if(line!==null&&endLine!==null)regexes.push({line,endLine,pattern,flags});
 };
 const stack=[ast.program];
 while(stack.length){
  const node=stack.pop();
  if(node.type==='RegExpLiteral')recordRegex(node,node.pattern,node.flags);
  if((node.type==='CallExpression'||node.type==='NewExpression')&&node.callee.type==='Identifier'&&node.callee.name==='RegExp'){
   const [pattern,flags]=node.arguments;
   if(pattern?.type==='StringLiteral'){
    if(!flags||flags.type==='StringLiteral')recordRegex(node,pattern.value,flags?.value??'');
    else complete=false;
   }
  }
  const source=node.type==='TSImportType'?node.argument:node.source; // Babel 7 records a type import's literal in argument.
  if(['ImportDeclaration','ExportNamedDeclaration','ExportAllDeclaration','ImportExpression','TSImportType'].includes(node.type)&&source?.type==='StringLiteral')recordImport(node,source.value);
  if(node.type==='CallExpression'&&node.callee.type==='Import'&&node.arguments[0]?.type==='StringLiteral')recordImport(node,node.arguments[0].value);
  if(node.type==='ImportExpression'&&source?.type!=='StringLiteral'||node.type==='CallExpression'&&node.callee.type==='Import'&&node.arguments[0]?.type!=='StringLiteral')importsComplete=false;
  // AST edges only, excluding comment attachments and position metadata. Iterative to bound the JS call stack.
  const children=[];
  for(const [name,value] of Object.entries(node)){
   if(name==='loc'||name.endsWith('Comments'))continue;
   if(Array.isArray(value)){for(const child of value)if(child?.type)children.push(child);}
   else if(value?.type)children.push(value);
  }
  for(let i=children.length-1;i>=0;i--)stack.push(children[i]);
 }
 let at=0;const code=[];
 for(const comment of ast.comments){
  const start=comment.range?.[0]??comment.start,end=comment.range?.[1]??comment.end;
  code.push(text.slice(at,start),text.slice(start,end).replace(/[^\n\r]/g,' '));at=end;
 }
 code.push(text.slice(at));
 return {code:code.join(''),regexes,imports,complete,importsComplete};
}

let regexParser;
// Adapt the grammar's nodes to the warning heuristic's sequences. No pattern is executed.
function patternTree(pattern,flags){
 if(!regexParser){const {RegExpParser}=requireParser('../vendor/design-parser.mjs');regexParser=new RegExpParser({ecmaVersion:2024});}
 const parsedFlags=regexParser.parseFlags(flags);
 const tree=regexParser.parsePattern(pattern,0,pattern.length,parsedFlags);
 const alt=node=>({alts:node.alternatives.map(a=>({items:a.elements.map(item)}))});
 const atom=node=>{
  if(node.type==='Assertion'){
   if(node.alternatives)return {kind:node.kind==='lookahead'?'ahead':'behind',alt:alt(node),negative:node.negate};
   return {kind:'anchor',text:node.raw};
  }
  if(node.alternatives)return {kind:'group',alt:alt(node)};
  return {kind:'char',text:node.raw,wide:node.raw==='.'||node.negate===true,node};
 };
 const item=node=>({atom:atom(node.type==='Quantifier'?node.element:node),q:node.type==='Quantifier'?{min:node.min,max:node.max}:null,from:node.start,to:node.end});
 return alt(tree);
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
 if(a.kind==='anchor'&&a.text==='\\b')return n?.kind==='char'&&n.text==='\\w'&&(next.q?.min??1)>0;
 if(a.kind==='behind'&&a.negative&&a.alt.alts.length===1&&a.alt.alts[0].items.length===1){
  const only=a.alt.alts[0].items[0];return !only.q&&only.atom.kind==='char'&&n?.kind==='char'&&only.atom.text===n.text&&(next.q?.min??1)>0;
 }
 return false;
};
const zeroWidth=it=>it.atom.kind==='anchor'||it.atom.kind==='ahead'||it.atom.kind==='behind';
// ^ without m is not read past: a group each alternative of which is fixed or matches a token ((?:^|\/)[^/]*) fixes it.
const canBeEmpty=(it,multiline)=>!(it.atom.kind==='anchor'&&it.atom.text==='^'&&!multiline)&&(zeroWidth(it)||Boolean(it.q&&it.q.min===0)
 ||it.atom.kind==='group'&&it.atom.alt.alts.some(a=>a.items.every(x=>canBeEmpty(x,multiline))));
// A start-anchor alternative may be paired with a separator the following run can itself match. Only a known
// exclusion of that literal from the run (e.g. a negated class) proves separation. Other forms remain conservative.
const excludesCharacter=(node,value,ignoreCase)=>{
 if(ignoreCase)return false;
 if(node.type==='Character')return node.value!==value;
 if(node.type==='CharacterSet'&&['space','digit','word'].includes(node.kind)){
  const char=String.fromCodePoint(value);
  const contains=node.kind==='space'?/^\s$/u.test(char):node.kind==='digit'?/^\d$/u.test(char):/^\w$/u.test(char);
  return node.negate?contains:!contains;
 }
 if(node.type==='CharacterClass'&&node.elements.every(e=>e.type==='Character'||e.type==='CharacterClassRange')){
  const contains=node.elements.some(e=>e.type==='Character'?e.value===value:e.min.value<=value&&value<=e.max.value);
  return node.negate?contains:!contains;
 }
 return false;
};
function overlappingStart(it,next,multiline,ignoreCase){
 if(multiline||it.atom.kind!=='group'||!next?.atom.node||!unbounded(next.q))return false;
 const alts=it.atom.alt.alts;
 if(!alts.some(a=>a.items.length===1&&a.items[0].atom.text==='^'))return false;
 return alts.some(a=>a.items.length===1&&!a.items[0].q&&a.items[0].atom.node?.type==='Character'&&
  !excludesCharacter(next.atom.node,a.items[0].atom.node.value,ignoreCase));
}
/** The first unbounded run a search may start at any position, read past the items that can match nothing (also inside
 * a group), when something after it can reject the match; null when a fixed token or a start fixesStart can tell comes first. */
function leading(items,after,multiline,ignoreCase){
 // after[k]: something after item k can reject the match; found once from the right (no copy of the rest per item).
 const rest=new Array(items.length);let later=after;
 for(let k=items.length-1;k>=0;k--){rest[k]=later;later=later||mandatory(items[k]);}
 for(let k=0;k<items.length;k++){
  const it=items[k],followed=()=>rest[k];
  if(fixesStart(it,items[k+1],multiline))return null;
  if(unbounded(it.q))return followed()?it:null;
  if(it.atom.kind==='group'){const f=followed();for(const s of it.atom.alt.alts){const r=leading(s.items,f,multiline,ignoreCase);if(r)return r;}}
  // A lookahead reads on from each position too ((?=.*\d).{8,}); what follows inside it is all that can reject it.
  if(it.atom.kind==='ahead')for(const s of it.atom.alt.alts){const r=leading(s.items,false,multiline,ignoreCase);if(r)return r;}
  if(!canBeEmpty(it,multiline)&&!overlappingStart(it,items[k+1],multiline,ignoreCase))return null;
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
function inspectRegex(pattern,flags){
 if(pattern.length>PATTERN_MAX)return {problems:[`${PATTERN_MAX}文字を超えるため検査していない`],complete:false};
 let top;
 try{top=patternTree(pattern,flags);}catch{
  // regexpp can retain unfinished character-set expression nodes after a parse
  // error. Release the failed parser; successful parses may still reuse one.
  regexParser=undefined;
  return {problems:['正規表現の構文を解析できないため検査していない'],complete:false};
 }
 const problems=[];
 for(const it of nested(top))problems.push(`入れ子の量指定子\`${clip(pattern.slice(it.from,it.to))}\`は、繰り返しの区切りが無く、指数か二乗の時間になり得る`);
 if(!flags.includes('y')){
  const lead=top.alts.map(s=>leading(s.items,false,flags.includes('m'),flags.includes('i'))).find(Boolean);
  if(lead)problems.push(`先頭の\`${clip(pattern.slice(lead.from,lead.to))}\`を開始位置ごとに読み直し、入力長の二乗の時間になり得る（先頭をmの無い^で固定するか、(?<![…])で同じ文字の続きを除くか、1回の走査にする）`);
 }
 return {problems,complete:true};
}
export function regexProblems(pattern,flags=''){
 try{return inspectRegex(pattern,flags).problems;}catch{return ['正規表現の構文を解析できないため検査していない'];}
}

/** Relative specifiers of import/export declarations, dynamic imports and TypeScript import types, with their lines. */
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
 const timeExceeded=()=>{if(!cut&&now()-started>lim.ms)cut=cutReason('ms',lim);return Boolean(cut);};
 const get=file=>{
  if(timeExceeded())return null;
  if(cache.has(file))return cache.get(file);
  if(files>=lim.files){cut=cutReason('files',lim);return null;}
  files++;
  const text=safe(file)?read(file):null;
  let scanned=null;
  if(text!==null){
   bytes+=Buffer.byteLength(text,'utf8');
   if(bytes>lim.bytes){cut=cutReason('bytes',lim);return null;}
   try{scanned=scanScript(text,file);if(!scanned.complete)markIncomplete();}catch{/* a warning scan never prevents review */}
   if(timeExceeded())return null;
  }
  if(scanned===null)markIncomplete();
  cache.set(file,scanned);
  return scanned;
 };
 return {get,safe,markIncomplete,timeExceeded,get incomplete(){return incomplete;},get cut(){return cut;}};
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
export const DESIGN_QUESTION='ASC review-run: 書く前の設計の問い（責務の層・境界、確立した方法、共通化、依存の向きと循環、securityの境界、足す操作・AIの呼出しのログ）への答えを1行ずつ、PR本文の「設計の確認」に書き、commitの後のreview-runに --uncertain \'設計: <問い>: <答え>\' で渡す（警告を残すなら、その理由も同じく渡す）。';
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
  const diff=git(worktree,['-c','core.quotePath=false','diff',DIFF_SUBMODULES,'-U0','--no-color','--no-ext-diff','--no-textconv','--src-prefix=a/','--dst-prefix=b/','--find-renames','--diff-filter=AMR',from,'--']);
  changed=changedPaths(git(worktree,['diff',DIFF_SUBMODULES,'--no-color','--no-ext-diff','--no-textconv','--find-renames','--diff-filter=AMR','--name-status','-z',from,'--']));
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
 const warn=(parts,line)=>{
  count++;
  if(items.length<WARN_MAX)items.push({key:warningKey(parts),line:line.replace(/\r/g,'\\r').replace(/\n/g,'\\n').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029')});
 };
 const isAdded=(rel,line,endLine=line)=>{
  const l=added.get(rel);if(l==='all')return true;if(!l)return false;
  let lo=0,hi=l.length-1;while(lo<=hi){const m=(lo+hi)>>1;if(l[m][1]<line)lo=m+1;else if(l[m][0]>endLine)hi=m-1;else return true;}
  return false;
 };
 for(const rel of code.filter(f=>SCRIPT_PATH.test(f))){
  const abs=path.join(worktree,rel),scanned=reader.get(abs);
  if(reader.cut){cut=reader.cut;break;}
  if(scanned===null){complete=false;continue;}
  scripts.push(abs);
  try{
   for(const r of scanned.regexes){
    if(reader.timeExceeded()){cut=reader.cut;break;}
    if(!isAdded(rel,r.line,r.endLine))continue;
    const observation=inspectRegex(r.pattern,r.flags);
    if(!observation.complete)complete=false;
    for(const p of observation.problems)warn(['regex',rel,r.pattern,r.flags,p],`- ${rel}:${r.line} 正規表現 /${clip(r.pattern,80)}/${r.flags}：${p}`);
   }
   if(reader.timeExceeded())cut=reader.cut;
  }catch{complete=false;reader.markIncomplete();}
  if(cut)break;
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
 if(!cut&&reader.incomplete)lines.push('ASC review-run: 設計の警告の検査で読取り・構文解析できないscriptがある。警告の消失は判定していない。止めない。');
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
