import {tempDir} from './helpers/temp-dir.mjs';
import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {spawnSync,execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {delegationCheck,formatDelegationCheck,filingGrants,grantProblems,githubRepository,branchProtection,RECORD_PATH} from '../src/delegation-check.mjs';
const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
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
function fakeGh({protectedBranch=true,sha,rules=[{type:'pull_request',parameters:{required_approving_review_count:1}}],classic={status:1,stdout:'{"message":"Branch not protected"}',stderr:'gh: Branch not protected (HTTP 404)'},calls=[]}={}){
 return args=>{
  calls.push(args);const endpoint=args.at(-1);
  if(/\/branches\/main\/protection$/.test(endpoint))return classic;
  if(/\/rules\/branches\/main\?/.test(endpoint))return Array.isArray(rules)?json(rules):rules;
  if(/\/branches\/main$/.test(endpoint))return json({name:'main',protected:protectedBranch,commit:{sha}});
  return {status:1,stdout:'',stderr:'unexpected'};
 };
}

test('a protected default branch with a well-formed marked filing line is AUTHORIZED; only the fetched ref is written',t=>{
 const {work,head,git}=repository(t),calls=[];
 const r=delegationCheck(work,{gh:fakeGh({sha:head,calls})});
 assert.equal(r.verdict,'AUTHORIZED',JSON.stringify(r));
 assert.equal(r.ref,'refs/remotes/origin/main');assert.equal(r.commit,head);assert.equal(r.repo,'example-org/sample');
 const text=formatDelegationCheck(r);
 assert.match(text,/^delegation-check: AUTHORIZED$/m);
 assert.match(text,/^・Issueの起票: 「作業中に見つけた、そのPRで直せない実在の不具合。」（付与者: owner／付与の日時: 2026-12-04T10:00:00\+09:00／範囲: このrepository）$/m);
 assert.match(text,/^保護: ruleset: pull_requestが必須、承認1件以上$/m);
 assert.ok(Buffer.byteLength(text)<1200,`short output (${Buffer.byteLength(text)} B)`);
 assert.deepEqual(git(work,'for-each-ref','--format=%(refname)').split('\n'),['refs/remotes/origin/main']);
 assert.equal(fs.existsSync(path.join(work,'.git','FETCH_HEAD')),false);
 assert.deepEqual(calls.map(a=>a.at(-1)),['repos/example-org/sample/branches/main','repos/example-org/sample/rules/branches/main?per_page=100']);
 assert.ok(calls.every(a=>a[0]==='api'&&!a.includes('-X')&&!a.includes('--method')),'gh is only read');
});

test('the CLI exits 0 only for AUTHORIZED, 2 for DENIED or UNKNOWN and 1 for a usage error',t=>{
 const {root,work,head}=repository(t);
 // A fake gh on PATH answering the two reads.
 const bin=path.join(root,'bin');fs.mkdirSync(bin);
 const script=`const a=process.argv.at(-1);if(a.endsWith('/branches/main'))console.log(JSON.stringify({protected:true,commit:{sha:${JSON.stringify(head)}}}));else if(a.includes('/rules/branches/main'))console.log(JSON.stringify([{type:'pull_request',parameters:{required_approving_review_count:1}}]));else process.exit(1);`;
 fs.writeFileSync(path.join(bin,'gh.mjs'),script);
 fs.writeFileSync(path.join(bin,'gh'),`#!/bin/sh\nexec "${process.execPath}" "${path.join(bin,'gh.mjs')}" "$@"\n`,{mode:0o755});
 const run=(...args)=>spawnSync(process.execPath,[cli,'delegation-check',...args],{encoding:'utf8',env:{...env,PATH:`${bin}${path.delimiter}${process.env.PATH}`}});
 if(process.platform!=='win32'){const ok=run(work);assert.equal(ok.status,0,ok.stdout+ok.stderr);assert.match(ok.stdout,/^delegation-check: AUTHORIZED/);}
 const plain=fs.realpathSync(tempDir('asc-delegation-plain-'));t.after(()=>fs.rmSync(plain,{recursive:true,force:true}));
 const unknown=run(plain);assert.equal(unknown.status,2);assert.match(unknown.stdout,/^delegation-check: UNKNOWN/);
 assert.equal(run('a','b').status,1);assert.equal(run('--json').status,1);
});

test('what the rules treat as no grant is DENIED',t=>{
 const absent=repository(t,null);
 assert.equal(delegationCheck(absent.work,{gh:fakeGh({sha:absent.head})}).verdict,'DENIED');
 for(const [name,record,reason] of [
  ['no marked filing line','付与者: o／付与の日時: 2026-12-04T10:00:00+09:00\n- Issueの起票: 条件',/起票の行が無い/],
  ['no grantor','付与の日時: 2026-12-04T10:00:00+09:00\n- Issueの起票（聞かずに行う）: 条件',/付与者が無い/],
  ['placeholder grantor','付与者: <利用者>／付与の日時: 2026-12-04T10:00:00+09:00\n- Issueの起票（聞かずに行う）: 条件',/付与者が無い/],
  ['no offset','付与者: o／付与の日時: 2026-12-04T10:00:00\n- Issueの起票（聞かずに行う）: 条件',/時差付き/],
  ['future','付与者: o／付与の日時: 2999-01-01T00:00:00Z\n- Issueの起票（聞かずに行う）: 条件',/未来/],
  ['no condition','付与者: o／付与の日時: 2026-12-04T10:00:00Z\n- Issueの起票（聞かずに行う）:',/条件が無い/],
 ]){
  const f=repository(t,record),r=delegationCheck(f.work,{gh:fakeGh({sha:f.head})});
  assert.equal(r.verdict,'DENIED',name);assert.match(formatDelegationCheck(r),reason,name);
 }
 const f=repository(t);
 for(const [name,options,reason] of [
  ['not protected',{protectedBranch:false},/保護されていない/],
  ['pull request without approvals and no classic protection',{rules:[{type:'pull_request',parameters:{required_approving_review_count:0}}]},/承認の必要数が0件/],
  ['no pull request rule and no classic protection',{rules:[{type:'non_fast_forward'}]},/直接pushを禁じていない/],
  ['classic protection without reviews',{rules:[],classic:json({required_status_checks:{}})},/直接pushを禁じていない/],
 ]){
  const r=delegationCheck(f.work,{gh:fakeGh({sha:f.head,...options})});
  assert.equal(r.verdict,'DENIED',name);assert.match(formatDelegationCheck(r),reason,name);
 }
 const classic=delegationCheck(f.work,{gh:fakeGh({sha:f.head,rules:[],classic:json({required_pull_request_reviews:{required_approving_review_count:2}})})});
 assert.equal(classic.verdict,'AUTHORIZED');assert.match(formatDelegationCheck(classic),/PRのレビューが必須、承認2件以上/);
});

test('what cannot be established is UNKNOWN, never AUTHORIZED',t=>{
 const f=repository(t);
 for(const [name,gh,reason] of [
  ['gh fails',()=>({status:1,stdout:'',stderr:'gh: Not Found (HTTP 404)'}),/branchの情報を読めない（.*HTTP 404）/],
  ['gh missing',()=>({status:null,stdout:'',stderr:'',error:Object.assign(Error('spawn gh ENOENT'),{code:'ENOENT'})}),/branchの情報を読めない/],
  ['another commit',fakeGh({sha:'0'.repeat(40)}),/fetchしたcommitと異なる/],
  ['rules unreadable',fakeGh({sha:f.head,rules:{status:1,stdout:'',stderr:'(HTTP 403)'}}),/rulesetの規則を読めない（HTTP 403）/],
  ['zero approvals and classic protection unreadable',fakeGh({sha:f.head,rules:[{type:'pull_request',parameters:{required_approving_review_count:0}}],classic:{status:1,stdout:'',stderr:'gh: Resource not accessible (HTTP 403)'}}),/管理者の権限が要る/],
  ['protected without visible rules',fakeGh({sha:f.head,rules:[],classic:{status:1,stdout:'',stderr:'gh: Not Found (HTTP 404)'}}),/従来のbranchの保護を読めない/],
 ]){
  const r=delegationCheck(f.work,{gh});
  assert.equal(r.verdict,'UNKNOWN',name);assert.match(formatDelegationCheck(r),reason,name);
 }
 const scope=repository(t,'付与者: o／付与の日時: 2026-12-04T10:00:00+09:00／範囲: 組織の全repository\n- Issueの起票（聞かずに行う）: 条件');
 assert.equal(delegationCheck(scope.work,{gh:fakeGh({sha:scope.head})}).verdict,'UNKNOWN');
 // Git failures: not a repository, a non-GitHub origin, the default branch or the fetch not answering.
 const plain=fs.realpathSync(tempDir('asc-delegation-plain-'));t.after(()=>fs.rmSync(plain,{recursive:true,force:true}));
 assert.equal(delegationCheck(plain,{gh:fakeGh()}).verdict,'UNKNOWN');
 const local=repository(t);local.git(local.work,'remote','set-url','origin',local.bare);
 assert.match(formatDelegationCheck(delegationCheck(local.work,{gh:fakeGh()})),/GitHubのrepositoryを特定できない/);
 const git=fail=>(cwd,args)=>args.includes(fail)?{status:null,stdout:'',stderr:'',error:Object.assign(Error('timeout'),{code:'ETIMEDOUT'})}:args[0]==='rev-parse'?{status:0,stdout:'/w\n'}:args[0]==='config'?{status:0,stdout:`${URL_}\n`}:{status:0,stdout:'ref: refs/heads/main\tHEAD\nabc\tHEAD\n'};
 assert.match(formatDelegationCheck(delegationCheck('/w',{git:git('ls-remote'),gh:fakeGh()})),/既定branchを解決できない（.*時間切れ）/);
 assert.match(formatDelegationCheck(delegationCheck('/w',{git:git('fetch'),gh:fakeGh()})),/fetchできない（時間切れ）/);
});

test('each marked filing line takes the grantor, date-time and scope above it (reset at headings) or its own',()=>{
 const {grants,others}=filingGrants(['# 委任の記録','付与者: **a**／付与の日時: 2026-12-04T10:00:00+09:00／範囲: このrepository',
  '- Issueの起票（聞かずに行う）: 一','- PRのReady化（聞かずに行う）: 他','```','付与者: code','```',
  '## 別の付与','付与者: b／付与の日時: 2026-12-05T10:00:00Z','- 起票（聞かずに行う）／範囲: example-org/sample: 二','<!-- 付与者: hidden -->',
  '## 見出しのみ','- Issueの起票（聞かずに行う）: 三'].join('\n'));
 assert.equal(others,1);
 assert.deepEqual(grants.map(g=>[g.grantor,g.grantedAt,g.scope]),[['a','2026-12-04T10:00:00+09:00','このrepository'],['b','2026-12-05T10:00:00Z','example-org/sample: 二'],[undefined,undefined,undefined]]);
 const now=Date.parse('2026-12-06T00:00:00Z');
 assert.deepEqual(grantProblems(grants[0],{repo:'example-org/sample',now}),{denied:[],unknown:[]});
 assert.deepEqual(grantProblems(grants[1],{repo:'example-org/sample',now}),{denied:[],unknown:[]},'a scope naming the repository');
 assert.deepEqual(grantProblems(grants[2],{repo:'example-org/sample',now}).denied,['付与者が無い','付与の日時が時差付きのISO 8601でない']);
});

test('the GitHub repository comes from the configured origin URL only',()=>{
 for(const url of ['https://github.com/o/r.git','git@github.com:o/r.git','ssh://git@github.com/o/r','https://user@github.com/o/r/'])assert.deepEqual(githubRepository(url),{host:'github.com',repo:'o/r'},url);
 assert.deepEqual(githubRepository('https://ghe.example.com/o/r.git'),{host:'ghe.example.com',repo:'o/r'});
 for(const url of ['/tmp/remote.git','file:///tmp/r.git','https://github.com/o','https://github.com/../r',''])assert.equal(githubRepository(url),null,url);
 const calls=[];branchProtection({gh:args=>{calls.push(args);return {status:1,stdout:'',stderr:''};},host:'ghe.example.com',repo:'o/r',branch:'release/1',commit:'x'});
 assert.deepEqual(calls[0].slice(0,3),['api','--hostname','ghe.example.com']);assert.equal(calls[0].at(-1),'repos/o/r/branches/release%2F1');
});
