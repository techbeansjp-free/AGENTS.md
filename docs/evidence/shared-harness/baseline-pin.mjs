#!/usr/bin/env node
// #2003 K3: the baseline of an evaluation or investigation, collected read-only in a fixed form instead of by hand at
// the start of each Phase 0 (observation 4 of docs/evidence/2003-mechanical-first/README.md). It reads:
//   - base: the full SHA of <remote>/<base> in the local repository, which must equal the branch on GitHub (fetch first);
//     the worktree HEAD is recorded with whether it contains the base.
//   - release: the latest (or --release) GitHub release, its tag commit, and every asset (tarball, SHA256SUMS,
//     source-commit.txt) downloaded to memory and hashed. The tarball's sha256 must match its SHA256SUMS line and the
//     asset digest GitHub reports, source-commit.txt must name the tag commit, and the package.json inside the tarball
//     must carry the tag's version.
//   - host: `<host> --version` for each --host (default claude), with node and git.
//   - issues/prs: state (and for a PR merge commit and head) of each --issue / --pr; a number of the other kind fails.
// GitHub is read through the read-only gh wrapper of src/merge-check.mjs (GET routes only) and `gh release download`
// to stdout; nothing is written to disk or GitHub (the download only counts in GitHub's download_count of the asset).
// At least one --issue or --pr is required: the related Issues are part of the baseline. Anything that cannot be read or does not match is a failure with its
// reason: no field is left empty and reported as passed. No model call.
//   node docs/evidence/shared-harness/baseline-pin.mjs [--repo-root <path>] [--repo <owner/repo>] [--remote origin]
//        [--base main] [--release <tag>] [--host <cli>]... [--issue <N>]... [--pr <N>]... [--markdown]
// Exit 0: every item read and matched. Exit 2: a failure (the JSON or table still lists every item and the failures).
// Exit 1: invalid arguments.
import {spawnSync} from 'node:child_process';import fs from 'node:fs';import crypto from 'node:crypto';import path from 'node:path';import zlib from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {defaultGhRunner,readOnlyGh} from '../../../src/merge-check.mjs';

export const SCHEMA='asc-baseline-pin/v1';
const REPO=/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/,TAG=/^[A-Za-z0-9][A-Za-z0-9._-]*$/,SHA=/^[0-9a-f]{40}$/,NAME=/^[A-Za-z0-9._/-]+$/,HOST=/^[A-Za-z0-9._-]+$/;
const enc=encodeURIComponent;

export function defaultCommand(cmd,args,options={}){
 const p=spawnSync(cmd,args,{encoding:options.binary?'buffer':'utf8',timeout:options.timeout??120000,maxBuffer:256*1024*1024});
 return {status:p.status,stdout:p.stdout??(options.binary?Buffer.alloc(0):''),stderr:String(p.stderr??''),error:p.error};
}

export function sha256(buffer){return crypto.createHash('sha256').update(buffer).digest('hex');}

/** `<hex>  <name>` lines of SHA256SUMS (sha256sum's text or binary mode). A malformed or repeated line is an error. */
export function parseSums(text){
 const sums=new Map();
 for(const line of String(text).split(/\r?\n/)){
  if(!line.trim())continue;
  const m=/^([0-9a-f]{64}) [ *](\S.*)$/.exec(line);
  if(!m)throw Error(`SHA256SUMS has a malformed line: ${line.slice(0,120)}`);
  if(sums.has(m[2]))throw Error(`SHA256SUMS names ${m[2]} twice`);
  sums.set(m[2],m[1]);
 }
 if(!sums.size)throw Error('SHA256SUMS is empty');
 return sums;
}

/** The contents of <file> in a gzip'ed ustar archive (npm pack), or null when absent. */
export function tarEntry(tgz,file){
 const tar=zlib.gunzipSync(tgz);
 for(let at=0;at+512<=tar.length;){
  const h=tar.subarray(at,at+512);
  if(h.every(b=>b===0))break;
  const str=(a,b)=>h.subarray(a,b).toString('utf8').replace(/\0.*$/s,'');
  const size=parseInt(str(124,136).trim()||'0',8);
  if(!Number.isFinite(size)||size<0)throw Error('the tarball has a malformed header');
  const prefix=str(345,500),name=prefix?`${prefix}/${str(0,100)}`:str(0,100),type=str(156,157);
  if(name===file&&(type==='0'||type===''))return tar.subarray(at+512,at+512+size);
  at+=512+Math.ceil(size/512)*512;
 }
 return null;
}

function gitOf(command,root){
 return args=>{
  const p=command('git',['-C',root,...args]);
  if(p.error||p.status!==0)throw Error(`git ${args.join(' ')} failed: ${String(p.stderr||p.error?.message||'').trim().slice(0,300)||`exit ${p.status}`}`);
  return String(p.stdout).trim();
 };
}

/** owner/repo of a GitHub remote URL (https or ssh), or null. */
export function repoOfUrl(url){
 // The host must be exactly github.com: https://[user@]github.com/o/r, ssh://git@github.com/o/r or git@github.com:o/r.
 const m=/^(?:https:\/\/(?:[^@/\s]+@)?github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(String(url).trim());
 return m?m[1]:null;
}

function versionOf(text){return /\d+\.\d+(?:\.\d+)?(?:[-+][\w.-]+)?/.exec(String(text))?.[0]??null;}

/**
 * options: {repoRoot, repo?, remote, base, release?, hosts, issues, prs}; deps: {runner (gh), command, now}.
 * Returns {schema, passed, collectedAt, repo, base, release, host, issues, prs, failures}. A section that could not be
 * read is null and its reason is in failures.
 */
export function baselinePin(options,deps={}){
 const command=deps.command??defaultCommand,counter={calls:0};
 const gh=readOnlyGh(deps.runner??defaultGhRunner,counter);
 const failures=[],fail=(item,reason)=>failures.push({item,reason:String(reason).slice(0,500)});
 const attempt=(item,fn)=>{try{return fn();}catch(error){fail(item,error.message);return null;}};
 const git=gitOf(command,options.repoRoot);
 const out={schema:SCHEMA,passed:false,collectedAt:(deps.now??(()=>new Date()))().toISOString(),repo:null,base:null,releaseRequested:options.release??null,release:null,host:null,issues:[],prs:[],failures,ghCalls:0};

 const repo=attempt('repo',()=>{
  if(options.repo)return options.repo;
  const url=git(['remote','get-url',options.remote]);
  const r=repoOfUrl(url);if(!r)throw Error(`remote ${options.remote} is not a GitHub repository (${url.slice(0,200)}); pass --repo`);
  return r;
 });
 out.repo=repo;

 out.base=attempt('base',()=>{
  const local=git(['rev-parse','--verify',`refs/remotes/${options.remote}/${options.base}^{commit}`]);
  if(!SHA.test(local))throw Error(`${options.remote}/${options.base} is not a full SHA: ${local}`);
  if(!repo)throw Error('the repository is unknown');
  const remote=gh(['api',`repos/${repo}/branches/${enc(options.base)}`])?.commit?.sha;
  if(!SHA.test(String(remote)))throw Error(`GitHub returned no commit for ${options.base}`);
  if(remote!==local)throw Error(`${options.remote}/${options.base} is ${local} but GitHub's ${options.base} is ${remote}; fetch ${options.remote} and run again`);
  const head=git(['rev-parse','--verify','HEAD^{commit}']);
  const anc=command('git',['-C',options.repoRoot,'merge-base','--is-ancestor',local,head]);
  if(anc.error||![0,1].includes(anc.status))throw Error(`git merge-base --is-ancestor failed: ${String(anc.stderr).trim().slice(0,200)}`);
  return {branch:options.base,sha:local,remoteMatches:true,head,headContainsBase:anc.status===0};
 });

 out.release=repo?attempt('release',()=>pinRelease(gh,command,repo,options.release)):null;

 out.host=pinHost(command,options.hosts,git,fail);

 for(const n of options.issues)out.issues.push(repo?attempt(`issue #${n}`,()=>{
  const d=gh(['api',`repos/${repo}/issues/${n}`]);
  if(d?.pull_request)throw Error(`#${n} is a pull request; pass it with --pr`);
  if(!['open','closed'].includes(d?.state))throw Error(`#${n} has no state`);
  return {number:n,title:String(d.title??''),state:d.state.toUpperCase(),stateReason:d.state_reason??null,closedAt:d.closed_at??null};
 })??{number:n,error:true}:{number:n,error:true});
 for(const n of options.prs)out.prs.push(repo?attempt(`pr #${n}`,()=>{
  const d=gh(['api',`repos/${repo}/pulls/${n}`]);
  if(!['open','closed'].includes(d?.state)||!SHA.test(String(d?.head?.sha)))throw Error(`#${n} has no state or head`);
  const merged=Boolean(d.merged_at);
  if(merged&&!SHA.test(String(d.merge_commit_sha)))throw Error(`#${n} is merged but has no merge commit`);
  return {number:n,title:String(d.title??''),state:merged?'MERGED':d.state.toUpperCase(),draft:Boolean(d.draft),head:d.head.sha,mergedAt:d.merged_at??null,mergeCommit:merged?d.merge_commit_sha:null};
 })??{number:n,error:true}:{number:n,error:true});

 out.ghCalls=counter.calls;
 out.passed=failures.length===0;
 return out;
}

function pinRelease(gh,command,repo,tag){
 const rel=gh(['api',tag?`repos/${repo}/releases/tags/${enc(tag)}`:`repos/${repo}/releases/latest`]);
 const name=rel?.tag_name;
 if(typeof name!=='string'||!TAG.test(name))throw Error(`the release has no usable tag: ${String(name).slice(0,80)}`);
 if(rel.draft||rel.prerelease)throw Error(`${name} is a draft or a prerelease`);
 const commit=gh(['api',`repos/${repo}/commits/refs/tags/${name}`])?.sha;
 if(!SHA.test(String(commit)))throw Error(`the tag ${name} has no commit`);
 const assets=Array.isArray(rel.assets)?rel.assets:[];
 const find=pred=>{const hit=assets.filter(pred);if(hit.length!==1)throw Error(`${name} has ${hit.length} assets matching ${pred.label}`);return hit[0];};
 const tgzPred=Object.assign(a=>/\.tgz$/.test(a.name),{label:'*.tgz'}),sumsPred=Object.assign(a=>a.name==='SHA256SUMS',{label:'SHA256SUMS'}),srcPred=Object.assign(a=>a.name==='source-commit.txt',{label:'source-commit.txt'});
 const want=[find(tgzPred),find(sumsPred),find(srcPred)];
 const files={};
 for(const a of want){
  if(!NAME.test(a.name))throw Error(`unexpected asset name ${a.name}`);
  const p=command('gh',['release','download',name,'--repo',repo,'--pattern',a.name,'--output','-'],{binary:true});
  if(p.error||p.status!==0)throw Error(`gh release download ${a.name} failed: ${String(p.stderr||p.error?.message||'').trim().slice(0,300)||`exit ${p.status}`}`);
  const body=Buffer.from(p.stdout);
  if(Number.isInteger(a.size)&&body.length!==a.size)throw Error(`${a.name} is ${body.length} bytes but the release lists ${a.size}`);
  const digest=sha256(body),reported=/^sha256:([0-9a-f]{64})$/.exec(String(a.digest??''))?.[1];
  if(!reported)throw Error(`GitHub reports no sha256 digest for ${a.name}`);
  if(reported!==digest)throw Error(`${a.name}: downloaded sha256 ${digest} differs from the digest GitHub reports ${reported}`);
  files[a.name]={body,sha256:digest,bytes:body.length};
 }
 const [tgz,sums,src]=want.map(a=>files[a.name]),tgzName=want[0].name;
 const listed=parseSums(sums.body.toString('utf8')).get(tgzName);
 if(!listed)throw Error(`SHA256SUMS has no line for ${tgzName}`);
 if(listed!==tgz.sha256)throw Error(`${tgzName}: sha256 ${tgz.sha256} differs from SHA256SUMS ${listed}`);
 const sourceCommit=src.body.toString('utf8').trim();
 if(sourceCommit!==commit)throw Error(`source-commit.txt names ${sourceCommit.slice(0,80)} but the tag ${name} is ${commit}`);
 let pkg;try{pkg=JSON.parse(String(tarEntry(tgz.body,'package/package.json')??''));}catch{pkg=null;}
 if(!pkg||typeof pkg.version!=='string')throw Error(`${tgzName} has no readable package/package.json`);
 if(`v${pkg.version}`!==name)throw Error(`${tgzName} carries version ${pkg.version} but the tag is ${name}`);
 return {tag:name,latest:!tag,publishedAt:rel.published_at??null,commit,version:pkg.version,tarball:{name:tgzName,bytes:tgz.bytes,sha256:tgz.sha256},sha256sums:{sha256:sums.sha256,matches:true},sourceCommit};
}

function pinHost(command,hosts,git,fail){
 const out={node:process.version,git:null,clis:[]};
 try{out.git=versionOf(git(['--version']));if(!out.git)throw Error('git --version has no version');}catch(error){fail('host git',error.message);}
 for(const h of hosts){
  const p=command(h,['--version'],{timeout:30000});
  const v=p.error||p.status!==0?null:versionOf(p.stdout);
  if(!v){fail(`host ${h}`,`${h} --version failed: ${String(p.stderr||p.error?.message||p.stdout||'').trim().slice(0,200)||`exit ${p.status}`}`);out.clis.push({name:h,version:null});continue;}
  out.clis.push({name:h,version:v,output:String(p.stdout).trim().split(/\r?\n/)[0].slice(0,200)});
 }
 return out;
}

const cell=v=>v===null||v===undefined?'（読めない）':String(v).replace(/\|/g,'\\|').replace(/\r?\n/g,' ');

/** The fixed Markdown form: one table of the baseline, one of the Issues and PRs, then the failures. */
export function render(r){
 const L=['| 項目 | 値 |','| --- | --- |'];
 L.push(`| 収集日時 | ${cell(r.collectedAt)} |`,`| repository | ${cell(r.repo)} |`);
 L.push(r.base?`| ${cell(r.base.branch)}（完全SHA） | \`${r.base.sha}\`（GitHubの${cell(r.base.branch)}と一致） |`:'| base（完全SHA） | （読めない） |');
 if(r.base)L.push(`| 作業のHEAD | \`${r.base.head}\`（${r.base.headContainsBase?'baseを含む':'baseを含まない'}） |`);
 const relLabel=r.releaseRequested?'指定したrelease':'最新release';
 if(r.release){
  const x=r.release;
  L.push(`| ${relLabel} | \`${x.tag}\`（${cell(x.publishedAt)}）。tagのcommit \`${x.commit}\`${r.base?(x.commit===r.base.sha?'（baseと同じ）':'（baseと異なる）'):''} |`);
  L.push(`| tarball | \`${x.tarball.name}\`（${x.tarball.bytes} byte）sha256 \`${x.tarball.sha256}\`。SHA256SUMS・GitHubのdigestと一致、収録のpackage.jsonの\`version\`は${x.version}、\`source-commit.txt\`はtagのcommitと一致 |`);
 }else L.push(`| ${relLabel} | （読めない） |`);
 if(r.host){
  L.push(`| Host | ${r.host.clis.map(c=>`${c.name} ${cell(c.version)}`).join('、')||'（指定なし）'} |`);
  L.push(`| Node・Git | Node ${cell(r.host.node)}、Git ${cell(r.host.git)} |`);
 }
 const rows=[...r.issues.map(i=>({kind:'Issue',...i})),...r.prs.map(p=>({kind:'PR',...p}))];
 if(rows.length){
  L.push('','| 種類 | 番号 | 状態 | 詳細 |','| --- | --- | --- | --- |');
  for(const x of rows){
   if(x.error){L.push(`| ${x.kind} | #${x.number} | （読めない） | |`);continue;}
   const detail=x.kind==='Issue'?[x.stateReason,x.closedAt].filter(Boolean).join('、'):[x.draft?'Draft':null,`head \`${x.head.slice(0,12)}\``,x.mergeCommit?`merge \`${x.mergeCommit.slice(0,12)}\``:null].filter(Boolean).join('、');
   L.push(`| ${x.kind} | #${x.number} | ${x.state} | ${cell(detail)} |`);
  }
 }
 L.push('',r.passed?'すべての項目を読み、照合が一致した。':`失敗 ${r.failures.length}件（この基点は固定できていない）：`);
 for(const f of r.failures)L.push(`- ${f.item}：${String(f.reason).replace(/\s*\r?\n\s*/g,' ')}`);
 return L.join('\n')+'\n';
}

export function parseArgs(argv){
 const o={repoRoot:process.cwd(),repo:null,remote:'origin',base:'main',release:null,hosts:[],issues:[],prs:[],markdown:false,help:false};
 const nums=(v,flag)=>String(v).split(',').map(s=>{if(!/^[1-9]\d*$/.test(s.trim()))throw Error(`${flag} takes issue numbers: ${v}`);return Number(s.trim());});
 for(let i=0;i<argv.length;i++){
  const a=argv[i],next=()=>{const v=argv[++i];if(v===undefined||v.startsWith('--'))throw Error(`${a} needs a value`);return v;};
  if(a==='--repo-root')o.repoRoot=path.resolve(next());
  else if(a==='--repo'){o.repo=next();if(!REPO.test(o.repo))throw Error(`--repo must be owner/repo: ${o.repo}`);}
  else if(a==='--remote'){o.remote=next();if(!HOST.test(o.remote))throw Error(`invalid --remote ${o.remote}`);}
  else if(a==='--base'){o.base=next();if(!NAME.test(o.base)||o.base.includes('..'))throw Error(`invalid --base ${o.base}`);}
  else if(a==='--release'){o.release=next();if(!TAG.test(o.release))throw Error(`invalid --release ${o.release}`);}
  else if(a==='--host'){const h=next();if(!HOST.test(h))throw Error(`invalid --host ${h}`);o.hosts.push(h);}
  else if(a==='--issue')o.issues.push(...nums(next(),a));
  else if(a==='--pr')o.prs.push(...nums(next(),a));
  else if(a==='--markdown')o.markdown=true;
  else if(a==='--help'||a==='-h')o.help=true;
  else throw Error(`unknown argument ${a}`);
 }
 if(!o.help&&!o.issues.length&&!o.prs.length)throw Error('name the related Issues or PRs with --issue or --pr: a baseline without them is not pinned');
 if(!o.hosts.length)o.hosts=['claude'];
 o.hosts=[...new Set(o.hosts)];o.issues=[...new Set(o.issues)];o.prs=[...new Set(o.prs)];
 return o;
}

const isMain=()=>{try{return Boolean(process.argv[1])&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url));}catch{return false;}};
if(isMain()){
 let options;
 try{options=parseArgs(process.argv.slice(2));}catch(error){console.error(error.message);process.exit(1);}
 if(options.help){console.log('node docs/evidence/shared-harness/baseline-pin.mjs [--repo-root <path>] [--repo <owner/repo>] [--remote origin] [--base main] [--release <tag>] [--host <cli>]... [--issue <N>]... [--pr <N>]... [--markdown]\n評価・調査の基点（baseの完全SHA、最新releaseのtarballのsha256とSHA256SUMS・digestの照合、Hostの版、Issue・PRの状態）を読取り専用で集める。--issueか--prを1件以上必須。読めない・照合が合わない項目があればexit 2、引数の誤りでexit 1。');process.exit(0);}
 const result=baselinePin(options);
 process.stdout.write(options.markdown?render(result):JSON.stringify(result,null,2)+'\n');
 if(!result.passed)process.exitCode=2;
}
