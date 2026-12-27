// Moved 1:1 from test/test_notify.mjs by scripts/bdd-codemod.mjs; the feature is test/features/e2e/test_notify.feature.
const __origUrl=new URL('../../test_notify.mjs',import.meta.url).href;
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {Readable,PassThrough} from 'node:stream';
import {setTimeout} from 'node:timers';
import {settlesWithin,spawnBounded,WAIT_BOUND_MS,CHILD_BOUND_MS} from '../../helpers/load-bounds.mjs';
import {notificationText,osNotify,slackNotify,run,runNotifyHook} from '../../../src/notify.mjs';

const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',__origUrl));

Then(...nodeTest('the text names the project and the event only, never the prompt or the answer',undefined,()=>{
 const t=notificationText({hook_event_name:'Stop',cwd:'/work/shop-app',last_assistant_message:'secret-token-123',stop_hook_active:false,background_tasks:[{}]},{projectDir:''});
 assert.deepEqual(t,{title:'ASC: 応答の終了',body:'shop-appで応答の終了（背景の処理1件あり）'});
 assert.equal(JSON.stringify(t).includes('secret'),false);
 assert.equal(notificationText({hook_event_name:'Notification',notification_type:'permission_prompt',cwd:'/w/a',message:'Claude needs your permission to use Bash'},{projectDir:''}).body,'aで確認待ち');
 assert.equal(notificationText({hook_event_name:'Notification',notification_type:'idle_prompt',cwd:'/w/a'}).title,'ASC: 入力待ち');
},{mayskip:false}));

Then(...nodeTest('nothing is sent for a re-entered Stop, an unrelated notification or another event',undefined,()=>{
 assert.equal(notificationText({hook_event_name:'Stop',stop_hook_active:true,cwd:'/w/a'}),null);
 assert.equal(notificationText({hook_event_name:'Notification',notification_type:'auth_success',cwd:'/w/a'}),null);
 assert.equal(notificationText({hook_event_name:'PreToolUse',cwd:'/w/a'}),null);
 assert.equal(notificationText(null),null);
},{mayskip:false}));

Then(...nodeTest('the OS command is chosen per platform and an unknown platform sends nothing',undefined,async()=>{
 const calls=[];const runner=(cmd,args)=>{calls.push([cmd,args]);return Promise.resolve(true);};
 await osNotify({title:'t "q"',body:'b'},{platform:'darwin',runner});
 await osNotify({title:'t',body:'b'},{platform:'linux',runner});
 assert.equal(await osNotify({title:'t',body:'b'},{platform:'win32',runner}),false);
 assert.equal(calls[0][0],'osascript');assert.match(calls[0][1][1],/with title "t \\"q\\""/);
 assert.deepEqual(calls[1],['notify-send',['t','b']]);
},{mayskip:false}));

Then(...nodeTest('Slack is used only for a hooks.slack.com webhook and failures resolve false',undefined,async()=>{
 const sent=[];const fetcher=async(url,init)=>{sent.push([url,JSON.parse(init.body)]);return {ok:true};};
 assert.equal(await slackNotify({title:'t',body:'b'},{webhook:'',fetcher}),false);
 assert.equal(await slackNotify({title:'t',body:'b'},{webhook:'https://example.com/x',fetcher}),false);
 assert.equal(await slackNotify({title:'t',body:'b'},{webhook:'https://hooks.slack.com/services/X',fetcher}),true);
 assert.deepEqual(sent,[['https://hooks.slack.com/services/X',{text:'t\nb'}]]);
 assert.equal(await slackNotify({title:'t',body:'b'},{webhook:'https://hooks.slack.com/services/X',fetcher:async()=>{throw Error('network');}}),false);
},{mayskip:false}));

Then(...nodeTest('the CLI hook exits 0 without output for broken, empty and filtered input',undefined,()=>{
 for(const input of ['','not json','{"hook_event_name":"Stop","stop_hook_active":true,"cwd":"/w/a"}','{"hook_event_name":"Notification","notification_type":"auth_success","cwd":"/w/a"}']){
  const r=spawnBounded(process.execPath,[cli,'notify','--hook'],{input,encoding:'utf8',env:{...process.env,ASC_NOTIFY_SLACK_WEBHOOK:'https://hooks.slack.com/services/unreachable.invalid'}});
  assert.equal(r.status,0,input);assert.equal(r.stdout,'');
 }
},{mayskip:false}));

Then(...nodeTest('the project directory names the worktree even when the session moved into a subdirectory',undefined,()=>{
 assert.equal(notificationText({hook_event_name:'Stop',cwd:'/w/shop-app/src'},{projectDir:'/w/shop-app'}).body,'shop-appで応答の終了');
 assert.equal(notificationText({hook_event_name:'Stop',cwd:'/w/shop-app/src'},{projectDir:''}).body,'srcで応答の終了');
},{mayskip:false}));

Then(...nodeTest('a missing notification command and a command that hangs both resolve false in bounded time',undefined,async()=>{
 assert.equal(await run('asc-no-such-notifier-command',[],1000),false);
 // #2427: the command sleeps far past the bound, so only its own 300 ms limit can settle it, whatever the load
 assert.equal(await settlesWithin(run('sleep',[String(2*WAIT_BOUND_MS/1000)],300),'a hanging notification command'),false);
},{mayskip:false}));

Then(...nodeTest('Slack text escapes link and mention syntax in the project name',undefined,async()=>{
 const sent=[];await slackNotify({title:'t',body:'<!channel>&x'},{webhook:'https://hooks.slack.com/services/X',fetcher:async(u,i)=>{sent.push(JSON.parse(i.body).text);return {ok:true};}});
 assert.equal(sent[0],'t\n&lt;!channel&gt;&amp;x');
},{mayskip:false}));

Then(...nodeTest('a valid event with failing OS and Slack senders still resolves with exit code 0',undefined,async()=>{
 const input=Readable.from([Buffer.from(JSON.stringify({hook_event_name:'Notification',notification_type:'permission_prompt',cwd:'/w/a'}))]);
 const calls=[];process.exitCode=undefined;
 await runNotifyHook(input,{os:{platform:'darwin',runner:(c)=>{calls.push(c);return Promise.reject(Error('boom'));}},slack:{webhook:'https://hooks.slack.com/services/X',fetcher:async()=>{calls.push('slack');throw Error('network');}}});
 assert.deepEqual(calls.sort(),['osascript','slack']);assert.equal(process.exitCode,0);
},{mayskip:false}));

Then(...nodeTest('an input the Host writes late (after the old 2 s wait) still notifies; an open stdin with whole JSON ends the wait at once',undefined,async()=>{
 const ev=JSON.stringify({hook_event_name:'Notification',notification_type:'permission_prompt',cwd:'/w/a'});
 const late=new PassThrough();const calls=[];
 setTimeout(()=>{late.end(ev);},2200);
 await runNotifyHook(late,{os:{platform:'darwin',runner:(c)=>{calls.push(c);return Promise.resolve(true);}},slack:{webhook:''}});
 assert.deepEqual(calls,['osascript']);
 // #2427: the wait for input is far longer than the bound, so only the whole JSON can end it, whatever the load
 const open=new PassThrough();open.write(ev);
 await settlesWithin(runNotifyHook(open,{readTimeoutMs:CHILD_BOUND_MS,os:{platform:'darwin',runner:(c)=>{calls.push(c);return Promise.resolve(true);}},slack:{webhook:''}}),'the hook with whole JSON on an open stdin').catch(error=>{open.end();throw error;});
 assert.equal(calls.length,2);
},{mayskip:false}));
