// Moved 1:1 from test/test_write_guidance.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_write_guidance.feature.
const __origUrl=new URL('../../test_write_guidance.mjs',import.meta.url).href;
/**
 * #2594: the ways to write what the ASC hooks refuse or ask about are written once (src/write-guidance.mjs) and reach the
 * Agent before it writes (the short list at SessionStart) and with each refusal (the same text in the reason).
 * - Every kind has an example call whose decision carries the kind and whose reason holds the kind's how.
 * - An ask gives the how to the model as context too (the reason of an ask reaches the person only).
 * - The short list is at most 10 lines, the distributed text file equals it, and the SessionStart shell, the Codex hook
 *   and resume-context after compaction give it.
 * - rules/asc-rule-graph.json lists the kinds: rule-graph-check fails on a missing or orphaned kind, a decision of the
 *   hook without a kind, an external way or asking class without one, a deny or ask written outside guided(), and a kind
 *   naming no index line.
 */
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {WRITE_GUIDANCE,GUIDANCE_GROUPS,howOf,guided,kindsOf,askGuidance,writeGuidanceIndex,UNREAD_PREFIX,unreadWay} from '../../../src/write-guidance.mjs';
import {toolDecision,preToolUse,commitRuleDecision,commitChainDecision,commitRecordDecision,reviewWaitDecision,FAILED_CHECK,OVERSIZED_CHECK} from '../../../src/edit-context.mjs';
import {recordOrigin} from '../../../src/review-run.mjs';
import {setup} from '../../helpers/review-run-fixtures.mjs';
import {DENY_KINDS} from '../../../src/external-change-guard.mjs';
import {mergeDecision,ruleGate} from '../../../src/merge-guard.mjs';
import {resumeContext} from '../../../src/resume-context.mjs';
import {RESUME_HOOK_COMMAND,WRITE_GUIDANCE_INDEX_FILE} from '../../../src/project-assets.mjs';
import {runCodexHook,codexToolHook} from '../../../src/codex-hook.mjs';
import {runChecks,compareBaseline,guidanceSources,DEFAULT_GRAPH,DEFAULT_BASELINE} from '../../../scripts/rule-graph-check.mjs';
import {tempDir} from '../../helpers/temp-dir.mjs';

const root=path.resolve(path.dirname(fileURLToPath(__origUrl)),'..');
const SHA='a'.repeat(40);
const bash=(command,cwd)=>({tool_name:'Bash',cwd,tool_input:{command}});
const ENV={ASC_SESSION_NAMING_DENY:'1',ASC_REVIEW_WAIT:'1'};
const q=s=>`'${s.replaceAll("'","'\\''")}'`;
// code four levels of sh -c deep: past the depth the guards read (3)
const nest=c=>[1,2,3,4].reduce(x=>`sh -c ${q(x)}`,c);

// One call per kind, each giving a decision of that kind. dir: a directory with ok.sh (the external examples read files);
// ctx: the test (the commit record example makes an ASC worktree).
function examples(dir,ctx){
 const t=c=>toolDecision(bash(c,dir),{env:ENV});
 const once=Object.assign(()=>true,{given:()=>false,state:()=>'none',source:()=>null});
 const ids={session_id:'s-2594',tool_use_id:'t-2594'};
 const settings=path.join(dir,'settings.json');
 fs.writeFileSync(settings,JSON.stringify({permissions:{deny:['Bash(git commit:*)']}}));
 const WT='/r/repo/.worktrees/20261227_000000-1-x',rr=`node /pkg/bin/asc-v05.mjs review-run ${WT}`,tail=`git -C ${WT} add -A && git -C ${WT} commit -F /tmp/m && ${rr}`;
 const commitRules={env:{CLAUDE_CONFIG_DIR:dir},platform:'linux',managed:path.join(dir,'no-managed.json')};
 return {
  'delete.rewrite':()=>t('rm -rf "$X"'),
  'delete.root':()=>t('rm -rf /'),
  'delete.ask':()=>t(`find -L ${dir}/x -delete`),
  'session.claude':()=>t('claude -p hi'),
  'session.codex':()=>t('codex exec hi'),
  'session.deep':()=>t(nest('claude -p x')),
  'merge.head':()=>t('gh pr merge 1 --merge'),
  'merge.deep':()=>mergeDecision(bash(nest('gh pr merge 12 --merge'),dir),{env:{}}),
  'merge.chosen':()=>mergeDecision(bash('echo pr | xargs -I{} gh {} merge 12',dir),{env:{}}),
  'merge.dialect':()=>mergeDecision(bash(`echo "\${X:-'}"; gh pr merge 12; echo "'}"`,dir),{env:{}}),
  'merge.admin':()=>mergeDecision(bash(`gh pr merge 1 --merge --admin --match-head-commit ${SHA}`,dir),{env:{}}),
  'merge.queue.unreadable':()=>t('gh api graphql --input q.json'),
  'merge.queue.unbound':()=>t("gh api graphql -f query='mutation{enqueuePullRequest(input:{pullRequestId:\"P\"}){clientMutationId}}'"),
  'merge.queue.deep':()=>mergeDecision(bash(nest('gh api graphql -f query=x'),dir),{env:{}}),
  'merge.evidence':()=>t(`gh pr merge 1 --merge --match-head-commit ${SHA}`),
  'ghapi.merge':()=>t('gh api -X PUT repos/o/r/pulls/1/merge'),
  'ghapi.force':()=>t('gh api -X PATCH repos/o/r/git/refs/heads/feature-x -F sha=abc -F force=true'),
  'ghapi.default':()=>t('gh api -X DELETE repos/o/r/git/refs/heads/main'),
  'ghapi.repo':()=>t('gh api -X DELETE repos/o/r'),
  'ghapi.refs':()=>t("gh api graphql -f query='mutation{deleteRef(input:{refId:\"R\"}){clientMutationId}}'"),
  'ghapi.unread':()=>t('gh api -X "$M" repos/o/r/git/refs/heads/x'),
  'gate.merge-grant':()=>ruleGate({...bash(`gh pr merge 1 --merge --match-head-commit ${SHA}`,dir),...ids},{once,env:{}}),
  'gate.model-selection':()=>ruleGate({tool_name:'Agent',tool_input:{model:'opus',prompt:'x'},...ids},{once,env:{}}),
  'gate.unconfirmed':()=>ruleGate(bash(`gh pr merge 1 --merge --match-head-commit ${SHA}`,dir),{once,env:{}}),
  'commit.chain':()=>t(`node /pkg/bin/asc-v05.mjs review-run ${dir} --pre-commit && git add -A && git commit -m x`),
  'commit.operators':()=>commitChainDecision(bash(`${rr} --pre-commit; ${tail}`,'/r/repo'),{commitRules}),
  'commit.between':()=>commitChainDecision(bash(`${rr} --pre-commit && touch ${WT}/f && ${tail}`,'/r/repo'),{commitRules}),
  'commit.record':()=>{
   // an ASC worktree (its origin record) with a change and no passed --pre-commit
   const f=setup(ctx);recordOrigin(f.repo,{base:'main',issue:7,sessionId:null});
   fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a;\n');
   return commitRecordDecision({...bash(`git -C ${f.repo} commit -am x`,f.root),session_id:'s'});
  },
  'commit.rule':()=>commitRuleDecision(dir,dir,{files:[settings]}),
  'review.wait':()=>reviewWaitDecision({tool_name:'Agent',tool_input:{subagent_type:'asc-independent-reviewer',prompt:'x'}},{env:ENV}),
  'review.prepare':()=>reviewWaitDecision({tool_name:'Agent',tool_input:{subagent_type:'asc-independent-reviewer',prompt:'x',run_in_background:false}},{env:ENV}),
  'external.ask':()=>t('npm publish'),
  'external.operation':()=>t('echo push | xargs -I{} git {} --force origin main'),
  [`${UNREAD_PREFIX}written`]:()=>t(`printf '%s\\n' "$c" > s.py && python3 s.py`),
  [`${UNREAD_PREFIX}touched`]:()=>t('cp ok.sh run.sh && bash run.sh'),
  [`${UNREAD_PREFIX}value`]:()=>t('bash -c "$CMD"'),
  [`${UNREAD_PREFIX}stdin`]:()=>t('cat x | npx prettier --stdin-filepath f'),
  [`${UNREAD_PREFIX}input`]:()=>t('ls | xargs gosu app'),
  [`${UNREAD_PREFIX}cut`]:()=>t('echo $(echo $(echo $(echo $(echo ok))))'),
  [`${UNREAD_PREFIX}split`]:()=>t('python3 $S/run.py'),
  [`${UNREAD_PREFIX}file`]:()=>t('cd "$D" && cat ok.sh | sh'),
  [`${UNREAD_PREFIX}loop`]:()=>t('for c in $(cat list); do $c; done'),
  // denyKinds gives 'other' only for a reason it names no way for: no command of today reaches it, so its way is held
  // by the guard's table (DENY_WAYS is built from the same text) and by guided() here.
  [`${UNREAD_PREFIX}other`]:()=>guided('deny',`${UNREAD_PREFIX}other`,'ASCの外部変更の確認：このcommandは中身を読み切れないため実行しない。'),
  'memory.bash':()=>{
   // a Claude Code transcript under <home>/.claude/projects/<project>/ and that project's memory
   const project=path.join(dir,'.claude','projects','-p'),memory=path.join(project,'memory');fs.mkdirSync(memory,{recursive:true});
   return toolDecision({...bash(`echo x >> ${memory}/MEMORY.md`,dir),session_id:'s',transcript_path:path.join(project,'s.jsonl')},{env:ENV,home:dir});
  },
  'check.failed':()=>t(''),
  'check.oversized':()=>OVERSIZED_CHECK,
 };
}

Then(...nodeTest('#2594: every kind has an example whose decision carries the kind and whose reason holds its way',undefined,t=>{
 const dir=tempDir('asc-write-guidance-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.writeFileSync(path.join(dir,'ok.sh'),'echo ok\n');
 const ex=examples(dir,t);
 assert.deepEqual(Object.keys(ex).sort(),Object.keys(WRITE_GUIDANCE).sort(),'an example per kind');
 for(const [kind,call] of Object.entries(ex)){
  const d=call();
  assert.ok(d&&['deny','ask'].includes(d.decision),kind);
  assert.ok(kindsOf(d).includes(kind),`${kind}: ${JSON.stringify(kindsOf(d))}`);
  assert.equal(d.reason.split(howOf(kind)).length-1,1,`${kind}: the reason holds the way exactly once (the code quotes the source, it does not copy it)`);
 }
 assert.deepEqual(DENY_KINDS.map(k=>unreadWay(k)),DENY_KINDS.map(k=>WRITE_GUIDANCE[UNREAD_PREFIX+k].how));
},{mayskip:false}));

Then(...nodeTest('#2594: guided keeps the decision as before and adds a way the reason does not hold',undefined,()=>{
 const kept=guided('deny','delete.rewrite',`x。${howOf('delete.rewrite')}`);
 assert.deepEqual(kept,{decision:'deny',reason:`x。${howOf('delete.rewrite')}`});
 assert.deepEqual(kindsOf(kept),['delete.rewrite']);
 assert.equal(guided('ask','check.failed','y').reason,`y\n${howOf('check.failed')}`);
 assert.throws(()=>guided('allow','check.failed','y'));
 assert.throws(()=>guided('deny','no.such.kind','y'));
 assert.equal(FAILED_CHECK.reason,`ASCの安全判定ができなかった。操作を確かめてから許可する\n${howOf('check.failed')}`);
},{mayskip:false}));

Then(...nodeTest('#2594: an ask gives its way to the model as context; a deny keeps it in the reason',undefined,t=>{
 const dir=tempDir('asc-write-guidance-ask-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const out=JSON.parse(preToolUse(bash('npm publish',dir),{decision:{env:{}},stateDir:path.join(dir,'state')})).hookSpecificOutput;
 assert.equal(out.permissionDecision,'ask');
 assert.ok(out.additionalContext.startsWith(askGuidance(guided('ask','external.ask','r'))),out.additionalContext);
 assert.ok(out.additionalContext.includes(howOf('external.ask')));
 const deny=JSON.parse(preToolUse(bash('rm -rf /',dir),{decision:{env:{}},stateDir:path.join(dir,'state')})).hookSpecificOutput;
 assert.equal(deny.permissionDecision,'deny');assert.ok(deny.permissionDecisionReason.includes(howOf('delete.root')));
 assert.equal(askGuidance(guided('deny','delete.root','r')),'');
 // the asks of one call are combined with all their kinds
 const both=toolDecision(bash(`find -L ${dir}/x -delete; npm publish`,dir),{env:{}});
 assert.equal(both.decision,'ask');assert.deepEqual([...kindsOf(both)].sort(),['delete.ask','external.ask']);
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

Then(...nodeTest('#2594: rule-graph-check fails when a kind, a decision, a way or a class is left without its entry',undefined,async()=>{
 const graph=JSON.parse(fs.readFileSync(path.join(root,DEFAULT_GRAPH),'utf8')),baseline=JSON.parse(fs.readFileSync(path.join(root,DEFAULT_BASELINE),'utf8'));
 const src=await guidanceSources(root);
 const fresh=async(g,s)=>compareBaseline((await runChecks(g,{root,guidance:s})).violations,baseline).new.map(v=>v.key);
 assert.deepEqual(await fresh(graph,src),[]);
 assert.ok(graph.writeGuidance.length===Object.keys(WRITE_GUIDANCE).length);
 // an entry removed from the graph
 assert.deepEqual(await fresh({...graph,writeGuidance:graph.writeGuidance.filter(w=>w.kind!=='delete.root')},src),['missing:delete.root']);
 // a kind of the graph that the module does not have
 assert.deepEqual(await fresh({...graph,writeGuidance:[...graph.writeGuidance,{kind:'x.y',code:'code:src/delete-guard.mjs#deleteDecision'}]},src),['orphan:x.y']);
 // a new decision of the hook, a new external way, a new asking class
 assert.deepEqual(await fresh(graph,{...src,decisions:[...src.decisions,'newDecision']}),['decider:newDecision']);
 assert.deepEqual(await fresh(graph,{...src,denyKinds:[...src.denyKinds,'newWay']}),['unread:newWay']);
 assert.deepEqual(await fresh(graph,{...src,externalDecision:{...src.externalDecision,'new-class':'ask'}}),['class:new-class']);
 // a deny written without guided(), in code (a comment only describes the form)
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

Then(...nodeTest('#2594: Codex turns an ask into a deny and keeps its way to write in the reason',undefined,()=>{
 const ask=guided('ask','external.ask','r');
 const edit=()=>JSON.stringify({hookSpecificOutput:{hookEventName:'PreToolUse',permissionDecision:'ask',permissionDecisionReason:ask.reason,additionalContext:askGuidance(ask)}});
 const out=codexToolHook({hook_event_name:'PreToolUse',tool_name:'Bash',tool_input:{command:'npm publish'}},{edit}).hookSpecificOutput;
 assert.equal(out.permissionDecision,'deny');
 assert.ok(out.permissionDecisionReason.includes(askGuidance(ask)),out.permissionDecisionReason);
},{mayskip:false}));
