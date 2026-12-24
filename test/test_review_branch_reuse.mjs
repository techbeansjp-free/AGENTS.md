// A renamed branch's earlier name made again (a reuse). The stop of the judged branch's own chain is kept, and says
// which names, which Git records and which command; another branch's reused chain does not stop this PR when that
// branch's findings do not reach it (its aliases are then taken whole, so their exclusion only becomes harder).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {DETACHED_LEDGER,prReviewBranches,questionRecordsInRange,readDetachedLedger,recordReview,rememberQuestionHead,relatedReviewBranches} from '../src/review-ledger.mjs';
import {ISOLATED_GIT_ARGS,isolatedGitEnv} from '../src/source-limits.mjs';
import {openChain,reviewStateDir} from '../src/review-run.mjs';
import {git as runGit,setup,INITIAL,hostReview} from './helpers/review-run-fixtures.mjs';

function fixture(t){
 const repo=tempDir('asc-branch-reuse-');t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
 const git=(...args)=>{const result=spawnSync('git',['-C',repo,...ISOLATED_GIT_ARGS,...args],{encoding:'utf8',env:isolatedGitEnv()});assert.equal(result.status,0,result.stderr);return result.stdout.trim();};
 git('init','-q','-b','main');git('config','user.email','t@example.com');git('config','user.name','t');git('config','commit.gpgsign','false');git('config','core.logAllRefUpdates','true');git('remote','add','origin','https://github.com/o/r.git');
 const commit=name=>{git('commit','--allow-empty','-m',name);return git('rev-parse','HEAD');};
 const common=path.join(repo,'.git');let serial=0;
 const findings=(branch,targetHead,extra={})=>{const key=(++serial).toString(16).padStart(64,'0');
  return recordReview({commonDir:common,branch,review:{dir:`/reviews/${key}`,targetHead,files:[`/reviews/${key}/status.json`],statusSha256:[key],high:0,medium:1,results:['ASC-REVIEW high=0 medium=1 low=0'],committedOnly:true,...extra}});};
 const question=(head,extra)=>rememberQuestionHead(common,head,(++serial).toString(16).padStart(64,'0'),null,{count:1,result:'Q1 reach',committedOnly:true,...extra});
 const base=commit('base');
 git('switch','-q','-c','merged-topic');const merged=commit('merged work');
 git('switch','-q','main');git('merge','-q','--no-ff','-m','merge merged-topic','merged-topic');const tip=git('rev-parse','HEAD');
 git('switch','-q','-c','published-topic',base);const head=commit('this PR');
 const map=()=>prReviewBranches(repo,'o/r','published-topic',{head,base,baseTip:tip});
 return {repo,git,commit,findings,question,base,merged,tip,head,map};
}
const sorted=values=>[...values].sort();
// What an earlier run of branch-move leaves after it made <moved> (its mark and the reflog entry that made it).
const earlierRun=(f,name,moved,tip,{deleted=false,at=tip}={})=>{const run='0123456789abcdef';f.git('update-ref','--create-reflog','-m',`asc branch-move: ${name} at ${tip} (${run})`,`refs/heads/${moved}`,at,'0'.repeat(tip.length));f.git('config','--add',`branch.${moved}.ascMoveFrom`,`${name} ${tip} ${run}${deleted?' deleted':''}`);};
const REUSED=/previously renamed branch name has been reused/;
// The commands a reuse stop prints for one existing name.
const commandsFor=(message,name)=>{const esc=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');return new RegExp(`(?:: |; )${esc} \\(at [0-9a-f]{40,64}\\): (node .*? --tip [0-9a-f]{40,64})`,'s').exec(message)?.[1]??'';};
// The printed command, run by a POSIX shell with this Node first on PATH.
const sh=(repo,command)=>spawnSync('sh',['-c',command],{cwd:repo,encoding:'utf8',env:{...isolatedGitEnv(),PATH:`${path.dirname(process.execPath)}:${process.env.PATH}`,unused:''}});
const reuseMessage=(repo,seed)=>{try{relatedReviewBranches(repo,[seed]);}catch(error){return error.message;}assert.fail(seed);};

test('another branch whose earlier name was made again does not stop an unrelated PR its findings do not reach',t=>{
 const f=fixture(t);
 f.findings('merged-topic',f.merged);
 f.git('branch','-m','merged-topic','renamed-topic');f.git('branch','merged-topic',f.merged);
 // That branch's own chain still stops (its records cannot be told apart).
 assert.throws(()=>relatedReviewBranches(f.repo,['renamed-topic']),REUSED);
 assert.deepEqual(f.map().branches,['published-topic']);
 assert.deepEqual(prReviewBranches(f.repo,'o/r','published-topic',{head:f.head,base:f.base,baseTip:f.tip,snapshots:new Map()}).branches,['published-topic']);
});

test('another branch with a reused name still stops the PR when either branch of its chain reaches it',t=>{
 const unknown=error=>error.code==='ASC_CHAIN_UNREADABLE'&&/open findings and its mapping is unknown/.test(error.message);
 // The name made again now points into this PR: its tip is taken with the chain's.
 const f=fixture(t);
 f.findings('merged-topic',f.merged);
 f.git('branch','-m','merged-topic','renamed-topic');f.git('branch','merged-topic',f.head);
 assert.throws(()=>f.map(),unknown);
 // The renamed branch continues on this PR's commits.
 const g=fixture(t);
 g.findings('merged-topic',g.merged);
 g.git('branch','-m','merged-topic','renamed-topic');g.git('branch','merged-topic',g.merged);g.git('branch','-f','renamed-topic',g.head);
 assert.throws(()=>g.map(),unknown);
});

test('the PR branch\'s own chain with a reused name still stops, from either name, and says what to do',t=>{
 const f=fixture(t);
 f.git('branch','feature/x');f.git('branch','-m','feature/x','feature/y');f.git('branch','feature/x');
 for(const seed of ['feature/y','feature/x']){
  const error=(()=>{try{relatedReviewBranches(f.repo,[seed]);}catch(e){return e;}})();
  assert.equal(error?.code,'ASC_CHAIN_UNREADABLE',seed);
  assert.match(error.message,REUSED);
  assert.match(error.message,/rename chain: feature\/x, feature\/y/);
  assert.match(error.message,/existing now: feature\/x, feature\/y/);
  assert.match(error.message,/feature\/y@\{0\}: Branch: renamed refs\/heads\/feature\/x to refs\/heads\/feature\/y/);
  // Each existing name has its commands, bound to its tip; which one was made again is not guessed.
  for(const name of ['feature/x','feature/y'])assert.ok(commandsFor(error.message,name).endsWith(`branch-move '${f.repo}' '${name}' --tip ${f.git('rev-parse',name)}`),name);
  assert.match(error.message,/Neither Git's records nor the commits tell ASC which one was made again/);
 }
 // A PR of the renamed branch stops as before.
 assert.throws(()=>prReviewBranches(f.repo,'o/r','feature/y',{head:f.head,base:f.base,baseTip:f.tip}),REUSED);
});

test('moving the reused name out without a rename resolves the stop and keeps its work under a name outside the chain',t=>{
 const f=fixture(t);
 f.git('branch','feature/x');f.git('branch','-m','feature/x','feature/y');f.git('switch','-q','-c','feature/x');const work=f.git('rev-parse','HEAD');f.git('switch','-q','main');
 f.git('branch','feature/x-2','feature/x');f.git('branch','-D','feature/x');
 assert.deepEqual(sorted(relatedReviewBranches(f.repo,['feature/y'])),['feature/x','feature/y']);
 assert.deepEqual(relatedReviewBranches(f.repo,['feature/x-2']),['feature/x-2']);
 assert.equal(f.git('rev-parse','feature/x-2'),work);
 // Renaming the reused branch instead joins the new name to the chain, so it does not resolve the stop.
 const g=fixture(t);
 g.git('branch','feature/x');g.git('branch','-m','feature/x','feature/y');g.git('branch','feature/x');g.git('branch','-m','feature/x','feature/x-2');
 assert.throws(()=>relatedReviewBranches(g.repo,['feature/y']),REUSED);
});

test('a detached review associated with another branch\'s reused chain does not stop merge-check\'s reads unless it reaches the PR',t=>{
 // A detached review whose associated branch was renamed and its name made again, outside this PR.
 const f=fixture(t);
 f.git('switch','-q','-c','side-topic',f.base);const side=f.git('rev-parse','HEAD');f.git('commit','--allow-empty','-m','side');const reviewed=f.git('rev-parse','HEAD');f.git('switch','-q','published-topic');
 f.question(reviewed,{detachedBranches:['side-topic']});f.findings(DETACHED_LEDGER,reviewed,{detachedBranches:['side-topic']});
 f.git('branch','-m','side-topic','renamed-side');f.git('branch','side-topic',side);
 const branches=['published-topic'];
 // The judgements that only stop (merge-check) take the chain whole; the others still stop on the reuse.
 assert.deepEqual(questionRecordsInRange(f.repo,f.head,f.base,branches,{reuse:'include'}),[]);
 assert.deepEqual(readDetachedLedger(f.repo,f.head,f.base,branches,undefined,{reuse:'include'}),[]);
 assert.throws(()=>questionRecordsInRange(f.repo,f.head,f.base,branches),REUSED);
 assert.throws(()=>readDetachedLedger(f.repo,f.head,f.base,branches),REUSED);
 // A detached HEAD on top of the review, pointed at by the name made again: the records are relevant through the
 // chain, so merge-check stops on them.
 f.git('switch','-q','--detach',reviewed);f.git('commit','--allow-empty','-m','later');const later=f.git('rev-parse','HEAD');f.git('branch','-f','side-topic',later);
 assert.equal(readDetachedLedger(f.repo,later,f.base,[null],undefined,{reuse:'include'}).length,1);
 assert.equal(questionRecordsInRange(f.repo,later,f.base,[null],{reuse:'include'}).length,1);
});

test('the printed commands do not guess the side, even when only the name made again holds a rename record of its own',t=>{
 // CodeRabbit on 54a7baa: x → y with its record only in HEAD's reflog; x made again and renamed to w, whose own reflog
 // holds that later record. w is the one made again, y the renamed branch: no side is named, both have commands.
 const g=fixture(t);
 g.git('config','core.logAllRefUpdates','false');g.git('switch','-qc','x');g.git('branch','-m','x','y');g.git('switch','-q','main');
 g.git('config','core.logAllRefUpdates','true');g.git('branch','x');g.git('branch','-m','x','w');
 for(const seed of ['y','w']){
  const text=reuseMessage(g.repo,seed);
  assert.match(text,/rename chain: w, x, y; existing now: w, y/,seed);assert.match(text,/HEAD@\{\d+\}: Branch: renamed refs\/heads\/x to refs\/heads\/y/,seed);
  assert.doesNotMatch(text,/move (?:w|y) out of it/,seed);assert.match(text,/Neither Git's records nor the commits tell ASC/,seed);
  for(const name of ['w','y'])assert.ok(commandsFor(text,name).length,`${seed}: ${name}`);
 }
 // Run for w, it resolves the stop and leaves y with the chain.
 const run=sh(g.repo,commandsFor(reuseMessage(g.repo,'y'),'w'));assert.equal(run.status,0,run.stdout+run.stderr);
 assert.equal(JSON.parse(run.stdout).moved,'w-moved');assert.match(JSON.parse(run.stdout).note,/no upstream or push setting.*--set-upstream-to='<remote>\/w' 'w-moved'/);assert.deepEqual(sorted(relatedReviewBranches(g.repo,['y'])),['x','y']);
 // The renamed side moved by mistake (USAGE.md): its rename record goes with its reflog, so the name made again alone
 // takes the old name's records. Moving that one out too and renaming the moved one through the old names restores it.
 const f=fixture(t);
 f.git('branch','x');f.git('branch','-m','x','y');f.git('branch','x');
 assert.equal(sh(f.repo,commandsFor(reuseMessage(f.repo,'y'),'y')).status,0);
 assert.deepEqual(relatedReviewBranches(f.repo,['x']),['x'],'the name made again now takes the old name\'s records');
 assert.deepEqual(relatedReviewBranches(f.repo,['y-moved']),['y-moved']);
 assert.equal(sh(f.repo,`git branch x-made x && git branch -D x && git branch -m y-moved x && git branch -m x y`).status,0);
 assert.deepEqual(sorted(relatedReviewBranches(f.repo,['y'])),['x','y','y-moved']);
 assert.deepEqual(relatedReviewBranches(f.repo,['x-made']),['x-made']);
});

test('branch-move, run from the printed command, moves the name with its PR tracking at run time, quoted and bound to its tip',t=>{
 // The PR branch topic$unused was renamed, made again and pushed for a PR; a branch topic is also there.
 const f=fixture(t),name='topic$unused';
 f.git('branch',name);f.git('branch','-m',name,'renamed');f.git('switch','-q','-c',name);const work=f.commit('reused work');f.git('switch','-q','main');
 f.git('branch','topic',f.base);f.git('config',`branch.${name}.remote`,'origin');f.git('config',`branch.${name}.merge`,`refs/heads/${name}`);
 assert.throws(()=>prReviewBranches(f.repo,'o/r',name,{head:work,base:f.base,baseTip:f.tip}),REUSED);
 const shown=commandsFor(reuseMessage(f.repo,name),name);
 // Changed after the stop was shown: the push destination is read when the command runs.
 f.git('config',`branch.${name}.pushRemote`,'origin');
 const run=sh(f.repo,shown);assert.equal(run.status,0,run.stdout+run.stderr);
 assert.equal(f.git('rev-parse','topic'),f.base);assert.equal(f.git('rev-parse',`${name}-moved`),work);
 assert.equal(spawnSync('git',['-C',f.repo,'rev-parse','--verify','--quiet',`refs/heads/${name}`]).status,1);
 assert.equal(f.git('config',`branch.${name}-moved.merge`),`refs/heads/${name}`);assert.equal(f.git('config',`branch.${name}-moved.pushRemote`),'origin');
 assert.equal(spawnSync('git',['-C',f.repo,'config','--get',`branch.${name}.merge`]).status,1);
 assert.deepEqual(sorted(relatedReviewBranches(f.repo,['renamed'])),sorted([name,'renamed']));
 assert.deepEqual(prReviewBranches(f.repo,'o/r',name,{head:work,base:f.base,baseTip:f.tip}).branches,[`${name}-moved`]);
 // The name moved after the command was shown: nothing is made or deleted.
 const g=fixture(t);
 g.git('branch','x');g.git('branch','-m','x','y');g.git('branch','x');
 const stale=commandsFor(reuseMessage(g.repo,'y'),'x');g.git('switch','-q','x');const later=g.commit('later');g.git('switch','-q','main');
 assert.equal(sh(g.repo,stale).status,2);assert.equal(g.git('rev-parse','x'),later);
 assert.equal(spawnSync('git',['-C',g.repo,'rev-parse','--verify','--quiet','refs/heads/x-moved']).status,1,'nothing is made');
 // A name that is not in a reused chain is not moved.
 assert.equal(sh(g.repo,`node ${JSON.stringify(path.resolve('bin/asc-v05.mjs'))} branch-move ${g.repo} main --tip ${g.git('rev-parse','main')}`).status,2);
 // The new name is in no rename record and clashes with no ref path: x-moved was renamed away and x-moved-2/a exists.
 const k=fixture(t);
 k.git('branch','x');k.git('branch','-m','x','y');k.git('branch','x');
 assert.equal(sh(k.repo,commandsFor(reuseMessage(k.repo,'y'),'x')).status,0);
 k.git('branch','-m','x-moved','feature/z');k.git('branch','x');k.git('branch','x-moved-2/a');
 const again=sh(k.repo,commandsFor(reuseMessage(k.repo,'y'),'x'));assert.equal(again.status,0,again.stdout);assert.equal(JSON.parse(again.stdout).moved,'x-moved-3');
 assert.deepEqual(sorted(relatedReviewBranches(k.repo,['y'])),['x','y']);assert.deepEqual(relatedReviewBranches(k.repo,['x-moved-3']),['x-moved-3']);
});

test('branch-move moves the HEAD of each worktree that has the name checked out when it runs, and finishes when run again',t=>{
 // Checked out in the main worktree, in a linked one, or only after the stop was shown: that HEAD names the new name.
 for(const where of ['main','linked','after']){
  const h=fixture(t);
  h.git('branch','x');h.git('branch','-m','x','y');h.git('branch','x');
  const place=where==='linked'?path.join(h.repo,'.linked'):h.repo;
  if(where==='linked')h.git('worktree','add','-q',place,'x');else if(where==='main')h.git('switch','-q','x');
  const shown=commandsFor(reuseMessage(h.repo,'y'),'x'),tip=h.git('rev-parse','x');
  if(where==='after')h.git('switch','-q','x');
  const done=sh(h.repo,shown);assert.equal(done.status,0,done.stdout+done.stderr);
  assert.equal(spawnSync('git',['-C',place,'symbolic-ref','--short','HEAD'],{encoding:'utf8'}).stdout.trim(),'x-moved',where);
  assert.equal(spawnSync('git',['-C',place,'rev-parse','HEAD'],{encoding:'utf8'}).stdout.trim(),tip,where);
  assert.equal(spawnSync('git',['-C',h.repo,'rev-parse','--verify','--quiet','refs/heads/x']).status,1,where);
  assert.deepEqual(sorted(relatedReviewBranches(h.repo,['y'])),['x','y'],where);
 }
 // A Git older than 2.46 (no update-ref symref-update, so a HEAD cannot be compared and written as one step): the
 // move is refused before anything changes (CodeRabbit on 37355fa).
 const o=fixture(t),bin=path.join(o.repo,'.old-git'),real=spawnSync('sh',['-c','command -v git'],{encoding:'utf8'}).stdout.trim();
 fs.mkdirSync(bin);fs.writeFileSync(path.join(bin,'git'),`#!/bin/sh\ncase " $* " in *" version "*) : > ${JSON.stringify(path.join(bin,'asked'))}; echo "git version 2.43.0"; exit 0;; esac\nexec ${real} "$@"\n`,{mode:0o755});
 o.git('branch','x');o.git('branch','-m','x','y');o.git('switch','-q','-c','x');const otip=o.git('rev-parse','x');
 const old=spawnSync('sh',['-c',commandsFor(reuseMessage(o.repo,'y'),'x')],{cwd:o.repo,encoding:'utf8',env:{...isolatedGitEnv(),PATH:`${bin}:${path.dirname(process.execPath)}:${process.env.PATH}`}});
 assert.equal(old.status,2,old.stdout);assert.match(old.stdout,/needs Git 2\.46 or later/);assert.ok(fs.existsSync(path.join(bin,'asked')),'the older Git was the one run');
 assert.equal(o.git('symbolic-ref','HEAD'),'refs/heads/x');assert.equal(o.git('rev-parse','x'),otip);
 assert.equal(spawnSync('git',['-C',o.repo,'rev-parse','--verify','--quiet','refs/heads/x-moved']).status,1);
 // Not checked out, no HEAD moves: the older Git does it.
 o.git('switch','-q','main');
 const oldOk=spawnSync('sh',['-c',commandsFor(reuseMessage(o.repo,'y'),'x')],{cwd:o.repo,encoding:'utf8',env:{...isolatedGitEnv(),PATH:`${bin}:${path.dirname(process.execPath)}:${process.env.PATH}`}});
 assert.equal(oldOk.status,0,oldOk.stdout+oldOk.stderr);assert.equal(o.git('rev-parse','x-moved'),otip);
 // A commit to the name between the check of its tip and the HEAD's move (a git that moves x right after it moves
 // HEAD): the HEAD goes back to x, x keeps the commit and the run stops.
 const r=fixture(t),rbin=path.join(r.repo,'.racing-git');
 fs.mkdirSync(rbin);fs.writeFileSync(path.join(rbin,'git'),`#!/bin/sh\ncase " $* " in *" update-ref --no-deref --stdin "*) input=$(cat); printf '%s\\n' "$input" | ${real} "$@" || exit $?; case "$input" in *"ref refs/heads/x") ${real} -C ${JSON.stringify(r.repo)} update-ref refs/heads/x ${JSON.stringify(r.base)};; esac; exit 0;; esac\nexec ${real} "$@"\n`,{mode:0o755});
 r.git('branch','x');r.git('branch','-m','x','y');r.git('switch','-q','-c','x');
 const raced=spawnSync('sh',['-c',commandsFor(reuseMessage(r.repo,'y'),'x')],{cwd:r.repo,encoding:'utf8',env:{...isolatedGitEnv(),PATH:`${rbin}:${path.dirname(process.execPath)}:${process.env.PATH}`}});
 assert.equal(raced.status,2,raced.stdout);assert.match(raced.stdout,/pointed back at x/);
 assert.equal(r.git('symbolic-ref','HEAD'),'refs/heads/x');assert.equal(r.git('rev-parse','x'),r.base);
 // A mark left on a branch that no longer contains the tip (reset elsewhere) is not taken for the move (reviewer M1).
 const m=fixture(t);
 m.git('branch','x');m.git('branch','-m','x','y');m.git('branch','x');m.git('config','branch.x.merge','refs/heads/x');m.git('config','branch.x.remote','origin');
 const mtip=m.git('rev-parse','x');earlierRun(m,'x','x-moved',mtip,{at:m.base});
 const fresh=sh(m.repo,commandsFor(reuseMessage(m.repo,'y'),'x'));assert.equal(fresh.status,0,fresh.stdout+fresh.stderr);
 assert.equal(JSON.parse(fresh.stdout).moved,'x-moved-2');assert.equal(m.git('rev-parse','x-moved'),m.base);
 assert.equal(spawnSync('git',['-C',m.repo,'config','--get','branch.x-moved.merge']).status,1,'the unrelated branch gets no settings');
 // The create fails (the new name's ref is locked): the mark goes too, and the run again moves x.
 const c=fixture(t);
 c.git('branch','x');c.git('branch','-m','x','y');c.git('branch','x');
 const cshown=commandsFor(reuseMessage(c.repo,'y'),'x'),refLock=path.join(c.repo,'.git','refs','heads','x-moved.lock');
 fs.writeFileSync(refLock,'');
 assert.equal(sh(c.repo,cshown).status,2);
 assert.equal(spawnSync('git',['-C',c.repo,'config','--get','branch.x-moved.ascMoveFrom']).status,1,'no mark is left');
 fs.rmSync(refLock);
 assert.equal(sh(c.repo,cshown).status,0);
 // A mark alone (a run stopped before it made the branch), then a branch of that name made at the tip: not taken
 // for the move, which goes to a new name (CodeRabbit on 37355fa).
 const a=fixture(t);
 a.git('branch','x');a.git('branch','-m','x','y');a.git('branch','x');const atip=a.git('rev-parse','x');
 a.git('config','--add','branch.x-moved.ascMoveFrom',`x ${atip} 0123456789abcdef`);a.git('branch','x-moved',atip);
 const alone=sh(a.repo,commandsFor(reuseMessage(a.repo,'y'),'x'));assert.equal(alone.status,0,alone.stdout+alone.stderr);assert.equal(JSON.parse(alone.stdout).moved,'x-moved-2');
 // The earlier run deleted x and stopped before moving its settings; x was made again at the same tip: that run's mark
 // goes, and x now moves as a new move with the settings it has (also with both of that run's marks left).
 for(const both of [false,true]){
  const d=fixture(t);
  d.git('branch','x');d.git('branch','-m','x','y');d.git('branch','x');d.git('config','branch.x.merge','refs/heads/x');d.git('config','branch.x.remote','origin');
  const dtip=d.git('rev-parse','x'),dshown=commandsFor(reuseMessage(d.repo,'y'),'x');
  earlierRun(d,'x','x-moved',dtip,{deleted:true});if(both)d.git('config','--add','branch.x-moved.ascMoveFrom',`x ${dtip} 0123456789abcdef`);
  const done=sh(d.repo,dshown);assert.equal(done.status,0,done.stdout+done.stderr);
  assert.equal(JSON.parse(done.stdout).moved,'x-moved-2',String(both));assert.equal(d.git('config','branch.x-moved-2.merge'),'refs/heads/x');
  assert.equal(spawnSync('git',['-C',d.repo,'config','--get-all','branch.x-moved.ascMoveFrom']).status,1,'the earlier run is finished');
 }
 // The new name moved on while x is still checked out: refused, so no HEAD is put on another commit.
 const v=fixture(t);
 v.git('branch','x');v.git('branch','-m','x','y');v.git('switch','-q','-c','x');const vtip=v.git('rev-parse','x'),vshown=commandsFor(reuseMessage(v.repo,'y'),'x');
 earlierRun(v,'x','x-moved',vtip,{at:v.git('rev-parse','HEAD')});v.git('update-ref','refs/heads/x-moved',v.git('commit-tree','-p',vtip,'-m','on moved',`${vtip}^{tree}`));
 assert.equal(sh(v.repo,vshown).status,2);assert.equal(v.git('symbolic-ref','HEAD'),'refs/heads/x');
 // Settings already moved and only the mark left: the run again finishes without a note (reviewer M2).
 const n=fixture(t);
 n.git('branch','x');n.git('branch','-m','x','y');n.git('branch','x');
 const ntip=n.git('rev-parse','x'),nshown=commandsFor(reuseMessage(n.repo,'y'),'x');
 earlierRun(n,'x','x-moved',ntip,{deleted:true});n.git('update-ref','-d','refs/heads/x',ntip);n.git('config','branch.x-moved.remote','origin');n.git('config','branch.x-moved.merge','refs/heads/x');
 const finished=sh(n.repo,nshown);assert.equal(finished.status,0,finished.stdout+finished.stderr);assert.equal(JSON.parse(finished.stdout).note,undefined);
 // An earlier run made the new name and stopped; the name then advanced and is checked out: the run again changes
 // nothing (reviewer M1 on the branch-move commit).
 const e=fixture(t);
 e.git('branch','x');e.git('branch','-m','x','y');e.git('branch','x');
 const first=commandsFor(reuseMessage(e.repo,'y'),'x'),start=e.git('rev-parse','x');
 earlierRun(e,'x','x-moved',start);
 e.git('switch','-q','x');const ahead=e.commit('ahead');
 assert.equal(sh(e.repo,first).status,2);
 assert.equal(e.git('symbolic-ref','HEAD'),'refs/heads/x');assert.equal(e.git('rev-parse','x'),ahead);assert.equal(e.git('rev-parse','x-moved'),start);
 // The configuration cannot be written (a lock): the run fails after the move, and the same command finishes it.
 const f=fixture(t);
 f.git('branch','x');f.git('branch','-m','x','y');f.git('branch','x');f.git('config','branch.x.remote','origin');f.git('config','branch.x.merge','refs/heads/x');
 const shown=commandsFor(reuseMessage(f.repo,'y'),'x'),lock=path.join(f.repo,'.git','config.lock');
 f.git('config','core.logAllRefUpdates','false');fs.writeFileSync(lock,'');
 assert.equal(sh(f.repo,shown).status,2);
 assert.ok(shown.endsWith(`--tip ${f.git('rev-parse','x')}`),'x is where it was');assert.equal(spawnSync('git',['-C',f.repo,'rev-parse','--verify','--quiet','refs/heads/x-moved']).status,1,'nothing moved');
 fs.rmSync(lock);
 const again=sh(f.repo,shown);assert.equal(again.status,0,again.stdout+again.stderr);
 assert.equal(f.git('config','branch.x-moved.merge'),'refs/heads/x');assert.equal(spawnSync('git',['-C',f.repo,'config','--get','branch.x.merge']).status,1);
 assert.equal(spawnSync('git',['-C',f.repo,'config','--get','branch.x-moved.ascMoveFrom']).status,1,'the pending mark is removed');
 // Stopped after the name was deleted (its settings not moved yet), and a commit made on the new name: the pending
 // mark still finds it and the run again moves the settings (CodeRabbit on 8fe1609).
 const p=fixture(t);
 p.git('branch','x');p.git('branch','-m','x','y');p.git('branch','x');p.git('config','branch.x.remote','origin');p.git('config','branch.x.merge','refs/heads/x');
 const pshown=commandsFor(reuseMessage(p.repo,'y'),'x'),ptip=p.git('rev-parse','x');
 earlierRun(p,'x','x-moved',ptip,{deleted:true});p.git('update-ref','-d','refs/heads/x',ptip);
 p.git('switch','-q','x-moved');const onMoved=p.commit('on the new name');p.git('switch','-q','main');
 const resumed=sh(p.repo,pshown);assert.equal(resumed.status,0,resumed.stdout+resumed.stderr);
 assert.equal(p.git('rev-parse','x-moved'),onMoved);assert.equal(p.git('config','branch.x-moved.merge'),'refs/heads/x');
 assert.equal(spawnSync('git',['-C',p.repo,'config','--get','branch.x-moved.ascMoveFrom']).status,1);
 assert.deepEqual(sorted(relatedReviewBranches(f.repo,['y'])),['x','y']);
 // A finished move is not resumed (CodeRabbit on 8fe1609): x made again at the same tip moves to a new name, and the
 // earlier one keeps its settings.
 const tipNow=f.git('rev-parse','x-moved');f.git('branch','x',tipNow);f.git('config','branch.x.remote','origin');f.git('config','branch.x.merge','refs/heads/other');
 const second=sh(f.repo,commandsFor(reuseMessage(f.repo,'y'),'x'));assert.equal(second.status,0,second.stdout+second.stderr);
 assert.equal(JSON.parse(second.stdout).moved,'x-moved-2');assert.equal(f.git('config','branch.x-moved.merge'),'refs/heads/x');assert.equal(f.git('config','branch.x-moved-2.merge'),'refs/heads/other');
});

test('CodeRabbit on 3fdd3de: another branch\'s reused chain excluded by its destinations is excluded as the same chain without the reuse',t=>{
 // A review of another branch with an open Medium on a commit inside this PR's range; the branch renamed and pushed
 // elsewhere. Its findings are passed over by the destination rule with or without the name made again (the reuse
 // adds no exclusion).
 for(const reuse of [false,true]){
  const f=fixture(t);
  f.git('switch','-q','-c','other',f.base);const reviewed=f.commit('reviewed');f.findings('other',reviewed);
  f.git('switch','-q','-c','in-pr');const head=f.commit('pr');f.git('switch','-q','main');
  f.git('config','branch.in-pr.remote','origin');f.git('config','branch.in-pr.merge','refs/heads/in-pr');
  f.git('branch','-m','other','renamed');f.git('config','branch.renamed.remote','origin');f.git('config','branch.renamed.merge','refs/heads/elsewhere');
  if(reuse){f.git('branch','other',f.base);f.git('config','branch.other.remote','origin');f.git('config','branch.other.merge','refs/heads/elsewhere2');}
  assert.deepEqual(prReviewBranches(f.repo,'o/r','in-pr',{head,base:f.base,baseTip:f.tip}).branches,['in-pr'],String(reuse));
 }
});

test('merge-check\'s open-findings read (openChain) passes over a detached review of another branch\'s reused chain, in the shared ledger and in a worktree record',async t=>{
 // The shared ledger: a detached entry associated with a branch whose name was made again.
 const f=fixture(t);
 f.git('switch','-q','-c','side-topic',f.base);f.git('commit','--allow-empty','-m','side');const reviewed=f.git('rev-parse','HEAD');f.git('switch','-q','published-topic');
 f.findings(DETACHED_LEDGER,reviewed,{detachedBranches:['side-topic']});
 f.git('branch','-m','side-topic','renamed-side');f.git('branch','side-topic',f.base);
 const options={required:true,branches:['published-topic'],head:f.head,base:f.base};
 assert.equal(openChain(f.repo,{...options,reuse:'include'}),null);
 assert.throws(()=>openChain(f.repo,options),REUSED);
 // A worktree record: a review run on a detached HEAD of feature, then feature renamed and its name made again.
 const g=setup(t);fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);
 runGit(g.repo,'checkout','-q','--detach');
 assert.equal((await hostReview(g,g.repo,path.join(reviewStateDir(g.repo),'001','review'))).status,'completed');
 runGit(g.repo,'checkout','-qb','unrelated','main');runGit(g.repo,'commit','--allow-empty','-qm','unrelated');const head=runGit(g.repo,'rev-parse','HEAD');
 assert.equal(openChain(g.repo,{required:true,branches:['feature'],head})?.medium,1,'the detached review is owed by feature');
 runGit(g.repo,'branch','-m','feature','feature-renamed');runGit(g.repo,'branch','feature','main');
 assert.equal(openChain(g.repo,{required:true,branches:['unrelated'],head,reuse:'include'}),null);
 assert.throws(()=>openChain(g.repo,{required:true,branches:['unrelated'],head}),REUSED);
 // The renamed branch's own judgement still stops on the reuse.
 assert.throws(()=>openChain(g.repo,{required:true,branches:['feature-renamed'],head,reuse:'include'}),REUSED);
 // Another worktree's record (read as legacyOnly): the detached run is in a linked worktree, judged from the main one.
 const h=setup(t);fs.writeFileSync(h.requestFile,'原文');h.review(INITIAL);
 const linked=path.join(h.root,'linked');runGit(h.repo,'worktree','add','-q','--detach',linked,'feature');
 assert.equal((await hostReview(h,linked,path.join(reviewStateDir(linked),'001','review'))).status,'completed');
 runGit(h.repo,'checkout','-qb','unrelated','main');runGit(h.repo,'commit','--allow-empty','-qm','unrelated');const other=runGit(h.repo,'rev-parse','HEAD');
 assert.equal(openChain(h.repo,{required:true,branches:['feature'],head:other})?.medium,1,'the linked worktree\'s detached review is owed by feature');
 runGit(h.repo,'branch','-m','feature','feature-renamed');runGit(h.repo,'branch','feature','main');
 assert.equal(openChain(h.repo,{required:true,branches:['unrelated'],head:other,reuse:'include'}),null);
 assert.throws(()=>openChain(h.repo,{required:true,branches:['unrelated'],head:other}),REUSED);
});
