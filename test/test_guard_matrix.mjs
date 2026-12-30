/**
 * #2640: the synthetic matrix of the external-change guard (scripts/guard-matrix.mjs) and the replay harness
 * (scripts/guard-replay.mjs). Writer form × path form × the slot the content reaches: every row that reaches a slot asks
 * (not denied). A slot executes, loads or builds a path the writer supplies. NOT_REACHED lists exceptions.
 * The gaps of main (GAPS_CLOSED) ask and the reported false positives (FALSE_ASKS) pass.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import util from 'node:util';
import {rows,WRITERS,PATHS,SLOTS,NOT_REACHED,GAPS_CLOSED,FALSE_ASKS,CONTROLS,OPERATION_ROWS} from '../scripts/guard-matrix.mjs';
import {allowed,redactTrace} from '../scripts/guard-redact.mjs';
import {compare,decide,mergeRows,metrics,reasonFragments,reasonKey,redact,stubFs,stubReaches,localImports,withFs,installForwarders,loadGuard,ENV} from '../scripts/guard-replay.mjs';
import {assertLinear} from './helpers/linear-time.mjs';
import {scanScript,regexProblems} from '../src/design-warnings.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {lex,dialectIn} from '../src/bash-writes.mjs';

const ROOT=path.dirname(path.dirname(new URL(import.meta.url).pathname));
// as the replay loads it: the forwarders are installed before the guard is loaded (a function it copied out of node:fs
// at load time is a forwarder too)
const guard=await loadGuard(ROOT);
const d=c=>decide(guard,{command:c,cwd:'/r/repo'}).decision;

test('the matrix covers every writer, path form and slot',()=>{
 const all=rows();
 assert.equal(all.length,Object.keys(WRITERS).length*Object.keys(PATHS).length*Object.keys(SLOTS).length);
 assert.deepEqual(new Set(all.map(r=>r.writer)),new Set(['curl','gh','clone','unpack','tee','redirect']));
 assert.deepEqual(new Set(all.map(r=>r.path)),new Set(['literal','variable','relative','cwd']));
 for(const s of ['execute','source','load-awk','load-node','load-make','build','cd-build','git','git-hookspath','env-node','env-python','env-bash','env-git','move-cp','move-mv','move-ln','move-tee'])
  assert.ok(Object.hasOwn(SLOTS,s),s);
 for(const k of [...NOT_REACHED.keys(),...GAPS_CLOSED.keys()])assert.ok(all.some(r=>r.key===k),k);
});

// #2640 (step 3): the gaps of main (GAPS_CLOSED) ask too, and so does git after a clone (NOT_REACHED is empty)
test('every row whose content reaches a slot asks (not deny); the rows that pass are listed with the reason',()=>{
 const wrong=[];
 for(const r of rows()){
  const want=NOT_REACHED.has(r.key)?'pass':'ask',got=d(r.command);
  if(got!==want)wrong.push(`${r.key}: ${got}, expected ${want}: ${r.command}`);
 }
 assert.deepEqual(wrong,[]);
});

// #2640 (step 2): given a word of gh or git that chooses the operation, filled by the input of xargs, find or parallel or
// by a command substitution, when the guard decides, then it refuses (it asked or passed on main); the data positions, the
// values of the options before the operation and a variable decide as on main (OPERATION_ROWS: base and head).
test('#2640 step 2: a gh or git operation that the input or a substitution chooses is refused; appended data alone passes',()=>{
 const wrong=[];
 for(const r of OPERATION_ROWS){const got=d(r.command);if(got!==r.head)wrong.push(`${got}, expected ${r.head}: ${r.command}`);}
 assert.deepEqual(wrong,[]);
 // every form the decision names is a row that moves to deny (a variable there: to ask, PR #2679 comment 8135628623); the
 // three rows with input appended to a fixed operation no longer ask (#2825).
 assert.deepEqual(OPERATION_ROWS.filter(r=>r.base!==r.head&&r.head==='pass').map(r=>r.command),
  ['echo 1 | xargs gh pr view','echo 1 | xargs gh pr merge','echo 1 | xargs gh api']);
 assert.ok(OPERATION_ROWS.filter(r=>r.base!==r.head&&r.head!=='pass').every(r=>r.head==='deny'||r.head==='ask'&&(/"?\$(?:X\b|@|\{a\[@\]\})/.test(r.command)||dialectIn(lex(r.command)))));
 assert.ok(OPERATION_ROWS.filter(r=>r.base===r.head).length>=10);
});

// #2640 (step 3): the reported false positives pass (they asked on main), and the trace says why: no content from outside
// is written (curl -o /dev/null; gh --url names an Issue, not a clone). Each half alone passes as before.
test('the reported false positives pass with the reason of the trace; each half alone passes',()=>{
 for(const f of FALSE_ASKS){const x=decide(guard,{command:f.command,cwd:'/r/repo'});assert.equal(x.decision,'pass',f.id);assert.equal(x.trace?.why,'no-outside-write',f.id);}
 for(const c of CONTROLS)assert.equal(d(c),'pass',c);
});

test('the stubbed file system: every path an empty directory, .git only at the row cwd; the row is active only inside withFs',()=>{
 const fsStub=stubFs('/r/repo');
 assert.equal(fsStub.statSync('/no/such/dir').isDirectory(),true);
 assert.equal(fsStub.realpathSync('/a/../b'),'/b');
 assert.equal(fsStub.statSync('/r/repo/.git').isDirectory(),true);
 assert.throws(()=>fsStub.statSync('/r/repo/sub/.git'),{code:'ENOENT'});
 assert.throws(()=>fsStub.readFileSync('/r/repo/x.sh'),{code:'EISDIR'});
 assert.deepEqual(fsStub.readdirSync('/r/repo/.git/worktrees'),[]);
 // the row is active only inside withFs, also when f throws
 const gone='/no/such/dir/2640';
 assert.equal(withFs(fsStub,()=>fs.statSync(gone).isDirectory()),true);
 assert.throws(()=>fs.statSync(gone),{code:'ENOENT'});
 assert.throws(()=>withFs(fsStub,()=>{throw new Error('x');}),/x/);
 assert.throws(()=>fs.statSync(gone),{code:'ENOENT'});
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
 const F=['実行内容が静的に決まらないcommand','ASCの外部変更の確認：',' は、外部…'],fragments={base:F,head:F};
 const r=compare(base,head,rs,{realFs:true,fragments});
 assert.equal(r.rows,4);assert.equal(r.weightedRows,8);
 assert.deepEqual(r.transitions,{'ask->ask':1,'ask->pass':1,'pass->ask':1,'pass->pass':1});
 assert.equal(r.regressions.length,1);assert.equal(r.regressions[0].command,'<command>');
 assert.equal(r.newlyPassing.length,1);
 assert.equal(r.newlyPassing[0].command,'<command> <value>');
 // the writer and why keep only the words of a trace (TRACE); the consumer is redacted as a command
 assert.deepEqual([r.newlyPassing[0].writer,r.newlyPassing[0].consumer,r.newlyPassing[0].why],['<value> <value> <value>','git','<value> <value> <value>']);
 assert.equal(redactTrace('data-program shell-word /Users/x outside-write not-reached'),'data-program shell-word <value> outside-write <value>');
 // CodeRabbit: a list of consumers is redacted name by name (a known program after the first is kept, a value hidden)
 const listed=compare(base,{externalChangeDecision:()=>null,replayTrace:()=>({writer:'outside-write',consumer:['jq','cat','/Users/x/run'],why:'data-program data-program data-program'})},
  mergeRows([{command:'ac',cwd:null,count:1,tool:'Bash'}]),{realFs:true,fragments});
 assert.equal(listed.newlyPassing[0].consumer,'jq cat <command>');
 assert.equal(r.newlyPassing[0].baseReason,'実行内容が静的に決まらないcommand…');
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

test('no word of a command reaches the report through a reason, a trace or an exception (M1 of review 004)',()=>{
 const LEAK='/Users/x/acme';
 const files=[path.join(ROOT,'src','external-change-guard.mjs'),path.join(ROOT,'src','write-guidance.mjs'),path.join(ROOT,'src','bash-writes.mjs')];
 const F=reasonFragments(files);
 assert.ok(F.length>50&&F.every(f=>f.length>=4&&/[^\x00-\x7F]/.test(f)),'the fragments are the guard\'s own fixed text');
 assert.ok(!F.some(f=>f.includes('acme')));
 // the two templates of the guard that put a path in a reason, with the path in their slot
 const reasons=[`ASCの外部変更の確認：git reset --hard を別の作業場所（${LEAK}）で行う`,`ASCの外部変更の確認：script file ${LEAK}を、同じBash commandの中で先に書き換え得る`,
  `ASCの外部変更の確認：読み切れなかった箇所：実行内容が静的に決まらないcommand（${LEAK}：${LEAK} acme）。これは`];
 let n=0;
 const ask={externalChangeDecision:()=>({decision:'ask',reason:reasons[n++%reasons.length]}),replayTrace:()=>({writer:`curl -o ${LEAK}`,consumer:`bash ${LEAK}/run.sh`,why:`${LEAK} is not read`})};
 const thrower={externalChangeDecision:()=>{throw new Error(LEAK);}};
 class Leaky extends Error{}Object.defineProperty(Leaky,'name',{value:LEAK});
 const thrower2={externalChangeDecision:()=>{throw new Leaky(LEAK);}};
 const pass={externalChangeDecision:()=>null,replayTrace:ask.replayTrace};
 const rs=mergeRows([1,2,3].map(i=>({command:`bash ${LEAK}/${i}.sh`,cwd:LEAK,count:1,tool:'Bash'})));
 const fragments={base:F,head:F};
 for(const [b,h] of [[ask,pass],[pass,ask],[thrower,pass],[pass,thrower],[thrower2,pass],[ask,thrower2]]){
  const out=JSON.stringify(compare(b,h,rs,{realFs:true,fragments}));
  for(const w of ['acme','Users','/x'])assert.ok(!out.includes(w),`${w} in ${out}`);
 }
 const k=compare(ask,pass,rs,{realFs:true,fragments}).newlyPassing.map(r=>r.baseReason);
 assert.ok(k.some(x=>x.includes('実行内容が静的に決まらないcommand（')),k.join('\n'));
 // a module that loadGuard did not load has no fragments: its reasons are only …
 assert.equal(reasonKey(`ASCの外部変更の確認：${LEAK}`),'…');
});
// the forwarders: every way of loading node:fs, and a function copied out of it at load time, sees the stub; only
// fs/promises and fs.promises (not functions) are refused
test('the stub reaches node:fs however a module loads it or copies a function out at load time; fs/promises and .promises are refused',async()=>{
 for(const src of ["import fs from 'node:fs';","import {statSync} from 'node:fs';","import fs,{statSync} from 'fs';","import * as fs from 'node:fs';","const fs=require('fs');",
  "import fs from 'fs';const {statSync}=fs;","const st=require('fs').statSync;","import {createRequire} from 'node:module';const {statSync}=createRequire(import.meta.url)('node:fs');",
  "const {statSync}=process.getBuiltinModule('node:fs');","const {statSync}=module.require('fs');","import fs from 'fs';fs.statSync(p);"])
  assert.equal(stubReaches(src),true,src);
 for(const src of ["import fsp from 'node:fs/promises';","import {stat} from \"fs/promises\";","await import('node:fs/promises')","const p=require(`fs/promises`);",
  "import fs from 'fs';fs.promises.stat(p);","import fs from 'fs';fs['promises'].stat(p);","import {promises} from 'node:fs';","import fs,{promises as p} from 'fs';",
  "import fs from 'fs';const {promises}=fs;","const p=require('fs').promises;","import fs from 'node:fs'; (("])
  assert.equal(stubReaches(src),false,src);
 const mods=localImports(path.join(ROOT,'src','external-change-guard.mjs')).map(f=>path.basename(f));
 for(const f of ['external-change-guard.mjs','bash-writes.mjs','write-guidance.mjs'])assert.ok(mods.includes(f),f);
 for(const f of mods)assert.equal(stubReaches(fs.readFileSync(path.join(ROOT,'src',f),'utf8')),true,f);
 const t=tempDir('asc-2640-');
 try{
  const gone=path.join(t,'no','such');
  // the forwarders are installed before the modules are loaded, as loadGuard does
  installForwarders();
  const esm=path.join(t,'m.mjs'),cjs=path.join(t,'c.cjs');
  fs.writeFileSync(esm,["import fs,{statSync} from 'node:fs';","import * as ns from 'node:fs';","import {createRequire} from 'node:module';",
   "const {statSync:copied}=fs;","const viaCreateRequire=createRequire(import.meta.url)('node:fs').statSync;","const viaBuiltin=process.getBuiltinModule('node:fs').statSync;",
   "export const dirs=p=>[fs.statSync(p),statSync(p),ns.statSync(p),copied(p),viaCreateRequire(p),viaBuiltin(p)].map(s=>s.isDirectory());",""].join('\n'));
  fs.writeFileSync(cjs,["const {statSync}=require('fs');","const viaModule=module.require('fs').statSync;","const fs=require('node:fs');",
   "exports.dirs=p=>[statSync(p),viaModule(p),fs.statSync(p),fs.realpathSync.native(p)===p].map(s=>s===true||s.isDirectory());",""].join('\n'));
  const m=await import(pathToFileURL(esm).href),c=await import(pathToFileURL(cjs).href);
  assert.deepEqual(withFs(stubFs(t),()=>m.dirs(gone)),[true,true,true,true,true,true]);
  assert.deepEqual(withFs(stubFs(t),()=>c.dirs(gone)),[true,true,true,true]);
  // no active row: the real functions
  assert.throws(()=>m.dirs(gone),{code:'ENOENT'});
  assert.throws(()=>c.dirs(gone),{code:'ENOENT'});
  assert.equal(m.dirs(t).every(Boolean),true);
  // under a row, a function the stub does not have throws, whatever its name (computed, template, Reflect, fs/promises)
  const esc=path.join(t,'e.mjs');
  fs.writeFileSync(esc,["import fs from 'node:fs';","import {stat} from 'node:fs/promises';","import util from 'node:util';","const k='prom'+'ises';",
   "export const calls=[()=>fs[`promises`].stat('/'),()=>fs[k].readFile('/'),()=>Reflect.get(fs,k).lstat('/'),()=>stat('/'),()=>fs.writeFileSync('/x',''),",
   " ()=>fs.stat('/',()=>{}),()=>util.promisify(fs.exists)('/')];",""].join('\n'));
  const e=await import(pathToFileURL(esc).href);
  for(const [n,f] of e.calls.entries())assert.throws(()=>withFs(stubFs(t),f),{code:'ESTUB'},String(n));
  // #2640 (L2): a guard that catches the throw (try{fs.opendirSync(p)}catch{}: read as no file) is still an error
  const catching={externalChangeDecision:()=>{try{fs.opendirSync(t);}catch{/* read as no file */}return null;}};
  assert.deepEqual(decide(catching,{command:'ls',cwd:t}),{decision:'error',reason:null,error:'ESTUB',trace:null});
  assert.equal(decide({externalChangeDecision:()=>{fs.statSync(t);return null;}},{command:'ls',cwd:t}).decision,'pass');
  assert.equal(typeof fs.exists[util.promisify.custom],'function');
  assert.equal(await util.promisify(fs.exists)(t),true);
  // nested rows restore the row before
  const outer=stubFs(t);
  assert.equal(withFs(outer,()=>{withFs(stubFs(null),()=>0);return fs.existsSync(path.join(t,'.git'));}),true);
 }finally{fs.rmSync(t,{recursive:true,force:true});}
});

// Allowlist, fail-closed (coordinator decision on #2651 N4): only tokens of the one central list are written.
test('redact writes only allowlisted tokens; the leak forms of M1, N1 and N4 are hidden; reasonKey drops the variable parts',()=>{
 const only=t=>{if(t==='')return;for(const x of t.split(' '))assert.ok(allowed(x),`${x} in ${t}`);};
 const LEAKS=[
  // M1: a remote path, a 2-part path, user@host, an assignment, a token, the last part of a path
  ['git clone git@github.com:acme/secret-repo.git','acme','secret-repo'],['df -h /Volumes/ssd-01','ssd-01'],['ssh admin@prod-db ls','admin','prod-db'],
  ['GH_TOKEN=abc123 gh pr list','abc123'],['echo AKIAABCDEFGH1234','AKIA'],['cd ~/projects/myproj','myproj'],
  ['cd /Users/name/projects/秘密 && git log 1a2b3c4d5e6f','name','秘密','1a2b3c4d'],['gh pr view 2641 --repo org/repo https://github.com/org/repo/pull/9','2641','org','github'],
  ['echo a@b.com ghp_abcdefghijkl','a@b.com','ghp_'],['ACME_KEY=1 make','ACME'],
  // N1: a flag value after =
  ['gh repo list --owner=acme-internal --org=acme2 --user=someone -R=acme3','acme-internal','acme2','someone','acme3'],['tool --secret-flag=x','secret-flag'],
  // N4: a value glued onto a short flag; a here-document whose delimiter is not a plain word
  ['mysql -uadmin -pS3cretPass','admin','S3cret'],['gh pr list -Racme-internal','acme'],['ssh -ladmin h','admin'],['psql -dproddb','proddb'],
  ['cat <<\\EOF\nacme-internal\nEOF','acme'],['cat <<"$X"\nacme-internal\nEOF','acme'],
  // a line that cannot be read: the rest is hidden
  ['echo "acme unbalanced','acme'],['echo $(acme','acme'],['echo acme\\','acme'],['cat <<EOF\nacme-internal','acme'],
 ];
 for(const [c,...leaks] of LEAKS){
  const t=redact(c,4000);
  only(t);
  for(const l of leaks)assert.ok(!t.includes(l),`${l}: ${t}`);
 }
 assert.equal(redact('mysql -uadmin -pS3cretPass'),'<command> -u<value> -p<value>');
 assert.equal(redact('cat <<\\EOF\nacme\nEOF\nls'),'cat <hidden>');
 assert.equal(redact(`cd /a/b && gh pr view 12 --repo o/r 2>&1 >/dev/null | head -n 3; echo 'x y'`),'cd <value> && gh <value> <value> <value> --repo <value> 2>&1 > <value> | head -n <value> ; echo <value>');
 assert.equal(redact("cat > /tmp/x.py <<'EOF'\nimport secretthing\nEOF\npython3 /tmp/x.py"),'cat > <value> << <here-document> ; python3 <value>');
 assert.equal(redact('cat <<-END\n\tfoo bar\n\tEND\nls'),'cat << <here-document> ; ls');
 assert.equal(redact('cat <<<word'),'cat <<< <value>');
 // every emitted token is allowlisted, on the matrix, the reports and random text
 for(const r of rows())only(redact(r.command,4000));
 for(const f of FALSE_ASKS)only(redact(f.command,4000));
 let seed=2640;const rnd=n=>{seed=(seed*1103515245+12345)%2147483648;return seed%n;};
 const ALPHA="ab-=/.:@'\"$()<>|&;\\\n\t #{}!~0123456789xX_";
 for(let k=0;k<2000;k++){let c='';for(let n=rnd(60);n>0;n--)c+=ALPHA[rnd(ALPHA.length)];only(redact(c,4000));}
 assert.ok(!allowed('acme'));assert.ok(!allowed('--owner=acme'));assert.ok(!allowed('-pS3cret'));assert.ok(!allowed('ACME_KEY=<value>'));
 // past max: whole tokens, then …
 const long=redact('ls '+'-a '.repeat(300));assert.ok(long.length<=242&&long.endsWith('…'),long);only(long);
 // linear in the length of a run that a rule could start in at every position
 for(const [label,make] of [['word then @',n=>'x'.repeat(n)+'@'],['letters',n=>'a'.repeat(n)],['slashes',n=>'x/'.repeat(n)],['assignments',n=>'a='.repeat(n)],
  ['quotes',n=>"'a' ".repeat(n)],['substitutions',n=>'$(a) '.repeat(n)],['operators',n=>'a|'.repeat(n)],['here-documents',n=>'cat <<E\n'+'x\n'.repeat(n)+'E\n'],['lines',n=>'ls\n'.repeat(n)]])
  assertLinear(c=>redact(c,1e9),make,label);
 assert.equal(reasonKey(null),null);
 assert.equal(reasonKey('ASCの外部変更の確認：このcommandは中身を読み切れないため実行しない。読み切れなかった箇所：実行内容が静的に決まらないcommand（a：b）。これは',
  ['ASCの外部変更の確認：','このcommandは中身を読み切れないため実行しない。読み切れなかった箇所：','実行内容が静的に決まらないcommand（','）。これは']),'実行内容が静的に決まらないcommand（…）');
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

// #2640 (the review of #2654): no pattern of the harness may take time that grows with the square of its input (the
// imports are read from the syntax tree, not by a pattern over the text)
test('the patterns of the replay harness are linear; localImports reads the imports from the syntax tree',()=>{
 for(const f of ['guard-replay.mjs','guard-redact.mjs','guard-matrix.mjs'])
  for(const r of scanScript(fs.readFileSync(path.join(ROOT,'scripts',f),'utf8'),f).regexes)assert.deepEqual(regexProblems(r.pattern,r.flags),[],`${f}:${r.line}`);
 const t=tempDir('asc-2640-');
 try{
  fs.writeFileSync(path.join(t,'a.mjs'),"import\t'./b.mjs';\nexport {x} from './c.mjs';\nconst y=await import('./d.mjs');\n// import './e.mjs'\n");
  // CodeRabbit: a RegExp whose flags are not a literal leaves the imports read; an import of a name that is not a literal
  // is refused (it would be missed)
  for(const f of ['b','c','d'])fs.writeFileSync(path.join(t,`${f}.mjs`),f==='b'?"const flags='i';\nexport const x=RegExp('x',flags);\n":'export const x=1;\n');
  assert.deepEqual(localImports(path.join(t,'a.mjs')).map(f=>path.basename(f)),['a.mjs','b.mjs','c.mjs','d.mjs']);
  fs.writeFileSync(path.join(t,'e.mjs'),"const m='./b.mjs';\nawait import(m);\n");
  assert.throws(()=>localImports(path.join(t,'e.mjs')),/the imports cannot be read/);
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
