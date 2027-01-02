// The merge refusals these tests hold are on only with ASC_MERGE_GUARD=1 (off by default).
process.env.ASC_MERGE_GUARD='1';
/** #2179: the two sections that left the entry (許可されたmerge, サブエージェントのモデル選択) are given whole by the hooks:
 * the UserPromptSubmit hook (src/prompt-context.mjs) on a prompt that speaks of them, the PreToolUse hook at the first
 * `gh pr` command and the first subagent launch (src/merge-guard.mjs), once per session with a shared marker, and
 * merge-check prints the merge section itself (src/action-rules.mjs). */
import {test} from 'node:test';
import {assertLinear} from './helpers/linear-time.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {ruleText,RULES,PROMPT_WORDS,promptWants} from '../src/rule-delivery.mjs';
import {promptContext as rawPromptContext} from '../src/prompt-context.mjs';
import {preToolUse as rawPreToolUse} from '../src/edit-context.mjs';
import {guidanceOf} from '../src/guidance-section.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();
// #2314: merge-check runs outside this repository, so it neither removes nor writes evidence in its shared Git directory.
const MC_CLI=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
import {actionRules} from '../src/action-rules.mjs';
import {SETTINGS_HOOKS,PROMPT_HOOK_COMMAND,PROMPT_CANDIDATES} from '../src/project-assets.mjs';

import {deliveredNotice} from './helpers/delivered-notice.mjs';
const promptContext=deliveredNotice(rawPromptContext,{prompt:true});
const preToolUse=deliveredNotice(rawPreToolUse);
const tmp=()=>tempDir('asc-rule-delivery-');
const blocks=id=>RULES[id].blocks().map(b=>guidanceOf(b).text);
const context=out=>out?JSON.parse(out).hookSpecificOutput.additionalContext:'';
// The CLI as a path that exists: a merge-check marks the rule given only when its CLI path resolves (review, final HEAD M1).
const CLI=JSON.stringify(path.resolve('bin/asc-v05.mjs'));
const bash=(command,sid='s1')=>({session_id:sid,tool_name:'Bash',tool_input:{command},cwd:'/w'});

test('ruleText gives every block of the section, leaves out the blocks already read, and nothing when all are read',()=>{
 const merge=blocks('merge-grant');
 assert.equal(merge.length,6);
 const whole=ruleText('merge-grant',{moment:'m'});
 for(const b of merge)assert(whole.includes(b));
 assert.match(whole,/許可の段階と範囲の全文/);
 const rest=ruleText('merge-grant',{moment:'m',read:t=>t===merge[1]});
 assert(!rest.includes(merge[1])&&rest.includes(merge[0])&&/まだ示していないもの/.test(rest));
 assert.equal(ruleText('merge-grant',{moment:'m',read:()=>true}),'');
 // A read that throws counts as not read.
 assert(ruleText('model-selection',{moment:'m',read:()=>{throw Error('x');}}).includes(blocks('model-selection')[0]));
 // A missing reference is named, not dropped.
 assert.match(ruleText('merge-grant',{moment:'m',packageRoot:tmp()}),/読めなかった。fileで読む: skills\/asc\/references\/merge-grant\.md/);
});

test('merge-check prints the same whole section before a merge',()=>{
 const printed=actionRules('merge');
 for(const b of blocks('merge-grant'))assert(printed.includes(b));
});

test('the prompt hook gives each rule once per session on its words, and nothing else',()=>{
 const stateDir=tmp();
 const merge=context(promptContext({session_id:'p1',prompt:'PR #12はmergeまで許可します'},{stateDir,env:{}}));
 for(const b of blocks('merge-grant'))assert(merge.includes(b));
 assert(!merge.includes(blocks('model-selection')[0]));
 assert.equal(promptContext({session_id:'p1',prompt:'マージして'},{stateDir,env:{}}),'');
 const model=context(promptContext({session_id:'p1',prompt:'実装はサブエージェントに任せて'},{stateDir,env:{}}));
 assert(model.includes(blocks('model-selection')[0]));
 // Off, no session, no prompt, an ordinary prompt: nothing.
 assert.equal(promptContext({session_id:'p2',prompt:'マージ'},{stateDir,env:{ASC_PROMPT_CONTEXT:'off'}}),'');
 assert.equal(promptContext({prompt:'マージ'},{stateDir,env:{}}),'');
 assert.equal(promptContext({session_id:'p3',prompt:'gcdを追加して'},{stateDir,env:{}}),'');
 assert.equal(promptContext(null,{stateDir,env:{}}),'');
 // review r4 M2: a prompt the secret guard blocks gives nothing and does not use the rule up.
 const secret='このtoken ghp_abcdefghijklmnopqrstuvwxyz0123456789 で認証してmergeまで許可';
 assert.equal(promptContext({session_id:'p5',prompt:secret},{stateDir,env:{}}),'');
 assert(context(promptContext({session_id:'p5',prompt:'mergeまで許可'},{stateDir,env:{}})).includes(blocks('merge-grant')[0]));
 // With the guard off for this person, the prompt is sent and the rule comes with it.
 assert(context(promptContext({session_id:'p6',prompt:secret},{stateDir,env:{ASC_SECRET_GUARD:'0'}})).includes(blocks('merge-grant')[0]));
 // The output is UserPromptSubmit context, never a block.
 const out=JSON.parse(promptContext({session_id:'p4',prompt:'release'},{stateDir,env:{}}));
 assert.equal(out.hookSpecificOutput.hookEventName,'UserPromptSubmit');assert.equal(out.decision,undefined);
});

// #2179: `merge` as a part of a name (a file, a path, an identifier) gave the whole merge rule to a task that never merges.
// Only those name shapes are left out; a doubtful shape gives the rule (the first gh pr and merge-check give it too).
test('the prompt hook gives the merge rule on merge as a word, not on merge inside a name',()=>{
 const stateDir=tmp();
 const gives=(prompt,k)=>context(promptContext({session_id:`mw-${k}`,prompt},{stateDir,env:{}})).includes(blocks('merge-grant')[0]);
 const words=['mergeして','PRをmergeまで進めて','merge the PR','Merged?','MERGEして','マージして','auto-mergeを有効にして','merge-checkを実行して',
  'git merge main','`gh pr merge 3`を実行して','`merge`して','commit/push/mergeまで','src/mergeを直して','/merge','mergedの状態を見る','automergeを使う',
  'mergeTagsを直したらmergeして','the merge. Then stop','merge-utilsを直して','MERGED?','MERGESの扱い','#12mergeして','PR#2179mergeまで',
  // Review M1 (#2179): merge as a word just before `(`, an upper-case word, or a number gives the rule.
  'PRをmerge(squash)してください','PRをmerge (squash)してください','レビューが通ったらmergeOKです','mergePRして','mergePRsを進めて',
  'merge2件目を進めて','merge1回目','merge2を足して','merge(してよい)','merge(全部)して','1.mergeして','merge(','Please merge.Then stop','`a`とmerge(squash)して','手順の`merge(squash)して','merge(squash, ブランチ削除)して',
  'v1.2mergeして','0.5.400mergeして','_merge_して','__merge__して',
  // Review M1 (#2179, second review): ASCII arguments with a comma outside a code span, and a closed code span used as the
  // verb of the request, are doubtful shapes: they give the rule. Only merge() and a code span read as code are names.
  'PRをmerge(squash, delete branch)してください','Please merge(squash, no-ff).','PRをmerge (squash, delete branch)してください',
  '`merge(squash)`して','PRを`merge(squash, no-ff)`してください','Please `merge(squash)` the PR','`merge(squash)`',
  'merge(a, b)の戻り値を直して','merge2(a, b)を直して','merge(squash)して',
  '`merge(squash)`をしてください','`merge(squash)`を実行して','`merge(squash, no-ff)`をお願いします','`merge(squash)`とpushをして',
  '`merge(squash)`の実行をお願いします','`merge(squash)`はお願いします',
  // A nonempty call in a code span without an explicit code label or property is ambiguous.
  '`merge(x)`を直して','`merge(x)`が落ちる','`merge(x)`を呼んで','`merge(x)`は配列を返す'];
 const names=['mergeTagsを直して','merge-utils.jsのbugを直して','src/merge.tsを直して','auto_mergeの値を直して','mergeSort関数を追加して','deepMergeを追加して',
  'lodash.mergeを使って','./merge/index.tsを読んで','merge_utilsの名前を変えて','C:\\src\\merge\\a を開いて','`mergeTags`と`merge-utils.js`を直して',
  '~/x/mergeを読んで','/usr/lib/merge/aを読んで','MERGE_TOOLを設定して','$mergeを読んで',
  'merge()を呼んで','関数`merge(x)`を直して','`merge(a, b)`の戻り値を直して','関数`merge(x)`が落ちる','関数`merge(x)`を呼んで','関数`merge(x)`は配列を返す','merge2()を呼んで','merge2.jsを直して','merge2_utilsを直して','merge_2を直して',
  'v2merge.tsを直して','x__merge__の定義を読んで'];
 words.forEach((p,k)=>assert(gives(p,`w${k}`),`a word: ${p}`));
 names.forEach((p,k)=>assert(!gives(p,`n${k}`),`a name: ${p}`));
 // The table, without the hook: promptWants is what the hook asks.
 for(const p of words)assert(promptWants('merge-grant',p),p);
 for(const p of names)assert(!promptWants('merge-grant',p),p);
 // Properties: a name beside a word never takes the rule away, and a space between merge and its note changes nothing.
 // (A word with an unclosed backtick is left out: the next text's backtick closes it into a code span, as Markdown reads it.)
 const balanced=s=>(s.match(/`/g)??[]).length%2===0;
 for(const n of names)for(const w of words.filter(balanced))assert(promptWants('merge-grant',`${n}。${w}`)&&promptWants('merge-grant',`${w}。${n}`),`${n} / ${w}`);
 for(const p of words.filter(w=>/merge\(/.test(w)))assert(promptWants('merge-grant',p.replace('merge(','merge (')),p);
 // Only merge is narrowed: the other words and the model rule are as before.
 assert(promptWants('merge-grant','releaseNotes.mdを直して')&&promptWants('model-selection','subagent.tsを直して'));
});

test('the light tasks of the bench speak of neither rule',()=>{
 for(const t of ['T1','T2','T3','T4']){
  const prompt=fs.readFileSync(new URL(`../bench/tasks/${t}/prompt.txt`,import.meta.url),'utf8');
  for(const [id,re] of Object.entries(PROMPT_WORDS))assert(!re.test(prompt),`${t} matches ${id}`);
 }
});

test('the first gh pr command gives the merge rule once, shared with the prompt hook; merge-check marks it without giving it',()=>{
 const stateDir=tmp();
 const first=context(preToolUse(bash('gh pr view 12 --json state'),{stateDir}));
 for(const b of blocks('merge-grant'))assert(first.includes(b));
 const noRule=out=>!context(out).includes('許可の段階と範囲');
 assert(noRule(preToolUse(bash('gh pr checks 12'),{stateDir})));
 assert.equal(promptContext({session_id:'s1',prompt:'mergeして'},{stateDir,env:{}}),'');
 // Not a gh pr command, or its help: nothing.
 assert.equal(context(preToolUse(bash('gh issue view 3','s2'),{stateDir})),'');
 assert.equal(context(preToolUse(bash('gh pr view --help','s2'),{stateDir})),'');
 // The CLI owns the normal output; only its recorded result proves delivery.
 const cliTranscript=path.join(stateDir,'cli-delivery.jsonl');fs.writeFileSync(cliTranscript,'');
 assert(noRule(preToolUse({...bash(`node ${CLI} merge-check o/r 1 --head x --base main --light`,'s3'),tool_use_id:'cli3',transcript_path:cliTranscript},{stateDir})));
 fs.writeFileSync(cliTranscript,JSON.stringify({type:'user',message:{role:'user',content:[{type:'tool_result',tool_use_id:'cli3',content:actionRules('merge')}]}})+'\n');
 // Review (final HEAD) M1: a CLI path that does not resolve (here, relative to the hook's cwd /w) or cannot be checked
 // prints nothing: the hook gives the rule.
 for(const [k,c] of ['node bin/asc-v05.mjs merge-check o/r 1 --head x --base main --light','node ~/x/bin/asc-v05.mjs merge-check o/r 1 --head x --base main --light','node "$D/bin/asc-v05.mjs" merge-check o/r 1 --head x --base main --light'].entries())
  assert(context(preToolUse(bash(c,`s3-${k}`),{stateDir})).includes(blocks('merge-grant')[0]),c);
 assert(!context(preToolUse({...bash('gh pr view 1','s3'),tool_use_id:'read3',transcript_path:cliTranscript},{stateDir})).includes(blocks('merge-grant')[1]));
 // review M1: merge-check --after-merge prints only the post-merge rules, and a merge-check whose stderr is thrown away
 // prints nothing the model reads: both give the rule like a gh pr command.
 assert(context(preToolUse(bash('node bin/asc-v05.mjs merge-check o/r 1 --head x --base main --after-merge','s4'),{stateDir})).includes(blocks('merge-grant')[0]));
 for(const [k,redirect] of ['2>/dev/null','>/dev/null 2>&1','1>/dev/null 2>&1','2>err.txt','&>/dev/null'].entries())
  assert(context(preToolUse(bash(`node bin/asc-v05.mjs merge-check o/r 1 --head x --base main --light ${redirect}`,`s5-${k}`),{stateDir})).includes(blocks('merge-grant')[0]),redirect);
 assert(context(preToolUse(bash('out=$(node bin/asc-v05.mjs merge-check o/r 1 --head x --base main --light)','s6'),{stateDir})).includes(blocks('merge-grant')[0]));
 // re-check L (r3): bash's |& pipes stderr too, where tail or grep may cut it.
 assert(context(preToolUse(bash('node bin/asc-v05.mjs merge-check o/r 1 --head x --base main --light |& tail -5','s8'),{stateDir})).includes(blocks('merge-grant')[0]));
 // review r4 M1: a merge-check that may not run (after &&, ||, ;, in if) gives the rule (#2565: the cd goes to a directory
 // that is there; after a cd to one that is not, the external-change guard refuses the script whose place is not known).
 for(const [k,c] of ['gh pr checks 1 --watch && node bin/asc-v05.mjs merge-check o/r 1 --head x --base main --light','false || node bin/asc-v05.mjs merge-check o/r 1 --head x --base main --light','cd /; node bin/asc-v05.mjs merge-check o/r 1 --head x --base main --light','if true; then node bin/asc-v05.mjs merge-check o/r 1 --head x --base main --light; fi','node bin/asc-v05.mjs merge-check o/r 1 --head x --base main --light &'].entries())
  assert(context(preToolUse(bash(c,`s9-${k}`),{stateDir})).includes(blocks('merge-grant')[0]),c);
 // review r5 L4: run in the background, its stderr may not come back with the result.
 { const b=bash('node bin/asc-v05.mjs merge-check o/r 1 --head x --base main --light','s9-bg');b.tool_input.run_in_background=true;
  assert(context(preToolUse(b,{stateDir})).includes(blocks('merge-grant')[0])); }
 // A plain merge-check, also piped with | (stdout only; its stderr is not piped), marks it given.
 assert(noRule(preToolUse(bash(`node ${CLI} merge-check o/r 1 --head x --base main --light | jq .`,'s7'),{stateDir})),'stdout piping keeps the CLI-owned rule on stderr without duplicating it');
 // A subagent has its own Context: it gets the rule itself.
 assert(context(preToolUse({...bash('gh pr view 1'),agent_id:'a1'},{stateDir})).includes(blocks('merge-grant')[0]));
});

// Review (final HEAD) M1: the hook marks the rule given at a merge-check whose arguments it does not parse, so the CLI
// prints the rules also when it stops at a usage error (not for --after-merge, which prints only its own rules, or help).
test('merge-check prints the merge rules also when its arguments are wrong',()=>{
 const first=blocks('merge-grant')[0];
 for(const args of [['o/r','1','--reveiw-status','s.json','--head','x','--base','main'],['o/r','x','--head','x','--base','main','--light'],['o/r','1','--head']]){
  const r=spawnSync(process.execPath,[MC_CLI,'merge-check',...args],{encoding:'utf8',cwd:os.tmpdir()});
  assert.notEqual(r.status,0,args.join(' '));assert(r.stderr.includes(first),args.join(' '));assert.match(r.stderr,/Usage:/);
 }
 const after=spawnSync(process.execPath,[MC_CLI,'merge-check','o/r','1','--head','--after-merge'],{encoding:'utf8',cwd:os.tmpdir()});
 assert(!after.stderr.includes(first));
});

test('the first subagent launch gets the model rule as context, once; a refused merge is refused for its binding only',()=>{
 const stateDir=tmp(),model=blocks('model-selection')[0];
 const hook=input=>JSON.parse(preToolUse(input,{stateDir})||'{"hookSpecificOutput":{}}').hookSpecificOutput;
 const agent=sid=>({session_id:sid,tool_name:'Agent',tool_input:{description:'x',prompt:'y',subagent_type:'general-purpose',model:'opus'},cwd:'/w'});
 // #2681: the rule is not a refusal; it comes with the first launch as context, and the next launch gets no rule.
 const first=hook(agent('m1'));
 assert.equal(first.permissionDecision,undefined);assert(first.additionalContext.includes(model));
 assert.equal(hook(agent('m1')).permissionDecision,undefined);assert.equal(context(preToolUse(agent('m1'),{stateDir})),'');
 // #2179: a host-session launch without --model chooses no model (ASC decides it): no rule, and the rule is not used up.
 assert.equal(context(preToolUse(bash("node bin/asc-v05.mjs host-session claude /w --name '1 x' --prompt-file p --output-dir o",'m2'),{stateDir})),'');
 const named=hook(bash("node bin/asc-v05.mjs host-session codex /w --name '1 x' --model m --prompt-file p --output-dir o",'m2'));
 assert.equal(named.permissionDecision,undefined);assert(named.additionalContext.includes(model));
 // #2716: a gh pr merge without --match-head-commit is refused for its binding only (merge-check gives the merge rule,
 // and the merge guard requires its pass); the merge rule then comes with the first gh pr command, as context.
 const denied=hook(bash('gh pr merge 12 --merge','m3'));
 assert.equal(denied.permissionDecision,'deny');
 assert(denied.permissionDecisionReason.includes('--match-head-commit')&&!denied.permissionDecisionReason.includes(blocks('merge-grant')[0]));
});

// Review (final HEAD) L2: the shell pre-filter (PROMPT_CANDIDATES of src/project-assets.mjs) and PROMPT_WORDS are two
// lists; every word of either, with and without its optional letters, is a hit of the other, so neither drifts alone.
test('the shell pre-filter and PROMPT_WORDS hold the same words',()=>{
 const forms=alt=>[alt.replace(/(.)\?/g,'$1'),alt.replace(/.\?/g,'')];
 const words=re=>re.source.split('|');
 const shell=new RegExp(PROMPT_CANDIDATES,'i'),js=Object.values(PROMPT_WORDS);
 for(const re of js)for(const alt of words(re))for(const w of forms(alt))assert(shell.test(w),`PROMPT_WORDS has ${w}; the shell pre-filter does not`);
 for(const alt of PROMPT_CANDIDATES.split('|').filter(a=>!a.includes('\\\\u')))for(const w of forms(alt))assert(js.some(re=>re.test(w)),`the shell pre-filter has ${w}; PROMPT_WORDS does not`);
});

test('the prompt hook is a default UserPromptSubmit hook whose shell starts Node only on its words',()=>{
 const hook=SETTINGS_HOOKS.promptHook;
 assert.equal(hook.event,'UserPromptSubmit');assert.equal(hook.flag,'--no-prompt-context-hook');assert.equal(hook.optIn,undefined);
 const dir=tmp();fs.mkdirSync(path.join(dir,'.agent-skill-chain/bin'),{recursive:true});
 fs.writeFileSync(path.join(dir,'.agent-skill-chain/bin/asc.mjs'),"process.stdout.write('RAN');\n");
 const run=(input,env={})=>spawnSync('/bin/sh',['-c',PROMPT_HOOK_COMMAND],{input,encoding:'utf8',env:{PATH:process.env.PATH,CLAUDE_PROJECT_DIR:dir,...env}});
 const json=prompt=>JSON.stringify({session_id:'x',prompt});
 assert.equal(run(json('PR #12をマージして')).stdout,'RAN');
 // A JSON escape of the same word.
 assert.equal(run(json('PR #12をマージして').replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))).stdout,'RAN');
 assert.equal(run(json('Merge it')).stdout,'RAN');
 assert.equal(run(json('サブエージェントに任せて')).stdout,'RAN');
 for(const r of [run(json('gcdを追加して')),run(json('マージ'),{ASC_PROMPT_CONTEXT:'0'})]){assert.equal(r.stdout,'');assert.equal(r.status,0);}
});

test('ordinary requests following a code span still receive merge guidance',()=>{
 for(const prompt of ['`merge(squash)`は必ずお願いします','`merge(squash)`はレビュー後にお願いします','`merge(squash)`が終わったら報告して','`merge(squash)`の許可を確認して','`merge(x)`が落ちる','`merge(x)`は配列を返す'])assert.equal(promptWants('merge-grant',prompt),true,prompt);
 for(const prompt of ['`merge(a, b)`の戻り値を直して','関数`merge(x)`が落ちる','関数`merge(x)`は配列を返す'])assert.equal(promptWants('merge-grant',prompt),false,prompt);
});

test('an explicitly labelled code reference is independent of the explanatory wording and value',()=>{
 for(const value of ['配列','null','undefined','false','0','空文字列','Map<string, number>','入力を整形した値','null または false','`null`']){
  for(const ending of ['','。','ので呼出し側を直してください']){
   const prompt=`関数\`merge(x)\`は${value}を返す${ending}`;
   assert.equal(promptWants('merge-grant',prompt),false,prompt);
  }
 }
});

test('conditional requests following a code span retain their guidance',()=>{
 for(const condition of ['が失敗したら再試行してください','が終わったら報告して','が失敗する場合は確認して','が失敗するので再試行してください','は結果を返したら報告して','は結果を返すまで待ってください','は結果を返すまで待って次の結果を返す']){
  const prompt=`PR #12の\`merge(squash)\`${condition}`;
  assert.equal(promptWants('merge-grant',prompt),true,prompt);
 }
});

test('a separate explanation cannot change the classification of an operation request',()=>{
 const requests=['PR #12の`merge(squash)`が失敗したら再試行してください','PR #12の`merge(squash)`はレビュー後に進めてください','PR #12の`merge(squash)`はレビュー後に進めて'];
 for(const request of requests){
  assert(promptWants('merge-grant',request),request);
  for(const explanation of ['（APIはnullを返すので注意）','(APIはnullを返すので注意)','【APIはnullを返すので注意】','。APIはnullを返すので注意','\nAPIはnullを返すので注意',' APIはnullを返すので注意',' 追加の説明はnullを返すので注意',' このAPIはnullを返すので注意',' そのAPIはnullを返すので注意',' こちらはnullを返すので注意','（関数`merge(x)`はfalseを返す）']){
   assert(promptWants('merge-grant',request+explanation),explanation);
  }
 }
 const stateDir=tmp();
 const output=promptContext({session_id:'request-with-aside',prompt:requests[0]+'（APIはnullを返すので注意）'},{stateDir,env:{}});
 assert(context(output).includes(blocks('merge-grant')[0]));
});

test('a labelled code description needs no particular predicate form or value syntax',()=>{
 for(const predicate of ['失敗した','失敗しました','落ちた','落ちました','例外を投げた','例外を出しました']){
  const description=`関数\`merge(x)\`が${predicate}。原因を調べてください`;
  assert.equal(promptWants('merge-grant',description),false,description);
 }
 for(const value of ['[1, 2]','配列(空の場合もある)','Map<string, number>','Array<Result[]>','`null`']){
  const description=`関数\`merge(x)\`は${value}を返す。関数\`merge(y)\`が失敗しました。`;
  assert.equal(promptWants('merge-grant',description),false,description);
 }
 for(const description of ['関数`merge(x)`が失敗しましたので原因を調べてください','関数`merge(x)`は入力してくださいという文字列を返す'])assert.equal(promptWants('merge-grant',description),false,description);
 const output=promptContext({session_id:'past-code-description',prompt:'関数`merge(x)`が失敗しました。原因を調べてください'},{stateDir:tmp(),env:{}});
 assert.equal(context(output),'');
});

test('only an explicit code label or code property excludes a nonempty call in a span',()=>{
 for(const label of ['関数','メソッド','function ','method ']){
  for(const description of ['を直して','が失敗しましたので原因を調べてください','は入力してくださいという文字列を返す']){
   assert.equal(promptWants('merge-grant',`${label}\`merge(x)\`${description}`),false);
  }
 }
 for(const property of ['戻り値','引数','定義','実装','型'])assert.equal(promptWants('merge-grant',`\`merge(x)\`の${property}を確認して`),false);
 for(const prompt of ['`merge(x)`を直して','`merge(x)`を呼んで','`merge(x)`が落ちる','`merge(x)`はnullを返す','PR #12の関数`merge(squash)`を実行して','PR #12の`merge(squash)`の実装を進めて'])assert.equal(promptWants('merge-grant',prompt),true,prompt);
 for(const prompt of ['PR #12のmerge-utils.jsを直して','PR #12のmerge()を呼んで'])assert.equal(promptWants('merge-grant',prompt),false,prompt);
 // An explicit code label belongs to its own span, not an earlier operation request.
 assert(promptWants('merge-grant','`merge(squash)`して。関数`merge(x)`はnullを返す。'));
});

test('explicit pull-request structural words have the same conservative call-reference boundary',()=>{
 for(const reference of ['PR','pull request','pull-request','プルリクエスト']){
  for(const prompt of [`${reference} #12の関数\`merge(squash)\`を実行して`,`${reference} #12の\`merge(squash)\`の実装を進めて`])assert(promptWants('merge-grant',prompt),reference);
  for(const prompt of [`${reference} #12のmerge-utils.jsを直して`,`${reference} #12のmerge()を呼んで`])assert(!promptWants('merge-grant',prompt),reference);
 }
});

test('prompt merge classification scans repeated names and code spans in linear work',()=>{
 for(const [label,make] of [
  ['one long name',n=>'merge'.repeat(n)],
  ['one closed code span',n=>'`'+('merge(x) '.repeat(n))+'`の戻り値を直して'],
  ['many separated names',n=>('src/merge/file.ts ').repeat(n)],
  ['many explicit code labels',n=>('関数`merge(x)`はnullを返す。').repeat(n)],
  ['many incomplete descriptions',n=>('`merge(x)`は長い説明の途中').repeat(n)],
  ['many separate explanations',n=>('`merge(squash)`は進めてください（APIはnullを返すので注意）').repeat(n)],
  ['many label spaces',n=>('関数'+(' '.repeat(20))+'`merge(x)`。').repeat(n)],
 ])assertLinear(text=>promptWants('merge-grant',text),make,label,1000);
});

test('ordinary merge-check emits its rule once through CLI stderr without hook duplication',()=>{
 const stateDir=tmp(),command=`node ${MC_CLI} merge-check o/r 1 --head`;
 const hook=context(rawPreToolUse({...bash(command,'cli-once'),tool_use_id:'cli-call'},{stateDir,decision:{env:{}}}));
 const cli=spawnSync(process.execPath,[MC_CLI,'merge-check','o/r','1','--head'],{encoding:'utf8',cwd:os.tmpdir()});
 assert.notEqual(cli.status,0);const block=blocks('merge-grant')[0];
 assert.equal((hook+cli.stderr).split(block).length-1,1);
});
