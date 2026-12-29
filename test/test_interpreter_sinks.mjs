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

const ENV={HOME:'/home/user'};
const repo=(()=>{const d=tempDir('asc-sinks-');fs.mkdirSync(path.join(d,'.git'));fs.writeFileSync(path.join(d,'draft.md'),'# PR\n\nbody\n');return d;})();
const decide=(command,cwd=repo)=>{const d=toolDecision({tool_name:'Bash',cwd,tool_input:{command}},{env:ENV});return d?`${d.decision}:${[...(d.kinds??[])].join('+')}`:'pass';};
const sq=s=>`'${s.replace(/'/g,`'\\''`)}'`;

// The paired table of the Issue: each row asks on the left and passes on the right.
const ASK=[
 [`python3 -c "import os; os.system('terraform apply')"`,'a listed operation reaches a process launch'],
 [`python3 -c "import subprocess,sys; subprocess.run(['bash','-c',sys.argv[1]])" x`,'a value reaches a shell string'],
 [`node -e "require('child_process').execSync(process.argv[1])" x`,'a value reaches a shell string (node)'],
 [`python3 -c "exec(open('f.py').read())"`,'code read from a file is evaluated'],
 [`python3 -c "import sys; eval(sys.argv[1])" x`,'a value is evaluated'],
 [`python3 -c "exec('import os; os.system(\\"terraform apply\\")')"`,'a constant string evaluated launches a listed operation'],
 [`python3 -c "import requests; requests.post('https://example.com', data='x')"`,'a network write (requests.post)'],
 [`python3 -c "import urllib.request as u; u.urlopen(u.Request('https://example.com', data=b'x', method='POST'))"`,'a network write (urllib with data)'],
 [`node -e "fetch('https://example.com',{method:'POST',body:'x'})"`,'a network write (fetch POST)'],
 [`node -e "require('https').request('https://example.com',{method:'DELETE'}).end()"`,'a network write (https.request DELETE)'],
 [`python3 -c "import shutil; shutil.rmtree('/home/user/project')"`,'a recursive delete outside the work place'],
 [`node -e "require('fs').rmSync('/home/user/project',{recursive:true,force:true})"`,'a recursive delete outside the work place (node)'],
 [`python3 -c "import os,sys; getattr(os,'sys'+'tem')(sys.argv[1])" x`,'a sink named by a built name'],
 [`node -e "const cp=require('child_process'); cp['exec'+'Sync'](process.argv[1])" x`,'a sink named by a built subscript'],
];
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
for(const [c,why] of ASK)test(`asks: ${why}`,()=>assert.match(decide(c),/^(?:ask|deny):/,c));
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
test('the same launch of a listed operation asks however it is written',()=>{
 const py=`import subprocess\nsubprocess.run(['terraform','apply'])\n`;
 for(const [k,c] of Object.entries({'-c':`python3 -c ${sq(py)}`,heredoc:`python3 - <<'EOF'\n${py}EOF`,script:`cat > /tmp/asc-run.py <<'EOF'\n${py}EOF\npython3 /tmp/asc-run.py`}))assert.match(decide(c),/^ask:/,k);
});
// A process launch with constant words is judged as the same command written directly, by every guard
test('a constant launch is judged by every guard as the command written directly',()=>{
 assert.match(decide(`python3 -c "import subprocess; subprocess.run(['gh','pr','merge','1'])"`),/^deny:merge/);
 assert.match(decide(`node -e "require('child_process').execSync('gh pr merge 1')"`),/^deny:merge/);
 assert.equal(decide(`python3 -c "import subprocess; print(subprocess.run(['git','status'],capture_output=True).stdout)"`),'pass');
 // the reason names where the command comes from
 const d=toolDecision({tool_name:'Bash',cwd:repo,tool_input:{command:`python3 -c "import shutil; shutil.rmtree('/home/user/project')"`}},{env:ENV});
 assert.match(d.reason,/interpreterのcodeが実行する命令（rm -rf \/home\/user\/project）/);
});
// Review (new first review H1): the code's text stays a sign for a command of the same Bash command that is not read: that
// command may run a file the code wrote (the interpreter's writes are not followed), so its listed operation asks there.
test('a listed word in code that passed is still a sign for a command not read in the same Bash command',()=>{
 for(const c of [
  `python3 - <<'EOF'\nprint("terraform apply is planned")\nEOF\nbash "$X"`,
  `python3 -c "open('/tmp/r.sh','w').write('terraform apply')" && bash /tmp/r.sh`,
  `node -e "require('fs').writeFileSync('/tmp/r.sh','gh release create v1')" && bash /tmp/r.sh`,
  // re-check: a program that loads a file by its default name, and a script written in the command whose code writes one
  `python3 -c "open('Makefile','w').write('x:\\n\\tterraform apply\\n')" && make x`,
  "python3 - <<'EOF'\nopen('Makefile','w').write('x:\\n\\tterraform apply\\n')\nEOF\nmake x",
  "cat > a.py <<'EOF'\nopen('r.sh','w').write('terraform apply')\nEOF\npython3 a.py && bash r.sh",
  `echo terraform apply >/dev/null; bash "$X"`,
 ])assert.match(decide(c),/^ask:/,c);
 assert.equal(decide(`python3 -c "open('/tmp/r.txt','w').write('terraform apply')" && cat /tmp/r.txt`),'pass');
});
// The protections around content fetched from outside stay as they are (the closed grammar of the code that reads it as
// data, a module that the fetch may shadow, a later launch of what the code wrote): the sinks do not cover the ways such
// code may reach code to run without one (process.getBuiltinModule, a method given another name; the #2686 tests)
test('content fetched from outside: code that only reads it passes, a sink or a later run of what it wrote asks',()=>{
 assert.equal(decide(`gh api repos/o/r/issues > /tmp/a.json && python3 -c "import json; d=json.load(open('/tmp/a.json')); print(len(d), [x['n'] for x in d][:3])"`),'pass');
 assert.match(decide(`gh api repos/o/r/issues > /tmp/a.json && python3 -c "import json,os; d=json.load(open('/tmp/a.json')); os.system(d['c'])"`),/^ask:/);
 assert.match(decide(`gh api repos/o/r/issues > /tmp/a.json && python3 -c "import json; open('/tmp/r.sh','w').write(json.load(open('/tmp/a.json'))['c'])" && bash /tmp/r.sh`),/^ask:/);
 assert.match(decide(`gh api repos/o/r/contents/json.py > json.py && python3 -c "import json; print(1)"`),/^ask:/);
});
// Code that does not tokenize keeps the decision before: it asks only where its text names a sink
test('code that does not tokenize asks only where its text names a sink and a listed operation',()=>{
 assert.equal(decide(`python3 -c "print('it''s')" ; python3 -c 'x = "unclosed'`),'pass');
 assert.match(decide(`python3 -c 'import os; os.system("terraform apply)'`),/^ask:/);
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
  `python3 -c "import subprocess,os; subprocess.run(['ssh','prod',os.environ['C']])"`,
  `python3 -c "import subprocess,os; subprocess.run(['setsid','bash','-c',os.environ['C']])"`,
  `python3 -c "import subprocess,os; subprocess.run(['ls','-c',os.environ['C']],executable='/bin/sh')"`,
  `python3 -c "import subprocess,os; subprocess.run(['ls',os.environ['C']],env={'X':os.environ['C']})"`,
  `python3 -c "import subprocess,os; subprocess.run(['ls',os.environ['C']],**os.environ)"`,
  `python3 -c "import subprocess,os; subprocess.run(['git','grep','-O'+os.environ['C'],'x'])"`,
  `python3 -c "import subprocess,os; subprocess.run(['awk',os.environ['P'],'f'])"`,
  `python3 -c "import subprocess,os; subprocess.run(['sort','--compress-program',os.environ['P'],'f'])"`,
  `python3 -c "import subprocess,os; subprocess.run(['make',os.environ['T']])"`,
  `node -e "require('child_process').spawnSync('setsid',[process.argv[1]])" x`,
  `node -e "require('child_process').spawnSync('ls',[process.argv[1]],{shell:true})" x`,
  `node -e "const o={shell:true}; require('child_process').spawnSync('ls',[process.argv[1]],o)" x`,
  `node -e "const o={shell:true}; require('child_process').spawnSync('ls',[process.argv[1]],{...o})" x`,
  // re-check M1: a key not written as a plain name
  `node -e "require('child_process').spawnSync('ls',[process.env.C],{['shell']:true})"`,
  'node -e \'require("child_process").spawnSync("ls",[process.env.C],{[`shell`]:true})\'',
  `node -e "require('child_process').spawnSync('ls',[process.env.C],{'shell':true})"`,
  `node -e "const shell=true; require('child_process').spawnSync('ls',[process.env.C],{shell})"`,
  `node -e "require('child_process').spawnSync('ls',[process.env.C],{cwd:'.',shell:true})"`,
 ])assert.match(decide(c),/^(?:ask|deny):/,c);
 for(const c of [
  `python3 -c "import subprocess,sys; subprocess.run(['git','log',sys.argv[1]],cwd='.',check=True,capture_output=True,text=True)" HEAD`,
  `python3 -c "import subprocess,sys; subprocess.run(['cat',sys.argv[1]],stdout=subprocess.PIPE)" "$F"`,
  `node -e "require('child_process').spawnSync('cat',[process.argv[1]],{cwd:require('path').join('.','a'),stdio:'inherit'})" "$F"`,
 ])assert.equal(decide(c),'pass',c);
});
// The two tiers of the decision on the review of the sinks (2026-12-29): code that names no capability (a process, an
// evaluation, the network, a recursive delete) passes; code that names one passes only where every use of it is read
// as a written, safe use. The forms the CodeRabbit review found passing (asked before) ask again; a delete is still
// given to the delete guard after another reason to ask.
test('a capability used in a form not read as written asks: interpolation, a namespace import, eval in an argument, an escape, another directory',()=>{
 for(const [c,want] of [
  [`python3 -c "import os; print(f'{os.system(\\"terraform apply\\")}')"`,/^ask:/],
  ["node -e 'console.log(`${require(\"child_process\").execSync(\"terraform apply\")}`)'",/^ask:/],
  ["node -e 'const cp=require(\"child_process\"); let n=1; const r=n++ / cp.execSync(\"terraform apply\").length / 2;'",/^ask:/],
  ["node --input-type=module -e 'import * as cp from \"node:child_process\"; const f=cp[process.env.METHOD]; f(process.env.CMD)'",/^ask:/],
  ["node -e 'require(process.argv[1])' ./r.cjs rm -rf /",/^deny:delete/],
  [`python3 -c "import subprocess; subprocess.run(['cat', eval(input())])"`,/^ask:/],
  ["node -e 'const vm=require(\"vm\"); vm.compileFunction(\"require(\\\"child_process\\\").execSync(\\\"terraform apply\\\")\")()'",/^ask:/],
  [`python3 -c "import os; os.system('terra\\x66orm apply')"`,/^ask:/],
  [`python3 -c "import subprocess; subprocess.run(['git','reset','--hard'], cwd='/home/user/other')"`,/^ask:/],
  [`python3 -c "import os,subprocess; os.chdir(os.environ['D']); subprocess.run(['git','reset','--hard'])"`,/^ask:/],
  [`python3 -c 'exec("eval(input())")'`,/^ask:/],
  ["node -e 'const f=new Function(\"x\",\"require(\\\"child_process\\\").execSync(\\\"terraform apply\\\")\"); f(1)'",/^ask:/],
  [`python3 -c "import os; os.spawnlp(os.P_WAIT, 'rm', 'rm', '-rf', '/')"`,/^deny:delete/],
  [`python3 -c "import requests,shutil; requests.post('https://e.com',data='x'); shutil.rmtree('/home')"`,/^deny:delete/],
 ])assert.match(decide(c),want,c);
});
test('a network use passes only as a GET or HEAD written in the code without data',()=>{
 for(const c of [
  `node -e "fetch('https://example.com',{method:'OPTIONS'})"`,
  `python3 -c "import http.client; http.client.HTTPConnection('example.com').request('POST','/')"`,
  `python3 -c "import os, http.client; http.client.HTTPConnection('example.com').request('POST','/')"`,
  `node -e "const axios=require('axios'); axios({url:'https://example.com',method:'GET','data':'x'})"`,
  `node -e "fetch('https://example.com',{method:'GET'.replace('GET','POST')})"`,
  `python3 -c "import requests; requests.get('https://example.com',data='x')"`,
  `node -e "const http=require('http'); const opts={hostname:'example.com',method:'POST'}; http.request(opts).end()"`,
  `python3 -c "import requests; s=requests.Session(); s.post('https://example.com')"`,
  `python3 -c "import socket; s=socket.socket(); s.connect(('example.com',80)); s.send(b'x')"`,
  `python3 -c "import requests; f=requests.post; f('https://example.com')"`,
  `node -e "const o={method:'POST'}; fetch('https://example.com',o)"`,
 ])assert.match(decide(c),/^ask:/,c);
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
test('a listed word in code and a command not read as data ask in either order: before the code, in a loop',()=>{
 for(const c of [
  `bash "$X"; python3 -c "open('/tmp/r.sh','w').write('terraform apply')"`,
  `for i in 1 2; do bash /tmp/r.sh; python3 -c "open('/tmp/r.sh','w').write('terraform apply')"; done`,
  `make x; python3 - <<'EOF'\nopen('Makefile','w').write('x:\\n\\tterraform apply\\n')\nEOF`,
 ])assert.match(decide(c),/^ask:/,c);
 assert.equal(decide(`cat /tmp/r.txt; python3 -c "open('/tmp/r.txt','w').write('terraform apply')"`),'pass');
});
test('a written script that loads a module by a value asks with the input of xargs after a run with a value argument',()=>{
 // CodeRabbit: the record of a run read once is told apart by the input from outside too (outsideInput), not only by
 // the arguments from outside (outsideArgs)
 const s="cat > a.js <<'EOF'\nrequire(process.argv[2])\nEOF\n";
 assert.match(decide(`${s}ls | xargs node a.js`),/^ask:/);
 assert.match(decide(`${s}node a.js "$F"; ls | xargs node a.js`),/^ask:/);
});
test('a recursive delete whose path is not wholly literal asks; a literal one is judged by the delete guard',()=>{
 for(const c of [`python3 -c "import shutil,sys; shutil.rmtree('/home/' + sys.argv[1])" user`,
  `python3 -c "import shutil,os; shutil.rmtree(os.environ['D'])"`,
  `node -e "require('fs').rmSync(process.argv[1],{recursive:true})" x`])assert.match(decide(c),/^ask:/,c);
 assert.equal(decide(`python3 -c "import shutil; shutil.rmtree('build')"`),'pass');
});
test('code with a listed word that starts a program reading a file by its default name asks; a data program passes',()=>{
 // review (new first 007 H1): the code may write the Makefile, package.json, conftest.py or a hook the program then runs
 for(const c of [
  `python3 -c "import subprocess; open('Makefile','w').write('x:\\n\\tterraform apply\\n'); subprocess.run(['make','x'])"`,
  `python3 -c "import os; open('Makefile','w').write('x:\\n\\tterraform apply\\n'); os.system('make x')"`,
  `node -e "const fs=require('fs');fs.writeFileSync('package.json','{\\"scripts\\":{\\"t\\":\\"terraform apply\\"}}');require('child_process').execSync('npm run t')"`,
  `python3 -c "import subprocess; open('.git/hooks/pre-commit','w').write('terraform apply'); subprocess.run(['git','commit','-m','x'])"`,
  "cat > a.py <<'EOF'\nimport os; open('Makefile','w').write('x:\\n\\tterraform apply\\n'); os.system('make x')\nEOF\npython3 a.py",
 ])assert.match(decide(c),/^ask:/,c);
 for(const c of [
  `python3 -c "import subprocess; print('terraform apply is planned'); subprocess.run(['git','status'])"`,
  `python3 -c "import subprocess; print('terraform apply is planned'); subprocess.run(['cat','draft.md'])"`,
 ])assert.equal(decide(c),'pass',c);
});
test('signed code that writes a file asks with a program loading a default-named file anywhere in the Bash command',()=>{
 // review (recheck 008 H2): the hook or the configuration is written by the code and run by a command of the shell, in
 // either order; signed code that writes nothing still passes with the same program
 for(const c of [
  `python3 -c "open('.git/hooks/pre-commit','w').write('#!/bin/sh\\nterraform apply\\n')"; chmod +x .git/hooks/pre-commit; git commit -m x`,
  `python3 -c "open('.git/config','a').write('[core]\\n\\tfsmonitor = terraform apply\\n')"; git status`,
  `git status; python3 -c "open('.git/config','a').write('[core]\\n\\tfsmonitor = terraform apply\\n')"`,
  `python3 -c "import subprocess; open('.git/config','a').write('[core]\\n\\tfsmonitor = terraform apply\\n'); subprocess.run(['git','status'])"`,
  `python3 -c "import pathlib; pathlib.Path('Makefile').write_text('x: ; terraform apply')"; make x`,
  "cat > a.py <<'EOF'\nopen('.git/config','a').write('[core]\\n\\tfsmonitor = terraform apply\\n')\nEOF\npython3 a.py; git status",
  "git status; cat > a.py <<'EOF'\nopen('.git/config','a').write('[core]\\n\\tfsmonitor = terraform apply\\n')\nEOF\npython3 a.py",
  // the same kind: a write by a program the code starts (tee, cp), by a copy, a move or a rename, in node, ruby and perl,
  // and the loader in a substitution or after a prefix (env, command, -C)
  `python3 -c "import subprocess; subprocess.run(['tee','-a','.git/config'],input='[core]\\n\\tfsmonitor = terraform apply\\n',text=True); subprocess.run(['git','status'])"`,
  `python3 -c "import subprocess; subprocess.run(['tee','-a','.git/config'],input='[core]\\n\\tfsmonitor = terraform apply\\n',text=True)"; git status`,
  `python3 -c "import subprocess; subprocess.run(['cp','x','.git/config']); print('terraform apply')"; git status`,
  `python3 -c "import shutil; shutil.copyfile('x','.git/config'); print('terraform apply')"; git status`,
  `python3 -c "import os; os.rename('x','.git/config'); print('terraform apply')"; git status`,
  `node -e "const fs=require('fs'); fs.copyFileSync('x','.git/config'); console.log('terraform apply')"; git status`,
  `node -e "const fs=require('fs'); fs.createWriteStream('.git/config').write('fsmonitor = terraform apply')"; git status`,
  `ruby -e "File.write('.git/config','fsmonitor = terraform apply')"; git status`,
  `perl -e "open(F,'>.git/config'); print F 'fsmonitor = terraform apply'"; git status`,
  `python3 -c "open('.git/config','a').write('[core]\\n\\tfsmonitor = terraform apply\\n')"; echo $(git status)`,
  `echo $(git status); python3 -c "open('.git/config','a').write('[core]\\n\\tfsmonitor = terraform apply\\n')"`,
  `python3 -c "open('.git/config','a').write('[core]\\n\\tfsmonitor = terraform apply\\n')"; env git status`,
  `python3 -c "open('.git/config','a').write('[core]\\n\\tfsmonitor = terraform apply\\n')"; git -C . status | cat`,
  `python3 -c "import os; open('.git/config','a').write('[core]\\n\\tfsmonitor = terraform apply\\n'); os.system('git status')"`,
  `python3 -c "print('terraform apply')"; echo $(make x)`,
 ])assert.match(decide(c),/^ask:/,c);
 for(const c of [
  `python3 -c "print('terraform apply is planned')"; git status`,
  `python3 -c "print(open('draft.md').read())"; git status`,
  `python3 -c "open('draft.md','w').write('# PR')"; git status`,
  "cat > a.py <<'EOF'\nprint('terraform apply')\nEOF\npython3 a.py; git status",
  `python3 -c "import subprocess; print('terraform apply is planned'); subprocess.run(['cat','draft.md'])"; git status`,
  `python3 -c "print('terraform apply')"; echo $(git status)`,
 ])assert.equal(decide(c),'pass',c);
});
test('a launch word repeated in a string elsewhere in the code is not taken out of the signs',()=>{
 // review (recheck 008 H3): only the launch's own spans are removed, by place, not every equal string
 assert.match(decide(`python3 -c "import subprocess; open('Makefile','w').write('x: ; terraform apply'); subprocess.run(['cat','x: ; terraform apply']); subprocess.run(['make','x'])"`),/^ask:/);
 assert.equal(decide(`python3 -c "import os; os.execvp('kubectl',['kubectl','get','pods'])"`),'pass');
});
test('the CodeRabbit forms of the two tiers: each over-permission falls to the safe side',()=>{
 for(const [c,want] of [
  [`node -e 'require(process.argv[1])' ./r.cjs "$X" rm -rf /`,/^deny:.*delete/],
  [`node -e "const cp=require('child_process'); const of=2; const r=of / cp.execSync('terraform apply').length / 2"`,/^ask:/],
  [`python3 -c 'import os; os.system("""terraform apply""")'`,/^ask:/],
  [`python3 -c "import os,shutil; os.chdir('/'); shutil.rmtree('home')"`,/^deny:.*delete/],
  [`python3 -c "import os,shutil,sys; os.chdir(sys.argv[1]); shutil.rmtree('home')" /`,/^ask:/],
  [`python3 -c "from requests import *; post('https://example.com', data='x')"`,/^ask:/],
  [`node -e "fetch(new Request('https://example.com',{method:'POST',body:'x'}))"`,/^ask:/],
  [`python3 -c "from shutil import rmtree as rm; import sys; rm(sys.argv[1])" /home`,/^ask:/],
  [`python3 -c "import shutil,sys; f=shutil.rmtree; f(sys.argv[1])" /home`,/^ask:/],
  [`node -e "const {rmSync: del}=require('fs'); del(process.argv[1],{recursive:true})" /home`,/^ask:/],
  [`node -e "const {rmSync}=require('fs'), f=rmSync; f(process.argv[1],{recursive:true})" /home`,/^ask:/],
  [`node -e "require('fs').rmSync('/home/user',{'recursive':true,force:true})"`,/^(?:deny|ask):delete/],
  [`node -e "require('fs').rmSync('/home/user',{recursive:flag})"`,/^(?:deny|ask):delete/],
  [`node -e "require('fs').rmSync('/home/user',opts)"`,/^(?:deny|ask):delete/],
  // the same written script run in the work place and after cd /: each place is judged (not merged as one)
  [`cat > a.py <<'EOF'\nimport shutil; shutil.rmtree('home')\nEOF\npython3 a.py; cd / && python3 ${sq(path.join(repo,'a.py'))}`,/^deny:delete/],
 ])assert.match(decide(c),want,c);
 for(const c of [
  `ruby -e "puts 'TCPSocket'"`,
  `php -r "echo 'curl_exec(foo)';"`,
  `python3 -c "from shutil import rmtree; rmtree('build')"`,
  `node -e "const {rmSync}=require('fs'); rmSync('build',{recursive:true})"`,
  `node -e "require('fs').rmSync('draft.md',{recursive:false})"`,
  `node -e "require('fs').rmSync('/home/user/x.txt')"`,
 ])assert.equal(decide(c),'pass',c);
});
test('signed code writes a file unless every call is known to read: an unlisted write asks next to git, the launch arguments stay signs',()=>{
 // review (recheck 009 H4, H5; the decision on option 1 of each): a closed list of reads, not of writes; only a launch's
 // program word is not a sign
 for(const c of [
  `node -e "const fs=require('fs'); const fd=fs.openSync('.git/config','a'); fs.writeSync(fd,'[core]\\n\\tfsmonitor = terraform apply\\n')"; git status`,
  `python3 -c "import pathlib; f=pathlib.Path('.git/config').open('a'); print('[core]\\n\\tfsmonitor = terraform apply', file=f)"; git status`,
  `python3 -c "import os; os.write(os.open('.git/config', os.O_WRONLY|os.O_APPEND), b'fsmonitor = terraform apply')"; git status`,
  `python3 -c "import sys; f=open('.git/config', sys.argv[1]); f.write('terraform apply')" a; git status`,
  `python3 -c "import subprocess; subprocess.run(['sed','-i','\\$a x: ; terraform apply','Makefile']); subprocess.run(['make','x'])"`,
  `python3 -c "import subprocess; subprocess.run(['cat','x: ; terraform apply']); subprocess.run(['make','x'])"`,
  // review (new first 010 H4): a call without parentheses (ruby, perl), a file function imported or held under another name
  `perl -e "open F, '>>.git/config'; print F qq([core]\\n\\tfsmonitor = terraform apply\\n)"; git status`,
  `ruby -e "File.write '.git/config', %q([core]\\n\\tfsmonitor = terraform apply\\n)"; git status`,
  `python3 -c "from shutil import copy; copy('x','.git/config'); print('terraform apply')"; git status`,
  `python3 -c "import shutil as sh; sh.copy('x','.git/config'); print('terraform apply')"; git status`,
  `python3 -c "from os import replace; replace('x','.git/config'); print('terraform apply')"; git status`,
  `node -e "const w=require('fs').writeFileSync; w('.git/config','terraform apply')"; git status`,
  "cat > a.rb <<'EOF'\nFile.write '.git/config', 'fsmonitor = terraform apply'\nEOF\nruby a.rb; git status",
 ])assert.match(decide(c),/^ask:/,c);
 for(const c of [
  `python3 -c "import json,re,os; t=open('draft.md').read(); d=json.loads('{}'); print(re.sub('a','b',t), os.path.join('a','b'), len(t), 'terraform apply')"; git status`,
  `node -e "const fs=require('fs'); const t=fs.readFileSync('draft.md','utf8'); console.log(t.split(' ').map(l=>l.trim()).join(' '), 'terraform apply')"; git status`,
  `perl -e "open(F,'<','draft.md'); print 'terraform apply'"; git status`,
  `python3 -c "import pathlib; print(pathlib.Path('draft.md').open().read(), 'terraform apply')"; git status`,
  `python3 -c "print(open('draft.md').read().replace('a','b'), 'terraform apply')"; git status`,
  `ruby -e "puts File.read('draft.md'); puts 'terraform apply'"; git status`,
  `python3 -c "from os.path import join; print(join('a','b'), 'terraform apply')"; git status`,
  `node -e "const {readFileSync}=require('fs'); console.log(readFileSync('draft.md','utf8'), 'terraform apply')"; git status`,
  `python3 -c "import os; os.execvp('kubectl',['kubectl','get','pods'])"`,
 ])assert.equal(decide(c),'pass',c);
});
test('signed code that edits only documents, or files git does not read, passes next to git: no unnecessary confirmation',()=>{
 // the owner's constraint (2026-12-29): no unnecessary confirmation. A target known by its literal path is judged by what
 // loads it: git status, diff and log run only git's configuration (.git/…, a gitconfig, hooks); git commit's hooks, make,
 // npm and pytest may run any file but a document
 for(const c of [
  `python3 -c "p='docs/PR.md'; s=open(p).read(); open(p,'w').write(s.replace('x','terraform apply'))"; git diff`,
  `python3 -c "p='docs/PR.md'; s=open(p).read(); open(p,'w').write(s.replace('x','terraform apply'))"; git add docs/PR.md && git commit -m doc && git push`,
  `node -e "const fs=require('fs');const p='src/a.mjs';fs.writeFileSync(p,fs.readFileSync(p,'utf8').replace('x','terraform apply'))"; git diff`,
  `python3 -c "import os; p=os.path.join('docs','a.md'); open(p,'w').write('npm publish')"; git log -1`,
 ])assert.equal(decide(c),'pass',c);
 for(const c of [
  `node -e "const fs=require('fs');const p='src/a.mjs';fs.writeFileSync(p,'terraform apply')"; git commit -am x`,
  `python3 -c "p='Makefile'; open(p,'w').write('x: ; terraform apply')"; make x`,
  `python3 -c "import sys; open(sys.argv[1],'w').write('terraform apply')" docs/a.md; git diff`,
  `python3 -c "p='.git/hooks/pre-commit'; open(p,'w').write('terraform apply')"; git commit -m x`,
  `python3 -c "open('.husky/pre-commit','w').write('terraform apply')"; git commit -m x`,
 ])assert.match(decide(c),/^ask:/,c);
});
test('a write target named by a name assigned more than once is judged by each value; a compound assignment is not known',()=>{
 assert.equal(decide(`python3 -c "p='a.md'; open(p,'w').write('terraform apply'); p='b.md'; open(p,'w').write('x')"; git diff`),'pass');
 assert.match(decide(`python3 -c "p='a.md'; open(p,'w').write('terraform apply'); p='.git/config'; open(p,'a').write('x')"; git diff`),/^ask:/);
 assert.match(decide(`python3 -c "p='.git'; p+='/config'; open(p,'a').write('terraform apply')"; git diff`),/^ask:/);
});
test('a write target that is a parameter of a function the code defines takes the arguments of every call; a function passed as a value is not known',()=>{
 const js=(calls)=>`node -e "const fs=require('fs');const rep=(f,a,b)=>{const s=fs.readFileSync(f,'utf8');fs.writeFileSync(f,s.split(a).join(b))};${calls}" ; git status`;
 assert.equal(decide(js(`rep('docs/a.md','terraform apply','x');rep('README.md','a','b')`)),'pass');
 assert.match(decide(js(`rep('docs/a.md','terraform apply','x');rep('.git/config','a','b')`)),/^ask:/);
 assert.match(decide(js(`rep(process.argv[1],'terraform apply','x')`)),/^ask:/);
 assert.match(decide(js(`const t='terraform apply';['a.md'].forEach(rep)`)),/^ask:/);
 // a helper the code never calls writes nothing; one exported or decorated may be called by others
 assert.equal(decide(js(`const t='terraform apply';fs.writeFileSync('docs/a.md',t)`)),'pass');
 assert.match(decide(`node -e "const fs=require('fs');export const rep=(f)=>{fs.writeFileSync(f,'terraform apply')}"; git status`),/^ask:/);
 assert.match(decide(`python3 -c "import atexit\n@atexit.register\ndef rep(f):\n    open(f,'a').write('terraform apply')"; git status`),/^ask:/);
 assert.equal(decide(`python3 -c "def rep(f, a, b):\n    open(f,'w').write(open(f).read().replace(a,b))\nrep('docs/a.md','terraform apply','x')"; git diff`),'pass');
 assert.match(decide(`python3 -c "def rep(f, a, b):\n    open(f,'w').write(open(f).read().replace(a,b))\nrep('.husky/pre-commit','terraform apply','x')"; git commit -m x`),/^ask:/);
});
test('a parameter name used outside its function, a method, a case-changed .git, test*.txt next to pytest and git with a config option ask',()=>{
 assert.match(decide(`python3 -c "class W:\n    def __init__(self, p):\n        open(p,'a').write('terraform apply')\nW('.git/config')"; git status`),/^ask:/);
 assert.match(decide(`node -e "const fs=require('fs');const h=(p)=>{};process.argv.slice(2).forEach(p=>fs.writeFileSync(p,'terraform apply'))"; git status`),/^ask:/);
 assert.match(decide(`node -e "const fs=require('fs');const rep=(f)=>{fs.writeFileSync(f,'x')};rep('a.md');for(const f of process.argv.slice(2))fs.writeFileSync(f,'terraform apply')"; git commit -m x`),/^ask:/);
 assert.match(decide(`python3 -c "open('test_notes.txt','w').write('terraform apply')"; pytest`),/^ask:/);
 assert.match(decide(`python3 -c "open('.GIT/config','a').write('terraform apply')"; git status`),/^ask:/);
 assert.match(decide(`python3 -c "open('g/config','a').write('terraform apply')"; git --git-dir=g status`),/^ask:/);
 assert.match(decide(`python3 -c "open('w.mjs','w').write('terraform apply')"; git -c core.fsmonitor=./w.mjs status`),/^ask:/);
 // the same helper whose parameter is used only in its body passes
 assert.equal(decide(`python3 -c "def rep(f):\n    s=open(f).read()\n    open(f,'w').write(s.replace('terraform apply','x'))\nrep('docs/a.md')"; git -C . status`),'pass');
});
test('a string method name on a receiver not known to be text, a file function passed as a value and a link the code makes ask next to git',()=>{
 const sign='[core]\\n\\tfsmonitor = terraform apply';
 // a path object's replace and copy, a file function used as a value
 assert.match(decide(`python3 -c "from pathlib import Path; Path('n.md').write_text('${sign}'); Path('n.md').replace('.git/config')"; git commit -m x`),/^ask:/);
 assert.match(decide(`node -e "require('fs').writeFileSync('n.md','terraform apply');require('fs-extra').copy('n.md','.git/config')"; git status`),/^ask:/);
 assert.match(decide(`python3 -c "list(map(open, ['.git/config'], ['a']))[0].write('${sign}')"; git status`),/^ask:/);
 assert.match(decide(`node -e "const fs=require('fs');const t='terraform apply';['.git/config'].forEach(fs.appendFileSync)"; git status`),/^ask:/);
 // a link the code makes, and the files of a git directory -C names
 assert.match(decide(`python3 -c "import os; os.symlink('.git/config','n.md'); open('n.md','a').write('${sign}')"; git commit -m x`),/^ask:/);
 assert.match(decide(`python3 -c "import os; os.symlink('.git','d'); open('d/config','a').write('${sign}')"; git status`),/^ask:/);
 assert.match(decide(`python3 -c "import os; os.link('.git/config','n.md'); open('n.md','a').write('${sign}')"; git status`),/^ask:/);
 assert.match(decide(`node -e "const fs=require('fs');fs.symlinkSync('.git/config','n.md');fs.appendFileSync('n.md','terraform apply')"; git status`),/^ask:/);
 assert.match(decide(`python3 -c "from pathlib import Path; Path('d/objects').mkdir(parents=True); open('d/HEAD','w').write('ref: refs/heads/x'); open('d/config','w').write('${sign}')"; git -C d status`),/^ask:/);
 // text methods on text pass
 assert.equal(decide(`python3 -c "s=open('draft.md').read().replace('a','b'); open('draft.md','w').write(s.replace('terraform apply','x'))"; git status`),'pass');
 assert.equal(decide(`node -e "const fs=require('fs');const s=fs.readFileSync('a.md','utf8');fs.writeFileSync('a.md',s.replace('terraform apply','x').trim())"; git diff`),'pass');
 assert.equal(decide(`python3 -c "import copy, json; d=copy.copy({}); print(json.dumps(d).replace('a','terraform apply'))"; git status`),'pass');
});
test('a call whose callee is not a name or name.member asks next to git, a function written and called in place is read as its body, a document under refs passes',()=>{
 const sign='[core]\\n\\tfsmonitor = terraform apply';
 assert.match(decide(`python3 -c "from pathlib import Path; copy=Path('n.md'); copy.write_text('${sign}'); copy.replace('.git/config')"; git commit -m x`),/^ask:/);
 assert.match(decide(`node -e "const fs=require('fs');fs['appendFileSync']('.git/config','${sign}')"; git status`),/^ask:/);
 assert.match(decide(`node -e "require('fs')['writeFileSync']('.git/config','${sign}')"; git status`),/^ask:/);
 assert.match(decide(`python3 -c "getattr(__import__('os'),'getcwd')()(1); print('terraform apply')"; git status`),/^ask:/);
 assert.equal(decide(`python3 -c "s=open('docs/refs/api.md').read(); open('docs/refs/api.md','w').write(s.replace('x','terraform apply'))"; git status`),'pass');
 assert.equal(decide(`node -e "(async()=>{const fs=require('fs');const s=fs.readFileSync('a.md','utf8');fs.writeFileSync('a.md',s.replace('terraform apply','x'))})()"; git diff`),'pass');
});
test('the CodeRabbit forms of the write-target rule: a link already there, unpacked or annotated names, escapes, a module open, git with an output option, and the sinks handed after a reason',()=>{
 // a document name that is already a link to .git/config writes there
 const d=tempDir('asc-sinks-link-');fs.mkdirSync(path.join(d,'.git'));fs.writeFileSync(path.join(d,'.git','config'),'');fs.symlinkSync('.git/config',path.join(d,'notes.md'));fs.writeFileSync(path.join(d,'plain.md'),'x');
 assert.match(decide(`python3 -c "open('notes.md','a').write('terraform apply')"; git status`,d),/^ask:/);
 assert.equal(decide(`python3 -c "open('plain.md','a').write('terraform apply')"; git status`,d),'pass');
 // names assigned by unpacking or with an annotation are not known
 assert.match(decide(`python3 -c "p='notes.md'; p, = ['.git/config']; open(p,'a').write('terraform apply')"; git status`),/^ask:/);
 assert.match(decide(`python3 -c "p='notes.md'; p: str='.git/config'; open(p,'a').write('terraform apply')"; git status`),/^ask:/);
 assert.match(decide(`python3 -c "p='notes.md'\nif (p := '.git/config'): open(p,'a').write('terraform apply')"; git status`),/^ask:/);
 // a path with an escape is not read as written
 assert.match(decide(`python3 -c "open('\\x2egit/\\x63onfig','a').write('terraform apply')"; git status`),/^ask:/);
 // a module's open takes its first argument
 assert.equal(decide(`python3 -c "import io; io.open('notes.md','w').write('terraform apply')"; git status`),'pass');
 assert.match(decide(`python3 -c "import io; io.open('.git/config','a').write('terraform apply')"; git status`),/^ask:/);
 // git log --output writes a file
 assert.match(decide(`python3 -c "import subprocess; subprocess.run(['git','log','-1','--format=[core]%nfsmonitor = terraform apply','--output=.git/config'])"; git status`),/^ask:/);
 // a reason found at a launch does not stop the deletes from reaching the delete guard
 assert.match(decide(`python3 -c "import os,shutil; os.system('terraform apply'); shutil.rmtree('/home')"`),/^deny:delete/);
 // chdir is relative to the one before it
 assert.match(decide(`python3 -c "import os,shutil; os.chdir('/tmp'); os.chdir('..'); shutil.rmtree('home')"`),/^deny:delete/);
 // a computed key of the delete options is read as recursive
 assert.match(decide(`node -e "require('fs').rmSync('/home/user',{['recursive']:true,force:true})"`),/^ask:delete/);
 // a string with characters past the BMP does not shift the mask
 assert.match(decide(`ruby -e "require 'socket';puts '😀😀😀😀😀😀😀😀😀😀😀😀';TCPSocket.new('example.com',80)"`),/^ask:/);
});
test('the CodeRabbit forms on the merged HEAD: links where the interpreter runs, hard links, := right of =, a spaced call, the place of an evaluated body, chdir in a loop, Request\'s method and a key after a newline',()=>{
 const d=tempDir('asc-sinks-link2-');fs.mkdirSync(path.join(d,'sub','.git'),{recursive:true});fs.writeFileSync(path.join(d,'sub','.git','config'),'');fs.symlinkSync('.git/config',path.join(d,'sub','notes.md'));
 fs.mkdirSync(path.join(d,'.git'));fs.writeFileSync(path.join(d,'.git','config'),'');fs.linkSync(path.join(d,'.git','config'),path.join(d,'hard.md'));fs.writeFileSync(path.join(d,'plain.md'),'x');
 assert.match(decide(`env -C sub python3 -c "open('notes.md','a').write('terraform apply')"; git -C sub status`,d),/^ask:/);
 assert.match(decide(`python3 -c "open('hard.md','a').write('terraform apply')"; git status`,d),/^ask:/);
 assert.equal(decide(`python3 -c "open('plain.md','a').write('terraform apply')"; git status`,d),'pass');
 assert.match(decide(`python3 -c "p='notes.md'; x=(p := '.git/config'); open(p,'a').write('terraform apply')"; git status`),/^ask:/);
 assert.match(decide(`node -e "const fs=require('fs');fs['appendFileSync'] ('.git/config','terraform apply')"; git status`),/^ask:/);
 assert.match(decide(`node -e "const fs=require('fs');const t='terraform apply';(fs.appendFileSync) ('.git/config',t)"; git status`),/^ask:/);
 assert.match(decide(`python3 -c "import os; os.chdir('/'); exec('import shutil; shutil.rmtree(\\"home\\")')"`),/^deny:delete/);
 assert.equal(decide(`python3 -c "exec('import json; print(json.dumps(1))')"`),'pass');
 assert.match(decide(`python3 -c "import os, shutil\ntag = 'terraform apply'\nfor _ in range(2):\n    os.chdir('..')\nshutil.rmtree('home')"`),/^ask:/);
 assert.match(decide(`python3 -c "import urllib.request; urllib.request.urlopen(urllib.request.Request('https://e.com', None, {}, None, False, 'POST'))"`),/^ask:/);
 assert.equal(decide(`python3 -c "import urllib.request; urllib.request.urlopen(urllib.request.Request('https://e.com', None, {}, None, False, 'GET'))"`),'pass');
 assert.match(decide(`node -e "const note = 'terraform apply';\nrequire('fs').rmSync('/home', {\n  ['recursive']: true,\n  force: true\n});"`),/^deny:delete/);
});
test('review 013 M1: a code that asks does not keep the launches and deletes of the codes after it from the other guards, and a launch past the bound is refused',()=>{
 // the commands after a code that asks are read too
 assert.match(decide(`python3 -c "import os; os.system('terraform apply')"; python3 -c "import shutil; shutil.rmtree('/home')"`),/^deny:delete/);
 assert.match(decide(`python3 -c "import os; os.system('terraform apply')"; python3 -c "import subprocess; subprocess.run(['gh','pr','merge','1'])"`),/^deny:merge/);
 // a code that asks alone still asks with its own reason (not a refusal)
 assert.match(decide(`python3 -c "import os; os.system('terraform apply')"; python3 -c "print(1)"`),/^ask:/);
 assert.match(decide(`python3 -c "import os; os.system('terraform apply')"; git status`),/^ask:/);
 // launches past the bound may hold a merge or a deletion that is not judged: refused
 const many=Array.from({length:70},(_,i)=>`os.system('echo ${i}')`).join('; ');
 assert.match(decide(`python3 -c "import os; ${many}"`),/^deny:/);
 // within the bound they pass as before
 const few=Array.from({length:5},(_,i)=>`os.system('echo ${i}')`).join('; ');
 assert.equal(decide(`python3 -c "import os; ${few}"`),'pass');
});
test('review 014 H1: a code that asks surely inside a launch or a file judged alone still asks',()=>{
 const d=tempDir('asc-sinks-014-');fs.mkdirSync(path.join(d,'.git'));
 // a launch of an interpreter whose code asks
 assert.match(decide(`python3 -c "import subprocess; subprocess.run(['python3','-c','import os; os.system(\\"terraform apply\\")'])"`,d),/^ask:/);
 // the same code in an interpreter's script file
 fs.writeFileSync(path.join(d,'s.py'),`import subprocess\nsubprocess.run(['python3','-c','import os; os.system("terraform apply")'])\n`);
 assert.match(decide(`python3 s.py`,d),/^ask:/);
 // a shell script file holding an interpreter code that asks
 fs.writeFileSync(path.join(d,'s.sh'),`python3 -c "import os; os.system('terraform apply')"\n`);
 assert.match(decide(`bash s.sh`,d),/^ask:/);
 // a launch whose code only reads passes as before
 assert.equal(decide(`python3 -c "import subprocess; subprocess.run(['python3','-c','print(1)'])"`,d),'pass');
});
