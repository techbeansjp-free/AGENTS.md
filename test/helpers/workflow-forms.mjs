/** The forms of a project's workflows that a docs-only merge into develop does not start (the reported case), shared by
 * the tests of the reader, risk-check and merge-check --light so all three judge the same texts. */
export const IDLE_FORMS=Object.freeze({
 'deploy.yml':`name: Deploy
on:
  push:
    branches:
      - develop
      - main
    paths-ignore:
      - 'docs/**'
      - '*.md'
  workflow_dispatch:
jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: ./scripts/deploy.sh
`,
 'release-drafter.yml':`name: Release Drafter
on:
  push:
    branches: [main]
jobs:
  update_release_draft:
    runs-on: ubuntu-latest
    steps:
      - uses: release-drafter/release-drafter@v6
`,
 'sync.yml':`name: Sync
on:
  push:
    branches:
    - "sync/**"
jobs:
  sync:
    runs-on: ubuntu-latest
    steps:
      - run: git push origin HEAD:release   # publish the synced branch
`,
 'pr-check.yml':`name: PR check
on:
  pull_request:
    branches: [develop]
  workflow_call:
    inputs:
      release:
        type: boolean
        default: false
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - run: npm run build -- --mode \${{ inputs.release && 'production' || 'check' }}
`
});

const steps=run=>`jobs:\n  d:\n    runs-on: ubuntu-latest\n    steps:\n      - run: ${run}\n`;
/**
 * One table for risk-check (a real Git repository, test_risk_check) and merge-check --light (the GitHub contents,
 * test_merge_check): a workflow at the base of a merge into main, a docs-only change, and the decision both must give.
 * Each case is {name, workflow, file (its name in .github/workflows, w.yml when left out), paths, expect}; a normal case
 * names the workflow in its reasons.
 */
export const WORKFLOW_CASES=Object.freeze([
 {name:'deploy: push to main, paths-ignore takes the docs',workflow:IDLE_FORMS['deploy.yml'],paths:['docs/README.md'],expect:'light'},
 {name:'deploy: push to main, paths-ignore *.md takes a root document',workflow:IDLE_FORMS['deploy.yml'],paths:['README.md'],expect:'light'},
 {name:'deploy: push to main, a document outside paths-ignore',workflow:IDLE_FORMS['deploy.yml'],paths:['guide/README.md'],expect:'normal'},
 {name:'release draft: push to another branch only',workflow:IDLE_FORMS['release-drafter.yml'].replace('[main]','[production]'),paths:['docs/README.md'],expect:'light'},
 {name:'release draft: push to main',workflow:IDLE_FORMS['release-drafter.yml'],paths:['docs/README.md'],expect:'normal'},
 {name:'sync: push to other branches only',workflow:IDLE_FORMS['sync.yml'],paths:['docs/README.md'],expect:'light'},
 {name:'PR check: pull_request without closed and workflow_call',workflow:IDLE_FORMS['pr-check.yml'],paths:['docs/README.md'],expect:'light'},
 {name:'PR check: pull_request with closed',workflow:IDLE_FORMS['pr-check.yml'].replace('    branches: [develop]','    types: [closed]'),paths:['docs/README.md'],expect:'normal'},
 {name:'push to the target with no path filter',workflow:`on:\n  push:\n    branches: [main]\n${steps('./deploy.sh')}`,paths:['docs/README.md'],expect:'normal'},
 {name:'a path filter that takes the change',workflow:`on:\n  push:\n    paths: ['docs/**']\n${steps('npm run docs:publish')}`,paths:['docs/README.md'],expect:'normal'},
 {name:'workflow_run',workflow:`on:\n  workflow_run:\n    workflows: [CI]\n    types: [completed]\n${steps('./deploy.sh')}`,paths:['docs/README.md'],expect:'normal'},
 {name:'release',workflow:`on:\n  release:\n    types: [published]\n${steps('npm publish')}`,paths:['docs/README.md'],expect:'normal'},
 {name:'deploy: a code change outside paths-ignore',workflow:IDLE_FORMS['deploy.yml'],paths:['src/app.mjs'],expect:'normal'},
 {name:'a path filter naming the directory of the change (unreadable here)',workflow:`on:\n  push:\n    paths: [docs]\n${steps('./deploy.sh')}`,paths:['docs/README.md'],expect:'normal'},
 {name:'a file in .github/workflows that is not a workflow',file:'README.md',workflow:'Run ./deploy.sh to deploy by hand.\n',paths:['docs/README.md'],expect:'light',notWorkflow:true},
 {name:'an `on:` the reader cannot take',workflow:`on: &events\n  push:\n    branches: [production]\n${steps('./deploy.sh')}`,paths:['docs/README.md'],expect:'normal'},
]);
