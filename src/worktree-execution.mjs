/** Current Host execution in the real worktree; no snapshot or provider launch. */
import {projectContext} from './project-context.mjs';
import fs from 'node:fs';import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
import {projectLocation} from './project-location.mjs';
import {editHookRegistered} from './project-assets.mjs';
import {hostSandboxGuidance} from './host-sandbox-guidance.mjs';
import {hostMaskedPaths} from './host-masked-paths.mjs';
import {localConfig,hasTestCommand} from './risk-check.mjs';
import {DELEGATION_HINT} from './session-request.mjs';
import {GIT_NULL_DEVICE,gitFailureMessage,gitPathOutput,DIFF_SUBMODULES} from './source-limits.mjs';
import {sectionsFor,sectionText,skillFile,ascCli,shellArg,commitChain,NO_CD_IN_CHAIN,TEST_PLACEHOLDER,TEST_PLACEHOLDER_NOTE,IMPLEMENTATION,WRITING,GUIDANCE_MAX_BYTES} from './guidance-section.mjs';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const gitEnvironment=()=>Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.toUpperCase().startsWith('GIT_')));
// These non-interactive commands have no stdin payload. Avoid an unnecessary
// stdin socket/pipe, which restricted Hosts can reject even after child success.
const gitMaxBuffer=16*1024*1024;
// A failure names the operation and its kind only: Git's stderr can quote repo-local config values and reaches the
// Agent (#1734). Labels are fixed text, never argv or stderr.
const gitRaw=(repo,args,encoding,label='Worktree Git operation failed')=>{
 const p=spawnSync('git',['-c',`core.hooksPath=${GIT_NULL_DEVICE}`,...args],{cwd:repo,stdio:['ignore','pipe','pipe'],env:gitEnvironment(),encoding,maxBuffer:gitMaxBuffer});
 if(p.error||p.status!==0)throw Error(gitFailureMessage(label,p));return p.stdout;
};
const git=(repo,...args)=>gitRaw(repo,args,'utf8').trim();
export function startWorktree(directory,paths=[]){
 let location;
 try{location=projectLocation(directory);}catch(error){throw mainCheckoutHint(directory,error);}
 const dirs=location.gitManaged&&process.env.CLAUDECODE==='1'?[mainCheckout(location.repo),location.repo]:[location.repo];
 return {...describeProject(location,paths,()=>dirs),hostSandbox:hostSandboxGuidance(dirs.filter(Boolean))};
}
// #2179: `start` on the main checkout names the exact worktree-create call, so the Agent does not look up its usage
// (--help, references/workspace.md) on the common path. The original message stays first; other errors pass unchanged.
const MAIN_CHECKOUT='Use a dedicated Git worktree, or explicitly select isolated-clone';
// Windows paths cannot contain a double quote, and JSON escaping would double every backslash in the shown path.
export const quotePath=(file,platform=process.platform)=>platform==='win32'?`"${file}"`:JSON.stringify(file);
export function mainCheckoutHint(directory,error){
 if(error?.message!==MAIN_CHECKOUT)return error;
 let repo,branch='';
 try{repo=fs.realpathSync.native(directory);}catch{return error;}
 try{branch=gitRaw(repo,['symbolic-ref','--quiet','--short','HEAD'],'utf8').trim();}catch{/* detached HEAD: no branch to suggest */}
 const base=branch&&!branch.startsWith('-')?branch:'<base>';
 return Object.assign(Error(`${MAIN_CHECKOUT}. Create one with the same CLI: worktree-create ${quotePath(repo)} <issue> <type> <slug> ${base} `+
  `(type: feature|fix|refactor|test|docs|chore; slug: lowercase letters, digits and hyphens; base: the revision to start from${branch?'; the current branch is shown, so confirm it is the intended start':''}). `+
  'It makes .worktrees/<YYYYMMDD_HHMMSS>-<issue>-<slug> on branch <type>/<issue>-<slug> and its output includes the start of that worktree. '+
  `Read ${skillFile('skills/asc/references/workspace.md')} first only if the project has its own naming rule, there is no Issue number, or worktree-create stops.`),{cause:error});
}
// Where the ASC guidance for these paths is (the sections the edit-time hook gives), not its text: a few hundred bytes,
// near the top so a cut output keeps it. Hosts without the hook read the sections from here.
// The headings and bytes are those of the file named by path (the project's shared copy when there is one).
// The rules for text people read (#2076) apply to documents: they are another file, named under writing.
// #2179: in Claude Code (CLAUDECODE=1 in the environment of its Bash tool) the edit-context hook gives these sections with
// the first change, so the pointer says so instead of the size: with path and bytes, 6 of 7 bench trials read the whole
// implementation.md (10-12 KB) right before the hook gave the same sections. path stays for the case the hook gave nothing.
// #2179 (real host, 3 of 3): CLAUDECODE=1 alone does not mean the hook is there. In a project installed with --no-edit-hook
// the guidance never came and the parent never read ifNotDelivered (the output kept saying the hook gives it), so the
// short form is printed only when the project's settings are seen to register the hook (editHookRegistered of
// src/project-assets.mjs, for the directories in dirs, and no user or managed settings turn hooks off); else, as in a Host
// without the hook, path and sections to read.
export const HOOK_DELIVERY='本文はASCの作業の中でコードをBashで読む操作か最初の変更の結果と一緒にhookが「ASCの案内」として届ける（Readツールで読んだ場合は最初の変更で届く）。先に読まない。届かなかった場合だけifNotDeliveredの節を読む';
export function startGuidance(paths,{env=process.env,dirs=[]}={}){
 const hook=env.CLAUDECODE==='1'&&editHookRegistered(typeof dirs==='function'?dirs():dirs,{env});
 const of=(relative,sections)=>{
  if(!sections.length)return null;
  const file=skillFile(relative);
  let markdown;try{markdown=fs.readFileSync(file,'utf8');}catch{return null;}
  // A section the hook gives in part (leads, #2179) is named whole here: a Host without the hook reads the whole section.
  const found=[...new Map(sections.map(s=>[s.heading,s])).values()].map(s=>[s.heading,sectionText(markdown,s.heading),s]).filter(([,t,s])=>t&&(Array.isArray(s.leads)||Buffer.byteLength(t)<=GUIDANCE_MAX_BYTES));
  return found.length?{path:file,sections:found.map(([h])=>h),...(hook?{}:{bytes:found.reduce((n,[,t])=>n+Buffer.byteLength(t),0)})}:null;
 };
 const all=sectionsFor(paths),main=of(IMPLEMENTATION,all.filter(s=>!s.file)),writing=of(WRITING,all.filter(s=>s.file===WRITING));
 const result=main?{...main,...(writing?{writing}:{})}:writing?{writing}:null;
 return result&&hook?{delivery:HOOK_DELIVERY,...result}:result;
}
// #2179: what start and worktree-create print of the guidance. Where the hook gives the sections (delivery), the path and
// the headings are one fallback string, ifNotDelivered, not a path and a list beside each other: with those (and the
// delivery line saying not to read them first), the parent still read implementation.md itself in 3 of 3 bench trials,
// right before the hook gave the same sections. A Host without the hook gets path and sections to read, as before.
const pointer=(g,where)=>`${where(g.path)}#${g.sections.join('、#')}`;
export function guidanceView(g,{where=p=>p,delivery=true}={}){
 if(!g?.delivery)return g;
 const fallback=[...(g.path&&g.sections?.length?[pointer(g,where)]:[]),...(g.writing?.path&&g.writing.sections?.length?[pointer(g.writing,where)]:[])];
 return {...(delivery?{delivery:g.delivery}:{}),ifNotDelivered:fallback.join(' / ')};
}
// #2179: the next ASC command after the change of a new worktree, exact (the CLI as the project runs it: its
// .agent-skill-chain/bin/asc.mjs when this package is that project's managed runtime), so the Agent does not look it up.
export function nextCommand(repo,base,{packageRoot=fileURLToPath(new URL('..',import.meta.url)),platform=process.platform,captured=false,claude=true,testDeclared,issue=null,skipped=null,delegated=false}={}){
 const cli=ascCli(packageRoot),q=x=>shellArg(x,platform);
 // #2179 (integration): commit and review in the parent's one Bash call; review-run runs risk-check, the test, the request
 // and the Reviewer itself, so neither risk-check nor the test is a turn of its own.
 // The git commands run after `cd` to the worktree: run from another checkout they would stage and commit there (astra H8).
 // && ends with review-run (its exit 0 includes open High/Medium). No --test-command/--no-test/--restart here (H3-H5).
 // Later commands name the worktree by its absolute path: a relative `cd .worktrees/*<slug>` failed in 2 of 3 measured
 // sessions (the cwd was already inside the worktree, so the glob matched nothing and the turn was lost).
 // #2179 (astra H7): no request file. review-run takes the request from the conversation's record (the prompt before this
 // worktree-create and the prompts after it); a file the parent wrote lacked a sentence in 2 of 3 measured sessions.
 // #2179 (x2179all, N=5): with the record, the command has no request argument at all. The line used to add
 // 「Issueがあれば--issue <N>を足す」; 5 of 5 parents did, gh was not there, and each lost 2 turns (about 65k tokens) on the
 // way back to this same command. The CLI holds the state of the work: the request is already in the record.
 // `captured` is the CLI's own judgement when it prints the line (requestCaptured of src/session-request.mjs, the reading
 // review-run does later): only a Host without a record (Codex, no record file), or a record whose prompt before the
 // worktree-create is not tied to this work (#2448), is shown --issue (the recorded Issue) or --request-file.
 // #2179 (astra A-H5, C-H2): review-run starts Claude Code as the Reviewer, so it is the next command only inside
 // Claude Code (`claude`: CLAUDECODE=1 where the CLI ran). Another Host gets its own route: risk-check, whose output names
 // the host-session launch of the Host in use.
 // #2179 (astra A-H3): no --base: review-run takes the base this worktree-create recorded.
 // #2179 (astra C-H1): the commit is part of a change request; a user who forbade commits is not overridden by this line.
 // #2179 (x2179h, x2179i): inside Claude Code one chain (commitChain) ended onto the edit's own Bash call: the test,
 // then the Host's own `git -C <wt> add -A && git -C <wt> commit -F <file>`, then the review (4 of 4 parents ran "edit +
 // test" and then "commit + review" in two turns while the commit came before the test in the printed command). The
 // commit is the Host's own Bash, which its rules and hooks judge; a commit inside the CLI passed no rule or hook at all
 // (#2326 M1). #2313 (real Host, headless, 4 of 4): Claude Code refused `cd <wt> && … git commit` (its own check of a
 // version-control command after `cd`), so the chain has no `cd`; #2326: each git names the worktree with -C, so it holds
 // from any shell directory (a subagent's shell returns to its start directory). Another Host keeps
 // `cd <wt> && git add -A && git commit` (no such check measured; Codex keeps no cwd between calls).
 // #2313: a project whose light-path.json at the base declares no testCommand gets the --test-command placeholder in the
 // chain now: review-run would stop for it after the edit and the parent would lose a turn. Not when the base cannot be read.
 const commit=`cd ${q(repo)} && git add -A && git commit -m '<msg>'`,rest='以後の`cd`もこの絶対pathで書き、`.worktrees/*`のglobを使わない）';
 if(testDeclared===undefined){const c=localConfig(repo,base);testDeclared=c?.invalid?true:hasTestCommand(c);}
 const test=testDeclared?'':TEST_PLACEHOLDER;
 // #2448: where the record gives no request and the worktree was made for an Issue, the line names that Issue itself.
 const known=Number.isSafeInteger(issue)&&issue>0;
 if(!claude)return `編集の後、変更がこのworktreeの今回の変更だけと確かめ（利用者がcommitを禁じていれば実行せず報告する）、1回のBashで: ${commit} && node ${q(cli)} risk-check ${q(repo)} --base ${q(base)}`+
  `（出力に従う：lightなら提出へ、normalなら出力が示す今のHostのhost-sessionで独立レビューを起動し、再確認まで省かない。${rest}`;
 return `編集と同じBashの末尾に続けて（Edit等で編集したなら次の1回のBashで）必ず: ${commitChain(cli,repo,{platform,args:`${captured?'':known?` --issue ${issue}`:" --request-file '<原文の絶対path>'"}${test}`})}`+
  `（${NO_CD_IN_CHAIN}。test→git commit（このworktreeの変更）→risk-check・独立レビューの順に走り、testが落ちればcommitせず落ちたtestを示す。testを先に別に走らせない。利用者がcommitを禁じていれば実行せず報告する。`+
  (test?TEST_PLACEHOLDER_NOTE:'')+
  (captured?`依頼の原文はこの命令が会話の記録から取り込む。fileに書かず、他の引数を足さない。`:`このworktreeでは会話の記録から依頼の原文を取り込めない（${skipped??'会話の記録が無いか読めない'}）。`+
   (delegated?`${DELEGATION_HINT}`:'')+
   (known?`元要求はこのworktreeのIssue #${issue} の本文として渡す。取り込まなかった発話がこの作業の依頼なら（見つけた問題を起票して直す依頼等）、その発話を一字も変えずに書いたworktreeの外のfileを--request-file <file>で--issue ${issue}に足す。Issueを読めない（ghが無い等）なら、--issueを外して利用者の依頼の原文のfileだけを渡す。`:'<原文の絶対path>は利用者の依頼の原文を一字も変えずに書いたworktreeの外のfile（取り込まなかった発話がこの作業の依頼なら、その発話を含めて）。元要求が本文を読めるIssueなら代わりに--issue <N>。'))+
  `出力に従い再確認まで省かない。${rest}`;
}
// The main checkout of the repository of a worktree (the directory holding its common Git directory), or null (a bare
// repository, a common directory not named .git, any failure): then the hook is not taken as registered.
function mainCheckout(repo){
 try{
  const common=gitPathOutput(gitRaw(repo,['rev-parse','--path-format=absolute','--git-common-dir'],'utf8'));
  return path.basename(common)==='.git'?path.dirname(common):null;
 }catch{return null;}
}
// The code graph is never made at start: a new worktree may have no dependencies or build results for the extractors.
// Where the project has its configuration, start names the query command, so a change can ask what a node is joined to
// before it is made. Only the file's presence is looked at; a project without it sees nothing.
const CODE_GRAPH_CONFIG='.agent-skill-chain/code-graph.json';
export function codeGraphGuidance(repo){
 try{if(!fs.statSync(path.join(repo,CODE_GRAPH_CONFIG)).isFile())return null;}catch{return null;}
 return `このprojectにはコードグラフの設定がある（作っていない）。変える前に node ${shellArg(ascCli())} code-graph query ${shellArg(repo)} <点のID> [--reverse] でつながりを問い合わせられる。読み方は ${skillFile(IMPLEMENTATION)} の「コードグラフに問い合わせるとき」`;
}
function describeProject({repo,gitManaged},paths,dirs=()=>gitManaged?[mainCheckout(repo),repo]:[repo]){
 const context=projectContext(repo,paths),guidance=startGuidance(paths,{dirs}),codeGraph=codeGraphGuidance(repo);
 if(!gitManaged)return {schema:'asc-project-start/v1',repo,head:null,gitManaged:false,...(guidance?{guidance}:{}),context,...(codeGraph?{codeGraph}:{}),execution:'current-host-directory',snapshot:false,providerLaunch:false,
  skill:fileURLToPath(new URL('../skills/asc/SKILL.md',import.meta.url)),
  obligations:['owner intent and permitted scope','project build and tests in this directory','independent context review of actual changes','complete without Git when no Git delivery is requested; Git setup only for explicitly requested commit-bound verification or PR delivery'],verified:false,deliveryAuthorized:false};
 return {schema:'asc-worktree/v1',repo,head:git(repo,'rev-parse','HEAD'),...(guidance?{guidance}:{}),context,...(codeGraph?{codeGraph}:{}),execution:'current-host-worktree',snapshot:false,providerLaunch:false,
  skill:fileURLToPath(new URL('../skills/asc/SKILL.md',import.meta.url)),
  obligations:['owner intent and permitted scope','project build and tests in this worktree','independent context review of actual diff, unless risk-check allows the light path','verified commit matches submitted PR and CI'],verified:false};
}
export function verifyWorktree(directory,base,ownerFile){
 const location=projectLocation(directory);
 if(location.gitManaged===false)throw Error('Git setup and dedicated worktree required for commit-bound verification');
 const repo=location.repo,owner=fs.realpathSync(ownerFile),rel=path.relative(repo,owner);
 if(!rel||(!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel)))throw Error('Owner contract must be outside worktree');
 const bytes=fs.readFileSync(owner),contract=JSON.parse(bytes);
 if(typeof contract.intent!=='string'||!contract.intent.trim()||!Array.isArray(contract.allowedPaths)||!contract.allowedPaths.length||contract.allowedPaths.some(p=>typeof p!=='string'||!p||path.isAbsolute(p)||p.split('/').some(s=>!s||s==='.'||s==='..'))||!Array.isArray(contract.commands)||!contract.commands.length||contract.commands.some(a=>!Array.isArray(a)||!a.length||!a[0]||a.some(v=>typeof v!=='string'||v.includes('\0'))))throw Error('Expected intent, exact allowedPaths and command argv arrays');
 // Every accepted changed path must be in allowedPaths below; select its nested and scoped rules too.
 const start=describeProject(location,contract.allowedPaths);
 const baseHead=gitRaw(repo,['rev-parse','--verify','--end-of-options',base+'^{commit}'],'utf8','Base is not a commit in this repository').trim();
 gitRaw(repo,['merge-base','--is-ancestor',baseHead,start.head],'utf8','Base is not an ancestor of HEAD');
 const permittedMasks=contract.hostMaskedPaths??[];
 if(!Array.isArray(permittedMasks)||permittedMasks.some(p=>typeof p!=='string'||!p||path.isAbsolute(p)||p.split('/').some(s=>!s||s==='.'||s==='..')||contract.allowedPaths.some(a=>a===p||a.startsWith(p+'/')||p.startsWith(a+'/')))||new Set(permittedMasks).size!==permittedMasks.length)throw Error('Expected exact owner hostMaskedPaths outside change scope');
 const masks=permittedMasks.length?hostMaskedPaths(repo):[],maskedNames=new Set(masks.filter(mask=>permittedMasks.includes(mask.path)).map(mask=>mask.path));
 const state=()=>{
  const entries=gitRaw(repo,['ls-files','-v','-z']).toString().split('\0').filter(Boolean);
  if(entries.some(e=>e[0]==='S'||e[0]===e[0].toLowerCase()))throw Error('Hidden index flags prevent verification of tracked source');
  if(permittedMasks.length&&JSON.stringify(hostMaskedPaths(repo))!==JSON.stringify(masks))throw Error('Host protection mounts changed during verification; result is invalid');
  const status=gitRaw(repo,['status','--porcelain=v1','-z','--untracked-files=all'],'utf8');
  return status.split('\0').filter(Boolean).filter(entry=>!(entry.startsWith('?? ')&&maskedNames.has(entry.slice(3)))).join('\0');
 };
 const initialState=state();
 if(initialState){
  const untracked=new Set(initialState.split('\0').filter(entry=>entry.startsWith('?? ')).map(entry=>entry.slice(3)));
  const unapproved=(permittedMasks.length?masks:untracked.size?hostMaskedPaths(repo):[]).filter(mask=>untracked.has(mask.path)&&!maskedNames.has(mask.path));
  if(unapproved.length){
   const error=Error('ASC_HOST_MASK_APPROVAL_REQUIRED: Untracked read-only null mounts '+JSON.stringify(unapproved.map(mask=>mask.path))+'. Source repair cannot resolve this. Owner must explicitly authorize exact hostMaskedPaths in the external verification contract; do not self-authorize, remove protection, or discard files. Other uncommitted changes still require inspection.');
   error.code='ASC_HOST_MASK_APPROVAL_REQUIRED';throw error;
  }
  throw Error('Commit intended changes before verification; preserve unrelated work separately');
 }
 const names=gitRaw(repo,['diff',DIFF_SUBMODULES,'--name-only','--no-renames','-z',baseHead,start.head]).toString().split('\0').filter(Boolean);
 const allowedNames=new Set(contract.allowedPaths);
 if(names.some(p=>!allowedNames.has(p)))throw Error('Changes exceed owner scope');
 // Owner-selected commands run in the current Host environment, unlike internal Git observations.
 const verificationEnvironment={...process.env},results=[];
 for(const argv of contract.commands){
  const began=performance.now(),p=spawnSync(argv[0],argv.slice(1),{cwd:repo,stdio:['ignore','pipe','pipe'],env:verificationEnvironment,encoding:'utf8',shell:false,maxBuffer:Infinity});
  results.push({argv,exit:p.status,seconds:(performance.now()-began)/1000,stdoutSha256:hash(p.stdout??''),stderrSha256:hash(p.stderr??''),...(p.error||p.status!==0?{error:p.error?.message??'Command failed',stdout:(p.stdout??'').slice(-4096),stderr:(p.stderr??'').slice(-4096)}:{})});
  if(git(repo,'rev-parse','HEAD')!==start.head||state())throw Error('Verification changed tracked source, HEAD or untracked outputs; result is invalid');
  if(hash(fs.readFileSync(owner))!==hash(bytes))throw Error('Owner contract changed during verification; result is invalid');
  // Git status cannot observe ignored/local rules; bind each command boundary too.
  if(projectContext(repo,contract.allowedPaths).digest!==start.context.digest)throw Error('Project context changed during verification; result is invalid');
  if(p.error||p.status!==0)break;
 }
 return {schema:'asc-worktree-verification/v1',execution:'current-host-worktree',repo,base:baseHead,head:start.head,contractSha256:hash(bytes),contextSha256:start.context.digest,intent:contract.intent,results,...(maskedNames.size?{hostMaskedPaths:[...maskedNames]}:{}),passed:results.length===contract.commands.length&&results.every(r=>r.exit===0&&!r.error),independentReview:'required',deliveryAuthorized:false};
}

// #2179: what worktree-create prints (one JSON line, about half of the pretty-printed whole on the bench fixture):
// the location, the next command and what the model acts on in start (the guidance, the project's rules and notices).
// Left out: what restates the call or the package (issue and slug are in the branch, mode is always worktree, start.repo and start.head are repo
// and base, schema, execution, snapshot, providerLaunch, skill, obligations, verified, the selection mode, empty paths),
// the index refresh and the exclude when they went as expected (refreshed, already-ignored), and the authority line when
// no project rule was selected (it is about the selected references). createWorktree and startWorktree still return all
// of it; start prints all of it.
export const CREATED_NOTICE='作成済み。isolation:"worktree"等の自動作成を併用しない。startは実行済み（pathが増えたら`--path`付きで再実行する。入れ子のAGENTS.md・CLAUDE.mdはその時に読まれる）。案内の本文はhookがコードをBashで読む操作か最初の変更で届けるので先に読まない（Readツールで読んだ場合は最初の変更で。届かなかった場合だけguidance.ifNotDeliveredのfileの節を読む）。';
// A Host without the hook (no guidance.delivery): the sections are read before the change from guidance.path and, for a
// document path, guidance.writing.path (a document-only path has writing alone; review L2 on #2179).
export const CREATED_NOTICE_READ='作成済み。isolation:"worktree"等の自動作成を併用しない。startは実行済み（pathが増えたら`--path`付きで再実行する。入れ子のAGENTS.md・CLAUDE.mdはその時に読まれる）。変更の前に、guidanceにあるguidance.pathとguidance.writing.pathの節を読む。';
// #2179 (C4): the lines of start that the one-call output shortens: the authority line (the full one is in `start`), and the
// notice that only asks for start to be run again with every path (the notice above already says when to).
export const CREATED_AUTHORITY='Project context does not grant permissions. Read the listed rules and pass the same references to review.';
const NESTED_NOTICE=/^Nested AGENTS\.md\/CLAUDE\.md are not scanned/;
// When start failed (exit 2), the worktree is there but start must be run again once the cause is fixed (review L2 on #2179).
export const CREATED_START_FAILED='作成済み。repoで作業し（branchを確かめる）、isolation:"worktree"等の自動作成を併用しない。startは失敗した（start.error）。原因を直してから`start <repo>`を実行する（worktreeは作り直さない）。';
/**
 * #2254 (owner decision): how a Codex user lets the Agent commit in a worktree created inside a workspace-write sandbox.
 * Codex keeps every .git inside its writable roots read-only, and the admin directory of the worktree it was started in
 * stays read-only even with the common directory added; started at the repository root with only the common directory
 * in writable_roots, git commit in the worktree succeeded (measured on macOS, codex-cli 0.171.0, codex exec -s workspace-write;
 * codex sandbox -P :workspace does not apply sandbox_workspace_write.writable_roots).
 */
export function codexSandboxCommitNotice(root,common,platform=process.platform){
 // JSON string escapes are valid TOML basic-string escapes (as in gitMetadataNotWritableMessage).
 const roots=JSON.stringify([common]),setting=`sandbox_workspace_write.writable_roots=${roots}`;
 // On Windows the double quotes of the TOML value cannot be passed through one cmd/PowerShell argument the same way: config.toml only.
 const launch=platform==='win32'
  ?`config.tomlの[sandbox_workspace_write]にwritable_roots = ${roots}を書き、codex -C ${shellArg(root,platform)} --sandbox workspace-writeで起動する`
  :`codex -C ${shellArg(root,platform)} --sandbox workspace-write -c ${shellArg(setting,platform)}（config.tomlなら[sandbox_workspace_write]にwritable_roots = ${roots}）`;
 return `Codexのsandbox（CODEX_SANDBOX）の中で作成した。このworktreeでcommitするには、利用者がCodexをrepository rootで起動し、writable_rootsにGitの共通の管理領域だけを加える：${launch}。`+
  'worktreeの中で起動したCodexはcommitできない（そのworktreeの管理領域が読取り専用のまま）。'+
  '加えると、Agentはこのcloneのrefs・hooks・config・すべてのworktreeとbranchの管理情報を書き換えられる。加えるかは利用者が決め、Agentは自分のsandboxを広げない。加えない場合のcommitは利用者がsandboxの外で行う。'+
  `独立レビューのhost-sessionは、実行ごとに利用者の承認を得てsandboxの外で実行する（${skillFile('skills/asc/references/workspace.md')}）。`;
}

// #2254: under a parent Codex sandbox (CODEX_SANDBOX) the output also says how the user lets the Agent commit there.
/**
 * (CodeRabbit 5th on cddaf73c3) worktree-create's view when the start of the work (recordOrigin) may not have been
 * recorded: the worktree is there (its path stays), the failure and the way on are said (originError), and no next
 * command is given (it takes the recorded base and request). `next`: a function, called only when the origin is recorded.
 */
export function createdWithOrigin(created,start,origin,next,{base,issue}){
 const view=createdView(created,start,start?.error||!origin?null:next());
 if(!origin)view.originError=`The start of this work (base ${base}, Issue ${issue}) could not be recorded in the Git directory of the worktree ${created.repo}: review-run would take another base and would not find the request, and the Stop hook would not know this worktree. No next command is given. Make that Git directory writable, remove this new worktree and its branch ${created.branch} (nothing is committed there yet), then run the same worktree-create again`;
 return view;
}
export function createdView(created,start,next,environment=process.env,platform=process.platform){
 const {indexStat,indexStatReason,worktreesExclude,worktreesExcludeFile,worktreesExcludeReason,repositoryRoot,gitCommonDir,...where}=created;delete where.issue;delete where.slug;delete where.mode;
 const c=start?.context;
 const view=start?.error?{error:start.error}:{
  // The delivery line is in the notice (CREATED_NOTICE); a Host without the hook gets path and sections to read.
  // #2179: ifNotDelivered holds the absolute path, as guidance.path does: the reference of a project's install is outside
  // the CLI's package (.agent-skill-chain/skills/, beside managed-runtime/), so a path from the package root did not hold.
  ...(start?.guidance?{guidance:start.guidance.delivery?guidanceView(start.guidance,{delivery:false}):{path:start.guidance.path,...(start.guidance.sections?{sections:start.guidance.sections}:{}),...(start.guidance.bytes?{bytes:start.guidance.bytes}:{}),...(start.guidance.writing?{writing:start.guidance.writing}:{})}}:{}),
  // The references by path: their sha256 and size are inside digest (the reviewer's start gives the same digest for the same files).
  ...(c?{context:{...(c.paths?.length?{paths:c.paths}:{}),...(c.manifest?{manifest:c.manifest}:{}),references:c.references.map(r=>r.path),digest:c.digest,
   ...(c.notices?.filter(n=>!NESTED_NOTICE.test(n)).length?{notices:c.notices.filter(n=>!NESTED_NOTICE.test(n))}:{}),...(c.references?.length?{authority:CREATED_AUTHORITY}:{})}}:{}),
  ...(start&&start.gitManaged===false?{gitManaged:false}:{}),
  ...(start?.codeGraph?{codeGraph:start.codeGraph}:{}),
  ...(start?.hostSandbox?{hostSandbox:start.hostSandbox}:{}),
 };
 return {...where,
  ...(indexStat&&indexStat!=='refreshed'?{indexStat,...(indexStatReason?{indexStatReason}:{})}:{}),
  ...(worktreesExclude&&worktreesExclude!=='already-ignored'?{worktreesExclude,...(worktreesExcludeFile&&worktreesExclude!=='added'?{worktreesExcludeFile}:{}),...(worktreesExcludeReason?{worktreesExcludeReason}:{})}:{}),
  notice:start?.error?CREATED_START_FAILED:start?.guidance&&!start.guidance.delivery?CREATED_NOTICE_READ:CREATED_NOTICE,
  ...(environment.CODEX_SANDBOX&&repositoryRoot&&gitCommonDir?{codexSandbox:codexSandboxCommitNotice(repositoryRoot,gitCommonDir,platform)}:{}),
  ...(next?{next}:{}),start:view};
}
