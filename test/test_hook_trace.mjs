// #2380 criterion 4: ASC_HOOK_TRACE records each hook decision (identifiers only) when turned on, and nothing when off.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {spawnSync} from 'node:child_process';
import {spawnBounded} from './helpers/load-bounds.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';
import {runCodexHook} from '../src/codex-hook.mjs';
import {classify,traceFile} from '../src/hook-trace.mjs';

const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
const codexHook=fileURLToPath(new URL('../src/codex-hook.mjs',import.meta.url));
// An AWS access key shape, built from parts so the file itself holds none.
const KEY='AKIA'+'Q3XZ7KD2LM9PR4TW';
const prompt=(text,extra={})=>JSON.stringify({hook_event_name:'UserPromptSubmit',session_id:'s-1',cwd:'/nowhere',prompt:text,...extra});
const env=(root,trace)=>{const e={...process.env,TMPDIR:root,XDG_STATE_HOME:path.join(root,'state'),ASC_SECRET_GUARD:'1'};delete e.ASC_HOOK_TRACE;if(trace!==undefined)e.ASC_HOOK_TRACE=trace;return e;};
const run=(args,input,e)=>spawnBounded(process.execPath,args,{input,encoding:'utf8',env:e});
const lines=file=>fs.readFileSync(file,'utf8').trim().split('\n').map(line=>JSON.parse(line));
const traceDir=root=>path.join(root,'state','asc','hook-trace');
const fresh=t=>{const root=tempDir('asc-hook-trace-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));return root;};

test('Given the trace unset or turned off, When a hook runs, Then no trace directory or file is made',t=>{
 const root=fresh(t);
 for(const value of [undefined,'0','off','relative/path.jsonl']){
  const r=run([cli,'secret-guard','--hook'],prompt(`key ${KEY}`),env(root,value));
  assert.equal(r.status,0);assert.match(r.stdout,/"decision":"block"/);
 }
 assert.deepEqual(fs.readdirSync(root),[]);
 assert.equal(traceFile(undefined,'s'),null);assert.equal(traceFile('no','s'),null);
});

test('Given ASC_HOOK_TRACE=1, When Claude Code hooks block and pass, Then one line each in <state>/asc/hook-trace/<session>.jsonl without the prompt',t=>{
 const root=fresh(t);
 // The former shared default (a temporary directory anyone could create first) does not silence the trace.
 for(const name of ['asc-hook-trace',`asc-hook-trace-${process.getuid?.()}`]){const shared=path.join(root,name);fs.mkdirSync(shared);fs.chmodSync(shared,0o777);}
 const blocked=run([cli,'secret-guard','--hook'],prompt(`key ${KEY}`),env(root,'1'));
 const passed=run([cli,'secret-guard','--hook'],prompt('hello'),env(root,'1'));
 assert.equal(blocked.status,0);assert.equal(passed.status,0);assert.equal(passed.stdout,'');
 const file=path.join(traceDir(root),'s-1.jsonl');
 const text=fs.readFileSync(file,'utf8');
 assert.ok(!text.includes(KEY)&&!text.includes('hello'));
 const [a,b]=lines(file);
 assert.deepEqual(Object.keys(a),['time','host','kind','event','session_id','turn_id','decision','ms']);
 assert.deepEqual({host:a.host,kind:a.kind,event:a.event,session_id:a.session_id,turn_id:a.turn_id,decision:a.decision},
  {host:'claude',kind:'secret-guard',event:'UserPromptSubmit',session_id:'s-1',turn_id:null,decision:'block'});
 assert.equal(b.decision,'none');assert.ok(Number.isInteger(a.ms)&&a.ms>=0);assert.ok(!Number.isNaN(Date.parse(a.time)));
 // A session id that is not a plain file name never names the file.
 assert.equal(traceFile('1','../x',{XDG_STATE_HOME:'/s'}),path.join('/s','asc','hook-trace','unknown.jsonl'));
});

test('Given prompt-context and edit-context (the other input reader), When they run with the trace on, Then the line names their session',t=>{
 const root=fresh(t);
 run([cli,'prompt-context','--hook'],prompt('hello',{session_id:'p-2'}),env(root,'1'));
 run([cli,'edit-context','--hook'],JSON.stringify({hook_event_name:'PreToolUse',session_id:'p-2',cwd:root,tool_name:'Bash',tool_input:{command:'ls'}}),env(root,'1'));
 const all=lines(path.join(traceDir(root),'p-2.jsonl'));
 assert.deepEqual(all.map(l=>[l.kind,l.event,l.session_id]),[['prompt-context','UserPromptSubmit','p-2'],['edit-context','PreToolUse','p-2']]);
});

test('Given the project launcher of a Claude Code install, When it runs a hook in its own process, Then the line is written once',t=>{
 const root=fresh(t),assets=path.join(root,'project/.agent-skill-chain'),file=path.join(root,'trace.jsonl');
 fs.mkdirSync(path.join(assets,'bin'),{recursive:true});
 fs.copyFileSync(fileURLToPath(new URL('../src/project-launcher.mjs',import.meta.url)),path.join(assets,'bin/asc.mjs'));
 const version=JSON.parse(fs.readFileSync(fileURLToPath(new URL('../package.json',import.meta.url)),'utf8')).version;
 fs.writeFileSync(path.join(assets,'runtime.json'),JSON.stringify({schema:'asc-runtime/v1',version}));
 const r=run([path.join(assets,'bin/asc.mjs'),'secret-guard','--hook'],prompt(`key ${KEY}`),{...env(root,file),ASC_CLI:cli});
 assert.equal(r.status,0);assert.match(r.stdout,/"decision":"block"/);
 const all=lines(file);
 assert.equal(all.length,1);assert.deepEqual([all[0].host,all[0].kind,all[0].decision],['claude','secret-guard','block']);
 // A hook that fails in the launcher (its module is missing) is recorded as error, not none.
 const pkg=path.join(root,'pkg');fs.mkdirSync(path.join(pkg,'bin'),{recursive:true});fs.mkdirSync(path.join(pkg,'src'));
 fs.writeFileSync(path.join(pkg,'package.json'),JSON.stringify({name:'agent-skill-chain',version}));
 fs.writeFileSync(path.join(pkg,'bin/asc-v05.mjs'),'');
 fs.copyFileSync(fileURLToPath(new URL('../src/hook-trace.mjs',import.meta.url)),path.join(pkg,'src/hook-trace.mjs'));
 fs.copyFileSync(fileURLToPath(new URL('../src/external-change-guard.mjs',import.meta.url)),path.join(pkg,'src/external-change-guard.mjs'));
 fs.copyFileSync(fileURLToPath(new URL('../src/bash-writes.mjs',import.meta.url)),path.join(pkg,'src/bash-writes.mjs'));
 fs.copyFileSync(fileURLToPath(new URL('../src/write-guidance.mjs',import.meta.url)),path.join(pkg,'src/write-guidance.mjs'));
 // the external-change guard reads a push's destination with the exec shim's rule (and its table of gh api writes)
 for(const f of ['exec-shim.mjs','gh-api-write.mjs'])fs.copyFileSync(fileURLToPath(new URL(`../src/${f}`,import.meta.url)),path.join(pkg,'src',f));
 const broken=run([path.join(assets,'bin/asc.mjs'),'secret-guard','--hook'],prompt(`key ${KEY}`),{...env(root,file),ASC_CLI:path.join(pkg,'bin/asc-v05.mjs')});
 assert.equal(broken.status,0);assert.equal(broken.stdout,'');
 assert.equal(lines(file)[1].decision,'error');
});

test('Given a trace file that is a FIFO with no reader, When a hook runs, Then it ends with its own output',{skip:process.platform==='win32'},t=>{
 const root=fresh(t),fifo=path.join(root,'fifo');
 assert.equal(spawnSync('mkfifo',[fifo]).status,0);
 const input=prompt(`key ${KEY}`),off=run([cli,'secret-guard','--hook'],input,env(root));
 const r=run([cli,'secret-guard','--hook'],input,{...env(root,fifo)});
 assert.equal(r.status,0);assert.equal(r.stdout,off.stdout);
});

test('Given a Codex Stop, When delegation-stop blocks or cannot block, Then the adapter writes one line each and the CLI it starts has the trace off',async t=>{
 const root=fresh(t),file=path.join(root,'trace.jsonl'),calls=[];
 const stop=extra=>Readable.from([Buffer.from(JSON.stringify({hook_event_name:'Stop',session_id:'c-1',turn_id:'t-1',cwd:root,stop_hook_active:false,last_assistant_message:'起票しますか',...extra}))]);
 let out='';
 const spawn=(args,options)=>{calls.push(options);return {status:0,stdout:'{"decision":"block","reason":"r"}\n'};};
 await runCodexHook('delegation-stop',stop(),s=>out+=s,{env:{ASC_HOOK_TRACE:file},spawn});
 await runCodexHook('delegation-stop',stop({turn_id:'t-2',stop_hook_active:true}),s=>out+=s,{env:{ASC_HOOK_TRACE:file},spawn});
 assert.equal(out,'{"decision":"block","reason":"r"}\n');
 assert.equal(calls.length,1);assert.equal(calls[0].env.ASC_HOOK_TRACE,'');
 const [a,b]=lines(file);
 assert.deepEqual([a.host,a.kind,a.event,a.session_id,a.turn_id,a.decision],['codex','delegation-stop','Stop','c-1','t-1','block']);
 assert.deepEqual([b.turn_id,b.decision],['t-2','none']);
});

test('Given the real Codex adapter, When it starts the CLI, Then the decision is recorded once',t=>{
 const root=fresh(t),file=path.join(root,'trace.jsonl');
 const r=run([codexHook,'secret-guard'],prompt(`key ${KEY}`,{turn_id:'t-9'}),env(root,file));
 assert.equal(r.status,0);assert.match(r.stdout,/"decision":"block"/);
 const all=lines(file);
 assert.equal(all.length,1);
 assert.deepEqual([all[0].host,all[0].kind,all[0].turn_id,all[0].decision],['codex','secret-guard','t-9','block']);
});

test('Given an unwritable trace path, When a hook runs, Then its output and exit are the same as with the trace off',t=>{
 const root=fresh(t),blocker=path.join(root,'file');fs.writeFileSync(blocker,'');
 const input=prompt(`key ${KEY}`);
 const off=run([cli,'secret-guard','--hook'],input,env(root));
 const bad=run([cli,'secret-guard','--hook'],input,env(root,path.join(blocker,'trace.jsonl')));
 assert.equal(bad.status,off.status);assert.equal(bad.stdout,off.stdout);assert.equal(bad.stderr,off.stderr);
});

test('Given a default trace directory others can write or a linked trace file, When a hook runs, Then nothing is written through them',{skip:process.platform==='win32'},t=>{
 const root=fresh(t),dir=traceDir(root),victim=path.join(root,'victim');
 fs.writeFileSync(victim,'keep\n');
 fs.mkdirSync(dir,{recursive:true});fs.chmodSync(dir,0o777);
 const input=prompt(`key ${KEY}`,{session_id:'../bad'});
 const off=run([cli,'secret-guard','--hook'],input,env(root));
 const open=run([cli,'secret-guard','--hook'],input,env(root,'1'));
 assert.equal(open.stdout,off.stdout);assert.deepEqual(fs.readdirSync(dir),[]);
 fs.chmodSync(dir,0o700);fs.symlinkSync(victim,path.join(dir,'unknown.jsonl'));
 const linked=run([cli,'secret-guard','--hook'],input,env(root,'1'));
 assert.equal(linked.stdout,off.stdout);assert.equal(fs.readFileSync(victim,'utf8'),'keep\n');
 const direct=run([cli,'secret-guard','--hook'],input,env(root,path.join(dir,'unknown.jsonl')));
 assert.equal(direct.stdout,off.stdout);assert.equal(fs.readFileSync(victim,'utf8'),'keep\n');
});

test('classify reads the decision the Host gets',()=>{
 assert.equal(classify(''),'none');
 assert.equal(classify('{"decision":"block","reason":"x"}\n'),'block');
 assert.equal(classify(JSON.stringify({hookSpecificOutput:{permissionDecision:'deny'}})),'deny');
 assert.equal(classify(JSON.stringify({hookSpecificOutput:{permissionDecision:'ask'}})),'ask');
 assert.equal(classify(JSON.stringify({hookSpecificOutput:{additionalContext:'rule'}})),'inject');
 assert.equal(classify('ASC: plain context'),'inject');
});
