#!/usr/bin/env node
/**
 * The layers and domains of ASC's own shipped code, and the one table of the dependencies the layers may have.
 * Development only, like scripts/file-graph-check.mjs: the configuration is .agent-skill-chain/file-layers.json, and
 * the layers and their direction are decided in docs/development.md「層と領域」. Change that section first, then the
 * table.
 *
 * Every code file of a shipped role (source, entry, vendor in .agent-skill-chain/file-roles.json) gets one layer and
 * one domain from its path (globs). A file no glob matches and a file two globs match are problems: a label written by
 * hand inside a file could be forgotten or go stale and hide a violation, a path cannot.
 *
 * Three kinds of result, kept apart:
 * - violations (exit 2): an import the table does not allow (an inner layer using an outer one), and, in a layer that
 *   must have no effects (the rule layer), a ban by module and by name, never by form: every import, export … from,
 *   import() or require() of a module not on effects.allowedModules (node:process, fs, child_process, the network, …,
 *   with or without node:, whatever names are imported), any reference to a global not on effects.allowedGlobals
 *   (the language's own objects; a name the file declares is its own), any reference to a name on effects.deniedNames
 *   (process, globalThis, fetch, eval, …) even when declared, any import() or require() whose specifier is not a
 *   literal, and any import of a file without a layer its row allows (scripts/, test/, an untracked file, a path or
 *   URL). Both lists say what is allowed or always banned, never the forms of reaching a capability. The rule layer has no
 *   reason for any of these, so none of them is "unread" there. An exception names the file, what it uses and why; an
 *   exception nothing needs any more is a problem too, so the list only shrinks.
 * - candidates (shown, exit 0): one state file written by code of two or more domains, and a file whose fan-in, fan-out
 *   or size is over the threshold of the configuration. A candidate is a question for a review, never a verdict.
 * - unread (shown, exit 0), outside the rule layer only: an import whose target cannot be read (a non-literal
 *   import()), and a write whose target names no file. "0 violations" with unread places is not "safe".
 * A difference of meaning (a module that has the right name and place but the wrong responsibility) is not found by a
 * machine: it is left to review.
 *
 * Usage: node scripts/layer-check.mjs [--root <repo>] [--json <new file>]
 * Exit 0: no violation or problem; 1: could not check (configuration, Git, a file that does not parse); 2: a problem.
 */
import fs from 'node:fs';
import {builtinModules} from 'node:module';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parse} from '@babel/parser';
import {globMatcher} from '../src/code-graph-check.mjs';
import {ordered} from '../src/code-graph.mjs';
import {CheckError,extract,gitFiles,loadRoles} from './file-graph-check.mjs';

const HERE=path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ROOT=path.resolve(HERE,'..');
export const LAYER_FILE='.agent-skill-chain/file-layers.json';
export const LAYER_SCHEMA='file-layers/v1';
/** The roles whose code gets a layer and a domain: the code ASC ships. */
export const SHIPPED=new Set(['source','entry','vendor']);
const CODE=/\.(?:mjs|cjs|js|ts|mts|cts)$/;
const TYPESCRIPT=/\.(?:ts|mts|cts)$/;
/** The kinds of exception: an import between two layers, or an effect of a layer that must have none. An exception
 * also names how many places it covers: one more place of the same use in the same file is a new violation, not
 * covered, and one fewer makes the exception wrong, so the count only goes down. */
const EXCEPTION_KINDS=new Set(['layer','effect']);

const NO_LAYER='（層なし）';
const fail=message=>{throw new CheckError(`layer-check: ${message}`);};
const compare=(a,b)=>a<b?-1:a>b?1:0;
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const validGlob=v=>typeof v==='string'&&v!==''&&!v.startsWith('/')&&!v.includes('\\')&&!v.split('/').includes('..');
const nonEmptyText=v=>typeof v==='string'&&v.trim()!=='';
const isCount=v=>Number.isInteger(v)&&v>0;

/** A Node built-in module without its node: prefix and subpath (node:fs/promises -> fs). */
export const builtinName=specifier=>specifier.replace(/^node:/,'').split('/')[0];
/** The name an imported module is banned and excepted under: node:<name> for a built-in (fs, node:fs and
 * node:fs/promises are one), the package for any other bare specifier (@scope/pkg/x -> @scope/pkg). */
export const moduleName=specifier=>{
 // A path or a URL (file:, data:, https:) names no package: the specifier itself.
 if(specifier.startsWith('/')||/^[a-z][a-z0-9+.-]*:/i.test(specifier)&&!specifier.startsWith('node:'))return specifier;
 if(specifier.startsWith('node:')||builtinModules.includes(builtinName(specifier)))return `node:${builtinName(specifier)}`;
 const parts=specifier.split('/');
 return specifier.startsWith('@')?parts.slice(0,2).join('/'):parts[0];
};

/** The configuration, checked: every key, layer, domain, table row, exception and threshold has its shape, or it fails. */
export function readLayerConfig(text){
 let config;
 try{config=JSON.parse(text);}catch{fail(`${LAYER_FILE} が JSON でない`);}
 const wrong=what=>fail(`${LAYER_FILE}: ${what}`);
 if(!isObject(config))wrong('object でない');
 const KEYS=['#','schema','layers','allowed','pure','effects','domains','exceptions','candidates'];
 for(const key of Object.keys(config))if(!KEYS.includes(key))wrong(`定義の無い ${key} がある`);
 if(config.schema!==LAYER_SCHEMA)wrong(`schema が ${LAYER_SCHEMA} でない`);
 const labels=(name,value)=>{
  if(!isObject(value)||Object.keys(value).length===0)wrong(`${name} が空でない object でない`);
  const out=new Map();
  for(const [label,entry] of Object.entries(value)){
   if(!isObject(entry)||!nonEmptyText(entry.means)||!Array.isArray(entry.files)||entry.files.length===0||!entry.files.every(validGlob))
    wrong(`${name}.${label} が {means: 文, files: repo の根からの glob の空でない配列} でない`);
   for(const key of Object.keys(entry))if(!['means','files'].includes(key))wrong(`${name}.${label} に定義の無い ${key} がある`);
   out.set(label,{means:entry.means,globs:entry.files.map(glob=>({glob,test:globMatcher(glob)}))});
  }
  return out;
 };
 const layers=labels('layers',config.layers),domains=labels('domains',config.domains);
 // The one table: for each layer, the layers its code may import. Every layer has a row, and a row names layers only.
 if(!isObject(config.allowed))wrong('allowed が object でない');
 const allowed=new Map();
 for(const layer of layers.keys())if(!Object.hasOwn(config.allowed,layer))wrong(`allowed に層 ${layer} の行が無い`);
 for(const [layer,to] of Object.entries(config.allowed)){
  if(!layers.has(layer))wrong(`allowed に定義の無い層 ${layer} がある`);
  if(!Array.isArray(to)||!to.every(t=>layers.has(t)))wrong(`allowed.${layer} が、定義した層の名前の配列でない`);
  allowed.set(layer,new Set(to));
 }
 if(!Array.isArray(config.pure)||!config.pure.every(l=>layers.has(l)))wrong('pure が、定義した層の名前の配列でない');
 // What a layer without effects may import (every other module is banned there, so a module nobody listed is banned
 // too) and the global names it may not reference at all (by any form: a property, an alias, a value).
 const e=config.effects,names=v=>Array.isArray(v)&&v.every(nonEmptyText);
 if(!isObject(e)||!names(e.allowedModules)||!names(e.allowedGlobals)||!names(e.deniedNames)||e.deniedNames.length===0||Object.keys(e).some(k=>!['allowedModules','allowedGlobals','deniedNames'].includes(k)))
  wrong('effects が {allowedModules: 読み込んでよい module の名前の配列, allowedGlobals: 参照してよい大域の名前の配列, deniedNames: file の中で宣言しても参照を禁じる名前の空でない配列} でない');
 const both=e.deniedNames.filter(n=>e.allowedGlobals.includes(n));
 if(both.length)wrong(`effects の deniedNames と allowedGlobals の両方に ${both[0]} がある`);
 if(!Array.isArray(config.exceptions))wrong('exceptions が配列でない');
 const exceptions=config.exceptions.map((x,i)=>{
  if(!isObject(x)||!EXCEPTION_KINDS.has(x.kind)||!nonEmptyText(x.file)||!nonEmptyText(x.uses)||!isCount(x.count)||!nonEmptyText(x.reason)||Object.keys(x).some(k=>!['kind','file','uses','count','reason'].includes(k)))
   wrong(`exceptions[${i}] が {kind: layer か effect, file, uses, count: 正の整数, reason} でない`);
  return {kind:x.kind,file:x.file,uses:x.uses,count:x.count,reason:x.reason};
 });
 const keys=exceptions.map(x=>`${x.kind} ${x.file} ${x.uses}`);
 const twice=keys.filter((k,i)=>keys.indexOf(k)!==i);
 if(twice.length)wrong(`exceptions に同じ例外が 2 回ある（${twice[0]}）`);
 const c=config.candidates;
 if(!isObject(c)||!isCount(c.fanIn)||!isCount(c.fanOut)||!isCount(c.lines)||!nonEmptyText(c.basis)||Object.keys(c).some(k=>!['fanIn','fanOut','lines','basis'].includes(k)))
  wrong('candidates が {fanIn, fanOut, lines: 正の整数, basis: 基準の決め方} でない');
 return {layers,domains,allowed,pure:new Set(config.pure),effects:{allowedModules:new Set(e.allowedModules.map(moduleName)),allowedGlobals:new Set(e.allowedGlobals),deniedNames:new Set(e.deniedNames)},exceptions,candidates:c};
}

const matching=(file,labels)=>[...labels].filter(([,v])=>v.globs.some(g=>g.test(file))).map(([label])=>label).sort(compare);

/** The layer and domain of each file in scope; a file no glob or two globs of one kind match is a problem and gets no
 * label of that kind (the order of the labels never decides). */
export function labelFiles(files,config){
 const layerOf=new Map(),domainOf=new Map(),problems=[];
 for(const file of files){
  for(const [kind,labels,into] of [['layer',config.layers,layerOf],['domain',config.domains,domainOf]]){
   const hits=matching(file,labels);
   if(hits.length===1)into.set(file,hits[0]);
   else problems.push(hits.length===0?{problem:`unlabeled-${kind}`,file}:{problem:`overlap-${kind}`,file,labels:hits});
  }
 }
 const unusedGlobs=[];
 for(const [kind,labels] of [['layer',config.layers],['domain',config.domains]])
  for(const [label,{globs}] of labels)for(const g of globs)if(!files.some(f=>g.test(f)))unusedGlobs.push(`${kind} ${label}: ${g.glob}`);
 return {layerOf,domainOf,problems,unusedGlobs};
}

const literalOf=node=>{
 if(!node)return null;
 if(node.type==='StringLiteral')return node.value;
 if(node.type==='TemplateLiteral'&&node.expressions.length===0)return node.quasis[0].value.cooked;
 return null;
};
const propertyName=node=>node.computed?literalOf(node.property):node.property?.name??null;
/** The fs calls that write a file, and which argument names the file written. */
const WRITES=new Map([['writeFileSync',0],['appendFileSync',0],['writeFile',0],['appendFile',0],['createWriteStream',0],['renameSync',1],['rename',1],['copyFileSync',1],['copyFile',1],['cpSync',1],['cp',1],['rmSync',0],['rm',0],['unlinkSync',0],['unlink',0],['openSync',0],['open',0]]);
const WRITE_FLAG=/^[wa]|\+/;
const FILE_NAME=/(?:^|\/)([A-Za-z0-9_][A-Za-z0-9_.-]*\.[A-Za-z0-9]+)$/;

function walk(root,visit){
 const stack=[[root,null,null]];
 while(stack.length){
  const [node,parent,key]=stack.pop();
  if(Array.isArray(node)){for(const item of node)stack.push([item,parent,key]);continue;}
  if(!isObject(node)||typeof node.type!=='string')continue;
  visit(node,parent,key);
  for(const [k,value] of Object.entries(node)){
   if(k==='loc'||k==='leadingComments'||k==='trailingComments'||k==='innerComments'||k==='extra')continue;
   if(value&&typeof value==='object')stack.push([value,node,k]);
  }
 }
}

const MEMBER=new Set(['MemberExpression','OptionalMemberExpression']);
/** An identifier that is only a name here (a property after a dot, a key of an object, a name in an import or export),
 * not a reference to a variable. */
const onlyName=(parent,key)=>MEMBER.has(parent?.type)&&key==='property'&&!parent.computed
 ||(parent?.type==='ObjectProperty'||parent?.type==='ObjectMethod'||parent?.type==='ClassMethod'||parent?.type==='ClassProperty'||parent?.type==='ClassPrivateProperty')&&key==='key'&&!parent.computed
 ||/^(?:Import|Export)(?:Default|Namespace)?Specifier$/.test(parent?.type??'')
 ||(parent?.type==='LabeledStatement'||parent?.type==='BreakStatement'||parent?.type==='ContinueStatement')&&key==='label'
 ||parent?.type==='MetaProperty'||parent?.type==='PrivateName'
 // A name inside a TypeScript type is a type, not a value.
 ||/^TS(?!AsExpression$|NonNullExpression$|SatisfiesExpression$|TypeAssertion$)/.test(parent?.type??'');
/** The names a pattern declares (const {a,b:[c,...d]}=…, a parameter, a catch clause). */
const patternNames=(node,out)=>{
 if(!node)return out;
 if(node.type==='Identifier')out.add(node.name);
 else if(node.type==='ObjectPattern')for(const p of node.properties)patternNames(p.type==='RestElement'?p.argument:p.value,out);
 else if(node.type==='ArrayPattern')for(const el of node.elements)patternNames(el,out);
 else if(node.type==='AssignmentPattern')patternNames(node.left,out);
 else if(node.type==='RestElement')patternNames(node.argument,out);
 else if(node.type==='TSParameterProperty')patternNames(node.parameter,out);
 return out;
};
/** Every name a file declares anywhere (a variable, function, class, parameter, catch clause or import). */
const FUNCTION=/^(?:FunctionDeclaration|FunctionExpression|ArrowFunctionExpression|ObjectMethod|ClassMethod|ClassPrivateMethod)$/;
function declaredNames(program){
 const out=new Set();
 walk(program,node=>{
  if(node.type==='VariableDeclarator')patternNames(node.id,out);
  else if(node.type==='CatchClause')patternNames(node.param,out);
  else if(/^Import(?:Default|Namespace)?Specifier$/.test(node.type))out.add(node.local.name);
  if(FUNCTION.test(node.type)){for(const p of node.params)patternNames(p,out);if(node.id&&!node.key)patternNames(node.id,out);}
  if((node.type==='ClassDeclaration'||node.type==='ClassExpression')&&node.id)out.add(node.id.name);
 });
 return out;
}
/** What one code file uses beside its relative imports, read from its syntax tree: every module it imports (with the
 * line); when `names` is given (a layer without effects), every reference to a name the file does not declare and
 * `names.allowedGlobals` does not list, and every reference to a name of `names.deniedNames` even when declared (any
 * form: process.env, process.cwd(), globalThis.process, const p=process, a value passed on; the check never asks which
 * property is read); and the files it writes and the writes whose target names no file. A file that does not parse
 * fails the run. */
export function uses(file,text,names=null){
 let ast;
 try{ast=parse(text,{sourceType:'module',createImportExpressions:true,allowReturnOutsideFunction:true,plugins:TYPESCRIPT.test(file)?['typescript']:[]});}
 catch(error){fail(`${file} を構文として読めない（${error.message}）。読めない file を飛ばさない`);}
 const modules=[],ambient=[],writes=[],unreadWrites=[];
 const declared=new Map(),own=names?declaredNames(ast.program):new Set();
 // The fs functions a file calls by a bare name (import {writeFileSync} from 'node:fs', const {rmSync}=fs) and the
 // names it gives the fs module itself (import fs, import * as fs).
 const fsCall=new Map(),fsModule=new Set(),up=new Map();
 walk(ast.program,(node,parent,key)=>{
  up.set(node,{parent,key});
  if(node.type==='VariableDeclarator'&&node.id.type==='Identifier'&&node.init)declared.set(node.id.name,node.init);
  if(node.type==='ImportDeclaration'&&builtinName(node.source.value)==='fs')for(const sp of node.specifiers){
   if(sp.type==='ImportSpecifier'){const name=sp.imported.name??sp.imported.value;if(WRITES.has(name))fsCall.set(sp.local.name,name);}
   else fsModule.add(sp.local.name);
  }
  if(node.type==='VariableDeclarator'&&node.id.type==='ObjectPattern')for(const p of node.id.properties){
   const name=p.type==='ObjectProperty'?(p.computed?literalOf(p.key):p.key.name??p.key.value):null;
   if(name&&WRITES.has(name)&&p.value.type==='Identifier')fsCall.set(p.value.name,name);
  }
 });
 // The file names a write's target expression holds: its literals, and those of the variables it names (two steps).
 const fileNames=(expr,depth=0)=>{
  const found=[];
  walk(expr,node=>{
   if(node.type==='StringLiteral')found.push(node.value);
   else if(node.type==='TemplateElement')found.push(node.value.cooked??'');
   else if(node.type==='Identifier'&&depth<2&&declared.has(node.name)&&declared.get(node.name)!==expr)found.push(...fileNames(declared.get(node.name),depth+1));
  });
  return found;
 };
 // A name being declared, not used: const x=…, {a:x}=…, import x.
 const isBinding=node=>{
  const {parent,key}=up.get(node)??{};
  if(parent?.type==='VariableDeclarator'&&key==='id')return true;
  if(parent?.type==='ObjectProperty'&&key==='value'&&up.get(parent)?.parent?.type==='ObjectPattern')return true;
  return /^Import(?:Default|Namespace)?Specifier$/.test(parent?.type??'');
 };
 walk(ast.program,(node,parent,key)=>{
  const line=node.loc?.start.line??0;
  // Every module the file takes in, by any of the four ways (the names imported do not matter).
  if((node.type==='ImportDeclaration'||node.type==='ExportAllDeclaration'||node.type==='ExportNamedDeclaration')&&node.source){
   const s=node.source.value;if(!s.startsWith('.'))modules.push({module:s,line});
  }else if(node.type==='ImportExpression'||node.type==='CallExpression'&&(node.callee.type==='Import'||node.callee.type==='Identifier'&&node.callee.name==='require')){
   const s=literalOf(node.type==='ImportExpression'?node.source:node.arguments[0]);
   if(s!==null&&!s.startsWith('.'))modules.push({module:s,line});
  }
  if(node.type==='Identifier'&&!onlyName(parent,key)&&!isBinding(node)){
   if(names&&(names.deniedNames.has(node.name)||!own.has(node.name)&&!names.allowedGlobals.has(node.name)))ambient.push({name:node.name,line});
   // An fs write function or the fs module taken as a value (const w=fs.writeFileSync, helper(fs)) writes where the
   // check cannot see: unread.
   const callee=parent?.type==='CallExpression'&&key==='callee';
   if(fsCall.has(node.name)&&!callee)unreadWrites.push({line,how:'fs の書き込みの関数を値として使う',argument:parent?.type??'（無し）'});
   // const {writeFileSync}=fs is followed (fsCall above); any other value use is not.
   if(fsModule.has(node.name)&&!(MEMBER.has(parent?.type)&&key==='object')&&!(parent?.type==='VariableDeclarator'&&key==='init'&&parent.id.type==='ObjectPattern'))unreadWrites.push({line,how:'fs を値として使う',argument:parent?.type??'（無し）'});
   if(fsModule.has(node.name)&&MEMBER.has(parent?.type)&&key==='object'){
    const name=propertyName(parent),{parent:pp,key:pk}=up.get(parent)??{};
    if(name!==null&&WRITES.has(name)&&!(pp?.type==='CallExpression'&&pk==='callee'))unreadWrites.push({line,how:'fs の書き込みの関数を値として使う',argument:pp?.type??'（無し）'});
   }
  }
  if(node.type==='CallExpression'&&MEMBER.has(node.callee.type)&&node.callee.object.type==='Identifier'&&fsModule.has(node.callee.object.name)&&propertyName(node.callee)===null)
   unreadWrites.push({line,how:'fs の計算した名前の呼び出し',argument:node.callee.property.type});
  if(node.type==='CallExpression'&&(MEMBER.has(node.callee.type)||node.callee.type==='Identifier'&&fsCall.has(node.callee.name))){
   const method=node.callee.type==='Identifier'?fsCall.get(node.callee.name):propertyName(node.callee);
   if(method!==null&&WRITES.has(method)&&node.arguments.length>WRITES.get(method)){
    if(method.startsWith('open')){
     const flag=literalOf(node.arguments[1]);
     if(flag===null||!WRITE_FLAG.test(flag))return;
    }
    const target=node.arguments[WRITES.get(method)];
    const files=[...new Set(fileNames(target).map(v=>FILE_NAME.exec(v)?.[1]).filter(Boolean))].sort(compare);
    if(files.length)writes.push({line,call:method,files});
    else unreadWrites.push({line,how:`${method} の書き先`,argument:target.type});
   }
  }
 });
 return {modules,ambient,writes,unreadWrites};
}

/** The tracked file a relative import names (TypeScript's ./x.js names x.ts when x.js is not tracked). */
function resolveTracked(specifier,from,tracked){
 const target=path.posix.normalize(path.posix.join(path.posix.dirname(from),specifier));
 if(tracked.has(target))return target;
 if(TYPESCRIPT.test(from)){const ts=target.replace(/\.js$/,'.ts').replace(/\.mjs$/,'.mts').replace(/\.cjs$/,'.cts');if(tracked.has(ts))return ts;}
 return null;
}

const percentile=(values,p)=>{const v=[...values].sort((a,b)=>a-b);return v.length?v[Math.min(v.length-1,Math.floor(p*v.length))]:0;};

/** The check of the files given as a list and a reader. */
export function check(files,readText,config,roleOf){
 const scope=files.filter(f=>CODE.test(f)&&SHIPPED.has(roleOf(f))).sort(compare);
 const tracked=new Set(files);
 const labels=labelFiles(scope,config);
 const problems=[...labels.problems],violations=[],unread=[],unreadWrites=[],imports=[],writes=[],lines=new Map();
 for(const file of scope){
  const text=readText(file);
  lines.set(file,text.split('\n').length);
  const {imports:found,unread:dynamic}=extract(file,text);
  const layer=labels.layerOf.get(file),pure=layer!==undefined&&config.pure.has(layer);
  // A specifier that cannot be read: unread elsewhere, a violation in a layer without effects (it may load anything,
  // and a rule file has no reason to build one).
  for(const u of dynamic){
   if(pure)violations.push({kind:'effect',file,line:u.line,uses:u.how,layer});
   else unread.push({file,line:u.line,how:u.how,argument:u.argument});
  }
  for(const {specifier,line} of found){
   if(!specifier.startsWith('./')&&!specifier.startsWith('../'))continue;
   const target=resolveTracked(specifier,file,tracked);
   // An import of a file that is not tracked is a problem of scripts/file-graph-check.mjs (unresolved): not counted twice,
   // except in a layer without effects, which may import only the files of the layers its row allows (below).
   if(target!==null)imports.push({from:file,to:target,line});
   else if(pure)violations.push({kind:'layer',file,line,uses:path.posix.normalize(path.posix.join(path.posix.dirname(file),specifier)),layer,toLayer:NO_LAYER});
  }
  // Vendor code is bundled from outside: only its imports are read (the table keeps it from importing ASC code).
  if(roleOf(file)==='vendor')continue;
  const u=uses(file,text,pure?config.effects:null);
  for(const w of u.writes)writes.push({file,...w});
  for(const x of u.unreadWrites)unreadWrites.push({file,...x});
  if(!pure)continue;
  // The ban is by module and by name: what is imported from a module and which property of a global is read never
  // matter, so there is no form of reaching them to list.
  for(const m of u.modules){const name=moduleName(m.module);if(!config.effects.allowedModules.has(name))violations.push({kind:'effect',file,line:m.line,uses:name,layer});}
  for(const a of u.ambient)violations.push({kind:'effect',file,line:a.line,uses:a.name,layer});
 }
 const inScope=new Set(scope);
 for(const e of imports){
  const from=labels.layerOf.get(e.from);
  // A layer without effects may import only files that have a layer its row allows: a tracked file outside the shipped
  // code (scripts/, test/) has no layer and may use anything, so importing it is a violation there.
  if(!inScope.has(e.to)){if(from!==undefined&&config.pure.has(from))violations.push({kind:'layer',file:e.from,line:e.line,uses:e.to,layer:from,toLayer:NO_LAYER});continue;}
  const to=labels.layerOf.get(e.to);
  if(from===undefined||to===undefined)continue;
  if(!config.allowed.get(from).has(to))violations.push({kind:'layer',file:e.from,line:e.line,uses:e.to,layer:from,toLayer:to});
 }
 // Exceptions: each one names a file and what it uses; a violation it covers is excepted, and one that covers nothing
 // is a problem (the reason is gone, so the exception goes too).
 const key=x=>`${x.kind} ${x.file} ${x.uses}`;
 const exceptionOf=new Map(config.exceptions.map(x=>[key(x),x])),byKey=new Map();
 for(const v of violations){if(!byKey.has(key(v)))byKey.set(key(v),[]);byKey.get(key(v)).push(v);}
 const open=[],excepted=[];
 for(const [k,list] of byKey){
  const x=exceptionOf.get(k);
  if(!x){open.push(...list);continue;}
  // More places than the exception names: all of them stay violations, so the new one is never hidden among the old.
  if(list.length>x.count){open.push(...list);problems.push({problem:'exception-exceeded',file:x.file,kind:x.kind,uses:x.uses,count:x.count,found:list.length});}
  else{excepted.push(...list.map(v=>({...v,reason:x.reason})));if(list.length<x.count)problems.push({problem:'exception-count-lower',file:x.file,kind:x.kind,uses:x.uses,count:x.count,found:list.length});}
 }
 for(const x of config.exceptions)if(!byKey.has(key(x)))problems.push({problem:'stale-exception',file:x.file,kind:x.kind,uses:x.uses});
 // Candidates: a state file written by two or more domains; fan-in, fan-out and size over the thresholds.
 const byName=new Map();
 for(const w of writes)for(const name of w.files){if(!byName.has(name))byName.set(name,[]);byName.get(name).push(w);}
 const sharedState=[...byName].map(([name,list])=>({name,domains:[...new Set(list.map(w=>labels.domainOf.get(w.file)??'（領域なし）'))].sort(compare),places:list.map(w=>`${w.file}:${w.line}`).sort(compare)}))
  .filter(s=>s.domains.length>1).sort((a,b)=>b.domains.length-a.domains.length||compare(a.name,b.name));
 const internal=imports.filter(e=>inScope.has(e.to));
 const fanIn=new Map(scope.map(f=>[f,new Set()])),fanOut=new Map(scope.map(f=>[f,new Set()]));
 for(const e of internal){fanIn.get(e.to).add(e.from);fanOut.get(e.from).add(e.to);}
 // Vendor code is bundled from outside: its size and fan-in are not a question about ASC's design.
 const sizes=scope.filter(f=>roleOf(f)!=='vendor').map(f=>({file:f,layer:labels.layerOf.get(f)??null,domain:labels.domainOf.get(f)??null,lines:lines.get(f),fanIn:fanIn.get(f).size,fanOut:fanOut.get(f).size}));
 const t=config.candidates;
 const large=sizes.filter(s=>s.fanIn>t.fanIn||s.fanOut>t.fanOut||s.lines>t.lines)
  .map(s=>({...s,over:[s.fanIn>t.fanIn&&'fan-in',s.fanOut>t.fanOut&&'fan-out',s.lines>t.lines&&'lines'].filter(Boolean)}))
  .sort((a,b)=>b.over.length-a.over.length||b.lines-a.lines||compare(a.file,b.file));
 const distribution=key=>({median:percentile(sizes.map(s=>s[key]),0.5),p90:percentile(sizes.map(s=>s[key]),0.9),max:percentile(sizes.map(s=>s[key]),1)});
 const count=(list,by)=>Object.fromEntries([...list.reduce((m,x)=>m.set(by(x),(m.get(by(x))??0)+1),new Map())].sort(([a],[b])=>compare(a,b)));
 return {
  scope:scope.length,
  layers:count(scope.filter(f=>labels.layerOf.has(f)),f=>labels.layerOf.get(f)),
  domains:count(scope.filter(f=>labels.domainOf.has(f)),f=>labels.domainOf.get(f)),
  problems,violations:open.sort(byPlace),excepted:excepted.sort(byPlace),unread:unread.sort(byPlace),unreadWrites:unreadWrites.sort(byPlace),
  candidates:{sharedState,large,thresholds:{fanIn:t.fanIn,fanOut:t.fanOut,lines:t.lines,basis:t.basis},distribution:{fanIn:distribution('fanIn'),fanOut:distribution('fanOut'),lines:distribution('lines')}},
  unusedGlobs:labels.unusedGlobs,files:sizes,
  count:problems.length+open.length,
 };
}
function byPlace(a,b){return compare(a.file,b.file)||a.line-b.line||compare(a.uses??'',b.uses??'');}

/** The whole check on a repository: its roles, its layers and the files Git tracks. */
export function layerCheck(root){
 let text;
 try{text=fs.readFileSync(path.join(root,LAYER_FILE),'utf8');}catch(error){fail(`${LAYER_FILE} を読めない（${error.code??error.message}）`);}
 const config=readLayerConfig(text),roleOf=loadRoles(root),files=gitFiles(root);
 const read=file=>{try{return fs.readFileSync(path.join(root,file),'utf8');}catch(error){return fail(`${file} を読めない（${error.code??error.message}）`);}};
 const result=check(files,read,config,roleOf);
 if(result.scope===0)fail('層を付ける file（source・entry・vendor のコード）が 1 つも無い。空の対象を合格にしない');
 return result;
}

/** What the check does not answer. Goes with every report. */
export const OUTSIDE=[
 '責務の考え方の違い：名前も場所も表のとおりで、持つべきでない判断を持つ module は、機械では分からない。レビューで判断する',
 '引数で渡す副作用：規則の層が、渡された関数や object を通して file や process を使うことは読まない（読むのは取り込む module と、禁じた大域の名前の参照だけ）',
 '意図した迂回：この検査は sandbox ではない。禁じた名前を一度も書かずに大域へ届く書き方（値の constructor をたどって Function を得る等）は読まない。設計の書き忘れを落とすための検査で、わざと隠したコードはレビューで見る',
 '名前の scope：規則の層で file のどこかが宣言した名前は、その file の名前とみなす（scope を区別しないので、ある関数の引数の名前が、別の所の同じ名前の大域の参照を隠し得る）。隠れると困る名前（process・globalThis・fetch 等）は deniedNames に置き、宣言しても参照を違反に数える。規則の file ではその名前を使わない',
 '状態の file の名前：書き先の式に file の名前の文字列が残る書き込みだけを数え、別の directory の同じ名前も同じ file と数える。変数は file の中の同じ名前の宣言から読み、scope を区別しない。名前を組み立てる書き込みは「未確認」に出す',
 'bin・vendor の中：入口と外から取り込んだコードには層を付けるが、効果の検査は規則の層だけにかけ、vendor は大きさの候補に入れない',
];

/** The report, in Japanese, for a person. */
export function text(result){
 const out=[],{candidates:c}=result;
 out.push('# 層と領域の依存（file-layers/v1）','',`違反 ${result.violations.length}・問題 ${result.problems.length}・例外で許した違反 ${result.excepted.length}・候補 ${c.sharedState.length+c.large.length}・未確認 ${result.unread.length}（ほかに書き先を読めない書き込み ${result.unreadWrites.length}）`,'','未確認が 0 でない限り、違反 0 件は「読めた範囲に違反が無い」というだけで、安全の証拠ではない。','','## 層（file の数）');
 for(const [l,n] of Object.entries(result.layers))out.push(`- ${l}: ${n}`);
 out.push('','## 領域（file の数）');
 for(const [d,n] of Object.entries(result.domains))out.push(`- ${d}: ${n}`);
 out.push('',`## 違反（言い切って落とす）: ${result.violations.length}`);
 for(const v of result.violations)out.push(`- ${v.file}:${v.line} ${v.kind==='layer'?`層 ${v.layer} が層 ${v.toLayer} の ${v.uses} を読み込む（表に無い向き）`:`規則の層が ${v.uses} を使う`}`);
 out.push('',`## 問題: ${result.problems.length}`);
 for(const p of result.problems)out.push(`- ${JSON.stringify(p)}`);
 out.push('',`## 例外で許した違反: ${result.excepted.length}`);
 for(const v of result.excepted)out.push(`- ${v.file}:${v.line} ${v.kind==='layer'?`→ ${v.uses}（${v.layer} → ${v.toLayer}）`:v.uses}：${v.reason}`);
 out.push('',`## 候補：複数の領域が書く状態の file: ${c.sharedState.length}`);
 for(const s of c.sharedState)out.push(`- ${s.name}（${s.domains.join('、')}）: ${s.places.join('、')}`);
 out.push('',`## 候補：大きい・依存が多い file: ${c.large.length}`,'',`基準：fan-in ${c.thresholds.fanIn}・fan-out ${c.thresholds.fanOut}・行 ${c.thresholds.lines} を超える。${c.thresholds.basis}`,`分布（中央値／90 百分位／最大）：fan-in ${c.distribution.fanIn.median}／${c.distribution.fanIn.p90}／${c.distribution.fanIn.max}、fan-out ${c.distribution.fanOut.median}／${c.distribution.fanOut.p90}／${c.distribution.fanOut.max}、行 ${c.distribution.lines.median}／${c.distribution.lines.p90}／${c.distribution.lines.max}`,'','| file | 層 | 領域 | 行 | fan-in | fan-out | 超えた基準 |','|---|---|---|---:|---:|---:|---|');
 for(const s of c.large)out.push(`| ${s.file} | ${s.layer} | ${s.domain} | ${s.lines} | ${s.fanIn} | ${s.fanOut} | ${s.over.join('、')} |`);
 out.push('',`## 未確認（たどれない依存）: ${result.unread.length}`,'','どこにでもつながり得る。違反 0 件に数えない。');
 for(const u of result.unread)out.push(`- ${u.file}:${u.line} ${u.how}（${u.argument}）`);
 out.push('',`## 未確認（書き先の file の名前を読めない書き込み）: ${result.unreadWrites.length}`,'','複数の領域が書く状態の file の候補から漏れ得る。file ごとの数：');
 for(const [file,n] of Object.entries(result.unreadWrites.reduce((m,u)=>(m[u.file]=(m[u.file]??0)+1,m),{})))out.push(`- ${file}: ${n}`);
 if(result.unusedGlobs.length)out.push('','## どの file にも当たらない glob（問題にはしない）',...result.unusedGlobs.map(g=>`- ${g}`));
 out.push('','## この検査が答えない問い',...OUTSIDE.map(o=>`- ${o}`));
 return out.join('\n')+'\n';
}

function main(argv){
 let root=DEFAULT_ROOT,json=null;
 for(let i=0;i<argv.length;i++){
  if(argv[i]==='--root'&&argv[i+1])root=path.resolve(argv[++i]);
  else if(argv[i]==='--json'&&argv[i+1])json=path.resolve(argv[++i]);
  else fail(`知らない引数 ${argv[i]}（使い方: --root <repo> --json <新しい file>）`);
 }
 const result=layerCheck(root);
 if(json)fs.writeFileSync(json,JSON.stringify(ordered(result),null,1)+'\n',{flag:'wx'});
 process.stdout.write(text(result));
 return result.count?2:0;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 try{process.exitCode=main(process.argv.slice(2));}
 catch(error){console.error(error instanceof CheckError?error.message:`layer-check: ${error.stack??error}`);process.exitCode=1;}
}
