/**
 * #2380 D3: the Codex adapter decides from the Stop input whether delegation-stop could block before it starts
 * `asc-v05.mjs delegation-stop --hook` (stopMayBlock of src/codex-hook.mjs). It must skip only stops that no decision can block:
 * every case the filing decision or the review decision blocks is held to reach delegation-stop.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {Readable} from 'node:stream';
import {fileURLToPath} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';
import {stopDecision,reviewStopDecision} from '../src/delegation-stop.mjs';
import {recordOrigin} from '../src/review-run.mjs';
import {switchedOff} from '../src/external-change-guard.mjs';
import {runCodexHook,stopMayBlock,commonGitDir,FILING_CANDIDATE} from '../src/codex-hook.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const RECORD=['# 委任の記録','','付与者: owner／付与の日時: 2026-12-04T10:00:00+09:00／範囲: このrepository','',
 '- Issueの起票（聞かずに行う）: 作業中に見つけた、そのPRで直せない実在の不具合。'].join('\n');
const authorized={verdict:'AUTHORIZED',host:'github.com',repo:'example-org/sample',commit:'a'.repeat(40),lines:[{text:'Issueの起票: 「作業中に見つけた、そのPRで直せない実在の不具合。」',problems:[]}]};
const filing={env:{},now:()=>Date.parse('2026-12-06T10:00:00+09:00'),git:()=>({status:0,stdout:RECORD}),check:()=>authorized};
const stop=(message,extra={})=>({hook_event_name:'Stop',session_id:'019b-codex',turn_id:'t1',cwd:'/',transcript_path:null,stop_hook_active:false,last_assistant_message:message,...extra});

test('every answer the filing decision blocks reaches delegation-stop; ordinary answers are skipped',()=>{
 const blocked=['このIssue #2の範囲外の不具合ですが、起票するかどうかは決めていないので、希望があれば伝えてください。','この不具合はIssue化していません。',
  '別のIssueを立てるか決めてください。','別の Issue を立てるか決めてください。','Issue 化しますか。','ISSUEを作成しますか','依頼の範囲外なので起票しません。',
  "I haven't opened an issue; tell me if I should file an issue.",'I did not file an issue for this.','Should I open an issue?','Shall I raise a new issue?','CREATE AN ISSUE?'];
 for(const message of blocked){
  assert.equal(stopDecision(stop(message),filing)?.decision,'block',`fixture: ${message}`);
  assert.equal(stopMayBlock(stop(message),{env:{}}),true,message);
 }
 // A generated corpus: wherever the filing decision blocks, the pre-filter lets it through.
 const parts=['起票','issue化','Issue を','issue を立て','issueを作','file an issue','open a issue','create an new issue','raise a new issue','issue','an','新しい','#12','https://github.com/o/r/issues/3','秘密'];
 for(const a of parts)for(const b of parts){
  const message=`${a} ${b}`;
  if(stopDecision(stop(message),filing))assert.equal(stopMayBlock(stop(message),{env:{}}),true,message);
 }
 for(const message of ['完了しました。','テストを直し、全件成功を確かめました。','このIssue #2の作業を終えました。open issuesは0件です。',''])
  assert.equal(stopMayBlock(stop(message),{env:{}}),false,message);
 assert.ok(FILING_CANDIDATE.test('data issue'),'as the shell words, "a issue" is matched anywhere');
});

test('the Host\'s second stop, the switches and a missing message or session id are skipped',()=>{
 const message='起票するか決めてください。';
 assert.equal(stopMayBlock(stop(message,{stop_hook_active:true}),{env:{}}),false);
 for(const v of ['0','off','FALSE','no'])assert.equal(stopMayBlock(stop(message),{env:{ASC_DELEGATION_STOP:v,ASC_REVIEW_STOP:v}}),false,v);
 assert.equal(stopMayBlock(stop(message),{env:{ASC_REVIEW_STOP:'0'}}),true,'the filing part alone still runs');
 assert.equal(stopMayBlock(stop(undefined),{env:{}}),false);
 assert.equal(stopMayBlock(stop('完了',{session_id:''}),{env:{}}),false);
 assert.equal(stopMayBlock(null,{env:{}}),true,'not an object: let delegation-stop decide');
 // The pre-filter's switch is switchedOff of the hooks.
 for(const v of [undefined,'','0','off','OFF','false','No','1','on','true','yes',' 0','offf'])
  assert.equal(stopMayBlock(stop('起票しますか'),{env:{ASC_DELEGATION_STOP:v,ASC_REVIEW_STOP:'0'}}),!switchedOff(v),String(v));
});

function repoFixture(t,{separate=false,relative=false}={}){
 const root=tempDir('asc-stop-prefilter-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');fs.mkdirSync(repo);
 const g=(dir,...a)=>{const r=spawnSync('git',['-C',dir,'-c','user.name=t','-c','user.email=t@example.invalid','-c','commit.gpgsign=false',...a],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 g(repo,'init','-q','-b','main',...(separate?['--separate-git-dir',path.join(root,'git admin ')]:[]));fs.writeFileSync(path.join(repo,'a.txt'),'a\n');fs.mkdirSync(path.join(repo,'sub'));fs.writeFileSync(path.join(repo,'sub','b.txt'),'b\n');g(repo,'add','.');g(repo,'commit','-qm','base');
 const wt=path.join(repo,'.worktrees','w1');g(repo,...(relative?['-c','worktree.useRelativePaths=true']:[]),'worktree','add','-q','-b','fix/1-x',wt,'main');
 return {root,repo,wt,g};
}

test('every stop the review decision blocks reaches delegation-stop, from any directory of the repository',t=>{
 for(const shape of [{},{separate:true},{relative:true}]){
  const f=repoFixture(t,shape),sid='019b-codex';
  const input=cwd=>stop('完了しました。',{session_id:sid,cwd});
  // No origin record in the repository: no review block is possible.
  assert.equal(reviewStopDecision(input(f.wt),{env:{}}),null);
  for(const cwd of [f.repo,f.wt,path.join(f.wt,'sub')])assert.equal(stopMayBlock(input(cwd),{env:{}}),false,`${JSON.stringify(shape)} ${cwd}`);
  recordOrigin(f.wt,{base:'main',issue:1,sessionId:sid,now:1000});
  fs.appendFileSync(path.join(f.wt,'a.txt'),'b\n');f.g(f.wt,'add','.');f.g(f.wt,'commit','-qm','change');
  for(const cwd of [f.repo,f.wt,path.join(f.wt,'sub'),path.join(f.repo,'sub')]){
   assert.equal(reviewStopDecision(input(cwd),{env:{},cli:'/pkg/bin/asc-v05.mjs'})?.decision,'block',`fixture ${cwd}`);
   assert.equal(stopMayBlock(input(cwd),{env:{}}),true,`${JSON.stringify(shape)} ${cwd}`);
  }
  // (review r0-Q1) A cwd through a symbolic link is judged from the real path, as Git does.
  const link=path.join(f.root,'link');fs.symlinkSync(path.join(f.wt,'sub'),link);
  assert.equal(reviewStopDecision(input(link),{env:{},cli:'/pkg/bin/asc-v05.mjs'})?.decision,'block');
  assert.equal(stopMayBlock(input(link),{env:{}}),true,`${JSON.stringify(shape)} symbolic link`);
  assert.equal(stopMayBlock(input(path.join(f.root,'missing')),{env:{}}),true,'a cwd that cannot be resolved');
  assert.equal(stopMayBlock(input(f.wt),{env:{ASC_REVIEW_STOP:'off'}}),false);
  // (A separate Git directory here ends in a space: only the newline of Git's answer is cut.)
  const answer=spawnSync('git',['-C',f.wt,'rev-parse','--path-format=absolute','--git-common-dir'],{encoding:'utf8'}).stdout.replace(/\n$/,'');
  assert.equal(commonGitDir(f.wt),fs.realpathSync(answer));
 }
 // Outside any repository: nothing to review.
 const outside=tempDir('asc-stop-outside-');t.after(()=>fs.rmSync(outside,{recursive:true,force:true}));
 assert.equal(commonGitDir(outside)===null||!fs.existsSync(path.join(commonGitDir(outside),'worktrees')),true);
});

test('what the pre-filter cannot read for certain reaches delegation-stop',t=>{
 const root=tempDir('asc-stop-unreadable-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const input=stop('完了しました。',{cwd:root});
 fs.writeFileSync(path.join(root,'.git'),'not a gitdir line\n');
 assert.equal(stopMayBlock(input,{env:{}}),true,'an unreadable .git file');
 fs.rmSync(path.join(root,'.git'));
 assert.equal(stopMayBlock(input,{env:{GIT_DIR:'/elsewhere/.git'}}),true,'Git directory variables');
 assert.equal(stopMayBlock(input,{env:{GIT_COMMON_DIR:'/elsewhere/.git'}}),true);
 // An empty .git directory is passed over (Git looks further up), as a .git file with CRLF is read.
 fs.mkdirSync(path.join(root,'w','.git'),{recursive:true});
 const common=path.join(root,'common');fs.mkdirSync(path.join(common,'worktrees','x','asc-review'),{recursive:true});fs.writeFileSync(path.join(common,'HEAD'),'ref: refs/heads/main\n');
 fs.writeFileSync(path.join(common,'worktrees','x','asc-review','origin.json'),'{}');
 fs.writeFileSync(path.join(root,'.git'),`gitdir: common\r\n`);
 assert.equal(commonGitDir(path.join(root,'w')),common);
 assert.equal(stopMayBlock(stop('完了しました。',{cwd:path.join(root,'w')}),{env:{}}),true);
 if(process.platform!=='win32'&&process.getuid?.()!==0){
  fs.chmodSync(path.join(common,'worktrees'),0o000);
  try{assert.equal(stopMayBlock(input,{env:{}}),true,'an unreadable worktrees directory');}finally{fs.chmodSync(path.join(common,'worktrees'),0o755);}
 }
});

test('the Codex adapter starts delegation-stop only for a stop that may block',async()=>{
 const run=async(kind,input)=>{const calls=[];let out='';
  await runCodexHook(kind,Readable.from([Buffer.from(JSON.stringify(input))]),s=>out+=s,{env:{},spawn:(args,options)=>{calls.push({args,options});return {status:0,stdout:'{"decision":"block","reason":"r"}\n'};}});
  return {calls,out};};
 const ordinary=await run('delegation-stop',stop('完了しました。'));
 assert.deepEqual([ordinary.calls.length,ordinary.out],[0,'']);
 assert.equal((await run('delegation-stop',stop('起票しますか',{stop_hook_active:true}))).calls.length,0);
 const candidate=await run('delegation-stop',stop('起票するかは決めていません。'));
 assert.equal(candidate.calls.length,1);assert.deepEqual(candidate.calls[0].args.slice(1),['delegation-stop','--hook']);
 assert.equal(candidate.out,'{"decision":"block","reason":"r"}\n','the block is passed on as before');
 const prompt=await run('prompt-context',{hook_event_name:'UserPromptSubmit',session_id:'s',prompt:'merge'});
 assert.equal(prompt.calls.length,1,'other hooks are not filtered');
});

test('a real Codex Stop that cannot block runs one Node process; a candidate still runs delegation-stop',{skip:process.platform==='win32'},t=>{
 const root=tempDir('asc-stop-spawns-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const log=path.join(root,'spawns.log'),counter=path.join(root,'count.cjs');
 fs.writeFileSync(counter,`require('fs').appendFileSync(${JSON.stringify(log)},process.argv.slice(1,3).join(' ')+'\\n');`);
 const hook=fileURLToPath(new URL('../src/codex-hook.mjs',import.meta.url));
 const runs=input=>{fs.writeFileSync(log,'');const r=spawnSync(process.execPath,[hook,'delegation-stop'],{cwd:root,input:JSON.stringify(input),encoding:'utf8',env:{...process.env,NODE_OPTIONS:`--require ${JSON.stringify(counter)}`,ASC_DELEGATION_STOP:'',ASC_REVIEW_STOP:''}});
  assert.equal(r.status,0,r.stderr);return fs.readFileSync(log,'utf8').trim().split('\n').filter(Boolean);};
 assert.equal(runs(stop('完了しました。',{cwd:root})).length,1,'codex-hook.mjs only');
 const candidate=runs(stop('起票するかは決めていません。',{cwd:root}));
 assert.equal(candidate.length,2);assert.match(candidate[1],/asc-v05\.mjs delegation-stop$/);
});

test('commonGitDir finds what Git finds: a bare repository, past a .git with only HEAD, and a commondir ending in a space (CodeRabbit on #2385)',{skip:process.platform==='win32'},t=>{
 const root=fs.realpathSync(tempDir('asc-common-dir-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=dir=>{fs.mkdirSync(path.join(dir,'objects'),{recursive:true});fs.mkdirSync(path.join(dir,'refs'),{recursive:true});fs.writeFileSync(path.join(dir,'HEAD'),'ref: refs/heads/main\n');return dir;};
 const bare=repo(path.join(root,'bare.git'));
 assert.equal(commonGitDir(bare),bare,'a bare repository is its own common directory');
 const parent=path.join(root,'parent');repo(path.join(parent,'.git'));
 const inner=path.join(parent,'inner');fs.mkdirSync(path.join(inner,'.git'),{recursive:true});fs.writeFileSync(path.join(inner,'.git','HEAD'),'x\n');
 assert.equal(commonGitDir(inner),path.join(parent,'.git'),'a .git with only HEAD is passed over');
 const spaced=repo(path.join(root,'common '));
 const admin=path.join(spaced,'worktrees','w');fs.mkdirSync(admin,{recursive:true});fs.writeFileSync(path.join(admin,'HEAD'),'x\n');fs.writeFileSync(path.join(admin,'commondir'),`${spaced}\n`);
 const wt=path.join(root,'wt');fs.mkdirSync(wt);fs.writeFileSync(path.join(wt,'.git'),`gitdir: ${admin}\n`);
 assert.equal(commonGitDir(wt),spaced,'the trailing space of the path is kept');
 // (CodeRabbit on #2385, 2nd round) HEAD as Git validates it.
 const invalid=path.join(parent,'invalid');repo(path.join(invalid,'.git'));fs.writeFileSync(path.join(invalid,'.git','HEAD'),'x\n');
 assert.equal(commonGitDir(invalid),path.join(parent,'.git'),'a .git with objects and refs but an invalid HEAD is passed over');
 const linked=path.join(root,'linked');repo(path.join(linked,'.git'));fs.rmSync(path.join(linked,'.git','HEAD'));fs.symlinkSync('refs/heads/missing',path.join(linked,'.git','HEAD'));
 assert.equal(commonGitDir(linked),path.join(linked,'.git'),'a HEAD symbolic link into refs/ is a repository even when the ref is missing');
 const detached=path.join(root,'detached');repo(path.join(detached,'.git'));fs.writeFileSync(path.join(detached,'.git','HEAD'),`${'a'.repeat(40)}\n`);
 assert.equal(commonGitDir(detached),path.join(detached,'.git'),'a detached HEAD is a repository');
 const bareInner=repo(path.join(root,'bare-inner.git'));fs.mkdirSync(path.join(bareInner,'.git'));fs.writeFileSync(path.join(bareInner,'.git','HEAD'),'x\n');
 assert.equal(commonGitDir(bareInner),bareInner,'a bare repository is found past an invalid .git inside it');
});
