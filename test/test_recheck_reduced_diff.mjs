// #2753 (the coordinator's decision): a re-check after merges of the base gives the Reviewer the PR's own change since
// the previous review (against Git's merge of the previous HEAD and the base), the base's hunks that overlap the PR's
// lines, and the resolutions; the whole diff since the previous HEAD is kept as evidence. Anything else is the whole range.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {remediationScope,reviewDiff} from '../src/host-session.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const ENV={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_'))),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_AUTHOR_NAME:'t',GIT_AUTHOR_EMAIL:'t@example.com',GIT_COMMITTER_NAME:'t',GIT_COMMITTER_EMAIL:'t@example.com'};
const lines=(edits={})=>Array.from({length:100},(_,i)=>edits[i+1]??`line ${i+1}`).join('\n')+'\n';
function repo(t){
 const dir=tempDir('asc-reduced-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const git=(...args)=>{const r=spawnSync('git',['-C',dir,...args],{encoding:'utf8',env:ENV});assert.equal(r.status,0,`git ${args.join(' ')}: ${r.stderr}`);return r.stdout.trim();};
 const commit=(files,message)=>{for(const [file,text] of Object.entries(files))fs.writeFileSync(path.join(dir,file),text);git('add','-A');git('commit','-q','--no-verify','-m',message);return git('rev-parse','HEAD');};
 git('init','-q','-b','main');commit({'a.txt':lines(),'b.txt':'b\n'},'base');
 git('checkout','-qb','feature');
 return {dir,git,commit};
}
const supported=spawnSync('git',['merge-tree','-h'],{encoding:'utf8'}).stdout.concat(spawnSync('git',['merge-tree','-h'],{encoding:'utf8'}).stderr).includes('--write-tree');

test('#2753: given a clean merge of the base after the previous review, when the re-check diff is made, then it holds the PR\'s own change and the overlapping base hunk, not the base\'s other lines, and the whole diff is kept',{skip:!supported&&'git merge-tree --write-tree is not available'},t=>{
 const r=repo(t);
 const previous=r.commit({'a.txt':lines({10:'PR line 10'})},'PR');
 const far=Object.fromEntries(Array.from({length:21},(_,i)=>[i+80,`base line ${i+80} ${"x".repeat(200)}`]));
 r.git('checkout','-q','main');r.commit({'a.txt':lines({12:'base line 12',...far}),'b.txt':'b changed by the base\n'},'base change');
 r.git('checkout','-q','feature');
 r.commit({'a.txt':lines({10:'PR line 10',50:'remediation line 50'})},'remediation');
 r.git('merge','-q','--no-edit','main');
 const head=r.git('rev-parse','HEAD');
 const scope=remediationScope({targetDirectory:r.dir,targetHead:head,previousHead:previous,base:'main'});
 assert.ok(scope.reduced,'every merge is a merge of the base');
 const diff=reviewDiff({targetDirectory:r.dir,targetHead:head,base:scope.diffBase,paths:scope.paths,reduced:scope.reduced});
 const [own,overlap]=diff.text.split('### base changes that overlap');
 assert.match(own,/\+remediation line 50/);
 assert.doesNotMatch(own,/base line 80|base line 12/,'the base\'s own lines are not shown as the PR\'s change');
 assert.match(overlap,/\+base line 12/,'the base hunk next to a PR line');
 assert.doesNotMatch(overlap,/base line 80/,'a base hunk far from the PR\'s lines');
 assert.doesNotMatch(diff.text,/b changed by the base/);
 assert.match(diff.fullText,/\+base line 80/,'the whole diff is kept as evidence');
 assert.equal(diff.record.reduced.fullBytes,Buffer.byteLength(diff.fullText));
 assert.ok(diff.record.bytes<diff.record.reduced.fullBytes,`the reduced diff (${diff.record.bytes} bytes) is smaller than the whole one (${diff.record.reduced.fullBytes} bytes)`);
 // The same call again gives the same bytes (the check at completion compares them).
 assert.equal(reviewDiff({targetDirectory:r.dir,targetHead:head,base:scope.diffBase,paths:scope.paths,reduced:diff.record.reduced}).record.sha256,diff.record.sha256);
});

test('#2753: given a conflict the merge resolved, when the re-check diff is made, then it shows what the resolution wrote and what it dropped',{skip:!supported&&'git merge-tree --write-tree is not available'},t=>{
 const r=repo(t);
 const previous=r.commit({'a.txt':lines({10:'PR line 10'})},'PR');
 r.git('checkout','-q','main');r.commit({'a.txt':lines({10:'base line 10'})},'base change');
 r.git('checkout','-q','feature');
 spawnSync('git',['-C',r.dir,'merge','-q','--no-edit','main'],{encoding:'utf8',env:ENV});
 const head=r.commit({'a.txt':lines({10:'resolved line 10'})},'merge main');
 assert.equal(r.git('rev-list','--parents','-n','1','HEAD').split(' ').length,3,'a merge commit');
 const scope=remediationScope({targetDirectory:r.dir,targetHead:head,previousHead:previous,base:'main'});
 assert.ok(scope.reduced);
 const diff=reviewDiff({targetDirectory:r.dir,targetHead:head,base:scope.diffBase,paths:scope.paths,reduced:scope.reduced});
 const [own]=diff.text.split('### base changes that overlap');
 assert.match(own,/-<<<<<<< [^\n]*\n-PR line 10\n-=======\n-base line 10\n->>>>>>> [^\n]*\n\+resolved line 10/,'the conflict and its resolution');
});

test('#2753: given a merge of another branch, when the re-check diff is made, then it is the whole range as before',t=>{
 const r=repo(t);
 const previous=r.commit({'a.txt':lines({10:'PR line 10'})},'PR');
 r.git('checkout','-qb','other','main');r.commit({'a.txt':lines({80:'other line 80'})},'other');
 r.git('checkout','-q','feature');r.commit({'a.txt':lines({10:'PR line 10',50:'remediation'})},'remediation');
 r.git('merge','-q','--no-edit','other');
 const head=r.git('rev-parse','HEAD');
 const scope=remediationScope({targetDirectory:r.dir,targetHead:head,previousHead:previous,base:'main'});
 assert.equal(scope.reduced,undefined);
 const diff=reviewDiff({targetDirectory:r.dir,targetHead:head,base:scope.diffBase,paths:scope.paths});
 assert.match(diff.text,/^### committed: git diff /);assert.match(diff.text,/\+other line 80/);
 assert.equal(diff.fullText,undefined);
});
