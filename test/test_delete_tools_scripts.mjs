/**
 * A recursive deletion by a deletion tool other than rm (rimraf, del, del-cli, shx rm) or by a script of package.json
 * that a package manager runs (npm run NAME, pnpm NAME, yarn NAME, bun run NAME) is judged by the delete guard as the
 * same deletion written with rm -rf: a root or home is refused, and any other path passes as with rm -rf (#2829: no
 * ask). trash (recoverable) is not a deletion. A script that is not read (no package.json, no such
 * script, a workspace selector) is not refused for that alone; a script read whole that deletes a path not known is
 * refused as rm -rf "$X" is. An irreversible deletion stays refused.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {deleteDecision} from '../src/delete-guard.mjs';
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
// #2681: a target that the command's text does not show (a variable, the words that xargs or find -exec give, the code
// that find -exec or xargs run, a script that deletes "$X") is not read, so the command passes; only a root read is refused.
const NOT_READ=new Set(["ls | xargs rimraf", "ls | xargs shx rm -rf", "npm run var", "rm -rf \"$DIR\"", "find . -maxdepth 0 -exec npm run nuke \\;", "ls | xargs npm run nuke", "ls | xargs npm run clean", "ls | xargs -I{} del {}", "ls | xargs -n 1 shx rm -rf", "ls | xargs -- rimraf", "find . -maxdepth 0 -execdir npm run nuke \\;", "find . -maxdepth 0 -okdir npm run nuke \\;", "ls | xargs sh -c 'npm run nuke'", "find . -exec sh -c 'npm run nuke' \\;", "ls | xargs bash -c 'eval npm run nuke'", "ls | xargs -i npm run nuke {}", "ls | xargs -i rimraf {}", "ls | xargs -l del", "ls | xargs -i shx rm -rf {}", "ls | xargs -e rimraf", "ls | xargs -iX rimraf X", "ls | xargs --replace rimraf {}", "find . -name package.json -execdir npm run nuke \\;", "find . -okdir npm run lint \\;", "find . -exec sh -c 'cd sub && npm run nuke' \\;", "ls | xargs sh -c 'cd sub && npm run nuke'", "ls | xargs sh -c 'xargs npm --prefix sub run nuke'", "ls | xargs sh -c 'find . -exec npm --prefix sub run nuke \\;'", "find . -exec npm --prefix sub run nuke \\;"]);
const want=c=>NOT_READ.has(c)?'pass':'deny';

test('criterion 1: a deletion tool is judged as rm -rf of the same targets (fails before the fix)',()=>{
 const decide=decider(fixture());
 for(const [tool,rm] of [['rimraf ~','rm -rf ~'],['rimraf /','rm -rf /'],['rimraf /opt/x','rm -rf /opt/x'],['rimraf dist','rm -rf dist'],
  ['del-cli ~','rm -rf ~'],['del ~','rm -rf ~'],['del /opt/x','rm -rf /opt/x'],['del dist','rm -rf dist'],['shx rm -rf ~','rm -rf ~'],
  ['shx --silent rm -rf /opt/x','rm -rf /opt/x'],['shx rm -rf dist','rm -rf dist'],['rimraf "$X"','rm -rf "$X"'],['rimraf --glob ~/x/..','rm -rf ~/x/..'],
  ['sudo rimraf /','sudo rm -rf /'],['rimraf -- ~','rm -rf -- ~'],['rimraf --preserve-root=false /usr','rm -rf /usr']]){
  assert.equal(decide(tool),decide(rm),`${tool} as ${rm}`);
 }
 for(const c of ['rimraf ~','npx rimraf /','pnpm exec rimraf ~','bunx rimraf ~','npx rimraf@5 ~','npx -y del-cli /','yarn dlx rimraf ~','mise exec -- rimraf ~',
  'del-cli ~','shx rm -rf ~','/usr/local/bin/rimraf /','sh -c "rimraf ~"','find . -name x -exec rimraf / \\;','ls | xargs rimraf','ls | xargs shx rm -rf'])assert.equal(decide(c),want(c),c);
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
  'npm run --silent nuke','pnpm test'])assert.equal(decide(c),want(c),c);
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

test('an irreversible deletion stays refused',()=>{
 const decide=decider(fixture());
 for(const c of ['rm -rf /','rm -rf ~','rm -rf "$DIR"','find / -delete','npx rm -rf /'])assert.equal(decide(c),want(c),c);
});

// review 1 (M1, M2): the command that find -exec and xargs run is read (shx rm, a script), and only that command
test('find -exec and xargs: shx rm and a script they run are read; a tool name among the words of another command is not',()=>{
 const repo=fixture(),decide=decider(repo);
 for(const c of ['find / -exec shx rm -rf {} +','find . -exec shx rm -rf ~ \\;','find . -maxdepth 0 -exec npm run nuke \\;','ls | xargs npm run nuke','ls | xargs npm run clean',
  'ls | xargs rimraf','ls | xargs -I{} del {}','ls | xargs -n 1 shx rm -rf','ls | xargs -- rimraf'])assert.equal(decide(c),want(c),c);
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

// re-check 1 (M1, N1, N2, L1)
test('find -execdir/-okdir, a shell that find or xargs start, xargs -i/-l/-e; --ignore-scripts and -g; npm restart',()=>{
 const repo=fixture(),decide=decider(repo);
 for(const c of ['find . -maxdepth 0 -execdir npm run nuke \\;','find . -maxdepth 0 -okdir npm run nuke \\;',"ls | xargs sh -c 'npm run nuke'","find . -exec sh -c 'npm run nuke' \\;",
  "ls | xargs bash -c 'eval npm run nuke'",'ls | xargs -i npm run nuke {}','ls | xargs -i rimraf {}','ls | xargs -l del','ls | xargs -i shx rm -rf {}','ls | xargs -e rimraf',
  'ls | xargs -iX rimraf X','ls | xargs --replace rimraf {}'])assert.equal(decide(c),want(c),c);
 for(const c of ['ls | xargs -i grep rimraf {}','ls | xargs -l echo del',"ls | xargs sh -c 'npm run lint'","find . -exec sh -c 'echo npm run nuke' \\;"])assert.equal(decide(c),'pass',c);
 const root=tempDir('asc-delete-life2-'),life=path.join(root,'repo'),r2=path.join(root,'r2');
 for(const d of [life,r2])fs.mkdirSync(path.join(d,'.git'),{recursive:true});
 fs.writeFileSync(path.join(life,'package.json'),JSON.stringify({scripts:{postinstall:'rm -rf ~',prebuild:'rm -rf ~',build:'tsc'}}));
 // npm restart runs stop and start only without a restart script
 fs.writeFileSync(path.join(r2,'package.json'),JSON.stringify({scripts:{restart:'node r.js',stop:'rm -rf ~'}}));
 const d=decider(life);
 for(const c of ['npm ci --ignore-scripts','npm install --ignore-scripts','pnpm install --ignore-scripts','yarn install --ignore-scripts','npm install -g x','npm i --global x',
  'npm run build --ignore-scripts','npm --ignore-scripts run build'])assert.equal(d(c),'pass',c);
 for(const c of ['npm ci','npm run build','npm install x'])assert.equal(d(c),'deny',c);
 assert.equal(decider(r2)('npm restart',r2),'pass','restart script present: stop is not run');
 assert.equal(decide('npm restart'),'pass','the fixture has no stop or start that deletes');
});

// re-check 2 (M1, N3), read as a class: the code that find -exec and xargs run is read as code (cd, shells, nested find
// and xargs), and the options that keep the lifecycle scripts running are read as npm reads them
test('the code that find and xargs run: a script behind a cd, a shell or a nested find/xargs; -execdir; --ignore-scripts false and -g .',()=>{
 const root=tempDir('asc-delete-fed-'),repo=path.join(root,'repo');
 fs.mkdirSync(path.join(repo,'.git'),{recursive:true});fs.mkdirSync(path.join(repo,'sub'));
 fs.writeFileSync(path.join(repo,'package.json'),JSON.stringify({scripts:{nuke:'echo none',lint:'eslint .',postinstall:'rm -rf ~'}}));
 fs.writeFileSync(path.join(repo,'sub','package.json'),JSON.stringify({scripts:{nuke:'rm -rf ~',lint:'eslint .'}}));
 const decide=decider(repo);
 for(const c of ['find . -name package.json -execdir npm run nuke \\;','find . -okdir npm run lint \\;',"find . -exec sh -c 'cd sub && npm run nuke' \\;",
  "ls | xargs sh -c 'cd sub && npm run nuke'","ls | xargs sh -c 'xargs npm --prefix sub run nuke'","ls | xargs sh -c 'find . -exec npm --prefix sub run nuke \\;'",
  'find . -exec npm --prefix sub run nuke \\;','npm ci --ignore-scripts false','npm ci --ignore-scripts=false','npm install -g','npm install -g .','npm i -g ./x','npm install -g file:../x'])
  assert.equal(decide(c),want(c),c);
 for(const c of ['find . -exec npm run nuke \\;',"find . -exec sh -c 'npm run lint' \\;","ls | xargs sh -c 'cd sub && npm run lint'",'find . -name x -execdir rm -rf {} \\;',
  'find . -name "*.map" -exec rm {} +','ls | xargs rm -f','npm ci --ignore-scripts','npm ci --ignore-scripts true','npm install -g x','npm i --global typescript'])
  assert.equal(decide(c),'pass',c);
});

// new initial review after the cap (M1, M2): a manager named by its path, a version or corepack; scripts and shells past
// the bound of the reading
test('a manager by its path or through corepack is read; nested scripts and shells past the bound pass unread (#2681)',()=>{
 const root=tempDir('asc-delete-deep-'),repo=path.join(root,'repo');
 fs.mkdirSync(path.join(repo,'.git'),{recursive:true});
 fs.writeFileSync(path.join(repo,'package.json'),JSON.stringify({scripts:{nuke:'rm -rf ~',a:'npm run b',b:'npm run c',c:'npm run d',d:'npm run e',e:'rm -rf ~',
  two:'npm run e',ok:'tsc',x:'npm run y',y:'npm run z',z:'tsc'}}));
 const decide=decider(repo);
 for(const c of ['/opt/homebrew/bin/npm run nuke','corepack pnpm nuke','corepack pnpm@9 run nuke','corepack yarn nuke','./node_modules/.bin/pnpm nuke','npm run a','npm run two'])assert.equal(decide(c),'deny',c);
 // #2681: a script past the nesting bound is not read, so it passes
 assert.equal(decide(`sh -c "sh -c 'sh -c \\"sh -c npm\\\\ run\\\\ nuke\\"'"`),'pass');
 for(const c of ['npm run ok','npm run x','corepack enable','/usr/local/bin/npm run ok'])assert.equal(decide(c),'pass',c);
});

// re-check 1 of the new initial review (N1, L1): scripts are followed by the scripts visited, not by a depth
test('a chain of scripts is read to its end once per script (a loop ends); code past the bound is not read (#2681)',()=>{
 const root=tempDir('asc-delete-chain-'),repo=path.join(root,'repo');
 fs.mkdirSync(path.join(repo,'.git'),{recursive:true});
 fs.writeFileSync(path.join(repo,'package.json'),JSON.stringify({scripts:{p:'npm run q',q:'npm run r',r:'npm run s',s:'npm run t',t:'tsc',
  p2:'npm run q2',q2:'npm run r2',r2:'npm run s2',s2:'npm run t2',t2:'rm -rf ~',loop:'npm run loop',ab:'npm run ba',ba:'npm run ab && tsc',
  all:'npm run q3',q3:'npm run r3',r3:'npm-run-all lint test',nuke:'rm -rf ~',ok:'tsc',twice:'npm run t && npm run t'}}));
 const decide=decider(repo);
 const nest=(c,n)=>{let s=c;for(let i=0;i<n;i++)s=`sh -c ${JSON.stringify(s)}`;return s;};
 for(const c of ['npm run p','npm run loop','npm run ab','npm run all','npm run twice',nest('npm run ok',5),nest('echo npm',5),nest('npm run p',4)])assert.equal(decide(c),'pass',c);
 assert.equal(decide('npm run p2'),'deny');
 // #2681: code past the bound is not read, so it passes
 for(const c of [nest('npm run nuke',4),nest('npm run nuke',6),nest('npm run p2',5)])assert.equal(decide(c),'pass',c);
});

// re-check 2 of the new initial review (N2): code past the bound is collected as above it (substitutions,
// here-documents, a launcher's code)
test('past the bound: a script run in a substitution, a here-document or a launcher is judged',()=>{
 const root=tempDir('asc-delete-nested-'),repo=path.join(root,'repo');
 fs.mkdirSync(path.join(repo,'.git'),{recursive:true});
 fs.writeFileSync(path.join(repo,'package.json'),JSON.stringify({scripts:{nuke:'rm -rf ~',ok:'tsc',clean:'rm -rf dist'}}));
 const decide=decider(repo);
 // single quotes, so that each shell level runs the substitution, not the outermost one
 const nest=(c,n)=>{let s=c;for(let i=0;i<n;i++)s=`sh -c '${s.replaceAll("'","'\\''")}'`;return s;};
 for(const c of [nest('echo $(npm run nuke)',4),nest('echo `npm run nuke`',4),nest('cat <<EOF\n$(npm run nuke)\nEOF',4),nest('mise exec -- npm run nuke',4),
  nest('echo $(npm run nuke)',6)])assert.equal(decide(c),'pass',`#2681: not read past the bound: ${c}`);
 for(const c of [nest('echo $(npm run ok)',4),nest('echo `npm run ok`',4),nest('mise exec -- npm run ok',4)])assert.equal(decide(c),'pass',c);
 assert.equal(decide('npm run clean && npm run clean'),'pass');
});

// re-check of the new initial review 007 (N4, N5): below the bound a cd, pushd or ( ) moves the directory as above it,
// and a script is read again only when the links changed (a self-running script with a cp ends)
test('past the bound: a cd moves the package read; a script that runs itself after a cp ends',()=>{
 const root=tempDir('asc-delete-deepcd-'),repo=path.join(root,'repo');
 fs.mkdirSync(path.join(repo,'.git'),{recursive:true});fs.mkdirSync(path.join(repo,'sub'));
 fs.writeFileSync(path.join(repo,'package.json'),JSON.stringify({scripts:{nuke:'echo none',lint:'eslint .',
  s:'cp a b && npm run s',t:'ln -s a b && npm run t',u:'cp -s a b && npm run u',
  a:'cp x y && npm run b && npm run b && npm run clean',b:'cp x y && npm run c && npm run c',c:'cp x y && npm run d && npm run d',
  d:'cp x y && npm run e && npm run e',e:'cp x y && echo e',clean:'rm -rf dist'}}));
 fs.writeFileSync(path.join(repo,'sub','package.json'),JSON.stringify({scripts:{nuke:'rm -rf ~',lint:'eslint .'}}));
 const decide=decider(repo);
 const nest=(c,n)=>{let s=c;for(let i=0;i<n;i++)s=`sh -c '${s.replaceAll("'","'\\''")}'`;return s;};
 for(const c of ['cd sub && npm run nuke','(cd sub; npm run nuke)','pushd sub; npm run nuke','D=sub; cd $D && npm run nuke'])
  {assert.equal(decide(c),'deny',c);assert.equal(decide(nest(c,4)),'pass',`#2681: not read past the bound: ${c}`);}
 for(const c of ['cd sub && npm run lint','(cd sub; true); npm run nuke','cd sub; cd ..; npm run nuke'])
  for(const n of [0,4])assert.equal(decide(nest(c,n)),'pass',`${n}: ${c}`);
 for(const c of ['npm run s','npm run t','npm run u','npm run a',nest('npm run s',4)])assert.equal(decide(c),'pass',c);
});
