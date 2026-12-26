// #2344: assertLinear keeps telling a quadratic form while it measures again (test/helpers/linear-time.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {assertLinear,FLOOR,TIMES} from './helpers/linear-time.mjs';

// Each step scans the whole input from its end: n/16 scans of n characters.
const quadratic=s=>{let x=0;for(let i=0;i<s.length;i+=16)x+=s.lastIndexOf('\0',s.length-1)+s.indexOf('\0',i);return x;};
// One pass over the input.
const linear=s=>{let x=0;for(let i=0;i<s.length;i++)x+=s.charCodeAt(i)&1;return x;};
const make=n=>'ab '.repeat(n);

// Spins the CPU for ms milliseconds of this process's CPU time.
const spin=ms=>{const start=process.cpuUsage();while(true){const u=process.cpuUsage(start);if((u.user+u.system)/1000>=ms)return;}};
// Counts the runs of each size.
const counted=f=>{const runs=new Map();return {runs,run:s=>{runs.set(s.length,(runs.get(s.length)??0)+1);return f(s);}};};

// #2539: the size of the quadratic form is taken from this machine. A fixed 8000 words took 26 ms of CPU here but 1 to 2 ms
// on a fast CI runner, where FLOOR (5 ms) outweighed the short time: the bound TIMES*(a+FLOOR) was about 63 ms and the
// long input (about 35 ms) fell within it. A quadratic form takes about 16 times, so it fails only while
// 16*a > TIMES*(a+FLOOR), that is a > 6.4 ms; the size grows (by the square root of 2) until the short input takes 4 times
// FLOOR (20 ms) or more, where the long one is about 320 ms or more against a bound of about 225 ms on any machine.
const CPU=f=>{const started=process.cpuUsage();f();const used=process.cpuUsage(started);return (used.user+used.system)/1000;};
const sized=(f,ms)=>{
 let n=2000;
 // best of 3 runs, so that a run slowed by the load does not stop the growth early
 while(Math.min(...[0,1,2].map(()=>CPU(()=>f(make(n))))) < ms&&n<256000)n=Math.ceil(n*Math.SQRT2);
 return n;
};

test('#2344: a quadratic form fails assertLinear, after all its rounds',()=>{
 assert.ok(TIMES<16&&FLOOR>0,`the quadratic form takes about 16 times; the bound is ${TIMES} times`);
 const n=sized(quadratic,4*FLOOR);
 const q=counted(quadratic);
 assert.throws(()=>assertLinear(q.run,make,'quadratic',n),new RegExp(`quadratic: ${n} words took .* ${4*n} words`));
 // every run of the long input was taken (3 rounds of 3) before it failed
 assert.equal(q.runs.get(make(4*n).length),9);
});

test('#2344: a linear form whose first long runs are outliers passes in a later round',()=>{
 // the first 3 runs of the long input spin far past the bound (an outlier of a loaded machine or a collection)
 let long=0;const big=make(64000).length;
 const outlier=s=>{if(s.length===big&&long++<3)spin(400);return linear(s);};
 assertLinear(outlier,make,'outlier');
 assert(long>3,`the long input was measured again (${long} runs)`);
});

test('#2344: a linear form passes assertLinear',()=>{
 assertLinear(linear,make,'linear');
});
