import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {notificationText,osNotify,slackNotify} from '../src/notify.mjs';

const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));

test('the text names the project and the event only, never the prompt or the answer',()=>{
 const t=notificationText({hook_event_name:'Stop',cwd:'/work/shop-app',last_assistant_message:'secret-token-123',stop_hook_active:false,background_tasks:[{}]});
 assert.deepEqual(t,{title:'ASC: 応答の終了',body:'shop-appで応答の終了（背景の処理1件あり）'});
 assert.equal(JSON.stringify(t).includes('secret'),false);
 assert.equal(notificationText({hook_event_name:'Notification',notification_type:'permission_prompt',cwd:'/w/a',message:'Claude needs your permission to use Bash'}).body,'aで確認待ち');
 assert.equal(notificationText({hook_event_name:'Notification',notification_type:'idle_prompt',cwd:'/w/a'}).title,'ASC: 入力待ち');
});

test('nothing is sent for a re-entered Stop, an unrelated notification or another event',()=>{
 assert.equal(notificationText({hook_event_name:'Stop',stop_hook_active:true,cwd:'/w/a'}),null);
 assert.equal(notificationText({hook_event_name:'Notification',notification_type:'auth_success',cwd:'/w/a'}),null);
 assert.equal(notificationText({hook_event_name:'PreToolUse',cwd:'/w/a'}),null);
 assert.equal(notificationText(null),null);
});

test('the OS command is chosen per platform and an unknown platform sends nothing',async()=>{
 const calls=[];const runner=(cmd,args)=>{calls.push([cmd,args]);return Promise.resolve(true);};
 await osNotify({title:'t "q"',body:'b'},{platform:'darwin',runner});
 await osNotify({title:'t',body:'b'},{platform:'linux',runner});
 assert.equal(await osNotify({title:'t',body:'b'},{platform:'win32',runner}),false);
 assert.equal(calls[0][0],'osascript');assert.match(calls[0][1][1],/with title "t \\"q\\""/);
 assert.deepEqual(calls[1],['notify-send',['t','b']]);
});

test('Slack is used only for a hooks.slack.com webhook and failures resolve false',async()=>{
 const sent=[];const fetcher=async(url,init)=>{sent.push([url,JSON.parse(init.body)]);return {ok:true};};
 assert.equal(await slackNotify({title:'t',body:'b'},{webhook:undefined,fetcher}),false);
 assert.equal(await slackNotify({title:'t',body:'b'},{webhook:'https://example.com/x',fetcher}),false);
 assert.equal(await slackNotify({title:'t',body:'b'},{webhook:'https://hooks.slack.com/services/X',fetcher}),true);
 assert.deepEqual(sent,[['https://hooks.slack.com/services/X',{text:'t\nb'}]]);
 assert.equal(await slackNotify({title:'t',body:'b'},{webhook:'https://hooks.slack.com/services/X',fetcher:async()=>{throw Error('network');}}),false);
});

test('the hook exits 0 without output for broken, empty and valid input, and with an unreachable webhook',()=>{
 for(const input of ['','not json','{"hook_event_name":"Stop","stop_hook_active":true,"cwd":"/w/a"}','{"hook_event_name":"Notification","notification_type":"auth_success","cwd":"/w/a"}']){
  const r=spawnSync(process.execPath,[cli,'notify','--hook'],{input,encoding:'utf8',timeout:15000,env:{...process.env,ASC_NOTIFY_SLACK_WEBHOOK:'https://hooks.slack.com/services/unreachable.invalid'}});
  assert.equal(r.status,0,input);assert.equal(r.stdout,'');
 }
});
