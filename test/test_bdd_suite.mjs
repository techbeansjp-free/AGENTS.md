// The entry that runs the Gherkin suite from `npm test` (node --test test/test_*.mjs) while tests move from node:test:
// the static and drift checks, then every feature through scripts/bdd-run.mjs, one subtest per scenario so the
// node:test counts include the scenarios. It fails when no scenario runs.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runAll} from '../scripts/bdd-run.mjs';
import {staticReport,suiteFeatures,FEATURES_BY,FEATURES_BY_ENV,FEATURES_ENV} from '../scripts/bdd-check.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421); each feature process (bdd-run.mjs) copies this PATH.
directGit();

test('Gherkin suite: SCN IDs, layers, step files and the node:test drift ratchet are consistent',t=>{
 const r=staticReport();
 for(const w of r.warnings){t.diagnostic(`warning: ${w}`);console.error(`⚠ ${w}`);}
 assert.deepEqual(r.problems,[]);
});

test('Gherkin suite: every scenario passes under cucumber-js',async t=>{
 // #2921: scripts/affected-tests.mjs --run limits the run to the features a change reaches (ASC_BDD_FEATURES); CI does not set it.
 // Read once and removed: every feature process copies this environment, and what it starts must not inherit the list.
 const features=suiteFeatures(),narrowed=process.env[FEATURES_BY_ENV]===FEATURES_BY&&Boolean(process.env[FEATURES_ENV]);
 delete process.env[FEATURES_ENV];delete process.env[FEATURES_BY_ENV];
 if(narrowed)t.diagnostic(`${FEATURES_ENV}: ${features.length} features only`);
 const r=await runAll(features);
 for(const f of r.features)await t.test(f.feature,async t2=>{
  // #2908: the time of the feature's processes, so a run here and in CI can be compared feature by feature.
  t2.diagnostic(`bdd-run: ${f.feature} ${f.ms} ms in ${f.processes} process(es)`);
  assert.ok(f.scenarios.length>0,`${f.feature}: no scenario ran (exit ${f.exitCode})\n${f.log.slice(-3000)}`);
  for(const s of f.scenarios)await t2.test(s.name,{skip:s.status==='SKIPPED'&&s.tags.includes('@conditional-skip')?'conditional skip':false},()=>{
   assert.equal(s.status,'PASSED',`${s.uri}: ${s.name}: ${s.status}\n${s.message??''}`);
  });
 });
 assert.ok(r.total>0,'no scenario ran');
 assert.deepEqual(r.problems,[]);
});
