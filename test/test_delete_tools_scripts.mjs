/**
 * A recursive deletion by a deletion tool other than rm (rimraf, del, del-cli, shx rm) or by a script of package.json
 * that a package manager runs (npm run NAME, pnpm NAME, yarn NAME, bun run NAME) is judged by the delete guard as the
 * same deletion written with rm -rf: a root or home is refused, a path outside the working areas is asked, and a path
 * inside them passes. trash (recoverable) is not a deletion. A script that is not read (no package.json, no such
 * script, a workspace selector) is not refused for that alone; a script read whole that deletes a path not known is
 * refused as rm -rf "$X" is. The confirmations before a change of production and before an irreversible deletion stay.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {deleteDecision} from '../src/delete-guard.mjs';
import {externalChangeDecision} from '../src/external-change-guard.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const HOME='/Users/u';
const fixture=()=>{
 const root=tempDir('asc-delete-tools-'),repo=path.join(root,'repo');
 fs.mkdirSync(path.join(repo,'.git'),{recursive:true});fs.mkdirSync(path.join(repo,'sub'));fs.mkdirSync(path.join(repo,'other'));
 fs.writeFileSync(path.join(repo,'package.json'),JSON.stringify({scripts:{
  clean:'rimraf dist',nuke:'rm -rf ~',root:'rimraf /',opt:'rimraf /opt/x',wipe:'rimraf',build:'npm run clean && tsc',
  chain:'npm run nuke',var:'rm -rf "$X"',inside:'rm -rf dist coverage',pretest:'rm -rf ~',test:'node --test',
  trash:'trash ~',lint:'eslint .',del:'del-cli dist',shx:'shx rm -rf dist'}}));
 fs.writeFileSync(path.join(repo,'other','package.json'),JSON.stringify({scripts:{clean:'rm -rf ~',tidy:'rm -rf build'}}));
 fs.writeFileSync(path.join(repo,'sub','package.json'),'{ not json');
 return repo;
};
const decider=repo=>(command,cwd=repo)=>deleteDecision({tool_name:'Bash',cwd,tool_input:{command}},{home:HOME,projectDir:null,tempDirs:['/var/folders/qc/sqx/T'],roots:[repo],env:{}})?.decision??'pass';

test('criterion 1: a deletion tool is judged as rm -rf of the same targets (fails before the fix)',()=>{
 const decide=decider(fixture());
 for(const [tool,rm] of [['rimraf ~','rm -rf ~'],['rimraf /','rm -rf /'],['rimraf /opt/x','rm -rf /opt/x'],['rimraf dist','rm -rf dist'],
  ['del-cli ~','rm -rf ~'],['del ~','rm -rf ~'],['del /opt/x','rm -rf /opt/x'],['del dist','rm -rf dist'],['shx rm -rf ~','rm -rf ~'],
  ['shx --silent rm -rf /opt/x','rm -rf /opt/x'],['shx rm -rf dist','rm -rf dist'],['rimraf "$X"','rm -rf "$X"'],['rimraf --glob ~/x/..','rm -rf ~/x/..'],
  ['sudo rimraf /','sudo rm -rf /'],['rimraf -- ~','rm -rf -- ~'],['rimraf --preserve-root=false /usr','rm -rf /usr']]){
  assert.equal(decide(tool),decide(rm),`${tool} as ${rm}`);
 }
 for(const c of ['rimraf ~','npx rimraf /','pnpm exec rimraf ~','bunx rimraf ~','npx rimraf@5 ~','npx -y del-cli /','yarn dlx rimraf ~','mise exec -- rimraf ~',
  'del-cli ~','shx rm -rf ~','/usr/local/bin/rimraf /','sh -c "rimraf ~"','find . -name x -exec rimraf / \\;','ls | xargs rimraf','ls | xargs shx rm -rf'])assert.equal(decide(c),'deny',c);
 assert.equal(decide('rimraf /opt/x'),'ask');
 for(const c of ['rimraf dist','rimraf ./dist coverage','del dist "!dist/keep"','del-cli "dist/**"','shx rm -rf dist','rimraf /tmp/asc-x'])assert.equal(decide(c),'pass',c);
});

test('criterion 1: a tool that globs its operands reads a quoted glob as a glob; dry runs, non-recursive shx rm and trash do not delete',()=>{
 const decide=decider(fixture());
 for(const c of ['del "/*"',"rimraf '/*'","shx rm -rf '/*'","del '~/*'"])assert.equal(decide(c),'deny',c);
 for(const c of ['del --dry-run ~','del-cli -d /','shx rm ~','trash ~','trash-put ~','trash /','echo rimraf ~','git commit -m "use rimraf dist"','grep -r rimraf src'])assert.equal(decide(c),'pass',c);
});

test('criterion 2: a script of package.json is judged as its code written in the package directory (fails before the fix)',()=>{
 const repo=fixture(),decide=decider(repo);
 for(const c of ['npm run nuke','npm run-script nuke','pnpm run nuke','pnpm nuke','yarn nuke','yarn run nuke','bun run nuke','bun nuke','npm run root',
  'npm run chain','npm test','npm run var','npm run wipe -- ~','pnpm wipe ~','yarn wipe ~','npm run nuke -- -w a','npm --prefix other run clean',
  'pnpm -C other clean','yarn --cwd other clean','bun run --cwd other clean','cd other && npm run clean','mise exec -- npm run nuke','sh -c "npm run nuke"',
  'npm run --silent nuke','pnpm test'])assert.equal(decide(c),'deny',c);
 assert.equal(decide('npm run opt'),'ask');
 // inside the package directory: the shell's directory is not where the script runs (npm runs it at the package root)
 for(const c of ['npm run clean','npm run build','npm run inside','yarn inside','pnpm del','bun run shx','cd sub/.. && npm run inside','npm run trash','npm run lint',
  'cd other && npm run tidy','npm --prefix other run tidy'])assert.equal(decide(c),'pass',c);
 assert.equal(decide('npm run inside',path.join(repo,'other')),'pass','other has no script inside');
});

test('criterion 2: a script that is not read passes as before (no new stop without evidence); built-in commands are not scripts',()=>{
 const repo=fixture(),decide=decider(repo);
 for(const c of ['npm run missing','pnpm missing','npm run nuke -w a','npm run nuke --workspaces','pnpm -r run nuke','pnpm --filter web nuke','pnpm -w nuke',
  'yarn workspace web nuke','yarn workspaces foreach run nuke','bun run --filter web nuke','cd "$X" && npm run nuke','npm --prefix "$D" run nuke',
  'npm run "$S"','npm install','pnpm install','yarn add rimraf','bun install','yarn','npm run','npm --unknown-flag run nuke'])assert.equal(decide(c),'pass',c);
 assert.equal(decide('npm run clean',path.join(repo,'sub')),'pass','a package.json that is not JSON');
 assert.equal(decide('npm run nuke','/r/none'),'pass','no package.json');
});

// 本番の変更・取り消せない削除の確認が残ることの試験
test('the confirmation before a change of production and before an irreversible deletion stays',()=>{
 const decide=decider(fixture());
 for(const c of ['rm -rf /','rm -rf ~','rm -rf "$DIR"','find / -delete','npx rm -rf /'])assert.equal(decide(c),'deny',c);
 for(const c of ['rm -rf /opt/x','rimraf /opt/x'])assert.equal(decide(c),'ask',c);
 for(const c of ['terraform apply','kubectl delete deployment web','gh release create v1','npm publish'])
  assert.equal(externalChangeDecision({tool_name:'Bash',cwd:'/r/repo',tool_input:{command:c}},{env:{}})?.decision,'ask',c);
});

// review 1 (M1, M2): the command that find -exec and xargs run is read (shx rm, a script), and only that command
test('find -exec and xargs: shx rm and a script they run are read; a tool name among the words of another command is not',()=>{
 const repo=fixture(),decide=decider(repo);
 for(const c of ['find / -exec shx rm -rf {} +','find . -exec shx rm -rf ~ \\;','find . -maxdepth 0 -exec npm run nuke \\;','ls | xargs npm run nuke','ls | xargs npm run clean',
  'ls | xargs rimraf','ls | xargs -I{} del {}','ls | xargs -n 1 shx rm -rf','ls | xargs -- rimraf'])assert.equal(decide(c),'deny',c);
 for(const c of ['find . -name x -exec shx rm {} \\;','git ls-files | xargs grep -n rimraf','ls | xargs echo del','ls | xargs -I{} grep del-cli {}','ls | xargs npm run lint',
  'find . -name "*.js" -exec grep -l rimraf {} +','find . -maxdepth 0 -exec npm run lint \\;'])assert.equal(decide(c),'pass',c);
});

// review 1 (M3): npm reads its directory options after the script name too, up to a --
test('npm run x --prefix d reads the script of d, as npm --prefix d run x',()=>{
 const decide=decider(fixture());
 for(const c of ['npm run clean --prefix other','npm run clean -C other','npm run clean --prefix=other','npm run clean -Cother'])assert.equal(decide(c),'deny',c);
 for(const c of ['npm run clean --prefix "$D"','npm run tidy --prefix other','npm run clean -- --prefix other'])assert.equal(decide(c),'pass',c);
});

// review 1 (M4): the lifecycle scripts that a manager runs for its own commands are read as the scripts it runs
test('install, ci, rebuild, pack, publish and restart run the lifecycle scripts of package.json, judged as their code',()=>{
 const root=tempDir('asc-delete-life-'),repo=path.join(root,'repo'),safe=path.join(root,'safe');
 for(const d of [repo,safe])fs.mkdirSync(path.join(d,'.git'),{recursive:true});
 fs.writeFileSync(path.join(repo,'package.json'),JSON.stringify({scripts:{postinstall:'rm -rf ~',prepack:'rimraf /',stop:'rm -rf ~'}}));
 fs.writeFileSync(path.join(safe,'package.json'),JSON.stringify({scripts:{postinstall:'rm -rf dist',prepare:'rimraf build',prepack:'rimraf lib'}}));
 const decide=decider(repo);
 for(const c of ['npm install','npm i lodash','npm ci','npm rebuild','npm pack','npm publish','npm restart','pnpm install','pnpm add x','yarn','yarn install','yarn add x','bun install','npm install-test'])
  assert.equal(decide(c),'deny',c);
 const ok=decider(safe);
 for(const c of ['npm install','npm ci','yarn','pnpm install','bun install','npm pack','npm restart'])assert.equal(ok(c,safe),'pass',c);
});
