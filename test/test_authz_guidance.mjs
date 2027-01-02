import {tempDir} from './helpers/temp-dir.mjs';
import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {diffFiles,authorizationPaths,reviewAuthorizationSection,riskAuthorization,AUTHZ_REVIEW_SECTION,AUTHZ_IMPLEMENTATION_SECTION,AUTHZ_REMEDIATION_SECTION,authorizationRemediationText,reviewChangesAuthorization,authorizationRemediation} from '../src/authz-guidance.mjs';
import {reviewCompleteGuidance} from '../src/merge-guard.mjs';
import {preToolUse} from '../src/edit-context.mjs';
import {riskCheck} from '../src/risk-check.mjs';
import {guidanceOf} from '../src/guidance-section.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();
const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));

// #2161: reviewers found the holes but rated them non-blocking as pre-existing; the rules must reach the Reviewer and the
// implementer only for a change that touches authorization.
const AUTHZ_DIFF=`### committed: git diff a b
diff --git a/src/documents.mjs b/src/documents.mjs
index 1..2 100644
--- a/src/documents.mjs
+++ b/src/documents.mjs
@@ -1,3 +1,4 @@
 export function canDelete(user, doc) {
-  return doc.ownerId == user.id;
+  if (doc.ownerId == user.id) return true;
+  return user.teamAdminOf?.includes(doc.teamId);
 }
### uncommitted: git diff b
### untracked: 1 files
diff --git a/notes.md b/notes.md
new file mode 100644
--- /dev/null
+++ b/notes.md
@@ -0,0 +1 @@
+the owner may grant access
`;
const PLAIN_DIFF=`diff --git a/src/math.mjs b/src/math.mjs
--- a/src/math.mjs
+++ b/src/math.mjs
@@ -1 +1,2 @@
 export const add=(a,b)=>a+b;
+export const gcd=(a,b)=>b?gcd(b,a%b):a;
`;

test('diffFiles reads every file of a diff with its added and removed lines',()=>{
 assert.deepEqual(diffFiles(AUTHZ_DIFF),[
  {path:'src/documents.mjs',addedLines:['  if (doc.ownerId == user.id) return true;','  return user.teamAdminOf?.includes(doc.teamId);'],removedLines:['  return doc.ownerId == user.id;']},
  {path:'notes.md',addedLines:['the owner may grant access'],removedLines:[]},
 ]);
 assert.deepEqual(diffFiles('diff --git a/src/gone.mjs b/src/gone.mjs\ndeleted file mode 100644\n--- a/src/gone.mjs\n+++ /dev/null\n@@ -1 +0,0 @@\n-export const role=1;\n').map(f=>[f.path,f.removedLines]),[['src/gone.mjs',['export const role=1;']]]);
 assert.deepEqual(diffFiles(''),[]);
 assert.deepEqual(diffFiles('diff --git "a/src/my role.mjs" "b/src/my role.mjs"\n@@ -0,0 +1 @@\n+x\n').map(f=>f.path),['src/my role.mjs']);
});

// #2161 review: host-session's diffs keep rename detection, so a moved and edited file has a header with unequal sides.
test('diffFiles reads a renamed file by its new path',()=>{
 const moved='diff --git a/src/acl.mjs b/src/auth/access-control.mjs\nsimilarity index 90%\nrename from src/acl.mjs\nrename to src/auth/access-control.mjs\nindex 1..2 100644\n--- a/src/acl.mjs\n+++ b/src/auth/access-control.mjs\n@@ -1 +1 @@\n-export const canEdit=(user,doc)=>doc.ownerId==user.id;\n+export const canEdit=(user,doc)=>!!user.id&&doc.ownerId===user.id;\n';
 assert.deepEqual(diffFiles(moved).map(f=>f.path),['src/auth/access-control.mjs']);
 assert.deepEqual(authorizationPaths(diffFiles(moved)),['src/auth/access-control.mjs']);
 assert.deepEqual(diffFiles('diff --git a/a.mjs b/lib/b.mjs\nsimilarity index 100%\nrename from a.mjs\nrename to lib/b.mjs\n').map(f=>f.path),['lib/b.mjs'],'A pure rename has no +++ line');
 assert.match(reviewAuthorizationSection(moved),/\["src\/auth\/access-control\.mjs"\]/);
});
// #2161 review: a context line that lost its leading space must not end the hunk, or later changed lines are missed.
test('diffFiles keeps reading a hunk past an empty line and CRLF line ends',()=>{
 const trimmed='diff --git a/src/x.mjs b/src/x.mjs\n--- a/src/x.mjs\n+++ b/src/x.mjs\n@@ -1,3 +1,3 @@\n const a=1;\n\n-const ok=true;\n+const isAdmin=true;\n';
 assert.deepEqual(diffFiles(trimmed)[0].addedLines,['const isAdmin=true;']);
 assert.deepEqual(authorizationPaths(diffFiles(trimmed)),['src/x.mjs']);
 assert.deepEqual(authorizationPaths(diffFiles(trimmed.replace(/\n/g,'\r\n'))),['src/x.mjs']);
});

const diff0=dir=>spawnSync('git',['diff','--no-color','--no-ext-diff','--no-textconv','HEAD~1','HEAD'],{cwd:dir,encoding:'utf8'}).stdout;
// #2164 review: git quotes a non-ASCII path with octal escapes (core.quotePath), and ends a `+++` name with a space by a TAB.
test('diffFiles decodes quoted paths and leaves out the TAB after a +++ name, from real git output',t=>{
 const a=repo();t.after(()=>fs.rmSync(a.dir,{recursive:true,force:true}));
 a.put('src/権限.mjs','export const x=1;\n');const body='export const a=1;\nexport const b=2;\nexport const c=3;\nexport const d=4;\n';a.put('docs/old "q".mjs',body);a.put('my notes.md','# notes\n');a.commit();
 a.put('src/権限.mjs','export const isAdmin=true;\n');a.put('my notes.md','# notes\nowner: Alice\n');
 spawnSync('git',['mv','docs/old "q".mjs','src/役割 "q".mjs'],{cwd:a.dir});a.put('src/役割 "q".mjs',body+'export const role=1;\n');a.commit();
 assert.match(diff0(a.dir),/^rename to "src\/\\345/m,'git quotes the rename target');
 const diff=diff0(a.dir);
 assert.match(diff,/"b\/src\/\\346/,'git quotes the non-ASCII path with octal escapes');
 assert.match(diff,/^\+\+\+ b\/my notes\.md\t$/m,'git ends a +++ name with a space by a TAB');
 assert.deepEqual(diffFiles(diff).map(f=>f.path).sort(),['my notes.md','src/役割 "q".mjs','src/権限.mjs']);
 assert.deepEqual(authorizationPaths(diffFiles(diff)).sort(),['src/役割 "q".mjs','src/権限.mjs'],'The document with a space in its name stays out');
 assert.match(reviewAuthorizationSection(diff),/"src\/権限\.mjs"/);
 // Each place reads the quoted form: the diff --git pair alone, rename to alone, and the C escapes.
 assert.deepEqual(diffFiles('diff --git "a/\\346\\250\\251.mjs" "b/\\346\\250\\251.mjs"\n@@ -0,0 +1 @@\n+x\n').map(f=>f.path),['権.mjs']);
 assert.deepEqual(diffFiles('diff --git a/x b/y\nrename from x\nrename to "a\\tb\\\\c\\"d\\n\\351\\201\\223"\n').map(f=>f.path),['a\tb\\c"d\n道']);
});

test('only code lines naming authorization count; documents and other code do not',()=>{
 assert.deepEqual(authorizationPaths(diffFiles(AUTHZ_DIFF)),['src/documents.mjs']);
 assert.deepEqual(authorizationPaths(diffFiles(PLAIN_DIFF)),[]);
});

test('the review request gets the authorization rules only for an authorization diff',()=>{
 const block=reviewAuthorizationSection(AUTHZ_DIFF),rules=guidanceOf(AUTHZ_REVIEW_SECTION);
 assert(rules,'The packaged review rules exist under the size limit');
 assert.match(block,/^\n\n## ASC authorization review\n/);
 assert(block.includes('["src/documents.mjs"]')&&block.includes(rules.text),'The whole rule text is sent with the paths');
 for(const rule of ['Medium以上・blocking','元からある挙動','fail-closed','別Issue','`undefined == null`','要求が明示的に許す経路','`NaN`等','有限の数'])assert(block.includes(rule),rule);
 assert.equal(reviewAuthorizationSection(PLAIN_DIFF),'','Other changes pay nothing');
 assert.equal(reviewAuthorizationSection(AUTHZ_DIFF,'/nonexistent-package'),'','A missing reference gives nothing (no partial rules)');
});

test('risk-check gives the implementer the implementation and review rules for an authorization change only',()=>{
 const r=riskAuthorization(diffFiles(AUTHZ_DIFF));
 assert.deepEqual(r.paths,['src/documents.mjs']);
 assert.equal(r.guidance.length,2);
 assert(r.guidance[0].includes('要求が明示的に許す経路'),'The implementer also leaves out paths the requirement allows');
 assert(r.guidance[0].includes(guidanceOf(AUTHZ_IMPLEMENTATION_SECTION).text)&&r.guidance[1].includes(guidanceOf(AUTHZ_REVIEW_SECTION).text));
 assert.equal(riskAuthorization(diffFiles(PLAIN_DIFF)),undefined);
});

function repo(){
 const dir=tempDir('asc-authz-'),git=(...a)=>{const p=spawnSync('git',a,{cwd:dir,encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout;};
 git('init','-q','-b','main');git('config','user.email','t@t');git('config','user.name','t');git('config','commit.gpgsign','false');
 const put=(p,t)=>{fs.mkdirSync(path.dirname(path.join(dir,p)),{recursive:true});fs.writeFileSync(path.join(dir,p),t);};
 put('.agent-skill-chain/light-path.json',JSON.stringify({testCommand:['node','-e','0']}));put('src/a.mjs','export const x=1;\n');
 git('add','-A');git('commit','-q','-m','base');git('checkout','-q','-b','feat');
 return {dir,put,commit:()=>{git('add','-A');git('commit','-q','-m','c');}};
}
test('riskCheck output carries the authorization field right after path, and leaves it out otherwise',t=>{
 const a=repo();t.after(()=>fs.rmSync(a.dir,{recursive:true,force:true}));
 a.put('src/a.mjs','export const canEdit=(user,doc)=>doc.ownerId===user.id;\n');a.commit();
 const o=riskCheck(a.dir,'main');assert.equal(o.path,'normal');assert.deepEqual(o.authorization.paths,['src/a.mjs']);
 const out=spawnSync(process.execPath,[cli,'risk-check',a.dir,'--base','main'],{encoding:'utf8'}).stdout;
 // #2179: the one-line review launch sits between them, so the rules still come within two lines of the path.
 assert.match(out.split('\n')[0],/^ASC risk-check: path=normal — /);const keys=JSON.parse(out.slice(out.indexOf('\n')));assert.deepEqual(Object.keys(keys).slice(3,6),['path','review','authorization'],'Seen with the path even when the output is cut');assert.deepEqual(Object.keys(keys.authorization),['note','guidance','paths']);
 const b=repo();t.after(()=>fs.rmSync(b.dir,{recursive:true,force:true}));
 b.put('src/a.mjs','export const x=2;\n');b.commit();
 // #2179 (re-check M3): code is normal by its kind; without authorization it still has no field.
 const p=riskCheck(b.dir,'main');assert.equal(p.path,'normal');assert(!p.reasons.some(x=>/authorization/.test(x)),p.reasons.join(';'));
 assert.equal('authorization' in JSON.parse(JSON.stringify(p)),false,'A change without authorization has no field');
});
// #2164 review: a removed file's lines are in host-session's diff, so risk-check reads them too (status keeps it normal).
test('riskCheck reads the removed lines of a removed text file, and still skips a removed binary file',t=>{
 const a=repo();t.after(()=>fs.rmSync(a.dir,{recursive:true,force:true}));
 const git=(...x)=>assert.equal(spawnSync('git',x,{cwd:a.dir}).status,0);
 git('checkout','-q','main');a.put('src/acl.mjs','export const canEdit=(user,doc)=>doc.ownerId===user.id;\n');a.put('test/a.test.mjs',"test('a',()=>{});\n");
 a.put('src/blob.bin',Buffer.from([0,1,2,0,105,115,65,100,109,105,110]));a.commit();git('checkout','-q','feat');git('merge','-q','main');
 for(const p of ['src/acl.mjs','test/a.test.mjs','src/blob.bin'])fs.unlinkSync(path.join(a.dir,p));a.commit();
 const o=riskCheck(a.dir,'main');
 assert.equal(o.path,'normal');
 assert.deepEqual(o.authorization?.paths,['src/acl.mjs'],'The removed authorization line reaches the implementer, as it reaches the Reviewer');
 assert(o.reasons.some(r=>/src\/acl\.mjs: status removed/.test(r)),'Removing stays normal by its status');
 assert(o.reasons.some(r=>/test\/a\.test\.mjs: removes a test declaration/.test(r)),o.reasons.join(';'));
 assert(o.reasons.some(r=>/src\/blob\.bin: binary file/.test(r)));
});

// #2217: the Reviewer reported the holes as a Low "type contract, record only" and the parent left them; the rules that the
// label does not matter, and where a type contract ends, are given when the initial review of such a diff is recorded.
test('the remediation rules are three blocks of review.md: the label does not matter, no excuse, and where a type contract ends',t=>{
 const text=authorizationRemediationText();
 assert.match(text,/^ASCの案内（認可を変える差分の独立レビューの記録に示す。skills\/asc\/references\/review\.md#重要度別の是正と再レビュー・#認可を変える差分/);
 assert.match(text,/重要度の表記（Low、「型の契約」「記録のみ」を含む）によらずMedium以上/);
 assert.match(text,/「元からある挙動」を理由に残さない/);
 assert.match(text,/配列でない一覧（文字列等）への`includes`が部分一致で許可になる経路は、型の契約ではなく過剰な許可/);
 assert.equal(AUTHZ_REMEDIATION_SECTION.leads.length,3);
 // The whole review section still carries the narrowed rule to the Reviewer.
 assert.match(guidanceOf(AUTHZ_REVIEW_SECTION).text,/記録で残してよい型の契約は、同じ値を表す別の型（`'1'`と`1`）を同じとみなすかだけ/);
 const empty=tempDir('asc-no-pkg-');t.after(()=>fs.rmSync(empty,{recursive:true,force:true}));
 assert.equal(authorizationRemediationText(empty),'','A package without the reference gives nothing');
});
function reviewOutput(t,{diff=AUTHZ_DIFF,status='completed',kind='initial',verdict={high:0,medium:0,low:1},host='claude-subagent'}={}){
 const dir=fs.realpathSync(tempDir('asc-authz-review-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.writeFileSync(path.join(dir,'diff.patch'),diff);
 const state={schema:'asc-host-session/v1',host,status,outputDir:dir,diff:{file:'diff.patch'},review:{kind,verdict}};
 fs.writeFileSync(path.join(dir,'status.json'),JSON.stringify(state));
 return {dir,state};
}
test('authorizationRemediation: a completed initial review with findings of an authorization diff, nothing else',t=>{
 const text=authorizationRemediationText();
 for(const verdict of [{high:0,medium:0,low:1},{high:1,medium:0,low:0},{high:0,medium:2,low:0}])assert.equal(authorizationRemediation(reviewOutput(t,{verdict}).state),text,JSON.stringify(verdict));
 assert.equal(authorizationRemediation(reviewOutput(t,{verdict:{high:0,medium:0,low:0}}).state),undefined,'No findings');
 assert.equal(authorizationRemediation(reviewOutput(t,{verdict:null}).state),undefined,'No verdict line');
 assert.equal(authorizationRemediation(reviewOutput(t,{diff:PLAIN_DIFF}).state),undefined,'No authorization line');
 assert.equal(authorizationRemediation(reviewOutput(t,{kind:'remediation'}).state),undefined,'A re-check');
 assert.equal(authorizationRemediation({...reviewOutput(t).state,review:undefined}),undefined,'No review record (a target without Git)');
 for(const status of ['failed','prepared','running'])assert.equal(authorizationRemediation(reviewOutput(t,{status}).state),undefined,status);
 const {state}=reviewOutput(t);fs.unlinkSync(path.join(state.outputDir,'diff.patch'));
 assert.equal(reviewChangesAuthorization(state),false,'A missing diff is no authorization diff');
 assert.equal(reviewChangesAuthorization({outputDir:state.outputDir}),false,'No diff recorded (a target without Git)');
});
test('reviewCompleteGuidance: recording a prepared initial subagent review of an authorization diff gives the rules, whatever pipe follows',t=>{
 const text=authorizationRemediationText(),call=(command,cwd='/')=>({tool_name:'Bash',tool_input:{command},cwd});
 const {dir}=reviewOutput(t,{status:'prepared',verdict:null});
 const cli='node /p/.agent-skill-chain/managed-runtime/bin/asc-v05.mjs';
 for(const c of [`${cli} host-session claude-subagent --complete "${dir}" --agent-id a1 2>&1 | tail -5`,
  `cd /w && ${cli} host-session claude-subagent --complete ${dir} --agent-id a1 2>&1 | grep -E '"(status|verdict)"|error' | head; git status --short`,
  `npx agent-skill-chain host-session claude-subagent --complete '${dir}' --agent-id a1`])assert.equal(reviewCompleteGuidance(call(c),{env:{}}),text,c);
 // $PWD is the hook's cwd; a relative path is read from it.
 assert.equal(reviewCompleteGuidance(call(`${cli} host-session claude-subagent --complete "$PWD/${path.basename(dir)}" --agent-id a1`,path.dirname(dir)),{env:{}}),text);
 assert.equal(reviewCompleteGuidance(call(`${cli} host-session claude-subagent --complete ${path.basename(dir)} --agent-id a1`,path.dirname(dir)),{env:{}}),text);
 // Not resolved or not this moment: another variable, a substitution, preparing, help, switched off.
 for(const c of [`${cli} host-session claude-subagent --complete "$OUT" --agent-id a1`,`${cli} host-session claude-subagent --complete "$(cat d)" --agent-id a1`,
  `${cli} host-session claude-subagent /w --name n --diff-base main --prompt-file p --output-dir ${dir}`,`${cli} host-session --help --complete ${dir}`,`echo host-session claude-subagent --complete ${dir}`])assert.equal(reviewCompleteGuidance(call(c),{env:{}}),'',c);
 assert.equal(reviewCompleteGuidance(call(`${cli} host-session claude-subagent --complete ${dir} --agent-id a1`),{env:{ASC_REVIEW_GUIDANCE:'0'}}),'');
 for(const [name,o] of [['plain diff',{diff:PLAIN_DIFF}],['a re-check',{kind:'remediation'}],['already completed',{status:'completed'}],['the Host route',{host:'claude'}]]){
  const other=reviewOutput(t,{status:'prepared',verdict:null,...o}).dir;
  assert.equal(reviewCompleteGuidance(call(`${cli} host-session claude-subagent --complete ${other} --agent-id a1`),{env:{}}),'',name);
 }
 assert.equal(reviewCompleteGuidance(call(`${cli} host-session claude-subagent --complete /nonexistent/x --agent-id a1`),{env:{}}),'','Unreadable: nothing, no error');
 // #2217 review: a relative path after cd is not read from the hook's cwd, and a status.json copied from another review
 // (it names its own directory) gives nothing.
 for(const c of [`cd ${path.dirname(dir)} && ${cli} host-session claude-subagent --complete ${path.basename(dir)} --agent-id a1`,`cd /w && ${cli} host-session claude-subagent --complete "$PWD/${path.basename(dir)}" --agent-id a1`])assert.equal(reviewCompleteGuidance(call(c,path.dirname(dir)),{env:{}}),'',c);
 const copy=fs.realpathSync(tempDir('asc-authz-copy-'));t.after(()=>fs.rmSync(copy,{recursive:true,force:true}));
 for(const f of ['status.json','diff.patch'])fs.copyFileSync(path.join(dir,f),path.join(copy,f));
 assert.equal(reviewCompleteGuidance(call(`${cli} host-session claude-subagent --complete ${copy} --agent-id a1`),{env:{}}),'','Copied status.json');
 // Several --complete in one call: one that qualifies is enough, wherever it stands.
 const plain=reviewOutput(t,{status:'prepared',verdict:null,diff:PLAIN_DIFF}).dir;
 assert.equal(reviewCompleteGuidance(call(`${cli} host-session claude-subagent --complete ${plain} --agent-id a1 && ${cli} host-session claude-subagent --complete ${dir} --agent-id a2`),{env:{}}),text,'A (no authorization) then B');
 assert.equal(reviewCompleteGuidance(call(`${cli} host-session claude-subagent --complete /nonexistent/x --agent-id a1; ${cli} host-session claude-subagent --complete ${dir} --agent-id a2`),{env:{}}),text,'B only (A unreadable)');
 assert.equal(reviewCompleteGuidance(call(`${cli} host-session claude-subagent --complete ${plain} --agent-id a1 && ${cli} host-session claude-subagent --complete ${plain} --agent-id a2`),{env:{}}),'','None qualifies');
 // Through the hook: never a decision, the rules arrive with the route section of the same call.
 const out=JSON.parse(preToolUse({...call(`${cli} host-session claude-subagent --complete ${dir} --agent-id a1 2>&1 | tail -5`),session_id:'s-2217',hook_event_name:'PreToolUse'},{decision:{env:{}},stateDir:tempDir('asc-hook-state-')}));
 assert.equal(out.hookSpecificOutput.permissionDecision,undefined);
 assert(out.hookSpecificOutput.additionalContext.includes(text),out.hookSpecificOutput.additionalContext.slice(0,200));
});
