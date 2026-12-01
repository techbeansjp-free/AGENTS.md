import {spawnSync} from 'node:child_process';
import path from 'node:path';

/**
 * Optional Claude Code hook for the merge step (#1982). No model call, no extra model turn.
 * - PreToolUse (Bash): a `gh pr merge` is let through only when `--match-head-commit` equals the PR's current HEAD and
 *   the PR has no unresolved review thread (read page by page as in skills/asc/references/review.md). A merge whose
 *   target or flags cannot be read from the command text, and any failure to check, is denied. Nothing is ever
 *   allowed explicitly: the Host's own permission rules still decide every command this hook does not deny.
 * - PostToolUse (Bash): after a merged `gh pr merge`, the post-merge commands for this repository are added to the
 *   model's context (skills/asc/references/post-merge.md). The hook does not run them.
 * The hook never merges, pushes or deletes (#1965 design review H3). It is a guard against routine omissions, not a
 * security boundary: branch protection and the Host's permissions remain the boundary.
 */
const GH_TIMEOUT=8000,DEADLINE=20000,MAX_PAGES=20,MAX_DETAIL=300;
// Commands that run another command given as text or arguments. With one of these anywhere in a command that mentions
// a merge (heredoc bodies and piped input included), the merge cannot be read from the text.
const SHELLS=new Set(['bash','sh','zsh','dash','ksh','fish','csh','tcsh','eval','source','.','ssh','xargs','parallel','watch','script','env','command','exec','builtin','sudo','doas','nohup','time','timeout','nice','stdbuf','caffeinate','unbuffer','coproc','noglob','nocorrect','repeat','trap','find','fd','awk','perl','python','python3','ruby','node','deno','bun','osascript','make','npx','sg','su','chroot','flock','retry','entr','tmux','screen']);
// Commands that only read, print or record text. A merge spelled in their arguments is data, not a merge.
const TEXT_COMMANDS=new Set(['grep','egrep','fgrep','rg','ag','cat','echo','printf','head','tail','less','more','wc','sort','uniq','jq','sed','diff','ls','cd','pwd','test','[','true','false',':','git','touch','mkdir','tee','cut','tr','column','nl','basename','dirname','realpath','stat','file','date','sleep','which','type','read','export','local','declare','set','unset','return','exit','break','continue','shift','wait']);
// gh's own top-level commands. Any other first word may be a user alias or extension that runs a merge.
const GH_COMMANDS=new Set(['agent-task','alias','api','attestation','auth','browse','cache','co','codespace','completion','config','copilot','extension','gist','gpg-key','help','issue','label','org','pr','preview','project','release','repo','ruleset','run','search','secret','ssh-key','status','variable','workflow','accessibility','licenses']);
const MERGE_API=/(^|\/)pulls\/[^/\s]+\/merge\b|(^|\/)repos\/[^/\s]+\/[^/\s]+\/merges\b|mergePullRequest|enablePullRequestAutoMerge|enqueuePullRequest|mergeBranch|\/merge-upstream\b/;
// A merge mentioned in text once quotes and backslashes are taken out (`g\h pr merge`, `g""h pr merge`).
const mentionsMerge=(text)=>{const t=String(text).replace(/[\\'"]/g,'');return /\bgh\b[^\n;&|]*\bmerge\b/.test(t)||MERGE_API.test(t);};
const MERGE_VALUE_FLAGS=new Set(['-R','--repo','--match-head-commit','-t','--subject','-b','--body','-F','--body-file','-A','--author-email']);
const MERGE_BOOL_FLAGS=new Set(['-m','--merge','-s','--squash','-r','--rebase']);
const HTTP_CLIENTS=new Set(['curl','wget','http','https','xh','hub']);
const KEYWORDS=new Set(['do','then','else','elif','if','while','until','!','{','}']);
const NAME=/^[A-Za-z0-9_.-]{1,100}$/;

/**
 * Split a shell command into simple commands (words) without running anything. Quotes and escapes are honoured,
 * heredoc bodies and comments are skipped, and redirections are dropped. `dynamic` marks a word whose value comes from
 * an expansion ($VAR, $(...), backquotes, globs are not expanded here), so it cannot be read from the text.
 */
export function splitCommands(text){
 const segments=[],bodies=[];let words=[],redirects=[],word=null,dynamic=false,raw='',i=0,dropNext=false;const heredocs=[];
 // A redirection target is not an argument, but the shell still expands it: keep it apart for the substitution check.
 const endWord=()=>{if(word!==null){if(dropNext){dropNext=false;redirects.push({text:word,dynamic});}else words.push({text:word,dynamic});}word=null;dynamic=false;};
 const endSegment=()=>{endWord();if(words.length||redirects.length)segments.push({words,redirects,raw:raw.trim()});words=[];redirects=[];raw='';dropNext=false;};
 const add=(c)=>{word=(word??'')+c;};
 while(i<text.length){
  const c=text[i];
  if(c==='\\'){if(text[i+1]==='\n'){i+=2;continue;}add(text[i+1]??'');raw+=c+(text[i+1]??'');i+=2;continue;}
  if(c==="'"){const end=text.indexOf("'",i+1);const stop=end<0?text.length:end;word=(word??'')+text.slice(i+1,stop);raw+=text.slice(i,stop+1);i=stop+1;continue;}
  if(c==='"'){
   i++;raw+=c;word=word??'';
   while(i<text.length&&text[i]!=='"'){
    const d=text[i];
    if(d==='\\'&&i+1<text.length){word+=text[i+1];raw+=d+text[i+1];i+=2;continue;}
    if(d==='$'||d==='`')dynamic=true;
    word+=d;raw+=d;i++;
   }
   raw+='"';i++;continue;
  }
  if(c==='$'&&text[i+1]==='('){
   // Command substitution: keep it inside the word (as an unreadable value) instead of splitting the command.
   let depth=0,j=i+1;for(;j<text.length;j++){if(text[j]==='(')depth++;else if(text[j]===')'&&--depth===0)break;}
   dynamic=true;add(text.slice(i,j+1));raw+=text.slice(i,j+1);i=j+1;continue;
  }
  if(c==='`'){const j=text.indexOf('`',i+1),stop=j<0?text.length:j+1;dynamic=true;add(text.slice(i,stop));raw+=text.slice(i,stop);i=stop;continue;}
  if(c==='$'){dynamic=true;add(c);raw+=c;i++;continue;}
  if(c==='#'&&word===null){while(i<text.length&&text[i]!=='\n')i++;continue;}
  if(c==='\n'){
   endSegment();i++;
   // Skip each pending heredoc body up to its delimiter line.
   for(const h of heredocs.splice(0)){
    const from=i;let to=text.length;
    while(i<text.length){const nl=text.indexOf('\n',i),line=text.slice(i,nl<0?text.length:nl),at=i;i=nl<0?text.length:nl+1;if((h.strip?line.replace(/^\t+/,''):line)===h.delimiter){to=at;break;}}
    if(h.expands)bodies.push(text.slice(from,to));
   }
   continue;
  }
  if(c==='<'&&text[i+1]==='<'&&text[i+2]!=='<'){
   endWord();let j=i+2;const strip=text[j]==='-';if(strip)j++;while(text[j]===' '||text[j]==='\t')j++;
   let k=j;while(k<text.length&&!/[\s;&|<>()]/.test(text[k]))k++;
   heredocs.push({delimiter:text.slice(j,k).replace(/["'\\]/g,''),strip,expands:!/["'\\]/.test(text.slice(j,k))});raw+=text.slice(i,k);i=k;continue;
  }
  if(c==='<'||c==='>'){
   if(word!==null&&/^\d+$/.test(word)&&!dynamic){word=null;}
   endWord();if(text[i+1]==='('){dynamic=true;words.push({text:'<(...)',dynamic:true});}
   let j=i+1;while(j<text.length&&/[<>&|]/.test(text[j]))j++;raw+=text.slice(i,j);i=j;dropNext=true;continue;
  }
  if(c===';'||c==='&'||c==='|'||c==='('||c===')'||c==='{'&&word===null||c==='}'&&word===null){endSegment();i++;continue;}
  if(c===' '||c==='\t'||c==='\r'){endWord();raw+=c;i++;continue;}
  add(c);raw+=c;i++;
 }
 endSegment();
 // Bodies of unquoted heredocs: the shell runs the $(...) and backquotes in them.
 segments.expandedHeredocs=bodies;
 return segments;
}

function ghArgs(words){
 // Words after `gh`: the command path is the first positional words; global and per-command flags may come anywhere.
 const positional=[];
 for(let i=0;i<words.length;i++){const w=words[i].text;if(w.startsWith('-')){if(!w.includes('=')&&(w==='-R'||w==='--repo'||w==='--hostname'))i++;continue;}positional.push(w);if(positional.length===2)break;}
 return positional;
}

/**
 * Classify a Bash command for the merge guard.
 * Returns {kind:'none'} (not a merge), {kind:'deny', reason}, or {kind:'merge', pr, repo, sha} for a single plain
 * `gh pr merge` whose target and expected HEAD are literal.
 */
export function classifyCommand(command,depth=0){
 return classify(command,depth);
}

function substitutions(word){
 // The commands inside $(...) and backquotes of one word; each is classified like a command of its own.
 const out=[];let i=0;
 while(i<word.length){
  if(word[i]==='$'&&word[i+1]==='('){let depth=0,j=i+1;for(;j<word.length;j++){if(word[j]==='(')depth++;else if(word[j]===')'&&--depth===0)break;}out.push(word.slice(i+2,j));i=j+1;continue;}
  if(word[i]==='`'){const j=word.indexOf('`',i+1);out.push(word.slice(i+1,j<0?word.length:j));i=j<0?word.length:j+1;continue;}
  i++;
 }
 return out;
}

function classify(command,depth){
 // A substitution nested too deep to read is treated as a merge that cannot be checked.
 if(depth>8)return {kind:'deny',reason:'The command nests substitutions too deeply to check.'};
 const text=String(command??''),segments=splitCommands(text);
 const merges=[],anyMerge=mentionsMerge(text);
 if(segments.expandedHeredocs.some(body=>substitutions(body).some(inner=>classifyCommand(inner,depth+1).kind!=='none')))return {kind:'deny',reason:'A merge inside a command substitution in an unquoted heredoc cannot be checked. Quote the delimiter (<<\'EOF\') or run `gh pr merge` directly.'};
 for(const s of segments){
  // Assignments and shell keywords may alternate before the command (`! X=1 gh ...`, `if Y=2 gh ...`).
  const assignments=[];let k=0;
  for(let moved=true;moved;){
   moved=false;
   while(k<s.words.length&&/^[A-Za-z_][A-Za-z0-9_]*=/.test(s.words[k].text)){assignments.push(s.words[k]);k++;moved=true;}
   while(k<s.words.length&&!s.words[k].dynamic&&KEYWORDS.has(s.words[k].text)){k++;moved=true;}
  }
  if([...s.words,...s.redirects].some(w=>w.dynamic&&/\$\(|`/.test(w.text)&&substitutions(w.text).some(inner=>classifyCommand(inner,depth+1).kind!=='none')))return {kind:'deny',reason:'A merge inside a command substitution ($(...) or backquotes) cannot be checked. Run `gh pr merge` directly as its own Bash command.'};
  const rest=s.words.slice(k);if(!rest.length)continue;
  const first=path.basename(rest[0].text),texts=rest.map(w=>w.text),segMerge=mentionsMerge(s.raw);
  if(rest[0].dynamic&&(segMerge||/\bmerge\b/.test(s.raw)))return {kind:'deny',reason:'The command name is an expansion, so a merge in it cannot be checked. Write `gh pr merge` literally.'};
  if(SHELLS.has(first)){if(segMerge||anyMerge)return {kind:'deny',reason:`A merge run through \`${first}\` cannot be checked. Run \`gh pr merge <PR> --merge --match-head-commit <full HEAD>\` directly as its own Bash command.`};continue;}
  if(first!=='gh'){
   if(HTTP_CLIENTS.has(first)&&texts.some(t=>MERGE_API.test(t)))return {kind:'deny',reason:'Merging through the GitHub API is not checked. Use `gh pr merge <PR> --merge --match-head-commit <full HEAD>`.'};
   if(segMerge&&!TEXT_COMMANDS.has(first))return {kind:'deny',reason:`\`${first}\` with a merge in its arguments cannot be checked. Run \`gh pr merge\` directly as its own Bash command.`};
   continue;
  }
  const ghWords=rest.slice(1),[top,sub]=ghArgs(ghWords);
  if(ghWords.some(w=>w.dynamic&&(w.text===top||w.text===sub)))return {kind:'deny',reason:'The gh command is written with an expansion ($VAR), so the check cannot tell whether it merges. Write it literally.'};
  if(top==='api'){
   if(texts.some(t=>MERGE_API.test(t)))return {kind:'deny',reason:'Merging (or reading the merge endpoint) through `gh api` is not checked. Use `gh pr merge <PR> --merge --match-head-commit <full HEAD>`; to see whether a PR is merged, use `gh pr view <PR> --json state,mergedAt`.'};
   if((sub==='graphql'||texts.includes('graphql'))&&(rest.some(w=>w.dynamic)||texts.some(t=>/(^|=)@/.test(t)||t.startsWith('--input'))))return {kind:'deny',reason:'A GraphQL request read from a file cannot be checked for a merge. Write the query inline.'};
   continue;
  }
  if(top===undefined||!GH_COMMANDS.has(top)||top==='alias'){if(/\bmerge\b/.test(s.raw))return {kind:'deny',reason:'A gh alias or extension that mentions merge cannot be checked. Use `gh pr merge` itself.'};continue;}
  if(top==='pr'&&sub==='merge')merges.push({segment:s,assignments,rest});
  else if(assignments.length&&segMerge)return {kind:'deny',reason:'Do not put environment variables before a gh command that mentions merge.'};
 }
 if(!merges.length)return {kind:'none'};
 if(segments.length!==1||merges.length!==1)return {kind:'deny',reason:'Run `gh pr merge` alone as its own Bash command (no `&&`, `;`, `|`, subshell or other command), so the check applies to exactly that merge.'};
 const {assignments,rest}=merges[0];
 if(assignments.length)return {kind:'deny',reason:'Do not put environment variables before `gh pr merge`; they can change the repository or account the check does not see.'};
 if(rest.some(w=>w.dynamic))return {kind:'deny',reason:'Write the PR and `--match-head-commit` as literal values (no $VAR, $(...) or backquotes), so the check reads the same values gh will use.'};
 let pr,repo,sha,disableAuto=false;const positional=[];
 const words=rest.slice(1).map(w=>w.text);
 for(let i=0;i<words.length;i++){
  let w=words[i],value;
  if(w.startsWith('--')&&w.includes('=')){[w,value]=[w.slice(0,w.indexOf('=')),w.slice(w.indexOf('=')+1)];}
  if(w==='--admin')return {kind:'deny',reason:'Do not bypass branch protection with --admin. Resolve the blocking condition by normal means or report it.'};
  if(w==='--auto')return {kind:'deny',reason:'Auto-merge merges later, after this check. Merge when the required checks have passed, with `--match-head-commit <full HEAD>`.'};
  if((w==='--disable-auto'||w==='--help'||w==='-h')&&value===undefined){disableAuto=true;continue;}
  if(w==='-d'||w==='--delete-branch'||/^-[msr]*d[msrd]*$/.test(w))return {kind:'deny',reason:'Do not use -d/--delete-branch: it also deletes the remote branch, which needs its own permission. Merge without it, then clean up per skills/asc/references/post-merge.md.'};
  if(MERGE_VALUE_FLAGS.has(w)){if(value===undefined){value=words[++i];if(value===undefined)return {kind:'deny',reason:`${w} needs a value.`};}if(w==='-R'||w==='--repo')repo=value;if(w==='--match-head-commit')sha=value;continue;}
  if(MERGE_BOOL_FLAGS.has(w)&&value===undefined)continue;
  if(/^-[msr]{2,}$/.test(w)&&value===undefined)continue;
  if(w.startsWith('-'))return {kind:'deny',reason:`Unknown flag ${w} for gh pr merge; the check cannot tell what it does.`};
  positional.push(w);
 }
 positional.splice(0,2); // the command path: pr merge
 if(positional.length!==1)return {kind:'deny',reason:'Name exactly one PR (number or URL): `gh pr merge <PR> --merge --match-head-commit <full HEAD>`.'};
 pr=positional[0];
 if(disableAuto)return {kind:'none'};
 if(!/^(\d+|https:\/\/[^\s]+\/pull\/\d+)$/.test(pr))return {kind:'deny',reason:'Name the PR by number or URL, not by branch.'};
 if(repo!==undefined&&!/^([A-Za-z0-9.-]+\/)?[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo))return {kind:'deny',reason:`Unexpected --repo value ${repo.slice(0,100)}.`};
 if(!sha)return {kind:'deny',reason:'Merge with `--match-head-commit <confirmed full HEAD>` after the pre-merge check in skills/asc/references/review.md.'};
 if(!/^[0-9a-fA-F]{40}$/.test(sha))return {kind:'deny',reason:'--match-head-commit must be the full 40-character HEAD commit of the PR.'};
 return {kind:'merge',pr,repo,sha:sha.toLowerCase()};
}

function redact(text){
 return String(text??'').replace(/\b(gh[opsur]_[A-Za-z0-9_]{10,}|github_pat_[A-Za-z0-9_]{10,})/g,'[redacted]').replace(/(authorization:|token[=:])\s*\S+/gi,'$1 [redacted]').replace(/\s+/g,' ').trim().slice(0,MAX_DETAIL);
}

function makeGh(cwd,deadline){
 return (args)=>{
  const left=deadline-Date.now();if(left<=0)throw Error('the check ran out of time');
  const r=spawnSync('gh',args,{cwd,encoding:'utf8',timeout:Math.min(GH_TIMEOUT,left),maxBuffer:8*1024*1024,env:{...process.env,GH_PROMPT_DISABLED:'1',GH_NO_UPDATE_NOTIFIER:'1',NO_COLOR:'1'}});
  if(r.error)throw Error(r.error.code==='ETIMEDOUT'?'gh timed out':`gh could not run (${r.error.code??'error'})`);
  if(r.status!==0)throw Error(`gh ${args.slice(0,2).join(' ')} failed: ${redact(r.stderr)||`exit ${r.status}`}`);
  try{return JSON.parse(r.stdout);}catch{throw Error(`gh ${args.slice(0,2).join(' ')} returned unreadable output`);}
 };
}

function viewPr(gh,{pr,repo},fields){
 const v=gh(['pr','view',pr,...(repo?['--repo',repo]:[]),'--json',fields]);
 const m=/^https:\/\/([^/]+)\/([^/]+)\/([^/]+)\/pull\/(\d+)$/.exec(v?.url??'');
 if(!m||!NAME.test(m[2])||!NAME.test(m[3]))throw Error('gh pr view did not return the PR URL');
 return {...v,host:m[1],owner:m[2],name:m[3],number:Number(m[4])};
}

/** Count unresolved review threads, reading every page; any gap throws (review.md: no gap may count as zero). */
export function unresolvedThreads(gh,{host,owner,name,number}){
 let after=null,seen=0,unresolved=0,total=null;
 for(let page=0;page<MAX_PAGES;page++){
  const query=`{repository(owner:"${owner}",name:"${name}"){pullRequest(number:${number}){reviewThreads(first:100${after?`,after:"${after}"`:''}){totalCount,pageInfo{hasNextPage,endCursor},nodes{id,isResolved}}}}}`;
  const r=gh(['api','graphql',...(host!=='github.com'?['--hostname',host]:[]),'-f',`query=${query}`]);
  const t=r?.data?.repository?.pullRequest?.reviewThreads;
  if(!t||!Array.isArray(t.nodes)||typeof t.totalCount!=='number')throw Error('the review threads could not be read');
  total=t.totalCount;seen+=t.nodes.length;unresolved+=t.nodes.filter(n=>n?.isResolved!==true).length;
  if(!t.pageInfo?.hasNextPage)break;
  after=t.pageInfo.endCursor;if(typeof after!=='string'||!/^[A-Za-z0-9+/=_-]+$/.test(after))throw Error('the next page of review threads could not be read');
 }
 if(seen<total)throw Error(`only ${seen} of ${total} review threads could be read`);
 return unresolved;
}

/** PreToolUse: returns a deny reason, or null to leave the decision to the Host. */
export function checkMerge(input,{now=Date.now}={}){
 if(input?.tool_name!=='Bash')return null;
 const c=classifyCommand(input?.tool_input?.command);
 if(c.kind==='none')return null;
 if(c.kind==='deny')return c.reason;
 const cwd=typeof input.cwd==='string'&&path.isAbsolute(input.cwd)?input.cwd:process.cwd();
 try{
  const gh=makeGh(cwd,now()+DEADLINE);
  const v=viewPr(gh,c,'number,url,state,headRefOid');
  if(v.state!=='OPEN')return `PR #${v.number} is ${String(v.state).slice(0,20)}, not open.`;
  if(String(v.headRefOid).toLowerCase()!==c.sha)return `--match-head-commit ${c.sha} is not the current HEAD of PR #${v.number} (${String(v.headRefOid).slice(0,40)}). Re-check CI, review and threads for the current HEAD before merging.`;
  const n=unresolvedThreads(gh,v);
  if(n>0)return `PR #${v.number} has ${n} unresolved review thread(s). Address or resolve them first (skills/asc/references/review.md).`;
  return null;
 }catch(error){
  return `The pre-merge check could not finish (${redact(error?.message??error)}), so the merge is held. Retry, or check by hand per skills/asc/references/review.md and report.`;
 }
}

function gitLines(cwd,args){
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_')));
 const r=spawnSync('git',['--no-optional-locks','-C',cwd,...args],{encoding:'utf8',timeout:5000,env});
 if(r.status!==0)throw Error('git failed');return r.stdout;
}

const q=(s)=>/^[A-Za-z0-9_./:@%+=-]+$/.test(s)?s:`'${String(s).replace(/'/g,`'\\''`)}'`;

/** PostToolUse: returns the post-merge context text, or null when the command was not a merge. */
export function postMergeContext(input,{now=Date.now}={}){
 if(input?.tool_name!=='Bash')return null;
 const c=classifyCommand(input?.tool_input?.command);
 if(c.kind!=='merge')return null;
 const cwd=typeof input.cwd==='string'&&path.isAbsolute(input.cwd)?input.cwd:process.cwd();
 let v;
 try{v=viewPr(makeGh(cwd,now()+DEADLINE),c,'number,url,state,baseRefName,headRefName,headRefOid,isCrossRepository');}
 catch(error){return `ASC post-merge: the merge state could not be read (${redact(error?.message??error)}). Confirm it with \`gh pr view ${c.pr} --json state\`, then do the post-merge sync and cleanup in skills/asc/references/post-merge.md.`;}
 if(v.state!=='MERGED')return null;
 const base=String(v.baseRefName),head=String(v.headRefName),prHead=String(v.headRefOid??'').toLowerCase();
 let remote=null,baseWt=null,headWt=null,mainWt=null,listed=false,localHead=null,contained=false;
 const esc=(x)=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 // A branch of the same name from a fork, or a branch named like the base, is not this PR's work: leave it alone.
 const own=v.isCrossRepository===false&&head!==base;
 try{
  const remotes=gitLines(cwd,['remote','-v']).split('\n').map(l=>l.split(/\s+/)).filter(p=>p.length>=2);
  const hit=remotes.find(([,url])=>new RegExp(`[/:]${esc(v.owner)}/${esc(v.name)}(\\.git)?$`,'i').test(url));if(hit)remote=hit[0];
  let current=null;
  for(const line of gitLines(cwd,['worktree','list','--porcelain']).split('\n')){
   if(line.startsWith('worktree ')){current=line.slice(9);mainWt??=current;}
   else if(line===`branch refs/heads/${base}`)baseWt=current;
   else if(own&&line===`branch refs/heads/${head}`)headWt=current;
  }
  listed=true;
  if(own){
   localHead=gitLines(cwd,['for-each-ref','--format=%(objectname)',`refs/heads/${head}`]).trim()||null;
   // The local branch is this PR's work only if every commit on it is in the merged PR head.
   if(localHead&&/^[0-9a-f]{40}$/.test(prHead))contained=localHead===prHead||spawnSync('git',['--no-optional-locks','-C',cwd,'merge-base','--is-ancestor',localHead,prHead],{timeout:5000,env:Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_')))}).status===0;
  }
 }catch{/* listed as unknown below */}
 const r=remote??'<remote of '+v.owner+'/'+v.name+'>';
 const lines=[`ASC post-merge: PR #${v.number} (${head} -> ${base}) is merged. Do the sync and cleanup now (skills/asc/references/post-merge.md); this hook does not run them. Keep anything the checks there say to keep.`];
 if(!remote)lines.push(`No local remote points at ${v.owner}/${v.name}; confirm the remote before the commands below.`);
 if(baseWt)lines.push(`1. Sync: if ${baseWt} is clean and not in use, \`git -C ${q(baseWt)} fetch ${q(r)} ${q(base)}\` then \`git -C ${q(baseWt)} merge --ff-only ${q(`${r}/${base}`)}\`.`);
 else lines.push(`1. Sync: no local worktree has ${base} checked out; \`git -C ${q(cwd)} fetch ${q(r)} ${q(base)}\` and report the remote ref (do not update unrelated branches).`);
 if(!own)lines.push(`2-3. The PR head ${head} is from another repository or has the base's name, so a local ${head} is not this PR's work. Do not remove or delete it on this PR's account.`);
 else if(!listed)lines.push(`2. The worktrees could not be listed; find the one for ${head} with \`git worktree list\` and check it per post-merge.md before removing it.`);
 else if(localHead&&!contained)lines.push(`2-3. The local ${head} has commits that are not in the merged PR head ${prHead.slice(0,12)} (or that head is not fetched: \`git fetch ${q(r)} refs/pull/${v.number}/head\`). Keep the worktree and branch until that is checked (post-merge.md).`);
 else{
  if(headWt){
   const from=mainWt&&mainWt!==headWt?mainWt:baseWt&&baseWt!==headWt?baseWt:null;
   const checks='after checking it has no uncommitted, untracked, ignored or unpushed work, no running agent or process, and removing its Docker resources first if it used any (docker-cleanup-plan, post-merge.md)';
   lines.push(from?`2. Remove the worktree ${checks}: \`git -C ${q(from)} worktree remove ${q(headWt)}\` (no --force).`:`2. Remove the worktree ${headWt} from another worktree with plain \`git worktree remove\`, ${checks}.`);
   if(input.cwd&&(input.cwd===headWt||input.cwd.startsWith(headWt+path.sep)))lines.push(`   The current directory is inside that worktree; leave it first.`);
  } else lines.push(`2. No worktree has ${head} checked out; nothing to remove.`);
  if(localHead)lines.push(`3. Delete the local branch when its work is saved: \`git -C ${q(mainWt??baseWt??cwd)} branch -d ${q(head)}\` (not -D). Deleting the remote branch needs its own permission.`);
 }
 return lines.join('\n');
}

/** Hook entry: one JSON object from stdin -> the Host's hook JSON on stdout (or nothing). */
export function mergeGuardHook(text,options){
 let input;
 try{input=JSON.parse(text);}catch{input=null;}
 if(!input||typeof input!=='object')return {hookSpecificOutput:{hookEventName:'PreToolUse',permissionDecision:'deny',permissionDecisionReason:'ASC merge-guard: the hook input could not be read, so the command is held. Retry the command.'}};
 if(input.hook_event_name==='PostToolUse'){
  const context=postMergeContext(input,options);
  return context?{hookSpecificOutput:{hookEventName:'PostToolUse',additionalContext:context}}:null;
 }
 if(input.hook_event_name!=='PreToolUse')return null;
 const reason=checkMerge(input,options);
 return reason?{hookSpecificOutput:{hookEventName:'PreToolUse',permissionDecision:'deny',permissionDecisionReason:`ASC merge-guard: ${reason}`}}:null;
}
