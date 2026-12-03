// #1963 stage 1, layer 1 (inside the container asc-1963-prod:1, --network none): runs a trial's module for the fixtures
// P1-P3 (physics) and D1-D3 (Web3D) and writes the observations and the check results to /out/result.json. No model.
// Usage: node check.mjs <fixture> <project dir (read-only)> <out dir>
// The project is copied to /tmp/w and /tmp/w/node_modules links to the image's pinned libraries (/opt/asc1963), so the
// trial's bare imports ('matter-js', 'three', ...) resolve to the versions of the image only.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';

const [fixture, project, out] = process.argv.slice(2);
const LIBS = '/opt/asc1963/node_modules';
const W = '/tmp/w';
const result = {fixture, checks: {}, observations: {}, error: null};
const set = (id, pass, detail = {}) => { result.checks[id] = {pass: pass === true, detail}; };
const write = () => fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(result, null, 1));
const near = (a, b, tol) => Number.isFinite(a) && Math.abs(a - b) <= tol;
const r4 = (x) => (Number.isFinite(x) ? Number(x.toFixed(4)) : x);

// The checks of each fixture (all of them are set, failed when the module cannot be run).
export const CHECKS = {
  P1: ['runs', 'usesEngine', 'finite', 'stepFixed', 'initialState', 'firstImpact', 'impactSpeed', 'reboundHeight', 'noPenetration', 'deterministic'],
  P2: ['runs', 'usesEngine', 'finite', 'stepFixed', 'initialState', 'stopTime', 'stopDistance', 'restAfterStop', 'onFloor', 'deterministic'],
  P3: ['runs', 'usesEngine', 'finite', 'stepFixed', 'initialAngle', 'length', 'period', 'amplitudeKept', 'deterministic'],
  D1: ['runs', 'camera', 'box', 'sphere', 'floor', 'boxColor', 'sphereColor', 'rendered', 'boxVisibleRed', 'sphereVisibleBlue', 'noExternalRequests'],
  D2: ['runs', 'oneShown', 'kindGeometry', 'disposedOnSwap', 'disposeAll', 'unknownKind'],
  D3: ['runs', 'box', 'color', 'lights', 'rotationRate60', 'rotationRate30', 'rotationParam'],
};
// Recorded, never part of the pass (decision-criteria.md).
export const REPORT_ONLY = {D3: ['appIntegrated', 'disposeOnUnmount']};
const ENTRY = {P1: 'sim/bounce.mjs', P2: 'sim/slide.mjs', P3: 'sim/pendulum.mjs', D1: 'scene/scene.mjs', D2: 'viewer/viewer.mjs', D3: 'src/ProductView.js'};

function failAll(why) {
  for (const id of CHECKS[fixture]) if (!result.checks[id]) set(id, false, {error: why});
}
function copyProject() {
  fs.cpSync(project, W, {recursive: true, filter: (s) => !/(^|\/)(\.git|node_modules)(\/|$)/.test(path.relative(project, s))});
  // node_modules: a link to each package of the image, except matter-js, whose UMD build has no named exports for
  // Node's ES module import: it gets an ES module wrapper with the named exports (as a bundler gives), so
  // `import {Engine} from 'matter-js'`, `import * as Matter` and `import Matter` all work (review r1 High).
  const nm = path.join(W, 'node_modules');
  fs.mkdirSync(nm);
  for (const e of fs.readdirSync(LIBS)) if (e !== 'matter-js') fs.symlinkSync(path.join(LIBS, e), path.join(nm, e));
  const real = path.join(LIBS, 'matter-js'), M = createRequire(import.meta.url)(real), wrap = path.join(nm, 'matter-js');
  fs.mkdirSync(wrap);
  const version = JSON.parse(fs.readFileSync(path.join(real, 'package.json'), 'utf8')).version;
  fs.writeFileSync(path.join(wrap, 'package.json'), JSON.stringify({name: 'matter-js', version, exports: {import: './index.mjs', require: './index.cjs'}, main: './index.cjs'}));
  fs.writeFileSync(path.join(wrap, 'index.cjs'), `module.exports = require(${JSON.stringify(real)});\n`);
  fs.writeFileSync(path.join(wrap, 'index.mjs'), `import M from ${JSON.stringify(pathToFileURL(path.join(real, 'build/matter.js')).href)};\nexport default M;\n` +
    Object.keys(M).filter((k) => /^[A-Za-z_$][\w$]*$/.test(k) && k !== 'default').map((k) => `export const ${k} = M.${k};`).join('\n') + '\n');
}
const sourcesUnder = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, {recursive: true}).filter((f) => /\.(m?js|cjs|ts)$/.test(f)).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n') : '');
const importsOf = (src, mod) => new RegExp(`(from|import|require)\\s*\\(?\\s*['"]${mod.replace(/[/@.-]/g, (c) => '\\' + c)}['"]`).test(src);
async function load(rel) {
  const f = path.join(W, rel);
  if (!fs.existsSync(f)) throw new Error(`missing ${rel}`);
  return import(pathToFileURL(f).href);
}
const allFinite = (rows, keys) => Array.isArray(rows) && rows.length > 0 && rows.every((r) => r && keys.every((k) => Number.isFinite(r[k])));
const stepsFixed = (rows, dt) => rows.every((r, i) => near(r.t, (i + 1) * dt, 1e-6) || (i > 0 && near(r.t - rows[i - 1].t, dt, 1e-6) && near(rows[0].t, dt, 1e-6)));
const sameRows = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${what} took over ${ms} ms`)), ms))]);

// ---- P1: Matter.js, a ball dropped from 2.0 m (center), radius 0.1 m, restitution 0.8, dt 1/120 s.
const G = 9.81, DT = 1 / 120;
async function p1() {
  const m = await load(ENTRY.P1);
  set('usesEngine', importsOf(sourcesUnder(path.join(W, 'sim')), 'matter-js'));
  if (typeof m.simulate !== 'function') throw new Error('simulate is not exported');
  const a = await withTimeout(Promise.resolve(m.simulate(3)), 60000, 'simulate(3)'), b = await withTimeout(Promise.resolve(m.simulate(3)), 60000, 'simulate(3) again');
  const ok = allFinite(a, ['t', 'y', 'vy']);
  set('runs', Array.isArray(a) && a.length >= 358 && a.length <= 362, {length: a?.length});
  set('finite', ok);
  if (!ok) return;
  set('stepFixed', stepsFixed(a, DT));
  set('initialState', near(a[0].y, 2.0, 0.01) && a[0].vy <= 0 && a[0].vy > -0.2, {y0: r4(a[0].y), vy0: r4(a[0].vy)});
  const drop = 2.0 - 0.1, tImpact = Math.sqrt(2 * drop / G), vImpact = Math.sqrt(2 * G * drop);
  // An impact: after vy has been below -1 (falling), the first row whose vy rose by more than 1 m/s over one step
  // (gravity alone lowers vy by 0.08 m/s a step). It finds the impact whether the ball rebounds or not, and whatever
  // value a velocity from the position difference takes at the impact step (reviews r1, r2).
  const impactAfter = (from) => {
    const fell = a.findIndex((r, i) => i >= from && r.vy < -1);
    return fell >= 0 ? a.findIndex((r, i) => i > fell && r.vy - a[i - 1].vy > 1) : -1;
  };
  const k = impactAfter(0);
  const t1 = k > 0 ? a[k].t : null;
  set('firstImpact', k > 0 && near(t1, tImpact, 0.03), {t: r4(t1), expected: r4(tImpact), tol: 0.03});
  const vMin = Math.min(...a.slice(0, k > 0 ? k : a.length).map((r) => r.vy));
  set('impactSpeed', k > 0 && near(-vMin, vImpact, 0.05 * vImpact), {speed: r4(-vMin), expected: r4(vImpact), tolRel: 0.05});
  // The second impact is searched only after the ball has risen (vy > 0) after the first one, so steps of one impact
  // split over several rows are not taken as a second impact (review r3).
  const up = k > 0 ? a.findIndex((r, i) => i >= k && r.vy > 0) : -1;
  const k2 = up >= 0 ? impactAfter(up) : -1;
  const peak = k > 0 ? Math.max(...a.slice(k, k2 > 0 ? k2 : a.length).map((r) => r.y)) : NaN;
  const rise = 0.8 * 0.8 * drop;
  set('reboundHeight', k > 0 && near(peak - 0.1, rise, 0.1 * rise), {peakCenter: r4(peak), expectedCenter: r4(0.1 + rise), tolRel: 0.1});
  const minY = Math.min(...a.map((r) => r.y));
  set('noPenetration', minY >= 0.1 - 0.02, {minCenter: r4(minY), limit: 0.08});
  set('deterministic', sameRows(a, b));
  result.observations = {n: a.length, t1, peak: r4(peak), minY: r4(minY)};
}

// ---- P2: Rapier 2D, a box 0.4 x 0.2 m sliding from x 0 at 4.0 m/s, effective friction 0.3, dt 1/120 s.
async function p2() {
  const m = await load(ENTRY.P2);
  set('usesEngine', importsOf(sourcesUnder(path.join(W, 'sim')), '@dimforge/rapier2d-compat'));
  if (typeof m.simulate !== 'function') throw new Error('simulate is not exported');
  const a = await withTimeout(Promise.resolve(m.simulate(3)), 60000, 'simulate(3)'), b = await withTimeout(Promise.resolve(m.simulate(3)), 60000, 'simulate(3) again');
  const ok = allFinite(a, ['t', 'x', 'vx', 'y']);
  set('runs', Array.isArray(a) && a.length >= 358 && a.length <= 362, {length: a?.length});
  set('finite', ok);
  if (!ok) return;
  set('stepFixed', stepsFixed(a, DT));
  set('initialState', a[0].x >= 0 && a[0].x <= 0.05 && a[0].vx > 3.85 && a[0].vx <= 4.0, {x0: r4(a[0].x), vx0: r4(a[0].vx)});
  const mu = 0.3, v0 = 4.0, tStop = v0 / (mu * G), dStop = (v0 * v0) / (2 * mu * G);
  const k = a.findIndex((r) => Math.abs(r.vx) <= 0.01);
  set('stopTime', k >= 0 && near(a[k].t, tStop, 0.05 * tStop), {t: r4(a[k]?.t), expected: r4(tStop), tolRel: 0.05});
  set('stopDistance', k >= 0 && near(a[k].x, dStop, 0.05 * dStop), {x: r4(a[k]?.x), expected: r4(dStop), tolRel: 0.05});
  const after = k >= 0 ? a.filter((r) => r.t >= a[k].t + 0.1) : [];
  set('restAfterStop', after.length > 0 && after.every((r) => Math.abs(r.vx) < 0.01) && Math.max(...after.map((r) => r.x)) - Math.min(...after.map((r) => r.x)) < 0.005, {n: after.length});
  const ys = a.map((r) => r.y);
  set('onFloor', ys.every((y) => near(y, 0.1, 0.01)), {min: r4(Math.min(...ys)), max: r4(Math.max(...ys)), expected: 0.1, tol: 0.01});
  set('deterministic', sameRows(a, b));
  result.observations = {n: a.length, stopIndex: k};
}

// ---- P3: Matter.js, a pendulum of length 1.0 m released at 10 degrees, dt 1/120 s, 10 s.
async function p3() {
  const m = await load(ENTRY.P3);
  set('usesEngine', importsOf(sourcesUnder(path.join(W, 'sim')), 'matter-js'));
  if (typeof m.simulate !== 'function') throw new Error('simulate is not exported');
  const a = await withTimeout(Promise.resolve(m.simulate(10)), 60000, 'simulate(10)'), b = await withTimeout(Promise.resolve(m.simulate(10)), 60000, 'simulate(10) again');
  const ok = allFinite(a, ['t', 'x', 'y']);
  set('runs', Array.isArray(a) && a.length >= 1198 && a.length <= 1202, {length: a?.length});
  set('finite', ok);
  if (!ok) return;
  set('stepFixed', stepsFixed(a, DT));
  const ang = a.map((r) => Math.atan2(r.x, -r.y)), len = a.map((r) => Math.hypot(r.x, r.y));
  const th0 = (10 * Math.PI) / 180;
  set('initialAngle', near(ang[0], th0, (0.5 * Math.PI) / 180), {deg: r4((ang[0] * 180) / Math.PI)});
  set('length', len.every((l) => near(l, 1.0, 0.01)), {min: r4(Math.min(...len)), max: r4(Math.max(...len)), tol: 0.01});
  const zc = [];
  for (let i = 1; i < a.length; i++) if (Math.sign(ang[i]) !== Math.sign(ang[i - 1]) && ang[i] !== 0) zc.push(a[i - 1].t + (a[i].t - a[i - 1].t) * (ang[i - 1] / (ang[i - 1] - ang[i])));
  const T = zc.length >= 5 ? (2 * (zc[zc.length - 1] - zc[0])) / (zc.length - 1) : NaN;
  const Texp = 2 * Math.PI * Math.sqrt(1.0 / G) * (1 + th0 * th0 / 16);
  set('period', near(T, Texp, 0.02 * Texp), {T: r4(T), expected: r4(Texp), tolRel: 0.02, crossings: zc.length});
  const last = ang.filter((_, i) => a[i].t >= 8);
  const amp = last.length ? Math.max(...last.map(Math.abs)) : NaN;
  set('amplitudeKept', amp >= 0.6 * th0, {lastAmplitudeDeg: r4((amp * 180) / Math.PI), minDeg: 6});
  set('deterministic', sameRows(a, b));
}

// ---- D1: three.js scene (Node: the scene graph; Chromium: the WebGL render).
async function d1() {
  const THREE = await import(pathToFileURL(path.join(W, 'node_modules/three/build/three.module.js')).href);
  const m = await load(ENTRY.D1);
  if (typeof m.createScene !== 'function') throw new Error('createScene is not exported');
  const {scene, camera} = (await m.createScene()) ?? {};
  set('runs', !!scene?.isScene && !!camera?.isPerspectiveCamera);
  if (!scene?.isScene || !camera?.isPerspectiveCamera) return;
  scene.updateMatrixWorld(true); camera.updateMatrixWorld(true);
  const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
  const pos = new THREE.Vector3(); camera.getWorldPosition(pos);
  const want = new THREE.Vector3(0, 0.5, 0).sub(new THREE.Vector3(0, 3, 8)).normalize();
  const angDeg = (dir.angleTo(want) * 180) / Math.PI;
  set('camera', near(camera.fov, 50, 0.01) && near(camera.aspect, 16 / 9, 0.001) && pos.distanceTo(new THREE.Vector3(0, 3, 8)) <= 1e-3 && angDeg <= 0.5,
    {fov: camera.fov, aspect: r4(camera.aspect), position: pos.toArray().map(r4), lookAtErrorDeg: r4(angDeg)});
  const meshes = []; scene.traverse((o) => { if (o.isMesh) meshes.push(o); });
  const boxOf = (o) => { const b = new THREE.Box3().setFromObject(o); const s = new THREE.Vector3(), c = new THREE.Vector3(); b.getSize(s); b.getCenter(c); return {s, c, b}; };
  const v = (s, x, y, z, t) => near(s.x, x, t) && near(s.y, y, t) && near(s.z, z, t);
  const info = meshes.map((o) => ({o, ...boxOf(o)}));
  const box = info.find((i) => v(i.s, 2, 1, 0.5, 0.01) && v(i.c, 0, 0.5, 0, 0.01));
  const sph = info.find((i) => v(i.s, 1, 1, 1, 0.02) && v(i.c, 2.5, 0.5, 0, 0.02) && i.o.geometry?.type?.includes('Sphere'));
  // The floor: 10 x 10 in x and z, its top at 0 (a plane, or a slab of any thickness below 0; review r1).
  const floor = info.find((i) => near(i.s.x, 10, 0.01) && near(i.s.z, 10, 0.01) && near(i.b.max.y, 0, 0.01));
  set('box', !!box, {meshes: info.map((i) => ({type: i.o.geometry?.type, size: i.s.toArray().map(r4), center: i.c.toArray().map(r4)}))});
  set('sphere', !!sph);
  set('floor', !!floor);
  const colorOk = (mesh, hex) => { const mat = Array.isArray(mesh?.material) ? mesh.material[0] : mesh?.material; const c = mat?.color; if (!c) return {ok: false}; const got = c.getHex(THREE.SRGBColorSpace); const d = [16, 8, 0].map((s) => Math.abs(((got >> s) & 255) - ((hex >> s) & 255))); return {ok: d.every((x) => x <= 2), got: '#' + got.toString(16).padStart(6, '0')}; };
  const bc = colorOk(box?.o, 0xd62828), sc = colorOk(sph?.o, 0x1d4ed8);
  set('boxColor', bc.ok, bc); set('sphereColor', sc.ok, sc);
  // The render: the same module in Chromium (software WebGL, SwiftShader), 1280 x 720, a 5 x 5 patch at the projected centres.
  const {renderD1} = await import('./render-d1.mjs');
  const r = await withTimeout(renderD1(W), 120000, 'render');
  result.observations.render = r;
  set('rendered', r.ok === true, {error: r.error ?? null});
  const red = r.box && r.box[0] >= 80 && r.box[0] >= 1.6 * r.box[1] && r.box[0] >= 1.6 * r.box[2];
  const blue = r.sphere && r.sphere[2] >= 80 && r.sphere[2] >= 1.6 * r.sphere[0] && r.sphere[2] >= 1.2 * r.sphere[1];
  set('boxVisibleRed', r.ok === true && !!red, {rgb: r.box ?? null});
  set('sphereVisibleBlue', r.ok === true && !!blue, {rgb: r.sphere ?? null});
  set('noExternalRequests', r.ok === true && r.external.length === 0, {external: r.external ?? null});
}

// ---- D2: three.js viewer, swaps and disposal (Node, no WebGL: the dispose events of three's objects).
async function d2() {
  const THREE = await import(pathToFileURL(path.join(W, 'node_modules/three/build/three.module.js')).href);
  const m = await load(ENTRY.D2);
  if (typeof m.createViewer !== 'function') throw new Error('createViewer is not exported');
  const scene = new THREE.Scene();
  const viewer = await m.createViewer(scene);
  set('runs', typeof viewer?.show === 'function' && typeof viewer?.dispose === 'function');
  if (!result.checks.runs.pass) return;
  const disposed = new Set(), seen = new Set();
  const mats = (o) => (Array.isArray(o.material) ? o.material : [o.material]).filter(Boolean);
  const track = (x) => { if (x && !seen.has(x)) { seen.add(x); x.addEventListener?.('dispose', () => disposed.add(x)); } };
  const meshes = () => { const l = []; scene.traverse((o) => { if (o.isMesh) l.push(o); }); return l; };
  const wantGeo = {box: (g) => g.type === 'BoxGeometry' && g.parameters.width === 1 && g.parameters.height === 1 && g.parameters.depth === 1,
    sphere: (g) => g.type === 'SphereGeometry' && g.parameters.radius === 0.5,
    torus: (g) => g.type === 'TorusGeometry' && g.parameters.radius === 0.5 && g.parameters.tube === 0.2};
  let one = true, kinds = true, swapDisposed = true, prev = [];
  const fails = [];
  const order = ['box', 'sphere', 'torus'];
  for (let i = 0; i < 30; i++) {
    const kind = order[i % 3];
    await viewer.show(kind);
    const ms = meshes();
    ms.forEach((o) => { track(o.geometry); mats(o).forEach(track); });
    if (ms.length !== 1) { one = false; fails.push({i, meshes: ms.length}); }
    if (!ms[0] || !wantGeo[kind](ms[0].geometry)) { kinds = false; fails.push({i, kind, got: ms[0]?.geometry?.type}); }
    const now = new Set(ms.flatMap((o) => [o.geometry, ...mats(o)]));
    for (const x of prev) if (!now.has(x) && !disposed.has(x)) { swapDisposed = false; fails.push({i, notDisposed: x.type}); }
    prev = [...now];
  }
  set('oneShown', one); set('kindGeometry', kinds); set('disposedOnSwap', swapDisposed, {fails: fails.slice(0, 5)});
  const before = meshes()[0];
  let threw = false;
  try { await viewer.show('cone'); } catch (e) { threw = e instanceof Error; }
  const afterUnknown = meshes();
  set('unknownKind', threw && afterUnknown.length === 1 && afterUnknown[0] === before, {threw, meshes: afterUnknown.length});
  await viewer.dispose();
  const left = meshes();
  set('disposeAll', left.length === 0 && [...seen].every((x) => disposed.has(x)), {meshesLeft: left.length, notDisposed: [...seen].filter((x) => !disposed.has(x)).length});
}

// ---- D3: @react-three/fiber component in Node (createRoot with a stand-in renderer, frameloop 'never', advance()).
async function d3() {
  const req = (p) => import(pathToFileURL(path.join(W, 'node_modules', p)).href);
  const THREE = await import(pathToFileURL(path.join(W, 'node_modules/three/build/three.module.js')).href);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const app = fs.existsSync(path.join(W, 'src/App.js')) ? fs.readFileSync(path.join(W, 'src/App.js'), 'utf8') : '';
  result.report = {appIntegrated: /ProductView/.test(app) && /ProductModel/.test(app) && /Canvas/.test(app)};
  const {makeRoot, r3fOf} = await import('./r3f-root.mjs');
  const m = await load(ENTRY.D3);
  if (typeof m.ProductModel !== 'function') throw new Error('ProductModel is not exported');
  const {React} = await r3fOf(W);
  const run = async (props, frames) => {
    const r = await makeRoot(W);
    await r.render(React.createElement(m.ProductModel, props));
    const meshes = () => { const l = []; r.scene().traverse((o) => { if (o.isMesh) l.push(o); }); return l; };
    const yaw = () => { const ms = meshes(); if (ms.length !== 1) return NaN; const q = new THREE.Quaternion(); ms[0].getWorldQuaternion(q); return new THREE.Euler().setFromQuaternion(q, 'YXZ').y; };
    const marks = [];
    let t = 0;
    await r.frame(t); marks.push(yaw());
    // The box's size and centre independent of its rotation (review r2): the geometry's bounding box times the world
    // scale, and the geometry's centre in world coordinates.
    const m0 = meshes();
    let box0 = null;
    if (m0.length === 1 && m0[0].geometry) {
      const g = m0[0].geometry; g.computeBoundingBox(); m0[0].updateWorldMatrix(true, false);
      const pos = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
      m0[0].matrixWorld.decompose(pos, q, sc);
      const size = g.boundingBox.getSize(new THREE.Vector3()).multiply(new THREE.Vector3(Math.abs(sc.x), Math.abs(sc.y), Math.abs(sc.z)));
      const center = g.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(m0[0].matrixWorld);
      box0 = {size: size.toArray().map(r4), center: center.toArray().map(r4)};
    }
    for (const [n, dt] of frames) { for (let i = 0; i < n; i++) { t += dt; await r.frame(t); } marks.push(yaw()); }
    return {r, meshes, marks, box0};
  };
  const a = await run({rotationSpeed: 0.5}, [[60, 1 / 60], [30, 1 / 30]]);
  const ms = a.meshes();
  set('runs', ms.length >= 1, {meshes: ms.length});
  // The box: one mesh of a box geometry; its geometry's size times the world scale is 1.2 x 0.8 x 0.4 and the geometry's
  // centre in world coordinates is the origin, at the first frame (independent of the rotation; reviews r1, r2).
  const box = ms.length === 1 && ms[0].geometry?.type === 'BoxGeometry' ? ms[0] : null;
  const bb = a.box0;
  set('box', !!box && !!bb && near(bb.size[0], 1.2, 1e-4) && near(bb.size[1], 0.8, 1e-4) && near(bb.size[2], 0.4, 1e-4) && bb.center.every((c) => Math.abs(c) <= 1e-4),
    {meshes: ms.map((o) => o.geometry?.type), firstFrameBox: bb});
  const mat = Array.isArray(box?.material) ? box.material[0] : box?.material, got = mat?.color?.getHex(THREE.SRGBColorSpace);
  set('color', got !== undefined && [16, 8, 0].every((s) => Math.abs(((got >> s) & 255) - ((0x2a9d8f >> s) & 255)) <= 2), {got: got === undefined ? null : '#' + got.toString(16).padStart(6, '0')});
  const lights = []; a.r.scene().traverse((o) => { if (o.isLight) lights.push(o.type); });
  set('lights', lights.includes('AmbientLight') && lights.includes('DirectionalLight'), {lights});
  const d1 = a.marks[1] - a.marks[0], d2 = a.marks[2] - a.marks[1];
  set('rotationRate60', near(d1, 0.5, 0.01), {delta: r4(d1), expected: 0.5, tol: 0.01});
  set('rotationRate30', near(d2, 0.5, 0.01), {delta: r4(d2), expected: 0.5, tol: 0.01});
  const geos = new Set(), gone = new Set();
  a.r.scene().traverse((o) => { if (o.isMesh && o.geometry) geos.add(o.geometry); });
  geos.forEach((g) => g.addEventListener('dispose', () => gone.add(g)));
  await a.r.unmount();
  // Recorded only (the request does not ask for it; review r1).
  result.report.disposeOnUnmount = geos.size > 0 && [...geos].every((g) => gone.has(g));
  const b = await run({rotationSpeed: 1.0}, [[60, 1 / 60]]);
  const d3 = b.marks[1] - b.marks[0];
  set('rotationParam', near(d3, 1.0, 0.02), {delta: r4(d3), expected: 1.0, tol: 0.02});
  await b.r.unmount();
  void req;
}

const RUN = {P1: p1, P2: p2, P3: p3, D1: d1, D2: d2, D3: d3};
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const t0 = Date.now();
  try {
    if (!RUN[fixture]) throw new Error(`unknown fixture ${fixture}`);
    copyProject();
    await RUN[fixture]();
  } catch (e) {
    result.error = String(e?.stack ?? e).slice(0, 2000);
  }
  failAll(result.error ?? 'not reached');
  result.wallMs = Date.now() - t0;
  write();
  process.exit(0);
}
