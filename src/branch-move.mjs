/**
 * #2499: move a branch name that was made again after a rename out of its rename chain, so that the review records of
 * the chain stay with the renamed branch. The reuse stop of review-ledger.mjs prints this command for each existing
 * name of the chain; the user runs it for the name made again (Git's records do not tell ASC which one it is).
 *
 * Everything is read when it runs, not when the stop was shown (CodeRabbit on 3fdd3de): the tip, the worktrees that
 * have the name checked out, and the branch's configuration. No rename is used (a rename would join the new name to
 * the chain), and the new name is in no rename record and clashes with no branch, also not as a parent or child path.
 * Each step leaves a valid state, and the same command run again after a failure finishes the move (CodeRabbit on
 * 8fe1609):
 *  1. a pending mark (branch.<new>.ascMoveFrom = "<name> <tip> <run>") is added: what a later run resumes, with the
 *     reflog entry that made the branch for that run (only that); after the delete it says "deleted";
 *  2. one update-ref transaction makes the new name at the tip, verifying that the name is still at the tip;
 *  3. each worktree whose HEAD names the name is pointed at the new name, only if its HEAD still names it; if the name
 *     then no longer points at the tip (a commit came in between), those HEADs go back and the run stops; otherwise the
 *     name is deleted only if it is still at the tip;
 *  4. a worktree that checked the name out meanwhile (a checkout writes HEAD only) is pointed at the new name too;
 *  5. the branch's local configuration (upstream, push destination, which map a PR to it) is moved to the new name;
 *  6. the pending mark is removed: a finished move is never resumed, also when the name is made again at the same tip.
 * A worktree is written only when it is one of this repository (its common directory is this one's).
 */
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import path from 'node:path';
import {readBranchRenames,relatedReviewBranches} from './review-ledger.mjs';
import {validBranchName,ISOLATED_GIT_ARGS,isolatedGitEnv,shellQuote} from './source-limits.mjs';

const HEADS='refs/heads/',ZERO=/^0+$/,SHA=/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/,PENDING='ascmovefrom';
const gitArgs=(cwd,args)=>['-C',cwd,...ISOLATED_GIT_ARGS,...args];
const git=(cwd,args,input)=>spawnSync('git',gitArgs(cwd,args),{encoding:'utf8',input,timeout:30000,env:isolatedGitEnv()});
const fail=message=>Object.assign(Error(message),{code:'ASC_BRANCH_MOVE'});

function commonDir(place){
 const out=git(place,['rev-parse','--path-format=absolute','--git-common-dir']);
 return out.status===0?path.resolve(out.stdout.trim()):null;
}
function branches(worktree){
 const out=git(worktree,['for-each-ref','--format=%(refname)%00%(objectname)','refs/heads']);
 if(out.status!==0)throw fail('Git could not list the local branches');
 return new Map(out.stdout.split('\n').filter(Boolean).map(line=>line.split('\0')).map(([ref,sha])=>[ref.slice(HEADS.length),sha]));
}
/** The worktrees whose HEAD names refs/heads/<name> now. */
function checkedOut(worktree,name){
 const out=git(worktree,['worktree','list','--porcelain','-z']);
 if(out.status!==0)throw fail('Git could not list the worktrees');
 const places=[];let place=null;
 for(const field of out.stdout.split('\0')){if(field.startsWith('worktree '))place=field.slice(9);else if(field===`branch ${HEADS}${name}`&&place)places.push(place);}
 return places;
}
/** The local branch configuration: [key, value] (value null for a key without one). */
function settings(worktree){
 const out=git(worktree,['config','--local','-z','--get-regexp','^branch\\.']);
 if(out.status!==0&&out.status!==1)throw fail('Git could not read the branch configuration');
 return (out.status===0?out.stdout.split('\0'):[]).filter(Boolean).map(item=>{const at=item.indexOf('\n');return at<0?[item,null]:[item.slice(0,at),item.slice(at+1)];});
}
const sectionOf=(entries,name)=>{const prefix=`branch.${name}.`;return entries.filter(([key])=>key.startsWith(prefix)&&!key.slice(prefix.length).includes('.')).map(([key,value])=>[key.slice(prefix.length),value]);};
const made=(name,tip,run)=>`asc branch-move: ${name} at ${tip} (${run})`;
/** The unfinished earlier run of this move: a branch with a pending mark "<name> <tip> <run>[ deleted]" whose oldest
 * reflog entry is the one this move wrote when it made the branch for that run (a mark alone, left by a run stopped
 * before it made the branch, proves nothing), and that still contains <tip>. {branch, run, deleted} or null. */
function earlierMove(worktree,live,name,tip){
 const entries=settings(worktree);
 for(const branch of live.keys()){
  if(branch===name)continue;
  // A run's marks: "deleted" wins when both are there (its plain mark could not be removed).
  const runs=new Map();
  for(const [variable,value] of sectionOf(entries,branch)){
   const mark=variable===PENDING&&/^(\S+) ([0-9a-f]+) ([0-9a-f]{16})( deleted)?$/.exec(value??'');
   if(mark&&mark[1]===name&&mark[2]===tip)runs.set(mark[3],Boolean(runs.get(mark[3]))||Boolean(mark[4]));
  }
  for(const [run,deleted] of runs){
   const log=git(worktree,['reflog','show','--format=%gs',`${HEADS}${branch}`,'--']);
   if(log.status!==0||log.stdout.trim().split('\n').at(-1)!==made(name,tip,run))continue;
   if(git(worktree,['merge-base','--is-ancestor',tip,`${HEADS}${branch}`]).status!==0)continue;
   return {branch,run,deleted};
  }
 }
 return null;
}
const escape=text=>text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
/** Remove the pending marks of this run only (another run's mark on the same name stays). */
const unmark=(worktree,moved,name,tip,run)=>git(worktree,['config','--local','--unset-all',`branch.${moved}.${PENDING}`,`^${escape(name)} ${tip} ${run}( deleted)?$`]);
function newName(worktree,live,name){
 const {groups}=readBranchRenames(worktree),taken=new Set([...live.keys(),...groups.flat()]);
 // A ref may not be a parent or a child path of another (refs/heads/x-moved and refs/heads/x-moved/a).
 const clash=candidate=>[...taken].some(other=>other===candidate||other.startsWith(`${candidate}/`)||candidate.startsWith(`${other}/`));
 for(let n=1;n<1000;n++){
  const candidate=n===1?`${name}-moved`:`${name}-moved-${n}`;
  if(!clash(candidate)&&validBranchName(candidate)&&git(worktree,['check-ref-format','--branch',candidate]).status===0)return candidate;
 }
 throw fail(`No new name for ${name} could be found`);
}
/** Point the HEAD of a worktree of this repository from <from> to <to>, only if it still names <from>: one checked
 * update (symref-update). */
function pointHead(place,common,from,to){
 if(commonDir(place)!==common)throw fail(`${place} is no longer a worktree of this repository; nothing was written there`);
 const result=git(place,['update-ref','--no-deref','--stdin'],`symref-update HEAD ${HEADS}${to} ref ${HEADS}${from}\n`);
 if(result.status!==0)throw fail(`The HEAD of ${place} could not be moved from ${from} to ${to}: ${result.stderr.trim()}`);
}
/** Git 2.46 or later: update-ref --stdin has symref-update, the only way to move a HEAD only if it still names a
 * branch. An older Git cannot compare and write a HEAD as one step, so the move is refused before anything changes. */
function checkedHeadUpdates(worktree){
 const version=/git version (\d+)\.(\d+)/.exec(git(worktree,['version']).stdout??'');
 return Boolean(version)&&(Number(version[1])>2||Number(version[1])===2&&Number(version[2])>=46);
}
function moveConfig(worktree,from,to){
 const own=sectionOf(settings(worktree),from).filter(([variable])=>variable!==PENDING);
 // Written whole for each key (any value left by an earlier failed run is replaced); the old section goes only if it
 // did not change meanwhile (a change is not lost: the run again copies it).
 for(const variable of new Set(own.map(([name])=>name))){
  const key=`branch.${to}.${variable}`;
  const unset=git(worktree,['config','--local','--unset-all',key]);if(unset.status!==0&&unset.status!==5)throw fail(`Git could not write ${key}; run the same command again`);
  for(const [,value] of own.filter(([name])=>name===variable)){
   const set=git(worktree,value===null?['config','--local','--bool','--add',key,'true']:['config','--local','--add',key,value]);
   if(set.status!==0)throw fail(`Git could not write ${key}; run the same command again`);
  }
 }
 const now=sectionOf(settings(worktree),from).filter(([variable])=>variable!==PENDING);
 if(JSON.stringify(now)!==JSON.stringify(own))throw fail(`The settings of ${from} changed while they were moved; run the same command again`);
 if(sectionOf(settings(worktree),from).length&&git(worktree,['config','--local','--remove-section',`branch.${from}`]).status!==0)throw fail(`Git could not remove the configuration of ${from}; run the same command again`);
}

/** Move <name> (at <tip>, as the reuse stop showed it) out of its rename chain; returns {name,moved,tip,worktrees}. */
export function moveReusedBranch(worktree,name,tip){
 if(!validBranchName(name))throw fail('The branch name is not valid');
 if(!SHA.test(tip??'')||ZERO.test(tip))throw fail('--tip needs the full commit the stop showed');
 const common=commonDir(worktree);if(!common)throw fail(`${worktree} is not a Git worktree`);
 const live=branches(worktree);
 // Only a HEAD to move needs Git 2.46 (reviewer M1 on the 37355fa fix).
 if(checkedOut(worktree,name).length&&!checkedHeadUpdates(worktree))throw fail(`${name} is checked out, and moving that HEAD needs Git 2.46 or later (update-ref --stdin symref-update); nothing was changed. Switch that worktree to another branch, or update Git`);
 let earlier=earlierMove(worktree,live,name,tip);
 let moved=earlier?.branch??null,run=earlier?.run??null;
 // Before anything changes (also when an earlier run made the new name): the name, if still there, is at the tip.
 if(live.has(name)&&live.get(name)!==tip)throw fail(`${name} no longer points at ${tip}; nothing was changed${moved?` (${moved} is from an earlier run)`:''}. Run review-run again for the current command`);
 // The earlier run deleted the name: a branch of that name now is a later one, not this move's (CodeRabbit on 37355fa).
 // That run's mark is removed, and the name now is moved as a new move, with the settings it has now (whose they
 // are, the earlier branch's or ones written for the later one, cannot be told, so they stay with the name; reviewer L2).
 if(earlier?.deleted&&live.has(name)){
  if(![0,5].includes(unmark(worktree,moved,name,tip,run).status))throw fail(`Git could not finish the configuration of ${moved}; run the same command again`);
  earlier=null;moved=null;run=null;
 }
 // A HEAD still naming the name moves to the new name only if both are the same commit (its index and files are that).
 if(earlier&&live.has(name)&&live.get(moved)!==tip&&checkedOut(worktree,name).length)throw fail(`${moved} has moved on from ${tip} while ${name} is still checked out; nothing was changed. Look at both`);
 if(!moved){
  if(!live.has(name))throw fail(`${name} is not a local branch`);
  // Only a name of a reused chain: the stop is what says the records cannot be told apart.
  try{relatedReviewBranches(worktree,[name]);throw fail(`${name} is not in a rename chain with another existing name; nothing to move`);}
  catch(error){if(error.code==='ASC_BRANCH_MOVE')throw error;if(!/previously renamed branch name has been reused/.test(error.message))throw error;}
  moved=newName(worktree,live,name);run=randomBytes(8).toString('hex');
  // Added, not replaced: a concurrent run of the same move keeps its own mark.
  const pending=git(worktree,['config','--local','--add',`branch.${moved}.${PENDING}`,`${name} ${tip} ${run}`]);
  if(pending.status!==0)throw fail(`Git could not write the configuration; nothing was moved`);
  const making=git(worktree,['update-ref','--create-reflog','-m',made(name,tip,run),'--stdin'],`create ${HEADS}${moved} ${tip}\nverify ${HEADS}${name} ${tip}\n`);
  if(making.status!==0){
   // Nothing was made: this run's mark goes too.
   unmark(worktree,moved,name,tip,run);
   throw fail(`${moved} could not be made at ${tip} (${name} may have moved): ${making.stderr.trim()}`);
  }
 }
 const worktrees=[];
 if(branches(worktree).has(name)){
  for(const place of checkedOut(worktree,name)){pointHead(place,common,name,moved);worktrees.push(place);}
  // A commit made between the check of the tip and a HEAD's move went to the name: those HEADs go back, nothing else
  // changes. (The ref lock of a branch also locks a HEAD that names it, so it cannot be held across the HEAD's move.)
  const back=reason=>{for(const place of worktrees)try{pointHead(place,common,moved,name);}catch{/* reported below */}return fail(`${reason}; ${worktrees.length?`the HEAD of ${worktrees.join(', ')} was pointed back at ${name}, and `:''}${moved} is kept at ${tip}. Look at both, then run review-run again for the current command`);};
  if(branches(worktree).get(name)!==tip)throw back(`${name} moved from ${tip} meanwhile`);
  // Recorded before the delete (reviewer M4): once the name may be gone, a later branch of the name is never taken
  // for this move. If the delete then fails, the record goes again; if that fails too, a later run only moves the
  // name as a new move, which is safe.
  if(git(worktree,['config','--local','--add',`branch.${moved}.${PENDING}`,`${name} ${tip} ${run} deleted`]).status!==0)throw back(`Git could not write the configuration of ${moved}`);
  const gone=git(worktree,['update-ref','--no-deref','-d',`${HEADS}${name}`,tip]);
  if(gone.status!==0){
   git(worktree,['config','--local','--unset-all',`branch.${moved}.${PENDING}`,`^${escape(name)} ${tip} ${run} deleted$`]);
   throw back(`${name} could not be deleted at ${tip}: ${gone.stderr.trim()}`);
  }
  git(worktree,['config','--local','--unset-all',`branch.${moved}.${PENDING}`,`^${escape(name)} ${tip} ${run}$`]);
 }
 for(const place of checkedOut(worktree,name)){pointHead(place,common,name,moved);worktrees.push(place);}
 moveConfig(worktree,name,moved);
 // Read from the new name: also right when an earlier run already moved the settings.
 const tracking=sectionOf(settings(worktree),moved).some(([variable])=>['remote','merge','pushremote'].includes(variable));
 if(![0,5].includes(unmark(worktree,moved,name,tip,run).status))throw fail(`Git could not finish the configuration of ${moved}; run the same command again`);
 // Without its own upstream or push setting, a PR of the name was mapped by the same name, which the move ends.
 return {name,moved,tip,worktrees,...(tracking?{}:{note:`${name} had no upstream or push setting; for a PR of ${name}, set one: git branch --set-upstream-to=${shellQuote(`<remote>/${name}`)} ${shellQuote(moved)}`})};
}
