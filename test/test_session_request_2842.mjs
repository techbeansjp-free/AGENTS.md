// #2842: the record of a long session (100 MB and more) was read and parsed whole on every worktree-create and review-run.
// sessionEntries now reads it from its end only as far as sessionRequest needs, and worktreeMaker parses only the lines
// that name worktree-create or a call's id. The results are the same as the whole read gives: compared here on records
// built to cross the points where the reading stops.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sessionEntries,sessionRequest,worktreeMaker,linesFromEnd,requestCapture} from '../src/session-request.mjs';
import {recordOrigin} from '../src/review-run.mjs';
import {git,setup,INITIAL} from './helpers/review-run-fixtures.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const SID='2842abcd-tail-read',T0=Date.parse('2026-12-31T00:00:00Z'),MIN=60*1000;
const iso=ms=>new Date(ms).toISOString();
const human=(uuid,ms,text)=>({type:'user',uuid,promptId:`p-${uuid}`,timestamp:iso(ms),origin:{kind:'human'},message:{role:'user',content:[{type:'text',text}]}});
const bash=(id,ms,command)=>({type:'assistant',uuid:`a-${id}`,timestamp:iso(ms),message:{role:'assistant',content:[{type:'tool_use',id,name:'Bash',input:{command}}]}});
const result=(id,ms,text)=>({type:'user',uuid:`r-${id}`,timestamp:iso(ms),toolUseResult:{stdout:'x'},message:{role:'user',content:[{type:'tool_result',tool_use_id:id,content:text}]}});
const queued=(uuid,ms,text,source)=>({type:'attachment',uuid,timestamp:iso(ms),attachment:{type:'queued_command',commandMode:'prompt',origin:{kind:'human'},prompt:text,source_uuid:source}});
const command=(uuid,ms,args)=>({type:'user',uuid,timestamp:iso(ms),message:{role:'user',content:[{type:'text',text:`<command-message>asc</command-message>\n<command-name>/asc</command-name>\n<command-args>${args}</command-args>`}]}});
const companion=(uuid,parent,ms)=>({type:'user',uuid,parentUuid:parent,isMeta:true,timestamp:iso(ms),message:{role:'user',content:[{type:'text',text:'Skill の本文'}]}});
// Filler of multi-byte text, so a chunk edge falls inside a character.
const filler=(n,k)=>'長い出力の行。'.repeat(n)+String(k);
/** A session of `blocks` works: each a prompt, some tool calls with long results, and (every fourth) a queued prompt
 * and its typed row, a slash command with its companion, a row without a time. Times go up one minute per row. */
function build(blocks,{size=400}={}){
 const rows=[];let ms=T0,k=0;const next=()=>(ms+=MIN);
 for(let b=0;b<blocks;b++){
  rows.push(human(`h${b}`,next(),b%5===3?'進捗は？':`#${2842+b%3} の作業 ${b} を進めてください。長い依頼の本文です。`));
  for(let i=0;i<6;i++){const id=`toolu_${b}_${i}`;rows.push(bash(id,next(),i===2&&b%4===1?`node bin/asc-v05.mjs worktree-create /repo ${b} fix s main`:'ls'));rows.push(result(id,next(),i===2&&b%4===1?JSON.stringify({repo:`/repo/.worktrees/w${b}`}):filler(size,k++)));}
  if(b%4===2){const q=next();rows.push(queued(`q${b}`,q,`作業中に送った追記 ${b}`,`t${b}`));rows.push(human(`t${b}`,next(),`作業中に送った追記 ${b}`));}
  if(b%4===0){const c=next();rows.push(command(`c${b}`,c,`ASC の作業 ${b} をして`));rows.push({type:'attachment',uuid:`x${b}`,timestamp:iso(next()),attachment:{type:'hook_additional_context'}});rows.push(companion(`m${b}`,`c${b}`,next()));}
  if(b%7===0)rows.push({type:'user',uuid:`n${b}`,origin:{kind:'human'},message:{role:'user',content:[{type:'text',text:`時刻の無い発話 ${b}`}]}});
 }
 return rows;
}
function write(t,rows,sid=SID){
 const config=tempDir('asc-2842-');t.after(()=>fs.rmSync(config,{recursive:true,force:true}));
 const dir=path.join(config,'projects','-repo');fs.mkdirSync(dir,{recursive:true});
 fs.writeFileSync(path.join(dir,`${sid}.jsonl`),rows.map(r=>JSON.stringify(r)).join('\n')+'\n');
 return config;
}
const timeOf=(rows,uuid)=>Date.parse(rows.find(r=>r.uuid===uuid).timestamp);

test('#2842: given a file with multi-byte text and lines longer than a chunk, when it is read from its end, then the lines are those of a whole read',t=>{
 const config=tempDir('asc-2842-lines-');t.after(()=>fs.rmSync(config,{recursive:true,force:true}));
 const file=path.join(config,'f.jsonl');
 for(const text of ['','a','\n','a\n','\n\nb','あ\nいう\n\nえお',`${'長'.repeat(5000)}\n短い\n${'字'.repeat(70)}`,'x'.repeat(10)+'\r\n'+'y']){
  fs.writeFileSync(file,text);const size=fs.statSync(file).size;
  for(const chunk of [1,2,3,7,64,1<<20]){
   const {lines,whole}=linesFromEnd(file,size,()=>false,chunk);
   assert.deepEqual({lines,whole},{lines:text.split('\n'),whole:true},`${JSON.stringify(text.slice(0,20))} chunk ${chunk}`);
   // Stopped at any line, then read on: the two parts are the whole file's lines, none read twice.
   for(const at of text.split('\n').keys()){
    let k=0;const part=linesFromEnd(file,size,()=>k++===at,chunk),rest=part.more();
    assert.deepEqual([...rest.lines,...part.lines],text.split('\n'),`${JSON.stringify(text.slice(0,20))} chunk ${chunk} stop ${at}`);
   }
  }
 }
 // A stop: the lines from the one that stopped it to the end, in file order; the bytes read so far are given.
 fs.writeFileSync(file,'一\n二\n三\n四\n');const seen=[];
 const stopped=linesFromEnd(file,fs.statSync(file).size,(line,read)=>{seen.push(read);return line==='三';},2);
 assert.deepEqual({lines:stopped.lines,whole:stopped.whole},{lines:['三','四',''],whole:false});
 assert.ok(seen.every((n,i)=>n>0&&n<=16&&(i===0||n>=seen[i-1])),JSON.stringify(seen));
 assert.deepEqual(stopped.more().lines,['一','二']);
});

test('#2842: given long sessions and the starts of their works, when the record is read from its end, then sessionRequest gives what the whole record gives, and the reading stops before the start of the file',t=>{
 const rows=build(120,{size:600}),config=write(t,rows);
 assert.ok(fs.statSync(path.join(config,'projects','-repo',`${SID}.jsonl`)).size>3*(1<<20),'the record crosses several chunks');
 const whole=sessionEntries({sessionId:SID,configDirectory:config});
 let stopped=0;
 // [boundary, createdAt, until] as worktree-create writes them: the previous worktree, this one, the next one.
 const cases=[];
 for(const b of [5,9,41,77,101,113,117]){
  const created=timeOf(rows,`a-toolu_${b}_2`)+30*1000;
  for(const prev of [0,b-4,b-1]){
   const boundary=prev>0?timeOf(rows,`a-toolu_${prev}_2`)+30*1000:0;
   for(const until of [Infinity,created+40*MIN])cases.push({boundary,created,until,issue:2842+b%3});
  }
 }
 // The last prompt before the start is older than the boundary (a long run of the agent's own calls in between).
 cases.push({boundary:timeOf(rows,'r-toolu_60_5'),created:timeOf(rows,'r-toolu_60_5')+2*MIN,until:Infinity,issue:2842});
 // No prompt at or before the start: read to the start of the file.
 cases.push({boundary:0,created:T0,until:Infinity,issue:2842});
 for(const c of cases){
  const origin={schema:'asc-review-origin/v1',sessionId:SID,createdAt:c.created,base:'main',issue:c.issue};
  const part=sessionEntries({sessionId:SID,configDirectory:config,window:{after:c.boundary,upTo:c.created}});
  if(part.partial)stopped++;
  for(const maker of [null,{by:'self'}]){
   const want=sessionRequest({origin,session:whole,boundary:c.boundary,until:c.until,maker});
   assert.deepEqual(sessionRequest({origin,session:part,boundary:c.boundary,until:c.until,maker}),want,JSON.stringify(c));
  }
  // The resumed prompts of another session after the start.
  const after=sessionEntries({sessionId:SID,configDirectory:config,window:{after:c.created}});
  assert.deepEqual(after.entries?.filter(e=>Number.isFinite(e.at)&&e.at>c.created)??[],whole.entries.filter(e=>Number.isFinite(e.at)&&e.at>c.created),JSON.stringify(c));
 }
 assert.ok(stopped>=cases.length/2,`the reading stopped early in ${stopped} of ${cases.length} cases`);
 // The rest read on (more): the result of the whole record.
 const part=sessionEntries({sessionId:SID,configDirectory:config,window:{after:timeOf(rows,'a-toolu_101_2'),upTo:timeOf(rows,'a-toolu_113_2')}});
 assert.equal(part.partial,true);const {sessionId,entries}=part.more();assert.deepEqual({sessionId,entries},whole);
 // A boundary of 0 (the session's first worktree) reads the whole record: the count of older prompts is in the request.
 assert.equal(sessionEntries({sessionId:SID,configDirectory:config,window:{after:0,upTo:timeOf(rows,'h100')}}).partial,undefined);
});

test('#2842: given a queued prompt whose typed row is named by an attachment written after it, when the stop falls there, then the typed row is still dropped and the queued prompt kept',t=>{
 // Typed row first, its attachment after: the typed row is not the last prompt (the attachment drops it).
 const rows=[human('h0',T0,'最初の依頼を進めてください。'),...Array.from({length:40},(_,i)=>result(`x${i}`,T0+(i+1)*MIN,filler(10,i))),
  human('t1',T0+50*MIN,'作業中に送った追記の本文'),queued('q1',T0+51*MIN,'作業中に送った追記の本文','t1'),result('y',T0+52*MIN,'ok')];
 const config=write(t,rows),origin={schema:'asc-review-origin/v1',sessionId:SID,createdAt:T0+53*MIN,base:'main',issue:null};
 const whole=sessionEntries({sessionId:SID,configDirectory:config});
 for(const boundary of [0,T0+30*MIN,T0+50*MIN]){
  const part=sessionEntries({sessionId:SID,configDirectory:config,window:{after:boundary,upTo:origin.createdAt}});
  assert.deepEqual(sessionRequest({origin,session:part,boundary}),sessionRequest({origin,session:whole,boundary}));
 }
});

// The whole read worktreeMaker did before #2842 (the reference the reading from the end must agree with), with the one rule
// #2842 adds: a call started more than CALL_WINDOW (10 minutes) before the origin is not counted.
const WINDOW=10*MIN;
function wholeMaker({worktree,origin,configDirectory}){
 const textsOf=c=>typeof c==='string'?[c]:Array.isArray(c)?c.filter(x=>x?.type==='text'&&typeof x.text==='string').map(x=>x.text):[];
 const names=new Set([String(worktree),path.resolve(worktree)]);
 const named=text=>[...names].some(n=>text.includes(n)||text.includes(JSON.stringify(n).slice(1,-1)));
 const resultText=content=>typeof content==='string'?content:Array.isArray(content)?content.map(c=>typeof c==='string'?c:typeof c?.text==='string'?c.text:'').join('\n'):'';
 const byPath=new Map(),pending=new Map();
 for(const dir of fs.readdirSync(path.join(configDirectory,'projects'),{withFileTypes:true}).filter(d=>d.isDirectory())){
  const base=path.join(configDirectory,'projects',dir.name),sub=path.join(base,origin.sessionId,'subagents');
  const files=[[path.join(base,`${origin.sessionId}.jsonl`),'self']];
  try{for(const f of fs.readdirSync(sub))if(/^agent-[A-Za-z0-9_-]+\.jsonl$/.test(f))files.push([path.join(sub,f),'subagent']);}catch{/* none */}
  for(const [file,kind] of files){
   let text;try{text=fs.readFileSync(file,'utf8');}catch{continue;}
   if(!text.includes('worktree-create'))continue;
   const calls=new Map();let task=null,first=true;
   for(const line of text.split('\n')){
    if(first&&kind==='subagent'&&line.trim()){first=false;try{const r=JSON.parse(line);if(r?.type==='user'&&r.isSidechain){const t=textsOf(r.message?.content).join('\n\n');if(t.trim())task=t;}}catch{/* no task */}}
    if(!line.includes('worktree-create')&&!line.includes('tool_result'))continue;
    let r;try{r=JSON.parse(line);}catch{continue;}
    for(const c of Array.isArray(r?.message?.content)?r.message.content:[]){
     if(r.type==='assistant'&&c?.type==='tool_use'&&c.name==='Bash'&&typeof c.id==='string'&&/\bworktree-create\b/.test(String(c.input?.command??''))&&Date.parse(r.timestamp??'')<=origin.createdAt&&!(Date.parse(r.timestamp??'')<origin.createdAt-WINDOW))calls.set(c.id,null);
     else if(r.type==='user'&&c?.type==='tool_result'&&calls.has(c.tool_use_id))calls.set(c.tool_use_id,resultText(c.content));
    }
   }
   const add=(map,value)=>{if(!map.has(kind))map.set(kind,new Set());map.get(kind).add(value);};
   for(const res of calls.values()){if(res===null)add(pending,task);else if(named(res))add(byPath,task);}
  }
 }
 const found=byPath.size?byPath:pending;
 if(found.size!==1)return null;
 const [[by,tasks]]=[...found];
 return {by,task:by==='subagent'&&tasks.size===1?[...tasks][0]:null};
}

test('#2842: given the calls of worktree-create in the session and its subagents, when worktreeMaker scans for them, then it answers as the whole read did',t=>{
 const create=n=>`node bin/asc-v05.mjs worktree-create /repo ${n} fix s main`,wt='/repo/.worktrees/w-new',now=T0+100*MIN;
 const noise=n=>Array.from({length:n},(_,i)=>[bash(`toolu_n${i}`,T0+i*1000,'ls'),result(`toolu_n${i}`,T0+i*1000+1,filler(30,i))]).flat();
 const sub=(rows,task='親の委任の本文です。')=>[{type:'user',isSidechain:true,uuid:'s0',timestamp:iso(T0),message:{role:'user',content:task}},...rows.map(r=>({...r,isSidechain:true}))];
 const cases={
  'pending in the session only':{self:[...noise(50),bash('toolu_c1',now-1000,create(1))]},
  'pending in a subagent, an old unanswered call in the session':{self:[bash('toolu_old',T0,create(0)),...noise(50)],agents:{a1:sub([bash('toolu_c2',now-1000,create(2))])},want:{by:'subagent',task:'親の委任の本文です。'}},
  'pending in a subagent, an unanswered call in the session within the window':{self:[...noise(50),bash('toolu_recent',now-5*MIN,create(0))],agents:{a1:sub([bash('toolu_c2',now-1000,create(2))])},want:null},
  'a long record older than the window, the call at its end':{self:[...noise(400),bash('toolu_c9',now-1000,create(9))],want:{by:'self',task:null}},
  'result names the path in a subagent':{self:noise(20),agents:{a1:sub([bash('toolu_c3',now-2000,create(3)),result('toolu_c3',now-1000,JSON.stringify({repo:wt}))])}},
  'result names another path':{self:[bash('toolu_c4',now-2000,create(4)),result('toolu_c4',now-1000,JSON.stringify({repo:'/repo/.worktrees/other'}))]},
  'result before its call, and a quoted id':{self:[result('toolu_c5',now-3000,JSON.stringify({repo:wt})),bash('toolu_c5',now-2000,create(5)),bash('toolu_q',now-1500,'echo "toolu_c5"'),result('toolu_q',now-1400,'"toolu_c5" tool_result')]},
  'a call id JSON escapes':{self:[bash('toolu_"e',now-2000,create(6)),result('toolu_"e',now-1000,JSON.stringify({repo:wt}))]},
  'a call after the origin':{self:[bash('toolu_late',now+1000,create(7))]},
  'result in the same line as another call':{self:[bash('toolu_c8',now-2000,create(8)),{type:'user',uuid:'mix',timestamp:iso(now-1000),message:{role:'user',content:[{type:'tool_result',tool_use_id:'toolu_c8',content:[{type:'text',text:`{"repo":"${wt}"}`}]}]}}]},
  'no call':{self:noise(10)},
 };
 for(const [name,c] of Object.entries(cases)){
  const config=write(t,c.self);
  for(const [id,rows] of Object.entries(c.agents??{})){const dir=path.join(config,'projects','-repo',SID,'subagents');fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,`agent-${id}.jsonl`),'\n'+rows.map(r=>JSON.stringify(r)).join('\n')+'\n');}
  const origin={sessionId:SID,createdAt:now};
  const got=worktreeMaker({worktree:wt,origin,configDirectory:config});
  assert.deepEqual(got,wholeMaker({worktree:wt,origin,configDirectory:config}),name);
  if('want' in c)assert.deepEqual(got,c.want,name);
 }
});

test('#2842: given worktree-create asking whether the request is captured, when it reads the session, then it passes the window of this worktree and gets the answer of the whole record',t=>{
 const rows=build(60),config=write(t,rows),f=setup(t),seen=[];
 const created=timeOf(rows,'a-toolu_45_2')+30*1000;
 // The session made a worktree before (its origin is in the log): prompts before it are that work's.
 const before=path.join(f.root,'wt-2842-before');git(f.repo,'worktree','add','-q','-b','w2842a',before,'main');recordOrigin(before,{base:'main',issue:2843,sessionId:SID,now:timeOf(rows,'a-toolu_41_2')+30*1000});
 const wt=path.join(f.root,'wt-2842');git(f.repo,'worktree','add','-q','-b','w2842',wt,'main');recordOrigin(wt,{base:'main',issue:2842,sessionId:SID,now:created});
 const tail=requestCapture(wt,{session:o=>{seen.push(o.window);const s=sessionEntries({...o,configDirectory:config});seen.push(s.partial);return s;},configDirectory:config});
 const whole=requestCapture(wt,{session:o=>sessionEntries({sessionId:o.sessionId,configDirectory:config}),configDirectory:config});
 assert.deepEqual(tail,whole);
 assert.deepEqual(seen,[{after:Infinity,upTo:created},true]);
 // Whatever the start prompt and the previous worktree, the answer is the whole record's (it depends on the last prompt by
 // the start only): the session's first worktree (no boundary) included.
 for(const [b,prev] of [[9,0],[21,17],[53,52],[58,41]]){
  const f2=setup(t),made=timeOf(rows,`a-toolu_${b}_2`)+30*1000,w=path.join(f2.root,`wt-${b}`);
  if(prev){const p=path.join(f2.root,`wt-${b}-prev`);git(f2.repo,'worktree','add','-q','-b',`p${b}`,p,'main');recordOrigin(p,{base:'main',issue:2843,sessionId:SID,now:timeOf(rows,`a-toolu_${prev}_2`)+30*1000});}
  git(f2.repo,'worktree','add','-q','-b',`w${b}`,w,'main');recordOrigin(w,{base:'main',issue:2842+b%3,sessionId:SID,now:made});
  const got=requestCapture(w,{session:o=>sessionEntries({...o,configDirectory:config}),configDirectory:config});
  assert.deepEqual(got,requestCapture(w,{session:o=>sessionEntries({sessionId:o.sessionId,configDirectory:config}),configDirectory:config}),`block ${b}`);
 }
});

test('#2842: given a previous worktree far back (or none) and a long record, when the reading passes TAIL_LIMIT after the last prompt by the start, then it stops, the start and the later prompts are those of the whole record, and the request says the older prompts were not read',t=>{
 const rows=build(60,{size:600}),config=write(t,rows),whole=sessionEntries({sessionId:SID,configDirectory:config});
 const created=timeOf(rows,'a-toolu_52_2')+30*1000,origin={schema:'asc-review-origin/v1',sessionId:SID,createdAt:created,base:'main',issue:2842+52%3};
 for(const boundary of [0,timeOf(rows,'a-toolu_5_2')]){
  const part=sessionEntries({sessionId:SID,configDirectory:config,window:{after:boundary,upTo:created},limit:256*1024});
  assert.equal(part.truncated,true);assert.equal(part.partial,true);
  const got=sessionRequest({origin,session:part,boundary}),want=sessionRequest({origin,session:whole,boundary});
  assert.equal(got.ok,true);assert.equal(got.start,want.start);assert.deepEqual(got.additions,want.additions);assert.deepEqual(got.nextStart,want.nextStart);
  assert.match(got.text,/記録の末尾32 MBより前の発話は読んでいない/);assert.doesNotMatch(want.text,/読んでいない/);
  // The newest of the earlier prompts are the whole record's (only the older ones are not read).
  assert.deepEqual(got.earlier,want.earlier.slice(want.earlier.length-got.earlier.length));
  // Read on (more), the result is the whole record's.
  assert.deepEqual(sessionRequest({origin,session:part.more(),boundary}),want);
 }
});

test('#2842 (r0-Q1): given a queued prompt whose attachment is written before its typed row (the order Claude Code writes them), when the stop point falls just before the pair, then the typed row is dropped and the queued prompt kept, as in the whole record',t=>{
 const text='作業中に送った追記の本文で、二十字を超える長さがある。';
 const gap=[0,100,60*1000,9*MIN];
 for(const d of gap){
  const q=T0+60*MIN;
  const rows=[human('h0',T0,'最初の依頼を進めてください。'),...Array.from({length:40},(_,i)=>result(`x${i}`,T0+(i+1)*MIN,filler(10,i))),
   queued('q1',q,text,'t1'),human('t1',q+d,text),result('y',q+d+MIN,'ok')];
  const config=write(t,rows),whole=sessionEntries({sessionId:SID,configDirectory:config});
  for(const boundary of [q-MIN,q+1,q+d]){
   const origin={schema:'asc-review-origin/v1',sessionId:SID,createdAt:q+d+2*MIN,base:'main',issue:null};
   const part=sessionEntries({sessionId:SID,configDirectory:config,window:{after:boundary,upTo:origin.createdAt}});
   assert.deepEqual(sessionRequest({origin,session:part,boundary}),sessionRequest({origin,session:whole,boundary}),`gap ${d} boundary ${boundary-q}`);
  }
 }
});

test('#2842 (review M2): given review-run reading the records itself (no session given to it), when the start is identified, not identified, or another session resumed the work, then the request it gives the Reviewer, and its stop, are those of the whole records',async t=>{
 const rows=build(40),SID2='2842abcd-resumed-b';
 const created=timeOf(rows,'a-toolu_32_2')+30*1000,boundary=timeOf(rows,'a-toolu_28_2')+30*1000;
 const later=[human('z1',created+5*MIN,'再開した session での、この作業への追記の本文です。'),result('z2',created+6*MIN,'ok')];
 const saved={dir:process.env.CLAUDE_CONFIG_DIR,sid:process.env.CLAUDE_CODE_SESSION_ID};
 t.after(()=>{for(const [k,v] of [['CLAUDE_CONFIG_DIR',saved.dir],['CLAUDE_CODE_SESSION_ID',saved.sid]])if(v===undefined)delete process.env[k];else process.env[k]=v;});
 const runs=async({issue,sid=SID,args=[]})=>{
  const out=[];
  for(const mode of ['own','whole']){
   const f=setup(t);f.review(INITIAL);
   const config=write(t,rows);const dir=path.join(config,'projects','-repo');fs.writeFileSync(path.join(dir,`${SID2}.jsonl`),later.map(r=>JSON.stringify(r)).join('\n')+'\n');
   process.env.CLAUDE_CONFIG_DIR=config;process.env.CLAUDE_CODE_SESSION_ID=sid;
   const read=id=>sessionEntries({sessionId:id,configDirectory:config});
   const extra={sessionTexts:undefined,origin:()=>({schema:'asc-review-origin/v1',sessionId:SID,createdAt:created,base:'main',issue}),boundary:()=>boundary,configDirectory:config,...mode==='whole'?{session:()=>read(sid),sessionOf:read}:{}};
   const file=path.join(f.root,'req.txt');fs.writeFileSync(file,'#2843 の作業 10 を進めてください。長い依頼の本文です。');
   const r=await f.run(args.map(a=>a==='<file>'?file:a),extra);
   const norm=text=>String(text).split(f.root).join('<root>').split(config).join('<config>').replace(/log: \S+test\.log/g,'log: <log>').replace(/試験\d+分\d+秒/g,'試験<time>');
   out.push({exitCode:r.exitCode,stdout:norm(r.stdout).split('\n').filter(l=>!/試験\d|秒）|ms\)/.test(l)).join('\n'),input:f.launches().map(l=>norm(l.input))});
  }
  assert.deepEqual(out[0],out[1]);
  return out[0];
 };
 // Identified: the prompt names this worktree's Issue (the reading stops at the previous worktree).
 const own=await runs({issue:2842+32%3});
 assert.equal(own.input.length,1,own.stdout);assert.match(own.input[0],/作業 32 を進めてください/);
 // Not identified (the prompt names another Issue), with a file holding an older prompt of the session: read on to the start.
 const file=await runs({issue:2799,args:['--request-file','<file>']});
 assert.match(file.stdout,/作業開始の発話を特定できない/);
 // Another session resumed the work: its prompts after the start are given (read from its end to the start).
 const resumed=await runs({issue:2842+32%3,sid:SID2});
 assert.equal(resumed.input.length,1,resumed.stdout);assert.match(resumed.input[0],/再開した session での、この作業への追記/);
});
