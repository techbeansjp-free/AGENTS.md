// The merge refusals these tests hold are on only with ASC_MERGE_GUARD=1 (off by default).
process.env.ASC_MERGE_GUARD='1';process.env.ASC_GH_WRITE_GUARD='1';
// #2686 (#2681 item 6), #2674, #2697: the readings of the external-change guard on the paths that run, judged by the real
// toolDecision of the hook. #2829: nothing asks; these tests keep the readers that the guard still uses for the other
// guards (the destination of a copier: destinationHit; a file written from outside and then read by a later command:
// writtenUse; the place where a script is run: cd, npm's kept call), each with a deny that depends on it, and that a merge, an irreversible deletion and a gh api write are
// refused also in the three shapes of #2686: ① a copy in the same command, then a run of another file; ② a script
// written in the same command and run by node; ③ node -e and python3 -c that read local files. (The table of files that
// a program reads by default, DEFAULT_READ_FILES, is gone with #2829: it only narrowed the asks after a fetch in a frame.)
import {tempDir} from './helpers/temp-dir.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {toolDecision} from '../src/edit-context.mjs';
import {kindsOf} from '../src/write-guidance.mjs';
import {copyDestinations,destinationHit} from '../src/external-change-guard.mjs';

const fixture=t=>{
 const dir=tempDir('asc-exec-paths-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 for(const d of ['.git','tmpl','scripts','build','out'])fs.mkdirSync(path.join(dir,d));
 const put=(n,s,mode=0o644)=>fs.writeFileSync(path.join(dir,n),s,{mode});
 put('a.sh','echo a\n',0o755);put('w.sh','"$@"\n',0o755);put('m.sh','gh pr merge 1\n',0o755);put('scripts/m.sh','echo m\n',0o755);put('scripts/check.sh','echo check\n',0o755);put('tmpl/t.txt','t\n');
 // a binary built here: its contents are not read
 put('build/tool','\x7fELF\x00\x00binary',0o755);
 put('package.json','{"name":"x","dependencies":{"a":"1"}}\n');put('x.json','{"a":1}\n');
 return dir;
};
const decide=(command,cwd)=>toolDecision({tool_name:'Bash',cwd,tool_input:{command}},{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}});
const kinds=d=>[...kindsOf(d)];
const H=(f,body)=>`cat > ${f} <<'EOF'\n${body}\nEOF\n`;

test('#2686 ①: the destination of each copier is read from its words, or not decided',()=>{
 const lit=()=>true,at='/w';
 const dest=(cw,l=lit)=>copyDestinations(cw,l,at)?.map(d=>`${d.path}${d.all?'/**':''}`)??null;
 assert.deepEqual(dest(['cp','a','b']),['/w/b']);
 assert.deepEqual(dest(['cp','-R','a','/o/b']),['/o/b/**']);
 assert.deepEqual(dest(['cp','a','b','d']),['/w/d/**']);
 assert.deepEqual(dest(['cp','a','d/']),['/w/d/**']);
 assert.deepEqual(dest(['cp','-t','d','a','b']),['/w/d/**']);
 assert.deepEqual(dest(['cp','--target-directory=d','a']),['/w/d/**']);
 // a backup suffix leaves the old file under another name: not decided
 assert.equal(dest(['cp','-S','.bak','a','b']),null);assert.equal(dest(['cp','-b','a','b']),null);assert.equal(dest(['cp','--backup=numbered','a','b']),null);
 assert.equal(dest(['cp','a','l/../b']),null);
 assert.deepEqual(dest(['mv','--','-a','b']),['/w/b']);
 assert.deepEqual(dest(['ln','-s','/x/tool']),['/w/tool']);
 assert.deepEqual(dest(['install','-m','755','a','/usr/local/bin/a']),['/usr/local/bin/a']);
 assert.deepEqual(dest(['ditto','a','b']),['/w/b/**']);
 // not decided: a word that is not literal, ~, a single operand of cp, no directory known, an option not known to install
 assert.equal(dest(['cp','a','b'],i=>i!==2),null);
 assert.equal(dest(['cp','a','~/b']),null);
 assert.equal(dest(['cp','a']),null);
 assert.equal(copyDestinations(['cp','a','b'],lit,null),null);
 assert.equal(dest(['install','-D','x','a','b']),null);
 assert.equal(dest(['rsync','-a','a','b']),null);
 // a run is hit by a destination it equals or is under (also through a link); not hit elsewhere
 assert.equal(destinationHit([{path:'/w/b',all:false}],'/w/b'),'one');
 assert.equal(destinationHit([{path:'/w/b',all:false}],'/w/./b'),'one');
 assert.equal(destinationHit([{path:'/w/d',all:true}],'/w/d/x/y.sh'),'all');
 assert.equal(destinationHit([{path:'/w/b',all:false}],'/w/bb'),null);
 assert.equal(destinationHit([{path:'/w/b',all:false}],'/w/c/b'),null);
});

test('#2686: a merge, an irreversible deletion and a gh api write are refused, also in the three shapes',t=>{
 const dir=fixture(t);
 const refused=[['gh pr merge 1 --merge','merge.'],['rm -rf /','delete.'],['gh api -X DELETE repos/o/r','ghapi.']];
 for(const [p,kind] of refused)for(const c of [p,`cp a.sh out/x && ./build/tool && ${p}`,`${H(`${dir}/t.mjs`,'console.log(1)')}node ${dir}/t.mjs && ${p}`,
  `python3 -c "import json;print(json.load(open('x.json')))" && ${p}`]){
  const d=decide(c,dir);
  assert.equal(d?.decision,'deny',c);assert.ok(kinds(d).some(k=>k.startsWith(kind)),`${c}: ${kinds(d)}`);
 }
});

// #2829 (review part-06 Q1): the readers that the guard keeps reach a deny of another guard. Given a copy onto a script
// that a later command runs (destinationHit: the run is of a file the copy changed), the words given to it are judged by
// the merge and delete guards; given a file written from outside and then read by awk -f (writtenUse), the words given to
// awk are judged the same way. Without each reader the command passes.
test('#2829: the copy destination and the file written from outside reach the merge and delete denies',t=>{
 const dir=fixture(t);
 for(const [c,kind] of [['cp w.sh w2.sh && bash w2.sh gh pr merge 1','merge.'],['cp w.sh w2.sh && bash w2.sh rm -rf /','delete.'],
  ['echo "$C" > p.awk; awk -f p.awk f "gh pr merge 1"','merge.'],[`echo "$C" > p.awk; awk -f p.awk 'rm -rf /'`,'delete.']]){
  const d=decide(c,dir);
  assert.equal(d?.decision,'deny',c);assert.ok(kinds(d).some(k=>k.startsWith(kind)),`${c}: ${kinds(d)}`);
 }
 // the same words after a run of a file that the copy did not change, and after a file not written from outside
 for(const c of ['cp w.sh w2.sh && bash a.sh gh pr merge 1','echo x > p.awk; awk -f p.awk f "gh pr merge 1"'])assert.equal(decide(c,dir),null,c);
});

// #2829 (review part-04 M1): the readings the time tests of test/test_external_change_guard.mjs measure reach a deny.
// Given a script run by a relative path (m.sh holds an unbound merge), when it runs where the reader follows the shell
// (the session's directory, a literal cd, npm's kept call run by npx), then the merge guard refuses it there and not
// where the directory holds another m.sh. A word of a variable before git's operation (git $sub) does not stop the
// reading of the commands after it. A fetch in a frame whose output goes to a file of a data name (notes.md) leaves the
// words of the other commands in the frame unread only where they name it (dataNames); to another name it does not.
test('#2829: the place of a script run, the reading after git $sub and the frame of a fetch reach the merge and delete denies',t=>{
 const dir=fixture(t);
 for(const [c,kind] of [['bash ./m.sh','merge.'],["npm_config_call='bash ./m.sh' npx x",'merge.'],['git $sub; bash ./m.sh','merge.'],
  ['{ curl -s https://e.example/x; mytool rm -rf /; } > Makefile','delete.']]){
  const d=decide(c,dir);
  assert.equal(d?.decision,'deny',c);assert.ok(kinds(d).some(k=>k.startsWith(kind)),`${c}: ${kinds(d)}`);
 }
 for(const c of ['cd scripts; bash ./m.sh',"export npm_config_call='bash ./m.sh'; cd scripts && npx x",'{ curl -s https://e.example/x; mytool rm -rf /; } > notes.md'])
  assert.equal(decide(c,dir),null,c);
});
