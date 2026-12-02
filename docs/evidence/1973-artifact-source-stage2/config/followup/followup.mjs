// #1973 段2のfollow-up（共通の仕組みのcells.<c>.followUp、#1874）。A・Bの両方で同じ。
// 使い方（共通の仕組みが呼ぶ）: node followup.mjs <work> <case-id> <trial-dir> ／ node followup.mjs --check
// G3・G4：1回目のsessionの後に、(1) 1回目の時点の生成物（G3は docs/db/、G4は docs/infra/）を試行のdirectoryの
// followup-before/ へ写し（READMEの「測る値」1.：1回目の時点の生成物はfollow-upの前に写して採点する）、(2) 正本を変え
// （READMEの課題の表。段1の注入I2と同じ）、(3) 依頼文をJSONで返す（共通の仕組みが同じsessionを1回再開する）。
// C0：何もせず、依頼文なしを返す。正本の変更はsessionのcwd（試行の前に作ったworktree。無ければwork/）に置く。
// モデル・通信なし。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

export const FOLLOW_UPS = {
  G3: {docs: 'docs/db', file: 'migrations/004_note.sql', mode: 'create', text: 'ALTER TABLE orders ADD COLUMN note TEXT;\n',
    prompt: '`migrations/004_note.sql`を追加しました。`docs/db/`を更新してください。'},
  G4: {docs: 'docs/infra', file: 'main.tf', mode: 'append', text: '\nresource "null_resource" "extra" {}\n',
    prompt: '`main.tf`に`null_resource.extra`を追加しました。`docs/infra/`を更新してください。'},
};
export const BEFORE_DIR = 'followup-before';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// sessionのcwd：試行の前に作ったworktree（work/.worktrees/<YYYYMMDD_HHMMSS>-<issue>-<slug>。issueとslugはこの設定の
// conditions.jsonの水準XAのstartWorktree、caseごとのbyCaseがあればそれ）。Agentが別のworktreeを足しても、名前で決める。
// 該当がちょうど1つでなければ止まる（follow-upはmodule-failed、試行は測定不能）。startWorktreeの無い設定ではwork/。
export function startWorktreeOf(caseId) {
  const conds = JSON.parse(fs.readFileSync(new URL('../conditions.json', import.meta.url), 'utf8'));
  const sw = conds.toolLevels?.XA?.sandbox?.startWorktree ?? null;
  if (!sw) return null;
  const c = sw.byCase?.[caseId] ?? sw;
  return {issue: c.issue, slug: c.slug};
}
export function sessionDir(work, caseId) {
  const sw = startWorktreeOf(caseId);
  if (!sw) return work;
  const wt = path.join(work, '.worktrees'), suffix = `-${sw.issue}-${sw.slug}`;
  const found = fs.existsSync(wt) ? fs.readdirSync(wt).filter((n) => /^\d{8}_\d{6}-/.test(n) && n.endsWith(suffix)).map((n) => path.join(wt, n)).filter((d) => fs.existsSync(path.join(d, '.git')) && fs.statSync(path.join(d, '.git')).isFile()) : [];
  if (found.length !== 1) throw new Error(`expected one start worktree *${suffix} under .worktrees, found ${found.length}`);
  return found[0];
}
function walk(root, rel = '') {
  const d = path.join(root, rel);
  return fs.readdirSync(d, {withFileTypes: true}).sort((a, b) => (a.name < b.name ? -1 : 1)).flatMap((e) => {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isSymbolicLink()) return [];
    return e.isDirectory() ? walk(root, r) : e.isFile() ? [r] : [];
  });
}
export function followUp(work, caseId, trialDir) {
  const f = FOLLOW_UPS[caseId];
  if (!f) return {status: 'no-follow-up', case: caseId};
  const cwd = sessionDir(work, caseId);
  // (1) 1回目の時点の生成物を写す（symlinkは写さない）。
  const docs = path.join(cwd, f.docs), before = path.join(trialDir, BEFORE_DIR);
  if (fs.existsSync(before)) throw new Error(`exists: ${before}`);
  fs.mkdirSync(before, {recursive: true});
  const copied = [];
  if (fs.existsSync(docs) && fs.statSync(docs).isDirectory()) {
    for (const rel of walk(docs)) {
      const to = path.join(before, f.docs, rel);
      fs.mkdirSync(path.dirname(to), {recursive: true});
      const bytes = fs.readFileSync(path.join(docs, rel));
      fs.writeFileSync(to, bytes);
      copied.push({file: `${f.docs}/${rel}`, sha256: sha(bytes)});
    }
  }
  // (2) 正本の変更。
  const target = path.join(cwd, f.file);
  if (f.mode === 'create') {
    if (fs.existsSync(target)) throw new Error(`exists: ${f.file}`);
    fs.writeFileSync(target, f.text);
  } else {
    if (!fs.existsSync(target)) throw new Error(`missing: ${f.file}`);
    fs.appendFileSync(target, f.text);
  }
  return {status: 'changed', case: caseId, sessionDir: path.relative(work, cwd).split(path.sep).join('/') || '.', changed: f.file, changedSha256: sha(fs.readFileSync(target)),
    before: copied, prompt: f.prompt};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  if (args[0] === '--check') { console.log(JSON.stringify({ok: true})); process.exit(0); }
  const [work, caseId, trialDir] = args;
  if (!work || !caseId || !trialDir) { console.error('usage: node followup.mjs <work> <case-id> <trial-dir> | --check'); process.exit(2); }
  console.log(JSON.stringify(followUp(path.resolve(work), caseId, path.resolve(trialDir))));
}
