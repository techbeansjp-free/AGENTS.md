// Moved 1:1 from test/test_review_run_2524_spec_docs.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_review_run_2524_spec_docs.feature.
// #2524: a document is not a tracked test file. ASC's docs tell a project to copy the spec templates (Markdown) to
// docs/specs/, and a docs-only project was then refused --no-test because a file under specs/ counted as a test.
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {testEvidence,trackedTestFile} from '../../../src/review-run.mjs';
import {git} from '../../helpers/review-run-fixtures.mjs';
import {tempDir} from '../../helpers/temp-dir.mjs';

const repoWith=(t,files)=>{
 const dir=tempDir('asc-2524-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 git(dir,'init','-q');git(dir,'config','user.email','t@example.invalid');git(dir,'config','user.name','t');
 for(const [file,text] of Object.entries(files)){fs.mkdirSync(path.dirname(path.join(dir,file)),{recursive:true});fs.writeFileSync(path.join(dir,file),text);}
 git(dir,'add','-A');git(dir,'commit','-q','-m','files');return dir;
};

Then(...nodeTest('documents under tests/spec/specs, and documents named like tests, are not test files; code there still is',undefined,()=>{
 for(const doc of ['docs/specs/foo.md','specs/requirements.markdown','spec/design.mdx','tests/README.md','test/notes.txt','__tests__/plan.rst',
  'docs/specs/api.adoc','specs/x.asciidoc','spec/todo.org','docs/calc.test.md','tests/README.txt','SPEC/FOO.MD'])
  assert.equal(trackedTestFile(doc),false,doc);
 for(const code of ['spec/foo_spec.rb','tests/test_x.py','test/calc.test.mjs','__tests__/a.js','specs/login.feature','src/x_test.go','test_y.py','pkg/a.spec.ts',
  // pytest runs test*.txt as doctests by default (no settings needed): these stay tests.
  'test_api.txt','tests/test_x.txt','TESTS/TEST_X.TXT','tests/testdoc.txt','testapi.txt','docs/testing.txt'])
  assert.equal(trackedTestFile(code),true,code);
 for(const other of ['','src/a.js','docs/guide.md','package.json','Makefile'])assert.equal(trackedTestFile(other),false,other);
},{mayskip:false}));

Then(...nodeTest('a docs-only project with copied spec documents has no test evidence; a code test or a manifest still is evidence',undefined,t=>{
 const docs=repoWith(t,{'README.md':'# x\n','docs/specs/requirements.md':'# 要件\n','docs/specs/design.md':'# 設計\n'});
 assert.equal(testEvidence(docs),null);
 assert.match(testEvidence(repoWith(t,{'docs/specs/a.md':'# a\n','spec/foo_spec.rb':'describe 1\n'})),/追跡されたtestのfile spec\/foo_spec\.rb/);
 assert.match(testEvidence(repoWith(t,{'docs/specs/a.md':'# a\n','tests/test_x.py':'def test_x(): pass\n'})),/追跡されたtestのfile tests\/test_x\.py/);
 assert.match(testEvidence(repoWith(t,{'docs/specs/a.md':'# a\n','test_api.txt':'>>> 1\n1\n'})),/追跡されたtestのfile test_api\.txt/);
 assert.match(testEvidence(repoWith(t,{'docs/specs/a.md':'# a\n','package.json':JSON.stringify({scripts:{test:'node --test'}})})),/package\.jsonのscripts\.test/);
 assert.match(testEvidence(repoWith(t,{'docs/specs/a.md':'# a\n','Makefile':'test:\n\t./run\n'})),/Makefileのtestのtarget/);
},{mayskip:false}));
