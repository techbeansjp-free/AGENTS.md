import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {spawnSync} from 'node:child_process';
import {ISOLATED_GIT_ARGS,isolatedGitEnv,gitPathOutput,DIFF_SUBMODULES} from './source-limits.mjs';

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

const OID=/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const GIT_BYTES=64*1024*1024,GIT_MILLISECONDS=60000;
/* A -U0 patch of one path, split into what does not depend on the other side (the file header without blob ids and
   line numbers) and the lines it adds and removes, in order. */
export const patchParts=text=>{
 const header=[],changed={'+':[],'-':[]};let inHunk=false,last=null;
 for(const line of text.split('\n')){
  if(line.startsWith('@@')){inHunk=true;continue;}
  if(inHunk&&(line[0]==='+'||line[0]==='-')){changed[line[0]].push(line.slice(1));last=line[0];continue;}
  // (CodeRabbit) "\ No newline at end of file" belongs to the line before it: whether that line ends the file
  // without a newline is part of the change.
  if(inHunk&&line[0]==='\\'&&last){const lines=changed[last];lines[lines.length-1]+='\0no newline';continue;}
  if(line.startsWith('diff --git ')){inHunk=false;last=null;}
  if(!inHunk&&!line.startsWith('index '))header.push(line);
 }
 return {header:header.join('\n'),changed};
};
/* Whether the merge adds the reviewed lines, except reviewed lines the base side also added (Git's merge takes such a
   line once, from the base: two branches that each add a blank line and a section keep one blank line). The merge's
   lines keep the reviewed order; every reviewed line it lacks is one the base side added too, counted with
   multiplicity. */
export function carried(reviewed,merged,base){
 const spare=new Map();for(const line of base)spare.set(line,(spare.get(line)??0)+1);
 let at=0;
 for(const line of reviewed){
  if(at<merged.length&&merged[at]===line){at++;continue;}
  const left=spare.get(line)??0;if(!left)return false;spare.set(line,left-1);
 }
 return at===merged.length;
}
const BINARY=/^(?:Binary files |GIT binary patch)/m;

/**
 * #2387: whether a merge of the base into the PR needs no review of its own, read from Git itself. This is the rule the
 * path lists of baseMergeVerdict approximate (a path both sides changed is never accepted there); it is asked where that
 * approximation refuses, so a merge accepted before is still accepted.
 *
 * 1. Nothing by hand: the merge's tree is the tree Git's automatic merge of its two parents makes (merge-tree), with
 *    the attributes (merge drivers such as merge=union) of the base parent, which is on the trusted base. Attributes of
 *    the PR side, of the worktree, of $GIT_DIR/info/attributes and of the user or system are not read, so a PR cannot
 *    declare a driver for itself. The merge runs in an empty scratch repository that borrows the objects
 *    (alternates), so no repository configuration (a merge driver command, merge.renames, diff settings) takes part:
 *    only Git's built-in drivers (text, union, binary) are reproduced, and a merge another driver made is refused.
 * 2. Nothing reviewed lost: on every path the PR side changed since the merge base, the merge's change against its
 *    base parent is the PR side's change (the -U0 lines added and removed in order, and the file header with modes;
 *    context and line numbers may differ), or both sides made the same change and the merge keeps it. A reviewed added line
 *    the base side also added may be missing from the merge's change: Git took it once, from the base
 *    (carried). The merge changes no other path.
 *
 * Returns {clean:true}, {clean:false, reason, paths} (review the merge), or {clean:null, reason} when Git could not
 * answer (not a repository, an object missing, a Git without --attr-source): the caller treats that as not accepted.
 */
export function reproducedMerge(directory,{merge,pr,base}){
 const unknown=reason=>({clean:null,reason,paths:[]}),refuse=(reason,paths=[])=>({clean:false,reason:`${reason}${paths.length?` ${paths.slice(0,5).join(', ')}`:''}`,paths:[...paths].sort()});
 if(![merge,pr,base].every(sha=>OID.test(sha??'')))return unknown('the merge and its parents are not full commit ids');
 const env=isolatedGitEnv(),options={encoding:'utf8',timeout:GIT_MILLISECONDS,maxBuffer:GIT_BYTES};
 const inRepo=args=>spawnSync('git',['-C',directory,...ISOLATED_GIT_ARGS,...args],{...options,env});
 const common=inRepo(['rev-parse','--path-format=absolute','--git-common-dir']),format=inRepo(['rev-parse','--show-object-format']);
 if(common.status!==0||format.status!==0)return unknown(`${directory} is not a Git repository that Git can read`);
 let scratch=null;
 try{
  scratch=fs.mkdtempSync(path.join(os.tmpdir(),'asc-merge-'));
  // (CodeRabbit) No template: a template's info/attributes would be copied in and apply despite --attr-source.
  if(spawnSync('git',['init','--bare','--quiet','--template=',`--object-format=${format.stdout.trim()}`,scratch],{...options,env}).status!==0)return unknown('Git could not create a scratch repository');
  const scratchEnv={...env,GIT_DIR:scratch,GIT_ALTERNATE_OBJECT_DIRECTORIES:path.join(gitPathOutput(common.stdout),'objects')};
  // A patch is read as latin1, one character per byte, so lines that are not UTF-8 are compared as they are.
  const git=(args,codes=[0],encoding='utf8')=>{const r=spawnSync('git',[...ISOLATED_GIT_ARGS,...args],{...options,encoding,env:scratchEnv,cwd:scratch});return codes.includes(r.status)&&!r.error?r:null;};
  const lines=args=>{const r=git(args);return r?r.stdout.split('\n').filter(Boolean):null;};
  const parents=lines(['rev-list','--parents','-n','1',merge,'--']);
  if(!parents)return unknown(`the merge ${merge} is not in ${directory}; fetch the PR HEAD there (git -C ${directory} fetch origin), then run this again`);
  if(parents[0]!==[merge,pr,base].join(' '))return refuse(`${merge} is not a merge of ${pr} (first parent) and ${base}`);
  const bases=lines(['merge-base','--all',pr,base]);
  if(!bases)return unknown(`Git could not find the merge base of ${pr} and ${base}`);
  if(bases.length!==1)return refuse(`${pr} and ${base} have ${bases.length} merge bases, so the change the PR side made is not one diff`);
  const auto=git([`--attr-source=${base}`,'merge-tree','--write-tree','--no-messages',pr,base],[0,1]);
  if(!auto)return unknown(`Git could not reproduce the merge (merge-tree --write-tree and --attr-source need a newer Git)`);
  if(auto.status===1)return refuse("Git's automatic merge of the two sides conflicts at",auto.stdout.split('\n').slice(1).map(line=>line.split('\t')[1]).filter(Boolean).filter((file,i,all)=>all.indexOf(file)===i));
  const tree=auto.stdout.split('\n')[0].trim(),actual=lines(['rev-parse','--verify',`${merge}^{tree}`]);
  if(!OID.test(tree)||!actual)return unknown('Git could not read the trees to compare');
  if(tree!==actual[0])return refuse("the merge differs from Git's automatic merge of the two sides (a change by hand, or a merge driver other than Git's own) at",(lines(['diff',DIFF_SUBMODULES,'--name-only','--no-renames',tree,merge])??[]));
  // path -> "mode sha" or null (removed): the end state of each path a diff changes.
  const raw=(from,to)=>{
   const r=git(['diff',DIFF_SUBMODULES,'--raw','--no-renames','--no-abbrev','-z',from,to]);if(!r)return null;
   // (CodeRabbit) A path that is not UTF-8 would be read as another name, whose patches are empty: not answered.
   if(r.stdout.includes('\uFFFD'))return null;
   const parts=r.stdout.split('\0'),out=new Map();
   for(let at=0;at+1<parts.length;at+=2){if(!parts[at])break;const [,mode,,sha,status]=parts[at].slice(1).split(' ');out.set(parts[at+1],status==='D'?null:`${mode} ${sha}`);}
   return out;
  };
  const prSide=raw(bases[0],pr),baseSide=raw(bases[0],base),applied=raw(base,merge);
  if(!prSide||!baseSide||!applied)return unknown('Git could not list the changes of the two sides');
  const extra=[...applied.keys()].filter(file=>!prSide.has(file));
  if(extra.length)return refuse('the merge changed paths the PR side did not change:',extra);
  const patch=(from,to,file)=>{const r=git(['diff',DIFF_SUBMODULES,'-U0','--no-color','--no-ext-diff','--no-textconv','--no-renames',from,to,'--',`:(literal)${file}`],[0],'latin1');return r?r.stdout:null;};
  const lost=[];
  for(const [file,state] of prSide){
   if(baseSide.has(file)&&baseSide.get(file)===state){if(applied.has(file))lost.push(file);continue;}
   if(!baseSide.has(file)){if(applied.get(file)!==state)lost.push(file);continue;}
   const reviewed=patch(bases[0],pr,file),merged=patch(base,merge,file),onBase=patch(bases[0],base,file);
   if(reviewed===null||merged===null||onBase===null)return unknown('Git could not read the changes of the two sides');
   // Both sides changed this path, so neither patch can be empty; an empty one means the path was not read.
   if(!reviewed||!onBase)return unknown(`Git showed no change of ${file} on a side that changed it`);
   if([reviewed,merged,onBase].some(text=>BINARY.test(text))){lost.push(file);continue;}
   const r=patchParts(reviewed),m=patchParts(merged),b=patchParts(onBase);
   // Removed lines must match exactly: a reviewed removal the base side also made (for example by editing that line)
   // that the merge then shows as nothing is the case of union reviving an edited row, which needs review.
   // (CodeRabbit) An empty merge change: the merge holds the base side's file, which already has every reviewed added
   // line (the PR added X, the base X and Y). The PR side then may not have removed a line or changed the mode.
   const sameHeader=merged?r.header===m.header:!/^(?:old|new|deleted file|new file) mode /m.test(r.header);
   if(!sameHeader||r.changed['-'].join('\n')!==m.changed['-'].join('\n')||r.changed['-'].length!==m.changed['-'].length||!carried(r.changed['+'],m.changed['+'],b.changed['+']))lost.push(file);
  }
  if(lost.length)return refuse("the merge does not carry the PR side's own change as it was (lines added and removed) at",lost);
  return {clean:true,reason:null,paths:[]};
 }finally{if(scratch)fs.rmSync(scratch,{recursive:true,force:true});}
}
