// #2344: assertLinear keeps telling a quadratic form while it measures again (test/helpers/linear-time.mjs).
// #2875: the judgement is tested with a counted clock, not the time of this machine. #2539 sized a real quadratic form from
// this machine and it still took within the bound on a CI runner ("Missing expected exception", merge_group run
// 53224090351), so whether the test failed depended on the runner. Here a run spends the milliseconds its input is to take
// on the clock and the measure returns what the run spent: every run gives the same number on any machine. The real clock
// (the CPU time of this process, the default) is still what the last two tests and every other caller of assertLinear use.
import test from 'node:test';
import assert from 'node:assert/strict';
import {assertLinear,FLOOR,TIMES} from './helpers/linear-time.mjs';

const make=n=>'ab '.repeat(n);
const N=16000,SHORT=make(N).length,LONG=make(4*N).length;
// One pass over the input.
const linear=s=>{let x=0;for(let i=0;i<s.length;i++)x+=s.charCodeAt(i)&1;return x;};

// A counted clock and a form whose run of an input of the given length spends cost(length, k) ms on it (k: the runs of
// that length so far, from 0); runs counts the runs of each length.
const form=cost=>{
 let now=0;const runs=new Map();
 const run=s=>{const k=runs.get(s.length)??0;runs.set(s.length,k+1);now+=cost(s.length,k);};
 const measure=f=>{const start=now;f();return now-start;};
 return {run,runs,measure};
};
// A form taking short ms for the short input and long ms for the long one.
const sized=(short,long)=>form(length=>length===SHORT?short:length===LONG?long:assert.fail(`unexpected length ${length}`));

test('#2344: a quadratic form fails assertLinear, after all its rounds',()=>{
 assert.ok(TIMES<16&&FLOOR>0,`the quadratic form takes 16 times; the bound is ${TIMES} times`);
 // 4 times the input, 16 times the time: 20 ms and 320 ms against the bound 9*(20+5) = 225 ms
 const q=form(length=>20*(length/SHORT)**2);
 assert.throws(()=>assertLinear(q.run,make,'quadratic',N,{measure:q.measure}),
  {message:new RegExp(`^quadratic: ${N} words took 20\\.0 ms of CPU and ${4*N} words 320\\.0 ms `)});
 // every run was taken (3 rounds of 3 of each size) before it failed
 assert.equal(q.runs.get(SHORT),9);
 assert.equal(q.runs.get(LONG),9);
});

test('#2344: a linear form whose first long runs are outliers passes in a later round',()=>{
 // the first 3 runs of the long input take far past the bound (an outlier of a loaded machine or a collection): 400 ms
 // against 9*(1+5) = 54 ms; the fourth takes 4 ms
 const o=form((length,k)=>length===SHORT?1:k<3?400:4);
 assertLinear(o.run,make,'outlier',N,{measure:o.measure});
 // the second round measured both sizes again and stopped at the first long run within the bound
 assert.equal(o.runs.get(SHORT),6);
 assert.equal(o.runs.get(LONG),4);
});

test('#2875: the bound is TIMES times the short time plus FLOOR, exclusive',()=>{
 // [short ms, long ms, passes]: 9*(10+5) = 135 ms
 for(const [short,long,passes] of [[10,134.9,true],[10,135,false],[10,4,true]]){
  const f=sized(short,long);
  const check=()=>assertLinear(f.run,make,`${short} and ${long} ms`,N,{measure:f.measure});
  if(passes)check();else assert.throws(check,/the bound is 9 times/,`${short} and ${long} ms`);
 }
});

test('#2875: FLOOR lets an input that takes almost no time pass at 16 times',()=>{
 // 0.2 ms and 3.2 ms: 16 times, but within 9*(0.2+5) = 46.8 ms, so the timer's noise on tiny inputs does not fail
 const f=sized(0.2,3.2);
 assertLinear(f.run,make,'tiny',N,{measure:f.measure});
});

// Spins the CPU for ms milliseconds of this process's CPU time.
const spin=ms=>{const start=process.cpuUsage();while(true){const u=process.cpuUsage(start);if((u.user+u.system)/1000>=ms)return;}};

test('#2875: the default measure is the CPU time of this process in milliseconds',()=>{
 // The long input spins 100 ms of CPU time and the short one does nothing: on the real clock the long run takes at least
 // 100 ms whatever the load (the measure starts before the spin), and the bound 9*(a+5) stays under 100 ms unless the
 // best of 9 runs of nothing takes 6.1 ms of CPU. A measure in seconds (0.1) or one that returns 0 passes it instead.
 const run=s=>{if(s.length===LONG)spin(100);};
 let message='';
 assert.throws(()=>assertLinear(run,make,'spin',N),e=>{message=e.message;return true;});
 const [,long]=message.match(/ (\d+\.\d) ms \(linear/)??assert.fail(message);
 assert.ok(Number(long)>=100&&Number(long)<100000,`the long run in ms: ${message}`);
});

test('#2344: a linear form passes assertLinear',()=>{
 // the real clock (the default measure)
 assertLinear(linear,make,'linear');
});
