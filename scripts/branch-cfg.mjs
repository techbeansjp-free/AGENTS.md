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
 *   def:src/x.mjs#outer/inner@limit~2                 the second definition of the name limit in outer/inner
 * A def node is made only for a definition some condition reads. A branch has inputs (what its condition reads: param,
 * import, function, literal, call, local, capture, global, unknown) and value (the lexical constant, or ''); an arm has
 * calls (how each call in its own code is written) and ops (the operations of the label set among them).
 *
 * The edges are named no stronger than what is read:
 *   has_branch    the function has this branch point
 *   goes_to       the branch takes this arm whenever it is reached: the other arms are unreachable in the code path, the
 *                 arm is a finally, or the condition is a lexical constant of the function that selects this arm (the
 *                 branch's value; the arms it does not take get no edge and taken: false)
 *   may_go_to     the branch may take this arm: the condition is not a lexical constant (its value comes when the code
 *                 runs)
 *   reads_def     the condition reads a name whose value can only be this definition's (a const, a let or parameter never
 *                 written again, an import, a function name)
 *   may_read_def  the condition reads a name whose value may be this definition's (one of several writes, a var)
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
import {spawnSync} from 'node:child_process';
import {ISOLATED_GIT_ARGS,isolatedGitEnv} from '../src/source-limits.mjs';
import {eslintFacts} from './branch-cfg-facts.mjs';
import {BLOCKS_SCHEMA} from './fn-test-graph-measure.mjs';

const fail=message=>{throw new BuildError(`branch-cfg: ${message}`);};
const compare=(a,b)=>a<b?-1:a>b?1:0;
export const OCCURRENCE_CHECKS={branch:'branch-occurrence',call:'call-occurrence',reference:'reference-occurrence',read:'condition-read'};
/** The operations of the label set (scripts/branch-cfg-values.mjs): counted on the ESLint side, matched or unsure. */
export const OPERATION_CHECK='sensitive-operation';
export const CHECKS=[...Object.values(OCCURRENCE_CHECKS),OPERATION_CHECK];
/** What this graph does not answer. It goes with every report, so no edge is read as "no such path". */
export const OUTSIDE=[
 ['条件の値','一部：条件が読む名前は、同じ関数の定義（引数・import・関数や class の名前・字句の値・呼び出しの結果・その他の値）か、外の関数の定義（capture）か、言語が決める名前（global）か、宣言の無い名前（unknown）かまで結ぶ。定義から先はたどらない。値で枝を決めるのは、字句の値と、同じ関数の const で値が字句のものだけ（let・var・引数・外の関数の const・object は決めない）。値で進まない枝の先にある分岐は決めない。値の出どころのうち DB・要求・環境・file は読まない'],
 ['枝の呼ぶ関数','一部：枝ごとに、その枝のコードにある呼び出しの書き方（呼ぶ式の source）を持つ。呼ぶ先の関数の点への解決は、関数をまたぐ解決の段で足す（関数どうしの呼び出しの線は関数の試験グラフが持つ）'],
 ['確かめずに通れる枝','一部：決めた名前の組（fs と fs/promises の削除と権限の変更、child_process の命令の実行、http・https の request、fetch、process の kill と setuid など）の呼び出しだけを操作とする。同じ関数の中で（callback は、その関数を作る所の前も）、操作へ流れが届く枝と届かない枝を持つ if・三項・短絡・論理代入・switch を「確かめる分岐」とし（ループ・既定値・?. と、値で決まる分岐は数えない）、操作へ通す枝のうち試験が通らなかった枝と、確かめずに通れる操作を出す。確かめずに通れるとは、確かめる分岐のどの枝も操作を支配しない（関数の入口から操作までのすべての道の上には無い）こと。間に読めない呼び出しがあれば、その先で確かめるかもしれないので unsure とする。決めた組み込みの呼び出し（束縛から読んだ fs・path・os・url の関数と ECMAScript の大域の名前、書いた所の字句の値の method）は、渡された関数を呼ばない関数か、引数がどれも関数でない時だけ、確かめでも読めない呼び出しでもない既知の呼び出しとする（fs の access、他の module、eval など、型を読まない値の method、console や process は読めない呼び出しのまま）。確かめる分岐の条件が、本当に許可を確かめているかは判断しない（`if (admin)` も `if (x)` も同じ確かめとして数える）。呼ぶ側の確かめ、repository の関数を通した操作、file の書き込みと名前の変更、SQL、他の module は読まない。操作の module を値として渡す所と名前を計算で選ぶ所は unsure として出す。例外の線を通る流れは数えない'],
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
/** The nodes a Babel branch decides on (the Babel side of conditionNode in scripts/branch-cfg-facts.mjs). */
function babelConditions(node,kind){
 switch(node.type){
  case 'IfStatement':case 'ConditionalExpression':case 'WhileStatement':case 'DoWhileStatement':case 'ForStatement':return node.test?[node.test]:[];
  case 'LogicalExpression':case 'AssignmentExpression':case 'AssignmentPattern':return [node.left];
  case 'OptionalMemberExpression':return kind==='optional'?[node.object]:[];
  case 'OptionalCallExpression':return kind==='optional'?[node.callee]:[];
  case 'SwitchStatement':return [node.discriminant,...node.cases.filter(c=>c.test).map(c=>c.test)];
  case 'ForInStatement':case 'ForOfStatement':return [node.right];
  default:return [];
 }
}
/** The range of a Babel node that ESLint reads as a code path of its own (a function, a field's value, a static block). */
function babelCodeRange(node){
 switch(node.type){
  case 'FunctionExpression':case 'ArrowFunctionExpression':case 'FunctionDeclaration':return [node.start,node.end];
  case 'ObjectMethod':case 'ClassMethod':case 'ClassPrivateMethod':return [node.computed?node.key.end:node.start,node.end];
  case 'ClassProperty':case 'ClassPrivateProperty':case 'ClassAccessorProperty':return node.value?[node.value.start,node.value.end]:null;
  case 'StaticBlock':return [node.start,node.end];
  default:return null;
 }
}
/**
 * The reads of names in each branch's condition, counted on the Babel side: every read (as counted for the reference
 * occurrences) inside a condition and not inside a function or a class field in it. Keyed by the branch and the read.
 */
export function babelConditionReads(out){
 const starts=[...out.reference.keys()].map(Number).sort((a,b)=>a-b);
 const first=at=>{let lo=0,hi=starts.length;while(lo<hi){const m=(lo+hi)>>1;if(starts[m]<at)lo=m+1;else hi=m;}return lo;};
 const reads=new Map();
 for(const c of out.conditions)for(const [start,end] of c.ranges){
  const inner=out.codeRanges.filter(([a,b])=>a>=start&&b<=end);
  for(let i=first(start);i<starts.length&&starts[i]<end;i++){
   const at=starts[i];
   if(inner.some(([a,b])=>at>=a&&at<b))continue;
   reads.set(`${c.key}@${at}`,out.reference.get(String(at)));
  }
 }
 return reads;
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
  if(kind){
   out.branch.set(`${kind}:${node.start}:${node.end}`,{line:node.loc.start.line});
   const ranges=babelConditions(node,kind).map(n=>[n.start,n.end]);
   if(ranges.length)out.conditions.push({key:`${kind}:${node.start}:${node.end}`,ranges});
  }
  const own=babelCodeRange(node);
  if(own)out.codeRanges.push(own);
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
 const prevOf=new Map();
 for(const [id,{next}] of segs)for(const n of next){if(!prevOf.has(n))prevOf.set(n,[]);prevOf.get(n).push(id);}
 // A case the value does not select still runs when the flow falls through to it from the case it selects (directly or
 // through other cases), not going back to where the switch decides.
 const fallsInto=(b,a)=>{
  const chosen=b.arms.find(x=>x.label===b.decided?.label);
  if(!chosen||chosen===a)return false;
  const region=new Set(b.region??b.decision),goal=new Set(a.segments),seen=new Set(),queue=[...chosen.segments];
  while(queue.length){
   const x=queue.shift();
   if(seen.has(x)||!segs.get(x)?.reachable)continue;
   seen.add(x);
   if(goal.has(x))return true;
   for(const n of segs.get(x).next)if(!region.has(n))queue.push(n);
  }
  return false;
 };

 // Branch IDs: by unit, kind and condition hash, in source order.
 const counts=new Map();
 const branches=facts.branches.map(b=>{
  const unit=unitOfPath.get(b.path),name=rec.units[unit].name;
  const key=`${unit}\0${b.kind}\0${b.hash}`,n=(counts.get(key)??0)+1;counts.set(key,n);
  const id=idOfBranch(name,file,b.kind,b.hash,n);
  if(b.decided&&!b.arms.some(a=>a.label===b.decided.label))fail(`${file}: ${id} の値で決まる枝 ${b.decided.label} が無い`);
  return {...b,unit,id,arms:b.arms.map(a=>({...a,id:`arm:${id.slice('branch:'.length)}/${a.label}`,reachable:reachable(a.segments),...(b.decided?{taken:a.label===b.decided.label}:{}),...(b.kind==='switch'&&b.decided&&fallsInto(b,a)?{fallthrough:true}:{})}))};
 });
 // ---- The definitions the conditions read (only those), by function, name and order: no line number.
 const defIds=(facts.defs??[]).map(d=>{
  const unit=unitOfPath.get(d.path);
  if(unit===undefined)fail(`${file}: 定義 ${d.name}（${d.start}）の code path が無い`);
  return {...d,unit,id:`def:${file}#${rec.units[unit].name}@${d.name}${d.n>1?`~${d.n}`:''}`};
 });
 {
  const seenDef=new Set();
  for(const d of defIds){
   if(seenDef.has(d.id))fail(`${file}: 定義の ID ${d.id} が二つある`);
   seenDef.add(d.id);
   nodes.push({id:d.id,kind:'def',file,line:d.line,props:{role,name:d.name,source:d.source}});
  }
 }
 // ---- The calls in each arm: those in the arm's own code (its innermost arm), not in a function inside it.
 const armsOfPath=new Map();
 for(const b of branches)for(const a of b.arms)if(a.start!==null){if(!armsOfPath.has(b.path))armsOfPath.set(b.path,[]);armsOfPath.get(b.path).push(a);}
 for(const list of armsOfPath.values())list.sort((x,y)=>(x.end-x.start)-(y.end-y.start));
 const armCalls=new Map();
 for(const o of facts.occurrences){
  if(o.class!=='call')continue;
  // A case's test decides; it is not the case's own code.
  const arm=(armsOfPath.get(o.path)??[]).find(a=>o.start>=a.start&&o.end<=a.end&&!(a.testEnd&&o.start<a.testEnd));
  if(!arm)continue;
  if(!armCalls.has(arm.id))armCalls.set(arm.id,{calls:[],ops:new Set()});
  const c=armCalls.get(arm.id);
  if(o.callee&&!c.calls.includes(o.callee))c.calls.push(o.callee);
  if(o.op)c.ops.add(o.op);
 }
 const throwsInto=new Map();
 for(const b of branches){
  const unitId=rec.ids[b.unit];
  // What the condition reads: each name to its definitions (certain when only one can give the value), and the kinds.
  const inputs=new Set(),readEdges=new Map();
  if(b.callInCondition)inputs.add('call');
  for(const r of b.reads??[]){
   if(r.cls){inputs.add(r.cls);continue;}
   for(const i of r.defs){
    const d=defIds[i];
    inputs.add(d.unit===b.unit?d.source:'capture');
    readEdges.set(d.id,(readEdges.get(d.id)??true)&&r.certain);
   }
  }
  b.inputs=[...inputs].sort().join(' ');
  nodes.push({id:b.id,kind:'branch',file,line:b.line,props:{role,branch:b.kind,condition:b.condition,hash:b.hash,end_line:b.endLine,inputs:b.inputs,value:b.decided?.value??''}});
  edge('has_branch',unitId,b.id,b.line);
  for(const [to,certain] of [...readEdges].sort(([x],[y])=>compare(x,y)))edge(certain?'reads_def':'may_read_def',b.id,to,b.line);
  const live=b.arms.filter(a=>a.reachable);
  for(const a of b.arms){
   const c=armCalls.get(a.id);
   nodes.push({id:a.id,kind:'arm',file,line:a.line,props:{role,label:a.label,reachable:a.reachable,implicit:a.implicit,end_line:a.endLine,calls:c?c.calls.join(' '):'',ops:c?[...c.ops].sort().join(' '):'',...(a.taken===undefined?{}:{taken:a.taken}),...(a.condition===undefined?{}:{condition:a.condition})}});
   if(!a.reachable)continue;
   // A condition that is a lexical constant takes one arm: goes_to it, and no edge to the others.
   if(a.taken===false)continue;
   const certain=a.taken===true||a.label==='finally'||(b.kind!=='try'&&live.length===1);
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
 eslintSide.read=new Map();
 for(const b of branches)for(const r of b.reads??[])eslintSide.read.set(`${b.kind}:${b.start}:${b.end}@${r.start}`,{line:b.line,placed:true,node:b.id,name:r.name,unsure:r.cls==='unknown'});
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
   else if(e.unsure){status='unsure';detail='宣言の無い名前を読む（値の出どころを読めない）';}
   rows.push({check:OCCURRENCE_CHECKS[cls],class:cls,file,line,key,node:e?.node??null,status,detail,name:e?.name??b?.name??null});
  }
 }
 // ---- The operations of the label set, and the branches before them in the function (the guards).
 const operations=[];
 // Reaching an operation counts the exception edges too: an operation in a catch is passed to by what comes before the try.
 const nextOf=id=>(segs.get(id)?.next??[]).filter(n=>segs.get(n)?.reachable);
 /** Whether the flow from starts reaches a target, not taking a blocked edge (`from>to`) nor entering a blocked segment. */
 const reaches=(starts,targets,{edges=null,blocked=null}={})=>{
  const goal=new Set(targets),seen=new Set(),queue=starts.filter(x=>segs.get(x)?.reachable&&!blocked?.has(x));
  while(queue.length){
   const x=queue.shift();if(seen.has(x))continue;seen.add(x);if(goal.has(x))return true;
   for(const n of nextOf(x))if(!edges?.has(`${x}>${n}`)&&!blocked?.has(n))queue.push(n);
  }
  return false;
 };
 // An arm is taken by the edges from the segments its condition is read in into the segments it starts in.
 const armEdges=(b,a)=>{const region=new Set(b.region??b.decision),out=new Set();for(const s of a.segments)for(const p of prevOf.get(s)??[])if(region.has(p))out.add(`${p}>${s}`);return out;};
 // The calls whose callee is not read (not an operation of the label set) may each check; stage 3 reads them. A call
 // that is certainly a built-in (scripts/branch-cfg-values.mjs BUILTIN_*) is known: it neither checks nor is unread.
 const callsByPath=new Map();
 for(const c of facts.occurrences)if(c.class==='call'&&!c.op&&!c.builtin&&reachable(c.segments)){if(!callsByPath.has(c.path))callsByPath.set(c.path,[]);callsByPath.get(c.path).push(c);}
 /**
  * The calls that run before a point on some way from the start of its code path: those in a segment on a way there,
  * and those in the point's own segment that come before it. own(c): a call in the point's segment that runs first.
  * after(c): a call that runs after the point wherever it starts (one around the operation). free: whether some way
  * gets there without any of them.
  */
 const before=(level,own,after)=>{
  const calls=(callsByPath.get(level.path)??[]).filter(c=>!after(c)),targets=new Set(level.segments);
  const first=calls.filter(c=>c.segments.some(x=>targets.has(x))&&own(c));
  const other=calls.filter(c=>!c.segments.some(x=>targets.has(x)));
  const blocked=new Set(other.flatMap(c=>c.segments));
  const initial=paths.get(level.path).initial;
  const free=!first.length&&reaches([initial],level.segments,{blocked});
  const onWay=other.filter(c=>reaches([initial],c.segments)&&reaches(c.segments,level.segments));
  return {free,calls:[...first,...onWay]};
 };
 for(const o of facts.operations??[]){
  rows.push({check:OPERATION_CHECK,class:'operation',file,line:o.line,key:`${o.start}:${o.end}`,node:rec.ids[unitOfPath.get(o.path)],status:o.status,detail:o.status==='unsure'?o.detail:`${o.op} ${o.detail}`,name:o.op});
  if(o.status!=='matched'||!reachable(o.segments))continue;
  const guards=[],dominators=[],ways=[];
  // In the operation's code path, then where that function (or class field) is made in the one around it, and so on
  // out: a callback is guarded by the branches before the place it is made (it may be called later: closure).
  // own: the calls in the same segment that run before the operation (before it, or in its arguments; not a call
  // around it, which runs after it), or before the function is made (before it, or a call it is passed to, which may
  // check before calling it).
  const around=c=>c.start<=o.start&&c.end>=o.end;
  for(let at={path:o.path,segments:o.segments,closure:false,own:c=>c.end<=o.start||(c.start>=o.start&&c.end<=o.end),after:around};at;){
   const initial=paths.get(at.path).initial;
   for(const b of branches){
    // Only a branch that decides on a condition is a check: if, ?:, &&, ||, ??, a logical assignment and switch. A
    // loop (whether a list is empty), a default value and ?. (whether a value is there) are not; nor a try, nor a
    // branch whose condition is a lexical constant.
    if(b.path!==at.path||!GUARD_KINDS.has(b.kind)||b.decided)continue;
    const live=b.arms.filter(a=>a.reachable);
    const pass=live.filter(a=>a.taken!==false&&reaches(a.segments,at.segments)),stop=live.filter(a=>!pass.includes(a));
    if(pass.length&&stop.length)guards.push({branch:b.id,line:b.line,condition:b.condition,inputs:b.inputs,closure:at.closure,pass:pass.map(a=>a.id),stop:stop.map(a=>a.id)});
    // An arm dominates the operation when every way from the start of the code path to it takes the arm.
    for(const a of pass)if(!reaches([initial],at.segments,{edges:armEdges(b,a)}))dominators.push({branch:b.id,arm:a.id,line:b.line,condition:b.condition,closure:at.closure});
   }
   ways.push(before(at,at.own,at.after));
   const p=paths.get(at.path);
   const made=p.atOffset??p.start;
   at=p?.upper!=null&&reachable(p.at??[])?{path:p.upper,segments:p.at,closure:true,own:c=>c.end<=made||(!p.hoisted&&c.start<=p.start&&c.end>=p.end),after:()=>false}:null;
  }
  // The check: matched when an arm of a check dominates it; unchecked when a way gets there with no check and no call
  // whose callee is not read; unsure when every such way calls one (it may check: whether it does is not read here).
  const check=dominators.length?'matched':ways.every(w=>w.free)?'unchecked':'unsure';
  const calls=check==='unsure'?[...new Set(ways.flatMap(w=>w.calls.map(c=>c.callee??'?')))].sort():[];
  operations.push({file,line:o.line,op:o.op,callee:o.detail,node:rec.ids[unitOfPath.get(o.path)],role,guards,check,dominators,calls});
 }
 return {nodes,edges,unread,rows,branches,operations};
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
 const names=new Set(CHECKS);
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
 return CHECKS.map(check=>{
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
 const parts=[...['branch-cfg.mjs','branch-cfg-facts.mjs','branch-cfg-syntax.mjs','branch-cfg-values.mjs','fn-test-graph-extract.mjs'].map(f=>read(path.join(HERE,f))),
  read(path.join(modules,'eslint/package.json')),read(path.join(modules,'typescript-eslint/package.json')),read(path.join(modules,'@babel/parser/package.json')),process.version];
 toolKey=crypto.createHash('sha256').update(parts.join('\0')).digest('hex').slice(0,16);
 return toolKey;
}
/** The Babel side of one file (its function units and the occurrences counted there) and the ESLint side (its facts). */
function readFile(file,text,role){
 const occurrences={branch:new Map(),call:new Map(),reference:new Map(),conditions:[],codeRanges:[]};
 const rec=extractFile(file,text,role,{onNode:(node,{parent})=>{if(parent?.type==='Program')babelOccurrences(node,parent,occurrences);}});
 occurrences.read=babelConditionReads(occurrences);
 delete occurrences.conditions;delete occurrences.codeRanges;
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
 const nodes=[],edges=[],unread=[],rows=[],operations=[],perFile=new Map(),recs=new Map();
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
  for(const o of part.operations)operations.push(o);
  perFile.set(file,{rec,branches:part.branches,facts,throwEdges:part.edges.filter(e=>e.kind==='may_throw_to')});
 }
 const exceptions=applyExceptions(root,rows,[...recs.keys()]);
 return {root,files,recs,nodes:nodes.sort((a,b)=>compare(a.id,b.id)),edges,unread,rows,operations,exceptions,tally:tally(rows),perFile,stats};
}

/** The graph as one extractor's output. */
export function extractorOutput(result){
 const t=Object.fromEntries(result.tally.map(x=>[x.check,x]));
 const what={'branch-occurrence':'分かれ目の出現（Babel と ESLint で数え、code path に置いた）','call-occurrence':'呼び出しの出現（Babel と ESLint で数え、code path に置いた）','reference-occurrence':'名前を読む所（Babel と ESLint の scope で数え、code path に置いた）',
  'condition-read':'分岐の条件が読む名前（Babel と ESLint で数え、定義に結んだ。宣言の無い名前は unsure）',[OPERATION_CHECK]:'権限・削除・外部の変更の呼び出し（決めた名前の組で読んだ。読めない使い方は unsure）'};
 return {
  nodes:result.nodes,
  edges:result.edges.map(({kind,from,to,file,line})=>({kind,from,to,file,line})),
  unread:result.unread,
  coverage:CHECKS.map(check=>({what:what[check],total:t[check].subjects,projected:t[check].matched})),
 };
}

// ---- The measured layer: which arms each test ran, from V8's block coverage (scripts/fn-test-graph-measure.mjs).
/** The branch kinds that check a condition before an operation (guardReport). */
const GUARD_KINDS=new Set(['if','conditional','logical','logical-assign','switch']);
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
 const edges=[],findings=[],runs=[],staleFiles=new Set(),inData=new Set();
 const seen=new Set();
 let checked=0,usable=0,incomplete=false;
 for(const run of record.runs){
  if(!usableRun(run)||!run.blocks)incomplete=true;
  if(!usableRun(run)){findings.push({check:'unmeasured-run',node:run.test,file:run.file,line:1,status:'unsure',detail:'測れなかった run。この試験の枝の実測は無い。「通らない」と読まない'});continue;}
  if(!run.blocks){findings.push({check:'unmeasured-run',node:run.test,file:run.file,line:1,status:'unsure',detail:'block の範囲の記録が無い run（測り直す）'});continue;}
  let data;
  try{data=JSON.parse(fs.readFileSync(run.blocks,'utf8'));}catch(error){fail(`block の範囲を読めない: ${run.blocks}（${error.code??error.message}）`);}
  if(data?.schema!==BLOCKS_SCHEMA)fail(`block の範囲の schema が ${BLOCKS_SCHEMA} でない: ${run.blocks}`);
  usable++;
  const executed=new Map(run.executed);
  for(const file of Object.keys(data.files))inData.add(file);
  for(const [file,processes] of Object.entries(data.files).sort(([a],[b])=>compare(a,b))){
   const part=result.perFile.get(file);
   if(!part)continue;
   const {rec,branches,facts,throwEdges}=part;
   const measuredHash=executed.get(rec.ids[0]);
   if(measuredHash!==undefined&&measuredHash!==rec.units[0].hash){staleFiles.add(file);findings.push({check:'stale-measurement',node:rec.ids[0],file,line:1,status:'unsure',detail:`${run.test} が測った後に file が変わった。枝の実測を使わない。測り直す`});continue;}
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
     // A case the value does not select may still run by falling through from the case before it.
     if(a.taken===false&&!a.fallthrough)findings.push({check:'v8-ran-not-taken-arm',node:a.id,file,line:a.line,status:'problem',detail:`${run.test} で V8 が ${c} 回通ったが、グラフは条件の値（${b.decided?.value}）でこの枝へ進まないとする`});
     if(a.label==='catch'&&!throwTargets.has(a.id))findings.push({check:'v8-catch-without-throw-edge',node:a.id,file,line:a.line,status:'problem',detail:`${run.test} で V8 が catch を通ったが、ここへの例外の線（may_throw_to）が無い`});
    }
    const implicit=b.arms.filter(a=>a.at===null);
    if(implicit.length!==1||!DERIVED.has(b.kind))continue;
    const throwsInCondition=b.conditionStart!==null&&facts.throwables.some(t=>t.start>=b.conditionStart&&t.end<=b.conditionEnd);
    if(throwsInCondition)continue;
    const c=parent-explicit;
    if(c<=0)continue;
    if(implicit[0].taken===false)findings.push({check:'v8-ran-not-taken-arm',node:implicit[0].id,file,line:implicit[0].line,status:'problem',detail:`${run.test} で V8 の数から ${c} 回通ったと求まるが、グラフは条件の値（${b.decided?.value}）でこの枝へ進まないとする`});
    runs.push({test:run.test,arm:implicit[0].id,count:c,how:'derived'});
    edges.push({kind:'executed',from:run.test,to:implicit[0].id,file:rec.file,line:implicit[0].line});
   }
  }
 }
 // A file no run has counts of was not loaded by any test, or was added or changed after the measurement: only a file
 // the same as at the measured commit (measured on a clean tree) is one no test ran; any other is unmeasured. A record
 // that kept runs of an earlier measurement (measure --update) has runs of other commits, which it does not name all of.
 if(usable){
  const kept=(record.updated_from?.kept??0)>0;
  const changed=record.dirty===false&&!kept?changedSince(result.root,record.commit):null;
  for(const file of result.perFile.keys())if(!inData.has(file)&&(changed===null||changed.has(file)))staleFiles.add(file);
 }
 const keyed=new Map(edges.map(e=>[`${e.from}\0${e.to}`,e]));
 // Nothing compared is not "everything explained".
 if(checked===0)findings.push({check:'v8-nothing-compared',node:null,file:'.',line:1,status:'unsure',detail:'突き合わせた V8 の block の範囲が 0 件（対象なし。合格ではない）'});
 return {edges:[...keyed.values()].sort((a,b)=>compare(a.from,b.from)||compare(a.to,b.to)),findings,runs,checked,usable,incomplete,staleFiles:[...staleFiles].sort()};
}

/** The files that differ from a commit in the working tree (changed, added, or not tracked), or null when Git cannot say. */
function changedSince(root,commit){
 if(typeof commit!=='string'||!/^[0-9a-f]{40,64}$/.test(commit))return null;
 const git=args=>{const p=spawnSync('git',[...ISOLATED_GIT_ARGS,...args],{cwd:root,env:isolatedGitEnv(),encoding:'utf8',maxBuffer:256*1024*1024,timeout:60000});return p.error||p.status!==0?null:p.stdout.split('\0').filter(Boolean);};
 const diff=git(['diff','--name-only','-z','--no-renames',commit]),others=git(['ls-files','-z','--others','--exclude-standard']);
 return diff===null||others===null?null:new Set([...diff,...others]);
}
/** Whether there is a measurement whose counts were used (a measurement whose runs all failed is none). */
export const isMeasured=measured=>measured.runs.length>0||(measured.usable??0)>0;
/**
 * What the measurement says of an arm: run (a test ran it), not-run (V8 shows it and no test ran it), unseen (V8 does
 * not show it), or unmeasured: no measurement, or one that may lack counts of this file (a run that could not be
 * measured, or a file changed after a run measured it). An arm no test ran is not-run only when every run was read.
 */
export function armState(measured){
 const ran=new Set(measured.edges.map(e=>e.to)),stale=new Set(measured.staleFiles??[]);
 const measuredAny=isMeasured(measured);
 return (a,file,visible)=>!measuredAny?'unmeasured':ran.has(a.id)?'run':(measured.incomplete||stale.has(file))?'unmeasured':visible?'not-run':'unseen';
}

const problems=result=>[...result.rows.filter(r=>r.status==='problem'),...result.exceptions];

/** Arms by what the measurement says of them: run, not run, or not shown by V8; and branches tried on one side only. */
export function armReport(result,measured){
 const stateOf=armState(measured);
 const arms=[],oneSided=[];
 for(const {rec,branches} of result.perFile.values())for(const b of branches){
  if(!['source','entry'].includes(rec.role))continue;
  const live=b.arms.filter(a=>a.reachable);
  const visible=a=>a.at!==null||(DERIVED.has(b.kind)&&b.arms.filter(x=>x.at===null).length===1);
  const state=new Map(live.map(a=>[a,stateOf(a,rec.file,visible(a))]));
  for(const a of live)arms.push({arm:a.id,branch:b.id,file:rec.file,line:a.line,condition:b.condition,state:state.get(a)});
  const runArms=live.filter(a=>state.get(a)==='run'),notRun=live.filter(a=>state.get(a)==='not-run');
  if(live.length>=2&&runArms.length>=1&&notRun.length)oneSided.push({branch:b.id,file:rec.file,line:b.line,condition:b.condition,run:runArms.map(a=>a.label),notRun:notRun.map(a=>a.label)});
 }
 return {arms,oneSided};
}

/**
 * The operations of the label set in source and entry files, and the branches before them in the same function (a
 * guard: a branch with an arm whose flow reaches the operation and one whose flow does not). Reported:
 * - an operation that the flow reaches without a check (unchecked): no arm of a check dominates it (lies on every way
 *   from the start of its function to it, and for a callback to where it is made), and some way there calls nothing
 *   whose callee is not read (a call that is certainly a built-in is read: it does not check). When every such way
   calls one, it is unsure (that call may check), never matched.
 *   Whether the caller checks is not read (cross-function), nor whether a condition really checks a permission;
 * - each arm of a guard that lets the flow pass to the operation, with whether a test ran it (run, not-run, unseen by
 *   V8, or unmeasured when there is no measurement). An arm a test did not run is one that can pass unchecked.
 */
export function guardReport(result,measured){
 const measuredAny=isMeasured(measured),stateOf=armState(measured);
 const state=new Map();
 for(const {rec,branches} of result.perFile.values())for(const b of branches){
  const visible=a=>a.at!==null||(DERIVED.has(b.kind)&&b.arms.filter(x=>x.at===null).length===1);
  for(const a of b.arms)state.set(a.id,stateOf(a,rec.file,visible(a)));
 }
 const operations=result.operations.filter(o=>['source','entry'].includes(o.role));
 const unchecked=operations.filter(o=>o.check==='unchecked'),unsure=operations.filter(o=>o.check==='unsure');
 const passing=operations.flatMap(o=>o.guards.flatMap(g=>g.pass.map(arm=>({...o,guard:g,arm,state:state.get(arm)}))));
 return {operations,unchecked,unsure,passing,untested:passing.filter(p=>p.state==='not-run'||p.state==='unseen'),unmeasured:passing.filter(p=>p.state==='unmeasured'),measured:measuredAny};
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
   CREATE TABLE br_outside (topic TEXT PRIMARY KEY, reason TEXT) WITHOUT ROWID;
   CREATE TABLE br_operations (file TEXT, line INTEGER, op TEXT, callee TEXT, node TEXT, guards INTEGER, "check" TEXT, dominator TEXT, calls TEXT);
   CREATE TABLE br_guards (file TEXT, line INTEGER, op TEXT, callee TEXT, branch TEXT, arm TEXT, state TEXT);`);
  const tx=(sql,rows,f)=>{const st=db.prepare(sql);db.exec('BEGIN');for(const r of rows)st.run(...f(r));db.exec('COMMIT');};
  tx('INSERT INTO br_occurrences VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',result.rows,r=>[r.check,r.file,r.line,r.key,r.node,r.name,r.status,r.detail,r.reason??null]);
  tx('INSERT INTO br_tally VALUES (?, ?, ?, ?, ?, ?, ?)',result.tally,t=>[t.check,t.subjects,t.matched,t.problem,t.known,t.excluded,t.unsure]);
  tx('INSERT INTO br_findings VALUES (?, ?, ?, ?, ?, ?)',[...result.exceptions.map(f=>({...f,node:null,status:'problem'})),...measured.findings],f=>[f.check,f.node,f.file,f.line,f.status,f.detail]);
  tx('INSERT INTO br_arm_runs VALUES (?, ?, ?, ?)',measured.runs,r=>[r.test,r.arm,r.count,r.how]);
  tx('INSERT INTO br_outside VALUES (?, ?)',OUTSIDE,o=>o);
  const guards=guardReport(result,measured);
  tx('INSERT INTO br_operations VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',result.operations,o=>[o.file,o.line,o.op,o.callee,o.node,o.guards.length,o.check,o.dominators[0]?.arm??null,o.calls.join(' ')]);
  tx('INSERT INTO br_guards VALUES (?, ?, ?, ?, ?, ?, ?)',guards.passing,p=>[p.file,p.line,p.op,p.callee,p.guard.branch,p.arm,p.state]);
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
 const measuredAny=isMeasured(measured);
 if(!measuredAny)lines.push('',`## 試験が通った枝: 未測定（${measured.findings.length?'測定はあるが、使える run が無い':'--measurement が無い'}。測っていないことを「通らない」と読まない）`,...measured.findings.slice(0,50).map(x=>`- [${x.status}] ${x.check} ${x.file}:${x.line} ${x.detail}`));
 else{
  const {arms,oneSided}=armReport(result,measured);
  const by=s=>arms.filter(a=>a.state===s);
  lines.push('',`## ソースの枝（到達する枝 ${arms.length}）: 通った ${by('run').length}、通らなかった ${by('not-run').length}、V8 で見えない ${by('unseen').length}、未測定 ${by('unmeasured').length}（測れなかった run か、測った後に変わった file。「通らない」と読まない）`);
  lines.push(`### どの試験も通らなかった枝（${by('not-run').length} 件。上から 100 件）`,...by('not-run').slice(0,100).map(a=>`- ${a.file}:${a.line} ${a.arm}（条件: ${a.condition}）`));
  lines.push(`### 片側の枝だけを試験が通った分岐（${oneSided.length} 件。上から 100 件）`,...oneSided.slice(0,100).map(b=>`- ${b.file}:${b.line} ${b.branch}（条件: ${b.condition}）: 通った ${b.run.join('・')}、通らない ${b.notRun.join('・')}`));
  const f=s=>measured.findings.filter(x=>x.status===s);
  lines.push('',`## V8 との突き合わせ（V8 が数える block の範囲 ${measured.checked} 件）: problem ${f('problem').length}、unsure ${f('unsure').length}`,...[...f('problem'),...f('unsure')].slice(0,50).map(x=>`- ${x.status==='problem'?'✖ ':''}[${x.status}] ${x.check} ${x.file}:${x.line} ${x.detail}`));
 }
 {
  const g=guardReport(result,measured);
  const by=Object.entries(Object.groupBy(g.operations,o=>o.op)).map(([k,v])=>`${k} ${v.length}`).join('、')||'なし';
  // The same files as the operations: source and entry.
  const unsure=result.rows.filter(r=>r.check===OPERATION_CHECK&&r.status==='unsure'&&['source','entry'].includes(result.recs.get(r.file)?.role));
  lines.push('',`## 権限・削除・外部の変更の前の分岐（関数の中。ソースと入口の file。決めた名前の組だけ）: 操作 ${g.operations.length}（${by}）、確かめる枝に支配される ${g.operations.length-g.unchecked.length-g.unsure.length}、確かめずに通れる ${g.unchecked.length}、unsure ${g.unsure.length}、読めない使い方 ${unsure.length}`);
  lines.push(`### 確かめずに通れる操作（${g.unchecked.length} 件。関数の入口からの道のどれかが、確かめる分岐のどの枝も通らず、読めない呼び出しも通らない。呼ぶ側の確かめは読まない。上から 100 件）`,...g.unchecked.slice(0,100).map(o=>`- ${o.file}:${o.line} ${o.op} ${o.callee}`));
  lines.push(`### 確かめたかを決められない操作（unsure ${g.unsure.length} 件。確かめる分岐の枝に支配されず、道の上に読めない呼び出しがある。その先で確かめるかは読まない。上から 100 件）`,...g.unsure.slice(0,100).map(o=>`- ${o.file}:${o.line} ${o.op} ${o.callee}（間の呼び出し: ${o.calls.slice(0,5).join('、')}${o.calls.length>5?' …':''}）`));
  lines.push(g.measured?`### 操作へ通す枝で、どの試験も通らなかった枝（${g.untested.length} 件。上から 100 件）`:`### 操作へ通す枝（${g.passing.length} 件。試験が通ったかは未測定。上から 100 件）`,
   ...(g.measured?g.untested:g.passing).slice(0,100).map(p=>`- ${p.file}:${p.line} ${p.op} ${p.callee} ← ${p.arm}（条件: ${p.guard.condition}${p.guard.inputs?`、読む物: ${p.guard.inputs}`:''}${p.guard.closure?'、関数を作る所の前':''}）${g.measured?` [${p.state}]`:''}`));
  if(g.measured)lines.push(`### 操作へ通す枝で、未測定の枝（${g.unmeasured.length} 件。測れなかった run か、測った後に変わった file。「通らない」と読まない。上から 100 件）`,
   ...g.unmeasured.slice(0,100).map(p=>`- ${p.file}:${p.line} ${p.op} ${p.callee} ← ${p.arm}（条件: ${p.guard.condition}）`));
  lines.push(`### 読めない使い方（${unsure.length} 件。上から 50 件）`,...unsure.slice(0,50).map(r=>`- ${r.file}:${r.line} ${r.detail}`));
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
