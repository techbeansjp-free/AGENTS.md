/** #2347: advisory observations only. Host configuration and the running permission profile may differ. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {TextDecoder} from 'node:util';

const SETTINGS_LIMIT=1024*1024;
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);

// Inspect only a bounded, regular settings file. Return the scalar observation, never the file or its contents.
function claudeEnabled(file){
 let fd;
 try{
  fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW??0)|(fs.constants.O_NONBLOCK??0));
  const info=fs.fstatSync(fd);
  if(!info.isFile()||info.size>SETTINGS_LIMIT)return 'unknown';
  const bytes=Buffer.alloc(info.size+1);
  let size=0,count;
  while(size<bytes.length&&(count=fs.readSync(fd,bytes,size,bytes.length-size,null))>0)size+=count;
  if(size!==info.size)return 'unknown';
  const settings=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,size)));
  if(!object(settings))return 'unknown';
  if(!Object.hasOwn(settings,'sandbox'))return 'absent';
  if(!object(settings.sandbox))return 'unknown';
  const {enabled}=settings.sandbox;
  return enabled===true?'enabled':enabled===false?'disabled':enabled===undefined?'absent':'unknown';
 }catch(error){return error?.code==='ENOENT'?'absent':'unknown';}
 finally{if(fd!==undefined)try{fs.closeSync(fd);}catch{/* advisory observation must not stop the caller */}}
}

function claudeObservation(dirs,env,home){
 const config=env.CLAUDE_CONFIG_DIR||path.join(home,'.claude');
 const files=[path.join(config,'settings.json'),...dirs.flatMap(dir=>['settings.json','settings.local.json'].map(name=>path.join(dir,'.claude',name)))];
 const seen=[...new Set(files)].map(claudeEnabled);
 const status=seen.includes('disabled')?'disabled-setting':seen.includes('unknown')?'unknown':seen.includes('enabled')?'enabled-setting':'not-configured';
 const notice={
  'disabled-setting':'sandboxの無効設定あり。',
  'enabled-setting':'sandboxの有効設定あり。',
  'not-configured':'sandboxの有効設定を確認できない。',
  unknown:'sandboxの設定を確認できない。',
 }[status];
 return {host:'claude',status,notice:`${notice}実効状態は /sandbox で確認し、有効にする。接続先は sandbox.network.allowedDomains を必要最小限にする。`};
}

export function hostSandboxGuidance(dirs,{env=process.env,home=os.homedir(),hosts=[]}={}){
 const observations=[];
 if(hosts.includes('.claude')||env.CLAUDECODE==='1')observations.push(claudeObservation(dirs,env,home));
 if(hosts.includes('.agents')||env.CODEX_SANDBOX){
  // This is a marker from the launching process; it cannot establish the effective network policy or prove absence.
  const marker=Boolean(env.CODEX_SANDBOX);
  observations.push({host:'codex',status:marker?'sandbox-marker':'unknown',notice:marker?
   'sandboxの起動環境を観測。/permissions で実効設定を確認する。':
   'sandboxの稼働を確認できない。/permissions で作業に必要なsandboxを選び、通信は既定の制限と個別承認を使う。'});
 }
 if(!observations.length)observations.push({host:'unknown',status:'unknown',notice:'Hostのsandbox状態未確認。Claude Codeは /sandbox、Codexは /permissions で有効な制限を確認する。'});
 return observations;
}
