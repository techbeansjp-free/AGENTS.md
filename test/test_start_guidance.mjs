import {tempDir} from './helpers/temp-dir.mjs';
/**
 * #2028 C3: start returns the ASC guidance that applies to the change as text (context.guidance), one section per call,
 * chosen from the changed paths by fixed patterns. Counterexamples: documents about UI/DB parts are not those parts,
 * a missing reference or section gives no guidance (start still works), and the addition never exceeds 3,000 bytes.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {startGuidance,sectionText,GUIDANCE_MAX_BYTES,GUIDANCE_NOTICE} from '../src/start-guidance.mjs';
import {startWorktree} from '../src/worktree-execution.mjs';

const reference=fs.readFileSync('skills/asc/references/implementation.md','utf8');
function repo(t){
 const root=fs.realpathSync(tempDir('asc-start-guidance-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=(...a)=>execFileSync('git',a,{cwd:root,encoding:'utf8',stdio:'pipe'});
 git('init','-q');git('config','user.name','F');git('config','user.email','f@example.invalid');fs.writeFileSync(path.join(root,'a.txt'),'a');git('add','.');git('commit','-qm','a');
 const work=path.join(root,'.worktrees','20261203_000000-1-x');git('worktree','add','-qb','feature/1-x',work);
 return work;
}

test('the section follows the changed paths: boundary files get 業務操作…, everything else 実装と検証の実行',()=>{
 for(const [paths,heading] of [[[],'実装と検証の実行'],[['bin/count.mjs'],'実装と検証の実行'],[['docs/db/tables.md','docs/infra/er.md'],'実装と検証の実行'],[['README.md'],'実装と検証の実行'],
  [['web/components/Button.tsx'],'業務操作を単位にした実装と完了'],[['src/api/users.ts'],'業務操作を単位にした実装と完了'],[['migrations/004_note.sql'],'業務操作を単位にした実装と完了'],[['prisma/schema.prisma'],'業務操作を単位にした実装と完了'],[['docs/x.md','app/pages/index.vue'],'業務操作を単位にした実装と完了']]){
  const g=startGuidance(paths);
  assert.equal(g.source,`skills/asc/references/implementation.md#${heading}`,JSON.stringify(paths));
  assert.equal(g.text,sectionText(reference,heading));
  assert(g.text.length>100&&!g.text.includes('\n## '));
 }
});

test('a package without the reference or the section gives no guidance',t=>{
 const root=fs.realpathSync(tempDir('asc-start-guidance-pkg-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 assert.equal(startGuidance([],root),null);
 fs.mkdirSync(path.join(root,'skills/asc/references'),{recursive:true});fs.writeFileSync(path.join(root,'skills/asc/references/implementation.md'),'# x\n\n## 別の節\n\ntext\n');
 assert.equal(startGuidance([],root),null);
 assert.equal(sectionText('## 実装と検証の実行\n\n\n## next\n','実装と検証の実行'),null);
});

test('start adds the guidance and a notice, within 3,000 bytes of the pretty-printed output, and keeps the rest',t=>{
 const root=repo(t);
 for(const paths of [[],['src/x.mjs'],['web/a.tsx']]){
  const out=startWorktree(root,paths);
  assert.equal(out.context.guidance.text,startGuidance(paths).text);
  assert.equal(out.context.notices.at(-1),GUIDANCE_NOTICE);
  const {guidance,...context}=out.context,without={...out,context:{...context,notices:context.notices.slice(0,-1)}};
  const added=Buffer.byteLength(JSON.stringify(out,null,2))-Buffer.byteLength(JSON.stringify(without,null,2));
  assert(added>0&&added<=GUIDANCE_MAX_BYTES,`added ${added}`);
  assert.equal(out.schema,'asc-worktree/v1');assert.equal(out.verified,false);
 }
});
