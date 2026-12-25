import {tempDir} from './helpers/temp-dir.mjs';
import {deliveredNotice} from './helpers/delivered-notice.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {reviewDiff,diagnoseFailure,sessionOptions,runHostSession,preparedNextStep,remediationNote,hostSessionSummary,baseMergesSince} from '../src/host-session.mjs';
import {MAX_BASE_MERGES} from '../src/base-merge.mjs';
import {shellArg} from '../src/guidance-section.mjs';
import {verifyEvidenceChain,loadReviewStatus,parseVerdict} from '../src/review-evidence.mjs';
import {fixture,git,conflictingMerge,linkedTarget,subagentFixture,recheckFixture,gateFixture,CLEAN,conflictMerge,noteOfResult} from './helpers/host-session-fixtures.mjs';
test('#2306: a High or Medium from the check of base merge resolutions is fixed and re-checked like a first review, at most twice; Low only is recorded',async t=>{
 const f=recheckFixture(t);
 f.commit('shared.txt','PR VERSION\n','pr change');
 const first=await f.review(CLEAN,{diffBase:f.branch});
 conflictMerge(f);
 const check=await f.review('M1 the resolution drops the base line\nASC-REVIEW high=0 medium=1 low=0\n',{previousReviews:[first.outputDir]});
 assert.deepEqual([check.status.review.kind,check.status.review.round],['merge-resolution',0]);
 // The line before the verdict gives the re-check command, as after a first review; the limited paths are not a split review.
 const note=noteOfResult(check.outputDir);
 assert(note.startsWith('ASCの是正')&&note.includes('1回だけ再確認をする: node ')&&note.includes(`--previous-review ${shellArg(fs.realpathSync(check.outputDir))} `)&&!note.includes('--diff-pathで分けた'),note);
 assert.match(verifyEvidenceChain(loadReviewStatus([first.outputDir,check.outputDir])).reason,/reports high=0 medium=1; fix all findings together, then run one re-check/);
 f.commit('shared.txt','PR AND BASE FIXED\n');
 const one=await f.review('M1 still\nASC-REVIEW high=0 medium=1 low=0\n',{previousReviews:[check.outputDir]});
 assert.deepEqual([one.status.review.kind,one.status.review.round],['remediation',1]);
 assert(one.sent.includes('## ASC re-check after remediation')&&one.sent.includes('M1 the resolution drops the base line'),'The re-check gets the findings of the check');
 f.commit('shared.txt','PR AND BASE FIXED AGAIN\n');
 const two=await f.review('M1 resolved\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[one.outputDir]});
 assert.deepEqual([two.status.review.kind,two.status.review.round],['remediation',2]);
 const chain=verifyEvidenceChain(loadReviewStatus([first.outputDir,check.outputDir,one.outputDir,two.outputDir]));
 assert.equal(chain.ok,true,chain.reason);assert.equal(chain.reviewed,two.status.targetHead);
 f.commit('marker.txt','MORE\n');
 const more=await f.review(CLEAN,{previousReviews:[two.outputDir]});
 assert.deepEqual([more.status.review.kind,more.status.review.round],['delta',0]);
 assert.equal(verifyEvidenceChain(loadReviewStatus([first.outputDir,check.outputDir,one.outputDir,two.outputDir,more.outputDir])).ok,true);
 // Two re-checks with a finding left: the loop stops, also in this part of the chain.
 const g=recheckFixture(t);
 g.commit('shared.txt','PR VERSION\n','pr change');
 let previous=await g.review(CLEAN,{diffBase:g.branch});
 conflictMerge(g);
 previous=await g.review('H1\nASC-REVIEW high=1 medium=0 low=0\n',{previousReviews:[previous.outputDir]});
 for(const round of [1,2]){g.commit('marker.txt',`FIX ${round}\n`);previous=await g.review('H1 still\nASC-REVIEW high=1 medium=0 low=0\n',{previousReviews:[previous.outputDir]});assert.equal(previous.status.review.round,round);}
 assert(noteOfResult(previous.outputDir).includes('判断者へ報告'),noteOfResult(previous.outputDir));
 g.commit('marker.txt','FIX 3\n');
 await assert.rejects(g.review('x',{previousReviews:[previous.outputDir]}),/2 re-checks have been run\. Stop and report/);
 // Low only: recorded, no command (a fix after it gets a re-check of its diff alone, #2411).
 const l=recheckFixture(t);
 l.commit('shared.txt','PR VERSION\n','pr change');
 const lFirst=await l.review(CLEAN,{diffBase:l.branch});
 conflictMerge(l);
 const low=await l.review('L1 wording\nASC-REVIEW high=0 medium=0 low=1\n',{previousReviews:[lFirst.outputDir]});
 const lowNote=noteOfResult(low.outputDir);
 assert(lowNote.startsWith('ASCの是正')&&lowNote.includes('直さずPRへ記録する')&&lowNote.includes('足したcommitの差分だけを再確認する')&&!lowNote.includes('node '),lowNote);
 // #2310: no command to run (a commit after it gets a re-check of its diff, #2411), but the way a hand-resolved base merge
 // is still checked.
 assert(lowNote.includes('baseの取込みで手で解消したものだけは、同じ--previous-review <この出力先>で解消だけを確認できる'),lowNote);
});
// #2306 (astra M1): both sides made the same change to a path. The launch and merge-check share one judgement
// (base-merge.mjs): such a merge is clean on both sides, so the launch has nothing to check and merge-check accepts it
// (test_merge_check: "the reviewed HEAD accepts only a chain of clean merges"). The same content under another mode is
// not clean, and the launch then has the path to show.
test('#2306: a base merge where both sides made the same change is clean for the launch as for merge-check; a mode the merge changed is checked',async t=>{
 const f=recheckFixture(t);
 f.commit('same.txt','SAME\n','pr change');
 const first=await f.review(CLEAN,{diffBase:f.branch});
 fs.writeFileSync(path.join(f.primary,'same.txt'),'SAME\n');git(f.primary,'add','same.txt');git(f.primary,'commit','-m','base makes the same change');
 git(f.target,'merge','--no-edit',f.branch);
 await assert.rejects(f.review('x',{previousReviews:[first.outputDir]}),/there is nothing to re-check \(merge-check accepts clean merges of the base, also where both sides made the same change to a path\)\. If merge-check still reports one of them as not clean, GitHub and this clone read the merge differently .*update the base and run this command again/);
 // The base moves again, both sides change same.txt alike, and the merge makes it executable: not clean, so it is checked.
 const g=recheckFixture(t);
 g.commit('same.txt','SAME\n','pr change');
 const gFirst=await g.review(CLEAN,{diffBase:g.branch});
 fs.writeFileSync(path.join(g.primary,'same.txt'),'SAME\n');git(g.primary,'add','same.txt');git(g.primary,'commit','-m','base makes the same change');
 git(g.target,'merge','--no-commit','--no-ff',g.branch);fs.chmodSync(path.join(g.target,'same.txt'),0o755);git(g.target,'add','same.txt');git(g.target,'commit','--no-edit');
 const check=await g.review(CLEAN,{previousReviews:[gFirst.outputDir]});
 assert.deepEqual([check.status.review.kind,check.status.diff.coveredPathList],['merge-resolution',['same.txt']]);
});
// #2306 (astra M3): the base added an authorization condition and the resolution kept the PR side, so the line is gone
// only on the base side: the diff from the reviewed HEAD shows nothing on that path, the base-side diff shows the removal.
// The authorization rules still come with the check.
test('#2306: an authorization line that only the base-side diff shows still brings the authorization review rules',async t=>{
 const f=recheckFixture(t);
 f.commit('guard.mjs','export function canEdit(doc){\n return true;\n}\n','pr change');
 const first=await f.review(CLEAN,{diffBase:f.branch});
 fs.writeFileSync(path.join(f.primary,'guard.mjs'),'export function canEdit(doc){\n if(!doc.owner)return false;\n return false;\n}\n');git(f.primary,'add','guard.mjs');git(f.primary,'commit','-m','base adds an owner check');
 conflictingMerge(f.target,f.branch,'The merge conflicts on guard.mjs');
 git(f.target,'checkout','--ours','guard.mjs');git(f.target,'add','guard.mjs');git(f.target,'commit','--no-edit');
 const check=await f.review(CLEAN,{previousReviews:[first.outputDir]});
 assert.equal(check.status.review.kind,'merge-resolution');
 const diffText=check.sent.slice(check.sent.indexOf('## ASC review diff'));
 assert(!diffText.includes('doc.owner'),'The diff from the reviewed HEAD does not show the dropped line');
 assert(check.sent.includes('-  if(!doc.owner)return false;')||check.sent.includes('- if(!doc.owner)return false;'),'The base-side diff shows it');
 assert(check.sent.includes('## ASC authorization review')&&check.sent.includes('guard.mjs'),'The authorization rules come with the check');
});
// #2306 (astra §5, rejection "an unreviewed caller is added"): a resolution that also adds a file of its own (a new
// caller of the changed code) is not a clean merge: the new file is in the check, not left out as a base change.
test('#2306: a hand resolution that adds its own file puts that file in the check of the resolution',async t=>{
 const f=recheckFixture(t);
 f.commit('shared.txt','PR VERSION\n','pr change');
 const first=await f.review(CLEAN,{diffBase:f.branch});
 fs.writeFileSync(path.join(f.primary,'shared.txt'),'BASE VERSION\n');git(f.primary,'add','shared.txt');git(f.primary,'commit','-m','base');
 conflictingMerge(f.target,f.branch,'The merge conflicts on shared.txt');
 fs.writeFileSync(path.join(f.target,'shared.txt'),'PR AND BASE\n');fs.writeFileSync(path.join(f.target,'caller.mjs'),'import "./shared.mjs";\n');
 git(f.target,'add','shared.txt','caller.mjs');git(f.target,'commit','--no-edit');
 const check=await f.review(CLEAN,{previousReviews:[first.outputDir]});
 assert.deepEqual([check.status.review.kind,check.status.diff.coveredPathList],['merge-resolution',['caller.mjs','shared.txt']]);
 assert(check.sent.includes('+import "./shared.mjs";'),'The added caller is sent');
});
// #2310 (CodeRabbit on #2309): the launch takes a range as base merges only where merge-check does. merge-check walks the
// first parents from the HEAD and must reach the previous review's HEAD within MAX_BASE_MERGES merges (baseMergesOnly).
test('#2310: base merges since the reviewed HEAD count only on its first-parent line and up to the merges merge-check follows',t=>{
 const root=tempDir('asc-base-merges-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const {primary,target}=linkedTarget(root),base=git(primary,'rev-parse','--abbrev-ref','HEAD');
 const since=previousHead=>baseMergesSince({targetDirectory:target,targetHead:git(target,'rev-parse','HEAD'),previousHead,base});
 const baseCommit=(file,text)=>{fs.writeFileSync(path.join(primary,file),text);git(primary,'add',file);git(primary,'commit','-m','base');};
 fs.writeFileSync(path.join(target,'pr.txt'),'PR\n');git(target,'add','pr.txt');git(target,'commit','-m','pr');
 const reviewed=git(target,'rev-parse','HEAD');
 // The reviewed HEAD reached the PR only through the base: the base merged it, and the PR moved onto that merge. The
 // commit is a merge whose second parent is on the base, but its first parent is the base, not the reviewed HEAD.
 git(primary,'merge','--no-ff','--no-edit','review-target');git(target,'merge','--no-edit',base);
 const sideways=since(reviewed);
 assert.deepEqual(sideways,{only:false,why:sideways.why});assert.match(sideways.why,/is not the first parent of/);
 // The same base merged into the reviewed HEAD as its first parent is a range of base merges.
 git(target,'reset','--hard',reviewed);baseCommit('b1.txt','B1\n');git(target,'merge','--no-ff','--no-edit',base);
 const {only:one,merges:oneMerge}=since(reviewed);assert.deepEqual([one,oneMerge.length],[true,1]);
 // MAX_BASE_MERGES merges are a range; one more is refused before any launch, and the way on is a full review.
 for(let n=2;n<=MAX_BASE_MERGES;n++){baseCommit(`b${n}.txt`,`B${n}\n`);git(target,'merge','--no-ff','--no-edit',base);}
 const {only:most,merges:mostMerges}=since(reviewed);assert.deepEqual([most,mostMerges.length],[true,MAX_BASE_MERGES]);
 baseCommit('last.txt','LAST\n');git(target,'merge','--no-ff','--no-edit',base);
 assert.throws(()=>since(reviewed),new RegExp(`${MAX_BASE_MERGES+1} merges of ${base} follow .*more than the ${MAX_BASE_MERGES} .*--diff-base ${base}`,'s'));
});
test('host-session prints the summary once when stdout and stderr are one reader, and on both when they are apart',t=>{
 const {options}=fixture(t,'claude');fs.writeFileSync(options.promptFile,'review\n');
 const tmp=tempDir('asc-session-once-');t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
 const q=s=>`'${s.replace(/'/g,`'\\''`)}'`,cmd=`${q(process.execPath)} bin/asc-v05.mjs host-session claude ${q(options.cwd)} --name n --prompt-file ${q(options.promptFile)} --executable ${q(options.executable)}`;
 const merged=spawnSync('/bin/sh',['-c',`${cmd} 2>&1`],{encoding:'utf8',env:{...process.env,TMPDIR:tmp}});
 assert.equal(merged.status,0,merged.stdout);
 const lines=merged.stdout.trimEnd().split('\n');
 assert.equal(lines.filter(l=>l.startsWith('ASC host-session: completed')).length,1,merged.stdout);
 assert.match(lines.at(-1),/^ASC host-session: completed result=(?:"(?:[^"\\]|\\.)*"|\S+) status=(?:"(?:[^"\\]|\\.)*"|\S+)$/);
 const apart=spawnSync('/bin/sh',['-c',cmd],{encoding:'utf8',env:{...process.env,TMPDIR:tmp}});
 assert.match(apart.stdout,/ASC host-session: completed result=(?:"(?:[^"\\]|\\.)*"|\S+) status=(?:"(?:[^"\\]|\\.)*"|\S+)\n$/);
 assert.match(apart.stderr,/ASC host-session: completed result=(?:"(?:[^"\\]|\\.)*"|\S+) status=(?:"(?:[^"\\]|\\.)*"|\S+)\n$/);
 // A note on stderr (a raised --model) keeps the summary last there too, also merged.
 const noted=spawnSync('/bin/sh',['-c',`${cmd} --model m 2>&1`],{encoding:'utf8',env:{...process.env,TMPDIR:tmp}});
 assert.match(noted.stdout.trimEnd().split('\n').at(-1),/^ASC host-session: completed /);
 assert.match(noted.stdout,/ASC model: /);
});

// #2179: a first review of a Git target carries the record of what the implementer decided before writing (the names of
// the tests added with the change as the scenarios) with where to look; a re-check, whose scope
// is the previous findings and the remediation, does not.
test('claude: the first review carries the implementation record after the rules and before the diff; a re-check does not',async t=>{
 const f=recheckFixture(t);
 f.commit('a.mjs','export const a=1;\n','feat: a');
 f.commit('a.test.mjs',"test('given nothing, when read, then a is 1',()=>{});\n",'test: a');
 const first=await f.review('M1 a is wrong.\nASC-REVIEW high=0 medium=1 low=0\n',{diffBase:f.branch});
 assert.equal(first.result.status,'completed');
 const at=w=>first.sent.indexOf(w);
 assert(at('\n\n## ASCの実装の記録\n')>at('\n\n## ASC review rules\n')&&at('\n\n## ASCの実装の記録\n')<at('diff --git'),'after the rules, before the diff');
 assert(first.sent.includes('- 実装者が挙げたscenario：「given nothing, when read, then a is 1」')&&first.sent.includes('欠けているscenarioを探す'));
 f.commit('a.mjs','export const a=2;\n','fix: a');
 const recheck=await f.review('closed.\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[first.outputDir]});
 assert.equal(recheck.result.status,'completed');
 assert(recheck.sent.includes('## ASC re-check after remediation')&&!recheck.sent.includes('## ASCの実装の記録'));
});

test('a Host executable that is not there is host-not-found also when its path has a space (C:\\Program Files, a spaced TMPDIR)',t=>{
 const outputDir=tempDir('asc-hns-');t.after(()=>fs.rmSync(outputDir,{recursive:true,force:true}));
 for(const exe of ['/tmp/no-such-claude','/tmp/sp ace/no-such-claude','C:\\Program Files\\Claude\\claude.exe']){
  assert.equal(diagnoseFailure({error:`spawn ${exe} ENOENT`,outputDir,environment:{}}).cause,'host-not-found',exe);
  assert.equal(diagnoseFailure({error:`Cannot run the Host: spawnSync ${exe} ENOENT`,outputDir,environment:{}}).cause,'host-not-found',exe);
 }
});

// --- CodeRabbit 5th on cddaf73c3 ---
test('CodeRabbit 5th (host-session:1142): --expect-clean launches only on a clean tree that did not change since the diff; the status names the Git directory',async t=>{
 assert.equal(sessionOptions(['claude','/w','--name','n','--prompt-file','/p','--diff-base','main','--expect-clean']).expectClean,true);
 assert.throws(()=>sessionOptions(['claude','/w','--name','n','--prompt-file','/p','--expect-clean','--expect-clean']),/--expect-clean is a duplicate/);
 const f=recheckFixture(t);
 // A file made after the caller's check (HEAD unchanged): not launched, no output directory.
 fs.writeFileSync(path.join(f.target,'unverified.txt'),'x\n');
 const out=path.join(f.root,'dirty');
 await assert.rejects(runHostSession({...f.options,cwd:f.target,diffPaths:[],previousReviews:[],outputDir:out,diffBase:f.branch,expectClean:true}),/0 uncommitted tracked and 1 untracked file\(s\) when the diff was taken, and --expect-clean was given/);
 assert.equal(fs.existsSync(out),false);
 // Without it (a direct launch that reviews uncommitted changes on purpose) it runs as before.
 const direct=await f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',{diffBase:f.branch});
 assert.equal(direct.result.status,'completed',direct.result.error);
 fs.rmSync(path.join(f.target,'unverified.txt'));
 const clean=await f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',{diffBase:f.branch,expectClean:true});
 assert.equal(clean.result.status,'completed',clean.result.error);
 const gitDir=fs.realpathSync(git(f.target,'rev-parse','--absolute-git-dir'));
 assert.equal(clean.status.gitDir,gitDir,'the status names the reviewed worktree\'s Git directory');
});

// Independent review (split part-02 M1): an unsplit re-check with --expect-clean stops when the declared test left a
// file, as each part of a split re-check does; without --expect-clean it launches as before.
test('independent review part-02 M1: --expect-clean refuses an unsplit re-check whose declared test left an untracked file',async t=>{
 const f=gateFixture(t);
 const first=await f.review('H1.\nASC-REVIEW high=1 medium=0 low=0\n',{diffBase:f.branch});
 assert.equal(first.result.status,'completed',first.result.error);
 f.commit('mode.txt','untracked\n');
 const launched=f.launches(),out=path.join(f.root,'dirty-recheck');
 await assert.rejects(runHostSession({...f.options,cwd:f.target,diffPaths:[],previousReviews:[first.outputDir],outputDir:out,expectClean:true}),/0 uncommitted tracked and 1 untracked file\(s\) after the declared test, and --expect-clean was given/);
 assert.equal(f.runs(),1,'the test ran');assert.equal(f.launches(),launched,'not launched');assert.equal(fs.existsSync(out),false,'no output');
 // The test is removed by the caller and the tree is clean again: the same re-check launches.
 f.commit('mode.txt','pass\n');fs.rmSync(path.join(f.target,'report.out'));
 const clean=await f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[first.outputDir],expectClean:true});
 assert.equal(clean.result.status,'completed',clean.result.error);
 // Without --expect-clean the untracked file is reviewed with the tree, as before.
 const g=gateFixture(t);
 const gFirst=await g.review('H1.\nASC-REVIEW high=1 medium=0 low=0\n',{diffBase:g.branch});
 g.commit('mode.txt','untracked\n');
 const plain=await g.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[gFirst.outputDir]});
 assert.equal(plain.result.status,'completed',plain.result.error);
 assert.deepEqual(plain.status.review.worktree,{tracked:0,untracked:1});
});

test('CodeRabbit 5th (host-session:1222): a re-check whose test the gate could not confirm says so in the request',async t=>{
 const f=gateFixture(t);
 const first=await f.review('H1.\nASC-REVIEW high=1 medium=0 low=0\n',{diffBase:f.branch});
 f.commit('mode.txt','slow\n');
 const write=process.stderr.write;process.stderr.write=()=>true;
 let slow;try{slow=await f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[first.outputDir],recheckTestTimeout:300});}finally{process.stderr.write=write;}
 assert.equal(slow.result.status,'completed',slow.result.error);
 assert.match(slow.sent,/## ASC verification of this HEAD\nASC ran the declared test of HEAD [0-9a-f]{40} before this re-check, and its result is not confirmed \(300 msで終わらない\)\. .*treat the verification of this HEAD as unconfirmed\./);
 // A gate that passed adds nothing.
 const g=gateFixture(t);
 const gFirst=await g.review('H1.\nASC-REVIEW high=1 medium=0 low=0\n',{diffBase:g.branch});
 g.commit('fix.txt','fixed\n');
 const passed=await g.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[gFirst.outputDir]});
 assert.equal(passed.result.status,'completed',passed.result.error);assert(!passed.sent.includes('## ASC verification of this HEAD'));
});
// #2315: a diff over the limit of one request is split by host-session itself (owner, 2026-12-15: 「治してよ」), and the
// safety of the limit stays: the parts pass --previous-review and merge-check only together, and their verdicts add up.
const splitLines=(seed,n)=>Array.from({length:n},(_,i)=>`${seed} line ${i} ${'x'.repeat(40)}`).join('\n')+'\n';
function bigChange(f,files){for(const [file,text] of Object.entries(files)){fs.writeFileSync(path.join(f.target,file),text);git(f.target,'add',file);}git(f.target,'commit','-m','big');return git(f.target,'rev-parse','HEAD');}
const splitEntries=dir=>loadReviewStatus([dir]);
test('M11: a split re-check missing a requested question response retains its parts and instructs a retry',async t=>{
 const f=recheckFixture(t);
 const first=await f.review('## ASC questions\nQ1 Check reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n',{diffBase:f.branch});
 bigChange(f,Object.fromEntries(['a.txt','b.txt','c.txt','d.txt','e.txt'].map(file=>[file,splitLines(file,70)])));
 const invalid=await f.review('ASC-REVIEW high=0 medium=1 low=0 question=0\n',{previousReviews:[first.outputDir],inScopeQuestions:['r0-Q1'],diffMaxBytes:12000});
 assert.equal(invalid.result.status,'failed');assert.equal(invalid.result.failure.cause,'review-question-evidence');
 assert(invalid.status.parts.length>1);assert(invalid.status.parts.every(part=>part.status==='failed'&&part.verdict.medium===1));
 const text=fs.readFileSync(path.join(invalid.outputDir,'result.txt'),'utf8');
 assert.match(text,/同じレビューをやり直す/);assert(!text.includes(`--previous-review ${shellArg(invalid.outputDir)}`));
 assert.equal(verifyEvidenceChain(loadReviewStatus([first.outputDir,invalid.outputDir])).ok,false);
 await assert.rejects(f.review('ok',{previousReviews:[invalid.outputDir]}),/split|review|part/i);
});
test('claude: an automatic split reports the question total and identifiers from each part',async t=>{
 const f=recheckFixture(t);
 bigChange(f,Object.fromEntries(['a.txt','b.txt','c.txt','d.txt','e.txt'].map(file=>[file,splitLines(file,60)])));
 const run=await f.review('## ASC questions\nQ1 Is the input reachable?\nASC-REVIEW high=0 medium=0 low=0 question=1\n',{diffBase:f.branch,diffMaxBytes:12000});
 assert.equal(run.result.status,'completed',JSON.stringify(run.result.failure));
 const count=run.result.parts.length;
 assert(count>1);
 assert.equal(run.result.review.verdict.question,count);
 const joined=fs.readFileSync(path.join(run.outputDir,'result.txt'),'utf8');
 assert.equal(parseVerdict(joined).question,count);
 for(let part=1;part<=count;part++)assert(joined.includes(`r0.${part}-Q1`),joined);
});
for(const host of ['claude','codex'])test(`${host}: a first review over the limit runs as parts that cover every path; merge-check takes the output directory as all of them`,async t=>{
 const f=recheckFixture(t,host);
 // a.txt quotes the section lines of a review diff (as ASC's own source does): its size is still read whole.
 bigChange(f,Object.fromEntries(['a.txt','b.txt','c.txt','d.txt','e.txt'].map(file=>[file,(file==='a.txt'?'### uncommitted: git diff x\n### untracked: 1 files\n':'')+splitLines(file,60)])));
 const whole=reviewDiff({targetDirectory:f.target,targetHead:git(f.target,'rev-parse','HEAD'),base:f.branch,maxBytes:10*1024*1024});
 const first=await f.review('H1 a.txt is wrong; same kind: none.\nASC-REVIEW high=1 medium=0 low=1\n',{diffBase:f.branch,diffMaxBytes:12000,name:'2315 独立レビュー'});
 assert.equal(first.result.schema,'asc-host-session-split/v1');assert.equal(first.result.status,'completed',JSON.stringify(first.result.failure));
 const count=first.result.parts.length;assert(count>1,`${whole.record.bytes} bytes over 12000 must make parts`);
 // Every part is a host-session output within the limit; together they cover the change; the verdicts add up.
 const entries=splitEntries(first.outputDir);assert.equal(entries.length,count);
 for(const entry of entries)assert(entry.status.diff.bytes<=12000&&entry.status.diff.split.count===count,JSON.stringify(entry.status.diff));
 assert.deepEqual([...new Set(entries.flatMap(entry=>entry.status.diff.coveredPathList))].sort(),whole.record.coveredPathList);
 assert.deepEqual(first.result.review.verdict,{high:count,medium:0,low:count});
 const joined=fs.readFileSync(path.join(first.outputDir,'result.txt'),'utf8');
 assert.equal(parseVerdict(joined).high,count);assert(joined.includes(`--previous-review ${shellArg(first.outputDir)}`),'The re-check line names the whole review');
 assert(hostSessionSummary(first.result).includes(`parts=${count} status=${path.join(first.outputDir,'split.json')}`));
 const sent=host==='claude'?fs.readFileSync(path.join(f.root,'input'),'utf8'):'';
 if(host==='claude')assert(sent.includes(`ASC split this review into ${count} parts`),'Each Reviewer knows it has one part');
 // Independent review M1: a part carries no re-check line of its own (a Low-only part would say none is needed while
 // another part has a High); the joined result carries the one line, from the summed verdict.
 for(const entry of entries)assert(!entry.result.includes('ASCの是正'),entry.file);
 assert.equal(remediationNote({...entries[0].status,resultText:'L\nASC-REVIEW high=0 medium=0 low=1\n'}),null,'A part decides nothing');
 // Independent review M2: --previous-review refuses an index with a part left out or given twice, and parts of two splits.
 const tampered=(name,edit)=>{const dir=path.join(f.root,name);fs.cpSync(first.outputDir,dir,{recursive:true});const file=path.join(dir,'split.json'),index=JSON.parse(fs.readFileSync(file,'utf8'));edit(index);fs.writeFileSync(file,JSON.stringify(index));return dir;};
 await assert.rejects(f.review('x',{previousReviews:[tampered('left-out',index=>index.parts.pop())]}),/of the \d+ parts of a split review are given|cover \d+ of/);
 await assert.rejects(f.review('x',{previousReviews:[tampered('twice',index=>index.parts.push(index.parts[0]))]}),/given more than once/);
 await assert.rejects(f.review('x',{previousReviews:[tampered('outside',index=>{index.parts[0].dir='../elsewhere';})]}),/not the index of a split review/);
 const other=await f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',{diffBase:f.branch,diffMaxBytes:16000});
 const otherEntries=splitEntries(other.outputDir);assert(otherEntries[0].status.diff.split.id!==entries[0].status.diff.split.id,'Another plan is another split');
 const mixed=[entries[0],...otherEntries.slice(1)];
 assert(!verifyEvidenceChain(mixed).ok,'merge-check refuses parts of two splits');
 await assert.rejects(f.review('x',{previousReviews:mixed.map(entry=>path.dirname(entry.file))}),/parts of a split review are given|cover \d+ of/);
 // merge-check's chain: the output directory stands for every part; a part left out or given twice is refused.
 assert.equal(verifyEvidenceChain(entries).ok,false,'High left: not passed');
 const fixedLow=await (async()=>{f.commit('a.txt','fixed\n');return f.review('H1 resolved.\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[first.outputDir],diffMaxBytes:12000});})();
 assert.equal(fixedLow.result.status,'completed',fixedLow.result.error);
 assert.equal(fixedLow.status.review.previous.length,count,'The re-check names every part of the review');
 const chain=verifyEvidenceChain(loadReviewStatus([first.outputDir,fixedLow.outputDir]));assert(chain.ok,chain.reason);
 // The procedure passes <output-dir>/status.json; a split review is read from its index all the same (review L1).
 for(const given of [path.join(first.outputDir,'status.json'),path.join(first.outputDir,'split.json')])assert(verifyEvidenceChain([...loadReviewStatus([given]),...loadReviewStatus([fixedLow.outputDir])]).ok,given);
 const missing=verifyEvidenceChain([...entries.slice(1),...loadReviewStatus([fixedLow.outputDir])]);
 assert(!missing.ok&&/of the \d+ parts of a split review are given|cover \d+ of/.test(missing.reason),missing.reason);
 const twice=verifyEvidenceChain([entries[0],...entries,...loadReviewStatus([fixedLow.outputDir])]);assert(!twice.ok,'a part given twice');
});
test('claude: one file over the limit is reviewed in segments; every segment is needed',async t=>{
 const f=recheckFixture(t);
 bigChange(f,{'huge.txt':splitLines('huge',400),'small.txt':'small\n'});
 const first=await f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',{diffBase:f.branch,diffMaxBytes:12000});
 assert.equal(first.result.status,'completed',JSON.stringify(first.result.failure));
 const entries=splitEntries(first.outputDir),segments=entries.filter(entry=>entry.status.diff.segment);
 assert(segments.length>1&&segments.every(entry=>entry.status.diff.segment.path==='huge.txt'&&entry.status.diff.bytes<=12000));
 // The segments join to the whole diff of the file.
 const whole=reviewDiff({targetDirectory:f.target,targetHead:git(f.target,'rev-parse','HEAD'),base:f.branch,paths:[':(literal)huge.txt'],maxBytes:10*1024*1024});
 const pieces=segments.map(entry=>fs.readFileSync(path.join(path.dirname(entry.file),'diff.patch'),'utf8').replace(/^### segment [^\n]*\n/,''));
 assert.equal(pieces.join(''),whole.text);assert(segments.every(entry=>entry.status.diff.segment.wholeSha256===whole.record.sha256));
 assert(verifyEvidenceChain(entries).ok);
 const without=verifyEvidenceChain(entries.filter(entry=>entry!==segments[1]));
 assert(!without.ok&&/parts of a split review are given/.test(without.reason),without.reason);
});
test('a re-check whose fix diff is over the limit is split too, and every part gets all previous findings',async t=>{
 const f=recheckFixture(t);
 const first=await f.review('H1 marker; same kind: none.\nM1 other.\nASC-REVIEW high=1 medium=1 low=0\n',{diffBase:f.branch});
 assert.equal(first.result.status,'completed');
 bigChange(f,Object.fromEntries(['p.txt','q.txt','r.txt','s.txt'].map(file=>[file,splitLines(file,60)])));
 const recheck=await f.review('H1 resolved.\nM1 resolved.\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[first.outputDir],diffMaxBytes:12000});
 assert.equal(recheck.result.schema,'asc-host-session-split/v1');assert.equal(recheck.result.status,'completed',JSON.stringify(recheck.result.failure));
 const inputs=fs.readFileSync(path.join(f.root,'input'),'utf8').split('Review the specified worktree.').slice(-recheck.result.parts.length);
 for(const input of inputs)assert(input.includes('H1 marker; same kind: none.')&&input.includes('M1 other.')&&input.includes('Judge every previous finding'),'Each part judges every previous finding');
 const chain=verifyEvidenceChain(loadReviewStatus([first.outputDir,recheck.outputDir]));assert(chain.ok,chain.reason);
 // Before #2315 a re-check over the limit stopped and sent the caller back to a whole new first review.
 const parts=loadReviewStatus([recheck.outputDir]);
 assert(!verifyEvidenceChain([...loadReviewStatus([first.outputDir]),parts[0]]).ok,'One part of a split re-check is not the re-check');
});
test('segmentDiffText keeps every byte, stays within the limit, and cuts at a file or hunk start when it can',async()=>{
 const {segmentDiffText}=await import('../src/host-session.mjs');
 const text=['diff --git a/x b/x\n','@@ -1 +1 @@\n',...Array.from({length:50},(_,i)=>`+${'y'.repeat(30)}${i}\n`),'@@ -9 +9 @@\n','+tail\n',`+${'日本'.repeat(200)}\n`].join('');
 for(const limit of [64,200,500,1500]){const pieces=segmentDiffText(text,limit);assert.equal(pieces.join(''),text,String(limit));assert(pieces.every(piece=>Buffer.byteLength(piece)<=limit&&piece.length),String(limit));}
 assert(segmentDiffText(text,1000).slice(1).some(piece=>piece.startsWith('@@ ')),'A hunk start opens a piece');
 assert.deepEqual(segmentDiffText(text,1e6),[text]);
});

// #2313: the route-2 Reviewer launched with the model host-session recorded when it prepared the request is ASC's choice,
// not the parent's: the model gate does not stop it. Another model, a prompt without the prepared request, and an older
// record without agentModel are stopped as before (fail closed).
test('#2313: the model gate lets the prepared asc-independent-reviewer with the recorded model through; fable, an unprepared prompt and an older record are stopped',async t=>{
 const f=subagentFixture(t);f.install(f.primary);
 const prepared=await runHostSession(f.options),statusFile=path.join(f.options.outputDir,'status.json');
 assert.equal(JSON.parse(fs.readFileSync(statusFile,'utf8')).agentModel,'opus','the model the next step names is recorded');
 assert.match(preparedNextStep(prepared),/経路1を起動していなければ opus/);
 const {preToolUse}=await import('../src/edit-context.mjs');
 const preToolUseWithDelivery=deliveredNotice(preToolUse);
 const stateDir=path.join(f.root,'gate-state');
 const launch=(model,prompt,sid,type='asc-independent-reviewer',tool='Agent')=>{const s=preToolUseWithDelivery({session_id:sid,cwd:f.primary,tool_name:tool,tool_input:{description:'r',prompt,subagent_type:type,model,run_in_background:false}},{stateDir,decision:{env:{}}});return s?JSON.parse(s).hookSpecificOutput:{};};
 const given=`${prepared.request} を読んで従う`;
 assert.equal(launch('opus',given,'p1').permissionDecision,undefined,'the recorded model: not stopped');
 assert.equal(launch('fable',given,'p2').permissionDecision,'deny','another model: stopped');
 assert.equal(launch('opus','自作の依頼を読んで従う','p3').permissionDecision,'deny','no prepared request: stopped');
 // (PR #2313 initial review part-04 M1) The prepared request and the recorded model with another subagent type: stopped;
 // the Task tool with the same input keeps each result.
 assert.equal(launch('opus',given,'p5','general-purpose').permissionDecision,'deny','another subagent_type: stopped');
 assert.equal(launch('opus',given,'p6','general-purpose','Task').permissionDecision,'deny','Task, another subagent_type: stopped');
 assert.equal(launch('opus',given,'p7','asc-independent-reviewer','Task').permissionDecision,undefined,'Task, the prepared reviewer: not stopped');
 const old=JSON.parse(fs.readFileSync(statusFile,'utf8'));delete old.agentModel;fs.writeFileSync(statusFile,JSON.stringify(old));
 assert.equal(launch('opus',given,'p4').permissionDecision,'deny','an older record without agentModel: stopped');
});
// #2493: an earlier question the decision owner decided (対象外 or 保留) in a PR comment went to every later review as an
// unresolved question, and the Reviewer counted it as a Medium each time. The request now gives it as decided, read
// with merge-check's validator; any other comment, 対象内, an unread PR, or a question the parent asks about is asked
// as before.
const decisionGh=(branch,comment)=>args=>{
 const route=args[1];
 if(route.startsWith('repos/o/r/pulls?'))return [{number:7,head:{ref:branch,repo:{full_name:'o/r'}}}];
 if(route==='repos/o/r/issues/7')return {comments:1};
 if(route.startsWith('repos/o/r/issues/7/comments?'))return [{id:11,user:{id:5,login:'owner'},created_at:comment.at,updated_at:comment.at,author_association:comment.as,body:comment.body}];
 throw Error(`unexpected gh ${route}`);
};
test('#2493: a question the decision owner decided goes to the Reviewer as decided, not to be answered again',async t=>{
 const f=recheckFixture(t);git(f.primary,'remote','add','origin','https://github.com/o/r.git');
 const branch=git(f.target,'rev-parse','--abbrev-ref','HEAD');
 const invalid=await f.review('## ASC questions\nQ1 check reach\nASC-REVIEW high=0 medium=0 low=0 question=0\n',{diffBase:f.branch});
 const source=loadReviewStatus([invalid.outputDir])[0].statusSha256,id=`r0-${source}-Q1`,later=new Date(Date.now()+60000).toISOString();
 const lines=(decision,src=source)=>`判断者の判断\n\nasc-question-decision ${id} ${decision}\nasc-question-source ${id} ${src}\n`;
 const asked=run=>run.sent.includes(`C1 (${id}) source ${source}`)&&run.sent.includes('Answer each of these earlier questions');
 for(const decision of ['対象外','保留']){
  const run=await f.review('- M1 other: x\nASC-REVIEW high=0 medium=1 low=0 question=0\n',{diffBase:f.branch,gh:decisionGh(branch,{at:later,as:'MEMBER',body:lines(decision)})});
  assert.equal(run.result.status,'completed',run.result.error);
  assert(run.sent.includes('## Earlier questions the decision owner decided (data)')&&run.sent.includes(`${id}: ${decision} (comment 11 by owner,`),run.sent);
  assert.equal(run.sent.includes(`C1 (${id}): ${decision}`),false,'a first review names it by its full id');
  assert.equal(asked(run),false,'a decided question is not asked again');
  assert(run.sent.includes(`source ${source}\n\`\`\`text\n## ASC questions\nQ1 check reach`),'the earlier result is still given as data');
  // Its alias and record stay as they were, so merge-check still reads it as a carried question to decide on GitHub.
  const chain=verifyEvidenceChain(loadReviewStatus([run.outputDir]),{allowOpenLast:true});assert.equal(chain.ok,true,chain.reason);
  assert.deepEqual(chain.questions.map(q=>[q.id,q.askedBy.length]),[[id,0]]);
  if(decision!=='対象外')continue;
  // A re-check of that review also gives the chain's decided question as decided ...
  f.commit('a.mjs','export const a=1;\n');
  const recheck=await f.review('- M1 other: resolved\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[run.outputDir],gh:decisionGh(branch,{at:later,as:'MEMBER',body:lines(decision)})});
  assert.equal(recheck.result.status,'completed',recheck.result.error);assert(recheck.sent.includes(`${id}: 対象外 (comment 11`),recheck.sent);
  // ... except when the parent asks about it (--in-scope-question): then it is asked and answered as before.
  const inScope=await f.review('- C1: resolved\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[recheck.outputDir],inScopeQuestions:[id],gh:decisionGh(branch,{at:later,as:'MEMBER',body:lines(decision)})});
  assert.equal(inScope.result.status,'completed',inScope.result.error);assert.equal(inScope.sent.includes('## Earlier questions the decision owner decided'),false,inScope.sent);
 }
 // Not decided: a comment by another author, a wrong source, a comment before the review that raised it, 対象内, and a
 // PR that cannot be read. The question is asked as before.
 const notDecided=[
  ['author NONE',{at:later,as:'NONE',body:lines('対象外')}],
  ['source mismatch',{at:later,as:'MEMBER',body:lines('対象外','f'.repeat(64))}],
  ['before the review',{at:'2000-01-01T00:00:00Z',as:'MEMBER',body:lines('対象外')}],
  ['対象内',{at:later,as:'MEMBER',body:lines('対象内')}],
 ];
 for(const [why,comment] of notDecided){
  const run=await f.review('ASC-REVIEW high=0 medium=0 low=0 question=0\n',{diffBase:f.branch,gh:decisionGh(branch,comment)});
  assert.equal(run.result.status,'completed',`${why}: ${run.result.error}`);
  assert(asked(run),why);assert.equal(run.sent.includes('## Earlier questions the decision owner decided'),false,why);
 }
 const unread=await f.review('ASC-REVIEW high=0 medium=0 low=0 question=0\n',{diffBase:f.branch,gh:()=>{throw Error('gh is unavailable');}});
 assert(asked(unread),'an unread PR decides nothing');
});
// #2493 (the shape seen on a PR): a first review answered a carried question "- C2: unresolved" and listed it as a
// Medium under the same alias; the decision owner then decided it 対象外. The re-check sees only that result, so the
// decided question is named by its full id, with the alias the result used and the review that gave it, and the Medium
// settled by the decision closes the chain.
test('#2493: a re-check names a decided question by the alias the earlier result answered it with',async t=>{
 const f=recheckFixture(t);git(f.primary,'remote','add','origin','https://github.com/o/r.git');
 const branch=git(f.target,'rev-parse','--abbrev-ref','HEAD');
 const invalid=await f.review('## ASC questions\nQ1 check reach\nASC-REVIEW high=0 medium=0 low=0 question=0\n',{diffBase:f.branch});
 const source=loadReviewStatus([invalid.outputDir])[0].statusSha256,id=`r0-${source}-Q1`,later=new Date(Date.now()+60000).toISOString();
 const body=`asc-question-decision ${id} 対象外\nasc-question-source ${id} ${source}\n`;
 const first=await f.review('## ASC findings\n- C1: unresolved (a.mjs:1, the reach is not handled)\n- C1 the reach of the earlier question is a Medium\nASC-REVIEW high=0 medium=1 low=0 question=0\n',{diffBase:f.branch,gh:decisionGh(branch,{at:later,as:'NONE',body})});
 assert.equal(first.result.status,'completed',first.result.error);assert(first.sent.includes(`C1 (${id}) source ${source}`),'asked before the decision');
 f.commit('a.mjs','export const a=1;\n');
 const recheck=await f.review(`- ${id}: resolved (decided: 対象外)\nASC-REVIEW high=0 medium=0 low=0\n`,{previousReviews:[first.outputDir],gh:decisionGh(branch,{at:later,as:'MEMBER',body})});
 assert.equal(recheck.result.status,'completed',recheck.result.error);
 assert(recheck.sent.includes(`${id}: 対象外 (comment 11 by owner,`)&&recheck.sent.includes(`; named C1 only in the first review ${first.outputDir}`)&&recheck.sent.includes('"- <its id>: resolved (decided: <decision>)", never with a short alias'),recheck.sent);
 const chain=verifyEvidenceChain(loadReviewStatus([first.outputDir,recheck.outputDir]));assert.equal(chain.ok,true,chain.reason);
 assert.deepEqual([chain.counts.high,chain.counts.medium],[0,0]);
});
// (CodeRabbit on cc29f809f) A short alias names a question only in the request that gave it. A first review gave its two
// carried questions C1 (A) and C2 (B); A was decided 対象外 and the parent asked about B (--in-scope-question). The re-check
// gives B the alias C1 again, so A, named C1 as decided, made "- C1:" the answer to both. A decided question is now named
// by its full id, and an answer written with it is not read as B's.
test('#2493: a decided question is named by its full id, not by an alias the re-check gives another question',async t=>{
 const f=recheckFixture(t);git(f.primary,'remote','add','origin','https://github.com/o/r.git');
 const branch=git(f.target,'rev-parse','--abbrev-ref','HEAD');
 const invalid=await f.review('## ASC questions\nQ1 check reach\nQ2 check the other reach\nASC-REVIEW high=0 medium=0 low=0 question=0\n',{diffBase:f.branch});
 const source=loadReviewStatus([invalid.outputDir])[0].statusSha256,a=`r0-${source}-Q1`,b=`r0-${source}-Q2`,later=new Date(Date.now()+60000).toISOString();
 const body=`asc-question-decision ${a} 対象外\nasc-question-source ${a} ${source}\n`;
 const first=await f.review('## ASC findings\n- C1: unresolved (a.mjs:1, the reach is not handled)\n- C2: unresolved (a.mjs:1, the other reach is not handled)\nASC-REVIEW high=0 medium=2 low=0 question=0\n',{diffBase:f.branch,gh:decisionGh(branch,{at:later,as:'NONE',body})});
 assert.equal(first.result.status,'completed',first.result.error);assert(first.sent.includes(`C1 (${a}), C2 (${b}) source ${source}`),first.sent);
 f.commit('a.mjs','export const a=1;\n');
 const recheck=await f.review(`## ASC findings\n- C1: resolved\n- ${a}: resolved (decided: 対象外)\nASC-REVIEW high=0 medium=0 low=0\n`,{previousReviews:[first.outputDir],inScopeQuestions:[b],gh:decisionGh(branch,{at:later,as:'MEMBER',body})});
 assert.equal(recheck.result.status,'completed',recheck.result.error);
 assert(recheck.sent.includes(`C1 (${b})`),'B is asked as C1 in this request');
 assert(recheck.sent.includes(`${a}: 対象外 (comment 11 by owner,`)&&recheck.sent.includes(`; named C1 only in the first review ${first.outputDir}`),recheck.sent);
 assert.equal(recheck.sent.includes(`C1 (${a})`),false,'A is not shown with the alias of this request');
 assert.deepEqual(recheck.status.review.inScopeQuestions.map(q=>[q.id,q.alias]),[[b,'C1']]);
});
// (CodeRabbit on cc29f809f) The chain read for the decided questions is checked with the branch relation it is read
// with: after the branch is renamed, the second re-check still gives the chain's decided question as decided.
test('#2493: a decided question of the chain is given as decided after the branch was renamed',async t=>{
 const f=recheckFixture(t);git(f.primary,'remote','add','origin','https://github.com/o/r.git');
 const invalid=await f.review('## ASC questions\nQ1 check reach\nASC-REVIEW high=0 medium=0 low=0 question=0\n',{diffBase:f.branch});
 const source=loadReviewStatus([invalid.outputDir])[0].statusSha256,id=`r0-${source}-Q1`,later=new Date(Date.now()+60000).toISOString();
 const body=`asc-question-decision ${id} 対象外\nasc-question-source ${id} ${source}\n`;
 const offline=()=>{throw Error('offline');};
 const first=await f.review('## ASC findings\n- M1 fix the calculation\nASC-REVIEW high=0 medium=1 low=0 question=0\n',{diffBase:f.branch,gh:offline});
 assert.equal(first.result.status,'completed',first.result.error);
 git(f.target,'branch','-m','renamed-work');
 f.commit('a.mjs','export const a=1;\n');
 const recheck1=await f.review('- M1 fix the calculation: unresolved (a.mjs:1, still wrong)\nASC-REVIEW high=0 medium=1 low=0\n',{previousReviews:[first.outputDir],gh:offline});
 assert.equal(recheck1.result.status,'completed',recheck1.result.error);
 f.commit('a.mjs','export const a=2;\n');
 const recheck2=await f.review('- M1: resolved\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[recheck1.outputDir],gh:decisionGh('renamed-work',{at:later,as:'MEMBER',body})});
 assert.equal(recheck2.result.status,'completed',recheck2.result.error);
 assert(recheck2.sent.includes(`${id}: 対象外 (comment 11 by owner,`),recheck2.sent);
});
