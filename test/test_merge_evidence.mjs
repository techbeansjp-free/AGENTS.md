/**
 * #2314: the merge hook lets `gh pr merge` through only with the evidence a passed merge-check wrote in the Git directory
 * the worktrees share, bound to the repository, PR, HEAD and an expiry; every other command is judged as before (#2186).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync,spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {createHash} from 'node:crypto';
import {toolDecision} from '../src/edit-context.mjs';
import {commonGitDir,writeEvidence,readReviewSettlement,revokeReviewSettlement,revokeEvidence,revokeFailed,EVIDENCE_TTL_MS,EVIDENCE_DIR,FAILURE_DIR} from '../src/merge-evidence.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const H='0123456789abcdef0123456789abcdef01234567',OTHER='f'.repeat(40);
const T0=Date.parse('2026-12-15T00:00:00Z');
const iso=ms=>new Date(ms).toISOString();
// #2437: a pass carries what its check read of the PR (src/merge-check.mjs) and when: by default, read just before T0.
const readOf=(r,{start=T0-2000,end=T0-1000,content={}}={})=>({startedAt:iso(start),finishedAt:iso(end),content:{repo:r.repo,pr:r.pr,head:r.head,base:r.base,baseSha:r.baseSha,checks:[{context:'linux',state:'pass'}],...content}});
const passed=(over={},read={})=>{const r={schema:'asc-merge-check/v1',mode:'before-merge',repo:'o/r',pr:12,head:H,base:'main',baseSha:'c'.repeat(40),passed:true,...over};return {...r,read:readOf(r,read)};};

function repo(t){
 const root=tempDir('asc-merge-evidence-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=(...args)=>{const p=spawnSync('git',args,{cwd:root,encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
 git('init','-q','--template=');
 git('-c','user.name=t','-c','user.email=t@e','commit','-q','--allow-empty','-m','init');
 return {root,git};
}
const decide=(cwd,command,{now=T0+1000,env={}}={})=>toolDecision({session_id:'s',cwd,tool_name:'Bash',tool_input:{command}},{env,now});

test('gh pr merge is refused without passed merge-check evidence, and the reason names the check',t=>{
 const {root}=repo(t);
 const d=decide(root,`gh pr merge 12 --merge --match-head-commit ${H}`);
 assert.equal(d?.decision,'deny');
 assert.match(d.reason,/合格したmerge-checkの記録が無い/);
 assert.match(d.reason,/merge-check <owner\/repo> <PR> --head <完全HEAD> --base <マージ先> --review-status/);
 // Outside a Git checkout nothing can be read: refused too.
 const plain=tempDir('asc-merge-evidence-plain-');t.after(()=>fs.rmSync(plain,{recursive:true,force:true}));
 assert.match(decide(plain,`gh pr merge 12 --match-head-commit ${H}`)?.reason??'',/Gitのcheckoutの中に無く[\s\S]*checkoutへcdしてから/);
});

test('a passed merge-check lets the same repository, PR and HEAD through until it expires',t=>{
 const {root}=repo(t);
 assert.equal(writeEvidence(passed(),{cwd:root,now:T0}).written,true);
 for(const command of [
  `gh pr merge 12 --merge --match-head-commit ${H}`,
  `gh pr merge 12 --repo o/r --squash --match-head-commit=${H}`,
  `gh -R O/R pr merge https://github.com/o/r/pull/12 --match-head-commit ${H}`,
  `gh pr merge --merge --match-head-commit ${H}`,
  `gh pr merge my-branch --match-head-commit ${H}`,
  `gh pr merge 12 -R github.com/o/r --match-head-commit ${H}`,
  `gh pr merge 12 -Ro/r --match-head-commit ${H}`,`GH_REPO=o/r gh pr merge 12 --match-head-commit ${H}`,
  // --auto needs the same pass: merge-check passes only when the required checks have passed.
  `gh pr merge 12 --auto --merge --match-head-commit ${H}`,
 ])assert.equal(decide(root,command),null,command);
 // The other decisions stay: --admin is still asked.
 assert.equal(decide(root,`gh pr merge 12 --admin --match-head-commit ${H}`)?.decision,'ask');
 assert.match(decide(root,`gh pr merge 12 --match-head-commit ${H}`,{now:T0+EVIDENCE_TTL_MS+1})?.reason??'',/期限/);
 // A time before the check (a clock set back past a minute) is no pass either.
 assert.equal(decide(root,`gh pr merge 12 --match-head-commit ${H}`,{now:T0-120000})?.decision,'deny');
});

test('another HEAD, PR or repository, or a HEAD in a variable, is refused',t=>{
 const {root}=repo(t);
 writeEvidence(passed(),{cwd:root,now:T0});
 for(const [command,why] of [
  [`gh pr merge 12 --match-head-commit ${OTHER}`,/記録が無い/],
  [`gh pr merge 13 --match-head-commit ${H}`,/別のrepository・PR（o\/r#12）/],
  [`gh pr merge 12 -R o/other --match-head-commit ${H}`,/別のrepository・PR/],
  // review M1: a value joined to -R, and GH_REPO in the command or in the environment
  [`gh pr merge 12 -Ro/other --match-head-commit ${H}`,/別のrepository・PR/],
  [`gh pr merge 12 -R=o/other --match-head-commit ${H}`,/別のrepository・PR/],
  [`GH_REPO=o/other gh pr merge 12 --match-head-commit ${H}`,/別のrepository・PR/],
  [`export GH_REPO='o/other'; gh pr merge 12 --match-head-commit ${H}`,/別のrepository・PR/],
  [`gh pr merge https://github.com/o/other/pull/12 --match-head-commit ${H}`,/別のrepository・PR/],
  [`gh pr merge https://github.com/o/r/pull/12 -R o/other --match-head-commit ${H}`,/別のrepository・PR/],
  [`H=${H}; gh pr merge 12 --match-head-commit "\${H:?}"`,/変数のため/],
  [`gh pr merge 13 --auto --merge --match-head-commit ${H}`,/別のrepository・PR/],
  // one passed merge does not cover a second one in the same command
  [`gh pr merge 12 --match-head-commit ${H} && gh pr merge 13 --match-head-commit ${OTHER}`,/記録が無い/],
 ])assert.match(decide(root,command)?.reason??'',why,command);
});

test('a failed or mistyped merge-check of the PR or HEAD removes the evidence',t=>{
 const {root}=repo(t);
 const merge=`gh pr merge 12 --match-head-commit ${H}`;
 for(const args of [['o/r','12','--head',H,'--base','main'],['12','--head',H,'--base','main','--light'],['o/r','--head',H]]){
  writeEvidence(passed(),{cwd:root,now:T0});
  assert.equal(decide(root,merge),null);
  assert.equal(revokeEvidence(args,{cwd:root}).length,1,args.join(' '));
  assert.equal(decide(root,merge)?.decision,'deny',args.join(' '));
 }
 // review M2: a failed check of the same PR at another HEAD (a later push) removes it too, and so does one of the same
 // HEAD under another PR number.
 for(const args of [['o/r','12','--head',OTHER,'--base','main'],['o/r','99','--head',H]]){
  writeEvidence(passed(),{cwd:root,now:T0});
  assert.equal(revokeEvidence(args,{cwd:root}).length,1,args.join(' '));
  assert.equal(decide(root,merge)?.decision,'deny',args.join(' '));
 }
 // A check of another PR and HEAD leaves it.
 writeEvidence(passed(),{cwd:root,now:T0});
 assert.equal(revokeEvidence(['o/r','13','--head',OTHER],{cwd:root}).length,0);
 assert.equal(writeEvidence({...passed(),passed:false},{cwd:root}).written,false);
 assert.equal(writeEvidence({...passed(),mode:'after-merge'},{cwd:root}).written,false);
 // A base SHA that was not read is no pass to bind (GitHub always answers baseRefOid).
 assert.equal(writeEvidence({...passed(),baseSha:null},{cwd:root}).written,false);
});

test('a linked worktree and the main checkout share the evidence (git-common-dir)',t=>{
 const {root,git}=repo(t);
 const wt=path.join(root,'.worktrees','w');git('worktree','add','-q','-b','w',wt);
 assert.equal(commonGitDir(wt),fs.realpathSync(path.join(root,'.git')));
 assert.equal(commonGitDir(path.join(wt,'sub','dir')),commonGitDir(root));
 assert.equal(git('rev-parse','--path-format=absolute','--git-common-dir'),commonGitDir(wt));
 writeEvidence(passed(),{cwd:wt,now:T0});
 assert.ok(fs.existsSync(path.join(root,'.git',EVIDENCE_DIR)));
 assert.equal(decide(root,`gh pr merge 12 --match-head-commit ${H}`),null);
 assert.equal(decide(wt,`gh pr merge 12 --match-head-commit ${H}`),null);
});

test('historical settlement and linked worktree preserve the Git common directory path ending in space',{skip:process.platform==='win32'},t=>{
 const {root,git}=repo(t),admin=path.join(root,'git admin '),wt=path.join(root,'linked');
 git('init','-q','--separate-git-dir',admin);git('worktree','add','-q','-b','linked',wt);
 const common=fs.realpathSync(admin);assert.equal(commonGitDir(root),common);assert.equal(commonGitDir(wt),common);
 for(const file of [path.join(root,'.git'),path.join(wt,'.git'),path.join(admin,'worktrees','linked','commondir')]){const line=fs.readFileSync(file,'utf8');fs.writeFileSync(file,line.replace(/\r?\n$/,'\r\n'));}
 assert.equal(commonGitDir(root),common);assert.equal(commonGitDir(wt),common,'CRLF administrative reference files remain valid on POSIX');
 const entries=[{statusSha256:'a'.repeat(64),status:{targetDirectory:wt}}];
 const review={name:'reviewEvidence',status:'pass',repo:'o/r',prBranch:'linked',reviewed:H,mergeBase:OTHER,statusSha256:entries.map(entry=>entry.statusSha256)};
 const result=writeEvidence(passed({items:[review]}),{cwd:wt,now:T0,reviewStatus:entries});assert.equal(result.written,true);assert(result.reviewSettlement);
 assert.equal(readReviewSettlement(common,result.reviewSettlement,entries)?.head,H);
 assert.equal(decide(root,`gh pr merge 12 --match-head-commit ${H}`),null);
});

test('a broken evidence file is no evidence (refused, not asked) and other commands are not judged',t=>{
 const {root}=repo(t);
 const dir=path.join(root,'.git',EVIDENCE_DIR);fs.mkdirSync(dir);
 fs.writeFileSync(path.join(dir,'o__r__12.json'),'{');
 assert.equal(decide(root,`gh pr merge 12 --match-head-commit ${H}`)?.decision,'deny');
 for(const command of ['gh pr view 12','gh pr checks 12 --watch','git status','gh pr merge --help','gh pr merge 12 --disable-auto'])
  assert.equal(decide(root,command),null,command);
 // GH_REPO in the hook's environment names the repository too (review M1).
 writeEvidence(passed(),{cwd:root,now:T0});
 assert.equal(decide(root,`gh pr merge 12 --match-head-commit ${H}`,{env:{GH_REPO:'o/other'}})?.decision,'deny');
 assert.equal(decide(root,`gh pr merge 12 --match-head-commit ${H}`,{env:{GH_REPO:'o/r'}}),null);
 // ASC_MERGE_GUARD=0 turns it off with the rest of the merge guard.
 assert.equal(decide(root,`gh pr merge 12 --match-head-commit ${H}`,{env:{ASC_MERGE_GUARD:'0'}}),null);
});

test('historical review settlement is bound to the exact successful merge check and survives the merge grant expiry',t=>{
 const {root}=repo(t),common=commonGitDir(root),other=repo(t).root;
 const entries=['a','b'].map(char=>({statusSha256:char.repeat(64),status:{targetDirectory:root}}));
 const review={name:'reviewEvidence',status:'pass',repo:'o/r',prBranch:'feature',reviewed:H,mergeBase:OTHER,statusSha256:entries.map(entry=>entry.statusSha256)};
 const result=passed({items:[review]});
 assert.equal(writeEvidence({...result,passed:false},{cwd:root,now:T0,reviewStatus:entries}).reviewSettlement,undefined);
 assert.equal(writeEvidence(result,{cwd:root,now:T0,reviewStatus:[...entries].reverse()}).reviewSettlement,undefined);
 assert.equal(writeEvidence(result,{cwd:other,now:T0,reviewStatus:entries}).reviewSettlement,undefined);
 const outcome=writeEvidence(result,{cwd:root,now:T0,reviewStatus:entries}),id=outcome.reviewSettlement;
 assert.match(id,/^[0-9a-f]{64}$/);
 const receipt=readReviewSettlement(common,id,entries);assert.equal(receipt.repo,'o/r');assert.equal(receipt.pr,12);assert.equal(receipt.head,H);assert.equal(receipt.base,'main');assert.equal(receipt.baseSha,'c'.repeat(40));assert.equal(receipt.mergeBase,OTHER);
 assert.equal(readReviewSettlement(common,id,[...entries].reverse()),null);
 assert.equal(readReviewSettlement(commonGitDir(other),id,entries),null);
 revokeEvidence(['o/r','12','--head',H],{cwd:root});
 assert.equal(decide(root,`gh pr merge 12 --match-head-commit ${H}`)?.decision,'deny');
 assert.deepEqual(readReviewSettlement(common,id,entries),receipt,'historical resolution survives the expiring merge gate');
 const file=path.join(common,EVIDENCE_DIR,'review-settlements',`${id}.json`);fs.writeFileSync(file,JSON.stringify({...receipt,pr:13}));
 assert.equal(readReviewSettlement(common,id,entries),null,'changed receipt bytes cannot keep the original identity');
});

test('supplemental review settlement has the same byte limit as its reader and requires durable readable publication',t=>{
 const {root}=repo(t),common=commonGitDir(root),entries=[{statusSha256:'a'.repeat(64),status:{targetDirectory:root}}];
 const segments=Array.from({length:20},(_,segment)=>({receipt:String(segment).padStart(64,'0'),status:Array.from({length:16},(_,part)=>({file:`/tmp/review-${segment}/part-${part}/status.json`,statusSha256:'b'.repeat(64)})),merged:{repo:'o/r',headRepo:'o/r',pr:segment+1,base:'main',branch:`feature-${segment}`,head:H,commit:OTHER,mergedAt:new Date(T0).toISOString()}}));
 const review={name:'reviewEvidence',status:'pass',repo:'o/r',prBranch:'feature',reviewed:H,mergeBase:OTHER,statusSha256:entries.map(entry=>entry.statusSha256),baseReviews:segments},result=passed({items:[review]});
 const initial=writeEvidence(result,{cwd:root,now:T0,reviewStatus:entries});assert.equal(initial.written,true);assert(initial.reviewSettlement);
 const file=path.join(common,EVIDENCE_DIR,'review-settlements',initial.reviewSettlement+'.json'),size=fs.statSync(file).size;
 segments[0].status[0].file+='x'.repeat(64*1024-size-1);
 const below=writeEvidence(result,{cwd:root,now:T0,reviewStatus:entries});assert.equal(below.written,true);assert.equal(fs.statSync(path.join(common,EVIDENCE_DIR,'review-settlements',below.reviewSettlement+'.json')).size,64*1024-1);assert(readReviewSettlement(common,below.reviewSettlement,entries));
 segments[0].status[0].file+='x';const at=writeEvidence(result,{cwd:root,now:T0,reviewStatus:entries});assert.equal(at.written,true);assert(readReviewSettlement(common,at.reviewSettlement,entries));
 segments[0].status[0].file+='x';const above=writeEvidence(result,{cwd:root,now:T0,reviewStatus:entries});assert.equal(above.written,false,'a record the reader refuses must not produce merge evidence');assert.equal(above.reviewSettlement,undefined);assert.equal(fs.existsSync(at.path),false,'a failed supplemental settlement revokes previous short-lived evidence');
 segments[0].status[0].file='/tmp/review-0/part-0/status.json';
 const rename=fs.renameSync,link=fs.linkSync,lstat=fs.lstatSync;
 for(const failure of ['publication','readback']){
  fs.renameSync=(from,to)=>{if(failure==='publication'&&String(to).includes(path.sep+'review-settlements'+path.sep))throw Object.assign(Error('synthetic EIO'),{code:'EIO'});return rename(from,to);};
  fs.linkSync=(from,to)=>{if(failure==='publication'&&String(to).includes(path.sep+'review-settlements'+path.sep))throw Object.assign(Error('synthetic EIO'),{code:'EIO'});return link(from,to);};
  fs.lstatSync=(file,...args)=>{if(failure==='readback'&&String(file).includes(path.sep+'review-settlements'+path.sep))throw Object.assign(Error('synthetic EIO'),{code:'EIO'});return lstat(file,...args);};
  try{const failed=writeEvidence(result,{cwd:root,now:T0,reviewStatus:entries});assert.equal(failed.written,false,failure);assert.equal(failed.reviewSettlement,undefined);assert.equal(fs.existsSync(at.path),false);}finally{fs.renameSync=rename;fs.linkSync=link;fs.lstatSync=lstat;}
 }
 const reused=writeEvidence(result,{cwd:root,now:T0,reviewStatus:entries});assert.equal(reused.written,true,'normal publication recovers');assert.equal(reused.reviewSettlement,initial.reviewSettlement);const original=fs.readFileSync(file),stat=fs.statSync(file);
 for(const evidence of [reused,initial]){
  revokeEvidence(['o/r','12','--head',H],{cwd:root});revokeReviewSettlement({...result,mergeEvidence:evidence});
  assert.equal(decide(root,`gh pr merge 12 --match-head-commit ${H}`)?.decision,'deny');
  assert(readReviewSettlement(common,initial.reviewSettlement,entries),'neither participant may revoke a published supplemental receipt');assert.deepEqual(fs.readFileSync(file),original);assert.equal(fs.statSync(file).ino,stat.ino);assert.equal(fs.statSync(file).mtimeMs,stat.mtimeMs);
 }
 const fresh=writeEvidence(result,{cwd:root,now:T0+1,reviewStatus:entries});assert.notEqual(fresh.reviewSettlement,initial.reviewSettlement);revokeEvidence(['o/r','12','--head',H],{cwd:root});revokeReviewSettlement({...result,mergeEvidence:fresh});assert(readReviewSettlement(common,fresh.reviewSettlement,entries));
 assert.equal(decide(root,`gh pr merge 12 --match-head-commit ${H}`)?.decision,'deny');assert(readReviewSettlement(common,initial.reviewSettlement,entries));
 fs.appendFileSync(file,'changed');assert.equal(readReviewSettlement(common,initial.reviewSettlement,entries),null,'retention does not accept altered evidence');
});

// #2437: a failure removes only the passes whose read was not after its own, or that read the same content.
const MERGE=`gh pr merge 12 --match-head-commit ${H}`,ARGS=['o/r','12','--head',H,'--base','main'];
const failedRead=(start,end,content={})=>readOf(passed(),{start,end,content:{checks:[{context:'linux',state:'pending'}],...content}});
const sha=content=>createHash('sha256').update(JSON.stringify(content)).digest('hex');
const evidenceFile=root=>path.join(root,'.git',EVIDENCE_DIR,'o__r__12.json');

// (review r0-Q1) The pass kept is one that began reading after the failure's read ended. A pass saved during the
// failure's wait between its reads (#2409 CodeRabbit) read before the failure's last read: it is the first counterexample.
test('#2437 reproduction: a pass that began reading after a failure\'s read ended stays through that failure\'s removal',t=>{
 const {root}=repo(t);
 // The failure read the PR (CI pending) until T0-5000, and was slow to end; meanwhile a check began reading at T0-4000
 // (CI succeeded), passed and wrote its pass at T0. The failure's end then comes.
 assert.equal(writeEvidence(passed({},{start:T0-4000,end:T0-1000}),{cwd:root,now:T0}).written,true);
 assert.deepEqual(revokeFailed(ARGS,{cwd:root,now:T0+500,read:failedRead(T0-9000,T0-5000)}),[]);
 assert.equal(decide(root,MERGE),null,'the pass read after the failure is used');
 assert.equal(fs.readdirSync(path.join(root,'.git',EVIDENCE_DIR,FAILURE_DIR)).filter(name=>name.endsWith('.json')).length,1,'the failure is recorded');
 // A failure of another PR and HEAD stops nothing.
 assert.deepEqual(revokeFailed(['o/r','13','--head',OTHER],{cwd:root,now:T0+600}),[]);
 assert.equal(decide(root,MERGE),null);
});

test('#2437 counterexamples: a pass read before or while the failure read, or of the same content, is removed and not used',t=>{
 for(const [name,pass,failure] of [
  // #2409 timeline: saved during the failure's wait, before its last read (r0-Q1). The later read is other content: the
  // PR changed after the pass, and the hook does not use it (r0-Q2).
  ['saved during the failure\'s wait, before its last read of changed content',{start:T0-9000,end:T0-6000},failedRead(T0-5500,T0-5000)],
  // #2410 review M1: began after the failure began, but may have read CI before the failure did.
  ['overlapping read',{start:T0-6000,end:T0-1000},failedRead(T0-9000,T0-5000)],
  ['began when the failure read ended',{start:T0-5000,end:T0-1000},failedRead(T0-9000,T0-5000)],
  ['the same content read later',{start:T0-4000,end:T0-1000},failedRead(T0-9000,T0-5000,{checks:[{context:'linux',state:'pass'}]})],
  ['an error (content unknown) at its end',{start:T0-4000,end:T0-1000},null],
 ]){
  const {root}=repo(t);
  assert.equal(writeEvidence(passed({},pass),{cwd:root,now:T0}).written,true,name);
  const bytes=fs.readFileSync(evidenceFile(root));
  assert.deepEqual(revokeFailed(ARGS,{cwd:root,now:T0+500,read:failure}),[evidenceFile(root)],name);
  assert.match(decide(root,MERGE)?.reason??'',/記録が無い/,name);
  // A slower check that read as old writes after the failure's removal: it is not written, and put back it is not used.
  assert.match(writeEvidence(passed({},pass),{cwd:root,now:T0+1000}).reason??'',/failed after or while this one read it/,name);
  fs.writeFileSync(evidenceFile(root),bytes);
  assert.match(decide(root,MERGE)?.reason??'',/失効した/,name);
  // A failure record names the PR or the HEAD: one of the same HEAD under another number, or of the same PR at another
  // HEAD, stops it as the removal did before (#2314 review M2).
 }
 for(const args of [['o/r','99','--head',H],['o/r','12','--head',OTHER]]){
  const {root}=repo(t);writeEvidence(passed({},{start:T0-9000,end:T0-6000}),{cwd:root,now:T0});
  revokeFailed(args,{cwd:root,now:T0+500,read:failedRead(T0-5500,T0-5000)});
  assert.equal(decide(root,MERGE)?.decision,'deny',args.join(' '));
 }
 // A pass that began reading after an error ended stays: the error knows no content, only its moment.
 const {root}=repo(t);revokeFailed(ARGS,{cwd:root,now:T0-5000});
 assert.equal(writeEvidence(passed({},{start:T0-4000,end:T0-1000}),{cwd:root,now:T0}).written,true);assert.equal(decide(root,MERGE),null);
 // The same content stops only a pass that began reading by the time the failure was recorded: a rerun after a failure
 // of a read outside the content (the revocation search, a transient unreadable item) reads it again and is used.
 const rerun=repo(t).root;
 revokeFailed(ARGS,{cwd:rerun,now:T0-4500,read:failedRead(T0-9000,T0-5000,{checks:[{context:'linux',state:'pass'}]})});
 assert.equal(writeEvidence(passed({},{start:T0-4000,end:T0-1000}),{cwd:rerun,now:T0}).written,true);assert.equal(decide(rerun,MERGE),null);
});

test('#2437: a pass record without the binding of its read, or whose content does not match it, is not used',t=>{
 const {root}=repo(t),file=evidenceFile(root);
 writeEvidence(passed(),{cwd:root,now:T0});const good=JSON.parse(fs.readFileSync(file,'utf8'));
 assert.equal(decide(root,MERGE),null);
 for(const [name,change] of [
  ['an older ASC wrote it (no binding)',e=>{delete e.readStartedAt;delete e.readFinishedAt;delete e.content;delete e.contentSha256;}],
  ['the content was changed',e=>{e.content.checks=[{context:'linux',state:'pass',runId:'2'}];}],
  ['the digest was changed',e=>{e.contentSha256='0'.repeat(64);}],
  // With a digest that matches the changed content: the content still has to name the record's PR, HEAD and base.
  ['the content names another HEAD',e=>{e.content.head=OTHER;e.contentSha256=sha(e.content);}],
  ['the content names another base SHA',e=>{e.content.baseSha='d'.repeat(40);e.contentSha256=sha(e.content);}],
  ['the content names another PR',e=>{e.content.pr=13;e.contentSha256=sha(e.content);}],
  ['the read began more than the expiry before the pass',e=>{e.readStartedAt=iso(T0-EVIDENCE_TTL_MS-1);}],
  ['the read ended after the pass',e=>{e.readFinishedAt=iso(T0+1);}],
  // Fail closed: a field missing from both the record and its content (undefined===undefined) binds nothing.
  ['no repository in the record or its content',e=>{delete e.repo;delete e.content.repo;e.contentSha256=sha(e.content);}],
  ['no PR in the record or its content',e=>{delete e.pr;delete e.content.pr;e.contentSha256=sha(e.content);}],
  ['no base in the record or its content',e=>{delete e.base;delete e.content.base;e.contentSha256=sha(e.content);}],
  ['no base SHA in the record or its content',e=>{e.baseSha=null;e.content.baseSha=null;e.contentSha256=sha(e.content);}],
  ['a PR that is not a number',e=>{e.pr='12';e.content.pr='12';e.contentSha256=sha(e.content);}],
 ]){
  const e=structuredClone(good);change(e);fs.writeFileSync(file,JSON.stringify(e));
  // Without a PR or repository in the command, only the binding decides.
  assert.match(decide(root,`gh pr merge --match-head-commit ${H}`)?.reason??'',/束縛が無いか、記録の内容と一致しない/,name);
  assert.equal(decide(root,MERGE)?.decision,'deny',name);
 }
 // The writer refuses a result without the read, or with one that does not match its PR.
 const {read,...unbound}=passed();assert.ok(read);
 assert.match(writeEvidence(unbound,{cwd:root,now:T0}).reason,/does not record what merge-check read/);
 assert.match(writeEvidence(passed({},{content:{head:OTHER}}),{cwd:root,now:T0}).reason,/does not match its PR/);
 assert.match(writeEvidence(passed({},{start:T0-EVIDENCE_TTL_MS-1}),{cwd:root,now:T0}).reason,/does not match its PR/);
 // A failure that removed it also stops the binding-less record a mixed-version ASC might write later.
 fs.writeFileSync(file,JSON.stringify({...good,readStartedAt:undefined}));revokeFailed(ARGS,{cwd:root,now:T0+1});assert.equal(fs.existsSync(file),false);
});

test('#2437: a failure record that cannot be written removes every pass it names, and old records are pruned',t=>{
 const {root}=repo(t),dir=path.join(root,'.git',EVIDENCE_DIR);
 writeEvidence(passed({},{start:T0-4000,end:T0-1000}),{cwd:root,now:T0});
 fs.writeFileSync(path.join(dir,FAILURE_DIR),'not a directory');
 assert.deepEqual(revokeFailed(ARGS,{cwd:root,now:T0+500,read:failedRead(T0-9000,T0-5000)}),[evidenceFile(root)],'fail closed as before #2437');
 fs.rmSync(path.join(dir,FAILURE_DIR));
 revokeFailed(ARGS,{cwd:root,now:T0-4*EVIDENCE_TTL_MS});
 revokeFailed(['o/r','13'],{cwd:root,now:T0});
 const names=fs.readdirSync(path.join(dir,FAILURE_DIR));
 assert.equal(names.length,1,'a record older than any live pass could have read is removed');assert.match(names[0],new RegExp(`^${T0}-`));
 // A broken record that cannot be read stops nothing it does not name; one whose end is unreadable stops what it names.
 fs.writeFileSync(path.join(dir,FAILURE_DIR,'broken.json'),'{');
 writeEvidence(passed({},{start:T0+100,end:T0+200}),{cwd:root,now:T0+300});assert.equal(decide(root,MERGE,{now:T0+400}),null);
 fs.writeFileSync(path.join(dir,FAILURE_DIR,'unknown-end.json'),JSON.stringify({schema:'asc-merge-failure/v1',prs:[12],heads:[],readFinishedAt:'later',contentSha256:null,recordedAt:iso(T0)}));
 assert.match(decide(root,MERGE,{now:T0+400})?.reason??'',/失効した/);
 // The next failure record removes it, so it does not stop the passes for ever.
 fs.writeFileSync(path.join(dir,FAILURE_DIR,'unknown-end.json'),JSON.stringify({schema:'asc-merge-failure/v1',prs:[12],heads:[],readFinishedAt:iso(T0),contentSha256:null,recordedAt:'later'}));
 assert.match(decide(root,MERGE,{now:T0+400})?.reason??'',/失効した/);
 revokeFailed(['o/r','13'],{cwd:root,now:T0+500});assert.equal(fs.existsSync(path.join(dir,FAILURE_DIR,'unknown-end.json')),false);
});

test('#2437 review M1: a failed CLI merge-check records what it read, and a pass read after it is used',{skip:process.platform==='win32'},t=>{
 const {root}=repo(t),bin=path.join(root,'fake-bin');fs.mkdirSync(bin);
 // A PR whose HEAD is not the expected one: the check reads the PR whole and fails (exit 2).
 const pr={number:12,state:'OPEN',isDraft:false,merged:false,headRefOid:OTHER,headRefName:'feature',headRepository:{nameWithOwner:'o/r'},baseRefName:'main',baseRefOid:'c'.repeat(40),mergeStateStatus:'CLEAN',body:'',comments:{totalCount:0},closingIssuesReferences:{totalCount:0,nodes:[]},reviewThreads:{totalCount:0,pageInfo:{hasNextPage:false},nodes:[]}};
 fs.writeFileSync(path.join(bin,'gh'),`#!${process.execPath}\nif(process.argv[3]==='graphql')process.stdout.write(JSON.stringify({data:{repository:{pullRequest:${JSON.stringify(pr)}}}}));else{process.stderr.write('HTTP 502');process.exit(1);}\n`,{mode:0o755});
 const env={...process.env,PATH:`${bin}${path.delimiter}${process.env.PATH}`};delete env.NODE_OPTIONS;
 const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
 const run=spawnSync(process.execPath,[cli,'merge-check','o/r','12','--head',H,'--base','main','--reviewed',H],{encoding:'utf8',env,cwd:root});
 assert.equal(run.status,2,run.stderr);
 const result=JSON.parse(run.stdout.trim().split('\n').at(-1));assert.equal(result.read.content.head,OTHER);
 const dir=path.join(root,'.git',EVIDENCE_DIR,FAILURE_DIR),names=fs.readdirSync(dir).filter(name=>name.endsWith('.json'));assert.equal(names.length,1);
 const record=JSON.parse(fs.readFileSync(path.join(dir,names[0]),'utf8'));
 assert.equal(record.contentSha256,sha(result.read.content),'the failure is bound to what it read');assert.equal(record.readFinishedAt,result.observedAt);
 assert.deepEqual([record.prs,record.heads],[[12],[H]]);
 // A pass that began reading after the failure's read ended is written and used; one that began before is not.
 const end=Date.parse(result.observedAt),now=Math.max(end,Date.parse(record.recordedAt))+3000;
 assert.equal(writeEvidence(passed({},{start:end-1,end:end+1}),{cwd:root,now}).written,false);
 assert.equal(writeEvidence(passed({},{start:end+1,end:end+2}),{cwd:root,now}).written,true);
 assert.equal(decide(root,MERGE,{now:now+1}),null);
});

// #2441 CodeRabbit: failure records that cannot be listed or read are not "no failure".
test('#2437: unreadable failure records stop the writer and the hook, and a failure then removes every pass it names',t=>{
 for(const [name,spoil] of [
  ['a record that is not a regular file',dir=>fs.mkdirSync(path.join(dir,FAILURE_DIR,'not-a-file.json'),{recursive:true})],
  ['a failure directory that cannot be listed',dir=>fs.writeFileSync(path.join(dir,FAILURE_DIR),'not a directory')],
 ]){
  const {root}=repo(t),dir=path.join(root,'.git',EVIDENCE_DIR);
  assert.equal(writeEvidence(passed({},{start:T0-4000,end:T0-1000}),{cwd:root,now:T0}).written,true,name);
  assert.equal(decide(root,MERGE),null,name);
  spoil(dir);
  assert.match(decide(root,MERGE)?.reason??'',/失敗の記録（[^）]*failures）を読めず/,name);
  assert.equal(writeEvidence(passed({},{start:T0-4000,end:T0-1000}),{cwd:root,now:T0}).written,false,name);
  // A failure read after the pass would leave it; its record cannot be read back, so every pass it names goes.
  assert.deepEqual(revokeFailed(ARGS,{cwd:root,now:T0+500,read:failedRead(T0-9000,T0-5000)}),[evidenceFile(root)],name);
 }
});

test('#2437: a pass larger than the hook reads is not written, and a slower check does not replace a later read\'s pass',t=>{
 const {root}=repo(t),file=evidenceFile(root);
 const big=writeEvidence(passed({},{content:{note:'x'.repeat(64*1024)}}),{cwd:root,now:T0});
 assert.equal(big.written,false);assert.match(big.reason,/exceeds the 64 KiB/);assert.equal(fs.existsSync(file),false);
 // The check that began reading later passed first; the slower one, which read before it, does not replace it.
 assert.equal(writeEvidence(passed({},{start:T0-2000,end:T0-1000}),{cwd:root,now:T0}).written,true);
 const later=fs.readFileSync(file,'utf8');
 // It is no failure (review M1): the CLI neither fails nor records a failure, which would stop the later pass too.
 const slower=writeEvidence(passed({},{start:T0-3000,end:T0-500}),{cwd:root,now:T0+100});
 assert.equal(slower.written,false);assert.equal(slower.superseded,true);assert.equal(slower.path,file);assert.match(slower.reason,/began reading later/);
 assert.equal(fs.readFileSync(file,'utf8'),later);assert.equal(decide(root,MERGE),null);
 // A lock left by a check that died is taken over after it goes stale; a live one is waited for.
 const lock=`${file}.lock`;fs.mkdirSync(lock);const old=new Date(Date.now()-60000);fs.utimesSync(lock,old,old);
 // (CodeRabbit) Every removal of a lock (a release, a take-over) holds the short `.reclaim` lock from its judgement to
 // the rename: while another holds it, the stale lock is neither taken over nor replaced, and the writer writes nothing.
 fs.mkdirSync(`${lock}.reclaim`);const before=fs.statSync(lock);
 const blocked=writeEvidence(passed({},{start:T0-1000,end:T0-900}),{cwd:root,now:T0+200});
 assert.equal(blocked.written,false);assert.match(blocked.reason,/\.reclaim is held by another merge-check .*: remove it if no merge-check is running/);const after=fs.statSync(lock);assert.deepEqual([after.ino,after.mtimeMs],[before.ino,before.mtimeMs],'the stale lock is left as it was');
 fs.rmSync(`${lock}.reclaim`,{recursive:true});
 assert.equal(writeEvidence(passed({},{start:T0-1000,end:T0-900}),{cwd:root,now:T0+200}).written,true);assert.equal(fs.existsSync(lock),false);assert.equal(fs.existsSync(`${lock}.reclaim`),false);
 // A failure judges the pass in the file under its lock: the pass now there, read after the failure, stays.
 const failure=failedRead(T0-9000,T0-1500);
 assert.deepEqual(revokeFailed(ARGS,{cwd:root,now:T0+300,read:failure}),[]);assert.equal(decide(root,MERGE,{now:T0+400}),null);
});

test('#2437 review: a superseded pass saves its own review settlement, and a later error revokes it as for a written pass',t=>{
 const {root}=repo(t),common=commonGitDir(root);
 const entries=[{statusSha256:'a'.repeat(64),status:{targetDirectory:root}}];
 const review={name:'reviewEvidence',status:'pass',repo:'o/r',prBranch:'feature',reviewed:H,mergeBase:OTHER,statusSha256:entries.map(entry=>entry.statusSha256)};
 assert.equal(writeEvidence(passed({},{start:T0-2000,end:T0-1000}),{cwd:root,now:T0}).written,true);
 const slower=passed({items:[review]},{start:T0-3000,end:T0-500}),e=writeEvidence(slower,{cwd:root,now:T0+100,reviewStatus:entries});
 assert.equal(e.superseded,true);assert(readReviewSettlement(common,e.reviewSettlement,entries),'its own receipt is saved');
 revokeReviewSettlement({...slower,mergeEvidence:e});
 assert.equal(readReviewSettlement(common,e.reviewSettlement,entries),null,'revoked on the error');
 assert.equal(decide(root,MERGE,{now:T0+200}),null,'the later pass stays');
});

test('#2437 CodeRabbit: a stopped later pass does not supersede, a lock not had removes nothing, and a live lock is not taken',t=>{
 const {root}=repo(t),file=evidenceFile(root),lock=`${file}.lock`;
 // The later pass read the failure's content before the failure was recorded: it is stopped, and was put back after the removal.
 const same={checks:[{context:'linux',state:'pending'}]};
 assert.equal(writeEvidence(passed({},{start:T0-2000,end:T0-1000,content:same}),{cwd:root,now:T0}).written,true);
 const stoppedBytes=fs.readFileSync(file);
 revokeFailed(ARGS,{cwd:root,now:T0+500,read:failedRead(T0-9000,T0-5000)});fs.writeFileSync(file,stoppedBytes);
 assert.match(decide(root,MERGE,{now:T0+600})?.reason??'',/失効した/);
 // A pass that began reading before it, after the failure's read ended, of other content, is written and used.
 const earlier=writeEvidence(passed({},{start:T0-3000,end:T0-400}),{cwd:root,now:T0+700});
 assert.equal(earlier.written,true,earlier.reason);assert.equal(decide(root,MERGE,{now:T0+800}),null);
 // A live lock held by another check: a failure judges and removes under the short lock, which the holder also takes
 // for its write, and neither takes nor removes that lock.
 fs.mkdirSync(lock);fs.writeFileSync(path.join(lock,'owner'),'another');
 assert.deepEqual(revokeFailed(ARGS,{cwd:root,now:T0+900,read:null}),[file]);
 assert.match(decide(root,MERGE,{now:T0+1000})?.reason??'',/記録が無い/);
 assert.equal(fs.readFileSync(path.join(lock,'owner'),'utf8'),'another');
 fs.rmSync(lock,{recursive:true});
 // (CodeRabbit) The short lock left by a process that died (its id names no process): no writer can rename into the
 // file, so a failure judges the file as it is and removes a pass it stops (an older hook does not read the failure
 // records). A writer is told so at once.
 assert.equal(writeEvidence(passed({},{start:T0+950,end:T0+960}),{cwd:root,now:T0+970}).written,true);
 const deadPid=spawnSync(process.execPath,['-e','']).pid;fs.mkdirSync(`${lock}.reclaim`);fs.writeFileSync(path.join(`${lock}.reclaim`,'pid'),String(deadPid));
 assert.match(writeEvidence(passed({},{start:T0+975,end:T0+976}),{cwd:root,now:T0+977}).reason??'',/is left by a merge-check that stopped/);
 assert.deepEqual(revokeFailed(ARGS,{cwd:root,now:T0+980,read:null}),[file]);
 fs.rmSync(`${lock}.reclaim`,{recursive:true});
});

// (CodeRabbit) A failure whose short lock is held by a live holder waits for it, and judges what the holder wrote: the
// holder's new pass, read after the failure, is not removed.
test('#2437 CodeRabbit: a failure waits past LOCK_WAIT_MS for a live holder of the short lock and keeps the pass it wrote',{skip:process.platform==='win32'},async t=>{
 const {root}=repo(t),file=evidenceFile(root),lock=`${file}.lock`,side=tempDir('asc-merge-guard-holder-');t.after(()=>fs.rmSync(side,{recursive:true,force:true}));
 assert.equal(writeEvidence(passed({},{start:T0-9500,end:T0-9400}),{cwd:root,now:T0}).written,true);const stoppedBytes=fs.readFileSync(file);
 assert.equal(writeEvidence(passed({},{start:T0-1000,end:T0-900}),{cwd:root,now:T0+50}).written,true);const newer=path.join(side,'newer.json');fs.copyFileSync(file,newer);
 fs.writeFileSync(file,stoppedBytes);
 // The holder: takes the short lock, writes its id, waits 6 seconds (past the 5 of LOCK_WAIT_MS), puts its new pass in
 // place and lets the lock go.
 const guard=`${lock}.reclaim`,ready=path.join(side,'ready');
 const holder=spawn(process.execPath,['-e',`const fs=require('node:fs'),path=require('node:path');fs.mkdirSync(${JSON.stringify(guard)});fs.writeFileSync(path.join(${JSON.stringify(guard)},'pid'),String(process.pid));fs.writeFileSync(${JSON.stringify(ready)},'');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,6000);fs.copyFileSync(${JSON.stringify(newer)},${JSON.stringify(file)});fs.rmSync(${JSON.stringify(guard)},{recursive:true,force:true});`],{stdio:'ignore'});
 t.after(()=>{if(holder.exitCode===null)holder.kill();});
 const done=new Promise(resolve=>holder.on('close',resolve));
 for(let i=0;i<3000&&!fs.existsSync(ready);i++)await delay(10);assert(fs.existsSync(ready));
 const began=Date.now();
 assert.deepEqual(revokeFailed(ARGS,{cwd:root,now:T0+500,read:failedRead(T0-9000,T0-5000)}),[],'the new pass is not removed');
 assert(Date.now()-began>5000,'the failure waited past LOCK_WAIT_MS');
 await done;
 assert.deepEqual(fs.readFileSync(file),fs.readFileSync(newer));assert.equal(decide(root,MERGE,{now:T0+600}),null);
});

// (CodeRabbit) An older hook does not read the failure records: a failure that does not get the short lock in its wait
// (a live holder that keeps it) judges and removes the stopped pass without it, and leaves a pass it does not stop.
test('#2437 CodeRabbit: a failure that does not get the short lock in its wait still removes the pass it stops',t=>{
 const {root}=repo(t),file=evidenceFile(root),guard=`${file}.lock.reclaim`;
 assert.equal(writeEvidence(passed({},{start:T0-9500,end:T0-9400}),{cwd:root,now:T0}).written,true);
 fs.mkdirSync(guard);fs.writeFileSync(path.join(guard,'pid'),String(process.pid)); // a live holder
 t.after(()=>fs.rmSync(guard,{recursive:true,force:true}));
 assert.deepEqual(revokeFailed(ARGS,{cwd:root,now:T0+500,read:failedRead(T0-9000,T0-5000),wait:50}),[file]);
 assert.equal(fs.existsSync(file),false,'an older hook finds no pass to use');
 fs.rmSync(guard,{recursive:true});
 assert.equal(writeEvidence(passed({},{start:T0-1000,end:T0-900}),{cwd:root,now:T0+600}).written,true);
 fs.mkdirSync(guard);fs.writeFileSync(path.join(guard,'pid'),String(process.pid));
 assert.deepEqual(revokeFailed(ARGS,{cwd:root,now:T0+700,read:failedRead(T0-9000,T0-5000),wait:50}),[],'a pass read after the failure stays');
 assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).readStartedAt,iso(T0-1000));
});

// (CodeRabbit) A failure stops after judging a pass and before removing it, holding the short lock; a check that began
// reading after the failure comes meanwhile. It writes nothing until the removal is done, and then writes its pass.
test('#2437 CodeRabbit: a pass is not written between a failure\'s judgement and its removal',{skip:process.platform==='win32'},async t=>{
 const {root}=repo(t),file=evidenceFile(root),lock=`${file}.lock`,sync=tempDir('asc-merge-revoke-order-');t.after(()=>fs.rmSync(sync,{recursive:true,force:true}));
 assert.equal(writeEvidence(passed({},{start:T0-9500,end:T0-9400}),{cwd:root,now:T0}).written,true);const stoppedBytes=fs.readFileSync(file);
 const module=new URL('../src/merge-evidence.mjs',import.meta.url).href,paused=path.join(sync,'paused'),go=path.join(sync,'go'),tried=path.join(sync,'tried');
 const pause=path.join(sync,'pause.mjs'),mark=path.join(sync,'mark.mjs');
 fs.writeFileSync(pause,`import fs from 'node:fs';const original=fs.rmSync;fs.rmSync=(first,...rest)=>{if(String(first)===${JSON.stringify(file)}&&!fs.existsSync(${JSON.stringify(paused)})){fs.writeFileSync(${JSON.stringify(paused)},'');const until=Date.now()+40000;while(!fs.existsSync(${JSON.stringify(go)})&&Date.now()<until)Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10);}return original(first,...rest);};\n`);
 fs.writeFileSync(mark,`import fs from 'node:fs';const mkdir=fs.mkdirSync;fs.mkdirSync=(p,...rest)=>{try{return mkdir(p,...rest);}catch(error){if(String(p)===${JSON.stringify(lock+'.reclaim')}&&error.code==='EEXIST')fs.writeFileSync(${JSON.stringify(tried)},'');throw error;}};\n`);
 const procs=[];t.after(()=>{for(const p of procs)if(p.exitCode===null)p.kill();});
 const child=(name,preload,code,args)=>new Promise(resolve=>{
  const p=spawn(process.execPath,['--import',preload,'--input-type=module','-e',`import {writeEvidence,revokeFailed} from ${JSON.stringify(module)};const a=JSON.parse(process.argv[1]);process.stdout.write(JSON.stringify(${code}));`,JSON.stringify(args)],{stdio:['ignore','pipe','pipe']});procs.push(p);
  let out='',err='';p.stdout.on('data',d=>{out+=d;});p.stderr.on('data',d=>{err+=d;});p.on('close',status=>resolve({name,status,out,err}));
 });
 const until=async check=>{for(let i=0;i<3000&&!check();i++)await delay(10);assert(check());};
 const failure=child('failure',pause,'revokeFailed(a.args,{cwd:a.root,now:a.now,read:a.read})',{args:ARGS,root,now:T0+500,read:failedRead(T0-9000,T0-5000)});
 await until(()=>fs.existsSync(paused));
 assert(fs.existsSync(`${lock}.reclaim`),'the failure holds the short lock between its judgement and its removal');
 const writer=child('writer',mark,'writeEvidence(a.result,{cwd:a.root,now:a.now})',{result:passed({},{start:T0-1000,end:T0-900}),root,now:T0+600});
 await until(()=>fs.existsSync(tried));
 assert.deepEqual(fs.readFileSync(file),stoppedBytes,'the writer has written nothing yet');
 fs.writeFileSync(go,'');
 const [rf,rw]=await Promise.all([failure,writer]);
 for(const r of [rf,rw])assert.equal(r.status,0,`${r.name}: ${r.err}`);
 assert.deepEqual(JSON.parse(rf.out),[file]);assert.equal(JSON.parse(rw.out).written,true,rw.out);
 assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).readStartedAt,iso(T0-1000),'the later read\'s pass is written after the removal');
 assert.equal(decide(root,MERGE,{now:T0+700}),null);
 assert.equal(fs.existsSync(lock),false);assert.equal(fs.existsSync(`${lock}.reclaim`),false);
});

// (CodeRabbit) A writer stops before its rename, holding the short lock past a failure's wait; the failure removes
// without it (nothing is there yet). The writer renames and stops again before it judges again: a hook before #2437
// (which does not read the failure records) does not use the pass in place, whose `expiresAt` is not a time, and this
// hook refuses it by the failure record. Let go, the writer takes its pass back.
// The merge hook and the removal of src/merge-evidence.mjs before #2437 (entries, mergeEvidenceDecision, revokeEvidence).
const OLD_SCHEMA='asc-merge-evidence/v1';
const oldHookUses=(file,now)=>{try{const e=JSON.parse(fs.readFileSync(file,'utf8'));const t=Date.parse(e.expiresAt),p=Date.parse(e.passedAt);return e?.schema===OLD_SCHEMA&&Number.isFinite(t)&&Number.isFinite(p)&&p<=now+60000&&now<t;}catch{return false;}};
const oldRemove=(dir,pr,head)=>{for(const name of fs.readdirSync(dir).filter(n=>n.endsWith('.json'))){const file=path.join(dir,name);try{const e=JSON.parse(fs.readFileSync(file,'utf8'));if(e?.schema===OLD_SCHEMA&&(e.pr===pr||String(e.head).toLowerCase()===head))fs.rmSync(file,{force:true});}catch{/* as before #2437 */}}};
test('#2437 CodeRabbit: a pass renamed after a failure removed without the short lock is used by no hook and taken back',{skip:process.platform==='win32'},async t=>{
 const {root}=repo(t),file=evidenceFile(root),lock=`${file}.lock`,sync=tempDir('asc-merge-late-rename-');t.after(()=>fs.rmSync(sync,{recursive:true,force:true}));
 fs.mkdirSync(path.dirname(file),{recursive:true});
 const module=new URL('../src/merge-evidence.mjs',import.meta.url).href,at=name=>path.join(sync,name),pause=at('pause.mjs');
 const stop=n=>`fs.writeFileSync(${JSON.stringify(at(`paused${n}`))},'');{const until=Date.now()+40000;while(!fs.existsSync(${JSON.stringify(at(`go${n}`))})&&Date.now()<until)Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10);}`;
 fs.writeFileSync(pause,`import fs from 'node:fs';const original=fs.renameSync;fs.renameSync=(first,...rest)=>{if(!(String(first).startsWith(${JSON.stringify(file+'.')})&&String(first).endsWith('.tmp')))return original(first,...rest);${stop(1)}const r=original(first,...rest);${stop(2)}return r;};\n`);
 const p=spawn(process.execPath,['--import',pause,'--input-type=module','-e',`import {writeEvidence} from ${JSON.stringify(module)};process.stdout.write(JSON.stringify(writeEvidence(JSON.parse(process.argv[1]),{cwd:process.argv[2],now:Number(process.argv[3])})));`,JSON.stringify(passed({},{start:T0-2000,end:T0-1500})),root,String(T0)],{stdio:['ignore','pipe','pipe']});
 t.after(()=>{if(p.exitCode===null)p.kill();});
 let out='',err='';p.stdout.on('data',d=>{out+=d;});p.stderr.on('data',d=>{err+=d;});const done=new Promise(resolve=>p.on('close',resolve));
 const until=async name=>{for(let i=0;i<3000&&!fs.existsSync(at(name));i++)await delay(10);assert(fs.existsSync(at(name)),name);};
 await until('paused1');
 assert(fs.existsSync(`${lock}.reclaim`),'the writer holds the short lock before its rename');
 // The failure read while the writer did (its read ended at T0-1000), and gives up the short lock at once.
 assert.deepEqual(revokeFailed(ARGS,{cwd:root,now:T0+500,read:failedRead(T0-3000,T0-1000),wait:50}),[]);
 fs.writeFileSync(at('go1'),'');
 await until('paused2');
 assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).format,2,'the pass is in place');
 assert.equal(oldHookUses(file,T0+600),false,'a hook before #2437 does not use it');
 assert.equal(decide(root,MERGE,{now:T0+600})?.decision,'deny','this hook refuses it by the failure record');
 fs.writeFileSync(at('go2'),'');
 assert.equal(await done,0,err);
 const r=JSON.parse(out);
 assert.equal(r.written,false,out);assert.equal(r.stopped,true,out);
 assert.equal(fs.existsSync(file),false,'no pass is left');
 assert.equal(fs.existsSync(lock),false);assert.equal(fs.existsSync(`${lock}.reclaim`),false);
});

// (review M1) Hooks and merge-checks of both sides of #2437 share the evidence directory: a hook before #2437 does not
// use a pass this writes; a merge-check before #2437 removes it by PR or HEAD when it runs or fails; this hook does not use
// a pass a merge-check before #2437 wrote (no binding of its read), and a failure removes it.
test('#2437 review M1: passes and removals of a merge-check before #2437 and of this one do not let a stopped pass through',t=>{
 const {root}=repo(t),file=evidenceFile(root),dir=path.dirname(file);
 assert.equal(writeEvidence(passed(),{cwd:root,now:T0}).written,true);
 assert.equal(decide(root,MERGE,{now:T0+100}),null,'this hook uses it');
 assert.equal(oldHookUses(file,T0+100),false,'a hook before #2437 does not');
 oldRemove(dir,12,H);assert.equal(fs.existsSync(file),false,'a merge-check before #2437 removes it');
 assert.equal(decide(root,MERGE,{now:T0+100})?.decision,'deny');
 // A pass from before #2437: no format, its expiry in expiresAt.
 const e=passed();fs.writeFileSync(file,JSON.stringify({schema:OLD_SCHEMA,repo:e.repo,pr:e.pr,head:e.head,base:e.base,baseSha:e.baseSha,passedAt:iso(T0),expiresAt:iso(T0+EVIDENCE_TTL_MS)}));
 assert.equal(oldHookUses(file,T0+100),true);
 assert.match(decide(root,MERGE,{now:T0+100})?.reason??'',/束縛が無い/,'this hook does not use it');
 assert.deepEqual(revokeFailed(ARGS,{cwd:root,now:T0+500,read:failedRead(T0+200,T0+300)}),[file],'a failure removes it');
});

// (CodeRabbit) Processes in a controlled order: A stops at a point under the short lock (`.reclaim`); B, which began
// reading later, comes meanwhile and marks each try for the short lock that finds it held (EEXIST), so the checks run
// after B has met A's. B changes nothing until A is through, and then writes its pass. A, having taken a lock over,
// tries at once whatever its wait (src/merge-evidence.mjs withLock); B waits up to LOCK_WAIT_MS from its first try, and
// the test lets A go as soon as B has come.
async function ordered(t,{stopIn,stopAt,before=()=>{},whileStopped}){
 const {root}=repo(t),file=evidenceFile(root),lock=`${file}.lock`,sync=tempDir('asc-merge-lock-order-');t.after(()=>fs.rmSync(sync,{recursive:true,force:true}));
 before({root,file,lock});
 const module=new URL('../src/merge-evidence.mjs',import.meta.url).href,paused=path.join(sync,'a-paused'),go=path.join(sync,'go'),target=stopAt({file,lock});
 const preload=path.join(sync,'pause.mjs');
 fs.writeFileSync(preload,`import fs from 'node:fs';const original=fs.${stopIn};fs.${stopIn}=(first,...rest)=>{if(String(first)===${JSON.stringify(target)}&&!fs.existsSync(${JSON.stringify(paused)})){fs.writeFileSync(${JSON.stringify(paused)},'');const until=Date.now()+40000;while(!fs.existsSync(${JSON.stringify(go)})&&Date.now()<until)Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10);}return original(first,...rest);};\n`);
 const procs=[];t.after(()=>{for(const p of procs)if(p.exitCode===null)p.kill();}); // not left paused on a failure
 const child=(name,result,now,extra=[])=>new Promise(resolve=>{
  const p=spawn(process.execPath,[...extra,'--input-type=module','-e',`import {writeEvidence} from ${JSON.stringify(module)};process.stdout.write(JSON.stringify(writeEvidence(JSON.parse(process.argv[1]),{cwd:process.argv[2],now:Number(process.argv[3])})));`,JSON.stringify(result),root,String(now)],{stdio:['ignore','pipe','pipe']});procs.push(p);
  let out='',err='';p.stdout.on('data',d=>{out+=d;});p.stderr.on('data',d=>{err+=d;});p.on('close',code=>resolve({name,code,out,err}));
 });
 const until=async check=>{for(let i=0;i<3000&&!check();i++)await delay(10);assert(check());};
 const a=child('A',passed({},{start:T0-2000,end:T0-1500}),T0,['--import',preload]);
 await until(()=>fs.existsSync(paused));
 assert(fs.existsSync(`${lock}.reclaim`),'A holds the short lock where it stopped');
 const state=whileStopped.prepare?.({lock});
 const tried=path.join(sync,'b-tried'),mark=path.join(sync,'mark.mjs');
 fs.writeFileSync(mark,`import fs from 'node:fs';const mkdir=fs.mkdirSync;fs.mkdirSync=(p,...rest)=>{try{return mkdir(p,...rest);}catch(error){if(String(p)===${JSON.stringify(lock+'.reclaim')}&&error.code==='EEXIST')fs.writeFileSync(${JSON.stringify(tried)},'');throw error;}};\n`);
 const b=child('B',passed({},{start:T0-1000,end:T0-900}),T0+100,['--import',mark]);
 await until(()=>fs.existsSync(tried));
 whileStopped.check({lock,state});assert.equal(fs.existsSync(file),false,'B wrote nothing');
 fs.writeFileSync(go,'');
 const results=await Promise.all([a,b]);
 for(const r of results)assert.equal(r.code,0,`${r.name}: ${r.err}`);
 const [ra,rb]=results.map(r=>JSON.parse(r.out));
 assert.equal(rb.written,true,JSON.stringify(rb));assert(ra.written===true||ra.superseded===true,JSON.stringify(ra));
 assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).readStartedAt,iso(T0-1000),'the pass of the later read is the one kept');
 assert.equal(fs.existsSync(lock),false);assert.equal(fs.existsSync(`${lock}.reclaim`),false);assert.equal(decide(root,MERGE,{now:T0+200}),null);
}
test('#2437 CodeRabbit: a take-over of a stale lock and another process\'s take-over do not interleave',{skip:process.platform==='win32'},t=>ordered(t,{
 // A has judged a stale lock and stops in its rename of it.
 before:({lock})=>{fs.mkdirSync(lock,{recursive:true});fs.writeFileSync(path.join(lock,'owner'),'dead');const old=new Date(Date.now()-60000);fs.utimesSync(lock,old,old);},
 stopIn:'renameSync',stopAt:({lock})=>lock,
 whileStopped:{check:({lock})=>assert.equal(fs.readFileSync(path.join(lock,'owner'),'utf8'),'dead','B neither took over nor replaced the stale lock A judged')},
}));
test('#2437 CodeRabbit: a lock made but not yet owned is not taken over, even past LOCK_STALE_MS',{skip:process.platform==='win32'},t=>ordered(t,{
 // A has made the lock and stops before writing its owner; meanwhile the lock looks stale.
 before:({file})=>fs.mkdirSync(path.dirname(file),{recursive:true}),
 stopIn:'writeFileSync',stopAt:({lock})=>path.join(lock,'owner'),
 whileStopped:{
  prepare:({lock})=>{const old=new Date(Date.now()-60000);fs.utimesSync(lock,old,old);return fs.statSync(lock).ino;},
  check:({lock,state})=>{assert.equal(fs.statSync(lock).ino,state,'B did not take A\'s lock over');assert.equal(fs.existsSync(path.join(lock,'owner')),false);},
 },
}));

test('#2437 CodeRabbit: a lock whose owner cannot be written is not left, a holder that lost its lock changes nothing, and a stopped pass settles its reviews',t=>{
 const {root}=repo(t),common=commonGitDir(root),file=evidenceFile(root),lock=`${file}.lock`;
 const write=fs.writeFileSync,mkdir=fs.mkdirSync;
 fs.writeFileSync=(target,...rest)=>{if(String(target)===path.join(lock,'owner'))throw Object.assign(Error('synthetic EIO'),{code:'EIO'});return write(target,...rest);};
 try{const r=writeEvidence(passed(),{cwd:root,now:T0});assert.equal(r.written,false);assert.match(r.reason,/synthetic EIO/);}finally{fs.writeFileSync=write;}
 assert.equal(fs.existsSync(lock),false,'the lock this made is not left');
 // The holder stopped past LOCK_STALE_MS and another took its lock over before its write: it writes nothing.
 // The short lock is taken first to make the lock, then for the write: the owner changes before the second.
 let guards=0;
 fs.mkdirSync=(target,...rest)=>{if(String(target)===`${lock}.reclaim`&&++guards===2)write(path.join(lock,'owner'),'another',{flag:'w'});return mkdir(target,...rest);};
 try{const r=writeEvidence(passed(),{cwd:root,now:T0});assert.equal(r.written,false);assert.match(r.reason,/taken over: nothing is changed/);}finally{fs.mkdirSync=mkdir;}
 assert.equal(fs.existsSync(file),false);assert.equal(fs.readFileSync(path.join(lock,'owner'),'utf8'),'another','the other holder\'s lock is left');
 fs.rmSync(lock,{recursive:true});
 // A pass stopped by a failure still saves its own review settlement, and loses it on a later error.
 const entries=[{statusSha256:'a'.repeat(64),status:{targetDirectory:root}}];
 const review={name:'reviewEvidence',status:'pass',repo:'o/r',prBranch:'feature',reviewed:H,mergeBase:OTHER,statusSha256:entries.map(entry=>entry.statusSha256)};
 revokeFailed(ARGS,{cwd:root,now:T0-500,read:null});
 const stopped=passed({items:[review]},{start:T0-2000,end:T0-1000}),e=writeEvidence(stopped,{cwd:root,now:T0,reviewStatus:entries});
 assert.equal(e.written,false);assert.equal(e.stopped,true);assert(readReviewSettlement(common,e.reviewSettlement,entries),'its own receipt is saved');
 revokeReviewSettlement({...stopped,mergeEvidence:e});assert.equal(readReviewSettlement(common,e.reviewSettlement,entries),null);
});
