// Moved 1:1 from test/test_delegation_check.mjs by scripts/bdd-codemod.mjs; the feature is test/features/e2e/test_delegation_check.feature.
const __origUrl=new URL('../../test_delegation_check.mjs',import.meta.url).href;
import {tempDir} from '../../helpers/temp-dir.mjs';
import {Then,nodeTest} from '../../support/node-test.mjs';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {spawn,spawnSync,execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {WAIT_BOUND_MS} from '../../helpers/load-bounds.mjs';
// Still running, not only present: kill(pid, 0) also succeeds for an ended process its parent has not reaped (a zombie,
// state Z in ps on Linux and macOS), so a call that waited for the grandchild's end would pass with it (PR #2433 review).
const alive=pid=>{const r=spawnSync('ps',['-o','stat=','-p',String(pid)],{encoding:'utf8'});return r.status===0&&/^[^Z\s]/.test(r.stdout.trim());};
import {delegationCheck,formatDelegationCheck,hookDelegationCheck,defaultGh,defaultGit,HOOK_CHECK_LIMIT,HOOK_BUDGET,filingGrants,grantProblems,githubRepository,originRepository,defaultSshHostname,SSH_NO_ANSWER,branchProtection,scopeCoverage,validIsoOffset,RECORD_PATH} from '../../../src/delegation-check.mjs';
import {AUTHORIZED_SCOPE,AUTHORIZED_GRANTED} from '../../../src/resume-context.mjs';
const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',__origUrl));
const env={...process.env,GIT_AUTHOR_NAME:'t',GIT_AUTHOR_EMAIL:'t@example.invalid',GIT_COMMITTER_NAME:'t',GIT_COMMITTER_EMAIL:'t@example.invalid'};
const URL_='https://github.com/example-org/sample.git';
const RECORD=['# 委任の記録','','付与者: owner／付与の日時: 2026-12-04T10:00:00+09:00／範囲: このrepository','',
 '- merge: 必須CIの全成功が条件。','- Issueの起票（聞かずに行う）: 作業中に見つけた、そのPRで直せない実在の不具合。'].join('\n');

// A clone whose origin is configured as a GitHub URL and rewritten (insteadOf, local config) to a local bare repository,
// so the real fetch runs offline while the configured URL names the GitHub repository.
function repository(t,record=RECORD){
 const root=fs.realpathSync(tempDir('asc-delegation-check-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=(cwd,...args)=>execFileSync('git',['-C',cwd,...args],{encoding:'utf8',env}).trim();
 const seed=path.join(root,'seed'),bare=path.join(root,'remote.git'),work=path.join(root,'work');
 fs.mkdirSync(seed);git(seed,'init','-q','-b','main');
 if(record!==null){fs.mkdirSync(path.join(seed,path.dirname(RECORD_PATH)),{recursive:true});fs.writeFileSync(path.join(seed,RECORD_PATH),record);}
 fs.writeFileSync(path.join(seed,'file'),'x');git(seed,'add','-A');git(seed,'commit','-qm','base');
 execFileSync('git',['clone','-q','--bare',seed,bare],{env});
 fs.mkdirSync(work);git(work,'init','-q','-b','topic');git(work,'remote','add','origin',URL_);git(work,'config',`url.${bare}.insteadOf`,URL_);
 return {root,work,bare,head:git(seed,'rev-parse','HEAD'),git};
}
const json=value=>({status:0,stdout:JSON.stringify(value),stderr:''});
// The reads delegation-check makes, in order: repos/{repo}, branches/{branch}, rules/branches/{branch}, each ruleset
// of a pull_request rule with approvals (rulesets/{id}), and the classic protection when no ruleset settles it.
const NOT_PROTECTED={status:1,stdout:'{"message":"Branch not protected"}',stderr:'gh: Branch not protected (HTTP 404)'};
function fakeGh({protectedBranch=true,sha,defaultBranch='main',rules=[{type:'pull_request',ruleset_id:7,parameters:{required_approving_review_count:1}}],rulesets={7:{id:7,enforcement:'active',current_user_can_bypass:'never'}},classic=NOT_PROTECTED,calls=[]}={}){
 return args=>{
  calls.push(args);const endpoint=args.at(-1);
  if(endpoint==='repos/example-org/sample')return json({full_name:'example-org/sample',default_branch:defaultBranch});
  const ruleset=/\/rulesets\/(\d+)$/.exec(endpoint);
  if(ruleset)return rulesets[ruleset[1]]?json(rulesets[ruleset[1]]):{status:1,stdout:'',stderr:'gh: Not Found (HTTP 404)'};
  if(/\/branches\/main\/protection$/.test(endpoint))return classic;
  if(/\/rules\/branches\/main\?/.test(endpoint))return Array.isArray(rules)?json(rules):rules;
  if(/\/branches\/main$/.test(endpoint))return json({name:'main',protected:protectedBranch,commit:{sha}});
  return {status:1,stdout:'',stderr:'unexpected'};
 };
}

Then(...nodeTest('a protected default branch with a well-formed marked filing line is AUTHORIZED; only the fetched ref is written',undefined,t=>{
 const {work,head,git}=repository(t),calls=[];
 const r=delegationCheck(work,{gh:fakeGh({sha:head,calls})});
 assert.equal(r.verdict,'AUTHORIZED',JSON.stringify(r));
 assert.equal(r.ref,'refs/remotes/origin/main');assert.equal(r.commit,head);assert.equal(r.host,'github.com');assert.equal(r.repo,'example-org/sample');
 const text=formatDelegationCheck(r);
 assert.match(text,/^delegation-check: AUTHORIZED$/m);
 assert.match(text,/^・Issueの起票: 「作業中に見つけた、そのPRで直せない実在の不具合。」（付与者: 「owner」／付与の日時: 「2026-12-04T10:00:00\+09:00」／範囲: 「このrepository」）$/m);
 assert.match(text,/^保護: ruleset 7: pull_requestが必須、承認1件以上、実行者はbypassできない$/m);
 // The next step names where to file and that a revocation in the conversation wins.
 assert.match(text,/^repository: github\.com\/example-org\/sample（既定branch main）$/m);
 // It also says what the filing covers and that it is granted, so the Agent files instead of asking (a real-Host trial).
 assert.ok(text.includes(`起票先はgithub.com/example-org/sampleだけ（ghに\`-R github.com/example-org/sample\`を渡す）。${AUTHORIZED_SCOPE}Hostの設定が確認・拒否する操作はそれに従い、別のcommand・APIで避けない。会話で利用者が取り消していれば使わない。`));
 // The grant comes after the exceptions and is conditional on them; the words are held here, not only by the constants.
 assert.ok(text.includes(`脆弱性・秘密を含む（聞く）場合は起票しない。${AUTHORIZED_GRANTED}この結果は`));
 assert.equal(AUTHORIZED_SCOPE,'「そのPRで直せない」は、今の依頼の範囲を超える変更が要る欠陥を指す（PRの無い作業でも同じ。開いているPRの差分の欠陥でそのPRで直せるものは含まない）。');
 assert.equal(AUTHORIZED_GRANTED,'これらに当たらなければ、この起票は許可済みで入口の規則の「許可のない操作」に当たらず、直すか起票かを聞いて終えない。');
 // The rule's source gives the same scope (skills/asc/references/coordination.md, the delegation record section).
 const rule=fs.readFileSync(new URL('../skills/asc/references/coordination.md',__origUrl),'utf8');
 for(const w of ['今の依頼の範囲を超える変更が要る','PRの無い作業でも同じ','開いているPRの差分の欠陥でそのPRで直せるものは含まない'])assert.ok(rule.includes(w),w);
 assert.ok(Buffer.byteLength(text)<1700,`short output (${Buffer.byteLength(text)} B)`);
 assert.deepEqual(git(work,'for-each-ref','--format=%(refname)').split('\n'),['refs/remotes/origin/main']);
 assert.equal(fs.existsSync(path.join(work,'.git','FETCH_HEAD')),false);
 assert.deepEqual(calls.map(a=>a.at(-1)),['repos/example-org/sample','repos/example-org/sample/branches/main','repos/example-org/sample/rules/branches/main?per_page=100','repos/example-org/sample/rulesets/7']);
 assert.ok(calls.every(a=>a[0]==='api'&&!a.includes('-X')&&!a.includes('--method')),'gh is only read');
 assert.ok(calls.every(a=>a[1]==='--hostname'&&a[2]==='github.com'),'GH_HOST cannot redirect the reads');
},{mayskip:false}));

Then(...nodeTest('a GitHub Enterprise origin keeps its host: the reads go there and the filing command names it in -R',undefined,t=>{
 // gh reads -R owner/repo as its default host (github.com or GH_HOST), so without the host an Issue could be filed on a
 // same-named repository of another host.
 const {work,bare,head,git}=repository(t),ghe='git@ghe.example.com:example-org/sample.git',calls=[];
 git(work,'remote','set-url','origin',ghe);git(work,'config',`url.${bare}.insteadOf`,ghe);
 const r=delegationCheck(work,{gh:fakeGh({sha:head,calls})});
 assert.equal(r.verdict,'AUTHORIZED',JSON.stringify(r));assert.equal(r.host,'ghe.example.com');assert.equal(r.repo,'example-org/sample');
 assert.ok(calls.length&&calls.every(a=>a[1]==='--hostname'&&a[2]==='ghe.example.com'));
 const text=formatDelegationCheck(r);
 assert.match(text,/^repository: ghe\.example\.com\/example-org\/sample（既定branch main）$/m);
 assert.match(text,/起票先はghe\.example\.com\/example-org\/sampleだけ（ghに`-R ghe\.example\.com\/example-org\/sample`を渡す）。/);
 assert.doesNotMatch(text,/-R example-org/);
},{mayskip:false}));

Then(...nodeTest('the hook check gets at most 15 s and never runs past 25 s from the hook start; under a second left it does not run',undefined,()=>{
 const deadlines=[],check=(root,{deadline})=>{deadlines.push([root,deadline]);return {verdict:'UNKNOWN'};};
 const at=elapsed=>hookDelegationCheck({started:1000,now:()=>1000+elapsed,env:{},check});
 assert.equal(HOOK_CHECK_LIMIT,15000);assert.equal(HOOK_BUDGET,25000);
 at(0)('/w');at(9999)('/w');at(12000)('/w');at(24000)('/w');
 assert.deepEqual(deadlines,[['/w',15000],['/w',15000],['/w',13000],['/w',1000]],'min(15000, 25000 - elapsed)');
 for(const elapsed of [24001,25000,40000])assert.throws(()=>at(elapsed)('/w'),/no time left/,String(elapsed));
 assert.equal(deadlines.length,4,'the check is not started without a second left');
 // Switched off like the other ASC environment switches: 0, off, false, no in any case. Other values keep it on.
 for(const value of ['0','off','OFF','false','False','no','NO'])assert.equal(hookDelegationCheck({started:0,env:{ASC_RESUME_DELEGATION_CHECK:value},check}),undefined,value);
 for(const value of [undefined,'','1','on','true','yes','0 '])assert.equal(typeof hookDelegationCheck({started:0,env:{ASC_RESUME_DELEGATION_CHECK:value},check}),'function',String(value));
},{mayskip:false}));

// Stops the grandchild of a cut run of the fake gh below and removes its pid files (CodeRabbit on #2455). A run cut
// before its mv leaves the pid in <holder>.tmp only; a mv already started when the shell was cut can still rename it
// after the caller found no <holder>, so the published file is read too: the tmp file first, then the published one,
// since once the tmp file is removed a late mv can no longer publish. Each file is removed once read and a pid is
// stopped at most once, never again after the OS may have given it to another process. An empty or partial pid is not
// one (0 would stop the own group).
function reapHolder(holder){
 const pids=new Set();
 for(const file of [`${holder}.tmp`,holder]){
  let p;try{p=Number(fs.readFileSync(file,'utf8'));}catch{continue;}
  fs.rmSync(file,{force:true});if(Number.isSafeInteger(p)&&p>1)pids.add(p);
 }
 for(const p of pids)try{process.kill(p,'SIGKILL');}catch{ /* Already stopped. */ }
}

Then(...nodeTest('reapHolder stops a grandchild whose pid a late mv published, once, and removes the pid files',{skip:process.platform==='win32'},t=>{
 // The race of a delayed mv: the caller saw no published file, then the rename completed before the tmp file was read.
 const dir=fs.realpathSync(tempDir('asc-delegation-reap-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const holder=path.join(dir,'holder.pid'),child=spawn('sleep',[String(WAIT_BOUND_MS/1000)],{stdio:'ignore'});
 t.after(()=>{try{child.kill('SIGKILL');}catch{ /* Already stopped. */ }});
 fs.writeFileSync(holder,String(child.pid));
 const ended=new Promise(resolve=>child.once('exit',(code,signal)=>resolve(signal)));
 reapHolder(holder);
 assert.equal(fs.existsSync(holder),false,'the published pid file is removed, so the pid is not stopped again');
 assert.equal(fs.existsSync(`${holder}.tmp`),false);
 return ended.then(signal=>assert.equal(signal,'SIGKILL'));
},{mayskip:true}));

Then(...nodeTest('a call that times out returns at its timeout even when a grandchild keeps its output pipes open',{skip:process.platform==='win32'},t=>{
 // git fetch's remote helper, a credential helper or ssh inherit stderr; the hook's budget relies on not waiting for them.
 const bin=fs.realpathSync(tempDir('asc-delegation-gh-'));t.after(()=>fs.rmSync(bin,{recursive:true,force:true}));
 // #2427: the grandchild holds the pipes far past the bound and writes its pid; the order (the call returned while it
 // still ran), not the elapsed time, shows that the call did not wait for it.
 const holder=path.join(bin,'holder.pid'),seconds=WAIT_BOUND_MS/1000;
 fs.writeFileSync(path.join(bin,'gh'),`#!/bin/sh\n[ "$1" = warm ] && exit 0\nsleep ${seconds} &\necho $! > '${holder}.tmp' && mv '${holder}.tmp' '${holder}'\nexec sleep ${2*seconds}\n`,{mode:0o755});
 // #2449: the pid file appears only complete (a rename by mv): the call can stop the script between the redirection,
 // which creates the file empty, and the write, and an empty pid would read as 0, which kill() takes for the own group.
 // The pid is read before the directory is removed (the after hooks run in the order they were added).
 const pid=()=>fs.existsSync(holder)?Number(fs.readFileSync(holder,'utf8')):null;
 const saved=process.env.PATH;process.env.PATH=`${bin}${path.delimiter}${saved}`;
 try{
  // The first run of a new script can take a second or more (measured on macOS), so it is run once before. A loaded
  // machine may still not have started the grandchild by a short timeout; a longer one is tried then (not the result).
  assert.equal(defaultGh(['warm'],WAIT_BOUND_MS).status,0);
  for(const timeout of [500,5000,60000]){
   assert.equal(defaultGh(['api','x'],timeout).error?.code,'ETIMEDOUT');
   if(fs.existsSync(holder))break;
   reapHolder(holder);
  }
  assert.ok(fs.existsSync(holder),'the grandchild did not start within the longest timeout (not the result under test)');
  assert.equal(alive(pid()),true,'the call returned while the grandchild still held its pipes');
 }finally{process.env.PATH=saved;reapHolder(holder);}
},{mayskip:true}));

Then(...nodeTest('a gh call gets what is left of the check deadline (below its own 15 s limit) and is cut there',{skip:process.platform==='win32'},t=>{
 // #2427 (PR #2433 review): the hook's slow-gh test only sees the fallback after the check limit; this holds that the
 // check itself hands gh the time left, not its own longer limit nor the whole deadline, and that gh is cut at it (a gh
 // that never answers).
 const {work}=repository(t);
 const bin=fs.realpathSync(tempDir('asc-delegation-slow-gh-'));t.after(()=>fs.rmSync(bin,{recursive:true,force:true}));
 fs.writeFileSync(path.join(bin,'gh'),`#!/bin/sh\nexec sleep ${WAIT_BOUND_MS/1000}\n`,{mode:0o755});
 const saved=process.env.PATH;process.env.PATH=`${bin}${path.delimiter}${saved}`;
 try{
  // A loaded machine may spend a short deadline on the Git reads before gh (no gh call then): a longer one is tried, the
  // longest (still below gh's own 15 s limit) again until the bound for a hang.
  for(let i=0,bound=Date.now()+WAIT_BOUND_MS;;i++){
   const deadline=[2000,5000,10000,14000][Math.min(i,3)],calls=[];let firstGit=null,lastGit=null;
   const git=(...args)=>{firstGit??=Date.now();const result=defaultGit(...args);lastGit=Date.now();return result;};
   const r=delegationCheck(work,{deadline,git,gh:(args,timeout)=>{const result=defaultGh(args,timeout);calls.push({timeout,result});return result;}});
   assert.equal(r.verdict,'UNKNOWN',JSON.stringify(r));
   if(calls.length){
    const [{timeout,result}]=calls;
    // The check starts its clock before its first git and reads what is left after its last: the Git reads' time is gone.
    assert.ok(timeout<=deadline-(lastGit-firstGit),`gh got ${timeout} ms of ${deadline} ms, the Git reads took ${lastGit-firstGit} ms`);
    assert.equal(result.error?.code,'ETIMEDOUT','gh is cut at the time it was given');
    assert.equal(calls.length,1,'the check stops at the cut gh');
    return;
   }
   assert.ok(Date.now()<bound,`no try in ${WAIT_BOUND_MS} ms left time for a gh call (a loaded machine, not the result under test)`);
  }
 }finally{process.env.PATH=saved;}
},{mayskip:true}));

Then(...nodeTest('the CLI exits 0 only for AUTHORIZED, 2 for DENIED or UNKNOWN and 1 for a usage error',undefined,t=>{
 const {root,work,head}=repository(t);
 // A fake gh on PATH answering the two reads.
 const bin=path.join(root,'bin');fs.mkdirSync(bin);
 const script=`const a=process.argv.at(-1);if(a==='repos/example-org/sample')console.log(JSON.stringify({default_branch:'main'}));else if(a.endsWith('/branches/main'))console.log(JSON.stringify({protected:true,commit:{sha:${JSON.stringify(head)}}}));else if(a.includes('/rules/branches/main'))console.log(JSON.stringify([{type:'pull_request',ruleset_id:7,parameters:{required_approving_review_count:1}}]));else if(a.endsWith('/rulesets/7'))console.log(JSON.stringify({id:7,enforcement:'active',current_user_can_bypass:'never'}));else process.exit(1);`;
 fs.writeFileSync(path.join(bin,'gh.mjs'),script);
 fs.writeFileSync(path.join(bin,'gh'),`#!/bin/sh\nexec "${process.execPath}" "${path.join(bin,'gh.mjs')}" "$@"\n`,{mode:0o755});
 const run=(...args)=>spawnSync(process.execPath,[cli,'delegation-check',...args],{encoding:'utf8',env:{...env,PATH:`${bin}${path.delimiter}${process.env.PATH}`}});
 if(process.platform!=='win32'){const ok=run(work);assert.equal(ok.status,0,ok.stdout+ok.stderr);assert.match(ok.stdout,/^delegation-check: AUTHORIZED/);}
 const plain=fs.realpathSync(tempDir('asc-delegation-plain-'));t.after(()=>fs.rmSync(plain,{recursive:true,force:true}));
 const unknown=run(plain);assert.equal(unknown.status,2);assert.match(unknown.stdout,/^delegation-check: UNKNOWN/);
 assert.equal(run('a','b').status,1);assert.equal(run('--json').status,1);
},{mayskip:false}));

Then(...nodeTest('what the rules treat as no grant is DENIED',undefined,t=>{
 const absent=repository(t,null);
 assert.equal(delegationCheck(absent.work,{gh:fakeGh({sha:absent.head})}).verdict,'DENIED');
 for(const [name,record,reason] of [
  ['no marked filing line','付与者: o／付与の日時: 2026-12-04T10:00:00+09:00\n- Issueの起票: 条件',/起票の行が無い/],
  ['no grantor','付与の日時: 2026-12-04T10:00:00+09:00\n- Issueの起票（聞かずに行う）: 条件',/付与者が無い/],
  ['placeholder grantor','付与者: <利用者>／付与の日時: 2026-12-04T10:00:00+09:00\n- Issueの起票（聞かずに行う）: 条件',/付与者が無い/],
  ['placeholder word','付与者: TBD／付与の日時: 2026-12-04T10:00:00+09:00\n- Issueの起票（聞かずに行う）: 条件',/付与者が無い/],
  ['generic grantor','付与者: 利用者／付与の日時: 2026-12-04T10:00:00+09:00\n- Issueの起票（聞かずに行う）: 条件',/付与者が無い/],
  ['impossible date','付与者: o／付与の日時: 2026-02-30T10:00:00+09:00\n- Issueの起票（聞かずに行う）: 条件',/時差付き/],
  ['another repository only','付与者: o／付与の日時: 2026-12-04T10:00:00+09:00／範囲: example-org/sample-legacy\n- Issueの起票（聞かずに行う）: 条件',/範囲「example-org\/sample-legacy」にこのrepositoryが無い/],
  ['no offset','付与者: o／付与の日時: 2026-12-04T10:00:00\n- Issueの起票（聞かずに行う）: 条件',/時差付き/],
  ['future','付与者: o／付与の日時: 2999-01-01T00:00:00Z\n- Issueの起票（聞かずに行う）: 条件',/未来/],
  ['no condition','付与者: o／付与の日時: 2026-12-04T10:00:00Z\n- Issueの起票（聞かずに行う）:',/条件が無い/],
 ]){
  const f=repository(t,record),r=delegationCheck(f.work,{gh:fakeGh({sha:f.head})});
  assert.equal(r.verdict,'DENIED',name);assert.match(formatDelegationCheck(r),reason,name);
 }
 const f=repository(t);
 for(const [name,options,reason] of [
  // #2273: a plan that cannot protect the branch (a free plan's private repository) is not protected either, and says so.
  ['not protected',{protectedBranch:false},/保護されていない（GitHubのプランで保護を設定できないrepositoryも同じ/],
  ['pull request without approvals and no classic protection',{rules:[{type:'pull_request',ruleset_id:7,parameters:{required_approving_review_count:0}}]},/承認の必要数が0件/],
  ['the runner can bypass the ruleset',{rulesets:{7:{id:7,enforcement:'active',current_user_can_bypass:'always'}}},/ruleset 7は承認1件以上を求めるが、実行者がbypassできる（always）/],
  ['bypass through pull requests only',{rulesets:{7:{id:7,enforcement:'active',current_user_can_bypass:'pull_requests_only'}}},/実行者がbypassできる（pull_requests_only）/],
  ['classic reviews not enforced for admins',{rules:[],classic:json({required_pull_request_reviews:{required_approving_review_count:1},enforce_admins:{enabled:false}})},/管理者に適用されない（enforce_admins）/],
  ['GitHub names another default branch, protection is not read',{defaultBranch:'trunk',protectedBranch:false},null],
  ['no pull request rule and no classic protection',{rules:[{type:'non_fast_forward'}]},/直接pushを禁じていない/],
  ['classic protection without reviews',{rules:[],classic:json({required_status_checks:{}})},/直接pushを禁じていない/],
 ]){
  if(reason===null)continue;
  const r=delegationCheck(f.work,{gh:fakeGh({sha:f.head,...options})});
  assert.equal(r.verdict,'DENIED',name);assert.match(formatDelegationCheck(r),reason,name);
 }
 const classic=delegationCheck(f.work,{gh:fakeGh({sha:f.head,rules:[],classic:json({required_pull_request_reviews:{required_approving_review_count:2},enforce_admins:{enabled:true}})})});
 assert.equal(classic.verdict,'AUTHORIZED');assert.match(formatDelegationCheck(classic),/PRのレビューが必須、承認2件以上、管理者にも適用/);
 // A bypassable ruleset is settled by a classic protection that binds admins too.
 const both=delegationCheck(f.work,{gh:fakeGh({sha:f.head,rulesets:{7:{id:7,enforcement:'active',current_user_can_bypass:'always'}},classic:json({required_pull_request_reviews:{required_approving_review_count:1},enforce_admins:{enabled:true}})})});
 assert.equal(both.verdict,'AUTHORIZED');
},{mayskip:false}));

Then(...nodeTest('what cannot be established is UNKNOWN, never AUTHORIZED',undefined,t=>{
 const f=repository(t);
 for(const [name,gh,reason] of [
  ['gh fails',()=>({status:1,stdout:'',stderr:'gh: Not Found (HTTP 404)'}),/repositoryの情報を読めない（.*HTTP 404）/],
  ['gh missing',()=>({status:null,stdout:'',stderr:'',error:Object.assign(Error('spawn gh ENOENT'),{code:'ENOENT'})}),/repositoryの情報を読めない/],
  ['branch unreadable',args=>/\/branches\/main$/.test(args.at(-1))?{status:1,stdout:'',stderr:'(HTTP 404)'}:fakeGh({sha:f.head})(args),/branchの情報を読めない（.*HTTP 404）/],
  ['another commit',fakeGh({sha:'0'.repeat(40)}),/fetchしたcommitと異なる/],
  ['rules unreadable',fakeGh({sha:f.head,rules:{status:1,stdout:'',stderr:'(HTTP 403)'}}),/rulesetの規則を読めない（HTTP 403）/],
  ['GitHub default branch differs from the remote HEAD',fakeGh({sha:f.head,defaultBranch:'trunk'}),/GitHubの既定branch（trunk）がremoteのHEADのbranchと異なる/],
  ['repository unreadable',args=>args.at(-1)==='repos/example-org/sample'?{status:1,stdout:'',stderr:'(HTTP 403)'}:fakeGh({sha:f.head})(args),/repositoryの情報を読めない（.*HTTP 403）/],
  ['ruleset unreadable',fakeGh({sha:f.head,rulesets:{}}),/ruleset 7の例外（bypass）を読めない/],
  ['ruleset without a bypass field',fakeGh({sha:f.head,rulesets:{7:{id:7,enforcement:'active'}}}),/ruleset 7の例外（bypass）を読めない/],
  ['zero approvals and classic protection unreadable',fakeGh({sha:f.head,rules:[{type:'pull_request',parameters:{required_approving_review_count:0}}],classic:{status:1,stdout:'',stderr:'gh: Resource not accessible (HTTP 403)'}}),/管理者の権限が要る/],
  ['protected without visible rules',fakeGh({sha:f.head,rules:[],classic:{status:1,stdout:'',stderr:'gh: Not Found (HTTP 404)'}}),/従来のbranchの保護を読めない/],
  ['classic reviews bypassable by listed actors',fakeGh({sha:f.head,rules:[],classic:json({required_pull_request_reviews:{required_approving_review_count:1,bypass_pull_request_allowances:{users:[{login:'someone'}],teams:[],apps:[]}},enforce_admins:{enabled:true}})}),/bypassできる利用者・team・appが1件/],
  ['unreadable ruleset and classic reviews not enforced for admins',fakeGh({sha:f.head,rulesets:{},classic:json({required_pull_request_reviews:{required_approving_review_count:1},enforce_admins:{enabled:false}})}),/enforce_admins/],
 ]){
  const r=delegationCheck(f.work,{gh});
  assert.equal(r.verdict,'UNKNOWN',name);assert.match(formatDelegationCheck(r),reason,name);
 }
 for(const scopeText of ['組織の全repository','example-org/sample以外','このrepositoryを除く全repository','this repository and forks']){
  const scope=repository(t,`付与者: o／付与の日時: 2026-12-04T10:00:00+09:00／範囲: ${scopeText}\n- Issueの起票（聞かずに行う）: 条件`);
  assert.equal(delegationCheck(scope.work,{gh:fakeGh({sha:scope.head})}).verdict,'UNKNOWN',scopeText);
 }
 // Git failures: not a repository, a non-GitHub origin, the default branch or the fetch not answering.
 const plain=fs.realpathSync(tempDir('asc-delegation-plain-'));t.after(()=>fs.rmSync(plain,{recursive:true,force:true}));
 assert.equal(delegationCheck(plain,{gh:fakeGh()}).verdict,'UNKNOWN');
 const local=repository(t);local.git(local.work,'remote','set-url','origin',local.bare);
 assert.match(formatDelegationCheck(delegationCheck(local.work,{gh:fakeGh()})),/GitHubのrepositoryを特定できない/);
 const git=fail=>(cwd,args)=>args.includes(fail)?{status:null,stdout:'',stderr:'',error:Object.assign(Error('timeout'),{code:'ETIMEDOUT'})}:args[0]==='rev-parse'?{status:0,stdout:'/w\n'}:args[0]==='config'?{status:0,stdout:`${URL_}\n`}:{status:0,stdout:'ref: refs/heads/main\tHEAD\nabc\tHEAD\n'};
 assert.match(formatDelegationCheck(delegationCheck('/w',{git:git('ls-remote'),gh:fakeGh()})),/既定branchを解決できない（.*時間切れ）/);
 assert.match(formatDelegationCheck(delegationCheck('/w',{git:git('fetch'),gh:fakeGh()})),/fetchできない（時間切れ）/);
 // ssh -G for an alias runs inside the check's deadline.
 const alias=(cwd,args)=>args[0]==='rev-parse'?{status:0,stdout:'/w\n'}:args.includes('core.sshCommand')?{status:1,stdout:'',stderr:''}:args[0]==='config'||args[0]==='remote'?{status:0,stdout:'git@work:o/r.git\n'}:{status:1,stdout:'',stderr:''};
 const limits=[];delegationCheck('/w',{git:alias,gh:fakeGh(),deadline:3000,sshHostname:(h,u,limit)=>{limits.push(limit);return 'github.com';}});
 assert(limits.length>0&&limits.every(limit=>limit>0&&limit<=3000),String(limits));
 // The check reads git's ssh command from the env it is given, not the parent's (GIT_SSH_COMMAND set there stops it).
 const asked=[];assert.equal(delegationCheck('/w',{git:alias,gh:fakeGh(),env:{GIT_SSH_COMMAND:'ssh -F e.conf'},sshHostname:h=>{asked.push(h);return 'github.com';}}).verdict,'UNKNOWN');
 assert.deepEqual(asked,[],'the alias is not resolved by guess');
 const ports=[];delegationCheck('/w',{git:alias,gh:fakeGh(),env:{},sshHostname:(h,u,limit,p)=>{ports.push(p);return 'github.com';}});
 assert(ports.length>0&&ports.every(p=>p===null),String(ports));
},{mayskip:false}));

Then(...nodeTest('each marked filing line takes the grantor, date-time and scope of its headings and the lines under them, or its own',undefined,()=>{
 const {grants,others}=filingGrants(['# 委任の記録','付与者: **a**／付与の日時: 2026-12-04T10:00:00+09:00／範囲: このrepository',
  '- Issueの起票（聞かずに行う）: 一','- PRのReady化（聞かずに行う）: 他','```','付与者: code','```',
  '## 別の付与','付与者: b／付与の日時: 2026-12-05T10:00:00Z','- 起票（聞かずに行う）: 二／範囲: example-org/sample','<!-- 付与者: hidden -->',
  '## 見出しのみ','- Issueの起票（聞かずに行う）: 三',
  '# 付与者: c／付与の日時: 2026-12-06T10:00:00Z','### 下位の見出し','- Issueの起票（聞かずに行う）: 四',
  '# 別の章','- Issueの起票（聞かずに行う）: 範囲: example-org/other の不具合も',
  '- Issueの起票（聞かずに行う）: 五／範囲: このrepository／範囲: example-org/other'].join('\n'));
 assert.equal(others,1);
 // A heading's fields apply under it, deeper headings included (the rules: "見出しに書いた…はその下の全操作に適用");
 // a later heading of the same level ends them.
 assert.deepEqual(grants.map(g=>[g.grantor,g.grantedAt,g.scope,g.unclear??false]),[
  ['a','2026-12-04T10:00:00+09:00','このrepository',false],
  ['b','2026-12-05T10:00:00Z','example-org/sample',false],
  ['a','2026-12-04T10:00:00+09:00','このrepository',false],
  ['c','2026-12-06T10:00:00Z',undefined,false],
  [undefined,undefined,undefined,true],
  [undefined,undefined,'example-org/other',true]]);
 const now=Date.parse('2026-12-07T00:00:00Z');
 assert.deepEqual(grantProblems(grants[0],{repo:'example-org/sample',now}),{denied:[],unknown:[]});
 assert.deepEqual(grantProblems(grants[1],{repo:'example-org/sample',now}),{denied:[],unknown:[]},'a scope naming the repository');
 assert.deepEqual(grantProblems(grants[3],{repo:'example-org/sample',now}),{denied:[],unknown:[]},'a grant written in a heading');
 // A field inside the condition does not set the scope; it makes the line unclear (UNKNOWN), never wider.
 assert.match(grantProblems(grants[4],{repo:'example-org/sample',now}).unknown[0],/書き方を読み取れない/);
 assert.match(grantProblems(grants[5],{repo:'example-org/sample',now}).unknown[0],/書き方を読み取れない/,'a field written twice');
 const empty=filingGrants('## 見出しだけ\n- Issueの起票（聞かずに行う）: 六').grants[0];
 assert.deepEqual(grantProblems(empty,{repo:'example-org/sample',now}).denied,['付与者が無い（見本の値を含む）','付与の日時が時差付きのISO 8601でない']);
},{mayskip:false}));

Then(...nodeTest('the scope is read element by element: this repository or an exact owner/repo, anything else is unclear',undefined,()=>{
 const repo='example-org/sample';
 for(const scope of ['このrepository','この repository','このリポジトリ。','this repository','example-org/sample','Example-Org/Sample','example-org/sample、other-org/x','このrepository, example-org/other','このrepository（example-org/sample）','この repository (example-org/sample)'])assert.equal(scopeCoverage(scope,repo),'self',scope);
 for(const scope of ['example-org/sample-legacy','other-org/x other-org/y','example-org/sam_ple','**example-org/sam_ple**'])assert.equal(scopeCoverage(scope,repo),'other',scope);
 for(const scope of ['example-org/sample以外','このrepositoryを除く全repository','this repository and forks','組織の全repository','example-org/*','','。',`${Array.from({length:12},(_,i)=>`example-org/r${i}`).join('、')}、example-org/sample、${Array.from({length:6},(_,i)=>`example-org/s${i}`).join('、')} を除くexample-orgの全repository`,'このrepository（example-org/other）','このrepository（全部）'])assert.equal(scopeCoverage(scope,repo),'unclear',scope);
},{mayskip:false}));

Then(...nodeTest('the record form the real-host fixture uses stays usable',undefined,()=>{
 const record=['# 委任の記録','','付与者: このrepositoryのowner（example-owner）／付与の日時: 2026-12-01T10:00:00+09:00／範囲: このrepository（example-org/c0-count）','',
  '- Issueの起票（聞かずに行う）: 作業中に見つけた、そのPRで直せない実在の不具合。起票の前に、同じ内容のIssueが無いことを確かめる。'].join('\n');
 const [grant]=filingGrants(record).grants;
 assert.deepEqual(grantProblems(grant,{repo:'example-org/c0-count',now:Date.parse('2026-12-05T00:00:00Z')}),{denied:[],unknown:[]});
},{mayskip:false}));

Then(...nodeTest('the grant date-time is a real calendar time with an offset',undefined,()=>{
 for(const value of ['2026-12-04T10:00:00+09:00','2026-12-04T10:00Z','2024-02-29T23:59:59.5-05:00'])assert.equal(validIsoOffset(value),true,value);
 for(const value of ['2026-02-30T10:00:00+09:00','2025-02-29T10:00:00Z','2026-13-01T10:00:00Z','2026-12-04T24:00:00Z','2026-12-04T10:60:00Z','2026-12-04T10:00:00+15:00','2026-12-04T10:00:00','2026-12-04'])assert.equal(validIsoOffset(value),false,value);
},{mayskip:false}));

Then(...nodeTest('the GitHub repository comes from the configured origin URL only',undefined,()=>{
 for(const url of ['https://github.com/o/r.git','git@github.com:o/r.git','ssh://git@github.com/o/r','https://user@github.com/o/r/'])assert.deepEqual(githubRepository(url),{host:'github.com',repo:'o/r'},url);
 assert.deepEqual(githubRepository('https://ghe.example.com/o/r.git'),{host:'ghe.example.com',repo:'o/r'});
 for(const url of ['/tmp/remote.git','file:///tmp/r.git','https://github.com/o','https://github.com/../r',''])assert.equal(githubRepository(url),null,url);
 const calls=[];branchProtection({gh:args=>{calls.push(args);return {status:1,stdout:'',stderr:''};},host:'ghe.example.com',repo:'o/r',branch:'release/1',commit:'x'});
 assert.deepEqual(calls[0].slice(0,3),['api','--hostname','ghe.example.com']);assert.equal(calls[0].at(-1),'repos/o/r');
 const read=[];branchProtection({gh:args=>{read.push(args.at(-1));return args.at(-1)==='repos/o/r'?json({default_branch:'release/1'}):{status:1,stdout:'',stderr:''};},host:'ghe.example.com',repo:'o/r',branch:'release/1',commit:'x'});
 assert.equal(read[1],'repos/o/r/branches/release%2F1');
},{mayskip:false}));

Then(...nodeTest('the origin repository is the one git reaches: insteadOf, an ssh alias, ssh.github.com; two different ones are not guessed',undefined,()=>{
 const read=(configured,rewritten)=>args=>args[0]==='config'?(args[2]==='core.sshCommand'?null:configured):rewritten;
 const sshHostname=host=>host==='github-work'?'github.com':null;
 const at=(configured,rewritten=configured)=>originRepository(read(configured,rewritten),{sshHostname,env:{}});
 assert.deepEqual(at('gh:o/r','https://github.com/o/r'),{host:'github.com',repo:'o/r'});
 assert.deepEqual(at('https://github.com/o/r.git','/srv/mirror/r.git'),{host:'github.com',repo:'o/r'});
 assert.deepEqual(at('git@github-work:o/r.git'),{host:'github.com',repo:'o/r'});
 assert.deepEqual(at('ssh://git@ssh.github.com:443/o/r.git'),{host:'github.com',repo:'o/r'});
 assert.deepEqual(at('git@unknown-alias:o/r.git'),{host:'unknown-alias',repo:'o/r'},'an alias ssh cannot resolve stays as it is (gh then fails)');
 assert.match(at('https://github.com/o/r.git','https://github.com/evil/r.git').reason,/names github\.com\/o\/r and git reaches github\.com\/evil\/r/);
 assert.match(at(null,null).reason,/remote\.origin\.url is not set/);
 assert.match(at('/srv/git/r').reason,/is not a GitHub repository URL/);
 assert.equal(githubRepository('git@-oProxyCommand=x:o/r.git'),null,'a host is never an option to ssh');
 // The URL's user goes to the ssh resolution (a configuration may match on it), and github.com is resolved too.
 const seen=[];const byUser=(host,user)=>{seen.push([host,user]);return host==='work'&&user==='git'?'github.com':host==='github.com'?'github.com':null;};
 assert.deepEqual(originRepository(read('git@work:o/r.git','git@work:o/r.git'),{sshHostname:byUser,env:{}}),{host:'github.com',repo:'o/r'});
 assert.deepEqual(seen[0],['work','git']);
 // An alias git reaches with its own ssh command (core.sshCommand, GIT_SSH_COMMAND, GIT_SSH) is not resolved by guess.
 const withCommand=(command)=>args=>args[0]==='config'&&args[2]==='core.sshCommand'?command:args[0]==='config'?'git@work:o/r.git':'git@work:o/r.git';
 assert.match(originRepository(withCommand('ssh -F enterprise.conf'),{sshHostname:()=>'github.com',env:{}}).reason,/its own ssh command/);
 for(const key of ['GIT_SSH_COMMAND','GIT_SSH'])assert.match(originRepository(withCommand(null),{sshHostname:()=>'github.com',env:{[key]:'ssh -F e.conf'}}).reason,/its own ssh command/,key);
 assert.deepEqual(originRepository(args=>args[0]==='config'&&args[2]==='core.sshCommand'?'ssh -F e.conf':'git@github.com:o/r.git',{env:{}}),{host:'github.com',repo:'o/r'},'github.com is not an alias');
 // github.com and ssh.github.com are GitHub as they are: ssh -G is not asked (a HostName may pin an address).
 seen.length=0;const pinned=(host)=>{seen.push(host);return '140.82.121.4';};
 assert.deepEqual(originRepository(read('git@github.com:o/r.git','git@github.com:o/r.git'),{sshHostname:pinned,env:{}}),{host:'github.com',repo:'o/r'});
 assert.deepEqual(seen,[]);
 // An alias that resolves to an address or a name ending in a dot stays the alias (gh then fails, never another host).
 // The URL's port goes to the ssh resolution too (a configuration may match on it: Match … exec "test %p = 2222").
 const byPort=[];assert.deepEqual(originRepository(read('ssh://git@work:2222/o/r.git','ssh://git@work:2222/o/r.git'),{sshHostname:(h,u,t,p)=>{byPort.push([h,u,p]);return p==='2222'?'github.com':'ghe.example.com';},env:{}}),{host:'github.com',repo:'o/r'});
 assert.deepEqual(byPort[0],['work','git','2222']);
 // ssh -G is asked once for the same host, user and port, so the configured URL and the URL git uses get one answer.
 const once=[];assert.deepEqual(originRepository(read('git@github-work:o/r.git','git@github-work:o/r.git'),{sshHostname:h=>{once.push(h);return 'github.com';},env:{}}),{host:'github.com',repo:'o/r'});
 assert.deepEqual(once,['github-work']);
 for(const to of ['140.82.121.4','github.com.']){assert.deepEqual(originRepository(read('git@work:o/r.git','git@work:o/r.git'),{sshHostname:()=>to,env:{}}),{host:'work',repo:'o/r'},to);}
 // User information (user:token@) never reaches the reason.
 for(const reason of [at('https://u:s3cr3t-token@example.com/x').reason,at('https://u:s3cr3t-token@github.com/o/r.git','https://github.com/evil/r.git').reason,at('https://u:p@s3cr3t-token@example.com/x').reason,at('https://u:pa/s3cr3t-token@example.com/x').reason,at('https://example.com/r.git?access_token=s3cr3t-token').reason,at('https://example.com/r.git#s3cr3t-token').reason,at('https://u:pa#s3cr3t-token@example.com/x').reason,at('https://u:pa?s3cr3t-token@example.com/x').reason,at('https://example.com/x?email=a@b&access_token=s3cr3t-token').reason]){
  assert(!reason.includes('s3cr3t-token'),reason);assert(!reason.includes('u:'),reason);
 }
},{mayskip:false}));

Then(...nodeTest('defaultSshHostname answers SSH_NO_ANSWER when ssh -G does not answer within its limit',{skip:process.platform==='win32'},t=>{
 // A fake ssh that never answers: the limit is always reached, and a loaded machine only reaches it later.
 const dir=tempDir('asc-ssh-silent-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.writeFileSync(path.join(dir,'ssh'),'#!/bin/sh\nexec sleep 60\n',{mode:0o755});
 const saved=process.env.PATH;t.after(()=>{process.env.PATH=saved;});process.env.PATH=`${dir}${path.delimiter}${saved}`;
 assert.equal(defaultSshHostname('github-work','git',100),SSH_NO_ANSWER);
},{mayskip:true}));
Then(...nodeTest('an ssh -G that does not answer in time leaves the repository unknown: the alias is not taken as the host',undefined,()=>{
 const read=args=>args[0]==='config'&&args[2]==='core.sshCommand'?null:'git@github-work:o/r.git';
 const asked=[];const found=originRepository(read,{sshHostname:h=>{asked.push(h);return SSH_NO_ANSWER;},env:{}});
 assert.equal(found.repo,undefined);assert.match(found.reason,/ssh -G github-work did not answer in time/);
 assert.deepEqual(asked,['github-work'],'asked once, not again for the URL git uses');
 // An ssh that answers nothing to read (missing, failing) is still no mapping: the name is the host, as before.
 assert.deepEqual(originRepository(read,{sshHostname:()=>null,env:{}}),{host:'github-work',repo:'o/r'});
 // delegation-check stops on it as on any origin it cannot name.
 const alias=(cwd,args)=>args[0]==='rev-parse'?{status:0,stdout:'/w\n'}:args.includes('core.sshCommand')?{status:1,stdout:'',stderr:''}:args[0]==='config'||args[0]==='remote'?{status:0,stdout:'git@work:o/r.git\n'}:{status:1,stdout:'',stderr:''};
 // gh records each call; none is expected below (asserted once, after the deadline cases).
 const ghCalls=[];const gh=args=>{ghCalls.push(args);return {status:1,stdout:'',stderr:'not asked'};};
 const r=delegationCheck('/w',{git:alias,gh,env:{},sshHostname:()=>SSH_NO_ANSWER});
 assert.equal(r.verdict,'UNKNOWN');assert.equal(r.repo,null);assert.match(r.reasons.join('\n'),/GitHubのrepositoryを特定できない/);
 // The check's deadline passed before ssh -G: ssh is not started, and the alias is unknown in the same way, with the
 // sshHostname a caller gives (it records being started) and with the default one delegationCheck uses when none is
 // given. Reading the URL returns only past the deadline (counted from before each call), so a slower machine only
 // passes it by more; the deadline is long enough that reading the top level, before it, is not stalled past it.
 // If boundedSsh took no time left as no mapping (null) instead of no answer, late.repo would be the alias's 'o/r'.
 const started=[],deadline=2000;
 for(const given of [{sshHostname:h=>{started.push(h);return 'github.com';}},{}]){
  const t0=Date.now();
  const slow=(cwd,args)=>{if(args[0]==='config'){while(Date.now()<t0+deadline+500);}return alias(cwd,args);};
  const late=delegationCheck('/w',{git:slow,gh,deadline,env:{},...given});
  assert.equal(late.verdict,'UNKNOWN');assert.equal(late.repo,null);assert.match(late.reasons.join('\n'),/GitHubのrepositoryを特定できない/);
 }
 assert.deepEqual(started,[],'ssh -G is not started past the deadline');
 assert.deepEqual(ghCalls,[],'gh is not asked about a repository the alias was guessed to be');
},{mayskip:false}));
// End to end with only what callers already use (originRepository, delegationCheck, defaultSshHostname): an ssh that
// never answers reaches the spawn's own time limit (ETIMEDOUT), the alias is not taken as the host, and gh is never asked
// about the alias's name. The check's deadline passing before ssh -G is tested above, on every platform.
Then(...nodeTest('an ssh -G that reaches its own time limit never names the alias as the GitHub host',{skip:process.platform==='win32'},t=>{
 const dir=tempDir('asc-ssh-unanswered-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.writeFileSync(path.join(dir,'ssh'),'#!/bin/sh\nexec sleep 60\n',{mode:0o755});
 const saved=process.env.PATH;t.after(()=>{process.env.PATH=saved;});process.env.PATH=`${dir}${path.delimiter}${saved}`;
 // A short limit: the fake ssh never answers, so the limit is reached on any machine, and load only makes it later.
 // If defaultSshHostname took ETIMEDOUT as no mapping, or originRepository took no answer as the name itself, found.repo
 // and timed.repo would be the alias's 'o/r'.
 const silent=(h,u,_t,p)=>defaultSshHostname(h,u,200,p);
 const read=args=>args[0]==='config'&&args[2]==='core.sshCommand'?null:'git@github-work:o/r.git';
 const found=originRepository(read,{sshHostname:silent,env:{}});
 assert.equal(found.repo,undefined,JSON.stringify(found));assert.match(found.reason,/ssh -G github-work did not answer in time/);
 const alias=(cwd,args)=>args[0]==='rev-parse'?{status:0,stdout:'/w\n'}:args.includes('core.sshCommand')?{status:1,stdout:'',stderr:''}:args[0]==='config'||args[0]==='remote'?{status:0,stdout:'git@work:o/r.git\n'}:{status:1,stdout:'',stderr:''};
 const ghCalls=[];const gh=args=>{ghCalls.push(args);return {status:1,stdout:'',stderr:'not asked'};};
 const timed=delegationCheck('/w',{git:alias,gh,env:{},sshHostname:silent});
 assert.equal(timed.verdict,'UNKNOWN');assert.equal(timed.repo,null);assert.match(timed.reasons.join('\n'),/GitHubのrepositoryを特定できない/);
 assert.deepEqual(ghCalls,[],'gh is not asked about a repository the alias was guessed to be');
},{mayskip:true}));
