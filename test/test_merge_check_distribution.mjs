// #2843: merge-check --distribution, and a first review that left the matched paths out (diff.distribution).
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {tempDir} from './helpers/temp-dir.mjs';
import {git,makeProject,makeRelease,update,REPO_ROOT} from './helpers/distribution-fixture.mjs';
import {distributionMatch,pathSetSha256} from '../src/distribution-match.mjs';
import {mergeCheck,distributionEvidenceProblem} from '../src/merge-check.mjs';
import {writeEvidence,mergeEvidenceDecision,EVIDENCE_DIR} from '../src/merge-evidence.mjs';

const dir=tempDir('asc-mcd-');
test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
const usage=fs.readFileSync(path.join(REPO_ROOT,'v05/USAGE.md'),'utf8'),newer={extra:{'v05/USAGE.md':`${usage}\n<!-- 0.5.2 -->\n`}};
const project=makeProject('0.5.1',dir),release=makeRelease('0.5.2',dir,newer);
const onlyHead=update(project,'0.5.2',dir,{options:newer});
git(project.wt,'checkout','-q','-B','mixed',project.base);
const mixedHead=update(project,'0.5.2',dir,{options:newer,change:wt=>fs.writeFileSync(path.join(wt,'src.js'),'1\n')});
// The fake GitHub answers with the real commits of the project (merge-world reads them when it is loaded).
process.env.ASC_TEST_HEAD=onlyHead;process.env.ASC_TEST_MAIN=project.base;
const {world,runner}=await import('./helpers/merge-world.mjs');
const match=options=>distributionMatch({...options,fetch:()=>release,version:'0.5.2'});
const args={repo:'o/r',pr:7,head:onlyHead,base:'main',distribution:true};
const run=(w=world(),deps={})=>mergeCheck(args,{runner:runner(w),sleep:()=>{},localWorktree:project.wt,matchDistribution:match,...deps});

test('a distribution-only update passes merge-check --distribution without a review, with the required checks',()=>{
 const r=run();
 const d=r.items.find(i=>i.name==='distribution');
 assert.equal(d.status,'pass',d.detail);assert.equal(d.match,'distribution-only');
 assert.equal(r.items.find(i=>i.name==='requiredChecks').status,'pass');
 assert.ok(!r.items.some(i=>i.name==='reviewEvidence'));
 assert.equal(r.passed,true,JSON.stringify(r.items.filter(i=>!['pass','info','not-applicable'].includes(i.status))));
});
test('the required checks are still needed: a failed check fails the distribution-only update',()=>{
 const w=world();w.runs=[{...w.runs[0],conclusion:'failure'}];w.rollup=[{...w.rollup[0],conclusion:'FAILURE'}];
 const r=run(w);
 assert.equal(r.items.find(i=>i.name==='distribution').status,'pass');
 assert.notEqual(r.items.find(i=>i.name==='requiredChecks').status,'pass');assert.equal(r.passed,false);
});
test('a mixed change does not pass --distribution: it is reviewed on the normal path',()=>{
 const w=world();w.pr.headRefOid=mixedHead;
 const r=mergeCheck({...args,head:mixedHead},{runner:runner(w),sleep:()=>{},localWorktree:project.wt,matchDistribution:match});
 const d=r.items.find(i=>i.name==='distribution');
 assert.equal(d.status,'fail');assert.equal(d.match,'mixed');assert.deepEqual(d.residual,['src.js']);assert.match(d.detail,/review-run/);
 assert.equal(r.passed,false);
});
test('a release that cannot be checked fails --distribution (fail closed)',()=>{
 const r=run(world(),{matchDistribution:options=>distributionMatch({...options,fetch:()=>{throw Error('offline');},version:'0.5.2'})});
 assert.equal(r.items.find(i=>i.name==='distribution').status,'fail');assert.equal(r.passed,false);
});
test('--distribution excludes --light, --reviewed, --review-status and --after-merge',()=>{
 for(const extra of [{light:true},{reviewed:onlyHead},{reviewStatus:['x']},{afterMerge:true}])
  assert.throws(()=>mergeCheck({...args,...extra},{runner:runner(world())}),/mutually exclusive/);
});
test('the merge hook takes the pass of --distribution like any other pass (ASC_MERGE_GUARD=1)',()=>{
 const r=run();assert.equal(r.passed,true);
 const root=tempDir('asc-mcd-evidence-',dir);fs.mkdirSync(path.join(root,'.git'));
 const e=writeEvidence(r,{cwd:root});assert.equal(e.written,true,e.reason);
 const input={tool_name:'Bash',tool_input:{command:`gh pr merge 7 --repo o/r --merge --match-head-commit ${onlyHead}`},cwd:root};
 const d=mergeEvidenceDecision(input,{env:{ASC_MERGE_GUARD:'1'},evidenceDir:path.join(root,'.git',EVIDENCE_DIR)});
 assert.ok(d===null||d.decision!=='deny',JSON.stringify(d));
});
test('a first review that left paths to the match is taken only when the match gives the same paths now',()=>{
 const m=match({cwd:project.wt,mergeBase:project.base,head:mixedHead});assert.equal(m.kind,'mixed');
 const entry=d=>({file:'s/status.json',status:{targetDirectory:project.wt,targetHead:mixedHead,review:{kind:'initial'},diff:{mergeBase:project.base,distribution:d}}});
 const record={excluded:m.excluded.length,excludedSha256:m.excludedSha256,excludedPathList:m.excluded};
 assert.equal(distributionEvidenceProblem([entry(record)],match),null);
 assert.match(distributionEvidenceProblem([entry({...record,excludedSha256:'0'.repeat(64)})],match),/invalid distribution record/);
 const fewer=m.excluded.slice(1);
 assert.match(distributionEvidenceProblem([entry({excluded:fewer.length,excludedSha256:pathSetSha256(fewer),excludedPathList:fewer})],match),/not the ones the release matches/);
 assert.match(distributionEvidenceProblem([entry(record)],options=>distributionMatch({...options,fetch:()=>{throw Error('offline');},version:'0.5.2'})),/not the ones the release matches/);
 const recheck=entry(record);recheck.status.review.kind='remediation';
 assert.match(distributionEvidenceProblem([recheck],match),/only a first review/);
 assert.equal(distributionEvidenceProblem([{file:'x',status:{diff:{}}}],match),null);
});
// A base with no required check: the distribution-only update has no review chain to carry its test.
const noRequired=(lightPath=null)=>{
 const w=world();w.rules=[];w.runs=[];w.rollup=[];
 const base=runner(w);
 return args=>{
  if(/contents\/\.agent-skill-chain\/light-path\.json/.test(args[1]??''))return lightPath?{status:0,stdout:JSON.stringify({content:Buffer.from(JSON.stringify(lightPath)).toString('base64'),size:1}),stderr:''}:{status:1,stdout:'',stderr:'gh: Not Found (HTTP 404)'};
  if(/protection/.test(args[1]??''))return {status:1,stdout:'',stderr:'gh: Not Found (HTTP 404)'};
  return base(args);
 };
};
test('without a required check or a testCommand, a distribution-only update of a project without tests passes on its own',()=>{
 const r=mergeCheck(args,{runner:noRequired(),sleep:()=>{},localWorktree:project.wt,matchDistribution:match});
 const c=r.items.find(i=>i.name==='requiredChecks');
 assert.equal(c.status,'pass',c.detail);assert.equal(c.source,'distribution-no-test');
});
test('without a required check, a base that declares testCommand needs its local-check (no review chain is asked for)',()=>{
 const r=mergeCheck(args,{runner:noRequired({testCommand:['npm','test']}),sleep:()=>{},localWorktree:project.wt,matchDistribution:match});
 const c=r.items.find(i=>i.name==='requiredChecks');
 assert.equal(c.status,'missing');assert.match(c.detail,/local-check/);assert.equal(r.passed,false);
});
test('without a required check or a testCommand, a distribution-only update of a project with tests needs a check',()=>{
 const r=mergeCheck(args,{runner:noRequired(),sleep:()=>{},localWorktree:project.wt,matchDistribution:match,testEvidence:()=>'test/a.test.js'});
 const c=r.items.find(i=>i.name==='requiredChecks');
 assert.equal(c.status,'missing');assert.match(c.detail,/has tests \(test\/a\.test\.js\): declare testCommand/);assert.doesNotMatch(c.detail,/--review-status/);
});
