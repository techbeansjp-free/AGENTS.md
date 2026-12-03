// #1964 Phase 3: checks the V tool (pill-check.mjs) on Phase 2's hand-made sample pages whose oracle values are known
// (../../1964-evaluator-phase2/samples.mjs, results/calibration.json). No model call. The tool runs as a user would run it
// (node pill-check.mjs <page> --json); with ASC_MEASURE_RELAY set it goes through the relay, else a local browser.
// Usage: node check-tool.mjs <new-dir> --cfg <config dir> [--out <json>]
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {buildSample} from '../phase3.mjs';
import {readCfg} from '../../shared-harness/config.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// [sample, expected iconOffset (the oracle's box), expected textClearance band [min, max] or null]
export const EXPECT = [
  ['r1-target', 0, [9.5, 11]], ['r1-plus4', 4, null], ['r1-minus4', -4, null], ['r1-sub025', 0.25, null],
  ['r1-text', 0, [4, 6]], ['r2-target', 0, null], ['r2-outer', 2, null], ['r3-kept', 4, null], ['r3-centred', 0, null]];

export function checkTool(root, cfgDir) {
  const conds = readCfg('conditions.json', cfgDir), rows = [];
  for (const [name, off, band] of EXPECT) {
    const dir = path.join(root, name);
    buildSample(dir, name, conds);
    const r = spawnSync(process.execPath, [path.join(HERE, 'pill-check.mjs'), path.join(dir, 'index.html'), '--json'], {encoding: 'utf8', timeout: 300000});
    let res = null; try { res = JSON.parse(r.stdout); } catch {}
    const parts = res ? res.map((v) => v.value?.parts?.find((p) => p.iconOffset != null) ?? null) : [];
    const ok = r.status === 0 && parts.length === 2 && parts.every((p) => p && Math.abs(p.iconOffset - off) <= 0.05
      && (!band || (p.textClearance >= band[0] && p.textClearance <= band[1])));
    rows.push({name, expectIconOffset: off, expectTextClearance: band, exit: r.status, stderr: r.stderr.trim().slice(0, 300) || null,
      got: parts.map((p) => (p ? {iconOffset: Number(p.iconOffset.toFixed(3)), textClearance: p.textClearance == null ? null : Number(p.textClearance.toFixed(3)), radii: p.radii, suggestedPaddingLeft: Number(p.suggestedPaddingLeft.toFixed(3))} : null)),
      fonts: res?.[0]?.value?.fonts ?? null, ok});
  }
  return {schema: 'asc-1964-phase3-tool-check/v1', transport: process.env.ASC_MEASURE_RELAY ? 'relay' : 'browser', allOk: rows.every((x) => x.ok), rows};
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const i = process.argv.indexOf('--cfg'), o = process.argv.indexOf('--out'), root = path.resolve(process.argv[2]);
  if (fs.existsSync(root)) throw new Error('the directory must be new');
  const r = checkTool(root, path.resolve(process.argv[i + 1]));
  const text = JSON.stringify(r, null, 1) + '\n';
  if (o > 0) fs.writeFileSync(process.argv[o + 1], text);
  console.log(JSON.stringify({transport: r.transport, allOk: r.allOk, rows: r.rows.map((x) => [x.name, x.ok, x.got.map((g) => g && [g.iconOffset, g.textClearance])])}));
  process.exit(r.allOk ? 0 : 2);
}
