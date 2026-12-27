#!/usr/bin/env node
/**
 * The branch graph: every branch point of every function, its arms, the control flow from one branch point to the next,
 * the implicit exception edges to catch and finally, and (when a measurement is given) which arms each test ran, from
 * V8's block coverage. Development only: scripts/ is not distributed. It builds on the function graph
 * (scripts/fn-test-graph.mjs): the same function nodes and IDs, the same roles, the same code graph core.
 *
 * Where it is read from:
 * - the control flow is ESLint's code path analysis (scripts/branch-cfg-facts.mjs), cached by the hash of each file;
 * - the function units and their names are fn-test-graph's (@babel/parser), joined by offset; a function on one side
 *   that the other does not have fails the build;
 * - the occurrences of branches, calls and reads of names are counted a second time from the Babel tree, and every one
 *   must be placed in the control flow (matched), or be a problem (exit 1 for extract, 2 for build), unless an
 *   exception comment above it (code-graph-allow / code-graph-gap with the occurrence check's name) says otherwise.
 *
 * IDs carry no line numbers: a branch is its function's ID, the kind of branch, the hash of its condition as written
 * and its order among the same in that function; an arm is the branch's ID and the arm's label.
 *   branch:src/x.mjs#outer/inner@if:1a2b3c4d          the first `if` with that condition in outer/inner
 *   branch:src/x.mjs#outer/inner@if:1a2b3c4d~2        the second one
 *   arm:src/x.mjs#outer/inner@if:1a2b3c4d/then        its then arm
 *
 * The edges are named no stronger than what is read:
 *   has_branch    the function has this branch point
 *   goes_to       the branch takes this arm whenever it is reached: the other arms are unreachable in the code path, or
 *                 the arm is a finally
 *   may_go_to     the branch may take this arm: the condition is not read (its value comes when the code runs)
 *   flows_to      after the function starts or the arm is taken, this is the next branch point, with nothing on the way
 *                 that may throw and no other fork
 *   may_flow_to   the same, where something on the way may throw (a call, a property read, await, ...) or forks
 *   may_throw_to  a throw may come here from the function or the arm (calls, property reads, await, yield, throw,
 *                 iteration): the catch or finally of the innermost try around it
 *   executed      (measured) V8 counted the arm's code at least once while the test ran
 *
 * Usage:
 *   node scripts/branch-cfg.mjs extract <repo>          the graph as a code graph extractor's output (stdout)
 *   node scripts/branch-cfg.mjs build [--root <repo>] [--measurement <file>] [--out <new dir>] [--no-cache] [--json]
 * Exit 0: no problem; 1: could not build (a node type not in the syntax table, a function the two parsers disagree on,
 * an occurrence not placed, for extract); 2: a problem (an occurrence not placed, a V8 range nothing explains, an arm V8
 * ran that the graph says is unreachable, a stale exception comment).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';
import {DatabaseSync} from 'node:sqlite';
import {allowances,inspect,merge,ordered,text as graphText} from '../src/code-graph.mjs';
import {extractFile} from './fn-test-graph-extract.mjs';
import {BuildError,DEFAULT_ROOT,extractorOutput as functionOutput,fileRoles,idOf,readMeasurement,roleSets,staticGraph,trackedFiles,usableRun} from './fn-test-graph.mjs';
import crypto from 'node:crypto';
import {eslintFacts} from './branch-cfg-facts.mjs';
import {BLOCKS_SCHEMA} from './fn-test-graph-measure.mjs';

const fail=message=>{throw new BuildError(`branch-cfg: ${message}`);};
const compare=(a,b)=>a<b?-1:a>b?1:0;
export const OCCURRENCE_CHECKS={branch:'branch-occurrence',call:'call-occurrence',reference:'reference-occurrence'};
/** What this graph does not answer. It goes with every report, so no edge is read as "no such path". */
export const OUTSIDE=[
 ['条件の値','条件の式は source のまま持つ。どの値でどちらへ進むかは、ESLint の code path が到達しないとする枝（return・throw・break の後、条件の無いループや while(true) を抜ける側）のほかは読まない。if(false) や字句の定数との比較で枝を決めることと、値の出どころ（引数・DB・要求・環境）の記録は、後の段で足す'],
 ['枝の呼ぶ関数','枝ごとの呼ぶ関数は持たない。呼び出しは code path の上に置いて数えるだけで、呼ぶ先の解決は後の段で足す（関数どうしの呼び出しの線は関数の試験グラフが持つ）'],
 ['確かめずに通れる枝','権限・削除・外部の変更の前にある分岐で、確かめずに通れる枝の報告は無い。条件の値と呼ぶ先が要るので、後の段で足す'],
 ['関数をまたぐ流れ','呼んだ関数の中の分岐と、呼び先から戻った後の続きは、この線にない（呼び出しの線は関数の試験グラフが持つ）。関数の外へ投げる例外の行き先（呼び側の catch）も持たない'],
 ['暗黙の例外の一部','呼び出し、property の読み、await、yield、throw、反復と分割代入だけを、投げ得る所とする。宣言の前の名前や無い名前を読む ReferenceError と、演算の中の型の変換（valueOf、toString）が投げる例外は線にしない'],
 ['経路の組合せ','枝と、分かれ目から分かれ目への流れだけを持つ。すべての経路の組合せは並べない'],
 ['V8 で見えない枝','else の無い if の入らない側、短絡で右を飛ばす側、ループを抜ける側、どの case にも当たらない側は、V8 の範囲として出ない。if・三項・短絡・optional chaining・既定値では、分かれ目の数から他の枝の数を引いて求め、条件が投げ得る時は求めない。V8 は周りと同じ回数の block を省くので、その block の始まりは突き合わせに出ない'],
 ['順番','並行に動く所（Promise、event、timer）の順番は、この線にない'],
];

// ---- The Babel side: the occurrences counted a second time, from the tree the function units come from.
const RUNTIME_TS=new Set(['TSAsExpression','TSSatisfiesExpression','TSNonNullExpression','TSTypeAssertion','TSInstantiationExpression','TSParameterProperty','TSEnumDeclaration','TSEnumBody','TSEnumMember','TSModuleDeclaration','TSModuleBlock','TSImportEqualsDeclaration','TSExternalModuleReference','TSExportAssignment']);
const SKIPPED_KEYS=new Set(['type','loc','leadingComments','trailingComments','innerComments','extra','start','end','range','typeAnnotation','returnType','typeParameters','superTypeParameters','typeArguments','implements','predicate']);
const LOGICAL=new Set(['&&=','||=','??=']);
const BABEL_BRANCH={IfStatement:'if',ConditionalExpression:'conditional',LogicalExpression:'logical',AssignmentPattern:'default',SwitchStatement:'switch',ForStatement:'for',ForInStatement:'for-in',ForOfStatement:'for-of',WhileStatement:'while',DoWhileStatement:'do-while',TryStatement:'try'};
const BABEL_CALL=new Set(['CallExpression','OptionalCallExpression','NewExpression','TaggedTemplateExpression','ImportExpression']);
/** Whether a Babel Identifier is read where it stands (not a declaration, a key, a label or a target of `=`). */
function babelRead(node,parent,key,grand){
 switch(parent.type){
  case 'MemberExpression':case 'OptionalMemberExpression':return key==='object'||parent.computed;
  case 'ObjectProperty':return key==='value'?grand?.type!=='ObjectPattern':parent.computed&&key==='key';
  case 'ObjectMethod':case 'ClassMethod':case 'ClassPrivateMethod':case 'ClassProperty':case 'ClassPrivateProperty':case 'ClassAccessorProperty':return key==='value'||(parent.computed&&key==='key');
  case 'VariableDeclarator':return key==='init';
  case 'FunctionDeclaration':case 'FunctionExpression':case 'ArrowFunctionExpression':return key==='body';
  case 'AssignmentExpression':return key==='right'||parent.operator!=='=';
  case 'AssignmentPattern':return key==='right';
  case 'ArrayPattern':case 'ObjectPattern':case 'RestElement':return false;
  case 'CatchClause':case 'LabeledStatement':case 'BreakStatement':case 'ContinueStatement':case 'MetaProperty':case 'PrivateName':return false;
  case 'ImportSpecifier':case 'ImportDefaultSpecifier':case 'ImportNamespaceSpecifier':case 'ImportAttribute':case 'ExportNamespaceSpecifier':case 'ExportDefaultSpecifier':return false;
  case 'ExportSpecifier':return key==='local'&&!grand?.source;
  case 'ClassDeclaration':case 'ClassExpression':return key==='superClass';
  case 'ForInStatement':case 'ForOfStatement':return key==='right';
  case 'TSParameterProperty':case 'TSEnumMember':case 'TSEnumDeclaration':case 'TSModuleDeclaration':case 'TSImportEqualsDeclaration':return false;
  default:return true;
 }
}
/** The occurrences in one top-level statement of a Babel tree, by class and offset. */
function babelOccurrences(statement,program,out){
 const walk=(node,parent,key,grand)=>{
  if(Array.isArray(node)){for(const item of node)walk(item,parent,key,grand);return;}
  if(!node||typeof node!=='object'||typeof node.type!=='string')return;
  if(node.type.startsWith('TS')&&!RUNTIME_TS.has(node.type))return;
  if(node.declare)return;
  let kind=BABEL_BRANCH[node.type]??null;
  if(node.type==='AssignmentExpression')kind=LOGICAL.has(node.operator)?'logical-assign':null;
  if(node.type==='LogicalExpression')kind='logical';
  if((node.type==='OptionalMemberExpression'||node.type==='OptionalCallExpression')&&node.optional)kind='optional';
  if(kind)out.branch.set(`${kind}:${node.start}:${node.end}`,{line:node.loc.start.line});
  if(BABEL_CALL.has(node.type))out.call.set(`${node.start}:${node.end}`,{line:node.loc.start.line});
  if(node.type==='Identifier'&&parent&&babelRead(node,parent,key,grand))out.reference.set(String(node.start),{line:node.loc.start.line,name:node.name});
  for(const k in node){
   if(SKIPPED_KEYS.has(k))continue;
   const value=node[k];
   if(value&&typeof value==='object')walk(value,node,k,parent);
  }
 };
 walk(statement,program,'body',null);
}

// ---- Joining the two sides, per file.
const idOfBranch=(fnName,file,kind,hash,n)=>`branch:${file}#${fnName}@${kind}:${hash}${n>1?`~${n}`:''}`;

/**
 * The branch part of one file: nodes, edges and the occurrence rows, from its facts (ESLint) and its record (Babel).
 */
export function fileBranches(rec,facts,babel){
 const file=rec.file,role=rec.role;
 const nodes=[],edges=[],rows=[],unread=[];
 const edge=(kind,from,to,line)=>edges.push({kind,from,to,file,line});
 // Every function code path is one Babel unit; class field initializers and static blocks belong to the unit around them.
 const byRange=new Map(rec.units.map((u,i)=>[`${u.start}:${u.end}`,i]));
 const unitOfPath=new Map(),matchedUnits=new Set([0]);
 const around=(start,end)=>{let best=0;rec.units.forEach((u,i)=>{if(i>0&&u.start<=start&&u.end>=end&&u.end-u.start<rec.units[best].end-rec.units[best].start)best=i;});return best;};
 for(const p of facts.paths){
  if(p.origin==='program'){unitOfPath.set(p.id,0);continue;}
  if(p.origin==='function'){
   const unit=byRange.get(`${p.start}:${p.end}`);
   if(unit===undefined||unit===0)fail(`${file}: 関数の code path（${p.start}〜${p.end}）に当たる関数の点が無い。二つの parser の読みが違う`);
   if(matchedUnits.has(unit))fail(`${file}: 関数の点 ${rec.ids[unit]} に code path が二つ当たる`);
   unitOfPath.set(p.id,unit);matchedUnits.add(unit);continue;
  }
  unitOfPath.set(p.id,around(p.start,p.end));
 }
 rec.units.forEach((u,i)=>{if(!matchedUnits.has(i))fail(`${file}: 関数の点 ${rec.ids[i]} に当たる code path が無い。二つの parser の読みが違う`);});
 const paths=new Map(facts.paths.map(p=>[p.id,p]));
 const segs=new Map();
 for(const p of facts.paths)for(const [id,reachable,next] of p.segments)segs.set(id,{id,reachable,next,path:p.id});
 const reachable=ids=>ids.some(id=>segs.get(id)?.reachable);

 // Branch IDs: by unit, kind and condition hash, in source order.
 const counts=new Map();
 const branches=facts.branches.map(b=>{
  const unit=unitOfPath.get(b.path),name=rec.units[unit].name;
  const key=`${unit}\0${b.kind}\0${b.hash}`,n=(counts.get(key)??0)+1;counts.set(key,n);
  const id=idOfBranch(name,file,b.kind,b.hash,n);
  return {...b,unit,id,arms:b.arms.map(a=>({...a,id:`arm:${id.slice('branch:'.length)}/${a.label}`,reachable:reachable(a.segments)}))};
 });
 const throwsInto=new Map();
 for(const b of branches){
  const unitId=rec.ids[b.unit];
  nodes.push({id:b.id,kind:'branch',file,line:b.line,props:{role,branch:b.kind,condition:b.condition,hash:b.hash,end_line:b.endLine}});
  edge('has_branch',unitId,b.id,b.line);
  const live=b.arms.filter(a=>a.reachable);
  for(const a of b.arms){
   nodes.push({id:a.id,kind:'arm',file,line:a.line,props:{role,label:a.label,reachable:a.reachable,implicit:a.implicit,end_line:a.endLine,...(a.condition===undefined?{}:{condition:a.condition})}});
   if(!a.reachable)continue;
   const certain=a.label==='finally'||(b.kind!=='try'&&live.length===1);
   edge(certain?'goes_to':'may_go_to',b.id,a.id,a.line);
  }
 }
 // ---- The flow from a start (the function, an arm) to the next branch points.
 const stops=new Map();
 const stopAt=(seg,b,entry=false)=>{if(!stops.has(seg))stops.set(seg,[]);stops.get(seg).push({b,entry});};
 for(const b of branches){
  for(const s of b.decision)stopAt(s,b);
  // A loop with no condition decides nothing: it stops where its body starts (each round), but not when its own enter
  // arm starts there.
  if(b.kind==='for'&&b.decision.length===0)for(const s of b.arms[0].segments)stopAt(s,b,true);
 }
 const catchEntries=new Set(branches.flatMap(b=>b.arms.filter(a=>a.label==='catch').flatMap(a=>a.segments)));
 const throwAt=new Map();
 for(const t of facts.throwables)for(const s of t.segments){if(!throwAt.has(s))throwAt.set(s,[]);throwAt.get(s).push(t);}
 // What may throw on the way to a branch point: in a segment passed, anything; in the segment the branch decides in,
 // anything but its condition and the nodes around the condition (they are evaluated after it: a call after its callee).
 const dirtyIn=(seg,b)=>(throwAt.get(seg)??[]).some(t=>!(b&&(t.own&&t.start===b.start||b.conditionStart!==null&&(t.start>=b.conditionStart&&t.end<=b.conditionEnd||t.start<=b.conditionStart&&t.end>=b.conditionEnd))));
 const flowFrom=(fromId,starts,own,line)=>{
  const seen=new Set(),out=new Map();
  const queue=starts.filter(s=>segs.get(s)?.reachable).map(s=>({s,dirty:false,first:true}));
  while(queue.length){
   const {s,dirty,first}=queue.shift();
   const key=`${s}\0${dirty}\0${first}`;
   if(seen.has(key))continue;
   seen.add(key);
   const here=(stops.get(s)??[]).filter(x=>!(first&&x.entry&&x.b===own)).map(x=>x.b);
   if(here.length){for(const b of here){const d=dirty||dirtyIn(s,b);out.set(b.id,(out.get(b.id)??true)&&d);}continue;}
   const nexts=(segs.get(s)?.next??[]).filter(n=>!catchEntries.has(n)&&segs.get(n)?.reachable);
   const d=dirty||dirtyIn(s,null)||nexts.length>1;
   for(const n of nexts)queue.push({s:n,dirty:d,first:false});
  }
  if(!flows.has(fromId))flows.set(fromId,{line,to:new Map()});
  const into=flows.get(fromId).to;
  for(const [to,dirty] of out)into.set(to,into.has(to)?into.get(to)&&dirty:dirty);
 };
 const flows=new Map();
 for(const p of facts.paths){
  const unit=unitOfPath.get(p.id),u=rec.units[unit];
  flowFrom(rec.ids[unit],[p.initial],null,u.line);
  // A class field initializer or a static block runs when the class is made or defined, not when the unit starts.
  if(p.origin!=='program'&&p.origin!=='function')for(const [to] of flows.get(rec.ids[unit])?.to??[])flows.get(rec.ids[unit]).to.set(to,true);
 }
 for(const b of branches)for(const a of b.arms)if(a.reachable)flowFrom(a.id,a.segments,b,a.line);
 reorderPatterns(flows,branches,facts.patterns);
 for(const [from,{line,to}] of [...flows].sort(([a],[b])=>compare(a,b)))for(const [target,dirty] of [...to].sort(([a],[b])=>compare(a,b)))edge(dirty?'may_flow_to':'flows_to',from,target,line);
 // ---- The implicit exception edges: each place that may throw, to the catch or finally of the innermost try around it.
 const triesByPath=new Map();
 for(const t of facts.tries){if(!triesByPath.has(t.path))triesByPath.set(t.path,[]);triesByPath.get(t.path).push(t);}
 const branchOfTry=new Map(branches.filter(b=>b.kind==='try').map(b=>[`${b.path}\0${b.start}`,b]));
 const inRange=(t,r)=>r&&t.start>=r[0]&&t.end<=r[1];
 const armsByPath=new Map();
 for(const b of branches)for(const a of b.arms)if(a.start!==null){if(!armsByPath.has(b.path))armsByPath.set(b.path,[]);armsByPath.get(b.path).push(a);}
 const throwEdges=new Map();
 for(const t of facts.throwables){
  if(!reachable(t.segments))continue;
  const around=(triesByPath.get(t.path)??[]).filter(x=>t.start>=x.start&&t.end<=x.end).sort((a,b)=>(a.end-a.start)-(b.end-b.start));
  let target=null;
  for(const x of around){
   const b=branchOfTry.get(`${x.path}\0${x.start}`);
   const arm=label=>b.arms.find(a=>a.label===label);
   if(inRange(t,x.block)){target=arm('catch')??arm('finally');break;}
   if(inRange(t,x.handler)&&x.finalizer){target=arm('finally');break;}
  }
  if(!target||!target.reachable)continue;
  const source=(armsByPath.get(t.path)??[]).filter(a=>a.reachable&&t.start>=a.start&&t.end<=a.end&&a.id!==target.id).sort((a,b)=>(a.end-a.start)-(b.end-b.start))[0];
  const from=source?.id??rec.ids[unitOfPath.get(t.path)];
  const key=`${from}\0${target.id}`;
  if(!throwEdges.has(key))throwEdges.set(key,{from,to:target.id,line:target.line});
  if(!throwsInto.has(target.id))throwsInto.set(target.id,new Set());
  throwsInto.get(target.id).add(t.cause);
 }
 for(const e of [...throwEdges.values()].sort((a,b)=>compare(a.from,b.from)||compare(a.to,b.to)))edge('may_throw_to',e.from,e.to,e.line);
 for(const n of nodes)if(throwsInto.has(n.id))n.props.throws=[...throwsInto.get(n.id)].sort().join(' ');
 // ---- Every occurrence, counted on both sides, placed in the flow.
 const eslintSide={branch:new Map(),call:new Map(),reference:new Map()};
 for(const b of branches)eslintSide.branch.set(`${b.kind}:${b.start}:${b.end}`,{line:b.line,placed:b.arms.every(a=>Array.isArray(a.segments)),node:b.id});
 for(const o of facts.occurrences){
  const key=o.class==='reference'?String(o.start):`${o.start}:${o.end}`;
  eslintSide[o.class].set(key,{line:o.line,placed:o.segments.length>0||!paths.get(o.path)?.segments.length,node:rec.ids[unitOfPath.get(o.path)],name:o.name});
 }
 for(const cls of Object.keys(eslintSide)){
  const keys=new Set([...eslintSide[cls].keys(),...babel[cls].keys()]);
  for(const key of [...keys].sort()){
   const e=eslintSide[cls].get(key),b=babel[cls].get(key);
   const line=(e??b).line;
   let status='matched',detail='';
   if(!e){status='problem';detail='Babel では数えたが、ESLint の code path に無い';}
   else if(!b){status='problem';detail='ESLint の code path にあるが、Babel では数えていない';}
   else if(!e.placed){status='problem';detail='code path のどの segment にも置けない';}
   rows.push({check:OCCURRENCE_CHECKS[cls],class:cls,file,line,key,node:e?.node??null,status,detail,name:e?.name??b?.name??null});
  }
 }
 return {nodes,edges,unread,rows,branches};
}

/**
 * ESLint walks a destructuring pattern before the value it takes apart (the id of a declarator before its init, the left
 * of an assignment before its right, the pattern of a default before the default), though the value runs first. For
 * each such place whose pattern holds branch points (defaults, computed keys), the two chains of branch points are put
 * back in the order they run: what came into the pattern's first branch points now comes into the value's; the value's
 * last arms go on to the pattern's first branch points (may: taking a value apart reads its properties); the pattern's
 * last arms go on where the value's went. Innermost first, so a pattern inside a pattern is in order when the outer one
 * is moved.
 */
export function reorderPatterns(flows,branches,patterns){
 const within=(b,[start,end])=>b.start>=start&&b.end<=end;
 const and=(map,key,dirty)=>map.set(key,map.has(key)?map.get(key)&&dirty:dirty);
 for(const site of [...patterns].sort((x,y)=>(x.pattern[1]-x.pattern[0])-(y.pattern[1]-y.pattern[0])||x.pattern[0]-y.pattern[0])){
  const inPath=branches.filter(b=>b.path===site.path);
  const a=inPath.filter(b=>within(b,site.pattern));
  const v=inPath.filter(b=>within(b,site.value)||(site.owner&&b.start===site.owner[0]&&b.end===site.owner[1]));
  if(!a.length||!v.length)continue;
  const aIds=new Set(a.map(b=>b.id)),vIds=new Set(v.map(b=>b.id));
  const aArms=a.flatMap(b=>b.arms.map(x=>x.id)),vArms=v.flatMap(b=>b.arms.map(x=>x.id));
  const inside=new Set([...aIds,...vIds,...aArms,...vArms]);
  // What came into the pattern from outside, and how the pattern's last arms went on to the value.
  const sources=[],patternFirst=new Set();
  for(const [from,f] of flows){
   if(inside.has(from))continue;
   let came=null;
   for(const [target,dirty] of [...f.to])if(aIds.has(target)){f.to.delete(target);patternFirst.add(target);came=came===null?dirty:came&&dirty;}
   if(came!==null)sources.push({f,dirty:came});
  }
  const valueFirst=new Map(),lastA=[];
  for(const id of aArms){
   const f=flows.get(id);
   if(!f)continue;
   let went=null;
   for(const [target,dirty] of [...f.to])if(vIds.has(target)){f.to.delete(target);and(valueFirst,target,dirty);went=went===null?dirty:went&&dirty;}
   if(went!==null)lastA.push({f,dirty:went});
  }
  // Where the value's last arms went out (nowhere at the end of the function).
  const out=new Map(),lastV=[];
  for(const id of vArms){
   const f=flows.get(id);
   if(!f||[...f.to.keys()].some(t=>vIds.has(t)))continue;
   for(const [target,dirty] of [...f.to])if(!inside.has(target)){f.to.delete(target);and(out,target,dirty);}
   lastV.push(f);
  }
  const valueDirty=[...valueFirst.values()].some(d=>d);
  for(const {f,dirty} of sources)for(const [target,d] of valueFirst)and(f.to,target,dirty||d||valueDirty);
  for(const f of lastV)for(const target of patternFirst)and(f.to,target,true);
  for(const {f,dirty} of lastA)for(const [target,d] of out)and(f.to,target,dirty||d);
 }
}

/** The exception comments (code-graph-allow / code-graph-gap) for the occurrence checks, applied to the rows. */
export function applyExceptions(root,rows,files){
 const names=new Set(Object.values(OCCURRENCE_CHECKS));
 const found=allowances(root,files).filter(a=>names.has(a.check));
 const findings=[];
 for(const a of found){
  if(!a.reason){findings.push({check:'malformed-exception',file:a.file,line:a.line,detail:'書き方が違う（code-graph-allow(検査の名前): 理由）'});continue;}
  if(a.known&&!/#\d+/.test(a.reason)){findings.push({check:'malformed-exception',file:a.file,line:a.line,detail:'分かっている抜けには、直す Issue の番号（#1 の形）が要る'});continue;}
  const hit=rows.filter(r=>r.check===a.check&&r.file===a.file&&r.line===a.target&&r.status==='problem');
  if(!hit.length){findings.push({check:'stale-exception',file:a.file,line:a.line,detail:`${a.check} の例外に当たる problem が無い（${a.target} 行目）。消す`});continue;}
  for(const r of hit){r.status=a.known?'known':'excluded';r.reason=a.reason;}
 }
 return findings;
}

/** The tally of each occurrence check, in the shape of the code graph's: matched + problem + known + excluded + unsure = subjects. */
export function tally(rows){
 return Object.values(OCCURRENCE_CHECKS).map(check=>{
  const mine=rows.filter(r=>r.check===check);
  const count=s=>mine.filter(r=>r.status===s).length;
  const t={check,subjects:mine.length,matched:count('matched'),problem:count('problem'),known:count('known'),excluded:count('excluded'),unsure:count('unsure')};
  if(t.matched+t.problem+t.known+t.excluded+t.unsure!==t.subjects)fail(`${check} の数が合わない`);
  return t;
 });
}

// ---- One file's two sides, cached by the hash of its text, the code that reads it and the tools, outside Git.
const HERE=path.dirname(fileURLToPath(import.meta.url));
export const CACHE_DIR='node_modules/.cache/asc-branch-cfg';
let toolKey=null;
function versionKey(){
 if(toolKey)return toolKey;
 const read=file=>{try{return fs.readFileSync(file,'utf8');}catch{return '';}};
 const modules=path.join(HERE,'..','node_modules');
 const parts=[...['branch-cfg.mjs','branch-cfg-facts.mjs','branch-cfg-syntax.mjs','fn-test-graph-extract.mjs'].map(f=>read(path.join(HERE,f))),
  read(path.join(modules,'eslint/package.json')),read(path.join(modules,'typescript-eslint/package.json')),read(path.join(modules,'@babel/parser/package.json')),process.version];
 toolKey=crypto.createHash('sha256').update(parts.join('\0')).digest('hex').slice(0,16);
 return toolKey;
}
/** The Babel side of one file (its function units and the occurrences counted there) and the ESLint side (its facts). */
function readFile(file,text,role){
 const occurrences={branch:new Map(),call:new Map(),reference:new Map()};
 const rec=extractFile(file,text,role,{onNode:(node,{parent})=>{if(parent?.type==='Program')babelOccurrences(node,parent,occurrences);}});
 const ids=rec.units.map((_,i)=>idOf(rec,i));
 return {units:rec.units.map(u=>({name:u.name,kind:u.kind,start:u.start,end:u.end,line:u.line,hash:u.hash})),ids,
  babel:Object.fromEntries(Object.entries(occurrences).map(([k,m])=>[k,[...m]])),facts:eslintFacts(file,text)};
}
/**
 * One file's two sides, from the cache when the same text was read by the same code and tools. cache: false reads every
 * file again; cacheDir: where the cache is (default CACHE_DIR under the root, which Git ignores).
 */
export function fileRecord(root,file,text,role,{cache=true,cacheDir=null,stats=null}={}){
 const key=crypto.createHash('sha256').update(`${versionKey()}\0${file}\0${role}\0${text}`).digest('hex');
 const dir=cacheDir??path.join(root,CACHE_DIR),hit=path.join(dir,`${key}.json`);
 let record=null;
 if(cache){try{record=JSON.parse(fs.readFileSync(hit,'utf8'));if(stats)stats.hits++;}catch{/* not cached */}}
 if(!record){
  record=readFile(file,text,role);
  if(stats)stats.misses++;
  if(cache){try{fs.mkdirSync(dir,{recursive:true});const tmp=`${hit}.${process.pid}.tmp`;fs.writeFileSync(tmp,JSON.stringify(record));fs.renameSync(tmp,hit);}catch{/* a cache that cannot be written only costs time */}}
 }
 return {rec:{file,role,units:record.units,ids:record.ids},facts:record.facts,babel:Object.fromEntries(Object.entries(record.babel).map(([k,list])=>[k,new Map(list)]))};
}

/** The branch graph of the repository: each code file's function units (Babel) and control flow (ESLint), joined. */
export function branchGraph(root,{files=trackedFiles(root),cache=true,cacheDir=null}={}){
 const {roleOf}=fileRoles(root,files);
 const {PARSED,CODE}=roleSets();
 const stats={hits:0,misses:0};
 const nodes=[],edges=[],unread=[],rows=[],perFile=new Map(),recs=new Map();
 for(const file of files){
  const role=roleOf.get(file);
  if(!PARSED.has(role)||!CODE.test(file))continue;
  const text=fs.readFileSync(path.join(root,file),'utf8');
  const {rec,facts,babel}=fileRecord(root,file,text,role,{cache,cacheDir,stats});
  recs.set(file,rec);
  const part=fileBranches(rec,facts,babel);
  for(const n of part.nodes)nodes.push(n);
  for(const e of part.edges)edges.push(e);
  for(const u of part.unread)unread.push(u);
  for(const r of part.rows)rows.push(r);
  perFile.set(file,{rec,branches:part.branches,facts,throwEdges:part.edges.filter(e=>e.kind==='may_throw_to')});
 }
 const exceptions=applyExceptions(root,rows,[...recs.keys()]);
 return {root,files,recs,nodes:nodes.sort((a,b)=>compare(a.id,b.id)),edges,unread,rows,exceptions,tally:tally(rows),perFile,stats};
}

/** The graph as one extractor's output. */
export function extractorOutput(result){
 const t=Object.fromEntries(result.tally.map(x=>[x.check,x]));
 const what={branch:'分かれ目の出現（Babel と ESLint で数え、code path に置いた）',call:'呼び出しの出現（Babel と ESLint で数え、code path に置いた）',reference:'名前を読む所（Babel と ESLint の scope で数え、code path に置いた）'};
 return {
  nodes:result.nodes,
  edges:result.edges.map(({kind,from,to,file,line})=>({kind,from,to,file,line})),
  unread:result.unread,
  coverage:Object.entries(OCCURRENCE_CHECKS).map(([cls,check])=>({what:what[cls],total:t[check].subjects,projected:t[check].matched})),
 };
}

// ---- The measured layer: which arms each test ran, from V8's block coverage (scripts/fn-test-graph-measure.mjs).
/** Branch kinds with two arms, one of which has no code of its own: its count is the branch's less the other's. */
const DERIVED=new Set(['if','conditional','logical','logical-assign','optional','default']);
/** The count V8 gives each position: that of the innermost range around it. Ranges nest; positions in any order. */
export function countsAt(ranges,positions){
 const sorted=[...ranges].sort((a,b)=>a[0]-b[0]||b[1]-a[1]);
 const order=[...new Set(positions)].sort((a,b)=>a-b),out=new Map(),stack=[];
 let i=0;
 for(const pos of order){
  while(i<sorted.length&&sorted[i][0]<=pos){while(stack.length&&stack.at(-1)[1]<=sorted[i][0])stack.pop();stack.push(sorted[i]);i++;}
  while(stack.length&&stack.at(-1)[1]<=pos)stack.pop();
  out.set(pos,stack.length?stack.at(-1)[2]:0);
 }
 return out;
}
/**
 * The executed edges (test → arm) of a measurement, and what V8 saw that the graph does not have:
 * - a block V8 counts (run or not) whose start no arm (and no statement V8 continues after) explains: a branch the graph
 *   lacks;
 * - an arm V8 ran that the graph says no flow reaches;
 * - a catch V8 ran that no exception edge goes to.
 * An arm with code of its own is measured (the count where it starts). One without (the missing else, the short side)
 * is the branch's count less the other arm's, only when the condition cannot throw; otherwise, and for a loop's exit and
 * a switch with no match, V8 does not show it.
 */
export function measuredArms(result,record){
 const edges=[],findings=[],runs=[];
 const seen=new Set();
 let checked=0;
 for(const run of record.runs){
  if(!usableRun(run)){findings.push({check:'unmeasured-run',node:run.test,file:run.file,line:1,status:'unsure',detail:'測れなかった run。この試験の枝の実測は無い。「通らない」と読まない'});continue;}
  if(!run.blocks){findings.push({check:'unmeasured-run',node:run.test,file:run.file,line:1,status:'unsure',detail:'block の範囲の記録が無い run（測り直す）'});continue;}
  let data;
  try{data=JSON.parse(fs.readFileSync(run.blocks,'utf8'));}catch(error){fail(`block の範囲を読めない: ${run.blocks}（${error.code??error.message}）`);}
  if(data?.schema!==BLOCKS_SCHEMA)fail(`block の範囲の schema が ${BLOCKS_SCHEMA} でない: ${run.blocks}`);
  const executed=new Map(run.executed);
  for(const [file,processes] of Object.entries(data.files).sort(([a],[b])=>compare(a,b))){
   const part=result.perFile.get(file);
   if(!part)continue;
   const {rec,branches,facts,throwEdges}=part;
   const measuredHash=executed.get(rec.ids[0]);
   if(measuredHash!==undefined&&measuredHash!==rec.units[0].hash){findings.push({check:'stale-measurement',node:rec.ids[0],file,line:1,status:'unsure',detail:`${run.test} が測った後に file が変わった。枝の実測を使わない。測り直す`});continue;}
   const windows=branches.flatMap(b=>b.arms.filter(a=>a.window).map(a=>a.window));
   const continued=new Set(facts.continuations);
   const positions=branches.flatMap(b=>[b.conditionStart??b.start,...b.arms.filter(a=>a.at!==null).map(a=>a.at)]);
   const total=new Map();
   for(const functions of processes){
    const ranges=functions.flat();
    const counts=countsAt(ranges,positions);
    for(const [pos,c] of counts)total.set(pos,(total.get(pos)??0)+c);
    // Every block V8 counts (not a function's own range), run or not, must start where an arm or a continuation of the
    // graph does: V8 found a branch there. (V8 leaves out a block whose count is its function's, so a block run as
    // often as the code around it is not seen here.)
    for(const fn of functions)for(const [start,end,count] of fn.slice(1)){
     checked++;
     if(continued.has(start)||windows.some(([a,b])=>start>=a&&start<=b))continue;
     const key=`${file}\0${start}\0${end}`;
     if(seen.has(key))continue;
     seen.add(key);
     const text=fs.readFileSync(path.join(result.root,file),'utf8');
     findings.push({check:'v8-unexplained-block',node:rec.ids[0],file,line:text.slice(0,start).split('\n').length,status:'problem',detail:`V8 が数える範囲（${start}〜${end}、${count} 回: ${JSON.stringify(text.slice(start,Math.min(end,start+40)))}）の始まりに当たる枝が無い。分岐を読み落としている`});
    }
   }
   const throwTargets=new Set(throwEdges.map(e=>e.to));
   for(const b of branches){
    const parent=total.get(b.conditionStart??b.start)??0;
    let explicit=0;
    const counted=[];
    for(const a of b.arms){
     if(a.at===null)continue;
     const c=total.get(a.at)??0;
     explicit+=c;
     counted.push(a);
     if(c<=0)continue;
     runs.push({test:run.test,arm:a.id,count:c,how:'measured'});
     edges.push({kind:'executed',from:run.test,to:a.id,file:rec.file,line:a.line});
     if(!a.reachable)findings.push({check:'v8-ran-unreachable-arm',node:a.id,file,line:a.line,status:'problem',detail:`${run.test} で V8 が ${c} 回通ったが、グラフはこの枝に流れが届かないとする`});
     if(a.label==='catch'&&!throwTargets.has(a.id))findings.push({check:'v8-catch-without-throw-edge',node:a.id,file,line:a.line,status:'problem',detail:`${run.test} で V8 が catch を通ったが、ここへの例外の線（may_throw_to）が無い`});
    }
    const implicit=b.arms.filter(a=>a.at===null);
    if(implicit.length!==1||!DERIVED.has(b.kind))continue;
    const throwsInCondition=b.conditionStart!==null&&facts.throwables.some(t=>t.start>=b.conditionStart&&t.end<=b.conditionEnd);
    if(throwsInCondition)continue;
    const c=parent-explicit;
    if(c<=0)continue;
    runs.push({test:run.test,arm:implicit[0].id,count:c,how:'derived'});
    edges.push({kind:'executed',from:run.test,to:implicit[0].id,file:rec.file,line:implicit[0].line});
   }
  }
 }
 const keyed=new Map(edges.map(e=>[`${e.from}\0${e.to}`,e]));
 // Nothing compared is not "everything explained".
 if(checked===0)findings.push({check:'v8-nothing-compared',node:null,file:'.',line:1,status:'unsure',detail:'突き合わせた V8 の block の範囲が 0 件（対象なし。合格ではない）'});
 return {edges:[...keyed.values()].sort((a,b)=>compare(a.from,b.from)||compare(a.to,b.to)),findings,runs,checked};
}

const problems=result=>[...result.rows.filter(r=>r.status==='problem'),...result.exceptions];

/** Arms by what the measurement says of them: run, not run, or not shown by V8; and branches tried on one side only. */
export function armReport(result,measured){
 const ran=new Set(measured.edges.map(e=>e.to));
 const arms=[],oneSided=[];
 for(const {rec,branches} of result.perFile.values())for(const b of branches){
  if(!['source','entry'].includes(rec.role))continue;
  const live=b.arms.filter(a=>a.reachable);
  const visible=a=>a.at!==null||(DERIVED.has(b.kind)&&b.arms.filter(x=>x.at===null).length===1);
  for(const a of live)arms.push({arm:a.id,branch:b.id,file:rec.file,line:a.line,condition:b.condition,state:ran.has(a.id)?'run':visible(a)?'not-run':'unseen'});
  const runArms=live.filter(a=>ran.has(a.id));
  if(live.length>=2&&runArms.length>=1&&live.some(a=>!ran.has(a.id)&&visible(a)))oneSided.push({branch:b.id,file:rec.file,line:b.line,condition:b.condition,run:runArms.map(a=>a.label),notRun:live.filter(a=>!ran.has(a.id)&&visible(a)).map(a=>a.label)});
 }
 return {arms,oneSided};
}

/** Writes the graph into the code graph's SQLite and JSON (a new directory outside the repository). */
export function write(root,result,measured,outputDir){
 const dir=outputDir??fs.mkdtempSync(path.join(os.tmpdir(),'asc-branch-cfg-'));
 if(outputDir){if(fs.existsSync(outputDir))fail(`--out には新しい directory を指定する: ${outputDir}`);fs.mkdirSync(outputDir,{recursive:true});}
 const real=fs.realpathSync(dir),rootReal=fs.realpathSync(root);
 if(real===rootReal||real.startsWith(rootReal+path.sep))fail(`結果は repo の外に書く: ${dir}`);
 const output=extractorOutput(result);
 output.edges.push(...measured.edges);
 // The function nodes the branches hang from are the function graph's: merged in, as the code graph does.
 const merged=merge([functionOutput(staticGraph(root,{files:result.files})),output]);
 for(const e of merged.edges)if(e.kind==='executed')e.origin='measured';
 const sqlite=path.join(dir,'branch-cfg.sqlite');
 const inspected=inspect(merged,[],sqlite);
 const db=new DatabaseSync(sqlite);
 try{
  db.exec(`
   CREATE TABLE br_occurrences ("check" TEXT, file TEXT, line INTEGER, key TEXT, node TEXT, name TEXT, status TEXT, detail TEXT, reason TEXT);
   CREATE TABLE br_tally ("check" TEXT PRIMARY KEY, subjects INTEGER, matched INTEGER, problem INTEGER, known INTEGER, excluded INTEGER, unsure INTEGER) WITHOUT ROWID;
   CREATE TABLE br_findings ("check" TEXT, node TEXT, file TEXT, line INTEGER, status TEXT, detail TEXT);
   CREATE TABLE br_arm_runs (test TEXT, arm TEXT, count INTEGER, how TEXT);
   CREATE TABLE br_outside (topic TEXT PRIMARY KEY, reason TEXT) WITHOUT ROWID;`);
  const tx=(sql,rows,f)=>{const st=db.prepare(sql);db.exec('BEGIN');for(const r of rows)st.run(...f(r));db.exec('COMMIT');};
  tx('INSERT INTO br_occurrences VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',result.rows,r=>[r.check,r.file,r.line,r.key,r.node,r.name,r.status,r.detail,r.reason??null]);
  tx('INSERT INTO br_tally VALUES (?, ?, ?, ?, ?, ?, ?)',result.tally,t=>[t.check,t.subjects,t.matched,t.problem,t.known,t.excluded,t.unsure]);
  tx('INSERT INTO br_findings VALUES (?, ?, ?, ?, ?, ?)',[...result.exceptions.map(f=>({...f,node:null,status:'problem'})),...measured.findings],f=>[f.check,f.node,f.file,f.line,f.status,f.detail]);
  tx('INSERT INTO br_arm_runs VALUES (?, ?, ?, ?)',measured.runs,r=>[r.test,r.arm,r.count,r.how]);
  tx('INSERT INTO br_outside VALUES (?, ?)',OUTSIDE,o=>o);
 }finally{db.close();}
 fs.writeFileSync(path.join(dir,'branch-cfg.json'),graphText(merged,inspected));
 return {dir,sqlite,inspected};
}

export function report(result,measured,{seconds=null,written=null,memory=null}={}){
 const lines=[];
 const count=(list,key)=>Object.entries(Object.groupBy(list,key)).map(([k,v])=>`${k} ${v.length}`).join('、');
 lines.push('分岐のグラフ',`点: ${count(result.nodes,n=>n.kind)}`,`線: ${count([...result.edges,...measured.edges],e=>e.kind)}`);
 lines.push('',`## 出現の数え上げ（Babel と ESLint の両方で数え、code path に置く。matched + problem + known + excluded + unsure = subjects）`);
 for(const t of result.tally)lines.push(`- ${t.check}: subjects ${t.subjects}、matched ${t.matched}、problem ${t.problem}、known ${t.known}、excluded ${t.excluded}、unsure ${t.unsure}`);
 const wrong=[...result.rows.filter(r=>r.status==='problem'),...result.exceptions];
 for(const r of wrong.slice(0,50))lines.push(`- ✖ ${r.check} ${r.file}:${r.line} ${r.detail}`);
 const measuredAny=measured.runs.length>0||measured.findings.length>0;
 if(!measuredAny)lines.push('','## 試験が通った枝: 未測定（--measurement が無い。測っていないことを「通らない」と読まない）');
 else{
  const {arms,oneSided}=armReport(result,measured);
  const by=s=>arms.filter(a=>a.state===s);
  lines.push('',`## ソースの枝（到達する枝 ${arms.length}）: 通った ${by('run').length}、通らなかった ${by('not-run').length}、V8 で見えない ${by('unseen').length}`);
  lines.push(`### どの試験も通らなかった枝（${by('not-run').length} 件。上から 100 件）`,...by('not-run').slice(0,100).map(a=>`- ${a.file}:${a.line} ${a.arm}（条件: ${a.condition}）`));
  lines.push(`### 片側の枝だけを試験が通った分岐（${oneSided.length} 件。上から 100 件）`,...oneSided.slice(0,100).map(b=>`- ${b.file}:${b.line} ${b.branch}（条件: ${b.condition}）: 通った ${b.run.join('・')}、通らない ${b.notRun.join('・')}`));
  const f=s=>measured.findings.filter(x=>x.status===s);
  lines.push('',`## V8 との突き合わせ（V8 が数える block の範囲 ${measured.checked} 件）: problem ${f('problem').length}、unsure ${f('unsure').length}`,...[...f('problem'),...f('unsure')].slice(0,50).map(x=>`- ${x.status==='problem'?'✖ ':''}[${x.status}] ${x.check} ${x.file}:${x.line} ${x.detail}`));
 }
 lines.push('','## このグラフで見えない物（候補が 0 件でも「漏れなし」と読まない）',...OUTSIDE.map(([k,v])=>`- ${k}: ${v}`));
 if(seconds!==null)lines.push('',`作る時間: ${seconds.toFixed(2)} 秒（cache: 当たり ${result.stats.hits}、読み直し ${result.stats.misses}）${memory?`、最大の常駐メモリ ${memory} MB`:''}`);
 if(written)lines.push(`結果: ${written.sqlite}、${path.join(written.dir,'branch-cfg.json')}`);
 return lines.join('\n')+'\n';
}

function parseArgs(argv){
 const o={root:DEFAULT_ROOT,measurement:null,out:null,cache:true,json:false};
 for(let i=0;i<argv.length;i++){
  const a=argv[i],value=()=>{if(i+1>=argv.length)fail(`${a} に値が要る`);return argv[++i];};
  if(a==='--root')o.root=path.resolve(value());
  else if(a==='--measurement')o.measurement=path.resolve(value());
  else if(a==='--out')o.out=path.resolve(value());
  else if(a==='--no-cache')o.cache=false;
  else if(a==='--json')o.json=true;
  else fail(`知らない引数: ${a}`);
 }
 return o;
}

export async function main(argv){
 const [command,...rest]=argv;
 if(command==='extract'){
  const root=path.resolve(rest[0]??DEFAULT_ROOT);
  const result=branchGraph(root);
  const wrong=problems(result);
  if(wrong.length)fail(`置けない出現・誤った例外が ${wrong.length} 件ある:\n${wrong.slice(0,20).map(r=>`- ${r.check} ${r.file}:${r.line} ${r.detail}`).join('\n')}`);
  process.stdout.write(JSON.stringify(ordered(extractorOutput(result))));
  return 0;
 }
 if(command!=='build')fail('使い方: extract <repo> | build [--root <repo>] [--measurement <file>] [--out <new dir>] [--no-cache] [--json]');
 const o=parseArgs(rest);
 const started=performance.now();
 const result=branchGraph(o.root,{cache:o.cache});
 const measured=o.measurement?measuredArms(result,readMeasurement(o.measurement)):{edges:[],findings:[],runs:[],checked:0};
 const seconds=(performance.now()-started)/1000;
 const memory=Math.round(process.resourceUsage().maxRSS/1024);
 const written=write(o.root,result,measured,o.out);
 if(o.json)process.stdout.write(JSON.stringify({tally:result.tally,findings:measured.findings,exceptions:result.exceptions,seconds,memory_mb:memory,cache:result.stats,sqlite:written.sqlite},null,1)+'\n');
 else process.stdout.write(report(result,measured,{seconds,written,memory}));
 const graphProblems=written.inspected.findings.filter(f=>f.status==='problem');
 if(graphProblems.length)process.stdout.write(`✖ コードグラフの検査の problem ${graphProblems.length} 件:\n${graphProblems.slice(0,20).map(f=>`- ${f.check} ${f.node}: ${f.detail}`).join('\n')}\n`);
 return problems(result).length||measured.findings.some(f=>f.status==='problem')||graphProblems.length?2:0;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(fs.realpathSync(process.argv[1])).href){
 main(process.argv.slice(2)).then(code=>{process.exitCode=code;},error=>{
  process.stderr.write(`${error instanceof BuildError?error.message:error.stack}\n`);process.exitCode=1;
 });
}
