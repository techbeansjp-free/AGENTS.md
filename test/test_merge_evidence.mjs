/**
 * #2314: the merge hook lets `gh pr merge` through only with the evidence a passed merge-check wrote in the Git directory
 * the worktrees share, bound to the repository, PR, HEAD and an expiry; every other command is judged as before (#2186).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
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
 // #2829: --admin is not judged by the hook; with the evidence it passes as the same merge without it.
 assert.equal(decide(root,`gh pr merge 12 --admin --match-head-commit ${H}`),null);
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
  // #2826 (simplified): a HEAD the shell fills is compared by its PR and repository: none passed for these
  [`H=$(git rev-parse HEAD); gh pr merge 13 --match-head-commit "\${H:?}"`,/このmerge（PR #13）について、合格したmerge-checkの記録が無い/],
  [`gh pr merge 12 -R o/other --match-head-commit "$H"`,/このmerge（PR o\/other#12）について/],
  [`gh pr merge 12 --match-head-commit ${H} && gh pr merge 13 --match-head-commit "$(git rev-parse HEAD)"`,/記録が無い/],
  [`gh pr merge 13 --auto --merge --match-head-commit ${H}`,/別のrepository・PR/],
  // one passed merge does not cover a second one in the same command
  [`gh pr merge 12 --match-head-commit ${H} && gh pr merge 13 --match-head-commit ${OTHER}`,/記録が無い/],
 ])assert.match(decide(root,command)?.reason??'',why,command);
 // #2719: a full SHA the same command assigns literally is compared as written
 assert.equal(decide(root,`H=${H}; gh pr merge 12 --match-head-commit "\${H:?}"`),null);
 // #2826 (simplified): a HEAD the shell fills passes on a usable pass of its PR (the value itself is not compared)
 for(const command of [`H=$(git rev-parse HEAD); gh pr merge 12 --match-head-commit "\${H:?}"`,`gh pr merge 12 --match-head-commit "$H"`,
  `gh pr merge 12 --match-head-commit "$(gh pr view 12 --json headRefOid -q .headRefOid)"`])
  assert.equal(decide(root,command),null,command);
 // review 001 H1: a HEAD the shell fills with no PR number is of no pass
 for(const command of ['gh pr merge --match-head-commit $H','gh pr merge --squash --match-head-commit "$(git rev-parse HEAD)"'])
  assert.match(decide(root,command)?.reason??'',/PR番号も書いていない/,command);
 // ...but never on an expired pass
 assert.equal(decide(root,`gh pr merge 12 --match-head-commit "$H"`,{now:T0+EVIDENCE_TTL_MS+1})?.decision,'deny');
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
// #2466: each pass has a file of its own; evidenceFile is the one pass of PR 12 a test wrote.
const passFiles=root=>{const dir=path.join(root,'.git',EVIDENCE_DIR);try{return fs.readdirSync(dir).filter(name=>/^o__r__12__.+\.json$/.test(name)).map(name=>path.join(dir,name)).sort();}catch{return [];}};
const evidenceFile=root=>{const files=passFiles(root);assert.equal(files.length,1,files.join(' '));return files[0];};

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
  const file=evidenceFile(root),bytes=fs.readFileSync(file);
  assert.deepEqual(revokeFailed(ARGS,{cwd:root,now:T0+500,read:failure}),[file],name);
  assert.match(decide(root,MERGE)?.reason??'',/記録が無い/,name);
  // A slower check that read as old writes after the failure's removal: it is not written, and put back it is not used.
  assert.match(writeEvidence(passed({},pass),{cwd:root,now:T0+1000}).reason??'',/failed after or while this one read it/,name);
  fs.writeFileSync(file,bytes);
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

// #2536: merge-check now also reads the PR node id (prNodeId). A failure and a pass of the same content, one written by
// the merge-check before it and one by this one in the same worktree, still compare as the same content.
test('a failure stops a pass of the same content across the merge-check that adds the PR node id',t=>{
 const same={checks:[{context:'linux',state:'pass'}]},node={prNodeId:'PR_kwDOtest7'};
 for(const [name,passNode,failNode] of [['an older failure, a pass with the node id',node,{}],['a failure with the node id, an older pass',{},node]]){
  const {root}=repo(t);
  assert.equal(writeEvidence(passed({},{start:T0-4000,end:T0-1000,content:passNode}),{cwd:root,now:T0}).written,true,name);
  const file=evidenceFile(root),bytes=fs.readFileSync(file);
  revokeFailed(ARGS,{cwd:root,now:T0+500,read:failedRead(T0-9000,T0-5000,{...same,...failNode})});
  // The older writer would leave the pass: put back, the hook does not use it.
  fs.writeFileSync(file,bytes);
  const at=path.join(root,'.git',EVIDENCE_DIR,FAILURE_DIR);
  // The older merge-check writes no digest without the node id.
  if(!failNode.prNodeId)for(const f of fs.readdirSync(at).filter(n=>n.endsWith('.json'))){const m=JSON.parse(fs.readFileSync(path.join(at,f),'utf8'));delete m.contentSha256WithoutNodeId;fs.writeFileSync(path.join(at,f),JSON.stringify(m));}
  assert.match(decide(root,MERGE)?.reason??'',/失効した/,name);
 }
 // Other content still stays.
 const {root}=repo(t);
 assert.equal(writeEvidence(passed({},{start:T0-4000,end:T0-1000,content:node}),{cwd:root,now:T0}).written,true);
 revokeFailed(ARGS,{cwd:root,now:T0+500,read:failedRead(T0-9000,T0-5000)});
 assert.equal(decide(root,MERGE),null);
});

test('#2437: a pass record without the binding of its read, or whose content does not match it, is not used',t=>{
 const {root}=repo(t);
 writeEvidence(passed(),{cwd:root,now:T0});const file=evidenceFile(root),good=JSON.parse(fs.readFileSync(file,'utf8'));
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
 const file=writeEvidence(passed({},{start:T0-4000,end:T0-1000}),{cwd:root,now:T0}).path;
 fs.writeFileSync(path.join(dir,FAILURE_DIR),'not a directory');
 assert.deepEqual(revokeFailed(ARGS,{cwd:root,now:T0+500,read:failedRead(T0-9000,T0-5000)}),[file],'fail closed as before #2437');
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
 const pr={number:12,state:'OPEN',isDraft:false,merged:false,headRefOid:OTHER,headRefName:'feature',headRepository:{nameWithOwner:'o/r'},baseRefName:'main',baseRefOid:'c'.repeat(40),mergeStateStatus:'CLEAN',isMergeQueueEnabled:false,body:'',comments:{totalCount:0},closingIssuesReferences:{totalCount:0,nodes:[]},reviewThreads:{totalCount:0,pageInfo:{hasNextPage:false},nodes:[]}};
 fs.writeFileSync(path.join(bin,'gh'),`#!${process.execPath}\nconst asked=process.argv.slice(2);if((asked[1]==='--hostname'?asked[3]:asked[1])==='graphql')process.stdout.write(JSON.stringify({data:{repository:{pullRequest:${JSON.stringify(pr)}}}}));else{process.stderr.write('HTTP 502');process.exit(1);}\n`,{mode:0o755});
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
  const file=evidenceFile(root);
  assert.equal(writeEvidence(passed({},{start:T0-4000,end:T0-1000}),{cwd:root,now:T0}).written,false,name);
  // A failure read after the pass would leave it; its record cannot be read back, so every pass it names goes.
  assert.deepEqual(revokeFailed(ARGS,{cwd:root,now:T0+500,read:failedRead(T0-9000,T0-5000)}),[file],name);
 }
});

test('#2437: a pass larger than the hook reads is not written, and passes past their expiry are removed',t=>{
 const {root}=repo(t);
 const big=writeEvidence(passed({},{content:{note:'x'.repeat(64*1024)}}),{cwd:root,now:T0});
 assert.equal(big.written,false);assert.match(big.reason,/exceeds the 64 KiB/);assert.deepEqual(passFiles(root),[]);
 const old=writeEvidence(passed(),{cwd:root,now:T0});assert.equal(old.written,true);
 const next=writeEvidence(passed({},{start:T0+EVIDENCE_TTL_MS,end:T0+EVIDENCE_TTL_MS+1}),{cwd:root,now:T0+EVIDENCE_TTL_MS+2});
 assert.equal(next.written,true,next.reason);assert.deepEqual(passFiles(root),[next.path],'the expired pass is removed');
});

// #2466 (1): a slower check that began reading before a later one used to leave its pass out for the later one's. A
// failure recorded after that stopped the later pass (it read the failure's content) and not the slower one (it began
// reading after the failure's read ended and read other content): no pass was left. Each pass now has its own file.
test('#2466: a pass that began reading before a later pass is written too, and stays when a failure stops only the later one',t=>{
 const {root}=repo(t);
 const later=writeEvidence(passed({},{start:T0-3000,end:T0-1000}),{cwd:root,now:T0});assert.equal(later.written,true);
 const slower=writeEvidence(passed({},{start:T0-4000,end:T0-500,content:{comments:1}}),{cwd:root,now:T0+100});
 assert.equal(slower.written,true,slower.reason);assert.notEqual(slower.path,later.path);
 assert.equal(decide(root,MERGE,{now:T0+200}),null);
 // The failure read the later pass's content until T0-5000, and is recorded after both passes.
 assert.deepEqual(revokeFailed(ARGS,{cwd:root,now:T0+500,read:failedRead(T0-9000,T0-5000,{checks:[{context:'linux',state:'pass'}]})}),[later.path]);
 assert.deepEqual(passFiles(root),[slower.path]);
 assert.equal(decide(root,MERGE,{now:T0+600}),null,'the slower pass, which the failure does not stop, is used');
 // A failure that stops both leaves none.
 assert.deepEqual(revokeFailed(ARGS,{cwd:root,now:T0+700,read:null}),[slower.path]);
 assert.match(decide(root,MERGE,{now:T0+800})?.reason??'',/記録が無い/);
});

// #2466 (2): a failure removes the file it judged only. Another check that writes its pass between that judgement and
// the removal writes its own file, which stays and is used (before, the removal without the short lock could remove
// it: the reason given for that removal, an older hook using a stopped pass, no longer held after OLD_HOOK_EXPIRY).
test('#2466: a pass another check writes between a failure\'s judgement and its removal stays and is used',t=>{
 const {root}=repo(t);
 const old=writeEvidence(passed({},{start:T0-9500,end:T0-9400}),{cwd:root,now:T0});assert.equal(old.written,true);
 const rm=fs.rmSync;let fresh=null,busy=false;
 fs.rmSync=(target,...rest)=>{
  if(!busy&&fresh===null&&String(target)===old.path){busy=true;try{fresh=writeEvidence(passed({},{start:T0-1000,end:T0-900}),{cwd:root,now:T0+600});}finally{busy=false;}}
  return rm(target,...rest);
 };
 let removed;try{removed=revokeFailed(ARGS,{cwd:root,now:T0+500,read:failedRead(T0-9000,T0-5000)});}finally{fs.rmSync=rm;}
 assert.equal(fresh?.written,true,JSON.stringify(fresh));assert.deepEqual(removed,[old.path]);
 assert.deepEqual(passFiles(root),[fresh.path]);
 assert.equal(decide(root,MERGE,{now:T0+700}),null,'the pass read after the failure stays and is used');
});

test('#2437 CodeRabbit: a pass stopped by a failure settles its reviews, and loses the settlement on a later error',t=>{
 const {root}=repo(t),common=commonGitDir(root);
 const entries=[{statusSha256:'a'.repeat(64),status:{targetDirectory:root}}];
 const review={name:'reviewEvidence',status:'pass',repo:'o/r',prBranch:'feature',reviewed:H,mergeBase:OTHER,statusSha256:entries.map(entry=>entry.statusSha256)};
 revokeFailed(ARGS,{cwd:root,now:T0-500,read:null});
 const stopped=passed({items:[review]},{start:T0-2000,end:T0-1000}),e=writeEvidence(stopped,{cwd:root,now:T0,reviewStatus:entries});
 assert.equal(e.written,false);assert.equal(e.stopped,true);assert(readReviewSettlement(common,e.reviewSettlement,entries),'its own receipt is saved');
 assert.deepEqual(passFiles(root),[]);
 revokeReviewSettlement({...stopped,mergeEvidence:e});assert.equal(readReviewSettlement(common,e.reviewSettlement,entries),null);
});

// The merge hook and the removal of src/merge-evidence.mjs before #2437 (entries, mergeEvidenceDecision, revokeEvidence).
const OLD_SCHEMA='asc-merge-evidence/v1';
const oldHookUses=(file,now)=>{try{const e=JSON.parse(fs.readFileSync(file,'utf8'));const t=Date.parse(e.expiresAt),p=Date.parse(e.passedAt);return e?.schema===OLD_SCHEMA&&Number.isFinite(t)&&Number.isFinite(p)&&p<=now+60000&&now<t;}catch{return false;}};
const oldRemove=(dir,pr,head)=>{for(const name of fs.readdirSync(dir).filter(n=>n.endsWith('.json'))){const file=path.join(dir,name);try{const e=JSON.parse(fs.readFileSync(file,'utf8'));if(e?.schema===OLD_SCHEMA&&(e.pr===pr||String(e.head).toLowerCase()===head))fs.rmSync(file,{force:true});}catch{/* as before #2437 */}}};

// (CodeRabbit) A failure recorded while a writer is between its judgement and its rename lists the passes before the
// writer's is there. The pass in place is used by no hook (a hook before #2437 reads `expiresAt`, which is not a time;
// this one refuses it by the failure record), and the writer, judging again after its rename, takes it back.
test('#2437 CodeRabbit: a pass renamed after a failure listed the passes is used by no hook and taken back',t=>{
 const {root}=repo(t),rename=fs.renameSync;let seen=null;
 fs.renameSync=(from,to)=>{
  if(seen!==null||!/__12__.+\.json\.tmp$/.test(String(from)))return rename(from,to);
  seen={removed:revokeFailed(ARGS,{cwd:root,now:T0+500,read:failedRead(T0-3000,T0-1000)})};
  const r=rename(from,to);
  Object.assign(seen,{file:to,format:JSON.parse(fs.readFileSync(to,'utf8')).format,oldHook:oldHookUses(to,T0+600),decision:decide(root,MERGE,{now:T0+600})?.decision});
  return r;
 };
 let r;try{r=writeEvidence(passed({},{start:T0-2000,end:T0-1500}),{cwd:root,now:T0});}finally{fs.renameSync=rename;}
 assert.deepEqual(seen.removed,[],'nothing was there to remove');
 assert.equal(seen.format,2,'the pass was in place');
 assert.equal(seen.oldHook,false,'a hook before #2437 does not use it');
 assert.equal(seen.decision,'deny','this hook refuses it by the failure record');
 assert.equal(r.written,false,JSON.stringify(r));assert.equal(r.stopped,true);
 assert.equal(fs.existsSync(seen.file),false,'no pass is left');
});

// (review M1) Hooks and merge-checks of both sides of #2437 share the evidence directory: a hook before #2437 does not
// use a pass this writes; a merge-check before #2437 removes it by PR or HEAD when it runs or fails; this hook does not use
// a pass a merge-check before #2437 wrote (no binding of its read), and a failure removes it.
test('#2437 review M1: passes and removals of a merge-check before #2437 and of this one do not let a stopped pass through',t=>{
 const {root}=repo(t);
 const file=writeEvidence(passed(),{cwd:root,now:T0}).path,dir=path.dirname(file);
 assert.equal(decide(root,MERGE,{now:T0+100}),null,'this hook uses it');
 assert.equal(oldHookUses(file,T0+100),false,'a hook before #2437 does not');
 oldRemove(dir,12,H);assert.equal(fs.existsSync(file),false,'a merge-check before #2437 removes it');
 assert.equal(decide(root,MERGE,{now:T0+100})?.decision,'deny');
 // A pass from before #2437, in the one file per PR it wrote: no format, its expiry in expiresAt.
 const e=passed(),legacy=path.join(dir,'o__r__12.json');
 fs.writeFileSync(legacy,JSON.stringify({schema:OLD_SCHEMA,repo:e.repo,pr:e.pr,head:e.head,base:e.base,baseSha:e.baseSha,passedAt:iso(T0),expiresAt:iso(T0+EVIDENCE_TTL_MS)}));
 assert.equal(oldHookUses(legacy,T0+100),true);
 assert.match(decide(root,MERGE,{now:T0+100})?.reason??'',/束縛が無い/,'this hook does not use it');
 assert.deepEqual(revokeFailed(ARGS,{cwd:root,now:T0+500,read:failedRead(T0+200,T0+300)}),[legacy],'a failure removes it');
});

test('#2826: evidence follows a single leading literal cd to a checkout, only up to the merge',t=>{
 const {root}=repo(t),{root:cwd}=repo(t);
 assert.equal(writeEvidence(passed(),{cwd:root,now:T0}).written,true);
 const run=`gh pr merge 12 --match-head-commit ${H}`;
 for(const sep of [' && ','; ','\n'])
  assert.equal(decide(cwd,`cd ${root}${sep}git fetch && ${run}`),null,sep);
 // PR #2835 decision 8269559013: only a move before the merge counts; a cd after it does not move it
 for(const sep of [' && ','; ','\n'])
  assert.equal(decide(cwd,`cd ${root}${sep}git fetch && ${run}; cd ${cwd}`),null,sep);
 const spaced=path.join(root,'作業 directory');
 fs.mkdirSync(path.join(spaced,'.git'),{recursive:true});
 assert.equal(writeEvidence(passed(),{cwd:spaced,now:T0}).written,true);
 for(const dir of [root,spaced])for(const q of ['"',"'"]){
  assert.equal(decide(cwd,`cd ${q}${dir}${q} && ${run}`),null,dir);
  assert.equal(decide(cwd,`cd ${q}${dir}${q} && H=${H}; gh pr merge 12 --match-head-commit $H`),null,dir);
 }
 assert.equal(decide(cwd,`cd ${root} && H=${H} && gh pr merge 12 --match-head-commit "$H" && [ -n "$H" ]`),null);
 assert.equal(decide(cwd,`cd ${root} && ${run.replace(H,OTHER)}`)?.decision,'deny');
 assert.equal(decide(root,`cd ${cwd} && ${run}`)?.decision,'deny','never borrow another checkout’s pass');
 assert.equal(decide(cwd,`cd ${root}; [ -n "$H" ] && ${run}`),null);
 assert.equal(decide(cwd,`cd ${root}; ${run}; cd ${cwd}; ${run}`)?.decision,'deny','each merge has its own location');
 assert.equal(decide(cwd,`cd ${root}; for i in 1 2; do ${run}; cd ${cwd}; done`)?.decision,'deny','the next iteration may run elsewhere');
});

test('#2826: a backgrounded cd list cannot supply another checkout’s evidence',t=>{
 const {root}=repo(t),{root:cwd}=repo(t);
 assert.equal(writeEvidence(passed(),{cwd:root,now:T0}).written,true);
 for(const tail of ['&& true &','&','&& y | cat &','&& false ||\n true &','&& { true; } &','&& (true) &',
  '&& if true; then true; fi &','&& i\\\nf true; then true; fi &']){
  const command=`cd ${root} ${tail} ${MERGE}`;
  const d=decide(cwd,command);
  assert.equal(d?.decision,'deny',command);
  assert.deepEqual([...d.kinds],['merge.evidence'],command);
 }
 // PR #2835 decision 8269559013: a cd that is not the leading cd of a checkout is a move, so no place is read
 assert.equal(decide(root,`cd ${cwd} && true & ${MERGE}`)?.decision,'deny','no fallback to the session’s directory');
});

for(const body of ['{ true; } always { true; }','foreach i (1); true; end']){
 test(`#2826: a cd before a backgrounded zsh compound cannot supply evidence: ${body}`,t=>{
  const {root}=repo(t),{root:cwd}=repo(t);
  assert.equal(writeEvidence(passed(),{cwd:root,now:T0}).written,true);
  const d=decide(cwd,`cd ${root} && ${body} & ${MERGE}`);
  assert.equal(d?.decision,'deny');
  assert.deepEqual([...d.kinds],['merge.evidence']);
 });
}

test('#2826: a piped or grouped cd cannot select a checkout',t=>{
 const {root}=repo(t),{root:cwd}=repo(t);
 assert.equal(writeEvidence(passed(),{cwd:root,now:T0}).written,true);
 for(const pre of [`cd ${root} | cat`,`cd ${root} |& cat`,`(cd ${root})`,`{ cd ${root}; }`]){
  const command=`${pre}; ${MERGE}`;
  assert.equal(decide(cwd,command)?.decision,'deny',command);
 }
});

for(const pipe of ['|','|&']){
 test(`#2826: evidence follows a foreground cd before && y ${pipe} cat`,t=>{
  const {root}=repo(t),{root:cwd}=repo(t);
  assert.equal(writeEvidence(passed(),{cwd:root,now:T0}).written,true);
  assert.equal(decide(cwd,`cd ${root} && y ${pipe} cat; ${MERGE}`),null);
  assert.equal(decide(root,`cd ${cwd} && y ${pipe} cat; ${MERGE}`)?.decision,'deny');
  assert.equal(decide(root,`cd ${cwd} && y ${pipe} cat; gh pr merge 12 --match-head-commit "$H"`)?.decision,'deny');
 });
}

test('#2826: a later background list or pipeline leaves the foreground cd in effect',t=>{
 const {root}=repo(t),{root:cwd}=repo(t);
 assert.equal(writeEvidence(passed(),{cwd:root,now:T0}).written,true);
 for(const tail of ['true; x &','true\nx | cat;','echo "& |";']){
  const command=`cd ${root} && ${tail} ${MERGE}`;
  assert.equal(decide(cwd,command),null,command);
 }
 // A subsequent foreground command must not make the merge borrow the original cwd's pass.
 for(const next of ['! false','time true','if true; then true; fi','(true)','coproc true','repeat 1 true']){
  const command=`cd ${cwd} && ${next}; x & ${MERGE}`;
  assert.equal(decide(root,command)?.decision,'deny',command);
 }
});

test('#2826: a cd without search permission cannot select another checkout’s evidence',t=>{
 const {root}=repo(t),{root:cwd}=repo(t);
 assert.equal(writeEvidence(passed(),{cwd:root,now:T0}).written,true);
 const command=`cd ${root}; ${MERGE}`;
 assert.equal(decide(cwd,command),null);
 // Keep .git readable so the test isolates the search check from commonGitDir's own errors.
 const access=fs.accessSync;
 t.mock.method(fs,'accessSync',(dir,mode)=>{
  if(dir===root&&mode===fs.constants.X_OK)throw Object.assign(Error('no search permission'),{code:'EACCES'});
  return access(dir,mode);
 });
 const d=decide(cwd,command);
 assert.equal(d?.decision,'deny');
 assert.deepEqual([...d.kinds],['merge.evidence']);
});

test('#2826: no evidence lookup in a parent, a non-checkout or after an ambiguous directory change',t=>{
 const {root}=repo(t),{root:cwd}=repo(t);
 const child=path.join(root,'child');fs.mkdirSync(child);
 const plain=tempDir('asc-plain-');t.after(()=>fs.rmSync(plain,{recursive:true,force:true}));
 assert.equal(writeEvidence(passed(),{cwd:root,now:T0}).written,true);
 const run=`gh pr merge 12 --match-head-commit ${H}`;
 for(const pre of [`cd ${child}`,`cd ${plain}`,`cd ${root}; cd ${cwd}`,`cd ${root}; pushd ${cwd}`,`cd ${root}; popd`,
  `cd ${root}; chdir ${cwd}`,`cd ${root}; builtin cd ${cwd}`,`cd ${root}; eval "cd ${cwd}"`,`echo ok; cd ${root}`,
  `cd "${root}"/`,`cd ${root}/*`,'cd "$D"','cd ~/x','cd relative',`cd -P ${root}`,`cd ${root} extra`,
  `cd ${root} || true`,`cd ${root}; env -C ${cwd}`]){
  const c=pre.includes('env -C')?`${pre} ${run}`:`${pre} && ${run}`;
  assert.equal(decide(cwd,c)?.decision,'deny',c);
 }
 assert.equal(decide(root,`cd ${plain}; ${run}`)?.decision,'deny','a cd to a non-checkout is a move (PR #2835 decision 8269559013)');
 assert.equal(decide(root,`cd ${cwd}; cd ${root}; ${run}`)?.decision,'deny','a move after the leading cd: no place (PR #2835 decision)');
});

test('#2826 review 001 H2: a HEAD the shell fills uses one place, and no pass after a possible move',t=>{
 const {root}=repo(t),{root:cwd}=repo(t);
 assert.equal(writeEvidence(passed(),{cwd:root,now:T0}).written,true);
 const filled='gh pr merge 12 --match-head-commit "$H"';
 assert.equal(decide(cwd,`cd ${root} && ${filled}`),null,'the leading cd’s own pass');
 assert.equal(decide(root,filled),null,'the session checkout’s own pass');
 assert.equal(decide(root,`cd ${cwd} && ${filled}`)?.decision,'deny','never borrow the session checkout’s pass');
 for(const command of [`cd ${root}; ${filled}; cd ${cwd}; ${filled}`,`cd ${root}; pushd ${cwd}; ${filled}`,`cd ${root}; env -C ${cwd} ${filled}`,
  `cd ${root}; eval "cd ${cwd}"; ${filled}`,`cd ${root}; sh -c 'cd ${cwd}; ${filled}'`,`cd ${cwd}; ${filled}`,`echo; cd ${cwd}; ${filled}`,
  `cd ${root}; C=cd; $C ${cwd}; ${filled}`]){
  const d=decide(root,command);
  assert.equal(d?.decision,'deny',command);
 }
 assert.match(decide(root,`cd ${root}; pushd ${cwd}; ${filled}`)?.reason??'',/directoryを変え得る/);
});

test('#2826 review 002 H3: a leading cd with no move after it holds for nested merges too',t=>{
 const {root}=repo(t),{root:cwd}=repo(t);
 assert.equal(writeEvidence(passed(),{cwd:root,now:T0}).written,true);
 const run=`gh pr merge 12 --match-head-commit ${H}`,filled='gh pr merge 12 --match-head-commit "$H"';
 for(const nest of [`sh -c '${run}'`,`bash -c '${run}'`,`echo "$(${run})"`,`sh -c '${filled}'`]){
  assert.equal(decide(root,`cd ${cwd} && ${nest}`)?.decision,'deny',`never the session checkout’s pass: ${nest}`);
  assert.equal(decide(cwd,`cd ${root} && ${nest}`),null,`the leading cd’s own pass: ${nest}`);
 }
 // a move inside the nested code refuses it too
 assert.equal(decide(cwd,`cd ${root} && sh -c 'cd ${cwd}; ${run}'`)?.decision,'deny');
 // a program's directory option runs a child, which does not move the shell
 assert.equal(decide(cwd,`cd ${root} && bash -c "git -C ${cwd} status; ${run}"`),null);
 // CodeRabbit: a launcher's directory option is a move too, with a leading cd or without one
 for(const w of [`uv run --directory ${cwd}`,`mise exec --cd ${cwd} --`,`pnpm --dir=${cwd} exec`]){
  assert.equal(decide(root,`${w} ${filled}`)?.decision,'deny',w);
  assert.equal(decide(cwd,`cd ${root} && ${w} ${filled}`)?.decision,'deny',w);
  assert.equal(decide(cwd,`cd ${root} && ${w} ${run}`)?.decision,'deny',w);
 }
 // without a leading cd, as on main: the session's directory
 assert.equal(decide(root,`sh -c '${run}'`),null);
 assert.equal(decide(cwd,`sh -c '${run}'`)?.decision,'deny');
});

test('#2826 review 003: the closed set of moves (PR #2835 decision 8269559013), the partitions of H1 and M1',t=>{
 const {root:A}=repo(t),{root:up}=repo(t);
 const sub=path.join(up,'src');fs.mkdirSync(sub);
 assert.equal(writeEvidence(passed(),{cwd:A,now:T0}).written,true);
 const run=`gh pr merge 12 --match-head-commit ${H}`;
 // H1 pass: programs and quoted text are no move
 for(const c of [`cd ${A} && git add . && ${run}`,`cd ${A} && grep -C 3 x f && ${run}`,`cd ${A} && ${run} --body "then cd"`,
  `cd ${A} && find . -name x && ${run}`,`cd ${A} && npm test -- --dir x && ${run}`,`cd ${A} && env -C ${up} true && ${run}`])
  assert.equal(decide(up,c),null,c);
 // H1 deny: a move before the merge, in nested code or of the call itself
 for(const c of [`cd ${A} && sh -c 'cd ${up}; ${run}'`,`cd ${A} && env -C ${up} ${run}`,`cd ${A} && pushd ${up} && ${run}`,
  `cd ${A} && eval "cd ${up}" && ${run}`,`cd ${A} && exec ${run}`.replace('exec ','source f; '),`cd ${A}; for i in 1 2; do ${run}; cd ${up}; done`])
  assert.equal(decide(up,c)?.decision,'deny',c);
 // M1 deny, from A with A's pass in place: the merge runs elsewhere
 for(const c of [`env -C ${up} ${run}`,`cd ${sub} && ${run}`,`echo; cd ${up}; ${run}`,`sh -c 'cd ${up}; ${run}'`,
  `uv run --directory ${up} ${run}`])
  assert.equal(decide(A,c)?.decision,'deny',c);
 // M1 pass
 for(const c of [run,`cd ${A} && ${run}`,`sh -c '${run}'`])assert.equal(decide(A,c),null,c);
});
