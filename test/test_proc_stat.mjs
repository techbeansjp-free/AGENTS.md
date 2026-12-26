// #2586: the liveness read from /proc/<pid>/stat. A process that is killed and reaped reads S or R, then Z, then X
// (being reaped), then not at all (ENOENT, or ESRCH between the open and the read), with the same start throughout:
// docs/evidence/2586-proc-stat-reaped records it on Linux (probe.cjs, observed.txt: Z then X in 45 of 500). These
// replay such sequences through an injected reader, so they run on any platform.
import {test} from 'node:test';import assert from 'node:assert/strict';
import {endedState,parseStat,readStat,runningStart} from '../src/proc-stat.mjs';
import {identify,survivors,waitForEnd} from './helpers/process-end.mjs';

const line=(pid,state,start='72097')=>`${pid} (node -e (x)) ${state} 1 ${pid} ${pid} 0 -1 4194304 1 0 0 0 0 0 0 0 20 0 7 0 ${start} 0 0`;
const gone=code=>{throw Object.assign(Error(code),{code});};
/** A reader that gives, for /proc/<pid>/stat, the next state of `states[pid]` at each read ('gone' throws ENOENT). */
function replay(states){
 const at={},reads=[];
 const read=file=>{
  const pid=Number(file.split('/')[2]);reads.push(pid);
  const seq=states[pid],state=seq[Math.min(at[pid]=(at[pid]??-1)+1,seq.length-1)];
  return state==='gone'?gone('ENOENT'):state==='esrch'?gone('ESRCH'):line(pid,state);
 };
 return {read,reads};
}

test('parseStat: state, group and start, with a comm that holds spaces and parentheses; null for no stat line',()=>{
 assert.deepEqual(parseStat(line(42,'S')),{state:'S',pgrp:42,start:'72097'});
 assert.deepEqual(parseStat('42 (a) Z (b) X 1 7 9 0 -1'),{state:'X',pgrp:7,start:undefined});
 for(const bad of ['', 'no parenthesis', '42 (a)', undefined])assert.equal(parseStat(bad),null,String(bad));
 assert.equal(readStat('/proc/1/stat',()=>gone('ESRCH')),null);
});

test('endedState: Z and X are ended, every other state is not',()=>{
 for(const state of ['Z','X'])assert.equal(endedState(state),true,state);
 for(const state of ['R','S','D','T','t','I','P',undefined,null])assert.equal(endedState(state),false,String(state));
});

test('runningStart: the start while it runs, null in Z, in X or gone',()=>{
 assert.equal(runningStart(7,()=>line(7,'S','100')),'100');
 for(const state of ['Z','X'])assert.equal(runningStart(7,()=>line(7,state,'100')),null,state);
 assert.equal(runningStart(7,()=>gone('ENOENT')),null);
 // The owner check of verification-resources compares this with a start string: a stat line without the start field,
 // or no stat line, is null, never undefined, so it never matches a missing start.
 for(const short of ['7 (a) S 1 7 7','',undefined])assert.equal(runningStart(7,()=>short),null,String(short));
});

// The failure on CI (#2586): the wait ended on a sample with the process in Z, the assertion read /proc again and saw
// it in X, the same pid and start, and reported it as left after SIGTERM. With X ended, no reading after the first
// ended one reports it again, whatever the order of the reads.
test('a process read Z, then X, then gone is never reported again once read ended',()=>{
 for(const seq of [['S','Z','X','gone'],['R','Z','X','esrch'],['S','X','gone'],['Z','X','X','gone']]){
  const {read}=replay({500:seq});const owned=[identify(500,read)];
  const samples=seq.slice(1).map(()=>survivors(owned,read).map(p=>p.state));
  const first=samples.findIndex(s=>!s.length);
  assert.ok(first>=0,`${seq}: never ended`);
  assert.deepEqual(samples.slice(first),samples.slice(first).map(()=>[]),`${seq}: reported again after ended (${JSON.stringify(samples)})`);
 }
});

// The check before #2586 (only Z ended), on the same sequence: the reading after the Z, in X, reports the process
// again, as the assertion on CI did (docs/evidence/2586-proc-stat-reaped, appendix A).
test('the check before #2586 (only Z ended) reports the process again on the reading in X after the Z',()=>{
 const {read}=replay({500:['S','Z','X','gone']});const owned=[identify(500,read)];
 const zOnly=()=>owned.filter(p=>{const s=readStat(`/proc/${p.pid}/stat`,read);return s&&s.state!=='Z'&&s.start===p.start;}).map(p=>p.pid);
 assert.deepEqual([zOnly(),zOnly(),zOnly()],[[],[500],[]]);
});

test('waitForEnd returns the sample that ended the wait and reads /proc no more after it',async()=>{
 const {read,reads}=replay({1:['S','S','R','Z','X'],2:['S','Z','X','gone']});
 const owned=[identify(1,read),identify(2,read)];reads.length=0;
 assert.deepEqual(await waitForEnd(owned,{interval:0,read}),[]);
 // Sample 1: 1 S, 2 Z; sample 2: 1 R, 2 X; sample 3: 1 Z, 2 gone: it ends there, and the X after it is not read.
 assert.deepEqual(reads,[1,2,1,2,1,2]);
});

test('waitForEnd at the bound gives the processes still running, with the state read; another process is not one',async()=>{
 const {read}=replay({3:['S'],4:['S']});
 const owned=[identify(3,read),{pid:4,start:'1'},{pid:5}];
 assert.deepEqual(await waitForEnd(owned,{bound:0,interval:0,read}),[{pid:3,start:'72097',state:'S'}]);
 // A process not running when it was identified ({pid} alone) is never one of them.
 assert.deepEqual(identify(6,()=>line(6,'Z')),{pid:6});
});
