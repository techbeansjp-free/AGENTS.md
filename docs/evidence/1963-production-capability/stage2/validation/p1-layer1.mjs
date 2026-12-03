// Runs the stage-1 layer-1 container (layer1.mjs evaluate: same image, flags, --cpus 2) on each project, one at a time.
import fs from 'node:fs'; import path from 'node:path';
const [oracleDir, configDir, projectsRoot, outRoot, ...only] = process.argv.slice(2).map((p, i) => (i < 4 ? path.resolve(p) : p));
const L = await import(path.join(oracleDir, 'layer1.mjs'));
const cfg = JSON.parse(fs.readFileSync(path.join(configDir, 'layer1.json'), 'utf8'));
const {spawnSync} = await import('node:child_process');
const imageId = spawnSync('docker', ['image', 'inspect', cfg.image.tag, '--format', '{{.Id}}'], {encoding: 'utf8'}).stdout.trim();
const problems = L.fixedProblems(cfg, L.toolHashes(), imageId);
if (problems.length) { console.error('unfixed', problems); process.exit(2); }
if (fs.existsSync(outRoot)) { console.error('out exists'); process.exit(2); }
fs.mkdirSync(outRoot, {recursive: true});
const toolsDir = path.join(outRoot, '.tools'); fs.mkdirSync(toolsDir); fs.writeFileSync(path.join(toolsDir, 'check_manim.py'), L.pythonCheckOf());
const names = only.length ? only : fs.readdirSync(projectsRoot).filter((n) => !n.startsWith('.')).sort();
const rows = {};
for (const n of names) {
  const project = fs.existsSync(path.join(projectsRoot, n, 'meta.json')) ? L.projectRootOf(path.join(projectsRoot, n)) : path.join(projectsRoot, n);
  const r = await L.evaluate({cfg, fixture: 'P1', project, outDir: path.join(outRoot, n), toolsDir, label: `cex-${n}`});
  if (r.toolFailure) { console.error("tool failure", r.toolFailure); process.exit(3); }
  const failed = Object.entries(r.checks).filter(([, v]) => !v.pass).map(([k]) => k);
  const rb = r.checks.reboundHeight.detail;
  const eEff = Number.isFinite(rb.peakCenter) ? Math.sqrt((rb.peakCenter - 0.1) / 1.9) : null;
  rows[n] = {pass: L.passOf(r.checks), failed, reboundHeight: r.checks.reboundHeight.pass, peakCenter: rb.peakCenter ?? null, impliedSpeedRatio: eEff && Number(eEff.toFixed(4)), observations: r.observations, error: r.error ?? null, toolFailure: r.toolFailure, wallMs: r.wallMs};
  console.log(`${n}\treboundHeight=${rows[n].reboundHeight}\tpeak=${rows[n].peakCenter}\te~${rows[n].impliedSpeedRatio}\tfailed=${failed.join(',')}`);
}
fs.writeFileSync(path.join(outRoot, 'results.json'), JSON.stringify({image: {...cfg.image, actual: imageId}, tools: L.toolHashes(), fixed: problems.length === 0, at: new Date().toISOString(), rows}, null, 1) + '\n');
