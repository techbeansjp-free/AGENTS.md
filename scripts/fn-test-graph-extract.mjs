/**
 * The static half of the function-level test graph (scripts/fn-test-graph.mjs): every function of the code files, with
 * its place, the hash of its body and the role its file has, and what each function calls, read from the syntax tree
 * (@babel/parser). Development only, like the file graph: scripts/ is not distributed.
 *
 * A unit is a function (a declaration, an expression, an arrow, a method) or the top level of a module (`#<module>`,
 * the code that runs when the module is loaded). Its ID names the file and the names of the functions around it, never
 * a line, so moving code does not make a new node:
 *   function:src/x.mjs#outer/inner      a function of the source, the entry, the scripts or the harness
 *   test:test/test_x.mjs                the top level of a test file (what one `node --test <file>` loads)
 *   test:test/test_x.mjs#suite > title  a test (`test(...)`, `it(...)`) or a suite (`describe(...)`)
 *   helper:test/helpers/y.mjs#name      a function only the tests use: a helper, a hook, a step definition
 *
 * The links are named no stronger than what is read (the naming rule of the code graph):
 *   calls     a call expression names the function, and the name resolves to exactly that function. Whether the call is
 *             reached at run time is not read.
 *   may_reach the function is used as a value (passed, returned, stored), a method of that name may be the callee, or
 *             a string names a file a test may start as a process. The callee is one of several, or may not be called.
 * What cannot be read (an import() of a computed name, a process started with a computed file, eval) is an unread
 * place with the unit it is in: whatever reaches that unit may reach anything, and is never reported as reaching
 * nothing.
 */
import crypto from 'node:crypto';
import path from 'node:path';
import {parse} from '@babel/parser';

const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const FUNCTION_TYPES=new Set(['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression','ObjectMethod','ClassMethod','ClassPrivateMethod']);
/** Nodes whose let, const, class and function declarations hold only inside them. */
const BLOCK_TYPES=new Set(['BlockStatement','ForStatement','ForInStatement','ForOfStatement','SwitchStatement','CatchClause','StaticBlock']);
const TEST_CALLEES=new Set(['test','it']);
const SUITE_CALLEES=new Set(['describe','suite']);
const HOOK_CALLEES=new Set(['before','after','beforeEach','afterEach']);
const STEP_CALLEES=new Set(['Given','When','Then','And','But','defineStep','Step']);
const SPAWN_CALLEES=new Set(['spawn','spawnSync','execFile','execFileSync','fork','exec','execSync']);
// Receivers whose methods are never functions of this repository: a call on them is not a possible call of a method
// written here. Anything else (a local value, a parameter) may hold an object made here.
export const GLOBAL_RECEIVERS=new Set(['JSON','Math','Object','Array','Number','String','Promise','Reflect','Symbol','console','process','Buffer','Date','RegExp','Map','Set','WeakMap','Error','URL','Intl','BigInt','Atomics','globalThis','assert','fs','path','os']);
const SKIPPED_KEYS=new Set(['type','loc','leadingComments','trailingComments','innerComments','extra','start','end','range']);
export const MODULE='<module>';

export const bodyHash=text=>`sha256:${crypto.createHash('sha256').update(text).digest('hex').slice(0,16)}`;
const literalOf=node=>{
 if(!node)return null;
 if(node.type==='StringLiteral')return node.value;
 if(node.type==='TemplateLiteral'&&node.expressions.length===0)return node.quasis[0].value.cooked;
 return null;
};
/** A test title as written: a literal, or a template with its ${...} parts kept as written. */
function titleOf(node,text){
 const value=literalOf(node);
 if(value!==null)return value;
 if(node?.type==='TemplateLiteral')return text.slice(node.start+1,node.end-1).replace(/\s+/g,' ');
 return node?`<${text.slice(node.start,node.end).replace(/\s+/g,' ').slice(0,60)}>`:'<無題>';
}
/** The dotted name of a callee (a.b.c), or null when a part is not a plain name. */
function dotted(node){
 if(!node)return null;
 if(node.type==='Identifier')return node.name;
 if(node.type==='ThisExpression')return 'this';
 if(node.type==='MemberExpression'&&!node.computed&&node.property.type==='Identifier'){const base=dotted(node.object);return base===null?null:`${base}.${node.property.name}`;}
 return null;
}
const keyName=node=>node.type==='Identifier'?node.name:node.type==='PrivateName'?`#${node.id.name}`:literalOf(node)??(node.type==='NumericLiteral'?String(node.value):null);
/** The identifiers a binding pattern declares. */
function patternNames(node,out=[]){
 if(!node)return out;
 if(node.type==='Identifier')out.push(node.name);
 else if(node.type==='ObjectPattern')for(const p of node.properties)patternNames(p.type==='RestElement'?p.argument:p.value,out);
 else if(node.type==='ArrayPattern')for(const e of node.elements)patternNames(e,out);
 else if(node.type==='AssignmentPattern')patternNames(node.left,out);
 else if(node.type==='RestElement')patternNames(node.argument,out);
 else if(node.type==='TSParameterProperty')patternNames(node.parameter,out);
 return out;
}
/** The source a call loads when it is `import('x')`, `await import('x')` or `require('x')`: {literal} or {computed}. */
function loaded(node){
 let at=node;
 if(at?.type==='AwaitExpression')at=at.argument;
 if(at?.type==='ImportExpression')return literalOf(at.source)!==null?{literal:literalOf(at.source)}:{computed:true};
 if(at?.type==='CallExpression'&&(at.callee.type==='Import'||(at.callee.type==='Identifier'&&at.callee.name==='require'))){
  const value=literalOf(at.arguments[0]);
  return value!==null?{literal:value}:{computed:true};
 }
 return null;
}

/**
 * The units of one code file and what they refer to, before names across files are resolved.
 * role: the file's role; it decides the kind of each unit (a test file's callbacks of test() are tests, its other
 * functions are helpers; a test-helper file has helpers; any other file has functions).
 * A file that does not parse fails: a file skipped silently would look like a file nothing reaches.
 * onNode(node, {parent, key, unit}) is called once for every syntax node of the one parse, with the index of the unit it
 * stands in (a function is its own unit), so another kind of node (a branch) can be read from the same walk without
 * parsing again.
 */
export function extractFile(file,text,role,{onNode=null}={}){
 let ast;
 try{
  ast=parse(text,{sourceType:'module',createImportExpressions:true,allowReturnOutsideFunction:true,allowAwaitOutsideFunction:true,errorRecovery:false,plugins:/\.(?:ts|mts|cts)$/.test(file)?['typescript']:[]});
 }catch(error){throw Error(`${file} を構文として読めない（${error.message}）。読めない file を飛ばさない`,{cause:error});}
 const lineAt=offset=>{let lo=0,hi=lineStarts.length-1;while(lo<hi){const mid=(lo+hi+1)>>1;if(lineStarts[mid]<=offset)lo=mid;else hi=mid-1;}return lo+1;};
 const lineStarts=[0];for(let i=0;i<text.length;i++)if(text.charCodeAt(i)===10)lineStarts.push(i+1);
 const testFile=role==='test',helperFile=role==='test-helper';
 const units=[{name:MODULE,kind:testFile?'test':helperFile?'helper':'function',level:testFile?'file':'module',parent:-1,start:0,end:text.length,line:1,endLine:lineStarts.length,hash:bodyHash(text),scope:new Map(),title:null,member:null}];
 const refs=[],imports=[],exportsMap=new Map(),stars=[],unread=[],literals=[],assigns=[],writes=[];
 // While the arguments of an assert call are read, every call and every name read there is asserted on.
 let assertDepth=0;
 const callStartOf=(parent,key)=>isCallee(null,parent,key)?parent.start:null;
 const used=new Map();
 const unique=(parent,name)=>{const key=`${parent}\0${name}`;const n=(used.get(key)??0)+1;used.set(key,n);return n===1?name:`${name}~${n}`;};
 // A unit's names, each with the bindings it has: one for the whole unit (block null), or one per block (let, const,
 // class and function in a block, a catch parameter) that holds only inside that block. The first binding of a name
 // in one place is kept.
 let blocks=[];
 const declare=(unit,name,binding,{var:whole=false,block:own=null}={})=>{
  const block=own??(whole||unit!==blockUnit?null:blocks.at(-1)??null);
  const scope=units[unit].scope;
  if(!scope.has(name))scope.set(name,[]);
  const list=scope.get(name);
  if(!list.some(b=>(b.block?.[0]??-1)===(block?.[0]??-1)))list.push({...binding,block});
 };
 let blockUnit=0;
 const shadow=(unit,names,options)=>{for(const name of names)declare(unit,name,{shadow:true},options);};

 function newUnit(node,parent,name,{kind,level=null,title=null,own=null,literal=null,member=null,step=null}={}){
  const fullName=parent===0?name:`${units[parent].name}/${name}`;
  const unitKind=kind??(testFile||helperFile?'helper':'function');
  // V8 starts a static method after the word static (and the space after it); Babel starts it at the word.
  let v8start=null;
  if((node.type==='ClassMethod'||node.type==='ClassPrivateMethod')&&node.static){v8start=node.start+'static'.length;while(/\s/.test(text[v8start]))v8start++;}
  const index=units.push({name:unique(parent,fullName),kind:unitKind,level,parent,start:node.start,end:node.end,v8start,line:lineAt(node.start),endLine:lineAt(node.end),hash:bodyHash(text.slice(node.start,node.end)),scope:new Map(),title,own,literal,member,step})-1;
  shadow(index,node.params?.flatMap(p=>patternNames(p))??[]);
  return index;
 }
 /** The name a function gets from where it stands; the test, suite, hook or step it is the callback of. */
 function context(node,parent,key){
  if(node.type==='FunctionDeclaration')return {name:node.id?.name??'default'};
  if(node.type==='ObjectMethod')return {name:keyName(node.key)??'<key>',member:keyName(node.key)};
  if(node.type==='ClassMethod'||node.type==='ClassPrivateMethod')return {name:keyName(node.key)??'<key>',member:keyName(node.key)};
  if(!parent)return {name:'<anonymous>'};
  if(parent.type==='VariableDeclarator'&&parent.id.type==='Identifier')return {name:parent.id.name};
  if(parent.type==='AssignmentExpression')return {name:dotted(parent.left)??'<assigned>',member:parent.left.type==='MemberExpression'?keyName(parent.left.property):null};
  if(parent.type==='ObjectProperty'||parent.type==='ClassProperty'||parent.type==='ClassPrivateProperty')return {name:keyName(parent.key)??'<key>',member:keyName(parent.key)};
  if(parent.type==='ExportDefaultDeclaration')return {name:'default'};
  if((parent.type==='CallExpression'||parent.type==='NewExpression')&&key==='arguments'){
   const callee=dotted(parent.callee)??'<call>',base=callee.split('.')[0],last=callee.split('.').at(-1);
   const named=parent.arguments[0]&&parent.arguments[0]!==node?titleOf(parent.arguments[0],text):null;
   // Whether the title is known as Node will match it: a literal. A template's ${...} is filled in only when it runs.
   const literal=named!==null&&literalOf(parent.arguments[0])!==null;
   if(testFile||helperFile){
    if((TEST_CALLEES.has(base)||(last==='test'&&callee!=='test'))&&named!==null)return {name:named,kind:'test',level:'case',title:named,literal};
    if(SUITE_CALLEES.has(base)&&named!==null)return {name:named,kind:'test',level:'suite',title:named,literal};
    if(HOOK_CALLEES.has(base)||HOOK_CALLEES.has(last))return {name:last,kind:'helper'};
   }
   if(STEP_CALLEES.has(callee)&&parent.arguments[0]&&parent.arguments[0]!==node){
    const pattern=parent.arguments[0];
    const step=pattern.type==='RegExpLiteral'?{regex:pattern.pattern,flags:pattern.flags}:literalOf(pattern)!==null?{expression:literalOf(pattern)}:null;
    if(step)return {name:`${callee} ${step.regex??step.expression}`,kind:'helper',step:{keyword:callee,...step}};
   }
   return {name:`${last}:arg`};
  }
  return {name:'<anonymous>'};
 }
 /** A test inside a test (a suite's tests, a subtest): its title carries the titles around it. */
 const titled=(parent,name)=>{let at=parent;while(at>0&&units[at].kind!=='test')at=units[at].parent;return at>0?`${units[at].title} > ${name}`:name;};

 function visit(node,parent,key,unit,classInfo){
  if(Array.isArray(node)){for(const item of node)visit(item,parent,key,unit,classInfo);return;}
  if(!isObject(node)||typeof node.type!=='string')return;
  if(node.type==='ObjectPattern')for(const p of node.properties)if(p.type==='ObjectProperty')PATTERN_PROPERTIES.add(p);
  let here=unit,cls=classInfo;
  if(FUNCTION_TYPES.has(node.type)){
   const found=context(node,parent,key);
   let name=found.name;
   const direct=cls&&(node===cls.direct||parent===cls.direct);
   if(direct)name=`${cls.name}.${name}`;
   if(found.kind==='test')name=titled(unit,found.name);
   // A test's ID carries the titles of the suites around it, not the names of the functions around it.
   here=newUnit(node,found.kind==='test'?0:unit,name,{kind:found.kind,level:found.level,title:found.kind==='test'?name:null,own:found.kind==='test'?found.name:null,literal:found.kind==='test'?found.literal:null,member:found.member??null,step:found.step??null});
   if(found.kind==='test')units[here].parent=unit;
   // How the unit around it comes to run this one. A function bound to a name runs when the name is called (read from
   // the references); one called where it is written (an IIFE) runs with it; any other (a callback, a returned or
   // stored function, a method of an object not bound to a name) may run once the unit around it has made it.
   const named=node.type==='FunctionDeclaration'||direct||['VariableDeclarator','AssignmentExpression','ExportDefaultDeclaration'].includes(parent?.type);
   units[here].via=found.kind==='test'?null:(parent?.type==='CallExpression'&&key==='callee')?'iife':named?null:'value';
   if(node.type==='FunctionDeclaration'&&node.id)declare(unit,node.id.name,{unit:here});
   if(node.type==='FunctionExpression'&&node.id)declare(here,node.id.name,{unit:here});
  }
  if(onNode)onNode(node,{parent,key,unit:here});
  switch(node.type){
   case 'ImportDeclaration':{
    imports.push({source:node.source.value,line:lineAt(node.start),unit:0});
    for(const s of node.specifiers){
     if(s.type==='ImportNamespaceSpecifier')declare(0,s.local.name,{ns:node.source.value});
     else declare(0,s.local.name,{import:{source:node.source.value,name:s.type==='ImportDefaultSpecifier'?'default':keyName(s.imported)}});
    }
    return;
   }
   case 'ExportAllDeclaration':imports.push({source:node.source.value,line:lineAt(node.start),unit:0});stars.push(node.source.value);return;
   case 'ExportNamedDeclaration':{
    if(node.source){
     imports.push({source:node.source.value,line:lineAt(node.start),unit:0});
     for(const s of node.specifiers)exportsMap.set(keyName(s.exported),s.type==='ExportNamespaceSpecifier'?{ns:node.source.value}:{import:{source:node.source.value,name:keyName(s.local)}});
     return;
    }
    for(const s of node.specifiers)exportsMap.set(keyName(s.exported),{local:s.local.name});
    const d=node.declaration;
    if(d?.type==='FunctionDeclaration'||d?.type==='ClassDeclaration')exportsMap.set(d.id.name,{local:d.id.name});
    if(d?.type==='VariableDeclaration')for(const v of d.declarations)for(const n of patternNames(v.id))exportsMap.set(n,{local:n});
    visit(d,node,'declaration',unit,cls);
    return;
   }
   case 'ExportDefaultDeclaration':{
    const d=node.declaration;
    if(d.type==='Identifier')exportsMap.set('default',{local:d.name});
    else if(FUNCTION_TYPES.has(d.type)){const at=units.length;visit(d,node,'declaration',unit,cls);exportsMap.set('default',{unit:at});return;}
    else if((d.type==='ClassDeclaration'||d.type==='ClassExpression')&&d.id)exportsMap.set('default',{local:d.id.name});
    visit(d,node,'declaration',unit,cls);
    return;
   }
   case 'VariableDeclarator':{
    const init=node.init;
    const whole={var:parent?.kind==='var'};
    if(node.id.type==='Identifier'&&init&&FUNCTION_TYPES.has(init.type)){const at=units.length;visit(init,node,'init',unit,cls);declare(unit,node.id.name,{unit:at},whole);return;}
    const load=loaded(init);
    if(load&&node.id.type==='ObjectPattern'&&load.literal!==undefined){
     for(const p of node.id.properties){
      if(p.type==='RestElement'){shadow(unit,patternNames(p.argument),whole);continue;}
      const local=patternNames(p.value)[0];
      if(local)declare(unit,local,{import:{source:load.literal,name:keyName(p.key)}},whole);
     }
     visit(node.id,node,'id',unit,cls);
     visit(init,node,'init',unit,cls);
     return;
    }
    if(load&&node.id.type==='Identifier'&&load.literal!==undefined){declare(unit,node.id.name,{ns:load.literal},whole);visit(init,node,'init',unit,cls);return;}
    if(node.id.type==='Identifier'&&init?.type==='ObjectExpression'){
     const members=new Map();
     declare(unit,node.id.name,{object:members},whole);
     for(const p of init.properties){
      if(p.type==='SpreadElement'){visit(p,init,'properties',unit,cls);continue;}
      const before=units.length;
      visit(p,init,'properties',unit,{name:node.id.name,methods:members,direct:p});
      const value=p.type==='ObjectMethod'?p:p.value;
      if(value&&FUNCTION_TYPES.has(value.type)&&units.length>before)members.set(keyName(p.key),before);
      else if(p.type==='ObjectProperty'&&!p.computed&&p.value?.type==='Identifier')members.set(keyName(p.key),{alias:p.value.name});
     }
     return;
    }
    if(node.id.type==='Identifier'&&(init?.type==='ClassExpression'))return visitClass(init,node.id.name,unit);
    shadow(unit,patternNames(node.id),whole);
    // A pattern's defaults are code too (a function in `const {f=()=>1}=x` is a unit).
    if(node.id.type!=='Identifier')visit(node.id,node,'id',unit,cls);
    const call=init?.type==='AwaitExpression'?init.argument:init;
    if(call&&(call.type==='CallExpression'||call.type==='NewExpression'))assigns.push({unit,names:patternNames(node.id),callStart:call.start,at:node.start});
    visit(init,node,'init',unit,cls);
    return;
   }
   case 'AssignmentExpression':{
    const call=node.right?.type==='AwaitExpression'?node.right.argument:node.right;
    if(node.left.type==='Identifier'&&call&&(call.type==='CallExpression'||call.type==='NewExpression'))assigns.push({unit,names:[node.left.name],callStart:call.start,at:node.start});
    // Every write to a name, so a result overwritten before the assert is not taken as asserted.
    for(const name of patternNames(node.left))writes.push({unit,name,at:node.start});
    break;
   }
   case 'UpdateExpression':if(node.argument.type==='Identifier')writes.push({unit,name:node.argument.name,at:node.start});break;
   case 'ClassDeclaration':return visitClass(node,node.id?.name??'default',unit);
   case 'ClassExpression':return visitClass(node,node.id?.name??'<class>',unit);
   case 'CatchClause':if(node.param)shadow(unit,patternNames(node.param),{block:[node.start,node.end]});break;
   case 'Identifier':{
    if(isReference(node,parent,key))refs.push({unit,name:node.name,call:isCallee(node,parent,key),callStart:callStartOf(parent,key),asserted:assertDepth>0,line:lineAt(node.start),at:node.start});
    return;
   }
   case 'MemberExpression':case 'OptionalMemberExpression':{
    if(!node.computed&&node.property.type==='Identifier'){
     const call=isCallee(node,parent,key);
     const callStart=callStartOf(parent,key),asserted=assertDepth>0;
     if(node.object.type==='Identifier'){refs.push({unit,name:node.object.name,member:node.property.name,call,callStart,asserted,line:lineAt(node.start),at:node.start});return;}
     if(node.object.type==='ThisExpression'&&cls){refs.push({unit,thisOf:cls.methods,member:node.property.name,call,callStart,asserted,line:lineAt(node.start)});return;}
     if(call)refs.push({unit,method:node.property.name,callStart,asserted,line:lineAt(node.start)});
    }
    break;
   }
   case 'ImportExpression':{
    const value=literalOf(node.source);
    if(value!==null)imports.push({source:value,line:lineAt(node.start),unit:here,dynamic:true});
    else unread.push({unit:here,line:lineAt(node.start),what:`import() の読み込む先を読めない（${node.source.type}）`,cause:'dynamic-import'});
    break;
   }
   case 'CallExpression':case 'OptionalCallExpression':case 'NewExpression':{
    if(node.callee.type==='Import'||(node.callee.type==='Identifier'&&node.callee.name==='require')){
     const value=literalOf(node.arguments[0]);
     if(value!==null)imports.push({source:value,line:lineAt(node.start),unit:here,dynamic:true});
     else unread.push({unit:here,line:lineAt(node.start),what:`${node.callee.type==='Import'?'import()':'require()'} の読み込む先を読めない`,cause:'dynamic-import'});
    }
    if(node.callee.type==='Identifier'&&(node.callee.name==='eval'||(node.type==='NewExpression'&&node.callee.name==='Function')))unread.push({unit:here,line:lineAt(node.start),what:`${node.callee.name} で作るコードを読めない`,cause:'eval'});
    const callee=dotted(node.callee),last=callee?.split('.').at(-1);
    if(SPAWN_CALLEES.has(last))literals.push({unit:here,line:lineAt(node.start),start:node.start,end:node.end,spawn:true,args:node.arguments.map(a=>literalOf(a)??(a.type==='MemberExpression'&&dotted(a)==='process.execPath'?'node':null))});
    // path.join(root,'bin','x.mjs') and new URL('../bin/x.mjs',import.meta.url) name a file only when joined.
    const parts=node.arguments.map(literalOf).filter(v=>v!==null);
    if(parts.length>1)literals.push({unit:here,line:lineAt(node.start),at:node.start,value:parts.join('/')});
    if(node.type==='NewExpression'&&callee==='URL'&&parts.length===1)literals.push({unit:here,line:lineAt(node.start),at:node.start,value:parts[0],relative:true});
    break;
   }
   case 'StringLiteral':case 'TemplateLiteral':{
    const value=literalOf(node);
    if(value!==null&&!(parent?.type==='ImportDeclaration'||parent?.type==='ExportNamedDeclaration'||parent?.type==='ExportAllDeclaration'))literals.push({unit:here,line:lineAt(node.start),at:node.start,value});
    break;
   }
   default:break;
  }
  // A block of this unit (not a function's body, which is the unit itself) bounds the names declared in it.
  const isFunction=FUNCTION_TYPES.has(node.type);
  const opens=!isFunction&&(BLOCK_TYPES.has(node.type)&&!(FUNCTION_TYPES.has(parent?.type)&&key==='body'));
  const savedBlocks=blocks,savedUnit=blockUnit;
  if(isFunction){blocks=[];blockUnit=here;}
  if(opens)blocks=[...blocks,[node.start,node.end]];
  try{
  for(const k in node){
   if(SKIPPED_KEYS.has(k))continue;
   const value=node[k];
   if(FUNCTION_TYPES.has(node.type)&&(k==='id'||k==='key'))continue;
   if((node.type==='ObjectProperty'||node.type==='ClassProperty'||node.type==='ObjectMethod')&&k==='key'&&!node.computed)continue;
   if(!value||typeof value!=='object')continue;
   const asserting=k==='arguments'&&isAssertCall(node);
   if(asserting)assertDepth++;
   visit(value,node,k,here,cls);
   if(asserting)assertDepth--;
  }
  }finally{blocks=savedBlocks;blockUnit=savedUnit;}
 }
 function visitClass(node,name,unit){
  const methods=new Map();
  declare(unit,name,{object:methods,cls:true});
  if(node.superClass)visit(node.superClass,node,'superClass',unit,null);
  for(const member of node.body.body){
   const before=units.length;
   visit(member,node.body,'body',unit,{name,methods,direct:member});
   const value=member.type==='ClassMethod'||member.type==='ClassPrivateMethod'?member:member.value;
   if(value&&FUNCTION_TYPES.has(value.type)&&units.length>before)methods.set(keyName(member.key),before);
  }
 }
 visit(ast.program.body,ast.program,'body',0,null);
 return {file,role,units,refs,imports,exports:exportsMap,stars,unread,literals,assigns,writes};
}

/** assert(...), assert.x(...), t.assert.x(...), expect(...): what their arguments compute is asserted on. */
function isAssertCall(node){
 if(node.type!=='CallExpression'&&node.type!=='OptionalCallExpression')return false;
 const callee=dotted(node.callee);
 if(callee===null)return false;
 const parts=callee.split('.');
 return parts[0]==='assert'||parts[0]==='expect'||(parts.length>=2&&parts[1]==='assert');
}

function isCallee(node,parent,key){
 return (parent?.type==='CallExpression'||parent?.type==='OptionalCallExpression'||parent?.type==='NewExpression')&&key==='callee'
  ||parent?.type==='TaggedTemplateExpression'&&key==='tag';
}
// The properties of a destructuring pattern: their value names a binding, not a read (`const {f}=x` reads no `f`).
const PATTERN_PROPERTIES=new WeakSet();
function isReference(node,parent,key){
 if(!parent)return false;
 switch(parent.type){
  case 'MemberExpression':case 'OptionalMemberExpression':return key==='object'||parent.computed;
  case 'ObjectProperty':return PATTERN_PROPERTIES.has(parent)?parent.computed&&key==='key':key==='value'||parent.computed&&key==='key';
  case 'ClassProperty':case 'ClassMethod':case 'ObjectMethod':case 'ClassPrivateProperty':return key==='value'||(parent.computed&&key==='key');
  case 'VariableDeclarator':return key==='init';
  case 'FunctionDeclaration':case 'FunctionExpression':case 'ArrowFunctionExpression':return key==='body';
  case 'ImportSpecifier':case 'ImportDefaultSpecifier':case 'ImportNamespaceSpecifier':case 'ExportSpecifier':case 'ExportNamespaceSpecifier':return false;
  case 'LabeledStatement':case 'BreakStatement':case 'ContinueStatement':return false;
  case 'CatchClause':return false;
  case 'AssignmentPattern':return key==='right';
  case 'ArrayPattern':case 'ObjectPattern':case 'RestElement':return false;
  case 'MetaProperty':return false;
  case 'ClassDeclaration':case 'ClassExpression':return key==='superClass';
  case 'TSTypeReference':case 'TSQualifiedName':case 'TSTypeQuery':case 'TSExpressionWithTypeArguments':case 'TSInterfaceHeritage':return false;
  default:return !parent.type.startsWith('TS')||parent.type==='TSAsExpression'||parent.type==='TSNonNullExpression'||parent.type==='TSSatisfiesExpression';
 }
}

/** The file an import names, from the importing file; null for a package or a file that is not parsed. */
export function resolveSource(specifier,from,files){
 if(!specifier.startsWith('.')&&!specifier.startsWith('/'))return null;
 const target=path.posix.normalize(path.posix.join(path.posix.dirname(from),specifier));
 if(files.has(target))return target;
 if(/\.(?:ts|mts|cts)$/.test(from)){
  const ts=target.replace(/\.js$/,'.ts').replace(/\.mjs$/,'.mts').replace(/\.cjs$/,'.cts');
  if(files.has(ts))return ts;
 }
 for(const ext of ['.mjs','.js','.ts'])if(files.has(target+ext))return target+ext;
 return null;
}
