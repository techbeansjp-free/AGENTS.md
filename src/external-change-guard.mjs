/** #2062: the decision of the PreToolUse hook on a Bash command that changes something outside the machine (cloud,
 * cluster, infrastructure state, a public registry, GitHub releases and workflows) or that cannot be undone in another
 * place (git reset --hard outside the session's worktree, git worktree remove --force, closing Issues/PRs in a loop or
 * by xargs). It only asks (permissionDecision 'ask'), never denies: the owner confirms, and an unattended run (claude -p)
 * does not run it and gets the reason. Read-only verbs (plan, describe, list, get, --dry-run) pass. The default list is
 * small; the owner adds operations by the Host's permissions.ask and turns this list off with ASC_EXTERNAL_CHANGE_ASK=0.
 * It reads the command text lexically (src/bash-writes.mjs; sh -c, eval, a shell's here-document, $(…) and wrappers
 * such as env, sudo, time, xargs, npx are read too) and, for git reset --hard only, stats `.git` upwards: no process, no
 * network. A command without a listed word gives null before lexing. Errors are the caller's: it fails open. */
import fs from 'node:fs';
import path from 'node:path';
import {lex,substitutionsIn} from './bash-writes.mjs';

const P=path.posix;
// A Bash command without one of these words cannot be in the list (checked before lexing).
const HINT=/\b(?:terraform|tofu|terragrunt|pulumi|cdk|sam|serverless|sls|aws|gcloud|az|kubectl|oc|helm|ansible-playbook|firebase|vercel|netlify|flyctl|fly|wrangler|publish|unpublish|deprecate|push|release|workflow|rerun|close|reset|worktree|repo)\b/;
const SEP=new Set(['&&','||',';;','|&','|',';','&','(',')','\n']);
const SHELL=/^(?:ba|z|da|k)?sh$/;
const WRAPPERS=new Set(['sudo','doas','command','builtin','exec','nohup','nice','time','env','timeout','xargs','npx','bunx','pnpx','!','{','}','then','else','elif','if','while','until']);
// Options of the wrappers that take the next word (sudo -u root, env -u V, nice -n 10, xargs -I {}, npx -p pkg).
const OPTION_ARG={sudo:/^-[ugpChDRTUr]$/,doas:/^-[uC]$/,nice:/^-n$/,env:/^-[uCS]$/,timeout:/^-[sk]$/,exec:/^-a$/,xargs:/^-[IdEnLPsa]$/,npx:/^(?:-p|--package)$/};
// aws options before the service that take the next word.
const AWS_ARG=/^--(?:profile|region|output|endpoint-url|query|ca-bundle|cli-read-timeout|cli-connect-timeout|color)$/;
// Whether a word is the long option, or a prefix of it as argparse (awscli) accepts: --source-reg, --endpoint=x.
const abbreviates=(v,opt)=>v.length>2&&v.startsWith('--')&&opt.startsWith(v.split('=')[0]);
// The service and the operation of an aws command (its words that are not options or option values).
const AWS_ARG_NAMES=['--profile','--region','--output','--endpoint-url','--query','--ca-bundle','--cli-read-timeout','--cli-connect-timeout','--color'];
const awsWords=rest=>{const p=[];for(let i=0;i<rest.length;i++){if(AWS_ARG.test(rest[i])){i++;continue;}if(!rest[i].startsWith('-'))p.push(rest[i]);}return p;};
const AWS_ENDPOINT_SERVICE=new Set(['s3','s3api','sqs','sns','dynamodb','lambda','kinesis','firehose','secretsmanager','ssm','kms','logs','events','stepfunctions','apigateway','apigatewayv2','cloudformation','ec2','iam','route53','ses','cloudwatch','ecr','opensearch','rds']);
const AWS_READ=/^(?:describe|get|list|head|batch-get|lookup|search|filter|validate|estimate|simulate|test|preview|check|detect|tail|scan|query|select|wait|help)(?:-|$)/;
// Operations that only read or change local credentials/config (a kubeconfig, a login token, a query of logs).
const AWS_LOCAL=/^(?:update-kubeconfig|login|get-login|start-query|stop-query|start-live-tail|generate-db-auth-token|generate-presigned-url|decode-authorization-message)$/;
const CLOUD_VERB=/^(?:create|delete|update|deploy|set|add-[\w-]+|remove-[\w-]+|patch|import|apply|start|stop|restart|resize|enable|disable|purge|reset|attach|detach|move|rollback|cancel|submit|upload)$/;
const CLOUD_READ=/^(?:list|describe|show|get|read|tail|logs?|(?:list|describe|get|show)-[\w-]+)$/;
const KUBE_VERB=new Set(['apply','create','delete','replace','patch','edit','scale','rollout','drain','cordon','uncordon','taint','label','annotate','set','expose','run','autoscale']);
const KUBE_READ=new Set(['get','describe','logs','top','explain','diff','api-resources','api-versions','version','config','auth','wait','port-forward','events','cluster-info','exec','cp','debug','attach','proxy','kustomize','completion','plugin']);
const word=w=>w.v;
const base=v=>v.split('/').at(-1);
const positionals=ws=>ws.filter(v=>!v.startsWith('-'));
const dryRun=ws=>ws.some(v=>/^--dry-run(?:=(?!none$).*)?$/.test(v));

// The command words after assignments, wrappers and keywords.
export function commandWords(words){
 let k=0;
 for(;;){
  while(k<words.length&&/^[A-Za-z_]\w*=/.test(words[k]))k++;
  const w=words[k];if(w===undefined)return [];
  if(!WRAPPERS.has(w))return words.slice(k);
  const arg=OPTION_ARG[w];k++;
  while(words[k]!==undefined&&(words[k].startsWith('-')&&words[k].length>1||w==='env'&&/^[A-Za-z_]\w*=/.test(words[k]))){if(words[k]==='--'){k++;break;}if(arg?.test(words[k]))k++;k++;}
  if(w==='timeout')k++;
 }
}

// #2186 R5 (owner, 2026-12-08): an operation whose endpoint is explicitly a loopback host (localhost, 127.0.0.1, ::1)
// changes nothing outside the machine (LocalStack, kind via its server URL), so it is not asked.
// Only an explicit endpoint counts: a context name (kind-*), a tag (:dev), `gh run rerun` and a variable ($URL) stay asked.
const LOOPBACK_HOST=/^(?:localhost|127\.0\.0\.1|\[::1\]|::1)$/i;
export function loopbackEndpoint(v){
 if(typeof v!=='string'||!v||/[$`]/.test(v))return false;
 // '@' (userinfo) and '\' are read differently by WHATWG URL and by the clients (botocore, urllib3): not excluded.
 if(/[@\\]/.test(v))return false;
 if(/^[a-z][a-z0-9+.-]*:\/\//i.test(v)){try{return LOOPBACK_HOST.test(new URL(v).hostname);}catch{return false;}}
 // host[:port][/path] without a scheme: client-go reads it as https://<value>, so `localhost:6443@prod.example.io` is
 // prod.example.io; read it the same way, and take only host[:port][/path] with no userinfo.
 if(v.includes('@'))return false;
 try{return LOOPBACK_HOST.test(new URL(`https://${v}`).hostname);}catch{return false;}
}
// The values of an option (--opt v, --opt=v; short is the one-letter form, also with the value joined: -tX).
function optionValues(ws,long,short){
 const out=[];
 for(let i=0;i<ws.length;i++){
  if(ws[i]===long||short&&ws[i]===short){if(ws[i+1]!==undefined)out.push(ws[++i]);}
  else if(ws[i].startsWith(long+'='))out.push(ws[i].slice(long.length+1));
  else if(short&&ws[i].length>2&&ws[i].startsWith(short)&&!ws[i].startsWith('--'))out.push(ws[i].slice(short.length).replace(/^=/,''));
 }
 return out;
}
const allLoopback=(vs,ok=loopbackEndpoint)=>vs.length>0&&vs.every(ok);
// Whether every destination the listed operation writes to is given and is loopback, by tool. Only the endpoint of the
// operation counts: npm's --registry is not excluded (a scope's registry in .npmrc or --@scope:registry overrides it, and
// in npm exec it is where the tool comes from), nor is a helm push (an OCI registry, not the cluster).
// A container push (docker, podman) is not excluded: the daemon or builder that pushes may be another machine (a context,
// a host, a connection, a builder chosen in the command, the environment or the client's configuration), and its
// localhost is not this machine's.
// A kubeconfig cluster with proxy-url sends to the proxy even when --server is overridden, so its localhost is the
// proxy's. Only a kubeconfig that is read and has no proxy-url counts as direct; --kubeconfig, an unknown HOME or an
// unreadable file is not excluded (fail-closed). A missing file has no proxy. KUBECONFIG or HOME named anywhere in the
// command line (KUBECONFIG=… kubectl, export, env, +=, read, unset) may name a file the hook does not see, and a relative entry depends on the cwd: not
// excluded either.
function kubeconfigDirect(rest,{env={},text=''}){
 if(rest.some(v=>/^--kubeconfig(?:=|$)/.test(v))||/\b(?:KUBECONFIG|HOME)\b/.test(text))return false;
 const files=env.KUBECONFIG?env.KUBECONFIG.split(path.delimiter).filter(Boolean):env.HOME?[path.join(env.HOME,'.kube','config')]:null;
 if(!files||files.some(v=>!path.isAbsolute(v)))return false;
 for(const f of files){let t;try{t=fs.readFileSync(f,'utf8');}catch(e){if(e?.code==='ENOENT')continue;return false;}if(/proxy-url/i.test(t))return false;}
 return true;
}
// botocore sends through HTTP(S)_PROXY/ALL_PROXY even to a loopback endpoint (only no_proxy is honoured): with one in
// the hook's environment or the command line, the endpoint is the proxy's localhost.
const AWS_PROXY=/^(?:https?_proxy|all_proxy)$/i;
const awsProxied=({env={},text=''})=>Object.keys(env).some(k=>AWS_PROXY.test(k)&&env[k])||/\b(?:https?_proxy|all_proxy)\s*=/i.test(text);
// helm's global options that take the next word: their value is not the subcommand (helm -n install push … is push).
const HELM_ARG=/^(?:-n|--namespace|--kube-apiserver|--kube-context|--kubeconfig|--kube-token|--kube-as-user|--kube-as-group|--kube-ca-file|--kube-tls-server-name|--registry-config|--repository-cache|--repository-config|--burst-limit|--qps)$/;
function loopbackOperation(n,words,ctx={}){
 // Words after '--' are the arguments of another program (kubectl run … -- curl -s URL), not the tool's options.
 const end=words.indexOf('--'),rest=end<0?words:words.slice(0,end);
 if(n==='aws'){
  // Only services whose commands all go to --endpoint-url. awscli customizations make a second client without it
  // (cloudformation package/deploy upload to S3; deploy register, configservice subscribe, emr create-default-roles
  // and others create IAM, S3 and SNS resources; s3 with --source-region, also abbreviated as argparse allows, reads and deletes the source without it):
  // those, and any service not listed, stay asked (fail-closed).
  // An abbreviated option that takes a value (--pro s3) would be read as the service: not excluded.
  if(rest.some(v=>!v.includes('=')&&AWS_ARG_NAMES.some(o=>abbreviates(v,o))&&!AWS_ARG_NAMES.includes(v)))return false;
  const [svc='',op='']=awsWords(rest);
  return !awsProxied(ctx)&&AWS_ENDPOINT_SERVICE.has(svc)&&!(svc==='cloudformation'&&/^(?:package|deploy)$/.test(op))&&!(svc==='s3'&&rest.some(v=>abbreviates(v,'--source-region')))&&!rest.some(v=>abbreviates(v,'--endpoint-url')&&!/^--endpoint-url(?:=|$)/.test(v))&&allLoopback(optionValues(rest,'--endpoint-url'));
 }
 // A short option joined after others (-qtX, -Rs X) may carry the endpoint: not excluded (fail-closed).
 const joined=letter=>rest.some(v=>/^-[A-Za-z]/.test(v)&&v.length>2&&!v.startsWith(`-${letter}`)&&v.slice(1).split(/[=/:.]/)[0].includes(letter));
 if(n==='kubectl'||n==='oc')return !joined('s')&&allLoopback(optionValues(rest,'--server','-s'))&&kubeconfigDirect(rest,ctx);
 if(n==='helm'){
  // The subcommand is the first word that is not an option or the value of one (helm install push ./chart is an install
  // of a release named push). An unknown option before it may take the next word: not excluded (fail-closed).
  let verb='';
  for(let i=0;i<rest.length;i++){const v=rest[i];if(HELM_ARG.test(v)){i++;continue;}if(v.startsWith('-')){if(!v.includes('='))return false;continue;}verb=v;break;}
  return /^(?:install|upgrade|uninstall|delete|rollback)$/.test(verb)&&allLoopback(optionValues(rest,'--kube-apiserver'))&&kubeconfigDirect(rest,ctx);
 }
 return false;
}

/** The listed operation of one command (its words after wrappers), or null. */
export function externalOperation(cw,ctx={}){
 const op=listedOperation(cw,ctx);
 if(!op)return null;
 try{return loopbackOperation(base(cw[0]),cw.slice(1),ctx)?null:op;}catch{return op;}
}
function listedOperation(cw,ctx={}){
 if(!cw.length)return null;
 let n=base(cw[0]);const rest=cw.slice(1);
 // npm exec / pnpm dlx / yarn dlx run the next command.
 if(['npm','pnpm','yarn','bun'].includes(n)&&['exec','dlx','x'].includes(positionals(rest)[0])){const i=rest.indexOf(positionals(rest)[0]);const after=rest.slice(i+1),j=after.indexOf('--');return externalOperation(commandWords(j<0?after:[...after.slice(0,j),...after.slice(j+1)]),ctx);}
 const pos=positionals(rest);
 const [a1='',a2='']=pos;
 if(['terraform','tofu','terragrunt'].includes(n)){
  const p=n==='terragrunt'&&['run-all','run'].includes(a1)?pos.slice(1):pos;
  if(/^(?:apply|destroy|import|taint|untaint|force-unlock)$/.test(p[0]??''))return `${n} ${p[0]}`;
  if(p[0]==='state'&&/^(?:rm|mv|push|replace-provider)$/.test(p[1]??''))return `${n} state ${p[1]}`;
  return null;
 }
 if(n==='pulumi')return /^(?:up|update|destroy|import|refresh|cancel)$/.test(a1)||a1==='state'&&/^(?:delete|move|rename|edit|unprotect|upgrade)$/.test(a2)?`pulumi ${pos.slice(0,a1==='state'?2:1).join(' ')}`:null;
 if(n==='cdk')return /^(?:deploy|destroy|bootstrap|import)$/.test(a1)?`cdk ${a1}`:null;
 if(n==='sam')return /^(?:deploy|delete|sync)$/.test(a1)?`sam ${a1}`:null;
 if(n==='serverless'||n==='sls')return /^(?:deploy|remove)$/.test(a1)?`${n} ${a1}`:null;
 if(n==='aws'){
  const p=awsWords(rest);
  const [svc='',op='']=p;
  if(!svc||!op||svc==='configure'||svc==='sso'||svc==='sts'||op==='help'||AWS_LOCAL.test(op))return null;
  if(svc==='s3'){
   if(/^(?:ls|presign)$/.test(op))return null;
   if(/^(?:cp|sync)$/.test(op)&&!(p.at(-1)??'').startsWith('s3://'))return null;
   return `aws s3 ${op}`;
  }
  if(dryRun(rest))return null;
  return AWS_READ.test(op)?null:`aws ${svc} ${op}`;
 }
 if(n==='gcloud'||n==='az'){
  if(['config','account','auth','login','logout','components','extension','version','help'].includes(a1))return null;
  for(const v of pos){if(CLOUD_READ.test(v))return null;if(CLOUD_VERB.test(v))return `${n} ${pos.slice(0,pos.indexOf(v)+1).join(' ')}`;}
  return null;
 }
 if(n==='kubectl'||n==='oc'){
  if(dryRun(rest))return null;
  for(let i=0;i<pos.length;i++){
   const v=pos[i];
   if(KUBE_READ.has(v))return null;
   if(KUBE_VERB.has(v))return v==='rollout'&&/^(?:status|history)$/.test(pos[i+1]??'')?null:`${n} ${v}${v==='rollout'&&pos[i+1]?' '+pos[i+1]:''}`;
  }
  return null;
 }
 if(n==='helm'){
  if(dryRun(rest))return null;
  for(const v of pos){if(/^(?:install|upgrade|uninstall|delete|rollback|push)$/.test(v))return `helm ${v}`;if(/^(?:list|ls|get|status|history|show|template|lint|search|repo|dependency|dep|version|env|pull|package|plugin|registry|test|verify|completion|create)$/.test(v))return null;}
  return null;
 }
 if(n==='ansible-playbook')return rest.some(v=>v==='--check'||v==='-C'||v==='--syntax-check'||v==='--list-tasks'||v==='--list-hosts')?null:'ansible-playbook';
 if(['npm','pnpm','yarn','bun'].includes(n)){
  const p=n==='yarn'&&a1==='npm'?pos.slice(1):pos;
  return /^(?:publish|unpublish|deprecate)$/.test(p[0]??'')&&!dryRun(rest)?`${n} ${p[0]}`:null;
 }
 if(n==='docker'||n==='podman'){
  if(a1==='push'||a1==='image'&&a2==='push')return `${n} push`;
  if(rest.includes('--push')||rest.some(v=>/^--output=.*push=true/.test(v)))return `${n} ${a1} --push`;
  return null;
 }
 if(n==='gh'){
  if(a1==='release'&&/^(?:create|delete|upload|edit)$/.test(a2))return `gh release ${a2}`;
  if(a1==='workflow'&&a2==='run')return 'gh workflow run';
  if(a1==='run'&&a2==='rerun')return 'gh run rerun';
  if(a1==='repo'&&a2==='delete')return 'gh repo delete';
  return null;
 }
 if(n==='firebase')return a1==='deploy'?'firebase deploy':null;
 if(n==='vercel')return a1==='deploy'&&rest.includes('--prod')||!a1&&rest.includes('--prod')||/^(?:remove|rm|promote|rollback)$/.test(a1)?`vercel ${a1||'--prod'}`:null;
 if(n==='netlify')return a1==='deploy'&&rest.includes('--prod')?'netlify deploy --prod':null;
 if(n==='fly'||n==='flyctl')return /^(?:deploy|destroy)$/.test(a1)||a1==='apps'&&/^(?:destroy|delete)$/.test(a2)?`${n} ${pos.slice(0,a1==='apps'?2:1).join(' ')}`:null;
 if(n==='wrangler')return /^(?:deploy|publish|delete|rollback)$/.test(a1)?`wrangler ${a1}`:null;
 return null;
}

// The simple commands of the tokens: {words: [token], redirs: [{op, heredoc?, quoted?, target?}], scope?: '('|')'}.
export function commands(tokens){
 const out=[];let cur={words:[],redirs:[]};
 const push=()=>{if(cur.words.length||cur.redirs.length)out.push(cur);cur={words:[],redirs:[]};};
 for(let k=0;k<tokens.length;k++){
  const t=tokens[k];
  if(t.t==='op'&&(t.v==='('||t.v===')')){push();out.push({scope:t.v});continue;}
  if(t.t==='op'&&SEP.has(t.v)){push();continue;}
  if(t.t==='redir'){
   const r={op:t.v};
   if(t.v==='<<'||t.v==='<<-'){r.heredoc=t.heredoc??'';r.quoted=t.quotedDelim;}
   else{const n=tokens[k+1];if(n?.t==='w'){r.target=n;k++;}}
   cur.redirs.push(r);continue;
  }
  if(t.t==='w')cur.words.push(t);
 }
 push();
 return out;
}

// The directory holding .git above dir (its .git entry: a directory for a main checkout, a file for a linked worktree).
function gitRoot(dir){
 for(let d=dir;;d=P.dirname(d)){
  let st=null;try{st=fs.lstatSync(P.join(d,'.git'));}catch{/* not here */}
  if(st)return {root:d,main:st.isDirectory()};
  if(d==='/')return null;
 }
}
const hasWorktrees=root=>{try{return fs.readdirSync(P.join(root,'.git','worktrees')).length>0;}catch{return false;}};
// Why a git reset --hard in dir (null: not known) is asked, or null for the session's own checkout.
function resetWhy(dir,cwd){
 if(dir===null||cwd===null)return 'git reset --hard の作業場所が静的に決まらない';
 const here=gitRoot(cwd),there=gitRoot(dir);
 if(!there)return null;
 if(!here||here.root!==there.root)return `git reset --hard を別の作業場所（${there.root}）で行う`;
 if(there.main&&hasWorktrees(there.root))return `git reset --hard を、worktreeを持つ本体のcheckout（${there.root}）で行う`;
 return null;
}

// The code that a command runs besides its own words: command and process substitutions, sh -c, eval and a shell
// reading a here-document (none below depth 3).
export function innerCode(cmd,cw,depth){
 if(depth>=3)return [];
 const inner=[...cmd.words.flatMap(w=>w.subs??[]),...cmd.redirs.filter(r=>r.heredoc!==undefined&&!r.quoted).flatMap(r=>substitutionsIn(r.heredoc))];
 const n=cw.length?base(cw[0]):'';
 if(SHELL.test(n)){
  const c=cw.findIndex((v,i)=>i>0&&/^-[a-z]*c[a-z]*$/.test(v));
  if(c>0&&cw[c+1]!==undefined)inner.push(cw[c+1]);
  else if(!cw.slice(1).some(v=>!v.startsWith('-')))for(const r of cmd.redirs){if(r.heredoc!==undefined)inner.push(r.heredoc);else if(r.op==='<<<'&&r.target)inner.push(r.target.v);}
 }
 if(n==='eval')inner.push(cw.slice(1).join(' '));
 return inner;
}

/** null, or the description of the first listed operation in a Bash command. ctx: {cwd} (absolute or null). */
export function checkExternal(command,ctx,depth=0){
 if(typeof command!=='string'||!HINT.test(command))return null;
 let dir=ctx.cwd,loop=0;const scopes=[];
 for(const cmd of commands(lex(command))){
  if(cmd.scope==='('){scopes.push(dir);continue;}
  if(cmd.scope===')'){if(scopes.length)dir=scopes.pop();continue;}
  const words=cmd.words.map(word);
  if(words[0]==='for'||words[0]==='while'||words[0]==='until')loop++;
  const inLoop=loop>0;
  if(words[0]==='done'&&loop>0)loop--;
  const cw=commandWords(words[0]==='do'?words.slice(1):words);
  const n=cw.length?base(cw[0]):'';
  // The token of cw[i] (for its expand flag).
  const tok=i=>cmd.words[words.length-cw.length+i];
  for(const code of innerCode(cmd,cw,depth)){const d=checkExternal(code,{cwd:dir,env:ctx.env,text:ctx.text??command},depth+1);if(d)return d;}
  if(n==='cd'||n==='pushd'){
   const a=cw.map((v,i)=>tok(i)).slice(1).find(w=>!w.v.startsWith('-'));
   dir=!a||a.expand||a.v.startsWith('~')||dir===null&&!P.isAbsolute(a.v)?null:P.resolve(dir??'/',a.v);
   continue;
  }
  if(n==='popd'){dir=null;continue;}
  const op=externalOperation(cw,{env:ctx.env,text:ctx.text??command});
  if(op)return op;
  if(n==='gh'&&/^(?:issue|pr)$/.test(positionals(cw.slice(1))[0]??'')&&positionals(cw.slice(1))[1]==='close'&&(inLoop||words.includes('xargs')))
   return `gh ${positionals(cw.slice(1))[0]} close の繰返し（一括のclose）`;
  if(n==='git'){
   let d=dir,k=1;
   for(;k<cw.length&&cw[k].startsWith('-');k++){
    if(cw[k]==='-C'){d=tok(k+1)?.expand||d===null&&!P.isAbsolute(cw[k+1]??'')?null:P.resolve(d??'/',cw[k+1]??'.');k++;}
    else if(cw[k]==='-c')k++;
    else if(/^--(?:git-dir|work-tree)(?:=|$)/.test(cw[k])){d=null;if(!cw[k].includes('='))k++;}
   }
   const sub=cw[k],args=cw.slice(k+1);
   if(sub==='reset'&&args.includes('--hard')){const why=resetWhy(d,ctx.cwd);if(why)return why;}
   if(sub==='worktree'&&args[0]==='remove'&&args.some(v=>v==='--force'||/^-[a-zA-Z]*f/.test(v)))return 'git worktree remove --force（未commitの変更ごと消す）';
  }
 }
 return null;
}

/** Whether an ASC environment switch is turned off: 0, off, false or no, in any case. */
export const switchedOff=value=>/^(?:0|off|false|no)$/i.test(value??'');
// #2186: a refusal that is not a safety rail is opt-in: only 1, on, true or yes turns it on.
export const switchedOn=value=>/^(?:1|on|true|yes)$/i.test(value??'');

/** The hook decision on a tool call: an ask for a listed operation in a Bash command, else null. options.env: the
 * environment (default process.env); ASC_EXTERNAL_CHANGE_ASK=0 (or off, false, no) turns the list off. */
export function externalChangeDecision(input,options={}){
 if(input?.tool_name!=='Bash')return null;
 const command=input.tool_input?.command;
 if(typeof command!=='string'||!HINT.test(command))return null;
 if(switchedOff((options.env??process.env).ASC_EXTERNAL_CHANGE_ASK))return null;
 const cwd=typeof input.cwd==='string'&&P.isAbsolute(input.cwd)?P.normalize(input.cwd):null;
 const op=checkExternal(command,{cwd,env:options.env??process.env});
 if(!op)return null;
 return {decision:'ask',reason:`ASCの外部変更の確認：${op} は、外部（クラウド・cluster・基盤の状態・公開registry・GitHub等）か別の作業場所を変え、取り消せないことがある。実行してよいか利用者が確かめる（確かめられない実行では行わない。Agentは計画（plan・diff・--dry-run等）の結果を示して利用者に委ねる）。`};
}

// #2098: a separate session that an Agent starts from Bash (a review, a deliberation, a probe) is listed with the
// person's own sessions unless it is named `自動: …` (renamed `済: 自動: …` when it completed; skills/asc/references/
// host-session.md) or is not kept. host-session starts its Hosts as child processes, not through the Bash tool, so it is
// never checked here.
const SESSION_HINT=/\b(?:claude|codex)\b/;
const AUTO_NAME=/^(?:済: )?自動: \S/;
// Options of codex exec that take the next word.
const OPTION_VALUE=/^(?:-[mcsCpio]|--(?:model|config|sandbox|cd|profile|image|output-last-message|output-schema|color|add-dir|local-provider|enable|disable))$/;
const HELP=v=>v==='-h'||v==='--help'||v==='-v'||v==='--version';
/** 'claude' for `claude -p`/`--print` without -n/--name '自動: …' (or '済: 自動: …') or --no-session-persistence,
 * 'codex' for `codex exec` (alias e) without --ephemeral, else null. A resumed session (claude --resume/--continue
 * without --fork-session, codex exec resume) is not a new one and keeps its name. cw: the command words (also through
 * npm exec, pnpm dlx and the like, and npx with the package names). */
export function unnamedSession(cw){
 let n=cw.length?base(cw[0]):'';
 const rest0=cw.slice(1);
 if(['npm','pnpm','yarn','bun'].includes(n)&&['exec','dlx','x'].includes(positionals(rest0)[0])){const i=rest0.indexOf(positionals(rest0)[0]);return unnamedSession(commandWords(rest0.slice(i+1).filter(v=>v!=='--')));}
 if(n==='claude-code')n='claude';
 if(n==='claude'){
  const end=cw.indexOf('--',1),a=cw.slice(1,end<0?undefined:end);
  if(!a.some(v=>v==='-p'||v==='--print')||a.some(HELP)||a.includes('--no-session-persistence'))return null;
  if(a.some(v=>/^(?:-r|--resume|-c|--continue)(?:=|$)/.test(v))&&!a.includes('--fork-session'))return null;
  for(let i=0;i<a.length;i++){const name=a[i]==='-n'||a[i]==='--name'?a[i+1]:/^--name=/.test(a[i])?a[i].slice(7):undefined;if(name!==undefined&&AUTO_NAME.test(name))return null;}
  return 'claude';
 }
 if(n==='codex'){
  // The subcommand: the first word that is neither an option nor the value of the option before it.
  const a=cw.slice(1);let k=0;
  for(;k<a.length&&a[k].startsWith('-');k++)if(!a[k].includes('=')&&a[k+1]!==undefined&&!a[k+1].startsWith('-')&&!['exec','e'].includes(a[k+1]))k++;
  if(a[k]!=='exec'&&a[k]!=='e')return null;
  const rest=a.slice(k+1),end=rest.indexOf('--'),opts=end<0?rest:rest.slice(0,end);
  // The first positional after the options of exec and their values (codex exec -C /w resume --last).
  let j=0;for(;j<opts.length&&opts[j].startsWith('-');j++)if(!opts[j].includes('=')&&opts[j+1]!==undefined&&!opts[j+1].startsWith('-')&&opts[j+1]!=='resume'&&OPTION_VALUE.test(opts[j]))j++;
  if(opts.includes('--ephemeral')||opts.some(HELP)||opts[j]==='resume')return null;
  return 'codex';
 }
 return null;
}
function checkSession(command,depth){
 for(const cmd of commands(lex(command))){
  if(cmd.scope)continue;
  const words=cmd.words.map(word);
  const cw=commandWords(words[0]==='do'?words.slice(1):words);
  for(const code of innerCode(cmd,cw,depth)){const s=checkSession(code,depth+1);if(s)return s;}
  const s=unnamedSession(cw);
  if(s)return s;
 }
 return null;
}
const SESSION_REASON={
 claude:"ASCの別セッションの命名：名前の無い`claude -p`は、Claude Codeが付けた題名で利用者のセッション一覧に人のセッションとして並ぶ（skills/asc/references/host-session.md）。書き直して続ける。二重引用符の中でも`$(…)`とbacktickは実行される。独立レビュー・協議・確認は、ASCのCLIの`host-session claude <対象directory> --name '<Issue> <内容>' --rename-model haiku --prompt-file <依頼file> --diff-base <base>`で起動する（`--output-dir`は省けば新しいdirectoryを作り、最後の行に結果のpathを出す。命名・正常終了後の「済: 」への改名・結果の保存を行う。差分の無い協議は`--diff-base HEAD`。導入先のCLIは`node .agent-skill-chain/bin/asc.mjs`）。直接起動するなら`-n '自動: <Issue> <内容>' --session-id <生成したUUID>`を付け、正常終了後に`claude -p --resume <そのUUID> -n '済: 自動: <Issue> <内容>' --model haiku --max-turns 1 --tools ''`で改名する。記録を残さないなら`--no-session-persistence`を付ける。",
 codex:"ASCの別セッションの命名：`--ephemeral`の無い`codex exec`は、名前の無いセッションをCodexの一覧に残す（skills/asc/references/host-session.md）。書き直して続ける。二重引用符の中でも`$(…)`とbacktickは実行される。独立レビュー・協議・確認は、ASCのCLIの`host-session codex <対象directory> --name '<Issue> <内容>' --model <model> --prompt-file <依頼file>`で起動する（`--output-dir`は省けば新しいdirectoryを作り、最後の行に結果のpathを出す。命名・正常終了後の「済: 」への改名・結果の保存を行う。導入先のCLIは`node .agent-skill-chain/bin/asc.mjs`）。直接起動するなら`codex exec --ephemeral …`とし、実行ID・結果・終了状態を親で残す。",
};
/** The hook decision on a tool call: a deny for a Bash command that starts an unnamed separate session (unnamedSession),
 * else null. The reason says how to rewrite it, so the Agent goes on. options.env: the environment (default
 * process.env); off by default since #2186; ASC_SESSION_NAMING_DENY=1 (or on, true, yes) turns it on. */
export function sessionNamingDecision(input,options={}){
 if(input?.tool_name!=='Bash')return null;
 const command=input.tool_input?.command;
 if(typeof command!=='string'||!SESSION_HINT.test(command))return null;
 // #2186: off by default (it guarded only how the session list looks, and stopped users' own `claude -p`); ASC_SESSION_NAMING_DENY=1 turns it on.
 if(!switchedOn((options.env??process.env).ASC_SESSION_NAMING_DENY))return null;
 const s=checkSession(command,0);
 return s?{decision:'deny',reason:SESSION_REASON[s]}:null;
}
