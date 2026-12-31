// #2686 (#2681 item 6), #2674, #2697: the readings of the external-change guard on the paths that run, judged by the real
// toolDecision of the hook. #2829: nothing asks; these tests keep the readers that the guard still uses (the destination
// of a copier, the default files that a program reads), and that a merge, an irreversible deletion and a gh api write are
// refused also in the three shapes of #2686: ① a copy in the same command, then a run of another file; ② a script
// written in the same command and run by node; ③ node -e and python3 -c that read local files.
import {tempDir} from './helpers/temp-dir.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {toolDecision} from '../src/edit-context.mjs';
import {kindsOf} from '../src/write-guidance.mjs';
import {copyDestinations,destinationHit,dataNames,defaultReaders,DEFAULT_READ_FILES} from '../src/external-change-guard.mjs';

const fixture=t=>{
 const dir=tempDir('asc-exec-paths-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 for(const d of ['.git','tmpl','scripts','build','out'])fs.mkdirSync(path.join(dir,d));
 const put=(n,s,mode=0o644)=>fs.writeFileSync(path.join(dir,n),s,{mode});
 put('a.sh','echo a\n',0o755);put('scripts/check.sh','echo check\n',0o755);put('tmpl/t.txt','t\n');
 // a binary built here: its contents are not read
 put('build/tool','\x7fELF\x00\x00binary',0o755);
 put('package.json','{"name":"x","dependencies":{"a":"1"}}\n');put('x.json','{"a":1}\n');
 return dir;
};
const decide=(command,cwd)=>toolDecision({tool_name:'Bash',cwd,tool_input:{command}},{env:{}});
const kinds=d=>[...kindsOf(d)];
const H=(f,body)=>`cat > ${f} <<'EOF'\n${body}\nEOF\n`;

test('#2686 ①: the destination of each copier is read from its words, or not decided',()=>{
 const lit=()=>true,at='/w';
 const dest=(cw,l=lit)=>copyDestinations(cw,l,at)?.map(d=>`${d.path}${d.all?'/**':''}`)??null;
 assert.deepEqual(dest(['cp','a','b']),['/w/b']);
 assert.deepEqual(dest(['cp','-R','a','/o/b']),['/o/b/**']);
 assert.deepEqual(dest(['cp','a','b','d']),['/w/d/**']);
 assert.deepEqual(dest(['cp','a','d/']),['/w/d/**']);
 assert.deepEqual(dest(['cp','-t','d','a','b']),['/w/d/**']);
 assert.deepEqual(dest(['cp','--target-directory=d','a']),['/w/d/**']);
 // a backup suffix leaves the old file under another name: not decided
 assert.equal(dest(['cp','-S','.bak','a','b']),null);assert.equal(dest(['cp','-b','a','b']),null);assert.equal(dest(['cp','--backup=numbered','a','b']),null);
 assert.equal(dest(['cp','a','l/../b']),null);
 assert.deepEqual(dest(['mv','--','-a','b']),['/w/b']);
 assert.deepEqual(dest(['ln','-s','/x/tool']),['/w/tool']);
 assert.deepEqual(dest(['install','-m','755','a','/usr/local/bin/a']),['/usr/local/bin/a']);
 assert.deepEqual(dest(['ditto','a','b']),['/w/b/**']);
 // not decided: a word that is not literal, ~, a single operand of cp, no directory known, an option not known to install
 assert.equal(dest(['cp','a','b'],i=>i!==2),null);
 assert.equal(dest(['cp','a','~/b']),null);
 assert.equal(dest(['cp','a']),null);
 assert.equal(copyDestinations(['cp','a','b'],lit,null),null);
 assert.equal(dest(['install','-D','x','a','b']),null);
 assert.equal(dest(['rsync','-a','a','b']),null);
 // a run is hit by a destination it equals or is under (also through a link); not hit elsewhere
 assert.equal(destinationHit([{path:'/w/b',all:false}],'/w/b'),'one');
 assert.equal(destinationHit([{path:'/w/b',all:false}],'/w/./b'),'one');
 assert.equal(destinationHit([{path:'/w/d',all:true}],'/w/d/x/y.sh'),'all');
 assert.equal(destinationHit([{path:'/w/b',all:false}],'/w/bb'),null);
 assert.equal(destinationHit([{path:'/w/b',all:false}],'/w/c/b'),null);
});

test('#2686: a merge, an irreversible deletion and a gh api write are refused, also in the three shapes',t=>{
 const dir=fixture(t);
 const refused=[['gh pr merge 1 --merge','merge.'],['rm -rf /','delete.'],['gh api -X DELETE repos/o/r','ghapi.']];
 for(const [p,kind] of refused)for(const c of [p,`cp a.sh out/x && ./build/tool && ${p}`,`${H(`${dir}/t.mjs`,'console.log(1)')}node ${dir}/t.mjs && ${p}`,
  `python3 -c "import json;print(json.load(open('x.json')))" && ${p}`]){
  const d=decide(c,dir);
  assert.equal(d?.decision,'deny',c);assert.ok(kinds(d).some(k=>k.startsWith(kind)),`${c}: ${kinds(d)}`);
 }
});

// #2674 (D): a program and a file that it reads by default (DEFAULT_READ_FILES), also behind npx, pnpm exec, mise exec or
// by a path.
const D_PAIRS=[['cmake .','CMakeLists.txt'],['cmake -S . -B b','cmakelists.txt'],['ant','build.xml'],['mvn package','pom.xml'],
  ['npm ci','package-lock.json'],['npm ci','npm-shrinkwrap.json'],['npm test','package.json'],['tsc','tsconfig.json'],['npx tsc -p .','tsconfig.json'],
  ['pytest','conftest.py'],['pytest','pyproject.toml'],['direnv allow','.envrc'],['cargo build','Cargo.toml'],['make','Makefile'],['make','GNUmakefile'],
  ['composer install','composer.json'],['deno task build','deno.json'],['docker compose up','compose.yaml'],['docker compose up','docker-compose.yml'],
  ['task','Taskfile.yml'],['pre-commit run','.pre-commit-config.yaml'],['mkdocs build','mkdocs.yml'],['pnpm install','pnpm-workspace.yaml'],
  // review 001 M1: the other default names of the same tools (a family of names), and tools of the same kind
  ['task','Taskfile.dist.yml'],['task','taskfile.yaml'],['docker compose up','compose.override.yaml'],['docker compose up','docker-compose.override.yml'],
  ['mkdocs build','mkdocs.yaml'],['mvn package','extensions.xml'],['cmake --preset x','CMakePresets.json'],['tsc -b','tsconfig.base.json'],
  ['lefthook run pre-commit','lefthook.yml'],['goreleaser release','.goreleaser.yaml'],['vercel build','vercel.json'],['firebase deploy','firebase.json'],
  ['nx run a:b','project.json'],['skaffold run','skaffold.yaml'],['devcontainer up','.devcontainer.json'],['npx lint-staged','.lintstagedrc.json'],
  ['conda env create','environment.yml'],['gcloud app deploy','app.yaml'],['kubectl apply -k .','kustomization.yaml'],
  // CodeRabbit (PR #2749): the JSON and the name without a dot of the same tools
  ['lefthook run pre-commit','lefthook.json'],['lefthook run pre-commit','.lefthook.json'],['goreleaser release','goreleaser.yml'],['goreleaser release','goreleaser.yaml'],
  ['serverless deploy','serverless.json'],['vercel build','now.json'],
  // a rule of each program of the table
  ['gmake','Makefile'],['yarn install','.yarnrc.yml'],['bun install','package.json'],['lerna run build','lerna.json'],['turbo run build','turbo.json'],
  ['rush build','rush.json'],['pip install .','pyproject.toml'],['dart pub get','pubspec.yaml'],['husky','.huskyrc.json'],['npx semantic-release','.releaserc.json'],
  ['eslint .','.eslintrc.json'],['babel src','babel.config.json'],['prettier --check .','.prettierrc.json'],['mocha','.mocharc.json'],['jest','jest.config.json'],
  // the program behind a launcher or by a path
  ['pnpm exec tsc','tsconfig.json'],['mise exec -- cmake .','CMakeLists.txt'],['/usr/bin/cmake .','CMakeLists.txt']];
test('#2674 (D): the table of the files that a program reads by default names each program, without case and by family',()=>{
 const prog=run=>path.basename(run.replace(/^(?:npx|pnpm exec|mise exec --) /,'').split(' ')[0]);
 assert.deepEqual(Object.keys(DEFAULT_READ_FILES).filter(p=>!D_PAIRS.some(([run])=>prog(run)===p)),[],'every program of the table has a pair');
 for(const [run,file] of D_PAIRS)assert.ok(defaultReaders(path.basename(file)).includes(prog(run)),`${run} reads ${file}`);
 // names: without case, and the families of names
 for(const [k,p] of [['TSCONFIG.JSON','tsc'],['tsconfig.base.json','tsc'],['compose.override.yaml','docker'],['cmakelists.txt','cmake']])assert.ok(defaultReaders(k).includes(p),k);
 for(const k of ['data.json','review.md','notes.txt','config.yaml','report.xml'])assert.deepEqual(defaultReaders(k),[],k);
 assert.ok(dataNames(new Set(['review.md'])));
});
