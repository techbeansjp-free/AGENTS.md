import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';

/**
 * Light path gate (#2116). A small low-risk change may skip independent review only when this deterministic,
 * fail-closed gate says `light`; the Agent can only escalate to `normal`. Read-only except for running the
 * project's declared testCommand. The config is read from the BASE commit, so a change cannot enable itself.
 * The output is not a review and not a merge permission.
 */
const rx=(category,...patterns)=>patterns.map(p=>({category,pattern:new RegExp(p,'i')}));
export const PROTECTED=[
 ...rx('auth/permission/secret/billing/personal data','auth','login','session','permission','acl','rbac','role','secret','credential','token','password','crypt','billing','payment','invoice','pii','privacy','personal'),
 ...rx('schema/migration/persistence','migrat','schema','\\.sql$','prisma','(^|/)db/','database','repositor','persist','model'),
 ...rx('public API/wire format','api','openapi','swagger','\\.proto$','graphql','route','endpoint','contract','(^|/)public/'),
 ...rx('dependencies/lockfiles','(^|/)package\\.json$','lock','(^|/)Gemfile','(^|/)go\\.(mod|sum)$','(^|/)Cargo\\.toml$','(^|/)pyproject\\.toml$','(^|/)requirements[^/]*\\.txt$','(^|/)composer\\.json$','\\.csproj$','(^|/)pom\\.xml$','(^|/)build\\.gradle'),
 ...rx('CI/build/deploy/release','^\\.github/','\\.gitlab-ci','^\\.circleci/','Jenkinsfile','Dockerfile','docker-compose','(^|/)Makefile','\\.tf$','(^|/)(k8s|helm|deploy|release|infra)/','\\.config\\.[cm]?[jt]s$','tsconfig','(vite|webpack|rollup|babel|eslint)','\\.npmrc'),
 ...rx('hooks/permissions','^\\.claude/','^\\.codex/','^\\.husky/','\\.githooks','settings\\.json$','\\.env'),
 ...rx('agent instruction files','(^|/)AGENTS\\.md$','(^|/)CLAUDE\\.md$','(^|/)GEMINI\\.md$','(^|/)skills/','^\\.agents/','^\\.agent-skill-chain/','^\\.cursor/','\\.mdc$')
];
const TEST_FILE=[/(^|\/)(tests?|__tests__|spec|specs)\//i,/(^|\/)test_[^/]+$|_test\.[^/]+$|\.(test|spec)\.[^/]+$/i];
const SKIP=/\b(?:it|test|describe|context)\.(?:skip|todo)\b|\bx(?:it|describe|test)\s*\(|@pytest\.mark\.(?:skip|xfail)|\bt\.Skip(?:Now|f)?\(|@(?:Disabled|Ignore)\b|\bskip\s*\(|#\[ignore\]/;
const DOCS=/\.(md|mdx|txt|rst|adoc)$/i;
const CONFIG_FILE='.agent-skill-chain/light-path.json';
const DEPLOY=/\b(deploy|release|publish|npm publish|docker push|terraform apply|kubectl apply|gh release)\b/i;
const posInt=(v,d)=>Number.isInteger(v)&&v>0?v:d;
const isTest=p=>TEST_FILE.some(r=>r.test(p));

/** Pure gate over the changed files and the parsed config (null, or {invalid:true} for an unreadable one). */
export function riskGate(files,config){
 const reasons=[],cfg=config&&typeof config==='object'?config:null;
 if(cfg?.invalid)reasons.push('invalid light-path.json');
 else if(!cfg||cfg.enabled!==true)reasons.push('light path is not enabled (.agent-skill-chain/light-path.json enabled:true)');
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
  if(isTest(f.path)&&(f.addedLines??[]).some(l=>SKIP.test(l)))reasons.push(`${f.path}: adds a test skip or disable marker`);
  const hit=PROTECTED.find(p=>p.pattern.test(f.path));
  if(hit){anyProtected=true;reasons.push(`${f.path}: protected path (${hit.category})`);}
  else if(extra.some(r=>r.test(f.path))){anyProtected=true;reasons.push(`${f.path}: protected path (config.protectedPaths)`);}
 }
 const docsOnly=files.length>0&&!anyProtected&&files.every(f=>DOCS.test(f.path));
 if(!docsOnly&&files.length&&!(Array.isArray(cfg?.testCommand)&&cfg.testCommand.length&&cfg.testCommand.every(s=>typeof s==='string')))reasons.push('testCommand is not set for a change that is not docs only');
 return {path:reasons.length?'normal':'light',reasons,stats:{files:files.length,nonTestLines,docsOnly}};
}

/** Workflows (as {name,text}) that run on push and look like deploy or release: such a merge ships the change. */
export function deployWorkflows(entries){
 return entries.filter(({text})=>(/^\s*push\s*:/m.test(text)||/\bon\s*:\s*push\b/.test(text)||/\bon\s*:\s*\[[^\]]*\bpush\b/.test(text)||/^\s*-\s*push\s*$/m.test(text))&&DEPLOY.test(text)).map(e=>e.name);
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
 const ns=must(worktree,['diff','--no-ext-diff','--no-color','-M','--name-status','-z',mb,'HEAD']).split('\0');
 for(let i=0;i<ns.length&&ns[i];){
  const s=ns[i++][0],a=ns[i++],b=/[RC]/.test(s)?ns[i++]:a;
  files.set(b,{path:b,status:{A:'added',M:'modified',D:'removed',R:'renamed',C:'copied'}[s]??'other',additions:0,deletions:0,binary:false,submodule:false,addedLines:[]});
 }
 const nu=must(worktree,['diff','--no-ext-diff','--no-color','-M','--numstat','-z',mb,'HEAD']).split('\0');
 for(let i=0;i<nu.length&&nu[i];){
  const [a,d,p]=nu[i++].split('\t');let path=p;
  if(p==='')path=(i++,nu[i++]);
  const f=files.get(path);if(!f)continue;
  if(a==='-'||d==='-')f.binary=true;else{f.additions=Number(a);f.deletions=Number(d);}
 }
 const raw=must(worktree,['diff','--no-ext-diff','--no-color','--raw','-z',mb,'HEAD']).split('\0');
 for(let i=0;i<raw.length&&raw[i];i+=2){const m=/^:(\d+) (\d+) /.exec(raw[i]),f=files.get(raw[i+1]);if(m&&f&&(m[1]==='160000'||m[2]==='160000'))f.submodule=true;}
 for(const f of files.values()){
  if(f.binary||f.submodule||f.status==='removed')continue;
  f.addedLines=must(worktree,['diff','--no-ext-diff','--no-color','--no-textconv','-U0',mb,'HEAD','--',f.path]).split('\n').filter(l=>l.startsWith('+')&&!l.startsWith('+++')).map(l=>l.slice(1));
 }
 return [...files.values()];
}

/** The config at the BASE commit (never the working tree): null when absent, {invalid:true} when unreadable. */
export function localConfig(worktree,base){
 const r=git(worktree,['show',`${base}:${CONFIG_FILE}`]);
 if(!r.ok)return null;
 try{const c=JSON.parse(r.out);return c&&typeof c==='object'&&!Array.isArray(c)?c:{invalid:true};}catch{return {invalid:true};}
}

function localDeployWorkflows(wt,base){
 const l=git(wt,['ls-tree','--name-only',base,'.github/workflows/']);
 if(!l.ok)return [];
 return deployWorkflows(l.out.split('\n').filter(Boolean).map(name=>({name,text:git(wt,['show',`${base}:${name}`]).out??''})));
}

/** Gate over the local diff, plus the clean-tree, deploy-on-merge and testCommand checks. */
export function riskCheck(worktree,base){
 const out={schema:'asc-risk-check/v1',worktree,base,mergeBase:null,head:null,path:'normal',reasons:[],stats:{files:0,nonTestLines:0,docsOnly:false},files:[],digest:null};
 try{
  out.head=must(worktree,['rev-parse','HEAD']).trim();out.mergeBase=mergeBaseOf(worktree,base);
  if(must(worktree,['status','--porcelain']).trim()){out.reasons.push('uncommitted changes; commit before risk-check');return out;}
  const files=localFiles(worktree,base),gate=riskGate(files,localConfig(worktree,base));
  Object.assign(out,{reasons:[...gate.reasons],stats:gate.stats,files:files.map(f=>f.path),digest:createHash('sha256').update(must(worktree,['diff','--no-ext-diff','--no-color','--no-textconv',out.mergeBase,'HEAD'],true)).digest('hex')});
  for(const w of localDeployWorkflows(worktree,base))out.reasons.push(`${w}: runs on push and deploys or releases (deploy on merge)`);
  const cfg=localConfig(worktree,base);
  if(!out.reasons.length&&!out.stats.docsOnly&&Array.isArray(cfg?.testCommand)){
   const t=spawnSync(cfg.testCommand[0],cfg.testCommand.slice(1),{cwd:worktree,stdio:['ignore',2,2],timeout:30*60*1000});
   if(t.status!==0)out.reasons.push(`testCommand failed (${t.error?t.error.message:`exit ${t.status??t.signal}`})`);
  }
 }catch(error){out.reasons.push(error.message);}
 out.path=out.reasons.length?'normal':'light';
 return out;
}
