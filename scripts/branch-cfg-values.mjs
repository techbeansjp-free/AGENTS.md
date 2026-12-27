/**
 * The values part of the branch graph (scripts/branch-cfg.mjs), read with ESLint's scope manager (its public API) while
 * scripts/branch-cfg-facts.mjs walks one file. Development only, like the other extractors in scripts/.
 *
 * What it gives, by offset only (so it is cached with the file's other facts):
 *   defs        the definitions a branch's condition reads: a parameter, an import, a function or class name, a write
 *               (a declaration's value, an assignment, a destructuring, a loop variable), or a declaration without a
 *               value (undefined). Each has where its value comes from (source, below) and its order among the
 *               definitions of the same name in its function (the ID's ordinal; no line number).
 *   reads       for each branch, every name its condition reads (and the case tests of a switch), with the definitions
 *               that may give the value (certain when there is only one and it cannot be read before it is made), or
 *               global (a name the language defines, such as undefined or Math), or unknown (a name no declaration in
 *               the file gives)
 *   decided     for each branch whose condition is a lexical constant of its own function, the value and the arm it
 *               takes. Only literals and const names with a literal value in the same function are read
 *               (a small abstract interpretation that propagates lexical constants only); anything else is not decided
 *   operations  for each call, the operation it is when the label set below names it, and the places that may be one
 *               but cannot be read (unsure)
 *
 * The sources of a definition: param, import, function, literal, call, local (any other value, an element of a
 * destructuring or a loop, a caught error, ++ or +=). A read from another function than the definition's is capture.
 */

import {isBuiltin} from 'node:module';

/** The definition types of ESLint's scope manager and typescript-eslint's; any other fails the file (nothing skipped). */
export const DEF_TYPES=new Set(['Parameter','ImportBinding','FunctionName','ClassName','CatchClause','Variable','Type','TSEnumName','TSModuleName','ImplicitGlobalVariable']);
export const SOURCES=['param','import','function','literal','call','local'];

/**
 * The operations the guard report looks for: a deletion, a change of permission, or a change outside the process (a
 * command run, a request sent, a signal to another process). Named by module and export, read through the binding the
 * name resolves to (an import, possibly renamed, or a destructuring of the module), never by the name as written. Not
 * here: writes and renames of files, SQL, calls through the repository's own functions that do these (the callee's
 * body is not read: cross-function), and modules other than these.
 */
/** A table read by names from the source: no prototype, so a name such as constructor or toString is not in it. */
const table=o=>Object.freeze(Object.assign(Object.create(null),o));
export const OPERATIONS=table({
 fs:{delete:['rm','rmSync','rmdir','rmdirSync','unlink','unlinkSync'],permission:['chmod','chmodSync','chown','chownSync','lchmod','lchmodSync','lchown','lchownSync','fchmod','fchmodSync','fchown','fchownSync']},
 'fs/promises':{delete:['rm','rmdir','unlink'],permission:['chmod','chown','lchmod','lchown']},
 child_process:{external:['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork']},
 http:{external:['request']},
 https:{external:['request']},
});
/** Names the language or Node defines that are such operations (not imported). */
export const GLOBAL_OPERATIONS=table({fetch:'external',process:table({kill:'external',setuid:'permission',setgid:'permission',seteuid:'permission',setegid:'permission',setgroups:'permission'})});
const GLOBAL_HOLDERS=new Set(['globalThis','global','self','window']);
const moduleName=source=>typeof source==='string'?source.replace(/^node:/,''):null;
const opIn=(module,name)=>{
 const row=OPERATIONS[module];
 if(!row||typeof name!=='string')return null;
 for(const [op,names] of Object.entries(row))if(names.includes(name))return op;
 return null;
};

/**
 * The calls known not to check (the guard report counts them neither as a check nor as an unread call that may check).
 * Only what is listed is known; anything else stays unread. A call is known when its callee resolves, through its
 * binding (never by the name as written), to one of these, and either the function is one that calls no function given
 * to it (NO_CALLBACK) or every argument is certainly not a function (a literal, a template, an arithmetic or a
 * comparison):
 *   modules    BUILTIN_MODULES, imported by a specifier Node defines (node:path, path). Of a module only the functions listed by name (NO_CALLBACK_MODULES) are known without the argument rule. Not fs's access (it throws when
 *              a permission is missing, so it is a check); no other module (assert, process, events, timers, console,
 *              vm, ... call other code, emit to listeners or throw to check)
 *   globals    BUILTIN_GLOBALS, ECMAScript names no declaration in the file gives. Not eval, Function, Reflect, Proxy,
 *              nor the host's (console, process, URL, Buffer, timers)
 *   literals   a method of a string, regular expression, array or template written there (never of a value whose type
 *              is not read, such as x.join)
 * What a value does when it is converted or iterated (toString, a getter, toJSON, an iterator) is not read.
 */
export const BUILTIN_MODULES=new Set(['fs','fs/promises','path','path/posix','path/win32','os','url']);
export const BUILTIN_GLOBALS=new Set(['Object','Array','String','Number','Boolean','Symbol','BigInt','Math','JSON','Date','RegExp','Promise','Map','Set','WeakMap','WeakSet','Error','TypeError','RangeError','SyntaxError','ReferenceError','EvalError','URIError','AggregateError','ArrayBuffer','DataView','Int8Array','Uint8Array','Uint8ClampedArray','Int16Array','Uint16Array','Int32Array','Uint32Array','Float32Array','Float64Array','BigInt64Array','BigUint64Array','parseInt','parseFloat','isNaN','isFinite','encodeURI','encodeURIComponent','decodeURI','decodeURIComponent']);
/** The functions of a known module or global that call no function given to them (the most arguments, when a later one may be). */
const NO_CALLBACK_GLOBALS=table({
 Math:'*',Number:'*',String:['','fromCharCode','fromCodePoint'],Boolean:[''],Symbol:[''],BigInt:[''],Date:['','now','parse','UTC'],RegExp:[''],
 parseInt:[''],parseFloat:[''],isNaN:[''],isFinite:[''],encodeURI:[''],encodeURIComponent:[''],decodeURI:[''],decodeURIComponent:[''],
 Error:[''],TypeError:[''],RangeError:[''],SyntaxError:[''],ReferenceError:[''],EvalError:[''],URIError:[''],
 Object:['keys','values','entries','fromEntries','assign','freeze','isFrozen','seal','isSealed','create','getPrototypeOf','getOwnPropertyNames','hasOwn','is'],
 Array:['isArray','of'],Map:[''],Set:[''],JSON:table({parse:1,stringify:1}),
});
/** The module functions that call no function given to them, by name (no pattern: fs's cp and glob take a filter; a
 * class's prototype method may take one). One member only (path.posix.join is path/posix's join). Not fs's access. */
const PATH_FUNCTIONS=['join','resolve','dirname','basename','extname','relative','normalize','isAbsolute','parse','format','toNamespacedPath','matchesGlob'];
const NO_CALLBACK_MODULES=table({
 path:PATH_FUNCTIONS,'path/posix':PATH_FUNCTIONS,'path/win32':PATH_FUNCTIONS,
 os:['tmpdir','homedir','platform','type','arch','release','hostname','cpus','totalmem','freemem','userInfo','networkInterfaces','availableParallelism','uptime','loadavg','endianness','machine','version'],
 url:['fileURLToPath','pathToFileURL','domainToASCII','domainToUnicode','urlToHttpOptions'],
 fs:['readFileSync','writeFileSync','appendFileSync','mkdirSync','mkdtempSync','existsSync','statSync','lstatSync','fstatSync','readdirSync','realpathSync','readlinkSync','openSync','closeSync','readSync','writeSync','fsyncSync','ftruncateSync','truncateSync','copyFileSync','renameSync','symlinkSync','linkSync','utimesSync','futimesSync','opendirSync','createReadStream','createWriteStream'],
 'fs/promises':['readFile','writeFile','appendFile','mkdir','mkdtemp','stat','lstat','readdir','realpath','readlink','open','copyFile','rename','symlink','link','utimes','truncate','opendir'],
});
const noCallback=(root,names,argc)=>{
 if(root.module){
  return names.length===1&&(NO_CALLBACK_MODULES[root.module]??[]).includes(names[0]);
 }
 const row=NO_CALLBACK_GLOBALS[root.global];
 if(row==='*')return names.length<=1;
 const name=names.length===0?'':names.length===1?names[0]:null;
 if(name===null||!row)return false;
 if(Array.isArray(row))return row.includes(name);
 return typeof row[name]==='number'&&argc<=row[name];
};
/** A module specifier Node defines whose calls may be known (BUILTIN_MODULES). */
const knownModule=source=>typeof source==='string'&&isBuiltin(source)&&BUILTIN_MODULES.has(moduleName(source));

const WRAPPERS=new Set(['TSAsExpression','TSSatisfiesExpression','TSNonNullExpression','TSTypeAssertion','TSInstantiationExpression']);
const unwrap=node=>{let n=node;while(n&&(WRAPPERS.has(n.type)||n.type==='ChainExpression'))n=n.expression;return n;};
const CALLS=new Set(['CallExpression','NewExpression','TaggedTemplateExpression','ImportExpression']);
const FOR_IN_OF=new Set(['ForInStatement','ForOfStatement']);

/** A primitive value read from the source, or NONE when it is not a lexical constant. */
export const NONE=Symbol('none');
const primitive=v=>v===null||['undefined','boolean','number','string','bigint'].includes(typeof v);
/** The value as it is shown in the graph (the branch's value prop). */
export function repr(v){
 if(typeof v==='string')return JSON.stringify(v);
 if(typeof v==='bigint')return `${v}n`;
 if(Object.is(v,-0))return '-0';
 return String(v);
}

/**
 * The values facts of one file. `pathOf` gives the code path each node is in, `groupOf` the function code path a code
 * path belongs to (a class field initializer and a static block belong to the function around them).
 */
export function valueFacts({scopeManager,pathOf,groupOf,inType,enter,exit,branchSites,callNodes,text}){
 const refOf=new Map();
 for(const scope of scopeManager.scopes)for(const ref of scope.references)refOf.set(ref.identifier,ref);
 // ---- The definitions of each variable, made once.
 const defsByVar=new Map();
 const all=[];
 const defsOf=variable=>{
  if(defsByVar.has(variable))return defsByVar.get(variable);
  let out=[];
  if(variable.defs.length===0)out=null;
  const at=new Map();
  for(const d of variable.defs){
   if(!DEF_TYPES.has(d.type))throw Error(`定義の種類 ${d.type}（${variable.name}）の決まりが無い。黙って読み飛ばさない`);
   if(d.type==='Type'){out=null;break;}
   const path=pathOf.get(variable.scope.variableScope.block);
   const base={name:variable.name,start:d.name.range[0],end:d.name.range[1],line:d.name.loc.start.line,path,var:variable.name};
   if(d.type==='Parameter')at.set(base.start,{...base,source:'param'});
   else if(d.type==='ImportBinding')at.set(base.start,{...base,source:'import'});
   else if(d.type==='FunctionName'||d.type==='ClassName')at.set(base.start,{...base,source:'function'});
   else if(d.type==='CatchClause'||d.type==='TSEnumName'||d.type==='TSModuleName'||d.type==='ImplicitGlobalVariable')at.set(base.start,{...base,source:'local'});
   else if(d.type==='Variable'){
    const loop=d.parent?.parent&&FOR_IN_OF.has(d.parent.parent.type)&&d.parent.parent.left===d.parent;
    if(!d.node.init&&!loop)at.set(base.start,{...base,source:'literal',value:undefined,constant:d.parent.kind==='const'});
   }
  }
  if(out){
   for(const r of variable.references){
    if(!r.isWrite())continue;
    const id=r.identifier;
    if(at.has(id.range[0]))continue;
    at.set(id.range[0],{name:variable.name,start:id.range[0],end:id.range[1],line:id.loc.start.line,path:pathOf.get(id),...classify(id,r,variable)});
   }
   out=[...at.values()].sort((a,b)=>a.start-b.start);
   out.kind=variable.defs[0]?.type==='Variable'?variable.defs[0].parent.kind:variable.defs[0]?.type;
   for(const d of out)all.push(d);
  }
  defsByVar.set(variable,out);
  return out;
 };
 // Where a write's value comes from; whether it is a const name's own literal value (for the lexical constants).
 function classify(id,ref,variable){
  const parent=id.parent;
  const direct=(parent.type==='VariableDeclarator'&&parent.id===id)||(parent.type==='AssignmentExpression'&&parent.left===id&&parent.operator==='=');
  const loop=parent.type==='VariableDeclarator'&&parent.parent?.parent&&FOR_IN_OF.has(parent.parent.parent.type)&&parent.parent.parent.left===parent.parent;
  const loopAssign=FOR_IN_OF.has(parent.type)&&parent.left===id;
  const value=unwrap(ref.writeExpr);
  if(loop||loopAssign||!value)return {source:'local'};
  if(!direct)return {source:CALLS.has(unwrap(value.type==='AwaitExpression'?value.argument:value)?.type)?'call':'local'};
  const v=unwrap(value.type==='AwaitExpression'?value.argument:value);
  if(CALLS.has(v?.type))return {source:'call'};
  const kind=variable.defs[0]?.type==='Variable'?variable.defs[0].parent.kind:null;
  if(literalOnly(value))return {source:'literal',valueNode:value,constant:kind==='const'};
  return {source:'local',valueNode:value,constant:kind==='const'};
 }
 const literalOnly=node=>{
  const n=unwrap(node);
  if(!n)return false;
  switch(n.type){
   case 'Literal':return !n.regex;
   case 'TemplateLiteral':return n.expressions.every(literalOnly);
   case 'UnaryExpression':return n.operator!=='delete'&&literalOnly(n.argument);
   case 'BinaryExpression':case 'LogicalExpression':return literalOnly(n.left)&&literalOnly(n.right);
   case 'ConditionalExpression':return literalOnly(n.test)&&literalOnly(n.consequent)&&literalOnly(n.alternate);
   case 'Identifier':{const r=refOf.get(n);return !!r?.resolved&&r.resolved.defs.length===0&&['undefined','NaN','Infinity'].includes(n.name);}
   default:return false;
  }
 };

 // ---- The lexical constants: literals, and const names of the same function whose value is one.
 const evaluate=(node,path,depth=0)=>{
  const n=unwrap(node);
  if(!n||depth>20)return NONE;
  switch(n.type){
   case 'Literal':return n.regex?NONE:n.bigint!==undefined?BigInt(n.bigint):n.value;
   case 'TemplateLiteral':{
    let s=n.quasis[0].value.cooked;
    for(let i=0;i<n.expressions.length;i++){const v=evaluate(n.expressions[i],path,depth+1);if(v===NONE||typeof v==='symbol')return NONE;try{s+=String(v);}catch{return NONE;}s+=n.quasis[i+1].value.cooked;}
    return s;
   }
   case 'Identifier':{
    const r=refOf.get(n);
    if(!r?.resolved)return NONE;
    const v=r.resolved;
    if(v.defs.length===0)return n.name==='undefined'?undefined:n.name==='NaN'?NaN:n.name==='Infinity'?Infinity:NONE;
    const defs=defsOf(v);
    if(!defs||defs.length!==1||defs.kind!=='const')return NONE;
    const d=defs[0];
    if(!d.constant||d.path!==path)return NONE;
    return d.valueNode?evaluate(d.valueNode,path,depth+1):NONE;
   }
   case 'UnaryExpression':{
    if(n.operator==='delete')return NONE;
    if(n.operator==='typeof'&&unwrap(n.argument)?.type==='Identifier'&&!refOf.get(unwrap(n.argument))?.resolved)return NONE;
    const v=evaluate(n.argument,path,depth+1);
    if(v===NONE)return NONE;
    try{switch(n.operator){case '!':return !v;case '-':return -v;case '+':return typeof v==='bigint'?NONE:+v;case '~':return ~v;case 'typeof':return typeof v;case 'void':return undefined;default:return NONE;}}catch{return NONE;}
   }
   case 'BinaryExpression':{
    const a=evaluate(n.left,path,depth+1);if(a===NONE)return NONE;
    const b=evaluate(n.right,path,depth+1);if(b===NONE)return NONE;
    try{
     switch(n.operator){
      case '===':return a===b;case '!==':return a!==b;case '==':return a==b;case '!=':return a!=b;
      case '<':return a<b;case '>':return a>b;case '<=':return a<=b;case '>=':return a>=b;
      case '+':return a+b;case '-':return a-b;case '*':return a*b;case '/':return a/b;case '%':return a%b;case '**':return a**b;
      case '&':return a&b;case '|':return a|b;case '^':return a^b;case '<<':return a<<b;case '>>':return a>>b;case '>>>':return a>>>b;
      default:return NONE;
     }
    }catch{return NONE;}
   }
   case 'LogicalExpression':{
    const a=evaluate(n.left,path,depth+1);if(a===NONE)return NONE;
    if(n.operator==='&&')return a?evaluate(n.right,path,depth+1):a;
    if(n.operator==='||')return a?a:evaluate(n.right,path,depth+1);
    if(n.operator==='??')return a===null||a===undefined?evaluate(n.right,path,depth+1):a;
    return NONE;
   }
   case 'ConditionalExpression':{const t=evaluate(n.test,path,depth+1);if(t===NONE)return NONE;return evaluate(t?n.consequent:n.alternate,path,depth+1);}
   default:return NONE;
  }
 };
 const result=v=>v!==NONE&&primitive(v);

 /**
  * The arm a branch takes when its condition is a lexical constant. The table by kind; a kind not here is not decided.
  *   if, conditional, while, do-while, for (with a test): truthy → then / enter / again, falsy → else / exit
  *   &&, &&= : truthy → right, falsy → short;  ||, ||= : truthy → short, falsy → right;  ??, ??= : nullish → right, else short
  *   optional (?.): nullish → short, else continue
  *   switch: the discriminant and the case tests in order up to the first that is === to it (a case that is not a
  *   constant before it leaves the switch undecided); none matched → default, or none. The fallthrough is the flow's.
  * Not decided: for-in, for-of (an object), a default value (the value given comes from the caller), try.
  */
 const decide=(site)=>{
  const {kind,node,cond,path}=site;
  if(kind==='switch'){
   const d=evaluate(node.discriminant,path);
   if(!result(d))return null;
   for(const [i,c] of node.cases.entries()){
    if(!c.test)continue;
    const t=evaluate(c.test,path);
    if(!result(t))return null;
    if(t===d)return {value:repr(d),case:i};
   }
   return {value:repr(d),case:node.cases.findIndex(c=>!c.test)};
  }
  if(!cond||['for-in','for-of','default','try'].includes(kind))return null;
  const v=evaluate(cond,path);
  if(!result(v))return null;
  const value=repr(v);
  switch(kind){
   case 'if':case 'conditional':return {value,label:v?'then':'else'};
   case 'while':case 'for':return {value,label:v?'enter':'exit'};
   case 'do-while':return {value,label:v?'again':'exit'};
   case 'logical':case 'logical-assign':{
    const op=node.operator.replace(/=$/,'');
    if(op==='&&')return {value,label:v?'right':'short'};
    if(op==='||')return {value,label:v?'short':'right'};
    if(op==='??')return {value,label:v===null||v===undefined?'right':'short'};
    return null;
   }
   case 'optional':return {value,label:v===null||v===undefined?'short':'continue'};
   default:return null;
  }
 };

 // ---- Each branch's reads, with their definitions, and the decided ones.
 const used=new Map();
 const defIndex=d=>{if(!used.has(d))used.set(d,used.size);return used.get(d);};
 const refsByStart=[...refOf.values()].filter(r=>r.isRead()&&r.isValueReference!==false&&!inType(r.identifier)).sort((a,b)=>a.identifier.range[0]-b.identifier.range[0]);
 const firstAt=start=>{let lo=0,hi=refsByStart.length;while(lo<hi){const m=(lo+hi)>>1;if(refsByStart[m].identifier.range[0]<start)lo=m+1;else hi=m;}return lo;};
 const sites=branchSites.map(site=>{
  const reads=[];
  for(const [start,end] of site.ranges){
   for(let i=firstAt(start);i<refsByStart.length&&refsByStart[i].identifier.range[0]<end;i++){
    const r=refsByStart[i],id=r.identifier;
    if(id.range[1]>end||pathOf.get(id)!==site.path)continue;
    if(!r.resolved){reads.push({start:id.range[0],name:id.name,cls:'unknown'});continue;}
    const defs=defsOf(r.resolved);
    if(!defs){reads.push({start:id.range[0],name:id.name,cls:'global'});continue;}
    if(!defs.length){reads.push({start:id.range[0],name:id.name,cls:'unknown'});continue;}
    reads.push({start:id.range[0],name:id.name,defs:defs.map(defIndex),certain:defs.length===1&&defs.kind!=='var'});
   }
  }
  const calls=callNodes.some(c=>site.ranges.some(([s,e])=>c.range[0]>=s&&c.range[1]<=e)&&pathOf.get(c)===site.path);
  return {reads,call:calls,decided:decide(site)};
 });

 // ---- The operations: each call the label set names, and the uses of those modules that cannot be read.
 // fs's promises, imported or taken apart by name, is the module fs/promises.
 const promises=b=>b?.module==='fs'&&b.name==='promises'?{module:'fs/promises',whole:true,builtin:b.builtin}:b;
 const bindingOf=id=>promises(bindingOf1(id));
 // A variable whose value is read while it is being read (const {x}=x, in code that never runs) binds nothing.
 const resolving=new Set();
 const bindingOf1=id=>{
  const r=refOf.get(id);
  if(!r)return null;
  if(!r.resolved||r.resolved.defs.length===0)return {global:id.name};
  const v=r.resolved;
  if(resolving.has(v))return null;
  resolving.add(v);
  try{return bindingOfVariable(v);}finally{resolving.delete(v);}
 };
 const bindingOfVariable=v=>{
  const d=v.defs[0];
  if(v.defs.length!==1)return null;
  if(d.type==='ImportBinding'){
   const module=moduleName(d.parent.source.value),builtin=knownModule(d.parent.source.value);
   if(d.node.type==='ImportSpecifier'){
    const name=d.node.imported.type==='Identifier'?d.node.imported.name:d.node.imported.value;
    // import {default as fs} is the default import.
    return name==='default'?{module,whole:true,builtin}:{module,name,builtin};
   }
   return {module,whole:true,builtin};
  }
  // const {rmSync: rm} = fs, and const fsp = fs.promises
  if(d.type==='Variable'&&d.parent.kind==='const'&&d.node.init){
   const init=unwrap(d.node.init);
   const prop=d.name.parent;
   if(d.node.id.type==='ObjectPattern'&&prop?.type==='Property'&&prop.value===d.name&&!prop.computed&&prop.parent===d.node.id&&init?.type==='Identifier'){
    const whole=bindingOf(init);
    if(whole?.whole)return {module:whole.module,name:prop.key.type==='Identifier'?prop.key.name:prop.key.value,builtin:whole.builtin};
   }
   if(d.node.id===d.name&&init?.type==='MemberExpression'&&memberName(init)==='promises'&&unwrap(init.object)?.type==='Identifier'){
    const whole=bindingOf(unwrap(init.object));
    if(whole?.whole&&whole.module==='fs')return {module:'fs/promises',whole:true,builtin:whole.builtin};
   }
  }
  return null;
 };
 const memberName=m=>m.computed?(m.property.type==='Literal'&&typeof m.property.value==='string'?m.property.value:null):m.property.name;
 /** The module a member expression's object is (fs, fs.promises), when it is one of the table's. */
 const moduleOfObject=obj=>{
  const o=unwrap(obj);
  if(o?.type==='Identifier'){const b=bindingOf(o);if(b?.whole&&OPERATIONS[b.module])return b.module;if(b?.global==='process')return 'process';return null;}
  if(o?.type==='MemberExpression'&&memberName(o)==='promises'&&moduleOfObject(o.object)==='fs')return 'fs/promises';
  if(o?.type==='MemberExpression'&&memberName(o)==='process'&&isGlobalHolder(o.object))return 'process';
  return null;
 };
 /** globalThis (and global, self, window) as the language defines it: its properties are the global names. */
 const isGlobalHolder=obj=>{const o=unwrap(obj);return o?.type==='Identifier'&&GLOBAL_HOLDERS.has(o.name)&&!!bindingOf1(o)?.global;};
 const opOfMember=(module,name)=>module==='process'?(GLOBAL_OPERATIONS.process[name]??null):opIn(module,name);
 const calleeText=c=>text.slice(c.range[0],c.range[1]).replace(/\s+/g,'').slice(0,80);
 const operations=[];
 // An operation runs after its arguments: it is placed where its call ends (a call in an argument is on the way to it).
 // A use that is not a call is placed where it is read.
 const place=node=>({start:node.range[0],end:node.range[1],line:node.loc.start.line,path:pathOf.get(node),segments:(node.type==='CallExpression'||node.type==='NewExpression'?exit.get(node):null)??enter.get(node)});
 /**
  * Whether a call is certainly a built-in whose call is known (above): its callee a name bound to a known module's
  * function or a known global, or a chain of named members from one (path.posix.join, fs.promises.readFile) or from a
  * literal; and the function calls no function given to it, or no argument may be one.
  */
 const builtinCall=(callee,args)=>{
  let names=[],o=callee;
  while(o?.type==='MemberExpression'){const n=memberName(o);if(n===null)return false;names.unshift(n);o=unwrap(o.object);}
  if(!o)return false;
  let root=null;
  if(o.type==='Literal'||o.type==='TemplateLiteral'||o.type==='ArrayExpression'){if(!names.length)return false;}
  else if(o.type==='Identifier'){
   const b=bindingOf(o);
   if(b?.global&&BUILTIN_GLOBALS.has(b.global))root={global:b.global};
   else if(b?.builtin){
    root=b.whole?{module:b.module}:{module:b.module,name:b.name};
    if(!b.whole)names=[b.name,...names];
    // fs.promises.x is fs/promises's x.
    // fs.default.x and fs.promises.x are the module's x and fs/promises's x.
    while(names[0]==='default')names=names.slice(1);
    if(root.module==='fs'&&names[0]==='promises'){root={module:'fs/promises'};names=names.slice(1);}
    if(root.module==='path'&&(names[0]==='posix'||names[0]==='win32')){root={module:`path/${names[0]}`};names=names.slice(1);}
    // fs's access throws when a permission is missing: a check, wherever it is in the chain.
    if(root.module.startsWith('fs')&&names.some(n=>n==='access'||n==='accessSync'))return false;
   }else return false;
  }else return false;
  return (root!==null&&noCallback(root,names,args.length))||args.every(notFunction);
 };
 /** An argument that is certainly not a function: a literal, a template, or an arithmetic, comparison or typeof. */
 const notFunction=arg=>{
  const a=unwrap(arg);
  switch(a?.type){
   case 'Literal':case 'TemplateLiteral':case 'BinaryExpression':case 'UpdateExpression':return true;
   case 'UnaryExpression':return a.operator!=='delete';
   default:return false;
  }
 };
 const calls=callNodes.map(node=>{
  if(node.type==='ImportExpression'){
   const source=node.source.type==='Literal'?moduleName(node.source.value):null;
   if(source&&OPERATIONS[source])operations.push({...place(node),status:'unsure',op:null,detail:`${source} の動的な import（使う名前を読まない）`});
   return {start:node.range[0],callee:'import',op:null};
  }
  const callee=unwrap(node.type==='TaggedTemplateExpression'?node.tag:node.callee);
  let op=null;
  // A module of the table named in a call's argument: whatever loads it (require, a require made with createRequire,
  // process.getBuiltinModule, a function of the repository), the names used are not read. No list of loaders: unsure.
  for(const arg of node.arguments??[]){
   const a=unwrap(arg);
   const value=a?.type==='Literal'?a.value:a?.type==='TemplateLiteral'&&!a.expressions.length?a.quasis[0].value.cooked:null;
   const m=moduleName(value);
   if(m&&OPERATIONS[m])operations.push({...place(node),status:'unsure',op:null,detail:`${m} を呼び出しの引数に渡す（読み込むなら、使う名前を読まない）`});
  }
  if(node.type==='CallExpression'&&callee?.type==='MemberExpression'&&isGlobalHolder(callee.object)){
   const g=GLOBAL_OPERATIONS[memberName(callee)];
   if(typeof g==='string')op=g;
  }else if(node.type==='CallExpression'&&callee?.type==='Identifier'){
   const b=bindingOf(callee);
   if(b?.global){const g=GLOBAL_OPERATIONS[b.global];op=typeof g==='string'?g:null;}
   else if(b?.name)op=opIn(b.module,b.name);
  }else if(node.type==='CallExpression'&&callee?.type==='MemberExpression'){
   const module=moduleOfObject(callee.object);
   if(module){const name=memberName(callee);op=name===null?null:opOfMember(module,name);}
  }
  if(op)operations.push({...place(node),status:'matched',op,detail:calleeText(callee)});
  const builtin=!op&&node.type!=='TaggedTemplateExpression'&&builtinCall(callee,node.arguments);
  return {start:node.range[0],callee:callee?calleeText(callee):'',op,...(builtin?{builtin}:{})};
 });
 /** A use of a global object that has operations (process): a member named in the table not called, a member chosen by
  a computation, a destructuring that takes one, or the object passed as a value, is unsure. */
 const objectUse=(node,g,label)=>{
  const parent=node.parent;
  if(parent.type==='MemberExpression'&&parent.object===node){
   const name=memberName(parent);
   if(name===null)return `${label} の名前を計算で選ぶ（${calleeText(parent)}）`;
   return g[name]&&!isCallee(parent)?`${label}.${name} を値として使う（後で呼ぶかもしれない）`:null;
  }
  if(parent.type==='VariableDeclarator'&&parent.init===node&&parent.id.type==='ObjectPattern'){
   const simple=parent.id.properties.every(p=>p.type==='Property'&&!p.computed&&!g[p.key.type==='Identifier'?p.key.name:p.key.value]);
   return simple?null:`${label} を分割代入で取り出す（${calleeText(parent.id)}）`;
  }
  return `${label} を値として使う（呼ぶ名前を読まない）`;
 };
 const isCallee=n=>n.parent&&(n.parent.type==='CallExpression'&&unwrap(n.parent.callee)===n||n.parent.type==='ChainExpression'&&n.parent.parent?.type==='CallExpression'&&n.parent.parent.callee===n.parent);
 // A module of the table, or one of its operations, used other than as the callee of a call: it may be called later.
 for(const r of refOf.values()){
  if(!r.isRead()||r.isValueReference===false||inType(r.identifier))continue;
  const id=r.identifier,b=bindingOf(id);
  if(!b)continue;
  const parent=id.parent;
  let detail=null;
  if(b.global&&GLOBAL_HOLDERS.has(b.global)){
   // globalThis: a property named in the table is read as that global; any other use of the object itself is unsure.
   if(parent.type==='MemberExpression'&&parent.object===id){
    const name=memberName(parent),g=name===null?null:GLOBAL_OPERATIONS[name];
    if(name===null)detail=`${b.global} の名前を計算で選ぶ（${calleeText(parent)}）`;
    else if(typeof g==='string'&&!isCallee(parent))detail=`${b.global}.${name} を値として使う（後で呼ぶかもしれない）`;
    else if(g&&typeof g==='object')detail=objectUse(parent,g,`${b.global}.${name}`);
   }else detail=`${b.global} を値として使う（呼ぶ名前を読まない）`;
  }else if(b.global){
   const g=GLOBAL_OPERATIONS[b.global];
   if(typeof g==='string'&&!isCallee(id))detail=`${b.global} を値として使う（後で呼ぶかもしれない）`;
   else if(g&&typeof g==='object')detail=objectUse(id,g,b.global);
  }else if(b.name&&opIn(b.module,b.name)){
   if(!isCallee(id))detail=`${b.module} の ${b.name} を値として使う（後で呼ぶかもしれない）`;
  }else if(b.whole&&OPERATIONS[b.module]){
   if(parent.type==='MemberExpression'&&parent.object===id){
    const name=memberName(parent);
    if(name===null)detail=`${b.module} の名前を計算で選ぶ（${calleeText(parent)}）`;
    else if(b.module==='fs'&&name==='promises'){
     const outer=parent.parent;
     if(!(outer?.type==='MemberExpression'&&outer.object===parent)&&!(outer?.type==='VariableDeclarator'&&outer.init===parent&&outer.parent.kind==='const'&&outer.id.type==='Identifier'))detail='fs.promises を値として使う';
     else if(outer?.type==='MemberExpression'){const n=memberName(outer);if(n===null)detail=`fs.promises の名前を計算で選ぶ（${calleeText(outer)}）`;else if(opIn('fs/promises',n)&&!isCallee(outer))detail=`fs.promises.${n} を値として使う`;}
    }else if(opIn(b.module,name)&&!isCallee(parent))detail=`${b.module}.${name} を値として使う（後で呼ぶかもしれない）`;
   }else if(!(parent.type==='VariableDeclarator'&&parent.init===id&&parent.id.type==='ObjectPattern'&&parent.parent.kind==='const'&&parent.id.properties.every(p=>p.type==='Property'&&!p.computed&&p.value.type==='Identifier')))detail=`${b.module} を値として使う（呼ぶ名前を読まない）`;
  }
  if(detail)operations.push({...place(id),status:'unsure',op:null,detail});
 }
 // The ordinal of each definition used, among all the definitions of the same name in the same function (those no
 // condition reads too, so a read added elsewhere does not move an ID).
 for(const scope of scopeManager.scopes)for(const v of scope.variables)defsOf(v);
 const ordinal=new Map(),seen=new Map();
 for(const d of [...all].sort((a,b)=>a.start-b.start)){
  const key=`${groupOf(d.path)}\0${d.name}`,n=(seen.get(key)??0)+1;seen.set(key,n);ordinal.set(d,n);
 }
 const defs=[...used.keys()].map(d=>({name:d.name,start:d.start,end:d.end,line:d.line,path:d.path,source:d.source,n:ordinal.get(d)}));
 return {defs,sites,calls,operations:operations.sort((a,b)=>a.start-b.start)};
}
