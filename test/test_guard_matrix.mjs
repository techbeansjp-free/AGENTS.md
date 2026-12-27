/**
 * #2640 (step 1, no change of behaviour): the synthetic matrix of the external-change guard (scripts/guard-matrix.mjs)
 * and the replay harness (scripts/guard-replay.mjs). Writer form × path form × the slot the content reaches: every row
 * that reaches a slot asks on main, and keeps asking (not denied) after the guard follows written content to where it
 * reaches. The rows that pass on main are listed with their reason (NOT_REACHED, GAPS_ON_MAIN); the reported false
 * positives (FALSE_ASKS) still ask on main and are pinned here, so the change that makes them pass also moves them.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {externalChangeDecision} from '../src/external-change-guard.mjs';
import {rows,WRITERS,PATHS,SLOTS,NOT_REACHED,GAPS_ON_MAIN,FALSE_ASKS,CONTROLS} from '../scripts/guard-matrix.mjs';
import {compare,decide,mergeRows,metrics,reasonKey,redact,stubFs,stubReaches,localImports,withFs,ENV} from '../scripts/guard-replay.mjs';
import {assertLinear} from './helpers/linear-time.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const ROOT=path.dirname(path.dirname(new URL(import.meta.url).pathname));
const guard={externalChangeDecision};
const d=c=>decide(guard,{command:c,cwd:'/r/repo'}).decision;

test('the matrix covers every writer, path form and slot',()=>{
 const all=rows();
 assert.equal(all.length,Object.keys(WRITERS).length*Object.keys(PATHS).length*Object.keys(SLOTS).length);
 assert.deepEqual(new Set(all.map(r=>r.writer)),new Set(['curl','gh','clone','unpack','tee','redirect']));
 assert.deepEqual(new Set(all.map(r=>r.path)),new Set(['literal','variable','relative','cwd']));
 for(const s of ['execute','source','load-awk','load-node','load-make','build','cd-build','git','git-hookspath','env-node','env-python','env-bash','env-git','move-cp','move-mv','move-ln','move-tee'])
  assert.ok(Object.hasOwn(SLOTS,s),s);
 for(const k of [...NOT_REACHED.keys(),...GAPS_ON_MAIN.keys()])assert.ok(all.some(r=>r.key===k),k);
});

test('every row whose content reaches a slot asks (not deny); the rows that pass are listed with the reason',()=>{
 const wrong=[];
 for(const r of rows()){
  const want=NOT_REACHED.has(r.key)||GAPS_ON_MAIN.has(r.key)?'pass':'ask',got=d(r.command);
  if(got!==want)wrong.push(`${r.key}: ${got}, expected ${want}: ${r.command}`);
 }
 assert.deepEqual(wrong,[]);
});

// The reported false positives: still asking on main (a known failure, pinned so that CI stays green). The change that
// follows written content to where it reaches makes them pass: then they move to the controls below.
test('the reported false positives still ask on main; each half alone passes',()=>{
 for(const f of FALSE_ASKS)assert.equal(d(f.command),'ask',f.id);
 for(const c of CONTROLS)assert.equal(d(c),'pass',c);
});

test('the stubbed file system: every path an empty directory, .git only at the row cwd; node:fs restored after',()=>{
 const fsStub=stubFs('/r/repo');
 assert.equal(fsStub.statSync('/no/such/dir').isDirectory(),true);
 assert.equal(fsStub.realpathSync('/a/../b'),'/b');
 assert.equal(fsStub.statSync('/r/repo/.git').isDirectory(),true);
 assert.throws(()=>fsStub.statSync('/r/repo/sub/.git'),{code:'ENOENT'});
 assert.throws(()=>fsStub.readFileSync('/r/repo/x.sh'),{code:'EISDIR'});
 assert.deepEqual(fsStub.readdirSync('/r/repo/.git/worktrees'),[]);
 const real=fs.statSync;
 withFs(fsStub,()=>assert.notEqual(fs.statSync,real));
 assert.equal(fs.statSync,real);
 assert.throws(()=>withFs(fsStub,()=>{throw new Error('x');}),/x/);
 assert.equal(fs.statSync,real);
});

// A cd into a directory that is gone at hook time made the replay depend on the machine; with the stub it does not.
test('the replay is deterministic: a cd into a directory that is not there decides as one that is',()=>{
 const t=tempDir('asc-2640-');
 try{
  const gone=path.join(t,'gone'),here=path.join(t,'here');
  fs.mkdirSync(here);
  const row=x=>({command:`cd ${x} && bash run.sh`,cwd:t,count:1});
  assert.equal(decide(guard,row(gone)).decision,decide(guard,row(here)).decision);
  assert.deepEqual(decide(guard,row(gone)),decide(guard,row(gone)));
 }finally{fs.rmSync(t,{recursive:true,force:true});}
});

test('compare counts transitions, reason changes, regressions and the rows that newly pass (redacted)',()=>{
 const ask={decision:'ask',reason:'ASCの外部変更の確認：実行内容が静的に決まらないcommand（x：y） は、外部…'};
 const base={externalChangeDecision:i=>/^a/.test(i.tool_input.command)?ask:null};
 const head={externalChangeDecision:i=>/^ab/.test(i.tool_input.command)?null:/^p/.test(i.tool_input.command)?ask:base.externalChangeDecision(i),
  replayTrace:()=>({writer:'curl -o /dev/null',consumer:'git',why:'no file written'})};
 const rs=mergeRows([{command:'ab /Users/someone/x/y/z.sh',cwd:null,count:2,tool:'Bash'},{command:'ac',cwd:null,count:1,tool:'Bash'},
  {command:'p',cwd:null,count:1,tool:'Bash'},{command:'p',cwd:null,count:3,tool:'Bash'},{command:'q',cwd:null,count:1,tool:'Bash'}]);
 const r=compare(base,head,rs,{realFs:true});
 assert.equal(r.rows,4);assert.equal(r.weightedRows,8);
 assert.deepEqual(r.transitions,{'ask->ask':1,'ask->pass':1,'pass->ask':1,'pass->pass':1});
 assert.equal(r.regressions.length,1);assert.equal(r.regressions[0].command,'p');
 assert.equal(r.newlyPassing.length,1);
 assert.equal(r.newlyPassing[0].command,'ab <path>.sh');
 assert.deepEqual([r.newlyPassing[0].writer,r.newlyPassing[0].consumer,r.newlyPassing[0].why],['curl -o /dev/null','git','no file written']);
 assert.equal(r.newlyPassing[0].baseReason,'実行内容が静的に決まらないcommand（x）');
 assert.equal(r.traced,true);
 // an exception of the guard stops (the hook asks on it): pass to error is a regression, error to pass newly passes
 const thrower={externalChangeDecision:i=>{if(i.tool_input.command==='q')throw new Error('boom');return null;}};
 const e=compare({externalChangeDecision:()=>null},thrower,mergeRows([{command:'q',cwd:null,count:1,tool:'Bash'}]),{realFs:true});
 assert.deepEqual(e.transitions,{'pass->error':1});assert.equal(e.regressions.length,1);
 assert.equal(compare(thrower,{externalChangeDecision:()=>null},mergeRows([{command:'q',cwd:null,count:1,tool:'Bash'}]),{realFs:true}).newlyPassing.length,1);
 // ask to deny is a regression; deny to ask is not
 const askAll={externalChangeDecision:()=>ask},denyAll={externalChangeDecision:()=>({decision:'deny',reason:'x'})},one=mergeRows([{command:'z',cwd:null,count:1,tool:'Bash'}]);
 assert.equal(compare(askAll,denyAll,one,{realFs:true}).regressions.length,1);
 assert.equal(compare(denyAll,askAll,one,{realFs:true}).regressions.length,0);
 assert.throws(()=>mergeRows([{command:3,cwd:null,count:1,tool:'Bash'}]),/no command string/);
});
// every form that loads node:fs sees the stub (syncBuiltinESMExports carries it to the named exports and the namespace);
// a module that loads another module of the file system (fs/promises) is refused
test('the stub reaches every import form of node:fs; a source that loads fs/promises is refused',async()=>{
 assert.equal(stubReaches("import fs from 'node:fs';"),true);
 for(const src of ["import {statSync} from 'node:fs';","import fs,{statSync} from 'fs';","import * as fs from 'node:fs';","const fs=require('fs');"])
  assert.equal(stubReaches(src),true,src);
 for(const src of ["import fsp from 'node:fs/promises';","import {stat} from \"fs/promises\";","await import('node:fs/promises')"])assert.equal(stubReaches(src),false,src);
 const mods=localImports(path.join(ROOT,'src','external-change-guard.mjs')).map(f=>path.basename(f));
 for(const f of ['external-change-guard.mjs','bash-writes.mjs','write-guidance.mjs'])assert.ok(mods.includes(f),f);
 for(const f of mods)assert.equal(stubReaches(fs.readFileSync(path.join(ROOT,'src',f),'utf8')),true,f);
 const t=tempDir('asc-2640-');
 try{
  const f=path.join(t,'m.mjs'),gone=path.join(t,'no','such');
  fs.writeFileSync(f,"import fs,{statSync} from 'node:fs';import * as ns from 'node:fs';\nexport const dirs=p=>[fs.statSync(p),statSync(p),ns.statSync(p)].map(s=>s.isDirectory());\n");
  const m=await import(f);
  assert.deepEqual(withFs(stubFs(t),()=>m.dirs(gone)),[true,true,true]);
  assert.throws(()=>m.dirs(gone),{code:'ENOENT'});
 }finally{fs.rmSync(t,{recursive:true,force:true});}
});

test('redact hides identifiers; reasonKey drops the variable parts',()=>{
 const s=redact(`cd /Users/name/projects/秘密 && git log 1a2b3c4d5e6f && gh pr view 2641 --repo org/repo https://github.com/org/repo/pull/9 a@b.com ghp_abcdefghijkl /private/tmp/claude-1/s/9/x.sh 'a long quoted message that says a lot'`+
  ` && git clone git@github.com:acme/secret-repo.git && df -h /Volumes/ssd-01 && ssh admin@prod-db ls && GH_TOKEN=abc123 gh pr list && echo AKIAABCDEFGH1234 && cd ~/projects/myproj && node .worktrees/x-2640-slug/m.mjs && echo q1w2e3r4t5y6u7i8o9p0a && gh repo list --owner=acme-internal --org=acme2 --user=someone`,4000);
 for(const leak of ['Users/name','秘密','1a2b3c4d','2641','org/repo','a@b.com','ghp_','claude-1','long quoted','acme','secret-repo','ssd-01','admin','prod-db','abc123','AKIA','myproj','2640-slug','q1w2e3','acme-internal','acme2','someone'])
  assert.ok(!s.includes(leak),`${leak}: ${s}`);
 assert.match(s,/<url>/);assert.match(s,/node <path>\.mjs/);assert.match(s,/GH_TOKEN=<value>/);assert.match(s,/--owner=<value>/);
 assert.equal(redact(`cd /a/b && gh pr view 12 --repo o/r 2>/dev/null | head -n 3; echo 'x y'`),'cd <path> && gh <arg> <arg> <n> --repo <path> 2> <path> | head -n <n> ; echo <text>');
 // linear in the length of a run that a pattern could start in at every position
 for(const [label,make] of [['word then @',n=>'x'.repeat(n)+'@'],['letters',n=>'a'.repeat(n)],['slashes',n=>'x/'.repeat(n)],['assignments',n=>'a='.repeat(n)],['open quotes',n=>"'a ".repeat(n)],['substitutions',n=>'$('.repeat(n)],['operators',n=>'a|'.repeat(n)],['here-documents',n=>'cat <<E\n'+'x\n'.repeat(n)]])
  assertLinear(c=>redact(c),make,label);
 assert.equal(redact('a '.repeat(300)).length,241);
 // a here-document's body is hidden whole (its lines are not read as commands); a here-string is a word
 assert.equal(redact("cat > /tmp/x.py <<'EOF'\nimport secretthing\nEOF\npython3 /tmp/x.py"),'cat > <path>.py << <delimiter> <here-document> ; python3 <path>.py');
 assert.equal(redact('cat <<-END\n\tfoo bar\n\tEND\nls'),'cat << <delimiter> <here-document> ; ls');
 assert.equal(redact('cat <<<word'),'cat <<< <arg>');assert.equal(redact('x'.repeat(300)),'<arg>');
 assert.equal(reasonKey(null),null);
 assert.equal(reasonKey('ASCの外部変更の確認：このcommandは中身を読み切れないため実行しない。読み切れなかった箇所：実行内容が静的に決まらないcommand（a：b）。これは'),'実行内容が静的に決まらないcommand（a）');
});

test('the CLI replays the synthetic matrix of a root against itself with no regression; it needs its inputs',()=>{
 const t=tempDir('asc-2640-');
 try{
  const out=path.join(t,'r.json');
  const r=spawnSync(process.execPath,['scripts/guard-replay.mjs','--base','.','--head','.','--synthetic','--out',out],{cwd:ROOT,encoding:'utf8',env:{...process.env,...ENV}});
  assert.equal(r.status,0,r.stderr);
  const rep=JSON.parse(fs.readFileSync(out,'utf8'));
  assert.equal(rep.schema,'asc-guard-replay/v1');assert.equal(rep.fs,'stub');
  assert.equal(rep.regressionCount,0);assert.equal(rep.newlyPassingCount,0);
  assert.equal(rep.totals.base.ask,rep.totals.head.ask);
  assert.equal(spawnSync(process.execPath,['scripts/guard-replay.mjs','--base','.'],{cwd:ROOT,encoding:'utf8'}).status,2);
  assert.equal(spawnSync(process.execPath,['scripts/guard-replay.mjs','--nope'],{cwd:ROOT,encoding:'utf8'}).status,2);
  for(const n of ['abc','-1','1.5'])assert.equal(spawnSync(process.execPath,['scripts/guard-replay.mjs','--base','.','--head','.','--synthetic','--list',n],{cwd:ROOT,encoding:'utf8'}).status,2,n);
  // a row without a command string is counted as skipped; a row that is not an object is refused
  const part=path.join(t,'c.jsonl');fs.writeFileSync(part,'{"command":"ls"}\n{"cwd":"/x","command":null}\n');
  const ok=spawnSync(process.execPath,['scripts/guard-replay.mjs','--base','.','--head','.','--corpus',part],{cwd:ROOT,encoding:'utf8'});
  assert.equal(ok.status,0,ok.stderr);assert.deepEqual([JSON.parse(ok.stdout).rows,JSON.parse(ok.stdout).skipped],[1,1]);
  const bad=path.join(t,'d.json');fs.writeFileSync(bad,'[{"command":"ls"},3]');
  assert.equal(spawnSync(process.execPath,['scripts/guard-replay.mjs','--base','.','--head','.','--corpus',bad],{cwd:ROOT,encoding:'utf8'}).status,2);
 }finally{fs.rmSync(t,{recursive:true,force:true});}
});

test('metrics counts the tables and branches of a source file',()=>{
 const t=tempDir('asc-2640-');
 try{
  const f=path.join(t,'m.mjs');
  fs.writeFileSync(f,"const A=/x/,B=new Set([1]),C=new Map(),D=[1],E={a:1};export const F=/y/;\nfunction g(x){if(x&&x.y)return x?1:2;switch(x){case 1:return 0;default:return x??3;}}\n");
  const m=metrics(f);
  assert.deepEqual(m.tables,{regex:2,set:1,map:1,array:1,object:1,total:6});
  assert.deepEqual(m.branches,{if:1,ternary:1,case:1,logical:2,total:5});
 }finally{fs.rmSync(t,{recursive:true,force:true});}
});
