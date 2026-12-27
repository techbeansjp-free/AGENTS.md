import fs from 'node:fs';import {setTimeout as delay} from 'node:timers/promises';
import {endedState,readStat} from '../../src/proc-stat.mjs';
import {WAIT_BOUND_MS} from './load-bounds.mjs';

// #2586: the tests that stop a Controller and then wait for the processes of its service to end read /proc/<pid>/stat
// with their own check that took only Z for ended. A process that is killed and reaped reads Z, then X (being reaped),
// then not at all: the wait ended on a sample with the process in Z, and the assertion, which read /proc again, saw it in
// X and reported it as left after SIGTERM. Here the check is the product's (endedState), and the result is the very
// sample that ended the wait, never a second reading.

/** The identity of a running process (pid, start) for survivors(), or {pid} alone when it is not running. */
export function identify(pid,read=fs.readFileSync){
 const s=readStat(`/proc/${pid}/stat`,read);
 return s&&!endedState(s.state)?{pid,start:s.start}:{pid};
}

/** The processes of `owned` (identify) still running: the same pid and start, in a state that is not ended. Each is
 * given with the state read, for the failure message. */
export function survivors(owned,read=fs.readFileSync){
 return owned.flatMap(p=>{
  if(p.start===undefined)return [];
  const s=readStat(`/proc/${p.pid}/stat`,read);
  return s&&!endedState(s.state)&&s.start===p.start?[{pid:p.pid,start:p.start,state:s.state}]:[];
 });
}

/** Waits until no process of `owned` runs, up to `bound` (the bound for a stuck run), and returns the sample that ended
 * the wait: [] when all have ended, else those still running at the bound. */
export async function waitForEnd(owned,{bound=WAIT_BOUND_MS,interval=10,read=fs.readFileSync}={}){
 const end=Date.now()+bound;
 for(;;){
  const left=survivors(owned,read);
  if(!left.length||Date.now()>=end)return left;
  await delay(interval);
 }
}
