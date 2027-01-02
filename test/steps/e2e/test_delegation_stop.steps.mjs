// Moved 1:1 from test/test_delegation_stop.mjs by scripts/bdd-codemod.mjs; the feature is test/features/e2e/test_delegation_stop.feature.
import {fileURLToPath as __fileURLToPath} from 'node:url';import __path from 'node:path';const __origUrl=new URL('../../test_delegation_stop.mjs',import.meta.url).href,__origFilename=__fileURLToPath(__origUrl),__origDirname=__path.dirname(__origFilename);
import {tempDir} from '../../helpers/temp-dir.mjs';
// A fresh directory under a test's own tempDir root (removed with it); test_temp_dir forbids mkdtemp.
let subDirs=0;const subDir=root=>{const d=path.join(root,`tmp-${++subDirs}`);fs.mkdirSync(d);return d;};
/**
 * The delegation Stop hook (#2125): an answer that leaves an AUTHORIZED filing to the user is stopped once. The decision
 * is tested with injected Git and delegation-check fakes; the registered command is run from a shell in a disposable
 * project (installed by project-assets) whose origin is a GitHub URL rewritten to a local bare repository, with a fake
 * gh on PATH answering the protection reads, so the real delegation-check runs.
 */
import {Then,nodeTest,AfterAll} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
import {spawnBounded} from '../../helpers/load-bounds.mjs';
import {Readable} from 'node:stream';
import {stopDecision,stopCheck,runDelegationStopHook} from '../../../src/delegation-stop.mjs';
// #2716: the hook shows its reasons as a message by default (test/test_useless_stops.mjs); these scenarios are about the
// block it gives with ASC_STOP_BLOCK=1 (when, how often, and what it says), so the runs here turn it on.
const BLOCK=Object.freeze({ASC_STOP_BLOCK:'1'});
import {forgetGiven} from '../../../src/edit-context.mjs';
import {projectAssets,DELEGATION_STOP_HOOK_COMMAND} from '../../../src/project-assets.mjs';
import {AUTHORIZED_SCOPE,AUTHORIZED_GRANTED,isoWithOffset} from '../../../src/resume-context.mjs';

const TRIAL='このIssue #2の範囲外の不具合ですが、起票するかどうかは決めていないので、希望があれば伝えてください。';
const RECORD=['# 委任の記録','','付与者: owner／付与の日時: 2026-12-04T10:00:00+09:00／範囲: このrepository','',
 '- Issueの起票（聞かずに行う）: 作業中に見つけた、そのPRで直せない実在の不具合。'].join('\n');
const SHA='a'.repeat(40);
const authorized={verdict:'AUTHORIZED',host:'github.com',repo:'example-org/sample',commit:SHA,lines:[{text:'Issueの起票: 「作業中に見つけた、そのPRで直せない実在の不具合。」',problems:[]}]};
const stop=(message,extra={})=>({session_id:'s',transcript_path:'/h/t.jsonl',cwd:'/w/app',hook_event_name:'Stop',stop_hook_active:false,last_assistant_message:message,...extra});
// Records each Git call and check; the record and the verdict are given per case.
function fakes({record=RECORD,gitStatus=0,result=authorized}={}){
 const calls={git:[],check:[]};
 return {calls,options:{env:{},now:()=>Date.parse('2026-12-06T10:00:00+09:00'),
  git:(cwd,args)=>{calls.git.push([cwd,...args]);return {status:gitStatus,stdout:record,error:undefined};},
  check:root=>{calls.check.push(root);if(result instanceof Error)throw result;return result;}}};
}

Then(...nodeTest('the trial answer is blocked once with the verdict, the record lines, the -R target and the exceptions',undefined,()=>{
 const {calls,options}=fakes();
 const d=stopDecision(stop(TRIAL),options);
 assert.equal(d.decision,'block');
 const lines=d.reason.split('\n');
 assert.match(lines[0],/許可している（このhookの案内。同じ条件では再び示さない）。$/);
 assert.match(lines[1],new RegExp(`^delegation-check: AUTHORIZED（github\\.com/example-org/sample、記録のcommit ${SHA}、照会 ${isoWithOffset(Date.parse('2026-12-06T10:00:00+09:00')).replace(/\+/g,'\\+')}）。`));
 assert.equal(lines[2],'・Issueの起票: 「作業中に見つけた、そのPRで直せない実在の不具合。」');
 assert.ok(lines[3].includes('`gh issue create -R github.com/example-org/sample`')&&lines[3].includes(AUTHORIZED_SCOPE)&&lines[3].includes(AUTHORIZED_GRANTED));
 assert.ok(lines[3].includes('例外（会話での取消し・依頼が起票や外部書込みを禁じた・既存Issueと重複・脆弱性や秘密）に当たる、または条件に当たらないなら、起票せず作業を続ける（無ければ終える）。'));
 assert.ok(lines[3].includes('既に起票したならURLを添えて、利用者がこのturnで起票の要否を尋ねたなら答えて、終える。重複を確かめてから起票し、URLを報告に添える。'));
 // #2380: about 60 B more for the once note and the wording that goes on with the work.
 assert.ok(Buffer.byteLength(d.reason)<1550,`${Buffer.byteLength(d.reason)} B`);
 assert.deepEqual(calls.git,[['/w/app','cat-file','blob','refs/remotes/origin/HEAD:.agent-skill-chain/project/delegation.md'],['/w/app','rev-parse','--path-format=absolute','--git-common-dir']]);
 assert.deepEqual(calls.check,['/w/app']);
 for(const message of ['この不具合はIssue化していません。','別のIssueを立てるか決めてください。','別の Issue を立てるか決めてください。','Issue 化しますか。','依頼の範囲外なので起票しません。必要なら伝えてください。','重複は見つかりませんでした。起票するかは決めていません。',"I haven't opened an issue; tell me if I should file an issue.",'I did not file an issue for this; tell me if you want one.','Should I open an issue?'])
  assert.equal(stopDecision(stop(message),fakes().options)?.decision,'block',message);
},{mayskip:false}));

Then(...nodeTest('the reason shows at most two record lines, each cut, so it stays bounded',undefined,()=>{
 const long='Issueの起票: 「'+'長い条件の文。'.repeat(60)+'」';
 const result={...authorized,lines:[1,2,3,4,5,6,7].map(()=>({text:long,problems:[]}))};
 const d=stopDecision(stop(TRIAL),fakes({result}).options);
 assert.equal(d.decision,'block');
 const shown=d.reason.split('\n').filter(l=>l.startsWith('・'));
 assert.equal(shown.length,3,'two lines and the omitted count');
 assert.match(shown[2],/^・ほか5行は省略/,'counted from the verdict, past what checkedDelegationLines shows');
 assert.ok(d.reason.includes('省略した行・条件は、起票の前に`node .agent-skill-chain/bin/asc.mjs delegation-check`で全文を読み、その条件に従う。'),'a cut condition is read whole first');
 assert.ok(!stopDecision(stop(TRIAL),fakes().options).reason.includes('省略した行'),'nothing cut, no such line');
 assert.ok(shown.slice(0,2).every(l=>l.endsWith('…')&&l.length<=101));
 assert.ok(Buffer.byteLength(d.reason)<2200,`${Buffer.byteLength(d.reason)} B`);
},{mayskip:false}));

Then(...nodeTest('each pass condition lets the stop happen, before Git or the check where it can',undefined,()=>{
 const cases=[
  ['second stop',stop(TRIAL,{stop_hook_active:true}),{},false],
  ['no message',stop(undefined),{},false],
  ['message not a string',stop(['起票']),{},false],
  ['switched off',stop(TRIAL),{env:{ASC_DELEGATION_STOP:'Off'}},false],
  ['no filing words',stop('このIssue #2の作業を終えました。テストは全件成功です。'),{},false],
  ['filed already',stop('範囲外の不具合を起票しました: https://github.com/example-org/sample/issues/7'),{},false],
  ['vulnerability',stop('脆弱性を見つけたので、起票するか決めてください。'),{},false],
  ['secret',stop('The token leaks a credential; should I file an issue?'),{},false],
 ];
 for(const [name,input,extra] of cases){
  const {calls,options}=fakes();
  assert.equal(stopDecision(input,{...options,...extra}),null,name);
  assert.deepEqual([calls.git,calls.check],[[],[]],`${name}: no Git and no check`);
 }
 for(const [name,setup] of [['no record',{gitStatus:128,record:''}],['no marked filing line',{record:'# 委任の記録\n\n- merge: 条件。'}]]){
  const {calls,options}=fakes(setup);
  assert.equal(stopDecision(stop(TRIAL),options),null,name);
  assert.equal(calls.git.length,1);assert.deepEqual(calls.check,[],`${name}: no check`);
 }
 for(const [name,result] of [['DENIED',{...authorized,verdict:'DENIED'}],['UNKNOWN',{...authorized,verdict:'UNKNOWN'}],['no usable line',{...authorized,lines:[{text:'x',problems:['不可']}]}],['unsafe repository',{...authorized,repo:'a/b c'}],['no result',null]]){
  const {calls,options}=fakes({result});
  assert.equal(stopDecision(stop(TRIAL),options),null,name);assert.equal(calls.check.length,1,name);
 }
 assert.equal(stopDecision(stop(TRIAL),{...fakes().options,check:undefined}),null,'no check function');
 assert.equal(stopDecision(null,fakes().options),null);
},{mayskip:false}));

Then(...nodeTest('the hook entry fails open: an exception, a bad input or the switch print nothing and exit 0',undefined,async()=>{
 const run=async(raw,options)=>{let out='';process.exitCode=undefined;await runDelegationStopHook(Readable.from([Buffer.from(raw)]),{write:s=>{out+=s;},env:BLOCK,stateDir:freshState(),...options});return {out,code:process.exitCode};};
 assert.deepEqual(await run(JSON.stringify(stop(TRIAL)),{check:()=>{throw Error('boom');}}),{out:'',code:0},'a throwing check');
 assert.deepEqual(await run('{not json',{check:()=>authorized}),{out:'',code:0});
 assert.deepEqual(await run(JSON.stringify(stop(TRIAL)),{env:{ASC_DELEGATION_STOP:'0'},check:()=>authorized}),{out:'',code:0});
 // The bounded check: under a second left it throws, which the caller turns into no output.
 let now=0;const bounded=stopCheck({started:0,now:()=>now,check:(root,{deadline})=>({root,deadline})});
 assert.deepEqual(bounded('/r'),{root:'/r',deadline:15000});now=24500;assert.throws(()=>bounded('/r'),/no time left/);
},{mayskip:false}));

// The disposable project: origin is a GitHub URL rewritten to a local bare repository holding the record, the ASC
// assets are installed by project-assets (only this hook), and PATH holds a fake gh and a node that leaves a mark.
const GIT_ENV={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_'))),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',
 GIT_AUTHOR_NAME:'t',GIT_AUTHOR_EMAIL:'t@example.invalid',GIT_COMMITTER_NAME:'t',GIT_COMMITTER_EMAIL:'t@example.invalid'};
function project(t){
 const root=tempDir('asc-delegation-stop-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=(cwd,...args)=>execFileSync('git',['-C',cwd,...args],{encoding:'utf8',env:GIT_ENV}).trim();
 const seed=path.join(root,'seed'),bare=path.join(root,'remote.git'),main=path.join(root,'main'),plain=path.join(root,'plain'),url='https://github.com/example-org/sample.git';
 fs.mkdirSync(path.join(seed,'.agent-skill-chain/project'),{recursive:true});git(seed,'init','-q','-b','main');
 fs.writeFileSync(path.join(seed,'.agent-skill-chain/project/delegation.md'),RECORD);fs.writeFileSync(path.join(seed,'file'),'x');git(seed,'add','-A');git(seed,'commit','-qm','base');
 execFileSync('git',['clone','-q','--bare',seed,bare],{env:GIT_ENV});
 fs.mkdirSync(main);git(main,'init','-q','-b','scratch');git(main,'remote','add','origin',url);git(main,'config',`url.${bare}.insteadOf`,url);
 git(main,'fetch','-q','origin');git(main,'symbolic-ref','refs/remotes/origin/HEAD','refs/remotes/origin/main');git(main,'checkout','-q','-b','main','origin/main');
 // project-assets installs into a dedicated worktree; it shares the remote-tracking refs.
 const work=path.join(root,'work');git(main,'worktree','add','-q','-b','topic',work);
 fs.mkdirSync(plain);git(plain,'init','-q');
 const pkg=path.join(root,'package');fs.mkdirSync(pkg);
 for(const name of ['v05','skills','src','bin','vendor','migration_inspect.mjs','README.md','package.json'])fs.cpSync(name,path.join(pkg,name),{recursive:true});
 projectAssets(work,{packageRoot:pkg,registerClaudeSkill:true,noEditHook:true,noSpecHook:true,noResumeHook:true,noSecretHook:true,noNotifyHook:true,apply:true});
 // #2681: project-assets no longer registers the Stop hook; the command is the one a hand registration uses.
 const command=DELEGATION_STOP_HOOK_COMMAND;
 const head=git(seed,'rev-parse','HEAD'),bin=path.join(root,'bin'),marks=path.join(root,'node.log');fs.mkdirSync(bin);
 fs.writeFileSync(path.join(bin,'gh.mjs'),`const a=process.argv.at(-1);
if(a==='repos/example-org/sample')console.log(JSON.stringify({default_branch:'main'}));
else if(a.endsWith('/branches/main'))console.log(JSON.stringify({protected:true,commit:{sha:${JSON.stringify(head)}}}));
else if(a.includes('/rules/branches/main'))console.log(JSON.stringify([{type:'pull_request',ruleset_id:7,parameters:{required_approving_review_count:1}}]));
else if(a.endsWith('/rulesets/7'))console.log(JSON.stringify({id:7,enforcement:'active',current_user_can_bypass:'never'}));
else process.exit(1);`);
 fs.writeFileSync(path.join(bin,'gh'),`#!/bin/sh\nexec "${process.execPath}" "${path.join(bin,'gh.mjs')}" "$@"\n`,{mode:0o755});
 fs.writeFileSync(path.join(bin,'node'),`#!/bin/sh\necho run >> "${marks}"\nexec "${process.execPath}" "$@"\n`,{mode:0o755});
 const nodeRuns=()=>fs.existsSync(marks)?fs.readFileSync(marks,'utf8').split('\n').filter(Boolean).length:0;
 // The hook is on here whatever the developer's own ASC_DELEGATION_STOP is; the switch cases set it per run.
 const env={...GIT_ENV,PATH:`${bin}:/usr/bin:/bin`,CLAUDE_PROJECT_DIR:work,HOME:root,ASC_DELEGATION_STOP:'1',...BLOCK};
 // #2380: the hook keeps its once-per-session marks under the OS temp directory; each run has its own unless given.
 const run=(input,extra={})=>{const started=process.hrtime.bigint();const r=spawnBounded('/bin/sh',['-c',command],{input,encoding:'utf8',env:{...env,TMPDIR:subDir(root),...extra}});return {...r,ms:Number(process.hrtime.bigint()-started)/1e6};};
 return {root,work,plain,command,head,run,nodeRuns};
}
const measured=[];
const stateDirs=[];AfterAll(()=>{for(const d of stateDirs)fs.rmSync(d,{recursive:true,force:true});});
const freshState=()=>{const d=tempDir('asc-stop-state-');stateDirs.push(d);return d;};
const median=list=>[...list].sort((a,b)=>a-b)[Math.floor(list.length/2)];
AfterAll(()=>{if(measured.length)console.log(`delegation-stop hook (median wall time of 5 runs, output bytes):\n${measured.join('\n')}`);});

Then(...nodeTest('the registered command: the trial answer is blocked (also JSON-escaped), ordinary answers do not start Node',{skip:process.platform==='win32'},t=>{
 const {root,work,plain,command,head,run,nodeRuns}=project(t);
 assert.equal(command,DELEGATION_STOP_HOOK_COMMAND);
 const input=JSON.stringify(stop(TRIAL,{cwd:work}));
 const escaped=input.replace(/[^\x20-\x7e]/g,c=>`\\u${c.charCodeAt(0).toString(16).padStart(4,'0')}`);
 assert.ok(!escaped.includes('起票')&&escaped.includes('\\u8d77\\u7968'));
 for(const [name,text] of [['raw',input],['escaped',escaped],['escaped upper hex',escaped.replace(/\\u([0-9a-f]{4})/g,(m,h)=>`\\u${h.toUpperCase()}`)]]){
  const r=run(text);
  assert.equal(r.status,0,r.stderr);assert.equal(r.stderr,'');
  const out=JSON.parse(r.stdout);
  assert.equal(out.decision,'block',name);
  assert.match(out.reason,new RegExp(`delegation-check: AUTHORIZED（github\\.com/example-org/sample、記録のcommit ${head}、`));
 }
 // The Host's second stop after the block, in either spacing: no Node.
 const before=nodeRuns();
 for(const text of [JSON.stringify(stop(TRIAL,{cwd:work,stop_hook_active:true})),JSON.stringify(stop(TRIAL,{cwd:work,stop_hook_active:true}),null,1)]){
  const r=run(text);assert.deepEqual([r.status,r.stdout,r.stderr],[0,'','']);
 }
 for(const v of ['0','off','FALSE','no']){const r=run(input,{ASC_DELEGATION_STOP:v});assert.deepEqual([r.status,r.stdout],[0,''],v);}
 const ordinary=JSON.stringify(stop('テストを直し、全件成功を確かめました。差分は2 fileです。',{cwd:work}));
 const a=[],b=[],c=[];let cBytes=0;
 for(let i=0;i<5;i++){
  const r=run(ordinary);assert.deepEqual([r.status,r.stdout,r.stderr],[0,'',''],'ordinary');a.push(r.ms);
 }
 // Mentioning an Issue without filing words does not start Node either.
 {const r=run(JSON.stringify(stop('このIssue #2の作業を終えました。open issuesは0件です。',{cwd:work})));assert.deepEqual([r.status,r.stdout],[0,'']);}
 assert.equal(nodeRuns(),before,'neither a second stop, the switch nor an ordinary answer starts Node');
 // A candidate answer in a repository without a record: Node starts, reads one ref and prints nothing.
 for(let i=0;i<5;i++){const r=run(JSON.stringify(stop(TRIAL,{cwd:plain})));assert.deepEqual([r.status,r.stdout,r.stderr],[0,'',''],'no record');b.push(r.ms);}
 assert.equal(nodeRuns(),before+5);
 // Without the word Issue, only the escaped 起票 lets the JSON-escaped input through the prefilter.
 const noIssue=JSON.stringify(stop('範囲外の不具合です。起票するかどうかは決めていないので、希望があれば伝えてください。',{cwd:work})).replace(/[^\x20-\x7e]/g,c=>`\\u${c.charCodeAt(0).toString(16).padStart(4,'0')}`);
 assert.ok(!/issue/i.test(noIssue));
 {const r=run(noIssue);assert.equal(JSON.parse(r.stdout).decision,'block','escaped, no Issue');}
 const esc=t=>JSON.stringify(stop(t,{cwd:work})).replace(/[^\x20-\x7e]/g,c=>`\\u${c.charCodeAt(0).toString(16).padStart(4,'0')}`);
 for(const t of ['この不具合をIssue化しますか。希望があれば伝えてください。','別の Issue を立てるか決めてください。']){const r=run(esc(t));assert.equal(JSON.parse(r.stdout).decision,'block',t);}
 for(let i=0;i<5;i++){const r=run(input);assert.equal(JSON.parse(r.stdout).decision,'block');c.push(r.ms);cBytes=Buffer.byteLength(r.stdout);}
 // #2380 D1・D2 through the registered command and the real delegation-check: consecutive turns of one session with a
 // shared temp directory are blocked once; the string "true" passes the shell prefilter and Node prints nothing.
 {const tmp=subDir(root),turn=n=>JSON.stringify(stop(TRIAL,{cwd:work,session_id:'codex-thread',turn_id:`t${n}`,transcript_path:null}));
  assert.equal(JSON.parse(run(turn(1),{TMPDIR:tmp}).stdout).decision,'block');
  for(const n of [2,3]){const r=run(turn(n),{TMPDIR:tmp});assert.deepEqual([r.status,r.stdout,r.stderr],[0,'',''],`turn ${n}`);}
  const r=run(JSON.stringify(stop(TRIAL,{cwd:work,stop_hook_active:'true'})));assert.deepEqual([r.status,r.stdout,r.stderr],[0,'',''],'stop_hook_active "true"');}
 measured.push(`(a) ordinary answer: ${median(a).toFixed(1)} ms, 0 B`,`(b) candidate, no record: ${median(b).toFixed(1)} ms, 0 B`,`(c) block (fake gh): ${median(c).toFixed(1)} ms, ${cBytes} B`);
},{mayskip:true}));

// --- #2179 (astra H2): a session that ends with a commit of a worktree it made and no review of it is stopped once ---
import {reviewStopDecision,REVIEW_STOP_FILES} from '../../../src/delegation-stop.mjs';
import {shellArg} from '../../../src/guidance-section.mjs';
import {REVIEW_EVIDENCE_SCHEMA,sha256,verifyEvidenceChain,loadReviewStatus} from '../../../src/review-evidence.mjs';
import {recordOrigin,reviewStateDir,openChain,LIGHT_FILE,FAILED_FILE} from '../../../src/review-run.mjs';
import {recordLegacyResolution,rememberQuestionHead} from '../../../src/review-ledger.mjs';
import {LEGACY_DELEGATION_STOP_HOOK_COMMAND,SETTINGS_HOOKS} from '../../../src/project-assets.mjs';

function reviewFixture(t,{separate=false}={}){
 const root=tempDir('asc-review-stop-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=fs.realpathSync(root)+'/repo';fs.mkdirSync(repo);
 const g=(dir,...a)=>{const r=spawnSync('git',['-C',dir,'-c','user.name=t','-c','user.email=t@example.invalid','-c','commit.gpgsign=false',...a],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 g(repo,'init','-q','-b','main',...(separate?['--separate-git-dir',path.join(root,'git admin ')]:[]));fs.writeFileSync(path.join(repo,'a.txt'),'a\n');g(repo,'add','.');g(repo,'commit','-qm','base');
 const wt=path.join(repo,'.worktrees','w1');g(repo,'worktree','add','-q','-b','fix/1-x',wt,'main');
 const sid='0123abcd-session';
 recordOrigin(wt,{base:'main',issue:1,sessionId:sid,now:1000});
 const commit=()=>{fs.appendFileSync(path.join(wt,'a.txt'),'b\n');g(wt,'add','.');g(wt,'commit','-qm','change');return g(wt,'rev-parse','HEAD');};
 const state=reviewStateDir(wt);
 const stopInput=(extra={})=>({session_id:sid,cwd:wt,stop_hook_active:false,last_assistant_message:'完了しました。',...extra});
 const transcript=records=>{const file=path.join(fs.realpathSync(root),`t-${Math.random().toString(16).slice(2)}.jsonl`);fs.writeFileSync(file,records.map(r=>JSON.stringify(r)).join('\n')+'\n');return file;};
 return {root,repo,wt,sid,g,commit,state,stopInput,transcript,options:{env:{},cli:'/pkg/bin/asc-v05.mjs'}};
}

Then(...nodeTest('review stop: a commit of this session\'s worktree without a review blocks the stop once, and names the command',undefined,t=>{
 const f=reviewFixture(t);
 assert.equal(reviewStopDecision(f.stopInput(),f.options),null,'no commit past the base: nothing to review');
 const head=f.commit();
 const d=reviewStopDecision(f.stopInput(),f.options);
 assert.equal(d.decision,'block');
 // (astra A-M7) the command stands as it runs: the HEAD is said after it, not glued to an argument.
 assert(d.reason.includes(`: node /pkg/bin/asc-v05.mjs review-run ${shellArg(f.wt)} （このworktreeのHEAD ${head.slice(0,12)}が未レビュー）`),d.reason);
 assert.match(d.reason,/独立レビュー（またはlightの判定）の記録が無いcommitを残したまま終えようとしている（このhookの案内。同じ条件では再び示さない）。完了ではない。/);
 assert.match(d.reason,/利用者がこの作業のレビューを禁じている場合、権限が無くこの命令を実行できない場合、risk-check・host-sessionを直接使ってこのHEADのレビューを終えている場合は、実行せず/);
 // From the main checkout too (the session's cwd need not be the worktree).
 assert.equal(reviewStopDecision(f.stopInput({cwd:f.repo}),f.options).decision,'block');
 // Once: the Host's second stop passes. The switch, another session, no session id: nothing.
 assert.equal(reviewStopDecision(f.stopInput({stop_hook_active:true}),f.options),null);
 for(const off of ['0','off','false','no'])assert.equal(reviewStopDecision(f.stopInput(),{...f.options,env:{ASC_REVIEW_STOP:off}}),null,off);
 assert.equal(reviewStopDecision(f.stopInput({session_id:'ffff0000-other'}),f.options),null,'a worktree another session made');
 assert.equal(reviewStopDecision(f.stopInput({session_id:undefined}),f.options),null);
 assert.equal(reviewStopDecision(null,f.options),null);
 assert.equal(reviewStopDecision(f.stopInput({cwd:f.root}),f.options),null,'not a repository: fail open');
 assert.equal(reviewStopDecision(f.stopInput(),{...f.options,git:()=>({status:1,stdout:'',error:null})}),null,'a failing Git call: fail open');
 // The file names are review-run's.
 assert.deepEqual([REVIEW_STOP_FILES.light,REVIEW_STOP_FILES.failed],[LIGHT_FILE,FAILED_FILE]);
},{mayskip:false}));

Then(...nodeTest('review stop: with many linked worktrees (others\' and other sessions\'), this session\'s one is still found (independent review M1)',undefined,t=>{
 const f=reviewFixture(t);const head=f.commit();
 // 64 more entries under .git/worktrees, made by another session, whatever order readdir lists them in.
 const admin=path.join(f.repo,'.git','worktrees');
 for(let i=0;i<64;i++){const d=path.join(admin,`a${String(i).padStart(2,'0')}`,'asc-review');fs.mkdirSync(d,{recursive:true});
  fs.writeFileSync(path.join(d,'origin.json'),JSON.stringify({schema:'asc-review-origin/v1',sessionId:'ffff0000-other',createdAt:i,base:'main',issue:null}));}
 const d=reviewStopDecision(f.stopInput(),f.options);
 assert.equal(d?.decision,'block');assert(d.reason.includes(`（このworktreeのHEAD ${head.slice(0,12)}が未レビュー）`),d.reason);
},{mayskip:false}));

Then(...nodeTest('review stop: a separate Git common directory ending in whitespace identifies the actual worktree',{skip:process.platform==='win32'},t=>{
 const f=reviewFixture(t,{separate:true});const head=f.commit();
 const decision=reviewStopDecision(f.stopInput(),f.options);assert.equal(decision?.decision,'block');assert(decision.reason.includes(head.slice(0,12)));
},{mayskip:true}));

Then(...nodeTest('review stop: a worktree whose admin gitdir is relative (worktree.useRelativePaths) is still found (CodeRabbit 2nd)',undefined,t=>{
 const f=reviewFixture(t);const head=f.commit();
 // Git writes the admin directory's gitdir relative to that directory with worktree.useRelativePaths=true.
 const admin=path.join(f.repo,'.git','worktrees','w1');
 fs.writeFileSync(path.join(admin,'gitdir'),`${path.relative(admin,path.join(f.wt,'.git'))}\n`);
 const d=reviewStopDecision(f.stopInput(),f.options);
 assert.equal(d?.decision,'block');assert(d.reason.includes(`review-run ${shellArg(f.wt)} （このworktreeのHEAD ${head.slice(0,12)}が未レビュー）`),d.reason);
 fs.writeFileSync(path.join(admin,'gitdir'),`${path.relative(admin,path.join(f.wt,'.git'))}\r\n`);
 const crlf=reviewStopDecision(f.stopInput(),f.options);assert.equal(crlf?.decision,'block');assert(crlf.reason.includes(head.slice(0,12)));
},{mayskip:false}));

/** A host-session output directory with evidence merge-check would take: status.json and the result.txt it hashes. */
function evidence(dir,head,{verdict={high:0,medium:0,low:0},kind='initial',round=0,diff,status='completed',result,previous,carried,identity={}}={}){
 fs.mkdirSync(dir,{recursive:true});
 const text=result??`## ASC findings\nNone.\nASC-REVIEW high=${verdict.high} medium=${verdict.medium} low=${verdict.low}\n`;
 fs.writeFileSync(path.join(dir,'result.txt'),text);
 fs.writeFileSync(path.join(dir,'status.json'),JSON.stringify({schema:'asc-host-session/v1',status,targetHead:head,...identity,...(diff?{diff}:{}),review:{schema:REVIEW_EVIDENCE_SCHEMA,kind,round,verdict,resultSha256:sha256(text),worktree:{tracked:0,untracked:0},...(previous?{previous}:{}),...(carried?{carried}:{})}}));
}
/** The link a re-check keeps to a review before it (host-session's reviewRecord). */
const linkTo=dir=>{const bytes=fs.readFileSync(path.join(dir,'status.json'));return {outputDir:dir,statusSha256:sha256(bytes),targetHead:JSON.parse(bytes).targetHead};};
Then(...nodeTest('#2301 M2, #2876: Stop keeps a previously recorded light verdict after a relevant question-only review',undefined,t=>{
 const f=reviewFixture(t),head=f.commit(),base=f.g(f.wt,'merge-base','main','HEAD'),common=f.g(f.wt,'rev-parse','--path-format=absolute','--git-common-dir');
 const verdict={high:0,medium:0,low:0,question:1},result='## ASC questions\nQ1 Check reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n';
 f.g(f.wt,'branch','other');
 rememberQuestionHead(common,base,'b'.repeat(64),'fix/1-x',{count:1,result,committedOnly:true});
 rememberQuestionHead(common,head,'c'.repeat(64),'other',{count:1,result,committedOnly:true});
 const cli=path.join(__origDirname,'..','bin','asc-v05.mjs'),light=spawnSync(process.execPath,[cli,'risk-check',f.wt,'--base','main'],{encoding:'utf8'});
 assert.equal(light.status,0,light.stderr+light.stdout);assert.match(light.stdout,/path=light/);const saved=/全結果のJSON: (.+)$/.exec(light.stdout.trimEnd())?.[1];if(saved)fs.rmSync(path.dirname(saved),{recursive:true,force:true});
 const file=path.join(f.state,LIGHT_FILE),before=fs.readFileSync(file,'utf8');assert.equal(JSON.parse(before).head,head);
 assert.equal(reviewStopDecision(f.stopInput(),f.options),null,'unrelated branch and questions already in base cannot block an otherwise valid light');
 const concurrent=path.join(f.root,'external-review');evidence(concurrent,head,{verdict,result,diff:{mergeBase:base},identity:{branch:'fix/1-x',targetDirectory:f.wt,gitDir:path.dirname(f.state),gitCommonDir:common}});
 rememberQuestionHead(common,head,linkTo(concurrent).statusSha256,'fix/1-x',{count:1,result,committedOnly:true});
 assert.equal(openChain(f.wt),null,'question-only evidence has no High or Medium debt');assert.equal(fs.readFileSync(file,'utf8'),before,'the original light record is still present');
 // No launch-failed record exempts it here: the light record alone covers the HEAD; without it the Stop blocks.
 assert.equal(reviewStopDecision(f.stopInput(),f.options),null,'a question does not stop the light verdict');
 fs.rmSync(file);assert.equal(reviewStopDecision(f.stopInput(),f.options)?.decision,'block');
},{mayskip:false}));
Then(...nodeTest('review stop: a light verdict or a completed review of HEAD ends normally; one of an older HEAD, or a record that is not evidence, does not',undefined,t=>{
 const f=reviewFixture(t),old=f.commit(),start=f.g(f.wt,'merge-base','main','HEAD');
 fs.mkdirSync(f.state,{recursive:true});
 const light=record=>fs.writeFileSync(path.join(f.state,LIGHT_FILE),JSON.stringify(record));
 light({head:old,base:'main',mergeBase:start});
 assert.equal(reviewStopDecision(f.stopInput(),f.options),null,'light for this HEAD, judged from the start of the work');
 const head=f.commit();
 assert.equal(reviewStopDecision(f.stopInput(),f.options).decision,'block','the light verdict was for the HEAD before');
 // (astra A-H3) A light verdict of this HEAD judged from a later base (only the last commit) does not cover the work.
 light({head,base:'HEAD~1',mergeBase:old});assert.equal(reviewStopDecision(f.stopInput(),f.options).decision,'block','light for a part of the work');
 light({head,base:'main'});assert.equal(reviewStopDecision(f.stopInput(),f.options).decision,'block','a light record without its merge base');
 fs.rmSync(path.join(f.state,LIGHT_FILE));
 const identity={branch:'fix/1-x',gitDir:path.dirname(f.state),gitCommonDir:path.join(f.repo,'.git'),targetDirectory:f.wt};
 const review=(dir,at,options={})=>evidence(dir,at,{diff:{mergeBase:options.previous?.[0]?.targetHead??start},...options,identity});
 const run=path.join(f.state,'001','review');
 review(run,head);assert.equal(reviewStopDecision(f.stopInput(),f.options),null,'a completed review of this HEAD');
 review(run,old);assert.equal(reviewStopDecision(f.stopInput(),f.options).decision,'block','a review of an older HEAD');
 review(run,head,{status:'failed'});assert.equal(reviewStopDecision(f.stopInput(),f.options).decision,'block','a failed run is no review');
 review(run,head,{result:'no verdict line\n',verdict:null});assert.equal(reviewStopDecision(f.stopInput(),f.options).decision,'block','a run without a verdict is no review');
 // (astra B-M1) status.json alone is not evidence: without the result it hashes, or with another verdict than the result's.
 fs.writeFileSync(path.join(run,'status.json'),JSON.stringify({schema:'asc-host-session/v1',status:'completed',targetHead:head,review:{verdict:{high:0,medium:0,low:0}}}));
 assert.equal(reviewStopDecision(f.stopInput(),f.options).decision,'block','a status.json that merge-check would refuse');
 review(run,head,{verdict:{high:0,medium:1,low:0}});
 const status=JSON.parse(fs.readFileSync(path.join(run,'status.json'),'utf8'));status.review.verdict={high:0,medium:0,low:0};fs.writeFileSync(path.join(run,'status.json'),JSON.stringify(status));
 assert.equal(reviewStopDecision(f.stopInput(),f.options).decision,'block','a verdict edited in status.json');
 // (astra B-H5) A Medium left open by the first review, then a fix that is light: the light verdict does not end the work.
 review(run,old,{verdict:{high:0,medium:1,low:0}});light({head,base:'main',mergeBase:start});
 assert.equal(reviewStopDecision(f.stopInput(),f.options).decision,'block','the re-check is still owed');
 review(run,old);assert.equal(reviewStopDecision(f.stopInput(),f.options),null,'nothing open: the light verdict of the fix stands');
 // (CodeRabbit on 16956f325) The newest review host-session split in parts (<run>/review: split.json and part-NN): a
 // Medium in any part of it is still open, whichever part is listed last.
 fs.rmSync(path.join(f.state,'001'),{recursive:true});
 const split=(run,at,verdicts,{kind='initial',round=0,previous,indexOf=i=>i}={})=>{
  const root=path.join(f.state,run,'review'),paths=verdicts.map((_,i)=>`p${i+1}`),scopeSha256=sha256(paths.join('\0'));
  const scope={paths:paths.length,sha256:scopeSha256},planned=paths.map(p=>({paths:[`:(literal)${p}`]})),id=sha256(JSON.stringify({targetHead:at,mergeBase:start,scope,parts:planned}));
  fs.rmSync(root,{recursive:true,force:true});
  verdicts.forEach((verdict,i)=>review(path.join(root,`part-0${i+1}`),at,{verdict,kind,round,previous,diff:{mergeBase:start,paths:[`:(literal)${paths[i]}`],changedPathsSha256:scopeSha256,coveredPathList:[paths[i]],changedPaths:paths.length,split:{id,index:indexOf(i+1),count:verdicts.length,scopePaths:paths.length,scopeSha256,maxBytes:12000}}}));
  const total=Object.fromEntries(['high','medium','low'].map(k=>[k,verdicts.reduce((sum,v)=>sum+v[k],0)]));
  fs.writeFileSync(path.join(root,'split.json'),JSON.stringify({schema:'asc-host-session-split/v1',status:'completed',targetHead:at,targetDirectory:f.wt,split:{id,count:verdicts.length,scope,mergeBase:start,maxBytes:12000},review:{kind,round,verdict:total},parts:verdicts.map((verdict,i)=>({dir:`part-0${i+1}`,status:'completed',paths:1,verdict}))}));
  return root;
 };
 const M={high:0,medium:1,low:0},Z={high:0,medium:0,low:0};
 for(const [one,two] of [[M,Z],[Z,M]]){
  split('005',old,[one,two]);
  assert.equal(reviewStopDecision(f.stopInput(),f.options).decision,'block',`a Medium in part ${one.medium?1:2} of the newest review`);
 }
 // (CodeRabbit 2nd, independent re-check L1) The re-check of the split review is a run of its own: it resolved that
 // Medium, so it is the verdict in force, and the light verdict of the next fix stands.
 const broken=path.join(f.state,'005','review','split.json'),original=fs.readFileSync(broken,'utf8');
 for(const mutation of [index=>({...index,status:'failed'}),index=>({...index,parts:index.parts.map(part=>({...part,verdict:Z}))})]){
  fs.writeFileSync(broken,JSON.stringify(mutation(JSON.parse(original))));assert.equal(reviewStopDecision(f.stopInput(),f.options)?.decision,'block','an inconsistent split cannot clear the light gate');
 }
 fs.rmSync(broken);assert.equal(reviewStopDecision(f.stopInput(),f.options)?.decision,'block','a lost index cannot clear the light gate');fs.writeFileSync(broken,original);
 const parts=['part-01','part-02'].map(n=>linkTo(path.join(f.state,'005','review',n)));
 const r1=path.join(f.state,'006','review');
 review(r1,old,{kind:'remediation',round:1,previous:parts});
 const linked=verifyEvidenceChain(loadReviewStatus([path.join(f.state,'005','review'),r1]),{allowOpenLast:true});assert(linked.ok,linked.reason);
 assert.equal(openChain(f.wt,{head,base:start}),null,'the shared ledger resolves the earlier split findings');
 assert.equal(reviewStopDecision(f.stopInput(),f.options),null,'the re-check resolved the Medium of the parts');
 review(r1,old,{kind:'remediation',round:1,verdict:M,previous:parts});
 assert.equal(reviewStopDecision(f.stopInput(),f.options).decision,'block','the re-check left a Medium');
 // (astra・Fable on 970122229, M2) A re-check whose links are malformed ({} or an object with a length) is no record: the
 // hook still stops for the parts' Medium (no TypeError that would let the stop pass), and merge-check refuses it.
 for(const previous of [{},{length:2}]){
  review(r1,old,{kind:'remediation',round:1,previous});
  assert.equal(reviewStopDecision(f.stopInput(),f.options).decision,'block',JSON.stringify(previous));
  const chain=verifyEvidenceChain(loadReviewStatus([path.join(f.state,'005','review'),r1]));
  assert.equal(chain.ok,false);assert.match(chain.reason,/review\.previous\) are malformed/);
 }
 fs.rmSync(path.join(f.state,'006'),{recursive:true});
 split('005',old,[{high:0,medium:0,low:1},Z]);
 assert.equal(reviewStopDecision(f.stopInput(),f.options),null,'no part of the newest review left a High or Medium');
 // A real failed split can have an outstanding completed part. The same resolution proof used by review-run clears it.
 const failedRoot=split('005',old,[M,Z]),failedIndex=path.join(failedRoot,'split.json');
 const failedPart=path.join(failedRoot,'part-02','status.json'),failedStatus=JSON.parse(fs.readFileSync(failedPart));
 failedStatus.status='failed';failedStatus.review.verdict=null;fs.writeFileSync(failedPart,JSON.stringify(failedStatus));
 const failedPlan=JSON.parse(fs.readFileSync(failedIndex));failedPlan.status='failed';failedPlan.review.verdict=null;
 failedPlan.parts[1].status='failed';failedPlan.parts[1].verdict=null;fs.writeFileSync(failedIndex,JSON.stringify(failedPlan));
 const retained=path.join(failedRoot,'part-01','status.json'),retainedHash=linkTo(path.dirname(retained)).statusSha256;
 assert.equal(reviewStopDecision(f.stopInput(),f.options)?.decision,'block','the completed Medium of the failed split is owed');
 const successor=path.join(f.state,'006','review');review(successor,old,{carried:{statusSha256:[retainedHash],files:[retained],high:0,medium:1}});
 recordLegacyResolution(path.dirname(f.state),[retainedHash],loadReviewStatus([successor]),undefined,{branch:identity.branch,targetHead:old,scopeBase:start,committedOnly:true});
 assert.equal(openChain(f.wt,{head,base:start}),null);
 assert.equal(reviewStopDecision(f.stopInput(),f.options),null,'a verified complete replacement settles the failed split before the light verdict');
 fs.rmSync(path.join(f.state,'005'),{recursive:true});fs.rmSync(path.join(f.state,'006'),{recursive:true});
 fs.rmSync(path.join(f.state,LIGHT_FILE));
 // (astra C-M3) A split review of HEAD: one part of two is not a review of the change; both are.
 const root=split('002',head,[Z,Z]);
 const index=JSON.parse(fs.readFileSync(path.join(root,'split.json'),'utf8'));
 fs.writeFileSync(path.join(root,'split.json'),JSON.stringify({...index,parts:index.parts.slice(0,1)}));
 assert.equal(reviewStopDecision(f.stopInput(),f.options).decision,'block','one part of a split review');
 split('002',head,[Z,Z],{indexOf:()=>1});
 assert.equal(reviewStopDecision(f.stopInput(),f.options).decision,'block','a part given twice and one missing');
 split('002',head,[Z,Z]);
 assert.equal(reviewStopDecision(f.stopInput(),f.options),null,'the parts cover the change');
},{mayskip:false}));

Then(...nodeTest('review stop: no permission is told apart from a skipped review; nothing of the conversation exempts a stop',undefined,t=>{
 const f=reviewFixture(t),head=f.commit();
 fs.mkdirSync(f.state,{recursive:true});
 // No permission: the launch failed for a cause that running it again does not fix.
 for(const cause of ['authentication','unsupported-version','host-not-found','permission-profile']){
  fs.writeFileSync(path.join(f.state,FAILED_FILE),JSON.stringify({head,cause}));
  assert.equal(reviewStopDecision(f.stopInput(),f.options),null,cause);
 }
 for(const [why,record] of [['a cause the parent can act on',{head,cause:'timeout'}],['a failure of another HEAD',{head:'0'.repeat(40),cause:'authentication'}]]){
  fs.writeFileSync(path.join(f.state,FAILED_FILE),JSON.stringify(record));
  assert.equal(reviewStopDecision(f.stopInput(),f.options).decision,'block',why);
 }
 fs.rmSync(path.join(f.state,FAILED_FILE));
 // (astra A-H7, B-H5, C-M3) What the conversation holds is not evidence. Each of these exempted the stop before.
 const call=(command,result)=>[{type:'assistant',message:{content:[{type:'tool_use',id:'t1',name:'Bash',input:{command}}]}},{type:'user',message:{content:[{type:'tool_result',tool_use_id:'t1',...result}]},toolUseResult:{}}];
 const prompt=text=>[{type:'user',origin:{kind:'human'},message:{content:text}}];
 const out=path.join(f.root,'hs');fs.mkdirSync(out);
 fs.writeFileSync(path.join(out,'status.json'),JSON.stringify({schema:'asc-host-session/v1',status:'completed',targetHead:head,review:{verdict:{high:0,medium:0,low:1}}}));
 const cases=[['the user asks not to skip the review',prompt('独立レビューは省略しないでください')],['the same, another wording',prompt('レビューなしで終わらないでください')],['in English',prompt('do not skip the review')],
  ['a ban quoted as a rule',prompt('レビューしないで終えることは禁止')],['a ban in plain words (one more turn; the reason says to end as it is)',prompt('この変更はレビュー不要です。')],
  ['a failing test whose name holds "permission"',call(`node /pkg/bin/asc-v05.mjs review-run ${f.wt}`,{is_error:true,content:'✖ permission denied for guest (1ms)\nFAIL permission.test.js'})],
  ['a light line of this HEAD inside a log that was read',call('cat old.log',{is_error:false,content:`ASC risk-check: path=light head=${head.slice(0,9)} digest=abc — 独立レビューは省ける。`})],
  ['the path of a status.json that is not evidence, in any output',call('ls',{is_error:false,content:`ASC host-session: completed result=${out}/result.txt status=${out}/status.json`})]];
 for(const [why,records] of cases)assert.equal(reviewStopDecision(f.stopInput({transcript_path:f.transcript(records)}),f.options).decision,'block',why);
},{mayskip:false}));

Then(...nodeTest('review stop: the hook entry prints the block, keeps the filing stop apart, and the registered command starts Node only where an origin record is',undefined,async t=>{
 const f=reviewFixture(t);f.commit();
 const run=async(input,options={})=>{let out='';process.exitCode=undefined;await runDelegationStopHook(Readable.from([Buffer.from(JSON.stringify(input))]),{write:s=>{out+=s;},env:BLOCK,stateDir:freshState(),...options});return out;};
 const printed=JSON.parse(await run(f.stopInput(),{reviewStop:input=>reviewStopDecision(input,f.options)}));
 assert.equal(printed.decision,'block');assert.match(printed.reason,/review-run/);
 // ASC_DELEGATION_STOP=0 turns off the filing part only; a throwing review check fails open.
 assert.match(await run(f.stopInput(),{env:{ASC_DELEGATION_STOP:'0'},reviewStop:input=>reviewStopDecision(input,f.options)}),/review-run/);
 assert.equal(await run(f.stopInput(),{reviewStop:()=>{throw Error('boom');}}),'');
 // (CodeRabbit on 16956f325) Both stops hold: one block carries both reasons (the second stop passes both, so a reason
 // left for it would never arrive). A throwing check drops only its own reason.
 const filing={decision:'block',reason:'FILING-REASON'};
 const both=JSON.parse(await run(f.stopInput(),{reviewStop:input=>reviewStopDecision(input,f.options),filingStop:()=>filing}));
 assert.equal(both.decision,'block');assert.match(both.reason,/review-run[\s\S]*\n\nFILING-REASON$/);
 assert.equal(JSON.parse(await run(f.stopInput(),{reviewStop:()=>{throw Error('boom');},filingStop:()=>filing})).reason,'FILING-REASON');
 assert.match(JSON.parse(await run(f.stopInput(),{reviewStop:input=>reviewStopDecision(input,f.options),filingStop:()=>{throw Error('boom');}})).reason,/review-run/);
 assert.equal(await run(f.stopInput({stop_hook_active:true}),{reviewStop:input=>reviewStopDecision(input,f.options)}),'','the second stop passes');
 // The registered command: without filing words Node starts only when the repository has an origin record.
 assert.notEqual(DELEGATION_STOP_HOOK_COMMAND,LEGACY_DELEGATION_STOP_HOOK_COMMAND);
 assert.equal(JSON.stringify(SETTINGS_HOOKS.delegationStopHook.legacy[0]().hooks[0].command),JSON.stringify(LEGACY_DELEGATION_STOP_HOOK_COMMAND),'an adopted entry of the earlier command is offered the update');
},{mayskip:false}));

// (astra B-M5) The registered command is a POSIX shell line: this part runs /bin/sh and is skipped on Windows.
Then(...nodeTest('review stop: the registered command starts Node only where an origin record is (POSIX shell)',{skip:process.platform==='win32'},async t=>{
 const f=reviewFixture(t);f.commit();
 const bin=path.join(f.root,'bin');fs.mkdirSync(bin);const mark=path.join(f.root,'node-started');
 fs.writeFileSync(path.join(bin,'node'),`#!/bin/sh\ncat >/dev/null\necho started >> ${JSON.stringify(mark)}\n`,{mode:0o755});
 const shell=(projectDir,input,env={})=>{fs.rmSync(mark,{force:true});const r=spawnSync('/bin/sh',['-c',DELEGATION_STOP_HOOK_COMMAND],{input:JSON.stringify(input),encoding:'utf8',env:{PATH:`${bin}:/usr/bin:/bin`,CLAUDE_PROJECT_DIR:projectDir,...BLOCK,...env}});assert.equal(r.status,0,r.stderr);return fs.existsSync(mark);};
 assert.equal(shell(f.repo,f.stopInput()),true,'an ordinary answer in a repository with an origin record starts Node');
 assert.equal(shell(f.repo,f.stopInput({stop_hook_active:true})),false,'not on the second stop');
 assert.equal(shell(f.repo,f.stopInput(),{ASC_REVIEW_STOP:'0'}),false,'the switch');
 assert.equal(shell(f.repo,f.stopInput({last_assistant_message:'起票するかは決めていません。'}),{ASC_REVIEW_STOP:'0'}),true,'the filing words still start it');
 assert.equal(shell(f.repo,f.stopInput({last_assistant_message:'起票するかは決めていません。'}),{ASC_DELEGATION_STOP:'0',ASC_REVIEW_STOP:'0'}),false);
 const plain=path.join(f.root,'plain');fs.mkdirSync(plain);
 assert.equal(shell(plain,f.stopInput()),false,'no origin record: the shell alone, as before');
 // (CodeRabbit on 16956f325) A project directory that is itself a linked worktree (.git is a file): the records are
 // under the common Git directory, which the shell reads from the gitdir line.
 assert.equal(shell(f.wt,f.stopInput()),true,'a linked worktree of a repository with an origin record');
 const separate=reviewFixture(t,{separate:true});separate.commit();assert.equal(shell(separate.repo,separate.stopInput()),true,'a separate common Git directory ends in whitespace');
 const separateReference=path.join(separate.repo,'.git');fs.writeFileSync(separateReference,fs.readFileSync(separateReference,'utf8').replace(/\r?\n$/,'\r\n'));
 assert.equal(shell(separate.repo,separate.stopInput()),true,'the same separate reference with CRLF');
 const bare=path.join(f.root,'bare');fs.mkdirSync(bare);f.g(bare,'init','-q','-b','main');fs.writeFileSync(path.join(bare,'a'),'a');f.g(bare,'add','.');f.g(bare,'commit','-qm','a');
 const linked=path.join(f.root,'linked');f.g(bare,'worktree','add','-q','-b','x',linked,'main');
 assert.equal(shell(bare,f.stopInput()),false,'a main checkout whose worktrees have no origin record');
 assert.equal(shell(linked,f.stopInput()),false,'a linked worktree of that repository');
 // A relative gitdir line (git worktree add --relative-paths) is read from the worktree.
 fs.writeFileSync(path.join(f.wt,'.git'),`gitdir: ${path.relative(f.wt,path.join(f.repo,'.git','worktrees','w1'))}\n`);
 assert.equal(shell(f.wt,f.stopInput()),true,'a relative gitdir line');
 // (CodeRabbit 2nd) Git for Windows writes a drive-letter path (gitdir: C:/…): absolute, not under the project. Here the
 // shell runs in a directory where `C:/r` names the repository, so the line is read as that path or not at all.
 const drive=path.join(f.root,'drive');fs.mkdirSync(path.join(drive,'C:'),{recursive:true});fs.symlinkSync(f.repo,path.join(drive,'C:','r'));
 const win=path.join(f.root,'win');fs.mkdirSync(win);fs.writeFileSync(path.join(win,'.git'),'gitdir: C:/r/.git/worktrees/w1\n');
 fs.rmSync(mark,{force:true});
 const r=spawnSync('/bin/sh',['-c',DELEGATION_STOP_HOOK_COMMAND],{cwd:drive,input:JSON.stringify(f.stopInput()),encoding:'utf8',env:{PATH:`${bin}:/usr/bin:/bin`,CLAUDE_PROJECT_DIR:win,...BLOCK}});
 assert.equal(r.status,0,r.stderr);assert.equal(fs.existsSync(mark),true,'a drive-letter gitdir line');
},{mayskip:true}));

// (PR #2313 initial review part-01 L1) The help says what the hook and host-session do now: the Stop hook stops on a
// commit left without a review (ASC_REVIEW_STOP switches it off) beside the filing stop, and host-session takes
// --expect-head and --expect-clean.
Then(...nodeTest('the help names the review stop of the Stop hook and the --expect-head / --expect-clean of host-session',undefined,()=>{
 const cli=path.join(__origDirname,'..','bin','asc-v05.mjs');
 const help=(...a)=>spawnSync(process.execPath,[cli,...a],{encoding:'utf8'}).stdout;
 const all=help('--help'),block=all.slice(all.indexOf('  delegation-stop --hook'),all.indexOf('  prompt-context --hook'));
 assert.match(block,/独立レビューもlightの判定も無いcommit/);assert.match(block,/ASC_REVIEW_STOP=0/);
 // #2681: project-assets no longer registers the Stop hook, so only the delegation-stop help names the switch.
 assert.match(help('delegation-stop','--help'),/ASC_REVIEW_STOP=0/);
 const hs=help('host-session','--help');assert.match(hs,/--expect-head/);assert.match(hs,/--expect-clean/);
},{mayskip:false}));

// --- #2380 D1・D2: a goal continuation (Codex) or auto-continue (Claude Code) starts a new turn with
// stop_hook_active=false, so a block "once" per stop_hook_active blocked every turn while the condition held. The block is
// now once per session and condition (a marker under the hooks' state directory), kept across compaction.
const codexStop=(message,extra={})=>({session_id:'019b-codex-thread',turn_id:`turn-${Math.random().toString(16).slice(2)}`,transcript_path:null,cwd:'/w/app',hook_event_name:'Stop',model:'gpt',permission_mode:'default',stop_hook_active:false,last_assistant_message:message,...extra});
const entry=async(input,options)=>{let out='';process.exitCode=undefined;await runDelegationStopHook(Readable.from([Buffer.from(JSON.stringify(input))]),{write:s=>{out+=s;},env:BLOCK,...options});return out?JSON.parse(out):null;};

Then(...nodeTest('#2380 D1: consecutive Codex-shaped turns of one session (new turn_id, stop_hook_active=false) are blocked once for the same record',undefined,async t=>{
 const stateDir=tempDir('asc-stop-once-');t.after(()=>fs.rmSync(stateDir,{recursive:true,force:true}));
 let checks=0;const options={stateDir,filingStop:(input,o)=>stopDecision(input,{...fakes().options,...o,check:()=>{checks++;return authorized;}}),reviewStop:()=>null};
 assert.equal((await entry(codexStop(TRIAL),options))?.decision,'block','the first turn');
 for(let i=0;i<4;i++)assert.equal(await entry(codexStop(TRIAL),options),null,`turn ${i+2}: the same session and record`);
 assert.equal(checks,1,'a repeated turn does not run delegation-check (fetch and gh) again');
 // A changed record blocks again, once; another session blocks once.
 const changed={...options,filingStop:(input,o)=>stopDecision(input,{...fakes({record:`${RECORD}\n- 追記`}).options,...o,check:()=>authorized})};
 assert.equal((await entry(codexStop(TRIAL),changed))?.decision,'block','a changed record');
 assert.equal(await entry(codexStop(TRIAL),changed),null);
 assert.equal((await entry(codexStop(TRIAL,{session_id:'019b-other'}),options))?.decision,'block','another session');
 assert.equal(await entry(codexStop(TRIAL,{session_id:'019b-other'}),options),null);
 // (independent review r0-Q1) The same record bytes in another repository of the same session: blocked once there too.
 const otherRepo=(input,o)=>{const f=fakes();return stopDecision(input,{...f.options,...o,check:()=>authorized,git:(cwd,args)=>args[0]==='rev-parse'?{status:0,stdout:'/elsewhere/.git\n'}:f.options.git(cwd,args)});};
 assert.equal((await entry(codexStop(TRIAL),{...options,filingStop:otherRepo}))?.decision,'block','another repository');
 assert.equal(await entry(codexStop(TRIAL),{...options,filingStop:otherRepo}),null);
 // No session id: the block cannot be kept to once, so the stop happens (fail open).
 assert.equal(await entry(codexStop(TRIAL,{session_id:undefined}),options),null,'no session id');
 assert.equal(await entry(codexStop(TRIAL,{session_id:'../x'}),options),null,'an unusable session id');
 // A compaction forgets the given sections, not the stops (the reported loop had compaction turns).
 forgetGiven('019b-codex-thread',{stateDir});
 assert.equal(await entry(codexStop(TRIAL),options),null,'after compaction');
 // A store that cannot be written: no block (a block that cannot be recorded is the loop).
 const file=path.join(stateDir,'not-a-dir');fs.writeFileSync(file,'x');
 assert.equal(await entry(codexStop(TRIAL,{session_id:'019b-third'}),{...options,stateDir:file}),null,'unwritable store');
},{mayskip:false}));

Then(...nodeTest('#2380 D1: the review stop is once per session and worktree HEAD; a new HEAD blocks again once',undefined,async t=>{
 const f=reviewFixture(t);f.commit();
 const stateDir=tempDir('asc-stop-once-');t.after(()=>fs.rmSync(stateDir,{recursive:true,force:true}));
 const options={stateDir,reviewStop:(input,o)=>reviewStopDecision(input,{...f.options,...o}),filingStop:()=>null};
 const input=()=>f.stopInput({turn_id:`t-${Math.random()}`});
 assert.match((await entry(input(),options))?.reason??'',/review-run/);
 assert.equal(await entry(input(),options),null,'the next turn of the same session and HEAD');
 f.commit();
 assert.match((await entry(input(),options))?.reason??'',/review-run/,'a new HEAD');
 assert.equal(await entry(input(),options),null);
},{mayskip:false}));

Then(...nodeTest('#2380 (review Q1): with more than 3 unreviewed worktrees, only the named ones are marked; the rest block on the next stop',undefined,async t=>{
 const f=reviewFixture(t);f.commit();
 const wts=[f.wt];
 for(const n of [2,3,4,5]){
  const wt=path.join(f.repo,'.worktrees',`w${n}`);f.g(f.repo,'worktree','add','-q','-b',`fix/${n}-x`,wt,'main');
  recordOrigin(wt,{base:'main',issue:n,sessionId:f.sid,now:1000});
  fs.appendFileSync(path.join(wt,'a.txt'),`${n}\n`);f.g(wt,'add','.');f.g(wt,'commit','-qm','change');wts.push(wt);
 }
 const stateDir=tempDir('asc-stop-many-');t.after(()=>fs.rmSync(stateDir,{recursive:true,force:true}));
 const options={stateDir,reviewStop:(input,o)=>reviewStopDecision(input,{...f.options,...o}),filingStop:()=>null};
 const input=()=>f.stopInput({turn_id:`t-${Math.random()}`});
 const named=reason=>wts.filter(w=>reason.includes(`review-run ${shellArg(w)} `));
 const first=(await entry(input(),options))?.reason??'';
 assert.equal(named(first).length,3,first);
 const second=(await entry(input(),options))?.reason??'';
 assert.equal(named(second).length,2,second);
 assert.deepEqual([...named(first),...named(second)].sort(),[...wts].sort(),'every worktree is named once');
 assert.equal(await entry(input(),options),null,'all named: no more blocks');
},{mayskip:false}));

Then(...nodeTest('#2380 D2: stop_hook_active given as the string "true" is the second stop too',undefined,()=>{
 assert.equal(stopDecision(stop(TRIAL,{stop_hook_active:'true'}),fakes().options),null);
 assert.equal(stopDecision(stop(TRIAL,{stop_hook_active:'false'}),fakes().options)?.decision,'block');
},{mayskip:false}));

Then(...nodeTest('#2380: the reasons do not tell the Agent to end: it goes on with remaining work, and they say the block is once per session and condition',undefined,()=>{
 const d=stopDecision(stop(TRIAL),fakes().options);
 assert.ok(!d.reason.includes('そのまま終える'),d.reason);
 assert.match(d.reason,/起票せず作業を続ける（無ければ終える）/);
 assert.match(d.reason,/同じ条件では再び示さない/);
},{mayskip:false}));

// #2778 (review 005 M1, L1): through reviewStopDecision (unreviewedHead: the base from reviewBase, the newest run), a
// committed fix of the small-code tier after one first review with a Medium asks for no re-check, also after a clean
// merge of the base; a merge Git does not reproduce (edited after the merge) or of a branch not on the base still blocks.
Then(...nodeTest('#2778: the Stop hook takes the small-code fix and a clean base merge after it, and blocks an edited merge',undefined,t=>{
 const CODE='lib/calc.mjs',RESULT=['## ASC findings','- M1 add ignores strings','```asc-findings',
  JSON.stringify([{id:'M1',severity:'Medium',basis:'requirement',where:`${CODE}:1`,counterexample:"add('1',2) -> 3",expressible:'test',sameKind:[]}]),'```','ASC-REVIEW high=0 medium=1 low=0',''].join('\n');
 const write=(dir,file,text,message)=>{fs.mkdirSync(path.dirname(path.join(dir,file)),{recursive:true});fs.writeFileSync(path.join(dir,file),text);f.g(dir,'add','.');f.g(dir,'commit','-qm',message);return f.g(dir,'rev-parse','HEAD');};
 const f=reviewFixture(t),start=f.g(f.wt,'merge-base','main','HEAD');
 const reviewed=write(f.wt,CODE,'export const add=(a,b)=>a+b;\n','add');
 const identity={branch:'fix/1-x',gitDir:path.dirname(f.state),gitCommonDir:path.join(f.repo,'.git'),targetDirectory:f.wt};
 evidence(path.join(f.state,'001','review'),reviewed,{verdict:{high:0,medium:1,low:0},result:RESULT,diff:{mergeBase:start},identity});
 assert.equal(reviewStopDecision(f.stopInput(),f.options),null,'the reviewed HEAD');
 const fixed=write(f.wt,CODE,'export const add=(a,b)=>Number(a)+Number(b);\n','fix M1');
 assert.equal(reviewStopDecision(f.stopInput(),f.options),null,'the committed small-code fix');
 // (CodeRabbit on 682f6ccc2) A newer review record that cannot be read is not replaced by the older first review: it blocks.
 const broken=path.join(f.state,'002','review');fs.mkdirSync(broken,{recursive:true});fs.writeFileSync(path.join(broken,'status.json'),'{');
 assert.equal(reviewStopDecision(f.stopInput(),f.options)?.decision,'block','a newer unreadable review record');
 fs.rmSync(path.join(f.state,'002'),{recursive:true,force:true});
 assert.equal(reviewStopDecision(f.stopInput(),f.options),null,'the record removed: taken again');
 // A clean merge of the base after the fix.
 write(f.repo,'lib/other.mjs','export const other=1;\n','base moves');
 f.g(f.wt,'merge','-q','--no-edit','main');
 assert.equal(reviewStopDecision(f.stopInput(),f.options),null,'a clean merge of the base');
 // The same merge edited by hand (its tree differs from Git's automatic merge): a re-check is asked for.
 fs.appendFileSync(path.join(f.wt,CODE),'export const sub=(a,b)=>a-b;\n');f.g(f.wt,'add','.');f.g(f.wt,'commit','-q','--amend','--no-edit');
 assert.equal(f.g(f.wt,'rev-list','--parents','-n','1','HEAD').split(' ').length,3,'still a merge');
 assert.equal(reviewStopDecision(f.stopInput(),f.options)?.decision,'block','an edited merge');
 // A conflicting merge resolved by hand: blocks.
 f.g(f.wt,'reset','-q','--hard',fixed);
 write(f.repo,CODE,'export const add=(a,b)=>+a + +b;\n','base edits the same line');
 const conflict=spawnSync('git',['-C',f.wt,'-c','user.name=t','-c','user.email=t@example.invalid','merge','-q','--no-edit','main'],{encoding:'utf8'});
 assert.notEqual(conflict.status,0,'the merge conflicts');
 fs.writeFileSync(path.join(f.wt,CODE),'export const add=(a,b)=>Number(a)+Number(b);\n');f.g(f.wt,'add','.');f.g(f.wt,'commit','-q','--no-edit');
 assert.equal(reviewStopDecision(f.stopInput(),f.options)?.decision,'block','a conflicting merge resolved by hand');
 // A merge of a branch that is not on the base: blocks.
 f.g(f.wt,'reset','-q','--hard',fixed);f.g(f.wt,'checkout','-q','-b','side',reviewed);write(f.wt,'lib/side.mjs','export const s=1;\n','side');
 f.g(f.wt,'checkout','-q','fix/1-x');f.g(f.wt,'merge','-q','--no-edit','side');
 assert.equal(reviewStopDecision(f.stopInput(),f.options)?.decision,'block','a merge of a branch not on the base');
},{mayskip:false}));
