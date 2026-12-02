#!/usr/bin/env node
// #2013の測定（開発時の検証資料。配布しない）。#1957と同じ方式で、作成時間と作成直後のgit statusの時間を測る。
//
//   node measure.mjs make-synth <dir>                       20,020 fileの合成repositoryを作る（#1957と同じ構成）
//   node measure.mjs run <out.jsonl> <runs> <max-load> <base-asc> <fixed-asc> <repo>...
//
// 方式（同じ回で3つを測る。順序は回ごとに回す）：
//   A  ：<base-asc>/bin/asc-v05.mjs worktree-create（修正前のmain）
//   A2 ：git worktree add -b <branch> <path> HEAD（checkoutまで行う通常の作り方、#1957のA2）
//   F  ：<fixed-asc>/bin/asc-v05.mjs worktree-create（この修正）
// 各試行の前に1分平均の負荷が<max-load>以下になるまで待ち、syncする。作ったworktreeとbranchは、測定用の
// 一時repositoryの中でだけ、試行の後に消す。結果は1試行1行のJSONで<out.jsonl>へ追記し、最後に要約を表示する。
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import crypto from 'node:crypto';
import {spawnSync,execFileSync} from 'node:child_process';

const [command,...args]=process.argv.slice(2);
const now=()=>Number(process.hrtime.bigint())/1e9;
function run(cwd,file,argv){
 const start=now(),p=spawnSync(file,argv,{cwd,encoding:'utf8',maxBuffer:64*1024*1024});const seconds=now()-start;
 if(p.status!==0)throw Error(`${file} ${argv.join(' ')} failed in ${cwd} (${p.status}): ${p.stderr}`);
 return {seconds,stdout:p.stdout};
}
const sleep=ms=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms);
function waitForLoad(max){let waited=0;while(os.loadavg()[0]>max){sleep(15000);waited+=15;}return waited;}

if(command==='make-synth'){
 const [dir]=args;if(!dir||fs.existsSync(dir))throw Error('make-synth <new dir>');
 fs.mkdirSync(dir,{recursive:true});const git=(...a)=>execFileSync('git',a,{cwd:dir,stdio:'pipe'});
 git('init','-q');git('config','user.name','measure');git('config','user.email','measure@example.invalid');
 fs.mkdirSync(path.join(dir,'assets'));
 for(let i=0;i<20;i++)fs.writeFileSync(path.join(dir,'assets',`blob-${i}.bin`),crypto.randomBytes(10*1024*1024));
 const line='synthetic text line for the worktree measurement of #1957 and #2013.\n';
 for(let d=0;d<100;d++){fs.mkdirSync(path.join(dir,`d${d}`));
  for(let i=0;i<200;i++)fs.writeFileSync(path.join(dir,`d${d}`,`f${i}.txt`),`${d}/${i}\n${line.repeat(10)}`);}
 git('add','.');git('commit','-qm','synthetic');
 console.log(JSON.stringify({dir,files:execFileSync('git',['ls-files'],{cwd:dir,encoding:'utf8'}).split('\n').filter(Boolean).length}));
}else if(command==='run'){
 const [out,runsText,maxLoadText,baseAsc,fixedAsc,...repos]=args;const runs=Number(runsText),maxLoad=Number(maxLoadText);
 if(!out||!(runs>=3)||!(maxLoad>0)||!baseAsc||!fixedAsc||!repos.length)throw Error('run <out.jsonl> <runs≥3> <max-load> <base-asc> <fixed-asc> <repo>...');
 const methods={
  A:(repo,slug)=>JSON.parse(run(repo,process.execPath,[path.join(baseAsc,'bin/asc-v05.mjs'),'worktree-create',repo,'2013','docs',slug,'HEAD']).stdout).repo,
  F:(repo,slug)=>JSON.parse(run(repo,process.execPath,[path.join(fixedAsc,'bin/asc-v05.mjs'),'worktree-create',repo,'2013','docs',slug,'HEAD']).stdout).repo,
  A2:(repo,slug)=>{const dest=path.join(repo,'.worktrees',`a2-${slug}`);run(repo,'git',['worktree','add','-q','-b',`docs/2013-${slug}`,dest,'HEAD']);return dest;},
 };
 // MEASURE_METHODS=A,F で方式を絞る（#2013の追加の測定）。順序は全方式の回し方から、絞った方式だけを残す。
 const only=process.env.MEASURE_METHODS?.split(',');
 const orders=(only?.length===2?[[...only],[...only].reverse()]:[['A','A2','F'],['F','A','A2'],['A2','F','A']]).map(order=>order.filter(m=>!only||only.includes(m)));
 for(let r=0;r<runs;r++)for(const repo of repos)for(const method of orders[r%orders.length]){
  const waited=waitForLoad(maxLoad);execFileSync('sync');const load=os.loadavg()[0];
  const slug=`m${r}-${method.toLowerCase()}-${Date.now()}`;
  const start=now(),dest=methods[method](repo,slug),create=now()-start;
  const first=run(dest,'git',['status','--porcelain']),second=run(dest,'git',['status','--porcelain']);
  const row={repo:path.basename(repo),method,run:r,create,firstStatus:first.seconds,secondStatus:second.seconds,
   clean:first.stdout===''&&second.stdout==='',load1:load,waitedSeconds:waited,at:new Date().toISOString()};
  fs.appendFileSync(out,JSON.stringify(row)+'\n');console.log(JSON.stringify(row));
  run(repo,'git',['worktree','remove','--force',dest]);run(repo,'git',['branch','-D',`docs/2013-${slug}`]);
 }
 const rows=fs.readFileSync(out,'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line));
 const stats=values=>{const v=[...values].sort((a,b)=>a-b);return `${v[0].toFixed(2)}〜${v.at(-1).toFixed(2)}（中央値${v[Math.floor(v.length/2)].toFixed(2)}、${v.length}回）`;};
 for(const repo of new Set(rows.map(row=>row.repo)))for(const method of ['A','A2','F']){
  const mine=rows.filter(row=>row.repo===repo&&row.method===method);if(!mine.length)continue;
  console.log(`${repo} ${method}: 作成 ${stats(mine.map(m=>m.create))} / 最初のstatus ${stats(mine.map(m=>m.firstStatus))} / 作成＋最初 ${stats(mine.map(m=>m.create+m.firstStatus))} / clean ${mine.every(m=>m.clean)}`);
 }
}else throw Error('usage: make-synth <dir> | run <out.jsonl> <runs> <max-load> <base-asc> <fixed-asc> <repo>...');
