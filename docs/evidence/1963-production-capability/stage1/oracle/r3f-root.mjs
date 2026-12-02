// #1963 stage 1, D3: a @react-three/fiber root in Node without WebGL (as @react-three/test-renderer does, which is not
// installed): createRoot on a stand-in canvas, a stand-in renderer object (r3f uses an object with render() as the
// renderer), frameloop 'never', and advance(t) to run the useFrame callbacks with the given time in seconds.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

// The oracle imports '@react-three/fiber' and 'react' through a module placed in the copied project, so the bare
// specifiers resolve exactly as the trial's module resolves them (one instance of each: the hooks find the root).
export async function r3fOf(W) {
  const shim = path.join(W, '.oracle-r3f.mjs');
  if (!fs.existsSync(shim)) fs.writeFileSync(shim, "export * as fiber from '@react-three/fiber';\nexport {default as React} from 'react';\nexport * as THREE from 'three';\n");
  return import(pathToFileURL(shim).href);
}

export async function makeRoot(W) {
  const {fiber, React, THREE} = await r3fOf(W);
  // <Canvas> registers three's classes (extend(THREE)) when it mounts; a bare createRoot does not, so the oracle does it.
  fiber.extend(THREE);
  const noop = () => {};
  const canvas = {width: 640, height: 360, style: {}, clientWidth: 640, clientHeight: 360, addEventListener: noop, removeEventListener: noop,
    getContext: () => null, getBoundingClientRect: () => ({width: 640, height: 360, top: 0, left: 0, right: 640, bottom: 360, x: 0, y: 0})};
  const gl = {render: noop, setPixelRatio: noop, getPixelRatio: () => 1, setSize: noop, setAnimationLoop: noop, dispose: noop, forceContextLoss: noop,
    renderLists: {dispose: noop}, xr: {enabled: false, isPresenting: false, addEventListener: noop, removeEventListener: noop, setAnimationLoop: noop},
    shadowMap: {enabled: false}, domElement: canvas, info: {render: {}, memory: {}}, capabilities: {}, outputColorSpace: 'srgb', toneMapping: 0};
  const root = fiber.createRoot(canvas);
  await root.configure({gl, size: {width: 640, height: 360, top: 0, left: 0}, frameloop: 'never', dpr: 1, events: undefined});
  // With frameloop 'never', advance(t) sets clock.elapsedTime to t; three's Clock.getDelta() would add wall time measured
  // by performance.now() (in ms, against a time in s), so clock.getElapsedTime() inside useFrame would not be t. The
  // stand-in clock does not move by itself: getElapsedTime() and elapsedTime are the advanced time (review r1).
  fiber._roots.get(canvas).store.getState().clock.getDelta = () => 0;
  let state = null;
  return {
    async render(el) {
      await React.act(async () => { state = root.render(el); });
      return state;
    },
    scene() { return fiber._roots.get(canvas).store.getState().scene; },
    async frame(t) {
      const s = fiber._roots.get(canvas).store.getState();
      await React.act(async () => { fiber.advance(t, true, s); });
    },
    async unmount() { await React.act(async () => { root.unmount(); }); await new Promise((r) => setTimeout(r, 600)); },
  };
}
