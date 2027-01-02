// #2179 (x2179shape arm P): the files a first review's request carries (src/review-context.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {tempDir} from './helpers/temp-dir.mjs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {reviewContextSection,contextRulePaths,hunkSpans,changedNames,referencedFiles,REVIEW_CONTEXT_LIMITS} from '../src/review-context.mjs';
import {reviewDiff} from '../src/host-session.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

function git(cwd,...args){
 const result=spawnSync('git',['-c','user.name=ASC Test','-c','user.email=test@example.invalid','-c','core.hooksPath=/dev/null',...args],{cwd,encoding:'utf8',env:{...process.env,GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',GIT_CONFIG_NOSYSTEM:'1'}});
 assert.equal(result.status,0,result.stderr);return result.stdout.trim();
}
const lines=(n,word='line')=>Array.from({length:n},(_,i)=>`${word} ${i+1}`).join('\n')+'\n';
// A repository with a rule file, a small and a long source file, a file that calls the changed function, and one that does not.
function repo(t,{files={}}={}){
 const root=tempDir('asc-review-context-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const write=(rel,text)=>{fs.mkdirSync(path.dirname(path.join(root,rel)),{recursive:true});fs.writeFileSync(path.join(root,rel),text);};
 git(root,'init','-q');
 write('AGENTS.md','# Rules\nKeep it small.\n');
 write('src/small.mjs','export function computeTotal(items){\n return items.length;\n}\n');
 write('src/long.mjs',lines(800,'// filler'));
 write('src/caller.mjs',"import {computeTotal} from './small.mjs';\nexport const total=computeTotal([1]);\n");
 write('src/other.mjs','export const unrelated=1;\n');
 for(const [rel,text] of Object.entries(files))write(rel,text);
 git(root,'add','-A');git(root,'commit','-q','-m','base');
 const base=git(root,'rev-parse','HEAD');
 const change=edits=>{for(const [rel,text] of Object.entries(edits))write(rel,text);git(root,'add','-A');git(root,'commit','-q','-m','change');const head=git(root,'rev-parse','HEAD');return {head,diff:reviewDiff({targetDirectory:root,targetHead:head,base})};};
 return {root,base,write,change};
}
// A wide time bound unless a test sets one, so a loaded machine does not turn a section into none.
const build=(r,{head,diff},extra={})=>reviewContextSection({targetDirectory:r.root,targetHead:head,diff,rulePaths:contextRulePaths(r.root,diff.record.coveredPathList),...extra,limits:{timeMs:120000,...extra.limits}});

test('a small first-review diff carries the rule, the changed file whole, a caller and the file list, and says how to treat them',t=>{
 const r=repo(t);
 const c=r.change({'src/small.mjs':'export function computeTotal(list){\n return list.length+1;\n}\n'});
 const {text,record}=build(r,c);
 assert.equal(record.attached,true);
 assert.deepEqual(record.given.map(item=>`${item.kind}:${item.path}`),['rule:AGENTS.md','changed:src/small.mjs','mentions:src/caller.mjs','rest:src/other.mjs','search:(name search)','list:(tracked file list)']);
 assert.deepEqual(record.omitted,[]);assert.equal(record.chars,text.length);
 // #2179 one call: where the exported name is, by file:line, so the Reviewer does not search it again.
 assert(text.includes('#### Where the changed names are found\n')&&text.includes('\ncomputeTotal: src/caller.mjs:1,2; src/small.mjs:1\n'),text);
 assert.deepEqual(record.search,{names:1,kinds:['mjs'],hits:3});
 // src/long.mjs is not short: it is named as not given (the short rest is given), and the section does not claim to be all of the repository.
 assert.equal(record.wholeRepository,false);assert(!text.includes('whole repository'),text);
 assert.deepEqual(record.notGiven,['src/long.mjs']);assert(text.includes('\nsrc/long.mjs (not given)\n')&&text.includes('except those marked "not given"'),text);
 assert(text.includes('Every tool call sends this whole request again')&&text.includes('read or search only what is not given'),'the cost of a call is said, reading stays allowed');
 assert(text.startsWith('\n\n## ASC review context\n')&&text.includes(`HEAD ${c.head}`),text);
 assert(text.includes('A file marked "whole" is given in full: treat it as read')&&text.includes('A file marked "only" shows only those lines'),'whole and partial files are told apart');
 // Read's format: right-aligned line numbers and a tab.
 assert(text.includes('#### src/small.mjs (changed; whole, 3 lines)\n```\n     1\texport function computeTotal(list){\n     2\t return list.length+1;'),text);
 assert(text.includes('#### src/other.mjs (not changed and not named by the change; whole, 1 lines)')&&!text.includes('Not included'),'a short file that does not mention a changed name is given as the rest');
});

test('a long changed file gives only its changed lines with line numbers; past the excerpt bound it is named, not given',t=>{
 const r=repo(t);
 const long=lines(800,'// filler').split('\n');long[199]='// CHANGED';
 const c=r.change({'src/long.mjs':long.join('\n')});
 const {text,record}=build(r,c);
 assert(record.given.some(item=>item.kind==='changed part'&&item.path==='src/long.mjs'),JSON.stringify(record));
 assert(text.includes('src/long.mjs (changed; 800 lines: only the changed lines +-20)')&&text.includes('[lines 180-220 of 800]')&&text.includes('   200\t// CHANGED'),text);
 assert(!text.includes('// filler 100\n'),'lines far from the change are not given');
 // The excerpt over its bound: named at the end, and no speculative extras (callers, file list).
 const small=build(r,c,{limits:{excerpt:100}});
 assert.equal(small.record.attached,true);
 assert(!small.text.includes('Every tool call sends'),'no fact is added for a change that did not go in whole, so nothing is said about reading less');
 assert.deepEqual(small.record.omitted,[{path:'src/long.mjs',kind:'changed',reason:'long changed parts'}]);
 assert(small.text.endsWith('\nNot included (read them yourself if you need them): "src/long.mjs"\n')&&small.text.includes('including the files named at the end'),small.text);
 assert(!small.record.given.some(item=>item.kind==='list'||item.kind.startsWith('mentions')),'a diff that does not fit gets no callers or file list');
});

test('changed lines within their own bound but past the section bound are named, and no callers or file list follow',t=>{
 const r=repo(t);
 const long=lines(800,'// filler').split('\n');long[199]='// CHANGED';
 const c=r.change({'src/long.mjs':long.join('\n')});
 // The bound is on the final text (the head is about 700 characters): the rule fits, the changed lines do not.
 const {text,record}=build(r,c,{limits:{max:1200}});
 assert.deepEqual(record.omitted,[{path:'src/long.mjs',kind:'changed part',reason:'section limit'}]);
 assert(text.endsWith('\nNot included (read them yourself if you need them): "src/long.mjs"\n'),text);
 assert(!record.given.some(item=>item.kind==='list'||item.kind.startsWith('mentions')),JSON.stringify(record.given));
});

test('over the section bound the rest is named; a long rule file is left to the instruction',t=>{
 const r=repo(t,{files:{'CLAUDE.md':lines(800,'rule')}});
 const c=r.change({'src/small.mjs':'export function computeTotal(items){\n return 0;\n}\n','src/other.mjs':'export const unrelated=2;\n'});
 const {text,record}=build(r,c,{limits:{max:1000}});
 assert.equal(record.attached,true);
 assert.deepEqual(record.given.map(item=>item.path),['AGENTS.md','src/other.mjs']);
 assert(record.omitted.some(item=>item.path==='CLAUDE.md'&&item.reason==='long rule file'),JSON.stringify(record.omitted));
 assert(record.omitted.some(item=>item.path==='src/small.mjs'&&item.kind==='changed'&&item.reason==='section limit'),JSON.stringify(record.omitted));
 for(const item of record.omitted.filter(o=>o.kind==='rule'||o.kind==='changed'))assert(text.includes(JSON.stringify(item.path)),item.path);
});

test('no section: no diff, nothing short enough, a subdirectory target, the time bound or a Git failure (fail-open)',t=>{
 const r=repo(t);
 const c=r.change({'src/small.mjs':'export function computeTotal(items){\n return -1;\n}\n'});
 assert.deepEqual(reviewContextSection({targetDirectory:r.root,targetHead:c.head,diff:null}).record.attached,false);
 assert.equal(reviewContextSection({targetDirectory:r.root,targetHead:c.head,diff:{text:'',record:{coveredPathList:[]}}}).record.reason,'no diff');
 const nothing=build(r,c,{rulePaths:[],limits:{file:1,excerpt:1}});
 assert.equal(nothing.text,'');assert.equal(nothing.record.reason,'nothing short enough');
 const sub=reviewContextSection({targetDirectory:path.join(r.root,'src'),targetHead:c.head,diff:c.diff});
 assert.equal(sub.text,'');assert.equal(sub.record.reason,'subdirectory target');
 // A clock that passes the bound after the first Git call: no section, and the reason is recorded.
 let tick=0;const late=reviewContextSection({targetDirectory:r.root,targetHead:c.head,diff:c.diff,rulePaths:['AGENTS.md'],now:()=>(tick++)*REVIEW_CONTEXT_LIMITS.timeMs});
 assert.equal(late.text,'');assert.equal(late.record.attached,false);assert.equal(late.record.reason,'time limit');
 const zero=build(r,c,{limits:{timeMs:0}});assert.equal(zero.record.reason,'time limit');
 const broken=reviewContextSection({targetDirectory:r.root,targetHead:c.head,diff:{...c.diff,record:{...c.diff.record,mergeBase:'0'.repeat(40)}},rulePaths:[],limits:{timeMs:120000}});
 assert.equal(broken.text,'');assert.equal(broken.record.reason,'error');
});

test('selecting the rule files shares the section time limit and elapsed time',t=>{
 const r=repo(t);
 const c=r.change({'src/small.mjs':'export function computeTotal(items){\n return 2;\n}\n'});
 const timeMs=120000;
 const buildWithSelection=(selectionMs,limit=timeMs,diff=c.diff)=>{
  let elapsed=0,selections=0;
  const result=reviewContextSection({targetDirectory:r.root,targetHead:c.head,diff,limits:{timeMs:limit},now:()=>elapsed,
   selectRulePaths:()=>{selections++;elapsed+=selectionMs;return contextRulePaths(r.root,c.diff.record.coveredPathList);}});
  return {result,selections};
 };
 const normal=buildWithSelection(timeMs/2);
 assert.equal(normal.selections,1);
 assert.equal(normal.result.record.attached,true);
 assert.equal(normal.result.record.elapsedMs,timeMs/2);
 assert(normal.result.record.given.some(item=>item.kind==='rule'&&item.path==='AGENTS.md'));
 for(const selectionMs of [timeMs,timeMs+1]){
  const late=buildWithSelection(selectionMs);
  assert.equal(late.selections,1);
  assert.deepEqual(late.result,{text:'',record:{attached:false,reason:'time limit',elapsedMs:selectionMs}});
 }
 const zero=buildWithSelection(1,0);
 assert.equal(zero.selections,0);
 assert.deepEqual(zero.result,{text:'',record:{attached:false,reason:'time limit',elapsedMs:0}});
 const noDiff=buildWithSelection(1,timeMs,null);
 assert.equal(noDiff.selections,0);
 assert.equal(noDiff.result.record.reason,'no diff');
});

test('a rule file that links outside the target is not given',t=>{
 const outside=tempDir('asc-review-context-outside-');t.after(()=>fs.rmSync(outside,{recursive:true,force:true}));
 fs.writeFileSync(path.join(outside,'secret.md'),'OUTSIDE SECRET\n');
 const r=repo(t);fs.symlinkSync(path.join(outside,'secret.md'),path.join(r.root,'CLAUDE.md'));
 const c=r.change({'src/small.mjs':'export function computeTotal(items){\n return 2;\n}\n'});
 const {text,record}=build(r,c,{rulePaths:['AGENTS.md','CLAUDE.md']});
 // The section is built (a loaded machine cannot pass this with an empty section), the rule inside is given and the
 // link outside is recorded as left out, not named for the Reviewer to read.
 assert.equal(record.attached,true,JSON.stringify(record));
 assert(record.given.some(item=>item.kind==='rule'&&item.path==='AGENTS.md'),JSON.stringify(record.given));
 assert(!text.includes('OUTSIDE SECRET'),text);
 assert.deepEqual(record.omitted,[{path:'CLAUDE.md',kind:'rule',reason:'outside the repository'}]);
 assert(!text.includes('Not included'),text);
});

// A directory on the way to a file replaced by a link: Git reports the file under its own path, but reading that path
// follows the link out of the repository.
function linkedDirectory(t,r,rel,files){
 const outside=tempDir('asc-review-context-outside-');t.after(()=>fs.rmSync(outside,{recursive:true,force:true}));
 for(const [name,text] of Object.entries(files))fs.writeFileSync(path.join(outside,name),text);
 fs.rmSync(path.join(r.root,rel),{recursive:true,force:true});fs.symlinkSync(outside,path.join(r.root,rel));
}

test('a changed file reached through a directory that links outside is not given; through a real directory it is',t=>{
 const r=repo(t,{files:{'lib/x.mjs':'export const insideValue=1;\n'}});
 linkedDirectory(t,r,'lib',{'x.mjs':'export const OUTSIDE_SECRET=1;\n'});
 const c=r.change({'src/small.mjs':'export function computeTotal(items){\n return 3;\n}\n'});
 assert(c.diff.record.coveredPathList.includes('lib/x.mjs'),JSON.stringify(c.diff.record.coveredPathList));
 const {text,record}=build(r,c);
 assert.equal(record.attached,true,JSON.stringify(record));
 assert(!text.includes('OUTSIDE_SECRET'),text);
 assert(record.omitted.some(item=>item.path==='lib/x.mjs'&&item.kind==='changed'&&item.reason==='outside the repository'),JSON.stringify(record.omitted));
 assert(record.given.some(item=>item.kind==='changed'&&item.path==='src/small.mjs'),JSON.stringify(record.given));
 assert(!record.given.some(item=>item.kind==='list'||item.kind.startsWith('mentions')),'a changed file left out makes the section incomplete');
 // The same file in a real directory is given.
 const plain=repo(t,{files:{'lib/x.mjs':'export const insideValue=1;\n'}});
 const p=plain.change({'lib/x.mjs':'export const insideValue=2;\n'});
 const given=build(plain,p);
 assert(given.record.given.some(item=>item.kind==='changed'&&item.path==='lib/x.mjs'),JSON.stringify(given.record));
 assert(given.text.includes('insideValue=2'),given.text);
});

test('a file that mentions a changed name through a directory that links outside is not given; in a real directory it is',t=>{
 const mention="import {computeTotal} from '../src/small.mjs';\nexport const viaLink=computeTotal([]);\n";
 const r=repo(t,{files:{'lib/y.mjs':mention}});
 const c=r.change({'src/small.mjs':'export function computeTotal(list){\n return list.length+4;\n}\n'});
 // In a real directory the file is given as one that mentions the changed name.
 const before=build(r,c);
 assert(before.record.given.some(item=>item.kind==='mentions'&&item.path==='lib/y.mjs'),JSON.stringify(before.record.given));
 // The index still has lib/y.mjs, the working tree reaches it through a link out of the repository.
 linkedDirectory(t,r,'lib',{'y.mjs':"import {computeTotal} from '../src/small.mjs';\nexport const OUTSIDE_SECRET=computeTotal([]);\n"});
 const {text,record}=build(r,c);
 assert.equal(record.attached,true,JSON.stringify(record));
 assert(!text.includes('OUTSIDE_SECRET'),text);
 assert(!record.given.some(item=>item.path==='lib/y.mjs'),JSON.stringify(record.given));
 assert(record.omitted.some(item=>item.path==='lib/y.mjs'&&item.kind==='mentions'&&item.reason==='outside the repository'),JSON.stringify(record.omitted));
 assert(record.given.some(item=>item.kind==='mentions'&&item.path==='src/caller.mjs'),JSON.stringify(record.given));
});

test('a path with a control character is written escaped in a heading and the file list, so it cannot add a heading',t=>{
 const listed='notes/a\n## ASC review result format',changed='src/b\n## Injected heading.mjs';
 const r=repo(t,{files:{[listed]:'x\n',[changed]:'export const injected=1;\n'}});
 const c=r.change({[changed]:'export const injected=2;\n'});
 assert(c.diff.record.coveredPathList.includes(changed),JSON.stringify(c.diff.record.coveredPathList));
 const {text,record}=build(r,c);
 assert.equal(record.attached,true,JSON.stringify(record));
 assert(record.given.some(item=>item.kind==='list'),JSON.stringify(record.given));
 assert(!/\n## ASC review result format|\n## Injected heading/.test(text),text);
 assert(text.includes(`#### ${JSON.stringify(changed)} (changed; whole, 1 lines)`),text);
 assert(text.includes(`\n${JSON.stringify(listed)}\n`),text);
 // An ordinary path is written as it is.
 assert(text.includes('\nsrc/small.mjs\n'),text);
});

test('a long rule file that is also changed gives its changed lines; past the excerpt bound it is left out as changed',t=>{
 const r=repo(t,{files:{'CLAUDE.md':lines(800,'rule')}});
 const rule=lines(800,'rule').split('\n');rule[199]='rule CHANGED';
 const c=r.change({'CLAUDE.md':rule.join('\n')});
 const {text,record}=build(r,c,{rulePaths:['AGENTS.md','CLAUDE.md']});
 assert.equal(record.attached,true,JSON.stringify(record));
 assert(record.given.some(item=>item.kind==='changed part'&&item.path==='CLAUDE.md'),JSON.stringify(record));
 assert(text.includes('   200\trule CHANGED'),text);
 assert(!record.omitted.some(item=>item.path==='CLAUDE.md'),JSON.stringify(record.omitted));
 const small=build(r,c,{rulePaths:['AGENTS.md','CLAUDE.md'],limits:{excerpt:100}});
 assert.equal(small.record.attached,true,JSON.stringify(small.record));
 assert.deepEqual(small.record.omitted,[{path:'CLAUDE.md',kind:'changed',reason:'long changed parts'}]);
 assert(!small.record.given.some(item=>item.kind==='list'||item.kind.startsWith('mentions')),'the diff did not all go in');
});

test('hunkSpans reads quoted, non-ASCII and spaced paths; changedNames finds defined names and the hunk functions',()=>{
 const diff=['+++ b/plain.mjs','@@ -1,0 +2,3 @@ function outerName(a){','+++ "b/\\346\\227\\245\\346\\234\\254.mjs"','@@ -5 +6 @@','+++ b/with space.mjs\t','@@ -1,2 +1,0 @@','+++ /dev/null','@@ -1 +0,0 @@'].join('\n');
 assert.deepEqual([...hunkSpans(diff)],[['plain.mjs',[[2,4]]],['日本.mjs',[[6,6]]],['with space.mjs',[[1,1]]]]);
 const names=changedNames(['@@ -1 +1 @@ export function enclosingFn(x){','+const addedConst=1;','-  removedHelper(a){','+export {aliased as publicName};',' const contextOnly=1;','+if(x){'].join('\n'));
 for(const name of ['enclosingFn','addedConst','removedHelper','publicName'])assert(names.includes(name),name);
 assert(!names.includes('contextOnly')&&!names.includes('if'),names.join(','));
});

test('hunkSpans: quoted raw Unicode and octal paths share the rename destination and added ranges',()=>{
 const examples=[
  ['src/😀.mjs','src/😀.mjs','b/src/😀.mjs'],
  ['src/日".mjs',String.raw`"src/日\".mjs"`,String.raw`"b/src/日\".mjs"`],
  ['src/😀".mjs',String.raw`"src/😀\".mjs"`,String.raw`"b/src/😀\".mjs"`],
  ['src/😀".mjs',String.raw`"src/\360\237\230\200\".mjs"`,String.raw`"b/src/\360\237\230\200\".mjs"`],
 ];
 for(const [expect,rename,plus] of examples){
  assert.deepEqual([...hunkSpans(`rename to ${rename}\n`,{addedOnly:true,includeRenames:true})],[[expect,[]]]);
  assert.deepEqual([...hunkSpans(`rename to ${rename}\n+++ ${plus}\n@@ -1 +2 @@\n`,{addedOnly:true,includeRenames:true})],[[expect,[[2,2]]]]);
  assert.deepEqual([...hunkSpans(`+++ ${plus}\n@@ -1 +2 @@\n`)],[[expect,[[2,2]]]]);
 }
});

// #2179 one call: in every measured trial the Reviewer of a small change read the unchanged files of the list (an
// imported module, the manifest, the other tests) and searched the changed names, each in a call that resent the request.
test('a tiny repository is given whole: what the change names, the tests of a changed file, the manifest, then the rest, and the section says so',t=>{
 const root=tempDir('asc-review-context-tiny-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const write=(rel,text)=>{fs.mkdirSync(path.dirname(path.join(root,rel)),{recursive:true});fs.writeFileSync(path.join(root,rel),text);};
 git(root,'init','-q');
 write('package.json','{"type":"module","scripts":{"test":"node --test"}}\n');
 write('src/cart.mjs','export const subtotal=items=>items.length;\n');
 write('src/tax.mjs',"export const RATE=0.1;\nexport function taxOf(amount){\n return Math.round(amount*RATE);\n}\n");
 write('src/invoice.mjs',"import {subtotal} from './cart.mjs';\nimport {taxOf} from './tax.mjs';\nimport fs from 'node:fs';\nexport const invoice=items=>taxOf(subtotal(items))+JSON.parse(fs.readFileSync('settings/fee.json','utf8')).fee;\n");
 write('settings/fee.json','{"fee":1}\n');
 write('test/tax.test.mjs',"import {taxOf} from '../src/tax.mjs';\n");
 write('test/other.test.mjs',"import {subtotal} from '../src/cart.mjs';\n");
 write('README.md','# sample\n');
 git(root,'add','-A');git(root,'commit','-q','-m','base');const base=git(root,'rev-parse','HEAD');
 write('src/tax.mjs',"export const RATE=0.1;\nexport function taxOf(amount){\n return Math.floor(amount*RATE);\n}\n");
 write('src/invoice.mjs',"import {subtotal} from './cart.mjs';\nimport {taxOf} from './tax.mjs';\nimport fs from 'node:fs';\nexport const invoice=items=>taxOf(subtotal(items))+JSON.parse(fs.readFileSync('settings/fee.json','utf8')).fee+0;\n");
 git(root,'add','-A');git(root,'commit','-q','-m','change');const head=git(root,'rev-parse','HEAD');
 const diff=reviewDiff({targetDirectory:root,targetHead:head,base});
 const {text,record}=reviewContextSection({targetDirectory:root,targetHead:head,diff,limits:{timeMs:120000}});
 const kinds=Object.fromEntries(record.given.map(item=>[item.path,item.kind]));
 assert.deepEqual(kinds,{'src/invoice.mjs':'changed','src/tax.mjs':'changed','test/tax.test.mjs':'mentions','src/cart.mjs':'imported','settings/fee.json':'imported','package.json':'manifest','README.md':'rest','test/other.test.mjs':'rest','(name search)':'search','(tracked file list)':'list'},JSON.stringify(record.given));
 assert.equal(record.wholeRepository,true);
 assert(text.includes('#### src/cart.mjs (named by the changed file src/invoice.mjs; whole, 1 lines)')&&text.includes('#### package.json (manifest of the changed files; whole, 1 lines)')&&text.includes('#### README.md (not changed and not named by the change; whole, 1 lines)'),text);
 assert(text.includes('Every one of them is given whole above: outside the ASC install, this section is the whole repository'),text);
 // The name of the function whose body changed is searched although no changed line defines it.
 assert(text.includes('\ntaxOf: src/invoice.mjs:2,4; src/tax.mjs:2; test/tax.test.mjs:1\n'),text);
 // More of the rest left out than can be named (restLeft): none of it is given, and the section does not claim the whole repository.
 const bounded=reviewContextSection({targetDirectory:root,targetHead:head,diff,limits:{timeMs:120000,rest:5,restLeft:0}});
 assert.equal(bounded.record.wholeRepository,false);assert(!bounded.record.given.some(item=>item.kind==='rest'),JSON.stringify(bounded.record.given));
 assert(!bounded.text.includes('whole repository')&&bounded.text.includes('\nREADME.md\n'),'the files not given stay in the list');
 assert(bounded.record.given.some(item=>item.path==='src/cart.mjs'&&item.kind==='imported'),'what the change names is given by the relation, not by the size of the repository');
 // Out of time in the extras: what the first steps gave stays (before, the whole section was dropped), and the record says so.
 const seenKinds=new Set();
 for(let calls=1;calls<400;calls++){
  let n=0;const late=reviewContextSection({targetDirectory:root,targetHead:head,diff,limits:{timeMs:1000},now:()=>++n>calls?10_000_000:0});
  if(!late.record.attached){assert.equal(late.record.reason,'time limit');seenKinds.add('none');continue;}
  assert(late.record.given.some(item=>item.kind==='changed'),JSON.stringify(late.record));
  seenKinds.add(late.record.extras==='time limit'?'kept':'whole');
 }
 assert(seenKinds.has('none')&&seenKinds.has('kept'),[...seenKinds].join());
 // The related files have their own bound.
 const few=reviewContextSection({targetDirectory:root,targetHead:head,diff,limits:{timeMs:120000,related:1,rest:5}});
 assert.equal(few.record.given.filter(item=>['imported','test','manifest'].includes(item.kind)).length,1);
});

test('a test file that imports a changed file is given as its test; a file the change does not name is not, when more of the rest is left out than restLeft',t=>{
 const r=repo(t,{files:{'test/small.test.mjs':"import * as small from '../src/small.mjs';\n",'test/unrelated.test.mjs':"import '../src/other.mjs';\n",'package.json':'{"type":"module"}\n','src/long2.mjs':lines(800,'// filler'),'src/long3.mjs':lines(800,'// filler'),'src/long4.mjs':lines(800,'// filler')}});
 const c=r.change({'src/small.mjs':'export function computeTotal(list){\n return list.length+1;\n}\n'});
 const {text,record}=build(r,c);
 assert(record.given.some(item=>item.path==='test/small.test.mjs'&&item.kind==='test'),JSON.stringify(record.given));
 assert(text.includes('#### test/small.test.mjs (test that imports the changed file src/small.mjs; whole, 1 lines)'),text);
 assert(record.given.some(item=>item.path==='package.json'&&item.kind==='manifest'));
 assert(!record.given.some(item=>item.path==='test/unrelated.test.mjs'||item.path==='src/other.mjs'),JSON.stringify(record.given));
 assert.equal(record.wholeRepository,false);
});

// #2179 independent review M1: the steps for a small repository (the rest, the file list, every changed name searched) are
// not taken past limits.list tracked files.
test('past limits.list tracked files, no rest and no file list are given, short names are not searched and are named as such',t=>{
 const r=repo(t);
 const c=r.change({'src/small.mjs':'export function computeTotal(list){\n return list.length+1;\n}\nexport const sum=1;\n'});
 const small=build(r,c);
 assert(small.record.given.some(item=>item.kind==='rest')&&small.record.given.some(item=>item.kind==='list'),'within the bound: rest and list');
 const {text,record}=build(r,c,{limits:{list:1}});
 assert.equal(record.attached,true);
 assert(!record.given.some(item=>item.kind==='rest'||item.kind==='list'),JSON.stringify(record.given));
 assert.equal(record.wholeRepository,false);assert.equal(record.notGiven,undefined);
 assert(!text.includes('#### Tracked files')&&!text.includes('whole repository')&&!text.includes('(not given)'),text);
 // computeTotal is a specific name and is searched; `sum` is not, and is named as not searched.
 assert(text.includes('\ncomputeTotal: '),text);
 assert.match(text,/\nNot searched \(\d+ names\): [^\n]*\bsum\b/);
 assert.equal(record.search?.notSearched>=1,true,JSON.stringify(record.search));
});

// #2179 independent review L1: a changed file given only in part is marked as such in the list, not as "not given".
test('in a tiny repository, a long changed file given only by its changed lines is marked "only part given"',t=>{
 const r=repo(t);
 const c=r.change({'src/long.mjs':lines(800,'// filler').replace('// filler','// changed')});
 const {text,record}=build(r,c);
 assert(record.given.some(item=>item.path==='src/long.mjs'&&item.kind==='changed part'),JSON.stringify(record.given));
 assert(text.includes('\nsrc/long.mjs (only part given)\n'),text);
 assert(!text.includes('src/long.mjs (not given)'),text);
 assert(text.includes('except those marked "only part given"'),text);
 assert.equal(record.wholeRepository,false);assert.equal(record.notGiven,undefined);
});

test('referencedFiles: relative specifiers and repository paths that are tracked files, nothing else',()=>{
 const tracked=new Set(['src/a.mjs','src/b.mjs','src/lib/index.mjs','data/x.json','README.md']);
 assert.deepEqual(referencedFiles("import './b.mjs';import x from './lib';const d=read('data/x.json');const u='https://example.invalid/README.md';import '../../outside.mjs';import './a.mjs';",'src/a.mjs',tracked).sort(),['data/x.json','src/b.mjs','src/lib/index.mjs']);
 assert.deepEqual(referencedFiles('see "README.md" and `./b`','src/a.mjs',tracked).sort(),['README.md','src/b.mjs']);
});

// #2179 review A-M4/B-M3: only the ASC install (ascInstallScope) is left out of the search and the file list; a file of
// the project under .claude/, .agents/ or .codex/ is the project's and is searched, given and listed like any other.
test('a project file under .claude/ that calls the changed function is searched, given and listed; only the ASC install is left out',t=>{
 const call="import {computeTotal} from '../../src/small.mjs';\nexport const check=computeTotal([]);\n";
 const r=repo(t,{files:{'.claude/hooks/validate.mjs':call,'.codex/tool.mjs':call,'.agent-skill-chain/project/note.mjs':call,'.claude/skills/asc/SKILL.md':'computeTotal\n','.agent-skill-chain/bin/x.mjs':call}});
 const c=r.change({'src/small.mjs':'export function computeTotal(list){\n return list.length+5;\n}\n'});
 const {text,record}=build(r,c);
 for(const rel of ['.claude/hooks/validate.mjs','.codex/tool.mjs','.agent-skill-chain/project/note.mjs']){
  assert(record.given.some(item=>item.path===rel&&item.kind==='mentions'),`${rel}: ${JSON.stringify(record.given)}`);
  assert(text.includes(`${rel}:1,2`),`${rel} in the hits: ${text}`);
  assert(text.includes(`\n${rel}\n`),`${rel} in the list: ${text}`);
 }
 assert(!text.includes('.agent-skill-chain/bin/x.mjs')&&!text.includes('.claude/skills/asc/SKILL.md'),'the ASC install is not listed or searched');
 assert(text.includes('2 files of the ASC install'),text);
});

test('a tiny repository with a project hook that calls the changed function is whole only when the hook is given',t=>{
 const root=tempDir('asc-review-context-hook-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const write=(rel,text)=>{fs.mkdirSync(path.dirname(path.join(root,rel)),{recursive:true});fs.writeFileSync(path.join(root,rel),text);};
 git(root,'init','-q');
 write('src/tax.mjs','export function taxOf(amount){\n return amount;\n}\n');
 write('.claude/hooks/validate.mjs',"import {taxOf} from '../../src/tax.mjs';\ntaxOf(1);\n");
 git(root,'add','-A');git(root,'commit','-q','-m','base');const base=git(root,'rev-parse','HEAD');
 write('src/tax.mjs','export function taxOf(amount){\n return amount+1;\n}\n');
 git(root,'add','-A');git(root,'commit','-q','-m','change');const head=git(root,'rev-parse','HEAD');
 const diff=reviewDiff({targetDirectory:root,targetHead:head,base});
 const {text,record}=reviewContextSection({targetDirectory:root,targetHead:head,diff,limits:{timeMs:120000}});
 assert(record.given.some(item=>item.path==='.claude/hooks/validate.mjs'),JSON.stringify(record.given));
 assert.equal(record.wholeRepository,true);
 assert(text.includes('\ntaxOf: .claude/hooks/validate.mjs:1,2; src/tax.mjs:1\n'),text);
});

// A measured trial: with ASC installed for Claude Code, the project's own .claude/settings.json (the hook entries, about
// 4.5k characters) is a tracked project file past the bound of the rest. All-or-nothing then gave none of the rest, and
// the Reviewer read README and the unrelated source and test itself (three more calls, the request sent again each
// time). One file too long for the rest is named as not given; the others are given, and the claim says which.
test('a tiny repository with one file too long for the rest gives the others and names that one as not given',t=>{
 const root=tempDir('asc-review-context-settings-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const write=(rel,text)=>{fs.mkdirSync(path.dirname(path.join(root,rel)),{recursive:true});fs.writeFileSync(path.join(root,rel),text);};
 git(root,'init','-q');
 write('src/tax.mjs','export function taxOf(amount){\n return amount;\n}\n');
 write('src/math.mjs','export const add=(a,b)=>a+b;\n');
 write('README.md','# sample\n');
 write('.claude/settings.json',JSON.stringify({hooks:{PreToolUse:[{matcher:'Bash',hooks:[{type:'command',command:'x'.repeat(4500)}]}]}})+'\n');
 git(root,'add','-A');git(root,'commit','-q','-m','base');const base=git(root,'rev-parse','HEAD');
 write('src/tax.mjs','export function taxOf(amount){\n return amount+1;\n}\n');
 git(root,'add','-A');git(root,'commit','-q','-m','change');const head=git(root,'rev-parse','HEAD');
 const diff=reviewDiff({targetDirectory:root,targetHead:head,base});
 const {text,record}=reviewContextSection({targetDirectory:root,targetHead:head,diff,limits:{timeMs:120000}});
 const kinds=Object.fromEntries(record.given.map(item=>[item.path,item.kind]));
 assert.equal(kinds['README.md'],'rest',JSON.stringify(record.given));assert.equal(kinds['src/math.mjs'],'rest');
 assert(!('.claude/settings.json' in kinds),JSON.stringify(record.given));
 // Not the whole repository, and it does not say so; it says exactly which file is not here.
 assert.equal(record.wholeRepository,false);assert.deepEqual(record.notGiven,['.claude/settings.json']);
 assert(!text.includes('this section is the whole repository'),text);
 assert(text.includes('Every one of them is given whole above except those marked "not given" (read those yourself if you need them).\n'),text);
 assert(text.includes('\n.claude/settings.json (not given)\n')&&text.includes('\nREADME.md\n'),text);
 // (CodeRabbit 5th on cddaf73c3) No other file of the rest fits (one long README.md, say), and the few left out are still
 // named: the list never hides an omission because nothing else of the rest was given.
 const few=reviewContextSection({targetDirectory:root,targetHead:head,diff,limits:{timeMs:120000,rest:5}});
 assert.deepEqual([...few.record.notGiven].sort(),['.claude/settings.json','README.md','src/math.mjs'],JSON.stringify(few.record));
 assert(few.text.includes('\nREADME.md (not given)\n')&&few.text.includes('marked "not given"'),few.text);
 // More files left out than the few that can be named: none of the rest and no claim, as before.
 const none=reviewContextSection({targetDirectory:root,targetHead:head,diff,limits:{timeMs:120000,rest:5,restLeft:2}});
 assert(!none.record.given.some(item=>item.kind==='rest')&&!('notGiven' in none.record),JSON.stringify(none.record));
 assert(!none.text.includes('(not given)')&&!none.text.includes('marked "not given"')&&!none.text.includes('whole repository'),none.text);
});

// A-M4: the names that were not searched (past the bound of names, or too short for a large repository) are named, and
// the section does not claim to be the whole repository when one was not searched.
test('names past the bound are named as not searched, and the section is then not the whole repository',t=>{
 const root=tempDir('asc-review-context-names-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const write=(rel,text)=>{fs.mkdirSync(path.dirname(path.join(root,rel)),{recursive:true});fs.writeFileSync(path.join(root,rel),text);};
 git(root,'init','-q');write('src/a.mjs','export const alphaValue=1;\nexport const betaValue=2;\n');
 git(root,'add','-A');git(root,'commit','-q','-m','base');const base=git(root,'rev-parse','HEAD');
 write('src/a.mjs','export const alphaValue=3;\nexport const betaValue=4;\n');
 git(root,'add','-A');git(root,'commit','-q','-m','change');const head=git(root,'rev-parse','HEAD');
 const diff=reviewDiff({targetDirectory:root,targetHead:head,base});
 const all=reviewContextSection({targetDirectory:root,targetHead:head,diff,limits:{timeMs:120000}});
 assert.equal(all.record.wholeRepository,true,JSON.stringify(all.record));assert(!all.text.includes('Not searched'),all.text);
 const one=reviewContextSection({targetDirectory:root,targetHead:head,diff,limits:{timeMs:120000,names:1}});
 assert.equal(one.record.wholeRepository,false);
 assert(one.text.includes('\nNot searched (1 names): betaValue\n'),one.text);
 assert(!one.text.includes('whole repository'),one.text);
 assert.deepEqual(one.record.search.notSearched,1);
});

// CodeRabbit (PR #2313): the rest and the related files were read whole before their bound was checked, and the time was
// checked only after all of them were read. A file far past its bound by size is not read, and the time is checked
// before each file.
test('a file far past the bound by its size is not read for the rest, the related files or the tests; the time is checked before each file',t=>{
 const big='// '+'x'.repeat(200_000)+'\n';
 const r=repo(t,{files:{'data/big.json':`{"x":"${'y'.repeat(200_000)}"}\n`,'test/big.test.mjs':`import '../src/small.mjs';\n${big}`,'docs/big.md':big}});
 const c=r.change({'src/small.mjs':"export function computeTotal(list){\n return list.length+1;\n}\nconst cfg='data/big.json';\n"});
 // The module reads through the same fs object: every read under the repository is seen here.
 const real=fs.realpathSync(r.root),original=fs.readFileSync;let onRead=()=>{};
 t.after(()=>{fs.readFileSync=original;});
 fs.readFileSync=function(file,...rest){const out=original.call(this,file,...rest);if(typeof file==='string'&&file.startsWith(real+path.sep))onRead(path.relative(real,file).split(path.sep).join('/'),out.length);return out;};
 const large=[];onRead=(rel,size)=>{if(size>4*REVIEW_CONTEXT_LIMITS.file)large.push(rel);};
 const {record}=build(r,c);
 assert.equal(record.attached,true,JSON.stringify(record));
 assert.deepEqual(large,[],`read past the bound: ${large.join(', ')}`);
 assert(!record.given.some(item=>['data/big.json','test/big.test.mjs','docs/big.md'].includes(item.path)),JSON.stringify(record.given));
 // The time passes when the first file of the rest is read: no further file of the rest is read after it.
 const restFiles=new Set(['src/other.mjs','src/long.mjs','data/big.json','docs/big.md']);
 let late=false;const after=[];
 onRead=rel=>{if(!restFiles.has(rel))return;if(late)after.push(rel);else late=true;};
 const timed=reviewContextSection({targetDirectory:r.root,targetHead:c.head,diff:c.diff,rulePaths:['AGENTS.md'],limits:{timeMs:1000,file:1e6,rest:1e6,restLeft:100,related:0},now:()=>late?1e9:0});
 fs.readFileSync=original;
 assert.deepEqual(after,[],`read after the time bound: ${after.join(', ')}`);
 assert.equal(timed.record.attached,true,JSON.stringify(timed.record));assert.equal(timed.record.extras,'time limit');
});

// CodeRabbit (PR #2313): past limits.list tracked files with only short changed names, nothing was searched, and the
// names were not said to be unsearched (no text, no record).
test('past limits.list tracked files with only short changed names, the names are said to be not searched and recorded',t=>{
 const r=repo(t);
 const c=r.change({'src/other.mjs':'export const sum=2;\n'});
 const {text,record}=build(r,c,{limits:{list:1}});
 assert.equal(record.attached,true,JSON.stringify(record));
 // `sum` (added) and `unrelated` (removed) are short words, not searched in a large repository.
 assert.match(text,/\nNot searched \(2 names\): unrelated, sum\n/);
 assert(!text.includes('ASC searched the tracked'),text);
 assert.deepEqual(record.search,{names:0,kinds:['mjs'],hits:0,notSearched:2});
});

// CodeRabbit (PR #2313): a test that imports a changed file without its extension, or a changed index file by its
// directory, was not found as its test.
test('a test that imports a changed file without its extension, or an index file by its directory, is given as its test',t=>{
 const r=repo(t,{files:{'src/util/index.mjs':'export const helperValue=1;\n','test/small.test.mjs':"import * as s from '../src/small';\n",'test/util.test.mjs':"import * as u from '../src/util';\n",'src/long2.mjs':lines(800,'// filler'),'src/long3.mjs':lines(800,'// filler'),'src/long4.mjs':lines(800,'// filler')}});
 const c=r.change({'src/small.mjs':'export function computeTotal(list){\n return list.length+2;\n}\n','src/util/index.mjs':'export const helperValue=2;\n'});
 const {record}=build(r,c);
 const kinds=Object.fromEntries(record.given.map(item=>[item.path,item.kind]));
 assert.equal(kinds['test/small.test.mjs'],'test',JSON.stringify(record.given));
 assert.equal(kinds['test/util.test.mjs'],'test',JSON.stringify(record.given));
});

// A-M5: the bound is on the final section, headings, fences, separators and the list of what is left out included.
test('the section never passes its bound: many short lines, and a bound one below, at and above the section length',t=>{
 const r=repo(t);
 const c=r.change({'src/small.mjs':lines(1740,'x').replace(/x \d+/g,'x')});
 const many=build(r,c);
 assert(many.text.length<=REVIEW_CONTEXT_LIMITS.max,`${many.text.length}`);
 const d=r.change({'src/small.mjs':'export function computeTotal(list){\n return list.length+9;\n}\n'});
 const free=build(r,d,{limits:{max:1e6}}),L=free.text.length;
 for(const max of [L-1,L,L+1]){
  const s=build(r,d,{limits:{max}});
  assert(s.text.length<=max,`${max}: ${s.text.length}`);assert.equal(s.record.chars,s.text.length);
  if(max>=L)assert.equal(s.text,free.text,`${max}`);
 }
 for(let max=200;max<=L;max+=37){const s=build(r,d,{limits:{max}});assert(s.text.length<=max,`${max}: ${s.text.length}`);}
});

// (CodeRabbit on 3fc827db8) The files a changed file names are found without keeping its text: a changed file past 4 times
// limits.file in bytes is not read for them (given only by its changed lines), one within it still names its imports.
test('a changed file past 4 times limits.file is not read again for the files it names; one within it is',t=>{
 const root=tempDir('asc-review-context-bigchanged-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const write=(rel,text)=>{fs.mkdirSync(path.dirname(path.join(root,rel)),{recursive:true});fs.writeFileSync(path.join(root,rel),text);};
 git(root,'init','-q');
 const pad=n=>Array.from({length:n},(_,i)=>`// filler line ${i}`).join('\n')+'\n';
 write('src/cart.mjs','export const subtotal=items=>items.length;\n');
 write('src/big.mjs',"import {subtotal} from './cart.mjs';\nexport const a=1;\n"+pad(80));
 git(root,'add','-A');git(root,'commit','-q','-m','base');const base=git(root,'rev-parse','HEAD');
 write('src/big.mjs',"import {subtotal} from './cart.mjs';\nexport const a=2;\n"+pad(80));
 git(root,'add','-A');git(root,'commit','-q','-m','change');const head=git(root,'rev-parse','HEAD');
 const diff=reviewDiff({targetDirectory:root,targetHead:head,base});
 const size=fs.statSync(path.join(root,'src/big.mjs')).size;
 const kindOf=limits=>Object.fromEntries(reviewContextSection({targetDirectory:root,targetHead:head,diff,limits:{timeMs:120000,...limits}}).record.given.map(item=>[item.path,item.kind]));
 const past=kindOf({file:Math.floor(size/4)-1});
 assert.equal(past['src/big.mjs'],'changed part',JSON.stringify(past));
 assert.notEqual(past['src/cart.mjs'],'imported',JSON.stringify(past));
 const within=kindOf({file:Math.ceil(size/4)+1});
 assert.equal(within['src/big.mjs'],'changed part',JSON.stringify(within));
 assert.equal(within['src/cart.mjs'],'imported',JSON.stringify(within));
});
