import {tempDir} from './helpers/temp-dir.mjs';
import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {diffFiles,authorizationPaths,reviewAuthorizationSection,riskAuthorization,AUTHZ_REVIEW_SECTION,AUTHZ_IMPLEMENTATION_SECTION} from '../src/authz-guidance.mjs';
import {riskCheck} from '../src/risk-check.mjs';
import {guidanceOf} from '../src/guidance-section.mjs';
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

test('only code lines naming authorization count; documents and other code do not',()=>{
 assert.deepEqual(authorizationPaths(diffFiles(AUTHZ_DIFF)),['src/documents.mjs']);
 assert.deepEqual(authorizationPaths(diffFiles(PLAIN_DIFF)),[]);
});

test('the review request gets the authorization rules only for an authorization diff',()=>{
 const block=reviewAuthorizationSection(AUTHZ_DIFF),rules=guidanceOf(AUTHZ_REVIEW_SECTION);
 assert(rules,'The packaged review rules exist under the size limit');
 assert.match(block,/^\n\n## ASC authorization review\n/);
 assert(block.includes('["src/documents.mjs"]')&&block.includes(rules.text),'The whole rule text is sent with the paths');
 for(const rule of ['Medium以上・blocking','元からある挙動','fail-closed','別Issue','`undefined == null`','要求が明示的に許す経路'])assert(block.includes(rule),rule);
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
 const keys=JSON.parse(out);assert.deepEqual(Object.keys(keys).slice(5,7),['path','authorization'],'Seen with the path even when the output is cut');assert.deepEqual(Object.keys(keys.authorization),['note','guidance','paths']);
 const b=repo();t.after(()=>fs.rmSync(b.dir,{recursive:true,force:true}));
 b.put('src/a.mjs','export const x=2;\n');b.commit();
 const p=riskCheck(b.dir,'main');assert.equal(p.path,'light',p.reasons.join(';'));
 assert.equal('authorization' in JSON.parse(JSON.stringify(p)),false,'A change without authorization has no field');
});
