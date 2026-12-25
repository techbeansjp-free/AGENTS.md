import {tempDir} from './helpers/temp-dir.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {REVIEW_AGENT_PATH,reviewAgentBytes} from '../src/project-assets.mjs';
import {sessionOptions,runHostSession,probeWorktree,remediationNote,reviewRulesNote,reviewRulesSection,failureLines,hostSessionOutput,hostSessionSummary} from '../src/host-session.mjs';
import {shellArg} from '../src/guidance-section.mjs';
import {verifyEvidenceChain,loadReviewStatus,parseVerdict,CLASS_FIX,DESIGN_ESCALATION_HEADING,DESIGN_ESCALATION_REPORT} from '../src/review-evidence.mjs';
import {ascInstallNote,REMEDIATION_POINTER,addedRemediationNote} from '../src/host-session.mjs';
import {projectAssets,ascInstallScope} from '../src/project-assets.mjs';
import {withRemediationNote} from '../src/host-session.mjs';
import {withoutRemediationNote} from '../src/review-evidence.mjs';
import {fixture,git,subagentFixture,subagentRecord,sha,recheckFixture,gateFixture,CLEAN,conflictMerge} from './helpers/host-session-fixtures.mjs';
test('re-check gate: no declaration runs nothing; a timeout warns and launches; a command that cannot start stops except on Windows; a changed worktree',async t=>{
 const errors=[],write=process.stderr.write;
 const captured=async run=>{process.stderr.write=chunk=>{errors.push(String(chunk));return true;};try{return await run();}finally{process.stderr.write=write;}};
 // No light-path.json: the re-check runs as before.
 const plain=recheckFixture(t);
 const plainFirst=await plain.review('H1.\nASC-REVIEW high=1 medium=0 low=0\n',{diffBase:plain.branch});
 plain.commit('marker.txt','FIXED\n');
 const plainSecond=await captured(()=>plain.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[plainFirst.outputDir]}));
 assert.equal(plainSecond.status.status,'completed',plainSecond.status.error);
 assert(!errors.some(line=>line.includes('宣言されたtest')),errors.join(''));
 // Over the bound (provisional: #2179): a warning on stderr, and the re-check runs.
 const f=gateFixture(t);
 const first=await f.review('H1.\nASC-REVIEW high=1 medium=0 low=0\n',{diffBase:f.branch});
 f.commit('mode.txt','slow\n');
 // (CodeRabbit 3rd on 970122229) The gate's result reaches the in-process caller (review-run records it).
 const gates=[];
 const slow=await captured(()=>f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[first.outputDir],recheckTestTimeout:300,onRecheckTest:gate=>gates.push(gate)}));
 assert.deepEqual(gates,[{ran:true,unconfirmed:'300 msで終わらない'}]);
 assert.equal(slow.status.status,'completed',slow.status.error);assert.equal(slow.status.review.round,1);
 assert(errors.some(line=>line.startsWith('ASC: 宣言されたtest')&&line.includes('300 msで止めた')&&line.includes('provisional: #2179')),errors.join(''));
 // Killed at the bound after it left an untracked file: the diff and the counts are taken after the run, so it completes.
 const s=gateFixture(t);
 const sFirst=await s.review('H1.\nASC-REVIEW high=1 medium=0 low=0\n',{diffBase:s.branch});
 s.commit('mode.txt','slow-untracked\n');
 const slowUntracked=await captured(()=>s.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[sFirst.outputDir],recheckTestTimeout:300}));
 assert.equal(slowUntracked.status.status,'completed',slowUntracked.status.error);
 assert.deepEqual(slowUntracked.status.review.worktree,{tracked:0,untracked:1});
 // #2179 review M1: a command that cannot start stops (linux, darwin) with no output and no round used; on Windows (npm's
 // .cmd cannot start without a shell) it warns and launches.
 const g=gateFixture(t);
 const gFirst=await g.review('H1.\nASC-REVIEW high=1 medium=0 low=0\n',{diffBase:g.branch});
 const runner=path.join(g.root,'no-such-runner'),gOut=path.join(g.root,'missing-recheck'),gRecheck={...g.options,cwd:g.target,diffPaths:[],previousReviews:[gFirst.outputDir],outputDir:gOut};
 g.commit('.agent-skill-chain/light-path.json',JSON.stringify({testCommand:[runner]}));errors.length=0;
 for(const platform of ['linux','darwin']){
  await assert.rejects(captured(()=>runHostSession({...gRecheck,recheckTestPlatform:platform})),new RegExp(`^Error: ASC host-session: 再確認を起動していない。宣言されたtest（${shellArg(runner).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}）を起動できない（.*ENOENT.*）。commandが見つからないか実行できない。依存の導入等で起動できるようにしてから、同じコマンドで再確認を起動する。再確認の回数は消費していない。$`));
  assert.equal(fs.existsSync(gOut),false,'No output directory, no status.json');
 }
 assert(!errors.some(line=>line.includes('宣言されたtest')),errors.join(''));
 // Fixed and committed (a command that starts): the same arguments run the re-check.
 g.commit('.agent-skill-chain/light-path.json',JSON.stringify({testCommand:['node','check.mjs',g.log]}));
 const gFixed=await runHostSession({...gRecheck,recheckTestPlatform:'linux'});
 assert.equal(gFixed.status,'completed',gFixed.error);assert.equal(gFixed.review.round,1);assert.equal(g.runs(),1);
 g.commit('.agent-skill-chain/light-path.json',JSON.stringify({testCommand:[runner]}));
 const winGates=[];
 const windows=await captured(()=>runHostSession({...gRecheck,previousReviews:[gOut],recheckTestPlatform:'win32',outputDir:path.join(g.root,'windows-recheck'),onRecheckTest:gate=>winGates.push(gate)}));
 assert.equal(winGates.length,1);assert.equal(winGates[0].ran,false);assert.match(winGates[0].unconfirmed,/^起動できない/);
 assert.equal(windows.status,'completed',windows.error);assert.equal(windows.review.round,2);
 assert(errors.some(line=>line.startsWith('ASC: 宣言されたtest')&&line.includes('を起動できない')&&line.includes('Windowsではこのcommandをshellなしで起動できず、testを確かめていない')),errors.join(''));
 // A test that writes a tracked file: stopped (its pass is not trusted, as in probe post), nothing written.
 const h=gateFixture(t);
 const hFirst=await h.review('H1.\nASC-REVIEW high=1 medium=0 low=0\n',{diffBase:h.branch});
 h.commit('mode.txt','tracked\n');
 await assert.rejects(h.review('x',{previousReviews:[hFirst.outputDir]}),/^Error: ASC host-session: 再確認を起動していない。宣言されたtest（node check\.mjs .*）の実行で追跡fileかHEADが変わった（marker\.txt）。.*再確認の回数は消費していない。$/);
 assert.equal(fs.existsSync(path.join(h.root,'review-2')),false);
 git(h.target,'checkout','--','marker.txt');
 // A test that leaves an untracked file: the re-check runs with the diff and the counts taken after the run.
 h.commit('mode.txt','untracked\n');
 const untracked=await h.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[hFirst.outputDir]});
 assert.equal(untracked.status.status,'completed',untracked.status.error);
 assert.deepEqual(untracked.status.review.worktree,{tracked:0,untracked:1});
});
// #2179 review M1: a declaration ASC cannot read stops (as risk-check, fail closed); no testCommand runs nothing.
test('re-check gate: an unreadable declaration stops before any output; a file without testCommand runs nothing',async t=>{
 const f=gateFixture(t),file='.agent-skill-chain/light-path.json';
 const first=await f.review('H1.\nASC-REVIEW high=1 medium=0 low=0\n',{diffBase:f.branch});
 const outputDir=path.join(f.root,'recheck'),recheck={...f.options,cwd:f.target,diffPaths:[],previousReviews:[first.outputDir],outputDir};
 for(const [text,reason] of [['{"testCommand":','JSONのobjectとして読めない'],['[]','JSONのobjectとして読めない'],['{"testCommand":"npm test"}','testCommandが空でない文字列の配列でない'],['{"testCommand":[]}','testCommandが空でない文字列の配列でない'],['{"testCommand":["node",42]}','testCommandが空でない文字列の配列でない']]){
  const head=f.commit(file,text);
  await assert.rejects(runHostSession(recheck),{message:`ASC host-session: 再確認を起動していない。.agent-skill-chain/light-path.jsonをHEAD ${head.slice(0,12)}で読めない（${reason}）。宣言を直して（testを宣言しないならtestCommandを消して）commitしてから、同じコマンドで再確認を起動する。再確認の回数は消費していない。`},text);
  assert.equal(fs.existsSync(outputDir),false,text);
 }
 assert.equal(f.runs(),0);
 // Fixed by removing the testCommand: the same arguments run the re-check, and no test runs.
 f.commit(file,'{"enabled":false}');
 const done=await runHostSession(recheck);
 assert.equal(done.status,'completed',done.error);assert.equal(done.review.round,1);assert.equal(f.runs(),0);
});
// #2179 review L1: an existing --output-dir is refused before the test runs; a failing test still creates nothing.
test('re-check gate: an existing --output-dir is refused before the test runs',async t=>{
 const f=gateFixture(t);
 const first=await f.review('H1.\nASC-REVIEW high=1 medium=0 low=0\n',{diffBase:f.branch});
 f.commit('marker.txt','FIXED\n');
 const outputDir=path.join(f.root,'taken');fs.mkdirSync(outputDir);
 await assert.rejects(runHostSession({...f.options,cwd:f.target,diffPaths:[],previousReviews:[first.outputDir],outputDir}),/^Error: EEXIST: the output directory already exists: /);
 assert.equal(f.runs(),0,'No test ran');assert.deepEqual(fs.readdirSync(outputDir),[]);
 // A parent that is a file: refused before the test runs too.
 const file=path.join(f.root,'a-file');fs.writeFileSync(file,'x');
 await assert.rejects(runHostSession({...f.options,cwd:f.target,diffPaths:[],previousReviews:[first.outputDir],outputDir:path.join(file,'review')}),/^Error: The parent of --output-dir is not a directory: /);
 assert.equal(f.runs(),0,'No test ran');
});
// --complete returns before the gate (runHostSession's first line), so the test runs only where the request is prepared.
test('re-check gate: claude-subagent runs the test once when the re-check is prepared',async t=>{
 const f=gateFixture(t);
 const first=await f.review('M1.\nASC-REVIEW high=0 medium=1 low=0\n',{diffBase:f.branch});
 const configDirectory=path.join(f.root,'claude-config');fs.mkdirSync(configDirectory);
 const definition=path.join(f.primary,REVIEW_AGENT_PATH);fs.mkdirSync(path.dirname(definition),{recursive:true});fs.writeFileSync(definition,reviewAgentBytes());
 const prepare=outputDir=>runHostSession({host:'claude-subagent',cwd:f.target,name:'n',promptFile:f.options.promptFile,outputDir,diffPaths:[],previousReviews:[first.outputDir],ephemeral:false,timeout:900000,parentCwd:f.primary,configDirectory});
 f.commit('mode.txt','BROKEN\n');
 await assert.rejects(prepare(path.join(f.root,'route2')),/再確認を起動していない。宣言されたtest/);
 assert.equal(fs.existsSync(path.join(f.root,'route2')),false);
 f.commit('mode.txt','pass\n');
 const prepared=await prepare(path.join(f.root,'route2'));
 assert.equal(prepared.status,'prepared',prepared.error);assert.equal(f.runs(),2);
});
test('claude: --previous-review refuses a rewritten branch, an unfinished or tampered review and an explicit diff',async t=>{
 const f=recheckFixture(t);
 const first=await f.review('H1\nASC-REVIEW high=1 medium=0 low=0\n',{diffBase:f.branch});
 git(f.target,'reset','--hard','HEAD~1');f.commit('other.txt','REWRITTEN\n');
 await assert.rejects(f.review('x',{previousReviews:[first.outputDir]}),/is not an ancestor of .* run a full review/);
 const g=recheckFixture(t);
 const done=await g.review('H1\nASC-REVIEW high=1 medium=0 low=0\n',{diffBase:g.branch});g.commit('marker.txt','FIX\n');
 const statusFile=path.join(done.outputDir,'status.json'),original=fs.readFileSync(statusFile,'utf8');
 fs.writeFileSync(statusFile,JSON.stringify({...JSON.parse(original),status:'failed'}));
 await assert.rejects(g.review('x',{previousReviews:[done.outputDir]}),/not a completed host-session review/);
 fs.writeFileSync(statusFile,JSON.stringify({...JSON.parse(original),review:undefined}));
 await assert.rejects(g.review('x',{previousReviews:[done.outputDir]}),/no review record/);
 fs.writeFileSync(statusFile,original);fs.appendFileSync(path.join(done.outputDir,'result.txt'),'edited');
 await assert.rejects(g.review('x',{previousReviews:[done.outputDir]}),/does not match its status\.json/);
 // #2179: --diff-base with --previous-review is left out (the re-check diff is ASC's); --diff-path is still refused.
 const ignored=sessionOptions(['claude','/w','--name','n','--model','m','--prompt-file','p','--output-dir','o','--previous-review','/prev','--diff-base','main']);
 assert.deepEqual([ignored.diffBase,ignored.ignoredDiffBase,ignored.previousReviews],[undefined,'main',['/prev']]);
 assert.throws(()=>sessionOptions(['claude','/w','--name','n','--model','m','--prompt-file','p','--output-dir','o','--previous-review','/prev','--diff-base','main','--diff-path','a']),/do not pass --diff-path \(a re-check is not split\)/);
 assert.deepEqual(sessionOptions(['claude','/w','--name','n','--model','m','--prompt-file','p','--output-dir','o','--previous-review','/a','--previous-review','/b']).previousReviews,['/a','/b']);
});
test('claude: merges after the previous review limit the re-check to the remediation paths, and a merge of another branch is reviewed',async t=>{
 const f=recheckFixture(t);
 const first=await f.review('H1\nASC-REVIEW high=1 medium=0 low=0\n',{diffBase:f.branch});
 // The base moves on and is merged cleanly; another branch brings its own file.
 fs.writeFileSync(path.join(f.primary,'base.txt'),'BASE CHANGE\n');git(f.primary,'add','base.txt');git(f.primary,'commit','-m','base');
 git(f.target,'merge','--no-edit',f.branch);
 git(f.primary,'branch','other',git(f.primary,'rev-parse','HEAD~1'));
 const other=path.join(f.root,'other wt');git(f.primary,'worktree','add',other,'other');fs.writeFileSync(path.join(other,'other.txt'),'OTHER BRANCH\n');git(other,'add','other.txt');git(other,'commit','-m','other');
 git(f.target,'merge','--no-edit','other');
 f.commit('marker.txt','FIX\n');
 const second=await f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[first.outputDir]});
 assert.equal(second.result.status,'completed',second.result.error);
 assert.deepEqual(second.status.diff.coveredPathList,['marker.txt','other.txt']);
 assert(second.sent.includes('+FIXED')===false&&second.sent.includes('+FIX')&&second.sent.includes('+OTHER BRANCH')&&!second.sent.includes('+BASE CHANGE'));
 assert(second.sent.includes('merge(s) of') );
 // Without a recorded base (a first review without --diff-base), merges cannot be told apart: the run stops.
 const c=recheckFixture(t,'codex');
 const codexFirst=await c.review('H1\nASC-REVIEW high=1 medium=0 low=0\n');
 assert.equal(codexFirst.status.review.base,null);assert.deepEqual(codexFirst.status.review.verdict,{high:1,medium:0,low:0},'Codex results carry the verdict too');
 fs.writeFileSync(path.join(c.primary,'base.txt'),'B\n');git(c.primary,'add','base.txt');git(c.primary,'commit','-m','base');git(c.target,'merge','--no-edit',c.branch);
 await assert.rejects(c.review('x',{previousReviews:[codexFirst.outputDir]}),/recorded no base/);
});
test('claude: a base merge that resolves a conflict by taking the base side whole keeps the dropped PR change in the re-check',async t=>{
 const f=recheckFixture(t);
 f.commit('shared.txt','PR VERSION\n','pr change');
 const first=await f.review('H1\nASC-REVIEW high=1 medium=0 low=0\n',{diffBase:f.branch});
 fs.writeFileSync(path.join(f.primary,'shared.txt'),'BASE VERSION\n');fs.writeFileSync(path.join(f.primary,'base.txt'),'BASE ONLY\n');
 git(f.primary,'add','shared.txt','base.txt');git(f.primary,'commit','-m','base');
 assert.throws(()=>git(f.target,'merge','--no-edit',f.branch),'The merge conflicts on shared.txt');
 git(f.target,'checkout','--theirs','shared.txt');git(f.target,'add','shared.txt','base.txt');git(f.target,'commit','--no-edit');
 assert.equal(git(f.target,'diff-tree','--no-commit-id','--name-only','-r','-c','HEAD'),'','git diff-tree -c alone does not show the dropped PR change');
 f.commit('marker.txt','FIX\n');
 const second=await f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[first.outputDir]});
 assert.equal(second.result.status,'completed',second.result.error);
 assert.deepEqual(second.status.diff.coveredPathList,['marker.txt','shared.txt'],'base.txt, a clean base change, stays out');
});
test('claude: a base merge that resolves a conflict by taking the PR side whole keeps the dropped base change in the re-check',async t=>{
 const f=recheckFixture(t);
 // both.txt: both sides edit different lines and Git combines them; it is in the remediation diff, not in the base-side section.
 fs.writeFileSync(path.join(f.primary,'both.txt'),'a\nb\nc\nd\ne\n');git(f.primary,'add','both.txt');git(f.primary,'commit','-m','both');
 git(f.target,'merge','--no-edit',f.branch);
 f.commit('both.txt','A\nb\nc\nd\ne\n','pr both');
 f.commit('shared.txt','PR VERSION\n','pr change');
 const first=await f.review('H1\nASC-REVIEW high=1 medium=0 low=0\n',{diffBase:f.branch});
 fs.writeFileSync(path.join(f.primary,'shared.txt'),'BASE VERSION\n');fs.writeFileSync(path.join(f.primary,'base.txt'),'BASE ONLY\n');fs.writeFileSync(path.join(f.primary,'both.txt'),'a\nb\nc\nd\nE\n');
 git(f.primary,'add','shared.txt','base.txt','both.txt');git(f.primary,'commit','-m','base');
 assert.throws(()=>git(f.target,'merge','--no-edit',f.branch),'The merge conflicts on shared.txt');
 git(f.target,'checkout','--ours','shared.txt');git(f.target,'add','shared.txt','base.txt','both.txt');git(f.target,'commit','--no-edit');
 assert.equal(git(f.target,'diff-tree','--no-commit-id','--name-only','-r','-c','HEAD'),'both.txt','git diff-tree -c alone does not show the dropped base change');
 assert.equal(fs.readFileSync(path.join(f.target,'both.txt'),'utf8'),'A\nb\nc\nd\nE\n');
 assert.equal(fs.readFileSync(path.join(f.target,'shared.txt'),'utf8'),'PR VERSION\n');
 f.commit('marker.txt','FIX\n');
 const second=await f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[first.outputDir]});
 assert.equal(second.result.status,'completed',second.result.error);
 assert.deepEqual(second.status.diff.paths,[':(literal)both.txt',':(literal)marker.txt',':(literal)shared.txt'],'base.txt, a clean base change, stays out');
 // shared.txt is unchanged since the previous HEAD, so the diff alone would not show the dropped base change.
 assert.deepEqual(second.status.diff.coveredPathList,['both.txt','marker.txt']);
 const section=second.sent.slice(second.sent.indexOf('resolve these paths differently from the base'),second.sent.indexOf('## ASC review diff'));
 assert(section.includes('-- shared.txt')&&section.includes('-BASE VERSION')&&section.includes('+PR VERSION')&&!section.includes('base.txt')&&!section.includes('both.txt'),section.slice(0,600));
 // The evidence host-session wrote is accepted by merge-check's chain check: the re-check's limited paths are not a partial review.
 const chain=verifyEvidenceChain(loadReviewStatus([first.outputDir,second.outputDir]));
 assert.equal(chain.ok,true,chain.reason);assert.equal(chain.reviewed,second.status.targetHead);
});
test('claude: a re-check shows a base change that a remediation commit after a clean base merge undoes',async t=>{
 const f=recheckFixture(t);
 f.commit('shared.txt','top\nmiddle\nbottom\n','shared');
 git(f.primary,'merge','--no-edit',git(f.target,'rev-parse','--abbrev-ref','HEAD'));
 f.commit('shared.txt','TOP PR\nmiddle\nbottom\n','pr change');
 const first=await f.review('H1\nASC-REVIEW high=1 medium=0 low=0\n',{diffBase:f.branch});
 const prHead=fs.readFileSync(path.join(f.target,'shared.txt'),'utf8');
 // The base changes the last line; Git combines both sides, so the merge differs from the PR side.
 fs.writeFileSync(path.join(f.primary,'shared.txt'),'top\nmiddle\nBOTTOM BASE\n');git(f.primary,'add','shared.txt');git(f.primary,'commit','-m','base');
 git(f.target,'merge','--no-edit',f.branch);
 assert.equal(fs.readFileSync(path.join(f.target,'shared.txt'),'utf8'),'TOP PR\nmiddle\nBOTTOM BASE\n');
 // The remediation puts the file back to the previous review's content, dropping the base change.
 f.commit('shared.txt',prHead,'undo base');f.commit('marker.txt','FIX\n');
 assert.equal(git(f.target,'diff','--name-only',first.status.targetHead,'HEAD','--','shared.txt'),'','The diff since the previous HEAD does not show it');
 const second=await f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[first.outputDir]});
 assert.equal(second.result.status,'completed',second.result.error);
 const section=second.sent.slice(second.sent.indexOf('resolve these paths differently from the base'),second.sent.indexOf('## ASC review diff'));
 assert(section.includes('-- shared.txt')&&section.includes('-BOTTOM BASE')&&section.includes('+bottom'),section.slice(0,600));
});
// #2247 CodeRabbit: a path only the base-side section shows also gets its nested rules in the instruction.
test('claude: a re-check names the nested rules of a path only its base-side diff shows',async t=>{
 const f=recheckFixture(t);
 for(const dir of [f.primary,f.target])fs.mkdirSync(path.join(dir,'nested'),{recursive:true});
 fs.writeFileSync(path.join(f.primary,'nested','AGENTS.md'),'nested rules\n');git(f.primary,'add','nested/AGENTS.md');git(f.primary,'commit','-m','rules');
 git(f.target,'merge','--no-edit',f.branch);
 f.commit('nested/shared.txt','PR VERSION\n','pr change');
 const first=await f.review('H1\nASC-REVIEW high=1 medium=0 low=0\n',{diffBase:f.branch});
 fs.writeFileSync(path.join(f.primary,'nested','shared.txt'),'BASE VERSION\n');git(f.primary,'add','nested/shared.txt');git(f.primary,'commit','-m','base');
 assert.throws(()=>git(f.target,'merge','--no-edit',f.branch),'The merge conflicts on nested/shared.txt');
 git(f.target,'checkout','--ours','nested/shared.txt');git(f.target,'add','nested/shared.txt');git(f.target,'commit','--no-edit');
 f.commit('marker.txt','FIX\n');
 const second=await f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[first.outputDir]});
 assert.equal(second.result.status,'completed',second.result.error);
 assert(!second.status.diff.coveredPathList.includes('nested/shared.txt'),'Only the base-side section shows it');
 const launch=fs.readFileSync(path.join(f.root,'calls'),'utf8').trim().split('\n').map(JSON.parse).filter(call=>!call.includes('--resume')).at(-1);
 const instruction=launch[launch.indexOf('--append-system-prompt')+1],rules=instruction.slice(instruction.indexOf('Before work, read these rules')).split('. ')[0];
 assert(rules.includes('"nested/AGENTS.md"'),rules);
});
test('claude: a base merge that keeps the PR side on a conflict and the base side elsewhere in the same file shows the dropped base line',async t=>{
 const f=recheckFixture(t);
 f.commit('mixed.txt','a\nb\nc\nd\ne\n','mixed');git(f.primary,'merge','--no-edit',git(f.target,'rev-parse','--abbrev-ref','HEAD'));
 f.commit('mixed.txt','A PR\nb\nc\nd\ne\n','pr change');
 const first=await f.review('H1\nASC-REVIEW high=1 medium=0 low=0\n',{diffBase:f.branch});
 fs.writeFileSync(path.join(f.primary,'mixed.txt'),'A BASE\nb\nc\nd\nE BASE\n');git(f.primary,'add','mixed.txt');git(f.primary,'commit','-m','base');
 assert.throws(()=>git(f.target,'merge','--no-edit',f.branch),'The first line conflicts');
 fs.writeFileSync(path.join(f.target,'mixed.txt'),'A PR\nb\nc\nd\nE BASE\n');git(f.target,'add','mixed.txt');git(f.target,'commit','--no-edit');
 f.commit('marker.txt','FIX\n');
 const second=await f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[first.outputDir]});
 assert.equal(second.result.status,'completed',second.result.error);
 const section=second.sent.slice(second.sent.indexOf('resolve these paths differently from the base'),second.sent.indexOf('## ASC review diff'));
 assert(section.includes('-- mixed.txt')&&section.includes('-A BASE')&&section.includes('+A PR'),section.slice(0,600));
});
test('claude: a re-check shows a base-only change that the merge took cleanly and a later commit undoes',async t=>{
 const f=recheckFixture(t);
 f.commit('pr.txt','PR\n','pr change');
 const first=await f.review('H1\nASC-REVIEW high=1 medium=0 low=0\n',{diffBase:f.branch});
 fs.writeFileSync(path.join(f.primary,'only-base.txt'),'BASE NEW\n');fs.writeFileSync(path.join(f.primary,'kept-base.txt'),'KEPT\n');
 git(f.primary,'add','only-base.txt','kept-base.txt');git(f.primary,'commit','-m','base');
 git(f.target,'merge','--no-edit',f.branch);
 // The remediation deletes the base's new file: it is not in the diff since the previous HEAD, which never had it.
 git(f.target,'rm','-q','only-base.txt');git(f.target,'commit','-m','drop base file');f.commit('marker.txt','FIX\n');
 const second=await f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[first.outputDir]});
 assert.equal(second.result.status,'completed',second.result.error);
 const section=second.sent.slice(second.sent.indexOf('resolve these paths differently from the base'),second.sent.indexOf('## ASC review diff'));
 assert(section.includes('-- only-base.txt')&&section.includes('-BASE NEW'),section.slice(0,600));
 assert(!section.includes('kept-base.txt'),'A clean base change nothing touched afterwards stays out');
});
for(const host of ['claude','codex'])test(`${host}: a tracked file changed during the review fails the run, so the result is no evidence of HEAD alone`,async t=>{
 const f=recheckFixture(t,host);
 fs.writeFileSync(path.join(f.root,'touch.json'),JSON.stringify({file:path.join(f.target,'marker.txt'),text:'EDITED DURING REVIEW\n'}));
 const run=await f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',host==='claude'?{diffBase:f.branch}:{});
 assert.equal(run.status.status,'failed');assert.match(run.status.error,host==='claude'?/^Review diff changed during session/:/^Working tree changed during session/);
 assert.equal(run.status.failure.cause,'target-changed');
 // Without a change during the run the same review completes.
 git(f.target,'checkout','--','marker.txt');fs.rmSync(path.join(f.root,'touch.json'));
 assert.equal((await f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',host==='claude'?{diffBase:f.branch}:{})).status.status,'completed');
});
test('claude-subagent: a re-check is prepared with the previous findings and --complete records the verdict',async t=>{
 const f=subagentFixture(t);f.install(f.primary);
 git(f.target,'add','-A');git(f.target,'commit','-m','commit the change');
 const prepared=await runHostSession(f.options);
 assert.equal(prepared.review.kind,'initial');assert.equal(prepared.review.verdict,null);
 const oldLine=fs.readFileSync(prepared.request,'utf8').split('\n').find(line=>line.startsWith('ASCの記録：'));
 const agentId=subagentRecord(f,prepared,{text:`H1 found.\n${oldLine}\nASC-REVIEW high=1 medium=0 low=0`});
 const done=await runHostSession({complete:true,outputDir:f.options.outputDir,agentId,configDirectory:f.configDirectory});
 assert.equal(done.status,'completed',done.error);assert.deepEqual(done.review.verdict,{high:1,medium:0,low:0});
 assert.equal(done.review.resultSha256,sha(fs.readFileSync(path.join(f.options.outputDir,'result.txt'))));
 // #2179: route 2 prints its own re-check command: no --model, no cat (the parent starts the subagent), the same request file.
 const noteLine=fs.readFileSync(path.join(f.options.outputDir,'result.txt'),'utf8').trimEnd().split('\n').at(-2);
 assert(noteLine.startsWith('ASCの是正（host-sessionが追記。Reviewerの文ではない）：')&&noteLine.includes(' host-session claude-subagent ')&&noteLine.includes(` --prompt-file ${shellArg(path.resolve(f.options.promptFile))} `)&&!noteLine.includes('--model')&&!noteLine.includes('&& cat'),noteLine);
 fs.writeFileSync(path.join(f.target,'marker.txt'),'FIXED\n');git(f.target,'commit','-am','fix');
 const again=await runHostSession({...f.options,diffBase:undefined,previousReviews:[f.options.outputDir],outputDir:f.options.outputDir+'-recheck'});
 assert.equal(again.status,'prepared',again.error);assert.equal(again.review.round,1);
 const request=fs.readFileSync(again.request,'utf8');
 assert(request.includes('## ASC re-check after remediation')&&request.includes('H1 found.')&&request.includes('+FIXED'));
 // #2179 review: the previous record line is quoted as data; the note section names only this re-check's output directory.
 const note=request.slice(request.indexOf('\n\n## ASC record note\n'));
 assert(request.indexOf(oldLine)<request.indexOf('\n\n## ASC record note\n')&&note.includes(shellArg(again.outputDir))&&!note.includes(shellArg(prepared.outputDir)+' --agent-id')&&/not a similar line quoted from previous findings/.test(note),note);
});
// #2179 (PR #2242): a parent of --output-dir that did not exist stopped the run with ENOENT before launch. The parent is
// created; the directory itself must still be new, so an existing one (even empty) is refused and nothing is launched.
test('output directory: a missing parent is created, an existing directory (even empty) is refused',async t=>{
 const {root,options}=fixture(t,'claude');
 const nested=path.join(root,'missing','deeper','review');
 const result=await runHostSession({...options,outputDir:nested});
 assert.equal(result.status,'completed',result.error);assert.equal(result.outputDir,fs.realpathSync(nested));
 for(const dir of ['missing',path.join('missing','deeper')])assert.equal(fs.statSync(path.join(root,dir)).mode&0o077,0,`${dir} is private`);
 const calls=fs.readFileSync(path.join(root,'calls'),'utf8');
 const empty=path.join(root,'empty');fs.mkdirSync(empty);
 await assert.rejects(runHostSession({...options,outputDir:empty}),/EEXIST: the output directory already exists: .+ Omit --output-dir/);
 assert.deepEqual(fs.readdirSync(empty),[]);
 fs.writeFileSync(path.join(root,'file'),'x');
 await assert.rejects(runHostSession({...options,outputDir:path.join(root,'file','review')}),/^Error: The parent of --output-dir is not a directory: .+file\. Omit --output-dir/);
 await assert.rejects(runHostSession({...options,outputDir:path.join(root,'file','deeper','review')}),/^Error: The parent of --output-dir is not a directory: /);
 assert.equal(fs.readFileSync(path.join(root,'file'),'utf8'),'x');
 assert.equal(fs.readFileSync(path.join(root,'calls'),'utf8'),calls,'Nothing is launched');
});
// #2179 (rv5 L1): route 2 after route 1 failed in a re-check keeps the chain: the action names the same --previous-review,
// and the subagent route accepts a route 1 review as the previous one.
test('claude: a re-check that fails with authentication names route 2 with the same --previous-review, which prepares round 1',async t=>{
 const f=recheckFixture(t);
 const first=await f.review('M1 marker.\nASC-REVIEW high=0 medium=1 low=0\n',{diffBase:f.branch});
 assert.equal(first.result.status,'completed',first.result.error);
 f.commit('marker.txt','FIXED\n');
 const bad=fixture(t,'claude','not-logged-in');
 const failed=await f.review('x',{previousReviews:[first.outputDir],executable:bad.options.executable});
 assert.equal(failed.result.status,'failed');assert.equal(failed.result.failure.cause,'authentication');
 assert(failed.result.failure.action.endsWith(`経路2の用意にも--diff-baseでなく同じ--previous-review ${shellArg(fs.realpathSync(first.outputDir))}を付ける。`),failed.result.failure.action);
 assert.deepEqual(failed.status.failure,failed.result.failure);
 const configDirectory=path.join(f.root,'claude-config');fs.mkdirSync(configDirectory);
 const definition=path.join(f.primary,REVIEW_AGENT_PATH);fs.mkdirSync(path.dirname(definition),{recursive:true});fs.writeFileSync(definition,reviewAgentBytes());
 const route2=await runHostSession({host:'claude-subagent',cwd:f.target,name:'n',promptFile:f.options.promptFile,outputDir:path.join(f.root,'route2'),diffPaths:[],previousReviews:[first.outputDir],ephemeral:false,timeout:900000,parentCwd:f.primary,configDirectory});
 assert.equal(route2.status,'prepared',route2.error);
 assert.deepEqual([route2.review.kind,route2.review.round,route2.review.previous[0].outputDir],['remediation',1,fs.realpathSync(first.outputDir)]);
});
test('a split first review names the other outputs for probe post and the re-check',async t=>{
 const f=recheckFixture(t);
 fs.mkdirSync(path.join(f.target,'.agent-skill-chain'));
 f.commit('.agent-skill-chain/light-path.json',JSON.stringify({testCommand:['node','--test']}));
 const part=await f.review('M1.\nASC-REVIEW high=0 medium=1 low=0\n',{diffBase:f.branch,diffPaths:['marker.txt']});
 const note=fs.readFileSync(path.join(part.outputDir,'result.txt'),'utf8').trimEnd().split('\n').at(-2);
 assert(note.includes(`probe post ${shellArg(f.target)} --review ${shellArg(part.outputDir)}」（--diff-pathで分けた他の範囲の出力先も--reviewで続けて渡す）`),note);
 assert(note.includes('再確認をする（--diff-pathで分けた他の範囲の出力先も--previous-reviewで続けて渡す）: node '),note);
});
test('probe guidance ignores invalid UTF-8 at the reviewed HEAD and keeps the completed review and re-check command',async t=>{
 const f=recheckFixture(t),file='.agent-skill-chain/light-path.json';
 fs.mkdirSync(path.join(f.target,'.agent-skill-chain'));
 // A lossy UTF-8 decode would make these two declarations indistinguishable.
 const valid='{"testCommand":["node","--test","\uFFFD"]}';
 const invalid=Buffer.from('{"testCommand":["node","--test","\xff"]}','latin1');
 for(const [committed,uncommitted,expected] of [[valid,invalid,true],[invalid,valid,false]]){
  f.commit(file,committed);
  fs.writeFileSync(path.join(f.target,file),uncommitted);
  const {status,outputDir}=await f.review('H1 and M1.\nASC-REVIEW high=1 medium=1 low=0\n',{diffBase:f.branch});
  assert.equal(status.status,'completed',status.error);
  const lines=fs.readFileSync(path.join(outputDir,'result.txt'),'utf8').trimEnd().split('\n');
  assert.equal(lines.length,3);
  const note=lines[1];
  assert.match(note,/^ASCの是正.*--previous-review /);
  assert.equal(status.review.remediationNoteSha256,sha(note));
  // Without a usable testCommand the line keeps only the reasons-only probe pre (#2179 independent review M2).
  assert.equal(note.includes('--finding "$id" --test '),expected,note);assert.equal(note.includes('直さない同じ種類の箇所は、理由を'),!expected,note);
  assert.equal(note.includes('probe post '),expected,note);
 }
});
test('probe guidance uses the reviewed commit, not the current HEAD or uncommitted configuration',t=>{
 const f=recheckFixture(t),file='.agent-skill-chain/light-path.json',targetDirectory=path.join(f.target,'.agent-skill-chain');
 fs.mkdirSync(targetDirectory);
 const declared=JSON.stringify({enabled:false,testCommand:['npm','test']});
 const missingScript=f.commit(file,declared);
 const compoundScript=f.commit('package.json','{"scripts":{"test":"npm run lint && jest"}}');
 const plainScript=f.commit('package.json','{"scripts":{"test":"node --test"}}');
 const malformed=f.commit(file,'{"testCommand":'),nonString=f.commit(file,'{"testCommand":["node",42]}');
 const emptyArg=f.commit(file,'{"testCommand":["node",""]}');
 const empty=f.commit(file,'{"testCommand":[]}'),withoutCommand=f.commit(file,'{"enabled":true}');
 const state={targetDirectory,targetHead:plainScript,review:{kind:'initial',round:0}};
 const medium={high:0,medium:1,low:0};
 assert.equal(probeWorktree(state,medium),f.target,'probe runs from the root even for a review of a subdirectory');
 // #2268: re-check 1 with a High or Medium left gets the steps too; after re-check 2 the loop stops (no steps).
 assert.equal(probeWorktree({...state,review:{kind:'remediation',round:1}},medium),f.target);
 assert.equal(probeWorktree({...state,review:{kind:'remediation',round:2}},medium),null);
 assert.equal(probeWorktree({...state,review:undefined},medium),null);
 // #2268 criterion 1: a check of base merge resolutions (#2306) is round 0 but not a first review: no steps.
 assert.equal(probeWorktree({...state,review:{kind:'merge-resolution',round:0}},medium),null);
 fs.writeFileSync(path.join(f.target,file),declared);
 const noteAt=(targetHead,resultText='ASC-REVIEW high=0 medium=1 low=0')=>remediationNote({...state,targetHead,host:'claude',name:'7',model:'opus',outputDir:path.join(f.root,'out'),resultText});
 for(const low of [0,1])assert.equal(probeWorktree(state,{high:0,medium:0,low}),null);
 // #2179 C3: questions are not fixed, so they never ask for probe steps.
 assert.equal(probeWorktree(state,{high:0,medium:0,low:0,question:2}),null);assert.equal(probeWorktree(state,{...medium,question:2}),f.target);
 { const note=remediationNote({...state,review:{kind:'merge-resolution',round:0},targetHead:plainScript,host:'claude',name:'7',model:'opus',outputDir:path.join(f.root,'out'),resultText:'ASC-REVIEW high=0 medium=1 low=0'});
  assert(note.includes('--previous-review')&&!note.includes('probe '),note); }
 assert.equal(noteAt(plainScript,'ASC-REVIEW high=0 medium=0 low=0'),null);
 // #2179: a Low-only first review gets the re-check line for a fix, never the probe steps.
 const lowNote=noteAt(plainScript,'ASC-REVIEW high=0 medium=0 low=1');
 // No diff recorded: whether authorization changed is unknown, so the caveat stays (#2179 review M2).
 assert(lowNote.includes('Lowだけ。認可の過剰な許可の指摘は重要度の表記によらず直す。それ以外は直さずPRへ記録して終える')&&lowNote.includes('--previous-review')&&!lowNote.includes('probe '),lowNote);
 const reasonsOnly=` probe pre ${shellArg(f.target)} --review ${shellArg(path.join(f.root,'out'))} --not-applicable "<指摘ID>:<箇所>" --reason <理由>」で記録する（再確認の依頼に入る）。`;
 for(const targetHead of [missingScript,compoundScript,plainScript]){
  const note=noteAt(targetHead);
  assert.match(note,/probe pre .*probe post .*--previous-review/);assert(!note.includes(reasonsOnly),note);
 }
 // #2179 independent review M2: without a testCommand no probe test runs, yet the first review's line names the reasons-only
 // call, so a place of the same kind left unfixed reaches the re-check with its reason; a re-check's line has none.
 for(const targetHead of [malformed,nonString,emptyArg,empty,withoutCommand,f.head]){
  const note=noteAt(targetHead);
  assert(note.includes('--previous-review')&&note.includes(reasonsOnly)&&note.includes('直さない同じ種類の箇所は、理由を「node ')&&!note.includes('--finding')&&!note.includes('probe post'),note);
  const recheck=remediationNote({...state,review:{kind:'remediation',round:1},targetHead,host:'claude',name:'7',model:'opus',outputDir:path.join(f.root,'out'),resultText:'ASC-REVIEW high=0 medium=1 low=0'});
  assert(!recheck.includes('probe '),recheck);
 }
});
test('#2348 design escalation retains new and carried question guidance without an ordinary re-check',async t=>{
 const f=recheckFixture(t);
 const first=await f.review('## ASC findings\n- M1 input handling\nASC-REVIEW high=0 medium=1 low=0\n',{diffBase:f.branch});
 const [prior]=loadReviewStatus([first.outputDir]);
 f.commit('marker.txt','REMEDIATED\n');
 const marker={source:prior.statusSha256,resolved:'M1',newFinding:'M2',reason:'Repeated input class',alternatives:['Normalize inputs']};
 const text=`## ASC findings\n- M1 [source ${marker.source}]: resolved\n- M2 input handling: unresolved (marker.txt:1, requirement)\n## ASC questions\nQ1 another caller\n${DESIGN_ESCALATION_HEADING}\n${JSON.stringify(marker)}\nASC-REVIEW high=0 medium=1 low=0 question=1\n`;
 const second=await f.review(text,{previousReviews:[first.outputDir]});
 assert.equal(second.status.status,'completed',second.status.error);
 const result=fs.readFileSync(path.join(second.outputDir,'result.txt'),'utf8');
 const note=result.split('\n').find(line=>line.startsWith('ASCの是正（host-sessionが追記。Reviewerの文ではない）：'));
 assert(note.includes(DESIGN_ESCALATION_REPORT),note);
 assert(note.includes('質問1件（r1-Q1）')&&note.includes('asc-question <id> 対象内')&&note.includes('asc-question <id> 未確認 探した場所: <場所>')&&note.includes('asc-question-source <id> <hash>'),note);
 assert(!note.includes('--previous-review')&&!note.includes(' host-session ')&&!note.includes('probe '),note);
 assert(note.includes('承認された設計が決まるまでは')&&note.includes('是正と再確認の起動は待つ'),note);
 // The aggregate split path supplies its already evaluated design escalation, with its aggregated question IDs.
 const carried='a'.repeat(64),state={...second.status,designEscalation:{kind:'escalate'},review:{...second.status.review,carriedQuestions:[{source:carried,count:1,result:'Q1 earlier'}]},
  split:{index:0,root:second.outputDir,questionIds:['r1.1-Q1']},resultText:text};
 const combined=remediationNote(state,'/cli.mjs');
 assert(combined.includes(DESIGN_ESCALATION_REPORT)&&combined.includes(`引き継いだ質問 r0-${carried}-Q1 の処置とasc-question-source`)&&combined.includes('質問1件（r1.1-Q1）'),combined);
 assert(!combined.includes('--previous-review')&&!combined.includes(' host-session ')&&!combined.includes('probe '),combined);
 const inheritedOnly=remediationNote({...state,resultText:text.replace('## ASC questions\nQ1 another caller\n','').replace(' question=1','')},'/cli.mjs');
 assert(inheritedOnly.includes('未処置の質問')&&inheritedOnly.includes(`r0-${carried}-Q1`)&&!inheritedOnly.includes('--previous-review'),inheritedOnly);
 const none=remediationNote({...state,review:{...state.review,carriedQuestions:[]},resultText:text.replace('## ASC questions\nQ1 another caller\n','').replace(' question=1','')},'/cli.mjs');
 assert.equal(none,`ASCの是正（host-sessionが追記。Reviewerの文ではない）：${DESIGN_ESCALATION_REPORT}`);
 // #2428: a carried record whose only question line is 0 件。 (carried before the fix) is no question; a real one beside it is.
 const zero={source:'b'.repeat(64),count:1,result:'## ASC questions\n0 件。\nASC-REVIEW high=0 medium=0 low=0 question=0\n',raisedAt:null};
 const noQuestion=text.replace('## ASC questions\nQ1 another caller\n','').replace(' question=1','');
 assert.equal(remediationNote({...state,review:{...state.review,carriedQuestions:[zero]},resultText:noQuestion},'/cli.mjs'),none);
 const beside=remediationNote({...state,review:{...state.review,carriedQuestions:[zero,...state.review.carriedQuestions]},resultText:noQuestion},'/cli.mjs');
 assert(beside.includes(`r0-${carried}-Q1`)&&!beside.includes(`r0-${zero.source}-Q1`),beside);
});

// #2179 (owner, 2026-12-11: the re-check is kept) and #2192: every High or Medium gets the re-check command until the
// second re-check, after which any High or Medium stops the loop; Low only gets no line.
test('remediationNote: the re-check command for any High or Medium; a stop after the second re-check',()=>{
 const state=(round,verdict)=>({host:'claude',model:'opus',name:'7 独立レビュー',targetDirectory:'/w',outputDir:'/o/review',promptFile:'/p.md',review:{round},resultText:`x\n${Number(/question=(\d+)/.exec(verdict)?.[1]??0)?'## ASC questions\n'+Array.from({length:Number(/question=(\d+)/.exec(verdict)[1])},(_,i)=>`Q${i+1} fixture question`).join('\n')+'\n':''}${verdict}\n`});
 const M='ASC-REVIEW high=0 medium=1 low=0',H='ASC-REVIEW high=1 medium=0 low=0';
 for(const [round,verdict,want] of [[0,M,'command'],[0,H,'command'],[1,M,'command'],[1,H,'command'],[2,M,'stop'],[2,H,'stop']]){
  const note=remediationNote(state(round,verdict),'/cli.mjs');
  const got=note.includes('判断者へ報告')?'stop':note.includes('--previous-review /o/review')?'command':'?';
  assert.equal(got,want,`${round} ${verdict}: ${note}`);
 }
 // #2179 (integration): a review review-run launched (<git-dir>/asc-review/<NNN>/review) is re-checked by review-run, after the commit in one Bash call.
 // (CodeRabbit on 16956f325) Only the directory review-run manages counts: under the Git directory of the target
 // worktree. A manual --output-dir of the same shape elsewhere keeps the host-session command with --previous-review.
 const rr=tempDir('asc-recheck-rr-');
 try{
  const w=path.join(rr,'w');fs.mkdirSync(w);assert.equal(spawnSync('git',['-C',w,'init','-q'],{encoding:'utf8'}).status,0);
  const managed=path.join(w,'.git','asc-review','001','review'),manual=path.join(rr,'asc-review','001','review');
  for(const d of [managed,manual,path.join(w,'.git','asc-review','003','review')])fs.mkdirSync(d,{recursive:true});
  const at=(round,verdict,outputDir)=>remediationNote({...state(round,verdict),targetDirectory:w,outputDir},'/cli.mjs');
  for(const [round,verdict] of [[0,M],[1,H],[0,'ASC-REVIEW high=0 medium=0 low=1']]){
   const note=at(round,verdict,managed);
   // (CodeRabbit 2nd on #2313) The paths are quoted as the note quotes them (a temporary directory may hold a space).
   const q=shellArg(w);
   const rr=`node ${shellArg('/cli.mjs')} review-run ${q}`;
   assert(note.endsWith(`: ${rr} --host claude --pre-commit && git -C ${q} add -A && git -C ${q} commit -F '<commit messageのfile（worktreeの外）>' && ${rr} --host claude`),note);assert(!note.includes('/cli.mjs host-session'),note);if(verdict===M||verdict===H)assert(note.includes('同じ是正で小さく安全に直せるLowもまとめて直し'),note);
   const other=at(round,verdict,manual);
   assert(other.includes(`${shellArg('/cli.mjs')} host-session claude ${q} `)&&other.includes(`--previous-review ${shellArg(manual)}`)&&!other.includes('review-run'),other);
  }
  assert.match(at(2,M,path.join(w,'.git','asc-review','003','review')),/判断者へ報告/);
 }finally{fs.rmSync(rr,{recursive:true,force:true});}
 // #2179: Low only gets the line in the first review; Low only in a re-check and no finding get none.
 // #2179 review M2: without a diff ASC cannot tell whether authorization changed, so the line keeps the caveat (fail closed).
 assert(remediationNote(state(0,'ASC-REVIEW high=0 medium=0 low=2'),'/cli.mjs').includes('Lowだけ。認可の過剰な許可の指摘は重要度の表記によらず直す。それ以外は直さずPRへ記録して終える（再確認は不要）。直すなら同じ検証を通してcommitし、その後の再確認は必須（省くとそのcommitは未レビューで手順は未完了、merge-checkが止める）: node /cli.mjs host-session claude /w '));
 // The over-permission exception remains even when the wording detector finds no authorization changes.
 const dir=tempDir('asc-low-note-'),lowWith=(diffText,file='review.diff')=>{if(diffText!==null)fs.writeFileSync(path.join(dir,file),diffText);return remediationNote({...state(0,'ASC-REVIEW high=0 medium=0 low=1'),outputDir:dir,diff:{file,coveredPathList:['x'],changedPaths:1}},'/cli.mjs');};
 const caveat='認可の過剰な許可の指摘は重要度の表記によらず直す。';
 try{
  const plainDiff='diff --git a/notes.txt b/notes.txt\nnew file mode 100644\n--- /dev/null\n+++ b/notes.txt\n@@ -0,0 +1 @@\n+a typo\n';
  const authzDiff='diff --git a/access.mjs b/access.mjs\nnew file mode 100644\n--- /dev/null\n+++ b/access.mjs\n@@ -0,0 +1 @@\n+export const canEdit=(user,doc)=>doc.ownerId==user.id;\n';
  const plain=lowWith(plainDiff,'plain.diff');assert(plain.includes(`Lowだけ。${caveat}それ以外は直さずPRへ記録して終える（再確認は不要）。`),plain);
  const authz=lowWith(authzDiff,'authz.diff');assert(authz.includes(`Lowだけ。${caveat}それ以外は`),authz);
  const unread=lowWith(null,'missing.diff');assert(unread.includes(caveat),unread);
  // #2179 (v0.5.417): with High/Medium a first review's Lows are recorded, not fixed; an authorization diff (or one ASC
  // cannot read) keeps the over-permission rule in that line too (#2217), since its Lows are no longer fixed wholesale.
  const mixedWith=(diffText,file)=>{if(diffText!==null)fs.writeFileSync(path.join(dir,file),diffText);return remediationNote({...state(0,'ASC-REVIEW high=0 medium=1 low=2'),outputDir:dir,diff:{file,coveredPathList:['x'],changedPaths:1}},'/cli.mjs');};
  const lows='同じ是正で小さく安全に直せるLowもまとめて直し、追加の設計判断や大きな変更が必要なLowはPRに記録し、同じ検証を通してcommitしてから';
  const mixedPlain=mixedWith(plainDiff,'mixed-plain.diff');assert(mixedPlain.includes(`届かなければ直さず記録）も含めてすべて直し（${caveat.replace(/。$/,'')}）${CLASS_FIX}、${lows}`),mixedPlain);
  const mixedAuthz=mixedWith(authzDiff,'mixed-authz.diff');assert(mixedAuthz.includes(`すべて直し（${caveat.replace(/。$/,'')}）${CLASS_FIX}、${lows}`),mixedAuthz);
  const mixedUnread=mixedWith(null,'mixed-missing.diff');assert(mixedUnread.includes(`すべて直し（${caveat.replace(/。$/,'')}）${CLASS_FIX}、`)&&!mixedUnread.includes('Lowと挙げられた'),mixedUnread);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
 // A re-check that needs remediation can include small, safe Low fixes in the same commit.
 assert(remediationNote(state(1,'ASC-REVIEW high=0 medium=1 low=1'),'/cli.mjs').includes(`残ったHigh・Mediumを記録で残さず直し（認可の過剰な許可の指摘は重要度の表記によらず直す）${CLASS_FIX}、同じ是正で小さく安全に直せるLowもまとめて直し、追加の設計判断や大きな変更が必要なLowはPRに記録し`));
 for(const [round,verdict] of [[0,'ASC-REVIEW high=0 medium=0 low=0'],[1,'ASC-REVIEW high=0 medium=0 low=0']])assert.equal(remediationNote(state(round,verdict),'/cli.mjs'),null,`${round} ${verdict}`);
 // #2179 C3: the CLI's last line shows the question count when the verdict has one (the old form shows none).
 const summary=verdict=>hostSessionSummary({status:'completed',outputDir:'/o',review:{verdict}});
 assert.equal(summary({high:0,medium:1,low:0,question:2}),'ASC host-session: completed high=0 medium=1 low=0 question=2 result=/o/result.txt status=/o/status.json');
 assert.equal(summary({high:0,medium:1,low:0}),'ASC host-session: completed high=0 medium=1 low=0 result=/o/result.txt status=/o/status.json');
 // #2179 C3 items 3 and 4: with questions the line names their ids (r<round>-Q<n>), the one check of the reach and the two
 // PR records merge-check matches. Without questions (question=0 or the old form) the line is as before, to the character.
 const MARK='ASCの是正（host-sessionが追記。Reviewerの文ではない）：';
 const questionNote=(round,n)=>`質問${n}件（r${round}-Q1${n>1?`〜Q${n}`:''}）は直さず、各1回だけ到達を確かめる（要求の文・Issue・Reviewerが見ていない呼出し元）。届けばMediumとして是正に含めPR本文に「asc-question <id> 対象内」と書き再確認に--in-scope-question <id>を付け、届かなければ「asc-question <id> 未確認 探した場所: <場所>」と書く（対象外とは決めない。未確認は判断者の記録までmerge-checkが止め、その件数とidを判断者が決めるまで毎回の報告の先頭に書く。review.md「質問の処置」）。各質問の発行元status.jsonのSHA-256をPR本文に「asc-question-source <id> <hash>」として記録する。本文の<…>はbacktickで囲む（囲まないとHTMLとして読まれ、後ろの記録が読まれない）。`;
 for(const [round,verdict,n] of [[0,'ASC-REVIEW high=0 medium=1 low=1 question=2',2],[0,'ASC-REVIEW high=0 medium=0 low=1 question=1',1],[1,'ASC-REVIEW high=1 medium=0 low=0 question=1',1],[2,'ASC-REVIEW high=1 medium=0 low=0 question=1',1]]){
  const with_=remediationNote(state(round,verdict),'/cli.mjs'),without=remediationNote(state(round,verdict.replace(/ question=\d+$/,'')),'/cli.mjs');
  assert(!without.includes('asc-question')&&!/[\r\n]/.test(with_),`${round} ${verdict}: ${with_}`);
  if(round===0&&verdict.includes('medium=0')){assert(with_.includes(questionNote(round,n))&&with_.includes('質問の是正が必要なら、同じ是正で小さく安全に直せるLowもまとめて直し')&&with_.includes('通常のLowだけなら再確認は不要'),with_);}
  else{
   // #2471: before the second re-check the command is given for each disposition of this review's questions, with their ids.
   const at=without.lastIndexOf(': node '),command=without.slice(at+2),ids=Array.from({length:n},(_,i)=>`r${round}-Q${i+1}`);
   const flagged=flag=>command.replace(' --prompt-file ',`${ids.map(id=>` ${flag} ${id}`).join('')} --prompt-file `);
   const choice=`質問${ids.join('、')}ごとに到達で選ぶ（ASCは選ばない。処置の無い再確認は起動前に止まる）。届いたら（対象内）: ${flagged('--in-scope-question')} ／ 届かなければ（未確認）: ${flagged('--unreached-question')}`;
   const expected=(round<2?without.slice(0,at+2)+choice:without).replace(MARK,MARK+questionNote(round,n));
   assert.equal(with_,expected,`${round} ${verdict}: the question words and, before the last re-check, each disposition are added`);
  }
  assert.equal(remediationNote(state(round,verdict.replace(/ question=\d+$/,' question=0')),'/cli.mjs'),without);
 }
 // Questions alone get the line too (merge-check stops on them): a first review with the re-check command for a question
 // found reachable; a re-check without High or Medium with no command, since host-session would refuse that re-check.
 const inherited=[{source:'a'.repeat(64),count:1,result:'Q1 Reach'}];
 for(const round of [1,2]){const st=state(round,'ASC-REVIEW high=0 medium=0 low=1 question=0');st.review.carriedQuestions=inherited;const note=remediationNote(st,'/cli.mjs');assert(note.includes('--in-scope-question <id>'),note);assert.equal(note.includes('再確認をもう起動できない'),round===2,note);if(round===1)assert(note.includes('最後の再確認をする'),note);}
 const alone=remediationNote(state(0,'ASC-REVIEW high=0 medium=0 low=0 question=2'),'/cli.mjs');
 assert(alone.startsWith(`${MARK}${questionNote(0,2)}是正で変更した場合は同じ検証を通してcommitし、届いた質問が既に是正済みなら同じHEADのまま、対象内の質問には--in-scope-question <id>を付けて1回だけ再確認をする: 質問r0-Q1、r0-Q2ごとに到達で選ぶ（ASCは選ばない。処置の無い再確認は起動前に止まる）。届いたら（対象内）: node /cli.mjs host-session claude /w `)&&alone.includes('--previous-review /o/review --in-scope-question r0-Q1 --in-scope-question r0-Q2 --prompt-file ')&&alone.includes(' ／ 届かなければ（未確認）: node /cli.mjs host-session claude /w ')&&alone.includes('--previous-review /o/review --unreached-question r0-Q1 --unreached-question r0-Q2 --prompt-file ')&&!alone.includes('probe '),alone);
 // #2179 independent review M1: a question of re-check 1 found reached gets the last re-check (host-session runs it with
 // --in-scope-question); after re-check 2 it goes to the decision owner.
 const mixed=remediationNote(state(0,'ASC-REVIEW high=0 medium=0 low=1 question=1'),'/cli.mjs');
 assert(mixed.includes('認可の過剰な許可の指摘は重要度の表記によらず直す。質問の是正が必要なら、同じ是正で小さく安全に直せるLowもまとめて直し、それ以外のLowはPRへ記録する。'),mixed);
 assert(mixed.includes('既に是正済みなら同じHEADのまま'),mixed);
 const one=remediationNote(state(1,'ASC-REVIEW high=0 medium=0 low=1 question=1'),'/cli.mjs');
 assert(one.startsWith(`${MARK}${questionNote(1,1)}認可の過剰な許可は判断者へ報告する。質問の是正が必要なら、同じ是正で小さく安全に直せるLowもまとめて直し、それ以外のLowはPRへ記録する。通常のLowだけなら再確認は不要。是正で変更した場合は同じ検証を通してcommitし、届いた質問が既に是正済みなら同じHEADのまま、対象内の質問には--in-scope-question <id>を付けて最後の再確認をする: 質問r1-Q1ごとに到達で選ぶ（ASCは選ばない。処置の無い再確認は起動前に止まる）。届いたら（対象内）: node /cli.mjs host-session claude /w `)&&one.includes('--previous-review /o/review --in-scope-question r1-Q1 --prompt-file')&&one.includes('--previous-review /o/review --unreached-question r1-Q1 --prompt-file'),one);
 assert.equal(remediationNote(state(2,'ASC-REVIEW high=0 medium=0 low=0 question=1'),'/cli.mjs'),`${MARK}${questionNote(2,1)}届いた質問は、再確認をもう起動できないため判断者へ報告する。`);
 // The questions a re-check was asked about go to the next re-check again while High or Medium remain (merge-check accepts
 // only an asked re-check without them); after a clean one, none is carried.
 const asked=(round,verdict)=>{const review=state(round,verdict),counts=parseVerdict(verdict);const answer=counts.high+counts.medium?'unresolved (lib/a.mjs:1, fix remains)':'resolved';return {...review,resultText:`- r0-Q2: ${answer}\n${review.resultText}`,review:{round,inScopeQuestions:[{id:'r0-Q2',statusSha256:'a'.repeat(64),question:2}]}};};
 assert(remediationNote(asked(1,M),'/cli.mjs').includes(' --previous-review /o/review --in-scope-question r0-Q2 --prompt-file '));
 assert(!remediationNote(asked(1,'ASC-REVIEW high=0 medium=0 low=0 question=1'),'/cli.mjs').includes('--in-scope-question r0-Q2'));
 assert.equal(remediationNote(asked(1,'ASC-REVIEW high=0 medium=0 low=0'),'/cli.mjs'),null);
 // Questions listed but not counted: the review cannot be continued or used by merge-check, so the line asks to run it
 // again now instead of printing a re-check command; also where no line would be added otherwise.
 const rerun=`${MARK}結果の質問件数または再確認を求めた質問への処置行が不整合で、このレビューは再確認にもmerge-checkにも使えない。是正やcommitの前に、新しい--output-dirで同じレビューをやり直す。`;
 for(const [round,verdict] of [[0,M],[0,'ASC-REVIEW high=0 medium=0 low=0'],[1,'ASC-REVIEW high=0 medium=0 low=0 question=1']])
  assert.equal(remediationNote({...state(round,verdict),resultText:`## ASC questions\nQ1 a\nQ2 b\n${verdict}\n`},'/cli.mjs'),rerun,`${round} ${verdict}`);
 assert.notEqual(remediationNote({...state(0,M),resultText:`## ASC questions\nQ1 a\n${M} question=1\n`},'/cli.mjs'),rerun);
 // A first review split with --diff-path: the id carries the part, its place in the re-check's --previous-review (M3).
 assert(remediationNote({...state(0,'ASC-REVIEW high=0 medium=1 low=0 question=1'),diff:{coveredPathList:['a'],changedPaths:2}},'/cli.mjs').includes('質問1件（r0.<再確認に渡す順>-Q1）は直さず'));
 // #2247 CodeRabbit: an initial --output-dir that already ends in -recheck1 gets a different next path, not itself.
 const own=remediationNote({...state(0,M),outputDir:'/o/review-recheck1'},'/cli.mjs');
 assert(own.includes('--previous-review /o/review-recheck1 ')&&own.includes('--output-dir /o/review-recheck1-recheck1 '),own);
 // A re-check named like its own next path (round 1 at -recheck2) gets a suffix instead of itself.
 const same=remediationNote({...state(1,M),outputDir:'/o/review-recheck2'},'/cli.mjs');
 assert(same.includes('--output-dir /o/review-recheck2-2 '),same);
 assert(remediationNote({...state(1,M),outputDir:'/o/review-recheck1'},'/cli.mjs').includes('--output-dir /o/review-recheck2 '));
 // #2247 CodeRabbit: a 250-byte last element is cut so that the next one stays within 255 bytes (no ENAMETOOLONG).
 const longNote=remediationNote({...state(0,M),outputDir:`/o/${'a'.repeat(250)}`},'/cli.mjs'),longNext=/--output-dir (\S+) /.exec(longNote)[1];
 assert(longNext.startsWith('/o/aaa')&&longNext.endsWith('-recheck1')&&Buffer.byteLength(longNext.slice(3))===255,longNext);
 // #2247 CodeRabbit: when -recheck1 and every -recheck1-2..-99 exist, it fails instead of printing an existing path.
 const taken=tempDir('asc-taken-');
 try{
  const out=path.join(taken,'review');
  for(const name of ['review-recheck1',...Array.from({length:98},(_,i)=>`review-recheck1-${i+2}`)])fs.mkdirSync(path.join(taken,name));
  assert.throws(()=>remediationNote({...state(0,M),outputDir:out},'/cli.mjs'),/already exists; pass a new --output-dir/);
  fs.rmdirSync(path.join(taken,'review-recheck1-99'));
  assert(remediationNote({...state(0,M),outputDir:out},'/cli.mjs').includes(`--output-dir ${shellArg(`${out}-recheck1-99`)} `));
 }finally{fs.rmSync(taken,{recursive:true,force:true});}
 // A path with a line break would split the one-line note: the command is refused, and so is such a --prompt-file.
 assert.throws(()=>remediationNote({...state(0,M),promptFile:'/p\nq.md'},'/cli.mjs'),/contains a line break/);
 // #2179: --model only where it changes the model: not the Claude default (opus, what a launch without it gets), but a
 // stronger Claude alias and every Codex model.
 const modelOf=s=>/ --model (\S+)/.exec(remediationNote(s,'/cli.mjs'))?.[1]??null;
 assert.deepEqual([{host:'claude',model:'opus'},{host:'claude',model:'fable'},{host:'codex',model:'gpt-5'}].map(m=>modelOf({...state(0,M),...m})),[null,'fable','gpt-5']);
 for(const extra of [['--prompt-file','a\nb'],['--prompt-file','p','--output-dir','a\nb']])assert.throws(()=>sessionOptions(['claude','.','--name','n','--model','m',...extra]),/a path with a line break/);
});
// #2179 decision 4: the rules the Reviewer reads first. Only files inside targetDirectory; an unreadable context or an
// empty one keeps the old sentence, and a missing changed-path list says nested rules are not listed.
test('reviewRulesNote: the project context and review.md inside the target; the old sentence otherwise',t=>{
 const root=tempDir('asc-rules-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const target=path.join(root,'target'),pkg=path.join(target,'pkg');
 fs.mkdirSync(path.join(target,'src','nested'),{recursive:true});fs.mkdirSync(path.join(pkg,'skills','asc','references'),{recursive:true});
 fs.writeFileSync(path.join(target,'AGENTS.md'),'rules');fs.writeFileSync(path.join(target,'src','nested','CLAUDE.md'),'nested');
 fs.writeFileSync(path.join(pkg,'skills','asc','references','review.md'),'review');
 const note=reviewRulesNote(target,['src/nested/a.mjs'],pkg);
 assert(note.startsWith('Before work, read these rules in targetDirectory')&&note.includes('"AGENTS.md", "src/nested/CLAUDE.md", "pkg/skills/asc/references/review.md"')&&note.includes('You need not search'),note);
 assert(reviewRulesNote(target,[],pkg).includes('Nested AGENTS.md/CLAUDE.md under the changed paths are not listed'));
 // A package outside the target: review.md is not listed (the Reviewer cannot read it).
 const outside=path.join(root,'outside');fs.mkdirSync(path.join(outside,'skills','asc','references'),{recursive:true});fs.writeFileSync(path.join(outside,'skills','asc','references','review.md'),'review');
 const without=reviewRulesNote(target,['src/nested/a.mjs'],outside);
 assert(!without.includes('review.md')&&!without.includes('ASC review rules')&&without.includes('"AGENTS.md"'),without);
 // #2247 CodeRabbit: review.md inside the target that is a symlink to a file outside it is not listed either.
 const linkedPkg=path.join(target,'linked');fs.mkdirSync(path.join(linkedPkg,'skills','asc','references'),{recursive:true});
 fs.symlinkSync(path.join(outside,'skills','asc','references','review.md'),path.join(linkedPkg,'skills','asc','references','review.md'));
 const linkedNote=reviewRulesNote(target,['src/nested/a.mjs'],linkedPkg);
 assert(!linkedNote.includes('review.md')&&linkedNote.includes('"AGENTS.md"'),linkedNote);
 const fallback="Read the target's applicable AGENTS.md/CLAUDE.md and nested project rules before work.";
 // Nothing to list, and a context that cannot be read (a bad manifest): the old sentence, never a failure.
 const empty=path.join(root,'empty');fs.mkdirSync(empty);
 assert.equal(reviewRulesNote(empty,['a.mjs'],outside),fallback);
 fs.mkdirSync(path.join(target,'.agent-skill-chain','project'),{recursive:true});fs.writeFileSync(path.join(target,'.agent-skill-chain','project','context.json'),'{bad');
 assert.equal(reviewRulesNote(target,['src/nested/a.mjs'],pkg),fallback);
 // A rules directory without context.json is named for the Reviewer to read its index.
 fs.rmSync(path.join(target,'.agent-skill-chain','project','context.json'));
 assert(reviewRulesNote(target,['a.mjs'],outside).includes('.agent-skill-chain/project has no context.json'));
});
// #2224: in all 43 Reviewer sessions of v0.5.408 the list held no review.md. The parent runs the CLI of the primary
// checkout (its .agent-skill-chain/managed-runtime, or this repository's own bin) and the target is a worktree under
// .worktrees/, so the package's review.md is outside the target. The same file in the target is listed instead: the shared
// copy a project install holds, or the same path in a worktree of the package's own repository. Outside only: not listed.
test('#2224: review.md of a package in the primary checkout is listed as the same file in the worktree',t=>{
 const root=tempDir('asc-rules-wt-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const REVIEW='skills/asc/references/review.md',SHARED=`.agent-skill-chain/${REVIEW}`;
 const write=(file,text)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);};
 const listed=note=>/"([^"]*review\.md)"/.exec(note)?.[1]??null;
 // A user project: the install is committed (tracked) or kept in the primary checkout only (untracked).
 for(const tracked of [true,false]){
  const primary=path.join(root,tracked?'tracked':'untracked');fs.mkdirSync(primary);git(primary,'init','-q','-b','main');
  write(path.join(primary,'CLAUDE.md'),'rules');write(path.join(primary,'.gitignore'),tracked?'.worktrees/\n':'.worktrees/\n.agent-skill-chain/\n');
  write(path.join(primary,SHARED),'review');write(path.join(primary,'.agent-skill-chain','managed-runtime',REVIEW),'review');
  git(primary,'add','.');git(primary,'commit','-q','-m','base');
  const worktree=path.join(primary,'.worktrees','20261213_000000-1-x');git(primary,'worktree','add','-q','-b','fix/1-x',worktree);
  const note=reviewRulesNote(worktree,['src/a.mjs'],path.join(primary,'.agent-skill-chain','managed-runtime'));
  assert.equal(listed(note),tracked?SHARED:null,note);
  assert(note.includes('"CLAUDE.md"')&&note.includes('ASC review rules')===tracked,note);
  // The package's own copy in the worktree (a launch of the worktree's CLI) is listed as before.
  if(tracked)assert.equal(listed(reviewRulesNote(worktree,['src/a.mjs'],path.join(worktree,'.agent-skill-chain','managed-runtime'))),SHARED);
 }
 // This repository: the primary checkout's bin and a worktree of the same repository hold the same path.
 const repo=path.join(root,'asc');fs.mkdirSync(repo);git(repo,'init','-q','-b','main');
 write(path.join(repo,'AGENTS.md'),'rules');write(path.join(repo,REVIEW),'review');write(path.join(repo,'.gitignore'),'.worktrees/\n');
 git(repo,'add','.');git(repo,'commit','-q','-m','base');
 const worktree=path.join(repo,'.worktrees','w');git(repo,'worktree','add','-q','-b','fix/2-w',worktree);
 assert.equal(listed(reviewRulesNote(worktree,['src/a.mjs'],repo)),REVIEW);
 // Another repository with a file at that path is not the package's: not listed.
 const other=path.join(root,'other');fs.mkdirSync(other);git(other,'init','-q','-b','main');
 write(path.join(other,'AGENTS.md'),'rules');write(path.join(other,REVIEW),'not ASC');git(other,'add','.');git(other,'commit','-q','-m','base');
 assert.equal(listed(reviewRulesNote(other,['src/a.mjs'],repo)),null);
 // The shared copy that is a symlink to a file outside the target is not listed (as the package's own copy, #2247).
 const linked=path.join(root,'linked');fs.mkdirSync(path.join(linked,'.agent-skill-chain','skills','asc','references'),{recursive:true});
 write(path.join(linked,'AGENTS.md'),'rules');fs.symlinkSync(path.join(repo,REVIEW),path.join(linked,SHARED));
 assert.equal(listed(reviewRulesNote(linked,['a.mjs'],path.join(root,'tracked','.agent-skill-chain','managed-runtime'))),null);
 // The note names the part that is the Reviewer's; that heading is in the distributed review.md.
 assert.match(reviewRulesNote(worktree,['src/a.mjs'],repo),/\(the Reviewer's part: 「Reviewerが確かめること」\)/);
 assert.match(fs.readFileSync(fileURLToPath(new URL(`../${REVIEW}`,import.meta.url)),'utf8'),/^## Reviewerが確かめること$/m);
 // #2179: with the Reviewer's part in the request the file is not listed, and the note says not to read it.
 for(const [inline,told] of [['section','are in the request under "## ASC review rules": do not read skills/asc/references/review.md']]){
  const note=reviewRulesNote(worktree,['src/a.mjs'],repo,inline);
  assert.equal(listed(note),null,note);assert(note.includes('"AGENTS.md"')&&note.includes('You need not search')&&note.includes(told),note);
  // The old sentence (nothing to list, paths unknown) says so too.
  assert(reviewRulesNote(worktree,null,repo,inline).startsWith("Read the target's applicable AGENTS.md/CLAUDE.md")&&reviewRulesNote(worktree,null,repo,inline).includes(told));
 }
});
// #2179 (v0.5.417, 36 trials): reading review.md whole was 22% of a Reviewer's cost, about 7k tokens, most of it the
// parent's procedure. The Reviewer's part goes into a first review's request from the packaged files (one source), and
// the instruction says not to read the file. A re-check is a new session that holds nothing of the first review, so it
// carries the items it uses (the target's substance, the viewpoints, the tests) and not the two on the Issue's completion
// criteria. The blocks are held here on the real package: a rule that moves out of review.md's Reviewer section without
// reaching the request fails.
test('#2179: a review carries the Reviewer rules of the packaged review.md in the request; a re-check carries the items it uses',async t=>{
 const pkg=fileURLToPath(new URL('..',import.meta.url));
 const section=reviewRulesSection(pkg);
 const reviewMd=fs.readFileSync(path.join(pkg,'skills/asc/references/review.md'),'utf8'),own=reviewMd.split('\n## Reviewerが確かめること\n')[1].split('\n## ')[0];
 const items=own.split('\n').filter(line=>line.startsWith('- '));
 assert.deepEqual(items.map(line=>/^- \*\*(.+?)\*\*：/.exec(line)?.[1]),['実体','観点','設計','根拠','指摘と報告','テスト','完了の基準','repositoryの外での観測'],'every item of the section is one the request carries');
 // Independent review M1 (2026-12-14): the Reviewer does not read review-and-remediation/SKILL.md or review-method.md, so
 // the rules of the two that its detection uses are words of the section. Each is held here by its own words (not read
 // back from review.md): a word that leaves the section fails, in the first request and in the re-check's.
 const RECHECK_ITEMS=6,viewpoints=[
  // review-method.md: the behaviours to choose from
  '代替の操作','権限・テナント境界','状態遷移','再試行・中断','同時実行','互換性','必要なシナリオが抜けていないか','画面間の操作','更新後の再表示','入力エラーからの回復','UIを迂回した要求','仕様・文書を更新しない判断も、変更内容との整合を確かめる','無関係な観点を全部埋めない',
  // review-method.md: the design viewpoints
  '依頼に個別の列挙がなくても','既存の共通処理を迂回した重複や規則の分岐','共通のgolden・契約test','計算量','依存方向','循環依存','相互再帰','再試行の上限と中断','相互参照だけで手順へ届かない','終了の証明としない','隠れた結合','信頼境界','秘密情報と実行権限','新しい設計思想を作らない',
  // review-method.md and SKILL.md: evidence, past findings, a finding and the report
  '未実行のtestを再現済みとせず','確信度の数字だけで重要な懸念を消さない','元要求が曖昧なら未決事項','過去の指摘','現在の対象でも成立するか','現在の根拠を示す','対象commit・コマンドと対応付けて','未検証と報告','並行更新で値を差し替えられる','再試行のkeyを消費しないか','別のIssueの要求・結果を混ぜない','未解決のリスクがあれば調査を広げる','path名や変更行数だけで低リスクとみなさない',
  '発生する条件と反例の入力','期待する動作','既存の対策による反証','必要な是正と検証','確認した重要なシナリオ','それ以前の判定をそのまま使わない','網羅性や完成を宣言せず','重要な不足・未決事項が残るうちは合格としない','外部製品との同等性',
  '読取りの成否を確かめ','不適切な責務の結合まで求めない','一律に不適合としない','test自体の構文・環境のエラーと製品の失敗を区別','の成功をtestの成功としない'];
 for(const word of viewpoints)assert(section.includes(word),`the first request lacks the viewpoint: ${word}`);
 // The words come from the packaged review.md only: a copy without one gives a request without it (so the assertion
 // above fails when the word is deleted from the section), and a copy without an item gives no section at all.
 const mutated=edit=>{
  const copy=tempDir('asc-rules-mutated-');t.after(()=>fs.rmSync(copy,{recursive:true,force:true}));
  fs.mkdirSync(path.join(copy,'skills','asc','references'),{recursive:true});
  fs.writeFileSync(path.join(copy,'skills','asc','references','review.md'),edit(reviewMd));
  fs.copyFileSync(path.join(pkg,'skills/asc/references/implementation.md'),path.join(copy,'skills','asc','references','implementation.md'));
  return copy;
 };
 const same=mutated(text=>text);assert.equal(reviewRulesSection(same,same),reviewRulesSection(pkg,pkg));
 for(const word of ['互換性','同時実行','状態遷移','再試行・中断','権限・テナント境界','変更内容との整合','過去の指摘']){
  assert(reviewMd.includes(word),word);
  const copy=mutated(text=>text.replaceAll(word,''));
  for(const recheck of [false,true]){const without=reviewRulesSection(copy,copy,recheck);assert(without.startsWith('\n\n## ASC review rules\n')&&!without.includes(word),`${word} is not from review.md (recheck ${recheck})`);}
 }
 const noDesign=mutated(text=>text.replace('- **設計**：','- **設計の旧名**：'));
 assert.equal(reviewRulesSection(noDesign,noDesign),'');assert.equal(reviewRulesSection(noDesign,noDesign,true),'');
 // review.md's lead no longer sends the Reviewer to the procedure it does not read.
 assert(!reviewMd.includes('Reviewerはその手順を読んで')&&reviewMd.includes('Reviewerはその手順を読まない'));
 // 根拠: the rules of review-method.md the Reviewer needs without following review.md's links (independent check, 2026-12-14).
 for(const words of ['期待する利用者・呼出し元の振る舞いを独立に導き','差分の外にある防御も反証として確かめる','再現済みの失敗、静的な根拠、未確認の懸念を区別','検証した値と実際に使う値が一致するか','基準を下げる差分'])assert(section.includes(words),words);
 for(const item of items)assert(section.includes(item),`the request lacks: ${item.slice(0,30)}`);
 // The questions the テスト item names come with it (implementation.md), each one.
 const questions=fs.readFileSync(path.join(pkg,'skills/asc/references/implementation.md'),'utf8').split('\n## テストを足すとき\n')[1].split('\n## ')[0].split('\n').filter(line=>line.startsWith('- '));
 assert.equal(questions.length,5);for(const q of questions)assert(section.includes(q),q);
 assert(section.startsWith('\n\n## ASC review rules\n')&&section.includes('skills/asc/references/review.md#Reviewerが確かめること'));
 // Well under the three files the Reviewer used to read (review.md 18.7 KB, SKILL.md and review-method.md about 21 KB
 // more). 5000 B before review M1 restored the viewpoints of the other two; growth past this bound is a decision, not a drift.
 assert(Buffer.byteLength(section)<9000,`${Buffer.byteLength(section)} B`);
 // The severity criteria, the verdict format and the authorization rules stay where they were (not restated here).
 assert(!/ASC-REVIEW|High|Medium/.test(section));
 // A package without the section gives nothing, and the caller lists the file as before.
 const bare=tempDir('asc-rules-bare-');t.after(()=>fs.rmSync(bare,{recursive:true,force:true}));
 fs.mkdirSync(path.join(bare,'skills','asc','references'),{recursive:true});fs.writeFileSync(path.join(bare,'skills','asc','references','review.md'),'# old\n\n## 完了の基準の照合\n\nx\n');
 assert.equal(reviewRulesSection(bare,bare),'');
 // A run: the section follows the parent's request, before the diff and the result format; review.md is not listed.
 const f=recheckFixture(t);
 const instruction=()=>{const call=fs.readFileSync(path.join(f.root,'calls'),'utf8').trim().split('\n').map(line=>JSON.parse(line)).filter(args=>args.includes('--append-system-prompt')&&!args.includes('--resume')).at(-1);return call[call.indexOf('--append-system-prompt')+1];};
 const first=await f.review('H1 marker is wrong; same kind: none.\nASC-REVIEW high=1 medium=0 low=0\n',{diffBase:f.branch});
 assert.equal(first.result.status,'completed',first.result.error);
 assert(first.sent.startsWith('\n\n## ASC review rules\n')&&first.sent.indexOf('## ASC review rules')<first.sent.indexOf('## ASC review diff')&&first.sent.indexOf('## ASC review diff')<first.sent.indexOf('## ASC review result format'));
 for(const item of [...items,...questions])assert(first.sent.includes(item),item.slice(0,30));
 assert(instruction().includes('do not read skills/asc/references/review.md')&&!instruction().includes("the Reviewer's part"),instruction());
 f.commit('marker.txt','FIXED\n');
 const second=await f.review('H1 resolved.\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[first.outputDir]});
 assert.equal(second.result.status,'completed',second.result.error);
 // The re-check's own session gets the items it uses, each whole, with the questions on tests; not the completion criteria.
 const recheckSection=reviewRulesSection(pkg,undefined,true);
 assert(second.sent.startsWith('\n\n## ASC review rules\nWhat the Reviewer checks in a re-check (')&&second.sent.indexOf('## ASC review rules')<second.sent.indexOf('## ASC re-check after remediation'));
 for(const item of [...items.slice(0,RECHECK_ITEMS),...questions]){assert(recheckSection.includes(item),item.slice(0,30));assert(second.sent.includes(item),item.slice(0,30));}
 for(const word of viewpoints){assert(first.sent.includes(word),`first request: ${word}`);assert(recheckSection.includes(word)&&second.sent.includes(word),`re-check request: ${word}`);}
 for(const item of items.slice(RECHECK_ITEMS))assert(!second.sent.includes(item)&&!recheckSection.includes(item),item.slice(0,30));
 assert(Buffer.byteLength(recheckSection)<Buffer.byteLength(section));
 // What a re-check keeps: the previous findings, the scope, the fix diff and the result format.
 assert(second.sent.includes('## ASC re-check after remediation')&&second.sent.includes('H1 marker is wrong')&&second.sent.includes('Do not redo the whole review')&&second.sent.includes('+FIXED')&&second.sent.includes('## ASC review result format'));
 assert(instruction().includes('do not read skills/asc/references/review.md')&&!instruction().includes("the Reviewer's part")&&!instruction().includes('review.md"'),instruction());
});
// #2179 (owner, 2026-12-11): the re-check is not narrowed. A plain Medium first review written by host-session is not
// merge evidence on its own: merge-check's chain asks for the re-check.
// #2247 review M2: what runHostSession does with an ignored --diff-base, and with no free next output directory.
test('claude: a re-check with --diff-base notes it on stderr and runs; no free next directory leaves the result as is',async t=>{
 const f=recheckFixture(t),errors=[],write=process.stderr.write;
 const captured=async run=>{process.stderr.write=chunk=>{errors.push(String(chunk));return true;};try{return await run();}finally{process.stderr.write=write;}};
 // review-1: every next output directory is taken, so the review stays completed with no ASC line and the reason on stderr.
 for(const name of ['review-1-recheck1',...Array.from({length:98},(_,i)=>`review-1-recheck1-${i+2}`)])fs.mkdirSync(path.join(f.root,name));
 const text='H1 rounding.\nASC-REVIEW high=1 medium=0 low=0\n';
 const first=await captured(()=>f.review(text,{diffBase:f.branch}));
 assert.equal(first.status.status,'completed',first.status.error);
 const result=fs.readFileSync(path.join(first.outputDir,'result.txt'),'utf8');
 assert(!result.includes('ASCの是正'),result);assert.equal(first.status.review.resultSha256,sha(result));assert.equal(first.status.review.remediationNoteSha256,undefined);
 assert(errors.some(line=>line.includes('no re-check line was added to result.txt')&&line.includes('already exists')),errors.join(''));
 // The re-check with --diff-base (as sessionOptions passes it): a note on stderr, and the re-check runs on the remediation diff.
 f.commit('marker.txt','FIXED\n');errors.length=0;
 const second=await captured(()=>f.review('- H1 rounding: resolved\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[first.outputDir],ignoredDiffBase:'main'}));
 assert.equal(second.status.status,'completed',second.status.error);assert.equal(second.status.review.round,1);
 assert(errors.some(line=>line.startsWith('ASC: --diff-base main is ignored with --previous-review')),errors.join(''));
});
test('claude: a plain Medium first review still needs the re-check in the evidence chain',async t=>{
 const f=recheckFixture(t);
 const first=await f.review('## ASC findings\nM1 rounding.\nASC-REVIEW high=0 medium=1 low=0\n',{diffBase:f.branch});
 assert.equal('authorization' in first.status.review,false);
 const chain=verifyEvidenceChain(loadReviewStatus([first.outputDir]));
 assert.equal(chain.ok,false);assert.match(chain.reason,/medium=1; fix all findings together, then run one re-check/);
});

// #2179 (first-review convergence): the Reviewer does not list the ASC install unless the diff changes it or its hooks.
// Independent review M1: the install is only what project-assets writes (one source, its catalog and record), never the
// whole of .agent-skill-chain/ or of the Skill directories. The partition (each row is asserted below):
//   not searched: the shared copy (.agent-skill-chain/ managed-runtime/, skills/, templates/, v05/, bin/, runtime.json,
//     00_利用案内.md, distribution.json), the ASC Skill entries {.agents,.claude}/skills/<an ASC Skill>/ and the review
//     subagent; a diff that changes one of them, or the hook settings (.claude/settings*), gets no sentence.
//   readable: what the project owns there (.agent-skill-chain/project/, project-policy.json, light-path.json,
//     review-evidence.json, docs/, policy/, schemas/), the user's own Skills (.claude/skills/api-conventions/), and any
//     file of the install the request, a rule or the change names; a diff that changes only these keeps the sentence.
const ASC_NOT_SEARCHED=['.agent-skill-chain/managed-runtime/src/host-session.mjs','.agent-skill-chain/skills/asc/SKILL.md','.agent-skill-chain/templates/specs/00_利用案内.md','.agent-skill-chain/v05/USAGE.md','.agent-skill-chain/bin/asc.mjs','.agent-skill-chain/runtime.json','.agent-skill-chain/00_利用案内.md','.agent-skill-chain/distribution.json','.agents/skills/asc/SKILL.md','.claude/skills/asc/SKILL.md','.claude/skills/work-coordination/SKILL.md','.claude/agents/asc-independent-reviewer.md','app/.agent-skill-chain/skills/asc/SKILL.md','app\\.claude\\skills\\asc\\SKILL.md'];
const ASC_READABLE=['.agent-skill-chain/project/rules.md','.agent-skill-chain/project-policy.json','.agent-skill-chain/light-path.json','.agent-skill-chain/review-evidence.json','.agent-skill-chain/docs/a.md','.agent-skill-chain/policy/a.json','.agent-skill-chain/schemas/a.json','.claude/skills/api-conventions/SKILL.md','.agents/skills/api-conventions/SKILL.md','.claude/skills/ascx/SKILL.md','app/.agent-skill-chain/light-path.json','app\\.claude\\skills\\x\\SKILL.md','docs/agent-skill-chain/x.md','my.claude/skills/asc/SKILL.md'];
test('the Reviewer is told not to list the ASC install only when the reviewed paths are known and none is in it or in the hook settings',async t=>{
 const note=ascInstallNote(['src/a.mjs','test/a.test.mjs']);
 assert(note.startsWith(' Do not list or search the ASC install'),note);
 // A file the change names stays readable, as in reviewRulesNote ("a listed rule or the change names it").
 assert.match(note,/Read a file of it only when the request, a rule or the change names it\.$/);
 // The sentence names the ASC Skill entries one by one, never the whole Skill directories, and says the rest is the project's.
 assert(note.includes('{.agents,.claude}/skills/{asc,')&&note.includes('work-coordination'),note);
 assert(!/\.claude\/skills\/[,)]|\.agents\/skills\/[,)]|api-conventions/.test(note),note);
 assert(note.includes('.agent-skill-chain/{')&&!note.includes('project/')&&!note.includes('light-path'),note);
 // Every file a fresh install with both Hosts writes, and its record, is in the install: the sentence is dropped.
 const repo=tempDir('asc-install-scope-');t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
 // The same isolation as git() above (no global or system config, no hooks): a user's commit.gpgsign does not break it.
 git(repo,'init','-q');git(repo,'commit','-q','--allow-empty','-m','base');git(repo,'worktree','add','-qb','task','work');
 const installed=projectAssets(path.join(repo,'work'),{registerSkill:true,registerClaudeSkill:true}).changes.map(change=>change.path);
 assert(installed.length>300&&installed.includes(REVIEW_AGENT_PATH),installed.length);
 for(const name of [...installed,'.agent-skill-chain/distribution.json'])assert.equal(ascInstallNote(['src/a.mjs',name]),'',name);
 // A project runs the installed copy (.agent-skill-chain/managed-runtime): it builds the same scope, so the same sentence.
 projectAssets(path.join(repo,'work'),{apply:true,registerSkill:true,registerClaudeSkill:true});
 assert.deepEqual(ascInstallScope(path.join(repo,'work','.agent-skill-chain','managed-runtime')),ascInstallScope());
 assert.equal(ascInstallNote(['src/a.mjs'],path.join(repo,'work','.agent-skill-chain','managed-runtime')),note);
 // The partition: a diff that changes ASC, its Skill entries, the review subagent or the hooks (also in a subdirectory
 // target) gets nothing; one that changes only what the project owns there, or a look-alike name, keeps the sentence.
 for(const touched of [...ASC_NOT_SEARCHED,'.claude/settings.json','.claude/settings.local.json'])assert.equal(ascInstallNote(['src/a.mjs',touched]),'',touched);
 for(const own of ASC_READABLE)assert.equal(ascInstallNote(['src/a.mjs',own]),note,own);
 // Unknown paths (no diff) give nothing, and so does a package whose catalog cannot be built (never a guess).
 assert.equal(ascInstallNote([]),'');assert.equal(ascInstallNote(undefined),'');
 assert.equal(ascInstallNote(['src/a.mjs'],repo),'');
 // In the request: an initial review of src/ gets it, one that changes the hook settings does not.
 const f=recheckFixture(t);
 const instruction=()=>{const call=fs.readFileSync(path.join(f.root,'calls'),'utf8').trim().split('\n').map(line=>JSON.parse(line)).filter(args=>args.includes('--append-system-prompt')&&!args.includes('--resume')).at(-1);return call[call.indexOf('--append-system-prompt')+1];};
 f.commit('a.txt','A\n');
 const plain=await f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',{diffBase:f.branch});assert.equal(plain.result.status,'completed',plain.result.error);
 assert(instruction().includes(note.trim()),instruction());
 fs.mkdirSync(path.join(f.target,'.claude'),{recursive:true});f.commit('.claude/settings.json','{}\n','hooks');
 const hooks=await f.review('M1\nASC-REVIEW high=0 medium=1 low=0\n',{diffBase:f.branch});assert.equal(hooks.result.status,'completed',hooks.result.error);
 assert(!instruction().includes('Do not list or search the ASC install'),instruction());
 // A re-check sees only the remediation diff (here src only) and cannot tell that the PR changed the hooks: no sentence.
 f.commit('b.txt','B\n');
 const recheck=await f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[hooks.outputDir]});assert.equal(recheck.result.status,'completed',recheck.result.error);
 assert(!instruction().includes('Do not list or search the ASC install'),instruction());
});

// #2179 (first-review convergence): route 1 prints where the re-check line is, not the line again (the parent reads it in
// `cat result.txt`); the cases that must reach the parent keep what they had.
test('route 1 stdout points to the re-check line of result.txt instead of repeating it; failures and route 2 keep theirs',async t=>{
 const f=recheckFixture(t);
 f.commit('a.txt','A\n');
 // No findings: the summary only (no line was added).
 const clean=await f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',{diffBase:f.branch});
 assert.equal(hostSessionOutput(clean.result),hostSessionSummary(clean.result));
 // High/Medium: the pointer, and the whole line is in result.txt right before the verdict line.
 const first=await f.review('M1 rounding\nASC-REVIEW high=0 medium=1 low=0\n',{diffBase:f.branch});
 const line=addedRemediationNote(first.result),out=hostSessionOutput(first.result).split('\n');
 assert(line?.startsWith('ASCの是正')&&line.length>200,line);
 assert.deepEqual(out,[REMEDIATION_POINTER,hostSessionSummary(first.result)]);
 assert.equal(fs.readFileSync(path.join(first.outputDir,'result.txt'),'utf8').trimEnd().split('\n').at(-2),line);
 // The limit: the second re-check with Medium left says to report to the owner, in result.txt; stdout points to it.
 f.commit('b.txt','B\n');const second=await f.review('M1 still\nASC-REVIEW high=0 medium=1 low=0\n',{previousReviews:[first.outputDir]});
 f.commit('c.txt','C\n');const third=await f.review('M1 still\nASC-REVIEW high=0 medium=1 low=0\n',{previousReviews:[second.outputDir]});
 assert.equal(third.result.status,'completed',third.result.error);
 assert.match(addedRemediationNote(third.result),/判断者へ報告/);
 assert.deepEqual(hostSessionOutput(third.result).split('\n'),[REMEDIATION_POINTER,hostSessionSummary(third.result)]);
 assert.match(REMEDIATION_POINTER,/上限なら判断者への報告/);
 // A failure keeps its cause, action and the not-done note; route 2's --complete keeps the whole line (stdout only).
 const failed={host:'claude',status:'failed',outputDir:'/o',failure:{cause:'unknown',action:'do x'}};
 assert.equal(hostSessionOutput(failed),`${failureLines(failed)}\n${hostSessionSummary(failed)}`);
 assert(!hostSessionOutput(failed).includes(REMEDIATION_POINTER));
 const subagent={...first.result,host:'claude-subagent'};
 assert(hostSessionOutput(subagent).split('\n').includes(line));
});
// #2179 (first-review convergence, 4 of 10 trials): a Low fixed and committed after the last review, never re-checked.
// Path A: the Low-only first review's line read 「直したら…再確認をする」 as optional. Path B: a re-check ending with Low
// only had no line at all. The partition, one row per (round × verdict × authorization diff × route):
//   round   verdict          line  key points                                                   stdout (route 1 | route 2 --complete)
//   0       H+M>0            yes   fix all, 1回だけ再確認 + command                              pointer | the line
//   0       H+M=0, Low>0     yes   直さずPRへ記録して終える; 直すなら再確認は必須 + command;      pointer | the line
//                                  authz caveat iff the diff changes authorization or is unknown
//   0       all 0            no    -                                                            summary only
//   1       H+M>0            yes   最後の再確認 + command                                        pointer | the line
//   1, 2    H+M=0, Low>0     yes   直さずPRへ記録; 対象内の質問の例外・残り回数を案内;   pointer | the line
//                                  no command; authz caveat always (a re-check's diff is the remediation diff only)
//   2       H+M>0            yes   判断者へ報告 (limit)                                          pointer | the line
//   1, 2    all 0            no    -                                                            summary only
test('remediationNote partition: round × verdict × authorization diff × route, with the line, its points and stdout',()=>{
 const dir=tempDir('asc-note-table-');
 try{
  const plainDiff='diff --git a/notes.txt b/notes.txt\nnew file mode 100644\n--- /dev/null\n+++ b/notes.txt\n@@ -0,0 +1 @@\n+a typo\n';
  const authzDiff='diff --git a/access.mjs b/access.mjs\nnew file mode 100644\n--- /dev/null\n+++ b/access.mjs\n@@ -0,0 +1 @@\n+export const canEdit=(user,doc)=>doc.ownerId==user.id;\n';
  fs.writeFileSync(path.join(dir,'plain.diff'),plainDiff);fs.writeFileSync(path.join(dir,'authz.diff'),authzDiff);
  const caveatA='認可の過剰な許可の指摘は重要度の表記によらず直す。それ以外は';
  const caveatB='認可の過剰な許可の指摘だけは重要度の表記によらず記録で残さず、判断者へ報告する（認められれば直して新しい初回のレビューからやり直す）。';
  const verdicts={hm:'ASC-REVIEW high=0 medium=1 low=1',low:'ASC-REVIEW high=0 medium=0 low=2',none:'ASC-REVIEW high=0 medium=0 low=0'};
  let n=0;
  for(const round of [0,1,2])for(const [kind,verdictLine] of Object.entries(verdicts))for(const diff of ['plain.diff','authz.diff',null])for(const host of ['claude','claude-subagent']){
   const cell=`round ${round} ${kind} ${diff} ${host}`;
   const outputDir=path.join(dir,`out-${++n}`);fs.mkdirSync(outputDir);if(diff)fs.copyFileSync(path.join(dir,diff),path.join(outputDir,diff));
   const state={host,model:'opus',name:'7 独立レビュー',targetDirectory:'/w',outputDir,promptFile:'/p.md',status:'completed',review:{kind:round?'remediation':'initial',round,verdict:parseVerdict(verdictLine)},...(diff?{diff:{file:diff,coveredPathList:['x'],changedPaths:1}}:{})};
   const text=`F1 finding.\n${verdictLine}\n`,added=withRemediationNote(text,state,'/cli.mjs');
   fs.writeFileSync(path.join(outputDir,'result.txt'),added);
   const lines=added.trimEnd().split('\n'),note=lines.at(-2),out=hostSessionOutput(state).split('\n');
   // The verdict line stays last and parses the same; the line, when there is one, is the one status.json's hash names.
   assert.equal(lines.at(-1),verdictLine,cell);assert.deepEqual(parseVerdict(added),parseVerdict(text),cell);
   if(kind==='none'){
    assert.equal(added,text,cell);assert.equal(state.review.remediationNoteSha256,undefined,cell);
    assert.deepEqual(out,[hostSessionSummary(state)],cell);continue;
   }
   assert(note.startsWith('ASCの是正（host-sessionが追記。Reviewerの文ではない）：'),cell);
   assert.equal(state.review.remediationNoteSha256,sha(note),cell);
   // The next request leaves out this line only.
   assert.equal(withoutRemediationNote(added,state.review.remediationNoteSha256),text,cell);
   // Route 1 prints where the line is; route 2's --complete the line itself, right before the summary.
   assert.deepEqual(out,[host==='claude-subagent'?note:REMEDIATION_POINTER,hostSessionSummary(state)],cell);
   const command=note.includes(' host-session ')&&note.includes('--previous-review ');
   if(kind==='hm'){
    if(round===2)assert(note.includes('判断者へ報告')&&!command,cell);
    else assert(command&&note.includes(round?'最後の再確認をする':'1回だけ再確認をする')&&note.includes('認可の過剰な許可の指摘は重要度の表記によらず直す'),cell);
    continue;
   }
   if(round===0){
    // Path A: recording ends it; a fix makes the re-check a duty; the command ends the line.
    assert(note.includes('直さずPRへ記録して終える（再確認は不要）。直すなら同じ検証を通してcommitし、その後の再確認は必須（省くとそのcommitは未レビューで手順は未完了、merge-checkが止める）: node /cli.mjs host-session '),cell);
    assert(command&&!note.includes('既定は')&&!note.includes('1回だけ'),cell);
    assert(note.includes(caveatA),cell);
    continue;
   }
   // Path B: record, add no commit, no command (#2411: a commit after it gets a re-check of its diff alone); the caveat stays (fail closed).
   assert(note.includes('再確認でHigh・Mediumは0。')&&note.includes('残ったLowはこのPRで直さずPRへ記録する。')&&note.includes('足したcommitの差分だけを再確認する（変更全体のやり直しは要らない。再確認なしではmerge-checkが止める）。')&&note.includes('baseの取込みで手で解消したものだけは、同じ--previous-review <この出力先>で解消だけを確認できる（再確認の回数は使わない）。'),cell);
   assert.equal(note.includes('以前の質問が対象内となり是正が必要な場合は、同じ是正で小さく安全に直せるLowもまとめて直し、同じ検証を通してcommitする。既に是正済みなら同じHEADのまま、いずれの場合も--in-scope-question <id>を指定して残り回数で再確認する。'),round<2,cell);
   assert.equal(note.includes('再確認はもう起動できない。'),false,cell);
   assert(!command&&!note.includes('再確認をする')&&!note.includes('2回目の再確認でもHigh・Mediumが残った'),cell);
   assert(note.includes(caveatB)&&!note.includes(caveatA),cell);
  }
  assert.equal(n,3*3*3*2);
  // The pointer does not tell a parent to fix or re-check: it defers to the line (which may say neither).
  assert(!/是正・再確認/.test(REMEDIATION_POINTER)&&REMEDIATION_POINTER.includes('直すか・再確認するか'),REMEDIATION_POINTER);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
// Path B end to end: a real re-check ending with Low only gets the line before the verdict, route 1 stdout points to it,
// and a commit after it gets a re-check of its diff alone (#2411), as the line says.
test('claude: a re-check ending with Low only carries the record-only line; a later commit gets a re-check of its diff',async t=>{
 const f=recheckFixture(t);
 f.commit('a.txt','A\n');
 const first=await f.review('M1 rounding\nASC-REVIEW high=0 medium=1 low=0\n',{diffBase:f.branch});
 f.commit('b.txt','B\n');
 const last=await f.review('M1 resolved.\nL1 wording.\nASC-REVIEW high=0 medium=0 low=1\n',{previousReviews:[first.outputDir]});
 assert.equal(last.result.status,'completed',last.result.error);assert.equal(last.status.review.round,1);
 const text=fs.readFileSync(path.join(last.outputDir,'result.txt'),'utf8'),lines=text.trimEnd().split('\n');
 assert.equal(lines.at(-1),'ASC-REVIEW high=0 medium=0 low=1');assert.equal(last.status.review.resultSha256,sha(text));
 assert(lines.at(-2).startsWith('ASCの是正（host-sessionが追記。Reviewerの文ではない）：再確認でHigh・Mediumは0。')&&lines.at(-2).includes('足したcommitの差分だけを再確認する'),lines.at(-2));
 assert.equal(last.status.review.remediationNoteSha256,sha(lines.at(-2)));
 assert.deepEqual(hostSessionOutput(last.result).split('\n'),[REMEDIATION_POINTER,hostSessionSummary(last.result)]);
 f.commit('c.txt','C\n');
 const after=await f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[last.outputDir]});
 assert.deepEqual([after.status.review.kind,after.status.review.round],['delta',0]);
});
// #2306 scenarios (astra §5) and the tests that hold them:
// | Scenario | Test |
// | 再確認後にbaseの競合を1箇所解消する: 両側の落ちた変更を確認し、是正の回数は増えない | "the check of base merge resolutions runs after a closed chain and after two re-checks"; first review: "after a first review without findings"; merge-check: test_merge_check "#2306: --review-status accepts" |
// | 拒否: 認可条件の削除（baseの認可行を解消で落とす） | "an authorization line that only the base-side diff shows" (rules attached; the dropped line is in the base-side diff) |
// | 拒否: 未確認の呼出し元の追加 | "a hand resolution that adds its own file" (in the check); a plain commit after the merge: "another commit ... keep the refusal"; merge-check: "is not a merge of main" |
// | 拒否: 証拠の欠落 | "after a first review without findings" (the chain without the check is broken); merge-check: "must start with the first full review", "records other merges" |
// | 拒否: 別Issueの混入（base以外のbranchのmerge） | "another commit, another branch ... keep the refusal"; merge-check: "which is not on main" |
// | 解消の確認でHigh・Medium → 是正と再確認（上限2回） | "a High or Medium from the check of base merge resolutions"; the table: test_review_evidence "reviewTransitions" |
// | 両側が同じ変更（clean） | "a base merge where both sides made the same change"; test_base_merge rows |
// #2306: a base merge resolved by hand after a review that left no High or Medium is not remediation. It gets a check of
// its resolutions only (kind merge-resolution): the same --previous-review command, the diff limited to the resolved
// and dropped paths, also after a closed chain and after two re-checks. Any other commit keeps the refusal.
test('#2306: after a first review without findings, a hand-resolved base merge gets a check of its resolution only, and no re-check round is used',async t=>{
 const f=recheckFixture(t);
 f.commit('shared.txt','PR VERSION\n','pr change');
 const first=await f.review(CLEAN,{diffBase:f.branch});
 const merge=conflictMerge(f);
 const check=await f.review(CLEAN,{previousReviews:[first.outputDir]});
 assert.equal(check.result.status,'completed',check.result.error);
 assert.deepEqual([check.status.review.kind,check.status.review.round,check.status.review.base],['merge-resolution',0,f.branch]);
 assert.deepEqual(check.status.review.resolution,{baseCommit:git(f.primary,'rev-parse','HEAD'),merges:[merge]});
 assert.deepEqual(check.status.review.previous.map(link=>[link.statusSha256,link.targetHead]),[[sha(fs.readFileSync(path.join(first.outputDir,'status.json'))),first.status.targetHead]]);
 // The diff starts at the reviewed HEAD and holds the resolved path only: base.txt, a clean base change, stays out (as a clean merge).
 assert.equal(check.status.diff.mergeBase,first.status.targetHead);
 assert.deepEqual(check.status.diff.coveredPathList,['shared.txt']);
 assert(check.sent.includes('## ASC check of base merge resolutions')&&!check.sent.includes('## ASC re-check after remediation'),check.sent.slice(0,400));
 assert(check.sent.includes('+PR AND BASE')&&!check.sent.includes('BASE ONLY'),'Only the resolution is sent');
 assert(check.sent.includes(`1 merge(s) of ${f.branch}`)&&check.sent.endsWith('ASC-REVIEW high=<n> medium=<n> low=<n> question=<n>\n'));
 // The base side against the resolution is shown, so a base line the resolution does not keep is seen.
 const section=check.sent.slice(check.sent.indexOf('resolve these paths differently from the base'),check.sent.indexOf('## ASC review diff'));
 assert(section.includes('-- shared.txt')&&section.includes('-BASE VERSION')&&section.includes('+PR AND BASE'),section.slice(0,400));
 const chain=verifyEvidenceChain(loadReviewStatus([first.outputDir,check.outputDir]));
 assert.equal(chain.ok,true,chain.reason);assert.equal(chain.reviewed,merge);
 // The base moves again: the next resolution is checked the same way, after a check that left nothing.
 const merge2=conflictMerge(f,'BASE V2\n','PR AND BASE V2\n');
 const again=await f.review(CLEAN,{previousReviews:[check.outputDir]});
 assert.deepEqual([again.status.review.kind,again.status.review.round,again.status.review.resolution.merges],['merge-resolution',0,[merge2]]);
 const longer=verifyEvidenceChain(loadReviewStatus([first.outputDir,check.outputDir,again.outputDir]));
 assert.equal(longer.ok,true,longer.reason);assert.equal(longer.reviewed,merge2);
 // The evidence does not stand for another review: without the check before it, the chain is broken.
 assert.match(verifyEvidenceChain(loadReviewStatus([first.outputDir,again.outputDir])).reason,/does not name the review given before it/);
});
test('#2306: the check of base merge resolutions runs after a closed chain and after two re-checks; another commit, another branch or open findings keep the refusal',async t=>{
 const f=recheckFixture(t);
 f.commit('shared.txt','PR VERSION\n','pr change');
 const first=await f.review('M1\nASC-REVIEW high=0 medium=1 low=0\n',{diffBase:f.branch});
 f.commit('marker.txt','FIX\n');
 const closed=await f.review('M1 resolved\nASC-REVIEW high=0 medium=0 low=1\n',{previousReviews:[first.outputDir]});
 // Only a clean merge of the base: nothing to check, as merge-check accepts it (not "no further re-check").
 fs.writeFileSync(path.join(f.primary,'clean.txt'),'CLEAN BASE\n');git(f.primary,'add','clean.txt');git(f.primary,'commit','-m','base clean');
 git(f.target,'merge','--no-edit',f.branch);const cleanMerge=git(f.target,'rev-parse','HEAD');
 await assert.rejects(f.review('x',{previousReviews:[closed.outputDir]}),/there is nothing to re-check \(merge-check accepts clean merges of the base[,)]/);
 // Two more base merges, each resolved by hand: one check covers every merge since the reviewed HEAD.
 const m1=conflictMerge(f),m2=conflictMerge(f,'BASE V2\n','PR AND BASE V2\n');
 // #2411: a commit that is not a base merge after them makes it a re-check of the later commits (below), not this check.
 const check=await f.review(CLEAN,{previousReviews:[closed.outputDir]});
 assert.equal(check.result.status,'completed',check.result.error);
 assert.deepEqual([check.status.review.kind,check.status.review.round,check.status.review.resolution.merges],['merge-resolution',0,[m2,m1,cleanMerge]]);
 assert.deepEqual(check.status.diff.coveredPathList,['shared.txt'],'clean.txt and base.txt, clean base changes, stay out');
 const chain=verifyEvidenceChain(loadReviewStatus([first.outputDir,closed.outputDir,check.outputDir]));
 assert.equal(chain.ok,true,chain.reason);assert.equal(chain.reviewed,m2);
 // #2411: after the check left nothing, a merge of another branch is not a base merge: its diff gets a re-check of the
 // later commits, like every other commit.
 git(f.primary,'branch','other',first.status.targetHead);
 const other=path.join(f.root,'other wt');git(f.primary,'worktree','add',other,'other');fs.writeFileSync(path.join(other,'other.txt'),'OTHER BRANCH\n');git(other,'add','other.txt');git(other,'commit','-m','other');
 git(f.target,'merge','--no-edit','other');
 const later=await f.review(CLEAN,{previousReviews:[check.outputDir]});
 assert.deepEqual([later.status.review.kind,later.status.review.round],['delta',0]);
 assert(later.sent.includes('OTHER BRANCH')&&later.sent.includes('## ASC re-check of the commits after a review without High or Medium'));
 // After two re-checks, the second without High or Medium.
 const g=recheckFixture(t);
 g.commit('shared.txt','PR VERSION\n','pr change');
 let previous=await g.review('H1\nASC-REVIEW high=1 medium=0 low=0\n',{diffBase:g.branch});
 g.commit('marker.txt','FIX 1\n');previous=await g.review('H1 still\nASC-REVIEW high=1 medium=0 low=0\n',{previousReviews:[previous.outputDir]});
 g.commit('marker.txt','FIX 2\n');previous=await g.review('H1 resolved\nASC-REVIEW high=0 medium=0 low=0\n',{previousReviews:[previous.outputDir]});
 assert.equal(previous.status.review.round,2);
 const merged=conflictMerge(g);
 const late=await g.review(CLEAN,{previousReviews:[previous.outputDir]});
 assert.deepEqual([late.status.review.kind,late.status.review.round,late.status.targetHead],['merge-resolution',0,merged]);
 // Open findings are not passed over by a base merge: after two re-checks with a High left the loop still stops,
 // and after a first review with a High a merge alone is still re-check 1 of that review.
 const h=recheckFixture(t);
 h.commit('shared.txt','PR VERSION\n','pr change');
 const open=await h.review('H1\nASC-REVIEW high=1 medium=0 low=0\n',{diffBase:h.branch});
 conflictMerge(h);
 const mixed=await h.review('H1 still\nASC-REVIEW high=1 medium=0 low=0\n',{previousReviews:[open.outputDir]});
 assert.deepEqual([mixed.status.review.kind,mixed.status.review.round],['remediation',1]);
 h.commit('marker.txt','FIX 2\n');const second=await h.review('H1 still\nASC-REVIEW high=1 medium=0 low=0\n',{previousReviews:[mixed.outputDir]});
 conflictMerge(h,'BASE V2\n','PR AND BASE V2\n');
 await assert.rejects(h.review('x',{previousReviews:[second.outputDir]}),/2 re-checks have been run\. Stop and report/);
});
