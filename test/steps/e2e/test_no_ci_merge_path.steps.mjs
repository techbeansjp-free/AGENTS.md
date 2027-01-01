// Moved 1:1 from test/test_no_ci_merge_path.mjs by scripts/bdd-codemod.mjs; the feature is test/features/e2e/test_no_ci_merge_path.feature.
// A repository with no CI, no required check and no light-path.json (a docs-only repository, or one that has just
// installed ASC): the files ASC distributes are not the project's tests, and the review chain's own verification is what
// local-check runs (or, for a chain without a test, what merge-check reads again) for requiredChecks.
import {tempDir} from '../../helpers/temp-dir.mjs';
import {Then,nodeTest} from '../../support/node-test.mjs';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import {spawnSync} from 'node:child_process';
import {setup,CLEAN,git} from '../../helpers/review-run-fixtures.mjs';
import {testEvidence,runVerification,reviewStateDir} from '../../../src/review-run.mjs';
import {chainVerification,chainTestOf} from '../../../src/review-record.mjs';
import {loadReviewStatus} from '../../../src/review-evidence.mjs';
import {localCheck,verifyLocalCheck} from '../../../src/local-check.mjs';
import {projectAssets} from '../../../src/project-assets.mjs';

const commitAll=(repo,message)=>{git(repo,'add','-A');git(repo,'-c','user.email=t@example.com','-c','user.name=t','commit','-qm',message);return git(repo,'rev-parse','HEAD');};

/** A docs-only project with ASC installed by project-assets (in a linked worktree, as project-assets requires). */
function installedDocs(t){
 const root=tempDir('asc-no-ci-docs-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const main=path.join(root,'main'),wt=path.join(root,'wt');fs.mkdirSync(main);
 git(main,'init','-q','-b','main');fs.writeFileSync(path.join(main,'README.md'),'# docs\n');commitAll(main,'docs');
 git(main,'worktree','add','-q','-b','asc',wt);
 const r=projectAssets(wt,{apply:true,registerSkill:true,registerClaudeSkill:true});
 assert.equal(r.applied??true,true);
 commitAll(wt,'install ASC');
 return wt;
}

// Given a docs-only project in which ASC installed its files (the spec templates under .agent-skill-chain/ match the test
// file names), When testEvidence reads HEAD, Then they are not the project's tests and --no-test is taken; a distributed
// test file the project changed, and a test file of the project's own, still are. A document is never a test, changed or not.
Then(...nodeTest('the files ASC installed are not tests of the project: --no-test is taken in a docs-only project with ASC installed',undefined,t=>{
 const wt=installedDocs(t);
 const listed=git(wt,'ls-files','-z').split('\0');
 assert(listed.some(f=>/^\.agent-skill-chain\/templates\/specs\/[^/]+\.md$/.test(f)),'the templates that used to count as tests are installed');
 assert.equal(testEvidence(wt),null);
 assert.equal(testEvidence(wt,'HEAD',{packageDigests:()=>new Map()}),null,'the templates are documents: not tests even without the digests');
 const verified=runVerification({worktree:wt,base:'HEAD',head:'HEAD',o:{noTest:'文書だけのproject'},config:null});
 assert.equal(verified.ok,true,verified.message);assert.equal(verified.unrun,true);
 // A template the project changed is still a document, not a test.
 const template=listed.find(f=>/^\.agent-skill-chain\/templates\/specs\/[^/]+\.md$/.test(f));
 fs.appendFileSync(path.join(wt,template),'\nchanged\n');const changed=commitAll(wt,'edit a template');
 assert.equal(testEvidence(wt,changed),null);
 git(wt,'checkout','-q','HEAD~1','--',template);commitAll(wt,'restore');assert.equal(testEvidence(wt),null);
 // The project's own test file, and a test file under .agent-skill-chain/ that the record does not list, are tests.
 fs.mkdirSync(path.join(wt,'docs/tests'),{recursive:true});fs.writeFileSync(path.join(wt,'docs/tests/a.test.mjs'),'');
 assert.match(testEvidence(wt,commitAll(wt,'own test')),/docs\/tests\/a\.test\.mjs/);
 git(wt,'rm','-q','docs/tests/a.test.mjs');commitAll(wt,'drop');
 fs.mkdirSync(path.join(wt,'.agent-skill-chain/project/tests'),{recursive:true});fs.writeFileSync(path.join(wt,'.agent-skill-chain/project/tests/b.test.mjs'),'');
 assert.match(testEvidence(wt,commitAll(wt,'unlisted')),/\.agent-skill-chain\/project\/tests\/b\.test\.mjs/);
 // The record at HEAD is the change's own: listing its test file there, with the file's true hash, does not hide it.
 const record=path.join(wt,'.agent-skill-chain/distribution.json'),data=JSON.parse(fs.readFileSync(record,'utf8'));
 const own=fs.readFileSync(path.join(wt,'.agent-skill-chain/project/tests/b.test.mjs'));
 data.files['.agent-skill-chain/project/tests/b.test.mjs']=createHash('sha256').update(own).digest('hex');fs.writeFileSync(record,JSON.stringify(data));
 const listed2=commitAll(wt,'listed in the HEAD record');
 assert.match(testEvidence(wt,listed2),/b\.test\.mjs/);
 // The base's record is trusted (an older install whose bytes differ from this package): with the base it is not a test.
 assert.equal(testEvidence(wt,listed2,{base:listed2}),null);
 assert.match(testEvidence(wt,listed2,{base:`${listed2}~1`}),/b\.test\.mjs/,'a base whose record does not list it');
 assert.match(testEvidence(wt,listed2,{packageDigests:()=>new Map()}),/b\.test\.mjs/,'without the package digests nor a base record, it counts');
 // A distributed test file the project changed is read as before (its bytes no longer match the base's record).
 fs.appendFileSync(path.join(wt,'.agent-skill-chain/project/tests/b.test.mjs'),'// changed\n');
 assert.match(testEvidence(wt,commitAll(wt,'edit the listed file'),{base:listed2}),/b\.test\.mjs/);
 git(wt,'rm','-q','.agent-skill-chain/project/tests/b.test.mjs');
 fs.writeFileSync(path.join(wt,'package.json'),JSON.stringify({scripts:{test:'node --test'}}));
 assert.match(testEvidence(wt,commitAll(wt,'manifest')),/package\.jsonのscripts\.test/);
},{mayskip:false}));

Then(...nodeTest('chainTestOf: the last command a re-check adopted, else the first review\'s command',undefined,()=>{
 // A re-check adopts a command beside a first review's only when it replaced a command whose output showed no count line.
 assert.equal(chainTestOf({test:'npm test'},['other']),'other');
 assert.equal(chainTestOf({test:'npm test'},[null,undefined]),'npm test');
 assert.equal(chainTestOf({test:null},[undefined,'a','',null,'b']),'b');
 assert.equal(chainTestOf({test:''},[]),null);assert.equal(chainTestOf(null,[]),null);
},{mayskip:false}));

/** A review-run chain (one first review) of the fixture repository, verified with `args` (the shared --test-command by default). */
async function reviewed(t,args=[]){
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const r=await f.run(['--request-file',f.requestFile,...args]);assert.equal(r.exitCode,0,r.stdout);
 const dir=path.join(reviewStateDir(f.repo),'001'),file=path.join(dir,'review','status.json');
 return {f,dir,file,entries:()=>loadReviewStatus([file]),head:git(f.repo,'rev-parse','HEAD'),base:git(f.repo,'rev-parse','main')};
}

// Given a base without testCommand and a review chain that review-run verified with a command, When local-check runs with
// that chain, Then it runs the command the Reviewer read on a clean checkout of the PR HEAD, and the evidence is bound to
// the HEAD, the chain and its records: another HEAD, a failed command, or a record changed afterwards fail.
Then(...nodeTest('local-check runs the command the review chain recorded when the base declares none, and its evidence is bound to the chain',undefined,async t=>{
 const {f,dir,entries,head,base}=await reviewed(t);
 const chain=chainVerification(entries());
 assert.equal(chain.test,f.given);assert.equal(chain.from,dir);
 const before=f.testRuns();
 // #2866 (review 003 H1): review-run passed the same command on this clean HEAD tree: that pass is taken, no test runs.
 const taken=localCheck(f.repo,{head,base,reviewStatus:entries()});
 assert.equal(taken.passed,true,JSON.stringify(taken));assert.equal(f.testRuns(),before,'not run again');
 assert.equal(taken.reused?.tree,git(f.repo,'rev-parse','HEAD^{tree}'));
 assert.equal(verifyLocalCheck(taken.evidence,{head,base,config:null,reviewStatus:entries()}),null,'merge-check takes it');
 // --fresh (reuse:false) runs it in the checkout.
 const result=localCheck(f.repo,{head,base,reviewStatus:entries(),reuse:false});
 assert.equal(result.passed,true,JSON.stringify(result));assert.equal(f.testRuns(),before+1,'the command ran once, in the checkout');
 const record=JSON.parse(fs.readFileSync(result.evidence,'utf8'));
 assert.equal(record.source,'review-chain');assert.equal(record.command,f.given);assert.deepEqual(record.chain.statusSha256,entries().map(e=>e.statusSha256));
 const verify=(options={})=>verifyLocalCheck(result.evidence,{head,base,config:null,reviewStatus:entries(),...options});
 assert.equal(verify(),null);
 assert.match(verify({head:'f'.repeat(40)}),/HEAD differs/);
 assert.match(verify({reviewStatus:null}),/no passing review chain/);
 // A declaration on the base decides as before: this evidence is not of it.
 assert.match(verify({config:{testCommand:['npm','test']}}),/command differs from testCommand on the base/);
 // The records the command was read from are bound: one changed after local-check fails the evidence.
 const verification=path.join(dir,'verification.json'),kept=fs.readFileSync(verification);
 fs.writeFileSync(verification,JSON.stringify({verification:'run',note:1})+'\n');
 assert.match(verify(),/changed after local-check/);fs.writeFileSync(verification,kept);assert.equal(verify(),null);
 const binding=path.join(dir,'binding.json'),bound=fs.readFileSync(binding);
 fs.writeFileSync(binding,JSON.stringify({...JSON.parse(bound),test:`${f.given} --other`}));
 assert.match(verify(),/does not name the command|differs from the command of the review chain/);
 fs.writeFileSync(binding,bound);
 const request=path.join(dir,'request.md'),asked=fs.readFileSync(request,'utf8');
 fs.writeFileSync(request,asked.replaceAll(`\`${f.given}\``,'`npm test`'));
 assert.match(chainVerification(entries()).problem,/does not name the command/,'a command the Reviewer did not read is not the chain\'s');
 assert.throws(()=>localCheck(f.repo,{head,base,reviewStatus:entries()}),/does not name the command/);
 fs.writeFileSync(request,asked);
 // A failing command is recorded and never passes.
 f.failTests(true);
 const failed=localCheck(f.repo,{head,base,reviewStatus:entries(),reuse:false});
 assert.equal(failed.passed,false);assert.match(verifyLocalCheck(failed.evidence,{head,base,config:null,reviewStatus:entries()}),/local-check failed/);
 f.failTests(false);
 // Without the chain there is nothing to run, and the error names both ways.
 assert.throws(()=>localCheck(f.repo,{head,base}),/declare testCommand .*--review-status/);
 // The CLI takes the chain after --review-status.
 const cli=spawnSync(process.execPath,[path.resolve('bin/asc-v05.mjs'),'local-check',f.repo,'--head',head,'--base',base,'--review-status',path.join(dir,'review','status.json')],{encoding:'utf8'});
 assert.equal(cli.status,0,cli.stderr+cli.stdout);assert.equal(JSON.parse(cli.stdout).source,'review-chain');
 const bad=spawnSync(process.execPath,[path.resolve('bin/asc-v05.mjs'),'local-check',f.repo,'--head',head,'--base',base,'--review-status'],{encoding:'utf8'});
 assert.notEqual(bad.status,0);
},{mayskip:false}));

// Given a chain review-run began with --no-test, When local-check is asked to run it, Then there is no command (merge-check
// reads such a chain itself); the chain reads as unrun until a re-check adopts a command.
Then(...nodeTest('a --no-test chain has no command for local-check and reads as unrun',undefined,async t=>{
 const {f,dir,entries,head,base}=await reviewed(t,['--no-test','文書だけのproject']);
 assert.deepEqual(Object.keys(chainVerification(entries())).sort(),['digests','unrun']);
 assert.throws(()=>localCheck(f.repo,{head,base,reviewStatus:entries()}),/ran no test \(--no-test\)/);
 const verification=path.join(dir,'verification.json');
 fs.writeFileSync(verification,JSON.stringify({verification:'run'})+'\n');
 assert.match(chainVerification(entries()).problem,/no test command of its own/,'a run verified in another way is not a chain without a test');
 fs.rmSync(verification);assert.match(chainVerification(entries()).problem,/verification\.json is missing/);
 // A status.json outside a review-run record has no chain verification.
 const outside=path.join(tempDir('asc-outside-'),'status.json');t.after(()=>fs.rmSync(path.dirname(outside),{recursive:true,force:true}));
 assert.match(chainVerification([{file:outside}]).problem,/not in a review-run record/);
},{mayskip:false}));

// Given a review whose declared test host-session's gate could not finish (past its bound: verification.json
// host-unconfirmed, as review-run records it), When merge-check reads the chain's verification, Then it is never a pass by
// itself: it names only the command, which local-check must run again to its end on the PR HEAD, and a run cut at its
// limit there fails (test_recheck_test_timeout.mjs). A no-test pass is only for a chain that is unrun throughout.
Then(...nodeTest('a test the re-check gate could not finish is not a passed verification for merge-check',undefined,async t=>{
 const {f,dir,entries,head,base}=await reviewed(t);
 const verification=path.join(dir,'verification.json'),kept=JSON.parse(fs.readFileSync(verification,'utf8'));
 fs.writeFileSync(verification,JSON.stringify({...kept,verification:'host-unconfirmed',why:'1800000 msで終わらない'})+'\n');
 const chain=chainVerification(entries());
 assert.equal(chain.unrun,undefined,'not the no-test route');assert.equal(chain.test,f.given,'only the command: local-check runs it again');
 f.failTests(true);
 const again=localCheck(f.repo,{head,base,reviewStatus:entries()});
 assert.equal(again.passed,false);assert.match(verifyLocalCheck(again.evidence,{head,base,config:null,reviewStatus:entries()}),/local-check failed/);
 f.failTests(false);
},{mayskip:false}));
