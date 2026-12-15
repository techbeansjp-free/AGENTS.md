import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import {riskAuthorization,diffFiles,authorizationPaths} from './authz-guidance.mjs';
import {DOCS,changesAuthorization,insideAuthorization,changesVisibility,accessReasons,requiredReviewReasons,changedLineNumbers,enclosingOf} from './authz-line.mjs';
import path from 'node:path';
import {skillFile,ascCli,shellArg} from './guidance-section.mjs';
import {ISOLATED_GIT_ARGS,isolatedGitEnv} from './source-limits.mjs';

/**
 * Light path gate (#2116). A small low-risk change may skip independent review only when this deterministic,
 * fail-closed gate says `light`; the Agent can only escalate to `normal`. Read-only except for running the
 * project's declared testCommand. The config is read from the BASE commit, so a change cannot change its own gate.
 * The output is not a review and not a merge permission.
 */
const rx=(category,...patterns)=>patterns.map(p=>({category,pattern:new RegExp(p,'i')}));
// #2179: the short terms whose match anywhere in the path hit other words: lock in clock and block, api in capital, acl
// in oracle, auth in author, access in accessibility, member in remember, store in storefront. The term is still
// looked for anywhere in the path, in any case (ACLs, APIv2, restapiclient, useraclcache: review M1, where a match on
// the split words of the path lost them); only the words named here are taken out first, and only as whole words: in
// lower case, Capitalized or in CAPITALS, not continued by letters of the same word (oracle, wallClock, AUTHORS; not
// the `oracle` of vendoraclentry, the `clock` of asynclock, the `rapid` of userapidocs, or AUTHORIZATION).
// `pattern` keeps `test` and `source`, like a RegExp.
const whole=w=>`(?<![A-Za-z])${w}(?![a-z])|(?<![A-Z])${w[0].toUpperCase()}${w.slice(1)}(?![a-z])|(?<![A-Za-z])${w.toUpperCase()}(?![A-Za-z])`;
const sx=(category,term,...not)=>{const out=new RegExp(not.map(w=>w instanceof RegExp?w.source:whole(w)).join('|'),'g'),find=new RegExp(term,'i');return {category,pattern:{source:`${term} (anywhere, without ${not.map(w=>w instanceof RegExp?w.source:w).join(' ')})`,test:p=>find.test(String(p).replace(out,'/'))}};};
// A name that ends in db after a letter (mongodb, userDb, UserDB). Not a debugger (adb, pdb, gdb, lldb), and not a
// name of hexadecimal digits with a digit in it (a hash: 7c9edb.json).
const DB_NAME={source:'db (end of a name)',test:p=>(String(p).match(/[A-Za-z0-9]+/g)??[]).some(t=>/[a-z]db$/i.test(t)&&!/^(?:adb|pdb|ipdb|gdb|lldb|jdb)$/i.test(t)&&!(/^[0-9a-f]+$/i.test(t)&&/\d/.test(t)))};
export const PROTECTED=[
 ...rx('auth/permission/secret/billing/personal data','login','session','permission','rbac','role','secret','credential','token','password','crypt','billing','payment','invoice','pii','privacy','personal','authz','authori[sz]','polic(y|ies)','guard','privilege','grant','owner','tenant','visib','entitle','admin','sharing','allowlist','denylist','blocklist'),
 sx('auth/permission/secret/billing/personal data','auth','author(?:s|ed|ing|ship)?','coauthor(?:s|ed|ing|ship)?'),
 sx('auth/permission/secret/billing/personal data','acl','oracles?','miracles?','obstacles?','spectacles?','tentacles?'),
 sx('auth/permission/secret/billing/personal data','access','accessib(?:le|ly|ility)','inaccessib(?:le|ly|ility)'),
 sx('auth/permission/secret/billing/personal data','member','remember(?:s|ed|ing)?','dismember(?:s|ed|ing)?'),
 ...rx('schema/migration/persistence','migrat','schema','\\.sql$','prisma','(^|/)db/','database','repositor','persist','model'),
 // #2179: src/store.mjs and src/db.mjs changed the stored form on the light path. Review M5: a shop front, a restore
 // and the App Store before another word (AppStoreBadge, app-store-link) are no stored data; a name that ends there
 // (appStore.ts, the store of an app) is still one.
 sx('schema/migration/persistence','stor(?:e|age)','storefronts?','restor(?:e|es|ed|er)',/(?<![A-Za-z])(?:[Aa]pp|[Pp]lay)[-_]?[Ss]tore(?=[A-Z][a-z]|[-_][A-Za-z])/),
 // db by its separators, not by the words of the path: digits split a word there, and a hash name (db1e623d-1.md) is no database.
 ...rx('schema/migration/persistence','(^|[^a-z0-9])(dbs?|dao)([^a-z0-9]|$)'),
 {category:'schema/migration/persistence',pattern:DB_NAME},
 ...rx('public API/wire format','openapi','swagger','\\.proto$','graphql','route','endpoint','contract','(^|/)public/'),
 sx('public API/wire format','api','capital(?:s|ize|izes|ized|ization)?','rapid(?:ly)?','therapi(?:st|sts|es)'),
 sx('dependencies/lockfiles','lock','clocks?','blocks?','blocked','blocker','blocking','blockquotes?','unblock(?:s|ed)?','flocks?'),
 ...rx('dependencies/lockfiles','(^|/)package\\.json$','(^|/)Gemfile','(^|/)go\\.(mod|sum)$','(^|/)Cargo\\.toml$','(^|/)pyproject\\.toml$','(^|/)requirements[^/]*\\.txt$','(^|/)composer\\.json$','\\.csproj$','(^|/)pom\\.xml$','(^|/)build\\.gradle','(^|/)setup\\.py$','(^|/)setup\\.cfg$','(^|/)Pipfile','pnpm-workspace','(^|/)deno\\.jsonc?$','(^|/)mix\\.exs$','(^|/)CMakeLists\\.txt$','(^|/)Package\\.swift$','(^|/)Podfile','(^|/)\\.nvmrc$','(^|/)\\.node-version$','(^|/)\\.tool-versions$','(^|/)\\.python-version$','renovate\\.json','dependabot'),
 ...rx('CI/build/deploy/release','^\\.github/','\\.gitlab-ci','^\\.circleci/','Jenkinsfile','Dockerfile','docker-compose','(^|/)Makefile','\\.tf$','(^|/)(k8s|helm|deploy|release|infra)/','\\.config\\.[cm]?[jt]s$','tsconfig','(vite|webpack|rollup|babel|eslint)','\\.npmrc','(^|/)vercel\\.json$','(^|/)netlify\\.toml$','(^|/)fly\\.toml$','(^|/)Procfile','(^|/)wrangler\\.toml$','(^|/)serverless\\.ya?ml$','(^|/)app\\.ya?ml$','\\.platform\\.app'),
 ...rx('hooks/permissions','^\\.claude/','^\\.codex/','^\\.husky/','\\.githooks','settings\\.json$','\\.env','(^|/)CODEOWNERS$','(^|/)\\.gitattributes$'),
 ...rx('agent instruction files','(^|/)AGENTS\\.md$','(^|/)CLAUDE\\.md$','(^|/)GEMINI\\.md$','(^|/)skills/','^\\.agents/','^\\.agent-skill-chain/','^\\.cursor/','\\.mdc$','\\.windsurfrules','\\.clinerules','\\.github/copilot-instructions','(^|/)\\.gemini/')
];
// TEST_FILE exempts lines from the size limit, so it stays narrow (test directories and test-named files only).
// TEST_INFRA is wider (FooTest.java, _spec.rb, conftest.py, helpers, setup files) and is used only to catch the
// weakening of tests, never to exempt lines: a production file named like this still counts in full.
const TEST_FILE=[/(^|\/)(tests?|__tests__|spec|specs)\//i,/(^|\/)test_[^/]+$|_test\.[^/]+$|\.(test|spec)\.[^/]+$/i];
const TEST_INFRA=[...TEST_FILE,/(^|\/)[^/]*(Test|Tests|Spec)\.[^/]+$|_spec\.[^/]+$|(^|\/)conftest\.py$|(^|\/)(test|spec)_?helper|(^|\/)setup(Tests)?\.[cm]?[jt]s$/];
const TEST_DECL=/\b(?:it|test|describe|context)\s*\(|\bdef test_|\bfunc Test|@Test\b|#\[test\]/;
const SKIP=/\b(?:it|test|describe|context)\.(?:skip|todo)\b|\bx(?:it|describe|test)\s*\(|@pytest\.mark\.(?:skip|xfail)|\bt\.Skip(?:Now|f)?\(|@(?:Disabled|Ignore)\b|\bskip\s*\(|#\[ignore\b|\bx(?:it|describe|context)\s+['"]|^\s*(?:skip|pending)\s+['"]|\bf(?:it|describe)\s*\(|\.fixme\s*\(|\[Ignore\b|\bSkip\s*=\s*"|\bskip\s*:(?!\s*false\b)|\btodo\s*:(?!\s*false\b)|\.only\b|\bskipIf\b|\bskipUnless\b|@unittest\.skip|\bpending\s*\(/;
export const CONFIG_FILE='.agent-skill-chain/light-path.json';
const DEPLOY=/\b(deploy\w*|release\w*|publish\w*|gh-pages|actions-gh-pages|pages-deploy|rsync|s3 sync|wrangler|vercel|netlify|flyctl|semantic-release|helm upgrade|kubectl apply|terraform apply|docker push|twine upload|cargo publish|gem push|npm publish|gh release)\b/i;
const posInt=(v,d)=>Number.isInteger(v)&&v>0?v:d;
const isTest=p=>TEST_FILE.some(r=>r.test(p)),isTestInfra=p=>TEST_INFRA.some(r=>r.test(p));
/** #2265: the files counted against maxFiles. Test files (the same narrow isTest as the line limit) are not counted:
 * adding tests must not by itself send a small change to the review. Every file is still checked one by one below
 * (status, mode, protected path, test weakening), and the testCommand still has to pass. A document is always counted,
 * also under a test or spec directory (specs/001-x/spec.md): no testCommand checks it, and a spec that drifts from the
 * code is what the review catches. */
export const countedFiles=files=>files.filter(f=>!isTest(f.path)||DOCS.test(f.path));
// Comment lines are not declarations: `// test('a')` must not stand in for a removed test.
const decls=lines=>(lines??[]).filter(l=>!/^\s*(?:\/\/|#(?!\[)|\*|\/\*)/.test(l)&&TEST_DECL.test(l)).length;
// Whole-file counts (new minus old) catch what the added lines hide: `skip:\n false` -> `skip:\n true` changes one line only.
const SKIP_G=new RegExp(SKIP.source,'gm'),joined=t=>t.replace(/([:(=,])\s*\n\s*/g,'$1 ');
export function textDeltas(oldText,newText){
 const n=t=>(joined(t).match(SKIP_G)??[]).length,d=t=>decls(t.split('\n'));
 return {skipDelta:n(newText)-n(oldText),declDelta:d(newText)-d(oldText)};
}

/** Pure gate over the changed files and the parsed config (null, or {invalid:true} for an unreadable one). */
export function riskGate(files,config){
 const reasons=[],cfg=config&&typeof config==='object'?config:null;
 // On by default (#2116 owner decision): no config file means enabled; enabled:false turns it off; any other enabled value
 // is invalid. Without a testCommand only a docs-only change can be light (riskGate below), so the default stays fail-closed.
 if(cfg?.invalid||(cfg&&cfg.enabled!==undefined&&typeof cfg.enabled!=='boolean'))reasons.push('invalid light-path.json (enabled must be true or false)');
 else if(cfg?.enabled===false)reasons.push('light path is disabled (.agent-skill-chain/light-path.json enabled:false)');
 if(cfg?.reviewRequired===true)reasons.push('reviewRequired is true in light-path.json');
 if(cfg?.deployOnMerge===true)reasons.push('deployOnMerge is true in light-path.json');
 if(!files.length)reasons.push('no change');
 const maxFiles=posInt(cfg?.maxFiles,3),maxLines=posInt(cfg?.maxLines,50);
 const nonTestFiles=countedFiles(files).length;
 if(nonTestFiles>maxFiles)reasons.push(`${nonTestFiles} non-test files changed (max ${maxFiles}; test files are not counted)`);
 const nonTestLines=files.filter(f=>!isTest(f.path)).reduce((n,f)=>n+(f.additions||0)+(f.deletions||0),0);
 if(nonTestLines>maxLines)reasons.push(`${nonTestLines} non-test lines changed (max ${maxLines})`);
 let extra=[];
 for(const s of Array.isArray(cfg?.protectedPaths)?cfg.protectedPaths:[]){try{extra.push(new RegExp(s,'i'));}catch{reasons.push(`protectedPaths has an invalid pattern: ${String(s).slice(0,80)}`);}}
 let anyProtected=false;
 for(const f of files){
  if(!['added','modified'].includes(f.status))reasons.push(`${f.path}: status ${f.status} (only added or modified files)`);
  if(f.binary)reasons.push(`${f.path}: binary file`);
  if(f.submodule)reasons.push(`${f.path}: submodule`);
  if(f.modeChange)reasons.push(`${f.path}: file mode change`);
  if(f.symlink)reasons.push(`${f.path}: symlink`);
  if(f.unreadable)reasons.push(`${f.path}: ${f.unreadable}`);
  if(changesAuthorization(f))reasons.push(`${f.path}: changes a line naming authorization (roles, owners, permissions, access)`);
  // #2179: authorization, amounts of money and stored data that the changed lines and the path do not name (the lines
  // that enclose the change are read: enclosingLines, set by localFiles and merge-check). Test files are left out, as
  // for the size limit: a changed test of a price is checked by the testCommand, and the code it tests is read here.
  if(!isTest(f.path)){
   if(insideAuthorization(f))reasons.push(`${f.path}: changes code inside a declaration naming authorization`);
   else if(changesVisibility(f))reasons.push(`${f.path}: changes a line naming visibility`);
   for(const r of [...accessReasons(f),...requiredReviewReasons(f)])reasons.push(`${f.path}: ${r}`);
  }
  if(!DOCS.test(f.path)&&((f.addedLines??[]).some(l=>SKIP.test(l))||(f.skipDelta??0)>0))reasons.push(`${f.path}: adds a test skip or disable marker`);
  if(isTestInfra(f.path)){
   if((f.deletions||0)>(f.additions||0))reasons.push(`${f.path}: removes more test lines than it adds`);
   // Editing a test's line removes and adds a declaration; only a net loss of declarations removes a test.
   if(decls(f.removedLines)>decls(f.addedLines)||(f.declDelta??0)<0)reasons.push(`${f.path}: removes a test declaration`);
  }
  const hit=PROTECTED.find(p=>p.pattern.test(f.path));
  if(hit){anyProtected=true;reasons.push(`${f.path}: protected path (${hit.category})`);}
  else if(extra.some(r=>r.test(f.path))){anyProtected=true;reasons.push(`${f.path}: protected path (config.protectedPaths)`);}
 }
 const docsOnly=files.length>0&&!anyProtected&&files.every(f=>DOCS.test(f.path));
 if(!docsOnly&&files.length&&!(Array.isArray(cfg?.testCommand)&&cfg.testCommand.length&&cfg.testCommand.every(s=>typeof s==='string')))reasons.push('testCommand is not set for a change that is not docs only');
 return {path:reasons.length?'normal':'light',reasons,stats:{files:files.length,nonTestFiles,nonTestLines,docsOnly}};
}

/** Workflows (as {name,text}) that run on push and look like deploy or release: such a merge ships the change. */
const MERGE_TRIGGER=/^\s*["']?(?:push|workflow_run|release)["']?\s*:|\bon["']?\s*:\s*\{[\s\S]*?\b(?:push|workflow_run|release)\b|\bon["']?\s*:\s*(?:push|workflow_run|release)\b|\bon["']?\s*:\s*\[[^\]]*\b(?:push|workflow_run|release)\b|^\s*-\s*(?:push|workflow_run|release)\s*$/m;
export function deployWorkflows(entries){
 // Merge-triggered: push, workflow_run, release, or a pull_request(_target) that reacts to `closed` (over-inclusive on purpose).
 return entries.filter(({text})=>(MERGE_TRIGGER.test(text)||(/\bpull_request(?:_target)?\b/.test(text)&&/\bclosed\b/.test(text)))&&DEPLOY.test(text)).map(e=>e.name);
}

// The repository is the one of cwd, read without inherited Git variables: no GIT_* (GIT_DIR=... from a hook or a shell,
// GIT_CONFIG_COUNT/KEY/VALUE, GIT_CONFIG_PARAMETERS) is passed (CodeRabbit on #2323). The change itself (localFiles:
// merge-base, diff, show) is read with the same isolated Git as host-session's review diff (ISOLATED_GIT_ARGS: no
// config, attributes or excludes of the user or the system; CodeRabbit on d82d0e5a3: `*.mjs -diff` in the user's
// attributes file made a text file binary and its lines unread), so both read the same change the same way. The state
// of the working tree (status, untracked files) keeps the user's excludes, so a file the user ignores is not a change.
const GIT_ROUTING=/^GIT_/i;
function git(cwd,args,raw=false,isolated=false){
 const env=isolated?isolatedGitEnv():Object.fromEntries(Object.entries(process.env).filter(([key])=>!GIT_ROUTING.test(key)));
 const p=spawnSync('git',isolated?[...ISOLATED_GIT_ARGS,...args]:args,{cwd,env,maxBuffer:256*1024*1024});
 if(p.error||p.status!==0)return {ok:false,out:null,err:String(p.stderr??p.error?.message??'').trim()};
 return {ok:true,out:raw?p.stdout:p.stdout.toString('utf8')};
}
function must(cwd,args,raw,isolated=false){const r=git(cwd,args,raw,isolated);if(!r.ok)throw Error(`git ${args[0]} failed: ${r.err.slice(0,300)}`);return r.out;}
const mergeBaseOf=(wt,base,head='HEAD')=>must(wt,['merge-base',base,head],false,true).trim();
const mustIsolated=(cwd,args)=>must(cwd,args,false,true);

/** The files changed between merge-base(base, HEAD) and HEAD, with rename detection, binary and submodule marks.
 * With `maxLines` (riskCheck gives the limit of the config), the enclosing lines are not read for a file that is not a
 * test, changes more lines than that and has a changed line naming authorization (review M6): the size already makes
 * the change normal and the file is already among the paths of the authorization rules, so no result changes. A large
 * file whose changed lines name none is still read (the rules reach a rewrite inside canDelete; one pass is cheap). */
export function localFiles(worktree,base,{maxLines=Infinity,head='HEAD',paths}={}){
 const mb=mergeBaseOf(worktree,base,head),files=new Map();
 // Limited to `paths` when given (a part of a split review reads its own paths only; independent review L1 on #2323).
 const only=paths?['--',...paths.map(p=>`:(literal)${p}`)]:[];
 // Paths are repo-root relative: run every command from the top, also when the worktree is a subdirectory.
 const top=mustIsolated(worktree,['rev-parse','--show-toplevel']).trim();worktree=top;
 const ns=mustIsolated(worktree,['diff','--no-ext-diff','--no-color','-M','--name-status','-z',mb,head,...only]).split('\0');
 for(let i=0;i<ns.length&&ns[i];){
  const s=ns[i++][0],a=ns[i++],b=/[RC]/.test(s)?ns[i++]:a;
  files.set(b,{path:b,status:{A:'added',M:'modified',D:'removed',R:'renamed',C:'copied'}[s]??'other',additions:0,deletions:0,binary:false,submodule:false,modeChange:false,symlink:false,addedLines:[],removedLines:[]});
 }
 const nu=mustIsolated(worktree,['diff','--no-ext-diff','--no-color','-M','--numstat','-z',mb,head,...only]).split('\0');
 for(let i=0;i<nu.length&&nu[i];){
  const rec=nu[i++],t1=rec.indexOf('\t'),t2=rec.indexOf('\t',t1+1),a=rec.slice(0,t1),d=rec.slice(t1+1,t2),p=rec.slice(t2+1);let path=p;
  if(p==='')path=(i++,nu[i++]);
  const f=files.get(path);if(!f)continue;
  if(a==='-'||d==='-')f.binary=true;else{f.additions=Number(a);f.deletions=Number(d);}
 }
 // --no-renames keeps every raw record at 2 -z fields (a rename is already normal through its status).
 const raw=mustIsolated(worktree,['diff','--no-ext-diff','--no-color','--no-renames','--raw','-z',mb,head,...only]).split('\0');
 for(let i=0;i<raw.length&&raw[i];i+=2){
  const m=/^:(\d+) (\d+) /.exec(raw[i]),f=files.get(raw[i+1]);if(!m||!f)continue;
  if(m[1]==='160000'||m[2]==='160000')f.submodule=true;
  if(m[1]==='120000'||m[2]==='120000')f.symlink=true;
  if(m[1]!==m[2]&&m[1]!=='000000'&&m[2]!=='000000')f.modeChange=true;
 }
 for(const f of files.values()){
  // A removed text file's lines are read too: removing a line that names authorization or a test declaration counts
  // (the same lines host-session's diff gives the Reviewer). Its status already makes the path normal.
  if(f.binary||f.submodule)continue;
  const plain=f.status==='added'||f.status==='modified';
  const lines=mustIsolated(worktree,['diff','--no-ext-diff','--no-color','--no-textconv','-U0',mb,head,'--',`:(literal)${f.path}`]).split('\n'),body=lines.slice(Math.max(0,lines.findIndex(l=>l.startsWith('@@'))));
  f.addedLines=body.filter(l=>l.startsWith('+')).map(l=>l.slice(1));f.removedLines=body.filter(l=>l.startsWith('-')).map(l=>l.slice(1));
  if(plain){
   const was=f.status==='added'?'':mustIsolated(worktree,['show',`${mb}:${f.path}`]),now=mustIsolated(worktree,['show',`${head}:${f.path}`]);
   Object.assign(f,textDeltas(was,now),isTest(f.path)||f.additions+f.deletions<=maxLines||!changesAuthorization(f)?enclosingOf(changedLineNumbers(body),was,now):null);
  }
 }
 return [...files.values()];
}

/** #2323 consultation M3: the paths whose committed change (merge-base(base, HEAD)..HEAD) touches authorization by the
 * same detection as risk-check (localFiles: changed and enclosing lines), limited to `paths` when given, at `head` (the
 * commit host-session reviews, so the paths and the diff are of one commit). host-session
 * gives them to the review request and records them, so the Reviewer and the remediation rules get what risk-check
 * said. A failure gives [] (the diff text is still read, as before). */
export function localAuthorizationPaths(worktree,base,paths,head='HEAD'){
 try{const only=paths?new Set(paths):null;return authorizationPaths(localFiles(worktree,base,{head,paths}).filter(f=>!only||only.has(f.path)));}catch{return [];}
}

export function parseLightConfig(text){
 try{const c=JSON.parse(text);return c&&typeof c==='object'&&!Array.isArray(c)?c:{invalid:true};}catch{return {invalid:true};}
}

/** The config at the BASE commit (never the working tree): null only when the base tree has no such file, {invalid:true} when unreadable. */
export function localConfig(worktree,base){
 // Absence enables the light path, so it is read from the tree listing, never inferred from a failed read (fail closed).
 const l=git(worktree,['ls-tree','--full-tree','--name-only',base,'--',CONFIG_FILE]);
 if(!l.ok)return {invalid:true};
 if(!l.out.trim())return null;
 const r=git(worktree,['show',`${base}:${CONFIG_FILE}`]);
 if(!r.ok)return {invalid:true};
 return parseLightConfig(r.out);
}

/** Reasons for the base's workflows that deploy on merge; a workflow that cannot be read counts as a deploy (fail closed). */
function localDeployWorkflows(wt,base){
 const top=git(wt,['rev-parse','--show-toplevel']);
 if(!top.ok)return ['.github/workflows: repository top is unreadable (treated as deploy on merge)'];
 const cwd=top.out.trim(),l=git(cwd,['ls-tree','--full-name','--name-only',base,'--','.github/workflows/']);
 if(!l.ok)return ['.github/workflows: unreadable at the base (treated as deploy on merge)'];
 const entries=[],bad=[];
 for(const name of l.out.split('\n').filter(Boolean)){const t=git(cwd,['show',`${base}:${name}`]);if(t.ok)entries.push({name,text:t.out});else bad.push(`${name}: unreadable at the base (treated as deploy on merge)`);}
 return [...bad,...deployWorkflows(entries).map(w=>`${w}: runs on push and deploys or releases (deploy on merge)`)];
}

const MAX_LISTED=10,MAX_READ_FILES=200,MAX_READ_BYTES=1024*1024;
// #2179: the next step for a dirty tree. A work note left by a previous session (HANDOFF.md) made resumed Agents add it
// to .git/info/exclude, which every worktree of the repository shares, or move the user's file out of the repository.
export const UNCOMMITTED_NEXT='未commitの変更がある間はlight pathを判定しない（normalのまま、testCommandも実行しない）。変更に含めるfileはcommitしてから、もう一度risk-checkを実行する。'+
 '作業メモ等の変更に含めない未追跡のfileは、消さずにworktreeの外へ移すか、このworktreeだけで無視されるdirectory（中身が`*`の1行だけの`.gitignore`を置いたdirectory）へ移す。後者のdirectoryは、merge後の`post-merge-check`が無視されたfileとして示して片付けを止めるので、中身を確かめ（残すものは外へ移し）、`--allow-ignored <そのdirectory>`を渡す。追跡済みのfileへの変更を含めない場合は、そのfile（stage済みなら`git show :<path>`の内容も）をworktreeの外へ複製してから、`git restore --source=HEAD --staged --worktree -- <path>`でHEADの内容に戻す（移すだけでは削除が、`git restore <path>`だけではstage済みの変更が未commitで残る）。動かしたfileと移した先は報告に書く。'+
 '`.git/info/exclude`はすべてのworktreeに効くので使わない。';

/** The uncommitted entries of the worktree as `XY path` (`git status`, the same check as before), or null for a clean tree. */
export function uncommittedOf(worktree){
 const fields=must(worktree,['status','--porcelain=v1','-z','--untracked-files=all']).split('\0'),entries=[];
 for(let i=0;i<fields.length;i++){
  const f=fields[i];if(!f)continue;
  entries.push(`${f.slice(0,2).trim()} ${f.slice(3)}`);
  if(/[RC]/.test(f.slice(0,2)))i++;// the source path of a rename or copy
 }
 if(!entries.length)return null;
 return {count:entries.length,listed:entries.slice(0,MAX_LISTED),next:UNCOMMITTED_NEXT};
}

/** The uncommitted lines of a dirty worktree as files (tracked changes against HEAD, untracked text files as added);
 * `unread` holds the untracked paths not read (over the limits, binary, not a regular file, unreadable). */
function pendingFiles(worktree,unread){
 const top=must(worktree,['rev-parse','--show-toplevel']).trim();
 const files=diffFiles(must(top,['diff','--no-ext-diff','--no-color','--no-textconv','--src-prefix=a/','--dst-prefix=b/','-U0','HEAD']));
 const others=must(top,['ls-files','--others','--exclude-standard','-z']).split('\0').filter(Boolean);
 for(const p of others.slice(0,MAX_READ_FILES)){
  // Not read: the gate is normal anyway, and risk-check after the commit reads it from the diff; the path is shown.
  try{
   const st=fs.lstatSync(path.join(top,p));if(!st.isFile()||st.size>MAX_READ_BYTES){unread.push(p);continue;}
   const b=fs.readFileSync(path.join(top,p));if(b.includes(0)){unread.push(p);continue;}
   files.push({path:p,addedLines:b.toString('utf8').split('\n'),removedLines:[]});
  }catch{unread.push(p);}
 }
 // Over the count limit last, so the listed paths show the files that were skipped for what they are first.
 unread.push(...others.slice(MAX_READ_FILES));
 return files;
}

/** Gate over the local diff, plus the clean-tree, deploy-on-merge and testCommand checks. */
export function riskCheck(worktree,base){
 const out={schema:'asc-risk-check/v1',worktree,base,mergeBase:null,head:null,path:'normal',review:undefined,uncommitted:undefined,authorization:undefined,config:null,reasons:[],stats:{files:0,nonTestFiles:0,nonTestLines:0,docsOnly:false},files:[],digest:null};
 try{
  out.head=must(worktree,['rev-parse','HEAD']).trim();out.mergeBase=mergeBaseOf(worktree,base);
  const dirty=uncommittedOf(worktree);
  // #2179: a dirty tree is still normal (no testCommand, never light), but the refusal names the files and the next step,
  // and the rest of the output (files, authorization, review) is still given: a refusal used to end here with files []
  // and no authorization rules, and a resumed Agent took that for "no change" and went on to the review without them.
  const dirtyReasons=dirty?[`uncommitted changes (${dirty.count} ${dirty.count===1?'entry':'entries'}: ${dirty.listed.join(', ')}${dirty.count>dirty.listed.length?`, ${dirty.count-dirty.listed.length} more`:''}); commit before risk-check, then run it again (files and digest cover merge-base..HEAD only)`]:[];
  if(dirty){out.uncommitted=dirty;out.reasons.push(...dirtyReasons);}
  const cfg=localConfig(worktree,base),files=localFiles(worktree,base,{maxLines:posInt(cfg?.maxLines,50)}),gate=riskGate(files,cfg);
  // #2161: the authorization rules for the implementer before the review; undefined (left out of the JSON) otherwise.
  // A dirty tree adds its uncommitted lines, so the rules reach a change that is not committed yet (over-inclusive).
  const unread=[];
  out.authorization=riskAuthorization(dirty?[...files,...pendingFiles(worktree,unread)]:files);
  if(unread.length)Object.assign(out.uncommitted,{notReadForAuthorization:unread.slice(0,MAX_LISTED),notReadCount:unread.length});
  // Which config decided it: absent means on by default, so a stale local base is visible in the output.
  out.config=cfg===null?'absent (on by default)':cfg.invalid||(cfg.enabled!==undefined&&typeof cfg.enabled!=='boolean')?'invalid':cfg.enabled===false?'disabled':'present';
  Object.assign(out,{reasons:[...out.reasons,...gate.reasons],stats:gate.stats,files:files.map(f=>f.path),digest:createHash('sha256').update(must(worktree,['diff','--no-ext-diff','--no-color','--no-textconv',out.mergeBase,'HEAD'],true)).digest('hex')});
  out.reasons.push(...localDeployWorkflows(worktree,base));
  if(!dirty&&!out.reasons.length&&!out.stats.docsOnly&&Array.isArray(cfg?.testCommand)){
   // #2179: the test log goes to a file outside the worktree, not to the terminal: printed before the decision it was cut
   // off by `| head` or mixed into `2>&1`, and the decision was missed. The path is in `testLog`.
   const logDir=path.resolve(fs.mkdtempSync(path.join(os.tmpdir(),'asc-risk-check-'))),logFile=path.join(logDir,'testCommand.log'),fd=fs.openSync(logFile,'w');
   let t;try{t=spawnSync(cfg.testCommand[0],cfg.testCommand.slice(1),{cwd:worktree,stdio:['ignore',fd,fd],timeout:30*60*1000});}finally{fs.closeSync(fd);}
   out.testLog=logFile;
   if(t.status!==0)out.reasons.push(`testCommand failed (${t.error?t.error.message:`exit ${t.status??t.signal}`}); log: ${logFile}`);
   else{
    const h=git(worktree,['rev-parse','HEAD']),s=git(worktree,['status','--porcelain']);
    if(!h.ok||!s.ok||h.out.trim()!==out.head||s.out.trim())out.reasons.push('testCommand changed the worktree; review, commit and run risk-check again');
   }
  }
 }catch(error){out.reasons.push(error.message);}
 out.path=out.reasons.length?'normal':'light';
 if(out.path==='normal')out.review=reviewLaunch(worktree,base);
 return out;
}

/** #2179 (C4): the whole result as a file beside the testCommand log (a new directory when there is none; not removed here,
 * like the log), for the light path, whose stdout is the one verdict line. Returns the path, or null when it cannot be
 * written (the CLI then prints the JSON as before: nothing is lost). */
export function saveResult(result){
 try{
  const dir=result.testLog?path.dirname(result.testLog):path.resolve(fs.mkdtempSync(path.join(os.tmpdir(),'asc-risk-check-'))),file=path.resolve(dir,'risk-check.json'); // absolute even with a relative TMPDIR: the path is read from another cwd
  fs.writeFileSync(file,JSON.stringify(result)+'\n',{mode:0o600});return file;
 }catch{return null;}
}

/** #2179: the first line of the CLI's stdout: the decision and the next step, before the JSON (which starts on line 2). */
export function verdictLine(r,jsonFile){
 if(r.uncommitted)return `ASC risk-check: uncommitted changes (${r.uncommitted.count}) — commit them, then run risk-check again; this result is not the decision. JSONは2行目以降。`;
 if(r.path==='light')return `ASC risk-check: path=light head=${String(r.head).slice(0,9)} digest=${r.digest} — 独立レビューは省ける。次: 自己確認をして、PRに\`ASC path=light\`の1行を残す（light-path.md）。${jsonFile?`全結果のJSON: ${jsonFile}`:'JSONは2行目以降。'}`;
 return `ASC risk-check: path=normal — 独立レビューを行う（手順はJSONの\`review\`）。理由: ${String(r.reasons[0]??'(none)').replace(/\s+/g,' ').slice(0,200)}${r.reasons.length>1?` ほか${r.reasons.length-1}件`:''}。JSONは2行目以降。`;
}

// #2179: how to launch the independent review, where it is needed. On Claude Code the first launch of the distributed
// reviewer subagent was refused by the edit-context hook in every review trial, because the request had not been prepared
// by host-session claude-subagent. Named here, after the gate, the step comes before the launch; the hook is unchanged.
// One line right after path (before the authorization rules, whose long guidance lines pushed it past a `| head -15`).
// The v0.5.358 trials read this line and still started the subagent before preparing (6/7), ran route 1 under the
// shell's `timeout` (absent on macOS), without --model or into a fixed /tmp directory left by an earlier run (EEXIST),
// and gave the subagent /tmp/... where prepare had printed /private/tmp/...: numbered steps, a numbered --model line and a new
// output directory each run. #2260: the model is decided by host-session (a reviewer opus found a decimal-percent
// rounding bug 3/3 that sonnet found 0/3, and parents still chose sonnet), so the line no longer asks for --model.
// #2179 (v0.5.383): with the subagent steps here, 3/3 trials prepared or tried route 2 before route 1 and then switched
// (one passed --prompt, one an empty request); another piped the launch through `tail` and lost an inline
// `$(mktemp -d)/review`. So route 1 only, as one command that keeps the directory and reads the result; the route 2
// steps are in the failure.action of the two causes that allow it (host-session.mjs).
// #2179 (v0.5.417, 36 trials): what the request holds and the rules of the launch, in a few sentences after the command.
// They used to come twice and late: the stderr paragraph of review.md「独立レビューと提出」 beside this field, and the
// request block the hook gave with the review's result (no parent of 18 launched again after it). Here they come once,
// before the launch, also on a Host without hooks. The Reviewer's rules and the diff are added by host-session, so the
// request names neither. The rule ledger holds each sentence (test_rule_ledger).
// #2179 (first-review convergence): parents passed a summary, and Reviewers wrote "without the original I cannot tell
// whether the requirement reaches this" and still gave Medium; 5 or 6 of 9 initial Mediums answered an uncertain point the
// parent had listed untreated (2 were "no test for the behaviour the request asked to check"). So the original text
// itself, and each uncertain point with what the parent did about it (a test, or a decision with its basis); a point
// that cannot be checked is still written, so the Reviewer keeps the lead.
export const REVIEW_REQUEST_BRIEF='依頼（request.md）に書くのは、元要求の原文（Issue・依頼の本文を要約せずそのまま貼る。長ければ該当節と所在。受入条件・適用するproject規約の所在も。要約と原文が食い違えば原文に従うと添える）、対象（worktree・base・完全HEAD）、実行した検証のコマンドと結果、特に確かめてほしい不確実な点だけ。'+
 '不確実な点は依頼の前に、testにして確かめるか、処置（例：要求が定めないので既存の振る舞いのまま）と根拠を決め、「点・処置・根拠」で書く。確かめられない点はそう書いて残す。'+
 '差分とReviewer向けの規則は`host-session`が付けるので貼らず、`review.md`を読む指示も書かない。依頼の欠けに後で気づいたら、その結果を使わず、依頼を直して起動し直す。'+
 '独立レビューは現在のHostの新規Contextで行い（既定は1系統）、実装の会話履歴・自己評価は渡さない（Codexで`fork_turns`を選べる場合は`none`）。読取りの制限は`host-session`が起動設定で付ける（依頼文の「読取り専用」で代えない）。独立性はContextで確保し、レビュー用のworktree・snapshotは作らない。'+
 '起動が失敗したら独立レビューは未完了：失敗の出力の対処に従い、自己確認や別Hostへの切替えで代えない。指摘の是正と再確認は、結果の判定行の直前の「ASCの是正」の行に従う。';
// The CLI, worktree and base as nextCommand shows them (#2179: the managed runtime's launcher; single quotes on POSIX).
export function reviewLaunch(worktree,base,{packageRoot,platform=process.platform}={}){
 const q=x=>shellArg(x,platform),cli=q(ascCli(packageRoot)),wt=q(path.resolve(worktree));base=q(base);
 return `独立レビューが要る（経路：${skillFile('skills/asc/references/review.md',packageRoot)}#独立レビューの経路を選ぶ）。Claude Codeでは、1回の呼出しで依頼を"$D/request.md"に書き、起動して結果を読む（固定の/tmp名を使わない）：`+
  `\`D=$(mktemp -d); <依頼を"$D/request.md"へ書く>; node ${cli} host-session claude ${wt} --name '<Issue> 独立レビュー' --diff-base ${base} --prompt-file "$D/request.md" --output-dir "$D/review" && cat "$D/review/result.txt"\``+
  '（出力の最後の行にも結果とstatus.jsonのpathが出る。モデルはASCが決めるので`--model`は付けない。待機の上限は`--timeout-ms`で指定し、外部の`timeout`で包まない）。'+
  REVIEW_REQUEST_BRIEF+
  '`host-session claude-subagent`とasc-independent-reviewerは、この起動が`unsupported-version`か`authentication`で失敗したときだけ、その失敗の出力の手順で使う。';
}
