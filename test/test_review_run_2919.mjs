// #2919: one review-run (a first review, then a re-check) reads the base's light-path.json once: the listing of the base
// once a call, and the blob once. Before, each of 9 to 14 reads a call started a `git ls-tree` and a `git show`.
// Counted with a git on PATH that logs its arguments before the real one runs.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {setup,INITIAL,RESOLVED_ALL} from './helpers/review-run-fixtures.mjs';
import {riskCheck} from '../src/risk-check.mjs';

const CONFIG='.agent-skill-chain/light-path.json';
test('#2919: one review-run reads the listing of the base and the blob of its configuration once',{skip:process.platform==='win32'},async t=>{
 const f=setup(t,{testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const real=spawnSync('sh',['-c','command -v git'],{encoding:'utf8'}).stdout.trim();assert(real,'git is on PATH');
 const bin=path.join(f.root,'logged-bin'),log=path.join(f.root,'git-calls');fs.mkdirSync(bin);
 fs.writeFileSync(path.join(bin,'git'),`#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nexec '${real}' "$@"\n`,{mode:0o755});
 const before=process.env.PATH;process.env.PATH=`${bin}${path.delimiter}${before}`;t.after(()=>{process.env.PATH=before;});
 const calls=()=>{const lines=fs.existsSync(log)?fs.readFileSync(log,'utf8').split('\n').filter(Boolean):[];fs.rmSync(log,{force:true});return lines;};
 const configReads=lines=>({atBase:lines.filter(l=>/(?:^| )ls-tree /.test(l)&&l.endsWith(` main -- ${CONFIG}`)).length,
  listed:lines.filter(l=>/ ls-tree /.test(` ${l}`)&&l.endsWith(`-- ${CONFIG}`)).length,shown:lines.filter(l=>/(?:^| )(?:cat-file blob|show) /.test(l)&&!l.includes('--batch')).length});
 const normal={riskCheck:(w,b)=>({...riskCheck(w,b),path:'normal',authorization:undefined,testLog:undefined,reasons:['x']})};
 const first=await f.run(['--request-file',f.requestFile],normal);assert.equal(first.exitCode,0,first.stdout);
 const one=configReads(calls());
 assert.equal(one.atBase,1,'the base name is listed once in the first review');
 assert.equal(one.listed,1,'its listing is read once');assert.equal(one.shown,1,'and its blob once');
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 const again=await f.run([],normal);assert.equal(again.exitCode,0,again.stdout);
 const two=configReads(calls());
 assert.equal(two.atBase,1,'the re-check lists the base name once too');
 // The base and HEAD are two trees (two listings); their light-path.json is the same blob, read once.
 assert.equal(two.listed,2,'one listing at the base and one at HEAD');assert.equal(two.shown,1,'one blob');
});
