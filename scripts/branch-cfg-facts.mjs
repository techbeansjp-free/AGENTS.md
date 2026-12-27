/**
 * The control-flow facts of one code file, read with ESLint's code path analysis (its public rule API: the code path
 * and segment events). Development only, like the rest of the code graph's extractors in scripts/.
 *
 * The result holds only offsets, segment IDs and source text, never the functions' names, so it depends on the file's
 * text alone and is cached by its hash (scripts/branch-cfg.mjs). The names come from the function units of
 * scripts/fn-test-graph-extract.mjs, joined by offset in scripts/branch-cfg.mjs.
 *
 * What it gives:
 *   paths      every code path (the program, each function, each class field initializer and static block): its root
 *              range, and its segments with whether each is reachable and which segments follow it
 *   branches   every branch point: its kind, its condition as written, the segments where it decides, and each arm with
 *              the segments the arm starts in (an arm without code of its own, such as the missing else, takes the
 *              segments the decision goes to that no other arm starts in)
 *   occurrences every call and every read of a name (from the scope manager), with the segments it is in
 *   throwables every node that may throw (scripts/branch-cfg-syntax.mjs), with the segments it is in
 *   tries      every try statement's parts, for the implicit exception edges
 * A node type the syntax table does not have fails the whole file: nothing is skipped silently.
 */
import crypto from 'node:crypto';
import {Linter} from 'eslint';
import tseslint from 'typescript-eslint';
import {syntaxOf} from './branch-cfg-syntax.mjs';
import {valueFacts} from './branch-cfg-values.mjs';

export const TYPESCRIPT=/\.(?:ts|mts|cts)$/;
/** A condition is kept as written up to this many characters; its hash is of the whole text. */
const CONDITION_LIMIT=300;
export const conditionHash=text=>crypto.createHash('sha256').update(text).digest('hex').slice(0,8);

/** The text a branch decides on, and the node it is read from (null: no condition, as in `for (;;)` and try). */
function conditionNode(node){
 switch(node.type){
  case 'IfStatement':case 'ConditionalExpression':case 'WhileStatement':case 'DoWhileStatement':case 'ForStatement':return node.test;
  case 'LogicalExpression':case 'AssignmentExpression':case 'AssignmentPattern':return node.left;
  case 'MemberExpression':return node.object;
  case 'CallExpression':return node.callee;
  case 'SwitchStatement':return node.discriminant;
  case 'ForInStatement':case 'ForOfStatement':return node.right;
  default:return null;
 }
}

/**
 * The facts of one file. Throws when the file does not parse or has a node type the syntax table lacks.
 */
export function eslintFacts(file,text){
 let result=null;
 const rule={create(context){
  const source=context.sourceCode;
  const paths=[],stack=[],segments=new Map(),enter=new Map(),exit=new Map(),pathOf=new Map(),order=[];
  const top=()=>stack.at(-1);
  const started=segment=>{top().current.add(segment);if(!segments.has(segment.id))segments.set(segment.id,{segment,path:top().id});};
  const ended=segment=>{top().current.delete(segment);};
  const now=()=>[...top().current].map(s=>s.id).sort();
  // A function declaration is made when the scope that holds its name (from the scope manager) starts: a block or a
  // static block when it is entered, a switch after its discriminant (its cases are one scope), a function or the module
  // where its body starts. One rule for every shape (a case, export, a nested block); a scope it has no rule for fails.
  const hoisted=node=>{
   const variable=source.getDeclaredVariables(node).find(v=>v.defs.some(d=>d.node===node&&d.type==='FunctionName'));
   let block=variable?.scope.block;
   if(!variable&&node.parent?.type==='ExportDefaultDeclaration'&&!node.id)block=node.parent.parent;
   if(!block)throw Error(`関数の宣言（${node.range[0]}）の名前を持つ scope が無い`);
   const outer=top();
   if(block===outer.node){
    const body=isFunctionNode(block)?block.body:block;
    return {at:[outer.codePath.initialSegment.id],offset:body.range[0]};
   }
   if(block.type==='SwitchStatement'){
    const at=exit.get(block.discriminant);
    if(!at)throw Error(`switch（${block.range[0]}）の discriminant の所が無い`);
    return {at,offset:block.discriminant.range[1]};
   }
   const at=enter.get(block);
   if(!at||pathOf.get(block)!==outer.id)throw Error(`関数の宣言（${node.range[0]}）を作る scope（${block.type}）の始まりが、外の code path に無い`);
   return {at,offset:block.range[0]};
  };
  return {
   // Where the code path is made in the one around it (a function created, a class field defined): its segments there,
   // and the offset it is made at. A function declaration is made where the scope that holds its name starts (hoisted).
   onCodePathStart(codePath,node){
    const made=!stack.length?{at:[],offset:0}:node.type==='FunctionDeclaration'?hoisted(node):{at:now(),offset:node.range[0]};
    const p={id:codePath.id,origin:codePath.origin,node,codePath,current:new Set(),upper:stack.length?top().id:null,at:made.at,atOffset:made.offset,hoisted:node.type==='FunctionDeclaration'};
    paths.push(p);stack.push(p);
   },
   onCodePathEnd(){stack.pop();},
   onCodePathSegmentStart:started,onUnreachableCodePathSegmentStart:started,
   onCodePathSegmentEnd:ended,onUnreachableCodePathSegmentEnd:ended,
   '*'(node){syntaxOf(node);enter.set(node,now());pathOf.set(node,top().id);order.push(node);},
   '*:exit'(node){exit.set(node,now());},
   'Program:exit'(){result=collect({source,paths,segments,enter,exit,pathOf,order});},
  };
 }};
 const linter=new Linter({configType:'flat'});
 const typescript=TYPESCRIPT.test(file);
 const filename=typescript?'file.ts':'file.mjs';
 const config=[{files:[filename],languageOptions:{ecmaVersion:'latest',sourceType:'module',...(typescript?{parser:tseslint.parser}:{})},
  linterOptions:{reportUnusedDisableDirectives:'off'},plugins:{asc:{rules:{flow:rule}}},rules:{'asc/flow':'error'}}];
 const messages=linter.verify(text,config,{filename});
 const fatal=messages.find(m=>m.fatal);
 if(fatal)throw Error(`${file} を ESLint で読めない（${fatal.line}:${fatal.column} ${fatal.message}）。読めない file を飛ばさない`);
 if(!result)throw Error(`${file} の code path を読めなかった`);
 return result;
}

/** Statements after which V8 may start a range of its own (the code that runs after them, when some ways out jump). */
const CONTINUED=new Set(['IfStatement','SwitchStatement','TryStatement','LabeledStatement','ReturnStatement','ThrowStatement','BreakStatement','ContinueStatement','ForStatement','ForInStatement','ForOfStatement','WhileStatement','DoWhileStatement']);
const isFunctionNode=node=>['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression'].includes(node.type);
/** The range a function is written in as Babel spans it: a method's from its key (and static, get, async), not from (. */
function ownerRange(node){
 const parent=node.parent;
 if(node.type==='FunctionExpression'&&parent&&(parent.type==='MethodDefinition'||parent.type==='TSAbstractMethodDefinition'||(parent.type==='Property'&&(parent.method||parent.kind==='get'||parent.kind==='set')))&&parent.value===node)return parent.range;
 return node.range;
}
/** Whether a node stands in a TypeScript type (removed before the code runs). */
function inType(node){for(let at=node.parent;at;at=at.parent)if(syntaxOf(at).element==='type')return true;return false;}

function collect({source,paths,segments,enter,exit,pathOf,order}){
 const text=source.text;
 const seg=id=>segments.get(id).segment;
 const next=ids=>[...new Set(ids.flatMap(id=>seg(id).nextSegments.map(s=>s.id)))].sort();
 const minus=(a,b)=>a.filter(x=>!b.includes(x));
 const lineOf=node=>node.loc.start.line;
 const slice=node=>text.slice(node.range[0],node.range[1]);
 const branches=[],occurrences=[],throwables=[],tries=[],continuations=[],patterns=[],sites=[],callNodes=[],callOccurrences=[];
 // A catch is entered only by a throw: the edges ESLint draws into it are exception edges, never an arm's way.
 const catchEntries=new Set(order.filter(n=>n.type==='CatchClause').flatMap(n=>enter.get(n)));
 const indexOf=new Map(order.map((n,i)=>[n,i]));
 for(const node of order){
  const row=syntaxOf(node);
  // A for-of throws where it asks its iterator for the next value: at its decision, as part of the branch (own).
  if(row.throws&&!inType(node))throwables.push({cause:row.throws,start:node.range[0],end:node.range[1],path:pathOf.get(node),
   ...(node.type==='ForOfStatement'?{own:true,segments:[...new Set(enter.get(node.left).flatMap(id=>seg(id).prevSegments.map(s=>s.id)))].filter(id=>segments.get(id).path===pathOf.get(node)).sort()}:{segments:enter.get(node)})});
  if(row.call&&!inType(node)){const o={class:'call',start:node.range[0],end:node.range[1],line:lineOf(node),path:pathOf.get(node),segments:enter.get(node)};occurrences.push(o);callOccurrences.push(o);callNodes.push(node);}
  if(CONTINUED.has(node.type))continuations.push(node.range[1]);
  // V8 starts a range where the code goes on after an await or a yield: at its end (in the middle of a statement), or
  // at the end of the statement around it.
  if(node.type==='AwaitExpression'||node.type==='YieldExpression'){
   continuations.push(node.range[1]);
   let at=node.parent;
   while(at&&!isFunctionNode(at)&&!/(Statement|Declaration)$/.test(at.type))at=at.parent;
   if(at&&!isFunctionNode(at))continuations.push(at.range[1]);
  }
  // A destructuring pattern runs after the value it takes apart, though ESLint walks it first.
  const isPattern=n=>n&&(n.type==='ObjectPattern'||n.type==='ArrayPattern');
  if(node.type==='VariableDeclarator'&&isPattern(node.id)&&node.init)patterns.push({path:pathOf.get(node),pattern:node.id.range,value:node.init.range,owner:null});
  if(node.type==='AssignmentExpression'&&node.operator==='='&&isPattern(node.left))patterns.push({path:pathOf.get(node),pattern:node.left.range,value:node.right.range,owner:null});
  if(node.type==='AssignmentPattern'&&isPattern(node.left))patterns.push({path:pathOf.get(node),pattern:node.left.range,value:node.right.range,owner:node.range});
  if(node.type==='TryStatement')tries.push({start:node.range[0],end:node.range[1],path:pathOf.get(node),block:node.block.range,handler:node.handler?.range??null,finalizer:node.finalizer?.range??null});
  if(!row.branch)continue;
  const cond=conditionNode(node);
  const condition=cond?slice(cond):'';
  const decide=cond?exit.get(cond):[];
  const arm=(label,child,{implicit=false}={})=>({label,start:child?.range[0]??null,end:child?.range[1]??null,line:child?lineOf(child):node.loc.end.line,endLine:child?child.loc.end.line:node.loc.end.line,segments:child?enter.get(child):null,implicit});
  let arms;
  switch(row.branch){
   case 'if':case 'conditional':arms=[arm('then',node.consequent),node.alternate?arm('else',node.alternate):arm('else',null,{implicit:true})];break;
   case 'logical':case 'logical-assign':case 'default':arms=[arm(row.branch==='default'?'default':'right',node.right),arm(row.branch==='default'?'given':'short',null,{implicit:true})];break;
   case 'optional':{
    const rest=node.type==='MemberExpression'?node.property:node.arguments[0]??null;
    arms=[rest?arm('continue',rest):arm('continue',null,{implicit:true}),arm('short',null,{implicit:true})];
    break;
   }
   case 'while':case 'for':arms=[arm('enter',node.body),arm('exit',null,{implicit:true})];break;
   case 'do-while':arms=[arm('again',node.body),arm('exit',null,{implicit:true})];break;
   case 'for-in':case 'for-of':arms=[arm('enter',node.body),arm('exit',null,{implicit:true})];break;
   case 'switch':{
    const seen=new Map();
    arms=node.cases.map(c=>{
     if(!c.test)return {...arm('default',c),caseNode:c};
     const label=`case:${conditionHash(slice(c.test))}`,n=(seen.get(label)??0)+1;seen.set(label,n);
     return {...arm(n===1?label:`${label}~${n}`,c),caseNode:c,caseTest:c.test,condition:slice(c.test)};
    });
    if(!node.cases.some(c=>!c.test))arms.push(arm('none',null,{implicit:true}));
    break;
   }
   case 'try':arms=[...node.handler?[arm('catch',node.handler)]:[],...node.finalizer?[arm('finally',node.finalizer)]:[]];break;
   default:throw Error(`分岐の種類 ${row.branch} の枝の決まりが無い`);
  }
  // Where the branch decides, and where each arm starts.
  let decision=decide;
  if(row.branch==='for-in'||row.branch==='for-of'){
   // The loop decides before each round: after its object is read, and at the end of each round.
   const head=enter.get(node.left);
   decision=[...new Set(head.flatMap(id=>seg(id).prevSegments.map(s=>s.id)))].filter(id=>segments.get(id).path===pathOf.get(node)).sort();
   arms[0].segments=head;arms[0].from='head';
  }
  if(row.branch==='for'&&!node.test)decision=[];
  if(row.branch==='switch'){
   decision=[];
   const caseEntries=node.cases.map(c=>enter.get(c));
   arms.forEach(a=>{
    if(!a.caseTest)return;
    const d=exit.get(a.caseTest);decision.push(...d);
    const others=caseEntries.filter((_,i)=>node.cases[i]!==a.caseNode).flat();
    const ways=minus(next(d),others).filter(id=>!catchEntries.has(id));
    // A case with code starts where its first statement does. After the last case, the way out of a test that does not
    // match is also no other case's start: the none arm's, not this one's.
    const body=a.caseNode.consequent.length?ways.filter(id=>enter.get(a.caseNode.consequent[0]).includes(id)):[];
    a.segments=body.length?body:ways;
   });
   const tested=arms.filter(a=>a.caseTest);
   const def=arms.find(a=>a.label==='default');
   if(def)def.segments=enter.get(def.caseNode);
   const none=arms.find(a=>a.label==='none');
   if(none){
    none.segments=tested.length?minus(next(exit.get(tested.at(-1).caseTest)),tested.at(-1).segments).filter(id=>!catchEntries.has(id)):enter.get(node.cases[0]??node)??[];
    // The last case has no code: matched or not, the flow goes on to the same place.
    if(!none.segments.length&&tested.length&&!tested.at(-1).caseNode.consequent.length){none.segments=tested.at(-1).segments;none.shared=true;tested.at(-1).shared=true;}
   }
   decision=[...new Set(decision)].sort();
  }
  if(row.branch==='try')decision=[];
  // An arm without code of its own starts where the decision goes and no other arm starts. Two such arms (an optional
  // call with no arguments) share those segments.
  const implicit=arms.filter(a=>a.implicit&&a.segments===null);
  if(implicit.length){
   const own=arms.filter(a=>a.segments!==null).flatMap(a=>a.segments);
   const rest=minus(next(decision),own).filter(id=>!catchEntries.has(id));
   for(const a of implicit){a.segments=rest;a.shared=implicit.length>1;}
  }
  // Where V8 may start the range of each arm (window), and where its count is read (at).
  const endOf=n=>n.range[1];
  for(const a of arms){
   if(a.start===null&&!(row.branch==='optional'&&a.label==='continue'))continue;
   let from=node.range[0];
   if(['if','conditional'].includes(row.branch))from=a.label==='then'?endOf(node.test):endOf(node.consequent);
   else if(['logical','logical-assign','default'].includes(row.branch))from=endOf(node.left);
   else if(row.branch==='optional')from=endOf(cond);
   else if(row.branch==='switch'){const i=node.cases.indexOf(a.caseNode);from=i>0?endOf(node.cases[i-1]):endOf(node.discriminant);}
   else if(row.branch==='try')from=a.label==='catch'?endOf(node.block):endOf(node.handler??node.block);
   a.at=a.start??endOf(cond);
   a.window=[from,a.start??node.range[1]];
  }
  const ranges=row.branch==='switch'?[node.discriminant,...node.cases.filter(c=>c.test).map(c=>c.test)]:cond?[cond]:[];
  // The segments the condition is read in (where it is decided, and on the way there): an arm is taken by an edge
  // from one of them into the arm's start, never by one from another arm (a fallthrough, the end of the other arm).
  const region=new Set(decision);
  for(const c of ranges)for(let k=indexOf.get(c);k<order.length&&order[k].range[0]<c.range[1];k++){
   if(order[k].range[1]>c.range[1])continue;
   for(const id of enter.get(order[k])??[])region.add(id);
   for(const id of exit.get(order[k])??[])region.add(id);
  }
  sites.push({kind:row.branch,node,cond,path:pathOf.get(node),ranges:row.branch==='switch'?[node.discriminant.range,...node.cases.filter(c=>c.test).map(c=>c.test.range)]:cond?[cond.range]:[]});
  branches.push({kind:row.branch,start:node.range[0],end:node.range[1],line:lineOf(node),endLine:node.loc.end.line,path:pathOf.get(node),
   condition:condition.length>CONDITION_LIMIT?`${condition.slice(0,CONDITION_LIMIT)}…`:condition,hash:conditionHash(condition),
   conditionStart:cond?.range[0]??null,conditionEnd:cond?.range[1]??null,decision,region:[...region].sort(),
   arms:arms.map(({label,start,end,line,endLine,segments:s,implicit:i,shared,condition:c,caseTest,at,window})=>({label,start,end,line,endLine,segments:[...new Set(s??[])].sort(),implicit:i,shared:!!shared,at:at??null,window:window??null,...(c===undefined?{}:{condition:c}),...(caseTest?{testEnd:caseTest.range[1]}:{})}))});
 }
 // Every read of a name the scope manager resolves or not, outside types.
 const identifierEnter=new Map();
 for(const node of order)if(node.type==='Identifier')identifierEnter.set(node.range[0],{node,segments:enter.get(node),path:pathOf.get(node)});
 const reads=new Map();
 for(const scope of source.scopeManager.scopes)for(const ref of scope.references){
  if(!ref.isRead()||ref.isValueReference===false)continue;
  const id=ref.identifier;
  if(inType(id))continue;
  const at=identifierEnter.get(id.range[0]);
  if(!at)throw Error(`参照 ${id.name}（${id.range[0]}）の所が code path に無い`);
  reads.set(id.range[0],{class:'reference',start:id.range[0],end:id.range[1],line:lineOf(id),path:at.path,segments:at.segments,name:id.name,resolved:!!ref.resolved});
 }
 occurrences.push(...[...reads.values()]);
 // The values: what each condition reads, the lexical constants, and the operations (scripts/branch-cfg-values.mjs).
 const upper=new Map(paths.map(p=>[p.id,p]));
 const groupOf=id=>{let p=upper.get(id);while(p&&p.origin!=='function'&&p.origin!=='program'&&p.codePath.upper)p=upper.get(p.codePath.upper.id);return p?.id??id;};
 const values=valueFacts({scopeManager:source.scopeManager,pathOf,groupOf,inType,enter,exit,branchSites:sites,callNodes,text});
 values.sites.forEach((v,i)=>{
  const b=branches[i];
  b.reads=v.reads;b.callInCondition=v.call;
  if(!v.decided)return;
  const label=v.decided.label??(v.decided.case>=0?b.arms[v.decided.case].label:'none');
  b.decided={value:v.decided.value,label};
 });
 values.calls.forEach((c,i)=>{callOccurrences[i].callee=c.callee;if(c.op)callOccurrences[i].op=c.op;if(c.builtin)callOccurrences[i].builtin=true;});
 return {
  defs:values.defs,operations:values.operations,
  paths:paths.map(p=>({id:p.id,origin:p.origin,start:ownerRange(p.node)[0],end:ownerRange(p.node)[1],function:isFunctionNode(p.node),initial:p.codePath.initialSegment.id,upper:p.upper,at:p.at,atOffset:p.atOffset,hoisted:p.hoisted,
   segments:[...segments.values()].filter(s=>s.path===p.id).map(({segment:s})=>[s.id,s.reachable,s.nextSegments.map(n=>n.id).sort()]).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0)})),
  branches,patterns,continuations:[...new Set(continuations)].sort((a,b)=>a-b),occurrences:occurrences.sort((a,b)=>a.start-b.start||a.end-b.end||(a.class<b.class?-1:1)),throwables,tries,
 };
}
