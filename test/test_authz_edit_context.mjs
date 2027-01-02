import {deliveredNotice} from './helpers/delivered-notice.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {cpuTime} from './helpers/load-bounds.mjs';
/**
 * #2179: the authorization rules (implementation.md 認可を変えるとき) come with the first edit of code whose own text (the
 * edit tool's input) names authorization by a narrow set of words, or whose path does (also at `start --path`); once per
 * session through the same marker; only guidance (no deny, no ask), fail-open, and over the size cap the text is not read.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {AUTHZ_LINE_MAX,authzEditWord,authzPathName} from '../src/authz-line.mjs';
import {isAuthzPath,sectionText,sectionsFor} from '../src/guidance-section.mjs';
import {editAuthzWord,editContext as rawEditContext,preToolUse as rawPreToolUse} from '../src/edit-context.mjs';
import {startGuidance} from '../src/worktree-execution.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();
const editContext=deliveredNotice(rawEditContext,{object:true});
const preToolUse=deliveredNotice(rawPreToolUse);
const root=fileURLToPath(new URL('..',import.meta.url));
const rules=sectionText(fs.readFileSync(path.join(root,'skills/asc/references/implementation.md'),'utf8'),'認可を変えるとき');
const state=t=>{const dir=tempDir('asc-authz-edit-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return {stateDir:path.join(dir,'state'),dir,probe:()=>({docker:false,workspace:false})};};
const ctx=out=>JSON.parse(out).hookSpecificOutput;
const edit=(sid,file,tool_input,tool_name='Edit')=>({session_id:sid,cwd:'/w',tool_name,tool_input:{file_path:`/w/${file}`,...tool_input}});

test('the narrow words: can-compounds, .can( and the authorization words hit; words inside other words, comments, role attributes and header names do not',()=>{
 for(const [text,word] of [['export function canEdit(user,doc){','canEdit'],['def can_delete(user):','can_delete'],['if(userCanEdit)','userCanEdit'],['ability.can("edit", doc)','.can('],
  ['hasPermission(u,"x")','hasPermission'],['user.roles.includes("admin")','roles'],['import {rbac} from "./x"','rbac'],['authorize(req)','authorize'],['class PostPolicy','PostPolicy'],
  ['const privileged=true','privileged'],['x(); // permission','permission'],['const acl=[]','acl'],["user.role = 'admin'",'role'],["if(u.role==='admin')",'role'],["<a href='x'>{user.role='y'}</a>",'role']])
  assert.equal(authzEditWord(text),word,text);
 // Decided misses (pinned): words inside a longer word, comment lines (as risk-check's authzLine), an inline /* */ comment,
 // an HTML/JSX role attribute, hyphenated HTTP header names and policy after a word that names no authorization.
 for(const text of ['const canvas=getCanvas();cancel();scan(x);scanner.canonical()','oracle miracle obstacle','can()','// canEdit changes here','# role check','  * permission of the user','/* roles */',
  'x(1 /* role */)','<div role="button" aria-label="x">','<Box role={kind}/>','<li class="a" role="tab">',"res.setHeader('Content-Security-Policy', v)",'Permissions-Policy: x','retryPolicy cachePolicy','user.account.access allow auth'])
  assert.equal(authzEditWord(text),null,text);
 // Accepted extra hits (#2179 review L3): one more guidance in the session, never a decision.
 for(const [text,word] of [['if(canUndo())','canUndo'],["messages.push({role:'assistant',content})",'role']])assert.equal(authzEditWord(text),word,text);
 // A line over AUTHZ_LINE_MAX is not read, and the patterns stay fast on the worst lines (review L4).
 assert.equal(authzEditWord('x'.repeat(AUTHZ_LINE_MAX)+' canEdit()'),null);
 assert.equal(authzEditWord('x'.repeat(AUTHZ_LINE_MAX-12)+' canEdit()'),'canEdit');
 // #2427: the CPU time of this process, not the wall clock a loaded machine stretches (the bound is as before)
 const ms=cpuTime(()=>{for(const text of ['a-'.repeat(32768),('a-'.repeat(1999)+'\n').repeat(16),('/*'.repeat(1999)+'\n').repeat(16),('role={'.repeat(666)+'\n').repeat(16)])authzEditWord(text);});
 assert(ms<2000,`${ms} ms of CPU`);
});

test('the authorization path: narrow words in a code path (tests too), access.<ext> and access-control; not documents, data-access or other code',()=>{
 for(const p of ['src/access.mjs','src/permissions.mjs','app/policies/post_policy.rb','src/auth/rbac.ts','src/accessControl.ts','src/access/check.ts','app/Policies/UserPolicy.php','test/permissions.test.mjs','docs/permissions.ipynb'])
  assert(isAuthzPath(p),p);
 for(const p of ['src/doc.mjs','src/data-access/repo.ts','src/accessibility.ts','src/retry-policy.ts','docs/permissions.md','roles/web/tasks/main.yml','src/canvas.ts'])
  assert(!isAuthzPath(p),p);
 assert(authzPathName('docs/permissions.md'),'the name alone matches; the caller keeps it to code');
 assert(sectionsFor(['src/access.mjs']).some(s=>s.id==='authz'));
 assert(!sectionsFor(['src/doc.mjs']).some(s=>s.id==='authz'));
 assert(startGuidance(['src/access.mjs']).sections.includes('認可を変えるとき'),'start --path names the section (A)');
 assert(!startGuidance(['src/doc.mjs']).sections.includes('認可を変えるとき'));
 assert(!startGuidance([]).sections.includes('認可を変えるとき'),'start without --path: not given');
});

test('an edit whose own text names authorization gives the rules once per session; old_string alone, Write content and MultiEdit edits count',t=>{
 const opts=state(t);
 // canEdit only in old_string (the line being replaced) of a plain path (src/doc.mjs, the #2116 case).
 const first=editContext(edit('s','src/doc.mjs',{old_string:'export function canEdit(user,doc){',new_string:'export function check(user,doc){'}),opts);
 assert.deepEqual(first.sections,['precheck','method','authz','implementation']);
 const c=ctx(first.output);
 assert.equal(c.permissionDecision,undefined);
 assert(c.additionalContext.includes(`ASCの案内（skills/asc/references/implementation.md#認可を変えるとき。書き込む内容に認可の語（\`canEdit\`）があるので示す節。この案内はその編集の後に届く。`));
 assert(c.additionalContext.includes('\n'+rules),'the whole section');
 assert.equal(editContext(edit('s','src/doc.mjs',{old_string:'a',new_string:'canEdit(u,d)'}),opts).output,'','once per session');
 const write=editContext(edit('w','src/doc.mjs',{content:'export const canEdit=(u,d)=>u.id===d.ownerId;\n'},'Write'),opts);
 assert(write.sections.includes('authz'),'Write content');
 const multi=editContext(edit('m','src/doc.mjs',{edits:[{old_string:'a',new_string:'b'},{old_string:'c',new_string:'if(!hasRole(user))return false;'}]},'MultiEdit'),opts);
 assert(multi.sections.includes('authz'),'MultiEdit edits');
 const nb=editContext({session_id:'n',cwd:'/w',tool_name:'NotebookEdit',tool_input:{notebook_path:'/w/nb/permissions.ipynb',new_source:'x = 1'}},opts);
 assert(nb.sections.includes('authz'),'a notebook path that names authorization');
 const nbText=editContext({session_id:'n2',cwd:'/w',tool_name:'NotebookEdit',tool_input:{notebook_path:'/w/nb/analysis.ipynb',new_source:'can_edit(u)'}},opts);
 assert(nbText.sections.includes('authz'),'NotebookEdit new_source');
 assert(editContext({session_id:'n3',cwd:'/w',tool_name:'NotebookEdit',tool_input:{notebook_path:'/w/docs/analysis.ipynb',new_source:'can_edit(u)'}},opts).sections.includes('authz'),'a notebook under docs/');
 // A later edit naming authorization after the other sections were given: the rules alone.
 editContext(edit('l','src/a.mjs',{old_string:'a',new_string:'b'}),opts);
 const later=editContext(edit('l','src/a.mjs',{old_string:'b',new_string:'if(user.can("edit"))'}),opts);
 assert.deepEqual(later.sections,['authz']);
 // A Bash command that statically writes code (a here-document, as a real-host run did) is read the same way; one that
 // writes a document, or that writes nothing, is not.
 const heredoc="cat > src/doc.mjs <<'E'\nexport function canEdit(user,doc){return false;}\nE";
 const bash=(sid,command)=>editContext({session_id:sid,cwd:'/w',tool_name:'Bash',tool_input:{command}},opts);
 const b=bash('b',heredoc);assert(b.sections.includes('authz'),'heredoc');
 assert(ctx(b.output).additionalContext.includes('書き込む内容に認可の語（`canEdit`）'));
 assert(bash('b2',"sed -i '' 's/canEdit/mayEdit/' src/doc.mjs").sections.includes('authz'),'sed -i');
 assert(!(bash('b3',"cat > README.md <<'E'\ncanEdit\nE").sections??[]).includes('authz'),'a document');
 assert.equal(bash('b4','grep -n canEdit src/doc.mjs').output,'','no write: nothing');
 // The whole command is read (review L2, accepted): a word elsewhere in a command that writes code counts too.
 assert(bash('b5',"sed -i '' 's/a/b/' src/a.mjs && git commit -m 'fix permission check'").sections.includes('authz'));
 assert(!(bash('b6',"cat > src/doc.mjs <<'E'\n"+'x'.repeat(65536)+'\ncanEdit()\nE').sections??[]).includes('authz'),'a command over the cap');
 // A subagent gets them once itself.
 assert(editContext({...edit('s','src/doc.mjs',{old_string:'a',new_string:'canEdit()'}),agent_id:'sub'},opts).sections.includes('authz'));
});

test('no rules for an edit without the words, a document, an ASC/Host file, or over the size cap; the path and the text share one marker',t=>{
 const opts=state(t);
 const none=editContext(edit('a','src/doc.mjs',{old_string:'const canvas=1',new_string:'cancel(); scan();\n// canEdit later'}),opts);
 assert(!none.sections.includes('authz'));
 assert(!(editContext(edit('b','README.md',{old_string:'a',new_string:'the canEdit permission'}),opts).sections??[]).includes('authz'),'a document');
 assert.equal(editContext(edit('c','.claude/hooks/x.mjs',{old_string:'a',new_string:'canEdit()'}),opts).output,'','an ASC/Host file');
 const big='x'.repeat(65536)+'\ncanEdit(u,d)';
 assert(!editContext(edit('d','src/doc.mjs',{content:big},'Write'),opts).sections.includes('authz'),'over the cap: not read');
 assert.equal(editAuthzWord({tool_input:{content:'canEdit()\n'+'\n'.repeat(65536-9)}},['src/doc.mjs']),null);
 assert.equal(editAuthzWord({tool_input:{content:'canEdit()\n'+'\n'.repeat(65536-10)}},['src/doc.mjs']),'canEdit','exactly at the cap: read');
 assert.equal(editAuthzWord({tool_input:{old_string:'canEdit()',new_string:'\n'.repeat(65536-8)}},['src/doc.mjs']),null,'the cap is over all texts together');
 assert.equal(editAuthzWord({tool_input:{content:'canEdit()'}},['src/doc.mjs']),'canEdit');
 // start --path of an authorization path gives the rules at the start; an edit naming it later does not repeat them.
 const start=editContext({session_id:'e',cwd:'/w',tool_name:'Bash',tool_input:{command:'node .agent-skill-chain/bin/asc.mjs start /w --path src/access.mjs'}},opts);
 assert(start.sections.includes('authz'));
 assert(ctx(start.output).additionalContext.includes('startの--path src/access.mjs に当てはまる節'));
 assert(!(editContext(edit('e','src/doc.mjs',{old_string:'a',new_string:'canEdit()'}),opts).sections??[]).includes('authz'));
 // A path match at the edit is labelled by the path.
 const byPath=editContext(edit('f','src/permissions.mjs',{old_string:'a',new_string:'canEdit()'}),opts);
 assert(byPath.sections.includes('authz'));assert(ctx(byPath.output).additionalContext.includes('ASCの案内（編集するpath src/permissions.mjs に当てはまる節。'));assert(ctx(byPath.output).additionalContext.includes('#認可を変えるとき】'));
});

test('fail-open: an error in reading the text gives the other sections and no rules; the hook never denies or asks an edit',t=>{
 const opts=state(t);
 const bad={get old_string(){throw new Error('boom');}};
 const r=editContext({session_id:'x',cwd:'/w',tool_name:'MultiEdit',tool_input:{file_path:'/w/src/doc.mjs',edits:[bad]}},opts);
 // An edit text that cannot be read also gives the logs paragraph (C5 fail-open).
 assert.deepEqual(r.sections,['precheck','method','implementation','impl-logs']);
 for(const tool_name of ['Edit','Write','MultiEdit']){
  const out=preToolUse({session_id:`p-${tool_name}`,cwd:'/w',tool_name,tool_input:{file_path:'/w/src/doc.mjs',old_string:'a',new_string:'canEdit(u,d)',content:'canEdit(u,d)',edits:[{old_string:'a',new_string:'canEdit(u,d)'}]}},opts);
  const h=ctx(out);
  assert.equal(h.permissionDecision,undefined,tool_name);assert(h.additionalContext.includes('#認可を変えるとき'),tool_name);
 }
 // A complete edit passes. A truncated JSON document cannot establish a tool call (#2271).
 const cli=path.join(root,'bin/asc-v05.mjs'),env={...process.env,TMPDIR:opts.dir};
 const run=input=>spawnSync(process.execPath,[cli,'edit-context','--hook'],{encoding:'utf8',env,input});
 const ok=run(JSON.stringify(edit('cli','src/doc.mjs',{old_string:'a',new_string:'canEdit(u,d)'})));
 assert.equal(ok.status,0,ok.stderr);const h=ctx(ok.stdout);
 assert.equal(h.permissionDecision,undefined);assert(h.additionalContext.includes('#認可を変えるとき'));
 const garbage=run('{"session_id":"g","tool_name":"Edit","tool_input":');
 assert.equal(garbage.status,0);assert.equal(garbage.stdout,'','an input that cannot be read gets nothing (#2829)');
});
