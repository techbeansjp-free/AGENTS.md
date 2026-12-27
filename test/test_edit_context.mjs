import {tempDir} from './helpers/temp-dir.mjs';
import {managedSettingsArgs,managedSettingsEnv} from './helpers/managed-settings.mjs';
/**
 * #2039 C4改: edit-context --hook gives the guidance section of a change before it, at the first of (a) Edit/Write/MultiEdit,
 * (b) the ASC start in Bash (--path) or (c) a static write in Bash, once per section per session (exclusive marker files),
 * with lexically normalised paths, nothing for ASC/Host files or paths outside cwd, and never blocks a tool.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {execFileSync,spawn,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {alreadyRead,bsdSedGuidance,editContext as rawEditContext,forgetGiven,globbedPath,hookTargets,preToolUse as rawPreToolUse,projectPath,toolDecision,reviewNextGuidance,onceGiven} from '../src/edit-context.mjs';
import {GUIDANCE_MAX_BYTES,IMPLEMENTATION,SECTIONS,guidanceOf,sectionFor,sectionsFor,sectionText} from '../src/guidance-section.mjs';
import {HOOK_DELIVERY,nextCommand,startGuidance} from '../src/worktree-execution.mjs';
import {editHookEntry} from '../src/project-assets.mjs';
import {readCommand} from '../src/bash-writes.mjs';
import {shellArg,ascCli} from '../src/guidance-section.mjs';
import {deliveredNotice} from './helpers/delivered-notice.mjs';
const editContext=deliveredNotice(rawEditContext,{object:true});
const preToolUse=deliveredNotice(rawPreToolUse);
const root=fileURLToPath(new URL('..',import.meta.url));
const cli=path.join(root,'bin/asc-v05.mjs');
const ctx=out=>JSON.parse(out).hookSpecificOutput;
const bash=command=>hookTargets({tool_name:'Bash',cwd:'/w',tool_input:{command}});
// The fake cwd /w has no project: the conditional paragraphs (#2179 C5) are asked of this probe (none apply) so the other tests stay on the base sections.
const NO_FACTS=()=>({docker:false,workspace:false});
const state=t=>{const dir=tempDir('asc-edit-context-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return {stateDir:path.join(dir,'state'),dir,probe:NO_FACTS};};

test('(a) Edit/Write/MultiEdit: the section of the path, once per section per session; ASC/Host files, outside paths and no session give nothing',t=>{
 const opts=state(t);
 const first=editContext({session_id:'s',cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/docs/db/tables.md'}},opts);
 assert.equal(first.section,'writing');
 assert.deepEqual(first.sections,['writing','writing-facts','writing-review'],'a document: only the writing rules, no build or tests (#2076)');
 const code=editContext({session_id:'p',cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs'}},opts);
 assert.deepEqual(code.sections,['precheck','method','implementation'],'code: the common check before the change, then the section of the path');
 const c=ctx(code.output),cc=c.additionalContext,impl=fs.readFileSync(path.join(root,'skills/asc/references/implementation.md'),'utf8');
 assert.equal(c.hookEventName,'PreToolUse');
 // #2179: the general section without the worktree-verify paragraph (it comes with its command) and, in a project with no
 // Docker, workspace or log words (C5), without the Docker, logs and snapshot paragraphs (tested whole below).
 const general=sectionText(impl,'実装と検証の実行').split('\n\n');
 for(const p of general)assert.equal(cc.includes(p),!/^(?:任意の `worktree-verify|検証でDockerを使う場合は|ログ・metric・alertを|ビルド・テストにsnapshot)/.test(p),p.slice(0,20));
 assert(cc.includes('\n'+sectionText(impl,'変更前の確認')+'\n\n'),'the whole common section');
 // The first guidance of a main-thread session (not from start) names where the ASC procedure is, once.
 assert.match(cc,/^変更を伴う作業のASCの手順（作業場所の決定と`start`から）は`asc` Skillにある（このsessionで呼ぶか読んでいれば繰り返さない。Skillツールが無ければ\S*skills\/asc\/SKILL\.md）。\nASCの案内（編集するpath src\/a\.mjs に当てはまる節。各節はこのsessionで1回だけ示す）\n【skills\/asc\/references\/implementation\.md#変更前の確認。変更の前に1回】/);
 assert.match(cc,/\n【skills\/asc\/references\/implementation\.md#実装と検証の実行（要点。`worktree-verify`・Docker・ログ・snapshotの段落は当てはまる命令・project・編集で届く）】\n/);
 // #2179: the operation and the once-per-session note are said once, in the line before the sections.
 assert.equal(cc.split('このsessionで1回だけ示す').length,2,'the note once');
 const fc=ctx(first.output).additionalContext;
 assert.match(fc,/^変更を伴う作業のASCの手順（作業場所の決定と`start`から）は`asc` Skillにある（このsessionで呼ぶか読んでいれば繰り返さない。Skillツールが無ければ\S*skills\/asc\/SKILL\.md）。\n/,'a document first: the line comes with the writing rules');
 assert(!fc.includes('implementation.md#'),'a document: no section of implementation.md');
 const later=editContext({session_id:'s',cwd:'/w',tool_name:'Edit',tool_input:{file_path:'/w/bin/x.mjs'}},opts);
 assert.deepEqual(later.sections,['precheck','method','implementation'],'code after a document: the common and the general section');
 assert(!ctx(later.output).additionalContext.startsWith('変更を伴う作業のASCの手順'),'the line once per session');
 assert.equal(editContext({session_id:'s',cwd:'/w',tool_name:'Edit',tool_input:{file_path:'/w/bin/y.mjs'}},opts).output,'','then nothing');
 assert.equal(editContext({session_id:'s',cwd:'/w',tool_name:'MultiEdit',tool_input:{file_path:'/w/web/A.tsx'}},opts).section,'boundary');
 assert.equal(editContext({session_id:'s2',cwd:'/w',tool_name:'Edit',tool_input:{file_path:'/w/bin/x.mjs'}},opts).section,'implementation','another session gets it again');
 for(const p of ['.agent-skill-chain/skills/asc/SKILL.md','.claude/settings.json','.agents/skills/asc/SKILL.md','.codex/hooks.json','.worktrees/x/.agent-skill-chain/a.md','src/../.claude/settings.json','src/../../w/.git/config'])
  assert.equal(editContext({session_id:'s3',cwd:'/w',tool_name:'Write',tool_input:{file_path:`/w/${p}`}},opts).output,'',p);
 assert.equal(editContext({session_id:'s3',cwd:'/w',tool_name:'Write',tool_input:{file_path:'/Users/someone/private/notes.ts'}},opts).output,'','outside cwd');
 assert.equal(editContext({session_id:'s3',cwd:'/w',tool_name:'Read',tool_input:{file_path:'/w/src/a.ts'}},opts).output,'','not an edit tool');
 assert.equal(editContext({cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.ts'}},opts).output,'','no session id');
 assert.equal(editContext({session_id:'s4',cwd:'/w',tool_name:'Write',tool_input:{}},opts).output,'');
});

test('lexical normalisation: .. and . segments are resolved before the ASC/Host and cwd checks',()=>{
 assert.equal(projectPath('/w','.','/w/src/../.agent-skill-chain/x.md'),'.agent-skill-chain/x.md');
 assert.equal(projectPath('/w','.','./web/../web/A.tsx'),'web/A.tsx');
 assert.equal(projectPath('/w','docs/db','tables.md'),'docs/db/tables.md');
 assert.equal(projectPath('/w','.','../w2/a.ts'),null);
 assert.equal(projectPath('/w','.','/w'),null);
 assert.equal(projectPath('/w','.','~/a.ts'),null);
 for(const c of ['echo x > src/../.agent-skill-chain/skills/asc/SKILL.md','sed -i s/a/b/ ./src/../.claude/settings.json','tee docs/../.git/hooks/pre-commit','echo x > ../outside.ts','node .agent-skill-chain/bin/asc.mjs start . --path src/../.agent-skill-chain/x'])
  assert.equal(bash(c).trigger,null,c);
 assert.deepEqual(bash('echo > ./web/../web/A.tsx').paths,['web/A.tsx']);
});

test('(b) the ASC start in Bash: paths from --path (also --path=), no --path gives the general section',()=>{
 assert.deepEqual(bash('node .agent-skill-chain/bin/asc.mjs start . --path bin/count.mjs 2>&1 | head -40'),{trigger:'start',paths:['bin/count.mjs'],unknown:false});
 assert.deepEqual(bash('cd sub && node "$CLAUDE_PROJECT_DIR/.agent-skill-chain/bin/asc.mjs" start "$PWD" --path=web/A.tsx --path docs/x.md').paths,['web/A.tsx','docs/x.md']);
 assert.deepEqual(bash('node .agent-skill-chain/bin/asc.mjs start .'),{trigger:'start',paths:[],unknown:true});
 assert.equal(bash('npx agent-skill-chain start . --path src/a.ts').trigger,'start');
 // npm exec|x reaches the same bin (the reading is shared with the host-session launch, src/bash-writes.mjs ascCommandAt).
 // Launcher options that take a value as the next word skip it (--package x, --import x), like their --opt=x form.
 for(const c of ['npm exec --yes -- agent-skill-chain start . --path src/a.ts','npm exec agent-skill-chain --yes -- start . --path src/a.ts','npm x asc-v05 -- start . --path src/a.ts','npm exec agent-skill-chain -- start . --path src/a.ts','npm exec -p agent-skill-chain -- start . --path src/a.ts',
  'npm exec --package agent-skill-chain -- asc-v05 start . --path src/a.ts','npm exec --package=agent-skill-chain -- asc-v05 start . --path src/a.ts',
  'npx -p agent-skill-chain asc-v05 start . --path src/a.ts','node --import tsx bin/asc-v05.mjs start . --path src/a.ts','node -r ./x.cjs bin/asc.mjs start . --path src/a.ts'])
  assert.deepEqual(bash(c).paths,['src/a.ts'],c);
 // Without a `--` before the bin, npm keeps the options after the bin up to a `--` as its own: the CLI gets
 // `start . src/a.ts` (measured with npm 10.5) and refuses it, as a start without --path; no path is recorded.
 for(const c of ['npm exec agent-skill-chain start . --path src/a.ts','npm x asc-v05 start . --path src/a.ts','npm exec -p agent-skill-chain start . --path src/a.ts'])
  assert.deepEqual(bash(c),{trigger:'start',paths:[],unknown:true},c);
 // After a `--` before the bin, npm passes a later `--` to the bin, which does not take it for start: none is recorded
 // (without a `--` before the bin, npm takes the one after it as the end of its own options: start, above).
 for(const c of ['npm install agent-skill-chain start','npm exec other start . --path a','npm exec --yes -- agent-skill-chain -- start . --path src/a.ts',
  'npm exec --package agent-skill-chain other start . --path a','npx agent-skill-chain -- start . --path src/a.ts'])assert.equal(bash(c).trigger,null,c);
 assert.equal(bash('asc-v05 start /w/.worktrees/x --path src/a.ts').trigger,'start');
 for(const c of ['node .agent-skill-chain/bin/asc.mjs --help','node .agent-skill-chain/bin/asc.mjs resume-context .','echo start','node other.mjs start . --path a'])
  assert.equal(bash(c).trigger,null,c);
 assert.equal(sectionFor(bash('node .agent-skill-chain/bin/asc.mjs start . --path web/A.tsx').paths).id,'boundary');
});

test('(c) static writes in Bash: redirections, tee, sed -i, cp/mv/touch, sh -c, embedded interpreters with a write sign',()=>{
 const cases={
  'echo x > src/a.ts':['src/a.ts'],
  'printf "%s\\n" a >> notes.txt':['notes.txt'],
  "cat > docs/x.md <<'EOF'\nhello > not/a/file\nEOF":['docs/x.md'],
  'printf a | tee -a notes.md':['notes.md'],
  "sed -i '' 's/a/b/' bin/count.mjs":['bin/count.mjs'],
  'sed -i.bak -e s/a/b/ x.txt':['x.txt'],
  "perl -pi -e 's/a/b/' lib/a.pl":['lib/a.pl'],
  "perl -i.bak -pe 's/a/b/' lib/b.pl":['lib/b.pl'],
  "perl -Ilib -pi -e 's/a/b/' lib/c.pl":['lib/c.pl'],
  'cmd &> build.log':['build.log'],
  'cp a.txt b/c.txt':['b/c.txt'],
  'mkdir -p docs/db && cd docs/db && echo hi > tables.md':['docs/db/tables.md'],
  'bash -c "echo hi > src/b.ts"':['src/b.ts'],
  'node -e "require(\'fs\').writeFileSync(\'web/A.tsx\',\'x\')"':['web/A.tsx'],
  "python3 -c \"open('out/a.json','w').write('{}')\"":['out/a.json'],
  "python3 - <<'PY'\nfrom pathlib import Path\nPath('docs/a.md').write_text('x')\nPY":[],
 };
 for(const [c,paths] of Object.entries(cases)){const r=bash(c);assert.equal(r.trigger,'write',c);assert.deepEqual(r.paths,paths,c);}
 // A write whose path is not static gives the general section.
 for(const c of ["python3 - <<'E'\np='bin/count.mjs'\ns=open(p).read()\nopen(p,'w').write(s)\nE",'echo x > "$OUT"','patch -p1 < fix.diff','git apply fix.diff','cd "$DIR" && echo > a.ts','bash -c "$CMD"'])
  assert.deepEqual(bash(c),{trigger:'write',paths:[],unknown:true},c);
 assert.equal(sectionFor([]).id,'implementation');
 assert.equal(sectionFor(['README.md']).id,'writing','documents only: the writing rules, not an error (#2076)');
 assert.equal(sectionFor(['docs/img/flow.png']),undefined);
});

test('(c) review fixes: python open() with a nested first argument, comparison followed by a write, expansion-only sh -c, perl -lpi',()=>{
 for(const c of ["python3 -c \"open(os.path.join(d,'a.txt'),'w').write(x)\"","python3 -c \"open(f'docs/{n}.md','w').write(x)\"","python3 -c \"open(p + '.bak', 'w')\"","python3 -c \"open(Path(x), 'w')\"",
  'bash -c "$CMD"','perl -lpi -e "s/a/b/" f.txt','(( n > 0 )) && echo x > out.txt','[[ -f a ]] && echo x > out.txt','[ "$a" > "$b" ]'])
  assert.equal(bash(c).trigger,'write',c);
 assert.deepEqual(bash('(( n > 0 )) && echo x > out.txt').paths,['out.txt']);
 assert.deepEqual(bash("python3 -c \"open('a' ,'w')\"").paths,['a']);
 assert.deepEqual(bash("python3 -c \"open(os.path.join(d,'a.txt'),'w')\""),{trigger:'write',paths:[],unknown:true});
 assert.equal(bash("python3 -c \"foo(open('a'), 'w')\"").trigger,null);
 assert.equal(bash('bash -c "echo x > $DIR/a"').trigger,'write');
 for(const c of ['bash -c "echo $HOME"','bash -lc "cd $REPO && npm test"','sh -c "ls $DIR"'])assert.equal(bash(c).trigger,null,c);
});

test('(c) negatives: read-only Bash, interpreters without a write sign, here-document data, temp and device targets give nothing',()=>{
 for(const c of ['cat package.json; ls','grep -r "a > b" .','echo "a > b"',"echo 'x' # > comment.txt",'node bin/count.mjs --help 2>/dev/null','cmd 2>&1 | head -20','cmd >&2','ls >(cat)',
  'git status && git diff && git log --oneline -3','sed -n 1,10p f','sed s/a/b/ f','perl -ne "print if />/" f','python3 script.py','node bin/count.mjs --version',
  "python3 -c \"print(open('x').read())\"","python3 - <<EOF\nimport json; print(json.load(open('p.json')))\nEOF",'node -e "console.log(require(\'fs\').readFileSync(\'a\',\'utf8\'))"',
  "cat <<EOF\na > b\ntee x\nEOF",'echo hi > /tmp/x.log','cat > $TMPDIR/p.md <<E\nx\nE','tee "${TMPDIR}/out.txt" < a','echo > ~/notes.md','cmd > /dev/null 2>&1','wc -l < input.txt',
  "python3 -c \"print(open('a').read().replace('x','y'))\"","python3 -c \"import json; d=json.load(open('p.json')); print(d.get('k', 'a'), 'a-b'.replace('-', 'x'))\"",
  'perl -Ilib t/a.t','perl -Mstrict -ne "print" data.txt','(( n > 0 )) && echo ok','[[ "$a" > "$b" ]] && echo gt','if [[ $n -gt 0 && "$a" < "$b" ]]; then echo y; fi'])
  assert.equal(bash(c).trigger,null,c);
});

test('once per section: the exclusive marker decides, concurrent hooks print the section once',async t=>{
 const {dir}=state(t),env={...process.env,TMPDIR:dir};
 const transcript=path.join(dir,'concurrent.jsonl');fs.writeFileSync(transcript,'');
 const input=JSON.stringify({transcript_path:transcript,tool_use_id:'concurrent',session_id:'race',cwd:'/w',hook_event_name:'PreToolUse',tool_name:'Bash',tool_input:{command:'echo x > src/a.ts'}});
 const run=()=>new Promise(resolve=>{const p=spawn(process.execPath,[cli,'edit-context','--hook'],{env});let out='';p.stdout.on('data',d=>out+=d);p.on('close',code=>resolve({code,out}));p.stdin.end(input);});
 const results=await Promise.all(Array.from({length:8},run));
 assert(results.every(r=>r.code===0));
 // Markers are per section, so two hooks may each print some; every section is printed exactly once over all of them.
 const texts=results.map(r=>r.out&&ctx(r.out).additionalContext).filter(Boolean).join('\n');
 for(const h of ['変更前の確認','実装と検証の実行'])assert.equal(texts.split(new RegExp(`implementation\\.md#${h}[。（]`)).length-1,1,h);
});

test('the reference is read through a file URL: a package root with a space, # and % works; a missing one gives nothing',t=>{
 const {dir}=state(t);
 const pkg=path.join(dir,'pkg #1 100%');fs.mkdirSync(path.join(pkg,'skills/asc/references'),{recursive:true});
 fs.copyFileSync(path.join(root,'skills/asc/references/implementation.md'),path.join(pkg,'skills/asc/references/implementation.md'));
 assert(guidanceOf(sectionFor([]),pkg)?.text.length>100);
 assert.equal(guidanceOf(sectionFor([]),path.join(dir,'none')),null);
 assert.equal(editContext({session_id:'u',cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/a.ts'}},{stateDir:path.join(dir,'st'),packageRoot:path.join(dir,'none')}).output,'');
});

test('the state directory must be the user\'s own directory (not a link)',t=>{
 const {dir}=state(t);
 const link=path.join(dir,'link');fs.mkdirSync(path.join(dir,'real'));fs.symlinkSync(path.join(dir,'real'),link);
 assert.ok(editContext({session_id:'l',cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/bin/x.mjs'}},{stateDir:link}).output);
 assert.deepEqual(fs.readdirSync(path.join(dir,'real')),[],'unsafe storage is not written');
});

test('ordinary publication failure preserves guidance without claiming delivery',t=>{
 const {stateDir,probe}=state(t);
 const input={session_id:'eacces',cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs'}};
 const open=fs.openSync,link=fs.linkSync;
 t.after(()=>{fs.openSync=open;fs.linkSync=link;});
 fs.linkSync=(from,file)=>{if(String(file).endsWith('.precheck')){const e=new Error('EACCES');e.code='EACCES';throw e;}return link(from,file);};
 const r=editContext(input,{stateDir,probe});
 assert.deepEqual(r.sections,['precheck','method','implementation'],'unrecorded guidance remains visible');
 assert(ctx(r.output).additionalContext.includes('変更前の確認'));
 const existing=fs.readdirSync(stateDir).sort();
 let markers=0;
 fs.openSync=(file,flags,...rest)=>{if(flags!=='wx')return open(file,flags,...rest);markers++;const e=new Error('EIO');e.code='EIO';throw e;};
 assert.ok(editContext({...input,session_id:'eio'},{stateDir,probe}).output,'every marker fails: guidance still reaches the model');
 assert.ok(markers>0);assert.deepEqual(fs.readdirSync(stateDir).sort(),existing,'no failed publication is recorded as delivered');
 fs.openSync=open;fs.linkSync=link;
 assert.deepEqual(editContext({...input,session_id:'eacces'},{stateDir,probe}).sections,['precheck'],'the unmarked section comes later');
});

test('an unwritable state directory keeps ordinary guidance and exits 0',t=>{
 if(process.platform==='win32'||process.getuid?.()===0)return t.skip('permissions are not enforced');
 const {dir}=state(t),stateDir=path.join(dir,`asc-edit-context-${process.getuid()}`);
 fs.mkdirSync(stateDir,{mode:0o500});
 const input=JSON.stringify({session_id:'ro',cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs'}});
 try{
  const r=spawnSync(process.execPath,[cli,'edit-context','--hook'],{encoding:'utf8',input,env:{...process.env,TMPDIR:dir}});
  assert.equal(r.status,0);assert.match(ctx(r.stdout).additionalContext,/変更前の確認/);assert.equal(r.stderr,'');
  assert.deepEqual(fs.readdirSync(stateDir),[]);
 }finally{fs.chmodSync(stateDir,0o700);}
});

test('#2271: guidance errors cannot create or discard a permission decision',()=>{
 const options={decision:{env:{}},get stateDir(){throw Error('guidance failed');}};
 const run=command=>preToolUse({tool_name:'Bash',tool_input:{command}},options);
 assert.equal(run('ls'),'');
 assert.equal(ctx(run('helm test r')).permissionDecision,'ask');
 assert.equal(ctx(run('gh pr merge 1')).permissionDecision,'deny');
});
const FAILED_REASON='ASCの安全判定ができなかった。操作を確かめてから許可する\nAgentは、命令を短く分けて字句で書き直して再試行する';
const OVERSIZED='ASCの安全判定ができなかった：hookへの入力が上限（1 MiB）を超え、commandの全体を読めない。長い内容はfileに書いてcommandを短くするか、分けて実行する。そのまま行うなら操作を確かめてから許可する';
test('#2271: invalid JSON or over 1 MiB asks, at the limit the merge guard still runs',()=>{
 const bash=n=>JSON.stringify({tool_name:'Bash',tool_input:{command:' '.repeat(n)+'gh pr merge'}});
 const sized=n=>bash(n-Buffer.byteLength(bash(0)));
 const late=JSON.stringify({tool_input:{tool_name:'Write',command:'あ'.repeat(400000)+'; gh pr merge'},tool_name:'Bash'});
 // #2295 (carried from PR #2304, 6): an input over the limit still asks; its reason names the limit and how to go on.
 for(const [input,reason] of [[sized(1048642),OVERSIZED],[late,OVERSIZED],['',FAILED_REASON],['not json',FAILED_REASON],['{',FAILED_REASON]]){
  const r=spawnSync(process.execPath,[cli,'edit-context','--hook'],{encoding:'utf8',input});
  assert.equal(r.status,0);assert.equal(r.stderr,'');
  assert.equal(ctx(r.stdout).permissionDecision,'ask');
  assert.equal(ctx(r.stdout).permissionDecisionReason,reason);
 }
 const run=input=>spawnSync(process.execPath,[cli,'edit-context','--hook'],{encoding:'utf8',input}).stdout;
 assert.equal(ctx(run(sized(1<<20))).permissionDecision,'deny');
 assert.equal(run(JSON.stringify({session_id:'s',tool_name:'Write',tool_input:{content:'あ'.repeat(400000)}})),'');
 // #2281: an input without a tool name is not a tool call the hook can judge, so it asks (it was let through before).
 assert.equal(ctx(run('{"session_id":"x"}')).permissionDecision,'ask');
});
test('#2281: a Bash, Agent or Task input of the wrong shape asks; an edit tool or another tool name is not judged',()=>{
 const FAILED='ASCの安全判定ができなかった。操作を確かめてから許可する\nAgentは、命令を短く分けて字句で書き直して再試行する',env={env:{}};
 const malformed=[null,7,'Bash',[],{},{tool_name:7},{tool_name:['Bash'],tool_input:{command:'ls'}},
  {tool_name:'Bash'},{tool_name:'Bash',tool_input:null},{tool_name:'Bash',tool_input:[]},{tool_name:'Bash',tool_input:'rm -rf /'},
  {tool_name:'Bash',tool_input:{}},{tool_name:'Bash',tool_input:{command:7}},{tool_name:'Bash',tool_input:{command:['rm','-rf','/']}},
  {tool_name:'Bash',tool_input:{command:''}},{tool_name:'Bash',tool_input:{command:'  \n'}},
  {tool_name:'Bash',tool_input:{command:'ls'},cwd:7},
  {tool_name:'Agent',tool_input:null},{tool_name:'Task',tool_input:'x'},{tool_name:'Agent',tool_input:[]},
  {tool_name:'Agent',tool_input:{subagent_type:['asc-independent-reviewer'],prompt:'review'}},
  {tool_name:'Agent',tool_input:{prompt:7}},{tool_name:'Agent',tool_input:{prompt:'x',run_in_background:'true'}}];
 for(const input of malformed){
  const d=toolDecision(input,env);
  assert.equal(d?.decision,'ask',JSON.stringify(input));assert.equal(d.reason,FAILED,JSON.stringify(input));
  assert.equal(ctx(preToolUse(input,{decision:env})).permissionDecision,'ask',JSON.stringify(input));
 }
 // The issue's reproduction through the CLI: JSON that parses to a wrong shape asks too.
 for(const text of ['null','7','[]','"x"','{}','{"tool_name":"Bash","tool_input":null}','{"tool_name":"Bash","tool_input":{"command":7}}']){
  const r=spawnSync(process.execPath,[cli,'edit-context','--hook'],{encoding:'utf8',input:text});
  assert.equal(r.status,0);assert.equal(r.stderr,'');assert.equal(ctx(r.stdout).permissionDecision,'ask',text);
 }
 // Well-formed calls keep their decisions: an edit tool is never judged (#2186), a tool the guards do not read is not
 // judged, and a plain command or launch is not asked. cwd and the Agent fields the guards read stay optional.
 for(const input of [{tool_name:'Edit',tool_input:null},{tool_name:'Write'},{tool_name:'NotebookEdit',tool_input:7},
  {tool_name:'Read',tool_input:{file_path:'/x'}},{tool_name:'mcp__x__y',tool_input:null},
  {tool_name:'Bash',tool_input:{command:'ls'}},{tool_name:'Bash',tool_input:{command:'ls',run_in_background:true},cwd:'/w'},
  {tool_name:'Agent',tool_input:{prompt:'x'}},{tool_name:'Agent',tool_input:{description:'d',prompt:'x',subagent_type:'Explore',run_in_background:false}},
  {tool_name:'Task',tool_input:{prompt:'x',subagent_type:'general-purpose'}}])
  assert.equal(toolDecision(input,env),null,JSON.stringify(input));
});
test('#2271: an unprepared background reviewer is refused only with ASC_REVIEW_WAIT enabled, as in help',()=>{
 const input={tool_name:'Agent',tool_input:{subagent_type:'asc-independent-reviewer',run_in_background:true,prompt:'review'}};
 assert.equal(toolDecision(input,{env:{}}),null);
 assert.equal(toolDecision(input,{env:{ASC_REVIEW_WAIT:'1'}})?.decision,'deny');
 const help=spawnSync(process.execPath,[cli,'edit-context','--help'],{encoding:'utf8'});
 assert.equal(help.status,0);assert.ok(/ASC_REVIEW_WAIT=1.+ときだけ.+背景起動と未準備の起動を拒否/.test(help.stdout));
});
test('CLI and the project launcher: the launcher runs the hook in its own process',t=>{
 assert.notEqual(spawnSync(process.execPath,[cli,'edit-context'],{encoding:'utf8'}).status,0);
 const {dir}=state(t);
 const assets=path.join(dir,'project/.agent-skill-chain');fs.mkdirSync(path.join(assets,'bin'),{recursive:true});
 fs.copyFileSync(path.join(root,'src/project-launcher.mjs'),path.join(assets,'bin/asc.mjs'));
 const version=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version;
 const pin=v=>fs.writeFileSync(path.join(assets,'runtime.json'),JSON.stringify({schema:'asc-runtime/v1',version:v}));
 const env={...process.env,TMPDIR:dir,ASC_CLI:cli};
 const input=JSON.stringify({session_id:'launcher',cwd:'/w',tool_name:'Bash',tool_input:{command:'node .agent-skill-chain/bin/asc.mjs start . --path src/a.ts'}});
 pin(version);
 const r=spawnSync(process.execPath,[path.join(assets,'bin/asc.mjs'),'edit-context','--hook'],{encoding:'utf8',input,env});
 assert.equal(r.status,0);assert.match(ctx(r.stdout).additionalContext,/startの--path src\/a\.ts に当てはまる節/);
 pin('0.0.0-mismatch');
 const bad=spawnSync(process.execPath,[path.join(assets,'bin/asc.mjs'),'edit-context','--hook'],{encoding:'utf8',input:input.replace('launcher','launcher2'),env});
 assert.equal(bad.status,0);assert.equal(bad.stdout,'');assert.equal(bad.stderr,'','a broken runtime does not fail the tool');
});

// #2179: worktree-create runs the start of the worktree it makes, so the Skill is named: it marks the ASC entry line given
// (on the main thread) and gives no section; the sections come with the first change, also in the same call.
test('worktree-create marks the entry line and gives the list before writing only: the other sections come with the first change, a document gives none of the code sections',t=>{
 const opts=state(t);
 const create='node .agent-skill-chain/bin/asc.mjs worktree-create . 7 feature gcd main 2>&1 | head -40';
 assert.deepEqual(bash(create),{trigger:'create',paths:[],unknown:false,create:true});
 assert.deepEqual(bash(create.replace(' feature ',' docs ')),{trigger:null,paths:[],unknown:false,create:true,createDocs:true},'a worktree for documents');
 assert.equal(bash('asc-v05 worktree-create . 7 feature gcd main').create,true,'the bin name alone');
 assert.deepEqual(bash(`${create} && cd .worktrees/*-7-gcd && cat src/math.mjs`),{trigger:'read',paths:['.worktrees/*-7-gcd/src/math.mjs'],unknown:false,worktree:true,create:true},'with the first reads in the same call: a read of code (#2179)');
 assert.equal(bash('node .agent-skill-chain/bin/asc.mjs worktree-list .').create,undefined);
 const run=(sid,command,extra={})=>editContext({session_id:sid,cwd:'/w',tool_name:'Bash',tool_input:{command},...extra},opts);
 // #2179: the list before writing comes with worktree-create (the Read tool has no hook: a read by it and then an edit
 // would get the list with the edit, after it was written); the sections of the kind of work come later, as before.
 assert.deepEqual(run('w',create).sections,['method'],'only the list with worktree-create');
 // The write, test and commit of one call: every section of its paths, without the entry line, each path once.
 const w=run('w',"cat >> src/math.mjs <<'E'\nx\nE\nsed -i '' s/a/b/ test/math.test.mjs\ncat >> test/math.test.mjs <<'E'\ny\nE\ngit add -A && git commit -qm 'feat: gcd'");
 assert.deepEqual(w.sections,['precheck','test','implementation','writing-brief']);
 const wt=ctx(w.output).additionalContext;
 assert.match(wt,/^ASCの案内（Bashで書き込むpath src\/math\.mjs, test\/math\.test\.mjs に当てはまる節。各節はこのsessionで1回だけ示す）\n【skills\/asc\/references\/implementation\.md#変更前の確認。変更の前に1回】\n/,'no entry line after worktree-create, each path once');
 // The list items of the brief follow each other without blank lines.
 assert(wt.includes('\n- 確認した事実は言い切る')&&!wt.includes('\n\n- 推測や判断は'),'the items of the brief, one per line');
 // worktree-create and a write in one call (review M1 on this change): the sections of the written paths, the
 // authorization section by the written text included.
 const one=run('o',`${create} && cd .worktrees/*-7-gcd && cat >> test/math.test.mjs <<'E'\nif(user.canEdit())x()\nE`);
 assert.deepEqual(one.sections,['precheck','method','test','authz','implementation']);
 assert(!ctx(one.output).additionalContext.startsWith('変更を伴う作業のASCの手順'),'no entry line in the same call');
 // A document-only task (review M2): worktree-create of the type docs gives nothing, the document gives only the writing rules.
 assert.equal(run('d',create.replace(' feature ',' docs ')).output,'');
 const doc=editContext({session_id:'d',cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/docs/x.md'}},opts);
 assert.deepEqual(doc.sections,['writing','writing-facts','writing-review']);
 assert(!ctx(doc.output).additionalContext.includes('implementation.md#'),'a document: no section of implementation.md');
 // (CodeRabbit 5th on cddaf73c3) The type docs holds for the reads after it: a read of code to check the document gives
 // no code section (worktree-create's mark alone took it for work on code); an edit of code still gives them.
 assert.equal(run('d','cat src/math.mjs').output,'','a read of code after a docs worktree-create');
 const code=editContext({session_id:'d',cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs'}},opts);
 assert(code.sections.includes('precheck')&&code.sections.includes('implementation'),code.sections.join());
 // A start of code after it is work on code: its reads give the sections again.
 run('d2',create.replace(' feature ',' docs '));
 assert((run('d2','node .agent-skill-chain/bin/asc.mjs start . --path src/math.mjs').sections??[]).includes('precheck'),'a start of code after the docs worktree-create');
 // A subagent's worktree-create does not mark the main thread's entry line.
 run('s',create,{agent_id:'agent-1'});
 assert.match(ctx(editContext({session_id:'s',cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs'}},opts).output).additionalContext,/^変更を伴う作業のASCの手順/);
});

// #2179 (owner's decision): the check before a change comes before the first write. A PreToolUse context reaches the
// model with that call's result, so it comes with an earlier call: the first read of code inside ASC work.
test('a read of code inside ASC work gives the check before a change and the general section, before the first write; elsewhere nothing',t=>{
 const opts=state(t);
 const run=(sid,command,extra={})=>editContext({session_id:sid,cwd:'/w',tool_name:'Bash',tool_input:{command},...extra},opts);
 const create='node .agent-skill-chain/bin/asc.mjs worktree-create . 8 fix port main 2>&1 | tail -20';
 const impl=fs.readFileSync(path.join(root,'skills/asc/references/implementation.md'),'utf8');
 // The readers, their options and patterns; a variable path or a document is not read code.
 assert.deepEqual(bash('sed -n 1,20p src/a.mjs; grep -n parsePort test/port.test.mjs | head; wc -l lib/b.py').paths,['src/a.mjs','test/port.test.mjs','lib/b.py']);
 assert.deepEqual(bash('cat README.md docs/x.md package.json'),{trigger:null,paths:[],unknown:false},'documents and manifests are not code');
 assert.deepEqual(bash('cat "$D/src/a.mjs"'),{trigger:null,paths:[],unknown:false},'not static');
 assert.equal(bash('cat .agent-skill-chain/skills/asc/SKILL.md src/../.claude/x.mjs').trigger,null,'ASC and Host files');
 assert.equal(bash('cat src/a.mjs > /w/src/b.mjs').trigger,'write','a read and a write: the write');
 // Review (CodeRabbit): a search pattern, an awk program or an option value is not a read path.
 for(const c of ["grep -n 'foo.mjs' README.md","rg 'a.mjs'","rg -g '*.mjs' foo","grep -rn foo --include '*.mjs' docs/","awk '/x.mjs/' README.md","awk -F , -f prog.awk README.md","head -n 20 README.md"])
  assert.equal(bash(c).trigger,null,c);
 assert.deepEqual(bash("grep -e 'x' src/a.mjs; rg -A 3 --glob=*.md foo -- src/b.mjs; awk -v n=1 '{print}' src/c.mjs; grep -nfoo src/d.mjs").paths,['src/a.mjs','src/b.mjs','src/c.mjs','src/d.mjs'],'the files after the pattern or the program');
 // A script joined to sed's option (-e'1,20p', --expression=) keeps the only file; in place too.
 assert.deepEqual(bash("sed -n -e'1,20p' src/a.mjs; sed -n --expression=1p src/b.mjs; sed -ne '1p' src/c.mjs").paths,['src/a.mjs','src/b.mjs','src/c.mjs']);
 assert.deepEqual(bash("sed -i -e's/a/b/' src/a.mjs").paths,['src/a.mjs'],'the file written in place');
 // cd's options are not the directory (also for a write); `cd -` is not static.
 assert.deepEqual(bash('cd -P /w/.worktrees/x-8-port && cat src/a.mjs'),{trigger:'read',paths:['.worktrees/x-8-port/src/a.mjs'],unknown:false,worktree:true});
 assert.deepEqual(bash('cd -L -- /w/sub && echo x > a.mjs').paths,['sub/a.mjs']);
 assert.equal(bash('cd - && cat src/a.mjs').trigger,null);
 // The reads of bash -c, from its inner cwd.
 assert.deepEqual(bash("cd /w/.worktrees/x-8-port && bash -c 'cd lib && cat a.mjs'").paths,['.worktrees/x-8-port/lib/a.mjs']);
 // The bench's first call: worktree-create with the read of the code to fix.
 const first=run('a',`${create}; cat src/port.mjs; ls . test*; cat package.json`);
 assert.deepEqual(first.sections,['precheck','method','implementation']);
 const a=ctx(first.output).additionalContext;
 assert.match(a,/^ASCの案内（Bashで読んだコード src\/port\.mjs を変える前に読む節。各節はこのsessionで1回だけ示す）\n【skills\/asc\/references\/implementation\.md#変更前の確認。変更の前に1回】\n/,'no entry line after worktree-create');
 assert(a.includes('\n'+sectionText(impl,'変更前の確認')+'\n\n'),'the whole common section');
 assert(a.includes('実装担当は変更前に対象箇所と関連する既存テストを確認し'),'the general section');
 // The write after it gets only the sections of its paths; the read sections are not given again.
 const w=run('a',"cd /w/.worktrees/*-8-port && cat > src/port.mjs <<'E'\nx\nE\ncat >> test/port.test.mjs <<'E'\ny\nE\nif(user.canEdit())x()\nE");
 assert.deepEqual(w.sections,['test','authz']);
 assert.equal(run('a','cat /w/src/other.mjs').output,'','once per session');
 // worktree-create alone, then the read in the worktree (from the repository or inside it).
 assert.deepEqual(run('b',create).sections,['method']);
 assert.deepEqual(run('b','cd /w/.worktrees/*-8-port && cat test/port.test.mjs').sections,['precheck','implementation']);
 // worktree-create alone, then a read of the main checkout's code (review M-3).
 assert.deepEqual(run('b2',create).sections,['method']);
 assert.deepEqual(run('b2','cat src/port.mjs').sections,['precheck','implementation']);
 assert.deepEqual(editContext({session_id:'c',cwd:'/w/.worktrees/20261210_000000-8-port',tool_name:'Bash',tool_input:{command:'cat src/port.mjs'}},opts).sections,['precheck','method','implementation'],'cwd in a worktree');
 // A start of code (or without --path) before it; a start of documents only does not count (review M-2: a document-only
 // task does not pay for the code sections when it reads code), nor does the entry line of a document's first write.
 run('d','node .agent-skill-chain/bin/asc.mjs start . --path docs/x.md');
 assert.equal(run('d','cat src/a.mjs').output,'','after a start of documents only');
 // A start of code gives them itself (its result comes before the first write); the read after it adds nothing.
 assert.deepEqual(run('d','node .agent-skill-chain/bin/asc.mjs start . --path src/a.mjs').sections,['precheck','method','implementation']);
 assert.equal(run('d','cat src/a.mjs').output,'','given once');
 // After a compaction (forgetGiven) the sections come again with the next read: the mark of the work stays (review M-2).
 forgetGiven('d',{stateDir:opts.stateDir});
 assert.deepEqual(run('d','cat src/a.mjs').sections,['precheck','method','implementation'],'the mark of a start of code stays after the compaction');
 run('d2',create);forgetGiven('d2',{stateDir:opts.stateDir});
 assert.deepEqual(run('d2','cat src/a.mjs').sections,['precheck','method','implementation'],'so does the mark of worktree-create');
 // Review M-1: a start of documents only before it: a read of code in the worktree (or after worktree-create) gives
 // nothing; a later start of code does.
 run('w1',create);run('w1','node .agent-skill-chain/bin/asc.mjs start .worktrees/x-8-port --path v05/USAGE.md');
 assert.equal(run('w1','cd /w/.worktrees/x-8-port && cat src/edit-context.mjs').output,'','a document-only task in a worktree');
 assert.equal(editContext({session_id:'w1',cwd:'/w/.worktrees/x-8-port',tool_name:'Bash',tool_input:{command:'cat src/a.mjs'}},opts).output,'','cwd in the worktree');
 assert.deepEqual(run('w1','node .agent-skill-chain/bin/asc.mjs start .worktrees/x-8-port --path src/a.mjs').sections,['precheck','implementation'],'a start of code after it (the list came with worktree-create)');
 // A read-only subagent (agent_type Explore, Plan) in a worktree gets nothing; another subagent does.
 for(const agent_type of ['Explore','Plan'])assert.equal(editContext({session_id:'x',agent_id:'ro-'+agent_type,agent_type,cwd:'/w/.worktrees/x-8-port',tool_name:'Bash',tool_input:{command:'cat src/port.mjs'}},opts).output,'',agent_type);
 assert.deepEqual(editContext({session_id:'x',agent_id:'impl',agent_type:'general-purpose',cwd:'/w/.worktrees/x-8-port',tool_name:'Bash',tool_input:{command:'cat src/port.mjs'}},opts).sections,['precheck','method','implementation']);
 editContext({session_id:'d3',cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/docs/x.md'}},opts);
 assert.equal(run('d3','cat src/a.mjs').output,'','after the first write of a document');
 // A directory, no path or a variable cd: not read code here (the write gives them, as before).
 assert.equal(bash('grep -rn parsePort src/; rg parsePort').trigger,null);
 assert.equal(bash('cd "$WT" && cat src/a.mjs').trigger,null);
 // Outside ASC work: an investigation or a review reads code and gets nothing; a document-only read gets nothing.
 assert.equal(run('e','cat src/a.mjs test/a.test.mjs').output,'');
 assert.deepEqual(run('e',`${create}; cat README.md`).sections,['method'],'a document read adds nothing to the list of worktree-create');
 // Review (CodeRabbit): a read outside ASC work, or with its sections given, keeps the writing sections of a commit or a
 // PR in the same command (as without the read).
 assert.deepEqual(run('t1','cat src/a.mjs && git commit -m fix').sections,['writing-brief']);
 assert.deepEqual(run('t2','cat src/a.mjs && gh pr create --title x --body y').sections,['writing','writing-facts','writing-review']);
 assert.match(ctx(run('t3','cat src/a.mjs && git commit -m fix').output).additionalContext,/^ASCの案内（commit messageを書く操作に当てはまる/);
 run('t4',create);
 const t4=run('t4','cat src/a.mjs && git commit -m fix');
 assert.deepEqual(t4.sections,['precheck','implementation','writing-brief'],'inside ASC work: both');
 assert.match(ctx(t4.output).additionalContext,/^ASCの案内（Bashで読んだコード src\/a\.mjs を変える前に読む節と、commit messageを書く操作に当てはまる節/,'the header names both');
 run('t5',create);run('t5','cat src/a.mjs');
 const t5=run('t5','cat src/b.mjs && git commit -m fix');
 assert.deepEqual(t5.sections,['writing-brief'],'the read sections given: the text alone');
 assert.match(ctx(t5.output).additionalContext,/^ASCの案内（commit messageを書く操作に当てはまる/);
 assert.deepEqual(editContext({session_id:'e',cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs'}},opts).sections,['precheck','implementation'],'the write still gives them when no read did (the list came with worktree-create)');
 // A subagent in a worktree gets them itself; its marker is not the main thread's (and no entry line).
 const sub=editContext({session_id:'f',agent_id:'agent-1',cwd:'/w/.worktrees/x-8-port',tool_name:'Bash',tool_input:{command:'cat src/port.mjs'}},opts);
 assert.deepEqual(sub.sections,['precheck','method','implementation']);
 assert(!ctx(sub.output).additionalContext.startsWith('変更を伴う作業のASCの手順'));
 assert.equal(editContext({session_id:'f',agent_id:'agent-1',cwd:'/w',tool_name:'Bash',tool_input:{command:'cat src/port.mjs'}},opts).output,'','a subagent outside a worktree: not ASC work');
 assert.equal(editContext({session_id:'g',agent_id:'agent-2',cwd:'/w',tool_name:'Bash',tool_input:{command:'cat src/port.mjs'}},opts).output,'','a subagent outside ASC work');
 // In a worktree without start on the main thread: the entry line comes with the read.
 assert.match(ctx(editContext({session_id:'h',cwd:'/w/.worktrees/x-8-port',tool_name:'Bash',tool_input:{command:'cat src/port.mjs'}},opts).output).additionalContext,/^変更を伴う作業のASCの手順/);
 // After a compaction (forgetGiven) the next read in the worktree gives them again.
 forgetGiven('b',{stateDir:opts.stateDir});
 assert.deepEqual(run('b','cd /w/.worktrees/*-8-port && cat src/port.mjs').sections,['precheck','method','implementation']);
});

test('a subagent (agent_id) gets each section once itself; the ASC entry line comes once per main session, not from start or in a subagent',t=>{
 const opts=state(t);
 const write=(extra,file)=>editContext({session_id:'m',cwd:'/w',tool_name:'Write',tool_input:{file_path:`/w/${file}`},...extra},opts);
 const main=write({},'src/a.ts');
 assert.equal(main.section,'implementation');assert.match(ctx(main.output).additionalContext,/^変更を伴う作業のASCの手順/);
 const second=write({},'web/A.tsx');
 assert.equal(second.section,'boundary');assert.match(ctx(second.output).additionalContext,/^ASCの案内/,'the entry line only once per session');
 assert.equal(write({},'src/b.ts').output,'','main thread: given already');
 const sub=write({agent_id:'agent-1'},'src/b.ts');
 assert.equal(sub.section,'implementation','the subagent has its own Context');
 assert.match(ctx(sub.output).additionalContext,/^ASCの案内/,'no entry line in a subagent');
 assert.equal(write({agent_id:'agent-1'},'src/c.ts').output,'','once per subagent');
 assert.equal(write({agent_id:'agent-2'},'src/c.ts').section,'implementation','another subagent');
 const start=editContext({session_id:'n',cwd:'/w',tool_name:'Bash',tool_input:{command:'node .agent-skill-chain/bin/asc.mjs start . --path src/a.ts'}},opts);
 assert.match(ctx(start.output).additionalContext,/^ASCの案内/,'start names the Skill itself');
 // A start of documents only gives only the writing rules (#2076); the change of code after it still has no entry line.
 const docStart=editContext({session_id:'d',cwd:'/w',tool_name:'Bash',tool_input:{command:'node .agent-skill-chain/bin/asc.mjs start . --path docs/x.md'}},opts);
 assert.deepEqual(docStart.sections,['writing','writing-facts','writing-review']);
 const after=editContext({session_id:'d',cwd:'/w',tool_name:'Edit',tool_input:{file_path:'/w/src/a.ts'}},opts);
 assert.deepEqual(after.sections,['precheck','method','implementation']);
 assert.match(ctx(after.output).additionalContext,/^ASCの案内/,'no entry line after start');
});

test('start names where the matching sections are (path, headings, bytes; not their text), before the project context',()=>{
 const g=startGuidance(['web/A.tsx'],{env:{}});
 assert.deepEqual(g.sections,['変更前の確認','書く前に','業務操作を単位にした実装と完了','実装と検証の実行']);
 assert(g.path.endsWith(path.join('skills','asc','references','implementation.md'))&&fs.existsSync(g.path));
 const text=fs.readFileSync(g.path,'utf8');
 assert.equal(g.bytes,g.sections.reduce((n,h)=>n+Buffer.byteLength(sectionText(text,h)),0));
 assert.deepEqual(startGuidance([]).sections,['変更前の確認','書く前に','実装と検証の実行']);
 assert.equal(startGuidance(['docs/db/tables.md']).sections,undefined,'documents only: no section of implementation.md (#2076)');
 assert.deepEqual(startGuidance(['docs/db/tables.md','src/a.mjs']).sections,['変更前の確認','書く前に','実装と検証の実行'],'mixed: code decides');
 // Both shapes of start's output: an ordinary directory, and a dedicated worktree (the main use). The repository
 // checkout itself is not used: in CI it is not a dedicated worktree, which start refuses.
 const base=tempDir('asc-start-guidance-');
 const managedDir=path.join(base,'managed');fs.mkdirSync(managedDir);
 const managedArgs=managedSettingsArgs(managedDir);
 try{
  const plain=path.join(base,'plain');fs.mkdirSync(plain);
  const repo=path.join(base,'repo');fs.mkdirSync(repo);
  // Same isolation as test_post_merge_check: no inherited GIT_* (a hook running npm test sets them), no global or system config or hooks.
  const env={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_'))),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',
   GIT_AUTHOR_NAME:'t',GIT_AUTHOR_EMAIL:'t@example.invalid',GIT_COMMITTER_NAME:'t',GIT_COMMITTER_EMAIL:'t@example.invalid'};
  const git=(...a)=>execFileSync('git',['-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null',...a],{cwd:repo,stdio:'pipe',env});
  git('init','-q');fs.writeFileSync(path.join(repo,'a.txt'),'a\n');git('add','a.txt');git('commit','-q','-m','a');
  const wt=path.join(base,'wt');git('worktree','add','-q','-b','feature/x',wt);
  // #2179: the short form needs the edit-time hook registered in the project's settings (in a worktree, also in the main
  // checkout) and its launcher there; CLAUDECODE=1 alone gets the path and headings to read.
  const register=dir=>{
   fs.mkdirSync(path.join(dir,'.claude'),{recursive:true});fs.writeFileSync(path.join(dir,'.claude/settings.json'),JSON.stringify({hooks:{PreToolUse:[editHookEntry()]}},null,2)+'\n');
   fs.mkdirSync(path.join(dir,'.agent-skill-chain/bin'),{recursive:true});fs.writeFileSync(path.join(dir,'.agent-skill-chain/bin/asc.mjs'),'');
  };
  for(const registered of [false,true]){
   if(registered)for(const dir of [plain,repo,wt])register(dir);
   for(const dir of [plain,wt]){
    for(const claude of [false,true]){
     // The user settings of the test (an empty CLAUDE_CONFIG_DIR), never the real ~/.claude (review M2 of #2179).
     const env={...Object.fromEntries(Object.entries(process.env).filter(([k])=>k!=='CLAUDECODE')),CLAUDE_CONFIG_DIR:base};
     const out=spawnSync(process.execPath,[...managedArgs,cli,'start',dir,'--path','src/a.mjs'],{encoding:'utf8',env:managedSettingsEnv(claude?{...env,CLAUDECODE:'1'}:env,managedDir)});
     assert.equal(out.status,0,out.stderr);
     const keys=Object.keys(JSON.parse(out.stdout)),g=JSON.parse(out.stdout).guidance,hook=claude&&registered;
     assert(keys.indexOf('guidance')>=0&&keys.indexOf('guidance')<keys.indexOf('context'),'near the top, so a cut output keeps it');
     assert(Buffer.byteLength(JSON.stringify(g,null,2))<400+(hook?Buffer.byteLength(HOOK_DELIVERY):0),'a pointer, not the text');
     assert.equal(g.delivery,hook?HOOK_DELIVERY:undefined,'in Claude Code with the hook registered the hook gives the text (#2179)');
     // #2179: with the hook, no path and list to read: one fallback string (an absolute path). Without it, the path and the headings to read.
     if(hook){assert.deepEqual(Object.keys(g),['delivery','ifNotDelivered']);assert.match(g.ifNotDelivered,/implementation\.md#変更前の確認、#書く前に、#実装と検証の実行$/);assert(path.isAbsolute(g.ifNotDelivered));}
     else{assert(g.path.endsWith('implementation.md')&&g.sections.length===3&&!('ifNotDelivered' in g),`${dir} claude=${claude} registered=${registered}`);}
    }
   }
  }
  // Both registered directories retain their definitions while managed policy turns hooks off.
  const managedFile=path.join(managedDir,'managed-settings.json');
  for(const disabled of [true,false]){
   fs.writeFileSync(managedFile,JSON.stringify({disableAllHooks:disabled}));
   for(const dir of [plain,wt]){
    const out=spawnSync(process.execPath,[...managedArgs,cli,'start',dir,'--path','src/a.mjs'],{encoding:'utf8',env:managedSettingsEnv({...process.env,CLAUDE_CONFIG_DIR:base,CLAUDECODE:'1'},managedDir)});
    assert.equal(out.status,0,out.stderr);const guidance=JSON.parse(out.stdout).guidance;
    assert.equal(guidance.delivery,disabled?undefined:HOOK_DELIVERY,'synthetic managed on/off controls the existing CLI contract');
   }
  }
  // Registered in the worktree only (settings.local.json of the main checkout is not shared): not taken as registered.
  fs.rmSync(path.join(repo,'.claude'),{recursive:true});
  const only=JSON.parse(spawnSync(process.execPath,[...managedArgs,cli,'start',wt,'--path','src/a.mjs'],{encoding:'utf8',env:managedSettingsEnv({...process.env,CLAUDE_CONFIG_DIR:base,CLAUDECODE:'1'},managedDir)}).stdout).guidance;
  assert(only.path&&!only.delivery,'the main checkout does not register the hook');
 }finally{fs.rmSync(base,{recursive:true,force:true});}
});

test('every section is in the packaged reference whole and within the limit, so none is silently dropped',()=>{
 for(const s of SECTIONS){
  const md=fs.readFileSync(path.join(root,s.file??IMPLEMENTATION),'utf8'),text=sectionText(md,s.heading);
  assert(text,`${s.heading} exists`);
  if(Array.isArray(s.leads)){
   // #2179: a section given in part: every block is found and verbatim in its section, and the whole is within the limit.
   const g=guidanceOf(s);assert(g,`${s.id}: every lead begins one block`);
   assert(Buffer.byteLength(g.text)<=GUIDANCE_MAX_BYTES,`${s.id}: ${Buffer.byteLength(g.text)} B`);
   assert.equal(g.parts.length,s.leads.length);
   s.leads.forEach((l,i)=>{const whole=sectionText(md,typeof l==='string'?s.heading:l.heading);for(const line of g.parts[i].split('\n'))assert(whole.split('\n').includes(line),`${s.id}: ${i}: ${line.slice(0,20)}`);});
   continue;
  }
  assert(Buffer.byteLength(text)<=GUIDANCE_MAX_BYTES,`${s.heading}: ${Buffer.byteLength(text)} B`);
  assert.equal(guidanceOf(s)?.text,text);
 }
});

test('the sections of paths: tests before boundaries, stored-data shapes, and documents give none of these (#2076)',()=>{
 // The writing sections (#2076) are tested on their own below.
 const ids=paths=>sectionsFor(paths).filter(s=>!s.writing).map(s=>s.id);
 const P=['precheck','method'],I=['implementation'],D=[];
 const code=[...P,...I],test_=[...P,'test',...I],ui=[...P,'boundary',...I],stored=[...P,'storage','boundary',...I];
 // [paths, sections, why]
 const cases=[
  [['web/A.test.tsx'],test_,'a test of a screen is a test'],
  [['tests/api/users.ts'],test_],[['app/test_models.py'],test_],[['app/conftest.py'],test_],
  [['cypress/e2e/login.cy.ts'],test_],[['src/a.cy.js'],test_],
  [['src/__snapshots__/A.test.tsx.snap'],test_,'snapshots'],[['src/__mocks__/fs.ts'],test_],[['pkg/testdata/in.json'],test_],
  [['src/test/java/com/x/UserServiceTest.java'],test_],[['src/main/java/com/x/UserServiceTest.java'],test_,'JUnit name'],
  [['App.Tests/UserTests.cs'],test_,'xUnit name'],[['spec/models/user_spec.rb'],test_],[['lib/user_spec.rb'],test_],
  [['src/Latest.java'],code,'not a test name'],[['src/contest/a.ts'],code],[['src/attest.go'],code],
  [['src/locale/messages.cy.xlf'],code,'the Welsh translation is not a test'],[['src/i18n/messages.cy.json'],code],
  [['locales/en.json'],code],[['src/locale/messages.xlf'],code],[['po/ja.po'],code],
  [['db/migrations/0002_rename.sql'],stored],[['app/migrations/0001_initial.py'],stored,'Django'],
  [['db/migrate/20240101000000_create_users.rb'],stored,'Rails'],[['db/schema.rb'],stored],
  [['prisma/schema.prisma'],stored],[['prisma/schema/user.prisma'],stored],[['prisma/migrations/20240101_init/migration.sql'],stored,'Prisma'],
  [['src/main/resources/db/migration/V2__add_col.sql'],stored,'Flyway'],[['src/main/java/db/migration/V3__Backfill.java'],stored],
  [['src/main/resources/db/changelog/db.changelog-master.yaml'],stored,'Liquibase'],[['src/main/resources/liquibase/changes.xml'],stored],
  [['config/db.changelog-1.0.xml'],stored],
  [['alembic/versions/ab12_add_col.py'],stored,'Alembic: a migration is also a persistence boundary'],
  [['Migrations/20240101_Init.cs'],stored,'EF Core'],[['src/migration/1700000000000-Init.ts'],stored,'TypeORM'],
  [['src/persistence/users.ts'],stored],[['src/storage/blob.ts'],stored],
  [['app/models.py'],stored,'Django models'],[['app/models/user.rb'],stored,'Rails models'],[['src/entities/user.ts'],stored],
  [['src/main/java/com/x/entity/User.java'],stored],[['src/user.entity.ts'],stored,'TypeORM entity'],[['src/main/java/com/x/UserEntity.java'],stored],
  [['src/main/resources/User.hbm.xml'],stored],[['ent/schema/user.go'],stored],
  [['src/user_serializer.rb'],stored],[['api/serializers.py'],stored],[['src/serializers/user.ts'],stored],
  [['src/main/java/com/x/UserSerializer.java'],stored,'CamelCase serializer'],[['src/userSerializer.ts'],stored],[['src/serialization/x.ts'],stored],
  [['src/deserialize-args.mjs','lib/serialize-error.ts'],code,'not a serializer'],[['src/JsonSerializerOptions.cs'],code],[['src/Identity.cs'],code],
  [['schema.graphql'],ui,'an API contract, not stored data'],[['src/graphql/user.gql'],ui],[['api/openapi.yaml'],ui],
  [['specs/openapi.yaml'],ui,'specification documents are not tests'],[['spec/openapi.yaml'],ui,'an API contract under spec/ is not a test'],
  [['swagger.json'],ui],[['proto/user.proto'],ui],[['src/schemas/input.ts'],ui],
  [['web/A.tsx'],ui],[['src/routes/users.ts'],ui],
  [['web/A.tsx','web/A.test.tsx'],[...P,'test','boundary',...I]],
  [['requirements.txt'],code,'a dependency manifest is not a document'],[['requirements-dev.txt'],code],[['CMakeLists.txt'],code],
  [['package.json'],code],[['pnpm-lock.yaml'],code],[['pyproject.toml'],code],[['go.mod'],code],[['Gemfile'],code],
  [['Cargo.toml'],code],[['pom.xml'],code],[['build.gradle.kts'],code],[['docs/package.json'],code,'the docs site manifest'],
  [['src/docs/generator.ts'],code,'code under a docs directory'],[['docs/conf.py'],code],
  [['docs/db/tables.md','README.md'],D,'documents only: no common check, no build or tests'],[['LICENSE.txt'],D],[['docs/img/flow.png'],D],[['doc/api.rst'],D],
  [['docs/report-users-api.md','src/a.mjs'],code,'documents with code: the code decides'],[['README.md','tests/a.mjs'],test_],[['docs/x.md','package.json'],code],
  [['docs/swagger.yaml'],ui,'swaggo writes the API contract under docs/'],[['docs/openapi.json'],ui],[['app/views/docs/index.html.erb'],ui],[['src/components/docs/Sidebar.css'],ui],
  [['requirements/base.txt'],code,'requirements directory'],[['requirements/production.in'],code],
  [['src/main/java/com/x/MyResourceSpec.java'],code,'a Kubernetes spec class'],[['src/PodSpec.kt'],code],[['src/DeploymentSpec.cs'],code],
  [['test/UserSpec.groovy'],test_],[['src/UserSpec.scala'],test_],[['api/api_spec.yaml'],ui,'not an RSpec file'],[['config/api_spec.yaml'],code],
  [['test/fixtures/schema.graphql'],test_,'a fixture, not the contract'],[['src/test/proto/x.proto'],test_],[['tests/fixtures/openapi.json'],test_],
  [['pkg/testdata/golden.txt'],test_,'Go golden file'],[['test/fixtures/expected.md'],test_],[['app/fixtures/initial.json'],code,'Django seed data outside tests'],
  [['docs/_layouts/default.html'],D,'a docs site page at the top'],[['docs/assets/css/style.scss'],D],[['docs/index.html'],D],
  [['src/views/page.hbs'],ui],[['docs/requirements/login.txt'],D,'a requirements document'],[['docs/constraints/limits.txt'],D],
  [['cypress/fixtures/schema.graphql'],test_],[['cypress/fixtures/expected.md'],test_],[['e2e/fixtures/out.md'],test_],
  [['src/test/resources/expected.txt'],test_,'Maven test resources'],[['tests/data/expected.txt'],test_],
  [['backend/requirements/base.txt'],code,'monorepo requirements'],[['docs/requirements.txt'],code,'the docs build manifest'],
  [['src/main/resources/spec/openapi.yaml'],ui,'resources above spec/ is not test data'],[['docs/spec/data/retention.md'],D],[['data/test/README.md'],D],
  [['config/database.yml.erb'],code,'a config template is not UI'],[['generators/app/templates/package.json.ejs'],code],
  [['src/templates/page.hbs'],ui,'a page template'],[['src/Page.astro'],ui],[['lib/mail/welcome.html.erb'],ui],
  [['e2e/schema.graphql'],test_,'an API contract under a test directory'],[['src/__mocks__/api.proto'],test_],
  [['packages/site/docs/index.html'],ui,'a docs/ not at the top'],
  [['test/fixtures/docs/guide.md'],test_,'docs/ inside test data'],[['__tests__/__fixtures__/docs/config.json'],test_],[['specs/requirements/login.txt'],D],
  [['test/fixtures/docs/spec/data/expected.md'],test_],[['test/fixtures/docs/spec/sample.json'],test_],[['src/__snapshots__/openapi.json'],test_,'an API contract in snapshots'],[['packages/docs/test/fixtures/a.md'],D],
  [['src/a.mjs'],code],
  [[],code,'unknown paths: the common check too'],
 ];
 for(const [paths,want,why] of cases)assert.deepEqual(ids(paths),want,`${paths.join(', ')}${why?` (${why})`:''}`);
});

test('all matching sections are given once each: later writes add only the new ones, and nothing for repeated kinds',t=>{
 const opts=state(t);
 const write=file=>editContext({session_id:'k',cwd:'/w',tool_name:'Write',tool_input:{file_path:`/w/${file}`}},opts);
 assert.deepEqual(write('src/a.mjs').sections,['precheck','method','implementation']);
 const ui=write('web/A.tsx');
 assert.deepEqual(ui.sections,['boundary']);
 assert(!ctx(ui.output).additionalContext.includes('変更の前に1回'),'the common section only once');
 assert.deepEqual(write('web/A.test.tsx').sections,['test']);
 assert.deepEqual(write('db/migrations/1.sql').sections,['storage']);
 for(const f of ['src/b.mjs','web/B.tsx','tests/b.mjs','db/migrations/2.sql'])assert.equal(write(f).output,'',f);
 assert.deepEqual(write('docs/x.md').sections,['writing','writing-facts','writing-review'],'a document: only the writing rules are new (#2076)');
 assert.equal(write('docs/y.md').output,'');
});

test('documents first: the common and the general section come with the first change of code, once (#2076)',t=>{
 const opts=state(t);
 const write=file=>editContext({session_id:'f',cwd:'/w',tool_name:'Write',tool_input:{file_path:`/w/${file}`}},opts);
 const doc=write('docs/a.md');
 assert.deepEqual(doc.sections,['writing','writing-facts','writing-review'],'a document: only the writing rules');
 assert(!ctx(doc.output).additionalContext.includes('implementation.md#'),'no section of implementation.md for a document');
 assert.equal(write('docs/b.png').output,'','a non-text document: nothing');
 assert.deepEqual(write('src/a.mjs').sections,['precheck','method','implementation']);
 assert.equal(write('src/b.mjs').output,'');
});

// #2076: the rules for text people read come at the scenes of writing (a text document, a commit, a PR) and never with
// code only.
const WRITING_IDS=['writing','writing-facts','writing-review'];
test('(d) a commit or a PR in Bash: git commit and gh pr create|edit are writing scenes; reading and quoting are not',()=>{
 for(const [c,texts] of [['git commit -m "fix: a"',['commit']],['git -C /w/sub -c core.editor=true commit -F msg.txt',['commit']],
  ['git add -A && git commit -m x',['commit']],["git commit -F - <<'EOF'\nmessage\nEOF",['commit']],['bash -c "git commit -m x"',['commit']],
  ['gh pr create --title t --body-file b.md',['pr']],['gh pr new -t t -b b',['pr']],['gh pr edit 12 --body x',['pr']],['gh -R o/r pr edit 1 -b x',['pr']],
  ['git commit -m x && gh pr create -t t -b b',['commit','pr']],
  ['gh issue create -t x -b y',['issue']],['gh issue comment 3 -b y',['issue']],['gh -R o/r issue edit 3 --body y',['issue']],['gh pr comment 3 -b y',['pr']],
  ['git commit -c HEAD',['commit']],['git commit --fixup=reword:HEAD',['commit']],['git commit --fixup=amend:HEAD',['commit']],
  ['git commit --fixup HEAD -m "body"',['commit']],['git commit -C HEAD -e',['commit']],['git commit --no-edit --amend -F msg',['commit']],
  ['git commit --fixup amend:HEAD',['commit']],['git commit --fixup reword:HEAD',['commit']]])
  assert.deepEqual(bash(c),{trigger:'text',paths:[],unknown:false,texts},c);
 for(const c of ['git status','git log --grep commit','git commit --amend --no-edit','git commit --dry-run','echo "git commit -m x"','git commit -C HEAD','git commit --reuse-message=HEAD~1','git commit --fixup HEAD~2','git commit --fixup=HEAD','git commit --dry-run -m x','gh pr view 1','gh pr list','gh pr merge 1 --merge','gh issue view 3','gh issue list','git push -u origin HEAD'])
  assert.equal(bash(c).trigger,null,c);
 assert.deepEqual(bash('echo x > src/a.ts && git commit -am x'),{trigger:'write',paths:['src/a.ts'],unknown:false,texts:['commit']},'a write and a commit');
});

test('the writing sections apply to text documents and to a commit or a PR, never to code, images or test data',()=>{
 const ids=(paths,texts)=>sectionsFor(paths,texts).filter(s=>s.writing).map(s=>s.id);
 for(const p of ['README.md','docs/db/tables.md','CHANGELOG.md','doc/api.rst','notes.txt','docs/requirements/login.txt'])assert.deepEqual(ids([p]),WRITING_IDS,p);
 for(const p of ['src/a.mjs','web/A.tsx','package.json','requirements.txt','docs/img/flow.png','docs/index.html','test/fixtures/expected.md','pkg/testdata/golden.txt'])assert.deepEqual(ids([p]),[],p);
 assert.deepEqual(ids([]),[],'a write whose path is not static');
 assert.deepEqual(ids([],['commit']),['writing-brief'],'a commit: the brief (#2179)');
 assert.deepEqual(ids([],['issue']),WRITING_IDS,'an Issue or a comment: the whole sections (#2179)');
 assert.deepEqual(ids(['src/a.mjs'],['pr']),WRITING_IDS);
});

test('a code-only session gets no writing rules; its first commit gets the brief once, a PR then the whole sections (#2179)',t=>{
 const opts=state(t);
 const run=(tool_name,tool_input,extra={})=>editContext({session_id:'w',cwd:'/w',tool_name,tool_input,...extra},opts);
 const code=[run('Write',{file_path:'/w/src/a.mjs'}),run('Edit',{file_path:'/w/test/a.test.mjs'}),run('Bash',{command:'npm test && git status && git diff'}),run('Bash',{command:'echo x > src/b.mjs'})];
 assert(code.every(r=>!(r.sections??[]).some(id=>[...WRITING_IDS,'writing-brief'].includes(id))),'code only: no writing section');
 assert(!code.map(r=>r.output).join('').includes('人に読ませる文章'),'code only: 0 bytes of the writing rules');
 const commit=run('Bash',{command:'git add -A && git commit -m "feat: a"'});
 assert.deepEqual(commit.sections,['writing-brief'],'only the brief: a commit is not a change of files');
 const text=ctx(commit.output).additionalContext;
 assert.match(text,/^ASCの案内（commit messageを書く操作に当てはまる節。各節はこのsessionで1回だけ示す）\n次は以後に書く文章（報告・PR本文・commit message・文書）すべての規則。[^\n]*`git commit --amend`。ただし独立レビューか`probe pre`を受けたcommitは書き換えず、内容は新しいcommitで直し、messageの不足はPR本文で補う。PRは`gh pr edit`/,'the note before the rules: the text of this call is written already; a reviewed commit is not amended (#2179)');
 assert(!text.includes('ASCの手順（作業場所の決定'),'no ASC entry line for a commit');
 assert.match(text,/\n【skills\/work-coordination\/SKILL\.md#人に読ませる文章を書く から3節の要点。PR本文・Issue・文書を書く操作では3節の全文が届く】\n/);
 const skill=fs.readFileSync(path.join(root,'skills/work-coordination/SKILL.md'),'utf8');
 // The blocks of the brief, verbatim; the rest of the three sections is not in it.
 for(const b of ['利用者が使っている言語で書く。','- 確認した事実は言い切る','- 推測や判断は、そうとわかる形で書く','- 未確認の点、未実施の作業','- 一文は短く、一文に一つの内容。','- 作業完了の報告：','- commit message：','- commit messageとPR本文で、Issueを閉じるkeyword','- 原因調査：','- 調査・比較・ベンチマークの報告：']){
  const line=skill.split('\n').find(l=>l.startsWith(b));assert(line&&text.includes(line),b);
 }
 for(const b of ['木下是雄','### 書く前に決める','- PR本文：','- README：','### 推敲'])assert(!text.includes(b),b);
 // The measured amount given once (bytes of additionalContext): the brief stays under 2.2 KB (the three sections are 6.9 KB).
 assert(Buffer.byteLength(text)<2200,`${Buffer.byteLength(text)} B`);
 const pr=run('Bash',{command:'gh pr create -t t -b b'});
 assert.deepEqual(pr.sections,WRITING_IDS,'a PR after the commit: the whole sections');
 const prText=ctx(pr.output).additionalContext;
 for(const h of ['人に読ませる文章を書く','事実と意見を分け、短い文で書く','文章を推敲し、場面に合わせる'])assert(prText.includes('\n'+sectionText(skill,h)),`${h}: whole`);
 assert.equal(run('Write',{file_path:'/w/README.md'}).sections?.some(id=>WRITING_IDS.includes(id))??false,false,'a document after it: not again');
 assert.equal(run('Bash',{command:'git commit -m y'}).output,'','a commit after the whole sections: no brief');
 assert.deepEqual(run('Bash',{command:'gh pr edit 1 -b x'},{agent_id:'sub'}).sections,WRITING_IDS,'a subagent gets them once itself');
 assert.deepEqual(editContext({session_id:'w2',cwd:'/w',tool_name:'Bash',tool_input:{command:'gh pr create -t t -b b'}},opts).sections,WRITING_IDS,'another session');
 assert.deepEqual(editContext({session_id:'w3',cwd:'/w',tool_name:'Bash',tool_input:{command:'git commit -m x && gh pr create -t t -b b'}},opts).sections,WRITING_IDS,'a commit and a PR in one call: the whole sections, no brief');
});

test('start names where the writing rules are for documents (Hosts without the hook read them there)',()=>{
 const g=startGuidance(['README.md'],{env:{}});
 assert.deepEqual(Object.keys(g),['writing'],'documents only: the writing rules, no section of implementation.md (#2076)');
 assert.deepEqual(g.writing.sections,['人に読ませる文章を書く','事実と意見を分け、短い文で書く','文章を推敲し、場面に合わせる']);
 assert.match(g.writing.path,/skills\/work-coordination\/SKILL\.md$/);
 assert.equal(startGuidance(['src/a.mjs']).writing,undefined,'code: no writing rules');
});

test('a commit first does not take the ASC entry line from the first change of files that follows',t=>{
 const opts=state(t);
 const run=(tool_name,tool_input)=>editContext({session_id:'m1',cwd:'/w',tool_name,tool_input},opts);
 assert(!ctx(run('Bash',{command:'git commit -m x'}).output).additionalContext.includes('ASCの手順（作業場所の決定'));
 assert.match(ctx(run('Edit',{file_path:'/w/src/a.mjs'}).output).additionalContext,/^変更を伴う作業のASCの手順（作業場所の決定と`start`から）は/);
});

test('a start of documents with no new section still marks the entry line given (commit, start of documents, code)',t=>{
 const opts=state(t);
 const run=(tool_name,tool_input)=>editContext({session_id:'m2',cwd:'/w',tool_name,tool_input},opts);
 assert.deepEqual(run('Bash',{command:'git commit -m x'}).sections,['writing-brief']);
 assert.deepEqual(run('Bash',{command:'gh pr create -t t -b b'}).sections,WRITING_IDS);
 assert.equal(run('Bash',{command:'node .agent-skill-chain/bin/asc.mjs start . --path docs/x.md'}).output,'','the writing rules are given already');
 const code=run('Edit',{file_path:'/w/src/a.mjs'});
 assert.deepEqual(code.sections,['precheck','method','implementation']);
 assert.match(ctx(code.output).additionalContext,/^ASCの案内/,'start named the Skill: no entry line');
});

test('a write of a document next to a write whose path is not static counts as more than documents',t=>{
 assert.deepEqual(bash('printf x > docs/a.md; printf x > "$TARGET"'),{trigger:'write',paths:['docs/a.md'],unknown:true});
 assert.deepEqual(bash('printf x > docs/a.md'),{trigger:'write',paths:['docs/a.md'],unknown:false});
 const opts=state(t);
 const run=command=>editContext({session_id:'u',cwd:'/w',tool_name:'Bash',tool_input:{command}},opts);
 assert.deepEqual(run('printf x > docs/a.md; printf x > "$TARGET"').sections,['precheck','method','implementation',...WRITING_IDS]);
 assert.deepEqual(editContext({session_id:'u2',cwd:'/w',tool_name:'Bash',tool_input:{command:'printf x > docs/a.md'}},opts).sections,WRITING_IDS,'documents only: the writing rules only');
});

// #2116: after compaction the Context lost what was given once; the SessionStart hook (source compact or clear) forgets
// the markers of that session's main thread, so the sections come again when next needed. Other sessions and the
// subagents of the session keep theirs, and a startup does not forget.
test('after compaction or /clear the once-per-session sections are given again; other sessions and subagents keep their markers',t=>{
 const opts=state(t),write={cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs'}};
 const give=(sid,agent)=>editContext({...write,session_id:sid,...(agent?{agent_id:agent}:{})},opts).sections??[];
 assert.deepEqual(give('s'),['precheck','method','implementation']);assert.deepEqual(give('s'),[]);
 assert.deepEqual(give('other'),['precheck','method','implementation']);assert.deepEqual(give('s','sub'),['precheck','method','implementation']);
 fs.writeFileSync(path.join(opts.stateDir,'unrelated.txt'),'x');
 assert(forgetGiven('s',opts)>=2);
 assert.deepEqual(give('s'),['precheck','method','implementation'],'given again after compaction');
 assert.deepEqual(give('other'),[],'another session keeps its markers');assert.deepEqual(give('s','sub'),[],'a subagent keeps its markers');
 assert(fs.existsSync(path.join(opts.stateDir,'unrelated.txt')));
 assert.equal(forgetGiven('',opts),0);assert.equal(forgetGiven(undefined,opts),0);assert.equal(forgetGiven('s',{stateDir:path.join(opts.dir,'none')}),0);
 // The hook: compact forgets, startup does not (the default marker directory is under the temp directory of TMPDIR).
 const tmp=path.join(opts.dir,'tmp');fs.mkdirSync(tmp);
 const env={...process.env,TMPDIR:tmp,ASC_RESUME_RULES:'0',ASC_RESUME_DELEGATION_CHECK:'0'};
 const marker=sid=>{const dir=path.join(tmp,`asc-edit-context-${process.getuid?.()??'user'}`);fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const file=path.join(dir,createHash('sha256').update(sid).digest('hex').slice(0,32)+'.implementation');fs.writeFileSync(file,'');return file;};
 const resume=(sid,source)=>spawnSync(process.execPath,[cli,'resume-context','--hook'],{encoding:'utf8',env,cwd:opts.dir,input:JSON.stringify({session_id:sid,source,cwd:opts.dir})});
 for(const [source,kept] of [['startup',true],['compact',false],['clear',false]]){
  const file=marker('h');const r=resume('h',source);
  assert.equal(r.status,0,r.stderr);assert.equal(fs.existsSync(file),kept,source);
 }
 // The once-only guidance of the other hooks (the model paragraph at a host-session launch that names a model) comes again too.
 const launch=()=>spawnSync(process.execPath,[cli,'edit-context','--hook'],{encoding:'utf8',env,cwd:root,input:JSON.stringify({session_id:'r',cwd:root,tool_name:'Bash',tool_input:{command:"node bin/asc-v05.mjs host-session claude /w --name x --model m --prompt-file p --output-dir o --diff-base main"}})}).stdout;
 const request=out=>out.includes('このsessionで1回だけ');
 // #2179 (owner decision 2026-12-15): the first launch that names a model is refused once with the model-selection rule.
 const refused=()=>['deny','ask'].includes(JSON.parse(launch()||'{}').hookSpecificOutput?.permissionDecision);
 assert(refused(),'the first launch is refused with the rule');
 assert(request(launch()),'unconfirmed delivery requires confirmation');assert(request(launch()),'without transcript evidence the rule remains available');
 assert.equal(resume('r','compact').status,0);assert(refused(),'after compaction the rule comes again before the launch');assert(request(launch()),'after compaction');
 // A link is never followed or removed: a marker directory that is a symlink, or a link named like a marker.
 if(process.platform!=='win32'){
  const real=path.join(opts.dir,'real');fs.mkdirSync(real);const own=createHash('sha256').update('l').digest('hex').slice(0,32);
  fs.writeFileSync(path.join(real,own+'.implementation'),'');const linked=path.join(opts.dir,'linked');fs.symlinkSync(real,linked);
  assert.equal(forgetGiven('l',{stateDir:linked}),0);assert(fs.existsSync(path.join(real,own+'.implementation')));
  const dir=path.join(opts.dir,'withlink');fs.mkdirSync(dir,{mode:0o700});const target=path.join(opts.dir,'target');fs.writeFileSync(target,'keep');
  fs.symlinkSync(target,path.join(dir,own+'.precheck'));fs.writeFileSync(path.join(dir,own+'.writing-facts'),'');
  assert.equal(forgetGiven('l',{stateDir:dir}),1);assert(fs.lstatSync(path.join(dir,own+'.precheck')).isSymbolicLink());assert.equal(fs.readFileSync(target,'utf8'),'keep');
 }
});

// #2179 (follow-up): the hook gives テストを足すとき compact (no blank line between the intro and its list), but the
// already-read match uses the blocks as written in the file, so a full read of the file counts and a cut one does not.
test('テストを足すとき read whole is not given again; a read cut inside its paragraph gives it',t=>{
 const opts=state(t),impl=fs.readFileSync(path.join(root,IMPLEMENTATION),'utf8');
 const transcript=(name,text)=>{const file=path.join(opts.dir,name);fs.writeFileSync(file,JSON.stringify({type:'user',message:{role:'user',content:[{type:'tool_result',tool_use_id:'t',content:text}]}})+'\n');return file;};
 const edit=(sid,file)=>editContext({session_id:sid,transcript_path:file,cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/test/a.test.mjs'},},opts);
 const g=guidanceOf(SECTIONS.find(s=>s.id==='test'));
 assert(g&&!g.text.includes('\n\n-'),'the delivered text is compact');
 assert(!impl.includes(g.text),'and is not verbatim in the file');
 const full=edit('t1',transcript('t-full.jsonl',impl));
 assert(!(full.sections??[]).includes('test'),'a full read of implementation.md: not given again');
 assert(full.read.includes('test'));
 const cutAt=impl.indexOf('もっと下の層')+5;
 const cut=edit('t2',transcript('t-cut.jsonl',impl.slice(0,cutAt)));
 assert((cut.sections??[]).includes('test'),'a read that stops mid-paragraph: given');
});

// #2179: a section the model already read whole in this session (the session's transcript, transcript_path) is not
// given again; everything else (a cut read, a subagent, a compaction, an unusable transcript) gives it as before.
test('a section read whole in this session is not given again; a cut read, a subagent, a compaction or an unusable transcript gives it',t=>{
 const opts=state(t),impl=fs.readFileSync(path.join(root,IMPLEMENTATION),'utf8');
 const precheck=sectionText(impl,'変更前の確認'),method=sectionText(impl,'書く前に'),general=sectionText(impl,'実装と検証の実行');
 const transcript=(name,records)=>{const file=path.join(opts.dir,name);fs.writeFileSync(file,records.map(r=>JSON.stringify(r)).join('\n')+'\n');return file;};
 const result=content=>({type:'user',message:{role:'user',content:[{type:'tool_result',tool_use_id:'t',content}]}});
 const write=(sid,file,extra={})=>editContext({session_id:sid,transcript_path:file,cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs'},...extra},opts);
 // A full read by cat (the bench's form): the sections were in a tool result, so none is given; their markers are made.
 const full=transcript('full.jsonl',[{type:'user',message:{role:'user',content:'add gcd'}},result(`## 変更前の確認\n\n${precheck}\n\n## 書く前に\n\n${method}\n\n## 実装と検証の実行\n\n${general}\n`)]);
 const r1=write('d1',full);
 assert.equal(r1.output,'');assert.deepEqual(r1.read,['precheck','method','implementation']);
 assert.equal(write('d1',full).output,'','marked given: not checked again');
 // A Read result (line numbers) of one section, as an array of text blocks: only the other one is given, without the entry line.
 const numbered=precheck.split('\n').map((l,i)=>`${String(i+3).padStart(6)}\t${l}`).join('\n');
 const r2=write('d2',transcript('read.jsonl',[result([{type:'text',text:numbered}])]));
 assert.deepEqual(r2.sections,['method','implementation']);assert.deepEqual(r2.read,['precheck']);
 assert(!ctx(r2.output).additionalContext.includes(precheck));assert(ctx(r2.output).additionalContext.includes(guidanceOf(SECTIONS.find(s=>s.id==='implementation')).text));
 // A cut read (head -80 ended inside the section), a subagent's call, a sidechain record and text only in the assistant's input give it.
 // (cut inside a paragraph the hook gives: a cut in the worktree-verify paragraph, which it leaves out, is a full read of what it gives)
 const cut=transcript('cut.jsonl',[result(general.slice(0,general.indexOf('大きなツール出力')+20))]);
 assert.deepEqual(write('d3',cut).sections,['precheck','method','implementation'],'a cut read is not a read');
 assert.deepEqual(write('d4',full,{agent_id:'sub'}).sections,['precheck','method','implementation'],'a subagent has its own Context');
 assert.deepEqual(write('d5',transcript('side.jsonl',[{...result(precheck),isSidechain:true},{type:'assistant',message:{role:'assistant',content:[{type:'tool_use',name:'Bash',input:{command:general}}]}}])).sections,['precheck','method','implementation']);
 // A compaction (in the transcript, or forgetGiven at SessionStart compact/clear) stops the check for the session.
 assert.deepEqual(write('d6',transcript('compact.jsonl',[result(`${precheck}\n${general}`),{type:'system',subtype:'compact_boundary'}])).sections,['precheck','method','implementation']);
 forgetGiven('d7',opts);
 assert.deepEqual(write('d7',full).sections,['precheck','method','implementation'],'after forgetGiven');
 assert.equal(forgetGiven('d7',opts),4,'the entry line and the three sections; current facts are not persisted and the no-dedupe marker is kept');
 assert(fs.existsSync(path.join(opts.stateDir,createHash('sha256').update('d7').digest('hex').slice(0,32)+'.nodedupe')));
 assert.deepEqual(write('d7',full).sections,['precheck','method','implementation'],'still after a second forgetGiven');
 // No transcript, a relative or missing one, a directory, an oversized one, or unparsable lines: given as before.
 for(const [sid,file] of [['e1',undefined],['e2','full.jsonl'],['e3',path.join(opts.dir,'none.jsonl')],['e4',opts.dir]])
  assert.deepEqual(write(sid,file).sections,['precheck','method','implementation'],String(file));
 const big=path.join(opts.dir,'big.jsonl');fs.copyFileSync(full,big);fs.truncateSync(big,(4<<20)+1);
 assert.deepEqual(write('e5',big).sections,['precheck','method','implementation'],'over the limit: not read');
 const broken=transcript('broken.jsonl',[]);fs.appendFileSync(broken,'{"type":"user",\n'+JSON.stringify(result(precheck))+'\n');
 assert.deepEqual(write('e6',broken).sections,['method','implementation'],'an unparsable line is skipped, not trusted');
 assert.equal(alreadyRead({session_id:'e7',transcript_path:full},opts)(''),false,'an empty text is never read');
 // Only the last 20 user records count: an old read may have been cleared from the Context.
 const old=transcript('old.jsonl',[result(`${precheck}\n${general}`),...Array.from({length:20},(_,i)=>result(`r${i}`))]);
 assert.deepEqual(write('e8',old).sections,['precheck','method','implementation'],'an old read is not trusted');
 assert.equal(alreadyRead({session_id:'e9',transcript_path:transcript('recent.jsonl',[result(`${precheck}\n${general}`),...Array.from({length:19},(_,i)=>result(`r${i}`))])},opts)(precheck),true,'a recent one is');
 assert.equal(alreadyRead(null,opts)(precheck),false);
});

test('worktree-create names the exact next command, through the project launcher when it is a managed runtime (#2179)',()=>{
 const repo=path.join(path.sep,'p','.worktrees','x'),base=tempDir('asc-next-');
 try{
  const plain=root=>/^[\w@%+=:,./-]+$/.test(root);
  const cli=path.join(root,'bin','asc-v05.mjs');
  // #2179 (integration): commit and review-run in one Bash call.
  // Whether the request can be taken from the conversation's record is decided by the CLI when it prints the line
  // (worktree-create, below) and given here: a session whose record holds the start of the work, and a Host without one.
  const IN={captured:true},OUT={captured:false};
  // #2179 (x2179h, x2179i): the test (review-run --pre-commit), the Host's own `git -C <wt> add -A && git -C <wt> commit`
  // (its permission rules and hooks judge it), then review-run, ended onto the edit's Bash call.
  const c=plain(cli)?cli:`'${cli}'`;
  // #2326: no `cd` before it (each git names the worktree with -C, so the chain runs from any shell directory).
  assert(nextCommand(repo,'main',{packageRoot:root,platform:'linux',...IN}).startsWith(`編集と同じBashの末尾に続けて（Edit等で編集したなら次の1回のBashで）必ず: node ${c} review-run ${repo} --pre-commit && git -C ${repo} add -A && git -C ${repo} commit -F '<commit messageのfile（worktreeの外）>' && node ${c} review-run ${repo}（この命令と同じBashに\`cd\`と変数の代入（\`W=…;\`）を入れず、示した絶対pathのまま書く（\`cd\`の後の\`git commit\`と代入した変数を使う命令は、Claude Codeが確認を求め、headlessでは拒否する）。test→git commit（このworktreeの変更）→risk-check・独立レビューの順に走り、testが落ちればcommitせず落ちたtestを示す。testを先に別に走らせない。利用者がcommitを禁じていれば実行せず報告する。依頼の原文はこの命令が会話の記録から取り込む。fileに書かず、他の引数を足さない。`));
  // #2179: no request file to write (review-run takes the request from the record), and later commands name the worktree
  // by its absolute path, never a `.worktrees/*` glob (a relative one matched nothing from inside the worktree).
  const next=nextCommand(repo,'main',{packageRoot:root,platform:'linux',...IN});
  assert(!next.includes('--request-file'),'the parent writes no request file');
  // #2179 (x2179all: 5 of 5 parents added --issue as the line said, gh was not there, and 2 turns were lost): the line
  // names no request argument at all where the record holds the request.
  assert(!next.includes('--issue'),'no --issue: the request is in the record');
  // Without a session record to take it from, the request is still named by the parent.
  const other=nextCommand(repo,'main',{packageRoot:root,platform:'linux',...OUT});
  assert(other.includes(` review-run ${repo} --request-file '<原文の絶対path>' --pre-commit && git -C ${repo} add -A && git -C ${repo} commit -F '<commit messageのfile（worktreeの外）>' && node ${c} review-run ${repo} --request-file '<原文の絶対path>'（`)&&other.includes('このworktreeでは会話の記録から依頼の原文を取り込めない（会話の記録が無いか読めない）。<原文の絶対path>は利用者の依頼の原文を一字も変えずに書いたworktreeの外のfile（取り込まなかった発話がこの作業の依頼なら、その発話を含めて）。元要求が本文を読めるIssueなら代わりに--issue <N>。'),other);
  // #2448: a worktree made for an Issue, whose record gives no request, names that Issue and the reason.
  const issued=nextCommand(repo,'main',{packageRoot:root,platform:'linux',...OUT,issue:45,skipped:'直前の発話は質問だけ'});
  assert(issued.includes(` review-run ${repo} --issue 45 --pre-commit && `)&&issued.includes('（直前の発話は質問だけ）。元要求はこのworktreeのIssue #45 の本文として渡す。')&&!issued.includes('<原文の絶対path>'),issued);
  assert.match(other,/`\.worktrees\/\*`のglobを使わない）$/);
  assert.match(next,/以後の`cd`もこの絶対pathで書き、`\.worktrees\/\*`のglobを使わない）$/);
  assert(!/(?:cd|git -C) [^\s]*\*/.test(next),'no command of the line holds a glob');
  // (astra A-H3) no --base in the Claude Code line: review-run takes the base worktree-create recorded.
  assert(!next.includes('--base'));assert(nextCommand('/p/a b$(id)','main',{packageRoot:root,platform:'linux',...IN}).includes(` review-run '/p/a b$(id)'（`),'POSIX: single quotes, so $ is not expanded');
  // (astra A-H5) another Host: its own route (risk-check names the host-session launch of the Host in use), never review-run.
  const codex=nextCommand('/p/a b',"x$(id)`y`'z",{packageRoot:root,platform:'linux',...IN,claude:false});
  assert(codex.includes(` risk-check '/p/a b' --base 'x$(id)\`y\`'\\''z'（出力に従う：`),codex);assert(!/ review-run /.test(codex),codex);
  assert(nextCommand('C:\\p\\x','main',{packageRoot:root,platform:'win32'}).includes('"C:\\p\\x"'),'Windows: double quotes');
  const managed=path.join(base,'.agent-skill-chain','managed-runtime');fs.mkdirSync(managed,{recursive:true});
  assert(nextCommand(repo,'main',{packageRoot:managed,platform:'linux'}).includes(path.join(managed,'bin','asc-v05.mjs')),'no launcher: the package CLI');
  fs.mkdirSync(path.join(base,'.agent-skill-chain','bin'));fs.writeFileSync(path.join(base,'.agent-skill-chain','bin','asc.mjs'),'');
  assert(nextCommand(repo,'main',{packageRoot:managed,platform:'linux'}).includes(path.join(base,'.agent-skill-chain','bin','asc.mjs')));
  // The CLI: worktree-create prints next before start, naming the new worktree and the base as given.
  const r=path.join(base,'repo');fs.mkdirSync(r);
  const env={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_'))),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',
   GIT_AUTHOR_NAME:'t',GIT_AUTHOR_EMAIL:'t@example.invalid',GIT_COMMITTER_NAME:'t',GIT_COMMITTER_EMAIL:'t@example.invalid'};
  // The record of the test's own Host is never read: an empty config directory and no session id.
  const config=path.join(base,'config');fs.mkdirSync(config);env.CLAUDE_CONFIG_DIR=config;delete env.CLAUDE_CODE_SESSION_ID;
  // Inside Claude Code by the test's own setting (the line below is Claude Code's), not by the suite's environment.
  env.CLAUDECODE='1';
  const git=(...x)=>execFileSync('git',['-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null',...x],{cwd:r,stdio:'pipe',env});
  git('init','-q','-b','main');fs.writeFileSync(path.join(r,'a.txt'),'a\n');git('add','a.txt');git('commit','-q','-m','a');
  const out=spawnSync(process.execPath,[cli,'worktree-create',r,'7','feature','gcd','main'],{encoding:'utf8',env});
  assert.equal(out.status,0,out.stderr);
  const created=JSON.parse(out.stdout),keys=Object.keys(created);
  // The CLI decides by the record itself, not by the session id alone: without a session id, and with a session id whose
  // record is not there (or holds no prompt before this call), the request is named by the parent.
  assert.equal(created.next,nextCommand(created.repo,'main',{captured:false,issue:7}),'no record of this session: the request is named by the parent');
  // worktree-create leaves where the work started (the session and the base) in the worktree's Git directory.
  const origin=JSON.parse(fs.readFileSync(path.join(execFileSync('git',['-C',created.repo,'rev-parse','--absolute-git-dir'],{encoding:'utf8',env}).trim(),'asc-review','origin.json'),'utf8'));
  assert.deepEqual([origin.schema,origin.base,origin.issue,origin.sessionId],['asc-review-origin/v1','main',7,null]);
  assert(keys.indexOf('next')<keys.indexOf('start'),'before the long start result');
  const sid='0123abcd-next-session',project=path.join(config,'projects','-repo');
  const create=(slug,e)=>{const o=spawnSync(process.execPath,[cli,'worktree-create',r,'7','feature',slug,'main'],{encoding:'utf8',env:{...env,...e}});assert.equal(o.status,0,o.stderr);return JSON.parse(o.stdout);};
  const noFile=create('norecord',{CLAUDE_CODE_SESSION_ID:sid});
  assert.equal(noFile.next,nextCommand(noFile.repo,'main',{captured:false,issue:7}),'a session id without a record file');
  fs.mkdirSync(project,{recursive:true});
  fs.writeFileSync(path.join(project,`${sid}.jsonl`),JSON.stringify({type:'user',uuid:'u1',timestamp:new Date(Date.now()+3600e3).toISOString(),origin:{kind:'human'},message:{content:'この後に書かれた発話。作業の開始ではない。'}})+'\n');
  const later=create('later',{CLAUDE_CODE_SESSION_ID:sid});
  assert.equal(later.next,nextCommand(later.repo,'main',{captured:false,issue:7,skipped:'worktree-createより前の利用者の発話が記録に無い'}),'no prompt before worktree-create in the record');
  fs.writeFileSync(path.join(project,`${sid}.jsonl`),JSON.stringify({type:'user',uuid:'u1',timestamp:new Date(Date.now()-1000).toISOString(),origin:{kind:'human'},message:{content:'Issue #7 の最大公約数を足してください。'}})+'\n');
  const inRecord=create('recorded',{CLAUDE_CODE_SESSION_ID:sid});
  assert.equal(inRecord.next,nextCommand(inRecord.repo,'main',{captured:true,issue:7}),'the start of the work is in the record');
  assert(!/--issue|--request-file/.test(inRecord.next),inRecord.next);
 }finally{fs.rmSync(base,{recursive:true,force:true});}
});

test('a write after a cd to a glob directory that is (or holds) cwd gives the sections of its own path (#2179)',t=>{
 const opts=state(t),command="cd /r/.worktrees/*-7-gcd && cat >> src/math.mjs <<'E'\nexport const x=1;\nE\ncat > test/math.test.mjs <<'E'\nE";
 const inWorktree=hookTargets({tool_name:'Bash',cwd:'/r/.worktrees/20261209_1-7-gcd',tool_input:{command}});
 assert.deepEqual(inWorktree,{trigger:'write',paths:['src/math.mjs','test/math.test.mjs'],unknown:false},'cwd already the worktree: read relative to the globbed directory');
 assert.deepEqual(editContext({session_id:'g',cwd:'/r/.worktrees/20261209_1-7-gcd',tool_name:'Bash',tool_input:{command}},opts).sections,['precheck','method','test','implementation']);
 assert.deepEqual(hookTargets({tool_name:'Bash',cwd:'/r',tool_input:{command}}).paths,['.worktrees/*-7-gcd/src/math.mjs','.worktrees/*-7-gcd/test/math.test.mjs'],'inside cwd: as before');
 assert.equal(globbedPath('/w','/tmp/*-x','a.mjs'),null,'a glob directory outside cwd: nothing, as before');
 assert.equal(globbedPath('/w','/*/x','src/a.mjs'),null,'a glob from the root');
 assert.equal(globbedPath('/w/a','~/p/*','a.mjs'),null,'from ~');assert.equal(globbedPath('/w/a','$HOME/*','a.mjs'),null,'from a variable');
 assert.equal(globbedPath('/Users/me/p','/Users/*/o','a.mjs'),null,'an ancestor whose glob cannot name cwd');
 assert.equal(globbedPath('/r/.worktrees/a','/r/.worktrees/[!a]','x.mjs'),null,'a class that excludes cwd');
 assert.equal(globbedPath('/r/.worktrees/a','/r/.worktrees/[ab]','x.mjs'),'x.mjs');
 // A trailing slash on the globbed directory (a T2 bench trial: `cd …/.worktrees/*-8-*/ && cat >> test/port.test.mjs`).
 assert.equal(globbedPath('/r/.worktrees/2026-8-x','/r/.worktrees/*-8-*/','test/port.test.mjs'),'test/port.test.mjs');
 assert.equal(globbedPath('/r/.worktrees/2026-8-x/','/r/.worktrees/*-8-*//','test/port.test.mjs'),'test/port.test.mjs');
 assert.deepEqual(hookTargets({tool_name:'Bash',cwd:'/r/.worktrees/2026-8-x',tool_input:{command:"cd /r/.worktrees/*-8-*/ && cat >> test/port.test.mjs <<'E'\nE"}}).paths,['test/port.test.mjs']);
 assert.equal(globbedPath('/r/w/a','../../w/*','x.mjs'),'x.mjs','a relative glob directory that names cwd');
 assert.equal(globbedPath('/r/.worktrees/a','/r/.worktrees/*-x','../../../etc/a.mjs'),null,'a path out of the globbed directory');
 assert.equal(globbedPath('/r/.worktrees/a','/r/.worktrees/*-x','/abs/a.mjs'),null);
 assert.equal(globbedPath('/r/.worktrees/a','/r/.worktrees/*-x','src/*.mjs'),null,'a glob target is not static');
 assert.equal(globbedPath('/r/.worktrees/a','/r/.worktrees/b','src/a.mjs'),null,'not a glob: projectPath decides');
 assert.deepEqual(hookTargets({tool_name:'Bash',cwd:'/r/.worktrees/a',tool_input:{command:'cd /r/.worktrees/*-x && cat > .claude/settings.json <<E\nE'}}).trigger,null,'Host files stay unmatched');
});

// #2179 (C5): the Docker, logs/metrics/alerts and snapshot paragraphs of 実装と検証の実行 come only where they apply, each whole.
test('(C5) the Docker, logs and snapshot paragraphs: whole where they apply, absent where not, given where the project cannot be read',t=>{
 const {stateDir}=state(t);
 const impl=fs.readFileSync(path.join(root,'skills/asc/references/implementation.md'),'utf8');
 const para=lead=>sectionText(impl,'実装と検証の実行').split('\n\n').find(p=>p.startsWith(lead));
 const DOCKER=para('検証でDockerを使う場合は'),LOGS=para('ログ・metric・alertを'),SNAP=para('ビルド・テストにsnapshot');
 assert(DOCKER&&LOGS&&SNAP);
 const run=(sid,facts,input={})=>editContext({session_id:sid,cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs',content:'export const a=1;',...input}},{stateDir,probe:()=>facts});
 const text=r=>r.output?ctx(r.output).additionalContext:'';
 const has=(r,p)=>text(r).includes(p);
 // Absent: none of the three, and no section id of them.
 const none=run('c5-none',{docker:false,workspace:false});
 assert.deepEqual(none.sections,['precheck','method','implementation']);
 for(const p of [DOCKER,LOGS,SNAP])assert(!has(none,p));
 // Present: the whole paragraph, as written in the file.
 const docker=run('c5-docker',{docker:true,workspace:false});
 assert.deepEqual(docker.sections,['precheck','method','implementation','impl-docker']);assert(has(docker,DOCKER));assert(!has(docker,LOGS)&&!has(docker,SNAP));
 const ws=run('c5-ws',{docker:false,workspace:true});
 assert.deepEqual(ws.sections,['precheck','method','implementation','impl-workspace']);assert(has(ws,SNAP));assert(!has(ws,DOCKER)&&!has(ws,LOGS));
 const logs=run('c5-logs',{docker:false,workspace:false},{content:'import {logger} from "./logger";logger.info("x")'});
 assert.deepEqual(logs.sections,['precheck','method','implementation','impl-logs']);assert(has(logs,LOGS));
 for(const w of ['recordMetric(1)','sendAlert()','ログを出す','const metrics=1','console.log(x)','log.info(1)','slog.Info(1)'])assert(has(run('c5-w-'+w,{docker:false,workspace:false},{content:w}),LOGS),w);
 // The edit's own mention of Docker gives Docker's paragraph even in a project with no Docker file.
 assert(has(run('c5-dw',{docker:false,workspace:false},{file_path:'/w/scripts/docker-up.mjs'}),DOCKER));
 // Unreadable project (null): fail open, the project paragraphs are given; the logs paragraph still follows the text.
 const open=run('c5-null',{docker:null,workspace:null});
 assert.deepEqual(open.sections,['precheck','method','implementation','impl-docker','impl-workspace']);assert(has(open,DOCKER)&&has(open,SNAP)&&!has(open,LOGS));
 // A probe that throws is an unreadable project too; an unreadable edit text gives the logs paragraph.
 const boom=editContext({session_id:'c5-boom',cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs'}},{stateDir,probe:()=>{throw new Error('x');}});
 assert.deepEqual(boom.sections,['precheck','method','implementation','impl-docker','impl-logs','impl-workspace']);
 // Each is its own section: a later edit that names logs still gets the logs paragraph after the general section was given.
 const again=editContext({session_id:'c5-none',cwd:'/w',tool_name:'Edit',tool_input:{file_path:'/w/src/b.mjs',new_string:'logger.warn(1)'}},{stateDir,probe:()=>({docker:false,workspace:false})});
 assert.deepEqual(again.sections,['impl-logs']);assert(has(again,LOGS));
 assert.equal(run('c5-none',{docker:false,workspace:false}).output,'','the logs paragraph once');
 // Documents only: none of them.
 assert.equal(editContext({session_id:'c5-doc',cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/docs/a.md',content:'logger docker'}},{stateDir,probe:()=>({docker:true,workspace:true})}).sections.some(id=>id.startsWith('impl-')),false);
});

test('(C5) the project probe reads Docker and workspace files of the real directory; an unreadable one gives null',t=>{
 const base=tempDir('asc-c5-probe-');t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const make=(name,files)=>{const d=path.join(base,name);fs.mkdirSync(d,{recursive:true});for(const [f,c] of Object.entries(files)){fs.mkdirSync(path.dirname(path.join(d,f)),{recursive:true});fs.writeFileSync(path.join(d,f),c);}return d;};
 const sections=(cwd,sid)=>editContext({session_id:sid,cwd,tool_name:'Write',tool_input:{file_path:path.join(cwd,'src/a.mjs'),content:'x'}},{stateDir:path.join(base,'state-'+sid)}).sections;
 assert.deepEqual(sections(make('plain',{'package.json':'{"name":"a"}','src/a.mjs':'','Makefile':'test:\n\tnode --test\n'}),'p1'),['precheck','method','implementation']);
 // Docker run by an npm script or make has no file of its own (review of #2179).
 assert(sections(make('d5',{'package.json':'{"scripts":{"up":"docker run x"}}'}),'p11').includes('impl-docker'),'package.json script');
 assert(sections(make('d6',{'Makefile':'up:\n\tdocker compose up\n'}),'p12').includes('impl-docker'),'Makefile');
 assert(sections(make('w4',{'pnpm-lock.yaml':''}),'p13').includes('impl-workspace'),'a pnpm project');
 assert(sections(make('w5',{'Cargo.toml':'[workspace]\nmembers=[]'}),'p14').includes('impl-workspace'),'a Cargo workspace');
 assert(sections(make('d1',{'Dockerfile':''}),'p2').includes('impl-docker'));
 assert(sections(make('d2',{'compose.yaml':''}),'p3').includes('impl-docker'));
 assert(sections(make('d3',{'.devcontainer/devcontainer.json':'{}'}),'p4').includes('impl-docker'));
 assert(sections(make('d4',{'services/api/Dockerfile':''}),'p5').includes('impl-docker'),'one level down');
 assert(sections(make('w1',{'pnpm-workspace.yaml':''}),'p6').includes('impl-workspace'));
 assert(sections(make('w2',{'package.json':'{"workspaces":["a"]}'}),'p7').includes('impl-workspace'));
 assert(sections(make('w3',{'package.json':'{ broken'}),'p8').includes('impl-workspace'),'package.json that cannot be read: fail open');
 assert.deepEqual(sections(path.join(base,'missing'),'p9'),['precheck','method','implementation','impl-docker','impl-workspace'],'a directory that cannot be read: fail open');
 assert(sections('relative/dir','p10').includes('impl-docker'),'a cwd that is not absolute: fail open');
});

test('(C5) current project facts are probed once per needed call, never loaded or saved as session cache',t=>{
 const {stateDir}=state(t);let calls=0;
 const probe=()=>{calls++;return {docker:false,workspace:false};};
 const edit=(sid,agent,file='/w/src/a.mjs')=>rawEditContext({session_id:sid,...(agent?{agent_id:agent}:{}),cwd:'/w',tool_name:'Write',tool_input:{file_path:file,content:'x'}},{stateDir,probe});
 edit('f1');edit('f1',undefined,'/w/src/b.mjs');edit('f1',undefined,'/w/src/c.mjs');
 assert.equal(calls,3,'one current observation per needed call');
 edit('f1','sub');assert.equal(calls,4);
 assert.equal(fs.readdirSync(stateDir).filter(f=>f.endsWith('.facts')).length,0);
 const unreadable=edit('f2');assert(unreadable.sections.includes('implementation'));
 const before=calls;editContext({session_id:'f3',cwd:'/w',tool_name:'Bash',tool_input:{command:'git commit -m x'}},{stateDir,probe});assert.equal(calls,before);
});

// #2179 C5: unreadable project state is unknown (given), never none. Current input edits
// identify relevant configuration before it is written; logs words allow spaces around the dot.
test('(C5) unknown is not none: unexplored directories, oversized package.json or Makefile, and a spaced console . log',t=>{
 const base=tempDir('asc-c5-unknown-');t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const make=(name,files)=>{const d=path.join(base,name);fs.mkdirSync(d,{recursive:true});for(const [f,c] of Object.entries(files)){fs.mkdirSync(path.dirname(path.join(d,f)),{recursive:true});fs.writeFileSync(path.join(d,f),c);}return d;};
 const sections=(cwd,sid)=>editContext({session_id:sid,cwd,tool_name:'Write',tool_input:{file_path:path.join(cwd,'src/a.mjs'),content:'x'}},{stateDir:path.join(base,'state-'+sid)}).sections;
 const many={};for(let i=0;i<61;i++)many[`d${String(i).padStart(2,'0')}/x.txt`]='';
 assert(sections(make('many',many),'u1').includes('impl-docker'),'more than 60 directories: not all looked at');
 assert(!sections(make('few',{'a/x.txt':''}),'u2').includes('impl-docker'),'all looked at: none');
 const big=JSON.stringify({scripts:{x:'y'.repeat(300000)}});
 const bigPkg=sections(make('big',{'package.json':big}),'u3');
 assert(bigPkg.includes('impl-docker')&&bigPkg.includes('impl-workspace'),'package.json too large: both unknown');
 assert(sections(make('bigm',{'Makefile':'x'.repeat(300000)}),'u4').includes('impl-docker'),'Makefile too large');
 const found=sections(make('foundbig',{'Dockerfile':'','package.json':big}),'u5');
 assert(found.includes('impl-docker'));
 if(process.getuid?.()!==0){const d=make('locked',{'a/x.txt':'','b/x.txt':''});fs.chmodSync(path.join(d,'a'),0);let got;try{got=sections(d,'u6');}finally{fs.chmodSync(path.join(d,'a'),0o755);}assert(got.includes('impl-docker'),'an unreadable directory (only unreadability, no Dockerfile)');assert.equal(fs.readdirSync(path.join(base,'state-u6')).some(f=>f.endsWith('.facts')),false,'current unknown is not persisted');const ok=make('lockedfound',{'a/x.txt':'','b/Dockerfile':''});fs.chmodSync(path.join(ok,'a'),0);let kept;try{kept=sections(ok,'u7');}finally{fs.chmodSync(path.join(ok,'a'),0o755);}assert(kept.includes('impl-docker'),'detected true is kept');assert.equal(fs.readdirSync(path.join(base,'state-u7')).some(f=>f.endsWith('.facts')),false,'current positive is not persisted');}
 // The current input identifies a relevant configuration file before it exists.
 const {stateDir,probe}=state(t);
 const w=(sid,file,content='x')=>editContext({session_id:sid,cwd:'/w',tool_name:'Write',tool_input:{file_path:`/w/${file}`,content}},{stateDir,probe});
 assert.deepEqual(w('i1','src/a.mjs').sections,['precheck','method','implementation']);
 assert(w('i1','pnpm-workspace.yaml','packages: []').sections.includes('impl-workspace'),'the edit that writes it');
 assert.equal(fs.readdirSync(stateDir).some(f=>f.endsWith('.facts')),false,'no persisted facts');
 assert(w('i2','src/a.mjs').sections&&true);
 w('i2','Dockerfile','FROM node');w('i2','package.json','{"workspaces":["a"]}');
 assert.equal(fs.readdirSync(stateDir).some(f=>f.endsWith('.facts')),false);
 // An ordinary edit uses the current negative observation.
 assert.equal(w('i3','src/a.mjs').sections.includes('impl-docker'),false);
 // The logs words with spaces or a line break around the dot, and an edit that is not about logs.
 const logs=(sid,content)=>(editContext({session_id:sid,cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs',content}},{stateDir,probe}).sections??[]).includes('impl-logs');
 assert(logs('l1','console.log(1)'));assert(logs('l2','console . log(1)'));assert(logs('l3','console\n  .log(1)'));assert(logs('l4','log . info(1)'));
 assert.equal(logs('l5','export const a=1;'),false);
});
// #2179 (v0.5.408 bench): 6 of 20 parents on macOS ran `sed -i 's/…/…/' file`, which BSD sed fails. A note only (never a
// decision: GNU sed on the PATH takes that form), once per session, and only on darwin.
test('bsdSedGuidance: a bare sed -i with a script on darwin gets one note; the right forms, gsed and linux get none',t=>{
 const stateDir=tempDir('asc-bsd-sed-');t.after(()=>fs.rmSync(stateDir,{recursive:true,force:true}));
 const call=(command,sid='s')=>({session_id:sid,cwd:'/w',tool_name:'Bash',tool_input:{command}});
 const note=(command,platform='darwin')=>bsdSedGuidance(call(command),{platform});
 for(const c of ["sed -i 's/a/b/' src/a.mjs","sed -i s/a/b/g src/a.mjs","/usr/bin/sed -i 's|a|b|' x.txt","sed -E -i 's/a+/b/' x","git add -A && sed -i '/^x/d' a.txt","sed -i'' 's/a/b/' a.txt","sed -i 's,a,b,' a.txt"])
  assert.match(note(c),/^ASCの案内：macOS標準のsedは`sed -i '' …`の形（裸の`-i`は次の引数を拡張子として読み、失敗する）。Editツールで直すか、実行後に差分を確かめる。$/,c);
 // The right forms on BSD: an empty suffix, a joined suffix, a suffix word, and -i -e (BSD runs it, with a `-e` backup file).
 for(const c of ["sed -i '' 's/a/b/' x","sed -i \"\" 's/a/b/' x",'sed -i.bak s/a/b/ x',"sed -i bak 's/a/b/' x","sed -i -e 's/a/b/' x","sed -i -e's/a/b/' x","sed -n 's/a/b/p' x","sed 's/a/b/' x","sed -i -f script.sed x","sed -i .orig 's/a/b/' x","sed -i -- 's/a/b/' x","gsed -i 's/a/b/' x","echo sed -i s/a/b/ x","grep -n 'sed -i' x"])
  assert.equal(note(c),'',c);
 for(const platform of ['linux','win32'])assert.equal(note("sed -i 's/a/b/' x",platform),'',platform);
 assert.equal(bsdSedGuidance({tool_name:'Edit',tool_input:{command:"sed -i 's/a/b/' x"}},{platform:'darwin'}),'');
 // Through the hook: no permission decision, once per session.
 const o={stateDir,platform:'darwin',decision:{env:{}}};
 const out=c=>{const r=preToolUse(call(c,'p1'),o);return r?JSON.parse(r).hookSpecificOutput:{};};
 const first=out("sed -i 's/a/b/' /tmp/x.txt");
 assert.equal(first.permissionDecision,undefined);assert.match(first.additionalContext??'',/macOS標準のsed/);
 assert.doesNotMatch(out("sed -i 's/c/d/' /tmp/x.txt").additionalContext??'',/macOS標準のsed/,'once per session');
 assert.doesNotMatch(JSON.parse(preToolUse(call("sed -i 's/a/b/' /tmp/x.txt",'p2'),{...o,platform:'linux'})||'{"hookSpecificOutput":{}}').hookSpecificOutput.additionalContext??'',/macOS標準のsed/,'not on linux');
});

// #2179 (stabilization): the step after the edit is said where the parent chooses it, once, by the hook.
test('the first read or write in a worktree this session made gets the one next command, once; other calls and other worktrees get nothing',t=>{
 const root=tempDir('asc-review-next-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const gitDir=path.join(root,'gitdir'),top=path.join(root,'wt'),state=path.join(root,'state');
 fs.mkdirSync(path.join(gitDir,'asc-review'),{recursive:true});fs.mkdirSync(top);
 fs.writeFileSync(path.join(gitDir,'asc-review','origin.json'),JSON.stringify({schema:'asc-review-origin/v1',sessionId:'sess-0001',createdAt:1,base:'main'}));
 let asked=0;const git=()=>{asked++;return {status:0,stdout:`${gitDir}\n${top}\n`};};
 const transcript=path.join(root,'notice.jsonl');fs.writeFileSync(transcript,'');let noticeCall=0;
 const call=(input,sid='sess-0001',captured=true)=>{const id=`note-${++noticeCall}`,full={session_id:sid,cwd:top,...input,tool_use_id:id,transcript_path:transcript};const text=reviewNextGuidance(full,{git,packageRoot:'/pkg',platform:'linux',captured,once:onceGiven(full,state)});if(text)fs.appendFileSync(transcript,JSON.stringify({type:'attachment',attachment:{type:'hook_additional_context',toolUseID:id,content:[text]}})+'\n');return text;};
 // (CodeRabbit 5th on cddaf73c3) A temp directory with a space (TMPDIR=/tmp/asc space) is quoted as commitChain quotes it.
 const q=shellArg;
 // A test run alone and a call that already runs review-run get nothing (and ask Git nothing, or leave the note unused).
 // (#2179 x2179h: a read of code gets it, before the write: see the test of the read below.)
 assert.equal(call({tool_name:'Bash',tool_input:{command:'npm test 2>&1 | tail -5'}}),'');assert.equal(asked,0);
 // (independent review L2) Commands that only look like writes do not use up the note: a patch option, a redirect to the null device.
 for(const command of ['git diff --patch HEAD~1',`git -C ${q(top)} status --short > ${os.devNull} 2>&1`])assert.equal(call({tool_name:'Bash',tool_input:{command}}),'',command);
 assert.equal(asked,0);
 assert.equal(call({tool_name:'Bash',tool_input:{command:`cat > src/a.mjs <<'E'\nx\nE\nnode /pkg/bin/asc-v05.mjs review-run ${q(top)} --pre-commit && git -C ${q(top)} add -A && git -C ${q(top)} commit -F /tmp/m.txt && node /pkg/bin/asc-v05.mjs review-run ${q(top)}`}}),'');
 // Another session's worktree: nothing.
 assert.equal(call({tool_name:'Bash',tool_input:{command:"cat > src/a.mjs <<'E'\nx\nE"}},'sess-9999'),'');
 // The first write: the one command, with the test inside it.
 const note=call({tool_name:'Bash',tool_input:{command:"cat > src/a.mjs <<'E'\nx\nE"}});
 assert.equal(note,`ASCの案内：このworktreeの編集は、同じBashの末尾に続けて（Edit等で編集したなら次の1回のBashで）commitと独立レビューまで行う（利用者がcommitを禁じていれば実行せず報告する）: node /pkg/bin/asc-v05.mjs review-run ${q(top)} --pre-commit && git -C ${q(top)} add -A && git -C ${q(top)} commit -F '<commit messageのfile（worktreeの外）>' && node /pkg/bin/asc-v05.mjs review-run ${q(top)}（この命令と同じBashに\`cd\`と変数の代入（\`W=…;\`）を入れず、示した絶対pathのまま書く（\`cd\`の後の\`git commit\`と代入した変数を使う命令は、Claude Codeが確認を求め、headlessでは拒否する）。test→git commit（このworktreeの変更）→レビューの順に走り、testが落ちればcommitせず落ちたtestを示す。testを先に別のBashで走らせない）`);
 // (CodeRabbit 5th on cddaf73c3) Where the conversation's record cannot give the request, the same branch as
 // worktree-create's next: the request file in both calls, and the Issue in its place.
 const state2=path.join(root,'state2'),uncaptured={session_id:'sess-0001',cwd:top,tool_name:'Bash',tool_input:{command:"cat > src/a.mjs <<'E'\nx\nE"}};
 const without=reviewNextGuidance(uncaptured,{git,packageRoot:'/pkg',platform:'linux',captured:false,once:onceGiven(uncaptured,state2)});
 assert(without.includes(`review-run ${q(top)} --request-file '<原文の絶対path>' --pre-commit && git -C ${q(top)} add -A && git -C ${q(top)} commit -F '<commit messageのfile（worktreeの外）>' && node /pkg/bin/asc-v05.mjs review-run ${q(top)} --request-file '<原文の絶対path>'（`),without);
 assert.match(without,/会話の記録から依頼の原文を取り込めない（会話の記録が無いか、直前の発話をこの作業の依頼と決められない）。.*代わりに--issue <N>）$/,without);
 // Once: the next write, by Bash or by the Edit tool, gets nothing, and Git is not asked again.
 const before=asked;
 assert.equal(call({tool_name:'Edit',tool_input:{file_path:path.join(top,'src','a.mjs')}}),'');assert.equal(call({tool_name:'Bash',tool_input:{command:'echo x >> src/a.mjs'}}),'');assert.equal(asked,before);
 // A Bash write after an absolute `cd` into the worktree, run from elsewhere, is looked up in the worktree.
 const seen=[];const gitAt=cwd=>{seen.push(cwd);return git();};
 const fromMain={session_id:'sess-0001',cwd:root,tool_name:'Bash',tool_input:{command:`cd ${q(top)} && cat > src/c.mjs <<'E'\nx\nE`}};
 const other2=tempDir('asc-review-next-state-');t.after(()=>fs.rmSync(other2,{recursive:true,force:true}));
 assert.match(reviewNextGuidance(fromMain,{git:gitAt,packageRoot:'/pkg',platform:'linux',once:onceGiven(fromMain,other2)}),/^ASCの案内：このworktreeの編集は/);
 assert.deepEqual(seen,[top],'src/ is not there yet: Git is asked from the worktree');
 // The Edit tool's first write gets it too; a directory that is not a repository gets nothing.
 const other=tempDir('asc-review-next-state-');t.after(()=>fs.rmSync(other,{recursive:true,force:true}));
 const edit={session_id:'sess-0001',cwd:root,tool_name:'Write',tool_input:{file_path:path.join(top,'src','b.mjs')}};
 assert.match(reviewNextGuidance(edit,{git,packageRoot:'/pkg',platform:'linux',once:onceGiven(edit,other)}),/^ASCの案内：このworktreeの編集は、同じBashの末尾に続けて/,'the Write tool from outside: no cd of its own first (#2326: the chain names the worktree with git -C)');
 // (CodeRabbit on 16956f325) A Write into a directory that is not there yet: Git is asked from the nearest one that is,
 // as for a Bash write (git -C on a missing directory fails and the note was lost).
 const other3=tempDir('asc-review-next-state-');t.after(()=>fs.rmSync(other3,{recursive:true,force:true}));
 const deep={session_id:'sess-0001',cwd:root,tool_name:'Write',tool_input:{file_path:path.join(top,'src','new','b.mjs')}};
 seen.length=0;
 assert.match(reviewNextGuidance(deep,{git:gitAt,packageRoot:'/pkg',platform:'linux',once:onceGiven(deep,other3)}),/^ASCの案内：このworktreeの編集は/);
 assert.deepEqual(seen,[top],'src/new/ is not there yet: Git is asked from the worktree');
 const none={...edit,session_id:'sess-0002'};
 assert.equal(reviewNextGuidance(none,{git:()=>({status:128,stdout:''}),once:onceGiven(none,other)}),'');
});

// #2179 (x2179h): the guidance of "before the change" comes with the first Bash read of code in this session's worktree,
// not with the first write's result (x2179fix: 4 of 4 parents had split the turn by then), and is not given again there.
test('a read in this session\'s worktree gives the review-run --pre-commit chain note and the money section; the first write repeats neither',()=>{
 const root=tempDir('asc-read-first-');
 try{
  const repo=path.join(root,'repo');fs.mkdirSync(path.join(repo,'src'),{recursive:true});
  // (CodeRabbit 5th on cddaf73c3) The user's Git configuration is not inherited (commit.gpgsign=true without a signer
  // stopped the fixture's commit): the same isolation as the start fixture above.
  const env={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_'))),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:os.devNull};
  const g=(...a)=>{const r=spawnSync('git',['-c','commit.gpgsign=false','-c','core.hooksPath='+os.devNull,'-C',repo,...a],{encoding:'utf8',env});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
  g('init','-q','-b','main');g('config','user.email','t@example.com');g('config','user.name','t');
  fs.writeFileSync(path.join(repo,'src/tax.mjs'),'export const taxOf=a=>Math.round(a*0.1);\n');g('add','.');g('commit','-qm','base');
  const wt=path.join(repo,'.worktrees','20261215_000000-12-x');g('worktree','add','-q','-b','fix/12-x',wt);
  const gitDir=spawnSync('git',['-C',wt,'rev-parse','--absolute-git-dir'],{encoding:'utf8',env}).stdout.trim();
  fs.mkdirSync(path.join(gitDir,'asc-review'),{recursive:true});
  fs.writeFileSync(path.join(gitDir,'asc-review','origin.json'),JSON.stringify({schema:'asc-review-origin/v1',sessionId:'s-read',createdAt:Date.now(),base:'main'}));
  const stateDir=path.join(root,'state');
  const call=command=>{const out=preToolUse({session_id:'s-read',cwd:repo,tool_name:'Bash',tool_input:{command}},{stateDir,platform:'darwin'});return out?JSON.parse(out).hookSpecificOutput.additionalContext:'';};
  const read=call(`cd ${shellArg(wt)} && cat src/tax.mjs`);
  // No record of this session's prompts here: the request file is in both calls (CodeRabbit 5th on cddaf73c3).
  // The fixture's base declares no testCommand: the chain carries the --test-command placeholder (PR #2313 part-02 L1).
  const rr=`review-run ${shellArg(wt)} --request-file '<原文の絶対path>' --test-command '<testの命令>'`;
  assert(read.includes(`: node `)&&!read.includes(`: cd ${shellArg(wt)} && `)&&read.includes(` ${rr} --pre-commit && git -C ${shellArg(wt)} add -A && git -C ${shellArg(wt)} commit -F '<commit messageのfile（worktreeの外）>' && node `)&&read.includes(` ${rr}（この命令と同じBashに\`cd\`と変数の代入（\`W=…;\`）を入れず、示した絶対pathのまま書く（\`cd\`の後の\`git commit\`と代入した変数を使う命令は、Claude Codeが確認を求め、headlessでは拒否する）。test→git commit（このworktreeの変更）→レビューの順に走り、testが落ちればcommitせず`)&&!read.includes('外にある'),read);
  assert.match(read,/金額を計算するとき/,'the money section comes with the read');
  assert.match(read,/sed -i ''/,'on macOS the sed note comes before the first write');
  const write=call(`cd ${shellArg(wt)} && cat > src/tax.mjs <<'E'\nexport const taxOf=a=>Math.floor(a*0.1);\nE\nsed -i s/a/b/ src/tax.mjs`);
  assert(!write.includes('review-run'),write);assert(!write.includes('金額を計算するとき'),write);assert(!write.includes("sed -i ''"),write);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

// #2179 (x2179i): the chain's commit is the Host's `git commit`, read as a commit message (the writing brief comes with it).
test('the chain of review-run --pre-commit and git -C commit writes a commit message (the writing brief comes with it)',()=>{
 assert.deepEqual(readCommand("node /pkg/bin/asc-v05.mjs review-run /w --pre-commit && git -C /w add -A && git -C /w commit -F /tmp/m.txt && node /pkg/bin/asc-v05.mjs review-run /w").texts,['commit']);
 assert.deepEqual(readCommand("node /pkg/bin/asc-v05.mjs review-run /w --pre-commit").texts,[]);
 assert.deepEqual(readCommand('node /pkg/bin/asc-v05.mjs review-run /w').texts,[]);
 // #2326: review-run itself never commits (no --commit-message-file): only the Host's git commit is a commit message.
 assert.deepEqual(readCommand('node /pkg/bin/asc-v05.mjs review-run /w --commit-message-file /tmp/m.txt').texts,[]);
});

// #2326: a subagent's shell returns to its start directory at every Bash call; the chain names the worktree in each git
// (`git -C <wt>`), so a subagent gets the same note as the parent: the chain, with no `cd` before it.
test('#2326: in a subagent the note after the first write is the same chain (git -C, no cd), not another form',t=>{
 const root=tempDir('asc-review-next-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const gitDir=path.join(root,'gitdir'),top=path.join(root,'wt'),state=path.join(root,'state'),state2=path.join(root,'state2');
 fs.mkdirSync(path.join(gitDir,'asc-review'),{recursive:true});fs.mkdirSync(top);
 fs.writeFileSync(path.join(gitDir,'asc-review','origin.json'),JSON.stringify({schema:'asc-review-origin/v1',sessionId:'sess-0001',createdAt:1,base:'main'}));
 const git=()=>({status:0,stdout:`${gitDir}\n${top}\n`});
 const input={session_id:'sess-0001',agent_id:'agent-1',cwd:root,tool_name:'Write',tool_input:{file_path:path.join(top,'src','b.mjs')}};
 const note=reviewNextGuidance(input,{git,packageRoot:'/pkg',platform:'linux',captured:true,testDeclared:true,once:onceGiven(input,state)});
 const q=shellArg(top);
 assert(note.includes(`: node /pkg/bin/asc-v05.mjs review-run ${q} --pre-commit && git -C ${q} add -A && git -C ${q} commit -F '<commit messageのfile（worktreeの外）>' && node /pkg/bin/asc-v05.mjs review-run ${q}（`),note);
 assert(!note.includes('外にある')&&!note.includes('--commit-message-file'),note);
 const parent={...input,agent_id:undefined};
 assert.equal(reviewNextGuidance(parent,{git,packageRoot:'/pkg',platform:'linux',captured:true,testDeclared:true,once:onceGiven(parent,state2)}),note,'the parent gets the same note');
});

// #2313 (real Host, headless, 4 of 4): Claude Code refused `cd <wt> && … git commit` (its own check of a version-control
// command after cd). The note's chain has no cd; #2326: nor a cd of its own first, wherever the shell ends (each git of
// the chain names the worktree with -C).
test('#2313, #2326: the next-command note has no cd in its chain and names no cd of its own, wherever the shell ends',t=>{
 const root=tempDir('asc-review-next-cd-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const gitDir=path.join(root,'gitdir'),wts=path.join(root,'repo','.worktrees'),top=path.join(wts,'20261215_000000-7-gcd'),main=path.join(root,'repo');
 fs.mkdirSync(path.join(gitDir,'asc-review'),{recursive:true});fs.mkdirSync(path.join(top,'src'),{recursive:true});
 fs.writeFileSync(path.join(gitDir,'asc-review','origin.json'),JSON.stringify({schema:'asc-review-origin/v1',sessionId:'s1',createdAt:1,base:'main'}));
 const git=()=>({status:0,stdout:`${gitDir}\n${top}\n`});
 const note=(cwd,input)=>{const full={session_id:'s1',cwd,...input},st=tempDir('asc-review-next-cd-state-');t.after(()=>fs.rmSync(st,{recursive:true,force:true}));return reviewNextGuidance(full,{git,packageRoot:'/pkg',platform:'linux',captured:true,once:onceGiven(full,st)});};
 const write={tool_name:'Bash',tool_input:{command:"cat > src/a.mjs <<'E'\nx\nE"}};
 const MOVE=`このshellはこのworktreeの外にある。編集の前に、先に\`cd ${shellArg(top)}\`だけを単独のBashで実行する`;
 const rows=[
  ['inside: the worktree',top,write,false],
  ['inside: a subdirectory',path.join(top,'src'),write,false],
  ['outside, moved by the call\'s own cd',main,{tool_name:'Bash',tool_input:{command:`cd ${shellArg(top)} && cat src/a.mjs`}},false],
  ['outside, moved by a glob cd that names the worktree',main,{tool_name:'Bash',tool_input:{command:`cd ${main}/.worktrees/*-7-gcd && cat src/a.mjs`}},false],
  ['outside, the Edit tool',main,{tool_name:'Edit',tool_input:{file_path:path.join(top,'src','a.mjs')}},true],
  ['outside, a write by absolute path',main,{tool_name:'Bash',tool_input:{command:`cat > ${shellArg(path.join(top,'src','a.mjs'))} <<'E'\nx\nE`}},true],
  ['outside, a cd elsewhere after the move',main,{tool_name:'Bash',tool_input:{command:`cd ${shellArg(top)} && cat src/a.mjs; cd /`}},true],
 ];
 for(const [name,cwd,input,outside] of rows){
  const n=note(cwd,input);
  assert.match(n,/^ASCの案内：/,name);
  assert(!n.includes(MOVE)&&!n.includes('外にある'),`${name}${outside?' (outside)':''}: ${n}`);
  const chain=n.slice(n.indexOf('node /pkg/bin/asc-v05.mjs review-run'));
  assert(!/(?:^|&& )cd /.test(chain.slice(0,chain.indexOf('（'))),`${name}: no cd in the chain: ${n}`);
  assert.match(n,/この命令と同じBashに`cd`と変数の代入（`W=…;`）を入れず/,name);
 }
});

// (PR #2313 initial review part-02 L1) The hook's note gives the chain as worktree-create's next does: with the
// --test-command placeholder where the base (origin.json's) declares no testCommand, without it where it does.
test('#2313: the next-command note gives the --test-command placeholder only where the base declares no testCommand',t=>{
 const root=tempDir('asc-note-test-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 // (CodeRabbit on 3fc827db8) The user's Git configuration and hooks are not inherited, and each call must succeed.
 const gitEnv={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_'))),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:os.devNull};
 const run=(...a)=>{const r=spawnSync('git',['-c','commit.gpgsign=false','-c','core.hooksPath='+os.devNull,'-C',root,...a],{encoding:'utf8',env:gitEnv});assert.equal(r.status,0,r.stderr);return r;};
 run('init','-q','-b','main');run('config','user.email','t@example.com');run('config','user.name','t');
 fs.writeFileSync(path.join(root,'README.md'),'# r\n');run('add','.');run('commit','-qm','base');
 const gitDir=run('rev-parse','--absolute-git-dir').stdout.trim(),top=fs.realpathSync(root);
 fs.mkdirSync(path.join(gitDir,'asc-review'),{recursive:true});
 fs.writeFileSync(path.join(gitDir,'asc-review','origin.json'),JSON.stringify({schema:'asc-review-origin/v1',sessionId:'s1',createdAt:1,base:'main'}));
 const note=()=>{const full={session_id:'s1',cwd:top,tool_name:'Edit',tool_input:{file_path:path.join(top,'README.md')}},st=tempDir('asc-note-test-state-');t.after(()=>fs.rmSync(st,{recursive:true,force:true}));return reviewNextGuidance(full,{packageRoot:'/pkg',platform:'linux',captured:true,once:onceGiven(full,st)});};
 const without=note();
 assert(without.includes(`review-run ${shellArg(top,'linux')} --test-command '<testの命令>' --pre-commit && git -C ${shellArg(top,'linux')} add -A && git -C ${shellArg(top,'linux')} commit -F '<commit messageのfile（worktreeの外）>' && node ${shellArg(ascCli('/pkg'),'linux')} review-run ${shellArg(top,'linux')} --test-command '<testの命令>'（`),without);
 assert.match(without,/testCommandが無いので、<testの命令>はこのprojectのtestの命令/);
 fs.mkdirSync(path.join(root,'.agent-skill-chain'));fs.writeFileSync(path.join(root,'.agent-skill-chain','light-path.json'),JSON.stringify({testCommand:['npm','test']}));
 run('add','.');run('commit','-qm','declare');
 const declared=note();
 assert(!declared.includes('--test-command')&&!declared.includes('<testの命令>'),declared);
});

// #2313: worktree-create's next names --test-command in the chain when the base declares no testCommand (review-run would
// stop for it after the edit); not when it does, and not when the base cannot be read.
test('#2313: nextCommand gives the --test-command placeholder only where the base declares no testCommand',t=>{
 const root=tempDir('asc-next-test-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 // (CodeRabbit on 3fc827db8) The user's Git configuration and hooks are not inherited, and each call must succeed.
 const gitEnv={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_'))),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:os.devNull};
 const run=(...a)=>{const r=spawnSync('git',['-c','commit.gpgsign=false','-c','core.hooksPath='+os.devNull,'-C',root,...a],{encoding:'utf8',env:gitEnv});assert.equal(r.status,0,r.stderr);return r;};
 run('init','-q','-b','main');run('config','user.email','t@example.com');run('config','user.name','t');
 fs.writeFileSync(path.join(root,'README.md'),'# r\n');run('add','.');run('commit','-qm','base');
 const without=nextCommand(root,'main',{packageRoot:'/pkg',platform:'linux',captured:true});
 assert(without.includes(`review-run ${shellArg(root,'linux')} --test-command '<testの命令>' --pre-commit && git -C ${shellArg(root,'linux')} add -A && git -C ${shellArg(root,'linux')} commit -F '<commit messageのfile（worktreeの外）>' && node ${shellArg(ascCli('/pkg'),'linux')} review-run ${shellArg(root,'linux')} --test-command '<testの命令>'（`),without);
 assert.match(without,/testCommandが無いので、<testの命令>はこのprojectのtestの命令/);
 fs.mkdirSync(path.join(root,'.agent-skill-chain'));fs.writeFileSync(path.join(root,'.agent-skill-chain','light-path.json'),JSON.stringify({testCommand:['npm','test']}));
 run('add','.');run('commit','-qm','declare');
 const declared=nextCommand(root,'main',{packageRoot:'/pkg',platform:'linux',captured:true});
 assert(!declared.includes('--test-command'),declared);
 assert(!nextCommand('/no/such/repo','main',{packageRoot:'/pkg',platform:'linux',captured:true}).includes('--test-command'),'the base cannot be read: nothing added');
});

test('ordinary guidance survives EACCES, EIO and unsafe state-directory failures without claiming delivery',t=>{
 for(const code of ['EACCES','EIO']){
  const {stateDir}=state(t),link=fs.linkSync,input={session_id:`io-${code}`,cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs'}};
  fs.linkSync=()=>{const error=new Error('record unavailable');error.code=code;throw error;};
  try{for(let n=0;n<2;n++){const output=rawEditContext({...input,tool_use_id:`call-${n}`},{stateDir,probe:NO_FACTS});assert.ok(output.sections.includes('precheck'));assert.match(ctx(output.output).additionalContext,/変更前の確認/);}}
  finally{fs.linkSync=link;}
  assert.equal(fs.existsSync(stateDir)&&fs.readdirSync(stateDir).some(name=>name.endsWith('.precheck')),false);
 }
 const {dir}=state(t),blocked=path.join(dir,'blocked');fs.writeFileSync(blocked,'user-owned');
 for(let n=0;n<2;n++)assert.match(ctx(rawEditContext({session_id:'blocked',tool_use_id:`c-${n}`,cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs'}},{stateDir:blocked,probe:NO_FACTS}).output).additionalContext,/変更前の確認/);
 assert.equal(fs.readFileSync(blocked,'utf8'),'user-owned');
});

test('ordinary text is displayed if publication completed before cleanup reports EIO',t=>{
 const {stateDir}=state(t),unlink=fs.unlinkSync;let failed=false;
 fs.unlinkSync=target=>{if(String(target).endsWith('.precheck.notice-lock')&&!failed){failed=true;const error=new Error('cleanup unavailable');error.code='EIO';throw error;}return unlink(target);};
 try{
  const output=rawEditContext({session_id:'cleanup-failure',tool_use_id:'current',cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs'}},{stateDir,probe:NO_FACTS});
  assert.equal(failed,true);assert.ok(output.sections.includes('precheck'));
  const marker=path.join(stateDir,fs.readdirSync(stateDir).find(name=>name.endsWith('.precheck')));
  assert.equal(JSON.parse(fs.readFileSync(marker,'utf8')).pending,'current','publication is pending, never presumed delivered');
 }finally{fs.unlinkSync=unlink;}
});


test('untrusted notice directory keeps preexisting notification generations byte-identical',t=>{
 const {dir}=state(t),real=path.join(dir,'real-records'),link=path.join(dir,'linked-records'),transcript=path.join(dir,'empty.jsonl');fs.writeFileSync(transcript,'');
 const input={session_id:'untrusted-records',tool_use_id:'old',cwd:'/w',transcript_path:transcript,tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs'}};
 rawEditContext(input,{stateDir:real,probe:NO_FACTS});fs.symlinkSync(real,link);
 const before=new Map(fs.readdirSync(real).map(name=>[name,fs.readFileSync(path.join(real,name),'utf8')]));
 const result=rawEditContext({...input,tool_use_id:'new'},{stateDir:link,probe:NO_FACTS});
 assert.match(ctx(result.output).additionalContext,/変更前の確認/);
 assert.deepEqual(new Map(fs.readdirSync(real).map(name=>[name,fs.readFileSync(path.join(real,name),'utf8')])),before,'no lock, proof, retirement or publication through an untrusted directory');
});

test('ordinary payload publication and own lock release failures cannot suppress its text',t=>{
 const {stateDir}=state(t),link=fs.linkSync,unlink=fs.unlinkSync;
 fs.linkSync=(from,target)=>{if(String(target).endsWith('.precheck')){const error=new Error('payload publication failed');error.code='EIO';throw error;}return link(from,target);};
 fs.unlinkSync=target=>{if(String(target).endsWith('.precheck.notice-lock')){const error=new Error('own lock release failed');error.code='EIO';throw error;}return unlink(target);};
 try{const output=rawEditContext({session_id:'double-failure',tool_use_id:'current',cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs'}},{stateDir,probe:NO_FACTS});assert.ok(output.sections.includes('precheck'));}
 finally{fs.linkSync=link;fs.unlinkSync=unlink;}
});

test('unsuitable storage does not contribute negative facts over the current positive probe',t=>{
 const {dir}=state(t),real=path.join(dir,'facts-records'),linked=path.join(dir,'untrusted-facts');
 const input={session_id:'fresh-facts',tool_use_id:'old',cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs'}};
 rawEditContext(input,{stateDir:real,probe:NO_FACTS});fs.symlinkSync(real,linked);
 const before=new Map(fs.readdirSync(real).map(name=>[name,fs.readFileSync(path.join(real,name),'utf8')]));
 let calls=0,untrustedReads=0;const read=fs.readFileSync;
 fs.readFileSync=(target,...args)=>{if(String(target).startsWith(linked+path.sep))untrustedReads++;return read(target,...args);};
 let output;
 try{output=rawEditContext({...input,tool_use_id:'fresh'},{stateDir:linked,probe:()=>{calls++;return {docker:true,workspace:true};}});}
 finally{fs.readFileSync=read;}
 assert.equal(untrustedReads,0);assert.equal(calls,1);assert.ok(output.sections.includes('impl-docker'));assert.ok(output.sections.includes('impl-workspace'));
 assert.deepEqual(new Map(fs.readdirSync(real).map(name=>[name,fs.readFileSync(path.join(real,name),'utf8')])),before);
});


test('shared once state and already-read evidence do not inspect unsuitable storage',t=>{
 const {dir}=state(t),real=path.join(dir,'real-state'),linked=path.join(dir,'linked-state'),transcript=path.join(dir,'rollout.jsonl');
 fs.mkdirSync(real);fs.symlinkSync(real,linked);fs.writeFileSync(transcript,'');
 const input={session_id:'unsafe-shared',tool_use_id:'current',cwd:'/w',transcript_path:transcript};
 let reads=0;const read=fs.readFileSync;t.after(()=>{fs.readFileSync=read;});
 fs.readFileSync=(target,...args)=>{if(String(target).startsWith(linked+path.sep))reads++;return read(target,...args);};
 const once=onceGiven(input,linked);
 assert.equal(once.state('rule'),'unknown');assert.equal(once('rule','guidance'),null);assert.equal(once.source('rule'),null);
 assert.equal(alreadyRead(input,{stateDir:linked})('guidance'),false);
 assert.equal(reads,0);assert.deepEqual(fs.readdirSync(real),[]);
});

test('publication receipts separate peer conflict from a failed release of our lock',t=>{
 for(const caller of ['section','once'])for(const releaseFailed of [false,true]){
  const {dir,stateDir}=state(t),transcript=path.join(dir,'empty.jsonl');fs.writeFileSync(transcript,'');
  const suffix=caller==='section'?'.precheck':'.once-custom',link=fs.linkSync,unlink=fs.unlinkSync;let peerFile,peerRaw;
  fs.linkSync=(from,target)=>{
   const result=link(from,target);
   if(String(target).endsWith(suffix+'.notice-lock')&&!peerFile){peerFile=String(target).slice(0,-'.notice-lock'.length);peerRaw=JSON.stringify({pending:'peer',at:Date.now(),generation:'peer-generation',probe:'peer notice'});fs.writeFileSync(peerFile,peerRaw);}
   return result;
  };
  fs.unlinkSync=target=>{if(releaseFailed&&String(target).endsWith(suffix+'.notice-lock')){const error=new Error('own release failed');error.code='EIO';throw error;}return unlink(target);};
  try{
   const input={session_id:`peer-${caller}-${releaseFailed}`,tool_use_id:'current',cwd:'/w',transcript_path:transcript,tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs'}};
   if(caller==='section'){const result=rawEditContext(input,{stateDir,probe:NO_FACTS});assert.equal(!!result.sections?.includes('precheck'),releaseFailed);}
   else assert.equal(onceGiven(input,stateDir)('custom','notice'),releaseFailed?null:false);
   assert.equal(fs.readFileSync(peerFile,'utf8'),peerRaw,'peer publication remains intact');
  }finally{fs.linkSync=link;fs.unlinkSync=unlink;}
 }
});

test('a peer publication conflict plus our failed lock release retains Host confirmation',t=>{
 const {stateDir}=state(t),link=fs.linkSync,unlink=fs.unlinkSync;let injected=false;
 fs.linkSync=(from,target)=>{const result=link(from,target);if(String(target).endsWith('.once-model-selection.notice-lock')&&!injected){injected=true;fs.writeFileSync(String(target).slice(0,-'.notice-lock'.length),JSON.stringify({pending:'peer',at:Date.now(),generation:'peer',probe:'rule'}));}return result;};
 fs.unlinkSync=target=>{if(String(target).endsWith('.once-model-selection.notice-lock')){const error=new Error('release failed');error.code='EIO';throw error;}return unlink(target);};
 try{const result=rawPreToolUse({session_id:'safe-conflict',tool_use_id:'current',cwd:'/w',tool_name:'Agent',tool_input:{subagent_type:'general-purpose',model:'m',prompt:'synthetic'}},{stateDir,decision:{env:{}}});assert.equal(injected,true);assert.equal(ctx(result).permissionDecision,'ask');}
 finally{fs.linkSync=link;fs.unlinkSync=unlink;}
});

test('current facts and guidance survive owned read-only storage and old cache',t=>{
 const {dir}=state(t),stateDir=path.join(dir,'readonly');fs.mkdirSync(stateDir);
 const sid='current-facts',prefix=createHash('sha256').update(sid).digest('hex').slice(0,32),cache=path.join(stateDir,prefix+'.facts');
 fs.writeFileSync(cache,JSON.stringify({docker:false,workspace:false}));
 const transcript=path.join(dir,'existing-read.jsonl');fs.writeFileSync(transcript,JSON.stringify({type:'user',message:{content:'proof'}})+'\n');
 const prior={session_id:sid,transcript_path:transcript};assert.equal(alreadyRead(prior,{stateDir})('proof'),true);fs.chmodSync(stateDir,0o500);
 let probes=0,result;
 try{if(process.getuid?.()!==0)assert.equal(alreadyRead(prior,{stateDir})('proof'),false);result=rawEditContext({session_id:sid,cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs'}},{stateDir,probe:()=>{probes++;return {docker:true,workspace:true};}});}finally{fs.chmodSync(stateDir,0o700);}
 assert.equal(probes,1);assert.ok(result.sections.includes('impl-docker'));assert.ok(result.sections.includes('impl-workspace'));assert.equal(fs.readFileSync(cache,'utf8'),JSON.stringify({docker:false,workspace:false}));
});

test('state capability failures prevent all prior state reads and preserve ordinary guidance',t=>{
 for(const failure of ['open','write','close','cleanup']){
  const {dir,stateDir}=state(t),transcript=path.join(dir,'read.jsonl');fs.mkdirSync(stateDir,{recursive:true});
  fs.writeFileSync(transcript,JSON.stringify({type:'user',message:{content:'proof'}})+'\n');
  const open=fs.openSync,unlink=fs.unlinkSync,read=fs.readFileSync,write=fs.writeSync,close=fs.closeSync;let reads=0,probeFd;
  fs.openSync=(file,...args)=>{if(failure==='open'&&String(file).includes('.asc-state-probe-'))throw Object.assign(Error('ACL'),{code:'EACCES'});const fd=open(file,...args);if(String(file).includes('.asc-state-probe-'))probeFd=fd;return fd;};
  fs.writeSync=(fd,...args)=>{if(failure==='write'&&fd===probeFd)throw Object.assign(Error('I/O'),{code:'EIO'});return write(fd,...args);};
  fs.closeSync=(fd,...args)=>{if(failure==='close'&&fd===probeFd){probeFd=undefined;close(fd,...args);throw Object.assign(Error('I/O'),{code:'EIO'});}return close(fd,...args);};
  fs.unlinkSync=(file,...args)=>{if(failure==='cleanup'&&String(file).includes('.asc-state-probe-'))throw Object.assign(Error('I/O'),{code:'EIO'});return unlink(file,...args);};
  fs.readFileSync=(file,...args)=>{if(String(file).startsWith(stateDir+path.sep))reads++;return read(file,...args);};
  try{
   const input={session_id:'blocked',tool_use_id:'call',transcript_path:transcript,cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs'}};
   assert.equal(alreadyRead(input,{stateDir})('proof'),false);const once=onceGiven(input,stateDir);assert.equal(once.state('model-selection'),'unknown');assert.equal(once('model-selection','rule'),null);
   assert.ok(rawEditContext(input,{stateDir,probe:NO_FACTS}).output);
   const gate=JSON.parse(rawPreToolUse({...input,tool_name:'Agent',tool_input:{subagent_type:'general-purpose',model:'opus',prompt:'synthetic local task'}},{stateDir})).hookSpecificOutput;
   assert.equal(gate.permissionDecision,'ask');assert.match(gate.permissionDecisionReason,/モデル/);assert.equal(reads,0);
  }finally{fs.openSync=open;fs.unlinkSync=unlink;fs.readFileSync=read;fs.writeSync=write;fs.closeSync=close;}
 }
});

test('valid old facts are retained but never override current observations in writable storage',t=>{
 const {stateDir}=state(t);fs.mkdirSync(stateDir,{recursive:true});
 const sid='fresh-writable',prefix=createHash('sha256').update(sid).digest('hex').slice(0,32),file=path.join(stateDir,prefix+'.facts');
 const old=JSON.stringify({docker:false,workspace:false});fs.writeFileSync(file,old);let probes=0,reads=0;const read=fs.readFileSync;
 fs.readFileSync=(target,...args)=>{if(target===file)reads++;return read(target,...args);};
 try{
  for(const found of [true,false]){
   const output=rawEditContext({session_id:sid,cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs'}},{stateDir,probe:()=>{probes++;return {docker:found,workspace:found};}});
   assert.equal(output.sections.includes('impl-docker'),found);assert.equal(output.sections.includes('impl-workspace'),found);
  }
 }finally{fs.readFileSync=read;}
 assert.equal(probes,2);assert.equal(reads,0);assert.equal(fs.readFileSync(file,'utf8'),old);
});

test('one hook shares a single successful exclusive storage probe and cleans it before state use',t=>{
 const {stateDir}=state(t),open=fs.openSync;let probes=0;
 fs.openSync=(file,flags,...args)=>{if(String(file).includes('.asc-state-probe-')){probes++;assert.equal(flags,'wx');}return open(file,flags,...args);};
 try{
  const output=rawPreToolUse({session_id:'one-probe',tool_use_id:'call',cwd:'/w',tool_name:'Write',tool_input:{file_path:'/w/src/a.mjs'}},{stateDir,probe:NO_FACTS});
  assert.ok(output);assert.equal(probes,1);assert.equal(fs.readdirSync(stateDir).some(name=>name.startsWith('.asc-state-probe-')),false);
 }finally{fs.openSync=open;}
});

test('non-target calls leave storage absent and perform no state capability writes',t=>{
 const {dir}=state(t),stateDir=path.join(dir,'unused'),open=fs.openSync;let probes=0;
 fs.openSync=(file,...args)=>{if(String(file).includes('.asc-state-probe-'))probes++;return open(file,...args);};
 try{
  for(const input of [
   {tool_name:'Bash',tool_input:{command:'echo ready'}},
   {tool_name:'Read',tool_input:{file_path:'/w/README.md'}},
   {tool_name:'Bash',tool_input:{command:'pwd'}},
  ])assert.equal(rawPreToolUse({session_id:'unused',cwd:'/w',...input},{stateDir}),'');
  assert.equal(probes,0);assert.equal(fs.existsSync(stateDir),false);
 }finally{fs.openSync=open;}
});
