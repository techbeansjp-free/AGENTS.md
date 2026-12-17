// #2344: assertLinear keeps telling a quadratic form while it measures again (test/helpers/linear-time.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {assertLinear} from './helpers/linear-time.mjs';

// Each step scans the whole input from its end: n/16 scans of n characters.
const quadratic=s=>{let x=0;for(let i=0;i<s.length;i+=16)x+=s.lastIndexOf('\0',s.length-1)+s.indexOf('\0',i);return x;};
// One pass over the input.
const linear=s=>{let x=0;for(let i=0;i<s.length;i++)x+=s.charCodeAt(i)&1;return x;};
const make=n=>'ab '.repeat(n);

// Spins the CPU for ms milliseconds of this process's CPU time.
const spin=ms=>{const start=process.cpuUsage();while(true){const u=process.cpuUsage(start);if((u.user+u.system)/1000>=ms)return;}};
// Counts the runs of each size.
const counted=f=>{const runs=new Map();return {runs,run:s=>{runs.set(s.length,(runs.get(s.length)??0)+1);return f(s);}};};

test('#2344: a quadratic form fails assertLinear, after all its rounds',()=>{
 const q=counted(quadratic);
 assert.throws(()=>assertLinear(q.run,make,'quadratic',8000),/8000 words took .* 32000 words/);
 // every run of the long input was taken (3 rounds of 3) before it failed
 assert.equal(q.runs.get(make(32000).length),9);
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
