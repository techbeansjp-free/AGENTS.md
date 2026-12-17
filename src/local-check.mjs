import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {sha256} from './review-evidence.mjs';
import {CONFIG_FILE,parseLightConfig} from './risk-check.mjs';
import {startedCommandDecision} from './edit-context.mjs';
import {GIT_NULL_DEVICE,LOCAL_GIT_TIMEOUT_MILLISECONDS,gitFailureMessage,gitPathOutput} from './source-limits.mjs';

const SCHEMA='asc-local-check/v1',LOG='testCommand.log',SHA=/^[a-f0-9]{40}$/;

function command(config){
 const argv=config?.testCommand;
 // enabled concerns skipping independent review only. Run the literal argv, including npm scripts.
 if(config?.invalid||!Array.isArray(argv)||!argv.length||!argv.every(s=>typeof s==='string'&&!s.includes('\0'))||!argv[0].trim())
  throw Error(`declare testCommand as an argv array in ${CONFIG_FILE} on the base`);
 return argv;
}

function git(cwd,...args){
 const env={PATH:process.env.PATH,TMPDIR:os.tmpdir(),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:GIT_NULL_DEVICE,GIT_NO_REPLACE_OBJECTS:'1',GIT_NO_LAZY_FETCH:'1',GIT_ALLOW_PROTOCOL:''};
 if(process.platform==='win32')env.SystemRoot=process.env.SystemRoot;
 const p=spawnSync('git',['-c',`core.hooksPath=${GIT_NULL_DEVICE}`,...args],{cwd,env,encoding:'utf8',timeout:LOCAL_GIT_TIMEOUT_MILLISECONDS});
 if(p.error||p.status!==0)throw Error(gitFailureMessage(`local-check: git ${args[0]} failed`,p));
 return gitPathOutput(p.stdout);
}

// No linked worktree registration, shared index, inherited checkout hooks or local replacement refs.
// Only borrow the source object database; all refs and files created here belong to the disposable checkout.
function checkout(worktree,dir,head){
 const objects=git(worktree,'rev-parse','--path-format=absolute','--git-path','objects');
 if(!path.isAbsolute(objects)||/[\r\n]/.test(objects))throw Error('Invalid Git object directory');
 git(dir,'init','--quiet','--template=');
 fs.writeFileSync(path.join(dir,'.git/objects/info/alternates'),objects+'\n',{flag:'wx'});
 git(dir,'checkout','--quiet','--detach',head);
 if(git(dir,'rev-parse','HEAD')!==head||git(dir,'status','--porcelain','--ignored','--untracked-files=all'))
  throw Error('Could not check out a clean PR HEAD');
}

function outputHash(file){
 if(!fs.lstatSync(file).isFile())throw Error('Expected a regular testCommand log');
 const fd=fs.openSync(file,'r'),hash=createHash('sha256'),buf=Buffer.alloc(65536);
 try{
  for(let n;(n=fs.readSync(fd,buf))>0;)hash.update(buf.subarray(0,n));
  return hash.digest('hex');
 }finally{fs.closeSync(fd);}
}

export function localCheck(worktree,{head,base,decide}){
 if(!SHA.test(head)||!SHA.test(base))throw Error('--head and --base must be full 40-character commit SHAs');
 const root=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'asc-local-check-'));
 const dir=path.join(root,'checkout'),log=path.join(root,LOG);
 let recorded=false;
 try{
  fs.mkdirSync(dir);
  checkout(worktree,dir,head);
  if(git(dir,'cat-file','-t',base)!=='commit'||!/^100(?:644|755) blob /.test(git(dir,'ls-tree',base,'--',CONFIG_FILE)))
   throw Error(`No regular ${CONFIG_FILE} at base ${base}; declare testCommand there`);
  const argv=command(parseLightConfig(git(dir,'cat-file','blob',`${base}:${CONFIG_FILE}`)));
  // The argv runs here and not through the Bash tool: the guards judge it first; a deny or an ask (nobody can confirm
  // inside this CLI) stops before it starts.
  const guard=startedCommandDecision(argv,dir,decide);
  if(guard)throw Error(`local-check: the declared testCommand is not run: the ASC guards would ${guard.decision==='deny'?'refuse':'ask the user about'} it as a Bash command (${String(guard.reason).replace(/\s+/g,' ').slice(0,200)}), and nobody can confirm inside local-check. Declare a testCommand that only runs the tests.`);
  const env={...process.env,PWD:dir};
  for(const key of ['GIT_DIR','GIT_COMMON_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES'])delete env[key];
  const fd=fs.openSync(log,'wx',0o600);
  let p;
  try{p=spawnSync(argv[0],argv.slice(1),{cwd:dir,env,stdio:['ignore',fd,fd],timeout:30*60*1000});}
  finally{fs.closeSync(fd);}
  const unchanged=git(dir,'rev-parse','HEAD')===head&&!git(dir,'status','--porcelain','--untracked-files=no');
  const record={schema:SCHEMA,head,base,command:argv,exitCode:p.status,signal:p.signal,error:p.error?.code??null,unchanged,
   outputSha256:outputHash(log),finishedAt:new Date().toISOString()};
  const bytes=JSON.stringify(record)+'\n',evidence=path.join(root,`${sha256(bytes)}.json`);
  fs.writeFileSync(evidence,bytes,{flag:'wx',mode:0o600});
  recorded=true;
  return {...record,passed:successful(record),evidence,log};
 }finally{fs.rmSync(recorded?dir:root,{recursive:true,force:true});}
}

function successful(r){return r.exitCode===0&&r.signal===null&&r.error===null&&r.unchanged===true;}

// The caller keeps the returned path. Bind the entire record (including the log digest) to that name.
// As with review status.json, someone deliberately fabricating a new set of files is outside the trust model.
export function verifyLocalCheck(file,{head,base,config}){
 const argv=command(config);
 if(!fs.lstatSync(file).isFile())throw Error('Expected a regular local-check evidence file');
 const bytes=fs.readFileSync(file);
 if(path.basename(file)!==sha256(bytes)+'.json')return 'local-check evidence hash mismatch';
 const r=JSON.parse(bytes);
 if(r?.schema!==SCHEMA||typeof r.finishedAt!=='string'||!Number.isFinite(Date.parse(r.finishedAt)))return 'invalid local-check evidence';
 if(r.head!==head)return 'local-check HEAD differs from the PR HEAD';
 if(r.base!==base)return 'local-check base has changed; run local-check again';
 if(JSON.stringify(r.command)!==JSON.stringify(argv))return 'local-check command differs from testCommand on the base';
 if(!successful(r))return `local-check failed (exit ${r.exitCode}, signal ${r.signal}, error ${r.error}, unchanged ${r.unchanged})`;
 if(outputHash(path.join(path.dirname(file),LOG))!==r.outputSha256)return 'local-check output hash mismatch';
 return null;
}
