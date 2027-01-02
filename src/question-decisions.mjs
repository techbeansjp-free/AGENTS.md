import {spawnSync} from 'node:child_process';
import {parallelGh} from './gh-parallel.mjs';
import {questionRecordLines,reviewTimestamp,quotedShownLines,findingQuestion,carriedQuestionId,QUESTION_ID,openFindingsDetail,findingFullId,FINDING_FULL_ID,reviewEndedAt,overPermissionIds,overPermissionMarked} from './review-evidence.mjs';

/**
 * The read-only GitHub access and the decision owner's question decisions (asc-question-decision in PR comments), shared
 * by merge-check, which judges them before a merge, and host-session, which tells the Reviewer which earlier questions
 * the decision owner already decided so that they are not raised again as findings. One validator for both.
 */
export const OWNER=/^[A-Za-z0-9-]+$/;
export const QUESTION_LINE='asc-question',QUESTION_DECISION_LINE='asc-question-decision',QUESTION_SOURCE_LINE='asc-question-source';
/** The text after `marker` of each line that starts with it (after blanks, quote, list, heading or emphasis marks), outside fenced code. */
export function markedLines(text,marker){
 const hits=[];
 for(const line of questionRecordLines(text)){
  // #2471: questionLines already keeps code blocks out, so any indent is a visible line here (a nested list item).
  const match=/^[ \t]*(?:(?:[-+*]|\d{1,9}[.)])\s+)?(?:\*\*|__)?(asc-question(?:-decision|-source)?)(?![\w-])(.*)$/.exec(line);
  if(match&&match[1]===marker)hits.push(trimMarks(match[2]).trim());
 }
 return hits;
}
// The emphasis, code marks and blanks at the end, taken off in one pass from the end (a /[…]+$/ is read again from each
// start position, quadratic in a long run of these marks that is not at the end).
function trimMarks(text){
 let end=text.length;
 while(end&&/[*_`\s]/.test(text[end-1]))end--;
 return text.slice(0,end);
}
/**
 * #2510: a High or Medium finding with the same content as a question the decision owner decided (or raised from it) is
 * bound to that question by one line in a PR comment: "asc-question-finding <finding full id> <question id>". The finding
 * then takes the question's decision as it stands: 対象外 or 保留 settles it, 対象内, none or a conflict leaves it open.
 * A finding is never settled by a record alone: only a decision of the decision owner on a question settles it.
 */
export const FINDING_QUESTION_LINE='asc-question-finding';
export const DECISIONS=['対象内','対象外','保留'];
/**
 * A High or Medium finding bound to no question is decided by the decision owner directly, by one line in a new PR
 * comment: "asc-finding-decision <finding full id> 対象外 #<Issue>" (not fixed in this PR: the Issue of the same repository
 * fixes it) or "... 保留 #<Issue>" (the decision stays open in that Issue), with the decision owner's words quoted on a
 * ">" line. "... 対象内" in a newer comment revokes an earlier one (the finding is fixed; no quote needed), and so does any
 * newer line of a decider on the finding that does not hold (fail closed). It is read with the checks of asc-question-decision
 * (decider, the newest per finding by the update time, a conflict at the same time settles nothing) and those of
 * asc-question-finding (a quote, a comment made after the review that raised the finding), plus the Issue, read on GitHub:
 * an Issue (not a PR) of the same repository. The unresolved answer of a reached question is that question's: only the
 * decision on the question settles it.
 */
export const FINDING_DECISION_LINE='asc-finding-decision';
const FINDING_DECISION_FORM=`${FINDING_DECISION_LINE} <finding id> 対象外 #<Issue>|保留 #<Issue>|対象内`;
/**
 * The one rule by which a decision of the decision owner settles a question, or a finding bound to it: a 対象外 or 保留
 * (settlingDecision) made after the review that left it open (decidedAfter: `openAt` is that review's end; undefined when
 * no review left it open after it was raised). merge-check's questions and reviewEvidence and host-session's request all
 * judge by it, so the checks cannot disagree on the same decision.
 */
export const settlingDecision=decision=>decision?.decision==='対象外'||decision?.decision==='保留';
export const decidedAfter=(decision,openAt)=>Boolean(decision)&&decision.created>reviewTimestamp(openAt);
export const settles=(decision,openAt=undefined)=>settlingDecision(decision)&&(openAt===undefined||decidedAfter(decision,openAt));
/** The end of the last re-check that was asked about question `q` and left it open (askedBy), or undefined when none did. */
export const questionOpenAt=q=>{const last=q?.askedBy?.at?.(-1);return last&&!last.clean?last.endedAt??null:undefined;};
/**
 * The status hash of the review that raised the question an unresolved answer (`fullId`, f-<re-check hash>-<question id>)
 * answers: from the re-check's own review.inScopeQuestions, else from the carried id a later record bound it to
 * (review.decidedFindings[].question, r0-<hash>-Q<n> with the same number). null when neither names it.
 */
export function answeredQuestionSource(fullId,{inScope=[],recorded=null}={}){
 const local=findingQuestion(fullId);if(!local)return null;
 const asked=Array.isArray(inScope)?inScope.find(q=>q?.id===local):null;
 if(typeof asked?.statusSha256==='string'&&/^[a-f0-9]{64}$/.test(asked.statusSha256))return asked.statusSha256;
 const carried=/^r0-([a-f0-9]{64})-Q(\d{1,4})$/.exec(String(recorded??''));
 return carried&&carried[2]===/-Q(\d{1,4})$/.exec(local)[1]?carried[1]:null;
}
/**
 * The one list of a chain's High and Medium findings that the decision owner's decisions are bound to. host-session (the
 * request), review-run (its report) and merge-check (reviewEvidence) all build it here, so a finding has the same id,
 * time and question in all three. `items` are the reviews whose open findings are listed ({status, statusSha256, result,
 * file?}); `records` are the records whose review.decidedFindings (the findings an earlier request gave its Reviewer as
 * settled) are listed after them, as given, unless already listed. Each finding: {id (full id), finding (its id in the
 * review), statusSha256, raisedAt, given, file, dir, questionSource?}: questionSource, for the unresolved answer of a
 * reached question, is the status hash of the review that raised that question (answeredQuestionSource). A review whose
 * open findings cannot be told exactly is in `unread` ({file, why}) and a record id that is not a finding id in `malformed`
 * ({file, id}): each reader decides what they mean for it (merge-check fails, review-run reads nothing, host-session asks).
 */
/** #2862: whether every finding of a chainFindingList is read from its records (nothing unread or malformed, none given
 * to a Reviewer as settled): the Medium merge-check takes without a re-check in the small-code tier (review-run's
 * mediumIdentified, host-session's line in result.txt). */
export const findingsIdentified=list=>!list.unread.length&&!list.malformed.length&&!list.findings.some(f=>f.given);
export function chainFindingList(items=[],records=[],{chain=records}={}){
 const findings=[],seen=new Set(),unread=[],malformed=[];
 const add=finding=>{if(!seen.has(finding.id)){seen.add(finding.id);findings.push(finding);}};
 for(const item of items){
  const {ids,why}=openFindingsDetail(item);
  if(!ids){unread.push({file:item.file??null,why});continue;}
  // #2675: a re-check that leaves a finding open keeps the mark an earlier review of the chain gave it.
  const over=item.status?.review?.kind==='remediation'?chainOverPermission(item.statusSha256,chain)??new Set(ids):overPermissionIds(item)??new Set(ids);
  for(const id of ids){
   const full=findingFullId(item.statusSha256,id),questionSource=answeredQuestionSource(full,{inScope:item.status?.review?.inScopeQuestions});
   add({id:full,finding:id,statusSha256:item.statusSha256,raisedAt:reviewEndedAt(item.status),given:false,file:item.file??null,dir:item.status?.outputDir??null,...(questionSource?{questionSource}:{}),...(over.has(id)?{overPermission:true}:{})});
  }
 }
 for(const entry of records)for(const record of entry?.status?.review?.decidedFindings??[]){
  const match=FINDING_FULL_ID.exec(typeof record?.id==='string'?record.id:'');
  if(!match){malformed.push({file:entry.file??null,id:record?.id});continue;}
  const questionSource=answeredQuestionSource(record.id,{recorded:record.question});
  // (re-check M2) The over-permission mark goes on with a finding given to a later Reviewer as decided, so a newer 対象外
  // is refused there as on the first path.
  // #2675: the mark is read again from the review that raised the finding when the chain has it, so a record written
  // without the mark (a mark dropped by a re-check before the carry) is marked as merge-check reads it.
  // Without that review (a carried review the chain does not hold), the record's own mark is all there is: false is a mark
  // read as "no" (reviewRecord writes it); no field (a record written before it was) is unknown, so it is marked.
  const raisedBy=chain.find(review=>review?.statusSha256===match[1]);
  const marks=!raisedBy?null:raisedBy.status?.review?.kind==='remediation'?chainOverPermission(match[1],chain)??new Set([match[2]]):overPermissionIds(raisedBy)??new Set([match[2]]);
  add({id:record.id,finding:match[2],statusSha256:match[1],raisedAt:record.raisedAt??null,given:true,file:entry.file??null,dir:null,...(questionSource?{questionSource}:{}),...(overPermissionMarked(record.overPermission)||marks?.has(match[2])||!marks&&record.overPermission!==false?{overPermission:true}:{})});
 }
 return {findings,unread,malformed};
}
/**
 * #2675: the over-permission marks a remediation re-check (`statusSha256`, a review of `chain`, the chain's reviews in
 * order) carries: its own, those of the re-checks before it and those of the review with a catalogue they re-check (every
 * part of it). A re-check keeps the ids of the findings it re-checks, and a review with a catalogue numbers its own from 1
 * again, so the walk stops there: an unrelated finding of an earlier phase with the same id is not marked. The ids of the
 * parts of a split review may repeat; a mark of either part marks the id (fail closed). null when the chain does not
 * hold the review, does not reach the review it re-checks, or a review on the way has marks that cannot be read
 * (overPermissionIds null): the caller then marks every open finding of it.
 */
export function chainOverPermission(statusSha256,chain=[]){
 const at=chain.findIndex(entry=>entry?.statusSha256===statusSha256);
 if(at<0)return null;
 const ids=new Set();let source=null;
 for(let index=at;index>=0;index--){
  const entry=chain[index],review=entry?.status?.review;
  if(source&&(review?.kind!==source.kind||review?.round!==source.round||entry.status?.targetHead!==source.targetHead))break;
  // A review of the walk whose marks cannot be read (its High and Medium not told exactly) leaves them unknown: null,
  // so the caller marks every open finding (fail closed), as for a chain that does not reach the review it re-checks.
  const own=overPermissionIds(entry??{});if(!own)return null;
  for(const id of own)ids.add(id);
  if(!source&&review?.kind!=='remediation')source={kind:review?.kind,round:review?.round,targetHead:entry.status?.targetHead};
 }
 return source?ids:null;
}
// The question of byId an unresolved answer answers: its own id in the same chain; after a new first review carried that
// question, the carried id of the same source and number (`finding.questionSource`, answeredQuestionSource). With the
// source known, only a question of that source is the one answered: none, when neither id has it (another source's
// question of the same id is not this one).
function answeredQuestion(byId,fullId,finding){
 const local=findingQuestion(fullId),source=finding?.questionSource;
 if(!local||!source||byId.get(local)?.source===source)return local;
 const carried=carriedQuestionId(source,Number(/-Q(\d{1,4})$/.exec(local)[1]));
 return byId.get(carried)?.source===source?carried:null;
}

/** #2675: two owner/name spellings of one GitHub repository (GitHub compares them without case); false for a non-string. */
export const sameRepositoryName=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();
export function defaultGhRunner(args,spawn=spawnSync,env=undefined){
 const p=spawn('gh',args,{encoding:'utf8',timeout:60000,maxBuffer:64*1024*1024,...(env?{env}:{})});
 return {status:p.status,stdout:p.stdout??'',stderr:p.stderr??'',error:p.error};
}
// merge-check and host-session read a github.com repository: their reads go to github.com whatever GH_HOST in the
// environment names, where a same-named repository on another host would answer. `gh api` takes the host as
// --hostname; the other commands have no such flag and read GH_HOST, so the child is given GH_HOST=github.com too.
// The flag is added after readOnlyGh has checked the call, so the read-only check is unchanged.
export const GITHUB_HOST='github.com';
const onGithubCom=args=>args[0]==='api'?['api','--hostname',GITHUB_HOST,...args.slice(1)]:args;
// #2910: `batch` reads several calls at once (src/gh-parallel.mjs), with the same host flag and GH_HOST as one call; null
// when the batch failed as a whole. merge-check gives it only calls readOnlyCall accepts. A runner given another spawn
// (a test's) has no batch, so every call goes through that spawn.
export const githubComRunner=(spawn=spawnSync,env=process.env)=>Object.assign(args=>defaultGhRunner(onGithubCom(args),spawn,{...env,GH_HOST:GITHUB_HOST}),
 spawn===spawnSync?{batch:calls=>parallelGh(calls.map(onGithubCom),{env:{...env,GH_HOST:GITHUB_HOST}})}:{});
/** The runner merge-check uses when none is given: one value, so the check can tell it from a test's runner. */
export const githubComGh=githubComRunner();

/** A GraphQL query of the one form readOnlyGh accepts, or a GET of a repos/search route (or apps/<slug>). */
export function readOnlyCall(args){
 if(!Array.isArray(args)||!args.every(a=>typeof a==='string')||args[0]!=='api')return false;
 const graphql=args[1]==='graphql'&&args.length===4&&args[2]==='-f'&&/^query=\{/.test(args[3])&&!/\b(?:mutation|subscription)\b/.test(args[3].replace(/"(?:[^"\\]|\\.)*"/g,'""'));
 // apps/<slug>: the public description of one GitHub App (its id), read to name the app that issued a commit status.
 const get=args.length===2&&(/^(?:repos|search)\//.test(args[1])||/^apps\/[A-Za-z0-9-]+$/.test(args[1]));
 return graphql||get;
}
/** Only GET routes (no -f/-F/-X, which would turn `gh api` into a write) and GraphQL queries reach the runner. */
export function readOnlyGh(runner=defaultGhRunner,counter={calls:0}){
 return args=>{
  if(!Array.isArray(args)||!args.every(a=>typeof a==='string')||args[0]!=='api')throw Error('gh arguments must be an api call');
  if(!readOnlyCall(args))throw Error(`gh call is not read-only: ${args.slice(0,3).join(' ')}`);
  const graphql=args[1]==='graphql';
  counter.calls++;
  const p=runner(args);
  if(p.error)throw Error(`gh is unavailable for ${args[1]}: ${p.error.message}`);
  if(p.status!==0)throw Error(`gh api ${args[1]==='graphql'?'graphql':args[1].split('?')[0]} failed: ${String(p.stderr).trim().slice(0,500)||`exit ${p.status}`}`);
  let data;try{data=JSON.parse(p.stdout);}catch{throw Error(`gh api ${args[1].split('?')[0]} returned no JSON`);}
  if(graphql&&data.errors?.length)throw Error(`GraphQL errors: ${JSON.stringify(data.errors).slice(0,500)}`);
  return data;
 };
}

/** The route of one REST page that pages() reads (the key merge-check reads it ahead by, #2910). */
export const pageRoute=(route,page)=>`${route}${route.includes('?')?'&':'?'}per_page=100&page=${page}`;
/** Read every REST page; `total` (when known) must match what was read. */
export function pages(gh,route,pick,total){
 const out=[];let expected=typeof total==='function'?null:total;
 for(let page=1;page<=50;page++){
  const data=gh(['api',pageRoute(route,page)]);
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
// The PR comments, read once per PR record (merge-check reads the questions and the findings from the same comments).
const commentCache=new WeakMap();
function prComments(gh,repo,pr,prData){
 if(prData.comments?.totalCount===0)return [];
 const key=`${repo}#${pr}`,cached=commentCache.get(prData);
 if(cached?.key===key)return cached.comments;
 const count=prData.comments?.totalCount??gh(['api',`repos/${repo}/issues/${pr}`]).comments;
 if(!Number.isSafeInteger(count)||count<0)throw Error('The PR comment count is missing or invalid');
 const comments=pages(gh,`repos/${repo}/issues/${pr}/comments`,d=>d,count);
 const commentIds=new Set();
 for(const c of comments){
  if(!c||typeof c.body!=='string'||!Number.isSafeInteger(c.id)||c.id<1||commentIds.has(c.id))throw Error('The PR comment list contains an unreadable body or invalid or duplicated comment identity');
  commentIds.add(c.id);
 }
 commentCache.set(prData,{key,comments});
 return comments;
}
// The decision owner's words go with a line an Agent writes for them (review.md「質問の処置」): a quoted line (">") of
// prose outside code. Without it the binding is not taken. (CodeRabbit on 01513982e) The quote shows words: an HTML
// comment (not shown on GitHub) and nested quote marks alone are no words. (CodeRabbit on 2793ae7ac) Nor are characters
// shown as nothing: the format and control characters and every other default-ignorable code point (U+200B, U+2060,
// U+FEFF, and the Hangul fillers U+3164, U+115F, U+FFA0 that count as letters: review L1 on 076171132) are taken out by
// the Unicode property, not by a list, and a letter or a digit must remain.
// (CodeRabbit on 9feb4b5e6) Nor is HTML markup (a tag such as <br>, also over two lines or with ">" in an attribute), a
// link reference definition or a link destination: the shown text of each quoted line is read from the Markdown parser
// (quotedShownLines), so text shown as code (`<br>`), escaped ("\<") or as a numeric character reference stays words.
const quotesOwner=body=>quotedShownLines(String(body??'').replace(/<!--[\s\S]*?(?:-->|$)/g,'')).some(line=>{
 const quoted=line.replace(/[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}]/gu,'').trim();
 return /[\p{L}\p{N}]/u.test(quoted)&&!/^asc-(?:question|finding-decision)/.test(quoted);
});
// Who wrote the comment and when, or why it decides nothing.
function decider(c){
 if(!DECIDERS.has(c.author_association))return {why:`author association ${c.author_association??'unknown'}`};
 if(!Number.isSafeInteger(c.id)||c.id<1||!Number.isSafeInteger(c.user?.id)||c.user.id<1||typeof c.user?.login!=='string'||!OWNER.test(c.user.login))
  return {why:'the decision comment or author has no valid GitHub identity'};
 const created=reviewTimestamp(c.created_at),updated=reviewTimestamp(c.updated_at);
 if(!Number.isFinite(created)||!Number.isFinite(updated)||updated<created)return {why:'the comment could not be dated'};
 return {login:c.user.login,userId:c.user.id,created,updated};
}
/**
 * The question of byId a decision line names: the id itself when its source line matches; else the id a new first review
 * carried that question to (r0-<source>-Q<n>). A question is identified by the status hash of the review that raised it
 * and its number, so a decision on the original id (r0-Q1 with "asc-question-source r0-Q1 <hash>") goes on to hold for
 * the carried id. A same-named question of a later review (another source) is not it. null when none is named.
 */
function questionOf(byId,named,sources){
 if(byId.has(named)&&sourceMatches(sources,named,byId.get(named).source))return named;
 const number=QUESTION_ID.test(named)?/-Q(\d{1,4})$/.exec(named)?.[1]:null;
 const words=sources.map(line=>line.split(/\s+/)).filter(w=>w[0]===named);
 if(number&&words.length===1&&words[0].length===2&&/^[a-f0-9]{64}$/.test(words[0][1])){
  const carried=carriedQuestionId(words[0][1],Number(number));
  if(carried!==named&&byId.get(carried)?.source===words[0][1])return carried;
 }
 return byId.has(named)?named:null;
}
/**
 * The decision owner's valid asc-question-decision lines in PR comments for the questions in byId: the newest per id,
 * ids with conflicting decisions at the same time, and the lines not taken (with why). With `findings` (full id ->
 * {raisedAt}: the open High and Medium findings of the reviews), also the asc-question-finding lines that bind one of
 * them to a question of byId: `findings` in the result maps each bound finding to its question and that question's
 * decision now; it settles the finding only when that is a valid 対象外 or 保留 (settledFindings).
 */
// The Issue a finding decision names, read once per number: an Issue (not a PR) of `repo` under that number, or why not.
// (r0-Q1, decided B) 対象外 is a promise to fix the finding in #N, so #N must be open: a closed Issue cannot take that
// promise (the finding would settle unfixed). 保留 keeps the decision open and is no promise, so it takes any Issue.
// (decided on a real use: PR #2632's findings went to an Issue a merged PR closed) A closed Issue is the proof of the fix
// only when GitHub says a merged pull request of this repository closed it as completed: the state reason is completed and
// the last closed event names that merged PR as its closer. Closed as not planned, closed by hand or by a commit, or a
// closer that cannot be read, is refused as before.
function closedByMergedPr(gh,repo,number){
 const [owner,name]=repo.split('/');
 const data=gh(['api','graphql','-f',`query={repository(owner:${JSON.stringify(owner)},name:${JSON.stringify(name)}){issue(number:${number}){state stateReason timelineItems(itemTypes:[CLOSED_EVENT],last:1){nodes{... on ClosedEvent{createdAt stateReason closer{__typename ... on PullRequest{number merged repository{nameWithOwner}}}}}}}}}`]);
 const issue=data?.data?.repository?.issue,event=issue?.timelineItems?.nodes?.at(-1),closer=event?.closer;
 if(issue?.state!=='CLOSED'||issue.stateReason!=='COMPLETED')return {why:`closed as ${String(issue?.stateReason??'unknown').toLowerCase().slice(0,20)}`};
 if(!event)return {why:'no closed event of it names its closer'};
 if(event.stateReason!=='COMPLETED')return {why:`its last closed event is ${String(event.stateReason??'unknown').toLowerCase().slice(0,20)}`};
 if(closer?.__typename!=='PullRequest'||closer.merged!==true||!sameRepositoryName(closer.repository?.nameWithOwner,repo)||!Number.isSafeInteger(closer.number))return {why:'closed as completed, but not by a merged pull request of this repository'};
 const at=reviewTimestamp(event.createdAt);
 if(!Number.isFinite(at))return {why:'its closed event could not be dated'};
 return {pr:closer.number,at};
}
function targetIssueProblem(gh,repo,number,cache,decision,raisedAt=null){
 if(!cache.has(number)){
  let why=null,state=null,reason=null;
  try{
   const data=gh(['api',`repos/${repo}/issues/${number}`]);
   if(!data||typeof data!=='object'||Array.isArray(data)||data.number!==number)why=`#${number} is not an Issue of ${repo}`;
   else if(data.pull_request!==undefined&&data.pull_request!==null)why=`#${number} is a pull request, not an Issue`;
   else {state=data.state;reason=data.state_reason??null;}
  }catch(error){why=`#${number} cannot be read as an Issue of ${repo} (${String(error?.message??error).slice(0,200)})`;}
  cache.set(number,{why,state,reason,closer:undefined});
 }
 const entry=cache.get(number);
 if(entry.why||decision!=='対象外'||entry.state==='open')return entry.why;
 const ways=`対象外 needs an open Issue that takes the fix, or one a merged pull request closed as completed. Reopen #${number}, name a new open Issue in a new record, or fix the finding in this PR (a new record 「対象内」) and settle it with the evidence of the fix (a review that confirms it)`;
 if(entry.state!=='closed')return `#${number} is ${typeof entry.state==='string'?entry.state.slice(0,20):'not open'}: ${ways}`;
 if(entry.reason!=='completed')return `#${number} is closed as ${String(entry.reason??'unknown').slice(0,20)}: ${ways}`;
 if(entry.closer===undefined){
  try{entry.closer=closedByMergedPr(gh,repo,number);}
  catch(error){entry.closer={why:`its closer cannot be read (${String(error?.message??error).slice(0,200)})`};}
 }
 if(entry.closer.why)return `#${number} is closed, ${entry.closer.why}: ${ways}`;
 // (re-check M1) A close before the review raised the finding is no evidence of its fix (an old Issue, a mistyped number):
 // the close must come after the finding, compared for each finding (the cache keeps one read per Issue).
 const raised=reviewTimestamp(raisedAt);
 if(!Number.isFinite(raised)||!(entry.closer.at>raised))return `#${number} is closed by merged pull request #${entry.closer.pr}, but ${Number.isFinite(raised)?'before the review raised this finding':'the review that raised this finding could not be dated'}, so the close is no evidence of its fix: ${ways}`;
 return null;
}
export function questionDecisions(gh,repo,pr,prData,byId,findings=new Map()){
 const decisions=new Map(),conflicts=new Set(),ignored=[],bound=new Map(),direct=new Map(),issues=new Map();
 const empty={decisions,conflicts,ignored,findings:new Map()};
 if(prData.comments?.totalCount===0)return empty;
 const comments=prComments(gh,repo,pr,prData);
 for(const c of comments){
  const lines=commentLines(c.body,QUESTION_DECISION_LINE),links=findings.size?commentLines(c.body,FINDING_QUESTION_LINE):[],own=findings.size?commentLines(c.body,FINDING_DECISION_LINE):[];
  const where=`comment ${c.id}`;
  // A binding line right after the quote is read as part of the quote (a lazy continuation) and so is not a record.
  for(const [marker,read] of [[FINDING_QUESTION_LINE,links],[FINDING_DECISION_LINE,own]])if(findings.size&&!read.length&&c.body.includes(marker))ignored.push({where,kind:'finding',why:`no "${marker}" line is read as a record: write it at the start of its own line (no list mark), outside code and quotes, before the quote or after a blank line`});
  if(!lines.length&&!links.length&&!own.length)continue;
  const sources=commentLines(c.body,QUESTION_SOURCE_LINE),who=decider(c);
  for(const rest of lines){
   const match=/^(\S+)\s+(\S+)$/.exec(rest),id=match?questionOf(byId,match[1],sources):null;
   if(who.why)ignored.push({where,why:who.why});
   else if(!match||!DECISIONS.includes(match[2])||lines.filter(line=>line.split(/\s+/)[0]===match[1]).length!==1)ignored.push({where,why:`not "${QUESTION_DECISION_LINE} <id> ${DECISIONS.join('|')}"`});
   else if(!id)ignored.push({where,why:`${match[1]} is not an unconfirmed question`});
   else if(!sourceMatches(sources,match[1],byId.get(id).source))ignored.push({where,why:'the decision names no matching question source'});
   else if(!(who.created>reviewTimestamp(byId.get(id).raisedAt)))ignored.push({where,why:'the comment could not be dated after the review that raised this question'});
   else{
    const previous=decisions.get(id);
    if(!previous||who.updated>previous.time){decisions.set(id,{id,decision:match[2],by:who.login,userId:who.userId,at:new Date(who.updated).toISOString(),time:who.updated,created:who.created,where,...(id!==match[1]?{named:match[1]}:{})});conflicts.delete(id);}
    else if(who.updated===previous.time&&match[2]!==previous.decision)conflicts.add(id);
   }
  }
  for(const rest of links){
   const match=/^(\S+)\s+(\S+)$/.exec(rest);
   if(who.why)ignored.push({where,kind:'finding',why:who.why});
   else if(!match||links.filter(line=>line.split(/\s+/)[0]===match[1]).length!==1)ignored.push({where,kind:'finding',why:`not "${FINDING_QUESTION_LINE} <finding id> <question id>", once per finding`});
   else if(!findings.has(match[1]))ignored.push({where,kind:'finding',why:`${match[1]} is not an open High or Medium finding of these reviews`});
   else if(findingQuestion(match[1]))ignored.push({where,kind:'finding',why:`${match[1]} is the unresolved answer of ${findingQuestion(match[1])}: the decision on that question settles it, with no ${FINDING_QUESTION_LINE} line`});
   else if(!byId.has(match[2]))ignored.push({where,kind:'finding',why:`${match[2]} is not a question of these reviews`});
   else if(!quotesOwner(c.body))ignored.push({where,kind:'finding',why:'the comment quotes no words of the decision owner (a ">" line)'});
   else if(!(who.created>reviewTimestamp(findings.get(match[1]).raisedAt)))ignored.push({where,kind:'finding',why:'the comment could not be dated after the review that raised this finding'});
   else{
    if(!bound.has(match[1]))bound.set(match[1],[]);
    bound.get(match[1]).push({id:match[1],question:match[2],by:who.login,userId:who.userId,at:new Date(who.updated).toISOString(),time:who.updated,where});
   }
  }
  for(const rest of own){
   const match=/^(\S+)\s+(対象内|対象外|保留)(?:\s+#([1-9]\d{0,9}))?$/.exec(rest),named=rest.split(/\s+/)[0],issue=match?.[3]?Number(match[3]):null;
   if(who.why){ignored.push({where,kind:'finding',why:who.why});continue;}
   if(!findings.has(named)){ignored.push({where,kind:'finding',why:`${named.slice(0,80)} is not an open High or Medium finding of these reviews`});continue;}
   if(findingQuestion(named)){ignored.push({where,kind:'finding',why:`${named} is the unresolved answer of ${findingQuestion(named)}: the decision on that question settles it (${QUESTION_DECISION_LINE}), not a ${FINDING_DECISION_LINE} line`});continue;}
   // (review M1 of the new first review) Only a record that holds settles. Any other line of a decider on this finding
   // (対象内 with or without an Issue, a form not read, a 対象外 or 保留 that fails a check) is kept as a record that settles
   // nothing, so as the newest it takes an earlier settlement away (fail closed), the way a newer 対象内 does.
   const why=!match||own.filter(line=>line.split(/\s+/)[0]===named).length!==1?`not "${FINDING_DECISION_FORM}", once per finding`
    :match[2]==='対象内'?null
    :issue===null?`${named} ${match[2]} names no Issue that takes it ("#<Issue>")`
    :!quotesOwner(c.body)?'the comment quotes no words of the decision owner (a ">" line)'
    :!(who.created>reviewTimestamp(findings.get(named).raisedAt))?'the comment could not be dated after the review that raised this finding'
    :targetIssueProblem(gh,repo,issue,issues,match[2],findings.get(named).raisedAt);
   if(why)ignored.push({where,kind:'finding',why:`${why}; it settles nothing and, as the newest record of ${named}, takes an earlier one away`});
   const settling=!why&&match[2]!=='対象内';
   if(!direct.has(named))direct.set(named,[]);
   direct.get(named).push({id:named,question:null,issue:settling?issue:null,decision:settling?match[2]:'対象内',by:who.login,userId:who.userId,at:new Date(who.updated).toISOString(),time:who.updated,where});
  }
 }
 const linked=new Map(),answers=new Map();
 // (CodeRabbit on 2793ae7ac, Architecture) Only the GitHub user who decided the question binds a finding to it: another
 // participant with the same author association cannot choose which High or Medium a decision covers. The decision is
 // taken as it stands, also when it is older than the finding (#2510: the findings are raised after the decision).
 // (CodeRabbit on 9feb4b5e6) The decider is matched after every comment is read (a later comment can change the decision)
 // and before the newest binding is chosen, so another user's later binding does not take the place of the decider's.
 const decisionOf=question=>conflicts.has(question)?null:decisions.get(question)??null;
 // #2575: the unresolved answer of a reached question (a Medium of a re-check, openFindingsOf) is that question's: it is
 // bound to the question's decision now, when the decision was made after the re-check that left it unresolved (an
 // earlier one did not see it). No asc-question-finding line names it.
 for(const [id,finding] of findings){
  const question=answeredQuestion(byId,id,finding);if(!question)continue;
  if(!answers.has(question))answers.set(question,[]);
  answers.get(question).push(finding.raisedAt??null);
  const current=decisionOf(question);if(!current)continue;
  if(!decidedAfter(current,finding.raisedAt)){ignored.push({where:current.where,kind:'finding',why:`the decision on ${question} could not be dated after the re-check that left it unresolved (${id}); the decision owner records it again in a new comment`});continue;}
  linked.set(id,{id,question,by:current.by,userId:current.userId,at:current.at,time:current.time,where:current.where,decision:current.decision});
 }
 for(const [id,candidates] of bound){
  // The bindings of the users who decided a question this finding is bound to are taken (all of theirs: a decider's later
  // binding to another question, decided or not, replaces their earlier one); another user's bindings are not.
  const deciders=new Set(candidates.filter(link=>decisionOf(link.question)?.userId===link.userId).map(link=>link.userId));
  for(const link of candidates){const current=decisionOf(link.question);if(current&&current.userId!==link.userId&&!deciders.has(link.userId))ignored.push({where:link.where,kind:'finding',why:`${id} is bound by ${link.by}, not by ${current.by}, who decided ${link.question}`});}
  const pool=deciders.size?candidates.filter(link=>deciders.has(link.userId)):candidates,newest=Math.max(...pool.map(link=>link.time)),latest=pool.filter(link=>link.time===newest);
  if(new Set(latest.map(link=>link.question)).size>1)continue;
  const link=latest.at(-1),current=decisionOf(link.question);
  linked.set(id,{...link,decision:current&&current.userId===link.userId?current.decision:null});
 }
 // The decision owner's own decision on a finding: the newest record by the update time (as for a question), and two
 // records of different content at that time settle nothing. (design review, option A) Whether a finding has both kinds
 // of decision is told from the records read, before either kind's conflicts are resolved: a binding read for it (bound)
 // or a decision bound to it through a question (linked) next to an asc-finding-decision record means neither settles it.
 for(const [id,records] of direct){
  const newest=Math.max(...records.map(r=>r.time)),latest=records.filter(r=>r.time===newest);
  if(bound.has(id)||linked.has(id)){
   const questions=[...new Set([...(bound.get(id)??[]).map(link=>link.question),...(linked.get(id)?.question?[linked.get(id).question]:[])])];
   ignored.push({where:latest.at(-1).where,kind:'finding',why:`${id} is decided both by an ${FINDING_DECISION_LINE} record and through ${questions.length?questions.join(', '):'a question'}; remove one of them`});
   linked.delete(id);continue;
  }
  if(new Set(latest.map(r=>`${r.decision} ${r.issue}`)).size>1){ignored.push({where:latest.map(r=>r.where).join(', '),kind:'finding',why:`${id} has conflicting ${FINDING_DECISION_LINE} records at the same update time; the decision owner records a newer unambiguous one`});continue;}
  linked.set(id,latest.at(-1));
 }
 // (CodeRabbit, decided A; re-check r0-Q1; escalation of re-check M3, decided (a)) An authorization over-permission is
 // fixed in the PR whatever its severity and not left by a record (review.md), so no decision settles a finding its review
 // marks as one, by whatever record it reaches it (asc-finding-decision, asc-question-finding, or the automatic binding of
 // an unresolved answer): checked once here, where every route ends, the finding stays open.
 for(const [id,f] of linked){
  if(!findings.get(id)?.overPermission||!settlingDecision(f))continue;
  ignored.push({where:f.where,kind:'finding',why:`${id} is marked by its review as an authorization over-permission, which is fixed in this PR whatever its severity and not left by a record: ${f.decision}${f.question?` (through ${f.question})`:''} does not settle it. Fix it in this PR`});
  linked.set(id,{...f,decision:null,issue:null});
 }
 return {decisions,conflicts,ignored,findings:linked,answers};
}
/** The bound findings whose question is decided 対象外 or 保留 now: only these are settled. */
export const settledFindings=findings=>new Map([...findings].filter(([,f])=>settlingDecision(f)));

/**
 * The decisions that settle a question for the Reviewer: 対象外 (not fixed) and 保留 (merged with the decision open), for
 * the questions given ({id, source, raisedAt}), read from the one open PR of `branch` in `repo` with the validator above.
 * 対象内 is not one (it is a Medium to fix and re-check), and neither is a conflicting pair. Never throws: anything not
 * read leaves every question undecided, so the Reviewer is asked about it as before; merge-check reads GitHub again.
 */
/** The open PRs of `branch` whose head is in `repo` itself (a fork's same-named branch is not this work). */
function openPullsOf(gh,repo,branch){
 const owner=repo.split('/')[0];
 const pulls=gh(['api',`repos/${repo}/pulls?state=open&head=${encodeURIComponent(`${owner}:${branch}`)}&per_page=100`]);
 return Array.isArray(pulls)?pulls.filter(p=>p?.head?.ref===branch&&typeof p.head.repo?.full_name==='string'&&p.head.repo.full_name.toLowerCase()===repo.toLowerCase()&&Number.isSafeInteger(p.number)&&p.number>0):[];
}
export function settledQuestionDecisions(gh,repo,branch,questions,findings=[]){
 const none=note=>({decided:new Map(),findings:new Map(),note});
 if(!questions.length&&!findings.length)return none(null);
 try{
  const found=openPullsOf(gh,repo,branch);
  // No PR yet (a review before the PR is made) is not worth a note.
  if(found.length!==1)return none(found.length?`${found.length} open PRs of ${branch} in ${repo}`:null);
  const byId=new Map(questions.map(q=>[q.id,q]));
  const {decisions,conflicts,findings:bound,answers=new Map()}=questionDecisions(gh,repo,found[0].number,{},byId,new Map(findings.map(f=>[f.id,f])));
  // The same rule as merge-check (settles): a decision made before a review that left the question open after it (a
  // re-check asked about it, `openAt` of the question; or an unresolved answer of it among `findings`, also one a new
  // first review carried) does not settle it, and the Reviewer is asked about it again.
  const inForce=(id,d)=>[...(byId.get(id)?.openAt!==undefined?[byId.get(id).openAt]:[]),...(answers.get(id)??[])].every(at=>settles(d,at))&&settles(d);
  return {decided:new Map([...decisions].filter(([id,d])=>!conflicts.has(id)&&inForce(id,d))),findings:settledFindings(bound),pr:found[0].number,note:null};
 }catch(error){return none(`the decisions were not read: ${String(error?.message??error).slice(0,200)}`);}
}

/** The longest reason given to the Reviewer; a longer one is cut there and marked, so the request stays bounded. */
export const IN_SCOPE_REASON_MAX=2000;
/**
 * #2617: the parent's reason for each question it found reached, from its PR-body record "asc-question <id> 対象内: <reason>"
 * (review.md「質問の処置」), for a re-check given those ids (--in-scope-question). The reason is the parent's own judgement:
 * it goes to the Reviewer as that, never as a decision of the decision owner (asc-question-decision, in PR comments, is not
 * read here) and never settles the question. An id recorded more than once, or with another disposition, gives no reason.
 * Never throws: without a PR (a re-check before the PR is made) or a readable body, no reason is given and `note` says why.
 */
export function inScopeReasons(gh,repo,branch,ids){
 const reasons=new Map();
 if(!ids.length)return {reasons,note:null};
 try{
  const found=openPullsOf(gh,repo,branch);
  if(found.length!==1)return {reasons,note:found.length?`${found.length} open PRs of ${branch} in ${repo}`:`no open PR of ${branch} in ${repo} yet`};
  const body=found[0].body;
  if(body!==null&&body!==undefined&&typeof body!=='string')return {reasons,pr:found[0].number,note:`the body of PR #${found[0].number} is not text`};
  const lines=markedLines(body??'',QUESTION_LINE),skipped=[];
  for(const id of ids){
   const mine=lines.filter(rest=>rest.split(/\s+/)[0]===id);
   if(mine.length!==1){if(mine.length>1)skipped.push(`${id} is recorded more than once`);continue;}
   const match=/^\S+\s+対象内\s*[:：]\s*([\s\S]*\S)\s*$/.exec(mine[0]);
   if(!match)continue;
   const reason=match[1].replace(/\s+/g,' ');
   reasons.set(id,reason.length>IN_SCOPE_REASON_MAX?`${reason.slice(0,IN_SCOPE_REASON_MAX)} …(cut at ${IN_SCOPE_REASON_MAX} characters)`:reason);
  }
  return {reasons,pr:found[0].number,note:skipped.length?skipped.join('; '):null};
 }catch(error){return {reasons,note:`the PR body was not read: ${String(error?.message??error).slice(0,200)}`};}
}

/**
 * #2611 (1): the PR body and the decision owner's design decisions (a PR comment with an "asc-design-decision" line and the
 * owner's words quoted with ">"), for the request of a new first review: a reference with its source, never a proof of
 * consent (GitHub cannot tell the owner from an Agent with the owner's account). A comment is taken as a decision only
 * when the same checks as asc-question-decision hold (an OWNER, MEMBER or COLLABORATOR with a valid identity, a dated
 * comment), it is a comment of this PR, it quotes the owner, it was made after `since` (#2753: when the first review of
 * the chain the request continues was started: a decision made during the chain stays in force for its later re-checks
 * and the new first review made from it; an older comment predates the chain), and it was not edited after (a corrected quote is not the words first quoted).
 * The others are listed with why, so they are not read as decided. Never throws: what is not read is a note.
 * {pr, url, body, bodyAt, decisions: [{id, by, at, url, text}], skipped: [{id, why}], note, decisionsNote}.
 * #2753 (4): the PR body and the comments fail apart: PR not read (or none open) is pr null with `note`; the PR read and
 * its comments not is the body with `decisionsNote` (the decisions are then not known, not none).
 */
export const DESIGN_DECISION_LINE='asc-design-decision';
const DECISION_COLON=/^asc-design-decision\s*[:：]/;
/** #2611 (1), #2753 (7): the limit of a text read from GitHub for a request (the PR body, a decision, an Issue body re-read). */
export const REFERENCE_TEXT_MAX=4000;
export const capped=text=>text.length>REFERENCE_TEXT_MAX?`${text.slice(0,REFERENCE_TEXT_MAX)}\n…(cut at ${REFERENCE_TEXT_MAX} characters)`:text;
export function designDecisionReference(gh,repo,branch,{since=null}={}){
 const none=note=>({pr:null,decisions:[],skipped:[],note});
 const reason=error=>String(error?.message??error).slice(0,200);
 let found;
 try{found=openPullsOf(gh,repo,branch);}catch(error){return none(`the PR was not read: ${reason(error)}`);}
 if(found.length!==1)return none(found.length?`${found.length} open PRs of ${branch} in ${repo}`:`no open PR of ${branch} in ${repo} yet`);
 const pr=found[0],body=typeof pr.body==='string'?pr.body:'';
 const read={pr:pr.number,url:typeof pr.html_url==='string'?pr.html_url:null,body:capped(body),bodyAt:typeof pr.updated_at==='string'?pr.updated_at:null,decisions:[],skipped:[],note:null};
 const decisions=[],skipped=[],after=reviewTimestamp(since);
 try{
  for(const c of prComments(gh,repo,pr.number,{})){
   if(!commentLines(c.body,DESIGN_DECISION_LINE).length&&!questionRecordLines(c.body).some(line=>line===DESIGN_DECISION_LINE)){
    // #2753 (5): a line with a colon after the mark is no decision line; it is named with why (the text is not given).
    if(questionRecordLines(c.body).some(line=>DECISION_COLON.test(line)))skipped.push({id:c.id,why:`the line has a colon after ${DESIGN_DECISION_LINE} (a decision line is "${DESIGN_DECISION_LINE}" alone or followed by a space)`});
    continue;
   }
   const who=decider(c),id=c.id;
   if(who.why){skipped.push({id,why:who.why});continue;}
   if(typeof c.issue_url!=='string'||!c.issue_url.toLowerCase().endsWith(`/repos/${repo}/issues/${pr.number}`.toLowerCase()))skipped.push({id,why:`not a comment of PR #${pr.number}`});
   else if(!quotesOwner(c.body))skipped.push({id,why:'the comment quotes no words of the decision owner (a ">" line)'});
   else if(!Number.isFinite(after)||!(who.created>after))skipped.push({id,why:'the comment could not be dated after the first review of the chain was started'});
   else if(who.updated!==who.created)skipped.push({id,why:'the comment was edited after it was made (a corrected quote is not taken)'});
   else decisions.push({id,by:who.login,at:new Date(who.created).toISOString(),url:typeof c.html_url==='string'?c.html_url:null,text:capped(c.body)});
  }
 }catch(error){return {...read,decisionsNote:`the comments of PR #${pr.number} were not read: ${reason(error)}`};}
 return {...read,decisions,skipped};
}
