// Moved 1:1 from test/test_review_run_03_chain_precommit.mjs by scripts/bdd-codemod.mjs; the feature is test/features/e2e/test_review_run_03_chain_precommit.feature.
const __origUrl=new URL('../../test_review_run_03_chain_precommit.mjs',import.meta.url).href;
// #2179: review-run tests, independently scheduled by the existing Node test runner.
// #2429: one of the parts of the former test_review_run_03_chain.mjs, cut so that each file finishes within 5 minutes.
import {publishFile,waitSource} from '../../helpers/peer-file.mjs';
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {setTimeout} from 'node:timers';
import {shellArg} from '../../../src/guidance-section.mjs';
import {fileURLToPath} from 'node:url';
import {sha256} from '../../../src/review-evidence.mjs';
import * as reviewRunModule from '../../../src/review-run.mjs';
import {openChain,runReviewRun,reviewRunArgs,reviewStateDir,reviewRuns,runVerification} from '../../../src/review-run.mjs';
import {nextCommand} from '../../../src/worktree-execution.mjs';
import {CLI,git,setup,INITIAL,CLEAN,splitChain,MESSAGE_PLACEHOLDER,runChain,commandWords,stateOf,chainFor,unreadableSkip} from '../../helpers/review-run-fixtures.mjs';

// CodeRabbit 4th on 4098d42f9 (review-evidence:122): the earlier results go in whole, or the launch stops.
Then(...nodeTest('CodeRabbit 4th (review-evidence:122): a long earlier result is carried whole (the Medium past 20000 characters too); over the bound the launch stops before any Reviewer',undefined,async t=>{
 const {carriedSection,CARRIED_MAX}=await import('../../../src/review-evidence.mjs');
 const long=`${'x'.repeat(25000)}\n- M2 the finding past the old cut\nASC-REVIEW high=0 medium=1 low=0`;
 const text=carriedSection({dir:'/r/001/review',high:0,medium:1,results:[long]});
 assert.match(text,/M2 the finding past the old cut/);assert.doesNotMatch(text,/cut at/);
 assert.throws(()=>carriedSection({dir:'/r/001/review',high:0,medium:1,results:['y'.repeat(CARRIED_MAX+1)]}),/over the 262144 a request carries whole[\s\S]*No Reviewer was launched/);
 // A result holding a fence of five backticks stays one block (the fence is longer than any run in it).
 assert.match(carriedSection({dir:'/d',high:1,medium:0,results:['a\n`````\nb']}),/``````text\na\n`````\nb\n``````/);
 const {sessionOptions}=await import('../../../src/host-session.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL.replace('Checked the calculation path.','z'.repeat(CARRIED_MAX)));await f.run(['--request-file',f.requestFile]);
 const launched=f.launches().length;f.review(CLEAN);
 await assert.rejects(f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name','repo 新しい初回','--prompt-file',f.requestFile,'--diff-base','main','--output-dir',path.join(f.root,'fresh')])),/No Reviewer was launched/);
 assert.equal(f.launches().length,launched);assert.equal(fs.existsSync(path.join(f.root,'fresh')),false,'no output left');
},{mayskip:false}));

Then(...nodeTest('CodeRabbit 3rd (review-run:1005): a file made after the test, before the launch, stops it',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);const late=path.join(f.repo,'late.txt');
 const r=await f.run(['--request-file',f.requestFile],{runVerification:args=>{const v=runVerification(args);fs.writeFileSync(late,'x');return v;}});
 assert.equal(r.exitCode,2,r.stdout);assert.equal(f.launches().length,0);assert.match(r.stdout,/起動の直前までにworktreeに未commitの変更か未追跡のfileができた/);
},{mayskip:false}));

// #2179 (x2179h, x2179i): after an edit the parent ends its Bash call with one chain: review-run --pre-commit (the test on
// the working tree), the Host's own `git -C <wt> add -A && git -C <wt> commit -F <file>` (#2326: from any shell directory),
// then review-run. The commit is never this CLI's: a commit inside it passed neither the Host's permission rules nor its
// PreToolUse hooks (#2326 M1: nor the start directory's settings or the default ask).
// (CodeRabbit 5th on cddaf73c3) The paths quoted as the product quotes them (TMPDIR=/tmp/asc space).
const W="(?:'(?:[^']|'\\\\'')*'|\\S+)";
Then(...nodeTest('x2179i, #2326: the commit is not this CLI\'s: --commit and --commit-message-file are refused, --pre-commit commits nothing from any shell directory, and every printed commit is the Host\'s `git -C <wt>` with no `cd`',undefined,async t=>{
 assert.throws(()=>reviewRunArgs(['/w','--commit','fix']),/review-run has no --commit: the commit is the Host's own `git -C <worktree> commit`/);
 // #2326 (M1): no form of review-run commits; the commit in the Host's Bash is judged by the Host itself.
 assert.throws(()=>reviewRunArgs(['/w','--commit-message-file','/m']),/Invalid review-run option "--commit-message-file"/);
 assert.equal(reviewRunArgs(['/w','--pre-commit']).preCommit,true);assert.throws(()=>reviewRunArgs(['/w','--pre-commit','--pre-commit']),/duplicate/);
 const f=setup(t,{testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const head=git(f.repo,'rev-parse','HEAD');fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a+0;\n');
 // #2326: the shell's directory does not matter (a subagent's shell is back in its start directory, here another checkout).
 for(const cwd of [f.repo,f.root]){
  const pre=await runReviewRun([f.repo,'--base','main','--pre-commit'],{...f.deps,cwd});
  assert.equal(pre.exitCode,0,pre.stdout);assert.equal(git(f.repo,'rev-parse','HEAD'),head,'no commit');assert.equal(git(f.repo,'diff','--cached','--name-only'),'','nothing staged');assert.match(git(f.repo,'status','--porcelain'),/lib\/calc\.mjs/);
  assert.match(pre.stdout,/^ASC review-run: commitの前のtest 成功（.*）。続くgit commitの後のreview-runは、HEADがこの内容ならtestを繰り返さない。$/m);assert.equal(f.launches().length,0);
  assert.doesNotMatch(pre.stdout,/このshellの場所/);
 }
 // Every printed command that commits: the chain, its add and commit the Host's own `git -C <wt>` (no `cd`, no bare
 // `git add`/`git commit` that would act on the shell's checkout), the message from a file outside the worktree.
 const g=setup(t);fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);fs.writeFileSync(path.join(g.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a+0;\n');
 const first=await g.run(['--request-file',g.requestFile]);
 assert.equal(first.exitCode,2,'uncommitted');const printed=[lineWith2(first.stdout,/uncommitted changes/)];
 git(g.repo,'checkout','--','lib/calc.mjs');const reviewed=await g.run(['--request-file',g.requestFile]);assert.equal(reviewed.exitCode,0,reviewed.stdout);
 printed.push(reviewed.stdout.split('\n').at(-1),lineWith2(reviewed.stdout,/成立しない/),nextCommand(g.repo,'main',{packageRoot:'/pkg',captured:true}),nextCommand(g.repo,'main',{packageRoot:'/pkg',captured:true,claude:false}));
 for(const [i,line] of printed.entries()){
  const other=i===printed.length-1,parts=splitChain(line.slice(other?line.lastIndexOf(': cd ')+2:line.search(/(?<=: )node /)));
  if(other){assert.equal(parts[0],`cd ${shellArg(g.repo)}`,line);continue;}
  assert(parts.every(p=>!p.startsWith('cd ')),line);
  assert.deepEqual(parts.filter(p=>p.startsWith('git')),[`git -C ${shellArg(g.repo)} add -A`,`git -C ${shellArg(g.repo)} commit -F '${MESSAGE_PLACEHOLDER}'`],line);
  assert(!line.includes('--commit'),line);
 }
},{mayskip:false}));
const lineWith2=(out,re)=>{const l=out.split('\n').filter(x=>re.test(x)).at(-1);assert(l,`${re} in\n${out}`);return l;};

Then(...nodeTest('--pre-commit chain: the test runs once before the Host\'s commit, the commit holds the tested tree, then the review launches',undefined,async t=>{
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const before=git(f.repo,'rev-parse','HEAD');
 fs.writeFileSync(path.join(f.repo,'src/api/route.mjs'),'export const route=2;\n');fs.writeFileSync(path.join(f.repo,'src/api/new.mjs'),'export const n=1;\n');
 const result=await runChain(chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)}`}),f.deps,{msg:'fix: route 2'});
 assert.equal(result.exitCode,0,result.stdout);
 assert.equal(git(f.repo,'rev-parse','HEAD~1'),before,'one commit on top of the old HEAD');
 assert.equal(git(f.repo,'log','-1','--format=%s'),'fix: route 2');
 assert.equal(git(f.repo,'status','--porcelain'),'','the worktree\'s changes, the untracked file too, are committed');
 assert.equal(f.testRuns(),1,'the declared test ran once (before the commit), not again for HEAD');
 const [launch]=f.launches();assert.equal(f.launches().length,1);
 assert.match(launch.input,/commitの前に作業treeで実行（commitしたHEAD [0-9a-f]{40}と同じ内容）：成功/,'the request says where the test ran');
 assert(!result.stdout.split('\n').some(l=>l.startsWith('ASC review-run: test 成功')),'the test line is not printed twice');
 // A commit that is not the tested tree (a file added after the test): the review runs the test at HEAD again.
 const g=setup(t,{testCommand:true});fs.writeFileSync(g.requestFile,'原文');g.review(CLEAN);
 fs.writeFileSync(path.join(g.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a;\n');
 assert.equal((await runReviewRun([g.repo,'--base','main','--pre-commit'],{...g.deps,cwd:g.repo})).exitCode,0);
 fs.writeFileSync(path.join(g.repo,'lib/more.mjs'),'export const more=1;\n');git(g.repo,'add','-A');git(g.repo,'commit','-qm','more than tested');
 const other=await runReviewRun([g.repo,'--base','main','--request-file',g.requestFile],g.deps);
 assert.equal(other.exitCode,0,other.stdout);assert.equal(g.testRuns(),2,'the untested tree is tested at HEAD');
},{mayskip:false}));

// #2348: --pre-commit names the design warnings of the changed code (a regular expression of square time on an added
// line, a cycle of relative imports with its path) and asks for the answers to the design questions; it stops nothing.
// Review M1: a -U0 diff over spawnSync's default 1 MB still gives the warnings. Review M4: the review after the commit
// carries the same warnings and the parent's answers (--uncertain '設計: …') in its request.
Then(...nodeTest('#2348: --pre-commit warns of a square-time regular expression and an import cycle with their places, and still passes; the review request carries them',undefined,async t=>{
 const f=setup(t,{testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 f.commit('lib/big.mjs','export const v=0;\n');
 fs.writeFileSync(path.join(f.repo,'lib/big.mjs'),Array.from({length:60000},(_,k)=>`export const v${k}=${k};`).join('\n')+'\n');
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),"import {b} from './b.mjs';\nexport const add=(a,c)=>a+c;\nexport const trim=s=>s.replace(/\\s+$/,'');\nexport const a=b;\n");
 fs.writeFileSync(path.join(f.repo,'lib/b.mjs'),"import {add} from './calc.mjs';\nexport const b=add;\n");
 const pre=await runReviewRun([f.repo,'--base','main','--pre-commit'],{...f.deps,cwd:f.repo});
 assert.equal(pre.exitCode,0,pre.stdout);
 assert.match(pre.stdout,/ASC review-run: 設計の警告（止めない。/);
 const regex=/- lib\/calc\.mjs:3 正規表現 \/\\s\+\$\/：先頭の`\\s\+`を開始位置ごとに読み直し、入力長の二乗の時間になり得る/;
 const cycle=/- lib\/b\.mjs import の循環（この変更で足したimportが載る。直すか、残す理由を書く）：lib\/b\.mjs:1 → lib\/calc\.mjs:1 → lib\/b\.mjs/;
 assert.match(pre.stdout,regex);assert.match(pre.stdout,cycle);
 assert.equal(pre.stdout.split('\n').filter(l=>/import の/.test(l)).length,1,'one cycle, one line');
 assert.match(pre.stdout,/PR本文の「設計の確認」に書き、commitの後のreview-runに --uncertain '設計: <問い>: <答え>' で渡す/);
 assert.equal(f.testRuns(),1,'the test ran: a warning stops nothing');
 git(f.repo,'add','-A');git(f.repo,'commit','-qm','change');
 const review=await runReviewRun([f.repo,'--base','main','--request-file',f.requestFile,'--uncertain','設計: 依存の向きと循環: calcとbの循環は残す。理由: 試験の例'],f.deps);
 assert.equal(review.exitCode,0,review.stdout);
 const input=f.launches()[0].input;
 assert.match(input,/## 設計の警告（ASCがHEADの変更に実行した機械検査。/);assert.match(input,regex);assert.match(input,cycle);
 assert.match(input,/- 設計: 依存の向きと循環: calcとbの循環は残す。理由: 試験の例/);
 // Review L1 of the second review: a re-check does not repeat the warnings its previous request holds.
 fs.writeFileSync(path.join(f.repo,'lib/b.mjs'),"import {add} from './calc.mjs';\nexport const b=add;\nexport const c=1;\n");
 git(f.repo,'add','-A');git(f.repo,'commit','-qm','fix');f.review(CLEAN);
 const recheck=await runReviewRun([f.repo,'--base','main'],f.deps);
 assert.equal(recheck.exitCode,0,recheck.stdout);
 const again=f.launches()[1].input;
 assert.equal(again.split('\n').filter(l=>regex.test(l)).length,1,'the regex warning once, not once per round');
 assert.equal(again.split('\n').filter(l=>cycle.test(l)).length,1,'the cycle warning once');
 // A document only: no warning and no question.
 const d=setup(t,{file:'docs/a.md',text:'a\n',testCommand:true});fs.writeFileSync(path.join(d.repo,'README.md'),'x\n');
 const doc=(await runReviewRun([d.repo,'--base','main','--pre-commit'],{...d.deps,cwd:d.repo})).stdout;assert(!doc.includes('設計の'),doc);
},{mayskip:false}));

// #2326 (M1 of the review of 70116c649): a commit made inside review-run (`--commit-message-file`) passed none of what the
// Host judges on its own Bash: the settings of the session's start directory, the user's PreToolUse hooks, the default
// ask where no allow rule names the command. The chain's commit is the Host's own `git -C <wt>` call, so each of those
// applies to it as to any command: review-run reads no Host setting and commits nothing. A commit on the default or
// merge-target branch is still refused, by --pre-commit before the test.
Then(...nodeTest('#2326: M1\'s counterexamples no longer hold: review-run never commits, the chain commits from any directory with the Host\'s own git',undefined,async t=>{
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 // A start directory whose settings deny git commit: review-run does not read them and does not commit; nothing in the
 // source reads Host settings or makes a commit (the Host runs the git of the chain and judges it).
 const start=path.join(f.root,'start');fs.mkdirSync(path.join(start,'.claude'),{recursive:true});
 fs.writeFileSync(path.join(start,'.claude','settings.json'),JSON.stringify({permissions:{deny:['Bash(git commit:*)']},hooks:{PreToolUse:[{matcher:'Bash',hooks:[{type:'command',command:'exit 2'}]}]}}));
 const before=git(f.repo,'rev-parse','HEAD');
 fs.writeFileSync(path.join(f.repo,'src/api/route.mjs'),'export const route=2;\n');
 const pre=await runReviewRun([f.repo,'--base','main','--request-file',f.requestFile,'--pre-commit'],{...f.deps,cwd:start});
 assert.equal(pre.exitCode,0,pre.stdout);assert.equal(git(f.repo,'rev-parse','HEAD'),before,'review-run made no commit');assert.equal(git(f.repo,'diff','--cached','--name-only'),'');
 const src=fileURLToPath(new URL('../src/review-run.mjs',__origUrl)),code=fs.readFileSync(src,'utf8').split('\n').filter(line=>!/^\s*(?:\/\/|\*|\/\*\*)/.test(line)).join('\n');
 assert.doesNotMatch(code,/git(?:Run)?\([^)]*\['(?:commit|add)'|settings\.json|managed-settings|PreToolUse/,'review-run neither commits nor reads the Host\'s settings');
 // The printed chain, run from that start directory: the commit is the git -C of the chain, the review follows.
 const result=await runChain(chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)}`}),f.deps,{msg:'fix: route 2',cwd:start});
 assert.equal(result.exitCode,0,result.stdout);assert.deepEqual(result.ran,['review-run --pre-commit','git add','git commit','review-run']);
 assert.equal(git(f.repo,'rev-parse','HEAD~1'),before);assert.equal(git(f.repo,'log','-1','--format=%s'),'fix: route 2');assert.equal(git(f.repo,'status','--porcelain'),'');
 assert.equal(f.testRuns(),2,'--pre-commit ran it twice here (two calls); the review did not run it again');assert.equal(f.launches().length,1);
},{mayskip:false}));

Then(...nodeTest('#2348 design warnings use the Git root from a subdirectory and reach stdout before a test',undefined,async t=>{
 const f=setup(t,{testCommand:true}),sub=path.join(f.repo,'lib'),seen=path.join(f.root,'design-warning-seen');
 fs.writeFileSync(path.join(sub,'calc.mjs'),"export const add=(a,b)=>a+b;\nexport const trim=s=>s.replace(/\\s+$/,'');\n");
 // The synthetic declared test succeeds only if the parent has already observed the warning on stdout.
 fs.writeFileSync(path.join(f.root,'project-test.mjs'),`import fs from 'node:fs';\nconst seen=${JSON.stringify(seen)};\nconst ok=${waitSource({file:'seen',what:'the parent saw the warning on stdout',failAtBound:false})};console.log('ℹ tests 1');console.log('ℹ pass '+(ok?1:0));console.log('ℹ fail '+(ok?0:1));process.exit(ok?0:1);\n`);
 const child=spawn(process.execPath,[CLI,'review-run',sub,'--base','main','--host','claude','--pre-commit'],{cwd:f.repo,stdio:['ignore','pipe','pipe']});
 const output=await new Promise((resolve,reject)=>{
  let stdout='',stderr='';child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
  child.stdout.on('data',chunk=>{stdout+=chunk;if(stdout.includes('lib/calc.mjs:2 正規表現')&&!fs.existsSync(seen))publishFile(seen,'seen');});
  child.stderr.on('data',chunk=>stderr+=chunk);child.on('error',reject);child.on('close',code=>resolve({code,stdout,stderr}));
 });
 assert.equal(output.code,0,output.stdout+output.stderr);assert(fs.existsSync(seen));
 assert.equal(output.stdout.split('lib/calc.mjs:2 正規表現').length-1,1,'the streamed warning is not repeated with the test result');
 git(f.repo,'add','-A');git(f.repo,'commit','-qm','warning fixture');
 fs.writeFileSync(f.requestFile,'Original synthetic calculation request');f.review(CLEAN);
 const post=await runReviewRun([sub,'--base','main','--request-file',f.requestFile],f.deps);
 assert.equal(post.exitCode,0,post.stdout);assert.match(f.launches().at(-1).input,/lib\/calc\.mjs:2 正規表現/);
},{mayskip:false}));

Then(...nodeTest('#2348 long cycle warning reaches the entire stdout pipe before the synchronous test',undefined,async t=>{
 const f=setup(t,{testCommand:true}),seen=path.join(f.root,'long-cycle-warning-seen');
 const directory=path.join(f.repo,'lib','cycle');fs.mkdirSync(directory);
 const names=Array.from({length:768},(_,n)=>`${String(n).padStart(4,'0')}-${'m'.repeat(190)}.mjs`);
 for(const [n,name] of names.entries())fs.writeFileSync(path.join(directory,name),`import './${names[(n+1)%names.length]}';\n`);
 const files=names.map(name=>`lib/cycle/${name}`);
 const line=`- ${files[0]} import の循環（この変更で足したimportが載る。直すか、残す理由を書く）：${[...files.map(file=>`${file}:1`),files[0]].join(' → ')}\n`;
 const expected=Buffer.from(line);assert(expected.length>128*1024,'exercise a pipe write larger than an ordinary pipe buffer');
 // The separate test process can pass only after the parent has received every byte of the warning, including its tail.
 fs.writeFileSync(path.join(f.root,'project-test.mjs'),`import fs from 'node:fs';\nconst seen=${JSON.stringify(seen)};\nconst ok=${waitSource({file:'seen',what:'the parent saw the warning on stdout',failAtBound:false})};console.log('ℹ tests 1');console.log('ℹ pass '+(ok?1:0));console.log('ℹ fail '+(ok?0:1));process.exit(ok?0:1);\n`);
 const child=spawn(process.execPath,[CLI,'review-run',f.repo,'--base','main','--host','claude','--pre-commit'],{cwd:f.repo,stdio:['ignore','pipe','pipe']});
 const output=await new Promise((resolve,reject)=>{
  const chunks=[];let stdout=Buffer.alloc(0),stderr='',paused=false;child.stderr.setEncoding('utf8');
  child.stdout.on('data',chunk=>{
   chunks.push(chunk);stdout=Buffer.concat(chunks);
   if(!paused){paused=true;child.stdout.pause();setTimeout(()=>child.stdout.resume(),50);}
   if(stdout.includes(expected)&&!fs.existsSync(seen))publishFile(seen,'complete');
  });
  child.stderr.on('data',chunk=>stderr+=chunk);child.on('error',reject);child.on('close',code=>resolve({code,stdout,stderr}));
 });
 assert.equal(output.code,0,output.stdout.toString().slice(-2000)+output.stderr);assert(fs.existsSync(seen));
 const at=output.stdout.indexOf(expected);assert(at>=0,'the exact full warning bytes reached the pipe');
 assert.equal(output.stdout.indexOf(expected,at+expected.length),-1,'the streamed warning is not repeated');
},{mayskip:false}));

Then(...nodeTest('#2348 pre-commit awaits an asynchronous warning emitter and retains warnings on emitter failure',undefined,async t=>{
 const f=setup(t,{testCommand:true}),file=path.join(f.repo,'lib/calc.mjs');
 fs.appendFileSync(file,"export const trim=s=>s.replace(/\\s+$/,'');\n");
 const args=[f.repo,'--base','main','--pre-commit'];let completed=false;
 const emitted=await runReviewRun(args,{...f.deps,emitDesign:async lines=>{
  assert(lines.some(line=>line.includes('lib/calc.mjs:2 正規表現')));
  await new Promise(resolve=>setTimeout(resolve,10));completed=true;
 },testRun:(...params)=>{assert(completed,'the synchronous test follows the completed write');return spawnSync(...params);}});
 assert.equal(emitted.exitCode,0,emitted.stdout);assert.doesNotMatch(emitted.stdout,/lib\/calc\.mjs:2 正規表現/);
 const fallback=await runReviewRun(args,{...f.deps,emitDesign:async()=>{throw Error('synthetic stream failure');}});
 assert.equal(fallback.exitCode,0,fallback.stdout);assert.match(fallback.stdout,/lib\/calc\.mjs:2 正規表現/);
},{mayskip:false}));

Then(...nodeTest('#2348 re-check warning snapshots bind the immediate review, compare only full complete observations, and use the correction HEAD',undefined,async t=>{
 const before="export const add=(a,b)=>a+b;\nexport const old=s=>s.replace(/a+$/,'');\nexport const keep=s=>s.replace(/b+$/,'');\n";
 const f=setup(t,{text:before,testCommand:true});fs.writeFileSync(f.requestFile,'Original synthetic calculation request');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);
 const lastRun=()=>reviewRuns(reviewStateDir(f.repo)).at(-1),firstRun=lastRun();
 const fileOf=run=>path.join(run.dir,reviewRunModule.DESIGN_SNAPSHOT_FILE);
 const initial=JSON.parse(fs.readFileSync(fileOf(firstRun),'utf8'));
 assert.equal(initial.schema,'asc-design-warning-snapshot/v2');assert.equal(initial.complete,true);assert.equal(initial.items.length,2);assert.equal(initial.head,firstRun.status.targetHead);assert.deepEqual(initial.statusHashes,[...firstRun.statusHashes].sort());
 const changed="export const add=(a,b)=>a+b;\n// shifted lines\nexport const old=s=>s.replace(/^a+$/,'');\nexport const keep=s=>s.replace(/b+$/,'');\nexport const extra=s=>s.replace(/c+$/,'');\n";
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),changed);
 let warningBase;
 const pre=await runReviewRun([f.repo,'--base','main','--pre-commit'],{...f.deps,designWarnings:(_root,scope)=>{warningBase=scope;return [];}});
 assert.equal(pre.exitCode,0,pre.stdout);assert.equal(warningBase,firstRun.status.targetHead);
 f.commit('lib/calc.mjs',changed);
 f.review('## ASC findings\n- M1: unresolved (lib/calc.mjs:1, requirement)\n- L1 naming: resolved\nASC-REVIEW high=0 medium=1 low=0\n');
 const second=await f.run([]);assert.equal(second.exitCode,0,second.stdout);
 const secondRun=lastRun(),notes=f.launches()[1].input.split('## 再確認1の前の親の記載').at(-1).split('## ASC ')[0];
 assert(notes.includes(firstRun.status.targetHead),'the warning section names the reviewed correction base');
 assert.match(notes,/lib\/calc\.mjs:5 正規表現 \/c\+\$\//);assert.match(notes,/消失、解消の判断.*\/a\+\$\//);
 assert.doesNotMatch(notes,/lib\/calc\.mjs:4 正規表現 \/b\+\$\//, 'unchanged warning is not repeated in the correction scope');
 const current=JSON.parse(fs.readFileSync(fileOf(secondRun),'utf8'));assert.equal(current.complete,true);assert.equal(current.items.length,2);assert.equal(current.head,secondRun.status.targetHead);
 assert.equal(reviewRunModule.priorDesignSnapshot(secondRun,current.base).complete,true);
 assert.equal(reviewRunModule.priorDesignSnapshot(secondRun,'a'.repeat(40)),null,'a different merge base cannot support absence');
 const {digest,...stored}=current;
 fs.writeFileSync(fileOf(secondRun),JSON.stringify({...stored,items:[],digest}));
 assert.equal(reviewRunModule.priorDesignSnapshot(secondRun,current.base),null,'the stored warning checksum detects a changed observation');
 const wrongReview={...stored,statusHashes:['0'.repeat(64)]};
 fs.writeFileSync(fileOf(secondRun),JSON.stringify({...wrongReview,digest:sha256(JSON.stringify(wrongReview))}));
 assert.equal(reviewRunModule.priorDesignSnapshot(secondRun,current.base),null,'even a consistent checksum cannot substitute a different review identity');
 // Missing observations and observations from the earlier syntax analyzer are both unknown.
 fs.rmSync(fileOf(secondRun));
 assert.equal(reviewRunModule.priorDesignSnapshot(secondRun,current.base),null);
 const previousAnalyzer={...stored,schema:'asc-design-warning-snapshot/v1'};
 const previousBytes=JSON.stringify({...previousAnalyzer,digest:sha256(JSON.stringify(previousAnalyzer))});
 fs.writeFileSync(fileOf(secondRun),previousBytes);
 assert.equal(reviewRunModule.priorDesignSnapshot(secondRun,current.base),null,'a valid earlier analyzer snapshot cannot establish disappearance');
 f.commit('lib/calc.mjs',changed.replace('/c+$/','/^c+$/'));
 f.review('## ASC findings\n- M1: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const final=await f.run([]);assert.equal(final.exitCode,0,final.stdout);
 const finalNotes=f.launches()[2].input.split('## 再確認2の前の親の記載').at(-1).split('## ASC ')[0];
 assert.match(finalNotes,/比較は未確認/);assert.doesNotMatch(finalNotes,/消失、解消の判断/);
 assert.equal(f.launches().length,3,'one review per HEAD; the optional warning record never gates it');
 assert.equal(fs.readFileSync(fileOf(secondRun),'utf8'),previousBytes,'historical observations are retained');
},{mayskip:false}));

Then(...nodeTest('#2326: --pre-commit refuses the default branch, the base\'s branch and a detached HEAD before the test',undefined,async t=>{
 const f=setup(t,{testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const run=()=>runReviewRun([f.repo,'--base','main','--request-file',f.requestFile,'--pre-commit'],{...f.deps,cwd:f.root});
 const head=()=>git(f.repo,'rev-parse','HEAD'),edit=()=>{fs.mkdirSync(path.join(f.repo,'lib'),{recursive:true});fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),`export const add=(a,b)=>b+a+${Math.random()};\n`);};
 git(f.repo,'checkout','-q','main');edit();let h=head();
 const onMain=await run();assert.equal(onMain.exitCode,2,onMain.stdout);assert.match(onMain.stdout,/branch（main）.*commitしない/);assert.equal(head(),h);
 fs.rmSync(path.join(f.repo,'lib'),{recursive:true,force:true});git(f.repo,'checkout','-q','--','.');git(f.repo,'checkout','-q','--detach','feature');edit();h=head();
 const detached=await run();assert.equal(detached.exitCode,2,detached.stdout);assert.match(detached.stdout,/branchでない/);assert.equal(head(),h);
 assert.equal(f.testRuns(),0,'stopped before the test');
 git(f.repo,'checkout','-q','--','.');git(f.repo,'checkout','-q','feature');edit();
 const ok=await run();assert.equal(ok.exitCode,0,ok.stdout);
},{mayskip:false}));

Then(...nodeTest('#2326: after a review with a Medium open, the next command is the chain with git -C and a message file',undefined,async t=>{
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 fs.writeFileSync(path.join(f.repo,'src/api/route.mjs'),'export const route=2;\n');
 const r=await runChain(chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)}`}),f.deps,{msg:'fix: x'});
 assert.equal(r.exitCode,0,r.stdout);
 const q=shellArg(f.repo);
 assert.equal(r.stdout.split('\n').at(-1),`ASC review-run: 未解決: M1。完了ではない。次の1つ: node /pkg/bin/asc-v05.mjs review-run ${q} --pre-commit && git -C ${q} add -A && git -C ${q} commit -F '${MESSAGE_PLACEHOLDER}' && node /pkg/bin/asc-v05.mjs review-run ${q}`);
},{mayskip:false}));

Then(...nodeTest('--pre-commit chain: a failing test or a test that changes the tree ends the chain before the commit',undefined,async t=>{
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const before=git(f.repo,'rev-parse','HEAD');
 fs.writeFileSync(path.join(f.repo,'src/api/route.mjs'),'export const route=2;\n');f.failTests(true);
 const failed=await runChain(chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)}`}),f.deps);
 assert.equal(failed.exitCode,2,failed.stdout);assert.deepEqual(failed.ran,['review-run --pre-commit'],'the chain ended at the test');
 assert.equal(git(f.repo,'rev-parse','HEAD'),before,'no commit');
 assert.match(git(f.repo,'status','--porcelain'),/src\/api\/route\.mjs/,'the change stays uncommitted');
 assert.match(failed.stdout,/が失敗した（exit 1）。commitしていない。Reviewerを起動していない。落ちたtest: ✖ add keeps strings \(1ms\)。直して同じ命令を実行する。log: /);assert.equal(failed.stdout.split('commitしていない').length,2,'said once');
 assert.equal(f.launches().length,0);
 const g=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n'});fs.writeFileSync(g.requestFile,'原文');g.review(CLEAN);
 const head=git(g.repo,'rev-parse','HEAD');fs.writeFileSync(path.join(g.repo,'src/api/route.mjs'),'export const route=2;\n');
 const writer=`${JSON.stringify(process.execPath)} -e ${JSON.stringify("require('fs').writeFileSync('out.txt','x');console.log('ℹ tests 1')")}`;
 const changed=await runReviewRun([g.repo,'--base','main','--request-file',g.requestFile,'--test-command',writer,'--pre-commit'],{...g.deps,cwd:g.repo});
 assert.equal(changed.exitCode,2,changed.stdout);assert.equal(git(g.repo,'rev-parse','HEAD'),head,'no commit');
 assert.match(changed.stdout,/作業treeの内容が変わった。testした内容とcommitする内容が違うので止めた。commitしていない/);
 assert.equal(g.launches().length,0);
 // CodeRabbit on #2335: a test that switches to main at the same HEAD (the tree unchanged) ends the chain as well.
 const h=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n'});fs.writeFileSync(h.requestFile,'原文');h.review(CLEAN);
 fs.writeFileSync(path.join(h.repo,'src/api/route.mjs'),'export const route=2;\n');
 const switcher=`${JSON.stringify(process.execPath)} -e ${JSON.stringify("require('child_process').execFileSync('git',['checkout','-q','-B','main']);console.log('ℹ tests 1')")}`;
 const switched=await runReviewRun([h.repo,'--base','main','--request-file',h.requestFile,'--test-command',switcher,'--pre-commit'],{...h.deps,cwd:h.repo});
 assert.equal(switched.exitCode,2,switched.stdout);assert.match(switched.stdout,/branch（main）/);assert.match(switched.stdout,/testの後に確かめた/);
},{mayskip:false}));

// The test before the commit is the one the committed path runs: none for a docs-only change (light), and a change to
// code (normal since #2179 re-check M3) runs its declared test once (the review takes the run on the same tree).
Then(...nodeTest('--pre-commit chain: a light docs-only change needs and runs no test; a change to code runs its declared test once and is reviewed; a docs-only change that goes normal is tested before its commit',undefined,async t=>{
 for(const testCommand of [false,true]){
  const f=setup(t,{testCommand});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
  const head=git(f.repo,'rev-parse','HEAD');git(f.repo,'reset','-q','--hard','main');
  fs.writeFileSync(path.join(f.repo,'README.md'),'# r\n\nmore\n');
  const docs=await runChain(chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)}`}),f.deps,{msg:'docs: readme'});
  assert.equal(docs.exitCode,0,docs.stdout);assert.notEqual(git(f.repo,'rev-parse','HEAD'),head);
  assert.equal(git(f.repo,'log','-1','--format=%s'),'docs: readme');assert.match(docs.stdout,/^ASC risk-check: path=light/m);
  assert.equal(f.testRuns(),0,`docs only, declared test ${testCommand}: no test run`);assert.equal(f.launches().length,0);
 }
 const g=setup(t,{testCommand:true});fs.writeFileSync(g.requestFile,'原文');g.review(CLEAN);
 fs.writeFileSync(path.join(g.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a;\n');
 const code=await runChain(chainFor(g,{args:` --base main --request-file ${shellArg(g.requestFile)}`}),g.deps);
 assert.equal(code.exitCode,0,code.stdout);assert.doesNotMatch(code.stdout,/path=light/);assert.equal(g.launches().length,1,'code is reviewed');
 assert.equal(g.testRuns(),1,'the declared test ran once (before the commit), not again after it');
 const h=setup(t,{testCommand:true});fs.writeFileSync(h.requestFile,'原文');h.review(CLEAN);h.failTests(true);
 git(h.repo,'reset','-q','--hard','main');const head=git(h.repo,'rev-parse','HEAD');fs.writeFileSync(path.join(h.repo,'README.md'),'# r\n'+'line\n'.repeat(60));
 const big=await runChain(chainFor(h,{args:` --base main --request-file ${shellArg(h.requestFile)}`}),h.deps);
 assert.equal(big.exitCode,2,big.stdout);assert.equal(git(h.repo,'rev-parse','HEAD'),head,'no commit');assert.equal(h.testRuns(),1);
 assert.match(big.stdout,/commitしていない。Reviewerを起動していない。落ちたtest/);assert.equal(h.launches().length,0);
},{mayskip:false}));

Then(...nodeTest('--pre-commit: without a test to run it stops; with nothing to commit it stops too (an open Medium: the edit failed; else the review without a commit is named)',undefined,async t=>{
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n'});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const head=git(f.repo,'rev-parse','HEAD');fs.writeFileSync(path.join(f.repo,'src/api/route.mjs'),'export const route=2;\n');
 const none=await runReviewRun([f.repo,'--base','main','--request-file',f.requestFile,'--pre-commit'],{...f.deps,cwd:f.repo});
 assert.equal(none.exitCode,2,none.stdout);assert.equal(git(f.repo,'rev-parse','HEAD'),head,'no commit');
 assert.match(none.stdout,/--test-command '<testの命令>'を付ける.*commitしていない/);
 // The chain (M1 open), then the printed chain again with nothing to commit: the fix did not reach the tree.
 const first=await runChain(chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)} --test-command ${shellArg(f.given)}`}),f.deps);assert.equal(first.exitCode,0,first.stdout);
 assert.equal(f.launches().length,1);
 const last=first.stdout.split('\n').at(-1);assert.equal(last,`ASC review-run: 未解決: M1。完了ではない。次の1つ${chainFor(f)}`);
 const again=await runChain(last,f.deps);
 assert.equal(again.exitCode,2,again.stdout);assert.match(again.stdout,/commitする変更が無い。.*Medium 1件が未解決のまま、HEADも変わっていない/);
 assert.equal(f.launches().length,1,'no launch');
 // A clean tree and no open finding: the chain stops before `git commit` (which would fail) and names the plain call.
 const c=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n'});fs.writeFileSync(c.requestFile,'原文');c.review(CLEAN);
 const clean=await runReviewRun([c.repo,'--base','main','--request-file',c.requestFile,'--test-command',c.given,'--pre-commit'],{...c.deps,cwd:c.repo});
 assert.equal(clean.exitCode,2,clean.stdout);assert.equal(c.launches().length,0);
 const plain=/commitせずに次を実行する: (node .*)$/m.exec(clean.stdout)?.[1];assert(plain&&!plain.includes('--pre-commit'),clean.stdout);
 const reviewed=await runReviewRun(commandWords(`: ${plain}`),c.deps);assert.equal(reviewed.exitCode,0,reviewed.stdout);assert.equal(c.launches().length,1);
},{mayskip:false}));

// #2179 (merge of feature/2179-review-run-commit into #2313): the commit is printed in one form only (commitChain), and
// a route a later call refuses is never printed.
Then(...nodeTest('splitChain splits a printed chain at && outside quotes only (CodeRabbit on 3fc827db8)',undefined,()=>{
 assert.deepEqual(splitChain("node /c.mjs review-run '/t/a && b' --pre-commit && git add -A && git commit -m '<msg>'"),["node /c.mjs review-run '/t/a && b' --pre-commit",'git add -A',"git commit -m '<msg>'"]);
 assert.deepEqual(splitChain("node /c.mjs review-run '/t/it'\\''s && x' && git add -A"),["node /c.mjs review-run '/t/it'\\''s && x'",'git add -A']);
},{mayskip:false}));

Then(...nodeTest('one form of the commit: every printed commit command is commitChain (or the risk-check route of another Host), its git bound to the worktree with -C (#2326)',undefined,async()=>{
 const {commitChain}=await import('../../../src/guidance-section.mjs');
 const dir=fileURLToPath(new URL('../src/',__origUrl));
 const code=file=>fs.readFileSync(path.join(dir,file),'utf8').split('\n').filter(line=>!/^\s*(?:\/\/|\*|\/\*\*)/.test(line));
 const sites=[];
 for(const file of fs.readdirSync(dir).filter(n=>n.endsWith('.mjs')))for(const line of code(file)){
  // #2326: no chain prints a git add or commit without -C after --pre-commit (it would act on the shell's checkout).
  assert.doesNotMatch(line,/--pre-commit && git (?:add|commit)\b/,`${file}: a git add or commit without -C after --pre-commit`);
  if(/&& git -C \S+ commit -F/.test(line))sites.push(file);
 }
 assert.deepEqual(sites.sort(),['edit-context.mjs','review-run.mjs','review-run.mjs','write-guidance.mjs'],'the shape in review-run (usage, COMMIT_CHAIN_SHAPE), the refusal of the hook (commitChainDecision) and the short list of the ways to write (GUIDANCE_GROUPS.commit, checked below); commitChain is checked below');
 const shape=/const COMMIT_CHAIN_SHAPE="([^"]+)"/.exec(fs.readFileSync(path.join(dir,'review-run.mjs'),'utf8'))[1];
 // #2594: the short list writes the same chain with shorter placeholders
 const {GUIDANCE_GROUPS}=await import('../../../src/write-guidance.mjs');
 assert.ok(GUIDANCE_GROUPS.commit.replaceAll('<wt>','<worktree>').replace('<worktreeの外のfile>',"'<commit messageのfile（worktreeの外）>'").includes(shape),GUIDANCE_GROUPS.commit);
 assert.equal(commitChain('/c.mjs','/w',{platform:'linux'}).replaceAll('node /c.mjs review-run /w','review-run <worktree>').replaceAll('git -C /w ','git -C <worktree> '),shape,'the shape printed in stops is commitChain\'s');
 // #2313 (real Host, headless, 4 of 4 refused): no `cd` in the chain; #2326: none is needed, each git names the worktree.
 assert.equal(commitChain('/c.mjs','/w',{platform:'linux'}),"node /c.mjs review-run /w --pre-commit && git -C /w add -A && git -C /w commit -F '<commit messageのfile（worktreeの外）>' && node /c.mjs review-run /w");
 for(const file of ['guidance-section.mjs','review-run.mjs','edit-context.mjs','host-session.mjs'])for(const line of code(file))assert.doesNotMatch(line,/cd \$\{[^}]*\} && [^`]*git commit|cd <w[a-z]*> && [^`]*git commit/,`${file}: a cd before the git commit in one call`);
 // The documents that give the Claude Code chain print it without a cd and with git -C after --pre-commit.
 const repo=path.dirname(dir),docs=['v05/USAGE.md',...fs.readdirSync(path.join(repo,'skills/asc'),{recursive:true}).filter(n=>n.endsWith('.md')).map(n=>path.join('skills/asc',n))];
 assert(docs.includes(path.join('skills/asc','SKILL.md'))&&docs.includes(path.join('skills/asc','references','host-session.md')),docs.join(','));
 for(const doc of docs)for(const span of fs.readFileSync(path.join(repo,doc),'utf8').match(/`[^`\n]+`/g)??[]){
  assert.doesNotMatch(span,/\bcd [^`]*&& [^`]*git commit/,`${doc}: a cd before the git commit in one call: ${span}`);
  assert.doesNotMatch(span,/--pre-commit && git (?:add|commit)\b/,`${doc}: a git add or commit without -C after --pre-commit: ${span}`);
 }
 // worktree-execution.mjs keeps `cd <wt> && git commit` for another Host only: the Claude Code branch uses commitChain.
 const we=code('worktree-execution.mjs'),from=we.findIndex(line=>/return `編集と同じBashの末尾に続けて/.test(line));
 assert(from>=0,'the Claude Code branch of nextCommand');
 const claudeBranch=we.slice(from,we.findIndex((line,i)=>i>from&&/^\}/.test(line))).join('\n');
 assert.doesNotMatch(claudeBranch,/\$\{commit\}|cd \$\{|git commit -m|&& git /,'no cd and no git commit of its own in the Claude Code branch (commitChain writes the chain)');
},{mayskip:false}));

Then(...nodeTest('no refused route is printed: with a Medium open, no printed command carries --restart or --commit, and the fix is the chain',undefined,async t=>{
 // #2778: pinned to the normal tier (smallCode:false); the small-code fix without a re-check is checked at the end.
 const f=setup(t,{light:{smallCode:false}});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const outs=[(await f.run(['--request-file',f.requestFile])).stdout];
 // Nothing to commit (--pre-commit), another --base, and --restart itself: each stop with the Medium open.
 outs.push((await runReviewRun([f.repo,'--pre-commit'],{...f.deps,cwd:f.repo})).stdout);
 outs.push((await runReviewRun([f.repo,'--base','feature','--test-command',f.given],f.deps)).stdout,(await f.run(['--restart','--request-file',f.requestFile])).stdout);
 const commands=outs.join('\n').split('\n').filter(line=>new RegExp(`node ${W} review-run `).test(line));
 assert(commands.length>=2,outs.join('\n'));
 for(const line of commands){
  const printed=line.slice(line.indexOf('node '));
  assert.doesNotMatch(printed,/--restart|--commit\b/,line);
  if(/git (?:-C \S+ )?commit/.test(printed))assert.match(printed,new RegExp(`^node ${W} review-run ${W}.* --pre-commit && git -C ${W} add -A && git -C ${W} commit -F '<commit messageのfile（worktreeの外）>' && node ${W} review-run `),line);
 }
 assert.match(outs[0].split('\n').at(-1),new RegExp(`次の1つ: node ${W} review-run ${W} --pre-commit && git -C ${W} add -A && git -C ${W} commit -F '<commit messageのfile（worktreeの外）>' && node ${W} review-run ${W}$`));
  // #2778: the small-code tier (no config: on by default) prints the commitChain without its re-check, nothing refused.
 const g=setup(t);fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);
 const quick=(await g.run(['--request-file',g.requestFile])).stdout.split('\n').at(-1);
 assert.match(quick,new RegExp(`次の1つ: 是正してcommitし、再確認せずに上の --review-status でmerge-checkへ進む（段はsmall-code）: node ${W} review-run ${W} --pre-commit && git -C ${W} add -A && git -C ${W} commit -F '<commit messageのfile（worktreeの外）>'$`));
 assert.doesNotMatch(quick,/--restart|--commit\b/);
},{mayskip:false}));

// --- CodeRabbit 5th on cddaf73c3 ---
Then(...nodeTest('CodeRabbit 5th (review-run:108): a run that cannot be read is a broken record, not an empty run',{skip:unreadableSkip&&'permissions are not enforced here'},async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 const review=path.join(stateOf(f),'001','review');
 try{
 fs.chmodSync(review,0o000);
 const [run]=reviewRuns(stateOf(f));
 assert.equal(run.state,'broken',JSON.stringify(run));assert.match(run.problem,/cannot be read \(EACCES\)/);
 // The Medium of 001 is not read as "nothing open": openChain stops (merge-check uses it too).
 assert.throws(()=>openChain(f.repo),e=>e.code==='ASC_CHAIN_BROKEN');
 }finally{fs.chmodSync(review,0o700);}
},{mayskip:true}));

Then(...nodeTest('CodeRabbit 5th (review-run:165): a re-check whose earlier link was lost is not shown again as submittable',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 f.review('## ASC findings\n- M1 add ignores strings: resolved\n- L1 naming: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const recheck=await runReviewRun([f.repo],f.deps);assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(f.launches().length,2);
 const again=await runReviewRun([f.repo],f.deps);assert.equal(again.exitCode,0,again.stdout);
 // The first review's result is lost: the re-check alone is not evidence merge-check takes.
 fs.rmSync(path.join(stateOf(f),'001','review','result.txt'));
 const lost=await runReviewRun([f.repo],f.deps);
 assert.equal(lost.exitCode,2,lost.stdout);assert.equal(f.launches().length,2,'nothing launched');
 assert.match(lost.stdout,/前回のレビューの記録（.*002.*）を使えない（the chain of reviews it continues cannot be used: .*001.*）/);
 assert(!lost.stderr.includes('許可されたDraft PR提出'),'no submission rules');
},{mayskip:false}));
