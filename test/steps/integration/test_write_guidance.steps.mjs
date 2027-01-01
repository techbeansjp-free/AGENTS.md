// Moved 1:1 from test/test_write_guidance.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_write_guidance.feature.
const __origUrl=new URL('../../test_write_guidance.mjs',import.meta.url).href;
/**
 * #2594: the ways to write what the ASC hooks refuse are written once (src/write-guidance.mjs) and reach the Agent before
 * it writes (the short list at SessionStart) and with each refusal (the same text in the reason). #2829: the hooks never ask.
 * - Every kind has an example call whose deny carries the kind and whose reason holds the kind's how.
 * - The short list is at most 10 lines, the distributed text file equals it, and the SessionStart shell, the Codex hook
 *   and resume-context after compaction give it.
 * - rules/asc-rule-graph.json lists the kinds: rule-graph-check fails on a missing or orphaned kind, a decision of the
 *   hook without a kind, a deny or ask written outside guided(), and a kind naming no index line.
 */
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {WRITE_GUIDANCE,GUIDANCE_GROUPS,howOf,guided,kindsOf,writeGuidanceIndex} from '../../../src/write-guidance.mjs';
import {toolDecision,preToolUse,commitFormRuleDecision,startedCommandDecision} from '../../../src/edit-context.mjs';
import {mergeDecision} from '../../../src/merge-guard.mjs';
import {resumeContext} from '../../../src/resume-context.mjs';
import {RESUME_HOOK_COMMAND,WRITE_GUIDANCE_INDEX_FILE} from '../../../src/project-assets.mjs';
import {runCodexHook} from '../../../src/codex-hook.mjs';
import {runChecks,compareBaseline,guidanceSources,DEFAULT_GRAPH,DEFAULT_BASELINE} from '../../../scripts/rule-graph-check.mjs';
import {tempDir} from '../../helpers/temp-dir.mjs';

const root=path.resolve(path.dirname(fileURLToPath(__origUrl)),'..');
const SHA='a'.repeat(40);
const bash=(command,cwd)=>({tool_name:'Bash',cwd,tool_input:{command}});
// #2681: the gh api write and memory refusals are opt-in too
const ENV={ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1',ASC_MEMORY_GUARD:'1'};
const q=s=>`'${s.replaceAll("'","'\\''")}'`;
// code four levels of sh -c deep: past the depth the guards read (3)
const nest=c=>[1,2,3,4].reduce(x=>`sh -c ${q(x)}`,c);

// One call per kind, each giving a decision of that kind. dir: a directory with ok.sh (the external examples read files).
function examples(dir){
 const t=c=>toolDecision(bash(c,dir),{env:ENV});
 const settings=path.join(dir,'settings.json');
 fs.writeFileSync(settings,JSON.stringify({permissions:{deny:['Bash(git commit:*)']}}));
 return {
  'delete.root':()=>t('rm -rf /'),
  'merge.head':()=>t('gh pr merge 1 --merge'),
  'merge.deep':()=>mergeDecision(bash(nest('gh pr merge 12 --merge'),dir),{env:{ASC_MERGE_GUARD:'1'}}),
  'merge.chosen':()=>mergeDecision(bash('echo pr | xargs -I{} gh {} merge 12',dir),{env:{ASC_MERGE_GUARD:'1'}}),
  'merge.dialect':()=>mergeDecision(bash(`echo "\${X:-'}"; gh pr merge 12; echo "'}"`,dir),{env:{ASC_MERGE_GUARD:'1'}}),
  'merge.queue.unreadable':()=>t('gh api graphql --input q.json'),
  'merge.queue.unbound':()=>t("gh api graphql -f query='mutation{enqueuePullRequest(input:{pullRequestId:\"P\"}){clientMutationId}}'"),
  'merge.queue.deep':()=>mergeDecision(bash(nest('gh api graphql -f query=x'),dir),{env:{ASC_MERGE_GUARD:'1'}}),
  'merge.queue.chosen':()=>mergeDecision(bash('$G api graphql --input q.json',dir),{env:{ASC_MERGE_GUARD:'1'}}),
  'merge.evidence':()=>t(`gh pr merge 1 --merge --match-head-commit ${SHA}`),
  'ghapi.merge':()=>t('gh api -X PUT repos/o/r/pulls/1/merge'),
  // #2829: a merge in a Bash input the hook cannot read (D1), and a judgement that fails where no Host decides (D4)
  'merge.unread':()=>toolDecision({...bash('gh pr merge 1 --merge',dir),agent_id:'bad id!'},{env:ENV}),
  'check.failed':()=>startedCommandDecision(['ls'],dir,()=>{throw Error('boom');}),
  'ghapi.force':()=>t('gh api -X PATCH repos/o/r/git/refs/heads/feature-x -F sha=abc -F force=true'),
  'ghapi.default':()=>t('gh api -X DELETE repos/o/r/git/refs/heads/main'),
  'ghapi.repo':()=>t('gh api -X DELETE repos/o/r'),
  'ghapi.refs':()=>t("gh api graphql -f query='mutation{deleteRef(input:{refId:\"R\"}){clientMutationId}}'"),
  'ghapi.unread':()=>t('gh api -X "$M" repos/o/r/git/refs/heads/x'),
  'commit.rule':()=>commitFormRuleDecision(bash(`git -C ${dir} commit -m x`,dir),{commitRules:{files:[settings]}}),
  'memory.bash':()=>{
   // a Claude Code transcript under <home>/.claude/projects/<project>/ and that project's memory
   const project=path.join(dir,'.claude','projects','-p'),memory=path.join(project,'memory');fs.mkdirSync(memory,{recursive:true});
   return toolDecision({...bash(`echo x >> ${memory}/MEMORY.md`,dir),session_id:'s',transcript_path:path.join(project,'s.jsonl')},{env:ENV,home:dir});
  },
 };
}

Then(...nodeTest('#2594: every kind has an example whose deny carries the kind and whose reason holds its way',undefined,t=>{
 const dir=tempDir('asc-write-guidance-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.writeFileSync(path.join(dir,'ok.sh'),'echo ok\n');
 const ex=examples(dir);
 assert.deepEqual(Object.keys(ex).sort(),Object.keys(WRITE_GUIDANCE).sort(),'an example per kind');
 for(const [kind,call] of Object.entries(ex)){
  const d=call();
  assert.equal(d?.decision,'deny',kind);
  assert.ok(kindsOf(d).includes(kind),`${kind}: ${JSON.stringify(kindsOf(d))}`);
  assert.equal(d.reason.split(howOf(kind)).length-1,1,`${kind}: the reason holds the way exactly once (the code quotes the source, it does not copy it)`);
 }
},{mayskip:false}));

Then(...nodeTest('#2594: guided keeps the decision as before and adds a way the reason does not hold',undefined,()=>{
 const kept=guided('deny','delete.root',`x。${howOf('delete.root')}`);
 assert.deepEqual(kept,{decision:'deny',reason:`x。${howOf('delete.root')}`});
 assert.deepEqual(kindsOf(kept),['delete.root']);
 assert.equal(guided('deny','delete.root','y').reason,`y\n${howOf('delete.root')}`);
 // #2829: the hooks never ask, so guided builds a deny only
 assert.throws(()=>guided('ask','delete.root','y'));
 assert.throws(()=>guided('allow','delete.root','y'));
 assert.throws(()=>guided('deny','no.such.kind','y'));
},{mayskip:false}));

Then(...nodeTest('#2594: a deny keeps its way in the reason',undefined,t=>{
 const dir=tempDir('asc-write-guidance-deny-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const deny=JSON.parse(preToolUse(bash('rm -rf /',dir),{decision:{env:{}},stateDir:path.join(dir,'state')})).hookSpecificOutput;
 assert.equal(deny.permissionDecision,'deny');assert.ok(deny.permissionDecisionReason.includes(howOf('delete.root')));
},{mayskip:false}));

Then(...nodeTest('#2594: the short list is at most 10 lines, names every group, and the distributed file equals it',undefined,()=>{
 const index=writeGuidanceIndex(),lines=index.split('\n');
 assert.ok(lines.length<=10,`${lines.length} lines`);
 for(const line of Object.values(GUIDANCE_GROUPS))assert.ok(lines.includes(`- ${line}`));
 for(const [k,e] of Object.entries(WRITE_GUIDANCE))assert.ok(Object.hasOwn(GUIDANCE_GROUPS,e.group),k);
 assert.equal(fs.readFileSync(path.join(root,WRITE_GUIDANCE_INDEX_FILE),'utf8'),`${index}\n`);
 assert.ok(JSON.parse(fs.readFileSync(path.join(root,'src/runtime-files.json'),'utf8')).includes(WRITE_GUIDANCE_INDEX_FILE));
},{mayskip:false}));

Then(...nodeTest('#2594: a new session gets the short list from the SessionStart shell (Claude Code) and the Codex hook',{skip:process.platform==='win32'},async t=>{
 const dir=tempDir('asc-write-guidance-start-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'.agent-skill-chain/managed-runtime',WRITE_GUIDANCE_INDEX_FILE);
 fs.mkdirSync(path.dirname(file),{recursive:true});fs.copyFileSync(path.join(root,WRITE_GUIDANCE_INDEX_FILE),file);
 const run=input=>spawnSync('/bin/sh',['-c',RESUME_HOOK_COMMAND],{input,encoding:'utf8',env:{...process.env,CLAUDE_PROJECT_DIR:dir}});
 const start=run(JSON.stringify({hook_event_name:'SessionStart',source:'startup',cwd:dir}));
 assert.deepEqual([start.status,start.stdout,start.stderr],[0,`${writeGuidanceIndex()}\n`,'']);
 // without the file (another layout, ASC_CLI) and without a delegation record nothing is printed and the hook still exits
 // 0 (with a record Node starts without ASC_WRITE_GUIDANCE_GIVEN and prints the list itself)
 fs.rmSync(file);
 assert.deepEqual([run('{"source": "startup"}').status,run('{"source": "startup"}').stdout],[0,'']);
 // the shell tells Node it printed the list, so Node (started when a delegation record exists) does not print it again
 assert.match(RESUME_HOOK_COMMAND,/2>\/dev\/null && export ASC_WRITE_GUIDANCE_GIVEN=1;/);
 let out='';const childEnv=[];
 const spawn=(args,options)=>{childEnv.push(options.env?.ASC_WRITE_GUIDANCE_GIVEN);return {status:0,stdout:''};};
 await runCodexHook('resume-context',(await import('node:stream')).Readable.from([Buffer.from(JSON.stringify({hook_event_name:'SessionStart',source:'startup',cwd:dir}))]),s=>{out+=s;},{spawn});
 assert.equal(out,`${writeGuidanceIndex({host:'codex'})}\n`);
 assert.deepEqual(childEnv,['1'],'the Codex adapter tells the child it printed the list');
 assert.ok(!out.includes(GUIDANCE_GROUPS.memory),'Codex has no Claude Code auto memory');
 out='';
 await runCodexHook('resume-context',(await import('node:stream')).Readable.from([Buffer.from(JSON.stringify({hook_event_name:'SessionStart',source:'compact',cwd:dir}))]),s=>{out+=s;},{spawn});
 assert.equal(out,'');
 assert.deepEqual(childEnv,['1',undefined],'after compaction the child prints it itself');
},{mayskip:true}));

Then(...nodeTest('#2594: after compaction or /clear the short list comes again before the rules; a new session does not get it from resume-context',undefined,()=>{
 const git=()=>({status:0,stdout:'/r\n'}),ok={git:(cwd,args)=>args[0]==='rev-parse'?git():args[0]==='worktree'?{status:0,stdout:'worktree /r\nHEAD abc\nbranch refs/heads/main\n'}:{status:1,stdout:''},env:{}};
 for(const source of ['compact','clear']){
  const text=resumeContext('/r',{...ok,source});
  assert.ok(text.includes(`${writeGuidanceIndex()}\nASC 入口の規則`),source);
  assert.ok(resumeContext('/r',{...ok,source,env:{ASC_RESUME_RULES:'0'}}).endsWith(writeGuidanceIndex()),`${source}: the rules off, the list stays`);
 }
 assert.ok(!resumeContext('/r',{...ok,source:'startup'}).includes(writeGuidanceIndex()));
},{mayskip:false}));

Then(...nodeTest('#2594: rule-graph-check fails when a kind, a decision or a way is left without its entry',undefined,async()=>{
 const graph=JSON.parse(fs.readFileSync(path.join(root,DEFAULT_GRAPH),'utf8')),baseline=JSON.parse(fs.readFileSync(path.join(root,DEFAULT_BASELINE),'utf8'));
 const src=await guidanceSources(root);
 const fresh=async(g,s)=>compareBaseline((await runChecks(g,{root,guidance:s})).violations,baseline).new.map(v=>v.key);
 assert.deepEqual(await fresh(graph,src),[]);
 assert.ok(graph.writeGuidance.length===Object.keys(WRITE_GUIDANCE).length);
 // an entry removed from the graph (#2681: delete.root is the delete guard's only kind, so its decision is left without one too)
 assert.deepEqual(await fresh({...graph,writeGuidance:graph.writeGuidance.filter(w=>w.kind!=='delete.root')},src),['decider:deleteDecision','missing:delete.root']);
 // a kind of the graph that the module does not have
 assert.deepEqual(await fresh({...graph,writeGuidance:[...graph.writeGuidance,{kind:'x.y',code:'code:src/delete-guard.mjs#deleteDecision'}]},src),['orphan:x.y']);
 // a new decision of the hook
 assert.deepEqual(await fresh(graph,{...src,decisions:[...src.decisions,'newDecision']}),['decider:newDecision']);
 // a deny (or an ask, which the hooks never give) written without guided(), in code (a comment only describes the form)
 assert.deepEqual(await fresh(graph,{...src,files:{...src.files,'src/x.mjs':"// {decision:'deny'}\nreturn {decision:'deny',reason:'r'};\nreturn {permissionDecision:'ask'};\n"}}),['literal:src/x.mjs:2','literal:src/x.mjs:3']);
 // a kind naming no index line, and an index over 10 lines
 assert.deepEqual(await fresh(graph,{...src,guidance:{...src.guidance,'delete.root':{...src.guidance['delete.root'],group:'nowhere'}}}),['group:delete.root']);
 assert.deepEqual(await fresh(graph,{...src,index:Array(11).fill('x').join('\n')}),['index']);
 // the CLI requires the list
 const dir=tempDir('asc-write-guidance-graph-'),g=path.join(dir,'g.json');
 try{
  const without={...graph};delete without.writeGuidance;fs.writeFileSync(g,JSON.stringify(without));
  const r=spawnSync(process.execPath,[path.join(root,'scripts/rule-graph-check.mjs'),'--graph',g],{cwd:root,encoding:'utf8'});
  assert.equal(r.status,2);assert.match(r.stderr,/no writeGuidance/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
},{mayskip:false}));
