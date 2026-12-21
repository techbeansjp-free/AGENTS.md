// Synthetic IPC/terminal fixture. No real SDK, model, shell or requested tool is executed.
import {fork} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {setTimeout,clearTimeout} from 'node:timers';
import {createSdkPermissionBridge, handleHumanPermissions, HumanPermissionObservations} from '../../bench/human-permission.mjs';

const [role, scenario] = process.argv.slice(2);
const fixtures = new Set(['normal','invalid','abort','disconnect','sigint']);
if (!fixtures.has(scenario)) throw new Error('invalid fixture');
if (role === 'child') {
  const bridge=createSdkPermissionBridge();
  bridge.start();
  const results=[];
  const request = async (id, abort = false) => {
    const controller=new globalThis.AbortController();
    const timer=abort ? setTimeout(()=>controller.abort(),1500) : null;
    const input={file_path:`fixture-${id}.txt`};
    const result=await bridge.canUseTool('Read',input,{toolUseID:id,signal:controller.signal});
    clearTimeout(timer);
    results.push({id,behavior:result.behavior,sameInput:result.updatedInput === input});
  };
  if (scenario === 'normal') { await Promise.all([request('a'),request('b')]); await request('c'); }
  if (scenario === 'invalid') await request('invalid');
  if (scenario === 'abort') { await request('cancelled',true); await request('after-cancel'); }
  if (scenario === 'disconnect') await request('disconnected');
  if (scenario === 'sigint') await request('sigint');
  console.log(`FIXTURE_DECISIONS ${JSON.stringify(results)}`);
  if (process.connected) { bridge.finish(); process.disconnect(); }
} else if (role === 'parent') {
  const child=fork(fileURLToPath(import.meta.url),['child',scenario],{stdio:['ignore','pipe','pipe','ipc']});
  const observations=new HumanPermissionObservations();
  const close=handleHumanPermissions(child,observations,()=>{ console.log('FIXTURE_INTERRUPTED'); if(child.connected) child.disconnect(); });
  child.stdout.pipe(process.stdout,{end:false});
  child.stderr.pipe(process.stderr,{end:false});
  child.on('message',message=>{
    if (message.type !== 'permission-request') return;
    if (scenario === 'normal') child.send({type:'permission-answer',id:'unrelated-request',decision:'allow'});
    if (scenario === 'disconnect') child.disconnect();
  });
  child.on('exit',code=>{
    close();
    console.log(`FIXTURE_SUMMARY ${JSON.stringify(observations.snapshot({exitCode:code}))}`);
    process.exitCode=code ?? 1;
  });
} else throw new Error('invalid fixture role');
