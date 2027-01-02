// The merge refusals these tests hold are on only with ASC_MERGE_GUARD=1 (off by default).
process.env.ASC_MERGE_GUARD='1';
/** A command that a launcher starts (mise exec --, uv run, setsid …) gets the same write guidance as the same command
 * written alone (#2694): src/bash-writes.mjs reads the launcher with the external-change guard's grammar (LAUNCHERS:
 * launchStarts…, given by src/edit-context.mjs), and only the guidance changes; the decisions (deny, pass) stay as
 * they were. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {tempDir} from './helpers/temp-dir.mjs';
import {readCommand as readBare,commandBody} from '../src/bash-writes.mjs';
import {launchStarts,launchDirs,launchPlace,launchCodes} from '../src/external-change-guard.mjs';
import {hookTargets,editContext,toolDecision} from '../src/edit-context.mjs';
import {memoryWriteDecision} from '../src/memory-write.mjs';

const LAUNCH={launchStarts,launchDirs,launchPlace,launchCodes};
const readCommand=c=>readBare(c,{launch:LAUNCH}),commandBodyOf=c=>commandBody(c,{launch:LAUNCH});
const paths=c=>readCommand(c).writes.map(w=>({path:w.path,base:w.base}));
const targets=c=>hookTargets({tool_name:'Bash',cwd:'/w',tool_input:{command:c}},{home:'/home/u'});
const NO_FACTS=()=>({docker:false,workspace:false});

// [launched, written alone]
const PAIRS=[
 ['mise exec -- rm -rf ./build','rm -rf ./build'],
 ['uv run touch ./x','touch ./x'],
 ['mise x node@24 -- tee src/a.mjs','tee src/a.mjs'],
 ['setsid cp a.txt src/b.mjs','cp a.txt src/b.mjs'],
 ['poetry run sed -i s/a/b/ src/c.py','sed -i s/a/b/ src/c.py'],
 ['bundle exec truncate -s 0 log/x.log','truncate -s 0 log/x.log'],
 ['uv run python -c "open(\'o.txt\',\'w\')"','python -c "open(\'o.txt\',\'w\')"'],
 ["mise exec -- sh -c 'touch src/d.mjs'","sh -c 'touch src/d.mjs'"],
 ['setsid mise exec -- uv run touch src/e.mjs','touch src/e.mjs'],
 ['sudo mise exec -- rm -f /w/src/f.mjs','sudo rm -f /w/src/f.mjs'],
 ['mise exec -- git commit -m x','git commit -m x'],
 // the sections chosen by the text the command writes (money, stored data, a decision) are read from the same body
 ['uv run python -c "open(\'src/price.py\',\'w\').write(str(2*3))"','python -c "open(\'src/price.py\',\'w\').write(str(2*3))"'],
 ['uv run python - <<EOF\nopen("src/price.py","w").write(str(2*3))\nEOF','python - <<EOF\nopen("src/price.py","w").write(str(2*3))\nEOF'],
 ["mise exec -- sh -c 'cp a src/price.py; echo $((2*3))'","sh -c 'cp a src/price.py; echo $((2*3))'"],
 ["mise exec -c 'cp a src/price.py; echo $((2*3))'","sh -c 'cp a src/price.py; echo $((2*3))'"],
];

test('a launched command writes, reads and texts what the same command written alone does (#2694)',()=>{
 for(const [l,alone] of PAIRS){
  assert.deepEqual(paths(l),paths(alone),l);
  assert.deepEqual(readCommand(l).texts,readCommand(alone).texts,l);
  assert(readCommand(l).writes.every(w=>w.launched===true),`${l}: its writes are marked launched`);
 }
 assert.deepEqual(readCommand('uv run cat src/a.mjs').reads,readCommand('cat src/a.mjs').reads);
 // the shell's here-document goes to the launched interpreter; its output redirection is read once, as the shell's
 assert.deepEqual(paths('uv run python - <<EOF\nopen("o.txt","w")\nEOF'),[{path:'o.txt',base:'.'}]);
 assert.deepEqual(readCommand('mise exec -- echo hi > f').writes,[{path:'f',base:'.'}]);
 // an ordinary launched command that writes nothing still gives nothing
 for(const c of ['uv run pytest','mise exec -- npm test','setsid sleep 1'])assert.deepEqual(readCommand(c).writes,[],c);
});

test('the hook targets and the guidance text of a launched command are those of the command alone (#2694)',t=>{
 for(const [l,alone] of PAIRS)assert.deepEqual(targets(l),targets(alone),l);
 const dir=tempDir('asc-launch-guidance-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const give=(sid,command)=>editContext({session_id:sid,cwd:'/w',tool_name:'Bash',tool_input:{command}},{stateDir:path.join(dir,sid),probe:NO_FACTS});
 for(const [i,[l,alone]] of PAIRS.entries()){
  const a=give(`a${i}`,alone),b=give(`l${i}`,l);
  assert.equal(b.section,a.section,l);assert.equal(b.output,a.output,l);
 }
 assert.notEqual(give('x','mise exec -- rm -rf ./src/old.mjs').output,'','a launched write of code gets the guidance');
});

test('where a launcher runs the command: its directory option, another directory or root, code, nesting (#2694)',()=>{
 // the directory option moves a relative path; an absolute one stays
 assert.deepEqual(paths('mise exec --cd sub -- touch a'),[{path:'sub/a',base:'.'}]);
 assert.deepEqual(paths('uv run --directory pkg touch a'),[{path:'pkg/a',base:'.'}]);
 assert.deepEqual(paths('mise exec --cd sub -- touch /abs/a'),[{path:'/abs/a',base:'.'}]);
 // a directory not known (an expansion) or a launcher that runs where the shell may not be (place 'cwd'): not static
 for(const c of ['mise exec --cd "$D" -- touch a','pnpm exec touch a','pixi run touch a'])assert.deepEqual(paths(c),[{path:null,base:'.'}],c);
 assert(targets('pnpm exec touch a').unknown,'pnpm exec touch a: a write whose path is not known');
 assert.deepEqual(paths('pnpm exec touch /abs/a'),[{path:'/abs/a',base:'.'}]);
 // another host or root (place 'root'): no file of this checkout as written
 for(const c of ['ssh h touch a','chroot /r touch a','systemd-run touch a'])assert.deepEqual(readCommand(c).writes,[],c);
 // a cd there runs in the launched process: the shell does not move
 assert.deepEqual(paths('mise exec -- cd x && touch y'),[{path:'y',base:'.'}]);
 assert.equal(readCommand('mise exec -- cd x').cd,'.');
 // the launcher's own code option, and a launcher that joins its words as code (sg)
 assert.deepEqual(paths('mise exec -c "touch q"'),[{path:'q',base:'.'}]);
 assert.deepEqual(paths("sg staff 'touch q'"),[{path:'q',base:'.'}]);
 // an ASC command through a launcher is read as the ASC start (once)
 assert.deepEqual(readCommand('mise exec -- node bin/asc-v05.mjs start . --path src/a.mjs').starts.map(s=>s.paths),[['src/a.mjs']]);
 assert.equal(readCommand('pnpm exec asc-v05 start . --path src/a.mjs').starts.length,1);
 // the package runners (npm exec, npx, bunx, pnpx) run their command in a directory not surely the shell's
 for(const c of ['npm exec -- rm -rf ./build','npx touch ./x','bunx touch ./x','pnpx touch ./x'])assert.deepEqual(paths(c),[{path:null,base:'.'}],c);
 assert.deepEqual(paths('npx touch /abs/x'),[{path:'/abs/x',base:'.'}]);
 assert.deepEqual(readCommand('npx tsc -p .').writes,[]);
 // launchers nested past the bound: one write that is not static
 assert.deepEqual(paths(`${'setsid '.repeat(20)}touch a`),[{path:null,base:'.'}]);
});

test('nested launchers that each may start at many words are read within a bound (#2694)',()=>{
 // each operand of mise exec without -- may start the command, and each of them is a launcher again: without a bound
 // the places to read grow as a power of the words
 // and through code: a launcher's code option whose code is such a launcher again, nested by quoting (each mise and exec
 // may start the command and reaches the same -c CODE; one bound for the whole command, the nested code included:
 // with a bound per level the body took about 1 s at 7 levels, and grows about 6 times a level)
 let nestedCode='touch a';
 for(let i=0;i<8;i++)nestedCode=`${'mise exec '.repeat(8)}-c ${JSON.stringify(nestedCode)}`;
 for(const c of [`${'mise exec '.repeat(30)}touch a`,`${'setsid mise exec '.repeat(12)}touch a`,`${'uv run -x '.repeat(20)}touch a`,nestedCode,`${'setsid '.repeat(10)}sh -c ${JSON.stringify(nestedCode)}`]){
  const t0=performance.now(),r=readCommand(c),body=commandBodyOf(c),ms=performance.now()-t0;
  assert(ms<500,`${c.slice(0,30)}…: read in ${ms.toFixed(0)} ms`);
  assert(r.writes.some(w=>w.path===null||w.path==='a'),'a write is still given (not static when the bound is reached)');
  assert.equal(typeof body,'string');
 }
});

test('the decisions stay: a launched write into the memory is not newly refused; ordinary launched commands pass (#2694)',t=>{
 const home=fs.realpathSync(tempDir('asc-launch-memory-'));t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const cwd=path.join(home,'r'),mem=path.join(home,'.claude','projects',cwd.replace(/[^A-Za-z0-9]/g,'-'),'memory');
 fs.mkdirSync(mem,{recursive:true});fs.mkdirSync(cwd,{recursive:true});
 const input=command=>({session_id:'s',cwd,transcript_path:path.join(path.dirname(mem),'s.jsonl'),tool_name:'Bash',tool_input:{command}});
 assert.equal(memoryWriteDecision(input(`tee ${mem}/note.md`),{home,env:{ASC_MEMORY_GUARD:"1"}})?.decision,"deny","the plain form is refused as before (opt-in ASC_MEMORY_GUARD=1)");
 assert.equal(memoryWriteDecision(input(`tee ${mem}/note.md`),{home,env:{}}),null,"#2681: off by default");
 assert.equal(memoryWriteDecision(input(`mise exec -- tee ${mem}/note.md`),{home,env:{ASC_MEMORY_GUARD:"1"}}),null,'the launched form is not newly refused');
 const decide=c=>toolDecision({session_id:'s',cwd:'/tmp/w',tool_name:'Bash',tool_input:{command:c}})?.decision??'pass';
 for(const c of ['mise exec -- rm -rf ./build','uv run touch ./x','setsid tee out','mise exec -- npm test','uv run pytest','mise exec --cd sub -- touch a','pnpm exec touch a'])assert.equal(decide(c),'pass',c);
});

test('a launched merge without a grant and a root deletion written directly are refused; a launched deletion is left to the Host (#2681)',()=>{
 const decide=c=>toolDecision({session_id:'s',cwd:'/tmp/w',tool_name:'Bash',tool_input:{command:c}})?.decision??'pass';
 for(const c of ['rm -rf /','mise exec -- gh pr merge 12 --merge'])assert.equal(decide(c),'deny',c);
 for(const c of ['mise exec -- rm -rf /','uv run rm -rf ~'])assert.equal(decide(c),'pass',c);
});

test('without the launcher grammar the static reading reads a launcher like every other program, as before (#2694)',()=>{
 // the memory guard (src/memory-write.mjs) reads the writes so: its decision on a launched command stays as it was
 for(const c of ['mise exec -- rm -rf ./build','uv run touch ./x','setsid tee out'])assert.deepEqual(readBare(c).writes,[],c);
 assert.deepEqual(readBare('rm -rf ./build').writes,[{path:'./build',base:'.'}]);
 assert.equal(commandBody("uv run python -c \"open('src/price.py','w')\""),"uv run python -c open('src/price.py','w')");
});

test('CodeRabbit: code options after the tools, launchers do not use up the shell depth, bun x before the interpreter, the launcher words are not in the body (#2694)',t=>{
 // mise's own options may follow its tools; after its -- they are the command's
 assert.deepEqual(paths('mise x node@24 python@3.13 -c "touch src/a.mjs"'),[{path:'src/a.mjs',base:'.'}]);
 assert.deepEqual(paths('mise x -c "touch src/a.mjs" node@24'),[{path:'src/a.mjs',base:'.'}]);
 assert.deepEqual(paths('mise exec -- python -c "open(\'src/a.py\',\'w\')"'),[{path:'src/a.py',base:'.'}]);
 // its directory options there too: the code runs in them
 for(const c of ['mise x node@24 -C sub -c "touch a"','mise x -C sub -c "touch a"','mise x node@24 -c "touch a" --cd sub'])assert.deepEqual(paths(c),[{path:'sub/a',base:'.'}],c);
 // three launchers before sh -c: the shell's own depth is not used up
 for(const c of ["setsid sh -c 'touch src/a.mjs'","setsid setsid setsid sh -c 'touch src/a.mjs'","setsid setsid setsid setsid setsid sh -c 'touch src/a.mjs'"])assert.deepEqual(paths(c),[{path:'src/a.mjs',base:'.'}],c);
 // the body that chooses the sections: the same as the command alone
 const dir=tempDir('asc-launch-body-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const give=(sid,command)=>editContext({session_id:sid,cwd:'/w',tool_name:'Bash',tool_input:{command}},{stateDir:path.join(dir,sid),probe:NO_FACTS});
 const same=[
  ['bun x python -c "open(\'/w/src/price.py\',\'w\').write(str(2*3))"','python -c "open(\'/w/src/price.py\',\'w\').write(str(2*3))"'],
  ["mise exec --command='cp a /w/src/price.py; echo $((2*3))'","sh -c 'cp a /w/src/price.py; echo $((2*3))'"],
  ["npm exec --call='cp a /w/src/price.py; echo $((2*3))'","sh -c 'cp a /w/src/price.py; echo $((2*3))'"],
  ['uv run --directory tax touch /w/src/a.mjs','touch /w/src/a.mjs'],
  ['uv run --directory migrate touch /w/src/a.mjs','touch /w/src/a.mjs'],
 ];
 for(const [i,[l,alone]] of same.entries()){
  const a=give(`ca${i}`,alone),b=give(`cl${i}`,l);
  assert.equal(b.section,a.section,l);assert.equal(b.output,a.output,l);
 }
});
