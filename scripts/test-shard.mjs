/** CI only (run `node scripts/test-shard.mjs <index>/<total>`): runs one of <total> shards of `npm test` (#2488).
 * Every shard reads the same list of test files, the one `npm test` runs, and splits it the same way, so the shards
 * together run each file exactly once. Only the split uses the recorded times (test-shard-weights.json): stale or
 * missing times make the shards uneven, never drop or repeat a file. A file that runs a pool of processes weighs its
 * CPU time, seconds × width (#2906). Not itself distributed.
 * .github/workflows/ci.yml runs `node scripts/test-shard.mjs <shard>/3` in 3 jobs per Node.js version (24 and the
 * engines floor), lint and `npm pack --dry-run` once, and keeps the required check names `linux` and
 * `linux (engines floor)` on a job that needs every shard of its version and fails unless all passed, in pull_request
 * and merge_group alike (quality contract 50, #2568). */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';

// The command whose files the shards split. If package.json changes it, this script stops instead of running
// another set of files than `npm test` does.
export const TEST_COMMAND='node --test test/test_*.mjs';

// The names the shell expands test/test_*.mjs to. The glob matches names whatever they are (a file, a link), so this
// does not filter by type either, and takes no hidden name: test_ starts every match.
export function testFiles(root){
 return fs.readdirSync(path.join(root,'test'))
  .filter(name=>name.startsWith('test_')&&name.endsWith('.mjs'))
  .map(name=>`test/${name}`).sort();
}

export function parseShard(text){
 const m=/^([1-9]\d*)\/([1-9]\d*)$/.exec(String(text??''));
 if(!m||Number(m[1])>Number(m[2]))throw new Error(`shard must be <index>/<total> with 1 <= index <= total: ${text}`);
 return {index:Number(m[1]),total:Number(m[2])};
}

// Longest file first onto the least loaded shard. A file without a recorded time weighs the median recorded one.
// Ties go by name and by the lower shard, so every job computes the same split from the same files.
export function assign(files,seconds,total){
 // More shards than files leaves a shard empty; refusing it first also bounds the work by the number of files.
 if(!Number.isSafeInteger(total)||total<1||total>files.length)throw new Error(`${total} shards for ${files.length} test files: use 1 to ${files.length} shards`);
 const known=files.map(f=>seconds[f]).filter(s=>Number.isFinite(s)&&s>0).sort((a,b)=>a-b);
 const fallback=known.length?known[Math.floor(known.length/2)]:1;
 const weight=f=>Number.isFinite(seconds[f])&&seconds[f]>0?seconds[f]:fallback;
 const shards=Array.from({length:total},()=>({load:0,files:[]}));
 for(const file of [...files].sort((a,b)=>weight(b)-weight(a)||(a<b?-1:a>b?1:0))){
  const target=shards.reduce((best,s)=>s.load<best.load?s:best);
  target.load+=weight(file);target.files.push(file);
 }
 return shards.map(s=>s.files.sort());
}

const readWeights=root=>{
 const file=path.join(root,'scripts','test-shard-weights.json');
 return fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null;
};
export function readSeconds(root){
 const weights=readWeights(root);
 if(weights===null)return {};
 const value=weights?.seconds;
 if(value===null||typeof value!=='object'||Array.isArray(value))throw new Error('test-shard-weights.json has no seconds object');
 return value;
}

/** #2906: about how many CPUs each file keeps busy (`width`; a file not listed keeps 1). The recorded seconds are a
 * file's elapsed time, so a file that runs a pool of processes (test_bdd_suite.mjs runs cucumber-js in parallel) takes
 * more CPU from the other files of its shard than its seconds say: the split weighs it by seconds × width, or its
 * shard gets as many other files as the others and runs longest. A width that is not a finite number of at least 1
 * stops the split. */
export function readWidths(root){
 const value=readWeights(root)?.width;
 if(value===undefined)return {};
 if(value===null||typeof value!=='object'||Array.isArray(value))throw new Error('test-shard-weights.json width is not an object');
 for(const [file,width] of Object.entries(value))if(typeof width!=='number'||!Number.isFinite(width)||width<1)throw new Error(`test-shard-weights.json width of ${file} is not a finite number of at least 1: ${JSON.stringify(width)}`);
 return value;
}

/** The weight the split uses: the recorded seconds times the width (#2906). A file without seconds stays without, so
 * it still weighs the median recorded one. */
export const cpuSeconds=(seconds,widths)=>Object.fromEntries(Object.entries(seconds).map(([file,s])=>[file,Number.isFinite(s)&&s>0?s*(widths[file]??1):s]));

/** #2906: how many test files one shard runs at once: one per CPU. */
export const shardConcurrency=(cpus=os.availableParallelism())=>Math.max(1,cpus);

function main(argv){
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
 const {index,total}=parseShard(argv[0]);
 if(argv.length!==1)throw new Error('takes only <index>/<total>');
 const command=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'))?.scripts?.test;
 if(command!==TEST_COMMAND)throw new Error(`package.json scripts.test is ${JSON.stringify(command)}, not ${JSON.stringify(TEST_COMMAND)}: change scripts/test-shard.mjs with it`);
 const all=testFiles(root),shards=assign(all,cpuSeconds(readSeconds(root),readWidths(root)),total),files=shards[index-1];
 // Each job computes the whole split and runs only its part, so it checks the whole: every file in exactly one shard.
 const placed=shards.flat();
 if(placed.length!==all.length||new Set(placed).size!==all.length||!all.every(f=>placed.includes(f)))throw new Error(`the ${total} shards do not hold each of the ${all.length} test files exactly once`);
 // assign gives every shard a file; an empty list would make `node --test` run its default patterns, another set.
 if(files.length===0)throw new Error(`shard ${index}/${total} has no test file`);
 console.log(`shard ${index}/${total}: ${files.length} files: ${files.join(' ')}`);
 // #2906: node:test runs os.availableParallelism()-1 files at once by default, which leaves one of the runner's 4 vCPUs
 // to the parent that only waits. The files mostly wait on the processes they start, so every CPU runs a file.
 const concurrency=shardConcurrency();
 console.log(`shard ${index}/${total}: node --test --test-concurrency=${concurrency}`);
 const r=spawnSync(process.execPath,['--test',`--test-concurrency=${concurrency}`,...files],{cwd:root,stdio:'inherit'});
 if(r.error)throw r.error;
 if(r.signal)throw new Error(`node --test ended by ${r.signal}`);
 return r.status??1;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 try{process.exitCode=main(process.argv.slice(2));}
 catch(error){console.error(`test-shard: ${error.message}`);process.exitCode=2;}
}
