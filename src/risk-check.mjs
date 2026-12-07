import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {riskAuthorization} from './authz-guidance.mjs';

/**
 * Light path gate (#2116). A small low-risk change may skip independent review only when this deterministic,
 * fail-closed gate says `light`; the Agent can only escalate to `normal`. Read-only except for running the
 * project's declared testCommand. The config is read from the BASE commit, so a change cannot change its own gate.
 * The output is not a review and not a merge permission.
 */
const rx=(category,...patterns)=>patterns.map(p=>({category,pattern:new RegExp(p,'i')}));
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
const DOCS=/\.(md|mdx|txt|rst|adoc)$/i;
// Authorization logic can live in any file (src/doc.mjs with canEdit): a changed line naming it makes the change normal
// (#2116 pilot: an authorization change in src/access.mjs passed the path list). Over-inclusive on purpose.
const AUTHZ_WORDS=new Set(['admin','admins','administrator','owner','owners','ownership','permission','permissions','perm','perms','role','roles','editor','editors','viewer','viewers','collaborator','collaborators','acl','acls','rbac','abac','authz','authorize','authorise','authorized','authorised','authorization','authorisation','privilege','privileges','access','policy','policies','grant','grants','granted','deny','denied','forbid','forbidden','allow','allowed','allowlist','tenant','tenants','staff','superuser','sudo','auth','principal','user','users','actor','account','permit','permits','permitted','privileged','accessible','accessed','administration','administrative','authorizer','authorizes','authorises','denies','denylist','blocklist','forbids','grantee','tenancy','superadmin','isadmin','userperms']);
// Each identifier is split at _ - and camelCase, so is_admin, userIsAdmin, hasPermission and editor_ids are seen; a compound
// starting with can (canEdit, can_delete) names a capability. Comment lines are not read.
const words=id=>id.replace(/([A-Z]+)([A-Z][a-z])/g,'$1_$2').replace(/([a-z])([A-Z0-9])/g,'$1_$2').replace(/([0-9])([A-Za-z])/g,'$1_$2').toLowerCase().split(/[_0-9]+/).filter(Boolean);
const authzLine=l=>{const code=l.replace(/\/\*.*?\*\//g,' ');if(/^\s*(?:\/\/|#(?:\s|$)|\*(?:\s|$)|\/\*)/.test(code))return false;
 return (code.match(/[A-Za-z][A-Za-z0-9_]*/g)??[]).some(id=>{const parts=words(id);return parts.some(w=>AUTHZ_WORDS.has(w))||parts.some((w,i)=>w==='can'&&i<parts.length-1);})||/\.can\s*\(/.test(code);};
/** Whether a changed file (not a document) has a changed line naming authorization (also used by src/authz-guidance.mjs). */
export const changesAuthorization=f=>!DOCS.test(f.path)&&[...(f.addedLines??[]),...(f.removedLines??[])].some(authzLine);
const CONFIG_FILE='.agent-skill-chain/light-path.json';
const DEPLOY=/\b(deploy\w*|release\w*|publish\w*|gh-pages|actions-gh-pages|pages-deploy|rsync|s3 sync|wrangler|vercel|netlify|flyctl|semantic-release|helm upgrade|kubectl apply|terraform apply|docker push|twine upload|cargo publish|gem push|npm publish|gh release)\b/i;
const posInt=(v,d)=>Number.isInteger(v)&&v>0?v:d;
const isTest=p=>TEST_FILE.some(r=>r.test(p)),isTestInfra=p=>TEST_INFRA.some(r=>r.test(p));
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
 if(files.length>maxFiles)reasons.push(`${files.length} files changed (max ${maxFiles})`);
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
 return {path:reasons.length?'normal':'light',reasons,stats:{files:files.length,nonTestLines,docsOnly}};
}

/** Workflows (as {name,text}) that run on push and look like deploy or release: such a merge ships the change. */
const MERGE_TRIGGER=/^\s*["']?(?:push|workflow_run|release)["']?\s*:|\bon["']?\s*:\s*\{[\s\S]*?\b(?:push|workflow_run|release)\b|\bon["']?\s*:\s*(?:push|workflow_run|release)\b|\bon["']?\s*:\s*\[[^\]]*\b(?:push|workflow_run|release)\b|^\s*-\s*(?:push|workflow_run|release)\s*$/m;
export function deployWorkflows(entries){
 // Merge-triggered: push, workflow_run, release, or a pull_request(_target) that reacts to `closed` (over-inclusive on purpose).
 return entries.filter(({text})=>(MERGE_TRIGGER.test(text)||(/\bpull_request(?:_target)?\b/.test(text)&&/\bclosed\b/.test(text)))&&DEPLOY.test(text)).map(e=>e.name);
}

function git(cwd,args,raw=false){
 const p=spawnSync('git',args,{cwd,maxBuffer:256*1024*1024});
 if(p.error||p.status!==0)return {ok:false,out:null,err:String(p.stderr??p.error?.message??'').trim()};
 return {ok:true,out:raw?p.stdout:p.stdout.toString('utf8')};
}
function must(cwd,args,raw){const r=git(cwd,args,raw);if(!r.ok)throw Error(`git ${args[0]} failed: ${r.err.slice(0,300)}`);return r.out;}
const mergeBaseOf=(wt,base)=>must(wt,['merge-base',base,'HEAD']).trim();

/** The files changed between merge-base(base, HEAD) and HEAD, with rename detection, binary and submodule marks. */
export function localFiles(worktree,base){
 const mb=mergeBaseOf(worktree,base),files=new Map();
 // Paths are repo-root relative: run every command from the top, also when the worktree is a subdirectory.
 const top=must(worktree,['rev-parse','--show-toplevel']).trim();worktree=top;
 const ns=must(worktree,['diff','--no-ext-diff','--no-color','-M','--name-status','-z',mb,'HEAD']).split('\0');
 for(let i=0;i<ns.length&&ns[i];){
  const s=ns[i++][0],a=ns[i++],b=/[RC]/.test(s)?ns[i++]:a;
  files.set(b,{path:b,status:{A:'added',M:'modified',D:'removed',R:'renamed',C:'copied'}[s]??'other',additions:0,deletions:0,binary:false,submodule:false,modeChange:false,symlink:false,addedLines:[],removedLines:[]});
 }
 const nu=must(worktree,['diff','--no-ext-diff','--no-color','-M','--numstat','-z',mb,'HEAD']).split('\0');
 for(let i=0;i<nu.length&&nu[i];){
  const rec=nu[i++],t1=rec.indexOf('\t'),t2=rec.indexOf('\t',t1+1),a=rec.slice(0,t1),d=rec.slice(t1+1,t2),p=rec.slice(t2+1);let path=p;
  if(p==='')path=(i++,nu[i++]);
  const f=files.get(path);if(!f)continue;
  if(a==='-'||d==='-')f.binary=true;else{f.additions=Number(a);f.deletions=Number(d);}
 }
 // --no-renames keeps every raw record at 2 -z fields (a rename is already normal through its status).
 const raw=must(worktree,['diff','--no-ext-diff','--no-color','--no-renames','--raw','-z',mb,'HEAD']).split('\0');
 for(let i=0;i<raw.length&&raw[i];i+=2){
  const m=/^:(\d+) (\d+) /.exec(raw[i]),f=files.get(raw[i+1]);if(!m||!f)continue;
  if(m[1]==='160000'||m[2]==='160000')f.submodule=true;
  if(m[1]==='120000'||m[2]==='120000')f.symlink=true;
  if(m[1]!==m[2]&&m[1]!=='000000'&&m[2]!=='000000')f.modeChange=true;
 }
 for(const f of files.values()){
  if(f.binary||f.submodule||f.status==='removed')continue;
  const plain=f.status==='added'||f.status==='modified';
  const lines=must(worktree,['diff','--no-ext-diff','--no-color','--no-textconv','-U0',mb,'HEAD','--',`:(literal)${f.path}`]).split('\n'),body=lines.slice(Math.max(0,lines.findIndex(l=>l.startsWith('@@'))));
  f.addedLines=body.filter(l=>l.startsWith('+')).map(l=>l.slice(1));f.removedLines=body.filter(l=>l.startsWith('-')).map(l=>l.slice(1));
  if(plain)Object.assign(f,textDeltas(f.status==='added'?'':must(worktree,['show',`${mb}:${f.path}`]),must(worktree,['show',`HEAD:${f.path}`])));
 }
 return [...files.values()];
}

/** The config at the BASE commit (never the working tree): null only when the base tree has no such file, {invalid:true} when unreadable. */
export function localConfig(worktree,base){
 // Absence enables the light path, so it is read from the tree listing, never inferred from a failed read (fail closed).
 const l=git(worktree,['ls-tree','--full-tree','--name-only',base,'--',CONFIG_FILE]);
 if(!l.ok)return {invalid:true};
 if(!l.out.trim())return null;
 const r=git(worktree,['show',`${base}:${CONFIG_FILE}`]);
 if(!r.ok)return {invalid:true};
 try{const c=JSON.parse(r.out);return c&&typeof c==='object'&&!Array.isArray(c)?c:{invalid:true};}catch{return {invalid:true};}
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

/** Gate over the local diff, plus the clean-tree, deploy-on-merge and testCommand checks. */
export function riskCheck(worktree,base){
 const out={schema:'asc-risk-check/v1',worktree,base,mergeBase:null,head:null,path:'normal',authorization:undefined,config:null,reasons:[],stats:{files:0,nonTestLines:0,docsOnly:false},files:[],digest:null};
 try{
  out.head=must(worktree,['rev-parse','HEAD']).trim();out.mergeBase=mergeBaseOf(worktree,base);
  if(must(worktree,['status','--porcelain']).trim()){out.reasons.push('uncommitted changes; commit before risk-check');return out;}
  const files=localFiles(worktree,base),cfg=localConfig(worktree,base),gate=riskGate(files,cfg);
  // #2161: the authorization rules for the implementer before the review; undefined (left out of the JSON) otherwise.
  out.authorization=riskAuthorization(files);
  // Which config decided it: absent means on by default, so a stale local base is visible in the output.
  out.config=cfg===null?'absent (on by default)':cfg.invalid||(cfg.enabled!==undefined&&typeof cfg.enabled!=='boolean')?'invalid':cfg.enabled===false?'disabled':'present';
  Object.assign(out,{reasons:[...gate.reasons],stats:gate.stats,files:files.map(f=>f.path),digest:createHash('sha256').update(must(worktree,['diff','--no-ext-diff','--no-color','--no-textconv',out.mergeBase,'HEAD'],true)).digest('hex')});
  out.reasons.push(...localDeployWorkflows(worktree,base));
  if(!out.reasons.length&&!out.stats.docsOnly&&Array.isArray(cfg?.testCommand)){
   const t=spawnSync(cfg.testCommand[0],cfg.testCommand.slice(1),{cwd:worktree,stdio:['ignore',2,2],timeout:30*60*1000});
   if(t.status!==0)out.reasons.push(`testCommand failed (${t.error?t.error.message:`exit ${t.status??t.signal}`})`);
   else{
    const h=git(worktree,['rev-parse','HEAD']),s=git(worktree,['status','--porcelain']);
    if(!h.ok||!s.ok||h.out.trim()!==out.head||s.out.trim())out.reasons.push('testCommand changed the worktree; review, commit and run risk-check again');
   }
  }
 }catch(error){out.reasons.push(error.message);}
 out.path=out.reasons.length?'normal':'light';
 return out;
}
