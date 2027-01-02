// #2295 (review M1): a time test that does not depend on the speed or the load of the machine. An absolute bound in
// milliseconds of wall-clock time failed on a loaded machine and, once widened for it, no longer told a quadratic form at
// the smaller size. Here the time of an input four times as long is compared with the time of the short one: linear work
// takes about 4 times (measured 2 to 5.5), quadratic work about 16. The time is the CPU time of this process (the wall
// clock of a loaded machine also counts the time other processes run: it was ten times the CPU time, unevenly), the best
// of a few runs each, and FLOOR keeps inputs that take almost no time from failing on the timer's noise. The short input
// is long enough (16,000 words) to be past the sizes where the engine's own steps show (measured below 8,000 words).
// #2344: the long input could still take 15 times the short one in several runs in a row (16,000 words 21 ms and 64,000
// words 310 to 370 ms on a loaded machine; 75 to 110 ms the next round): the heap and the compiled code are not yet
// grown for the long input, and a collection of the garbage of an earlier run falls in a later one. So a measure that is
// over the bound is taken again, both sizes (up to ATTEMPTS rounds), keeping the best of all; the garbage is collected
// before each run only when the process allows it (node --expose-gc; npm test and CI do not pass it, so there the
// measuring again is what keeps an outlier from failing). A quadratic form stays about 16 times in every round.
import assert from 'node:assert/strict';
// #2875: the self-tests of this judgement (test/test_linear_time.mjs) pass their own measure, a counted clock, so that
// whether the judgement fails a quadratic form or passes an outlier does not depend on the speed or the load of the
// runner (#2539 sized the input from this machine and still measured a quadratic form within the bound on a CI runner).
// Every other caller leaves it out and is measured by once, the CPU time of this process. TIMES and FLOOR are exported
// for those self-tests, which state the bound in the same units.
export const TIMES=9,FLOOR=5;
const RUNS=3,ATTEMPTS=3;
const once=f=>{globalThis.gc?.();const started=process.cpuUsage();f();const used=process.cpuUsage(started);return (used.user+used.system)/1000;};
/** Asserts that run(make(4*n)) takes less than TIMES times the CPU time of run(make(n)) (plus the floor), the best of
 * the runs of up to ATTEMPTS rounds. make(n): the input of size n. measure(f): runs f once and returns the time it took in
 * milliseconds (default: the CPU time of this process; only the self-tests of this judgement pass another). */
export function assertLinear(run,make,label,n=16000,{measure=once}={}){
 const small=make(n),large=make(4*n);
 let a=Infinity,b=Infinity;
 const within=()=>b<TIMES*(a+FLOOR);
 for(let k=0;k<ATTEMPTS&&!within();k++){
  // the short input first in every round: its first runs also warm the code the long one uses
  for(let i=0;i<RUNS;i++)a=Math.min(a,measure(()=>run(small)));
  // stops at the first run within the bound (a quadratic form pays for all the runs)
  for(let i=0;i<RUNS&&!within();i++)b=Math.min(b,measure(()=>run(large)));
 }
 assert.ok(within(),`${label}: ${n} words took ${a.toFixed(1)} ms of CPU and ${4*n} words ${b.toFixed(1)} ms (linear: about 4 times; the bound is ${TIMES} times)`);
}
