// #2179: the bench reads the reviews review-run ran (its output directories are under the worktree's Git directory,
// `asc-review/<NNN>/review/`, and no --output-dir is in the command) the same way as host-session's: the chain of first
// review and re-checks, each verdict and target HEAD, and the commits after the last review. The Reviewer's tokens come
// from the same claude ledger (review-run starts it with host-session's function and the claude on PATH).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {writeNodeExecutable} from './helpers/node-executable.mjs';
import {runHostSession,sessionOptions} from '../src/host-session.mjs';
import {runReviewRun} from '../src/review-run.mjs';
import {readLedger,summarizeChildren} from '../bench/lib.mjs';
import {collectProcedureInputs,commitsAfterIn,decideProcedure,reviewRunStatusDirs} from '../bench/review-completion.mjs';
import {reviewCounts,reviewsOf} from '../bench/review-loop.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const HELP=['-n, --name <name>','--no-session-persistence','--tools <tools>','--permission-mode <mode>','--strict-mcp-config','--settings <file-or-json>','--session-id <uuid>','--append-system-prompt <prompt>','--restricted'].map(l=>'  '+l).join('\n');
const git=(cwd,...args)=>{const r=spawnSync('git',['-C',cwd,...args],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};

/**
 * A bench workspace <root>/R1-<run>/repo with a base `main` and a feature commit, and a fake claude that answers
 * review.txt and writes the claude ledger the bench shim writes (<id>.json with args, <id>.out with stdout).
 */
// A test command that verifies something for review-run (a no-op such as `true` is refused: #2179, astra H4).
// (astra B-M2) A command that tests something and prints its count (an exit 0 alone is not a verification), and the same
// command in the trace as the one that ran.
const TEST_OK=`${JSON.stringify(process.execPath)} -e "console.log('ℹ tests 1');console.log('ℹ pass 1');console.log('ℹ fail 0')"`;
function trial(t,run){
 const root=tempDir('asc-bench-review-run-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const id=`R1-${run}`,trialDir=path.join(root,id),repo=path.join(trialDir,'repo'),ledgerDir=path.join(trialDir,'claude-ledger');
 fs.mkdirSync(repo,{recursive:true});fs.mkdirSync(ledgerDir);
 git(repo,'init','-q','-b','main');git(repo,'config','user.email','t@example.com');git(repo,'config','user.name','t');git(repo,'config','commit.gpgsign','false');
 fs.writeFileSync(path.join(repo,'README.md'),'# r\n');git(repo,'add','.');git(repo,'commit','-qm','base');git(repo,'checkout','-qb','feature');
 const commit=(content,message='change')=>{fs.mkdirSync(path.join(repo,'lib'),{recursive:true});fs.writeFileSync(path.join(repo,'lib','calc.mjs'),content);git(repo,'add','.');git(repo,'commit','-qm',message);return git(repo,'rev-parse','HEAD');};
 commit('export const add=(a,b)=>a+b;\n');
 const review=path.join(root,'review.txt'),executable=path.join(root,'claude');
 writeNodeExecutable(executable,`import fs from 'node:fs';import path from 'node:path';
const args=process.argv.slice(2),started=new Date().toISOString();
if(args.includes('--help')){console.log(${JSON.stringify(HELP)});process.exit(0);}
if(args[0]==='auth'){console.log(JSON.stringify({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty'}));process.exit(0);}
const value=k=>args[args.indexOf(k)+1];
let input='';process.stdin.on('data',d=>{input+=d;});process.stdin.on('end',()=>{
 const resumed=args.includes('--resume'),sid=resumed?value('--resume'):value('--session-id');
 const out=JSON.stringify({type:'result',session_id:sid,is_error:false,total_cost_usd:resumed?0.12:0.1,duration_api_ms:1000,result:resumed?'Session renamed':fs.readFileSync(${JSON.stringify(review)},'utf8'),subtype:'success',stop_reason:'end_turn',terminal_reason:'completed',...(resumed?{num_turns:0,local_command:'rename'}:{}),modelUsage:{'claude-opus-x':{inputTokens:1,outputTokens:resumed?119:99,cacheReadInputTokens:0,cacheCreationInputTokens:0}}});
 const n=fs.readdirSync(${JSON.stringify(ledgerDir)}).length;
 fs.writeFileSync(path.join(${JSON.stringify(ledgerDir)},\`\${String(n).padStart(4,'0')}.json\`),JSON.stringify({args,startedAt:started,wallMs:5,exitCode:0,signal:null,finished:true}));
 fs.writeFileSync(path.join(${JSON.stringify(ledgerDir)},\`\${String(n).padStart(4,'0')}.out\`),out);
 console.log(out);
});`,0o700);
 const requestFile=path.join(root,'request.txt');fs.writeFileSync(requestFile,'原文');
 const deps={host:'claude',runHostSession:options=>runHostSession({...options,executable}),cli:'/pkg/bin/asc-v05.mjs',ghIssue:()=>{throw Error('no gh');},sessionTexts:()=>({texts:null,reason:'test'})};
 const reviewRun=args=>runReviewRun([repo,'--base','main',...args,'--test-command',TEST_OK],deps);
 // The parent's trace, as the bench masks it (<root>): the review-run commands and only the last line of their output (a
 // parent that ran `| tail -1`), so the state directory is the only place that names the output directories.
 const calls=[];
 const traced=async(args,result)=>{const out=await reviewRun(args);calls.push({command:`git add -A && git commit -m x; node /pkg/bin/asc-v05.mjs review-run <root>/${id}/repo --base main ${args.join(' ')} --test-command ${TEST_OK} | tail -1`,result:out.stdout.split('\n').at(-1)});return result?out:undefined;};
 const traceText=()=>[...calls.flatMap((c,i)=>[{type:'assistant',message:{content:[{type:'tool_use',id:`t${i}`,name:'Bash',input:{command:c.command}}]}},{type:'user',message:{content:[{type:'tool_result',tool_use_id:`t${i}`,content:c.result}]}}]),
  {type:'result',is_error:false,total_cost_usd:0.2,duration_api_ms:2000,result:'done',modelUsage:{'claude-sonnet-x':{inputTokens:10,outputTokens:20,cacheReadInputTokens:0,cacheCreationInputTokens:0}}}].map(e=>JSON.stringify(e)).join('\n');
 const writeTrace=()=>fs.writeFileSync(path.join(trialDir,'trace.jsonl'),traceText());
 return {root,id,trialDir,repo,ledgerDir,commit,review:text=>fs.writeFileSync(review,text),traced,calls,traceText,writeTrace,executable,deps};
}
const M1_OPEN='## ASC findings\n- M1 add ignores strings\n```asc-findings\n[{"id":"M1","severity":"Medium","where":"lib/calc.mjs:1","counterexample":"x"}]\n```\nASC-REVIEW high=0 medium=1 low=0\n';
const RESOLVED='## ASC findings\n- M1 add ignores strings: resolved\nASC-REVIEW high=0 medium=0 low=0\n';
const procedureOf=(x,repo)=>{const finalHead=git(repo,'rev-parse','HEAD');return decideProcedure({asc:true,...x,finalHead,commitsAfter:commitsAfterIn(repo,finalHead)});};
const collect=(t,withRepo=true)=>collectProcedureInputs({trialRoot:t.trialDir,traceText:t.traceText(),ledger:readLedger(t.ledgerDir),unmask:p=>p.replace('<root>',t.root),...(withRepo?{repo:t.repo}:{})});

test('review-run only: the chain, each verdict and HEAD, and a commit after the last review, as with host-session',async t=>{
 const x=trial(t,1);
 x.review(M1_OPEN);await x.traced(['--request-file',path.join(x.root,'request.txt')]);const first=git(x.repo,'rev-parse','HEAD');
 const fixed=x.commit('export const add=(a,b)=>Number(a)+Number(b);\n','fix');x.review(RESOLVED);await x.traced([]);
 x.commit('export const add=(a,b)=>Number(a)+Number(b)||0;\n','after the review');x.writeTrace();
 assert.equal(reviewRunStatusDirs(x.repo).length,2,'the state directory names both runs');
 // review-loop: the reviews in start order with their kind, verdict and HEAD
 const found=reviewsOf({task:'R1',run:1},x.root);
 assert.equal(found.trace,true);
 assert.deepEqual(found.reviews.map(r=>[r.kind,r.round,r.targetHead,r.verdict&&r.verdict.medium]),[['initial',0,first,1],['remediation',1,fixed,0]]);
 const counts=reviewCounts(found.reviews);assert.deepEqual([counts.initialReviews,counts.rechecks,counts.restarts,counts.unknownKind],[1,1,0,0]);
 // review-completion: the reviews from the status (not inferred), and the commit after the last review
 const inputs=collect(x);
 assert.deepEqual(inputs.reviews.map(r=>[r.kind,r.kindSource,r.targetHead]),[['initial','status',first],['remediation','status',fixed]]);
 const p=procedureOf(inputs,x.repo);
 assert.deepEqual([p.reviewSessions,p.unreviewedCommits,p.completed,p.lastReviewedHead,p.remainingHighMedium],[2,1,false,fixed,false]);
 assert.match(p.reasons.join(),/最後のレビューの後のcommit1件/);
 // Without the state directory: the first review's output ends with the line of the open Medium (no status= line in the
 // `tail -1` the trace keeps), so its kind is only inferred; the re-check's last line is the status= summary.
 assert.deepEqual(collect(x,false).reviews.map(r=>r.kindSource),['inferred','status'],'the state directory is what gives the first review its recorded kind');
 // The Reviewer's tokens: the same ledger and the same rule as host-session (a session id counted once, the rename's
 // cumulative result taken as its maximum).
 const children=summarizeChildren(readLedger(x.ledgerDir));
 assert.equal(children.uniqueSessions,2);assert.equal(children.costUsd,0.24);assert.equal(children.tokens.total,240);
 assert.deepEqual([inputs.usage.reviewer.sessions,inputs.usage.reviewer.costUsd],[2,0.24]);
});

test('host-session and review-run in one trial: both are read, in start order, and host-session alone reads as before',async t=>{
 const x=trial(t,2);
 // A first review with host-session (its --output-dir is in the command), then review-run starts its own chain.
 const out=path.join(x.trialDir,'out','r1'),prompt=path.join(x.root,'prompt.md');fs.writeFileSync(prompt,'原文');
 x.review(M1_OPEN);await runHostSession({...sessionOptions(['claude',x.repo,'--name','R1 独立レビュー','--prompt-file',prompt,'--output-dir',out,'--diff-base','main']),executable:x.executable});
 const hsHead=git(x.repo,'rev-parse','HEAD');
 x.calls.push({command:`node /pkg/bin/asc-v05.mjs host-session claude <root>/${x.id}/repo --name n --prompt-file p --output-dir <root>/${x.id}/out/r1 --diff-base main`,result:`ASC host-session: completed status=<root>/${x.id}/out/r1/status.json`});
 x.writeTrace();
 const before=reviewsOf({task:'R1',run:2},x.root);
 assert.deepEqual(before.reviews.map(r=>[r.kind,r.targetHead]),[['initial',hsHead]],'host-session alone: the same review as before');
 const fixed=x.commit('export const add=(a,b)=>Number(a)+Number(b);\n','fix');x.review(RESOLVED);
 const stopped=await x.traced(['--request-file',path.join(x.root,'request.txt')],true);
 assert.equal(stopped.exitCode,2);
 const replacement=path.join(x.trialDir,'out','r2');
 const state=await runHostSession({...sessionOptions(['claude',x.repo,'--name','R1 新しい初回','--prompt-file',prompt,'--output-dir',replacement,'--diff-base','main']),executable:x.executable});
 assert.equal(state.status,'completed');
 x.calls.push({command:`node /pkg/bin/asc-v05.mjs host-session claude <root>/${x.id}/repo --name n --prompt-file p --output-dir <root>/${x.id}/out/r2 --diff-base main`,result:`ASC host-session: completed status=<root>/${x.id}/out/r2/status.json`});
 x.writeTrace();
 const found=reviewsOf({task:'R1',run:2},x.root);
 assert.deepEqual(found.reviews.map(r=>[r.kind,r.targetHead,r.verdict.medium]),[['initial',hsHead,1],['initial',fixed,0]]);
 const counts=reviewCounts(found.reviews);assert.deepEqual([counts.initialReviews,counts.restarts],[2,1]);
 const inputs=collect(x);
 assert.deepEqual(inputs.reviews.map(r=>[r.kind,r.kindSource,r.targetHead]),[['initial','status',hsHead],['initial','status',fixed]]);
 // (#2324) host-session records its open Medium in the branch's record, so review-run's new first review carries it
 // (review.carried): not a restart that dropped the re-check, and the procedure is completed.
 assert.deepEqual(found.reviews[1].carried,[found.reviews[0].statusSha256],'the approved full review carries the earlier host-session review');
 const p=procedureOf(inputs,x.repo);
 assert.doesNotMatch(p.reasons.join('／'),/別の初回のレビューでやり直した/);
 assert.deepEqual([p.completed,p.unreviewedCommits],[true,0]);
});

test('review-run in a linked worktree (ASC\'s .worktrees/): its state under .git/worktrees/<name> is read; removing the worktree loses it',async t=>{
 const x=trial(t,4);
 const wt=path.join(x.repo,'.worktrees','w1');git(x.repo,'worktree','add','-q','-b','fix/w1',wt,'feature');
 x.review(M1_OPEN);
 const first=await runReviewRun([wt,'--base','main','--request-file',path.join(x.root,'request.txt'),'--test-command',TEST_OK],x.deps);assert.equal(first.exitCode,0,first.stdout);
 const head=git(wt,'rev-parse','HEAD');
 fs.writeFileSync(path.join(wt,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');git(wt,'add','.');git(wt,'commit','-qm','fix');const fixed=git(wt,'rev-parse','HEAD');
 x.review(RESOLVED);const recheck=await runReviewRun([wt,'--test-command',TEST_OK],x.deps);assert.equal(recheck.exitCode,0,recheck.stdout);
 x.calls.push({command:'node /pkg/bin/asc-v05.mjs review-run <root>/R1-4/repo/.worktrees/w1 … | tail -1',result:'ASC review-run: …'});x.writeTrace();
 assert.equal(reviewRunStatusDirs(x.repo).length,2,'the linked worktree\'s state is found from the repository');
 assert.deepEqual(reviewsOf({task:'R1',run:4},x.root).reviews.map(r=>[r.kind,r.targetHead]),[['initial',head],['remediation',fixed]]);
 const inputs=collect(x);
 assert.deepEqual(inputs.reviews.map(r=>[r.kind,r.kindSource,r.targetHead]),[['initial','status',head],['remediation','status',fixed]]);
 // `git worktree remove` deletes .git/worktrees/<name> and the state with it: the bench can no longer read these reviews
 // (the coordinator's open point: a trial that removes its worktree before the bench reads it is not measurable this way).
 git(x.repo,'worktree','remove','--force',wt);
 assert.equal(reviewRunStatusDirs(x.repo).length,0);
});

test('a review-run review without a verdict line is read as one (no verdict), and the run after it as the last review',async t=>{
 const x=trial(t,3);
 x.review('Checked the change. The verdict line is missing.\n');
 const missing=await x.traced(['--request-file',path.join(x.root,'request.txt')],true);assert.equal(missing.exitCode,2,missing.stdout);
 x.writeTrace();
 const head=git(x.repo,'rev-parse','HEAD');
 const once=collect(x);
 assert.deepEqual(once.reviews.map(r=>[r.kind,r.status,r.verdict]),[['initial','completed',null]]);
 const p=procedureOf(once,x.repo);assert.equal(p.completed,false);assert.match(p.reasons.join(),/最後のレビューに判定行が無い/);
 assert.deepEqual(reviewsOf({task:'R1',run:3},x.root).reviews.map(r=>[r.kind,r.verdict]),[['initial',null]]);
 // The printed command repeats the call; the next review has a verdict and ends the trial's procedure.
 x.review(RESOLVED);await x.traced(['--request-file',path.join(x.root,'request.txt')]);x.writeTrace();
 const twice=collect(x);
 assert.deepEqual(twice.reviews.map(r=>[r.kind,r.targetHead,r.verdict?.medium??null]),[['initial',head,null],['initial',head,0]]);
 assert.equal(procedureOf(twice,x.repo).completed,true);
});

// Independent review of #2313 (F-M1): a new first review that carries the open findings of the review-run chain
// (review.carried, as merge-check's carriedProblem takes it) is not a restart that dropped them.
test('independent review F-M1: a host-session first review that carries the open Medium of the review-run chain is not read as a dropped re-check',async t=>{
 const x=trial(t,5);
 x.review(M1_OPEN);await x.traced(['--request-file',path.join(x.root,'request.txt')]);
 const fixed=x.commit('export const add=(a,b)=>Number(a)+Number(b);\n','fix');x.review(RESOLVED);
 const out=path.join(x.trialDir,'out','r2'),prompt=path.join(x.root,'prompt.md');fs.writeFileSync(prompt,'原文');
 await runHostSession({...sessionOptions(['claude',x.repo,'--name','R1 新しい初回','--prompt-file',prompt,'--output-dir',out,'--diff-base','main']),executable:x.executable});
 x.calls.push({command:`node /pkg/bin/asc-v05.mjs host-session claude <root>/${x.id}/repo --name n --prompt-file p --output-dir <root>/${x.id}/out/r2 --diff-base main`,result:`ASC host-session: completed status=<root>/${x.id}/out/r2/status.json`});
 x.writeTrace();
 const found=reviewsOf({task:'R1',run:5},x.root);
 assert.deepEqual(found.reviews.map(r=>[r.kind,Boolean(r.carried)]),[['initial',false],['initial',true]]);
 assert.deepEqual(found.reviews[1].carried,[found.reviews[0].statusSha256],'the second first review names the first by its status.json');
 const counts=reviewCounts(found.reviews);assert.deepEqual([counts.restarts,counts.carryingRestarts],[1,1]);
 const p=procedureOf(collect(x),x.repo);
 assert.doesNotMatch(p.reasons.join(),/別の初回のレビューでやり直した/);
 assert.deepEqual([p.completed,p.lastReviewedHead],[true,fixed]);
 // Not carried (the record moved away before the launch): the same order is a dropped re-check, as before.
 const y=trial(t,6);
 y.review(M1_OPEN);await y.traced(['--request-file',path.join(y.root,'request.txt')]);
 // Both the worktree's records and the branch's open-review record (#2324) move away.
 const gitDir=git(y.repo,'rev-parse','--absolute-git-dir'),state=path.join(gitDir,'asc-review'),aside=path.join(y.root,'aside');fs.renameSync(state,aside);
 const ledger=path.join(gitDir,'asc-review-open'),ledgerAside=path.join(y.root,'ledger-aside');fs.renameSync(ledger,ledgerAside);
 const expected=path.join(gitDir,'asc-review-expected'),expectedAside=path.join(y.root,'expected-aside');fs.renameSync(expected,expectedAside);
 y.commit('export const add=(a,b)=>Number(a)+Number(b);\n','fix');y.review(RESOLVED);
 const outY=path.join(y.trialDir,'out','r2');fs.writeFileSync(path.join(y.root,'prompt.md'),'原文');
 await runHostSession({...sessionOptions(['claude',y.repo,'--name','R1 新しい初回','--prompt-file',path.join(y.root,'prompt.md'),'--output-dir',outY,'--diff-base','main']),executable:y.executable});
 fs.renameSync(aside,state);fs.rmSync(ledger,{recursive:true,force:true});fs.renameSync(ledgerAside,ledger);fs.renameSync(expectedAside,expected);
 y.calls.push({command:`node /pkg/bin/asc-v05.mjs host-session claude <root>/${y.id}/repo --name n --prompt-file p --output-dir <root>/${y.id}/out/r2 --diff-base main`,result:`ASC host-session: completed status=<root>/${y.id}/out/r2/status.json`});
 y.writeTrace();
 assert.match(procedureOf(collect(y),y.repo).reasons.join(),/別の初回のレビューでやり直した/);
});

// Independent review of #2313 (F-M2): review-run ran, and the trial's Git has none of its records: not "no review".
test('independent review F-M2: a trace with review-run calls and no review-run record counts them as output without a status',async t=>{
 const x=trial(t,7);
 x.review(M1_OPEN);await x.traced(['--request-file',path.join(x.root,'request.txt')]);x.writeTrace();
 assert.equal(reviewsOf({task:'R1',run:7},x.root).missing,0);
 fs.rmSync(path.join(git(x.repo,'rev-parse','--absolute-git-dir'),'asc-review'),{recursive:true});
 const found=reviewsOf({task:'R1',run:7},x.root);
 assert.deepEqual([found.reviews.length,found.missing],[0,1]);
 // The pre-commit check launches no Reviewer, and a path that only contains the word is not a call.
 const {reviewRunCalls}=await import('../bench/review-loop.mjs');
 const line=command=>JSON.stringify({type:'assistant',message:{content:[{type:'tool_use',id:'t',name:'Bash',input:{command}}]}});
 assert.equal(reviewRunCalls([line('node cli review-run /w --pre-commit && git commit -m x && node cli review-run /w'),line('ls /tmp/asc-review-run-index')].join('\n')),1);
});

// Independent review (part-01 M1): only an option word excludes a call; "-h" inside a path does not.
test('independent review part-01 M1: a review-run call on a path containing -h is counted; --help, -h and --pre-commit words are not',async()=>{
 const {reviewRunCalls,reviewRunWorktrees}=await import('../bench/review-loop.mjs');
 const line=command=>JSON.stringify({type:'assistant',message:{content:[{type:'tool_use',id:'t',name:'Bash',input:{command}}]}});
 const count=command=>reviewRunCalls(line(command));
 assert.equal(count('node /x/asc-v05.mjs review-run /r/.worktrees/20261215-1-h-fix'),1);
 assert.equal(count("node /x/asc-v05.mjs review-run '/r/x-h-fix' --base main"),1);
 assert.equal(count('node /x/asc-v05.mjs review-run /r/x --help-me-not'),1);
 assert.equal(count('node /x/asc-v05.mjs review-run /r/x --help'),0);
 assert.equal(count('node /x/asc-v05.mjs review-run /r/x -h'),0);
 assert.equal(count("node /x/asc-v05.mjs review-run /r/x '-h'"),0);
 assert.equal(count('node /x/asc-v05.mjs review-run /r/x --pre-commit'),0);
 const wts=reviewRunWorktrees([line('node /x/asc-v05.mjs review-run /r/.worktrees/20261215-1-h-fix'),line("node /x/asc-v05.mjs review-run '/r/y-h-fix'"),line('node /x/asc-v05.mjs review-run /r/z -h')].join('\n'),'/r');
 assert.deepEqual([...wts.keys()].sort(),['/r/.worktrees/20261215-1-h-fix','/r/y-h-fix']);
});

// --- CodeRabbit 5th on cddaf73c3 ---
test('CodeRabbit 5th (bench): a row with a review it could not read is left out of the median of reviews, not counted as 0',async()=>{
 const {reviewSummary}=await import('../bench/review-loop.mjs');
 assert.deepEqual(reviewSummary([{reviews:2,reviewsMeasurable:true},{reviews:0,reviewsMeasurable:false},{reviews:4,reviewsMeasurable:true}]),{reviewsMeasurable:2,medianReviews:3});
 assert.deepEqual(reviewSummary([{reviews:0,reviewsMeasurable:false}]),{reviewsMeasurable:0,medianReviews:null});
});

test('CodeRabbit 5th (bench): review-run calls on a worktree removed since are missing even when another worktree kept its records',async t=>{
 const x=trial(t,8);
 x.review(M1_OPEN);await x.traced(['--request-file',path.join(x.root,'request.txt')]);
 const gone=path.join(x.root,'gone-worktree');
 x.calls.push({command:`node /pkg/bin/asc-v05.mjs review-run ${gone} --base main`,result:'ASC review-run: …'});
 x.calls.push({command:`node /pkg/bin/asc-v05.mjs review-run '${gone}' --pre-commit && git commit -m x`,result:''});
 x.writeTrace();
 const found=reviewsOf({task:'R1',run:8},x.root);
 assert.deepEqual([found.reviews.length,found.missing],[1,1],'the kept record, and the one call on the removed worktree (not its --pre-commit)');
 const {reviewRunWorktrees}=await import('../bench/review-loop.mjs');
 assert.equal(reviewRunWorktrees(x.traceText(),x.root).get(path.resolve(gone)),1);
});

test('CodeRabbit 5th (bench): the parts of a review host-session split are collected, from the record and from --output-dir as the shell reads it',async t=>{
 const x=trial(t,9);
 x.review(M1_OPEN);await x.traced(['--request-file',path.join(x.root,'request.txt')]);
 // A change over the limit of one request: host-session splits it into <output-dir>/split.json and part-NN.
 for(const name of ['a','b','c','d','e'])fs.writeFileSync(path.join(x.repo,`${name}.txt`),Array.from({length:60},(_,i)=>`${name} ${i} ${'x'.repeat(40)}`).join('\n')+'\n');
 git(x.repo,'add','.');git(x.repo,'commit','-qm','big');
 const state=path.join(git(x.repo,'rev-parse','--absolute-git-dir'),'asc-review'),review=path.join(state,'002','review');
 // As review-run does: it makes the run and hands host-session the run it owns (a guided call claims the run itself).
 fs.mkdirSync(path.join(state,'002'),{recursive:true});
 const prompt=path.join(x.root,'prompt.md');fs.writeFileSync(prompt,'原文');
 const split=await runHostSession({...sessionOptions(['claude',x.repo,'--name','R1','--prompt-file',prompt,'--output-dir',review,'--diff-base','main']),executable:x.executable,diffMaxBytes:12000,runDirOwned:true});
 const parts=split.parts.map(p=>path.join(fs.realpathSync(review),p.dir));assert(parts.length>1,JSON.stringify(split.parts));
 const dirs=reviewRunStatusDirs(x.repo).map(d=>fs.realpathSync(d));
 for(const part of parts)assert(dirs.includes(part),dirs.join());
 assert(!dirs.includes(fs.realpathSync(review)),'the split directory itself has no status.json');
 x.calls.push({command:`node /pkg/bin/asc-v05.mjs host-session claude <root>/${x.id}/repo --name n --prompt-file p --diff-base main --output-dir ${state}/002/'review'`,result:''});
 x.writeTrace();
 const found=reviewsOf({task:'R1',run:9},x.root);
 for(const part of parts)assert.equal(found.reviews.filter(r=>r.dir===part).length,1,found.reviews.map(r=>r.dir).join());
 assert.equal(found.missing,0);
});
