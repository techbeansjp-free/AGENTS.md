/** A Bash write (not a redirection, #2889) into the Claude Code auto-memory, where Write and Edit pass without a prompt, is refused with the Write/Edit guidance under ASC_MEMORY_GUARD=1 (never asked, never allowed; off by default, the guidance then comes as a note),
 * and a Claude Code session is told the same before its first command (the SessionStart hook: the memory line of the
 * short list of the ways to write, src/write-guidance.mjs). */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';
import {memoryWriteDecision,memoryWriteGuidance,memoryWriteExempt,claudeProjectsDir,MEMORY_WRITE_GUIDANCE} from '../src/memory-write.mjs';
import {writeGuidanceIndex,GUIDANCE_GROUPS,howOf,kindsOf} from '../src/write-guidance.mjs';
import {resumeContext} from '../src/resume-context.mjs';
import {toolDecision,preToolUse} from '../src/edit-context.mjs';
import {projectAssets,resumeHookEntry,writeGuidanceResumeHookEntry,memoryResumeHookEntry,RESUME_HOOK_COMMAND,WRITE_GUIDANCE_INDEX_FILE,EDIT_HOOK_PATH} from '../src/project-assets.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();
// #2594: the memory line is a line of the short list of the ways to write (src/write-guidance.mjs).
const MEMORY_LINE=`- ${GUIDANCE_GROUPS.memory}`;

const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
const GIT_ENV={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_'))),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_AUTHOR_NAME:'t',GIT_AUTHOR_EMAIL:'t@example.invalid',GIT_COMMITTER_NAME:'t',GIT_COMMITTER_EMAIL:'t@example.invalid'};
const slug=p=>p.replace(/[^A-Za-z0-9]/g,'-');
// #2681: the memory guard is opt-in (ASC_MEMORY_GUARD=1); these tests hold it on, and the last one checks that it is off by default.
const ON={ASC_MEMORY_GUARD:'1'};
// A repository with a linked worktree; the session runs in the worktree, so its transcript is under the worktree's
// project while Claude Code keeps the memory under the repository's.
function layout(t){
 const home=fs.realpathSync(tempDir('asc-memory-'));t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const repo=path.join(home,'r','repo'),cwd=path.join(repo,'.worktrees','x');fs.mkdirSync(repo,{recursive:true});
 const git=(...a)=>spawnSync('git',['-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null',...a],{cwd:repo,encoding:'utf8',env:GIT_ENV});
 git('init','-q');fs.writeFileSync(path.join(repo,'a'),'x');git('add','a');git('commit','-qm','b');git('worktree','add','-q','-b','x',cwd);
 const projects=path.join(home,'.claude','projects'),main=path.join(projects,slug(repo)),wt=path.join(projects,slug(cwd)),other=path.join(projects,'-other-B','memory');
 for(const d of [path.join(main,'memory'),wt,other])fs.mkdirSync(d,{recursive:true});
 return {home,projects,memory:path.join(main,'memory'),other,transcript:path.join(wt,'s.jsonl'),cwd};
}
const bash=(l,command,extra={})=>({session_id:'s',cwd:l.cwd,transcript_path:l.transcript,tool_name:'Bash',tool_input:{command},...extra});

test('Bash writes into a memory directory are refused with the Write/Edit guidance, never asked',t=>{
 const l=layout(t),M=l.memory;
 // #2889: the writers the Host stops for the approval where Write and Edit pass (tee, sed -i, cp were measured)
 const forms=[
  `printf x | tee -a ${M}/note.md`,
  `sed -i '' 's/a/b/' ${M}/note.md`,
  `cp /tmp/draft.md ${M}/note.md`,
  `mv /tmp/draft.md ${M}/`,
  `cd ${M} && printf x | tee note.md`,
  `printf x | tee ~/.claude/projects/${path.basename(path.dirname(M))}/memory/note.md`,
  `printf x | tee "$HOME/.claude/projects/${path.basename(path.dirname(M))}/memory/note.md"`,
  `printf x | tee -a ${M}/MEMORY.md && rm -f /tmp/draft.md`,
  `echo x > /tmp/a && cp /tmp/a ${M}/MEMORY.md`,
  `cd /tmp && mv draft.md ${M}/`,
  ...(process.platform==='darwin'?[`cp /tmp/a ${path.dirname(M)}/Memory/note.md`]:[]),
 ];
 for(const command of forms){
  const d=memoryWriteDecision(bash(l,command),{home:l.home,env:ON});
  assert.equal(d?.decision,'deny',command);
  assert(d.reason.startsWith(MEMORY_WRITE_GUIDANCE),command);assert.deepEqual(kindsOf(d),['memory.bash'],command);
  // Through the hook's decision list too: a deny, not an ask.
  assert.equal(toolDecision(bash(l,command),{home:l.home,env:ON})?.decision,'deny',command);
 }
});

// #2889: a redirection (>, >>, a heredoc) into the memory passed Claude Code 2.1.353 without a prompt where Write and
// Edit pass (measured: printf >, echo >>, cat > <<EOF; in an autoMemoryDirectory and a real ~/.claude/projects/<p>/memory/), so refusing it would only add a rewrite: neither refused nor guided.
test('#2889: a redirection into the memory is neither refused nor guided (the Host lets it through)',t=>{
 const l=layout(t),M=l.memory;
 for(const command of [`cat > ${M}/note.md <<'EOF'\nx\nEOF`,`echo '- [x](x.md) — y' >> ${M}/MEMORY.md`,`cd ${M} && echo x > note.md`,`echo x > ~/.claude/projects/${path.basename(path.dirname(M))}/memory/note.md`,`(echo x >> ${M}/MEMORY.md)`]){
  assert.equal(memoryWriteDecision(bash(l,command),{home:l.home,env:ON}),null,command);
  assert.equal(memoryWriteGuidance(bash(l,command),{home:l.home,env:{}}),'',command);
 }
 // a redirection inside bash -c prompted on the Host (measured): it is still guided
 const inner=`bash -c 'echo x >> ${M}/MEMORY.md'`;
 assert.equal(memoryWriteDecision(bash(l,inner),{home:l.home,env:ON})?.decision,'deny',inner);
 assert.equal(memoryWriteGuidance(bash(l,inner),{home:l.home,env:{}}),MEMORY_WRITE_GUIDANCE,inner);
});

// #2889: where Write and Edit stop for the approval too, a refusal adds a rewrite and takes no approval away, and the
// guidance names a way that is not quieter: neither is given. Measured: a CLAUDE_CONFIG_DIR whose projects/ is a link.
// A config folder other than ~/.claude with a real projects/ is not documented as exempt and could not be measured (not
// logged in): nothing is given there either (fewer denies).
test('#2889: no refusal and no guidance where Write and Edit into the memory are not exempt',t=>{
 const l=layout(t);
 // the default folder with projects/ a link to another folder
 const elsewhere=path.join(l.home,'elsewhere-projects');fs.renameSync(l.projects,elsewhere);fs.symlinkSync(elsewhere,l.projects);
 const tee=`printf x | tee -a ${l.memory}/MEMORY.md`;
 assert.equal(memoryWriteDecision(bash(l,tee),{home:l.home,env:ON}),null,'symlinked projects');
 assert.equal(memoryWriteGuidance(bash(l,tee),{home:l.home,env:{}}),'','symlinked projects');
 assert.equal(memoryWriteExempt(l.transcript,l.cwd,l.home),false);
 fs.rmSync(l.projects);fs.renameSync(elsewhere,l.projects);
 assert.equal(memoryWriteExempt(l.transcript,l.cwd,l.home),true,'restored');
 // another config folder (CLAUDE_CONFIG_DIR) with a real projects/
 const config=path.join(l.home,'.claude-other');fs.cpSync(path.join(l.home,'.claude'),config,{recursive:true});
 const moved=p=>p.replace(path.join(l.home,'.claude'),config);
 const input=bash(l,`printf x | tee -a ${moved(l.memory)}/MEMORY.md`,{transcript_path:moved(l.transcript)});
 assert.equal(memoryWriteDecision(input,{home:l.home,env:ON}),null,'CLAUDE_CONFIG_DIR');
 assert.equal(memoryWriteGuidance(input,{home:l.home,env:{}}),'','CLAUDE_CONFIG_DIR');
 // its autoMemoryDirectory moves the memory where Write and Edit pass (measured): judged again
 const mem=path.join(l.home,'automem');fs.mkdirSync(mem);fs.writeFileSync(path.join(config,'settings.json'),JSON.stringify({autoMemoryDirectory:mem}));
 assert.equal(memoryWriteDecision(bash(l,`printf x | tee -a ${mem}/MEMORY.md`,{transcript_path:moved(l.transcript)}),{home:l.home,env:ON})?.decision,'deny');
});

test('reads, writes elsewhere, deletions, moves out and other layouts are unchanged',t=>{
 const l=layout(t),M=l.memory;
 for(const command of [`cat ${M}/MEMORY.md`,`grep -n x ${M}/*.md`,`echo x | tee /tmp/memory.md`,`echo x | tee ${l.cwd}/memory/a.md`,`rm ${M}/old.md`,`mv ${M}/a.md ${M}/b.md`,`mv ${M}/a.md /tmp/`,`cd ${M} && rm old.md && echo x | tee new.md`,`ls ${M}`,`echo x | tee -a ${l.other}/MEMORY.md`])
  assert.equal(memoryWriteDecision(bash(l,command),{home:l.home,env:ON}),null,command);
 const write=`echo x | tee -a ${M}/MEMORY.md`;
 for(const extra of [{transcript_path:undefined},{transcript_path:'rel/s.jsonl'},{transcript_path:path.join(l.home,'nowhere','projects','p','s.jsonl')},{cwd:path.join(l.home,'elsewhere')},{transcript_path:path.join(l.home,'.codex','sessions','2026','12','r.jsonl')},{asc_host:'codex'},{cwd:'relative'}])
  assert.equal(memoryWriteDecision(bash(l,write,extra),{home:l.home,env:ON}),null,JSON.stringify(extra));
 assert.equal(claudeProjectsDir(l.transcript),l.projects);
 assert.equal(claudeProjectsDir(path.join(l.home,'x.jsonl')),null);
});

test('a memory moved by autoMemoryDirectory in the user settings is judged instead',t=>{
 const l=layout(t),moved=path.join(l.home,'mem');fs.mkdirSync(moved);
 fs.writeFileSync(path.join(l.home,'.claude','settings.json'),JSON.stringify({autoMemoryDirectory:'~/mem'}));
 assert.equal(memoryWriteDecision(bash(l,`echo x | tee -a ${moved}/MEMORY.md`),{home:l.home,env:ON})?.decision,'deny');
 // #2889: the folder under projects/ is not the memory then
 assert.equal(memoryWriteDecision(bash(l,`echo x | tee -a ${l.memory}/MEMORY.md`),{home:l.home,env:ON}),null);
 assert.equal(memoryWriteDecision(bash(l,`cat ${moved}/MEMORY.md`),{home:l.home,env:ON}),null);
});

test('autoMemoryDirectory in the project settings is not read: a repository file does not decide what is refused',t=>{
 const l=layout(t),notes=path.join(l.cwd,'memory-notes');fs.mkdirSync(notes);fs.mkdirSync(path.join(l.cwd,'.claude'));
 for(const file of ['settings.json','settings.local.json']){
  fs.writeFileSync(path.join(l.cwd,'.claude',file),JSON.stringify({autoMemoryDirectory:notes}));
  assert.equal(memoryWriteDecision(bash(l,`echo x | tee ${notes}/a.md`),{home:l.home,env:ON}),null,file);
  fs.rmSync(path.join(l.cwd,'.claude',file));
 }
});

test('after pushd, popd or inside a subshell a relative removal counts as in the memory and is left to the Host',t=>{
 const l=layout(t);
 for(const command of [`pushd ${l.memory} && rm a.md && echo x | tee b.md`,`(cd ${l.memory} && rm a.md) && echo x | tee ${l.memory}/b.md`,`pushd /tmp && popd && rm a.md && echo x | tee ${l.memory}/b.md`])
  assert.equal(memoryWriteDecision(bash(l,command),{home:l.home,env:ON}),null,command);
 // An absolute write without any removal is still refused in a subshell.
 assert.equal(memoryWriteDecision(bash(l,`(echo x | tee -a ${l.memory}/MEMORY.md)`),{home:l.home,env:ON})?.decision,'deny');
});

test('#2681: the memory guard is off by default: a Bash write into the memory passes without ASC_MEMORY_GUARD=1',t=>{
 const l=layout(t);
 for(const env of [{},{ASC_MEMORY_GUARD:'0'}])assert.equal(toolDecision(bash(l,`echo x | tee -a ${l.memory}/MEMORY.md`),{home:l.home,env}),null,JSON.stringify(env));
});

// #2681: a new session is not given the list of the ways to write (PR B), so with the guard off the way to write comes
// with the result of the first Bash write into the memory (a note, the call is not refused), once per session
test('#2681: with the memory guard off, the first Bash write into the memory gets the way to write as a note, once',t=>{
 const l=layout(t),options={stateDir:path.join(l.home,'state'),decision:{home:l.home,env:{}}};
 // the note counts as given once the transcript holds it (src/notice-delivery.mjs), as the Host writes it there
 let n=0;
 const run=command=>{const id=`m-${++n}`,out=JSON.parse(preToolUse(bash(l,command,{tool_use_id:id}),options)||'{}').hookSpecificOutput??{};
  if(out.additionalContext)fs.appendFileSync(l.transcript,JSON.stringify({type:'attachment',attachment:{type:'hook_additional_context',toolUseID:id,content:[out.additionalContext]}})+'\n');return out;};
 const first=run(`echo x | tee -a ${l.memory}/MEMORY.md`);
 assert.equal(first.permissionDecision,undefined);
 assert.ok(first.additionalContext?.includes(MEMORY_WRITE_GUIDANCE),JSON.stringify(first));
 assert.ok(!run(`echo y | tee -a ${l.memory}/MEMORY.md`).additionalContext?.includes(MEMORY_WRITE_GUIDANCE),'once per session');
 // a write elsewhere, and a read of the memory, get no note
 const other=JSON.parse(preToolUse({...bash(l,`cat ${l.memory}/MEMORY.md`),session_id:'s2'},options)||'{}').hookSpecificOutput??{};
 assert.ok(!other.additionalContext?.includes(MEMORY_WRITE_GUIDANCE),JSON.stringify(other));
 const elsewhere=JSON.parse(preToolUse({...bash(l,`echo x | tee -a ${path.join(l.home,'a.md')}`),session_id:'s3'},options)||'{}').hookSpecificOutput??{};
 assert.ok(!elsewhere.additionalContext?.includes(MEMORY_WRITE_GUIDANCE),JSON.stringify(elsewhere));
});

test('the PreToolUse hook output is a deny with the guidance, and Write/Edit into the memory pass',t=>{
 const l=layout(t);
 const out=JSON.parse(preToolUse(bash(l,`echo x | tee -a ${l.memory}/MEMORY.md`),{stateDir:path.join(l.home,'state'),decision:{home:l.home,env:ON}}));
 assert.equal(out.hookSpecificOutput.permissionDecision,'deny');
 assert.match(out.hookSpecificOutput.permissionDecisionReason,/Write・Edit/);
 for(const tool of ['Write','Edit'])assert.equal(toolDecision({session_id:'s',cwd:l.cwd,transcript_path:l.transcript,tool_name:tool,tool_input:{file_path:`${l.memory}/a.md`,content:'x'}}),null,tool);
});

test('the SessionStart hook tells a Claude Code session how to write the memory after compaction or /clear, not at startup',t=>{
 const l=layout(t);
 const run=(input,env={})=>spawnSync(process.execPath,[cli,'resume-context','--hook'],{encoding:'utf8',cwd:l.home,input:JSON.stringify(input),env:{...process.env,HOME:l.home,ASC_WRITE_GUIDANCE_GIVEN:'',...env}});
 // #2594: after compaction or /clear the short list (with its memory line) comes from Node, once
 for(const source of ['compact','clear']){
  const r=run({session_id:'s',hook_event_name:'SessionStart',source,cwd:l.home,transcript_path:l.transcript});
  assert.equal(r.status,0,r.stderr);
  assert.equal(r.stdout.split('\n').filter(x=>x===MEMORY_LINE).length,1,source);
 }
 // #2681: a new session does not get it (about 509 tokens in every session; the deny reason carries the way to write),
 // also from an entry that starts Node directly (an older or hand-written one): nothing here without a record
 const start={session_id:'s',hook_event_name:'SessionStart',source:'startup',cwd:l.home,transcript_path:l.transcript};
 for(const given of ['1','']){const r=run(start,{ASC_WRITE_GUIDANCE_GIVEN:given});assert.deepEqual([r.status,r.stdout],[0,''],r.stderr);}
 // Not for another layout (Codex) or without a transcript: the list without the Claude Code line.
 for(const transcript_path of [undefined,path.join(l.home,'.codex','sessions','r.jsonl')]){
  const r=run({session_id:'s',hook_event_name:'SessionStart',source:'compact',cwd:l.home,transcript_path});
  assert.equal(r.status,0,r.stderr);assert.ok(r.stdout.includes(writeGuidanceIndex({host:'other'})));assert.ok(!r.stdout.includes(MEMORY_LINE));
 }
 // #2889: not where Write and Edit into the memory stop for the approval too (another config folder)
 const config=path.join(l.home,'.claude-other');fs.cpSync(path.join(l.home,'.claude'),config,{recursive:true});
 const other=run({session_id:'s',hook_event_name:'SessionStart',source:'compact',cwd:l.home,transcript_path:l.transcript.replace(path.join(l.home,'.claude'),config)});
 assert.equal(other.status,0,other.stderr);assert.ok(other.stdout.includes(writeGuidanceIndex({memory:false})));assert.ok(!other.stdout.includes(MEMORY_LINE));
 // the same through resumeContext in this process: memory:false leaves the line out, the default keeps it
 for(const [memory,has] of [[undefined,true],[true,true],[false,false]]){
  const text=resumeContext(l.home,{source:'compact',host:'claude',memory,env:{ASC_RESUME_RULES:'0'}});
  assert.equal(text.split('\n').includes(MEMORY_LINE),has,String(memory));
 }
 assert.ok(writeGuidanceIndex().includes(MEMORY_LINE));assert.ok(GUIDANCE_GROUPS.memory.includes('Write・Edit'));
 assert.ok(howOf('memory.bash')===MEMORY_WRITE_GUIDANCE);
});

// #2681: a new session no longer gets the short list (about 509 tokens in every session): the registered command prints
// nothing at startup without a record, also where the list file of the managed runtime is there.
test('the registered SessionStart command prints nothing at startup without a record, without starting Node',{skip:process.platform==='win32'},t=>{
 const dir=fs.realpathSync(tempDir('asc-memory-cmd-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'.agent-skill-chain/managed-runtime',WRITE_GUIDANCE_INDEX_FILE);fs.mkdirSync(path.dirname(file),{recursive:true});
 fs.copyFileSync(fileURLToPath(new URL(`../${WRITE_GUIDANCE_INDEX_FILE}`,import.meta.url)),file);
 const r=spawnSync('/bin/sh',['-c',RESUME_HOOK_COMMAND],{input:JSON.stringify({hook_event_name:'SessionStart',source:'startup',cwd:dir}),encoding:'utf8',env:{PATH:'/usr/bin:/bin',CLAUDE_PROJECT_DIR:dir}});
 assert.deepEqual([r.status,r.stdout,r.stderr],[0,'','']);
});

test('an adopted project holding a previous startup entry is offered the current entry in place',t=>{
 const root=fs.realpathSync(tempDir('asc-memory-upgrade-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');fs.mkdirSync(repo);
 const env={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_'))),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_AUTHOR_NAME:'t',GIT_AUTHOR_EMAIL:'t@example.invalid',GIT_COMMITTER_NAME:'t',GIT_COMMITTER_EMAIL:'t@example.invalid'};
 const git=(...a)=>spawnSync('git',['-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null',...a],{cwd:repo,encoding:'utf8',env});
 git('init','-q');fs.writeFileSync(path.join(repo,'a'),'x');git('add','.');git('commit','-qm','b');
 const work=path.join(root,'work');git('worktree','add','-qb','task',work);
 const pkg=path.join(root,'package');fs.mkdirSync(pkg);
 for(const name of ['v05','skills','src','bin','vendor','migration_inspect.mjs','README.md','package.json'])fs.cpSync(fileURLToPath(new URL(`../${name}`,import.meta.url)),path.join(pkg,name),{recursive:true});
 const opts=extra=>({packageRoot:pkg,registerClaudeSkill:true,noSpecHook:true,noResumeHook:false,noSecretHook:true,noNotifyHook:true,noDelegationStopHook:true,noPromptHook:true,...extra});
 projectAssets(work,opts({apply:true}));
 const settings=path.join(work,EDIT_HOOK_PATH);
 // #2594, #2681: the entry with the memory line and the entry with the short list (#2594 to #2681) are both offered the current one
 for(const prior of [writeGuidanceResumeHookEntry,memoryResumeHookEntry]){
  const now=JSON.parse(fs.readFileSync(settings,'utf8')),k=now.hooks.SessionStart.findIndex(e=>JSON.stringify(e)===JSON.stringify(resumeHookEntry()));assert(k>=0);
  now.hooks.SessionStart[k]=prior();fs.writeFileSync(settings,JSON.stringify(now,null,2)+'\n');
  const plan=projectAssets(work,opts());
  assert.deepEqual([plan.resumeHook.options[0]?.action,plan.resumeHook.options[0]?.upgrade],['update',true],prior.name);
  projectAssets(work,opts({apply:true}));
  assert(JSON.parse(fs.readFileSync(settings,'utf8')).hooks.SessionStart.some(e=>JSON.stringify(e)===JSON.stringify(resumeHookEntry())),prior.name);
 }
});
