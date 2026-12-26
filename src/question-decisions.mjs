import {spawnSync} from 'node:child_process';
import {questionRecordLines,reviewTimestamp} from './review-evidence.mjs';

/**
 * The read-only GitHub access and the decision owner's question decisions (asc-question-decision in PR comments), shared
 * by merge-check, which judges them before a merge, and host-session, which tells the Reviewer which earlier questions
 * the decision owner already decided so that they are not raised again as findings. One validator for both.
 */
export const OWNER=/^[A-Za-z0-9-]+$/;
export const QUESTION_DECISION_LINE='asc-question-decision',QUESTION_SOURCE_LINE='asc-question-source';
export const DECISIONS=['対象内','対象外','保留'];

export function defaultGhRunner(args,spawn=spawnSync,env=undefined){
 const p=spawn('gh',args,{encoding:'utf8',timeout:60000,maxBuffer:64*1024*1024,...(env?{env}:{})});
 return {status:p.status,stdout:p.stdout??'',stderr:p.stderr??'',error:p.error};
}
// merge-check and host-session read a github.com repository: their reads go to github.com whatever GH_HOST in the
// environment names, where a same-named repository on another host would answer. `gh api` takes the host as
// --hostname; the other commands have no such flag and read GH_HOST, so the child is given GH_HOST=github.com too.
// The flag is added after readOnlyGh has checked the call, so the read-only check is unchanged.
export const GITHUB_HOST='github.com';
export const githubComRunner=(spawn=spawnSync,env=process.env)=>args=>defaultGhRunner(args[0]==='api'?['api','--hostname',GITHUB_HOST,...args.slice(1)]:args,spawn,{...env,GH_HOST:GITHUB_HOST});
/** The runner merge-check uses when none is given: one value, so the check can tell it from a test's runner. */
export const githubComGh=githubComRunner();

/** Only GET routes (no -f/-F/-X, which would turn `gh api` into a write) and GraphQL queries reach the runner. */
export function readOnlyGh(runner=defaultGhRunner,counter={calls:0}){
 return args=>{
  if(!Array.isArray(args)||!args.every(a=>typeof a==='string')||args[0]!=='api')throw Error('gh arguments must be an api call');
  const graphql=args[1]==='graphql'&&args.length===4&&args[2]==='-f'&&/^query=\{/.test(args[3])&&!/\b(?:mutation|subscription)\b/.test(args[3].replace(/"(?:[^"\\]|\\.)*"/g,'""'));
  const get=args.length===2&&/^(?:repos|search)\//.test(args[1]);
  if(!graphql&&!get)throw Error(`gh call is not read-only: ${args.slice(0,3).join(' ')}`);
  counter.calls++;
  const p=runner(args);
  if(p.error)throw Error(`gh is unavailable for ${args[1]}: ${p.error.message}`);
  if(p.status!==0)throw Error(`gh api ${args[1]==='graphql'?'graphql':args[1].split('?')[0]} failed: ${String(p.stderr).trim().slice(0,500)||`exit ${p.status}`}`);
  let data;try{data=JSON.parse(p.stdout);}catch{throw Error(`gh api ${args[1].split('?')[0]} returned no JSON`);}
  if(graphql&&data.errors?.length)throw Error(`GraphQL errors: ${JSON.stringify(data.errors).slice(0,500)}`);
  return data;
 };
}

/** Read every REST page; `total` (when known) must match what was read. */
export function pages(gh,route,pick,total){
 const out=[];let expected=typeof total==='function'?null:total;
 for(let page=1;page<=50;page++){
  const data=gh(['api',`${route}${route.includes('?')?'&':'?'}per_page=100&page=${page}`]);
  const rows=pick(data);if(!Array.isArray(rows))throw Error(`${route.split('?')[0]} returned no list`);
  if(typeof total==='function')expected=total(data);
  out.push(...rows);
  if(rows.length<100||(Number.isInteger(expected)&&out.length>=expected))return checkCount(out,expected,route,total);
 }
 throw Error(`${route.split('?')[0]} has more than 50 pages`);
}

function checkCount(out,expected,route,total){
 if(typeof total==='function'&&!Number.isInteger(expected))throw Error(`${route.split('?')[0]} returned no count`);
 if(Number.isInteger(expected)&&out.length!==expected)throw Error(`read ${out.length} of ${expected} items from ${route.split('?')[0]}`);
 return out;
}

// A comment by anyone else (a passer-by on a public repository) decides nothing. GitHub cannot tell the owner from an
// Agent using the owner's account: that an Agent writes the line only on the owner's statement is a rule (review.md).
const DECIDERS=new Set(['OWNER','MEMBER','COLLABORATOR']);

export function sourceMatches(lines,id,source){
 const found=lines.map(line=>line.split(/\s+/)).filter(words=>words[0]===id);
 return found.length===1&&found[0].length===2&&found[0][1]===source;
}
function commentLines(body,marker){
 const prefix=`${marker} `;
 return questionRecordLines(body).filter(line=>line.startsWith(prefix)).map(line=>line.slice(prefix.length).trim());
}
/**
 * The decision owner's valid asc-question-decision lines in PR comments for the questions in byId: the newest per id,
 * ids with conflicting decisions at the same time, and the lines not taken (with why).
 */
export function questionDecisions(gh,repo,pr,prData,byId){
 const decisions=new Map(),conflicts=new Set(),ignored=[];
 if(prData.comments?.totalCount===0)return {decisions,conflicts,ignored};
 const count=prData.comments?.totalCount??gh(['api',`repos/${repo}/issues/${pr}`]).comments;
 if(!Number.isSafeInteger(count)||count<0)throw Error('The PR comment count is missing or invalid');
 const comments=pages(gh,`repos/${repo}/issues/${pr}/comments`,d=>d,count);
 const commentIds=new Set();
 for(const c of comments){
  if(!c||typeof c.body!=='string'||!Number.isSafeInteger(c.id)||c.id<1||commentIds.has(c.id))throw Error('The PR comment list contains an unreadable body or invalid or duplicated comment identity');
  commentIds.add(c.id);
 }
 for(const c of comments){
  const lines=commentLines(c.body,QUESTION_DECISION_LINE);if(!lines.length)continue;
  const sources=commentLines(c.body,QUESTION_SOURCE_LINE);
  const login=c.user?.login;
  const created=reviewTimestamp(c.created_at),updated=reviewTimestamp(c.updated_at);
  for(const rest of lines){
   const match=/^(\S+)\s+(\S+)$/.exec(rest),where=`comment ${c.id}`;
   if(!DECIDERS.has(c.author_association))ignored.push({where,why:`author association ${c.author_association??'unknown'}`});
   else if(!Number.isSafeInteger(c.id)||c.id<1||!Number.isSafeInteger(c.user?.id)||c.user.id<1||typeof login!=='string'||!OWNER.test(login))
    ignored.push({where,why:'the decision comment or author has no valid GitHub identity'});
   else if(!match||!DECISIONS.includes(match[2])||lines.filter(line=>line.split(/\s+/)[0]===match[1]).length!==1)ignored.push({where,why:`not "${QUESTION_DECISION_LINE} <id> ${DECISIONS.join('|')}"`});
   else if(!byId.has(match[1]))ignored.push({where,why:`${match[1]} is not an unconfirmed question`});
   else if(!sourceMatches(sources,match[1],byId.get(match[1]).source))ignored.push({where,why:'the decision names no matching question source'});
   else if(!Number.isFinite(created)||!Number.isFinite(updated)||updated<created||!(created>reviewTimestamp(byId.get(match[1]).raisedAt)))
    ignored.push({where,why:'the comment could not be dated after the review that raised this question'});
   else{
    const previous=decisions.get(match[1]);
    if(!previous||updated>previous.time){decisions.set(match[1],{id:match[1],decision:match[2],by:login,at:new Date(updated).toISOString(),time:updated,where});conflicts.delete(match[1]);}
    else if(updated===previous.time&&match[2]!==previous.decision)conflicts.add(match[1]);
   }
  }
 }
 return {decisions,conflicts,ignored};
}

/**
 * The decisions that settle a question for the Reviewer: 対象外 (not fixed) and 保留 (merged with the decision open), for
 * the questions given ({id, source, raisedAt}), read from the one open PR of `branch` in `repo` with the validator above.
 * 対象内 is not one (it is a Medium to fix and re-check), and neither is a conflicting pair. Never throws: anything not
 * read leaves every question undecided, so the Reviewer is asked about it as before; merge-check reads GitHub again.
 */
export function settledQuestionDecisions(gh,repo,branch,questions){
 const none=note=>({decided:new Map(),note});
 if(!questions.length)return none(null);
 try{
  const owner=repo.split('/')[0];
  const pulls=gh(['api',`repos/${repo}/pulls?state=open&head=${encodeURIComponent(`${owner}:${branch}`)}&per_page=100`]);
  const found=Array.isArray(pulls)?pulls.filter(p=>p?.head?.ref===branch&&typeof p.head.repo?.full_name==='string'&&p.head.repo.full_name.toLowerCase()===repo.toLowerCase()&&Number.isSafeInteger(p.number)&&p.number>0):[];
  // No PR yet (a review before the PR is made) is not worth a note.
  if(found.length!==1)return none(found.length?`${found.length} open PRs of ${branch} in ${repo}`:null);
  const {decisions,conflicts}=questionDecisions(gh,repo,found[0].number,{},new Map(questions.map(q=>[q.id,q])));
  return {decided:new Map([...decisions].filter(([id,d])=>!conflicts.has(id)&&(d.decision==='対象外'||d.decision==='保留'))),pr:found[0].number,note:null};
 }catch(error){return none(`the decisions were not read: ${String(error?.message??error).slice(0,200)}`);}
}
