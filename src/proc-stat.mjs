/** Linux /proc/<pid>/stat, read in one place: the state of a process, its group and its start (#2586). */
import fs from 'node:fs';

/**
 * Whether a state letter is that of a process that has ended: Z (a zombie, not yet reaped) or X (being reaped: its
 * parent has collected it and /proc still shows it for a moment before it goes). A process that is killed and reaped
 * reads as Z, then X, then not at all. A check that counted only Z as ended read the X a moment after the Z as a
 * running process again, the same process (same pid and start), and so reported a descendant that had ended as left.
 */
export const endedState=state=>state==='Z'||state==='X';

/**
 * The fields of a stat line: state, pgrp and start (field 22, clock ticks since boot; with the pid it names one process
 * and not a later one with the same pid). comm may hold spaces and parentheses, so it ends at the last ')'. null when
 * the text is not a stat line.
 */
export function parseStat(text){
 const close=typeof text==='string'?text.lastIndexOf(')'):-1;if(close<0)return null;
 const fields=text.slice(close+2).split(' ');if(!fields[0])return null;
 return {state:fields[0],pgrp:Number(fields[2]),start:fields[19]};
}

/** parseStat of the file (a /proc/<pid>/stat or /proc/<pid>/task/<tid>/stat), or null when it cannot be read: the
 * process is gone (ENOENT, or ESRCH when it went between the open and the read) or the file is not there. */
export function readStat(file,read=fs.readFileSync){
 try{return parseStat(read(file,'utf8'));}catch{return null;}
}

/** The start of the process pid while it runs, or null when it has ended or is gone: its identity for a later check. */
export function runningStart(pid,read=fs.readFileSync){
 const s=readStat(`/proc/${pid}/stat`,read);
 return s&&!endedState(s.state)?s.start??null:null;
}
