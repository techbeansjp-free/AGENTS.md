// #2179 (design C, replaces #2323; re-check M3): the light path takes only plain documents outside the test area. Code of
// any kind is normal, whatever it names (any code file can be what a runner loads before the tests: jest.setup.js,
// karma's src/test.ts), and so is every change in the test area. The counterexamples of #2323 go normal. Through a real
// Git diff (localFiles, riskCheck); merge-check --light reads the same table in test_merge_check.
import {tempDir} from './helpers/temp-dir.mjs';
import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';
import {assertLinear} from './helpers/linear-time.mjs';
import {riskGate,riskCheck,localFiles,docsOnlyLight,localAuthorizationPaths,textFacts} from '../src/risk-check.mjs';
import {authorizationPaths} from '../src/authz-guidance.mjs';
import {CASES} from './helpers/light-cases.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();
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

test('the kind of file decides: code is normal whatever its text names, a plain document is light whatever it names',()=>{
 const f=(p,was,now,o={})=>({path:p,status:was===''?'added':'modified',additions:1,deletions:was===''?0:1,binary:false,submodule:false,addedLines:[],removedLines:[],oldText:was,newText:now,...o});
 const kind=/not a plain document \(code/;
 // Code that names nothing is normal by its kind, with or without a testCommand, and so is code that names a danger.
 for(const [p,text] of [['src/a.mjs','export function add(a, b) { return a + b; }\n'],['src/a.mjs','export const canvas = 1;\n'],['src/a.py','x = 1\n'],['src/a.go','package a\n'],
  ['src/tax.mjs','export const n = 1;\n'],['src/a.mjs','export const userIsAdmin = 1;\n'],['jest.setup.js',''],['setup-jest.ts',''],['src/test.ts',''],['karma.conf.js','']])
  for(const cfg of [CFG,{enabled:true},null]){
   const g=riskGate([f(p,text,text+'export const m = 2;\n')],cfg);
   assert.equal(g.path,'normal',`${p}: ${text}`);assert.match(g.reasons.join(';'),kind,p);
  }
 // A runner's configuration, data and a dotfile are not documents either; an executed document (.mdx) is code.
 for(const p of ['pytest.ini','src/expected.json','.mocharc.yml','docs/.notes.md','docs/a.mdx'])assert.match(riskGate([f(p,'','a\n')],CFG).reasons.join(';'),/not a plain document/,p);
 // A plain document is light, also without a testCommand or a config, and its words are not read.
 for(const p of ['docs/a.md','README.txt','docs/a.rst','docs/a.adoc'])for(const cfg of [CFG,{enabled:true},null]){
  const g=riskGate([f(p,'','admin token price session save\n')],cfg);
  assert.equal(g.path,'light',`${p}: ${g.reasons.join('; ')}`);assert.equal(g.stats.docsOnly,true);
 }
 // A document beside code is normal: the code decides.
 assert.equal(riskGate([f('docs/a.md','','# A\n'),f('src/a.mjs','x\n','y\n')],CFG).path,'normal');
});

test('a long run of capitals in a changed line is split in linear time for the authorization words (no backtracking)',()=>{
 const gate=n=>{const caps='// '+'A'.repeat(n),line='export const '+'A'.repeat(n)+'x = 1;';
  return riskGate([{path:'src/a.mjs',status:'modified',additions:2,deletions:0,binary:false,submodule:false,addedLines:[caps,line],removedLines:[],oldText:'',newText:`${caps}\n${line}\n`}],CFG);};
 const g=gate(64000);
 assert(!/naming authorization/.test(g.reasons.join(';')),g.reasons.join(';'));
 // #2427: told by the ratio of the CPU times of 16,000 and 64,000 capitals (assertLinear), not by a bound in milliseconds
 assertLinear(n=>assert(!/naming authorization/.test(gate(n).reasons.join(';'))),n=>n,'a run of capitals');
});

test('the test area: every change to a test file is normal, whatever its shape or status, a new test file included',()=>{
 const t=(was,now,o={})=>riskGate([{path:'test/a.test.mjs',status:was===''?'added':'modified',additions:1,deletions:0,binary:false,submodule:false,addedLines:[],removedLines:[],oldText:was,newText:now,...o}],CFG);
 const base="import test from 'node:test';import {f} from '../src/f.mjs';\ntest('f',()=>assert.equal(f(1),2));\n";
 // Appending a test, extending an import, a changed expectation, a removed test: all normal by the same reason.
 for(const now of [base+"test('g',()=>assert.equal(f(2),3));\n",base.replace('import {f}','import {f, g}'),base.replace('f(1),2','f(1),3'),base.replace("test('f',()=>assert.equal(f(1),2));\n",'')])
  assert.match(t(base,now).reasons.join(';'),/changes the test area/,now);
 // A test helper (TEST_INFRA, wider than TEST_FILE) is an existing test too.
 assert.match(riskGate([{path:'tests/conftest.py',status:'modified',additions:1,deletions:0,binary:false,submodule:false,addedLines:[],removedLines:[],oldText:'x = 1\n',newText:'x = 1\ny = 2\n'}],CFG).reasons.join(';'),/changes the test area/);
 // A removed or renamed test file is normal by its status.
 for(const status of ['removed','renamed'])assert.match(t(base,'',{status}).reasons.join(';'),new RegExp(`status ${status}`));
 // A new test file is normal too (review M1 of the new first review: a new file can change what existing tests check).
 assert.match(t('',base).reasons.join(';'),/changes the test area/);
});

test('a large text is still read for the authorization rules (the gate is normal by its kind; CodeRabbit)',()=>{
 const big='// '+'x'.repeat(1024*1024)+'\n',was=`${big}export const role = 'a';\nexport const n = 1;\n`,now=was.replace('n = 1','n = 2');
 const f={path:'src/a.mjs',status:'modified',additions:1,deletions:1,binary:false,submodule:false,addedLines:['export const n = 2;'],removedLines:['export const n = 1;'],...textFacts(was,now)};
 assert.match(riskGate([f],CFG).reasons.join(';'),/not a plain document/);
 assert.deepEqual(authorizationPaths([f]),['src/a.mjs']);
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
