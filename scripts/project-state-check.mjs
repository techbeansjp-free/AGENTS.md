#!/usr/bin/env node
// #2003 K2: read-only check of Project #8 (docs/PROJECT_MANAGEMENT.md) against the Issues it holds. It reads GitHub
// through the read-only gh wrapper of merge-check (GraphQL queries only) and `git worktree list`, never changes a
// Status, an order or a dependency. Observable contradictions are errors; what still needs a person's or the
// coordinator's judgement (a Backlog Issue that may be ready, the order, a dependency written only in the body) is a
// warning. Anything that cannot be read in full fails: nothing unreadable is reported as absent.
//   node scripts/project-state-check.mjs [--owner <org>] [--project <number>] [--repo <owner/repo>] [--repo-root <path>] [--issue <N|owner/repo#N>] [--text]
// --issue adds the target's state, Status, blocked-by and its own findings (errors, warnings, unresolved references) to
// the output for the read-back after an update; an archived or absent target fails.
// Exit 0: no error (warnings may remain). Exit 2: an error, an unresolved reference, an unreadable input or a --issue
// that is not in the Project. Exit 1: invalid arguments.
import {spawnSync} from 'node:child_process';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {defaultGhRunner,readOnlyGh} from '../src/merge-check.mjs';

export const STATUSES=['Backlog','Ready','In progress','In review','Done'];
const ACTIVE=new Set(['Ready','In progress']);
const REPO=/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/,OWNER=/^[A-Za-z0-9-]+$/;
const ITEMS_PAGE=50,BLOCKERS=100,LINKS=20;

function ghq(value){return JSON.stringify(String(value));}

/** Read every page of a GraphQL connection; a short read against totalCount or a repeated cursor is an error. */
export function readConnection(gh,build,select,label,key=null){
 const nodes=[],seen=new Set();let after=null,total=null,first=null;
 for(let page=0;;page++){
  if(page>=200)throw Error(`${label}: more than 200 pages`);
  const data=gh(['api','graphql','-f',`query=${build(after)}`]);
  const conn=select(data);
  if(!conn||!Array.isArray(conn.nodes)||!conn.pageInfo)throw Error(`${label}: the response has no list`);
  if(page===0)first=data;
  if(!Number.isInteger(conn.totalCount))throw Error(`${label}: the response has no totalCount`);
  if(total!==null&&conn.totalCount!==total)throw Error(`${label}: totalCount changed from ${total} to ${conn.totalCount} while reading`);
  total=conn.totalCount;nodes.push(...conn.nodes);
  if(!conn.pageInfo.hasNextPage)break;
  const cursor=conn.pageInfo.endCursor;
  if(!cursor||seen.has(cursor))throw Error(`${label}: the next page has no new cursor`);
  seen.add(cursor);after=cursor;
 }
 if(nodes.length!==total)throw Error(`${label}: read ${nodes.length} of ${total} items`);
 // The order can change between pages (Ready is reordered): an item read twice means another one was missed.
 if(key&&new Set(nodes.map(key)).size!==nodes.length)throw Error(`${label}: an item was read twice across pages; the list changed while it was read`);
 return {nodes,first};
}

function itemsQuery(owner,number,after){
 const a=after?`,after:${ghq(after)}`:'';
 return `{organization(login:${ghq(owner)}){projectV2(number:${number}){title,field(name:"Status"){__typename ... on ProjectV2SingleSelectField{options{name}}},items(first:${ITEMS_PAGE}${a}){totalCount,pageInfo{hasNextPage,endCursor},nodes{id,isArchived,type,fieldValueByName(name:"Status"){__typename ... on ProjectV2ItemFieldSingleSelectValue{name}},content{__typename ... on Issue{number,title,state,body,repository{nameWithOwner},blockedBy(first:${BLOCKERS}){totalCount,nodes{number,state,repository{nameWithOwner}}},closedByPullRequestsReferences(first:${LINKS},includeClosedPrs:false){totalCount,nodes{number,state}},linkedBranches(first:${LINKS}){totalCount,nodes{ref{name}}}}}}}}}}`;
}

function openPrsQuery(repo,after){
 const [owner,name]=repo.split('/'),a=after?`,after:${ghq(after)}`:'';
 return `{repository(owner:${ghq(owner)},name:${ghq(name)}){pullRequests(states:OPEN,first:100${a}){totalCount,pageInfo{hasNextPage,endCursor},nodes{number,headRefName}}}}`;
}

/** Issue references (#N, owner/repo#N, issue URLs) in the dependency section (`## …依存…` up to the next `## `), outside code. */
export function bodyDependencies(body,repo){
 const refs=new Set();let inSection=false,fence=null;
 for(const line of String(body??'').split(/\r?\n/)){
  const open=/^ {0,3}(`{3,}|~{3,})/.exec(line);
  // Same fence rule as revocationLines in src/merge-check.mjs: only a line of fence characters closes the block.
  if(fence){if(open&&open[1][0]===fence[0]&&open[1].length>=fence.length&&/^ {0,3}[`~]+\s*$/.test(line))fence=null;continue;}
  if(open){fence=open[1];continue;}
  if(/^#{1,2}\s/.test(line)){inSection=/^##\s.*依存/.test(line);continue;}
  if(!inSection)continue;
  const text=line.replace(/`[^`]*`/g,'');
  for(const m of text.matchAll(/(?:https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/|(?<![\w/])([\w.-]+\/[\w.-]+)#|(?<![\w&/])(PR\s*)?#)(\d+)\b/g)){
   if(m[3])continue;// "PR #N" names a pull request, not a blocking Issue
   refs.add(`${m[1]??m[2]??repo}#${m[4]}`);
  }
 }
 return refs;
}

/** Local branches that have a worktree, from `git worktree list --porcelain`. */
export function worktreeBranches(repoRoot,git=args=>spawnSync('git',args,{encoding:'utf8',timeout:30000})){
 const p=git(['-C',repoRoot,'worktree','list','--porcelain']);
 if(p.error||p.status!==0)throw Error(`git worktree list failed in ${repoRoot}: ${String(p.stderr??p.error?.message??'').trim().slice(0,300)||`exit ${p.status}`}`);
 return String(p.stdout).split(/\r?\n/).filter(l=>l.startsWith('branch ')).map(l=>l.slice(7).replace(/^refs\/heads\//,''));
}

/** The ASC branch name of an Issue: <type>/<N>-<slug> (SKILL.md). */
function branchOf(number){return new RegExp(`^(?:[^/]+/)?[a-z]+/${number}-`);}

/**
 * State of each referenced number: OPEN/CLOSED for an Issue, PULL_REQUEST for a pull request. Read in aliased batches;
 * when a batch fails (GitHub fails the whole query for one missing number), each reference is read alone. A reference
 * that still cannot be read (a typo, a moved Issue, a repository the token cannot read) is returned in `unresolved`,
 * which fails the check without hiding the other findings.
 */
export function referenceStates(gh,keys){
 const states=new Map(),unresolved=[],byRepo=new Map();
 for(const k of new Set(keys)){const [r,n]=k.split('#');if(!REPO.test(r)){unresolved.push({ref:k,reason:'not an owner/repo reference'});continue;}byRepo.set(r,[...(byRepo.get(r)??[]),Number(n)]);}
 const query=(o,n,numbers)=>gh(['api','graphql','-f',`query={repository(owner:${ghq(o)},name:${ghq(n)}){${numbers.map(x=>`n${x}:issueOrPullRequest(number:${x}){__typename ... on Issue{state}}`).join(',')}}}`])?.data?.repository;
 const take=(r,x,v)=>{
  if(v?.__typename==='PullRequest')states.set(`${r}#${x}`,'PULL_REQUEST');
  else if(v?.__typename==='Issue'&&['OPEN','CLOSED'].includes(v.state))states.set(`${r}#${x}`,v.state);
  else unresolved.push({ref:`${r}#${x}`,reason:v?'no state':'not found'});
 };
 for(const [r,numbers] of byRepo){
  const [o,n]=r.split('/');
  for(let at=0;at<numbers.length;at+=50){
   const chunk=numbers.slice(at,at+50);
   let repoData;try{repoData=query(o,n,chunk);}catch{repoData=null;}
   if(repoData){for(const x of chunk)take(r,x,repoData[`n${x}`]);continue;}
   for(const x of chunk){
    // Only "not found" is an unresolved reference; any other failure (gh missing, HTTP, rate limit) is unreadable.
    try{const one=query(o,n,[x]);if(!one)unresolved.push({ref:`${r}#${x}`,reason:`${r} cannot be read`});else take(r,x,one[`n${x}`]);}
    catch(error){if(!/Could not resolve to/.test(error.message))throw error;unresolved.push({ref:`${r}#${x}`,reason:error.message.slice(0,200)});}
   }
  }
 }
 return {states,unresolved};
}

function finding(level,kind,key,status,detail,extra={}){return {level,kind,issue:key,status,detail,...extra};}

/**
 * options: {owner, project, repo, repoRoot}; deps: {runner, git}.
 * Returns {passed, errors, warnings, counts, ghCalls}; on an unreadable input {passed:false, unreadable}.
 */
export function projectStateCheck(options,{runner=defaultGhRunner,git}={}){
 const {owner,project,repo,repoRoot,issue=null}=options;
 if(!OWNER.test(owner??''))throw Error('--owner must be an organization login');
 if(!Number.isSafeInteger(project)||project<=0)throw Error('--project must be a Project number');
 if(!REPO.test(repo??''))throw Error('--repo must be <owner/repo>');
 const issueRef=issue===null?null:/^\d+$/.test(String(issue))?`${repo}#${issue}`:String(issue);
 if(issueRef!==null&&!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+#[1-9]\d*$/.test(issueRef))throw Error('--issue must be <N> or <owner/repo#N>');
 const counter={calls:0},gh=readOnlyGh(runner,counter);
 const base={schema:'asc-project-state-check/v1',owner,project,repo,observedAt:new Date().toISOString()};
 try{
  const {nodes:items,first}=readConnection(gh,after=>itemsQuery(owner,project,after),d=>d?.data?.organization?.projectV2?.items,`Project ${owner}/${project} items`,n=>n?.id);
  const options_=first?.data?.organization?.projectV2?.field?.options;
  if(!Array.isArray(options_))throw Error(`Project ${owner}/${project} has no single-select Status field`);
  const names=options_.map(o=>o.name),missing=STATUSES.filter(s=>!names.includes(s));
  if(missing.length)throw Error(`the Status field lacks ${missing.join(', ')} (docs/PROJECT_MANAGEMENT.md)`);
  const archivedKeys=new Set(),issues=[],counts={items:items.length,archived:0,issues:0,other:0,byStatus:{}};
  for(const it of items){
   if(it.isArchived){counts.archived++;if(it.content?.repository?.nameWithOwner&&Number.isInteger(it.content.number))archivedKeys.add(`${it.content.repository.nameWithOwner}#${it.content.number}`);continue;}
   const c=it.content;
   if(!c||it.type==='REDACTED'||!c.__typename)throw Error(`item ${it.id} cannot be read (type ${it.type}); the token may lack access`);
   if(c.__typename!=='Issue'){counts.other++;continue;}
   if(!Number.isInteger(c.number)||!['OPEN','CLOSED'].includes(c.state)||!c.repository?.nameWithOwner)throw Error(`item ${it.id} has no Issue number, state or repository`);
   const key=`${c.repository.nameWithOwner}#${c.number}`;
   for(const [conn,limit,name] of [[c.blockedBy,BLOCKERS,'blockedBy'],[c.closedByPullRequestsReferences,LINKS,'closing pull requests'],[c.linkedBranches,LINKS,'linked branches']]){
    if(!conn||!Array.isArray(conn.nodes)||!Number.isInteger(conn.totalCount))throw Error(`${key}: ${name} cannot be read`);
    if(conn.nodes.length!==conn.totalCount)throw Error(`${key}: read ${conn.nodes.length} of ${conn.totalCount} ${name} (limit ${limit})`);
    if(conn.nodes.some(n=>!n))throw Error(`${key}: a ${name} entry cannot be read; the token may lack access`);
   }
   if(c.blockedBy.nodes.some(b=>!Number.isInteger(b.number)||!['OPEN','CLOSED'].includes(b.state)||!b.repository?.nameWithOwner))throw Error(`${key}: a blocking Issue has no number, state or repository`);
   const status=it.fieldValueByName?.name??null;
   if(status!==null&&!names.includes(status))throw Error(`${key}: Status ${status} is not an option of the field`);
   counts.issues++;counts.byStatus[status??'(none)']=(counts.byStatus[status??'(none)']??0)+1;
   issues.push({key,number:c.number,repo:c.repository.nameWithOwner,state:c.state,status,body:c.body,blockedBy:c.blockedBy.nodes,closingPrs:c.closedByPullRequestsReferences.nodes,branches:c.linkedBranches.nodes.map(b=>b.ref?.name).filter(Boolean)});
  }
  if(!issues.length)throw Error(`Project ${owner}/${project} has no Issue item; an empty project is not a pass`);

  // Clues for In progress: open PRs (closing reference or ASC branch name), linked branches, local worktrees.
  const inProgress=issues.filter(i=>i.state==='OPEN'&&i.status==='In progress');
  const prBranches=new Map();
  for(const r of new Set(inProgress.map(i=>i.repo)))prBranches.set(r,readConnection(gh,after=>openPrsQuery(r,after),d=>d?.data?.repository?.pullRequests,`open pull requests of ${r}`,p=>p?.number).nodes.map(p=>({number:p.number,branch:p.headRefName})));
  const worktrees=inProgress.some(i=>i.repo===repo)?worktreeBranches(repoRoot,git):[];

  // References written in a dependency section but not registered: only open Issues can block, so read their state.
  for(const i of issues)if(i.state==='OPEN'){
   const written=bodyDependencies(i.body,i.repo);written.delete(i.key);
   i.written=written;i.registered=new Set(i.blockedBy.map(b=>`${b.repository.nameWithOwner}#${b.number}`));
  }
  const resolved=referenceStates(gh,issues.filter(i=>i.written).flatMap(i=>[...i.written].filter(k=>!i.registered.has(k))));
  const states=resolved.states;
  // Each unresolved reference names the Issues whose dependency section wrote it.
  const unresolved=resolved.unresolved.map(u=>({...u,from:issues.filter(i=>i.written?.has(u.ref)).map(i=>i.key)}));
  const errors=[],warnings=[];
  for(const i of issues){
   const openBlockers=i.blockedBy.filter(b=>b.state==='OPEN').map(b=>`${b.repository.nameWithOwner}#${b.number}`);
   if(i.state==='CLOSED'){
    if(i.status!=='Done')errors.push(finding('error','closedNotDone',i.key,i.status,`closed, but Status is ${i.status??'(none)'}; move it to Done (docs/PROJECT_MANAGEMENT.md「完了と整合確認」)`));
    continue;
   }
   if(i.status==='Done')errors.push(finding('error','openButDone',i.key,i.status,'Status is Done, but the Issue is open; Done follows the read-back and the close'));
   if(ACTIVE.has(i.status)&&openBlockers.length)errors.push(finding('error','activeButBlocked',i.key,i.status,`Status is ${i.status}, but it is blocked by open ${openBlockers.join(', ')}; Backlog holds work waiting for a dependency`,{openBlockers}));
   if(i.status===null)warnings.push(finding('warning','noStatus',i.key,null,'the item has no Status'));
   if(i.status==='Backlog'&&!openBlockers.length)warnings.push(finding('warning','readyCandidate',i.key,i.status,'no open blocking Issue is registered; Ready only if no decision, external condition or re-verification is awaited (judged from the Issue, not here)'));
   if(i.status==='In progress'){
    const re=branchOf(i.number);
    const prs=[...i.closingPrs.filter(p=>p.state==='OPEN').map(p=>`#${p.number}`),...(prBranches.get(i.repo)??[]).filter(p=>re.test(p.branch)).map(p=>`#${p.number}`)];
    const local=i.repo===repo?worktrees.filter(b=>re.test(b)):[];
    if(!prs.length&&!i.branches.length&&!local.length)warnings.push(finding('warning','inProgressWithoutTrace',i.key,i.status,`no open pull request, linked branch or local worktree (<type>/${i.number}-<slug>) is found; check whether the work is still running`));
   }
   const notRegistered=[...i.written].filter(k=>!i.registered.has(k)&&states.get(k)==='OPEN'),notWritten=[...i.registered].filter(k=>!i.written.has(k));
   if(notRegistered.length||notWritten.length)warnings.push(finding('warning','dependencyTextDiffers',i.key,i.status,'the dependency section names an open Issue that is not registered as blocked-by, or a registered one it does not name; whether a reference is a dependency is judged from the Issue',{notRegistered,notWritten}));
  }
  let target;
  if(issueRef){
   const t=issues.find(i=>i.key===issueRef);
   const mine=f=>f.issue===issueRef;
   target=t?{issue:t.key,found:true,state:t.state,status:t.status,blockedBy:t.blockedBy.map(b=>({issue:`${b.repository.nameWithOwner}#${b.number}`,state:b.state})),
    errors:errors.filter(mine),warnings:warnings.filter(mine),unresolved:unresolved.filter(u=>u.from.includes(issueRef))}:{issue:issueRef,found:false,archived:archivedKeys.has(issueRef)};
  }
  return {...base,passed:!errors.length&&!unresolved.length&&target?.found!==false,errors,warnings,unresolved,...(target?{target}:{}),counts,worktreesRead:inProgress.some(i=>i.repo===repo),ghCalls:counter.calls,
   authority:'Read only. Errors are observed contradictions; warnings and the order in Ready stay the coordinator\'s judgement (docs/PROJECT_MANAGEMENT.md).'};
 }catch(error){
  return {...base,passed:false,unreadable:error.message,ghCalls:counter.calls};
 }
}

export function render(result){
 if(result.unreadable)return `読めない入力があるため判定できない：${result.unreadable}`;
 const line=f=>`- [${f.level}] ${f.kind} ${f.issue} (${f.status??'Statusなし'}): ${f.detail}${f.notRegistered?.length?` 未登録=${f.notRegistered.join(',')}`:''}${f.notWritten?.length?` 本文に無い=${f.notWritten.join(',')}`:''}`;
 const t=result.target;
 const target=t?[t.found?`対象 ${t.issue}: ${t.state}、Status ${t.status??'なし'}、blocked by ${t.blockedBy.map(b=>`${b.issue}(${b.state})`).join(',')||'なし'}、対象のerror ${t.errors.length}件・warning ${t.warnings.length}件・解決できない参照 ${t.unresolved.length}件`:`対象 ${t.issue}はProjectに${t.archived?'あるがarchive済み':'無い'}`]:[];
 return [`Project ${result.owner}/${result.project}: Issue ${result.counts.issues}件（${Object.entries(result.counts.byStatus).map(([k,v])=>`${k} ${v}`).join('、')}）、error ${result.errors.length}件、warning ${result.warnings.length}件、解決できない参照 ${result.unresolved.length}件`,...target,...result.errors.map(line),...result.warnings.map(line),...result.unresolved.map(u=>`- [unresolved] ${u.ref}（${u.from.join(',')}の本文）: ${u.reason}`)].join('\n');
}

export function parseArgs(argv){
 const o={owner:'techbeansjp-free',project:8,repo:'techbeansjp-free/AGENTS.md',repoRoot:path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),text:false};
 for(let i=0;i<argv.length;i++){
  const a=argv[i],v=argv[i+1];
  if(a==='--text'){o.text=true;continue;}
  if(a==='--help'){o.help=true;continue;}
  if(!['--owner','--project','--repo','--repo-root','--issue'].includes(a))throw Error(`unknown argument ${a}`);
  if(v===undefined||v.startsWith('--'))throw Error(`${a} needs a value`);
  if(a==='--owner')o.owner=v;else if(a==='--project')o.project=/^\d+$/.test(v)?Number(v):Number.NaN;else if(a==='--repo')o.repo=v;else if(a==='--issue')o.issue=v;else o.repoRoot=path.resolve(v);
  i++;
 }
 return o;
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1])){
 let options;
 try{options=parseArgs(process.argv.slice(2));}catch(error){console.error(error.message);process.exit(1);}
 if(options.help){console.log('node scripts/project-state-check.mjs [--owner <org>] [--project <number>] [--repo <owner/repo>] [--repo-root <path>] [--issue <N|owner/repo#N>] [--text]\nProject（既定 techbeansjp-free/8）の状態の食い違いを読取り専用で調べる。--issueは対象のStatusと依存を読み戻す。error・解決できない参照・読めない入力・Projectに無い--issueでexit 2、引数の誤りでexit 1。種類と扱いはdocs/PROJECT_MANAGEMENT.md「状態の照合」。');process.exit(0);}
 let result;
 try{result=projectStateCheck(options);}catch(error){console.error(error.message);process.exit(1);}
 console.log(options.text?render(result):JSON.stringify(result,null,2));
 if(!result.passed)process.exitCode=2;
}
