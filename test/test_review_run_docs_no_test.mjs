// A refused --no-test for a docs-only change that risk-check does not take light names the reasons risk-check gives, and
// risk-check itself, before the project's test; a docs-only change risk-check takes light needs no test at all (the
// workflows at the base are read by their `on:`); the refusal for a change with code stays as it was.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {testPlan,worktreeTree,runVerification} from '../src/review-run.mjs';
import {IDLE_FORMS} from './helpers/workflow-forms.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

function repo(workflows){
 const dir=tempDir('asc-docs-no-test-'),git=(...a)=>{const p=spawnSync('git',a,{cwd:dir,encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout;};
 const put=(p,t)=>{fs.mkdirSync(path.dirname(path.join(dir,p)),{recursive:true});fs.writeFileSync(path.join(dir,p),t);};
 git('init','-q','-b','main');git('config','user.email','t@t');git('config','user.name','t');git('config','commit.gpgsign','false');
 put('Makefile','test:\n\tnode --test\n');put('docs/README.md','a\n');put('src/a.mjs','export const a=1;\n');
 for(const [n,t] of Object.entries(workflows))put(`.github/workflows/${n}`,t);
 git('add','-A');git('commit','-q','-m','base');git('checkout','-q','-b','feat');
 return {dir,git,put,done:()=>fs.rmSync(dir,{recursive:true,force:true})};
}
const plan=(r,base='main',o={noTest:'文書だけ'})=>testPlan({worktree:r.dir,base,o,recheck:false,bound:null,tree:worktreeTree(r.dir)});
const deployOnMain='on:\n  push:\n    branches: [main]\njobs:\n  d:\n    steps:\n      - run: ./deploy.sh\n';

test('a docs-only line under the reported workflows needs no test before the commit into develop (it is light)',()=>{
 const r=repo(IDLE_FORMS);
 try{
  r.git('branch','develop','main');r.put('docs/README.md','a\nb\n');
  assert.deepEqual(plan(r,'develop'),{plan:null});
  // Into main the release draft runs: the refusal names it first.
  assert.match(plan(r).stop,/light pathにならない（理由: \.github\/workflows\/release-drafter\.yml: can run on a merge into main/);
 }finally{r.done();}
});

test('a refused --no-test for a docs-only change that a deploy keeps normal names the reasons and risk-check before the test',()=>{
 const r=repo({'deploy.yml':deployOnMain});
 try{
  r.put('docs/README.md','a\nb\n');
  const before=plan(r).stop;
  assert.match(before,/--no-testを受け付けない/);
  assert.match(before,/文書だけの変更だが、risk-checkの判定でlight pathにならない（理由: \.github\/workflows\/deploy\.yml: can run on a merge into main/);
  assert.match(before,/risk-check '?[^ ]+'? --base '?main'?/);
  assert(before.indexOf('risk-check')<before.indexOf("--test-command '<testの命令>'"),'risk-check comes before the test');
  // After the commit (the review's own verification), risk-check gives every reason and the JSON.
  r.git('add','-A');r.git('commit','-q','-m','docs');
  const after=runVerification({worktree:r.dir,base:'main',head:'HEAD',o:{noTest:'文書だけ'}});
  assert.equal(after.ok,false);
  assert.match(after.message,/light pathにならない（理由: \.github\/workflows\/deploy\.yml: can run on a merge into main.*全部の理由とJSONは node .*risk-check .*--base '?main'? で確かめる。理由を取り除けない場合に限り、--no-testを外し/);
 }finally{r.done();}
});

test('a refused --no-test for a change with code stays as it was (no risk-check step)',()=>{
 const r=repo({'deploy.yml':deployOnMain});
 try{
  r.put('src/a.mjs','export const a=2;\n');
  assert.equal(plan(r).stop,'ASC review-run: --no-testを受け付けない。このprojectにはtestがある（Makefileのtestのtarget）ので、検証を省いたレビューは作らない。commitしていない。Reviewerを起動していない。--no-testを外し、--test-command \'<testの命令>\'を付ける（.agent-skill-chain/light-path.jsonにtestCommandを宣言すれば以後は要らない）。');
 }finally{r.done();}
});

test('a re-check refused --no-test names the reasons but does not offer the light path (a re-check is never light)',()=>{
 const r=repo({'deploy.yml':deployOnMain});
 try{
  r.put('docs/README.md','a\nb\n');
  const stop=testPlan({worktree:r.dir,base:'main',o:{noTest:'文書だけ'},recheck:true,bound:null,tree:worktreeTree(r.dir)}).stop;
  assert.match(stop,/検証を省いた再確認は作らない。commitしていない。Reviewerを起動していない。文書だけの変更で、risk-checkの判定はlight pathにならない（理由: \.github\/workflows\/deploy\.yml: can run on a merge into main.*）。再確認はlight pathでも検証が要るので、--no-testを外し/);
  assert.doesNotMatch(stop,/testも独立レビューも要らない/);
 }finally{r.done();}
});

test('a full first review (--restart) refused --no-test does not offer the light path either',()=>{
 const r=repo({'deploy.yml':deployOnMain});
 try{
  r.put('docs/README.md','a\nb\n');
  const stop=testPlan({worktree:r.dir,base:'main',o:{noTest:'文書だけ'},recheck:false,bound:null,tree:worktreeTree(r.dir),forced:true}).stop;
  assert.match(stop,/文書だけの変更で、risk-checkの判定はlight pathにならない（理由: .*）。完全な初回レビュー（--restart等）はlight pathでも検証が要るので、--no-testを外し/);
  assert.doesNotMatch(stop,/testも独立レビューも要らない/);
  r.git('add','-A');r.git('commit','-q','-m','docs');
  for(const [noLight,word] of [['forced','完全な初回レビュー'],['recheck','再確認']]){
   const after=runVerification({worktree:r.dir,base:'main',head:'HEAD',o:{noTest:'文書だけ'},noLight});
   assert.match(after.message,new RegExp(`${word}.*はlight pathでも検証が要るので、--no-testを外し`));assert.doesNotMatch(after.message,/testも独立レビューも要らない/);
  }
 }finally{r.done();}
});
