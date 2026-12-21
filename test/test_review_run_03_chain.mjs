// #2179: review-run tests, independently scheduled by the existing Node test runner.
import {tempDir} from './helpers/temp-dir.mjs';
import {writeNodeExecutable} from './helpers/node-executable.mjs';
import {WAIT_BOUND_MS} from './helpers/load-bounds.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {setTimeout} from 'node:timers';
import {shellArg} from '../src/guidance-section.mjs';
import {fileURLToPath} from 'node:url';
import {runHostSession} from '../src/host-session.mjs';
import {riskCheck,changesTests} from '../src/risk-check.mjs';
import {loadReviewStatus,carriedProblem,verifyEvidenceChain,sha256} from '../src/review-evidence.mjs';
import * as reviewRunModule from '../src/review-run.mjs';
import {openChain,runReviewRun,reviewRunArgs,reviewStateDir,reviewRuns,chainStatusFiles,runVerification,commitBranchStop,LIGHT_FILE} from '../src/review-run.mjs';
import {nextCommand} from '../src/worktree-execution.mjs';
import {CLI,git,setup,INITIAL,CLEAN,shellWords,splitChain,chainOf,MESSAGE_PLACEHOLDER,runChain,commandWords,RESOLVED_ALL,stateOf,statusFile,SPLIT_LINES,splitSetup,CARRY_SECTION,hostReview} from './helpers/review-run-fixtures.mjs';


// CodeRabbit 4th on 4098d42f9 (review-evidence:122): the earlier results go in whole, or the launch stops.
test('CodeRabbit 4th (review-evidence:122): a long earlier result is carried whole (the Medium past 20000 characters too); over the bound the launch stops before any Reviewer',async t=>{
 const {carriedSection,CARRIED_MAX}=await import('../src/review-evidence.mjs');
 const long=`${'x'.repeat(25000)}\n- M2 the finding past the old cut\nASC-REVIEW high=0 medium=1 low=0`;
 const text=carriedSection({dir:'/r/001/review',high:0,medium:1,results:[long]});
 assert.match(text,/M2 the finding past the old cut/);assert.doesNotMatch(text,/cut at/);
 assert.throws(()=>carriedSection({dir:'/r/001/review',high:0,medium:1,results:['y'.repeat(CARRIED_MAX+1)]}),/over the 262144 a request carries whole[\s\S]*No Reviewer was launched/);
 // A result holding a fence of five backticks stays one block (the fence is longer than any run in it).
 assert.match(carriedSection({dir:'/d',high:1,medium:0,results:['a\n`````\nb']}),/``````text\na\n`````\nb\n``````/);
 const {sessionOptions}=await import('../src/host-session.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL.replace('Checked the calculation path.','z'.repeat(CARRIED_MAX)));await f.run(['--request-file',f.requestFile]);
 const launched=f.launches().length;f.review(CLEAN);
 await assert.rejects(f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name','repo 新しい初回','--prompt-file',f.requestFile,'--diff-base','main','--output-dir',path.join(f.root,'fresh')])),/No Reviewer was launched/);
 assert.equal(f.launches().length,launched);assert.equal(fs.existsSync(path.join(f.root,'fresh')),false,'no output left');
});

test('CodeRabbit 3rd (review-run:1005): a file made after the test, before the launch, stops it',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);const late=path.join(f.repo,'late.txt');
 const r=await f.run(['--request-file',f.requestFile],{runVerification:args=>{const v=runVerification(args);fs.writeFileSync(late,'x');return v;}});
 assert.equal(r.exitCode,2,r.stdout);assert.equal(f.launches().length,0);assert.match(r.stdout,/起動の直前までにworktreeに未commitの変更か未追跡のfileができた/);
});

// #2179 (x2179h, x2179i): after an edit the parent ends its Bash call with one chain: review-run --pre-commit (the test on
// the working tree), the Host's own `git -C <wt> add -A && git -C <wt> commit -F <file>` (#2326: from any shell directory),
// then review-run. The commit is never this CLI's: a commit inside it passed neither the Host's permission rules nor its
// PreToolUse hooks (#2326 M1: nor the start directory's settings or the default ask).
// (CodeRabbit 5th on cddaf73c3) The paths quoted as the product quotes them (TMPDIR=/tmp/asc space).
const chainFor=(f,{args='',after=args}={})=>`: node /pkg/bin/asc-v05.mjs review-run ${shellArg(f.repo)}${args} --pre-commit && git -C ${shellArg(f.repo)} add -A && git -C ${shellArg(f.repo)} commit -F '${MESSAGE_PLACEHOLDER}' && node /pkg/bin/asc-v05.mjs review-run ${shellArg(f.repo)}${after}`;
const W="(?:'(?:[^']|'\\\\'')*'|\\S+)";
test('x2179i, #2326: the commit is not this CLI\'s: --commit and --commit-message-file are refused, --pre-commit commits nothing from any shell directory, and every printed commit is the Host\'s `git -C <wt>` with no `cd`',async t=>{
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
});
const lineWith2=(out,re)=>{const l=out.split('\n').filter(x=>re.test(x)).at(-1);assert(l,`${re} in\n${out}`);return l;};

test('--pre-commit chain: the test runs once before the Host\'s commit, the commit holds the tested tree, then the review launches',async t=>{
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
});

// #2348: --pre-commit names the design warnings of the changed code (a regular expression of square time on an added
// line, a cycle of relative imports with its path) and asks for the answers to the design questions; it stops nothing.
// Review M1: a -U0 diff over spawnSync's default 1 MB still gives the warnings. Review M4: the review after the commit
// carries the same warnings and the parent's answers (--uncertain '設計: …') in its request.
test('#2348: --pre-commit warns of a square-time regular expression and an import cycle with their places, and still passes; the review request carries them',async t=>{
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
});

// #2326 (M1 of the review of 70116c649): a commit made inside review-run (`--commit-message-file`) passed none of what the
// Host judges on its own Bash: the settings of the session's start directory, the user's PreToolUse hooks, the default
// ask where no allow rule names the command. The chain's commit is the Host's own `git -C <wt>` call, so each of those
// applies to it as to any command: review-run reads no Host setting and commits nothing. A commit on the default or
// merge-target branch is still refused, by --pre-commit before the test.
test('#2326: M1\'s counterexamples no longer hold: review-run never commits, the chain commits from any directory with the Host\'s own git',async t=>{
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 // A start directory whose settings deny git commit: review-run does not read them and does not commit; nothing in the
 // source reads Host settings or makes a commit (the Host runs the git of the chain and judges it).
 const start=path.join(f.root,'start');fs.mkdirSync(path.join(start,'.claude'),{recursive:true});
 fs.writeFileSync(path.join(start,'.claude','settings.json'),JSON.stringify({permissions:{deny:['Bash(git commit:*)']},hooks:{PreToolUse:[{matcher:'Bash',hooks:[{type:'command',command:'exit 2'}]}]}}));
 const before=git(f.repo,'rev-parse','HEAD');
 fs.writeFileSync(path.join(f.repo,'src/api/route.mjs'),'export const route=2;\n');
 const pre=await runReviewRun([f.repo,'--base','main','--request-file',f.requestFile,'--pre-commit'],{...f.deps,cwd:start});
 assert.equal(pre.exitCode,0,pre.stdout);assert.equal(git(f.repo,'rev-parse','HEAD'),before,'review-run made no commit');assert.equal(git(f.repo,'diff','--cached','--name-only'),'');
 const src=fileURLToPath(new URL('../src/review-run.mjs',import.meta.url)),code=fs.readFileSync(src,'utf8').split('\n').filter(line=>!/^\s*(?:\/\/|\*|\/\*\*)/.test(line)).join('\n');
 assert.doesNotMatch(code,/git(?:Run)?\([^)]*\['(?:commit|add)'|settings\.json|managed-settings|PreToolUse/,'review-run neither commits nor reads the Host\'s settings');
 // The printed chain, run from that start directory: the commit is the git -C of the chain, the review follows.
 const result=await runChain(chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)}`}),f.deps,{msg:'fix: route 2',cwd:start});
 assert.equal(result.exitCode,0,result.stdout);assert.deepEqual(result.ran,['review-run --pre-commit','git add','git commit','review-run']);
 assert.equal(git(f.repo,'rev-parse','HEAD~1'),before);assert.equal(git(f.repo,'log','-1','--format=%s'),'fix: route 2');assert.equal(git(f.repo,'status','--porcelain'),'');
 assert.equal(f.testRuns(),2,'--pre-commit ran it twice here (two calls); the review did not run it again');assert.equal(f.launches().length,1);
});

test('#2348 design warnings use the Git root from a subdirectory and reach stdout before a test',async t=>{
 const f=setup(t,{testCommand:true}),sub=path.join(f.repo,'lib'),seen=path.join(f.root,'design-warning-seen');
 fs.writeFileSync(path.join(sub,'calc.mjs'),"export const add=(a,b)=>a+b;\nexport const trim=s=>s.replace(/\\s+$/,'');\n");
 // The synthetic declared test succeeds only if the parent has already observed the warning on stdout.
 fs.writeFileSync(path.join(f.root,'project-test.mjs'),`import fs from 'node:fs';\nconst seen=${JSON.stringify(seen)};\nfor(const deadline=Date.now()+${WAIT_BOUND_MS};Date.now()<deadline&&!fs.existsSync(seen);)await new Promise(resolve=>setTimeout(resolve,10));\nconst ok=fs.existsSync(seen);console.log('ℹ tests 1');console.log('ℹ pass '+(ok?1:0));console.log('ℹ fail '+(ok?0:1));process.exit(ok?0:1);\n`);
 const child=spawn(process.execPath,[CLI,'review-run',sub,'--base','main','--host','claude','--pre-commit'],{cwd:f.repo,stdio:['ignore','pipe','pipe']});
 const output=await new Promise((resolve,reject)=>{
  let stdout='',stderr='';child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
  child.stdout.on('data',chunk=>{stdout+=chunk;if(stdout.includes('lib/calc.mjs:2 正規表現')&&!fs.existsSync(seen))fs.writeFileSync(seen,'seen');});
  child.stderr.on('data',chunk=>stderr+=chunk);child.on('error',reject);child.on('close',code=>resolve({code,stdout,stderr}));
 });
 assert.equal(output.code,0,output.stdout+output.stderr);assert(fs.existsSync(seen));
 assert.equal(output.stdout.split('lib/calc.mjs:2 正規表現').length-1,1,'the streamed warning is not repeated with the test result');
 git(f.repo,'add','-A');git(f.repo,'commit','-qm','warning fixture');
 fs.writeFileSync(f.requestFile,'Original synthetic calculation request');f.review(CLEAN);
 const post=await runReviewRun([sub,'--base','main','--request-file',f.requestFile],f.deps);
 assert.equal(post.exitCode,0,post.stdout);assert.match(f.launches().at(-1).input,/lib\/calc\.mjs:2 正規表現/);
});

test('#2348 long cycle warning reaches the entire stdout pipe before the synchronous test',async t=>{
 const f=setup(t,{testCommand:true}),seen=path.join(f.root,'long-cycle-warning-seen');
 const directory=path.join(f.repo,'lib','cycle');fs.mkdirSync(directory);
 const names=Array.from({length:768},(_,n)=>`${String(n).padStart(4,'0')}-${'m'.repeat(190)}.mjs`);
 for(const [n,name] of names.entries())fs.writeFileSync(path.join(directory,name),`import './${names[(n+1)%names.length]}';\n`);
 const files=names.map(name=>`lib/cycle/${name}`);
 const line=`- ${files[0]} import の循環（この変更で足したimportが載る。直すか、残す理由を書く）：${[...files.map(file=>`${file}:1`),files[0]].join(' → ')}\n`;
 const expected=Buffer.from(line);assert(expected.length>128*1024,'exercise a pipe write larger than an ordinary pipe buffer');
 // The separate test process can pass only after the parent has received every byte of the warning, including its tail.
 fs.writeFileSync(path.join(f.root,'project-test.mjs'),`import fs from 'node:fs';\nconst seen=${JSON.stringify(seen)};\nfor(const deadline=Date.now()+${WAIT_BOUND_MS};Date.now()<deadline&&!fs.existsSync(seen);)await new Promise(resolve=>setTimeout(resolve,10));\nconst ok=fs.existsSync(seen);console.log('ℹ tests 1');console.log('ℹ pass '+(ok?1:0));console.log('ℹ fail '+(ok?0:1));process.exit(ok?0:1);\n`);
 const child=spawn(process.execPath,[CLI,'review-run',f.repo,'--base','main','--host','claude','--pre-commit'],{cwd:f.repo,stdio:['ignore','pipe','pipe']});
 const output=await new Promise((resolve,reject)=>{
  const chunks=[];let stdout=Buffer.alloc(0),stderr='',paused=false;child.stderr.setEncoding('utf8');
  child.stdout.on('data',chunk=>{
   chunks.push(chunk);stdout=Buffer.concat(chunks);
   if(!paused){paused=true;child.stdout.pause();setTimeout(()=>child.stdout.resume(),50);}
   if(stdout.includes(expected)&&!fs.existsSync(seen))fs.writeFileSync(seen,'complete');
  });
  child.stderr.on('data',chunk=>stderr+=chunk);child.on('error',reject);child.on('close',code=>resolve({code,stdout,stderr}));
 });
 assert.equal(output.code,0,output.stdout.toString().slice(-2000)+output.stderr);assert(fs.existsSync(seen));
 const at=output.stdout.indexOf(expected);assert(at>=0,'the exact full warning bytes reached the pipe');
 assert.equal(output.stdout.indexOf(expected,at+expected.length),-1,'the streamed warning is not repeated');
});

test('#2348 pre-commit awaits an asynchronous warning emitter and retains warnings on emitter failure',async t=>{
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
});

test('#2348 re-check warning snapshots bind the immediate review, compare only full complete observations, and use the correction HEAD',async t=>{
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
});

test('#2326: --pre-commit refuses the default branch, the base\'s branch and a detached HEAD before the test',async t=>{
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
});

test('#2326: after a review with a Medium open, the next command is the chain with git -C and a message file',async t=>{
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 fs.writeFileSync(path.join(f.repo,'src/api/route.mjs'),'export const route=2;\n');
 const r=await runChain(chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)}`}),f.deps,{msg:'fix: x'});
 assert.equal(r.exitCode,0,r.stdout);
 const q=shellArg(f.repo);
 assert.equal(r.stdout.split('\n').at(-1),`ASC review-run: 未解決: M1。完了ではない。次の1つ: node /pkg/bin/asc-v05.mjs review-run ${q} --pre-commit && git -C ${q} add -A && git -C ${q} commit -F '${MESSAGE_PLACEHOLDER}' && node /pkg/bin/asc-v05.mjs review-run ${q}`);
});

test('--pre-commit chain: a failing test or a test that changes the tree ends the chain before the commit',async t=>{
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
});

// The test before the commit is the one the committed path runs: none for a docs-only change (light), and a change to
// code (normal since #2179 re-check M3) runs its declared test once (the review takes the run on the same tree).
test('--pre-commit chain: a light docs-only change needs and runs no test; a change to code runs its declared test once and is reviewed; a docs-only change that goes normal is tested before its commit',async t=>{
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
});

test('--pre-commit: without a test to run it stops; with nothing to commit it stops too (an open Medium: the edit failed; else the review without a commit is named)',async t=>{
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
});

// #2179 (merge of feature/2179-review-run-commit into #2313): the commit is printed in one form only (commitChain), and
// a route a later call refuses is never printed.
test('splitChain splits a printed chain at && outside quotes only (CodeRabbit on 3fc827db8)',()=>{
 assert.deepEqual(splitChain("node /c.mjs review-run '/t/a && b' --pre-commit && git add -A && git commit -m '<msg>'"),["node /c.mjs review-run '/t/a && b' --pre-commit",'git add -A',"git commit -m '<msg>'"]);
 assert.deepEqual(splitChain("node /c.mjs review-run '/t/it'\\''s && x' && git add -A"),["node /c.mjs review-run '/t/it'\\''s && x'",'git add -A']);
});

test('one form of the commit: every printed commit command is commitChain (or the risk-check route of another Host), its git bound to the worktree with -C (#2326)',async()=>{
 const {commitChain}=await import('../src/guidance-section.mjs');
 const dir=fileURLToPath(new URL('../src/',import.meta.url));
 const code=file=>fs.readFileSync(path.join(dir,file),'utf8').split('\n').filter(line=>!/^\s*(?:\/\/|\*|\/\*\*)/.test(line));
 const sites=[];
 for(const file of fs.readdirSync(dir).filter(n=>n.endsWith('.mjs')))for(const line of code(file)){
  // #2326: no chain prints a git add or commit without -C after --pre-commit (it would act on the shell's checkout).
  assert.doesNotMatch(line,/--pre-commit && git (?:add|commit)\b/,`${file}: a git add or commit without -C after --pre-commit`);
  if(/&& git -C \S+ commit -F/.test(line))sites.push(file);
 }
 assert.deepEqual(sites.sort(),['edit-context.mjs','review-run.mjs','review-run.mjs'],'the shape in review-run (usage, COMMIT_CHAIN_SHAPE) and the refusal of the hook (commitChainDecision); commitChain is checked below');
 const shape=/const COMMIT_CHAIN_SHAPE="([^"]+)"/.exec(fs.readFileSync(path.join(dir,'review-run.mjs'),'utf8'))[1];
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
});

test('no refused route is printed: with a Medium open, no printed command carries --restart or --commit, and the fix is the chain',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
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
});

// --- CodeRabbit 5th on cddaf73c3 ---
const unreadableSkip=process.platform==='win32'||process.getuid?.()===0;
test('CodeRabbit 5th (review-run:108): a run that cannot be read is a broken record, not an empty run',{skip:unreadableSkip&&'permissions are not enforced here'},async t=>{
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
});

test('CodeRabbit 5th (review-run:165): a re-check whose earlier link was lost is not shown again as submittable',async t=>{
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
});

test('CodeRabbit 5th (review-run:593): --restart --pre-commit after a record runs the test of the full review before the commit, also for a docs-only change',async t=>{
 const f=setup(t,{testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 git(f.repo,'reset','-q','--hard','main');fs.writeFileSync(path.join(f.repo,'README.md'),'# r\n'+'line\n'.repeat(60));git(f.repo,'commit','-qam','docs: long');
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);assert.equal(f.launches().length,1);
 // Back to a small docs change (light by itself), with the base's declared test failing now.
 git(f.repo,'reset','-q','--hard','main');fs.writeFileSync(path.join(f.repo,'README.md'),'# r\n\nmore\n');f.failTests(true);
 const head=git(f.repo,'rev-parse','HEAD'),runs=f.testRuns();
 const pre=await runReviewRun([f.repo,'--base','main','--restart','--request-file',f.requestFile,'--pre-commit'],{...f.deps,cwd:f.repo});
 assert.equal(pre.exitCode,2,pre.stdout);assert.match(pre.stdout,/失敗した/,pre.stdout);assert.equal(f.testRuns(),runs+1,'the test ran before the commit');
 assert.match(pre.stdout,/commitしていない。Reviewerを起動していない。落ちたtest/);assert.equal(git(f.repo,'rev-parse','HEAD'),head,'no commit');
 // (A docs-only change without a record still skips it: the light docs-only case of the --pre-commit chain test above.)
});

test('CodeRabbit 5th (asc-v05:289): a light verdict whose record cannot be written stays light and says so on stderr',{skip:unreadableSkip&&'permissions are not enforced here'},async t=>{
 const f=setup(t,{file:'docs/guide.md',text:'# guide\n'});
 const state=stateOf(f);fs.mkdirSync(state,{recursive:true});fs.chmodSync(state,0o500);
 try{
 const result=await f.run([]);
 assert.equal(result.exitCode,0,result.stdout);assert.match(result.stdout,/^ASC risk-check: path=light/);
 assert.match(result.stderr,/判定はlight（独立レビュー不要）のまま。ただし終了時のhookが読む記録（.*light\.json）を書けなかった/);
 const cli=spawnSync(process.execPath,[CLI,'risk-check',f.repo,'--base','main'],{encoding:'utf8'});
 assert.equal(cli.status,0,cli.stderr);assert.match(cli.stdout,/path=light/);assert.match(cli.stderr,/終了時のhookが読む記録（.*light\.json）を書けなかった/);
 }finally{fs.chmodSync(state,0o700);}
 const ok=spawnSync(process.execPath,[CLI,'risk-check',f.repo,'--base','main'],{encoding:'utf8'});
 assert.doesNotMatch(ok.stderr,/書けなかった/);assert(fs.existsSync(path.join(state,LIGHT_FILE)));
});

test('CodeRabbit 5th (host-session:877): a review started with --host claude keeps it in every command of the chain',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile,'--host','claude']);assert.equal(first.exitCode,0,first.stdout);
 const lines=first.stdout.split('\n'),fix=lines.at(-1),dispute=lines.find(l=>l.includes('成立しない'));
 for(const line of [fix,dispute]){const calls=chainOf(line).filter(p=>p.startsWith('node '));assert.equal(calls.length,2,line);for(const call of calls)assert(shellWords(call).includes('--host'),line);}
 const result=fs.readFileSync(path.join(stateOf(f),'001','review','result.txt'),'utf8'),note=result.split('\n').find(l=>l.startsWith('ASCの是正'));
 const calls=chainOf(note).filter(p=>p.startsWith('node '));assert.equal(calls.length,2,note);for(const call of calls)assert(call.includes(' --host claude'),note);
 // Without --host the commands have none (inside Claude Code it is not needed).
 const g=setup(t);fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);
 assert(!(await g.run(['--request-file',g.requestFile])).stdout.includes('--host'));
});

test('CodeRabbit 5th (review-run:1173): a --test-command a re-check adopted runs before the next re-check, the first binding unchanged',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile,'--no-test','testが無い'])).exitCode,0);
 fs.mkdirSync(path.join(f.repo,'test'),{recursive:true});fs.writeFileSync(path.join(f.repo,'test/calc.test.mjs'),'// add keeps numbers\n');
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix with a test');
 const r1=await runReviewRun([f.repo,'--test-command',f.given],f.deps);assert.equal(r1.exitCode,0,r1.stdout);assert.equal(f.launches().length,2);
 const runs=f.testRuns();
 // The printed fix (no --test-command): the adopted command runs before the commit, and the re-check launches.
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b)+0;\n');
 f.review('## ASC findings\n- M1: resolved\n- L1: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const r2=await runChain(r1.stdout.split('\n').at(-1),f.deps);
 assert.equal(r2.exitCode,0,r2.stdout);assert.equal(f.testRuns(),runs+1,'the adopted test ran once');assert.equal(f.launches().length,3);
 const binding=JSON.parse(fs.readFileSync(path.join(stateOf(f),'001','binding.json'),'utf8'));
 assert.equal(binding.test,null,'the first binding is not changed');
});

test('CodeRabbit 5th (merge-check:266): the record of earlier reviews is read only from the worktree the first review ran in',async t=>{
 const {openRecord}=await import('../src/merge-check.mjs');
 const f=setup(t),wt=path.join(f.repo,'.worktrees','x'),moved=path.join(f.root,'moved');
 git(f.repo,'worktree','add','-q','-b','x',wt);
 const gitDir=fs.realpathSync(git(wt,'rev-parse','--absolute-git-dir'));
 const statuses=[[{gitDir}],[{outputDir:path.join(gitDir,'asc-review','001','review')}]];
 for(const s of statuses)assert.equal(openRecord([wt],s),null,'the same worktree: its record is read (nothing open)');
 assert.equal(openRecord([wt],[{outputDir:path.join(f.root,'elsewhere','review')}]),null,'an output directory elsewhere names no Git directory: as before');
 // Moved away, and an empty directory left at its path inside the parent: Git gives the parent's Git directory.
 git(f.repo,'worktree','move',wt,moved);fs.mkdirSync(wt,{recursive:true});
 assert.notEqual(fs.realpathSync(git(wt,'rev-parse','--absolute-git-dir')),gitDir);
 for(const s of statuses)assert.throws(()=>openRecord([wt],s),/is now the worktree of .*, not of .* where the first review ran \(the reviewed worktree was moved or replaced\)/);
});

test('CodeRabbit 5th (host-session:1142): review-run asks host-session for a clean tree at the HEAD it verified',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const seen=[];
 const r=await f.run(['--request-file',f.requestFile],{runHostSession:options=>{seen.push(options);return f.deps.runHostSession(options);}});
 assert.equal(r.exitCode,0,r.stdout);assert.equal(seen.length,1);
 assert.equal(seen[0].expectClean,true);assert.equal(seen[0].expectHead,git(f.repo,'rev-parse','HEAD'));
});

// #2313 (CodeRabbit 4th on 4098d42f9, review-run:177, in the shape of the record since 89b165340): two re-checks of the
// same review in one worktree's record. The newer one is clean, the older one left a Medium: the chain is not read from
// the newer one alone ("nothing open"); openChain, the launch of a new first review and merge-check stop on it.
test('#2313 (CR4 review-run:177): two re-checks of the same review, the older leaving a Medium and the newer clean: openChain, the launch and merge-check stop',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 f.review(INITIAL);await f.run(['--request-file',f.requestFile]);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 const first=path.join(stateOf(f),'001','review'),promptFile=path.join(stateOf(f),'001','request.md');
 const recheck=async(n,review)=>{f.review(review);await f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name',`repo 再確認 ${n}`,'--previous-review',first,'--prompt-file',promptFile,'--output-dir',path.join(stateOf(f),n,'review')]));};
 await recheck('002','## ASC findings\n- M1 add ignores strings: resolved\n- M9 Number breaks callers\nASC-REVIEW high=0 medium=1 low=0\n');
 await recheck('003','## ASC findings\n- M1 add ignores strings: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 assert.deepEqual(reviewRuns(stateOf(f)).map(run=>run.state),['ok','ok','ok'],'both re-checks completed');
 assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_AMBIGUOUS'&&/2 re-checks of the same review/.test(error.message));
 // (CodeRabbit on 3fc827db8, merge-check:277) The state directory a caller found is the one read; a caller that knows
 // the target is in Git gets a stop, not "nothing open", when the Git query fails.
 const away=path.join(f.root,'not-git');fs.mkdirSync(away);
 assert.throws(()=>openChain(away,{stateDir:stateOf(f)}),error=>error.code==='ASC_CHAIN_UNREADABLE'&&/Git common directory/.test(error.message));
 assert.equal(openChain(away),null,'not in Git and not required: no record');
 assert.throws(()=>openChain(away,{required:true}),error=>error.code==='ASC_CHAIN_UNREADABLE');
 const launched=f.launches().length;
 await assert.rejects(f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name','repo 新しい初回','--prompt-file',f.requestFile,'--diff-base','main','--output-dir',path.join(f.root,'fresh')])),/2 re-checks of the same review/);
 assert.equal(f.launches().length,launched,'no Reviewer launched');
 const {openRecord}=await import('../src/merge-check.mjs');
 assert.throws(()=>openRecord([f.repo]),/2 re-checks of the same review/);
 // The review-run chain itself does not continue from either one.
 const next=await f.run(['--request-file',f.requestFile]);
 assert.equal(next.exitCode,2,next.stdout);assert.match(next.stdout,/同じレビューへの再確認が2件/);assert.equal(f.launches().length,launched);
 // (PR #2313 initial review part-03 L1) The stop names the way on that the next call takes: move one re-check out, not
 // --restart (host-session's openChain refuses it with ASC_CHAIN_AMBIGUOUS). With --restart it stops the same way.
 for(const args of [['--request-file',f.requestFile],['--request-file',f.requestFile,'--restart']]){
  const r=await f.run(args);
  assert.equal(r.exitCode,2,r.stdout);assert.doesNotMatch(r.stdout,/--restart/,args.join(' '));
  assert.match(r.stdout,/同じレビューへの再確認が2件/);assert.match(r.stdout,/外へ移し/);assert.equal(f.launches().length,launched);
 }
});

test('#2326 (review L3): commitBranchStop names a base other than main, master and the remote\'s default branch',()=>{
 const root=tempDir('asc-2326-l3-'),repo=path.join(root,'r'),g=(...a)=>{const r=spawnSync('git',['-C',repo,...a],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 fs.mkdirSync(repo);g('init','-q','-b','trunk');g('config','user.email','t@example.invalid');g('config','user.name','t');
 fs.writeFileSync(path.join(repo,'a'),'1');g('add','a');g('commit','-q','-m','a');
 for(const b of ['develop','master','work','prod'])g('branch',b);
 g('update-ref','refs/remotes/origin/prod',g('rev-parse','HEAD'));g('symbolic-ref','refs/remotes/origin/HEAD','refs/remotes/origin/prod');
 fs.writeFileSync(path.join(repo,'.git','config'),fs.readFileSync(path.join(repo,'.git','config'),'utf8')+'[remote "origin"]\n\turl = /nowhere\n');
 const at=(branch,base)=>{g('checkout','-q',branch);return commitBranchStop(repo,base);};
 assert.match(at('develop','origin/develop')??'',/branch（develop）/,'the base\'s branch');
 assert.match(at('master','origin/develop')??'',/branch（master）/,'master');
 assert.match(at('prod','origin/develop')??'',/branch（prod）/,'the remote\'s default branch');
 assert.equal(at('work','origin/develop'),null,'a work branch');
 // CodeRabbit on #2335: a tag named like the branch does not hide it (symbolic-ref --short would say heads/master).
 g('tag','master');
 assert.match(at('master','origin/develop')??'',/branch（master）/,'master with a tag of the same name');
 g('branch','origin/develop','refs/heads/master');
 g('update-ref','refs/remotes/origin/develop',g('rev-parse','HEAD'));
 g('symbolic-ref','HEAD','refs/heads/origin/develop');
 assert.match(commitBranchStop(repo,'origin/develop')??'',/branch（origin\/develop）/,'a local branch with a remote-shaped name');
 assert.equal(at('develop','refs/heads/origin/develop'),null);
 const remote='another\u00a0';g('remote','add',remote,'/nowhere');g('update-ref',`refs/remotes/${remote}/develop`,g('rev-parse','HEAD'));
 assert.match(at('develop',`refs/remotes/${remote}/develop`)??'',/branch（develop）/);
});
const claimArgs=hashes=>hashes.flatMap(hash=>['--claim-legacy-review',hash]);
const withoutCarried=entries=>entries.map(entry=>({...entry,status:{...entry.status,review:{...entry.status.review,carried:undefined}}}));
for(const [high,medium,text,marker] of [[0,1,INITIAL,'M1 add ignores strings'],[1,0,'## ASC findings\n- H1 required correction\nASC-REVIEW high=1 medium=0 low=0\n','H1 required correction']])test(`#2324: findings High ${high} Medium ${medium} carry from a different worktree and evidence without them is refused`,async t=>{
 const {openRecord}=await import('../src/merge-check.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(text);
 const first=path.join(f.root,'w1-review');assert.equal((await hostReview(f,f.repo,first)).status,'completed');
 const original=loadReviewStatus([first]);
 // The first worktree leaves the branch; another worktree takes it (one branch is checked out in one worktree at a time).
 git(f.repo,'checkout','-q','--detach');const w2=path.join(f.root,'w2');git(f.repo,'worktree','add','-q',w2,'feature');
 const open=openRecord([w2],[{}],[]);
 assert(open,'the other worktree owes the findings');assert.equal(open.high,high);assert.equal(open.medium,medium);
 assert.deepEqual(open.statusSha256,original.map(entry=>entry.statusSha256));
 f.review(CLEAN);const out=path.join(f.root,'w2-review');
 assert.equal((await hostReview(f,w2,out)).status,'completed');
 assert(f.launches().at(-1).input.includes('## ASC open findings of an earlier review of this work')&&f.launches().at(-1).input.includes(marker));
 const entries=loadReviewStatus([out]),chain=verifyEvidenceChain(entries);assert(chain.ok,chain.reason);
 assert.equal(carriedProblem(chain.initial.items,entries,open),null,'it took them over');
 assert.deepEqual(entries[0].status.review.carried.statusSha256,open.statusSha256);
 assert.match(carriedProblem(withoutCarried(entries),entries,open),new RegExp(`left High ${high} and Medium ${medium} open, and the evidence neither continues that chain nor took those findings over`));
 assert.equal(openRecord([w2],entries.map(entry=>entry.status),[]),null,'the clean review that carried it resolved it');
});
test('#2340: surviving worktree review remains owed when the shared ledger is lost',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=path.join(stateOf(f),'001','review');assert.equal((await hostReview(f,f.repo,first)).status,'completed');
 git(f.repo,'checkout','-q','--detach');const w2=path.join(f.root,'w2');git(f.repo,'worktree','add','-q',w2,'feature');
 fs.rmSync(path.join(f.repo,'.git','asc-review-open'),{recursive:true,force:true});
 fs.rmSync(path.join(f.repo,'.git','asc-review-expected'),{recursive:true,force:true});
 assert.equal(openChain(w2)?.medium,1);
});
test('#2324: given a Medium left in an output directory outside the record, when that directory is gone, then it is still owed and carried, not resolved',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const prior=path.join(f.root,'prior-clean');assert.equal((await hostReview(f,f.repo,prior)).status,'completed');
 const oldPass=loadReviewStatus([prior]);f.review(INITIAL);
 const ext=path.join(f.root,'outside','first');
 assert.equal((await hostReview(f,f.repo,ext)).status,'completed');
 assert.equal(openChain(f.repo)?.medium,1,'the review outside the record is owed');
 const stopped=await f.run(['--request-file',f.requestFile,'--restart']);
 assert.equal(stopped.exitCode,2);assert.match(stopped.stdout,/--restartを受け付けない/);
 fs.rmSync(ext,{recursive:true,force:true});
 const open=openChain(f.repo);assert.equal(open?.medium,1,'a lost output directory is not a resolution');assert.match(open.results.join('\n'),/M1 add ignores strings/);
 f.review(CLEAN);const out=path.join(f.root,'outside','second');
 assert.equal((await hostReview(f,f.repo,out)).status,'completed');
 assert.match(f.launches().at(-1).input,CARRY_SECTION,'carried from the record of the branch');
 const entries=loadReviewStatus([out]);
 assert.deepEqual(entries[0].status.review.carried.statusSha256,open.statusSha256);
 assert.equal(carriedProblem(verifyEvidenceChain(entries).initial.items,entries,open),null);
 assert.equal(openChain(f.repo),null);
 // If the successor proof is lost, the prior record remains available and older evidence cannot bypass it.
 fs.rmSync(out,{recursive:true,force:true});
 assert.deepEqual(openChain(f.repo).statusSha256,open.statusSha256);
 assert.match(carriedProblem(oldPass,oldPass,openChain(f.repo)),/left High 0 and Medium 1 open/);
});
test('#2340: a path-limited review preserves previous findings until a review covers the whole change',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 f.commit('lib/other.mjs','export const other=1;\n');
 f.review(INITIAL);
 assert.equal((await hostReview(f,f.repo,path.join(f.root,'first'))).status,'completed');
 const owed=openChain(f.repo).statusSha256;
 f.review(CLEAN);
 const limited=path.join(f.root,'limited');
 const options=sessionOptions(['claude',f.repo,'--name','repo 初回','--prompt-file',f.requestFile,'--diff-base','main','--diff-path','lib/other.mjs','--output-dir',limited]);
 assert.equal((await f.deps.runHostSession(options)).status,'completed');
 assert.equal(verifyEvidenceChain(loadReviewStatus([limited])).ok,false);
 assert.deepEqual(openChain(f.repo).statusSha256,owed);
 const empty=path.join(f.root,'empty');
 const emptyOptions=sessionOptions(['claude',f.repo,'--name','repo 初回','--prompt-file',f.requestFile,'--diff-base','HEAD','--output-dir',empty]);
 assert.equal((await f.deps.runHostSession(emptyOptions)).status,'completed');
 assert.deepEqual(openChain(f.repo).statusSha256,owed);
 assert.equal((await hostReview(f,f.repo,path.join(f.root,'whole'))).status,'completed');
 assert.equal(openChain(f.repo),null);
});
test('#2340 H6 and H12: all local split parts must agree before branch filtering or resolving a predecessor',async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'original');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 const output=path.join(stateOf(f),'001','review'),entries=loadReviewStatus([output]);assert(entries.length>1);
 const head=git(f.repo,'rev-parse','HEAD'),common=path.dirname(stateOf(f));
 const original=entries.map(entry=>fs.readFileSync(entry.file,'utf8'));
 // Complete a real re-check before altering old evidence, to exercise verifiedLinks as well as run selection.
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');f.review(RESOLVED_ALL);
 assert.equal((await f.run([])).exitCode,0);
 const successor=statusFile(f,'002'),successorText=fs.readFileSync(successor,'utf8');
 fs.rmSync(path.join(common,'asc-review-open'),{recursive:true,force:true});fs.rmSync(path.join(common,'asc-review-expected'),{recursive:true,force:true});
 assert.equal(openChain(f.repo),null,'consistent predecessor and recheck remain resolved');
 const {ledgerBranchDir}=await import('../src/review-ledger.mjs'),retiredIndex=path.join(output,'split.json'),retiredBytes=fs.readFileSync(retiredIndex),list=fs.readdirSync;let removed=false;
 const duringAggregation=t.mock.method(fs,'readdirSync',(dir,...args)=>{
  if(!removed&&String(dir)===ledgerBranchDir(common,'feature')){removed=true;fs.unlinkSync(retiredIndex);}
  return list(dir,...args);
 });
 // #2389: the change is read again (the whole judgement) and answered from the record as it is now: the parts still owe.
 try{assert(openChain(f.repo)?.entries?.length,'a split index lost during the judgement is not read as resolved');assert.equal(removed,true);}
 finally{duringAggregation.mock.restore();fs.writeFileSync(retiredIndex,retiredBytes);}
 assert.equal(openChain(f.repo),null,'stable legacy chain remains resolved after restoring its split evidence');
 // A legacy split has no persisted plan recording the original named branch.
 // First part belongs elsewhere, while the remaining parts owe findings to feature.
 const planFile=path.join(output,'split-plan.json'),planText=fs.readFileSync(planFile,'utf8');fs.rmSync(planFile);
 const indexFile=path.join(output,'split.json'),indexText=fs.readFileSync(indexFile,'utf8'),legacyIndex=JSON.parse(indexText);delete legacyIndex.split.planSchema;fs.writeFileSync(indexFile,JSON.stringify(legacyIndex));
 const legacy=entries.map(entry=>{const status=structuredClone(entry.status);delete status.diff.split.planSchema;return status;});
 for(const [index,entry] of entries.entries())fs.writeFileSync(entry.file,JSON.stringify({...legacy[index],branch:null,detachedBranches:[index?'feature':'other']}));
 assert.equal(reviewRuns(stateOf(f))[0].state,'broken');
 assert.throws(()=>openChain(f.repo,{head,branches:['feature']}),error=>error.code==='ASC_CHAIN_BROKEN');
 for(const [index,entry] of entries.entries())fs.writeFileSync(entry.file,JSON.stringify({...legacy[index],branch:null,detachedBranches:index?['feature','other']:['other','feature']}));
 assert.equal(reviewRuns(stateOf(f))[0].state,'ok','association order does not matter in a legacy record');
 assert.equal(openChain(f.repo,{head,branches:['feature']})?.medium,entries.length,'consistent detached parts remain owed');
 fs.writeFileSync(planFile,JSON.stringify({...JSON.parse(planText),branch:null,detachedBranches:['feature','other']}));
 assert.equal(reviewRuns(stateOf(f))[0].state,'ok','association order does not matter against a consistent persisted plan');
 fs.writeFileSync(planFile,planText);assert.equal(reviewRuns(stateOf(f))[0].state,'broken','the original named-branch plan contradicts a detached record');
 for(const [index,entry] of entries.entries())fs.writeFileSync(entry.file,original[index]);fs.writeFileSync(indexFile,indexText);
 const wrong=JSON.parse(original.at(-1));wrong.diff.mergeBase='9'.repeat(40);fs.writeFileSync(entries.at(-1).file,JSON.stringify(wrong));
 // Even when a later re-check names the altered statuses by their exact actual hashes, its inconsistent
  // initial scope cannot prove that those earlier findings have been resolved.
 const altered=entries.map(entry=>({...entry,statusSha256:sha256(fs.readFileSync(entry.file,'utf8'))})),later=JSON.parse(successorText);
 later.review.previous=later.review.previous.map(link=>({...link,statusSha256:altered.find(entry=>path.dirname(entry.file)===link.outputDir).statusSha256}));
 fs.writeFileSync(successor,JSON.stringify(later));
 assert.equal(verifyEvidenceChain([...loadReviewStatus([output]),...loadReviewStatus([successor])]).ok,false);
 assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_BROKEN');
 for(const [index,entry] of entries.entries())fs.writeFileSync(entry.file,original[index]);fs.writeFileSync(successor,successorText);
 assert.equal(openChain(f.repo),null,'restoring consistent scope restores verified chain resolution');
});
test('#2340: a review resolved in another worktree stays resolved when the branch returns',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 f.review(INITIAL);
 const first=path.join(reviewStateDir(f.repo),'001','review');
 assert.equal((await hostReview(f,f.repo,first)).status,'completed');
 assert.equal(openChain(f.repo)?.medium,1);
 git(f.repo,'checkout','-q','--detach');
 const w2=path.join(f.root,'w2');
 git(f.repo,'worktree','add','-q',w2,'feature');
 f.review(CLEAN);
 assert.equal((await hostReview(f,w2,path.join(f.root,'clean'))).status,'completed');
 git(f.repo,'worktree','remove',w2);
 git(f.repo,'checkout','-q','feature');
 assert.equal(openChain(f.repo),null);
 const next=await f.run(['--request-file',f.requestFile]);
 assert.doesNotMatch(next.stdout,/前回レビュー済み/);
});
test('#2340: a valid older linked chain resolves its predecessor without inferring branch ownership',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 const a=path.join(stateOf(f),'001','review','status.json'),b=path.join(stateOf(f),'002','review','status.json');
 const first=JSON.parse(fs.readFileSync(a,'utf8')),second=JSON.parse(fs.readFileSync(b,'utf8'));
 delete first.branch;delete first.reviewLedger;delete second.branch;delete second.reviewLedger;
 fs.writeFileSync(a,JSON.stringify(first)+'\n');
 second.review.previous[0].statusSha256=loadReviewStatus([a])[0].statusSha256;
 fs.writeFileSync(b,JSON.stringify(second)+'\n');
 const common=path.dirname(stateOf(f));fs.rmSync(path.join(common,'asc-review-open'),{recursive:true,force:true});fs.rmSync(path.join(common,'asc-review-expected'),{recursive:true,force:true});
 assert.equal(verifyEvidenceChain(loadReviewStatus([a,b])).ok,true);
 assert.equal(openChain(f.repo),null);
});
test('#2340 H6/H12: adjacent local retirement requires actual repository ownership and a clean tree',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');f.review(RESOLVED_ALL);
 assert.equal((await f.run([])).exitCode,0);
 const firstFile=statusFile(f,'001'),lastFile=statusFile(f,'002'),first=JSON.parse(fs.readFileSync(firstFile,'utf8')),last=JSON.parse(fs.readFileSync(lastFile,'utf8'));
 delete first.reviewLedger;delete last.reviewLedger;
 fs.writeFileSync(firstFile,JSON.stringify(first)+'\n');last.review.previous[0].statusSha256=loadReviewStatus([firstFile])[0].statusSha256;
 const common=path.dirname(stateOf(f));for(const name of ['asc-review-open','asc-review-expected'])fs.rmSync(path.join(common,name),{recursive:true,force:true});
 fs.writeFileSync(lastFile,JSON.stringify(last)+'\n');assert.equal(openChain(f.repo),null);
 const unrelated=setup(t);
 for(const corrupted of [{...last,targetDirectory:unrelated.repo},{...last,review:{...last.review,worktree:{...last.review.worktree,untracked:1}}}]){
  fs.writeFileSync(lastFile,JSON.stringify(corrupted)+'\n');
  assert.equal(openChain(f.repo)?.medium,1,'invalid successor does not retire the earlier local findings');
 }
 fs.writeFileSync(lastFile,JSON.stringify(last)+'\n');assert.equal(openChain(f.repo),null);
});
test('#2340 H11: a verified legacy chain with an external intermediate resolves every earlier review',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+b;\n','partial fix');
 f.review('## ASC findings\n- M1 add ignores strings: unresolved\n- L1 naming: resolved\nASC-REVIEW high=0 medium=1 low=0\n');
 assert.equal((await f.run([])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 assert.equal((await f.run([])).exitCode,0);
 const first=statusFile(f,'001'),external=path.join(f.root,'external-recheck'),last=statusFile(f,'003');
 fs.renameSync(path.dirname(statusFile(f,'002')),external);
 const middle=path.join(external,'status.json'),legacy=file=>{const status=JSON.parse(fs.readFileSync(file,'utf8'));delete status.reviewLedger;return status;};
 const a=legacy(first),b=legacy(middle),c=legacy(last);
 fs.writeFileSync(first,JSON.stringify(a)+'\n');
 b.outputDir=external;b.review.previous[0].statusSha256=loadReviewStatus([first])[0].statusSha256;
 fs.writeFileSync(middle,JSON.stringify(b)+'\n');
 c.review.previous[0].outputDir=external;c.review.previous[0].statusSha256=loadReviewStatus([middle])[0].statusSha256;
 fs.writeFileSync(last,JSON.stringify(c)+'\n');
 const common=path.dirname(stateOf(f));for(const name of ['asc-review-open','asc-review-expected'])fs.rmSync(path.join(common,name),{recursive:true,force:true});
 assert.equal(verifyEvidenceChain(loadReviewStatus([first,middle,last])).ok,true);
 assert.equal(openChain(f.repo),null);
 const launches=f.launches().length;
 const ordinary=await f.run([]);assert.equal(ordinary.exitCode,0,ordinary.stdout);assert.equal(f.launches().length,launches);
 fs.writeFileSync(middle,JSON.stringify({...b,name:'altered evidence'})+'\n');
 assert.equal(openChain(f.repo)?.medium,1,'a broken intermediate does not settle the earlier review');
 const rejected=await f.run([]);assert.equal(rejected.exitCode,2,rejected.stdout);assert.equal(f.launches().length,launches);
 fs.writeFileSync(middle,JSON.stringify(b)+'\n');
 f.review(CLEAN);const restarted=await f.run(['--request-file',f.requestFile,'--restart']);
 assert.equal(restarted.exitCode,0,restarted.stdout);assert.equal(f.launches().length,launches+1);
});
test('#2340 H15: explicitly claimed legacy status retains its original bytes and branch debt',async t=>{
 const {ledgerBranchDir}=await import('../src/review-ledger.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=path.join(stateOf(f),'001','review');assert.equal((await hostReview(f,f.repo,first)).status,'completed');
 const file=path.join(first,'status.json'),status=JSON.parse(fs.readFileSync(file,'utf8'));
 delete status.reviewLedger;delete status.branch;const original=JSON.stringify(status)+'\n';fs.writeFileSync(file,original);
 const common=path.dirname(stateOf(f)),ledger=ledgerBranchDir(common,'feature');
 fs.rmSync(ledger,{recursive:true});fs.rmSync(path.join(common,'asc-review-expected',path.basename(ledger)),{recursive:true});
 const hash=sha256(original);
 assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_UNREADABLE');
 const launches=f.launches().length;await assert.rejects(hostReview(f,f.repo,path.join(f.root,'invalid'),'repo 初回',claimArgs(['a'.repeat(64)])));assert.equal(f.launches().length,launches);
 await assert.rejects(hostReview(f,f.repo,path.join(f.root,'malformed'),'repo 初回',claimArgs(['bad'])));assert.equal(f.launches().length,launches);
 f.review(CLEAN);const replacement=path.join(f.root,'replacement');
 assert.equal((await hostReview(f,f.repo,replacement,'repo 初回',claimArgs([hash]))).status,'completed');
 assert.deepEqual(loadReviewStatus([replacement])[0].status.review.carried.statusSha256,[hash]);assert.match(f.launches().at(-1).input,CARRY_SECTION);
 assert.equal(openChain(f.repo),null);assert.equal(fs.readFileSync(file,'utf8'),original);
});
test('#2340 H15: explicitly claiming a valid branchless recheck preserves the entire legacy chain',async t=>{
 const {legacyReviewClaim,ledgerBranchDir}=await import('../src/review-ledger.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+b;\n');assert.equal((await f.run([])).exitCode,0);
 const firstFile=statusFile(f,'001'),lastFile=statusFile(f,'002'),first=JSON.parse(fs.readFileSync(firstFile,'utf8')),last=JSON.parse(fs.readFileSync(lastFile,'utf8'));
 delete first.reviewLedger;delete first.branch;delete last.reviewLedger;delete last.branch;
 fs.writeFileSync(firstFile,JSON.stringify(first)+'\n');last.review.previous[0].statusSha256=loadReviewStatus([firstFile])[0].statusSha256;
 const bytes=JSON.stringify(last)+'\n';fs.writeFileSync(lastFile,bytes);
 const common=path.dirname(stateOf(f));for(const name of ['asc-review-open','asc-review-expected'])fs.rmSync(path.join(common,name),{recursive:true,force:true});
 assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_UNREADABLE');
 const firstHash=sha256(fs.readFileSync(firstFile)),broken={...last,review:{...last.review,previous:[{...last.review.previous[0],outputDir:path.join(f.root,'lost-predecessor')}]}},brokenBytes=JSON.stringify(broken)+'\n';
 fs.writeFileSync(lastFile,brokenBytes);
 assert.throws(()=>openChain(f.repo,{legacyClaims:[firstHash,sha256(brokenBytes)]}),error=>error.code==='ASC_CHAIN_UNREADABLE');
 assert.equal(legacyReviewClaim(f.repo,firstHash),null,'a rejected group must not publish its valid first claim');assert.equal(fs.existsSync(ledgerBranchDir(common,'feature')),false);
 fs.writeFileSync(lastFile,bytes);
 f.review(CLEAN);const replacement=path.join(f.root,'replacement');
 assert.equal((await hostReview(f,f.repo,replacement,'repo 初回',claimArgs([sha256(bytes)]))).status,'completed');
 assert.deepEqual(loadReviewStatus([replacement])[0].status.review.carried.statusSha256,[sha256(bytes)]);assert.equal(fs.readFileSync(lastFile,'utf8'),bytes);assert.equal(openChain(f.repo),null);
});
test('#2340 H15: a branchless recheck of manual initial parts can be assigned through all exact links',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.commit('lib/extra.mjs','export const extra=1;\n');
 const firstDirs=['lib/calc.mjs','lib/extra.mjs'].map((_,i)=>path.join(f.root,`manual-${i}`));
 for(const [i,file] of ['lib/calc.mjs','lib/extra.mjs'].entries()){
  f.review(i===0?CLEAN:INITIAL);const state=await f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name','repo 初回','--prompt-file',f.requestFile,'--diff-base','main','--diff-path',file,'--output-dir',firstDirs[i]]));assert.equal(state.status,'completed',JSON.stringify(state.failure));
 }
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+b;\n');f.review(INITIAL);
 const terminal=path.join(stateOf(f),'001','review');const state=await f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name','repo 再確認','--prompt-file',f.requestFile,'--previous-review',firstDirs[0],'--previous-review',firstDirs[1],'--output-dir',terminal]));assert.equal(state.status,'completed',JSON.stringify(state.failure));
 const firstFiles=firstDirs.map(dir=>path.join(dir,'status.json')),lastFile=path.join(terminal,'status.json');
 for(const file of firstFiles){const status=JSON.parse(fs.readFileSync(file,'utf8'));delete status.branch;delete status.reviewLedger;fs.writeFileSync(file,JSON.stringify(status)+'\n');}
 const last=JSON.parse(fs.readFileSync(lastFile,'utf8'));delete last.branch;delete last.reviewLedger;
 for(const link of last.review.previous)link.statusSha256=sha256(fs.readFileSync(path.join(link.outputDir,'status.json'),'utf8'));
 const bytes=JSON.stringify(last)+'\n';fs.writeFileSync(lastFile,bytes);
 const common=path.dirname(stateOf(f));for(const name of ['asc-review-open','asc-review-expected'])fs.rmSync(path.join(common,name),{recursive:true,force:true});
 assert.deepEqual(chainStatusFiles({outputDir:terminal}),[...firstFiles,lastFile].map(file=>fs.realpathSync(file)));
 assert.equal(verifyEvidenceChain(loadReviewStatus([...firstFiles,lastFile]),{allowOpenLast:true}).ok,true);
 assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_UNREADABLE');
 f.review(CLEAN);const replacement=path.join(f.root,'replacement');
 assert.equal((await hostReview(f,f.repo,replacement,'repo 初回',claimArgs([sha256(bytes)]))).status,'completed');
 assert.deepEqual(loadReviewStatus([replacement])[0].status.review.carried.statusSha256,[sha256(bytes)]);assert.equal(openChain(f.repo),null);assert.equal(fs.readFileSync(lastFile,'utf8'),bytes);
});
test('#2340 H15: explicitly claimed partial legacy recheck keeps its valid predecessor and open part hashes',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 for(const name of ['a','b','c','d','e'])f.commit(`lib/${name}.mjs`,SPLIT_LINES(name,60));
 const flaky=path.join(f.root,'claude-flaky'),source=fs.readFileSync(path.join(f.root,'claude.mjs'),'utf8');
 writeNodeExecutable(flaky,source.replace(" fs.appendFileSync("," if(input.includes('export const b0=')){process.exit(1);}\n fs.appendFileSync("),0o700);
 const result=await f.run([],{runHostSession:options=>runHostSession({...options,executable:flaky,diffMaxBytes:12000})});assert.equal(result.exitCode,2,result.stdout);
 const firstFile=statusFile(f,'001'),first=JSON.parse(fs.readFileSync(firstFile,'utf8'));delete first.branch;delete first.reviewLedger;fs.writeFileSync(firstFile,JSON.stringify(first)+'\n');
 const firstHash=loadReviewStatus([firstFile])[0].statusSha256,root=path.join(stateOf(f),'002','review'),parts=loadReviewStatus([root],{allowIncompleteSplit:true});
 const hashes=[firstHash];for(const entry of parts){if(!entry.status)continue;const status=entry.status;delete status.branch;delete status.reviewLedger;delete status.diff.split.planSchema;status.review.previous[0].statusSha256=firstHash;
  const bytes=JSON.stringify(status)+'\n';fs.writeFileSync(entry.file,bytes);if(status.status==='completed')hashes.push(sha256(bytes));}
 assert(hashes.length>1);const common=path.dirname(stateOf(f));for(const name of ['asc-review-open','asc-review-expected'])fs.rmSync(path.join(common,name),{recursive:true,force:true});
 assert.throws(()=>openChain(f.repo,{legacyClaims:hashes}),error=>error.code==='ASC_CHAIN_BROKEN');
 fs.unlinkSync(path.join(root,'split-plan.json'));const indexFile=path.join(root,'split.json'),index=JSON.parse(fs.readFileSync(indexFile,'utf8'));delete index.split.planSchema;fs.writeFileSync(indexFile,JSON.stringify(index)+'\n');
 assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_UNREADABLE');
 const launches=f.launches().length;await assert.rejects(hostReview(f,f.repo,path.join(f.root,'missing'),'repo 初回',claimArgs(hashes.slice(0,-1)),{diffMaxBytes:12000}));assert.equal(f.launches().length,launches);
 f.review(CLEAN);const replacement=path.join(f.root,'replacement');
 assert.equal((await hostReview(f,f.repo,replacement,'repo 初回',claimArgs([...hashes].reverse()),{diffMaxBytes:12000})).status,'completed');
 const proof=loadReviewStatus([replacement]);assert(proof.length>1);for(const entry of proof)assert.deepEqual([...entry.status.review.carried.statusSha256].sort(),[...hashes].sort());assert.equal(openChain(f.repo),null);
});
test('#2340: legacy findings carried into a full review stay resolved when reopening the worktree record',async t=>{
 const {ledgerBranchDir}=await import('../src/review-ledger.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=path.join(reviewStateDir(f.repo),'001','review');
 assert.equal((await hostReview(f,f.repo,first)).status,'completed');
 const file=path.join(first,'status.json'),status=JSON.parse(fs.readFileSync(file,'utf8'));
 delete status.reviewLedger;
 fs.writeFileSync(file,JSON.stringify(status)+'\n');
 const common=path.dirname(reviewStateDir(f.repo)),ledger=ledgerBranchDir(common,'feature');
 fs.rmSync(ledger,{recursive:true});
 fs.rmSync(path.join(common,'asc-review-expected',path.basename(ledger)),{recursive:true});
 for(const branch of [undefined,'',42]){
  fs.writeFileSync(file,JSON.stringify({...status,branch})+'\n');
  assert.throws(()=>openChain(f.repo),e=>e.code===(branch===undefined?'ASC_CHAIN_UNREADABLE':'ASC_CHAIN_BROKEN'));
 }
 fs.writeFileSync(file,JSON.stringify(status)+'\n');
 assert.equal(openChain(f.repo)?.medium,1);
 f.review(CLEAN);
 const successor=path.join(f.root,'new');
 const rename=fs.renameSync;let markerObserved=false;
 try{
  fs.renameSync=function(from,to){
   if(typeof to==='string'&&to.includes('legacy-resolved-v2')&&!markerObserved){
    markerObserved=true;assert.equal(openChain(f.repo)?.medium,1,'the old record remains owed until the marker is published');
   }
   return rename.call(fs,from,to);
  };
  assert.equal((await hostReview(f,f.repo,successor)).status,'completed');
 }finally{fs.renameSync=rename;}
 assert.equal(markerObserved,true);
 assert.equal(openChain(f.repo),null);
 assert.equal((await hostReview(f,f.repo,path.join(reviewStateDir(f.repo),'002','review'))).status,'completed');
 fs.rmSync(successor,{recursive:true,force:true});
 assert.equal(openChain(f.repo)?.medium,1,'a newer clean local review cannot hide a legacy finding whose resolution proof is gone');
 fs.unlinkSync(path.join(first,'result.txt'));
 assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_BROKEN','an unreadable older legacy result cannot disappear behind a new pass');
});
test('#2324: given a split review outside the record with a Medium in each part, then a new first review carries every part, and its clean result resolves it',async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const ext=path.join(f.root,'outside','split');
 const first=await hostReview(f,f.repo,ext);assert.equal(first.status,'completed');const count=first.parts.length;assert(count>1);
 const open=openChain(f.repo);assert.equal(open?.medium,count);assert.equal(open.files.length,count);
 f.review(CLEAN);const out=path.join(f.root,'outside','again');const launched=f.launches().length;
 assert.equal((await hostReview(f,f.repo,out)).status,'completed');
 for(const call of f.launches().slice(launched))assert.match(call.input,CARRY_SECTION,'every part carries them');
 for(const entry of loadReviewStatus([out]))assert.deepEqual([...entry.status.review.carried.statusSha256].sort(),[...open.statusSha256].sort());
 assert.equal(openChain(f.repo),null);
});
test('#2324: a Medium of another branch is not carried, and a review of another branch resolves nothing',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 git(f.repo,'checkout','-qb','other','main');f.commit('lib/other.mjs','export const x=1;\n');f.review(INITIAL);
 assert.equal((await hostReview(f,f.repo,path.join(f.root,'other-review'))).status,'completed');
 assert.equal(openChain(f.repo)?.medium,1,'owed on its own branch');
 git(f.repo,'checkout','-q','feature');
 git(f.repo,'remote','add','origin','https://github.com/o/r.git');
 git(f.repo,'update-ref','refs/remotes/origin/main',git(f.repo,'rev-parse','main'));
 git(f.repo,'branch','--set-upstream-to=origin/main','feature');git(f.repo,'branch','--set-upstream-to=origin/main','other');
 assert.equal(openChain(f.repo),null,'not on another branch');
 f.review(CLEAN);await hostReview(f,f.repo,path.join(f.root,'feature-review'));
 assert.doesNotMatch(f.launches().at(-1).input,/## ASC open findings of an earlier review/);
 git(f.repo,'checkout','-q','other');assert.equal(openChain(f.repo)?.medium,1,'a review of another branch resolves nothing here');
});
// #2340 review M1: a first review taken on a detached HEAD records no branch (status.branch=null) and carries nothing, so
// only the PR's head branch (merge-check's prBranch, from headRefName) reads what a review of that branch left open.
test('#2340: a renamed branch keeps the open findings of its former name',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await hostReview(f,f.repo,path.join(stateOf(f),'001','review'))).status,'completed');
 git(f.repo,'branch','-m','renamed');
 assert.equal(openChain(f.repo)?.medium,1);
 f.review(CLEAN);
 assert.equal((await hostReview(f,f.repo,path.join(f.root,'new-name'))).status,'completed');
 assert.equal(openChain(f.repo),null);
});
test('#2301 M2: review-run continues and replays a Git-verified renamed branch, never an ambiguous reused name',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);const first=loadReviewStatus([statusFile(f,'001')])[0];
 git(f.repo,'branch','-m','renamed');const replayOpen=await f.run([]);assert.equal(replayOpen.exitCode,0,replayOpen.stdout);assert.match(replayOpen.stdout,/前回レビュー済み/);assert.equal(f.launches().length,1);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');f.review(RESOLVED_ALL);const fixed=await f.run([]);assert.equal(fixed.exitCode,0,fixed.stdout);assert.equal(f.launches().length,2);
 const last=loadReviewStatus([statusFile(f,'002')])[0].status;assert.equal(last.review.kind,'remediation');assert.equal(openChain(f.repo),null);assert.equal(last.branch,'renamed');assert.equal(last.review.previous[0].statusSha256,first.statusSha256);
 git(f.repo,'branch','-m','renamed-again');const replay=await f.run([]);assert.equal(replay.exitCode,0,replay.stdout);assert.match(replay.stdout,/前回レビュー済み/);assert.equal(f.launches().length,2);
 git(f.repo,'switch','-qc','unrelated');const other=await f.run([]);assert.equal(other.exitCode,2,other.stdout);assert.doesNotMatch(other.stdout,/前回レビュー済み/);assert.equal(f.launches().length,2);git(f.repo,'switch','-q','renamed-again');
 git(f.repo,'branch','feature');const reused=await f.run([]);assert.equal(reused.exitCode,2,reused.stdout);assert.match(reused.stdout,/previously renamed branch name has been reused/);assert.equal(f.launches().length,2);
});
test('#2340: a finding published during verification stops an unapproved fresh review',async t=>{
 const {recordReview}=await import('../src/review-ledger.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const result=await f.run(['--request-file',f.requestFile],{runVerification:args=>{
  const verified=runVerification(args);
  recordReview({commonDir:path.dirname(reviewStateDir(f.repo)),branch:'feature',review:{dir:'/concurrent',targetHead:git(f.repo,'rev-parse','HEAD'),files:['/concurrent/status.json'],statusSha256:['a'.repeat(64)],high:0,medium:1,results:[INITIAL]}});
  return verified;
 }});
 assert.equal(result.exitCode,2,result.stdout);assert.equal(f.launches().length,0);
 assert.equal(openChain(f.repo)?.medium,1);
});
test('host-session retains an open finding without a verified scope if a predecessor branch alias changes during publication',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs'),{ledgerBranchDir}=await import('../src/review-ledger.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 git(f.repo,'branch','-m','renamed');f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+b;\n');assert.equal((await f.run([])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');const head=git(f.repo,'rev-parse','HEAD'),read=fs.readFileSync,first=statusFile(f,'001');let changed=false;
 const mock=t.mock.method(fs,'readFileSync',(file,...args)=>{
  if(!changed&&String(file)===first){const stack=new Error().stack;if(stack.includes('finalStatusText')&&stack.includes('reviewRetirementChain')&&stack.includes('verifyRetainedSplitSnapshots')){changed=true;git(f.repo,'branch','feature');}}
  return read(file,...args);
 });
 try{
  const out=path.join(f.root,'third'),result=await f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name','repo 再確認','--prompt-file',f.requestFile,'--previous-review',path.dirname(statusFile(f,'002')),'--output-dir',out]));
  assert.equal(result.status,'completed',JSON.stringify(result.failure));assert(changed);
  const dir=ledgerBranchDir(path.dirname(stateOf(f)),'renamed'),record=fs.readdirSync(dir).filter(name=>name.endsWith('.json')).map(name=>JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'))).find(entry=>entry.targetHead===head);
  assert(record);assert.equal(record.scopeBase,undefined);assert.notEqual(record.committedOnly,true);
 }finally{mock.mock.restore();if(changed)git(f.repo,'branch','-D','feature');}
});
test('#2340 M2: completion and same-HEAD replay both refuse submission when another review records open findings',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const result=await f.run(['--request-file',f.requestFile],{runHostSession:async options=>{
  const clean=await f.deps.runHostSession(options);assert.equal(clean.status,'completed');
  f.review(INITIAL);const concurrent=await hostReview(f,f.repo,path.join(f.root,'concurrent'));assert.equal(concurrent.status,'completed');return clean;
 }});
 assert.equal(result.exitCode,2,result.stdout);assert.match(result.stdout,/先行レビューに未解決の指摘/);assert.equal(result.stderr,'');assert.equal(openChain(f.repo)?.medium,1);
 const launches=f.launches().length,replay=await f.run([]);assert.equal(replay.exitCode,2,replay.stdout);assert.match(replay.stdout,/先行レビューに未解決の指摘/);assert.equal(replay.stderr,'');assert.equal(f.launches().length,launches);
});
test('#2301 M20: review-run refuses light guidance when external review questions are relevant',async t=>{
 const {rememberQuestionHead}=await import('../src/review-ledger.mjs');const f=setup(t,{file:'docs/guide.md',text:'Guide\n'});fs.writeFileSync(f.requestFile,'原文');
 const head=git(f.repo,'rev-parse','HEAD'),base=git(f.repo,'merge-base','main','HEAD'),common=path.dirname(stateOf(f));git(f.repo,'branch','other');
 rememberQuestionHead(common,base,'b'.repeat(64),'feature',{count:1,result:'Base question',committedOnly:true});rememberQuestionHead(common,head,'c'.repeat(64),'other',{count:1,result:'Unrelated question',committedOnly:true});
 const light=await f.run([]);assert.equal(light.exitCode,0,light.stdout);assert.match(light.stdout,/path=light/);fs.rmSync(path.join(stateOf(f),LIGHT_FILE),{force:true});
 f.review('## ASC questions\nQ1 Relevant question\nASC-REVIEW high=0 medium=0 low=0 question=1\n');assert.equal((await hostReview(f,f.repo,path.join(f.root,'outside-question'))).status,'completed');const launched=f.launches().length;
 const stopped=await f.run([]);assert.equal(stopped.exitCode,2,stopped.stdout);assert.match(stopped.stdout,/先行レビューの質問があるためlightで提出できない/);assert.equal(stopped.stderr,'');assert.equal(f.launches().length,launched);assert(!fs.existsSync(path.join(stateOf(f),LIGHT_FILE)));
});
test('#2301 M20: single and split rechecks carry questions from the full PR scope, excluding its base',async t=>{
 const {rememberQuestionHead}=await import('../src/review-ledger.mjs');
 for(const split of [false,true]){
  const f=setup(t);fs.writeFileSync(f.requestFile,'原文');const base=git(f.repo,'merge-base','main','HEAD'),common=path.dirname(stateOf(f)),initialHead=git(f.repo,'rev-parse','HEAD');
  const baseSource='b'.repeat(64),otherSource='c'.repeat(64);git(f.repo,'branch','other');
  rememberQuestionHead(common,base,baseSource,'feature',{count:1,result:'Base question',committedOnly:true});
  rememberQuestionHead(common,initialHead,otherSource,'other',{count:1,result:'Unrelated question',committedOnly:true});
  f.review('## ASC findings\n- L1 naming\nASC-REVIEW high=0 medium=0 low=1 question=0\n');assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
  f.review('## ASC questions\nQ1 Concurrent question at first HEAD\nASC-REVIEW high=0 medium=0 low=0 question=1\n');const concurrent=path.join(f.root,'concurrent-question');assert.equal((await hostReview(f,f.repo,concurrent)).status,'completed');const source=loadReviewStatus([concurrent])[0].statusSha256;
  if(split){const launch=f.deps.runHostSession;f.deps.runHostSession=options=>launch({...options,diffMaxBytes:12000});for(const name of ['a','b','c','d','e'])f.commit(`lib/${name}.mjs`,SPLIT_LINES(name,60));}
  else f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');
  f.review(CLEAN);const good=await f.run([]);assert.equal(good.exitCode,0,good.stdout);assert(good.stdout.includes(`asc-question-source r0-${source}-Q1 ${source}`));assert(!good.stdout.includes(baseSource));assert(!good.stdout.includes(otherSource));
  const entries=loadReviewStatus([path.join(stateOf(f),'002','review')]);assert.equal(entries.length>1,split);for(const {status} of entries){assert.equal(status.diff.mergeBase,initialHead);assert.deepEqual(status.review.carriedQuestions.map(q=>q.source),[source]);}
  const launched=f.launches().length,replay=await f.run([]);assert.equal(replay.exitCode,0,replay.stdout);assert(replay.stdout.includes(source));assert.equal(f.launches().length,launched);
 }
});
test('completed question reporting remains visible when concurrent findings prevent submission',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review('## ASC questions\nQ1 Reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n');
 const result=await f.run(['--request-file',f.requestFile],{runHostSession:async options=>{const own=await f.deps.runHostSession(options);f.review(INITIAL);assert.equal((await hostReview(f,f.repo,path.join(f.root,'concurrent-findings'))).status,'completed');return own;}});
 const source=loadReviewStatus([statusFile(f,'001')])[0].statusSha256;
 for(const checked of [result,await f.run([])]){assert.equal(checked.exitCode,2);assert(checked.stdout.includes(`asc-question-source r0-Q1 ${source}`));assert.equal(checked.stderr,'');}
});

test('#2301 M18: completion and replay stop on a concurrent question until its exact evidence is carried',async t=>{
 const {questionRecordsInRange}=await import('../src/review-ledger.mjs');const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const args=['--request-file',f.requestFile],head=git(f.repo,'rev-parse','HEAD'),base=git(f.repo,'merge-base','main','HEAD');
 const first=await f.run(args);assert.equal(first.exitCode,0,first.stdout);assert.match(first.stderr,/Draft PR提出/);
 const repeat=await f.run([]);assert.equal(repeat.exitCode,0,repeat.stdout);assert.match(repeat.stderr,/Draft PR提出/);
 let source;
 const result=await f.run([...args,'--restart'],{runHostSession:async options=>{
  const clean=await f.deps.runHostSession(options);assert.equal(clean.status,'completed');
  f.review('## ASC questions\nQ1 Check reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n');const output=path.join(f.root,'concurrent-question');
  assert.equal((await hostReview(f,f.repo,output)).status,'completed');source=loadReviewStatus([output])[0].statusSha256;return clean;
 }});
 assert.equal(openChain(f.repo),null,'the concurrent review has a question but no High or Medium finding');
 assert(questionRecordsInRange(f.repo,head,base,['feature']).some(record=>record.source===source));
 assert.equal(result.exitCode,2,result.stdout);assert.match(result.stdout,/先行レビューの質問が今回の証跡鎖に含まれていない/);assert.equal(result.stderr,'');assert.doesNotMatch(result.stdout,/次: 指摘なし/);
 const launches=f.launches().length,replay=await f.run([]);assert.equal(replay.exitCode,2,replay.stdout);assert.match(replay.stdout,/先行レビューの質問が今回の証跡鎖に含まれていない/);assert.equal(replay.stderr,'');assert.equal(f.launches().length,launches);
 f.review(CLEAN);const carried=await f.run([...args,'--restart']);assert.equal(carried.exitCode,0,carried.stdout);assert(carried.stdout.includes(`asc-question-source r0-${source}-Q1 ${source}`));assert.equal(carried.stderr,'');assert.doesNotMatch(carried.stdout,/次: 指摘なし/);
 const after=f.launches().length,again=await f.run([]);assert.equal(again.exitCode,0,again.stdout);assert(again.stdout.includes(`asc-question-source r0-${source}-Q1 ${source}`));assert.equal(f.launches().length,after);
});
test('same-HEAD replay refuses a changed terminal review even if the chain itself remains valid',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const initial=await f.run(['--request-file',f.requestFile]);assert.equal(initial.exitCode,0,initial.stdout);
 const file=statusFile(f,'001'),resultFile=path.join(path.dirname(file),'result.txt'),original=fs.readFileSync(file),result=fs.readFileSync(resultFile),launches=f.launches().length;
 const alter=(evidence,verdict)=>({riskCheck:(worktree,base)=>{
  const checked=riskCheck(worktree,base),status=JSON.parse(original);status.review.resultSha256=sha256(evidence);status.review.verdict=verdict;
  fs.writeFileSync(file,JSON.stringify(status)+'\n');fs.writeFileSync(resultFile,evidence);return checked;
 }});
 for(const [evidence,verdict] of [[INITIAL,{high:0,medium:1,low:1}],[`changed\n${CLEAN}`,{high:0,medium:0,low:0}]]){
  const denied=await f.run([],alter(evidence,verdict));assert.equal(denied.exitCode,2,denied.stdout);assert.match(denied.stdout,/合格記録の判定または証跡の一致/);assert.equal(f.launches().length,launches);
  fs.writeFileSync(file,original);fs.writeFileSync(resultFile,result);
 }
 const stable=await f.run([]);assert.equal(stable.exitCode,0,stable.stdout);assert.equal(f.launches().length,launches);
});
test('same-HEAD submission refuses a changed but valid split index and accepts its restoration',async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const initial=await f.run(['--request-file',f.requestFile]);assert.equal(initial.exitCode,0,initial.stdout);assert.match(initial.stderr,/許可されたDraft PR提出/);
 const review=path.join(stateOf(f),'001','review'),file=path.join(review,'split.json'),original=fs.readFileSync(file),launches=f.launches().length;
 assert(loadReviewStatus([review]).length>1);
 const denied=await f.run([],{riskCheck:(worktree,base)=>{
  const checked=riskCheck(worktree,base);fs.writeFileSync(file,JSON.stringify({...JSON.parse(original),name:'changed split description'}));
  assert(loadReviewStatus([review]).every(entry=>!entry.error),'the changed index still describes a complete valid review');return checked;
 }});
 assert.equal(denied.exitCode,2,denied.stdout);assert.match(denied.stdout,/合格記録の判定または証跡の一致/);assert(!denied.stderr.includes('merge-check'));
 fs.writeFileSync(file,original);const stable=await f.run([]);assert.equal(stable.exitCode,0,stable.stdout);assert.match(stable.stderr,/許可されたDraft PR提出/);assert.equal(f.launches().length,launches);
});

// #2413 (PR #2409: a new test called mkdtemp directly, passed the test chosen before the commit, and failed first in CI
// on test/test_temp_dir.mjs): the base declares testConventionCommand, the test of a rule every test file follows, and
// --pre-commit runs it when the change touches the test area, on the first review and on a re-check alike.
const direct=`import fs from 'node:fs';import os from 'node:os';export const dir=fs.${'mkdtemp'}Sync(os.tmpdir()+'/x-');\n`;
test('#2413: a change that adds a test breaking the declared convention stops before the commit; fixed, it is committed and its test is not run again',async t=>{
 const f=setup(t,{testCommand:true,conventions:true});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const head=git(f.repo,'rev-parse','HEAD');fs.mkdirSync(path.join(f.repo,'test'));fs.writeFileSync(path.join(f.repo,'test/new.test.mjs'),direct);
 const failed=await runChain(chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)}`}),f.deps);
 assert.equal(failed.exitCode,2,failed.stdout);assert.deepEqual(failed.ran,['review-run --pre-commit']);assert.equal(git(f.repo,'rev-parse','HEAD'),head,'no commit');
 assert.match(failed.stdout,/が失敗した（exit 1）。commitしていない。Reviewerを起動していない。落ちたtest: ✖ tests create temporary directories only through tempDir。試験fileが従う規約（baseのlight-path.jsonのtestConventionCommand）の試験である。/);
 assert.equal(f.conventionRuns(),1);assert.equal(f.testRuns(),0,'the convention test runs first');assert.equal(f.launches().length,0);
 fs.writeFileSync(path.join(f.repo,'test/new.test.mjs'),"export const dir='made by tempDir';\n");
 const passed=await runChain(chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)}`}),f.deps);
 assert.equal(passed.exitCode,0,passed.stdout);assert.notEqual(git(f.repo,'rev-parse','HEAD'),head);assert.equal(f.launches().length,1);
 assert.match(passed.stdout,/commitの前の規約のtest（試験fileを変えたので実行） 成功/);
 assert.equal(f.conventionRuns(),2);assert.equal(f.testRuns(),1,'the pre-commit run is taken after the commit (the plan is the same)');
});
test('#2413: the convention test is not run for a change outside the test area, nor without a declaration; a declaration that is not an argv stops',async t=>{
 const f=setup(t,{testCommand:true,conventions:true});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a;\n');
 const code=await runChain(chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)}`}),f.deps);
 assert.equal(code.exitCode,0,code.stdout);assert.equal(f.conventionRuns(),0);assert.equal(f.testRuns(),1);assert.doesNotMatch(code.stdout,/規約のtest/);
 const g=setup(t,{testCommand:true});fs.writeFileSync(g.requestFile,'原文');g.review(CLEAN);
 fs.mkdirSync(path.join(g.repo,'test'));fs.writeFileSync(path.join(g.repo,'test/new.test.mjs'),direct);
 const undeclared=await runChain(chainFor(g,{args:` --base main --request-file ${shellArg(g.requestFile)}`}),g.deps);
 assert.equal(undeclared.exitCode,0,undeclared.stdout);assert.equal(g.conventionRuns(),0,'no declaration: as before');assert.equal(g.testRuns(),1);
 const h=setup(t,{testCommand:true,conventions:'node --test'});fs.writeFileSync(h.requestFile,'原文');h.review(CLEAN);
 const head=git(h.repo,'rev-parse','HEAD');fs.mkdirSync(path.join(h.repo,'test'));fs.writeFileSync(path.join(h.repo,'test/new.test.mjs'),'export const n=1;\n');
 const bad=await runChain(chainFor(h,{args:` --base main --request-file ${shellArg(h.requestFile)}`}),h.deps);
 assert.equal(bad.exitCode,2,bad.stdout);assert.equal(git(h.repo,'rev-parse','HEAD'),head);assert.match(bad.stdout,/testConventionCommandが、空でない文字列の配列（argv）でない/);assert.equal(h.testRuns(),0);
 // Review r0-Q1: a light-path.json the base cannot parse hides any declaration: a change to a test stops, one to code does not.
 const u=setup(t,{conventions:'unreadable'});fs.writeFileSync(u.requestFile,'原文');u.review(CLEAN);
 fs.mkdirSync(path.join(u.repo,'test'));fs.writeFileSync(path.join(u.repo,'test/new.test.mjs'),'export const n=1;\n');
 const unreadable=await runChain(chainFor(u,{args:` --base main --request-file ${shellArg(u.requestFile)} --test-command ${shellArg(u.given)}`}),u.deps);
 assert.equal(unreadable.exitCode,2,unreadable.stdout);assert.match(unreadable.stdout,/light-path.jsonを読めない（JSONのobjectでない等）ので、試験fileを変えた変更に要る規約の試験/);assert.equal(u.testRuns(),0);
 fs.rmSync(path.join(u.repo,'test'),{recursive:true});fs.writeFileSync(path.join(u.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a;\n');
 const code2=await runChain(chainFor(u,{args:` --base main --request-file ${shellArg(u.requestFile)} --test-command ${shellArg(u.given)}`}),u.deps);
 assert.equal(code2.exitCode,0,code2.stdout);assert.equal(u.testRuns(),1);
});
// Review M1: Git detects renames by default; a test-area file renamed out of the test area still touches it.
test('#2413: changesTests counts both paths of a rename, and a change outside the test area as none',t=>{
 const dir=tempDir('asc-2413-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 git(dir,'init','-q','-b','main');git(dir,'config','user.email','t@example.com');git(dir,'config','user.name','t');git(dir,'config','commit.gpgsign','false');
 const body='export const helper=()=>"a fairly long body so that the rename is detected as similar content";\n';
 fs.mkdirSync(path.join(dir,'test/helpers'),{recursive:true});fs.writeFileSync(path.join(dir,'test/helpers/h.mjs'),body);fs.mkdirSync(path.join(dir,'src'));fs.writeFileSync(path.join(dir,'src/a.mjs'),'export const a=1;\n');
 git(dir,'add','-A');git(dir,'commit','-qm','base');git(dir,'checkout','-qb','feature');
 fs.writeFileSync(path.join(dir,'src/a.mjs'),'export const a=2;\n');git(dir,'commit','-qam','code');
 assert.equal(changesTests(dir,'main','HEAD'),false);
 git(dir,'mv','test/helpers/h.mjs','src/h.mjs');git(dir,'commit','-qm','move');
 assert.match(git(dir,'diff','--name-status','-M','main','HEAD'),/^R/m,'Git sees a rename');
 assert.equal(changesTests(dir,'main','HEAD'),true);
});
test('#2413: on a re-check, a remediation that adds a test breaking the convention stops before its commit',async t=>{
 const f=setup(t,{testCommand:true,conventions:true});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a;\n');
 const first=await runChain(chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)}`}),f.deps);
 assert.equal(first.exitCode,0,first.stdout);assert.equal(f.launches().length,1);assert.equal(f.conventionRuns(),0);
 const head=git(f.repo,'rev-parse','HEAD');fs.mkdirSync(path.join(f.repo,'test'));fs.writeFileSync(path.join(f.repo,'test/new.test.mjs'),direct);
 const again=await runChain(first.stdout.split('\n').at(-1),f.deps);
 assert.equal(again.exitCode,2,again.stdout);assert.equal(git(f.repo,'rev-parse','HEAD'),head,'no commit');assert.equal(f.conventionRuns(),1);
 assert.match(again.stdout,/落ちたtest: ✖ tests create temporary directories only through tempDir/);assert.equal(f.launches().length,1,'no re-check launched');
});
