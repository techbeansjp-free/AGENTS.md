// The entry that runs the Gherkin suite from `npm test` (node --test test/test_*.mjs) while tests move from node:test:
// the static and drift checks, then every feature through scripts/bdd-run.mjs, one subtest per scenario so the
// node:test counts include the scenarios. It fails when no scenario runs.
// #2839: ASC_BDD_FEATURES (a JSON list of feature paths, set by scripts/affected-tests.mjs --run) runs only those
// features; an empty list runs the static check alone. Unset (CI, npm test) it runs every feature.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {runAll} from '../scripts/bdd-run.mjs';
import {listFeatures,staticReport} from '../scripts/bdd-check.mjs';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
function chosenFeatures(value=process.env.ASC_BDD_FEATURES){
 if(value===undefined||value==='')return listFeatures();
 const list=JSON.parse(value);
 if(!Array.isArray(list)||!list.every(f=>typeof f==='string'&&/^test\/features\/[^/]+\/[^/]+\.feature$/.test(f)))throw new Error(`ASC_BDD_FEATURES is not a list of test/features/<layer>/<name>.feature: ${value}`);
 for(const f of list)if(!fs.existsSync(path.join(ROOT,f)))throw new Error(`ASC_BDD_FEATURES names no feature file: ${f}`);
 return list.map(f=>path.join(ROOT,f));
}
const features=chosenFeatures();

test('Gherkin suite: SCN IDs, layers, step files and the node:test drift ratchet are consistent',t=>{
 const r=staticReport();
 for(const w of r.warnings){t.diagnostic(`warning: ${w}`);console.error(`⚠ ${w}`);}
 assert.deepEqual(r.problems,[]);
});

test('Gherkin suite: every scenario passes under cucumber-js',{skip:features.length?false:'ASC_BDD_FEATURES chose no feature'},async t=>{
 const r=await runAll(features);
 for(const f of r.features)await t.test(f.feature,async t2=>{
  assert.ok(f.scenarios.length>0,`${f.feature}: no scenario ran (exit ${f.exitCode})\n${f.log.slice(-3000)}`);
  for(const s of f.scenarios)await t2.test(s.name,{skip:s.status==='SKIPPED'&&s.tags.includes('@conditional-skip')?'conditional skip':false},()=>{
   assert.equal(s.status,'PASSED',`${s.uri}: ${s.name}: ${s.status}\n${s.message??''}`);
  });
 });
 assert.ok(r.total>0,'no scenario ran');
 assert.deepEqual(r.problems,[]);
});
