import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {tempDir} from './helpers/temp-dir.mjs';

// #2859: the ci.yml that quality contract 51 approves (TQP-ASC-MERGE-QUEUE-REUSE-001, applied in a later PR) is kept as a
// fixture with the same bytes. In the merge queue its job "reuse" decides whether the PR run already tested the exact
// tree; only then the shard jobs are skipped and the required checks linux and linux (engines floor) pass on that result.
// These tests run the script text of the workflow (the repository has no YAML parser) with a fake gh that answers from
// recorded API shapes, and real jq for gh's --jq.
const text=fs.readFileSync(new URL('fixtures/ci-merge-queue-reuse/ci-51.yml',import.meta.url),'utf8');
const proposal=JSON.parse(fs.readFileSync(new URL('../.github/trusted-quality-proposals.json',import.meta.url),'utf8')).proposals.find(p=>p.proposalId==='TQP-ASC-MERGE-QUEUE-REUSE-001');
const jobs={};
for(const part of text.slice(text.indexOf('\njobs:\n')+7).split(/^(?= {2}[\w-]+:\n)/m)){const m=/^ {2}([\w-]+):\n/.exec(part);if(m)jobs[m[1]]=part;}
const jobsOf=yml=>{const jobs={};for(const part of yml.slice(yml.indexOf('\njobs:\n')+7).split(/^(?= {2}[\w-]+:\n)/m)){const m=/^ {2}([\w-]+):\n/.exec(part);if(m)jobs[m[1]]=part;}return jobs;};
const runOf=job=>/^ {8}run: \|\n((?: {10}.*\n)+)/m.exec(job)?.[1].split('\n').map(l=>l.slice(10)).join('\n');
const bash=process.platform!=='win32'&&spawnSync('bash',['-c','command -v jq'],{encoding:'utf8'}).status===0;

test('the fixture is the ci.yml the proposal approves, from the ci.yml on main',()=>{
 assert.ok(proposal);
 const target=proposal.targets.find(x=>x.name==='.github/workflows/ci.yml');
 assert.equal(createHash('sha256').update(text).digest('hex'),target.afterSha256);
 assert.equal(proposal.fromVersion,50);assert.equal(proposal.toVersion,51);
});

test('only the merge queue decides; the shards run unless it decided reuse, and no checkout is added',()=>{
 const reuse=jobs.reuse;assert.ok(reuse);
 assert.match(reuse,/^ {4}if: github\.event_name == 'merge_group'$/m);
 assert.match(reuse,/^ {6}actions: read$/m);assert.doesNotMatch(reuse,/write|continue-on-error|actions\/checkout/);
 for(const id of ['linux-shards','floor-shards']){
  assert.match(jobs[id],/^ {4}needs: reuse$/m,id);
  assert.match(jobs[id],/^ {4}if: \$\{\{ !cancelled\(\) && needs\.reuse\.outputs\.reuse != 'true' \}\}$/m,id);
 }
 assert.match(jobs.linux,/^ {4}needs: \[reuse, linux-shards, floor-shards\]$/m);assert.match(jobs.linux,/^ {4}if: always\(\)$/m);
 assert.match(jobs.linux,/^ {10}REUSE: \$\{\{ needs\.reuse\.result == 'success' && needs\.reuse\.outputs\.reuse == 'true' \}\}$/m);
 // host-protocol is not gated, and scripts/release.mjs still finds 3 checkouts pinned to the PR HEAD.
 assert.doesNotMatch(jobs['host-protocol'],/needs:/);
 assert.equal(text.split(/\n(?=\s*- uses: actions\/checkout@)/).slice(1).length,3);
});

test('the required check passes on success, and on skipped shards only when reuse was decided',{skip:!bash&&'needs bash and jq'},()=>{
 const run=runOf(jobs.linux);assert.ok(run);
 for(const [result,reuse,pass] of [['success','false',true],['success','true',true],['skipped','true',true],['skipped','false',false],['skipped','',false],['failure','true',false],['cancelled','true',false],['','true',false],['failure','false',false]])
  assert.equal(spawnSync('bash',['-e','-c',run],{env:{PATH:process.env.PATH,CHECK:'linux',RESULT:result,REUSE:reuse},encoding:'utf8'}).status===0,pass,`${result}/${reuse}`);
});

const sha=n=>n.repeat(40).slice(0,40),queue=sha('a'),base=sha('b'),head=sha('c'),tree=sha('d'),other=sha('e');
const repo='o/r',branch='fix/7-x';
// GitHub lists every open PR whose HEAD matches in pull_requests, not the PR that started the run, so the script ignores it.
const prRun=(over={})=>({id:10,head_sha:head,head_branch:branch,event:'pull_request',path:'.github/workflows/ci.yml',head_repository:{full_name:repo},pull_requests:[],status:'completed',conclusion:'success',html_url:'https://github.com/o/r/actions/runs/10',...over});
const pull=(over={})=>({number:7,head:{sha:head,ref:branch,repo:{full_name:repo}},base:{ref:'main'},...over});
const queueRef=`refs/heads/gh-readonly-queue/main/pr-7-${base}`;
const route={
 queue:`repos/${repo}/git/commits/${queue}`,head:`repos/${repo}/git/commits/${head}`,compare:`repos/${repo}/compare/${base}...${head}`,pull:`repos/${repo}/pulls/7`,
 branchPulls:`repos/${repo}/pulls?state=all&head=o:${branch}&per_page=100`,events:`repos/${repo}/issues/7/events?per_page=100`,
 runs:`repos/${repo}/actions/workflows/ci.yml/runs?event=pull_request&head_sha=${head}&per_page=100`,
};
function decide(t,routes,{headRef=queueRef,baseRef='refs/heads/main',script=runOf(jobs.reuse)}={}){
 const dir=tempDir('asc-ci-reuse-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const data=path.join(dir,'routes.json'),bin=path.join(dir,'bin'),out=path.join(dir,'out');
 fs.mkdirSync(bin);fs.writeFileSync(data,JSON.stringify(routes));fs.writeFileSync(out,'');
 // gh api <route> [--paginate] --jq <expr>: an unknown route fails as an API error does; anything else is not expected.
 fs.writeFileSync(path.join(bin,'gh'),`#!/usr/bin/env bash
[ "$1" = api ] || exit 2
route=$2;shift 2
[ "$1" = --paginate ] && shift
[ "$1" = --jq ] && [ $# = 2 ] || exit 2
jq -e --arg r "$route" 'has($r)' "$ROUTES" >/dev/null || { echo "HTTP 404" >&2; exit 1; }
jq -r --arg r "$route" ".[\\$r]|$2" "$ROUTES"
`,{mode:0o755});
 const r=spawnSync('bash',['--noprofile','--norc','-eo','pipefail','-c',script],{env:{PATH:`${bin}${path.delimiter}${process.env.PATH}`,ROUTES:data,GITHUB_SHA:queue,GITHUB_REPOSITORY:repo,GITHUB_OUTPUT:out,HEAD_REF:headRef,BASE_REF:baseRef},encoding:'utf8'});
 assert.equal(r.status,0,r.stderr);
 return {output:fs.readFileSync(out,'utf8'),log:r.stdout};
}
const routes=(over={})=>{
 const r={
  [route.queue]:{tree:{sha:tree},parents:[{sha:base},{sha:head}]},
  [route.head]:{tree:{sha:tree},parents:[{sha:base}]},
  [route.compare]:{status:'ahead'},
  [route.pull]:pull(),
  [route.branchPulls]:[pull()],
  [route.events]:[{id:1,event:'labeled'},{id:2,event:'head_ref_force_pushed'}],
  [route.runs]:{workflow_runs:[prRun({id:9,conclusion:'failure'}),prRun()]},
  ...over,
 };
 for(const k of Object.keys(r))if(r[k]===undefined)delete r[k];
 return r;
};

test('the queue reuses the PR run only for the same tree with a successful newest run of that PR, and otherwise runs everything',{skip:!bash&&'needs bash and jq'},t=>{
 const reused=decide(t,routes());
 assert.equal(reused.output,'reuse=true\n');assert.match(reused.log,/tested by https:\/\/github\.com\/o\/r\/actions\/runs\/10/);
 const runs=list=>routes({[route.runs]:{workflow_runs:list}});
 const full=[
  ['main moved (the trees differ)',routes({[route.head]:{tree:{sha:other}}})],
  ['a squash (one parent)',routes({[route.queue]:{tree:{sha:tree},parents:[{sha:base}]}})],
  ['the queue commit cannot be read',routes({[route.queue]:undefined})],
  ['the PR HEAD cannot be read',routes({[route.head]:undefined})],
  // The same tree without the base in the PR HEAD: the PR run merged an older base whose ci.yml may differ (changed, then reverted).
  ['the PR HEAD does not contain the queue base (diverged)',routes({[route.compare]:{status:'diverged'}})],
  ['the PR HEAD is behind the queue base',routes({[route.compare]:{status:'behind'}})],
  ['the comparison cannot be read',routes({[route.compare]:undefined})],
  ['the PR cannot be read',routes({[route.pull]:undefined})],
  ['the PR HEAD moved',routes({[route.pull]:pull({head:{sha:other,ref:branch,repo:{full_name:repo}}})})],
  ['the PR is from a fork',routes({[route.pull]:pull({head:{sha:head,ref:branch,repo:{full_name:'x/r'}}})})],
  ['the PR head repository is gone',routes({[route.pull]:pull({head:{sha:head,ref:branch,repo:null}})})],
  ['the PR is into another base',routes({[route.pull]:pull({base:{ref:'release'}})})],
  ['a branch name jq could misread',routes({[route.pull]:pull({head:{sha:head,ref:'a"b',repo:{full_name:repo}}})})],
  // Another PR from the same branch into another base ran the ci.yml of that base (open or closed; GitHub lists it in
  // pull_requests of every run, so the runs cannot tell the PRs apart).
  ['another PR from the branch into another base',routes({[route.branchPulls]:[pull(),pull({number:8,base:{ref:'release'}})]})],
  // A PR retargeted to the base could have run under another base's ci.yml before; its events are not read, so any other PR
  // of the branch (even into the same base now, or closed) stops the reuse.
  ['another PR from the branch, now into the same base (retargeted), whose run is the newest success',{...routes({[route.branchPulls]:[pull(),pull({number:8})]}),[route.runs]:{workflow_runs:[prRun({conclusion:'failure'}),prRun({id:11})]}}],
  ['an earlier closed PR from the branch into the same base',routes({[route.branchPulls]:[pull(),pull({number:5,head:{sha:other,ref:branch,repo:{full_name:repo}}})]})],
  ['the only PR of the branch is listed into another base',routes({[route.branchPulls]:[pull({base:{ref:'release'}})]})],
  ['the PRs of the branch cannot be read',routes({[route.branchPulls]:undefined})],
  ['the PRs of the branch do not list the PR',routes({[route.branchPulls]:[pull({number:5})]})],
  ['the PR changed its base',routes({[route.events]:[{id:3,event:'base_ref_changed'}]})],
  ['the events cannot be read',routes({[route.events]:undefined})],
  ['the runs cannot be read',routes({[route.runs]:undefined})],
  ['no PR run',runs([])],
  ['the newest PR run failed',runs([prRun(),prRun({id:11,conclusion:'failure'})])],
  ['the newest PR run is still running',runs([prRun(),prRun({id:11,status:'in_progress',conclusion:null})])],
  ['only a run of another sha',runs([prRun({head_sha:other})])],
  ['only a run of another workflow file',runs([prRun({path:'.github/workflows/x.yml'})])],
  ['only a merge_group run',runs([prRun({event:'merge_group'})])],
  // Another branch at the same HEAD (its PR may be into another base), or a fork, ran another workflow definition.
  ['its own newest run failed, a newer run of another branch at the same HEAD passed',runs([prRun({conclusion:'failure'}),prRun({id:11,head_branch:'other',pull_requests:[{number:7,base:{ref:'main'}}]})])],
  ['only a run of a fork',runs([prRun({head_repository:{full_name:'x/r'}})])],
 ];
 for(const [why,r] of full)assert.equal(decide(t,r).output,'reuse=false\n',why);
 // The queue ref names the PR; without it (or another base) nothing is reused. A base name jq could misread is not used.
 for(const [why,refs] of [['no head_ref',{headRef:''}],['a head_ref that is not the queue',{headRef:'refs/heads/feature'}],['another base',{baseRef:'refs/heads/release'}],['no base_ref',{baseRef:''}],['a base name with a quote',{baseRef:'refs/heads/ma"in'}]])
  assert.equal(decide(t,routes(),refs).output,'reuse=false\n',why);
 assert.equal(decide(t,routes(),{headRef:`gh-readonly-queue/main/pr-7-${base}`,baseRef:'main'}).output,'reuse=true\n','the ref names without refs/heads/');
 assert.equal(decide(t,routes({[route.compare]:{status:'identical'}})).output,'reuse=true\n','the PR HEAD is the queue base');
});

// #2859 (CodeRabbit on #2872): in the ci.yml of contract 51, an empty list of the PRs of the branch made "others" 0 and
// passed. Contract 52 (TQP-ASC-MACOS-PUSH-REUSE-001) changes only that comparison; the list must name exactly the PR.
const text52=fs.readFileSync(new URL('fixtures/ci-merge-queue-reuse/ci-52.yml',import.meta.url),'utf8');
const proposal52=JSON.parse(fs.readFileSync(new URL('../.github/trusted-quality-proposals.json',import.meta.url),'utf8')).proposals.find(p=>p.proposalId==='TQP-ASC-MACOS-PUSH-REUSE-001');
test('contract 52 changes only the comparison of the PRs of the branch, from the ci.yml of contract 51',()=>{
 const target=proposal52?.targets.find(x=>x.name==='.github/workflows/ci.yml');assert.ok(target);
 assert.equal(target.beforeSha256,createHash('sha256').update(text).digest('hex'));
 assert.equal(target.afterSha256,createHash('sha256').update(text52).digest('hex'));
 const a=text.split('\n'),b=text52.split('\n');assert.equal(a.length,b.length);
 assert.deepEqual(a.flatMap((l,i)=>l===b[i]?[]:[i+1]),[64,65]);
});
test('contract 52 rejects an empty list of the PRs of the branch, which contract 51 accepted',{skip:!bash&&'needs bash and jq'},t=>{
 const script=runOf(jobsOf(text52).reuse),empty=routes({[route.branchPulls]:[]});
 assert.equal(decide(t,empty).output,'reuse=true\n','contract 51 (the defect)');
 assert.equal(decide(t,empty,{script}).output,'reuse=false\n');
 assert.equal(decide(t,routes(),{script}).output,'reuse=true\n');
 for(const list of [[pull(),pull({number:8})],[pull({number:5})],[pull({base:{ref:'release'}})]])assert.equal(decide(t,routes({[route.branchPulls]:list}),{script}).output,'reuse=false\n');
});
