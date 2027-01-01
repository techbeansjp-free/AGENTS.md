import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {tempDir} from './helpers/temp-dir.mjs';

// #2859: the native-verification.yml that quality contract 52 approves (TQP-ASC-MACOS-PUSH-REUSE-001, applied in a later PR)
// is kept as a fixture with the same bytes. On a push to main its job "reuse" decides whether the PR run already tested the
// exact tree on macOS; only then the job macos runs on Ubuntu without its steps and passes on that result. These tests run
// the script text of the workflow (the repository has no YAML parser) with a fake gh that answers from recorded API shapes,
// and real jq for gh's --jq.
const text=fs.readFileSync(new URL('fixtures/native-verification-push-reuse/native-verification-52.yml',import.meta.url),'utf8');
const current=fs.readFileSync(new URL('../.github/workflows/native-verification.yml',import.meta.url),'utf8');
const proposal=JSON.parse(fs.readFileSync(new URL('../.github/trusted-quality-proposals.json',import.meta.url),'utf8')).proposals.find(p=>p.proposalId==='TQP-ASC-MACOS-PUSH-REUSE-001');
const jobsOf=yml=>{const jobs={};for(const part of yml.slice(yml.indexOf('\njobs:\n')+7).split(/^(?= {2}[\w-]+:\n)/m)){const m=/^ {2}([\w-]+):\n/.exec(part);if(m)jobs[m[1]]=part;}return jobs;};
const jobs=jobsOf(text);
const runOf=job=>/^ {8}run: \|\n((?: {10}.*\n)+)/m.exec(job)?.[1].split('\n').map(l=>l.slice(10)).join('\n');
const bash=process.platform!=='win32'&&spawnSync('bash',['-c','command -v jq'],{encoding:'utf8'}).status===0;
const sha256=s=>createHash('sha256').update(s).digest('hex');

test('the fixture is the native-verification.yml the proposal approves, from the file on main',()=>{
 assert.ok(proposal);
 const target=proposal.targets.find(x=>x.name==='.github/workflows/native-verification.yml');
 assert.equal(sha256(text),target.afterSha256);
 // Until the apply PR, the workflow is the one the proposal starts from.
 if(sha256(current)!==target.afterSha256)assert.equal(sha256(current),target.beforeSha256);
 assert.equal(proposal.fromVersion,51);assert.equal(proposal.toVersion,52);
});

// The base validator accepts a new proposal only from the trusted version and the trusted bytes (check_project_quality.ts).
// Contract 51 (TQP-ASC-MERGE-QUEUE-REUSE-001) is applied by #2872; until it is on main, this registration starts from the
// state that 51 leaves: the version 51 and the ci.yml of 51, so this PR merges after #2872 (review M1 of #2874).
test('the proposal starts from the version and bytes that main has, or that the proposal before it leaves',()=>{
 const all=JSON.parse(fs.readFileSync(new URL('../.github/trusted-quality-proposals.json',import.meta.url),'utf8')).proposals;
 const version=JSON.parse(fs.readFileSync(new URL('../package.json',import.meta.url),'utf8')).qualityContractVersion;
 const previous=all.find(p=>p.toVersion===proposal.fromVersion);
 assert.ok(version===proposal.fromVersion||version===proposal.toVersion||previous&&version===previous.fromVersion,`package.json is at ${version}`);
 const ci=fs.readFileSync(new URL('../.github/workflows/ci.yml',import.meta.url),'utf8');
 const bytes={'.github/workflows/native-verification.yml':current,'.github/workflows/ci.yml':ci};
 for(const target of proposal.targets.filter(x=>x.kind==='file')){
  const now=sha256(bytes[target.name]);
  if(now===target.afterSha256)continue; // the apply PR
  const left=previous?.targets.find(x=>x.name===target.name);
  assert.ok(now===target.beforeSha256||version!==proposal.fromVersion&&left&&left.beforeSha256===now&&left.afterSha256===target.beforeSha256,target.name);
 }
 assert.equal(proposal.targets.find(x=>x.kind==='packageField').beforeSha256,sha256(String(proposal.fromVersion)));
});

test('only the push decides; macos keeps its name, steps and checkout, and leaves macOS only when reuse was decided',()=>{
 const reuse=jobs.reuse;assert.ok(reuse);
 assert.match(reuse,/^ {4}if: github\.event_name == 'push'$/m);
 assert.match(reuse,/^ {4}runs-on: ubuntu-24\.04$/m);
 assert.match(reuse,/^ {6}actions: read$/m);assert.doesNotMatch(reuse,/write|continue-on-error|actions\/checkout/);
 const macos=jobs.macos;
 assert.match(macos,/^ {4}name: macos$/m);assert.match(macos,/^ {4}needs: reuse$/m);
 assert.match(macos,/^ {4}if: \$\{\{ !cancelled\(\) && github\.event_name != 'merge_group' \}\}$/m);
 assert.match(macos,/^ {4}runs-on: \$\{\{ needs\.reuse\.outputs\.reuse == 'true' && 'ubuntu-24\.04' \|\| 'macos-latest' \}\}$/m);
 // Every step of the current job is kept with the same run text; the ones before the tests are skipped on reuse, and the
 // tests chain off the setup-node step, so none of them runs on Ubuntu.
 const runs=job=>[...job.matchAll(/^ {8}run: (.+)$/gm)].map(m=>m[1]);
 for(const run of runs(jobsOf(current).macos))assert.ok(runs(macos).includes(run),run);
 for(const step of ['uses: actions/checkout@v4','uses: actions/setup-node@v4','name: Record actual platform'])
  assert.match(macos,new RegExp(`- ${step.replace(/[.@]/g,'\\$&')}\\n(?: {8}id: node\\n)? {8}if: needs\\.reuse\\.outputs\\.reuse != 'true'\\n`),step);
 for(const m of macos.matchAll(/^ {6}- name: "(?:Host protocol|worktree|Mac native):[^\n]*\n(?: {8}id: \w+\n)? {8}if: (.+)$/gm))
  assert.match(m[1],/^\$\{\{ !cancelled\(\) && steps\.(node|dependencies|codex)\.outcome == 'success' \}\}$/,m[0]);
 assert.match(macos,/- name: Reuse the macOS result of the PR run\n {8}if: needs\.reuse\.outputs\.reuse == 'true'\n/);
 // scripts/release.mjs still finds 1 checkout pinned to the PR HEAD.
 const steps=text.split(/\n(?=\s*- uses: actions\/checkout@)/).slice(1);
 assert.equal(steps.length,1);
 assert.match(steps[0].split(/\n\s*- (?:uses|name|run):/)[0],/^\s+ref: \$\{\{ github.event.pull_request.head.sha \}\}\s*$/m);
});

const sha=n=>n.repeat(40).slice(0,40),pushed=sha('a'),base=sha('b'),head=sha('c'),tree=sha('d'),other=sha('e');
const repo='o/r',branch='fix/7-x';
const prRun=(over={})=>({id:10,head_sha:head,head_branch:branch,event:'pull_request',path:'.github/workflows/native-verification.yml',head_repository:{full_name:repo},pull_requests:[],status:'completed',conclusion:'success',...over});
const queueRun=(over={})=>({id:20,head_sha:pushed,head_branch:`gh-readonly-queue/main/pr-7-${base}`,event:'merge_group',...over});
const macosJob=(over={})=>({name:'macos',status:'completed',conclusion:'success',steps:[{name:'Set up job'}],html_url:'https://github.com/o/r/actions/runs/10/job/1',...over});
const pull=(over={})=>({number:7,head:{sha:head,ref:branch,repo:{full_name:repo}},base:{ref:'main'},...over});
const route={
 pushed:`repos/${repo}/git/commits/${pushed}`,head:`repos/${repo}/git/commits/${head}`,compare:`repos/${repo}/compare/${base}...${head}`,
 queues:`repos/${repo}/actions/workflows/native-verification.yml/runs?event=merge_group&head_sha=${pushed}&per_page=100`,
 pull:`repos/${repo}/pulls/7`,branchPulls:`repos/${repo}/pulls?state=all&head=o:${branch}&per_page=100`,events:`repos/${repo}/issues/7/events?per_page=100`,
 runs:`repos/${repo}/actions/workflows/native-verification.yml/runs?event=pull_request&head_sha=${head}&per_page=100`,
 jobs:`repos/${repo}/actions/runs/10/jobs?filter=latest&per_page=100`,
};
function decide(t,routes,{ref='refs/heads/main'}={}){
 const dir=tempDir('asc-macos-reuse-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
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
 const r=spawnSync('bash',['--noprofile','--norc','-eo','pipefail','-c',runOf(jobs.reuse)],{env:{PATH:`${bin}${path.delimiter}${process.env.PATH}`,ROUTES:data,GITHUB_SHA:pushed,GITHUB_REF:ref,GITHUB_REPOSITORY:repo,GITHUB_OUTPUT:out},encoding:'utf8'});
 assert.equal(r.status,0,r.stderr);
 return {output:fs.readFileSync(out,'utf8'),log:r.stdout};
}
const routes=(over={})=>{
 const r={
  [route.pushed]:{tree:{sha:tree},parents:[{sha:base},{sha:head}]},
  [route.head]:{tree:{sha:tree},parents:[{sha:base}]},
  [route.compare]:{status:'ahead'},
  [route.queues]:{workflow_runs:[queueRun(),queueRun({id:21})]},
  [route.pull]:pull(),
  [route.branchPulls]:[pull()],
  [route.events]:[{id:1,event:'labeled'},{id:2,event:'head_ref_force_pushed'}],
  [route.runs]:{workflow_runs:[prRun({id:9,conclusion:'failure'}),prRun()]},
  [route.jobs]:{jobs:[macosJob()]},
  ...over,
 };
 for(const k of Object.keys(r))if(r[k]===undefined)delete r[k];
 return r;
};

test('the push reuses the PR macOS run only for the same tree from the queue with a successful newest run of that PR, and otherwise runs on macOS',{skip:!bash&&'needs bash and jq'},t=>{
 const reused=decide(t,routes());
 assert.equal(reused.output,'run=https://github.com/o/r/actions/runs/10/job/1\nreuse=true\n');
 assert.match(reused.log,/tested on macOS by https:\/\/github\.com\/o\/r\/actions\/runs\/10\/job\/1/);
 const runs=list=>routes({[route.runs]:{workflow_runs:list}});
 const full=[
  ['main moved (the trees differ)',routes({[route.head]:{tree:{sha:other}}})],
  ['a squash or a direct push (one parent)',routes({[route.pushed]:{tree:{sha:tree},parents:[{sha:base}]}})],
  ['the pushed commit cannot be read',routes({[route.pushed]:undefined})],
  ['the PR HEAD cannot be read',routes({[route.head]:undefined})],
  ['the PR HEAD does not contain the base (diverged)',routes({[route.compare]:{status:'diverged'}})],
  ['the PR HEAD is behind the base',routes({[route.compare]:{status:'behind'}})],
  ['the comparison cannot be read',routes({[route.compare]:undefined})],
  // Not from the merge queue: a direct merge has no merge_group run of this commit.
  ['no merge_group run (a direct merge)',routes({[route.queues]:{workflow_runs:[]}})],
  ['the merge_group runs cannot be read',routes({[route.queues]:undefined})],
  ['merge_group runs of two queue branches',routes({[route.queues]:{workflow_runs:[queueRun(),queueRun({id:21,head_branch:`gh-readonly-queue/main/pr-8-${base}`})]}})],
  ['a queue of another base',routes({[route.queues]:{workflow_runs:[queueRun({head_branch:`gh-readonly-queue/release/pr-7-${base}`})]}})],
  ['a queue on another base commit',routes({[route.queues]:{workflow_runs:[queueRun({head_branch:`gh-readonly-queue/main/pr-7-${other}`})]}})],
  ['a merge_group run of another commit only',routes({[route.queues]:{workflow_runs:[queueRun({head_sha:other})]}})],
  ['the PR cannot be read',routes({[route.pull]:undefined})],
  ['the PR HEAD moved',routes({[route.pull]:pull({head:{sha:other,ref:branch,repo:{full_name:repo}}})})],
  ['the PR is from a fork',routes({[route.pull]:pull({head:{sha:head,ref:branch,repo:{full_name:'x/r'}}})})],
  ['the PR head repository is gone',routes({[route.pull]:pull({head:{sha:head,ref:branch,repo:null}})})],
  ['the PR is into another base',routes({[route.pull]:pull({base:{ref:'release'}})})],
  ['a branch name jq could misread',routes({[route.pull]:pull({head:{sha:head,ref:'a"b',repo:{full_name:repo}}})})],
  ['another PR from the branch into another base',routes({[route.branchPulls]:[pull(),pull({number:8,base:{ref:'release'}})]})],
  ['another PR from the branch, now into the same base',routes({[route.branchPulls]:[pull(),pull({number:8})]})],
  ['the PRs of the branch cannot be read',routes({[route.branchPulls]:undefined})],
  ['the PRs of the branch do not list the PR',routes({[route.branchPulls]:[pull({number:5})]})],
  // CodeRabbit on #2872: an empty list read as 0 PRs other than the PR and passed in the ci.yml of quality contract 51.
  ['the PRs of the branch are an empty list',routes({[route.branchPulls]:[]})],
  ['the PR changed its base',routes({[route.events]:[{id:3,event:'base_ref_changed'}]})],
  ['the events cannot be read',routes({[route.events]:undefined})],
  ['the runs cannot be read',routes({[route.runs]:undefined})],
  ['no PR run',runs([])],
  ['the newest PR run failed',runs([prRun(),prRun({id:11,conclusion:'failure'})])],
  ['the newest PR run is still running',runs([prRun(),prRun({id:11,status:'in_progress',conclusion:null})])],
  ['only a run of another sha',runs([prRun({head_sha:other})])],
  ['only a run of another workflow file',runs([prRun({path:'.github/workflows/x.yml'})])],
  ['only a merge_group run',runs([prRun({event:'merge_group'})])],
  ['its own newest run failed, a newer run of another branch at the same HEAD passed',runs([prRun({conclusion:'failure'}),prRun({id:11,head_branch:'other'})])],
  ['only a run of a fork',runs([prRun({head_repository:{full_name:'x/r'}})])],
  ['the jobs cannot be read',routes({[route.jobs]:undefined})],
  ['no macos job',routes({[route.jobs]:{jobs:[]}})],
  ['the macos job was skipped',routes({[route.jobs]:{jobs:[macosJob({conclusion:'skipped',steps:[]})]}})],
  ['the macos job succeeded without a step',routes({[route.jobs]:{jobs:[macosJob({steps:[]})]}})],
  ['the macos job failed',routes({[route.jobs]:{jobs:[macosJob({conclusion:'failure'})]}})],
  ['two macos jobs',routes({[route.jobs]:{jobs:[macosJob(),macosJob()]}})],
 ];
 for(const [why,r] of full)assert.equal(decide(t,r).output,'reuse=false\n',why);
 for(const [why,ref] of [['a tag',`refs/tags/v1`],['no ref',''],['a branch name with a quote','refs/heads/ma"in'],['another branch','refs/heads/release']])
  assert.equal(decide(t,routes(),{ref}).output,'reuse=false\n',why);
 assert.equal(decide(t,routes({[route.compare]:{status:'identical'}})).output,'run=https://github.com/o/r/actions/runs/10/job/1\nreuse=true\n','the PR HEAD is the base');
});

