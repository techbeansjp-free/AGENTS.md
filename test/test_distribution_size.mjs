import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {fileURLToPath} from 'node:url';
import {measure,render} from '../scripts/distribution-size.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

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

// Run the workflow step's shell with stub git/node to check which outcomes end the job successfully.
function runStep({fetch=0,show='script --root',node=0}){
 const workflow=fs.readFileSync(fileURLToPath(new URL('../.github/workflows/distribution-size.yml',import.meta.url)),'utf8');
 assert.doesNotMatch(workflow.replace(/^\s*#.*$/gm,''),/continue-on-error|\|\|\s*(true|exit 0|:)\s*$|set \+e/m);
 const body=workflow.match(/\n {8}run: \|\n((?: {10}.*\n?)+)/)[1].replace(/^ {10}/gm,'');
 const dir=tempDir('size-step-');
 const bin=path.join(dir,'bin');fs.mkdirSync(bin);
 const stub=(name,text)=>{fs.writeFileSync(path.join(bin,name),`#!/bin/sh\n${text}\n`);fs.chmodSync(path.join(bin,name),0o755);};
 stub('git',`case "$1" in fetch) exit ${fetch};; show) ${show===null?'exit 128':`printf '%s\\n' '${show}'`};; esac`);
 stub('node',`exit ${node}`);
 fs.writeFileSync(path.join(dir,'step.sh'),body);
 return spawnSync('bash',['-e',path.join(dir,'step.sh')],{encoding:'utf8',env:{...process.env,PATH:`${bin}:${process.env.PATH}`,BASE_SHA:'abc',RUNNER_TEMP:dir,GITHUB_WORKSPACE:dir,GITHUB_STEP_SUMMARY:path.join(dir,'summary.md')}});
}

test('the size workflow ends successfully only in the known cases and shows a script failure as a failed job',{skip:process.platform==='win32'&&'the workflow step runs on ubuntu with bash'},()=>{
 assert.equal(runStep({}).status,0);
 // node fails here, so these pass only if the step stops with a notice before running the script.
 assert.equal(runStep({fetch:1,node:1}).status,0);
 assert.equal(runStep({show:null,node:1}).status,0);
 assert.equal(runStep({show:'old script',node:1}).status,0);
 assert.notEqual(runStep({node:1}).status,0);
});
