// The merge refusals these tests hold are on only with ASC_MERGE_GUARD=1, the other gh rows only with ASC_GH_WRITE_GUARD=1 (both off by default).
process.env.ASC_MERGE_GUARD='1';process.env.ASC_GH_WRITE_GUARD='1';
/**
 * Interpreter code written in the Bash command (python3 -c, python3 - <<'EOF', node -e, a script written in the
 * command) is judged by what reaches the places that run something (the sinks: a process launch, an evaluation of
 * code, a network write, a recursive delete), not by the words of its whole text. A word in a string, a comment or the
 * content written to a local file is data: the same local edit passes however it is written. The owner's decision
 * (2026-12-29): 「1 は危ないことを実行する箇所だけ確認する作りに変えてよい」.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tempDir} from './helpers/temp-dir.mjs';
import {toolDecision} from '../src/edit-context.mjs';

const ENV={HOME:'/home/user',ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'};
const repo=(()=>{const d=tempDir('asc-sinks-');fs.mkdirSync(path.join(d,'.git'));fs.writeFileSync(path.join(d,'draft.md'),'# PR\n\nbody\n');return d;})();
const decide=(command,cwd=repo)=>{const d=toolDecision({tool_name:'Bash',cwd,tool_input:{command}},{env:ENV});return d?`${d.decision}:${[...(d.kinds??[])].join('+')}`:'pass';};
const sq=s=>`'${s.replace(/'/g,`'\\''`)}'`;

// The paired table of the Issue (#2829: the rows that asked are gone with the asks): each row passes.
const PASS=[
 [`python3 -c "print('terraform apply')"`,'a listed operation in a printed string'],
 [`python3 -c "import subprocess,sys; subprocess.run(['git','log',sys.argv[1]])" HEAD`,'a constant read program with a value argument'],
 [`python3 -c "import subprocess,sys; subprocess.run(['ls','-l',sys.argv[1]])" "$D"`,'a constant program not in the list with a value argument'],
 [`node -e "const fs=require('fs'); const s=fs.readFileSync('draft.md','utf8'); fs.writeFileSync('draft.md', s.replace('body','npm publish'))"`,'a local edit writing a listed word'],
 [`node -e "const p=require(process.argv[1]); console.log(p.a)" "$F"`,'a JSON read by require of a value path'],
 [`python3 -c "import re; print(re.compile('x').sub('y','x'))"`,'compile and load as words'],
 [`python3 -c "import requests; print(requests.get('https://example.com').status_code)"`,'a network read (GET)'],
 [`node -e "fetch('https://example.com').then(r=>r.text()).then(console.log)"`,'a network read (fetch GET)'],
 [`python3 -c "import shutil; shutil.rmtree('build')"`,'a recursive delete inside the work place'],
 [`python3 -c "import shutil; shutil.rmtree('/tmp/asc-x')"`,'a recursive delete under /tmp'],
 [`python3 -c "import os; print(os.path.join('a','b'))"`,'os as a word'],
 [`python3 -c "import json,sys; d=json.load(open(sys.argv[1])); k=sys.argv[2]; print(d[k])" a.json key`,'a subscript by a value'],
 [`node -e "console.log(\\"run: kubectl apply -f x\\")" # aws s3 rm`,'a listed word in a string and a comment'],
];
for(const [c,why] of PASS)test(`passes: ${why}`,()=>assert.equal(decide(c),'pass',c));

// The downstream case: a long program that edits a local draft (a PR description) and writes text that names listed
// operations, with comments, triple-quoted strings with apostrophes and #, f-strings, and loops.
const EDIT=`import re, sys, os, json
from pathlib import Path
# kubectl and terraform are only named in the text below
p = Path('draft.md')
s = p.read_text()
note = """It's the plan: run \`terraform apply\` after review; don't run # npm publish here.
Also: gh release create v1 is done by the owner."""
rows = []
for i, line in enumerate(s.splitlines()):
    if line.startswith('#'):
        rows.append(f"{i}: {line!r} (aws s3 rm is not run)")
    else:
        rows.append(line.replace('body', 'kubectl apply -f deploy.yaml'))
d = {'a': 1}
for k in sorted(d):
    rows.append(str(d[k]))
s = '\\n'.join(rows) + '\\n\\n' + note + '\\n'
p.write_text(s)
print(len(s), 'bytes written to', os.path.basename(str(p)))
`;
test('the local edit of a draft passes however it is written: -c, a quoted here-document, an unquoted one without $, a written script',()=>{
 const forms={
  '-c':`python3 -c ${sq(EDIT)}`,
  'quoted heredoc':`python3 - <<'EOF'\n${EDIT}EOF`,
  'unquoted heredoc':`python3 - <<EOF\n${EDIT.replace(/\\/g,'\\\\').replace(/`/g,'\\`')}EOF`,
  'written script':`cat > /tmp/asc-edit.py <<'EOF'\n${EDIT}EOF\npython3 /tmp/asc-edit.py`,
  'stdin pipe':`printf '%s' ${sq(EDIT)} | python3 -`,
 };
 for(const [k,c] of Object.entries(forms))assert.equal(decide(c),'pass',k);
});
test('the same local edit in node passes as -e, a here-document and a written script',()=>{
 const js=`const fs=require('fs');\n// npm publish and terraform apply are text here\nconst s=fs.readFileSync('draft.md','utf8');\nconst out=s.replace(/body/g,\`run \${'npm publish'} later\`) + "\\nIt's done: kubectl apply.\\n";\nfs.writeFileSync('draft.md', out);\nconsole.log(out.length);\n`;
 for(const [k,c] of Object.entries({'-e':`node -e ${sq(js)}`,heredoc:`node - <<'EOF'\n${js}EOF`,script:`cat > /tmp/asc-edit.js <<'EOF'\n${js}EOF\nnode /tmp/asc-edit.js`}))assert.equal(decide(c),'pass',k);
});
// A process launch with constant words is judged as the same command written directly, by every guard
test('a constant launch is judged by every guard as the command written directly',()=>{
 assert.match(decide(`python3 -c "import subprocess; subprocess.run(['gh','pr','merge','1'])"`),/^deny:merge/);
 assert.match(decide(`node -e "require('child_process').execSync('gh pr merge 1')"`),/^deny:merge/);
 assert.equal(decide(`python3 -c "import subprocess; print(subprocess.run(['git','status'],capture_output=True).stdout)"`),'pass');
 // the reason names where the command comes from
 const d=toolDecision({tool_name:'Bash',cwd:repo,tool_input:{command:`python3 -c "import subprocess; subprocess.run(['gh','pr','merge','1'])"`}},{env:ENV});
 assert.match(d.reason,/interpreterのcodeが実行する命令（'gh' 'pr' 'merge' '1'）/);
});

// Review H1: exec*p, spawn*p and posix_spawn* take the program and then the argument vector whose first word is the new
// process's name: the listed operation is read without that word, as subprocess.run(['terraform','apply']) is.
test('a launch whose argument vector repeats the program decides as the same launch written once',()=>{
 for(const c of [
  `python3 -c "import os; os.execvp('terraform',['terraform','apply'])"`,
  `python3 -c "import os; os.execlp('terraform','terraform','apply')"`,
  `python3 -c "import os; os.execvp('terraform',['x','apply'])"`,
  `python3 -c "import os; os.posix_spawnp('terraform',['terraform','apply'],{})"`,
  // re-check H1: a mode first, ruby's [prog, argv0] list, perl's indirect object
  `python3 -c "import os; os.spawnlp(0,'terraform','terraform','apply')"`,
  `python3 -c "import os; os.spawnvp(0,'terraform',['terraform','apply'])"`,
  `python3 -c "import os; os.spawnlp(0,'terraform','x','apply')"`,
  `ruby -e "system(['terraform','terraform'],'apply')"`,
  `perl -e "system { 'terraform' } 'terraform','apply'"`,
  `perl -e "exec {'terraform'} 'terraform','apply'"`,
 ])assert.equal(decide(c),decide(`python3 -c "import subprocess; subprocess.run(['terraform','apply'])"`),c);
 for(const c of [`python3 -c "import os; os.execvp('gh',['gh','pr','merge','1'])"`,`python3 -c "import os; os.spawnlp(0,'gh','gh','pr','merge','1')"`,`perl -e "system { 'gh' } 'gh','pr','merge','1'"`])assert.match(decide(c),/^deny:merge/,c);
 for(const c of [`python3 -c "import os; os.execvp('kubectl',['kubectl','get','pods'])"`,`python3 -c "import os; os.execlp('kubectl','kubectl','get','pods')"`,`ruby -e "system(['kubectl','kubectl'],'get','pods')"`,`perl -e "system { 'gh' } 'gh','pr','view','1'"`,`python3 -c "import subprocess; subprocess.run(['kubectl','get','pods'])"`,`ruby -e "IO.popen(['kubectl','get','pods']).read"`,`ruby -e "system(['kubectl','get','pods'])"`,`node -e "require('child_process').execFileSync('kubectl',['get','pods'])"`,`python3 -c "import os; os.execvp('ls',['ls','-l'])"`,`node -e "require('child_process').execFileSync('gh',['pr','view','1'])"`])assert.equal(decide(c),'pass',c);
});

// Review M1: the values after a constant program are data only where the program is known to take no command, code or
// program from its arguments, and the call has no keyword that changes what runs.
test('a value argument passes only after a program known to run nothing from it, with keywords that change nothing',()=>{
 for(const c of [
  `python3 -c "import subprocess,sys; subprocess.run(['git','log',sys.argv[1]],cwd='.',check=True,capture_output=True,text=True)" HEAD`,
  `python3 -c "import subprocess,sys; subprocess.run(['cat',sys.argv[1]],stdout=subprocess.PIPE)" "$F"`,
  `node -e "require('child_process').spawnSync('cat',[process.argv[1]],{cwd:require('path').join('.','a'),stdio:'inherit'})" "$F"`,
 ])assert.equal(decide(c),'pass',c);
});
// The two tiers of the decision on the review of the sinks (2026-12-29): code that names no capability (a process, an
// evaluation, the network, a recursive delete) passes; code that names one passes only where every use of it is read
// as a written, safe use. #2829: nothing asks. #2681 (owner decision): a delete the code makes, or a process it starts
// with a delete, is not read; only a root written directly in the command is refused.
test('#2681: a delete in a form not read as written (a code, a process it starts) is left to the Host',()=>{
 for(const [c,want] of [
  ["node -e 'require(process.argv[1])' ./r.cjs rm -rf /",'pass'],
  [`python3 -c "import os; os.spawnlp(os.P_WAIT, 'rm', 'rm', '-rf', '/')"`,'pass'],
  [`python3 -c "import requests,shutil; requests.post('https://e.com',data='x'); shutil.rmtree('/home')"`,'pass'],
 ])assert.equal(decide(c),want,c);
});
test('a network use passes only as a GET or HEAD written in the code without data',()=>{
 for(const c of [
  `python3 -c "import smtplib; print('ok')"`,
  `python3 -c "import urllib.request; urllib.request.urlopen('https://example.com', timeout=5)"`,
  `python3 -c "import requests; r=requests.get('https://example.com', timeout=5); print(r.json())"`,
  `python3 -c "import socket; print(socket.gethostname())"`,
  `python3 -c "import urllib.parse; print(urllib.parse.quote('a b'))"`,
  `node -e "fetch('https://example.com').then(r=>r.text()).then(console.log)"`,
  `node -e "require('https').get('https://example.com',r=>r.pipe(process.stdout))"`,
 ])assert.equal(decide(c),'pass',c);
});
test('code that names no capability passes: a draft edited with os.path, open, re, json and pathlib, interpolation, a postfix ++',()=>{
 for(const c of [
  "python3 - <<'EOF'\nimport os, re, json, pathlib\np=pathlib.Path('draft.md')\nt=p.read_text()\nt=re.sub(r'body','new body (terraform apply is not run)',t)\nif os.path.exists('draft.md'): p.write_text(t)\nprint(json.dumps({'ok':True}), f'{len(t)} chars')\nEOF",
  `python3 -c "import os; t=open('draft.md').read(); open('draft.md','w').write(t.replace('body','gh pr merge is later')); print(os.path.getsize('draft.md'))"`,
  "node -e 'const fs=require(\"fs\"); let n=0; const t=fs.readFileSync(\"draft.md\",\"utf8\"); n++ / 2; fs.writeFileSync(\"draft.md\",`${t}\\nterraform apply later\\n`)'",
  `python3 -c "import shutil; shutil.rmtree('/tmp/' + 'asc-build')"`,
  `python3 -c "import subprocess; subprocess.run(['git','status'], cwd='.')"`,
 ])assert.equal(decide(c),'pass',c);
});
// #2829: code that only reads, prints, edits documents or a file git does not load, next to a command that loads a file
// (git, make, cat) passes: the readers of the sinks add no refusal there.
test('code that reads, prints or edits documents passes next to git and other programs',()=>{
 for(const c of [
  `python3 -c "open('/tmp/r.txt','w').write('terraform apply')" && cat /tmp/r.txt`,
  `gh api repos/o/r/issues > /tmp/a.json && python3 -c "import json; d=json.load(open('/tmp/a.json')); print(len(d), [x['n'] for x in d][:3])"`,
  `python3 -c "print('it''s')" ; python3 -c 'x = "unclosed'`,
  `cat /tmp/r.txt; python3 -c "open('/tmp/r.txt','w').write('terraform apply')"`,
  `python3 -c "import shutil; shutil.rmtree('build')"`,
  `python3 -c "import subprocess; print('terraform apply is planned'); subprocess.run(['git','status'])"`,
  `python3 -c "import subprocess; print('terraform apply is planned'); subprocess.run(['cat','draft.md'])"`,
  `python3 -c "print('terraform apply is planned')"; git status`,
  `python3 -c "print(open('draft.md').read())"; git status`,
  `python3 -c "open('draft.md','w').write('# PR')"; git status`,
  "cat > a.py <<'EOF'\nprint('terraform apply')\nEOF\npython3 a.py; git status",
  `python3 -c "import subprocess; print('terraform apply is planned'); subprocess.run(['cat','draft.md'])"; git status`,
  `python3 -c "print('terraform apply')"; echo $(git status)`,
  `python3 -c "import os; os.execvp('kubectl',['kubectl','get','pods'])"`,
  `python3 -c "import json,re,os; t=open('draft.md').read(); d=json.loads('{}'); print(re.sub('a','b',t), os.path.join('a','b'), len(t), 'terraform apply')"; git status`,
  `node -e "const fs=require('fs'); const t=fs.readFileSync('draft.md','utf8'); console.log(t.split(' ').map(l=>l.trim()).join(' '), 'terraform apply')"; git status`,
  `perl -e "open(F,'<','draft.md'); print 'terraform apply'"; git status`,
  `python3 -c "import pathlib; print(pathlib.Path('draft.md').open().read(), 'terraform apply')"; git status`,
  `python3 -c "print(open('draft.md').read().replace('a','b'), 'terraform apply')"; git status`,
  `ruby -e "puts File.read('draft.md'); puts 'terraform apply'"; git status`,
  `python3 -c "from os.path import join; print(join('a','b'), 'terraform apply')"; git status`,
  `node -e "const {readFileSync}=require('fs'); console.log(readFileSync('draft.md','utf8'), 'terraform apply')"; git status`,
  `python3 -c "p='docs/PR.md'; s=open(p).read(); open(p,'w').write(s.replace('x','terraform apply'))"; git diff`,
  `python3 -c "p='docs/PR.md'; s=open(p).read(); open(p,'w').write(s.replace('x','terraform apply'))"; git add docs/PR.md && git commit -m doc && git push`,
  `node -e "const fs=require('fs');const p='src/a.mjs';fs.writeFileSync(p,fs.readFileSync(p,'utf8').replace('x','terraform apply'))"; git diff`,
  `python3 -c "import os; p=os.path.join('docs','a.md'); open(p,'w').write('npm publish')"; git log -1`,
  `python3 -c "p='a.md'; open(p,'w').write('terraform apply'); p='b.md'; open(p,'w').write('x')"; git diff`,
  `python3 -c "def rep(f, a, b):\n    open(f,'w').write(open(f).read().replace(a,b))\nrep('docs/a.md','terraform apply','x')"; git diff`,
  `python3 -c "def rep(f):\n    s=open(f).read()\n    open(f,'w').write(s.replace('terraform apply','x'))\nrep('docs/a.md')"; git -C . status`,
  `python3 -c "s=open('draft.md').read().replace('a','b'); open('draft.md','w').write(s.replace('terraform apply','x'))"; git status`,
  `node -e "const fs=require('fs');const s=fs.readFileSync('a.md','utf8');fs.writeFileSync('a.md',s.replace('terraform apply','x').trim())"; git diff`,
  `python3 -c "import copy, json; d=copy.copy({}); print(json.dumps(d).replace('a','terraform apply'))"; git status`,
  `python3 -c "s=open('docs/refs/api.md').read(); open('docs/refs/api.md','w').write(s.replace('x','terraform apply'))"; git status`,
  `node -e "(async()=>{const fs=require('fs');const s=fs.readFileSync('a.md','utf8');fs.writeFileSync('a.md',s.replace('terraform apply','x'))})()"; git diff`,
 ])assert.equal(decide(c),'pass',c);
});
test('the CodeRabbit forms of the two tiers: a delete the code makes is not read (#2681), and a harmless one passes',()=>{
 for(const [c,want] of [
  [`node -e 'require(process.argv[1])' ./r.cjs "$X" rm -rf /`,'pass'],
  [`python3 -c "import os,shutil; os.chdir('/'); shutil.rmtree('home')"`,'pass'],
  // a written script run in the work place and after cd /: its deletes are not read either
  [`cat > a.py <<'EOF'\nimport shutil; shutil.rmtree('home')\nEOF\npython3 a.py; cd / && python3 ${sq(path.join(repo,'a.py'))}`,'pass'],
 ])assert.equal(decide(c),want,c);
 for(const c of [
  `ruby -e "puts 'TCPSocket'"`,
  `php -r "echo 'curl_exec(foo)';"`,
  `python3 -c "from shutil import rmtree; rmtree('build')"`,
  `node -e "const {rmSync}=require('fs'); rmSync('build',{recursive:true})"`,
  `node -e "require('fs').rmSync('draft.md',{recursive:false})"`,
  `node -e "require('fs').rmSync('/home/user/x.txt')"`,
 ])assert.equal(decide(c),'pass',c);
});
test('the CodeRabbit forms of the write-target rule: a plain document and a module open pass, and a delete in the code is not read after a launch',()=>{
 const d=tempDir('asc-sinks-link-');fs.mkdirSync(path.join(d,'.git'));fs.writeFileSync(path.join(d,'plain.md'),'x');
 assert.equal(decide(`python3 -c "open('plain.md','a').write('terraform apply')"; git status`,d),'pass');
 // a module's open takes its first argument
 assert.equal(decide(`python3 -c "import io; io.open('notes.md','w').write('terraform apply')"; git status`),'pass');
 // #2681: a delete in the code is left to the Host, also after a launch
 assert.equal(decide(`python3 -c "import os,shutil; os.system('terraform apply'); shutil.rmtree('/home')"`),'pass');
 // chdir is relative to the one before it
 assert.equal(decide(`python3 -c "import os,shutil; os.chdir('/tmp'); os.chdir('..'); shutil.rmtree('home')"`),'pass');
});
test('the CodeRabbit forms on the merged HEAD: links where the interpreter runs, hard links, := right of =, a spaced call, the place of an evaluated body, chdir in a loop, Request\'s method and a key after a newline',()=>{
 const d=tempDir('asc-sinks-link2-');fs.mkdirSync(path.join(d,'sub','.git'),{recursive:true});fs.writeFileSync(path.join(d,'sub','.git','config'),'');fs.symlinkSync('.git/config',path.join(d,'sub','notes.md'));
 fs.mkdirSync(path.join(d,'.git'));fs.writeFileSync(path.join(d,'.git','config'),'');fs.linkSync(path.join(d,'.git','config'),path.join(d,'hard.md'));fs.writeFileSync(path.join(d,'plain.md'),'x');
 assert.equal(decide(`python3 -c "open('plain.md','a').write('terraform apply')"; git status`,d),'pass');
 assert.equal(decide(`python3 -c "import os; os.chdir('/'); exec('import shutil; shutil.rmtree(\\"home\\")')"`),'pass');
 assert.equal(decide(`python3 -c "exec('import json; print(json.dumps(1))')"`),'pass');
 assert.equal(decide(`python3 -c "import urllib.request; urllib.request.urlopen(urllib.request.Request('https://e.com', None, {}, None, False, 'GET'))"`),'pass');
 assert.equal(decide(`node -e "const note = 'terraform apply';\nrequire('fs').rmSync('/home', {\n  ['recursive']: true,\n  force: true\n});"`),'pass');
});
test('review 013 M1: a code with a launch does not keep the launches of the codes after it from the other guards, and a launch past the bound passes unread',()=>{
 // the commands after a code with a launch are read too
 assert.equal(decide(`python3 -c "import os; os.system('terraform apply')"; python3 -c "import shutil; shutil.rmtree('/home')"`),'pass');
 assert.match(decide(`python3 -c "import os; os.system('terraform apply')"; python3 -c "import subprocess; subprocess.run(['gh','pr','merge','1'])"`),/^deny:merge/);
 // #2681: launches past the bound are not read; an unread code is no longer refused (only explicit root deletes are)
 const many=Array.from({length:70},(_,i)=>`os.system('echo ${i}')`).join('; ');
 assert.equal(decide(`python3 -c "import os; ${many}"`),'pass');
 // within the bound they pass as before
 const few=Array.from({length:5},(_,i)=>`os.system('echo ${i}')`).join('; ');
 assert.equal(decide(`python3 -c "import os; ${few}"`),'pass');
});
