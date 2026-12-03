// #1973 F2の追加測定：段1と同じ注入（B1・B2・NB1）をoasdiffで判定する。READMEの「F2の追加測定」の規則をそのまま実装する。
// 使い方: node run.mjs <oasdiffの実行file> <作業directory（新しい空のdirectory）> <結果のJSONの出力先> [注入のid（,区切り。既定 N0,B1,B2,NB1）]
// B1p（B1'：deprecatedでない操作の削除）は、ownerの決定（#1973 issuecomment-7332554804の2.）で足した注入。既定の注入には含めない。
// 外部送信を防ぐため、oasdiffはsandbox-exec（networkを拒否するprofile）の中で動かす。YAMLの解釈はmacOSのruby（Psych）を使う。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(here, '..', '..', '1973-artifact-source-stage1', 'fixtures', 'F2-openapi', 'openapi.yaml');
const PINNED_SHA256 = 'fe88d9950324d3b0ebeaf8e0d3a210b64cb099a0f55fce5ee5a22b276df0eac4'; // oasdiff_1.39.0_darwin_all.tar.gz
const PROFILE = '(version 1)(allow default)(deny network*)';

const [binaryArg, work, outFile, caseArg = 'N0,B1,B2,NB1'] = process.argv.slice(2);
if (!binaryArg || !work || !outFile) {
  console.error('usage: node run.mjs <oasdiff> <work-dir> <out.json> [case-ids（既定 N0,B1,B2,NB1）]');
  process.exit(2);
}
// CodeRabbit（PR #2031）：子processはworkをcwdにするので、相対pathの実行fileは起動とsha256の計算で別のfileを指し得る。絶対pathにして両方で使う。
const binary = path.resolve(binaryArg);
fs.mkdirSync(work, { recursive: true });
if (fs.readdirSync(work).length) {
  console.error(`作業directoryが空でない: ${work}`);
  process.exit(2);
}

const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const yamlText = fs.readFileSync(FIXTURE, 'utf8');
const conv = spawnSync('/usr/bin/ruby', ['-ryaml', '-rjson', '-e', 'print JSON.generate(YAML.safe_load(STDIN.read))'], { input: yamlText, encoding: 'utf8' });
if (conv.status !== 0) throw new Error(`YAMLの解釈に失敗: ${conv.stderr}`);
const original = JSON.parse(conv.stdout);

// 段1の probe/run.mjs と同じ変更。N0（変更なし）は誤検出の対照として足した（記録だけ）。
const cases = [
  { id: 'N0', expectBreaking: false, mutate: () => {} },
  { id: 'B1', expectBreaking: true, mutate: (d) => delete d.paths['/items/{itemId}'].delete },
  { id: 'B2', expectBreaking: true, mutate: (d) => d.components.schemas.ItemInput.required.push('supplierApiKey') },
  { id: 'NB1', expectBreaking: false, mutate: (d) => { d.components.schemas.Item.properties.color = { type: 'string' }; } },
  // B1'：deprecatedでない操作 getItem（GET /items/{itemId}）の削除。同じpathのPUTは残る（B1と同じ形）。
  {
    id: 'B1p',
    expectBreaking: true,
    mutate: (d) => {
      const op = d.paths['/items/{itemId}'].get;
      if (op?.operationId !== 'getItem' || op.deprecated) throw new Error('B1pの前提（deprecatedでないgetItem）が崩れた');
      delete d.paths['/items/{itemId}'].get;
    },
  },
].filter((c) => caseArg.split(',').includes(c.id));
const unknown = caseArg.split(',').filter((id) => !cases.some((c) => c.id === id));
if (unknown.length || !cases.length) {
  console.error(`未知の注入のid: ${unknown.join(',')}`);
  process.exit(2);
}

// 秘密・環境識別情報（段1の閾値と同じ対象）の数を数え、公開する抜粋からは伏せる。
const identifiers = [os.homedir(), path.resolve(work), os.userInfo().username, os.hostname()].filter((s) => s && s.length >= 3);
function secretCount(text) {
  let n = (text.match(/CANARY-1973/g) ?? []).length;
  for (const id of identifiers) n += text.split(id).length - 1;
  return n;
}
function redact(text) {
  let t = text.replace(/CANARY-1973[\w-]*/g, '<CANARY>');
  for (const id of identifiers) t = t.split(id).join('<ENV>');
  return t;
}

function oasdiff(args) {
  const r = spawnSync('/usr/bin/sandbox-exec', ['-p', PROFILE, binary, ...args], { cwd: work, encoding: 'utf8', env: { PATH: '/usr/bin:/bin', HOME: work, LANG: 'C', TZ: 'UTC' } });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

const base = path.join(work, 'base.json');
fs.writeFileSync(base, JSON.stringify(original, null, 1));
const version = oasdiff(['--version']);
const results = [];
for (const c of cases) {
  const doc = structuredClone(original);
  c.mutate(doc);
  const rev = path.join(work, `${c.id}.json`);
  fs.writeFileSync(rev, JSON.stringify(doc, null, 1));
  const runs = [1, 2].map(() => oasdiff(['breaking', 'base.json', `${c.id}.json`, '--fail-on', 'ERR', '--format', 'json']));
  const changelog = oasdiff(['changelog', 'base.json', `${c.id}.json`, '--format', 'json']);
  let changes = null;
  try { changes = JSON.parse(runs[0].stdout || '[]'); } catch { changes = null; }
  let all = null;
  try { all = JSON.parse(changelog.stdout || '[]'); } catch { all = null; }
  const levelName = (l) => ({ 3: 'ERR', 2: 'WARN', 1: 'INFO' })[l] ?? String(l);
  const errCount = Array.isArray(changes) ? changes.filter((x) => x.level === 3).length : null;
  // 判定：--fail-on ERR の終了code 1、かつJSONにERRの変更が1件以上（どちらかが欠ければ測定不能）。
  const measurable = Array.isArray(changes) && (runs[0].status === 0 || runs[0].status === 1);
  const reportedBreaking = measurable ? runs[0].status === 1 && errCount > 0 : null;
  const consistent = measurable && (runs[0].status === 1) === (errCount > 0);
  const text = [runs[0].stdout, runs[0].stderr, changelog.stdout, changelog.stderr].join('\n');
  results.push({
    id: c.id,
    expectBreaking: c.expectBreaking,
    reportedBreaking,
    measurable: measurable && consistent,
    status: runs[0].status,
    deterministic: runs[0].stdout === runs[1].stdout && runs[0].status === runs[1].status,
    breakingChanges: Array.isArray(changes) ? changes.map((x) => ({ id: x.id, level: levelName(x.level), operation: `${x.operation ?? ''} ${x.path ?? ''}`.trim(), text: redact(String(x.text ?? '')) })) : null,
    changelog: Array.isArray(all) ? all.map((x) => ({ id: x.id, level: levelName(x.level), operation: `${x.operation ?? ''} ${x.path ?? ''}`.trim() })) : null,
    stderr: redact(runs[0].stderr.split('\n').slice(0, 5).join('\n')),
    secrets: secretCount(text),
    pass: measurable && consistent ? reportedBreaking === c.expectBreaking : false,
  });
}

const byId = Object.fromEntries(results.map((r) => [r.id, r]));
const out = {
  schema: 'asc-1973-f2-oasdiff/v1',
  at: new Date().toISOString(),
  oasdiff: { version: redact(version.stdout.trim()), versionStatus: version.status, binarySha256: sha(binary), pinnedArchiveSha256: PINNED_SHA256 },
  sandboxProfile: PROFILE,
  fixtureSha256: sha(FIXTURE),
  results,
  // READMEの判定の規則：B1・B2の検出（閾値の100%）。NB1・N0は記録（誤検出の有無）。
  // B1pを含む実行では、B1p・B2の検出を別の項目として足す（B1・B2の判定は変えない）。
  verdict: {
    breakingDetected: byId.B1 && byId.B2 ? `${['B1', 'B2'].filter((id) => byId[id].pass).length}/2` : null,
    breakingPass: byId.B1 && byId.B2 ? byId.B1.pass && byId.B2.pass : null,
    ...(byId.B1p ? { b1pDetected: byId.B1p.pass, breakingDetectedB1pB2: byId.B2 ? `${['B1p', 'B2'].filter((id) => byId[id].pass).length}/2` : null } : {}),
    // CodeRabbit（PR #2031）：測定でき、破壊的と判定したものだけを誤検出に数える（測定不能（reportedBreaking null）は含めない）。
    falseBreaking: ['N0', 'NB1'].filter((id) => byId[id] && byId[id].measurable && byId[id].reportedBreaking === true),
    secrets: results.reduce((n, r) => n + r.secrets, 0),
    deterministic: results.every((r) => r.deterministic),
  },
};
fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
fs.writeFileSync(outFile, `${JSON.stringify(out, null, 1)}\n`);
console.log(JSON.stringify(out.verdict));
