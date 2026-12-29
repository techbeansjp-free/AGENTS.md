/** A command that a launcher starts (mise exec --, uv run, setsid …) gets the same write guidance as the same command
 * written alone (#2694): src/bash-writes.mjs reads the launcher with the external-change guard's grammar (LAUNCHERS:
 * launchStarts), and only the guidance changes; the decisions (deny, ask, pass) stay as they were. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';
import {readCommand} from '../src/bash-writes.mjs';
import {hookTargets,editContext,toolDecision} from '../src/edit-context.mjs';
import {memoryWriteDecision} from '../src/memory-write.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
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
 // launchers nested past the bound: one write that is not static
 assert.deepEqual(paths(`${'setsid '.repeat(20)}touch a`),[{path:null,base:'.'}]);
});

test('the decisions stay: a launched write into the memory is not newly refused; ordinary launched commands pass (#2694)',t=>{
 const home=fs.realpathSync(tempDir('asc-launch-memory-'));t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const cwd=path.join(home,'r'),mem=path.join(home,'.claude','projects',cwd.replace(/[^A-Za-z0-9]/g,'-'),'memory');
 fs.mkdirSync(mem,{recursive:true});fs.mkdirSync(cwd,{recursive:true});
 const input=command=>({session_id:'s',cwd,transcript_path:path.join(path.dirname(mem),'s.jsonl'),tool_name:'Bash',tool_input:{command}});
 assert.equal(memoryWriteDecision(input(`tee ${mem}/note.md`),{home})?.decision,'deny','the plain form is refused as before');
 assert.equal(memoryWriteDecision(input(`mise exec -- tee ${mem}/note.md`),{home}),null,'the launched form is not newly refused');
 const decide=c=>toolDecision({session_id:'s',cwd:'/tmp/w',tool_name:'Bash',tool_input:{command:c}})?.decision??'pass';
 for(const c of ['mise exec -- rm -rf ./build','uv run touch ./x','setsid tee out','mise exec -- npm test','uv run pytest','mise exec --cd sub -- touch a','pnpm exec touch a'])assert.equal(decide(c),'pass',c);
});

test('本番の変更・取り消せない削除の確認が残る：a launched production change is asked, an irreversible deletion and a merge without a grant are refused',()=>{
 const decide=c=>toolDecision({session_id:'s',cwd:'/tmp/w',tool_name:'Bash',tool_input:{command:c}})?.decision??'pass';
 for(const c of ['mise exec -- kubectl apply -f x.yaml','kubectl apply -f x.yaml'])assert.equal(decide(c),'ask',c);
 for(const c of ['mise exec -- rm -rf /','uv run rm -rf ~','rm -rf /','mise exec -- gh pr merge 12 --merge'])assert.equal(decide(c),'deny',c);
});

test('src/bash-writes.mjs and src/external-change-guard.mjs import each other: each loads first in a new process',()=>{
 for(const f of ['bash-writes','external-change-guard','edit-context','memory-write','delete-guard','merge-guard']){
  const r=spawnSync(process.execPath,['--input-type=module','-e',`await import(${JSON.stringify(path.join(root,'src',`${f}.mjs`))});`],{encoding:'utf8'});
  assert.equal(r.status,0,`${f}: ${r.stderr}`);
 }
});
