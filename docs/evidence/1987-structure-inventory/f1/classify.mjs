#!/usr/bin/env node
// #1987 F1: classification.jsonの分類を規範文の単位（split-sentences.mjs）に当て、割合とbyteを集計する（読取り専用）。
// 使い方（repoの根で）: node docs/evidence/1987-structure-inventory/f1/classify.mjs [--json]
// 分類の時点から節の単位数・byteが変わっていれば失敗する（分類を見直す必要がある）。
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {unitsOf} from './split-sentences.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const X = ['x3', 'x4', 'x5', 'x9'];
const pct = (a, b) => Math.round((1000 * a) / b) / 10;

export function classify(spec, read) {
  const sections = spec.sections.map((s) => {
    const {sectionBytes, units} = unitsOf(read(s.file), s.heading);
    if (units.length !== s.units || sectionBytes !== s.sectionBytes) throw Error(`${s.file} ${s.heading}: ${units.length} units / ${sectionBytes} B, classified ${s.units} / ${s.sectionBytes} B`);
    const ids = s.rows.map(([id]) => id);
    if (new Set(ids).size !== ids.length || ids.some((id) => !Number.isInteger(id) || id < 1 || id > units.length)) throw Error(`${s.file} ${s.heading}: duplicate or out-of-range unit id`);
    const rows = s.rows.map(([id, cls, flags, note, sha]) => {
      // The text of each unit is pinned by its sha256 prefix: an edit of the same length is caught too.
      if (sha !== units[id - 1].sha) throw Error(`${s.file} ${s.heading}: unit ${id} changed (sha ${units[id - 1].sha}, classified ${sha})`);
      return {...units[id - 1], cls, flags, note};
    });
    const listed = new Set(rows.map((r) => r.id)), excluded = new Set(s.exclude ?? []);
    for (const u of units) if (!listed.has(u.id) && !excluded.has(u.id)) throw Error(`${s.file} ${s.heading}: unit ${u.id} is not classified`);
    const sum = (f) => rows.filter(f).reduce((a, r) => a + r.bytes, 0), n = (f) => rows.filter(f).length;
    const machine = (r) => r.cls === 'M' || r.cls === 'E', liberal = (r) => machine(r) || r.flags.includes('mixed');
    const locked = (r) => r.flags.includes('core') || r.flags.some((f) => X.includes(f));
    return {
      file: s.file, heading: s.heading, primary: s.primary, sectionBytes, units: rows.length, unitBytes: sum(() => true), excludedUnits: [...excluded],
      M: n((r) => r.cls === 'M'), E: n((r) => r.cls === 'E'), N: n((r) => r.cls === 'N'), mixed: n((r) => r.flags.includes('mixed')),
      core: n((r) => r.flags.includes('core')), x1887: n((r) => r.flags.some((f) => X.includes(f))), nocli: n((r) => r.flags.includes('nocli')),
      shareCountMOnly: pct(n((r) => r.cls === 'M'), rows.length), shareCountME: pct(n(machine), rows.length), shareBytesME: pct(sum(machine), sum(() => true)),
      shareCountLiberal: pct(n(liberal), rows.length), shareBytesLiberal: pct(sum(liberal), sum(() => true)),
      movable: rows.filter((r) => machine(r) && !locked(r)).map((r) => ({id: r.id, cls: r.cls, bytes: r.bytes})),
      movableBytes: sum((r) => machine(r) && !locked(r)),
      upperBoundBytes: sum(liberal),
      // C2b-style move: every unit without a core or #1887 mark, machine-checkable or not, delivered at the merge only.
      unlockedBytes: sum((r) => !locked(r)),
      unlockedMergeOnlyBytes: sum((r) => !locked(r) && !(s.neededOutsideMerge ?? []).includes(r.id)),
      verbatim1887: rows.filter((r) => r.flags.some((f) => X.includes(f))).map((r) => ({id: r.id, line: r.line, bytes: r.bytes, sha: r.sha, flags: r.flags.filter((f) => X.includes(f))})),
    };
  });
  const all = sections.reduce((a, s) => ({units: a.units + s.units, ME: a.ME + s.M + s.E, M: a.M + s.M}), {units: 0, ME: 0, M: 0});
  return {schema: 'asc-1987-f1-merge-rule-share/v1', base: spec.base, sections, allMergeRelated: {...all, shareCountME: pct(all.ME, all.units), shareCountMOnly: pct(all.M, all.units)}};
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const spec = JSON.parse(readFileSync(path.join(here, 'classification.json'), 'utf8'));
  const out = classify(spec, (f) => readFileSync(f, 'utf8'));
  if (process.argv.includes('--json')) console.log(JSON.stringify(out, null, 1));
  else {
    for (const s of out.sections) console.log(`${s.file} / ${s.heading}: units ${s.units} M ${s.M} E ${s.E} N ${s.N} (mixed ${s.mixed}, core ${s.core}, #1887 ${s.x1887}, nocli ${s.nocli}) | M+E ${s.shareCountME}% of units, ${s.shareBytesME}% of bytes | liberal ${s.shareCountLiberal}% / ${s.shareBytesLiberal}% | movable ${s.movableBytes} B, upper bound ${s.upperBoundBytes} B, unlocked ${s.unlockedBytes} B (merge-only ${s.unlockedMergeOnlyBytes} B)`);
    console.log(`all merge-related: units ${out.allMergeRelated.units}, M+E ${out.allMergeRelated.ME} (${out.allMergeRelated.shareCountME}%), M ${out.allMergeRelated.M} (${out.allMergeRelated.shareCountMOnly}%)`);
  }
}
