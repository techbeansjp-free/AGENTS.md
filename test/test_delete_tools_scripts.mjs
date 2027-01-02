/**
 * A recursive deletion by a deletion tool other than rm (rimraf, del, del-cli, shx rm) is judged by the delete guard as the
 * same deletion written with rm -rf: a root or home is refused, and any other path passes as with rm -rf (#2829: no
 * ask). trash (recoverable) is not a deletion. #2681 (PR #2869 comment 8298161721): the scripts of package.json that a
 * package manager runs are not read (their code is not written in the command): they pass, left to the Host's own checks.
 * An irreversible deletion written in the command stays refused.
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
 fs.mkdirSync(path.join(repo,'.git'),{recursive:true});fs.mkdirSync(path.join(repo,'other'));
 fs.writeFileSync(path.join(repo,'package.json'),JSON.stringify({scripts:{clean:'rimraf dist',nuke:'rm -rf ~',root:'rimraf /',postinstall:'rm -rf ~'}}));
 fs.writeFileSync(path.join(repo,'other','package.json'),JSON.stringify({scripts:{clean:'rm -rf ~'}}));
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
 for(const c of ['rimraf ~','del-cli ~','shx rm -rf ~','/usr/local/bin/rimraf /','sudo rimraf ~'])assert.equal(decide(c),'deny',c);
 // #2681 (PR #2869 comment 8298161721): behind a package runner, a launcher, a shell, find -exec or xargs it is not read
 for(const c of ['npx rimraf /','pnpm exec rimraf ~','bunx rimraf ~','npx rimraf@5 ~','npx -y del-cli /','yarn dlx rimraf ~','mise exec -- rimraf ~',
  'sh -c "rimraf ~"','find . -name x -exec rimraf / \\;','ls | xargs rimraf','ls | xargs shx rm -rf','find / -exec shx rm -rf {} +'])assert.equal(decide(c),'pass',c);
 for(const c of ['rimraf dist','rimraf ./dist coverage','del dist "!dist/keep"','del-cli "dist/**"','shx rm -rf dist','rimraf /tmp/asc-x'])assert.equal(decide(c),'pass',c);
});

test('criterion 1: a tool that globs its operands reads a quoted glob as a glob; dry runs, non-recursive shx rm and trash do not delete',()=>{
 const decide=decider(fixture());
 for(const c of ['del "/*"',"rimraf '/*'","shx rm -rf '/*'","del '~/*'"])assert.equal(decide(c),'deny',c);
 for(const c of ['del --dry-run ~','del-cli -d /','shx rm ~','trash ~','trash-put ~','trash /','echo rimraf ~','git commit -m "use rimraf dist"','grep -r rimraf src'])assert.equal(decide(c),'pass',c);
});

test('criterion 1: a tool that globs its operands reads a quoted glob as a glob; dry runs, non-recursive shx rm and trash do not delete',()=>{
 const decide=decider(fixture());
 for(const c of ['del "/*"',"rimraf '/*'","shx rm -rf '/*'","del '~/*'"])assert.equal(decide(c),'deny',c);
 for(const c of ['del --dry-run ~','del-cli -d /','shx rm ~','trash ~','trash-put ~','trash /','echo rimraf ~','git commit -m "use rimraf dist"','grep -r rimraf src'])assert.equal(decide(c),'pass',c);
});

test('#2681: a script of package.json is not read: it passes, whatever it deletes',()=>{
 const decide=decider(fixture());
 for(const c of ['npm run nuke','npm run root','pnpm nuke','yarn nuke','bun run nuke','npm test','npm install','npm --prefix other run clean',
  'cd other && npm run clean','ls | xargs npm run nuke'])assert.equal(decide(c),'pass',c);
});

test('an irreversible deletion stays refused',()=>{
 const decide=decider(fixture());
 for(const c of ['rm -rf /','rm -rf ~','find / -delete','npm run nuke; rm -rf ~'])assert.equal(decide(c),'deny',c);
 assert.equal(decide('rm -rf "$DIR"'),'pass');
});
