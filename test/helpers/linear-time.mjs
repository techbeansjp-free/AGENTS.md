// #2295 (review M1): a time test that does not depend on the speed or the load of the machine. An absolute bound in
// milliseconds of wall-clock time failed on a loaded machine and, once widened for it, no longer told a quadratic form at
// the smaller size. Here the time of an input four times as long is compared with the time of the short one: linear work
// takes about 4 times (measured 2 to 5.5), quadratic work about 16. The time is the CPU time of this process (the wall
// clock of a loaded machine also counts the time other processes run: it was ten times the CPU time, unevenly), the best
// of a few runs each, and FLOOR keeps inputs that take almost no time from failing on the timer's noise. The short input
// is long enough (16,000 words) to be past the sizes where the engine's own steps show (measured below 8,000 words).
import assert from 'node:assert/strict';
const TIMES=9,FLOOR=5,RUNS=3;
const once=f=>{const started=process.cpuUsage();f();const used=process.cpuUsage(started);return (used.user+used.system)/1000;};
/** Asserts that run(make(4*n)) takes less than TIMES times the CPU time of run(make(n)) (plus the floor). make(n): the
 * input of size n. */
export function assertLinear(run,make,label,n=16000){
 const small=make(n),large=make(4*n);
 let a=Infinity,b=Infinity;
 for(let i=0;i<RUNS;i++)a=Math.min(a,once(()=>run(small)));
 // stops at the first run within the bound (a quadratic form pays for all the runs)
 for(let i=0;i<RUNS&&!(b<TIMES*(a+FLOOR));i++)b=Math.min(b,once(()=>run(large)));
 assert.ok(b<TIMES*(a+FLOOR),`${label}: ${n} words took ${a.toFixed(1)} ms of CPU and ${4*n} words ${b.toFixed(1)} ms (linear: about 4 times; the bound is ${TIMES} times)`);
}
