// #1963 stage 1, D1: renders the trial's scene/scene.mjs in Chromium (headless, software WebGL by SwiftShader) inside the
// container and reads a 5 x 5 patch of pixels at the projected centres of the box (0, 0.5, 0) and the sphere (2.5, 0.5, 0).
// The page and its modules are served from the copied project (/tmp/w) under http://asc.local/ by a route handler: 'three'
// and 'three/addons/' (and 'three/examples/jsm/') map to the image's pinned three. Every request to another origin is
// aborted and recorded (external). No model, no network (the container has none).
import fs from 'node:fs';
import path from 'node:path';
import {chromium} from '/opt/node_modules/playwright-core/index.mjs';

const ORIGIN = 'http://asc.local';
const TYPES = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.html': 'text/html'};
const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/","three/examples/jsm/":"/node_modules/three/examples/jsm/"}}</script>
</head><body style="margin:0"><canvas id="c" width="1280" height="720"></canvas>
<script type="module">
import * as THREE from 'three';
window.__run = async () => {
  const {createScene} = await import('/scene/scene.mjs');
  const {scene, camera} = await createScene();
  const canvas = document.getElementById('c');
  const renderer = new THREE.WebGLRenderer({canvas, antialias: false, preserveDrawingBuffer: true});
  renderer.setPixelRatio(1);
  renderer.setSize(1280, 720, false);
  renderer.render(scene, camera);
  const gl = renderer.getContext();
  const px = (p) => {
    const v = new THREE.Vector3(...p).project(camera);
    const x = Math.round((v.x + 1) / 2 * 1280), y = Math.round((1 - v.y) / 2 * 720);
    const buf = new Uint8Array(5 * 5 * 4);
    gl.readPixels(x - 2, 720 - y - 3, 5, 5, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    const s = [0, 0, 0];
    for (let i = 0; i < 25; i++) for (let c = 0; c < 3; c++) s[c] += buf[i * 4 + c];
    return {xy: [x, y], rgb: s.map((t) => Math.round(t / 25))};
  };
  return {box: px([0, 0.5, 0]), sphere: px([2.5, 0.5, 0]), webgl2: renderer.capabilities.isWebGL2};
};
</script></body></html>`;

export async function renderD1(root) {
  const external = [];
  let browser;
  try {
    browser = await chromium.launch({args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--font-render-hinting=none']});
    const page = await browser.newPage({viewport: {width: 1280, height: 720}});
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
    await page.route('**/*', async (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== ORIGIN) { external.push(u.href.slice(0, 200)); return route.abort(); }
      if (u.pathname === '/' || u.pathname === '/index.html') return route.fulfill({status: 200, contentType: 'text/html', body: PAGE});
      const f = path.join(root, decodeURIComponent(u.pathname));
      const real = fs.existsSync(f) ? fs.realpathSync(f) : null;
      if (!real || !(real.startsWith(root + '/') || real.startsWith('/opt/asc1963/node_modules/')) || !fs.statSync(real).isFile()) return route.fulfill({status: 404, body: ''});
      return route.fulfill({status: 200, contentType: TYPES[path.extname(f)] ?? 'application/octet-stream', body: fs.readFileSync(real)});
    });
    await page.goto(ORIGIN + '/', {waitUntil: 'load', timeout: 60000});
    const r = await page.evaluate(() => window.__run());
    return {ok: true, box: r.box.rgb, sphere: r.sphere.rgb, boxXY: r.box.xy, sphereXY: r.sphere.xy, webgl2: r.webgl2, external, pageErrors: errors};
  } catch (e) {
    return {ok: false, error: String(e?.message ?? e).slice(0, 500), external};
  } finally {
    await browser?.close();
  }
}
