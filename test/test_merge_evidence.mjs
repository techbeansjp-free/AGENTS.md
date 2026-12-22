/**
 * #2314: the merge hook lets `gh pr merge` through only with the evidence a passed merge-check wrote in the Git directory
 * the worktrees share, bound to the repository, PR, HEAD and an expiry; every other command is judged as before (#2186).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {toolDecision} from '../src/edit-context.mjs';
import {commonGitDir,writeEvidence,readReviewSettlement,revokeReviewSettlement,revokeEvidence,EVIDENCE_TTL_MS,EVIDENCE_DIR} from '../src/merge-evidence.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const H='0123456789abcdef0123456789abcdef01234567',OTHER='f'.repeat(40);
const T0=Date.parse('2026-12-15T00:00:00Z');
const passed=(over={})=>({schema:'asc-merge-check/v1',mode:'before-merge',repo:'o/r',pr:12,head:H,base:'main',baseSha:'c'.repeat(40),passed:true,...over});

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

test('#2410: at the end of a failed check, a pass whose judgement started after the failed one saw a newer state and is left; one that started no later, or does not say when, is removed',t=>{
 const {root}=repo(t);
 const merge=`gh pr merge 12 --match-head-commit ${H}`,args=['o/r','12','--head',H,'--base','main'];
 // The same PR and HEAD, and the same PR at a newer HEAD (a later push), each passed by a check that started later.
 for(const result of [passed(),passed({head:OTHER})]){
  writeEvidence(result,{cwd:root,now:T0,checkedFrom:T0-100});
  assert.equal(revokeEvidence(args,{cwd:root,checkedFrom:T0-200}).length,0,result.head);
  assert.equal(revokeEvidence(args,{cwd:root,checkedFrom:T0-100}).length,1,'the same moment is not newer');
 }
 writeEvidence(passed(),{cwd:root,now:T0,checkedFrom:T0-100});assert.equal(revokeEvidence(args,{cwd:root,checkedFrom:T0}).length,1,'an older pass is removed');
 writeEvidence(passed(),{cwd:root,now:T0});assert.equal(revokeEvidence(args,{cwd:root,checkedFrom:T0-200}).length,1,'a pass that does not say when is removed');
 writeEvidence(passed(),{cwd:root,now:T0,checkedFrom:T0-100});assert.equal(revokeEvidence(args,{cwd:root}).length,1,'the revocation before a check removes every pass');
 assert.equal(decide(root,merge)?.decision,'deny');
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
 assert.equal(writeEvidence({...result,passed:false},{cwd:root,reviewStatus:entries}).reviewSettlement,undefined);
 assert.equal(writeEvidence(result,{cwd:root,reviewStatus:[...entries].reverse()}).reviewSettlement,undefined);
 assert.equal(writeEvidence(result,{cwd:other,reviewStatus:entries}).reviewSettlement,undefined);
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
