import test from 'node:test';
import assert from 'node:assert/strict';
import {workflowOn,mayRunOnMerge,deployWorkflows,globMatcher,FAIL} from '../src/workflow-triggers.mjs';
import {IDLE_FORMS} from './helpers/workflow-forms.mjs';

const DOCS={branches:['develop'],paths:['docs/README.md']};
const deploy=(text,ctx=DOCS)=>deployWorkflows([{name:'w.yml',text}],ctx).length===1;

test('the reported forms do not run on a docs-only merge into develop, so none is a deploy on merge',()=>{
 const entries=Object.entries(IDLE_FORMS).map(([name,text])=>({name,text}));
 assert.deepEqual(deployWorkflows(entries,DOCS),[]);
 for(const {name,text} of entries)assert.equal(mayRunOnMerge(text,DOCS),false,name);
});

test('a workflow that can deploy on the merge stays a deploy (the other side of each form)',()=>{
 const run=s=>`${s}\njobs:\n  d:\n    steps:\n      - run: ./deploy.sh\n`;
 // push to the target branch with no path filter
 assert(deploy(run('on:\n  push:\n    branches: [develop]')));
 assert(deploy(run('on: push')));assert(deploy(run('on: [push]')));assert(deploy(run('on:\n  push:')));
 // a path filter matching the change: code outside the ignored paths, or a listed path
 assert(deploy(IDLE_FORMS['deploy.yml'],{branches:['develop'],paths:['src/app.mjs']}));
 assert(deploy(IDLE_FORMS['deploy.yml'],{branches:['develop'],paths:['docs/README.md','src/app.mjs']}),'one path outside paths-ignore');
 assert(deploy(IDLE_FORMS['deploy.yml'],{branches:['develop'],paths:['docs/README.md','src/README.md']}),'*.md is the root only');
 assert(deploy(run('on:\n  push:\n    paths: [\'src/**\']'),{branches:['develop'],paths:['src/a/b.mjs']}));
 // the branch filter matching the target
 assert(deploy(IDLE_FORMS['release-drafter.yml'],{branches:['main'],paths:['docs/README.md']}));
 assert(deploy(IDLE_FORMS['sync.yml'],{branches:['sync/a/b'],paths:['docs/README.md']}));
 // events that follow a merge, whatever the filters
 assert(deploy(run('on:\n  workflow_run:\n    workflows: [CI]\n    types: [completed]')));
 assert(deploy(run('on:\n  release:\n    types: [published]')));
 assert(deploy(run('on:\n  pull_request:\n    types: [closed]\n    branches: [main]')));
 assert(deploy(run('on:\n  pull_request_target:\n    types:\n      - closed')));
 assert(deploy(run('on: [delete]')),'an event this reader does not know');
 assert(deploy(run('on:\n  repository_dispatch:')));
 // the PR check form with `closed` added
 assert(deploy(IDLE_FORMS['pr-check.yml'].replace('    branches: [develop]','    types: [opened, closed]')));
});

test('an `on:` the reader cannot take whole stays a deploy (fail closed)',()=>{
 const body='\njobs:\n  d:\n    steps:\n      - run: ./deploy.sh\n';
 for(const on of [
  'on: &t\n  push:\n    branches: [main]',            // an anchor
  'on:\n  push: *x',                                   // an alias
  'on:\n  push:\n    branches: !!seq [main]',          // a tag
  'on:\n  push:\n    branches: >\n      main',        // a block scalar
  'on: {push: {branches: [main]},\n  pull_request: {}}', // a flow collection over two lines
  'on:\n  push:\n\tbranches: [main]',                   // a tab
  'on:\n  push:\n    branches: ["ma\\in"]',           // an escape
  'on:\n  push:\n    branches: [main]\non: push',      // a second `on`
  '{on: push}',                                        // a flow mapping at the top
  'name: x',                                           // no `on`
  'on:',                                               // empty
  'on:\n  push:\n   branches: [main]\n  x',            // indentation it cannot read
 ])assert(deploy(on+body),on);
 assert(deploy(`on: push\n---\non: workflow_dispatch${body}`),'a second document');
 assert.equal(workflowOn('on:\n  push:\n    branches: !!seq [main]'),FAIL);
 // The filters it cannot read: unknown keys, both of a pair, glob characters it does not take, `!` in an ignore list.
 for(const push of [
  'push:\n    branches: [main]\n    branches-ignore: [x]',
  'push:\n    paths: [src]\n    paths-ignore: [docs/**]',
  'push:\n    paths-ignore: [\'docs/*.m?\']',
  'push:\n    paths-ignore: [\'docs/[ab]/**\']',
  'push:\n    paths-ignore: [\'docs/**\', \'!docs/x.md\']',
  'push:\n    branches: [\'!main\']',
  'push:\n    tags: [v*]',
  'push:\n    branches: [main]\n    tags: [v*]',
  'push:\n    unknown: [x]',
  'push:\n    branches: []',
 ])assert(deploy(`on:\n  ${push}${body}`,{branches:['develop'],paths:['docs/README.md']}),push);
 // Without the facts a filter needs, it counts as matching.
 assert(deploy(IDLE_FORMS['release-drafter.yml'],{paths:['docs/README.md']}));
 assert(deploy(IDLE_FORMS['deploy.yml'],{branches:['develop']}));
 assert(deploy(IDLE_FORMS['deploy.yml'],{branches:['develop'],paths:[]}));
 assert(deploy(IDLE_FORMS['deploy.yml'],{}));
});

test('the reader takes the usual forms of `on:`, as GitHub reads them',()=>{
 const obj=v=>JSON.parse(JSON.stringify(v,(k,x)=>x instanceof Map?Object.fromEntries(x):x));
 assert.deepEqual(obj(workflowOn('on: push')),'push');
 assert.deepEqual(obj(workflowOn('"on": [push, "pull_request"] # x')),['push','pull_request']);
 assert.deepEqual(obj(workflowOn("---\n# c\n'on':\n- push\n- pull_request\njobs: {}")),['push','pull_request']);
 assert.deepEqual(obj(workflowOn('on: {push: {branches: [main, \'release/**\']}, pull_request}')),{push:{branches:['main','release/**']},pull_request:null});
 assert.deepEqual(obj(workflowOn('on:\n  push:\n    branches:\n    - main   # same indent as its key\n    paths-ignore:\n      - "docs/**"\n  schedule:\n    - cron: \'0 0 * * *\'\n  workflow_dispatch:\n    inputs:\n      v:\n        description: "a: b"\njobs:\n  x:\n    steps:\n      - run: |\n          on: push\n')),
  {push:{branches:['main'],'paths-ignore':['docs/**']},schedule:[{cron:'0 0 * * *'}],workflow_dispatch:{inputs:{v:{description:'a: b'}}}});
 assert.deepEqual(obj(workflowOn('on:\n  push: ~\n  pull_request: null\n')),{push:null,pull_request:null});
 // Events that do not follow a merge stay idle, as before (schedule, by hand, a PR not closed, a reusable workflow).
 for(const on of ['on: schedule','on: [workflow_dispatch]','on:\n  pull_request:','on:\n  pull_request:\n    types: [opened, synchronize]','on:\n  pull_request_target:\n    types: [opened]','on: workflow_call','on:\n  merge_group:\n    types: [checks_requested]','on: [issue_comment, issues]'])
  assert.equal(mayRunOnMerge(on,DOCS),false,on);
});

test('branch and path patterns follow GitHub: `*` stops at /, `**` does not, a later `!` excludes and a later plain pattern includes again',()=>{
 const m=(p,s)=>globMatcher(p).test(s);
 assert(m('*.md','README.md'));assert(!m('*.md','docs/README.md'));assert(m('**.md','docs/a/README.md'));
 assert(m('docs/**','docs/a/b.md'));assert(m('**/migrate-*.sql','migrate-1.sql'));assert(m('**/migrate-*.sql','db/x/migrate-1.sql'));
 assert(m('release/*','release/1'));assert(!m('release/*','release/1/2'));assert(m('a.b','a.b'));assert(!m('a.b','axb'));
 for(const p of ['a?','a+','[ab]','a\\*','{a,b}','a!b',''])assert.equal(globMatcher(p),FAIL,p);
 const ctx=b=>({branches:[b],paths:['docs/a.md']});
 const on='on:\n  push:\n    branches:\n      - "release/**"\n      - "!release/**-alpha"\n      - "release/x-alpha"\n';
 assert.equal(mayRunOnMerge(on,ctx('release/1')),true);
 assert.equal(mayRunOnMerge(on,ctx('release/1-alpha')),false);
 assert.equal(mayRunOnMerge(on,ctx('release/x-alpha')),true);
 const paths='on:\n  push:\n    branches: [main]\n    paths:\n      - "src/**"\n      - "!src/**.md"\n';
 assert.equal(mayRunOnMerge(paths,{branches:['main'],paths:['src/a.md']}),false);
 assert.equal(mayRunOnMerge(paths,{branches:['main'],paths:['src/a.md','src/a.mjs']}),true);
 assert.equal(mayRunOnMerge('on:\n  push:\n    branches-ignore: [main]',{branches:['main'],paths:['x']}),false);
 assert.equal(mayRunOnMerge('on:\n  push:\n    branches-ignore: [main]',{branches:['develop'],paths:['x']}),true);
});

test('a workflow that runs on the merge and calls a local reusable workflow that deploys is a deploy',()=>{
 const caller={name:'.github/workflows/ci.yml',text:'on:\n  push:\n    branches: [main]\njobs:\n  d:\n    uses: ./.github/workflows/shared.yml\n'};
 const callee={name:'.github/workflows/shared.yml',text:'on: workflow_call\njobs:\n  d:\n    steps:\n      - run: npm publish\n'};
 assert.deepEqual(deployWorkflows([caller,callee],{branches:['main'],paths:['docs/a.md']}),['.github/workflows/ci.yml']);
 assert.deepEqual(deployWorkflows([caller,callee],{branches:['develop'],paths:['docs/a.md']}),[]);
 assert.deepEqual(deployWorkflows([caller,{...callee,text:'on: workflow_call\njobs:\n  d:\n    steps:\n      - run: npm test\n'}],{branches:['main'],paths:['docs/a.md']}),[]);
 // A cycle of calls ends.
 assert.deepEqual(deployWorkflows([{...caller,text:caller.text.replace('shared','ci')}],{branches:['main'],paths:['x']}),[]);
});

test('a push with no branch filter also runs for tag pushes, where GitHub reads no path filter, so it may run',()=>{
 const body='\njobs:\n  d:\n    steps:\n      - run: ./deploy.sh\n';
 assert(deploy(`on:\n  push:\n    paths-ignore: ['docs/**']${body}`));
 assert(!deploy(`on:\n  push:\n    branches: [develop]\n    paths-ignore: ['docs/**']${body}`),'a branch filter keeps tags out');
});

test('the glob is matched without backtracking: many ** parts and a deep path stay fast, and ** takes a newline too',()=>{
 const p='**/'.repeat(12)+'never.md',name='a/'.repeat(200)+'a.md',start=Date.now();
 assert.equal(globMatcher(p).test(name),false);assert(Date.now()-start<1000,'linear time');
 assert.equal(globMatcher('**').test('docs/a\nb.md'),true);assert.equal(globMatcher('docs/**').test('docs/a\nb.md'),true);
 assert.equal(globMatcher('**/x.md').test('a\n/x.md'),true);assert.equal(globMatcher('*.md').test('a\nb.md'),true);
 assert(deploy(`on:\n  push:\n    branches: [develop]\n    paths: ['**']\njobs:\n  d:\n    steps:\n      - run: ./deploy.sh\n`,{branches:['develop'],paths:['docs/a\nb.md']}));
});

test('a local reusable workflow is followed from a quoted `uses` key and from a flow mapping',()=>{
 // A block scalar value is not followed: it may name a callee that deploys.
 assert.deepEqual(deployWorkflows([{name:'.github/workflows/ci.yml',text:'on:\n  push:\n    branches: [main]\njobs:\n  d:\n    uses: >-\n      ./.github/workflows/shared.yml\n'}],{branches:['main'],paths:['docs/a.md']}),['.github/workflows/ci.yml']);
 // Nor is any other value that is not a literal path: an alias, an anchor, a tag, a double-quoted escape, or a
 // single-quoted escaped quote. Each names a callee (here an idle one) the reader cannot resolve, so it may deploy.
 const idle={name:'.github/workflows/shared.yml',text:'on: workflow_call\njobs:\n  d:\n    steps:\n      - run: echo ok\n'};
 for(const uses of ['>-\n      ./.github/workflows/shared.yml','|\n      ./.github/workflows/shared.yml','*callee','&callee ./.github/workflows/shared.yml','!!str ./.github/workflows/shared.yml','"./.github/workflows/shar\\u0065d.yml"',"'./.github/workflows/it''s.yml'"])
  assert.deepEqual(deployWorkflows([{name:'.github/workflows/ci.yml',text:`on:\n  push:\n    branches: [main]\njobs:\n  d:\n    uses: ${uses}\n`},idle],{branches:['main'],paths:['docs/a.md']}),['.github/workflows/ci.yml'],uses);
 assert.deepEqual(deployWorkflows([{name:'.github/workflows/ci.yml',text:'on:\n  push:\n    branches: [main]\njobs:\n  d: {uses: *callee}\n'},idle],{branches:['main'],paths:['docs/a.md']}),['.github/workflows/ci.yml'],'flow alias');
 // A literal path to an idle callee stays idle.
 assert.deepEqual(deployWorkflows([{name:'.github/workflows/ci.yml',text:'on:\n  push:\n    branches: [main]\njobs:\n  d:\n    uses: "./.github/workflows/shared.yml"\n'},idle],{branches:['main'],paths:['docs/a.md']}),[]);
 const callee={name:'.github/workflows/shared.yml',text:'on: workflow_call\njobs:\n  d:\n    steps:\n      - run: npm publish\n'};
 for(const job of ['  d:\n    "uses": ./.github/workflows/shared.yml\n','  d: {uses: ./.github/workflows/shared.yml}\n','  d: {uses: ./.github/workflows/shared.yml, with: {a: 1}}\n',"  d:\n    'uses': './.github/workflows/shared.yml'\n"])
  assert.deepEqual(deployWorkflows([{name:'.github/workflows/ci.yml',text:`on:\n  push:\n    branches: [main]\njobs:\n${job}`},callee],{branches:['main'],paths:['docs/a.md']}),['.github/workflows/ci.yml'],job);
});
