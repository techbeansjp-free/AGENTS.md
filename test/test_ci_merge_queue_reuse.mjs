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
const repo='o/r';
const pr=(number=7,ref='main')=>({number,base:{ref}});
const prRun=(over={})=>({id:10,head_sha:head,event:'pull_request',path:'.github/workflows/ci.yml',head_repository:{full_name:repo},pull_requests:[pr()],status:'completed',conclusion:'success',html_url:'https://github.com/o/r/actions/runs/10',...over});
const queueRef=`refs/heads/gh-readonly-queue/main/pr-7-${base}`;
function decide(t,routes,{headRef=queueRef,baseRef='refs/heads/main'}={}){
 const dir=tempDir('asc-ci-reuse-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const data=path.join(dir,'routes.json'),bin=path.join(dir,'bin'),out=path.join(dir,'out');
 fs.mkdirSync(bin);fs.writeFileSync(data,JSON.stringify(routes));fs.writeFileSync(out,'');
 // gh api <route> --jq <expr>: an unknown route fails as an API error does.
 fs.writeFileSync(path.join(bin,'gh'),`#!/usr/bin/env bash\n[ "$1" = api ] && [ "$3" = --jq ] || exit 2\njq -e --arg r "$2" 'has($r)' "$ROUTES" >/dev/null || { echo "HTTP 404" >&2; exit 1; }\njq -r --arg r "$2" ".[\\$r]|$4" "$ROUTES"\n`,{mode:0o755});
 const r=spawnSync('bash',['--noprofile','--norc','-eo','pipefail','-c',runOf(jobs.reuse)],{env:{PATH:`${bin}${path.delimiter}${process.env.PATH}`,ROUTES:data,GITHUB_SHA:queue,GITHUB_REPOSITORY:repo,GITHUB_OUTPUT:out,HEAD_REF:headRef,BASE_REF:baseRef},encoding:'utf8'});
 assert.equal(r.status,0,r.stderr);
 return {output:fs.readFileSync(out,'utf8'),log:r.stdout};
}
const routes=(over={})=>({
 [`repos/${repo}/git/commits/${queue}`]:{tree:{sha:tree},parents:[{sha:base},{sha:head}]},
 [`repos/${repo}/git/commits/${head}`]:{tree:{sha:tree},parents:[{sha:base}]},
 [`repos/${repo}/actions/workflows/ci.yml/runs?event=pull_request&head_sha=${head}&per_page=100`]:{workflow_runs:[prRun({id:9,conclusion:'failure'}),prRun()]},
 ...over,
});

test('the queue reuses the PR run only for the same tree with a successful newest PR run, and otherwise runs everything',{skip:!bash&&'needs bash and jq'},t=>{
 const runs=`repos/${repo}/actions/workflows/ci.yml/runs?event=pull_request&head_sha=${head}&per_page=100`;
 assert.equal(decide(t,routes()).output,'reuse=true\n');
 const full=[
  ['main moved (the trees differ)',routes({[`repos/${repo}/git/commits/${head}`]:{tree:{sha:other}}})],
  ['a squash (one parent)',routes({[`repos/${repo}/git/commits/${queue}`]:{tree:{sha:tree},parents:[{sha:base}]}})],
  ['the queue commit cannot be read',Object.fromEntries(Object.entries(routes()).slice(1))],
  ['the PR HEAD cannot be read',routes({[`repos/${repo}/git/commits/${head}`]:undefined})],
  ['the runs cannot be read',routes({[runs]:undefined})],
  ['no PR run',routes({[runs]:{workflow_runs:[]}})],
  ['the newest PR run failed',routes({[runs]:{workflow_runs:[prRun(),prRun({id:11,conclusion:'failure'})]}})],
  ['the newest PR run is still running',routes({[runs]:{workflow_runs:[prRun(),prRun({id:11,status:'in_progress',conclusion:null})]}})],
  ['only a run of another sha',routes({[runs]:{workflow_runs:[prRun({head_sha:other})]}})],
  ['only a run of another workflow file',routes({[runs]:{workflow_runs:[prRun({path:'.github/workflows/x.yml'})]}})],
  ['only a merge_group run',routes({[runs]:{workflow_runs:[prRun({event:'merge_group'})]}})],
  // The run of another PR on the same HEAD (into another base, or another number) or of a fork ran another workflow definition.
  ['its own newest run failed, a newer run of a PR into another base passed',routes({[runs]:{workflow_runs:[prRun({conclusion:'failure'}),prRun({id:11,pull_requests:[pr(7,'release')]})]}})],
  ['only a run of another PR number',routes({[runs]:{workflow_runs:[prRun({pull_requests:[pr(8)]})]}})],
  ['only a run of a fork (no pull_requests, another repository)',routes({[runs]:{workflow_runs:[prRun({pull_requests:[],head_repository:{full_name:'x/r'}})]}})],
  ['only a run of another repository that names the PR',routes({[runs]:{workflow_runs:[prRun({head_repository:{full_name:'x/r'}})]}})],
  ['a run without pull_requests',routes({[runs]:{workflow_runs:[prRun({pull_requests:undefined})]}})],
 ];
 for(const [why,r] of full){
  for(const k of Object.keys(r))if(r[k]===undefined)delete r[k];
  assert.equal(decide(t,r).output,'reuse=false\n',why);
 }
 // The queue ref names the PR; without it (or another base) nothing is reused. A base name jq could misread is not used.
 for(const [why,refs] of [['no head_ref',{headRef:''}],['a head_ref that is not the queue',{headRef:'refs/heads/feature'}],['another base',{baseRef:'refs/heads/release'}],['no base_ref',{baseRef:''}],['a base name with a quote',{baseRef:'refs/heads/ma"in'}]])
  assert.equal(decide(t,routes(),refs).output,'reuse=false\n',why);
 assert.equal(decide(t,routes(),{headRef:`gh-readonly-queue/main/pr-7-${base}`,baseRef:'main'}).output,'reuse=true\n','the ref names without refs/heads/');
});
