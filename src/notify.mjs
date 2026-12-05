/**
 * `notify --hook` (#2063): a Claude Code Notification/Stop hook that tells the user the session stopped and waits.
 *
 * It never blocks or fails the session: no stdout, exit code 0 on every path (a Stop hook that exits 2 would keep the
 * model running). The message names the project and the event only; the prompt, the transcript and the assistant's
 * last message are never sent. The default is an OS notification (nothing leaves the machine). Slack is used only when
 * the user sets ASC_NOTIFY_SLACK_WEBHOOK to a https://hooks.slack.com/ URL.
 */
import path from 'node:path';
import {spawn} from 'node:child_process';
import {setTimeout,clearTimeout} from 'node:timers';
import {readHookInput,LATE_INPUT_WAIT_MS} from './resume-context.mjs';

const SLACK_PREFIX='https://hooks.slack.com/';
const KINDS={permission_prompt:'確認待ち',idle_prompt:'入力待ち',elicitation_dialog:'入力待ち'};

/** Builds the notification text from the hook input, or null when nothing should be sent. */
export function notificationText(input,{projectDir=process.env.CLAUDE_PROJECT_DIR}={}){
 if(!input||typeof input!=='object')return null;
 const event=input.hook_event_name;
 if(event==='Stop'&&input.stop_hook_active===true)return null;
 let kind;
 if(event==='Stop')kind='応答の終了';
 else if(event==='Notification')kind=KINDS[input.notification_type]??(typeof input.notification_type==='string'?null:'待機');
 else return null;
 if(!kind)return null;
 // The session may have moved into a subdirectory; the project directory names the worktree.
 const root=typeof projectDir==='string'&&projectDir?projectDir:input.cwd;
 const dir=typeof root==='string'&&root?path.basename(root):'不明なproject';
 const background=Array.isArray(input.background_tasks)&&input.background_tasks.length?`（背景の処理${input.background_tasks.length}件あり）`:'';
 return {title:`ASC: ${kind}`,body:`${dir.slice(0,80)}で${kind}${background}`};
}

export function run(cmd,args,timeoutMs){
 return new Promise(resolve=>{
  let child;try{child=spawn(cmd,args,{stdio:'ignore'});}catch{resolve(false);return;}
  const timer=setTimeout(()=>{child.kill('SIGKILL');resolve(false);},timeoutMs);
  child.on('error',()=>{clearTimeout(timer);resolve(false);});
  child.on('exit',code=>{clearTimeout(timer);resolve(code===0);});
 });
}

const quote=s=>`"${String(s).replace(/[\\"]/g,'\\$&')}"`;

/** Shows an OS notification where a known command exists; returns false otherwise. */
export function osNotify({title,body},{platform=process.platform,runner=run,timeoutMs=3000}={}){
 if(platform==='darwin')return runner('osascript',['-e',`display notification ${quote(body)} with title ${quote(title)}`],timeoutMs);
 if(platform==='linux')return runner('notify-send',[title,body],timeoutMs);
 return Promise.resolve(false);
}

/** Slack reads <...> as links and mentions (<!channel>); the project name must not trigger them. */
const slackEscape=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

/** Posts to a Slack incoming webhook only for a hooks.slack.com URL; returns false otherwise. */
export async function slackNotify({title,body},{webhook=process.env.ASC_NOTIFY_SLACK_WEBHOOK,fetcher=globalThis.fetch,timeoutMs=3000,allowPrefix=SLACK_PREFIX}={}){
 if(typeof webhook!=='string'||!webhook.startsWith(allowPrefix)||typeof fetcher!=='function')return false;
 try{
  const response=await fetcher(webhook,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text:slackEscape(`${title}\n${body}`)}),signal:globalThis.AbortSignal.timeout(timeoutMs),redirect:'error'});
  return response.ok;
 }catch{return false;}
}

/** ASC_NOTIFY=0 (off, false, no) turns notifications (OS and Slack) off for one person, also in a shared registration. */
export const notifyOff=(env=process.env)=>/^(?:0|off|false|no)$/i.test(env.ASC_NOTIFY??'');

/** The hook entry: reads the input, sends what applies, and always resolves without output. */
export async function runNotifyHook(stream,options={}){
 try{
  const raw=await readHookInput(stream,{timeoutMs:options.readTimeoutMs??LATE_INPUT_WAIT_MS,untilJson:true});
  if(notifyOff(options.env))return;
  let input;try{input=JSON.parse(raw);}catch{return;}
  const text=notificationText(input,options.text);if(!text)return;
  await Promise.allSettled([osNotify(text,options.os),slackNotify(text,options.slack)]);
 }catch{/* a notification hook never fails the session */}
 finally{process.exitCode=0;}
}
