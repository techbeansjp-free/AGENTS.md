#!/usr/bin/env node
// Static checks of the Gherkin suite and of the declared test contract (.agent-skill-chain/project/choices/development.json):
// - features live only in test/features/<declared layer>/, start with the @<layer> tag, use the declared dialect;
// - every scenario has a SCN ID `SCN-<UNIT|INT|E2E>-<AREA>-<NNN>` matching its layer, unique across the suite;
// - every feature has its step file test/steps/<layer>/<stem>.steps.mjs and every step file has its feature;
// - step files do not run node:test; no file with a forbidden test suffix exists under test/;
// - drift ratchet: no listed file is missing, no file is listed in two groups (test/bdd-migration/<group>.json), and no file exists
//   both as node:test and as a feature (a moved file is deleted in the same change);
// - a node:test file listed in no group is a warning counted in the later group while test/bdd-migration/later.json says
//   "unlistedNodeTest": "later" (so a PR that adds one does not break the PRs queued beside it), and a problem when it says
//   "fail" (the final migration PR flips it) or when the field or later.json is missing; "later" with every list empty is a
//   problem, so the migration cannot end without the flip.
//   node scripts/bdd-check.mjs   → prints problems and warnings, exit 1 when any problem
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parse} from '@babel/parser';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const LAYER_TAG={unit:'UNIT',integration:'INT',e2e:'E2E'};
export const SCN=/^SCN-(UNIT|INT|E2E)-[A-Z0-9]+(?:-[A-Z0-9]+)*-\d{3,}$/;
const RUNNER_ITSELF=new Set(['test_bdd_suite.mjs']);

/** Whether a module imports node:test's test runner (default or named `test`), read on the syntax tree so a fixture
 * string that contains such an import does not count. */
function runsNodeTest(src){
 let ast;try{ast=parse(src,{sourceType:'module',allowAwaitOutsideFunction:true,plugins:['importAttributes']});}catch{return true;}
 return ast.program.body.some(n=>n.type==='ImportDeclaration'&&n.source.value==='node:test'&&n.specifiers.some(s=>s.type==='ImportDefaultSpecifier'||s.type==='ImportNamespaceSpecifier'||s.imported?.name==='test'));
}
const declared=root=>JSON.parse(fs.readFileSync(path.join(root,'.agent-skill-chain/project/choices/development.json'),'utf8'));
const ls=d=>{try{return fs.readdirSync(d,{withFileTypes:true});}catch{return [];}};

export function listFeatures(root=ROOT){
 return ls(path.join(root,'test/features')).filter(d=>d.isDirectory()).flatMap(d=>ls(path.join(root,'test/features',d.name)).filter(f=>f.name.endsWith('.feature')).map(f=>path.join(root,'test/features',d.name,f.name))).sort();
}
/** The step files a feature loads: its own, plus shared steps under test/steps/common/. */
export function stepsFor(feature,root=ROOT){
 const layer=path.basename(path.dirname(feature)),stem=path.basename(feature,'.feature');
 const common=ls(path.join(root,'test/steps/common')).filter(f=>f.name.endsWith('.steps.mjs')).map(f=>path.join(root,'test/steps/common',f.name));
 return [path.join(root,'test/steps',layer,`${stem}.steps.mjs`),...common.sort()];
}

/**
 * #2921: the features each step file is loaded for, the inverse of stepsFor over every feature: {steps: Map(step file →
 * [feature]), features: [feature]}, every path relative to root in `/` form. A step file stepsFor gives no feature (no
 * own feature, not under test/steps/common) is not in the map: which process loads it is not known here.
 */
export function featuresByStep(root=ROOT){
 const rel=p=>path.relative(root,p).split(path.sep).join('/');
 const features=listFeatures(root),steps=new Map();
 for(const feature of features)for(const step of stepsFor(feature,root)){
  if(!fs.existsSync(step))continue;
  const key=rel(step);
  if(!steps.has(key))steps.set(key,[]);
  steps.get(key).push(rel(feature));
 }
 return {steps,features:features.map(rel)};
}

/**
 * #2921: the features a run of the suite is limited to. ASC_BDD_FEATURES is a JSON array of feature paths relative to
 * root, honoured only with ASC_BDD_FEATURES_BY set to FEATURES_BY, as scripts/affected-tests.mjs --run sets both: a list
 * left exported in a shell never narrows npm test or a measurement. Otherwise every feature. A value that is not such an
 * array, or that names a path that is not a feature of the suite, throws: a narrowed run never runs fewer than it names.
 */
export const FEATURES_ENV='ASC_BDD_FEATURES',FEATURES_BY_ENV='ASC_BDD_FEATURES_BY',FEATURES_BY='affected-tests --run';
export function suiteFeatures(env=process.env,root=ROOT){
 const all=listFeatures(root),raw=env[FEATURES_ENV];
 if(raw===undefined||raw===''||env[FEATURES_BY_ENV]!==FEATURES_BY)return all;
 let names;
 try{names=JSON.parse(raw);}catch{throw Error(`${FEATURES_ENV} is not JSON: ${raw.slice(0,200)}`);}
 if(!Array.isArray(names)||!names.length||!names.every(n=>typeof n==='string'))throw Error(`${FEATURES_ENV} must be a non-empty JSON array of feature paths`);
 const chosen=names.map(n=>path.resolve(root,n));
 const unknown=chosen.filter(f=>!all.includes(f));
 if(unknown.length)throw Error(`${FEATURES_ENV} names what is not a feature of test/features: ${unknown.map(f=>path.relative(root,f)).join(', ')}`);
 return [...new Set(chosen)].sort();
}

/** The problems that fail the suite. */
export function staticCheck(root=ROOT){return staticReport(root).problems;}

/** Unlisted node:test files: 'later' counts them in the later group with a warning, 'fail' makes each a problem. */
export const UNLISTED_MODES=['later','fail'];

/** {problems, warnings, unlisted, unlistedMode}: problems fail the suite, warnings are printed and do not. */
export function staticReport(root=ROOT){
 const problems=[],warnings=[];const dev=declared(root);
 if(dev.testRunner!=='cucumber-js')problems.push(`development.json declares testRunner ${dev.testRunner}; this suite runs cucumber-js`);
 const layers=new Set(dev.testLayers??[]);const dialect=dev.gherkinDialect??'en';
 for(const d of ls(path.join(root,'test/features')))if(!d.isDirectory()||!layers.has(d.name))problems.push(`test/features/${d.name}: not a declared test layer (${[...layers].join(', ')})`);
 const ids=new Map();
 for(const feature of listFeatures(root)){
  const rel=path.relative(root,feature),layer=path.basename(path.dirname(feature));
  const text=fs.readFileSync(feature,'utf8');
  const lang=text.split('\n').map(l=>l.trim()).find(l=>l.startsWith('#')&&/^#\s*language:/.test(l))?.replace(/^#\s*language:/,'').trim()||'en';
  if(lang!==dialect)problems.push(`${rel}: Gherkin dialect ${lang}, declared ${dialect}`);
  const firstTags=text.split('\n').find(l=>l.trim()&&!l.trim().startsWith('#'))??'';
  if(!firstTags.split(/\s+/).includes(`@${layer}`))problems.push(`${rel}: the feature must start with the @${layer} tag`);
  let count=0;
  text.split('\n').forEach((line,i)=>{
   const m=line.match(/^\s*(?:Scenario|Example|Scenario Outline|Scenario Template):\s*(\S*)/);
   if(!m)return;count++;
   const id=m[1];
   if(!SCN.test(id))problems.push(`${rel}:${i+1}: scenario without a SCN ID (SCN-<UNIT|INT|E2E>-<AREA>-<NNN>): ${line.trim()}`);
   else if(id.split('-')[1]!==LAYER_TAG[layer])problems.push(`${rel}:${i+1}: ${id} is not a ${layer} ID (SCN-${LAYER_TAG[layer]}-…)`);
   if(ids.has(id))problems.push(`${rel}:${i+1}: ${id} is also used at ${ids.get(id)}`);else ids.set(id,`${rel}:${i+1}`);
  });
  if(!count)problems.push(`${rel}: no scenario`);
  const own=stepsFor(feature,root)[0];
  if(!fs.existsSync(own))problems.push(`${rel}: step file ${path.relative(root,own)} is missing`);
 }
 for(const d of ls(path.join(root,'test/steps')).filter(d=>d.isDirectory()&&d.name!=='common'))
  for(const f of ls(path.join(root,'test/steps',d.name)).filter(f=>f.name.endsWith('.steps.mjs'))){
   const stem=f.name.replace(/\.steps\.mjs$/,'');const rel=`test/steps/${d.name}/${f.name}`;
   if(!fs.existsSync(path.join(root,'test/features',d.name,`${stem}.feature`)))problems.push(`${rel}: no feature test/features/${d.name}/${stem}.feature uses it`);
   if(runsNodeTest(fs.readFileSync(path.join(root,rel),'utf8')))problems.push(`${rel}: a step file must not run node:test tests`);
  }
 const walk=d=>ls(d).flatMap(e=>e.isDirectory()?(e.name==='node_modules'?[]:walk(path.join(d,e.name))):[path.join(d,e.name)]);
 for(const f of walk(path.join(root,'test')))for(const s of dev.forbiddenTestFileSuffixes??[])if(f.endsWith(s))problems.push(`${path.relative(root,f)}: forbidden test file suffix ${s}`);
 // Drift ratchet between the declaration (cucumber-js) and the node:test files still waiting to move.
 // One list per migration group (test/bdd-migration/<group>.json), so parallel moves edit different files.
 const listed=new Set();let unlistedMode='fail';
 for(const f of ls(path.join(root,'test/bdd-migration')).filter(f=>f.name.endsWith('.json'))){
  const data=JSON.parse(fs.readFileSync(path.join(root,'test/bdd-migration',f.name),'utf8'));
  for(const name of data.nodeTestRemaining){
   if(listed.has(name))problems.push(`test/bdd-migration/${f.name}: ${name} is listed in more than one group`);
   listed.add(name);
  }
  if(!('unlistedNodeTest' in data))continue;
  if(f.name!=='later.json')problems.push(`test/bdd-migration/${f.name}: unlistedNodeTest belongs only in later.json`);
  else if(!UNLISTED_MODES.includes(data.unlistedNodeTest))problems.push(`test/bdd-migration/later.json: unlistedNodeTest is ${JSON.stringify(data.unlistedNodeTest)}, expected one of ${UNLISTED_MODES.join(', ')}`);
  else unlistedMode=data.unlistedNodeTest;
 }
 const actual=new Set(ls(path.join(root,'test')).filter(f=>f.isFile()&&/^test_.*\.mjs$/.test(f.name)&&!RUNNER_ITSELF.has(f.name)).map(f=>`test/${f.name}`));
 const unlisted=[...actual].filter(f=>!listed.has(f)).sort();
 // The later mode ends with the migration: once every list is empty, it must have been flipped to 'fail'.
 if(unlistedMode==='later'&&!listed.size)problems.push('test/bdd-migration/later.json: every list in test/bdd-migration is empty, so the migration is over: set unlistedNodeTest to "fail"');
 if(unlistedMode==='fail')for(const f of unlisted)problems.push(`${f}: a node:test file not listed in test/bdd-migration/*.json; write new tests as scenarios (the declared runner is cucumber-js)`);
 else if(unlisted.length)warnings.push(`node:test files not listed in test/bdd-migration/*.json, counted in the later group: ${unlisted.join(', ')}; write new behaviour as scenarios (docs/bdd-migration.md)`);
 for(const f of listed)if(!actual.has(f))problems.push(`test/bdd-migration/*.json lists ${f}, which no longer exists: remove it from the list`);
 const stems=new Set(listFeatures(root).map(f=>path.basename(f,'.feature')));
 for(const f of actual)if(stems.has(path.basename(f,'.mjs')))problems.push(`${f}: moved to a feature but the node:test file is still there`);
 return {problems,warnings,unlisted,unlistedMode};
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 const {problems,warnings}=staticReport();
 for(const p of problems)console.error(`✖ ${p}`);
 for(const w of warnings)console.error(`⚠ ${w}`);
 console.log(`bdd-check: features ${listFeatures().length} problems ${problems.length} warnings ${warnings.length}`);
 process.exitCode=problems.length?1:0;
}
