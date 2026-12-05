import {tempDir} from './helpers/temp-dir.mjs';
/**
 * The delegation Stop hook (#2125): an answer that leaves an AUTHORIZED filing to the user is stopped once. The decision
 * is tested with injected Git and delegation-check fakes; the registered command is run from a shell in a disposable
 * project (installed by project-assets) whose origin is a GitHub URL rewritten to a local bare repository, with a fake
 * gh on PATH answering the protection reads, so the real delegation-check runs.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
import {Readable} from 'node:stream';
import {stopDecision,stopCheck,runDelegationStopHook} from '../src/delegation-stop.mjs';
import {projectAssets,DELEGATION_STOP_HOOK_COMMAND,EDIT_HOOK_PATH} from '../src/project-assets.mjs';
import {AUTHORIZED_SCOPE,AUTHORIZED_GRANTED,isoWithOffset} from '../src/resume-context.mjs';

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

test('the trial answer is blocked once with the verdict, the record lines, the -R target and the exceptions',()=>{
 const {calls,options}=fakes();
 const d=stopDecision(stop(TRIAL),options);
 assert.equal(d.decision,'block');
 const lines=d.reason.split('\n');
 assert.match(lines[0],/一度だけ止めた。$/);
 assert.match(lines[1],new RegExp(`^delegation-check: AUTHORIZED（github\\.com/example-org/sample、記録のcommit ${SHA}、照会 ${isoWithOffset(Date.parse('2026-12-06T10:00:00+09:00')).replace(/\+/g,'\\+')}）。`));
 assert.equal(lines[2],'・Issueの起票: 「作業中に見つけた、そのPRで直せない実在の不具合。」');
 assert.ok(lines[3].includes('`gh issue create -R github.com/example-org/sample`')&&lines[3].includes(AUTHORIZED_SCOPE)&&lines[3].includes(AUTHORIZED_GRANTED));
 assert.ok(lines[3].includes('例外（会話での取消し・依頼が起票や外部書込みを禁じた・既存Issueと重複・脆弱性や秘密）に当たる、または条件に当たらないなら、起票せずそのまま終える。'));
 assert.ok(lines[3].includes('既に起票したならURLを添えて、利用者がこのturnで起票の要否を尋ねたなら答えて、終える。重複を確かめてから起票し、URLを報告に添える。'));
 assert.ok(Buffer.byteLength(d.reason)<1500,`${Buffer.byteLength(d.reason)} B`);
 assert.deepEqual(calls.git,[['/w/app','cat-file','blob','refs/remotes/origin/HEAD:.agent-skill-chain/project/delegation.md']]);
 assert.deepEqual(calls.check,['/w/app']);
 for(const message of ['この不具合はIssue化していません。','別のIssueを立てるか決めてください。','別の Issue を立てるか決めてください。','Issue 化しますか。','依頼の範囲外なので起票しません。必要なら伝えてください。','重複は見つかりませんでした。起票するかは決めていません。',"I haven't opened an issue; tell me if I should file an issue.",'I did not file an issue for this; tell me if you want one.','Should I open an issue?'])
  assert.equal(stopDecision(stop(message),fakes().options)?.decision,'block',message);
});

test('the reason shows at most two record lines, each cut, so it stays bounded',()=>{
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
});

test('each pass condition lets the stop happen, before Git or the check where it can',()=>{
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
});

test('the hook entry fails open: an exception, a bad input or the switch print nothing and exit 0',async()=>{
 const run=async(raw,options)=>{let out='';process.exitCode=undefined;await runDelegationStopHook(Readable.from([Buffer.from(raw)]),{write:s=>{out+=s;},env:{},...options});return {out,code:process.exitCode};};
 assert.deepEqual(await run(JSON.stringify(stop(TRIAL)),{check:()=>{throw Error('boom');}}),{out:'',code:0},'a throwing check');
 assert.deepEqual(await run('{not json',{check:()=>authorized}),{out:'',code:0});
 assert.deepEqual(await run(JSON.stringify(stop(TRIAL)),{env:{ASC_DELEGATION_STOP:'0'},check:()=>authorized}),{out:'',code:0});
 // The bounded check: under a second left it throws, which the caller turns into no output.
 let now=0;const bounded=stopCheck({started:0,now:()=>now,check:(root,{deadline})=>({root,deadline})});
 assert.deepEqual(bounded('/r'),{root:'/r',deadline:15000});now=24500;assert.throws(()=>bounded('/r'),/no time left/);
});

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
 for(const name of ['v05','skills','src','bin','migration_inspect.mjs','README.md','package.json'])fs.cpSync(name,path.join(pkg,name),{recursive:true});
 projectAssets(work,{packageRoot:pkg,registerClaudeSkill:true,noEditHook:true,noSpecHook:true,noResumeHook:true,noSecretHook:true,noNotifyHook:true,apply:true});
 const command=JSON.parse(fs.readFileSync(path.join(work,EDIT_HOOK_PATH),'utf8')).hooks.Stop[0].hooks[0].command;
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
 const env={...GIT_ENV,PATH:`${bin}:/usr/bin:/bin`,CLAUDE_PROJECT_DIR:work,HOME:root,ASC_DELEGATION_STOP:'1'};
 const run=(input,extra={})=>{const started=process.hrtime.bigint();const r=spawnSync('/bin/sh',['-c',command],{input,encoding:'utf8',timeout:40000,env:{...env,...extra}});return {...r,ms:Number(process.hrtime.bigint()-started)/1e6};};
 return {work,plain,command,head,run,nodeRuns};
}
const measured=[];
const median=list=>[...list].sort((a,b)=>a-b)[Math.floor(list.length/2)];
test.after(()=>{if(measured.length)console.log(`delegation-stop hook (median wall time of 5 runs, output bytes):\n${measured.join('\n')}`);});

test('the registered command: the trial answer is blocked (also JSON-escaped), ordinary answers do not start Node',{skip:process.platform==='win32'},t=>{
 const {work,plain,command,head,run,nodeRuns}=project(t);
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
 measured.push(`(a) ordinary answer: ${median(a).toFixed(1)} ms, 0 B`,`(b) candidate, no record: ${median(b).toFixed(1)} ms, 0 B`,`(c) block (fake gh): ${median(c).toFixed(1)} ms, ${cBytes} B`);
});
