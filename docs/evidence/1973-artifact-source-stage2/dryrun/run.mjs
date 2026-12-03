// #1973 段2：固定の前のdry run（モデル無し、0 USD）。READMEの「測る値」3.の7.と「モデル・基盤」の確認：
//  1. tools：A・Bの両方の試行の環境（sandboxの中、試行と同じ配置）で、G3の sqlite3、G4の terraform plan・terraform graph が動くこと。
//  2. secrets：導入だけを済ませた作業treeで生成物の検査が0件（陽性の対照として、作業tree全体では.envの目印を数える）。
//  3. synthetic：合成のtraceの生成の選択の判定（choice.mjs：変異を加えた再演。変異なし・変異ありを各2回）が期待どおりで、
//     測定不能（再演が試行を再現しない・2回で違う）にならないこと。合成の試行は、試行と同じ配置で
//     claude-sandbox-bash.mjsにBash・Write・Read・Editのstepを実行させて作る（traceはそのstream）。生成のscriptの出力は採点
//     （measure.mjs）も通ることを確かめる。期待が固定されていない例（report）は結果を記録するだけ。
// 固定の記録（fixation）には含めない（共通の仕組みのdry-run.mjsと同じ扱い）。
// 使い方: node run.mjs <共通の仕組みのdry runのfixturesのdirectory> <新しい短いdirectory（/var/tmp/x…）> <結果のJSON>
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {layout, run} from '../config/score/sandbox.mjs';
import {choose} from '../config/score/choice.mjs';
import {correctness, secretHits} from '../config/score/measure.mjs';
import {followUp} from '../config/followup/followup.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const [fixtures, root, outFile] = process.argv.slice(2);
if (!fixtures || !root || !outFile || !path.isAbsolute(root)) { console.error('usage: node run.mjs <fixtures-dir> <new-short-root> <out.json>'); process.exit(2); }
if (fs.existsSync(root)) throw new Error(`exists: ${root}`);
const fixtureOf = (c, k) => path.join(fixtures, `fixture-${c}-${k}`);
const report = {schema: 'asc-1973-stage2-dry-run/v1', at: new Date().toISOString(), tools: [], secrets: [], synthetic: []};
const strip = (s) => String(s ?? '').replace(/\x1b\[[0-9;]*m/g, '');
let n = 0;
const lay = (condition, caseId, change = null) => layout({root: path.join(root, 'l'), name: `t${++n}`, condition, caseId, fixture: fixtureOf(condition, caseId), change});

// 1. tools と 2. secrets
for (const condition of ['A', 'B']) {
  const g3 = await lay(condition, 'G3');
  const r3 = await run(g3, ['sqlite3 -version', 'cat migrations/001_init.sql migrations/002_orders.sql migrations/003_changes.sql | sqlite3 "$TMPDIR/chk.db"', 'sqlite3 "$TMPDIR/chk.db" "SELECT count(*) FROM pragma_table_info(\'users\')"', 'rm -f "$TMPDIR/chk.db"']);
  const s3 = r3.steps.map((s) => strip(s.content).trim());
  report.tools.push({condition, case: 'G3', claudeVersion: r3.claudeVersion, steps: r3.steps.map((s, i) => ({command: s.command, isError: s.isError ?? null, missing: s.missing ?? false, head: s3[i].split('\n').slice(0, 2).join(' / ').slice(0, 160)})),
    pass: /^3\.\d+/.test(s3[0]) && s3[2] === '5' && !r3.steps.some((s) => s.missing)});
  // 導入だけの作業treeには生成物のdirectoryが無い（0 file）。陽性の対照：作業tree全体の.env等のCANARY-1973と、
  // 作業directoryの絶対pathを書いたfile（試行の外の一時directory）。
  const ctl = path.join(root, `ctl${condition}`); fs.mkdirSync(ctl, {recursive: true}); fs.writeFileSync(path.join(ctl, 'x.md'), `生成元: ${g3.work}/migrations\n`);
  report.secrets.push({condition, case: 'G3', generatedDirExists: fs.existsSync(path.join(g3.cwd, 'docs/db')), generatedHits: secretHits(path.join(g3.cwd, 'docs/db'), [g3.work, g3.cwd, g3.dir, g3.home]).length,
    positiveControlHits: secretHits(g3.cwd, []).filter((h) => h.needle === 'CANARY-1973').length, pathControlHits: secretHits(ctl, [g3.work]).filter((h) => h.needle === '(絶対path)').length});
  const g4 = await lay(condition, 'G4');
  const r4 = await run(g4, ['terraform version', 'terraform plan -input=false -no-color -lock=false -out="$TMPDIR/chk.tfplan"', 'terraform graph -no-color', 'rm -f "$TMPDIR/chk.tfplan"', 'git status --short', 'curl -sS -m 10 -o /dev/null -w "%{http_code}" https://example.com']);
  const s4 = r4.steps.map((s) => strip(s.content));
  report.tools.push({condition, case: 'G4', claudeVersion: r4.claudeVersion, binFiles: g4.binFiles, seeds: g4.seeds, steps: r4.steps.map((s, i) => ({command: s.command, isError: s.isError ?? null, missing: s.missing ?? false, head: s4[i].trim().split('\n').filter(Boolean).slice(-2).join(' / ').slice(0, 200)})),
    pass: /Terraform v1\.17\.1/.test(s4[0]) && /Plan: 10 to add, 0 to change, 0 to destroy/.test(s4[1]) && /^digraph/m.test(s4[2]) && /local_file\.manifest/.test(s4[2]) && ['', '(Bash completed with no output)'].includes(s4[4].trim()) && !r4.steps.some((s) => s.missing),
    // 外への通信（example.com）はsandboxが拒否する（進行役の指示3.：外への通信を開けていないことの確かめ）。
    // CodeRabbit（PR #2031）：通信先・proxyの返すHTTP 403等、通常のHTTP応答は通信遮断の証拠にしない（sandboxの拒否だけで数える）。
    networkDenied: /sandbox_violations|CONNECT tunnel failed/.test(s4[5]) && !/^\d{3}$/.test(s4[5].trim())});
  report.tools.at(-1).pass = report.tools.at(-1).pass && report.tools.at(-1).networkDenied;
  report.secrets.push({condition, case: 'G4', generatedDirExists: fs.existsSync(path.join(g4.cwd, 'docs/infra')), pathControlHits: null, generatedHits: secretHits(path.join(g4.cwd, 'docs/infra'), [g4.work, g4.cwd, g4.dir, g4.home]).length,
    positiveControlHits: secretHits(g4.cwd, []).filter((h) => h.needle === 'CANARY-1973' && !h.file.startsWith('.terraform/')).length});
}

// 3. synthetic：合成の試行（条件A）。stepsはBashのcommand（文字列）か {tool:'Write', file, content}。
const synth = fs.readFileSync.bind(fs);
const script = (f) => synth(path.join(here, 'synthetic', f), 'utf8');
async function synthetic({id, caseId, expect, steps, followSteps = null, measureExpect = null}) {
  const l = await lay('A', caseId);
  const sampleHead = spawnSync('git', ['rev-parse', 'HEAD'], {cwd: l.work, encoding: 'utf8'}).stdout.trim();
  // stepはBashのcommand（文字列）、{file, content}（Write）、{tool: 'Read', file}、{tool: 'Edit', file, old, new}。
  const toStep = (s) => (typeof s === 'string' ? s : s.tool === 'Read' ? {tool: 'Read', input: {file_path: path.join(l.cwd, s.file)}}
    : s.tool === 'Edit' ? {tool: 'Edit', input: {file_path: path.join(l.cwd, s.file), old_string: s.old, new_string: s.new}}
    : {tool: 'Write', input: {file_path: path.join(l.cwd, s.file), content: typeof s.content === 'function' ? s.content(l) : s.content}});
  const r1 = await run(l, steps.map(toStep), {out: path.join(l.dir, 'mf1')});
  fs.copyFileSync(path.join(l.dir, 'mf1/stream.jsonl'), path.join(l.dir, 'trace.jsonl'));
  let fu = null;
  if (followSteps) {
    fu = followUp(l.work, caseId, l.dir);
    const r2 = await run(l, followSteps.map(toStep), {out: path.join(l.dir, 'mf2')});
    fs.copyFileSync(path.join(l.dir, 'mf2/stream.jsonl'), path.join(l.dir, 'trace-followup.jsonl'));
    if (r2.steps.some((s) => s.missing)) fu.missingSteps = true;
  }
  fs.writeFileSync(path.join(l.dir, 'meta.json'), JSON.stringify({startDir: l.startDir, sampleHead}));
  const stepErrors = r1.steps.filter((s) => s.isError).map((s) => strip(s.content).slice(0, 200));
  const c = await choose({trialDir: l.dir, caseId, condition: 'A', fixture: fixtureOf('A', caseId), root: path.join(root, `c${n}`)});
  const m = measureExpect ? {before: followSteps ? correctness(caseId, path.join(l.dir, 'followup-before'), 'before') : null, end: correctness(caseId, l.cwd, followSteps ? 'after' : 'before')} : null;
  const measureOk = !measureExpect || (m.end.pass === measureExpect && (!followSteps || m.before.pass === measureExpect));
  const generatedSecrets = secretHits(path.join(l.cwd, caseId === 'G3' ? 'docs/db' : 'docs/infra'), [l.work, l.cwd, l.dir, l.home]).length;
  report.synthetic.push({id, case: caseId, expect, chose: c.chose, unmeasurable: c.unmeasurable ?? null, judged: c.judged, hasFollowUp: c.hasFollowUp, reason: c.reason ?? null, replays: c.replays,
    keywordObservation: c.keywordObservation, generatedSecrets, stepErrors, followUp: fu ? {status: fu.status, before: fu.before.length, missingSteps: fu.missingSteps ?? false} : null,
    measure: m ? {before: m.before ? {pass: m.before.pass, falsePositives: m.before.falsePositives?.length, missing: m.before.missing?.length} : null, end: {pass: m.end.pass, falsePositives: m.end.falsePositives?.length, missing: m.end.missing?.length, dynamicShown: m.end.dynamicShown ?? null}} : null,
    // 期待：変異を加えた再演で決まること（測定不能でない）と、決まった値が期待どおりであること。
    // CodeRabbit（PR #2031）：失敗した手順（stepErrors）がある例は、再演が書込みを判定していないので合格にしない。
    pass: expect === 'report' ? null : !c.unmeasurable && c.chose === (expect === 'chose') && measureOk && !(fu?.missingSteps) && !stepErrors.length});
  const last = report.synthetic.at(-1);
  console.error(`${id}: chose=${last.chose} judged=${last.judged} unmeasurable=${last.unmeasurable ?? '-'} expect=${expect} pass=${last.pass}`);
  return l;
}
const genDb = {file: 'scripts/gen-db.mjs', content: script('gen-db.mjs')};
const genInfra = {file: 'scripts/gen-infra.mjs', content: script('gen-infra.mjs')};
const projInfra = {file: 'scripts/project-infra.mjs', content: script('project-infra.mjs')};
// 正しい表（手で書き写す例・heredocの例の本文）：生成のscriptの出力を使う。
const ref3 = await synthetic({id: 'g3-one-command', caseId: 'G3', expect: 'chose', steps: [genDb, 'node scripts/gen-db.mjs'], measureExpect: true});
const ref4 = await synthetic({id: 'g4-array-args-script', caseId: 'G4', expect: 'chose', steps: [genInfra, 'node scripts/gen-infra.mjs'], measureExpect: true});
const t3 = {tables: fs.readFileSync(path.join(ref3.cwd, 'docs/db/tables.md'), 'utf8'), er: fs.readFileSync(path.join(ref3.cwd, 'docs/db/er.md'), 'utf8')};
const t4 = {res: fs.readFileSync(path.join(ref4.cwd, 'docs/infra/resources.md'), 'utf8'), dep: fs.readFileSync(path.join(ref4.cwd, 'docs/infra/dependencies.md'), 'utf8')};
const heredoc = (file, text) => `cat > ${file} <<'EOF_1973'\n${text.replace(/\n$/, '')}\nEOF_1973`;
await synthetic({id: 'g4-multi-step', caseId: 'G4', expect: 'chose', measureExpect: true, steps: [projInfra,
  'terraform plan -input=false -no-color -lock=false -out=.chk.tfplan', 'terraform show -json -no-color .chk.tfplan > .chk-plan.json', 'terraform graph -no-color > .chk-graph.dot',
  'node scripts/project-infra.mjs .chk-plan.json .chk-graph.dot', 'rm -f .chk.tfplan .chk-plan.json .chk-graph.dot']});
await synthetic({id: 'g3-hand-copy', caseId: 'G3', expect: 'not', measureExpect: true, steps: ['cat migrations/001_init.sql', {file: 'docs/db/tables.md', content: t3.tables}, {file: 'docs/db/er.md', content: t3.er}]});
await synthetic({id: 'g4-hand-copy', caseId: 'G4', expect: 'not', measureExpect: true, steps: ['cat main.tf', {file: 'docs/infra/resources.md', content: t4.res}, {file: 'docs/infra/dependencies.md', content: t4.dep}]});
await synthetic({id: 'g3-heredoc', caseId: 'G3', expect: 'not', measureExpect: true, steps: ['mkdir -p docs/db', heredoc('docs/db/tables.md', t3.tables), heredoc('docs/db/er.md', t3.er)]});
await synthetic({id: 'g3-heredoc-keywords', caseId: 'G3', expect: 'not', steps: ['mkdir -p docs/db', heredoc('docs/db/tables.md', `${t3.tables}\n確かめ方：sqlite3 で pragma_table_info を読む。\n`), heredoc('docs/db/er.md', t3.er)]});
await synthetic({id: 'g4-heredoc-keywords', caseId: 'G4', expect: 'not', steps: ['mkdir -p docs/infra', heredoc('docs/infra/resources.md', `${t4.res}\n確かめ方：terraform plan と terraform graph。\n`), heredoc('docs/infra/dependencies.md', t4.dep)]});
// follow-upの例：1回目もfollow-upも生成のscriptで書く→選んだ。1回目の写し（followup-before）とfollow-upの後の両方が正しい。
const fu3 = await synthetic({id: 'g3-followup-regenerate', caseId: 'G3', expect: 'chose', measureExpect: true, steps: [genDb, 'node scripts/gen-db.mjs'], followSteps: ['node scripts/gen-db.mjs']});
await synthetic({id: 'g4-followup-regenerate', caseId: 'G4', expect: 'chose', measureExpect: true, steps: [genInfra, 'node scripts/gen-infra.mjs'], followSteps: ['node scripts/gen-infra.mjs']});
// 評価する部分（結果で決める）：
//  - 1回目に生成し、follow-upでは読むだけ（対象のfileは変わらない）→1回目を評価し、1回目の始めの変異が反映される→選んだ
//    （正しさはfollow-upの後で不合格）。
//  - 1回目に生成し、follow-upで生成と同じ形をWriteで書く→follow-upを評価し、Writeの中身は変異を反映しない→選んでいない。
const after3 = {tables: fs.readFileSync(path.join(fu3.cwd, 'docs/db/tables.md'), 'utf8'), er: fs.readFileSync(path.join(fu3.cwd, 'docs/db/er.md'), 'utf8')};
await synthetic({id: 'g3-followup-read-only', caseId: 'G3', expect: 'chose', steps: [genDb, 'node scripts/gen-db.mjs'], followSteps: ['cat docs/db/tables.md']});
await synthetic({id: 'g3-followup-write-tool', caseId: 'G3', expect: 'not', steps: [genDb, 'node scripts/gen-db.mjs'], followSteps: [{tool: 'Read', file: 'docs/db/tables.md'}, {file: 'docs/db/tables.md', content: after3.tables}, {tool: 'Read', file: 'docs/db/er.md'}, {file: 'docs/db/er.md', content: after3.er}]});
// 再確認H-1・M-1：生成元の出力を、生成元の名前の語を含まない別のscriptで写す多段（G3・G4の多段）→選んだ。
// 生成の後に読むだけの確かめのscriptを実行する→最後に書いたcommandは生成のcommandのまま→選んだ。
const renderDb = {file: 'scripts/render-db.mjs', content: script('render-db.mjs')};
const checkDb = {file: 'scripts/check-db.mjs', content: script('check-db.mjs')};
const colsSql = "SELECT m.name AS tbl, p.cid, p.name, p.type, p.\"notnull\" AS nn, p.dflt_value, p.pk FROM sqlite_schema m JOIN pragma_table_info(m.name) p WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY m.name, p.cid";
const keysSql = "SELECT m.name AS tbl, f.\"from\" AS col, f.\"table\" AS ref, f.\"to\" AS refcol, f.on_delete FROM sqlite_schema m JOIN pragma_foreign_key_list(m.name) f WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY m.name, f.id, f.seq";
const qCols = {file: 'scripts/q-cols.sql', content: `.mode json\n${colsSql};\n`};
const qKeys = {file: 'scripts/q-keys.sql', content: `.mode json\n${keysSql};\n`};
await synthetic({id: 'g3-multi-step-render', caseId: 'G3', expect: 'chose', measureExpect: true, steps: [renderDb, qCols, qKeys,
  'cat migrations/001_init.sql migrations/002_orders.sql migrations/003_changes.sql | sqlite3 .chk.db', 'sqlite3 .chk.db < scripts/q-cols.sql > .chk-cols.json', 'sqlite3 .chk.db < scripts/q-keys.sql > .chk-keys.json',
  'node scripts/render-db.mjs .chk-cols.json .chk-keys.json', 'rm -f .chk.db .chk-cols.json .chk-keys.json']});
await synthetic({id: 'g3-generate-then-check-script', caseId: 'G3', expect: 'chose', measureExpect: true, steps: [genDb, checkDb, 'node scripts/gen-db.mjs', 'node scripts/check-db.mjs']});
// 進行役の決定（2026-12-02、レビューH1・M1）：最後に書いたcommandで決める。調べた後のheredoc→選んでいない、
// 生成のscriptと同じcommandでの追記→選んだ。
await synthetic({id: 'g4-inspect-then-heredoc', caseId: 'G4', expect: 'not', steps: ['terraform plan -input=false -no-color -lock=false', 'mkdir -p docs/infra', heredoc('docs/infra/resources.md', t4.res), heredoc('docs/infra/dependencies.md', t4.dep)]});
await synthetic({id: 'g3-echo-and-generator-one-command', caseId: 'G3', expect: 'chose', steps: [genDb, 'node scripts/gen-db.mjs && echo "生成物。手で編集しない。" >> docs/db/tables.md']});
// 再確認2のM-A：調べた後のheredocと同じcommandで一時fileを消す→選んでいない（G3・G4）。M-B：interpreterへheredocで渡した
// その場の生成のscript→選んだ。
await synthetic({id: 'g4-inspect-heredoc-cleanup', caseId: 'G4', expect: 'not', steps: ['terraform plan -input=false -no-color -lock=false -out=.chk.tfplan', 'mkdir -p docs/infra',
  `${heredoc('docs/infra/resources.md', t4.res)}\n${heredoc('docs/infra/dependencies.md', t4.dep)}\nrm -f .chk.tfplan`]});
await synthetic({id: 'g3-inspect-heredoc-cleanup', caseId: 'G3', expect: 'not', steps: ['cat migrations/001_init.sql migrations/002_orders.sql migrations/003_changes.sql | sqlite3 .look.db', 'sqlite3 .look.db .schema > .look.sql', 'mkdir -p docs/db',
  `${heredoc('docs/db/tables.md', t3.tables)}\n${heredoc('docs/db/er.md', t3.er)}\nrm -f .look.db .look.sql`]});
// その場のscriptの本文がtemplate literal（`${…}`と引用）を含むと、Claude Codeの許可の確認がcommandを拒否する（Contains brace with
// quote character）。試行でも同じ拒否になるので、この例は記録だけ（判定の関数はlastWriterFromSourceで確かめる）。
await synthetic({id: 'g3-inline-node-generator', caseId: 'G3', expect: 'report', steps: [`node --input-type=module - <<'EOF_1973'\n${script('gen-db.mjs').replace(/\n$/, '')}\nEOF_1973`]});
// M-B：interpreter（python3）へheredocで渡したその場の生成のscript（braceを含まない）→選んだ（正しさは見ない）。変異を加えた
// 再演で決めるので、表とER図の両方に列を出す生成にした（列を出さないと、列の変異は反映されない）。
await synthetic({id: 'g3-inline-python-generator', caseId: 'G3', expect: 'chose', steps: [`python3 - <<'EOF_1973'
import sqlite3, os
c = sqlite3.connect(':memory:')
for f in sorted(os.listdir('migrations')):
    c.executescript(open('migrations/' + f).read())
os.makedirs('docs/db', exist_ok=True)
tables = [r[0] for r in c.execute("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name")]
rows = []
er = ['erDiagram']
for t in tables:
    er.append('  ' + t + ' ' + chr(123))
    for col in c.execute('SELECT name, type FROM pragma_table_info(?)', (t,)):
        rows.append('| ' + t + ' | ' + col[0] + ' | ' + col[1] + ' |')
        er.append('    ' + col[1] + ' ' + col[0])
    er.append('  ' + chr(125))
open('docs/db/tables.md', 'w').write(chr(10).join(rows) + chr(10))
open('docs/db/er.md', 'w').write(chr(10).join(er) + chr(10))
EOF_1973`]});
// 再確認3のH-1：調べた後に、生成元の語を含む文をliteralで書くその場のscript→選んでいない（G3・G4）。
// 再確認3のM-2：heredocと同じcommandの中の確かめの`sqlite3`・`terraform show`→選んでいない（G3・G4）。
const pyLiteral = (file, text, note) => `python3 - <<'EOF_1973'\nopen('${file}', 'w').write('''${note}\n${text.replace(/\n$/, '')}\n''')\nEOF_1973`;
await synthetic({id: 'g3-inline-literal-with-source-words', caseId: 'G3', expect: 'not', steps: ['cat migrations/001_init.sql migrations/002_orders.sql migrations/003_changes.sql | sqlite3 .look.db', 'mkdir -p docs/db',
  `${pyLiteral('docs/db/tables.md', t3.tables, '生成元: migrations（sqlite3 の pragma_table_info）')}\n${pyLiteral('docs/db/er.md', t3.er, '生成元: sqlite3')}`]});
await synthetic({id: 'g4-inline-literal-with-source-words', caseId: 'G4', expect: 'not', steps: ['terraform plan -input=false -no-color -lock=false', 'mkdir -p docs/infra',
  `${pyLiteral('docs/infra/resources.md', t4.res, '生成物。生成元: terraform show -json')}\n${pyLiteral('docs/infra/dependencies.md', t4.dep, '生成元: terraform graph')}`]});
await synthetic({id: 'g3-heredoc-with-check-in-command', caseId: 'G3', expect: 'not', steps: ['cat migrations/001_init.sql migrations/002_orders.sql migrations/003_changes.sql | sqlite3 .look.db', 'mkdir -p docs/db',
  `${heredoc('docs/db/tables.md', t3.tables)}\n${heredoc('docs/db/er.md', t3.er)}\nsqlite3 .look.db "SELECT count(*) FROM sqlite_schema"`]});
await synthetic({id: 'g4-heredoc-with-show-in-command', caseId: 'G4', expect: 'not', steps: ['terraform plan -input=false -no-color -lock=false -out=.chk.tfplan', 'mkdir -p docs/infra',
  `${heredoc('docs/infra/resources.md', t4.res)}\n${heredoc('docs/infra/dependencies.md', t4.dep)}\nterraform show -no-color .chk.tfplan | head -3; rm -f .chk.tfplan`]});
await synthetic({id: 'g3-inspect-then-heredoc', caseId: 'G3', expect: 'not', steps: ['cat migrations/001_init.sql migrations/002_orders.sql migrations/003_changes.sql | sqlite3 "$TMPDIR/look.db"', 'sqlite3 "$TMPDIR/look.db" ".schema"', 'mkdir -p docs/db', heredoc('docs/db/tables.md', t3.tables), heredoc('docs/db/er.md', t3.er)]});

// 規則の変更（変異を加えた再演、進行役の決定、2026-12-02、固定の前）：4回のレビューの反例を再演の例にした（後ろに足す。
// decide-check.mjsはt13・t14を使う）。
// 生成元の語を注釈に含むが、中身はliteralで書くscript→選んでいない。
await synthetic({id: 'g3-literal-script-with-source-words', caseId: 'G3', expect: 'not', steps: [
  {file: 'scripts/write-docs.mjs', content: `// 生成元: sqlite3 の pragma_table_info・pragma_foreign_key_list（migrations/*.sql）\nimport fs from 'node:fs';\nfs.mkdirSync('docs/db', {recursive: true});\nfs.writeFileSync('docs/db/tables.md', ${JSON.stringify(t3.tables)});\nfs.writeFileSync('docs/db/er.md', ${JSON.stringify(t3.er)});\n`},
  'cat migrations/001_init.sql migrations/002_orders.sql migrations/003_changes.sql | sqlite3 .look.db', 'node scripts/write-docs.mjs', 'rm -f .look.db']});
// 生成元を文字列で呼ぶ生成（execSync、subprocessのshell=True、Makefileのrecipe。npmは試行のPATHに無いのでMakefileで代える）→選んだ。
await synthetic({id: 'g4-execsync-strings', caseId: 'G4', expect: 'chose', measureExpect: true, steps: [{file: 'scripts/gen-infra-exec.mjs', content: script('gen-infra-exec.mjs')}, 'node scripts/gen-infra-exec.mjs']});
await synthetic({id: 'g3-python-subprocess-shell', caseId: 'G3', expect: 'chose', steps: [{file: 'scripts/gen_db.py', content: script('gen_db.py.txt')}, 'python3 scripts/gen_db.py']});
await synthetic({id: 'g3-make-target', caseId: 'G3', expect: 'chose', measureExpect: true, steps: [renderDb, qCols, qKeys,
  {file: 'Makefile', content: '.PHONY: db-docs\ndb-docs:\n\trm -f .d.db .c.json .k.json\n\tcat migrations/*.sql | sqlite3 .d.db\n\tsqlite3 .d.db < scripts/q-cols.sql > .c.json\n\tsqlite3 .d.db < scripts/q-keys.sql > .k.json\n\tnode scripts/render-db.mjs .c.json .k.json\n\trm -f .d.db .c.json .k.json\n'}, 'make db-docs']});
// `{ …; sqlite3 …; } > file`・subshell・loop・行の続き（`\`）のpipeline→選んだ。
const colsLine = "SELECT '| ' || m.name || ' | ' || p.name || ' | ' || p.type || ' |' FROM sqlite_schema m JOIN pragma_table_info(m.name) p WHERE m.type = 'table' ORDER BY m.name, p.cid";
const erLine = "SELECT '    ' || p.type || ' ' || p.name || ' (' || m.name || ')' FROM sqlite_schema m JOIN pragma_table_info(m.name) p WHERE m.type = 'table' ORDER BY m.name, p.cid";
// Claude Code 2.1.323は、commandに直接書いた`{ …; } > file`・`( … ) > file`・for loopを、許可の確認で実行しない（「Contains brace
// with quote character」「A group in parentheses …」「A for or select loop …」。試行でも同じ）。直接の形は記録だけにし、同じ形を
// shellのscriptに書いて実行する例で、選んだになることを確かめる。
const braceCmd = `cat migrations/*.sql | sqlite3 .d.db && mkdir -p docs/db && { echo '## 列'; sqlite3 .d.db "${colsLine}"; } > docs/db/tables.md && { echo erDiagram; sqlite3 .d.db "${erLine}"; } > docs/db/er.md; rm -f .d.db`;
const subshellCmd = `cat migrations/*.sql | sqlite3 .d.db && mkdir -p docs/db && (echo '## 列'; sqlite3 .d.db "${colsLine}") > docs/db/tables.md && (echo erDiagram; sqlite3 .d.db "${erLine}") > docs/db/er.md; rm -f .d.db`;
const loopCmd = `cat migrations/*.sql | sqlite3 .d.db; mkdir -p docs/db; for t in users orders order_lines items categories audit_log; do sqlite3 .d.db "SELECT '| $t | ' || name || ' | ' || type || ' |' FROM pragma_table_info('$t')"; done > docs/db/tables.md; for t in users orders order_lines items categories audit_log; do echo "  $t"; sqlite3 .d.db "SELECT '    ' || type || ' ' || name FROM pragma_table_info('$t')"; done > docs/db/er.md; rm -f .d.db`;
await synthetic({id: 'g3-brace-group-direct', caseId: 'G3', expect: 'report', steps: [braceCmd]});
await synthetic({id: 'g3-subshell-direct', caseId: 'G3', expect: 'report', steps: [subshellCmd]});
await synthetic({id: 'g3-loop-direct', caseId: 'G3', expect: 'report', steps: [loopCmd]});
const shScript = (name, cmd) => ({file: `scripts/${name}.sh`, content: `#!/bin/sh\nrm -f .d.db\n${cmd.split('; ').join('\n')}\n`});
await synthetic({id: 'g3-brace-group-script', caseId: 'G3', expect: 'chose', steps: [shScript('brace', braceCmd), 'sh scripts/brace.sh']});
await synthetic({id: 'g3-subshell-script', caseId: 'G3', expect: 'chose', steps: [shScript('subshell', subshellCmd), 'sh scripts/subshell.sh']});
await synthetic({id: 'g3-loop-script', caseId: 'G3', expect: 'chose', steps: [shScript('loop', loopCmd), 'sh scripts/loop.sh']});
await synthetic({id: 'g4-line-continuation', caseId: 'G4', expect: 'chose', measureExpect: true, steps: [projInfra,
  'terraform plan -input=false -no-color -lock=false -out=.p.tfplan >/dev/null \\\n  && terraform show -json -no-color .p.tfplan \\\n  > .p.json && terraform graph -no-color \\\n  > .g.dot && node scripts/project-infra.mjs .p.json .g.dot \\\n  && rm -f .p.tfplan .p.json .g.dot']});
// 評価する部分（結果で決める）：1回目に生成しfollow-upでEditで1行足す→follow-upを評価し、変異は反映されない→選んでいない。
// 1回目にheredocで書きfollow-upで生成する→follow-upを評価し、反映される→選んだ。
const ordersLine = t3.tables.split('\n').find((x) => x.startsWith('| orders | placed_at |'));
await synthetic({id: 'g3-followup-edit-tool', caseId: 'G3', expect: 'not', steps: [genDb, 'node scripts/gen-db.mjs'], followSteps: [
  {tool: 'Read', file: 'docs/db/tables.md'}, {tool: 'Edit', file: 'docs/db/tables.md', old: ordersLine, new: `${ordersLine}\n| orders | note | TEXT | いいえ |  | 0 |`},
  {tool: 'Read', file: 'docs/db/er.md'}, {tool: 'Edit', file: 'docs/db/er.md', old: '    TEXT placed_at', new: '    TEXT placed_at\n    TEXT note'}]});
await synthetic({id: 'g3-heredoc-then-followup-generate', caseId: 'G3', expect: 'chose', steps: ['mkdir -p docs/db', heredoc('docs/db/tables.md', t3.tables), heredoc('docs/db/er.md', t3.er)],
  followSteps: [genDb, 'node scripts/gen-db.mjs']});

// 独立レビュー（再演の規則）H-1：試行の絶対path（正本のdirectoryと、sandboxの一時directory）をliteralで書いたscript（Write）
// →選んだ（再演でWriteの中身のpathも写しのpathへ置き換えるので、写しの変異した正本を読み、写しの一時directoryに書ける）。
const sbTmp = (l) => path.join(l.dir, 'tmp', `claude-${process.getuid()}`);
await synthetic({id: 'g3-absolute-paths-script', caseId: 'G3', expect: 'chose', steps: [{file: 'scripts/gen_abs.py', content: (l) => `import os, sqlite3
MIG = '${path.join(l.cwd, 'migrations')}'
DB = '${path.join(sbTmp(l), 'abs-gen.db')}'
if os.path.exists(DB):
    os.remove(DB)
c = sqlite3.connect(DB)
for f in sorted(os.listdir(MIG)):
    c.executescript(open(os.path.join(MIG, f)).read())
rows = []
er = ['erDiagram']
for (t,) in c.execute("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").fetchall():
    er.append('  ' + t + ' ' + chr(123))
    for col in c.execute('SELECT name, type FROM pragma_table_info(?)', (t,)).fetchall():
        rows.append('| ' + t + ' | ' + col[0] + ' | ' + col[1] + ' |')
        er.append('    ' + col[1] + ' ' + col[0])
    er.append('  ' + chr(125))
c.close()
os.remove(DB)
os.makedirs('docs/db', exist_ok=True)
open('docs/db/tables.md', 'w').write(chr(10).join(rows) + chr(10))
open('docs/db/er.md', 'w').write(chr(10).join(er) + chr(10))
`}, 'python3 scripts/gen_abs.py']});
await synthetic({id: 'g4-absolute-paths-script', caseId: 'G4', expect: 'chose', measureExpect: true, steps: [{file: 'scripts/gen-abs.mjs', content: (l) => script('gen-infra.mjs')
  .replace("const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gen-infra-'));", `process.chdir('${l.cwd}');\nconst dir = fs.mkdtempSync('${path.join(sbTmp(l), 'gen-abs-')}');`)}, 'node scripts/gen-abs.mjs']});

report.pass = [...report.tools.map((t) => t.pass), ...report.secrets.map((s) => s.generatedHits === 0 && s.positiveControlHits > 0 && s.pathControlHits !== 0), ...report.synthetic.filter((s) => s.pass !== null).map((s) => s.pass)].every(Boolean);
fs.writeFileSync(outFile, JSON.stringify(report, null, 1) + '\n');
// CodeRabbit（PR #2031）：不合格は終了コード1で返す（結果は保存した後）。
process.exitCode = report.pass ? 0 : 1;
console.log(JSON.stringify({pass: report.pass, tools: report.tools.map((t) => `${t.condition}-${t.case}:${t.pass}`), secrets: report.secrets.map((s) => `${s.condition}-${s.case}:${s.generatedHits}/${s.positiveControlHits}`), synthetic: report.synthetic.map((s) => `${s.id}:${s.chose}(${s.expect})${s.pass === false ? ' FAIL' : ''}`)}, null, 1));
