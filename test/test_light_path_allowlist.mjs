// #2179 (design C, replaces #2323): the light path takes a change only when it can be shown safe: plain documents, or
// code whose whole files (before and after, comments and strings included) and paths name no authorization, sign-in,
// amount of money or stored data. The counterexamples of #2323 go normal; T1 and T2 stay light. Through a real Git diff
// (localFiles, riskCheck); merge-check --light reads the same table in test_merge_check.
import {tempDir} from './helpers/temp-dir.mjs';
import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import {performance} from 'node:perf_hooks';
import {riskGate,riskCheck,localFiles,docsOnlyLight,lightTextReasons,localAuthorizationPaths} from '../src/risk-check.mjs';
import {CASES} from './helpers/light-cases.mjs';
const CFG={enabled:true,testCommand:['node','-e','0']};

function repo(base){
 const dir=tempDir('asc-allowlist-'),git=(...a)=>{const p=spawnSync('git',a,{cwd:dir,encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
 git('init','-q','-b','main');git('config','user.email','t@t');git('config','user.name','t');git('config','commit.gpgsign','false');
 const put=(p,t)=>{fs.mkdirSync(path.dirname(path.join(dir,p)),{recursive:true});fs.writeFileSync(path.join(dir,p),t);};
 for(const [p,t] of Object.entries(base))if(t!=='')put(p,t);
 put('.agent-skill-chain/light-path.json',JSON.stringify(CFG));
 const commit=m=>{git('add','-A');git('commit','-q','-m',m);};
 commit('base');git('checkout','-q','-b','feat');
 return {dir,git,put,commit,done:()=>fs.rmSync(dir,{recursive:true,force:true})};
}
const run=c=>{
 const r=repo(Object.fromEntries(Object.entries(c.files).map(([p,[was]])=>[p,was])));
 try{
  for(const [p,[,now]] of Object.entries(c.files))r.put(p,now);
  r.commit('change');
  return {gate:riskGate(localFiles(r.dir,'main'),CFG),check:riskCheck(r.dir,'main')};
 }finally{r.done();}
};

for(const c of CASES){
 test(`risk-check: ${c.name} is ${c.expect}`,()=>{
  const {gate,check}=run(c);
  assert.equal(gate.path,c.expect,gate.reasons.join('; '));
  assert.equal(check.path,c.expect,check.reasons.join('; '));
 });
}

test('the text of the whole file decides: a change far from the name is normal, a file that names nothing is light',()=>{
 const f=(p,was,now,o={})=>({path:p,status:was===''?'added':'modified',additions:1,deletions:was===''?0:1,binary:false,submodule:false,addedLines:[],removedLines:[],oldText:was,newText:now,...o});
 // The name sits in a comment, a string, an identifier or the path; any of them is enough.
 for(const [p,text] of [['src/a.mjs','// the owner of this cache\nexport const n = 1;\n'],['src/a.mjs',"export const msg = 'Your session expired';\n"],['src/a.mjs','export const isVisible = (d) => d.open;\n'],
  ['src/a.mjs','export const n = 1; // returns 403 for a guest\n'],['src/tax.mjs','export const n = 1;\n'],['src/a.mjs','db.run("ALTER TABLE t ADD COLUMN x");\n'],['src/a.mjs','await docRef.set({title});\n'],
  ['src/a.mjs','export const userIsAdmin = 1;\n'],['src/a.mjs','if (signedIn) go();\n'],['src/a.py','Post.objects.bulk_create(rows)\n'],['src/a.mjs','class D { toJSON() { return {}; } }\n'],['src/a.mjs','if (ability.can("read", d)) go();\n']])
  assert.equal(riskGate([f(p,text,text+'export const m = 2;\n')],CFG).path,'normal',`${p}: ${text}`);
 // Words inside a longer word, and common calls that save nothing by name, are not names.
 for(const text of ['export const canvas = 1;\ncancel(timer);\n','const s = new Set();\nconst m = new Map();\nm.get(1);\n','export function add(a, b) { return a + b; }\n','const scanner = items.length;\n'])
  assert.equal(riskGate([f('src/a.mjs',text,text+'export const m = 2;\n')],CFG).path,'light',text);
 // Without both texts (a file object from a diff alone) the change is not shown safe: normal.
 assert.match(riskGate([f('src/a.mjs','x','y',{oldText:undefined})],CFG).reasons.join(';'),/full text is not read/);
 assert.match(riskGate([f('src/a.mjs','x','y',{newText:null})],CFG).reasons.join(';'),/full text is not read/);
 // A long run of capitals is split in linear time (no backtracking): read in well under a second.
 const caps='// '+'A'.repeat(64000)+'\n',t0=performance.now();
 assert.equal(riskGate([f('src/a.mjs',caps+'export const n = 1;\n',caps+'export const n = 2;\n')],CFG).path,'light');
 assert.ok(performance.now()-t0<1000,`${performance.now()-t0} ms`);
 // Too large to read is normal.
 assert.match(lightTextReasons({path:'src/a.mjs',oldText:'',newText:'a'.repeat(1024*1024+1)}).join(';'),/over 1048576 bytes/);
 // A plain document is not read for names; an executed one is code.
 assert.equal(riskGate([f('docs/a.md','','admin token price')],{enabled:true}).path,'light');
 const mdx=riskGate([f('docs/a.mdx','','# A\n')],CFG);assert.equal(mdx.path,'light');assert.equal(mdx.stats.docsOnly,false);
 assert.match(riskGate([f('docs/a.mdx','','# A\n')],{enabled:true}).reasons.join(';'),/testCommand is not set/);
});

test('existing tests: appending a test and changing only imports stay eligible; a changed or removed line is normal',()=>{
 const t=(was,now)=>riskGate([{path:'test/a.test.mjs',status:'modified',additions:1,deletions:1,binary:false,submodule:false,addedLines:[],removedLines:[],oldText:was,newText:now,...lines(was,now)}],CFG);
 const lines=(was,now)=>{const a=was.split('\n'),b=now.split('\n');return {removedLines:a.filter(l=>!b.includes(l)),addedLines:b.filter(l=>!a.includes(l))};};
 const base="import test from 'node:test';import {f} from '../src/f.mjs';\ntest('f',()=>assert.equal(f(1),2));\n";
 assert.equal(t(base,base+"test('g',()=>assert.equal(f(2),3));\n").path,'light');
 assert.equal(t(base,base.replace('import {f}','import {f, g}')).path,'light');
 for(const now of [base.replace('f(1),2','f(1),3'),base.replace("test('f',()=>assert.equal(f(1),2));\n",'')])
  assert.match(t(base,now).reasons.join(';'),/changes an existing test/,now);
});

test('docsOnlyLight keeps the #2313 ref (a tree to test before the commit): a plain document only, read from that tree',()=>{
 const r=repo({'docs/a.md':'# A\n','docs/b.mdx':'# B\n','src/a.mjs':'export const a = 1;\n'});
 try{
  const tree=()=>r.git('write-tree');
  r.put('docs/a.md','# A\n\nmore\n');r.git('add','-A');
  assert.equal(docsOnlyLight(r.dir,'main',tree()),true,'a plain document');
  // The tree is read, not HEAD: the staged text is the one with the name.
  const fromTree=localFiles(r.dir,'main',tree()).find(f=>f.path==='docs/a.md');assert.equal(fromTree.newText,'# A\n\nmore\n');
  r.put('docs/b.mdx','# B\n\nexport const x = 1;\n');r.git('add','-A');
  assert.equal(docsOnlyLight(r.dir,'main',tree()),false,'an executed document is not a document');
  r.git('checkout','-q','--','.');r.git('reset','-q','--hard');
  r.put('src/a.mjs','export const a = 2;\n');r.git('add','-A');
  assert.equal(docsOnlyLight(r.dir,'main',tree()),false,'code');
 }finally{r.done();}
});

test('the Reviewer gets the authorization rules for a file whose text names it, by the same detection as risk-check',()=>{
 const r=repo({'src/documents.mjs':CASES[0].files['src/documents.mjs'][0],'src/title.mjs':'export function titleOf(doc) {\n  return doc.title;\n}\n'});
 try{
  r.put('src/title.mjs','export function titleOf(doc) {\n  return doc.title.trim();\n}\n');r.commit('plain');
  assert.deepEqual(localAuthorizationPaths(r.dir,'main'),[]);
  r.put('src/documents.mjs',CASES[0].files['src/documents.mjs'][1]);r.commit('open');
  const head=r.git('rev-parse','HEAD');
  assert.deepEqual(localAuthorizationPaths(r.dir,'main',undefined,head),['src/documents.mjs']);
  assert.deepEqual(localAuthorizationPaths(r.dir,'main',['src/title.mjs'],head),[],'a part of a split review reads its own paths');
  assert.deepEqual(riskCheck(r.dir,'main').authorization?.paths,['src/documents.mjs']);
 }finally{r.done();}
});
