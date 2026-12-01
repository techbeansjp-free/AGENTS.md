// #2003: 判定の棚卸しのうち機械的に集められる部分（CLIのsubcommand・npm scripts・CIのjob・test・hookの拒否の規則・
// 文書の中の判定を表す文）を読取り専用で集める。分類（機械化済み／候補／推論が必要）はこの出力を読んで人・Agentが行う。
// 使い方: node docs/evidence/2003-mechanical-first/collect.mjs [<repo-root>] [--hook <asc-guard.mjs>] [--sentences]
// 文の抽出は動詞の文字列一致による候補の列挙であり、判定の網羅や意味の分類を確定しない。
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';
const args=process.argv.slice(2),flag=n=>{const i=args.indexOf(n);if(i<0)return undefined;const v=args.splice(i,2)[1];if(!v||v.startsWith('--'))throw new Error(`${n} needs a value`);return v;};
const hook=flag('--hook'),sentencesWanted=args.includes('--sentences'),root=path.resolve(args.find(a=>!a.startsWith('--'))??'.');
const git=(...a)=>{const p=spawnSync('git',['-C',root,...a],{encoding:'utf8'});if(p.status!==0)throw new Error(`git ${a.join(' ')}: ${p.stderr}`);return p.stdout;};
const verb=/(照合|確かめ|確認する|確認し|判定|検索|一致|食い違|有無|揃って|成功|失敗)/;
const docs=[...git('ls-files','skills/*.md').split('\n').filter(Boolean),'AGENTS.md','.agent-skill-chain/00_利用案内.md','docs/PROJECT_MANAGEMENT.md','docs/development.md','docs/evidence/README.md'];
const sentences=[];
for(const file of docs){
 fs.readFileSync(path.join(root,file),'utf8').split('\n').forEach((line,i)=>{
  for(const s of line.split(/(?<=。)/))if(verb.test(s)&&s.trim().length>8)sentences.push({file,line:i+1,text:s.trim()});
 });
}
const perFile=Object.fromEntries(docs.map(f=>[f,sentences.filter(s=>s.file===f).length]));
const cap=spawnSync(process.execPath,[path.join(root,'bin/asc-v05.mjs'),'capabilities'],{encoding:'utf8'});
if(cap.status!==0)throw new Error(`capabilities: ${cap.stderr}`);
const commands=JSON.parse(cap.stdout).commands;
const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
const workflows=git('ls-files','.github/workflows/*.yml').split('\n').filter(Boolean).map(f=>({file:f,jobs:[...(fs.readFileSync(path.join(root,f),'utf8').split(/^jobs:\s*$/m)[1]??'').matchAll(/^ {2}([A-Za-z0-9_-]+):\s*$/gm)].map(m=>m[1])}));
const tests=fs.readdirSync(path.join(root,'test')).filter(n=>/^test_.*\.mjs$/.test(n));
let hookRules=null;
if(hook){const t=fs.readFileSync(hook,'utf8');hookRules=[...t.matchAll(/deny\('([^']+)'/g)].map(m=>m[1].slice(0,60));}
const out={schema:'asc-2003-judgement-sources/v1',head:git('rev-parse','HEAD').trim(),commands,npmScripts:Object.keys(pkg.scripts),workflows,testFiles:tests.length,hookRules,
 sentenceCount:sentences.length,perFile};
if(sentencesWanted)out.sentences=sentences;
const empty=[['commands',commands.length],['sentences',sentences.length],['testFiles',tests.length],['npmScripts',out.npmScripts.length],['workflows',workflows.length],
 ...workflows.map(w=>[`jobs of ${w.file}`,w.jobs.length]),...(hook?[['hookRules',hookRules.length]]:[])].filter(([,n])=>!n).map(([k])=>k);
if(empty.length)throw new Error(`empty source (${empty.join(', ')}): refusing to report an empty inventory`);
console.log(JSON.stringify(out,null,1));
