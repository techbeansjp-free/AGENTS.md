// container.mjs runの結果（生）から、公開する小さな要約を作る。
// Usage: node summarize.mjs <out-json> <run-json>...   （<out-json>に要約、標準出力にMarkdownの表）
import fs from 'node:fs';
import path from 'node:path';

const [out, ...files] = process.argv.slice(2);
const violations = (t) => { const m = /(\d+)件の違反/.exec(t ?? ''); return m ? Number(m[1]) : (t ? 0 : null); };
const rows = files.map((f) => {
  const r = JSON.parse(fs.readFileSync(f, 'utf8'));
  const m = r.measure ?? {};
  const s = r.steps ?? {};
  const axeAll = m.axe ? Object.values(m.axe).reduce((a, x) => a + (x.violations ?? []).reduce((b, v) => b + v.nodes, 0), 0) : null;
  const kp = m.keyboardPass;
  return {
    label: r.label, error: r.error ?? null, networkOffDuringBuildAndMeasure: r.networkOff ?? null, lockHosts: r.lockHostsAfter ?? r.lockHosts,
    directDependencies: r.directDependencies, lockPackages: r.lockPackages, nodeModulesMB: r.nodeModulesKB ? Number((r.nodeModulesKB / 1024).toFixed(1)) : null,
    installMs: s.install?.ms ?? null, buildMs: s.build?.ms ?? null, buildOk: s.build ? s.build.code === 0 : null,
    typecheckOk: s.typecheck ? s.typecheck.code === 0 : null, checkOk: s.check ? s.check.code === 0 : null, checkViolations: r.counts ? ['tokens', 'boundaries', 'stylelint', 'rawValues'].reduce((a, k) => a + (typeof r.counts[k] === 'number' ? r.counts[k] : 0), 0) : (s.check ? violations(s.check.tail) : null), counts: r.counts ?? null, imageId: r.imageId ?? null,
    testOk: s.test ? s.test.code === 0 : null,
    jsGzipKB: m.bundle?.jsGzip ? Number((m.bundle.jsGzip / 1024).toFixed(1)) : null, cssGzipKB: m.bundle?.cssGzip ? Number((m.bundle.cssGzip / 1024).toFixed(1)) : null,
    lcpMs: m.performance?.lcpMs ?? null, cls: m.performance?.cls ?? null,
    ssrTheme: m.theme ? Boolean(m.theme.light?.ssrDataTheme && m.theme.dark?.ssrDataTheme && m.theme.backgroundDiffers) : null,
    hydrationErrors: m.theme ? (m.theme.light?.hydrationErrors ?? 0) + (m.theme.dark?.hydrationErrors ?? 0) : null,
    reducedMotionMaxMs: m.reducedMotion?.reduce?.maxTransitionOrAnimationMs ?? null,
    overflowPx: m.japanese ? Math.max(...Object.values(m.japanese).map((j) => Math.max(j.horizontalOverflowPx ?? 0, j.horizontalOverflowAfterLongInputPx ?? 0))) : null,
    keyboard: kp ? `${kp.passed}/${kp.total}` : null, keyboardFailed: kp ? Object.entries(kp).filter(([k, v]) => v === false).map(([k]) => k) : null,
    axeSeriousCritical: m.axeSeriousCritical ?? null, axeViolationNodes: axeAll,
    ariaInvalidCount: m.keyboard?.submitEmpty?.ariaInvalidCount ?? null, focusVisibleMissing: m.keyboard?.tabOrder?.focusVisibleMissing ?? null, focusStyleUnchanged: m.keyboard?.tabOrder?.focusStyleUnchanged ?? null,
  };
});
fs.writeFileSync(out, JSON.stringify({schema: 'asc-1880-measure-summary/v1', sources: files.map((f) => path.basename(f)), rows}, null, 1) + '\n');
const cols = ['label', 'buildOk', 'installMs', 'buildMs', 'lockPackages', 'nodeModulesMB', 'jsGzipKB', 'cssGzipKB', 'lcpMs', 'keyboard', 'axeSeriousCritical', 'checkViolations', 'reducedMotionMaxMs', 'overflowPx', 'ssrTheme', 'hydrationErrors'];
console.log(`| ${cols.join(' | ')} |\n| ${cols.map(() => '---').join(' | ')} |`);
for (const r of rows) console.log(`| ${cols.map((c) => (r[c] === null || r[c] === undefined ? '—' : String(r[c]))).join(' | ')} |`);
