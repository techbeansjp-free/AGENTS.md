import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {tempDir} from './helpers/temp-dir.mjs';

// The workflow cannot check out the repository, so its decision is the script text inside the workflow. These tests run
// that text (and the whole run: block) against job lists recorded from real runs of this repository (fixtures named
// by run id): 51189840859, 51173240349 and 51189840605 (a run with one job, as the macos job is) were not acquired by a
// runner (annotation "The job was not acquired by Runner of type hosted even after multiple attempts"); 51186463115 and
// 51179138062 (one job) were cancelled by a newer push
// ("Canceling since a higher priority waiting request ... exists"). 51366226620 is attempt 4 of a run that was not
// acquired 4 times in a row and passed at attempt 5 (#2470).
const workflows=new URL('../.github/workflows/',import.meta.url);
const workflowText=fs.readFileSync(new URL('rerun-not-acquired.yml',workflows),'utf8');
const fixtures=new URL('fixtures/ci-rerun-not-acquired/',import.meta.url);
const fixture=name=>JSON.parse(fs.readFileSync(new URL(name,fixtures),'utf8'));
const runBlock=(()=>{
 const match=/\n {8}run: \|\n((?: {10}.*\n|\n)+)/.exec(workflowText);assert.ok(match,'run: block');
 return match[1].split('\n').map(line=>line.slice(10)).join('\n');
})();
const decideSource=(()=>{
 const match=/<<'DECIDE'\n([\s\S]*?)\nDECIDE\n/.exec(runBlock);assert.ok(match,'DECIDE script');return match[1];
})();

// current is the run as read just before the POST; by default it is the run of the event, still at the same attempt.
function decide(t,{run,jobs,runs={workflow_runs:[]},current=run,repository}){
 const dir=tempDir('asc-rerun-decide-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const files=['event.json','jobs.json','runs.json','current.json'].map(name=>path.join(dir,name));
 [{workflow_run:run,...(repository?{repository}:{})},jobs,runs,current].forEach((value,i)=>fs.writeFileSync(files[i],JSON.stringify(value)));
 const r=spawnSync(process.execPath,['--input-type=module','-',...files],{input:decideSource,encoding:'utf8'});
 assert.equal(r.status,0,r.stderr);const [decision,...prs]=r.stdout.trim().split(' ');
 return {decision,reason:r.stderr.trim().split('\n').at(-1),...(prs.length?{prs}:{})};
}
const notAcquired={run:fixture('51189840859-run.json'),jobs:fixture('51189840859-jobs.json')};
// #2470: runs were not acquired 3 and 4 times in a row (51283249060, 51366226620), so a budget of 3 attempts ran out.
// Each such attempt waits about 15 minutes for a runner and uses no macOS minutes, so the budget is 8 attempts.
const maxAttempt=8;

test('a run whose only failed job was not acquired by a runner is rerun, also when it is the only job of the run',t=>{
 for(const id of ['51189840859','51173240349','51189840605']){
  const run=fixture(`${id}-run.json`),jobs=fixture(`${id}-jobs.json`);
  assert.equal(run.conclusion,'failure');assert.ok(jobs.jobs.some(job=>job.conclusion==='cancelled'&&job.steps.length===0));
  assert.equal(decide(t,{run,jobs,runs:{workflow_runs:[{id:run.id,run_number:run.run_number}]}}).decision,'rerun',id);
 }
});

// #2547: the merge queue skips macOS, which runs again on the push to main; the release waits for that run.
test('a push run on the default branch whose only job was not acquired is rerun, unless a newer push run exists',t=>{
 const {run,jobs}=notAcquired,push={...run,event:'push',head_branch:'main'},repository={default_branch:'main'};
 assert.equal(decide(t,{run:push,jobs,repository,runs:{workflow_runs:[{id:run.id,run_number:run.run_number}]}}).decision,'rerun');
 assert.match(decide(t,{run:push,jobs,repository,runs:{workflow_runs:[{id:run.id+1,run_number:run.run_number+1},{id:run.id,run_number:run.run_number}]}}).reason,/a newer run/);
 assert.equal(decide(t,{run:{...push,run_attempt:maxAttempt},jobs,repository,runs:{workflow_runs:[{id:run.id,run_number:run.run_number}]}}).decision,'exhausted');
});

// #2568: ci.yml splits npm test into shard jobs, and the required check "linux" is a job that needs them and fails when
// one fails. A shard not acquired makes that job fail too, after its step ran; the run is rerun all the same.
test('a required check that fails only because one of its shards was not acquired is rerun with the shard',t=>{
 const {run}=notAcquired,runs={workflow_runs:[{id:run.id,run_number:run.run_number}]};
 const job=(name,conclusion,steps)=>({name,status:'completed',conclusion,steps:steps?[{name:'Set up job',status:'completed',conclusion:'success'},{name:'Run',status:'completed',conclusion}]:[]});
 const of=list=>({total_count:list.length,jobs:list});
 const gate=job('linux','failure',true),floorGate=job('linux (engines floor)','failure',true);
 const base=[job('linux shard 1/3','success',true),job('linux shard 3/3','success',true),job('linux (engines floor) shard 1/3','success',true),job('Host protocol (ubuntu-24.04)','success',true)];
 const cases=[
  [[...base,job('linux shard 2/3','cancelled',false),gate,job('linux (engines floor)','success',true)],'rerun'],
  [[...base,job('linux shard 2/3','cancelled',false),job('linux (engines floor) shard 2/3','cancelled',false),gate,floorGate],'rerun'],
  [[...base,job('linux (engines floor) shard 2/3','cancelled',false),job('linux','success',true),floorGate],'rerun'],
  // A shard that failed in a step fails again on a rerun.
  [[...base,job('linux shard 2/3','failure',true),job('linux (engines floor) shard 2/3','cancelled',false),gate,floorGate],/another job failed/],
  // The floor shard not acquired does not explain a failure of "linux": the prefix is "<name> shard ", not "<name>".
  [[...base,job('linux (engines floor) shard 2/3','cancelled',false),gate,floorGate],/another job failed/],
  // The required check failing with every shard passed is its own failure, and nothing was left without a runner.
  [[...base,gate],/no job was cancelled before a step ran/],
 ];
 for(const [list,expected] of cases){
  const r=decide(t,{run,jobs:of(list),runs});
  if(typeof expected==='string')assert.equal(r.decision,expected,JSON.stringify(list.map(j=>[j.name,j.conclusion])));
  else{assert.equal(r.decision,'skip');assert.match(r.reason,expected);}
 }
});

// #2568: the ci.yml that quality contract 50 approves (TQP-ASC-TEST-SHARDS-CI-001, applied in a later PR) is kept as a
// fixture with the same bytes, so the rule above is checked against the job names that ci.yml really gives.
test('the approved sharded ci.yml names each shard "<required check> shard <i>/<n>", and its not-acquired shard is rerun',t=>{
 const text=fs.readFileSync(new URL('ci-shards-50.yml',fixtures),'utf8');
  const proposal=JSON.parse(fs.readFileSync(new URL('../.github/trusted-quality-proposals.json',import.meta.url),'utf8')).proposals.find(p=>p.proposalId==='TQP-ASC-TEST-SHARDS-CI-001');
 assert.equal(createHash('sha256').update(text).digest('hex'),proposal.targets.find(x=>x.name==='.github/workflows/ci.yml').afterSha256);
 const jobs={};
 for(const part of text.slice(text.indexOf('\njobs:\n')+7).split(/^(?= {2}[\w-]+:\n)/m)){const m=/^ {2}([\w-]+):\n/.exec(part);if(m)jobs[m[1]]=part;}
 // The required checks: one job, a matrix of the two names, run always and failing unless its shards' result is success.
 const gate=jobs.linux,checks=[...gate.matchAll(/^ {10}- check: (.+)$/gm)].map(m=>m[1]);
 assert.deepEqual(checks,['linux','linux (engines floor)']);
 assert.match(gate,/^ {4}name: \$\{\{ matrix\.check \}\}$/m);assert.match(gate,/^ {4}if: always\(\)$/m);
 assert.match(gate,/^ {4}needs: \[linux-shards, floor-shards\]$/m);
 assert.match(gate,/^ {10}RESULT: \$\{\{ matrix\.floor && needs\.floor-shards\.result \|\| needs\.linux-shards\.result \}\}$/m);
 assert.match(gate,/^ {10}test "\$RESULT" = success$/m);
 // Each shard job is named "<its required check> shard <i>/<n>", the prefix the rerun rule looks for.
 const names=[];
 for(const [id,check] of [['linux-shards','linux'],['floor-shards','linux (engines floor)']]){
  const total=Number(/node scripts\/test-shard\.mjs \$\{\{ matrix\.shard \}\}\/(\d+)$/m.exec(jobs[id])[1]);
  assert.equal(/^ {4}name: (.+) shard \$\{\{ matrix\.shard \}\}\/(\d+)$/m.exec(jobs[id])?.slice(1).join('|'),`${check}|${total}`,id);
  const shards=JSON.parse(/^ {8}shard: (\[[\d, ]+\])$/m.exec(jobs[id])[1]);
  assert.deepEqual(shards,Array.from({length:total},(_,i)=>i+1));
  names.push(...shards.map(i=>`${check} shard ${i}/${total}`));
 }
 // lint and npm pack run once, in one shard of Node.js 24.
 for(const command of ['npm run lint','npm pack --dry-run --json'])assert.equal(text.split(`run: ${command}\n`).length-1,1,command);
 // Any one shard not acquired, with its required check failed after it: rerun. The same shard failed in a step: skip.
 const {run}=notAcquired,runs={workflow_runs:[{id:run.id,run_number:run.run_number}]};
 const job=(name,conclusion,steps)=>({name,status:'completed',conclusion,steps:steps?[{name:'Run',status:'completed',conclusion}]:[]});
 for(const missing of names){
  const check=checks.find(c=>missing.startsWith(`${c} shard `)&&!checks.some(o=>o.length>c.length&&missing.startsWith(`${o} shard `)));
  const list=[...names.map(n=>n===missing?job(n,'cancelled',false):job(n,'success',true)),...checks.map(c=>job(c,c===check?'failure':'success',true))];
  assert.equal(decide(t,{run,jobs:{total_count:list.length,jobs:list},runs}).decision,'rerun',missing);
  const failedList=list.map(j=>j.name===missing?job(missing,'failure',true):j);
  assert.equal(decide(t,{run,jobs:{total_count:failedList.length,jobs:failedList},runs}).decision,'skip',missing);
 }
});

test('a run cancelled by a newer push is not rerun, though its job also has no step',t=>{
 for(const id of ['51186463115','51179138062']){
  const run=fixture(`${id}-run.json`),jobs=fixture(`${id}-jobs.json`);
  assert.equal(run.conclusion,'cancelled');assert.ok(jobs.jobs.some(job=>job.conclusion==='cancelled'&&job.steps.length===0));
  assert.deepEqual(decide(t,{run,jobs}),{decision:'skip',reason:'skip: run conclusion cancelled'},id);
 }
});

test('the rerun is skipped for an invalid attempt, a fork, other events, a newer run and a real failure, also at the limit',t=>{
 const {run,jobs}=notAcquired;
 const cases=[
  [{run:{...run,run_attempt:'2'},jobs},/attempt 2 is not a valid number/],
  [{run:{...run,run_attempt:0},jobs},/attempt 0 is not a valid number/],
  [{run:{...run,head_repository:{full_name:'fork/AGENTS.md'}},jobs},/a run of a fork/],
  [{run:{...run,head_repository:null},jobs},/a run of a fork/],
  [{run:{...run,event:'push'},jobs},/event push/],
  // #2547: a push run is rerun only on the default branch, which the event must name.
  [{run:{...run,event:'push',head_branch:'feature'},jobs,repository:{default_branch:'main'}},/event push/],
  [{run:{...run,event:'push',head_branch:'main'},jobs,repository:{default_branch:''}},/event push/],
  [{run:{...run,event:'push',head_branch:undefined},jobs,repository:{}},/event push/],
  // #2488: a failed merge group check has already removed its PR from the queue, so a rerun cannot merge it: the PR is queued again.
  [{run:{...run,event:'merge_group',head_branch:'gh-readonly-queue/main/pr-1-'+'a'.repeat(40)},jobs},/event merge_group/],
  [{run,jobs,runs:{workflow_runs:[{id:run.id+1,run_number:run.run_number+1},{id:run.id,run_number:run.run_number}]}},/a newer run/],
  [{run,jobs,runs:{}},/the run list is missing/],
  // A job that failed in a step: the run fails again anyway, so it waits for a fix instead.
  [{run,jobs:{...jobs,jobs:[...jobs.jobs,{name:'linux',status:'completed',conclusion:'failure',steps:[{name:'Test',status:'completed',conclusion:'failure'}]}],total_count:jobs.total_count+1}},/another job failed/],
  // A job cancelled after its steps started is a timeout or a cancel, not a missing runner.
  [{run,jobs:{...jobs,jobs:jobs.jobs.map(job=>job.conclusion==='cancelled'?{...job,steps:[{name:'Set up job',status:'completed',conclusion:'success'}]}:job)}},/no job was cancelled before a step ran/],
  [{run,jobs:{...jobs,total_count:jobs.total_count+1}},/the job list is incomplete/],
  // #2459: the event of an old attempt arrives after the run was rerun, or while the rerun runs: the old attempt is not rerun.
  [{run,jobs,current:{...run,run_attempt:2,status:'completed'}},/the run is now at attempt 2/],
  [{run,jobs,current:{...run,run_attempt:2,status:'queued',conclusion:null}},/the run is now at attempt 2/],
  [{run,jobs,current:{...run,status:'in_progress'}},/the run is now in_progress/],
  [{run,jobs,current:{}},/the current state of the run is missing/],
  // Fail closed: a missing id or number must not equal a missing one in the current run or the run list.
  [{run:{...run,id:undefined},jobs,current:{}},/the run has no valid id or number/],
  [{run:{...run,run_number:null},jobs,runs:{workflow_runs:[{id:run.id+1}]}},/the run has no valid id or number/],
  // M1: an entry of the run list without a valid id or number cannot be told apart from a newer run.
  [{run,jobs,runs:{workflow_runs:[{id:run.id+1}]}},/the run list has a run with no valid id or number/],
  [{run,jobs,runs:{workflow_runs:[{id:run.id,run_number:run.run_number},{id:'x',run_number:run.run_number+1}]}},/the run list has a run with no valid id or number/],
  [{run,jobs,runs:{workflow_runs:[{id:run.id},null]}},/the run list has a run with no valid id or number/],
 ];
 for(const [input,reason] of cases){const r=decide(t,input);assert.equal(r.decision,'skip',reason.source);assert.match(r.reason,reason);}
 // At the limit, a real failure, a cancel, a newer run or a stale event is still a plain skip, not an exhausted budget.
 const atLimit={...run,run_attempt:maxAttempt};
 for(const [input,reason] of [
  [{run:{...atLimit,conclusion:'cancelled'},jobs},/run conclusion cancelled/],
  [{run:atLimit,jobs:{...jobs,jobs:[...jobs.jobs,{name:'linux',status:'completed',conclusion:'failure',steps:[{name:'Test',status:'completed',conclusion:'failure'}]}],total_count:jobs.total_count+1}},/another job failed/],
  [{run:atLimit,jobs,runs:{workflow_runs:[{id:run.id+1,run_number:run.run_number+1}]}},/a newer run/],
  [{run:atLimit,jobs,current:{...atLimit,run_attempt:maxAttempt+1}},/the run is now at attempt/],
 ]){const r=decide(t,input);assert.equal(r.decision,'skip',reason.source);assert.match(r.reason,reason);}
});

test('a run not acquired again and again is rerun up to attempt 7, and at attempt 8 the exhausted budget is reported to its PR',t=>{
 const run=fixture('51366226620-run.json'),jobs=fixture('51366226620-jobs.json'),runs={workflow_runs:[{id:run.id,run_number:run.run_number}]};
 assert.equal(run.run_attempt,4);assert.equal(decide(t,{run,jobs,runs}).decision,'rerun','the 4th attempt of 51366226620');
 for(let attempt=1;attempt<=maxAttempt+1;attempt++){
  const r=decide(t,{run:{...run,run_attempt:attempt},jobs,runs});
  if(attempt<maxAttempt)assert.deepEqual(r,{decision:'rerun',reason:`rerun: run ${run.id} attempt ${attempt}`},String(attempt));
  else assert.deepEqual(r,{decision:'exhausted',reason:`exhausted: run ${run.id} attempt ${attempt} was not acquired by a runner, and ${maxAttempt} attempts is the limit`,prs:['2467']},String(attempt));
 }
 // Only a pull request whose base is this repository (by valid ids) and whose number is a positive integer is commented on;
 // a run with no such pull request is still reported in the summary.
 const last={...run,run_attempt:maxAttempt},base={repo:{id:run.repository.id}};
 assert.deepEqual(decide(t,{run:{...last,pull_requests:[{base,number:'1/../x'},{base,number:0},null,{number:7},{base:{repo:{id:run.repository.id+1}},number:5},{base,number:12}]},jobs,runs}).prs,['12']);
 for(const repository of [{...run.repository,id:undefined},{...run.repository,id:String(run.repository.id)}])
  assert.equal(decide(t,{run:{...last,repository,pull_requests:[{base:{repo:{id:repository.id}},number:12}]},jobs,runs}).prs,undefined);
 assert.equal(decide(t,{run:{...last,pull_requests:[{base:{repo:{}},number:12}],repository:{...run.repository,id:undefined}},jobs,runs}).prs,undefined);
 for(const pull_requests of [[],undefined,'2467'])assert.equal(decide(t,{run:{...last,pull_requests},jobs,runs}).decision,'exhausted');
 assert.equal(decide(t,{run:{...last,pull_requests:[]},jobs,runs}).prs,undefined);
});

test('the decision names the actor that started the attempt, to observe whether a GITHUB_TOKEN rerun raises workflow_run again',t=>{
 const {run,jobs}=notAcquired,dir=tempDir('asc-rerun-actor-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const files=['event.json','jobs.json','runs.json','current.json'].map(name=>path.join(dir,name)),attempt={...run,run_attempt:2,triggering_actor:{login:'github-actions[bot]'}};
 [{workflow_run:attempt},jobs,{workflow_runs:[]},attempt].forEach((value,i)=>fs.writeFileSync(files[i],JSON.stringify(value)));
 const r=spawnSync(process.execPath,['--input-type=module','-',...files],{input:decideSource,encoding:'utf8'});
 assert.equal(r.status,0,r.stderr);assert.equal(r.stdout.trim(),'rerun');assert.match(r.stderr,/^triggered by github-actions\[bot\]$/m);
});

test('the workflow triggers on the pull_request workflows by name, with only actions: write and pull-requests: write and no checkout',()=>{
 const names=fs.readdirSync(workflows).filter(file=>file.endsWith('.yml')&&file!=='rerun-not-acquired.yml').map(file=>fs.readFileSync(new URL(file,workflows),'utf8'))
  .filter(text=>/^on:\n {2}pull_request:\n/m.test(text)&&/\b(?:macos|windows)-latest\b/.test(text)).map(text=>/^name: (.+)$/m.exec(text)[1]).sort();
 assert.deepEqual(names,['Current Host worktree execution','macOS verification','v0.5 Linux品質検証']);
 const listed=JSON.parse(/^ {4}workflows: (\[.*\])$/m.exec(workflowText)[1]).sort();
 assert.deepEqual(listed,names);
 assert.match(workflowText,/^ {4}types: \[completed\]$/m);
 assert.match(workflowText,/^permissions:\n {2}actions: write\n {2}pull-requests: write\njobs:/m);
 assert.doesNotMatch(workflowText,/actions\/checkout|uses:/);
 // #2547: the job starts for a push run only on the default branch, and the run list is read with the event of the run
 // (the run: block test above sets RUN_EVENT itself, so the env line that fills it is checked here).
 assert.match(workflowText,/^ {4}if: >-\n {6}github\.event\.workflow_run\.conclusion == 'failure' &&\n {6}\(github\.event\.workflow_run\.event == 'pull_request' \|\|\n {7}\(github\.event\.workflow_run\.event == 'push' && github\.event\.workflow_run\.head_branch == github\.event\.repository\.default_branch\)\) &&\n {6}github\.event\.workflow_run\.head_repository\.full_name == github\.repository\n/m);
 assert.match(workflowText,/^ {10}RUN_EVENT: \$\{\{ github\.event\.workflow_run\.event \}\}$/m);
 assert.match(workflowText,/^ {10}HEAD_BRANCH: \$\{\{ github\.event\.workflow_run\.head_branch \}\}$/m);
 assert.match(runBlock,/-f branch="\$HEAD_BRANCH" -f event="\$RUN_EVENT" /);
 // The run: block reads values only from env; no expression is expanded into the script.
 assert.doesNotMatch(runBlock,/\$\{\{/);
 // The job condition does not stop at the limit, so the script can report an exhausted budget; the limit is in the script.
 assert.doesNotMatch(workflowText,/run_attempt </);assert.match(decideSource,new RegExp(`const maxAttempt=${maxAttempt};`));
});

test('the run: block calls the rerun API only when the decision is rerun, and reports an exhausted budget to the PR without failing',{skip:process.platform==='win32'&&'needs bash'},t=>{
 const dir=tempDir('asc-rerun-block-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const bin=path.join(dir,'bin');fs.mkdirSync(bin);
 // A stand-in for gh: logs its arguments and answers the two reads from files.
 fs.writeFileSync(path.join(bin,'gh'),'#!/bin/bash\nprintf \'%s\\n\' "$*" >> "$GH_LOG"\ncase "$*" in\n *"/attempts/"*"/jobs?"*) cat "$FIX_JOBS";;\n *"/workflows/"*"/runs"*) cat "$FIX_RUNS";;\n *rerun-failed-jobs*) ;;\n *"/issues/$FAIL_PR/comments"*) exit 1;;\n *"/issues/"*"/comments"*) ;;\n "api repos/"*"/actions/runs/"*) cat "$FIX_CURRENT";;\n *) exit 9;;\nesac\n',{mode:0o755});
 const script=path.join(dir,'run.sh');fs.writeFileSync(script,runBlock);
 const play=(name,run,jobs,runs,current=run,failPr='none',{repository,headBranch='fix/1-branch;$(exit 7)'}={})=>{
  const log=path.join(dir,`${name}.log`),summary=path.join(dir,`${name}-summary.md`),event=path.join(dir,`${name}-event.json`),jobsFile=path.join(dir,`${name}-jobs.json`),runsFile=path.join(dir,`${name}-runs.json`),currentFile=path.join(dir,`${name}-current.json`);
  fs.writeFileSync(event,JSON.stringify({workflow_run:run,...(repository?{repository}:{})}));fs.writeFileSync(jobsFile,JSON.stringify(jobs));fs.writeFileSync(runsFile,JSON.stringify(runs));fs.writeFileSync(currentFile,JSON.stringify(current));
  const r=spawnSync('bash',[script],{encoding:'utf8',env:{...process.env,FAIL_PR:failPr,PATH:`${bin}${path.delimiter}${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH}`,GH_LOG:log,FIX_JOBS:jobsFile,FIX_RUNS:runsFile,FIX_CURRENT:currentFile,
   GITHUB_EVENT_PATH:event,GITHUB_STEP_SUMMARY:summary,RUNNER_TEMP:dir,REPOSITORY:'example/repo',RUN_ID:String(run.id),RUN_ATTEMPT:String(run.run_attempt),WORKFLOW_ID:String(run.workflow_id),HEAD_BRANCH:headBranch,RUN_EVENT:run.event}});
  return {status:r.status,stdout:r.stdout,stderr:r.stderr,calls:fs.readFileSync(log,'utf8').trim().split('\n'),summary:fs.existsSync(summary)?fs.readFileSync(summary,'utf8'):''};
 };
 const {run,jobs}=notAcquired;
 const rerun=play('rerun',run,jobs,{workflow_runs:[{id:run.id,run_number:run.run_number}]});
 assert.equal(rerun.status,0,rerun.stderr);assert.equal(rerun.summary,'');
 assert.deepEqual(rerun.calls,[
  `api repos/example/repo/actions/runs/${run.id}/attempts/1/jobs?per_page=100`,
  `api -X GET repos/example/repo/actions/workflows/${run.workflow_id}/runs -f branch=fix/1-branch;$(exit 7) -f event=pull_request -f per_page=20`,
  `api repos/example/repo/actions/runs/${run.id}`,
  `api -X POST repos/example/repo/actions/runs/${run.id}/rerun-failed-jobs`]);
 // #2547: a push run on the default branch reads the push runs of that branch (so a newer merge is seen) and is rerun.
 const push={...run,event:'push',head_branch:'main'};
 const pushed=play('push',push,jobs,{workflow_runs:[{id:run.id,run_number:run.run_number}]},push,'none',{repository:{default_branch:'main'},headBranch:'main'});
 assert.equal(pushed.status,0,pushed.stderr);
 assert.deepEqual(pushed.calls,[
  `api repos/example/repo/actions/runs/${run.id}/attempts/1/jobs?per_page=100`,
  `api -X GET repos/example/repo/actions/workflows/${run.workflow_id}/runs -f branch=main -f event=push -f per_page=20`,
  `api repos/example/repo/actions/runs/${run.id}`,
  `api -X POST repos/example/repo/actions/runs/${run.id}/rerun-failed-jobs`]);
 const newerPush=play('push-newer',push,jobs,{workflow_runs:[{id:run.id+1,run_number:run.run_number+1},{id:run.id,run_number:run.run_number}]},push,'none',{repository:{default_branch:'main'},headBranch:'main'});
 assert.equal(newerPush.status,0,newerPush.stderr);assert.equal(newerPush.calls.length,3);assert.ok(!newerPush.calls.some(line=>line.includes('rerun-failed-jobs')));
 const cancelled=fixture('51179138062-run.json');
 const skipped=play('skip',cancelled,fixture('51179138062-jobs.json'),{workflow_runs:[]});
 assert.equal(skipped.status,0,skipped.stderr);assert.equal(skipped.calls.length,3);assert.ok(!skipped.calls.some(line=>line.includes('rerun-failed-jobs')));
 // #2459: the run was rerun after its event was sent, so the run read just before the POST is at a later attempt.
 const stale=play('stale',run,jobs,{workflow_runs:[{id:run.id,run_number:run.run_number}]},{...run,run_attempt:2,status:'queued'});
 assert.equal(stale.status,0,stale.stderr);assert.equal(stale.calls.length,3);assert.ok(!stale.calls.some(line=>line.includes('rerun-failed-jobs')));
 // #2470: at the limit the step does not POST a rerun; it comments on the PR, writes an error annotation and a summary that
 // say to rerun by hand, and ends with 0 (the run of this workflow belongs to the default branch's commit).
 const message=`Run https://github.com/example/repo/actions/runs/${run.id} was not acquired by a runner up to attempt ${maxAttempt}, the limit of automatic reruns. If it has not been rerun or replaced by a newer run since, rerun it by hand: \`gh run rerun ${run.id} --failed\``;
 const last={...run,run_attempt:maxAttempt,repository:{...run.repository,id:1},pull_requests:[{base:{repo:{id:1}},number:2467}]},exhausted=play('exhausted',last,jobs,{workflow_runs:[{id:run.id,run_number:run.run_number}]});
 assert.equal(exhausted.status,0,exhausted.stderr);assert.ok(!exhausted.calls.some(line=>line.includes('rerun-failed-jobs')));
 assert.deepEqual(exhausted.calls.slice(3),[`api -X POST repos/example/repo/issues/2467/comments -f body=${message}`]);
 assert.equal(exhausted.stdout,`::error title=Rerun budget exhausted::${message}\n`);assert.equal(exhausted.summary,`${message}\n`);
 // A failed comment is shown for that PR only, the next PR is still commented on, and the step still ends with 0.
 const two={...last,pull_requests:[{base:{repo:{id:1}},number:2467},{base:{repo:{id:1}},number:2468}]};
 const failed=play('exhausted-comment-fails',two,jobs,{workflow_runs:[{id:run.id,run_number:run.run_number}]},two,'2467');
 assert.equal(failed.status,0,failed.stderr);
 assert.deepEqual(failed.calls.slice(3).map(line=>line.split(' -f ')[0]),['api -X POST repos/example/repo/issues/2467/comments','api -X POST repos/example/repo/issues/2468/comments']);
 assert.equal(failed.stdout,`::error title=Rerun budget exhausted::${message}\n::warning title=PR comment failed::Could not comment on pull request #2467.\n`);
 assert.equal(failed.summary,`${message}\nCould not comment on pull request #2467.\n`);
 const noPr=play('exhausted-no-pr',{...last,pull_requests:[]},jobs,{workflow_runs:[{id:run.id,run_number:run.run_number}]});
 assert.equal(noPr.status,0,noPr.stderr);assert.equal(noPr.calls.length,3);assert.equal(noPr.summary,`${message}\n`);
});
