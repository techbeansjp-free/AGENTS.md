import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {fileURLToPath} from 'node:url';
import {measure,render} from '../scripts/distribution-size.mjs';

const script=fileURLToPath(new URL('../scripts/distribution-size.mjs',import.meta.url));
const run=(cwd,...args)=>execFileSync(process.execPath,[script,...args],{cwd,encoding:'utf8'});
const spawnScript=(cwd,args)=>spawnSync(process.execPath,[script,...args],{cwd,encoding:'utf8'});
const git=(cwd,...args)=>execFileSync('git',['-c','user.name=t','-c','user.email=t@example.com','-c','commit.gpgsign=false',...args],{cwd,encoding:'utf8'});
const put=(root,name,text)=>{fs.mkdirSync(path.dirname(path.join(root,name)),{recursive:true});fs.writeFileSync(path.join(root,name),text);};

function fixture(){
 const root=tempDir('distribution-size-');
 git(root,'init','-q');
 put(root,'package.json',JSON.stringify({files:['package.json','src','skills/asc/SKILL.md','skills/asc/references/a.md','v05/USAGE.md','missing.md']}));
 put(root,'src/x.mjs','x'.repeat(10));
 put(root,'skills/asc/SKILL.md','s'.repeat(100));
 put(root,'skills/asc/references/a.md','a'.repeat(50));
 put(root,'v05/USAGE.md','u'.repeat(20));
 put(root,'scripts/not-distributed.mjs','z'.repeat(999));
 git(root,'add','-A');git(root,'commit','-qm','base');
 return root;
}

test('measures only the files package.json declares, expanding directories and ignoring absent files',()=>{
 const root=fixture();
 const manifest=fs.statSync(path.join(root,'package.json')).size;
 const out=run(root);
 assert.match(out,new RegExp(`配布物の全体: ${(manifest+10+100+50+20).toLocaleString('en-US')}`));
 assert.match(out,/常に読む入口 skills\/asc\/SKILL.md: 100/);
 assert.match(out,/SKILL.md \+ references\/\*.md\): 150/);
 assert.match(out,/v05\/USAGE.md: 20/);
 assert.doesNotMatch(out,/\(base/);
});

test('--base reports deltas against a git ref, including files the base lacks',()=>{
 const root=fixture();
 put(root,'skills/asc/SKILL.md','s'.repeat(130));
 put(root,'src/new.mjs','n'.repeat(5));
 put(root,'skills/asc/references/a.md','a'.repeat(40));
 const out=run(root,'--base','HEAD');
 assert.match(out,/入口 skills\/asc\/SKILL.md: 130 \(base 100, \+30\)/);
 assert.match(out,/SKILL.md \+ references\/\*.md\): 170 \(base 150, \+20\)/);
 assert.match(out,/Markdown合計: 190 \(base 170, \+20\)/);
 assert.match(out,/files: 6 \(base 5\)/);
 // A base whose package.json and files do not exist yet still measures as zero instead of failing.
 const empty=measure({manifest:()=>({}),isDirectory:()=>false,list:()=>[],size:()=>null});
 assert.equal(empty.total,0);
});

test('--markdown prints a table for the job summary and never fails on growth',()=>{
 const root=fixture();
 put(root,'v05/USAGE.md','u'.repeat(2000));
 const out=run(root,'--base','HEAD','--markdown');
 assert.match(out,/^### 配布物の大きさ/);
 assert.match(out,/\| v05\/USAGE.md \| 2,000 \| 20 \| \+1,980 \|/);
 const head=measure({manifest:()=>({files:[]}),isDirectory:()=>false,list:()=>[],size:()=>null});
 assert.match(render({head,markdown:true}),/\| 対象 \| HEAD \|/);
});

test('--notice annotates growth, a trailing slash in files is normalized, and an unreadable base falls back to HEAD only',()=>{
 const root=fixture();
 put(root,'v05/USAGE.md','u'.repeat(25));
 const grown=execFileSync(process.execPath,[script,'--base','HEAD','--notice'],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']});
 assert.match(grown,/v05\/USAGE.md: 25 \(base 20, \+5\)/);
 const p=spawnScript(root,['--base','HEAD','--notice']);
 assert.match(p.stderr,/::notice title=配布物の大きさ::.*v05\/USAGE.md \+5/);
 put(root,'package.json',JSON.stringify({files:['./src/']}));
 assert.match(run(root),/files: 1\b/);
 const fallback=spawnScript(root,['--base','no-such-ref']);
 assert.equal(fallback.status,0);
 assert.match(fallback.stderr,/could not be measured; HEAD only/);
 assert.doesNotMatch(fallback.stdout,/\(base/);
});

test('the size workflow shows a script failure as a failed job instead of hiding it with continue-on-error',()=>{
 const workflow=fs.readFileSync(fileURLToPath(new URL('../.github/workflows/distribution-size.yml',import.meta.url)),'utf8');
 assert.doesNotMatch(workflow,/continue-on-error/);
 // The known cases where the size cannot be measured still end successfully with a notice.
 assert.match(workflow,/::notice::PRのbaseを取得できない[^\n]*exit 0/);
 assert.match(workflow,/::notice::baseに配布物の大きさのscriptが無い[^\n]*exit 0/);
});
