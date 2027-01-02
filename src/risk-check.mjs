import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import {riskAuthorization,diffFiles,authorizationFinding} from './authz-guidance.mjs';
import {DOCS,changesAuthorization} from './authz-line.mjs';
import path from 'node:path';
import {skillFile,ascCli,shellArg,TEST_PATH} from './guidance-section.mjs';
import {ISOLATED_GIT_ARGS,isolatedGitEnv,readGitOnce,oneGitInvocation,pinnedInCall,diffBlocksByPath,withStdinFile,DIFF_SUBMODULES} from './source-limits.mjs';
import {methodRecord,methodLine} from './method-check.mjs';
import {deployWorkflows,deployReasons,isWorkflowFile} from './workflow-triggers.mjs';
import {STOP_GRACE_MS,STOP_GRACE_MIN_MS,STOP_GRACE_MAX_MS} from './test-process-group.mjs';

export {deployWorkflows,deployReasons,isWorkflowFile};

/**
 * Light path gate (#2116). A small low-risk change may skip independent review only when this deterministic,
 * fail-closed gate says `light`; the Agent can only escalate to `normal`. Read-only. The config is read from the BASE commit, so a change cannot change its own gate.
 * The output is not a review and not a merge permission.
 */
/** The words of a path, lowercased: each path segment split at separators (`.`, `-`, `_` and any other non-letter,
 * non-digit), at camelCase (`ApiClient` -> api, client; `APIClient` -> api, client) and at letter-digit boundaries.
 * Split before lowercasing, so the case boundaries are still there. */
export const pathWords=p=>String(p).split('/').map(seg=>seg.replace(/(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|(?<=[A-Za-z])(?=[0-9])|(?<=[0-9])(?=[A-Za-z])/g,' ').split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(w=>w.toLowerCase()));
/** A short, common word matched as a word of the path, not as a piece of one (block and clock are not lock; rapid,
 * capital and therapist are not api). The word matches a path word that starts with it (tokens, roles, lockfile,
 * apiKey, SessionManager) or ends with it, plural included (refreshtoken, jwtauth, multitenant, restapi, oauth), so a
 * compound written in one lowercase word stays protected. Only the words that common English words end with (clock,
 * block; remember; migrant, vagrant) match at the start alone. */
const wordMatcher=(word,startOnly,except)=>{
 const re=new RegExp(startOnly?`^(?:${word})`:`^(?:${word})|(?:${word})s?$`);
 return p=>pathWords(p).some(ws=>ws.some((w,i)=>re.test(w)&&!except?.(w,ws[i-1])));
};
/** #2882: the path words that are not the protected word they start or end with (cause 1 of #2882). Each is pinned by
 * tests with the examples that stay protected. session: a launcher's session after a word that names no login (host-session,
 * exec-shim-session; user-session, usersession and SessionManager stay); access: accessibility (the a11y of a frontend;
 * data-access and accessToken stay); token: a tokenizer or tokenise (of a CLI or a parser; tokenissuer stays) and design tokens (of a frontend); auth: an
 * author (of a blog; authority and oauth stay). */
const NON_LOGIN_SESSION=new Set(['host','shim','terminal','tmux','repl']);
const NOT_THE_WORD={
 session:(w,prev)=>/^sessions?$/.test(w)&&NON_LOGIN_SESSION.has(prev),
 access:w=>w==='accessibility',
 token:(w,prev)=>/^tokeni[sz](?:e|es|ed|er|ers|ing|ation)?$/.test(w)||prev==='design'&&/^tokens?$/.test(w),
 auth:w=>/^author(?:s|ed|ship)?$/.test(w)
};
/** #2882: lock names a lockfile only: a file name with a lock word and an extension that is not source code or a document
 * (package-lock.json, yarn.lock, bun.lockb, packages.lock.json, flake.lock, gradle.lockfile, Lockfile). A mutex in code
 * (src/lock.mjs, src/utils/lock.ts, src/locks/index.ts) is not a dependency change. */
const NOT_LOCKFILE_EXT=new Set(['js','mjs','cjs','jsx','ts','mts','cts','tsx','py','rb','go','rs','java','kt','kts','swift','c','h','cc','cpp','hpp','cs','php','scala','ex','exs','sh','vue','svelte','lua','dart','md','txt','rst','adoc','mdx']);
const lockfileMatcher=p=>{const seg=String(p).split('/').pop(),m=/\.([^.]+)$/.exec(seg);return !NOT_LOCKFILE_EXT.has(m?m[1].toLowerCase():'')&&pathWords(seg)[0].some(w=>/^lock/.test(w));};
// The short common words of PROTECTED below. Their `words` matcher is used only by riskGate's own protected-path check
// (which documents may take the light path); every other caller (merge-check's stop area and the change-kind guidance)
// keeps `pattern`, the whole-path regular expression, so their fail-closed breadth does not change. The distinctive
// stems (migrat, crypt, authori[sz], polic(y|ies), ...) and the path-anchored patterns have no `words` and stay whole-path
// in riskGate too: a stem names the area wherever it appears (automigrate, encrypt, unauthorized).
const WORDS=new Set(['auth','login','session','acl','rbac','role','secret','token','pii','personal','access','guard','grant','owner','tenant','member','admin','sharing','model','api','route','contract','lock']);
const START_ONLY=new Set(['lock','member','grant']);
// #2882 (cause 1): the words and patterns whose hit keeps a change off the docs light path (which has no review) but not off
// small-code, which keeps one independent review and CI: the code of an API, a route, an endpoint or a model is most of
// a web backend (src/api/users.ts, routes/items.js, src/models/order.ts). What stays normal in them: a changed line naming
// authorization (authz-line, as in any file but a test file: #2896) and the distinctive paths of PROTECTED (auth, login,
// permission, schema, .sql, prisma, db/, migrat, ...). The spec and wire files (openapi, swagger, .proto, graphql,
// public/) are not soft. #2882 (option D): no line or content heuristic for authentication, route registrations or ORM
// models is added here: lists of them kept leaking (a multi-line route registration, an ORM model under api/), and the
// protected tier buys only the re-check after Medium and Low fixes. The Reviewer's rubric makes removing or weakening an
// authentication or authorization check High (review-evidence verdictSection), and the one initial review runs in both
// tiers.
const SOFT=new Set(['api','route','endpoint','model']);
// #2896: agent instruction files (AGENTS.md, skills/**, a one-sentence addition to a distributed reference included) are not
// soft. What the protected tier buys is the re-check of the commits after the first review, and quickReviewed (merge-check)
// takes any such commit without a deploy; the first review's High (review-evidence verdictSection) names authentication,
// authorization and schema checks, not an instruction sentence that weakens a review or a confirmation, and no line reading
// tells such a sentence apart. Replay of the 200 merges to 7bed72e42: small-code 5 -> 8 with the test exemption (riskGate);
// soft agent documents would add 3 more (PRs #2894, #2881, #2464, each a +1/-1 edit of a distributed reference).
const rx=(category,...patterns)=>patterns.map(p=>({category,pattern:new RegExp(p,'i'),...(p==='lock'?{words:lockfileMatcher}:WORDS.has(p)?{words:wordMatcher(p,START_ONLY.has(p),NOT_THE_WORD[p])}:{}),...(SOFT.has(p)?{soft:true}:{})}));
export const PROTECTED=[
 ...rx('auth/permission/secret/billing/personal data','auth','login','session','permission','acl','rbac','role','secret','credential','token','password','crypt','billing','payment','invoice','pii','privacy','personal','access','authz','authori[sz]','polic(y|ies)','guard','privilege','grant','owner','tenant','member','visib','entitle','admin','sharing'),
 ...rx('schema/migration/persistence','migrat','schema','\\.sql$','prisma','(^|/)db/','database','repositor','persist','model'),
 ...rx('public API/wire format','api','openapi','swagger','\\.proto$','graphql','route','endpoint','contract','(^|/)public/'),
 ...rx('dependencies/lockfiles','(^|/)package\\.json$','lock','(^|/)Gemfile','(^|/)go\\.(mod|sum)$','(^|/)Cargo\\.toml$','(^|/)pyproject\\.toml$','(^|/)requirements[^/]*\\.txt$','(^|/)composer\\.json$','\\.csproj$','(^|/)pom\\.xml$','(^|/)build\\.gradle','(^|/)setup\\.py$','(^|/)setup\\.cfg$','(^|/)Pipfile','pnpm-workspace','(^|/)deno\\.jsonc?$','(^|/)mix\\.exs$','(^|/)CMakeLists\\.txt$','(^|/)Package\\.swift$','(^|/)Podfile','(^|/)\\.nvmrc$','(^|/)\\.node-version$','(^|/)\\.tool-versions$','(^|/)\\.python-version$','renovate\\.json','dependabot'),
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
/** Whether the light-path configuration declares a test command (testCommand, a non-empty argv). Only the declaration is
 * needed for host-session guidance and the edit guidance; probe checks the script and runner. */
export function hasTestCommand(cfg){
 const argv=cfg?.testCommand;
 return Array.isArray(argv)&&argv.length>0&&argv.every(s=>typeof s==='string'&&s.length>0);
}
const posInt=(v,d)=>Number.isInteger(v)&&v>0?v:d;
/** #2179 (design C, replaces #2323): a document the light path takes without reading its words. An executed document
 * (.mdx: JSX and imports) is code here, though DOCS (authz-line) still counts it as a document elsewhere. */
export const PLAIN_DOCS=/\.(md|txt|rst|adoc)$/i;
/** The facts riskGate and the authorization rules read from a changed file's text at both sides (risk-check's localFiles
 * and merge-check alike): the skip and declaration deltas, and both texts (namesAuthorization reads them). */
export function textFacts(was,now){
 return {...textDeltas(was,now),oldText:was,newText:now};
}
const isTest=p=>TEST_FILE.some(r=>r.test(p)),isTestInfra=p=>TEST_INFRA.some(r=>r.test(p));
// #2179 (design C, re-check M2): the test area the light path never takes, whatever the status: TEST_INFRA and the wider
// TEST_PATH of the guidance (__mocks__/, __snapshots__/, testdata/, e2e/, cypress/, .cy., .snap), node_modules/, and a
// text pytest collects as a doctest by default (test*.txt, its --doctest-glob default; review M1: it runs in the tests'
// process and can replace what they call; any case, as fnmatch on Windows and PLAIN_DOCS are).
const isTestArea=p=>isTestInfra(p)||TEST_PATH.test(p)||/(^|\/)node_modules\//.test(p)||/(^|\/)test[^/]*\.txt$/i.test(p);
// #2179 (design C, re-checks M2 and M3): the only kind of file the light path takes is a plain document outside the test
// area and not a dotfile. Any other file is normal: a runner's configuration (pytest.ini, .mocharc.yml), a golden file,
// data, a dotfile, and code of any kind, since any code file can be what a runner loads before the tests (jest.setup.js
// named in jest.config.js, karma's src/test.ts) and its name cannot tell. Reading names (of files, or of what a file's
// text names) kept missing cases, so the list is of what is light, not of what is not. The 1500-commit replay had 1 light
// commit with code under the earlier rule.
const lightKind=p=>!/(^|\/)\.[^/]/.test(p)&&PLAIN_DOCS.test(p);
/** #2265: the files counted against maxFiles. Test files (the same narrow isTest as the line limit) are not counted. Since
 * #2179 (design C) only plain documents outside the test area are light, so this only shapes the count in the reason.
 * Every file is still checked one by one below (status, mode, kind, protected path). A document is always counted, also
 * under a test or spec directory (specs/001-x/spec.md). */
export const countedFiles=files=>files.filter(f=>!isTest(f.path)||DOCS.test(f.path));
// Comment lines are not declarations: `// test('a')` must not stand in for a removed test.
const decls=lines=>(lines??[]).filter(l=>!/^\s*(?:\/\/|#(?!\[)|\*|\/\*)/.test(l)&&TEST_DECL.test(l)).length;
// Whole-file counts (new minus old) catch what the added lines hide: `skip:\n false` -> `skip:\n true` changes one line only.
const SKIP_G=new RegExp(SKIP.source,'gm'),joined=t=>t.replace(/([:(=,])\s*\n\s*/g,'$1 ');
export function textDeltas(oldText,newText){
 const n=t=>(joined(t).match(SKIP_G)??[]).length,d=t=>decls(t.split('\n'));
 return {skipDelta:n(newText)-n(oldText),declDelta:d(newText)-d(oldText)};
}

/** The tier of a change (the path stays light or normal): docs is the light path; small-code is a small code change that
 * keeps one initial independent review and CI but no re-check round unless that review has a High (merge-check reads it
 * again at the PR HEAD); normal is every other change. */
export const TIERS=['docs','small-code','normal'];
/** #2883: the frontend parts the words hook, remov and delet of SMALL_CODE_PROTECTED do not take off small-code. Each is a
 * narrow shape, and every other hit stays (webhooks, git hooks, lefthook.yml, ASC's own hooks, merge-check, a service's
 * removeUser). hook: a React hook module, `use` and an upper-case letter (case-sensitive: user.ts and useradd.sh are not),
 * a js/ts/jsx/tsx extension, whose path has no other hook word once the directories named exactly hooks are left out
 * (src/webhooks/hooks/useX.ts and useStripeWebhook.ts stay). remov, delet: a UI component, an upper-case basename of
 * jsx/tsx/vue/svelte, with no such word in its directories (src/remove/RemoveButton.tsx stays). Fixed here, not read from
 * the configuration, so a work branch cannot widen it. The rest of PROTECTED (auth, billing, guard, ...) still applies. */
// The test beside such a part takes the same exception (CodeRabbit on PR #2894), so adding a test keeps the fix small-code:
// a hook's test by its name (useCart.test.ts under hooks/). A component's test (RemoveItemButton.test.tsx, DeleteDialog.spec.ts
// of a vue component) only with the component of its name in the same change, in its directory or the parent of its
// __tests__ (review M1 of recheck 2: the name alone also names a service's test, src/services/DeleteAccount.test.ts).
const REACT_HOOK=/^use[A-Z][A-Za-z0-9]*\.[jt]sx?$/,UI_COMPONENT=/^[A-Z][A-Za-z0-9]*\.(?:jsx|tsx|vue|svelte)$/,UI_COMPONENT_TEST=/^([A-Z][A-Za-z0-9]*)\.(?:test|spec)\.[jt]sx?$/;
const TEST_SUFFIX=/\.(?:test|spec)(?=\.[jt]sx?$)/;
const splitPath=p=>{const segs=String(p).split('/'),base=segs.pop();return {dirs:segs,base};};
const componentInChange=(dirs,name,files)=>{const dir=(dirs.at(-1)==='__tests__'?dirs.slice(0,-1):dirs).join('/');return files.some(g=>{const c=splitPath(g.path);return c.dirs.join('/')===dir&&UI_COMPONENT.test(c.base)&&c.base.replace(/\.[^.]+$/,'')===name;});};
const uiComponent=re=>(p,files)=>{const {dirs,base}=splitPath(p),t=UI_COMPONENT_TEST.exec(base);return (UI_COMPONENT.test(base)||!!t&&componentInChange(dirs,t[1],files))&&!re.test(dirs.join('/'));};
const FRONTEND_PART={
 hook:p=>{const {dirs,base}=splitPath(p);return REACT_HOOK.test(base.replace(TEST_SUFFIX,''))&&!/hook/i.test([...dirs.filter(d=>d!=='hooks'),base].join('/'));},
 remov:uiComponent(/remov/i),
 delet:uiComponent(/delet/i)
};
/** The paths small-code never takes beyond PROTECTED: hooks, merging and deletion (what decides what runs, merges or is
 * removed). Kept apart from PROTECTED, so the light path and the areas merge-check stops on are as before. */
export const SMALL_CODE_PROTECTED=rx('hooks/merge/deletion','hook','merg','delet','remov','purge','destroy','wipe','trash','unlink','(^|[^a-z])rm([^a-z]|$)').map(p=>{const f=FRONTEND_PART[p.pattern.source];return f?{...p,frontend:f}:p;});
export const SMALL_CODE_LIMITS={maxFiles:5,maxLines:100};
/** A deploy on merge (deployOnMerge:true, or a base workflow the merge starts) keeps the small-code tier, but merge-check
 * then takes less after the first review: no Medium in it, and after it only commits that change test files alone or clean
 * merges of the base (an unreviewed fix must not ship on its own). */
export const isTestFile=p=>isTest(p);
/** The small-code limits of the config (smallCodeMaxFiles, smallCodeMaxLines; positive integers, else the defaults). */
export const smallCodeLimits=cfg=>({maxFiles:posInt(cfg?.smallCodeMaxFiles,SMALL_CODE_LIMITS.maxFiles),maxLines:posInt(cfg?.smallCodeMaxLines,SMALL_CODE_LIMITS.maxLines)});

/** Pure gate over the changed files and the parsed config (null, or {invalid:true} for an unreadable one). */
export function riskGate(files,config){
 const reasons=[],cfg=config&&typeof config==='object'?config:null;
 // reasons: why the path is normal (in order, as before); tierReasons: why the tier is not small-code. `both` adds a reason
 // both stop on.
 const tierReasons=[],both=r=>{reasons.push(r);tierReasons.push(r);};
 // On by default (#2116 owner decision): no config file means enabled; enabled:false turns it off; any other enabled value
 // is invalid. Only plain documents can be light (#2179 design C), so the default stays fail-closed and needs no testCommand.
 if(cfg?.invalid||(cfg&&cfg.enabled!==undefined&&typeof cfg.enabled!=='boolean'))both('invalid light-path.json (enabled must be true or false)');
 else if(cfg?.enabled===false)both('light path is disabled (.agent-skill-chain/light-path.json enabled:false)');
 if(cfg&&!cfg.invalid&&cfg.smallCode!==undefined&&typeof cfg.smallCode!=='boolean')tierReasons.push('invalid light-path.json (smallCode must be true or false)');
 else if(cfg?.smallCode===false)tierReasons.push('the small-code tier is disabled (light-path.json smallCode:false)');
 // reviewRequired is the project's opt-out of both: always normal.
 if(cfg?.reviewRequired===true)both('reviewRequired is true in light-path.json');
 if(cfg?.deployOnMerge===true)reasons.push('deployOnMerge is true in light-path.json');
 if(!files.length)both('no change');
 const maxFiles=posInt(cfg?.maxFiles,3),maxLines=posInt(cfg?.maxLines,50),limits=smallCodeLimits(cfg);
 const nonTestFiles=countedFiles(files).length;
 if(nonTestFiles>maxFiles)reasons.push(`${nonTestFiles} non-test files changed (max ${maxFiles}; test files are not counted)`);
 if(nonTestFiles>limits.maxFiles)tierReasons.push(`${nonTestFiles} non-test files changed (small-code max ${limits.maxFiles})`);
 const nonTestLines=files.filter(f=>!isTest(f.path)).reduce((n,f)=>n+(f.additions||0)+(f.deletions||0),0);
 if(nonTestLines>maxLines)reasons.push(`${nonTestLines} non-test lines changed (max ${maxLines})`);
 if(nonTestLines>limits.maxLines)tierReasons.push(`${nonTestLines} non-test lines changed (small-code max ${limits.maxLines})`);
 let extra=[];
 for(const s of Array.isArray(cfg?.protectedPaths)?cfg.protectedPaths:[]){try{extra.push(new RegExp(s,'i'));}catch{both(`protectedPaths has an invalid pattern: ${String(s).slice(0,80)}`);}}
 let anyProtected=false;
 for(const f of files){
  if(!['added','modified'].includes(f.status))both(`${f.path}: status ${f.status} (only added or modified files)`);
  if(f.binary)both(`${f.path}: binary file`);
  if(f.submodule)both(`${f.path}: submodule`);
  if(f.modeChange)both(`${f.path}: file mode change`);
  if(f.symlink)both(`${f.path}: symlink`);
  if(f.unreadable)both(`${f.path}: ${f.unreadable}`);
  // #2896: a test file (the narrow isTest of the line limit) naming authorization words (useAuth, isAdmin in a test table)
  // is not an authorization change: it is in the test area below, normal for the docs path, and small-code keeps the
  // initial review that reads its expectations. authz-guidance still gives the Reviewer the rules for it.
  if(!isTest(f.path)&&changesAuthorization(f))both(`${f.path}: changes a line naming authorization (roles, owners, permissions, access)`);
  if(!DOCS.test(f.path)&&((f.addedLines??[]).some(l=>SKIP.test(l))||(f.skipDelta??0)>0))both(`${f.path}: adds a test skip or disable marker`);
  if(isTestArea(f.path)){
   if((f.deletions||0)>(f.additions||0))both(`${f.path}: removes more test lines than it adds`);
   // Editing a test's line removes and adds a declaration; only a net loss of declarations removes a test.
   if(decls(f.removedLines)>decls(f.addedLines)||(f.declDelta??0)<0)both(`${f.path}: removes a test declaration`);
   // #2179 (design C): every change in the test area is normal, whatever its shape or status, a document there included.
   // A test file can change what the tests check without failing them: a changed
   // expectation, a rebound name or a test double in an existing test (review M1 twice, CodeRabbit), and a new file a
   // runner loads or imports first (a stub module beside the tests, conftest.py, TestMain, a module-level patch in a new
   // test_*.py: review M1 of the new first review). Reading which shapes are safe kept missing cases.
   // The small-code tier keeps its independent review, which reads such a change, so it takes it.
   reasons.push(`${f.path}: changes the test area (tests are what the light path rests on)`);
  }
  else if(!lightKind(f.path))reasons.push(`${f.path}: not a plain document (code, a runner's configuration, test data or a dotfile can change what the tests check)`);
  const matches=p=>p.words?p.words(f.path):p.pattern.test(f.path);
  const hit=PROTECTED.find(p=>!p.soft&&matches(p)),soft=!hit&&PROTECTED.find(p=>p.soft&&matches(p));
  if(hit){anyProtected=true;both(`${f.path}: protected path (${hit.category})`);}
  else if(extra.some(r=>r.test(f.path))){anyProtected=true;both(`${f.path}: protected path (config.protectedPaths)`);}
  else{
   if(soft){anyProtected=true;reasons.push(`${f.path}: protected path (${soft.category}; small-code keeps its independent review)`);}
   const more=SMALL_CODE_PROTECTED.find(p=>p.pattern.test(f.path)&&!p.frontend?.(f.path,files));if(more)tierReasons.push(`${f.path}: protected path for small-code (${more.category})`);
  }
 }
 // #2179 (design C): a light change is docs only (every file passed lightKind), so no testCommand is needed or run for it.
 const docsOnly=files.length>0&&!anyProtected&&files.every(f=>PLAIN_DOCS.test(f.path));
 return {path:reasons.length?'normal':'light',tier:!reasons.length?'docs':tierReasons.length?'normal':'small-code',reasons,tierReasons,deployOnMerge:cfg?.deployOnMerge===true,stats:{files:files.length,nonTestFiles,nonTestLines,docsOnly}};
}

// The repository is the one of cwd, read without inherited Git variables: no GIT_* (GIT_DIR=... from a hook or a shell,
// GIT_CONFIG_COUNT/KEY/VALUE, GIT_CONFIG_PARAMETERS) is passed (CodeRabbit on #2323). The change itself (localFiles:
// merge-base, diff, show) is read with the same isolated Git as host-session's review diff (ISOLATED_GIT_ARGS: no
// config, attributes or excludes of the user or the system; `*.mjs -diff` in the user's attributes file made a text
// file binary and its lines unread), so both read the same change the same way. The state of the working tree
// (status, untracked files) keeps the user's excludes, so a file the user ignores is not a change.
const GIT_ROUTING=/^GIT_/i;
function git(cwd,args,raw=false,isolated=false){
 const env=isolated?isolatedGitEnv():Object.fromEntries(Object.entries(process.env).filter(([key])=>!GIT_ROUTING.test(key)));
 const p=readGitOnce(cwd,args,{isolated,buffer:true},()=>spawnSync('git',isolated?[...ISOLATED_GIT_ARGS,...args]:args,{cwd,env,maxBuffer:256*1024*1024}));
 if(p.error||p.status!==0)return {ok:false,out:null,err:String(p.stderr??p.error?.message??'').trim()};
 return {ok:true,out:raw?p.stdout:p.stdout.toString('utf8')};
}
function must(cwd,args,raw,isolated=false){const r=git(cwd,args,raw,isolated);if(!r.ok)throw Error(`git ${args[0]} failed: ${r.err.slice(0,300)}`);return r.out;}
const mustIsolated=(cwd,args)=>must(cwd,args,false,true);
const mergeBaseOf=(wt,base)=>mustIsolated(wt,['merge-base',base,'HEAD']).trim();

/** The files changed between merge-base(base, HEAD) and HEAD (or `ref`, a commit or tree), with rename detection, binary
 * and submodule marks, and the text of each added or modified file at both sides (textFacts). `paths` limits the files
 * (a part of a split review reads its own paths only). `mergeBase` is merge-base(base, HEAD) when the caller has already
 * read it (#2900: riskCheck reads it once for all its reads). */
export function localFiles(worktree,base,ref='HEAD',{paths,mergeBase}={}){
 const mb=mergeBase??mergeBaseOf(worktree,base),files=new Map(),only=paths?['--',...paths.map(p=>`:(literal)${p}`)]:[];
 // Paths are repo-root relative: run every command from the top, also when the worktree is a subdirectory.
 const top=mustIsolated(worktree,['rev-parse','--show-toplevel']).trim();worktree=top;
 const ns=mustIsolated(worktree,['diff','--no-ext-diff','--no-color',DIFF_SUBMODULES,'-M','--name-status','-z',mb,ref,...only]).split('\0');
 for(let i=0;i<ns.length&&ns[i];){
  const s=ns[i++][0],a=ns[i++],b=/[RC]/.test(s)?ns[i++]:a;
  files.set(b,{path:b,status:{A:'added',M:'modified',D:'removed',R:'renamed',C:'copied'}[s]??'other',additions:0,deletions:0,binary:false,submodule:false,modeChange:false,symlink:false,addedLines:[],removedLines:[]});
 }
 const nu=mustIsolated(worktree,['diff','--no-ext-diff','--no-color',DIFF_SUBMODULES,'-M','--numstat','-z',mb,ref,...only]).split('\0');
 for(let i=0;i<nu.length&&nu[i];){
  const rec=nu[i++],t1=rec.indexOf('\t'),t2=rec.indexOf('\t',t1+1),a=rec.slice(0,t1),d=rec.slice(t1+1,t2),p=rec.slice(t2+1);let path=p;
  if(p==='')path=(i++,nu[i++]);
  const f=files.get(path);if(!f)continue;
  if(a==='-'||d==='-')f.binary=true;else{f.additions=Number(a);f.deletions=Number(d);}
 }
 // --no-renames keeps every raw record at 2 -z fields (a rename is already normal through its status).
 const raw=mustIsolated(worktree,['diff','--no-ext-diff','--no-color',DIFF_SUBMODULES,'--no-renames','--raw','-z',mb,ref,...only]).split('\0');
 for(let i=0;i<raw.length&&raw[i];i+=2){
  const m=/^:(\d+) (\d+) /.exec(raw[i]),f=files.get(raw[i+1]);if(!m||!f)continue;
  if(m[1]==='160000'||m[2]==='160000')f.submodule=true;
  if(m[1]==='120000'||m[2]==='120000')f.symlink=true;
  if(m[1]!==m[2]&&m[1]!=='000000'&&m[2]!=='000000')f.modeChange=true;
 }
 // #2429: the lines of every text file come from one diff and their texts from one cat-file, not 3 Git children a file.
 // Both are read with the same range and options as each file's own diff and show; a file they do not give is read alone.
 const text=[...files.values()].filter(f=>!f.binary&&!f.submodule);
 const blocks=text.length?lineBlocks(worktree,mb,ref,only,text.map(f=>f.path)):new Map();
 const blobs=blobTexts(worktree,text.filter(f=>f.status==='added'||f.status==='modified').flatMap(f=>[...(f.status==='added'?[]:[`${mb}:${f.path}`]),`${ref}:${f.path}`]));
 const show=spec=>blobs.get(spec)??mustIsolated(worktree,['show',spec]);
 for(const f of text){
  // A removed text file's lines are read too: removing a line that names authorization or a test declaration counts
  // (the same lines host-session's diff gives the Reviewer). Its status already makes the path normal.
  const plain=f.status==='added'||f.status==='modified';
  const lines=(blocks.get(f.path)??mustIsolated(worktree,['diff','--no-ext-diff','--no-color','--no-textconv',DIFF_SUBMODULES,'-U0',mb,ref,'--',`:(literal)${f.path}`])).split('\n'),body=lines.slice(Math.max(0,lines.findIndex(l=>l.startsWith('@@'))));
  f.addedLines=body.filter(l=>l.startsWith('+')).map(l=>l.slice(1));f.removedLines=body.filter(l=>l.startsWith('-')).map(l=>l.slice(1));
  if(plain)Object.assign(f,textFacts(f.status==='added'?'':show(`${mb}:${f.path}`),show(`${ref}:${f.path}`)));
 }
 return [...files.values()];
}
/** #2429: the -U0 diff of each of `paths` in mb..ref (limited by `only` as the file list was), from one Git child.
 * Renames are off and the prefixes fixed, as in the diff of one path alone; a failed read gives nothing (each file is then
 * read alone). */
function lineBlocks(worktree,mb,ref,only,paths){
 const r=git(worktree,['diff','--no-ext-diff','--no-color','--no-textconv',DIFF_SUBMODULES,'--no-renames','--src-prefix=a/','--dst-prefix=b/','-U0',mb,ref,...only],false,true);
 return r.ok?diffBlocksByPath(r.out,paths):new Map();
}
/** #2429: the text of each blob `<commit>:<path>` of `specs` (what `git show` of it prints), from one `git cat-file --batch`.
 * A name a line cannot carry, an object that is missing or not a blob, or a failed read is left out: the caller shows it
 * alone, so a failure stops as it did. */
// #2727: `isolated: false` reads as the plain `git(cwd, ['show', spec])` does (the same environment, no options): `git show`
// of a blob prints its bytes without a textconv, as cat-file does, so the base's workflows come from one child too.
function blobTexts(worktree,specs,{isolated=true}={}){
 const out=new Map(),asked=specs.filter(spec=>!/[\r\n]/.test(spec));
 if(!asked.length)return out;
 const env=isolated?isolatedGitEnv():Object.fromEntries(Object.entries(process.env).filter(([key])=>!GIT_ROUTING.test(key)));
 const p=withStdinFile(asked.join('\n')+'\n',stdin=>spawnSync('git',[...(isolated?ISOLATED_GIT_ARGS:[]),'cat-file','--batch'],{cwd:worktree,env,stdio:[stdin,'pipe','pipe'],maxBuffer:256*1024*1024}));
 if(p.error||p.status!==0)return out;
 const bytes=p.stdout;let at=0;
 for(const spec of asked){
  const end=bytes.indexOf(0x0a,at);if(end<0)break;
  const header=bytes.subarray(at,end).toString('utf8'),match=/^[0-9a-f]{40,64} (\S+) (\d+)$/.exec(header);
  if(!match){at=end+1;if(/ (?:missing|ambiguous)$/.test(header))continue;break;}
  const size=Number(match[2]),body=bytes.subarray(end+1,end+1+size);
  if(body.length!==size||bytes[end+1+size]!==0x0a)break;
  if(match[1]==='blob')out.set(spec,body.toString('utf8'));
  at=end+2+size;
 }
 return out;
}

/** M3 of the #2323 consultation: the paths whose committed change (merge-base(base, HEAD)..`ref`) touches authorization by
 * the same detection as risk-check's authorization field (authorizationPaths over localFiles), limited to `paths` when
 * given. host-session gives them to the review request and records them, so the Reviewer and the remediation rules get
 * what risk-check said. A failure gives [] (the diff text is still read, as before). */
export function localAuthorizationPaths(worktree,base,paths,ref='HEAD'){
 return localAuthorizationHits(worktree,base,paths,ref).map(h=>h.path);
}
/** #2661: the same files as localAuthorizationPaths, each with how it was found (authorizationFinding: by its changed
 * lines, its text with the word, or its path's name), for the locations of the review request. */
export function localAuthorizationHits(worktree,base,paths,ref='HEAD'){
 try{const only=paths?new Set(paths):null;return localFiles(worktree,base,ref,{paths}).filter(f=>!only||only.has(f.path)).map(authorizationFinding).filter(Boolean).map(({path,by,word})=>({path,by,word}));}catch{return [];}
}

const realOrResolved=dir=>{try{return fs.realpathSync(dir);}catch{return path.resolve(dir);}};
export function parseLightConfig(text){
 try{const c=JSON.parse(text);return c&&typeof c==='object'&&!Array.isArray(c)?c:{invalid:true};}catch{return {invalid:true};}
}

/** The config at the BASE commit (never the working tree): null only when the base tree has no such file, {invalid:true} when unreadable. */
export function localConfig(worktree,base){
 // Absence enables the light path, so it is read from the tree listing, never inferred from a failed read (fail closed).
 // #2919: the listing names the blob, and the text is read by that id (what `git show <base>:<file>` printed: a blob's
 // bytes without a textconv). Within one call (oneGitInvocation) the base's listing is read once, where the call first
 // reads the configuration, and the blob once: every read of the call sees the same configuration, as host-session's
 // diff resolves its base once at preparation. The next call reads the name where it is then. A failed listing is read
 // again (and fails as before).
 const list=()=>git(worktree,['ls-tree','-z','--full-tree',base,'--',CONFIG_FILE]);
 const l=pinnedInCall(['config listing',realOrResolved(worktree),base],()=>{const r=list();return r.ok?r:undefined;})??list();
 if(!l.ok)return {invalid:true};
 if(!l.out.trim())return null;
 const entry=/^\d{6} (\S+) ([0-9a-f]{40}|[0-9a-f]{64})\t/.exec(l.out);
 if(entry?.[1]!=='blob')return {invalid:true};
 const r=git(worktree,['cat-file','blob',entry[2]]);
 if(!r.ok)return {invalid:true};
 return parseLightConfig(r.out);
}

/** A time in minutes and seconds, as the limit and the time taken are shown (review-run, host-session, local-check). */
export const minutesSeconds=ms=>`${Math.floor(ms/60000)}分${Math.floor(ms%60000/1000)}秒`;
const valueShown=v=>{const s=[...String(JSON.stringify(v)??v).replace(/\s+/g,' ').trim()];return s.length>60?s.slice(0,59).join('')+'…':s.join('');};
export const TEST_TIMEOUT_MS=30*60*1000,TEST_TIMEOUT_MIN_MS=60*1000,TEST_TIMEOUT_MAX_MS=4*60*60*1000;
/**
 * The time limit of the test review-run runs (the declared testCommand, a --test-command, the convention test), and of
 * the test host-session runs before a re-check and local-check runs (one rule, one reader for all three): the base's
 * light-path.json may declare testTimeoutMs (an integer of milliseconds, 1 minute to 4 hours), so a suite that is correct
 * but slower than the default on a loaded machine completes instead of being cut every time (a re-check reuses the chain's
 * command, so narrowing it is no way forward there). Read at the base only, as testCommand: the change under review cannot
 * lengthen its own limit. `config` is localConfig at the base. Returns {ms} or {stop} (a declared value out of range).
 * An unreadable file keeps the default (the shorter limit; testCommand and testConventionCommand stop on it themselves).
 */
export function testTimeout(config){
 const v=config&&!config.invalid?config.testTimeoutMs:undefined;
 if(v===undefined)return {ms:TEST_TIMEOUT_MS};
 if(Number.isInteger(v)&&v>=TEST_TIMEOUT_MIN_MS&&v<=TEST_TIMEOUT_MAX_MS)return {ms:v};
 return {stop:`ASC review-run: baseの.agent-skill-chain/light-path.jsonのtestTimeoutMs（${valueShown(v)}）が、${TEST_TIMEOUT_MIN_MS}以上${TEST_TIMEOUT_MAX_MS}以下の整数（testの上限のミリ秒。1分から4時間）でない。testしていない。Reviewerを起動していない。baseの宣言を直すか消す（消せば上限は${minutesSeconds(TEST_TIMEOUT_MS)}）。`};
}

/**
 * The grace after a stop of the test review-run and local-check run (src/test-process-group.mjs): between SIGTERM to the
 * test's process group and SIGKILL to what is still there, so a test that ends what it started (a child in a group of its
 * own) is waited for. The base's light-path.json may declare testStopGraceMs (an integer of milliseconds, 1 second to 2
 * minutes); it also lengthens the grace at the time limit when longer. Read at the base only, as testTimeoutMs. Returns
 * {ms} (null without a declaration: the grace is then as before, at most STOP_GRACE_MS) or {stop} (a declared value out of
 * range). An unreadable file keeps the default.
 */
export function testStopGrace(config){
 const v=config&&!config.invalid?config.testStopGraceMs:undefined;
 if(v===undefined)return {ms:null};
 if(Number.isInteger(v)&&v>=STOP_GRACE_MIN_MS&&v<=STOP_GRACE_MAX_MS)return {ms:v};
 return {stop:`ASC review-run: baseの.agent-skill-chain/light-path.jsonのtestStopGraceMs（${valueShown(v)}）が、${STOP_GRACE_MIN_MS}以上${STOP_GRACE_MAX_MS}以下の整数（testを止める合図の後に待つミリ秒。1秒から2分）でない。testしていない。Reviewerを起動していない。baseの宣言を直すか消す（消せば待つのは最長${STOP_GRACE_MS/1000}秒）。`};
}

/** #2179 (x2179h): whether risk-check would take the change from merge-base(base, HEAD) to `ref` (the tree review-run
 * --pre-commit tests before the Host commits it) for a light docs-only change, the one path on which it runs no test and no review. */
export function docsOnlyLight(worktree,base,ref){
 const v=docsOnlyVerdict(worktree,base,ref);
 return v.docsOnly&&v.light;
}
/** Whether the change from merge-base(base, HEAD) to `ref` is docs only, and if so whether risk-check takes it light and
 * the reasons it does not (the gate's and the deploy-on-merge workflows'). An unreadable change is not docs only. */
export function docsOnlyVerdict(worktree,base,ref){
 try{
  const gate=riskGate(localFiles(worktree,base,ref),localConfig(worktree,base));
  if(!gate.stats.docsOnly)return {docsOnly:false};
  const reasons=[...gate.reasons,...localDeployWorkflows(worktree,base,ref)];
  return {docsOnly:true,light:reasons.length===0,reasons};
 }catch{return {docsOnly:false};}
}
/**
 * The names a merge into `base` gives its target branch, as a workflow's branch filters read them: the branch of a local
 * branch or of a remote-tracking ref (`origin/develop`: develop). None for a commit or a tag (a branch filter then
 * counts as matching).
 */
export function mergeTargetBranches(wt,base){
 const remotes=git(wt,['remote']),names=remotes.ok?remotes.out.split('\n').filter(Boolean):[];
 const remoteBranch=ref=>{
  const rest=ref.slice('refs/remotes/'.length),remote=names.filter(r=>rest.startsWith(`${r}/`)).sort((x,y)=>y.length-x.length)[0];
  return remote?rest.slice(remote.length+1):null;
 };
 const full=git(wt,['rev-parse','--symbolic-full-name',base]);
 const ref=full.ok?full.out.trim():'';
 if(ref.startsWith('refs/remotes/')){const b=remoteBranch(ref);return b?[b]:[];}
 if(!ref.startsWith('refs/heads/'))return [];
 // A local branch, and the branch of its upstream when that has another name (the merge goes to the remote's branch).
 const out=[ref.slice('refs/heads/'.length)],up=git(wt,['rev-parse','--symbolic-full-name',`${base}@{upstream}`]);
 const upstream=up.ok&&up.out.trim().startsWith('refs/remotes/')?remoteBranch(up.out.trim()):null;
 if(upstream&&!out.includes(upstream))out.push(upstream);
 return out;
}
/**
 * The paths the push of this merge changes, as a workflow's path filters read them: both sides of a rename from
 * merge-base(base, HEAD) to `ref`. None (a path filter then counts as matching) when that cannot be confirmed: the diff
 * cannot be read; the change has more than 1,000 commits (GitHub then runs the workflow whatever the paths); or a path may
 * land elsewhere in the merge (the base moved or removed a changed file, or the directory of an added one, so Git's rename
 * detection can carry the change to a path the diff does not name).
 */
export function mergePushPaths(wt,base,ref='HEAD',{mergeBase}={}){
 try{
  const mb=mergeBase??mergeBaseOf(wt,base);
  const paths=mustIsolated(wt,['diff','--no-ext-diff',DIFF_SUBMODULES,'--no-renames','--name-only','-z',mb,ref]).split('\0').filter(Boolean);
  if(!paths.length||paths.length>MAX_READ_FILES)return [];
  // HEAD's commits, and one more for the commit of a tree that is not committed yet.
  if(Number(mustIsolated(wt,['rev-list','--count',`${mb}..HEAD`]).trim())>=1000)return [];
  const literal=ps=>ps.map(p=>`:(literal)${p}`);
  const files=rev=>new Set(mustIsolated(wt,['ls-tree','-r','--name-only','-z',rev,'--',...literal(paths)]).split('\0').filter(Boolean));
  const atBase=files(base),atMergeBase=files(mb);
  const dirs=[...new Set(paths.filter(p=>!atMergeBase.has(p)).map(p=>p.slice(0,Math.max(0,p.lastIndexOf('/')))).filter(Boolean))];
  const dirsAtBase=dirs.length?new Set(mustIsolated(wt,['ls-tree','-d','--name-only','-z',base,'--',...literal(dirs)]).split('\0').filter(Boolean)):new Set();
  const lands=p=>atMergeBase.has(p)?atBase.has(p):(p.lastIndexOf('/')<0||dirsAtBase.has(p.slice(0,p.lastIndexOf('/'))));
  return paths.every(lands)?paths:[];
 }catch{return [];}
}
/** Reasons for the base's workflows that can run on this merge (into `base`, changing merge-base(base, HEAD)..`ref`) and
 * deploy; a workflow that cannot be read counts as a deploy (fail closed). `mergeBase` as in localFiles. */
function localDeployWorkflows(wt,base,ref='HEAD',{mergeBase}={}){
 const top=git(wt,['rev-parse','--show-toplevel']);
 if(!top.ok)return ['.github/workflows: repository top is unreadable (treated as deploy on merge)'];
 const cwd=top.out.trim(),l=git(cwd,['ls-tree','--full-name','-z',base,'--','.github/workflows/']);
 if(!l.ok)return ['.github/workflows: unreadable at the base (treated as deploy on merge)'];
 const entries=[],bad=[];
 // The workflows GitHub runs: .yml and .yaml files (blobs, not links or directories) directly in the directory, as
 // merge-check reads them from the contents API (type file).
 const names=l.out.split('\0').filter(Boolean).map(rec=>/^(\d+) (\w+) [0-9a-f]+\t(.*)$/s.exec(rec)).filter(m=>m&&m[2]==='blob'&&m[1]!=='120000'&&isWorkflowFile(m[3])).map(m=>m[3]);
 // #2727: all of them from one cat-file (a file it does not give is read alone, as before, so an unreadable one still counts).
 const texts=blobTexts(cwd,names.map(name=>`${base}:${name}`),{isolated:false});
 for(const name of names){const spec=`${base}:${name}`,t=texts.has(spec)?{ok:true,out:texts.get(spec)}:git(cwd,['show',spec]);if(t.ok)entries.push({name,text:t.out});else bad.push(`${name}: unreadable at the base (treated as deploy on merge)`);}
 return [...bad,...deployReasons(entries,{branches:mergeTargetBranches(cwd,base),paths:mergePushPaths(cwd,base,ref,{mergeBase})})];
}

/** #2413: whether the change from merge-base(base, HEAD) to `ref` (a commit, or the tree review-run --pre-commit tests)
 * adds, changes or removes a file of the test area (a test file, its helpers and fixtures: the files light path never
 * takes; a rename counts both of its paths). review-run --pre-commit then runs the base's declared testConventionCommand.
 * A diff that cannot be read throws. */
export function changesTests(worktree,base,ref){
 const top=mustIsolated(worktree,['rev-parse','--show-toplevel']).trim();
 return mustIsolated(top,['diff','--no-ext-diff',DIFF_SUBMODULES,'--no-renames','--name-only','-z',mergeBaseOf(top,base),ref]).split('\0').some(p=>p&&(isTest(p)||isTestArea(p)));
}

const MAX_LISTED=10,MAX_READ_FILES=200,MAX_READ_BYTES=1024*1024;
// #2179: the next step for a dirty tree. A work note left by a previous session (HANDOFF.md) made resumed Agents add it
// to .git/info/exclude, which every worktree of the repository shares, or move the user's file out of the repository.
export const UNCOMMITTED_NEXT='未commitの変更がある間はlight pathを判定しない（normalのまま）。変更に含めるfileはcommitしてから、もう一度risk-checkを実行する。'+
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
 const files=diffFiles(must(top,['diff','--no-ext-diff','--no-color','--no-textconv',DIFF_SUBMODULES,'--src-prefix=a/','--dst-prefix=b/','-U0','HEAD']));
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

/** Gate over the local diff, plus the clean-tree and deploy-on-merge checks. #2179 (design C): only a docs-only change
 * is light, so risk-check runs no test (review-run runs the project's test before the review). */
// #2919: one call for the reads an object id fixes (oneGitInvocation).
export function riskCheck(worktree,base,options){return oneGitInvocation(()=>riskCheckNow(worktree,base,options));}
function riskCheckNow(worktree,base,{distribution=null}={}){
 const out={schema:'asc-risk-check/v1',worktree,base,mergeBase:null,head:null,path:'normal',review:undefined,uncommitted:undefined,authorization:undefined,config:null,reasons:[],stats:{files:0,nonTestFiles:0,nonTestLines:0,docsOnly:false},files:[],digest:null,tier:'normal',tierReasons:[]};
 try{
  out.head=must(worktree,['rev-parse','HEAD']).trim();out.mergeBase=mergeBaseOf(worktree,base);
  const dirty=uncommittedOf(worktree);
  // #2179: a dirty tree is still normal (never light), but the refusal names the files and the next step,
  // and the rest of the output (files, authorization, review) is still given: a refusal used to end here with files []
  // and no authorization rules, and a resumed Agent took that for "no change" and went on to the review without them.
  const dirtyReasons=dirty?[`uncommitted changes (${dirty.count} ${dirty.count===1?'entry':'entries'}: ${dirty.listed.join(', ')}${dirty.count>dirty.listed.length?`, ${dirty.count-dirty.listed.length} more`:''}); commit before risk-check, then run it again (files and digest cover merge-base..HEAD only)`]:[];
  if(dirty){out.uncommitted=dirty;out.reasons.push(...dirtyReasons);}
  // #2900: merge-base(base, HEAD) is read once here and given to every later read (it was computed 4 times a run).
  const mergeBase=out.mergeBase;
  const files=localFiles(worktree,base,'HEAD',{mergeBase}),cfg=localConfig(worktree,base),gate=riskGate(files,cfg);
  // #2161: the authorization rules for the implementer before the review; undefined (left out of the JSON) otherwise.
  // A dirty tree adds its uncommitted lines, so the rules reach a change that is not committed yet (over-inclusive).
  const unread=[];
  out.authorization=riskAuthorization(dirty?[...files,...pendingFiles(worktree,unread)]:files);
  if(unread.length)Object.assign(out.uncommitted,{notReadForAuthorization:unread.slice(0,MAX_LISTED),notReadCount:unread.length});
  // Which config decided it: absent means on by default, so a stale local base is visible in the output.
  out.config=cfg===null?'absent (on by default)':cfg.invalid||(cfg.enabled!==undefined&&typeof cfg.enabled!=='boolean')?'invalid':cfg.enabled===false?'disabled':'present';
  // The tier: a dirty tree is normal (the tier is of the committed change). A deploy on merge keeps small-code and is named
  // (deployOnMerge), as merge-check then takes less after the first review (isTestFile).
  if(!dirty)Object.assign(out,{tier:gate.tier,tierReasons:gate.tierReasons});else out.tierReasons=dirtyReasons;
  Object.assign(out,{reasons:[...out.reasons,...gate.reasons],stats:gate.stats,files:files.map(f=>f.path),digest:createHash('sha256').update(must(worktree,['diff','--no-ext-diff','--no-color','--no-textconv',DIFF_SUBMODULES,out.mergeBase,'HEAD'],true)).digest('hex')});
  const deploy=localDeployWorkflows(worktree,base,'HEAD',{mergeBase});out.reasons.push(...deploy);
  // A plain-document change the light path does not take here (a deploy on merge, a review record) still meets every
  // small-code condition: it is small-code, as merge-check's tier reads it.
  // (CodeRabbit on da9bdff20) Only without a reason against the tier (smallCode:false, its limits): else normal.
  if(out.tier==='docs'&&(deploy.length||gate.deployOnMerge||out.reasons.length>gate.reasons.length))out.tier=gate.tierReasons.length?'normal':'small-code';
  if(out.tier==='small-code')out.deployOnMerge=gate.deployOnMerge||deploy.length>0;
  // #2179: what the implementer recorded before writing (src/method-check.mjs): a record beside the decision, never a
  // reason (a reason would make the path normal). Committed changes only; left out when there is none to read.
  if(!dirty)out.method=methodRecord(worktree,base,{mergeBase})??undefined;
 }catch(error){out.reasons.push(error.message);out.tier='normal';out.tierReasons=[error.message];}
 out.path=out.reasons.length?'normal':'light';
 if(out.path==='normal'&&out.tier==='docs')out.tier='normal';
 // #2843: the comparison with the official release (riskDistribution of src/distribution-match.mjs, given by the CLI and
 // review-run, so a hook that reads this module's settings does not load it). The light path is not changed by it.
 if(distribution&&out.path==='normal'&&out.head&&out.mergeBase&&!out.uncommitted&&out.files.includes('.agent-skill-chain/runtime.json'))out.distribution=distribution(worktree,out.mergeBase,out.head)??undefined;
 if(out.path==='normal')out.review=out.distribution?.kind==='distribution-only'?distributionReview(out):reviewLaunch(worktree,base);
 return out;
}
/** #2179 (C4): the whole result as a file in a new directory (not removed here), for the light path, whose stdout is the one verdict line. Returns the path, or null when it cannot be
 * written (the CLI then prints the JSON as before: nothing is lost). */
export function saveResult(result){
 try{
  const dir=path.resolve(fs.mkdtempSync(path.join(os.tmpdir(),'asc-risk-check-'))),file=path.resolve(dir,'risk-check.json'); // absolute even with a relative TMPDIR: the path is read from another cwd
  fs.writeFileSync(file,JSON.stringify(result)+'\n',{mode:0o600});return file;
 }catch{return null;}
}

/** #2843: the next step of a change whose every path matches the official release: no Reviewer, merge-check --distribution. */
function distributionReview(r){
 return `独立レビューは要らない（変更のすべてのpathが公式の配布物 ${r.distribution.release.tag} と一致する）。必須の検査は要る。PRを作り、このrepositoryのcheckoutで\`merge-check <owner/repo> <PR> --head <完全HEAD> --base <マージ先> --distribution\`を実行する（Releaseの取得と照合をやり直す）。`;
}
/** #2179: the first line of the CLI's stdout: the decision and the next step, before the JSON (which starts on line 2). */
export function verdictLine(r,jsonFile){
 // #2179: the record comes before the pointer to the JSON: the path of the saved JSON stays the end of the line.
 const method=r.method?`${methodLine(r.method)} `:'';
 if(r.uncommitted)return `ASC risk-check: uncommitted changes (${r.uncommitted.count}) — commit them, then run risk-check again; this result is not the decision. JSONは2行目以降。`;
 if(r.path==='light')return `ASC risk-check: path=light head=${String(r.head).slice(0,9)} digest=${r.digest} — 独立レビューは省ける。次: 自己確認をして、PRに\`ASC path=light\`の1行を残す（light-path.md）。${method}${jsonFile?`全結果のJSON: ${jsonFile}`:'JSONは2行目以降。'}`;
 // The tier follows the reasons: the start of the line keeps its form (bench and review-run read it).
 const tier=r.tier!=='small-code'?'':r.deployOnMerge?'段: small-code（mergeで公開・反映される構成：初回の独立レビューでHighもMediumも無ければ、再確認なしでmergeできる。その後は試験のfileだけの変更とbaseのclean mergeだけ足せる。light-path.md「小さなコードの段」）。':'段: small-code（初回の独立レビューでHighが無ければ、再確認なしで是正のcommitを足してmergeできる。light-path.md「小さなコードの段」）。';
 if(r.distribution?.kind==='distribution-only')return `ASC risk-check: path=normal distribution=only — ${r.review} ${method}${jsonFile?`全結果のJSON: ${jsonFile}`:'JSONは2行目以降。'}`;
 if(r.distribution?.kind==='mixed')return `ASC risk-check: path=normal distribution=mixed — 独立レビューを行う。公式の配布物と一致する${r.distribution.excluded}個のpathはReviewerに渡さない（review-runが行う。手順はJSONの\`review\`）。理由: ${String(r.reasons[0]??'(none)').replace(/\s+/g,' ').slice(0,200)}${r.reasons.length>1?` ほか${r.reasons.length-1}件`:''}。${tier}${method}JSONは2行目以降。`;
 return `ASC risk-check: path=normal — 独立レビューを行う（手順はJSONの\`review\`）。理由: ${String(r.reasons[0]??'(none)').replace(/\s+/g,' ').slice(0,200)}${r.reasons.length>1?` ほか${r.reasons.length-1}件`:''}。${tier}${method}JSONは2行目以降。`;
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
 // #2179 (integration): review-run first: it builds the request (the original verbatim), runs the test, launches and summarizes in one call.
 return `独立レビューが要る（経路：${skillFile('skills/asc/references/review.md',packageRoot)}#独立レビューの経路を選ぶ）。Claude Codeでは\`node ${cli} review-run ${wt} --base ${base}\``+
  '（元要求の原文は会話の記録から取り込むので引数を足さない。本文が会話に無いIssueだけ--issue <N>。test・起動も行う）。使えなければ1回の呼出しで依頼を"$D/request.md"に書き、起動して結果を読む（固定の/tmp名を使わない）：'+
  `\`D=$(mktemp -d); <依頼を"$D/request.md"へ書く>; node ${cli} host-session claude ${wt} --name '<Issue> 独立レビュー' --diff-base ${base} --prompt-file "$D/request.md" --output-dir "$D/review" && cat "$D/review/result.txt"\``+
  '（出力の最後の行にも結果とstatus.jsonのpathが出る。モデルはASCが決めるので`--model`は付けない。待機の上限は`--timeout-ms`で指定し、外部の`timeout`で包まない）。'+
  REVIEW_REQUEST_BRIEF+
  '版の更新は`--distribution`で公式の配布物と一致するpathを除ける。'+
  '`host-session claude-subagent`とasc-independent-reviewerは、この起動が`unsupported-version`か`authentication`で失敗したときだけ、その失敗の出力の手順で使う。';
}
