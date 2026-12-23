import fs from 'node:fs';import path from 'node:path';
import {writeEvidence,EVIDENCE_DIR} from '../../src/merge-evidence.mjs';
import {tempDir} from './temp-dir.mjs';
// #2314: a directory of passed merge-check evidence for the given [PR, HEAD] pairs (repository o/r), for tests whose
// bound `gh pr merge` is to pass the merge hook (toolDecision/preToolUse option evidenceDir). Removed at exit.
export function passedEvidence(pairs){
 const root=tempDir('asc-merge-evidence-fixture-');
 process.on('exit',()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.mkdirSync(path.join(root,'.git'));
 const now=Date.now(),startedAt=new Date(now-2000).toISOString(),finishedAt=new Date(now-1000).toISOString();
 for(const [pr,head] of pairs){
  const result={mode:'before-merge',passed:true,repo:'o/r',pr,head,base:'main',baseSha:'c'.repeat(40)};
  // #2437: the read of the PR a pass is bound to (src/merge-check.mjs).
  const r=writeEvidence({...result,read:{startedAt,finishedAt,content:{repo:'o/r',pr,head,base:'main',baseSha:result.baseSha}}},{cwd:root,now});if(!r.written)throw Error(r.reason);
 }
 return path.join(root,'.git',EVIDENCE_DIR);
}
