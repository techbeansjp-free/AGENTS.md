/**
 * #2306: one judgement of "a merge of the base that resolved nothing by hand", used where a check is launched
 * (host-session, lists from local Git) and where the review evidence is accepted (merge-check, lists from GitHub).
 * Two copies of this rule answered differently for a path both sides changed to the same content: the submission
 * side refused the merge as not clean while the launch side had nothing to show.
 *
 * A change list is [{filename, status, sha, previous_filename?, mode?}]: GitHub's compare `files`, or `git diff --raw`
 * entries. A rename is read as a removal and an addition, so rename detection (which the two sources do not share)
 * cannot change the answer.
 */

/** path -> {removed, sha, mode}: the state each changed path ends in. */
function endStates(files){
 const out=new Map();
 for(const f of files)if(f.status==='renamed'&&f.previous_filename)out.set(f.previous_filename,{removed:true,sha:null,mode:null});
 for(const f of files)out.set(f.filename,f.status==='removed'?{removed:true,sha:null,mode:null}:{removed:false,sha:f.sha||null,mode:f.mode??null});
 return out;
}

/** Same end state; a content hash that cannot be read is never equal, and a mode is compared when both lists carry it. */
function sameState(a,b){
 if(!a||!b||a.removed!==b.removed)return false;
 if(a.removed)return true;
 return Boolean(a.sha)&&a.sha===b.sha&&(a.mode===null||b.mode===null||a.mode===b.mode);
}

/**
 * prSide and baseSide are each side's changes since their merge base; applied is what the merge changed on its base
 * parent. The merge is clean when it brings onto the base parent exactly the PR side's own changes, and every path
 * both sides changed ended in the same state on both (same content and mode, or removed on both), which the merge
 * keeps. `modes(role)` (role: merge, pr or base; a Map of path to file mode) is asked only when the lists carry no
 * mode and nothing else was found. Returns {clean, reason, paths}: the reason names up to 5 paths, paths lists all.
 */
export function baseMergeVerdict({prSide,baseSide,applied,modes=null}){
 const pr=endStates(prSide),base=endStates(baseSide),got=endStates(applied);
 const both=[],differs=[],identical=[];
 for(const [file,state] of pr){
  if(!base.has(file)){if(!sameState(state,got.get(file)))differs.push(file);continue;}
  if(!sameState(state,base.get(file)))both.push(file);
  else if(got.has(file))differs.push(file);
  else identical.push(file);
 }
 for(const file of base.keys())if(!pr.has(file)&&got.has(file))differs.push(file);
 for(const file of got.keys())if(!pr.has(file)&&!base.has(file))differs.push(file);
 const result=(reason,paths)=>({clean:false,reason:`${reason} ${paths.slice(0,5).join(', ')}`,paths:[...new Set([...both,...differs,...paths])].sort()});
 if(both.length)return result('both sides changed',both);
 if(differs.length)return result("the merge differs from the PR side's changes at",differs);
 // compare lists no file mode: the merge must keep the PR side's mode of every path it brings, and a path both sides
 // changed alike must have one mode on all three.
 const present=[...pr].filter(([,state])=>!state.removed&&state.mode===null).map(([file])=>file);
 if(modes&&present.length){
  const mine=modes('merge'),theirs=modes('pr'),same=new Set(identical),onBase=present.some(file=>same.has(file))?modes('base'):null;
  const changed=present.filter(file=>mine.get(file)!==theirs.get(file)||(same.has(file)&&onBase.get(file)!==theirs.get(file)));
  if(changed.length)return result('the merge changed the file mode of',changed);
 }
 return {clean:true,reason:null,paths:[],identical:identical.sort()};
}

/**
 * #2310: the most merges of the base that merge-check follows from a HEAD back to the reviewed HEAD (first parents
 * only). The launch of a check of base merge resolutions refuses a longer range, which merge-check would not accept.
 */
export const MAX_BASE_MERGES=20;
