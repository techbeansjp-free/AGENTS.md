import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {planDockerCleanup} from './docker-cleanup-plan.mjs';

/**
 * merge-ready / post-merge-plan (#1965 candidate): the mechanical reads of skills/asc/SKILL.md 「許可されたmerge」,
 * references/review.md 「許可されたmergeの直前」 and references/post-merge.md, one call each.
 * Read only (git fetch updates remote-tracking refs only): the CLI never merges, removes, resets or pushes and never
 * decides a permission. It returns what it read, what is not ready, and the commands the Agent runs itself, so every
 * write still passes the Host's per-command permission. The rule text in SKILL.md and references/ stays the source.
 */
export function defaultRunner(cmd,args,{cwd}={}){
 const p=spawnSync(cmd,args,{cwd,encoding:'utf8',timeout:120000,maxBuffer:64*1024*1024,env:process.env});
 return {status:p.status,stdout:p.stdout??'',stderr:p.stderr??'',error:p.error??null};
}
const ok=p=>p&&!p.error&&p.status===0;
const brief=p=>String(p?.error?.message??p?.stderr??'').trim().split('\n').slice(0,3).join(' ').slice(0,300)||`exit ${p?.status}`;
const json=s=>{try{return JSON.parse(s);}catch{return undefined;}};
function within(root,candidate){
 const r=path.relative(root,candidate);
 return r===''||(!r.startsWith(`..${path.sep}`)&&r!=='..'&&!path.isAbsolute(r));
}
const real=p=>{try{return fs.realpathSync(p);}catch{return path.resolve(p);}};
const q=s=>(/^[A-Za-z0-9_./:@=+-]+$/.test(s)?s:`'${String(s).replaceAll("'","'\\''")}'`);
const SLUG=/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/,CURSOR=/^[A-Za-z0-9+/=_-]+$/;

// The remote of the PR's repository: the one whose URL names owner/repo, else origin (reported).
export function remoteOf(run,cwd,slug,given){
 if(given)return {name:given,note:null};
 const p=run('git',['remote','-v'],{cwd});
 const names=ok(p)?[...new Set(p.stdout.split('\n').filter(l=>l.endsWith('(fetch)')&&new RegExp(`[/:]${slug.replace('.','\\.')}(\\.git)?\\s`).test(l)).map(l=>l.split('\t')[0]))]:[];
 if(names.length===1)return {name:names[0],note:null};
 return {name:'origin',note:names.length?`several remotes name ${slug} (${names.join(', ')}): origin used`:`no remote URL names ${slug}: origin used`};
}

// The #1947 one-line form (references/review.md). Only owner, repo, number and the cursor are put in.
export function threadQuery(owner,repo,number,after=null){
 const page=after===null?'first:100':`first:100,after:"${after}"`;
 return `{repository(owner:"${owner}",name:"${repo}"){pullRequest(number:${number}){reviewThreads(${page}){totalCount,pageInfo{hasNextPage,endCursor},nodes{id,isResolved}}}}}`;
}
export function readThreads(run,cwd,slug,number){
 const [owner,repo]=slug.split('/');
 const nodes=[];let total=null,after=null;
 for(let page=0;page<100;page++){
  const p=run('gh',['api','graphql','-f',`query=${threadQuery(owner,repo,number,after)}`],{cwd});
  if(!ok(p))return {ok:false,reason:`review threads could not be read: ${brief(p)}`};
  const t=json(p.stdout)?.data?.repository?.pullRequest?.reviewThreads;
  if(!t)return {ok:false,reason:'review threads: repository or pullRequest is null'};
  total=t.totalCount;nodes.push(...(t.nodes??[]));
  if(!t.pageInfo?.hasNextPage)break;
  if(typeof t.pageInfo.endCursor!=='string'||!CURSOR.test(t.pageInfo.endCursor))return {ok:false,reason:'review threads: the next page cannot be read'};
  after=t.pageInfo.endCursor;
 }
 if(typeof total!=='number'||nodes.length<total)return {ok:false,reason:`review threads: read ${nodes.length} of ${total}`};
 const unresolved=nodes.filter(n=>n.isResolved===false).length;
 return {ok:unresolved===0,total,unresolved,reason:unresolved?`${unresolved} unresolved review thread(s)`:null};
}

export function readRequiredChecks(run,cwd,number){
 const p=run('gh',['pr','checks',String(number),'--required','--json','name,state,bucket'],{cwd});
 const rows=json(p.stdout);
 if(Array.isArray(rows)&&!p.error){
  if(!rows.length)return {ok:true,count:0,summary:'none'};
  const bad=rows.filter(r=>!['pass','skipping'].includes(r.bucket)).map(r=>`${r.name}:${r.bucket??r.state}`);
  return {ok:bad.length===0,count:rows.length,summary:bad.length?bad.join(', '):`${rows.length} passed`,reason:bad.length?`required checks not all successful (${bad.join(', ')})`:null};
 }
 // gh exits 1 with this message when the branch has no checks at all.
 if(!p.error&&/no (required )?checks reported/i.test(p.stderr))return {ok:true,count:0,summary:'none reported'};
 return {ok:false,summary:'unreadable',reason:`required checks could not be read: ${brief(p)}`};
}

// Release / production-deploy evidence (SKILL.md 「許可されたmerge」 (a)-(c)), from the merge target as fetched.
const DEPLOY_WORDS=/\b(deploy(ment)?s?|release|publish|semantic-release|changeset|vercel|netlify|firebase|heroku|flyctl|kubectl|helm|terraform\s+apply|docker\s+push|gh\s+release|npm\s+publish|twine|cargo\s+publish|goreleaser|gh-pages)\b/i;
const AUTO_DEPLOY_FILES=['vercel.json','netlify.toml','render.yaml','amplify.yml'];
const RELEASE_FILES=/^(\.releaserc(\.[a-z]+)?|release\.config\.[cm]?js|release-please-config\.json|\.release-please-manifest\.json|\.changeset\/config\.json|\.goreleaser\.ya?ml|\.mergify\.ya?ml|\.github\/mergify\.yml)$/;
const UNATTENDED=['push','release','deployment','deployment_status','workflow_run','schedule','registry_package','merge_group'];
// The events of a workflow's top-level `on:` (inline scalar, flow list or block). Unknown shapes return null.
export function workflowEvents(text){
 const lines=String(text).split(/\r?\n/);
 const i=lines.findIndex(l=>/^["']?(on|true)["']?\s*:/.test(l));
 if(i<0)return null;
 const inline=lines[i].replace(/^["']?(on|true)["']?\s*:/,'').replace(/#.*$/,'').trim();
 if(inline)return inline.replace(/[[\]]/g,'').split(',').map(s=>s.trim().replace(/^["']|["']$/g,'')).filter(Boolean);
 const events=[];let indent=null;
 for(const l of lines.slice(i+1)){
  if(!l.trim()||/^\s*#/.test(l))continue;
  if(!/^\s/.test(l))break;
  const n=l.length-l.trimStart().length;
  if(indent===null)indent=n;
  if(n!==indent)continue;
  const m=/^\s*(?:-\s*)?["']?([A-Za-z_]+)["']?\s*:?/.exec(l);
  if(m)events.push(m[1]);
 }
 return events.length?events:null;
}
export function readRelease(run,cwd,slug,remote,base){
 const ref=`${remote}/${base}`,evidence=[],review=[],unread=[];
 const f=run('git',['fetch','--quiet',remote,base],{cwd});
 if(!ok(f))unread.push(`git fetch ${remote} ${base}: ${brief(f)}`);
 const ls=run('git',['ls-tree','-r','--name-only',ref],{cwd});
 let workflows=[];
 if(!ok(ls))unread.push(`files of ${ref}: ${brief(ls)}`);
 else{
  const files=ls.stdout.split('\n').filter(Boolean);
  workflows=files.filter(x=>/^\.github\/workflows\/[^/]+\.ya?ml$/.test(x));
  for(const w of workflows){
   const s=run('git',['show',`${ref}:${w}`],{cwd});
   if(!ok(s)){unread.push(`${w}: ${brief(s)}`);continue;}
   const ev=workflowEvents(s.stdout);
   if(ev===null){review.push(w);continue;}
   if(!ev.some(e=>UNATTENDED.includes(e)))continue;
   if(DEPLOY_WORDS.test(s.stdout))evidence.push(`${w} (on ${ev.filter(e=>UNATTENDED.includes(e)).join(',')}) names release/deploy/publish`);
   else review.push(w);
  }
  for(const x of files){
   if(AUTO_DEPLOY_FILES.includes(x))evidence.push(`auto-deploy setting ${x}`);
   else if(RELEASE_FILES.test(x))review.push(x);
  }
 }
 const env=run('gh',['api',`repos/${slug}/environments`],{cwd});
 const envs=json(env.stdout);
 if(!ok(env)||!envs||!Array.isArray(envs.environments))unread.push(`environments: ${brief(env)}`);
 else if(envs.environments.length)review.push(`environments ${envs.environments.map(e=>e.name).join(', ')}`);
 const log=run('git',['log','-n','3','--first-parent','--format=%H',ref],{cwd});
 const commits=ok(log)?log.stdout.split('\n').filter(Boolean):null;
 if(!commits)unread.push(`recent commits of ${ref}: ${brief(log)}`);
 for(const sha of commits??[]){
  const s12=sha.slice(0,12);
  const dep=run('gh',['api',`repos/${slug}/deployments?sha=${sha}`],{cwd});
  const d=json(dep.stdout);
  if(!ok(dep)||!Array.isArray(d))unread.push(`deployments of ${s12}: ${brief(dep)}`);
  else if(d.length)evidence.push(`deployments on ${s12} (${d.map(x=>x.environment).join(', ')})`);
  const st=run('gh',['api',`repos/${slug}/commits/${sha}/status`],{cwd});
  const s=json(st.stdout);
  if(!ok(st)||!s||!Array.isArray(s.statuses))unread.push(`statuses of ${s12}: ${brief(st)}`);
  else for(const x of s.statuses)if(DEPLOY_WORDS.test(String(x.context)))evidence.push(`status ${x.context} on ${s12}`);
  const cr=run('gh',['api',`repos/${slug}/commits/${sha}/check-runs`],{cwd});
  const c=json(cr.stdout);
  if(!ok(cr)||!c||!Array.isArray(c.check_runs))unread.push(`check runs of ${s12}: ${brief(cr)}`);
  else for(const x of c.check_runs)if(DEPLOY_WORDS.test(String(x.name)))evidence.push(`check run ${x.name} on ${s12}`);
 }
 // (a) a trace -> triggers (even if the user says otherwise); else something unread -> unknown, treated as triggering
 // (c); else files only a reading can tell -> review (the Agent reads them and decides (a) or (b)); else none (b).
 const status=evidence.length?'triggers':unread.length?'unknown':review.length?'review':'none';
 return {status,evidence,review,unread,workflows:workflows.length,commitsRead:commits?.length??0};
}

// Revocation search (SKILL.md 「許可されたmerge」): only for a recorded "always" grant.
const TOKEN='asc-merge-grant-revoked';
export function revocationLines(text){
 const out=[];let fence=null;
 for(const line of String(text??'').split(/\r?\n/)){
  const m=/^\s{0,3}(`{3,}|~{3,})/.exec(line);
  if(m){if(fence===null)fence=m[1][0];else if(m[1][0]===fence)fence=null;continue;}
  if(fence!==null)continue;
  if(!/^\s{0,3}asc-merge-grant-revoked(\b|$)/.test(line))continue;
  out.push({line:line.trim(),canonical:/^\s{0,3}asc-merge-grant-revoked scope=\S+ at=\S+\s*$/.test(line)});
 }
 return out;
}
// The day before the grant, by UTC (a grant at 2026-11-25T00:00+09:00 searches from 2026-11-23: wider, not narrower).
export const dayBefore=iso=>new Date(Date.parse(iso)-86400000).toISOString().slice(0,10);
const timeOf=(...xs)=>Math.max(...xs.map(x=>Date.parse(x??'')).filter(Number.isFinite));
function unitsOf(run,cwd,repo,number,isPr){
 const units=[];
 const issue=run('gh',['api',`repos/${repo}/issues/${number}`],{cwd});
 const i=json(issue.stdout);
 if(!ok(issue)||!i)return {error:`${repo}#${number}: ${brief(issue)}`};
 units.push({where:`${repo}#${number} body`,text:i.body,at:timeOf(i.created_at,i.updated_at)});
 const lists=[[`repos/${repo}/issues/${number}/comments`,x=>timeOf(x.created_at,x.updated_at)]];
 if(isPr)lists.push([`repos/${repo}/pulls/${number}/comments`,x=>timeOf(x.created_at,x.updated_at)],[`repos/${repo}/pulls/${number}/reviews`,x=>timeOf(x.submitted_at)]);
 for(const [api,at] of lists){
  const p=run('gh',['api','--paginate','--slurp',api],{cwd});
  const pages=json(p.stdout);
  if(!ok(p)||!Array.isArray(pages))return {error:`${api}: ${brief(p)}`};
  for(const x of pages.flat())units.push({where:x.html_url??api,text:x.body,at:at(x)});
 }
 return {units};
}
export function readRevocations(run,cwd,{grantRecordedAt,grantScope,slug,number}){
 const at=Date.parse(grantRecordedAt);
 if(!Number.isFinite(at))return {ok:false,reason:'--grant-recorded-at is not an ISO 8601 time'};
 const scopes=String(grantScope).split(',').map(s=>s.trim()).filter(Boolean);
 if(!scopes.length||!scopes.every(s=>SLUG.test(s)||/^owner:[A-Za-z0-9_.-]+$/.test(s)))return {ok:false,reason:'--grant-scope must be owner/repo[,owner/repo...] or owner:<owner>'};
 const hits=[],found=[];
 for(const s of scopes){
  const where=s.startsWith('owner:')?['--owner',s.slice(6)]:['--repo',s];
  const p=run('gh',['search','issues',`"${TOKEN}"`,...where,'--include-prs','--updated',`${dayBefore(grantRecordedAt)}..*`,'--limit','1000','--json','number,repository,isPullRequest,url'],{cwd});
  const rows=json(p.stdout);
  if(!ok(p)||!Array.isArray(rows))return {ok:false,reason:`revocation search failed for ${s}: ${brief(p)}`};
  if(rows.length>=1000)return {ok:false,reason:`revocation search for ${s} reached the limit of 1000`};
  hits.push(...rows.map(r=>({repo:r.repository?.nameWithOwner,number:r.number,isPr:Boolean(r.isPullRequest)})));
 }
 const targets=[...hits,{repo:slug,number,isPr:true}].filter((x,i,a)=>a.findIndex(y=>y.repo===x.repo&&y.number===x.number)===i);
 let prText=null;
 for(const t of targets){
  if(!t.repo||!SLUG.test(t.repo))return {ok:false,reason:`a search hit has no repository (${JSON.stringify(t)})`};
  const u=unitsOf(run,cwd,t.repo,t.number,t.isPr);
  if(u.error)return {ok:false,reason:`could not read ${u.error}`};
  if(t.repo===slug&&t.number===number)prText=u.units.filter(x=>x.text).map(x=>`[${x.where}] ${String(x.text).slice(0,2000)}`);
  for(const x of u.units)for(const l of revocationLines(x.text))found.push({where:x.where,line:l.line,canonical:l.canonical,after:Number.isFinite(x.at)?x.at>at:true});
 }
 const stop=found.filter(f=>f.after);
 // Every line-start revocation after the grant stops, whatever its scope says (an overlap is not judged here).
 return {ok:stop.length===0,searched:scopes,hits:hits.length,read:targets.length,found,prText,reason:stop.length?`revocation line(s) after the grant: ${stop.map(f=>`${f.where}${f.canonical?'':' (malformed)'}`).join('; ')}`:null};
}

const PR_FIELDS='number,state,isDraft,headRefName,headRefOid,baseRefName,mergeable,mergeStateStatus,autoMergeRequest,closingIssuesReferences,url';
const METHODS=['merge','squash','rebase'];
export function mergeReady(o,run=defaultRunner){
 const cwd=o.worktree,number=Number(o.pr);
 if(!Number.isInteger(number)||number<1)throw Error('--pr must be a PR number');
 if(o.method!==undefined&&!METHODS.includes(o.method))throw Error('--method must be merge, squash or rebase');
 if(Boolean(o.grantRecordedAt)!==Boolean(o.grantScope))throw Error('--grant-recorded-at and --grant-scope go together');
 const notReady=[],r={schema:'asc-merge-ready/v1',pr:number,notes:[]};
 if(!ok(run('git',['rev-parse','--show-toplevel'],{cwd})))throw Error(`not a Git worktree: ${cwd}`);
 const repo=run('gh',['repo','view','--json','nameWithOwner'],{cwd});
 const slug=json(repo.stdout)?.nameWithOwner;
 if(!ok(repo)||!SLUG.test(String(slug)))throw Error(`the repository could not be read: ${brief(repo)}`);
 r.repo=slug;
 const remote=remoteOf(run,cwd,slug,o.remote);r.remote=remote.name;if(remote.note)r.notes.push(remote.note);
 const v=run('gh',['pr','view',String(number),'--json',PR_FIELDS],{cwd});
 const pr=json(v.stdout);
 if(!ok(v)||!pr)throw Error(`PR #${number} could not be read: ${brief(v)}`);
 Object.assign(r,{state:pr.state,draft:pr.isDraft===true,base:pr.baseRefName,branch:pr.headRefName,mergeable:pr.mergeable,mergeState:pr.mergeStateStatus??null,autoMerge:pr.autoMergeRequest??null});
 r.closingIssues=Array.isArray(pr.closingIssuesReferences)?pr.closingIssuesReferences.map(i=>i.number):null;
 if(pr.state!=='OPEN')notReady.push(`PR is ${pr.state}`);
 if(r.draft)notReady.push('PR is a draft');
 if(pr.mergeable==='CONFLICTING')notReady.push('PR conflicts with its base');
 if(pr.mergeStateStatus==='BLOCKED')notReady.push('merge state BLOCKED (required reviews or checks of the forge)');
 if(pr.mergeStateStatus==='BEHIND')r.notes.push('the PR is behind its base: decide from the diff whether to update (review.md)');
 const local=run('git',['rev-parse','HEAD'],{cwd}).stdout.trim();
 const lr=run('git',['ls-remote',remote.name,`refs/heads/${pr.headRefName}`],{cwd});
 const remoteTip=ok(lr)?lr.stdout.split(/\s/)[0]||null:null;
 r.heads={worktree:local,remote:remoteTip,pr:pr.headRefOid};
 if(!/^[0-9a-f]{40}$/.test(String(pr.headRefOid)))notReady.push('PR head is not a full commit');
 else if(local!==pr.headRefOid||remoteTip!==pr.headRefOid)notReady.push(`HEAD differs (worktree ${local.slice(0,12)}, remote ${String(remoteTip).slice(0,12)}, PR ${pr.headRefOid.slice(0,12)})`);
 if(o.reviewedHead){
  const rh=o.reviewedHead;
  if(rh===pr.headRefOid)r.reviewed='the PR head';
  else if(run('git',['merge-base','--is-ancestor',rh,String(pr.headRefOid)],{cwd}).status===0)r.reviewed={commitsAfterReview:run('git',['log','--format=%h %s',`${rh}..${pr.headRefOid}`],{cwd}).stdout.trim().split('\n').filter(Boolean)};
  else{r.reviewed='not an ancestor of the PR head';notReady.push('the reviewed head is not an ancestor of the PR head');}
 }
 r.checks=readRequiredChecks(run,cwd,number);if(!r.checks.ok)notReady.push(r.checks.reason);
 r.threads=readThreads(run,cwd,slug,number);if(!r.threads.ok)notReady.push(r.threads.reason);
 r.release=readRelease(run,cwd,slug,remote.name,pr.baseRefName);
 r.revocation=o.grantRecordedAt?readRevocations(run,cwd,{grantRecordedAt:o.grantRecordedAt,grantScope:o.grantScope,slug,number}):{requested:false};
 if(o.grantRecordedAt&&!r.revocation.ok)notReady.push(r.revocation.reason);
 r.mergeCommand=`gh pr merge ${number} --${o.method??'<merge|squash|rebase>'} --match-head-commit ${pr.headRefOid}`;
 r.notReady=notReady;r.ready=notReady.length===0;
 return r;
}

// post-merge-plan: the mechanical reads of references/post-merge.md and the commands for the Agent to run.
function worktreesOf(run,cwd){
 const p=run('git',['worktree','list','--porcelain'],{cwd});
 if(!ok(p))return null;
 const out=[];let cur=null;
 for(const line of p.stdout.split('\n')){
  if(line.startsWith('worktree ')){cur={path:line.slice(9)};out.push(cur);}
  else if(cur&&line.startsWith('HEAD '))cur.head=line.slice(5);
  else if(cur&&line.startsWith('branch '))cur.branch=line.slice(7);
 }
 return out;
}
// Processes whose working directory is in dir but not in another worktree nested under it; null: lsof is unavailable.
function processesIn(run,dir,nested){
 const p=run('lsof',['-n','-d','cwd','-F','pn'],{});
 if(p.error||(p.status!==0&&!p.stdout))return null;
 const found=[];let pid=null;
 for(const l of p.stdout.split('\n')){
  if(l.startsWith('p'))pid=l.slice(1);
  else if(l.startsWith('n')){const c=real(l.slice(1));if(within(dir,c)&&!nested.some(n=>within(n,c))&&pid!==String(process.pid))found.push(pid);}
 }
 return found;
}
// A directory whose every entry is a listed worktree or a directory of the same kind (nothing else of its own).
function onlyWorktrees(dir,trees){
 const d=real(dir);
 if(trees.includes(d))return true;
 if(!trees.some(t=>within(d,t)))return false;
 let entries;try{entries=fs.readdirSync(d,{withFileTypes:true});}catch{return false;}
 return entries.every(e=>e.isDirectory()&&!e.isSymbolicLink()&&onlyWorktrees(path.join(d,e.name),trees));
}
const COMPOSE=/(^|\/)(docker-)?compose(\.[^/]*)?\.ya?ml$/;
function dockerUse(run,wt){
 const ls=run('git',['ls-files'],{cwd:wt});
 if(ok(ls)&&ls.stdout.split('\n').some(x=>COMPOSE.test(x)))return 'it has a Docker Compose file';
 try{
  const plan=planDockerCleanup(wt);
  const lists=['containers','volumes','images','networks'].flatMap(k=>(plan[k]&&typeof plan[k]==='object'?Object.values(plan[k]):[])).filter(Array.isArray);
  const n=(plan.compose?.containers?.length??0)+lists.reduce((a,x)=>a+x.length,0);
  return n?'Docker resources of this worktree exist':null;
 }catch(e){
  return /ENOENT|not found/i.test(String(e.message))?null:`Docker could not be checked (${String(e.message).slice(0,120)})`;
 }
}
export function postMergePlan(o,run=defaultRunner){
 const wt=real(o.worktree),number=Number(o.pr);
 if(!Number.isInteger(number)||number<1)throw Error('--pr must be a PR number');
 const r={schema:'asc-post-merge-plan/v1',pr:number,commands:[],kept:[],expected:[],notes:[]};
 if(!fs.existsSync(wt)){r.notes.push(`${wt} does not exist (already cleaned up?)`);r.ok=true;return r;}
 const v=json(run('gh',['pr','view',String(number),'--json','state,baseRefName,headRefName,headRefOid,mergeCommit'],{cwd:wt}).stdout);
 if(!v)throw Error(`PR #${number} could not be read`);
 r.state=v.state;
 if(v.state!=='MERGED'){r.ok=false;r.kept.push({target:`PR #${number}`,reason:`PR is ${v.state}: no sync or cleanup`});return r;}
 const slug=json(run('gh',['repo','view','--json','nameWithOwner'],{cwd:wt}).stdout)?.nameWithOwner;
 const remote=SLUG.test(String(slug))?remoteOf(run,wt,slug,o.remote):{name:o.remote??'origin',note:'the repository could not be read: origin used'};
 r.remote=remote.name;if(remote.note)r.notes.push(remote.note);
 const trees=worktreesOf(run,wt);
 if(!trees)throw Error(`git worktree list failed in ${wt}`);
 const main=trees[0].path;
 const f=run('git',['fetch','--quiet',remote.name],{cwd:wt});
 if(!ok(f))r.notes.push(`git fetch ${remote.name}: ${brief(f)}`);
 const pf=run('git',['fetch','--quiet',remote.name,`refs/pull/${number}/head`],{cwd:wt});
 let prHead=v.headRefOid;
 if(ok(pf)){const h=run('git',['rev-parse','FETCH_HEAD'],{cwd:wt}).stdout.trim();if(h)prHead=h;}
 const cmd=(cwd,...args)=>r.commands.push(`git -C ${q(cwd)} ${args.map(q).join(' ')}`);
 // The merge target: fast-forward only a clean, not diverged, not otherwise used checkout.
 const base=v.baseRefName,rref=`refs/remotes/${remote.name}/${base}`;
 const tip=run('git',['rev-parse','--verify','--quiet',rref],{cwd:wt}).stdout.trim();
 const holder=trees.find(t=>t.branch===`refs/heads/${base}`);
 const localBase=run('git',['rev-parse','--verify','--quiet',`refs/heads/${base}`],{cwd:wt}).stdout.trim();
 if(!tip)r.kept.push({target:base,reason:`${remote.name}/${base} was not fetched`});
 else if(!localBase)r.notes.push(`no local ${base}: ${remote.name}/${base} is ${tip.slice(0,12)}`);
 else if(localBase===tip)r.notes.push(`${base} is already ${tip.slice(0,12)}`);
 else if(run('git',['merge-base','--is-ancestor',localBase,tip],{cwd:wt}).status!==0)r.kept.push({target:base,reason:`local ${base} has commits not in ${remote.name}/${base} (diverged)`});
 else if(!holder)cmd(main,'fetch','.',`${rref}:refs/heads/${base}`);
 else{
  const others=trees.filter(t=>t!==holder).map(t=>real(t.path));
  const st0=run('git',['status','--porcelain'],{cwd:holder.path});
  // An untracked directory that holds only worktrees of this repository (e.g. .worktrees/) is not work of the checkout.
  const st=ok(st0)?{...st0,stdout:st0.stdout.split('\n').filter(l=>l&&!(l.startsWith('?? ')&&onlyWorktrees(path.join(holder.path,l.slice(3).replace(/\/$/,'')),others))).join('\n')}:st0;
  const users=processesIn(run,real(holder.path),others);
  if(!ok(st))r.kept.push({target:holder.path,reason:`status failed: ${brief(st)}`});
  else if(st.stdout.trim())r.kept.push({target:holder.path,reason:`${base} has uncommitted or untracked changes: not synced`});
  else{
   if(users===null)r.notes.push(`processes in ${holder.path} could not be checked: run the fast-forward only when no other work uses it`);
   else if(users.length)r.notes.push(`processes have their working directory in ${holder.path} (pid ${users.slice(0,5).join(', ')}): run the fast-forward only when they do not work on it`);
   cmd(holder.path,'merge','--ff-only',`${remote.name}/${base}`);
  }
 }
 // The PR's worktree: removed only when nothing of its own is left (references/post-merge.md).
 const me=trees.find(t=>real(t.path)===wt);
 const keep=reason=>r.kept.push({target:wt,reason});
 const have=ok(run('git',['cat-file','-e',`${prHead}^{commit}`],{cwd:wt}));
 if(!me)keep('not a worktree of this repository');
 else if(real(me.path)===real(main))keep('the main checkout is not removed');
 else if(me.branch!==`refs/heads/${v.headRefName}`)keep(`its branch ${me.branch??'(detached)'} is not the PR branch ${v.headRefName}`);
 else if(!have)keep(`the PR head ${String(prHead).slice(0,12)} could not be fetched`);
 else if(run('git',['merge-base','--is-ancestor',me.head,prHead],{cwd:wt}).status!==0)keep('it has commits not in the merged PR head');
 else{
  const st=run('git',['status','--porcelain','--ignored'],{cwd:wt});
  const nested=trees.filter(t=>t!==me).map(t=>real(t.path)).filter(p=>within(wt,p));
  if(!ok(st))keep(`status failed: ${brief(st)}`);
  else if(st.stdout.trim())keep(`uncommitted, untracked or ignored files: ${st.stdout.trim().split('\n').slice(0,5).join('; ')}`);
  else if(within(wt,real(process.cwd())))r.expected.push({target:wt,reason:'the session works inside it: kept (remove it later from another directory)'});
  else{
   const users=processesIn(run,wt,nested),docker=dockerUse(run,wt);
   if(users===null)keep('processes using it could not be checked (lsof)');
   else if(users.length)keep(`processes work inside it (pid ${users.slice(0,5).join(', ')})`);
   else if(docker)keep(`${docker}: follow references/post-merge.md (docker-cleanup-plan) first`);
   else{cmd(main,'worktree','remove',wt);cmd(main,'branch','-d',v.headRefName);}
  }
 }
 if(o.deleteRemoteBranch&&v.headRefName!==base)cmd(main,'push',remote.name,'--delete',v.headRefName);
 else r.notes.push(`the remote branch ${v.headRefName} is deleted only with a separate permission (--delete-remote-branch)`);
 r.notes.push('a PR of an integration branch: clean up its work branches by references/post-merge.md');
 r.ok=true;
 return r;
}

export function mergeReadyText(r){
 const l=[`merge-ready PR #${r.pr} (${r.repo}, remote ${r.remote}): ${r.ready?'ready':'NOT READY'}`];
 l.push(`- state ${r.state}, draft ${r.draft?'yes':'no'}, base ${r.base}, mergeable ${r.mergeable}, merge state ${r.mergeState}, auto-merge ${r.autoMerge?'on':'off'}`);
 l.push(`- HEAD ${r.heads.pr} (worktree ${r.heads.worktree===r.heads.pr?'=':r.heads.worktree}, remote ${r.heads.remote===r.heads.pr?'=':r.heads.remote})`);
 if(r.reviewed)l.push(`- reviewed: ${typeof r.reviewed==='string'?r.reviewed:`commits after the review: ${r.reviewed.commitsAfterReview.join(' | ')}`}`);
 l.push(`- required checks: ${r.checks.summary}`);
 l.push(`- review threads: ${r.threads.ok?`${r.threads.unresolved} unresolved of ${r.threads.total}`:r.threads.reason}`);
 const x=r.release;
 l.push(`- release/deploy: ${x.status} (workflows ${x.workflows}, recent commits ${x.commitsRead}${x.evidence.length?`; trace: ${x.evidence.join('; ')}`:''}${x.review.length?`; read: ${x.review.join(', ')}`:''}${x.unread.length?`; unread: ${x.unread.join('; ')}`:''})`);
 if(r.revocation.requested===false)l.push('- revocation search: not run (no recorded always-grant given)');
 else{
  l.push(`- revocation search: ${r.revocation.ok?`no revocation line after the grant (${r.revocation.hits} hit(s), ${r.revocation.read} read)`:r.revocation.reason}`);
  for(const t of r.revocation.prText??[])l.push(`  PR text: ${t.replace(/\s+/g,' ').slice(0,400)}`);
 }
 l.push(`- closing issues: ${r.closingIssues===null?'unknown':r.closingIssues.length?r.closingIssues.map(n=>`#${n}`).join(' '):'none'}`);
 for(const n of r.notes)l.push(`- note: ${n}`);
 for(const s of r.notReady)l.push(`NOT READY: ${s}`);
 l.push(`merge command (run it yourself only with the merge permission and after the checks above): ${r.mergeCommand}`);
 return l.join('\n');
}
export function postMergePlanText(r){
 const l=[`post-merge-plan PR #${r.pr}: ${r.state??''}`];
 for(const c of r.commands)l.push(`run: ${c}`);
 for(const k of r.expected)l.push(`kept (expected): ${k.target}: ${k.reason}`);
 for(const k of r.kept)l.push(`kept: ${k.target}: ${k.reason}`);
 for(const n of r.notes)l.push(`note: ${n}`);
 if(r.kept.length)l.push('handle the kept targets by references/post-merge.md');
 return l.join('\n');
}
