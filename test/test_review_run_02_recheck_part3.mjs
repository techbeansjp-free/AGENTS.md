// #2179: review-run tests, independently scheduled by the existing Node test runner.
import {tempDir} from './helpers/temp-dir.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {runHostSession} from '../src/host-session.mjs';
import {sha256} from '../src/review-evidence.mjs';
import {openChain,runReviewRun,reviewRuns,recordOrigin,testEvidence,maskedFailure,chainStatusFiles,LIGHT_FILE} from '../src/review-run.mjs';
import {git,setup,INITIAL,CLEAN,RESOLVED_ALL,stateOf,statusFile} from './helpers/review-run-fixtures.mjs';
// Split review part-03 M1: --restart stops on a record that cannot be trusted, as openChain does, whatever way it broke;
// the mark of a --restart that did not complete clears nothing; with no broken record and nothing open it restarts.
test('split review part-03 M1: --restart refuses a chain with a broken record (not JSON, hash, EACCES) and after a failed --restart; a clean chain restarts',async t=>{
 const unreadable=process.platform!=='win32'&&process.getuid?.()!==0;
 const breaks={missing:f=>fs.unlinkSync(statusFile(f)),json:f=>fs.writeFileSync(statusFile(f),'{broken'),hash:f=>fs.appendFileSync(path.join(stateOf(f),'001','review','result.txt'),'\nedited after the fact\n'),...(unreadable?{eacces:f=>fs.chmodSync(path.join(stateOf(f),'001','review'),0o000)}:{})};
 for(const [kind,breakIt] of Object.entries(breaks)){
  // The first review left a Medium; its record breaks; nothing older is usable.
  const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
  assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
  breakIt(f);
  try{
   assert.equal(reviewRuns(stateOf(f))[0].state,'broken',kind);
   assert.throws(()=>openChain(f.repo),e=>e.code==='ASC_CHAIN_BROKEN',kind);
   f.review(CLEAN);
   const restart=await f.run(['--request-file',f.requestFile,'--restart']);
   assert.equal(restart.exitCode,2,`${kind}: ${restart.stdout}`);assert.equal(f.launches().length,1,`${kind}: not launched`);
   assert.equal(reviewRuns(stateOf(f)).length,1,`${kind}: no run directory, no --restart mark`);
   assert.match(restart.stdout,/そのままでは新しい初回からのやり直し（--restart）も受け付けない/,kind);
   assert.throws(()=>openChain(f.repo),e=>e.code==='ASC_CHAIN_BROKEN',`${kind}: still stops merge-check`);
  }finally{if(kind==='eacces')fs.chmodSync(path.join(stateOf(f),'001','review'),0o700);}
 }
 // A --restart whose launch failed left its run directory and mark (002); the record before it breaks afterwards (it may
 // be the one that left a Medium open): the mark clears nothing, so openChain, the plain call and --restart all stop.
 const g=setup(t);fs.writeFileSync(g.requestFile,'原文');g.review(CLEAN);
 assert.equal((await g.run(['--request-file',g.requestFile])).exitCode,0);
 g.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 const failed=await g.run(['--restart','--request-file',g.requestFile],{runHostSession:options=>runHostSession({...options,executable:path.join(g.root,'no-such-claude')})});
 assert.equal(failed.exitCode,2,failed.stdout);
 assert(fs.existsSync(path.join(stateOf(g),'002','restart')),'the failed --restart left its mark');assert.equal(openChain(g.repo),null,'nothing broken yet');
 fs.writeFileSync(statusFile(g),'{broken');
 assert.throws(()=>openChain(g.repo),e=>e.code==='ASC_CHAIN_BROKEN'&&e.message.includes(path.join(stateOf(g),'001')));
 const plain=await g.run(['--request-file',g.requestFile]);assert.equal(plain.exitCode,2,plain.stdout);assert.match(plain.stdout,/001.*を使えない/);
 const again=await g.run(['--restart','--request-file',g.requestFile]);assert.equal(again.exitCode,2,again.stdout);
 assert.match(again.stdout,/そのままでは新しい初回からのやり直し（--restart）も受け付けない/);assert.equal(g.launches().length,1);
 // allow: no broken record and nothing open: --restart launches a new first review.
 const h=setup(t);fs.writeFileSync(h.requestFile,'原文');h.review(CLEAN);
 assert.equal((await h.run(['--request-file',h.requestFile])).exitCode,0);
 const ok=await h.run(['--request-file',h.requestFile,'--restart']);
 assert.equal(ok.exitCode,0,ok.stdout);assert.equal(h.launches().length,2);assert.match(ok.stdout,/（初回）$/m);
});

test('A-M3: the chain for merge-check holds every valid generation past the re-check limit and rejects a cycle',t=>{
 const root=tempDir('asc-review-chain-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const dir=n=>path.join(root,String(n)),head=n=>String(n).repeat(40),files=[];
 for(let n=1;n<=5;n++){
  fs.mkdirSync(dir(n));const medium=n<3?1:0,result=`ASC-REVIEW high=0 medium=${medium} low=0\n`,file=path.join(dir(n),'status.json');
  const previous=n>1?[{outputDir:dir(n-1),statusSha256:sha256(fs.readFileSync(files.at(-1),'utf8')),targetHead:head(n-1)}]:[];
  const status={schema:'asc-host-session/v1',status:'completed',targetDirectory:root,targetHead:head(n),branch:'feature',outputDir:dir(n),diff:{mergeBase:head(n-1)},review:{schema:'asc-review-evidence/v1',kind:n===1?'initial':n<=3?'remediation':'merge-resolution',round:n<=3?n-1:0,previous,worktree:{tracked:0,untracked:0},verdict:{high:0,medium,low:0},resultSha256:sha256(result)}};
  fs.writeFileSync(file,JSON.stringify(status));fs.writeFileSync(path.join(dir(n),'result.txt'),result);files.push(file);
 }
 assert.deepEqual(chainStatusFiles({outputDir:dir(5)}),files.map(file=>fs.realpathSync(file)),'first review, two re-checks, two checks of base merges');
 const first=JSON.parse(fs.readFileSync(files[0],'utf8'));first.review.previous=[{outputDir:dir(5),statusSha256:sha256(fs.readFileSync(files[4],'utf8')),targetHead:head(5)}];fs.writeFileSync(files[0],JSON.stringify(first));
 assert.throws(()=>chainStatusFiles({outputDir:dir(5)}),/first review must not name previous reviews|does not name .*as it is now/);
});

test('A-H3: the base is the one worktree-create recorded; a --base that starts later is refused, the same start in other words passes',async t=>{
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n'});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 recordOrigin(f.repo,{base:'main',issue:1,sessionId:'0123abcd-session',now:1});
 f.commit('docs/note.md','# note\n','docs only');
 const narrow=await runReviewRun([f.repo,'--base','HEAD~1','--request-file',f.requestFile,'--test-command',f.given],f.deps);
 assert.equal(narrow.exitCode,2,narrow.stdout);assert.equal(f.launches().length,0);
 assert.match(narrow.stdout,/--base HEAD~1 は、この作業場所を作った時のbase（main）より後から始まる範囲で、作業の一部しか判定しない/);
 assert(!fs.existsSync(path.join(stateOf(f),LIGHT_FILE)),'no light record for the part');
 const printed=/: node \S+ review-run (.*)$/m.exec(narrow.stdout)[1];assert(!printed.includes('--base'),printed);
 // Without --base the recorded base is used (not origin/main, which this repository does not have).
 const whole=await runReviewRun([f.repo,'--request-file',f.requestFile,'--test-command',f.given],f.deps);
 assert.equal(whole.exitCode,0,whole.stdout);assert.equal(JSON.parse(fs.readFileSync(statusFile(f),'utf8')).diff.base,'main');
 // The commit main points at, named by its hash: the same start.
 const g=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n'});fs.writeFileSync(g.requestFile,'原文');g.review(CLEAN);
 recordOrigin(g.repo,{base:'main',issue:1,sessionId:'0123abcd-session',now:1});
 const byHash=await runReviewRun([g.repo,'--base',git(g.repo,'rev-parse','main'),'--request-file',g.requestFile,'--test-command',g.given],g.deps);
 assert.equal(byHash.exitCode,0,byHash.stdout);
});

test('A-H4, B-M2: a --test-command whose failure cannot reach its exit status is not run; one that shows no test is not a pass; tracked tests refuse --no-test',async t=>{
 for(const [command,op] of [['npm test || true','||'],['npm test; true',';'],['npm test | tee log','|'],['npm test &','&'],['! npm test','!'],['echo $(npm test)','$('],['npm test\ntrue','改行'],['echo `npm test`','`']])assert.equal(maskedFailure(command),op,command);
 for(const command of ['npm test','cd app && npm test','npm test 2>&1','node --test "a;b|c" \'x||y\'','npm test > log 2>&1','FORCE_COLOR=0 npm test'])assert.equal(maskedFailure(command),null,command);
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);f.failTests(true);
 const masked=await f.run(['--request-file',f.requestFile,'--test-command',`${f.given} || true`]);
 assert.equal(masked.exitCode,2,masked.stdout);assert.equal(f.launches().length,0);assert.equal(f.testRuns(),0,'not run');
 assert.match(masked.stdout,/は「\|\|」を含み、testの失敗が命令の終了値に出ない形になり得るので、検証として実行しない/);
 f.failTests(false);
 // `node -v` exits 0 and tests nothing: the Reviewer is told the verification is unconfirmed, and the output says so to the end.
 const version=await f.run(['--request-file',f.requestFile,'--test-command','node -v']);
 assert.equal(version.exitCode,0,version.stdout);
 assert.match(f.launches()[0].input,/`node -v`（親が--test-commandで指定）をASCがHEAD [0-9a-f]{40}で実行：exit 0だが、出力にtestの件数の行が無く、testが走った証拠が無い。検証の結果は未確認として扱う/);
 assert(!/test 成功/.test(version.stdout));assert.match(version.stdout,/^ASC review-run: 検証の命令はexit 0だが、testが走った証拠（件数の行）が出力に無い。.*検証済み・合格と書かない。$/m);
 assert.match((await f.run([])).stdout,/testが走った証拠（件数の行）が出力に無い/,'the same HEAD again keeps the note');
 // A tracked test file without any manifest is a test to run.
 const g=setup(t,{file:'test/calc.test.mjs',text:'// a test\n'});fs.writeFileSync(g.requestFile,'原文');
 assert.match(testEvidence(g.repo),/追跡されたtestのfile test\/calc\.test\.mjs/);
 const refused=await g.run(['--request-file',g.requestFile,'--no-test','急ぐ']);assert.equal(refused.exitCode,2);assert.match(refused.stdout,/--no-testを受け付けない/);
 assert.match(testEvidence(g.repo,'no-such-ref'),/一覧を読めない/,'an unreadable list is not "no tests"');
 // A-M2: a chain that began with --no-test, and a fix that brought a test: the re-check asks for the verification.
 const h=setup(t);fs.writeFileSync(h.requestFile,'原文');h.review(INITIAL);
 assert.equal((await h.run(['--request-file',h.requestFile,'--no-test','testの無いproject'])).exitCode,0);
 h.commit('test/calc.test.mjs','// a test\n','fix with a test');
 const owed=await runReviewRun([h.repo],h.deps);
 assert.equal(owed.exitCode,2,owed.stdout);assert.equal(h.launches().length,1);assert.match(owed.stdout,/この鎖は検証なしで始まったが、今のHEADにはtestがある/);
 h.review(RESOLVED_ALL);
 const verified=await runReviewRun([h.repo,'--test-command',h.given],h.deps);
 assert.equal(verified.exitCode,0,verified.stdout);assert.equal(h.testRuns(),1);assert.match(h.launches()[1].input,/### 是正の後の検証/);
});
