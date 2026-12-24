/**
 * #2499: move a branch name that was made again after a rename out of its rename chain, so that the review records of
 * the chain stay with the renamed branch. The reuse stop of review-ledger.mjs prints this command for each existing
 * name of the chain; the user runs it for the name made again (Git's records do not tell ASC which one it is).
 *
 * Everything is read when it runs, not when the stop was shown (CodeRabbit on 3fdd3de): the tip, the worktrees that
 * have the name checked out, and the branch's configuration. No rename is used (a rename would join the new name to
 * the chain), and the new name is in no rename record and clashes with no branch, also not as a parent or child path.
 * The steps leave a valid state after each one, and a run again after a failure finishes the move:
 *  1. the new name is made at the tip shown, with a reflog message naming the move (how a later run finds it);
 *  2. each worktree whose HEAD names the name is pointed at the new name, only if its HEAD still names it;
 *  3. the name is deleted only if it still points at the tip shown;
 *  4. a worktree that checked the name out meanwhile is pointed at the new name too;
 *  5. the branch's local configuration (upstream, push destination, which map a PR to it) is moved to the new name.
 */
import {spawnSync} from 'node:child_process';
import {readBranchRenames,relatedReviewBranches} from './review-ledger.mjs';
import {validBranchName,ISOLATED_GIT_ARGS,isolatedGitEnv} from './source-limits.mjs';

const HEADS='refs/heads/',ZERO=/^0+$/,SHA=/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const git=(cwd,args,input)=>spawnSync('git',['-C',cwd,...ISOLATED_GIT_ARGS,...args],{encoding:'utf8',input,timeout:30000,env:isolatedGitEnv()});
const fail=message=>Object.assign(Error(message),{code:'ASC_BRANCH_MOVE'});
const mark=(name,tip)=>`asc branch-move: ${name} at ${tip} moved out of its rename chain`;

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
/** The branch made by an earlier run of this move that did not finish: its reflog is only the entry that made it (a
 * branch used, renamed or moved since has more, and is not taken for one). */
function earlierMove(worktree,live,name,tip){
 for(const [branch,sha] of live){
  if(sha!==tip||branch===name)continue;
  const log=git(worktree,['reflog','show','--format=%gs',`${HEADS}${branch}`,'--']);
  const entries=log.status===0?log.stdout.trim().split('\n'):[];
  if(entries.length===1&&entries[0]===mark(name,tip))return branch;
 }
 return null;
}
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
/** Point the HEAD of a worktree from <from> to <to>, only if it still names <from>: one checked update (symref-update),
 * or, with a Git older than that command (before 2.46), a read of HEAD just before git symbolic-ref (reviewer M2). */
function pointHead(place,from,to){
 const result=git(place,['update-ref','--no-deref','--stdin'],`symref-update HEAD ${HEADS}${to} ref ${HEADS}${from}\n`);
 if(result.status===0)return;
 if(/unknown command/i.test(result.stderr)){
  const now=git(place,['symbolic-ref','-q','HEAD']);
  if(now.status===0&&now.stdout.trim()===`${HEADS}${from}`&&git(place,['symbolic-ref','HEAD',`${HEADS}${to}`]).status===0)return;
 }
 throw fail(`The HEAD of ${place} could not be moved from ${from} to ${to}: ${result.stderr.trim()}`);
}
function moveConfig(worktree,from,to){
 const out=git(worktree,['config','--local','-z','--get-regexp','^branch\\.']);
 if(out.status!==0&&out.status!==1)throw fail('Git could not read the branch configuration');
 const prefix=`branch.${from}.`,entries=(out.status===0?out.stdout.split('\0'):[]).filter(Boolean).map(item=>{const at=item.indexOf('\n');return at<0?[item,null]:[item.slice(0,at),item.slice(at+1)];}).filter(([key])=>key.startsWith(prefix)&&!key.slice(prefix.length).includes('.'));
 if(!entries.length)return;
 // Written whole for each key (any value left by an earlier failed run is replaced), then the old section goes.
 for(const variable of new Set(entries.map(([key])=>key.slice(prefix.length)))){
  const key=`branch.${to}.${variable}`;
  const unset=git(worktree,['config','--local','--unset-all',key]);if(unset.status!==0&&unset.status!==5)throw fail(`Git could not write ${key}`);
  for(const [,value] of entries.filter(([name])=>name.slice(prefix.length)===variable)){
   const set=git(worktree,value===null?['config','--local','--bool','--add',key,'true']:['config','--local','--add',key,value]);
   if(set.status!==0)throw fail(`Git could not write ${key}; run the same command again`);
  }
 }
 if(git(worktree,['config','--local','--remove-section',`branch.${from}`]).status!==0)throw fail(`Git could not remove the configuration of ${from}; run the same command again`);
}

/** Move <name> (at <tip>, as the reuse stop showed it) out of its rename chain; returns {name,moved,tip,worktrees}. */
export function moveReusedBranch(worktree,name,tip){
 if(!validBranchName(name))throw fail('The branch name is not valid');
 if(!SHA.test(tip??'')||ZERO.test(tip))throw fail('--tip needs the full commit the stop showed');
 let live=branches(worktree);
 let moved=earlierMove(worktree,live,name,tip);
 if(!moved){
  if(!live.has(name))throw fail(`${name} is not a local branch`);
  if(live.get(name)!==tip)throw fail(`${name} no longer points at ${tip}; run review-run again for the current command`);
  // Only a name of a reused chain: the stop is what says the records cannot be told apart.
  try{relatedReviewBranches(worktree,[name]);throw fail(`${name} is not in a rename chain with another existing name; nothing to move`);}
  catch(error){if(error.code==='ASC_BRANCH_MOVE')throw error;if(!/previously renamed branch name has been reused/.test(error.message))throw error;}
  moved=newName(worktree,live,name);
  const made=git(worktree,['update-ref','--create-reflog','-m',mark(name,tip),`${HEADS}${moved}`,tip,'0'.repeat(tip.length)]);
  if(made.status!==0)throw fail(`${moved} could not be made: ${made.stderr.trim()}`);
  live=branches(worktree);
 }
 // Before anything else changes (also when an earlier run made the new name): the name, if still there, is at the tip.
 if(live.has(name)&&live.get(name)!==tip)throw fail(`${name} no longer points at ${tip}; nothing was changed (${moved} is at ${tip}); look at both, then run review-run again for the current command`);
 const worktrees=[];
 for(const place of checkedOut(worktree,name)){pointHead(place,name,moved);worktrees.push(place);}
 if(live.has(name)){
  const gone=git(worktree,['update-ref','-d',`${HEADS}${name}`,tip]);
  if(gone.status!==0)throw fail(`${name} moved from ${tip} meanwhile, so it was kept; ${moved} is at ${tip}${worktrees.length?` and the HEAD of ${worktrees.join(', ')} names it`:''}. Look at both, then delete ${moved} (after switching those worktrees back) or run review-run again for the current command`);
 }
 for(const place of checkedOut(worktree,name)){pointHead(place,name,moved);worktrees.push(place);}
 moveConfig(worktree,name,moved);
 return {name,moved,tip,worktrees};
}
