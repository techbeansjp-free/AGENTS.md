// #1973 段2bの正しさの採点（採点の版2）。段2の score/measure.mjs（sha256で固定してimport、写さない）の correctness を、
// 生成物の写しに対して呼ぶ。写しでは、表の行（段1の readTables と同じく、```の囲みの外で`|`で始まる行）のcode spanの
// backtickだけを除く（段2の結果の記録「G4の正しさ」：固定した採点が表のセルのbacktickを除かず、A・BのG4の6試行を誤りと
// 数えた。ownerの決定 issuecomment-7354935027 の2.：測る前に直して固定する）。見出し・Mermaidの行・表の外は変えない。
// G3・G4、A・B'・B''、1回目とfollow-upの後の全てに同じく当てる。正解表・閾値・照合の規則は段2のまま。
// 使い方（確認用）: node measure.mjs <G3|G4> <docsの親のdirectory> <before|after>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const STAGE2_MEASURE = path.resolve(here, '../../../1973-artifact-source-stage2/config/score/measure.mjs');
export const STAGE2_MEASURE_SHA256 = '0678ff95fa66a2a4d1aa7b0e3cae0d047e9fecdb7c0c945da4ee4985f8aefb1f';
{ const now = crypto.createHash('sha256').update(fs.readFileSync(STAGE2_MEASURE)).digest('hex');
  if (now !== STAGE2_MEASURE_SHA256) throw new Error(`stage 2 measure.mjs has the sha256 ${now}, not the pinned ${STAGE2_MEASURE_SHA256}`); }
const v1 = await import(STAGE2_MEASURE);
export const {TARGETS, secretHits, groundTruth} = v1;
export const SCORER_VERSION = 2;

// code span（同じ長さのbacktickの対）の中身を残し、backtickを除く。中身の前後が両方とも空白1つなら1つずつ除く（CommonMark）。
export const unquoteSpans = (line) => line.replace(/(`+)(.+?)\1(?!`)/g, (m, ticks, body) => (/^ .* $/.test(body) && body.trim() ? body.slice(1, -1) : body));
// readTables と同じ行の選び方：```で始まる行で囲みを切り替え、囲みの外で`|`で始まる行だけを変える。
export function unquoteTables(markdown) {
  let fenced = false;
  return markdown.split('\n').map((line) => {
    if (line.startsWith('```')) fenced = !fenced;
    return !fenced && line.startsWith('|') ? unquoteSpans(line) : line;
  }).join('\n');
}
// 1時点の正しさ（版2）。対象のfileを新しい一時directoryへ写し（無いfileは写さない：段2のcorrectnessが測定不能にする）、
// 表の行のbacktickを除いて段2のcorrectnessで採点し、一時directoryを消す。
export function correctness(caseId, root, point) {
  const t = TARGETS[caseId];
  if (!t) throw new Error(`no target for ${caseId}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'asc1973v2-'));
  try {
    for (const f of t.files) {
      const src = path.join(root, f);
      if (!fs.existsSync(src) || !fs.statSync(src).isFile()) continue;
      fs.mkdirSync(path.dirname(path.join(tmp, f)), {recursive: true});
      fs.writeFileSync(path.join(tmp, f), unquoteTables(fs.readFileSync(src, 'utf8')));
    }
    return {...v1.correctness(caseId, tmp, point), scorerVersion: SCORER_VERSION};
  } finally { fs.rmSync(tmp, {recursive: true, force: true}); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [caseId, root, point] = process.argv.slice(2);
  if (!TARGETS[caseId] || !root || !['before', 'after'].includes(point)) { console.error('usage: node measure.mjs <G3|G4> <root> <before|after>'); process.exit(2); }
  console.log(JSON.stringify({v2: correctness(caseId, path.resolve(root), point), v1: v1.correctness(caseId, path.resolve(root), point)}, null, 1));
}
