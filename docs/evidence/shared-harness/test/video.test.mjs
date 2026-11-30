// Unit tests of the video layer 1 (#1892): the judgement (video-check.mjs) on synthetic observations and analysis
// frames, and the pure helpers of the host runner (video-layer1.mjs). No browser, no docker, no model call.
// Usage: node --test docs/evidence/shared-harness/test/video.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {decodePng, samePixels, contrastRatio, bgContrast, restRuns, flashCheck, changeSignal, motionIntervals, bezier, judge, misfireOf, framesOf, numbersIn, normText, DEFAULTS} from '../video-check.mjs';
import {fixedProblems, thresholdsOf, jobFor, timeoutFor, projectRootOf, changedFilesOf, compareExpect, makeWav, allFalse, pool, toolHashes, TOOL_FILES, TRIAL} from '../video-layer1.mjs';

const T = path.dirname(fileURLToPath(import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'asc-video-'));

// ---------- PNG ----------
function crc32(b) { let c, crc = 0xffffffff; for (const x of b) { c = (crc ^ x) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return (crc ^ 0xffffffff) >>> 0; }
function chunk(type, body) { const b = Buffer.alloc(12 + body.length); b.writeUInt32BE(body.length, 0); b.write(type, 4, 'latin1'); body.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + body.length)), 8 + body.length); return b; }
// Encodes rows of bytes (ch channels) with the filter of each row (rows cycle through 0..4).
function encodePng(w, h, ch, px) {
  const stride = w * ch, raw = Buffer.alloc(h * (stride + 1));
  for (let y = 0; y < h; y++) {
    const f = y % 5, cur = px.subarray(y * stride, (y + 1) * stride), prev = y ? px.subarray((y - 1) * stride, y * stride) : Buffer.alloc(stride);
    raw[y * (stride + 1)] = f;
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? cur[i - ch] : 0, b = prev[i], c = i >= ch ? prev[i - ch] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c), paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      raw[y * (stride + 1) + 1 + i] = (cur[i] - [0, a, b, (a + b) >> 1, paeth][f]) & 255;
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = ch === 4 ? 6 : 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
test('decodePng reads RGB and RGBA with all five filters', () => {
  for (const ch of [3, 4]) {
    const w = 7, h = 10, px = Buffer.from(Array.from({length: w * h * ch}, (_, i) => (i * 37 + (i >> 3) * 11) & 255));
    const img = decodePng(encodePng(w, h, ch, px));
    assert.equal(img.width, w); assert.equal(img.height, h);
    for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) assert.equal(img.data[i * 4 + k], px[i * ch + k]);
    if (ch === 4) assert.equal(img.data[3], px[3]); else assert.equal(img.data[3], 255);
    assert.ok(samePixels(img, decodePng(encodePng(w, h, ch, px))));
  }
  assert.throws(() => decodePng(Buffer.from('nope')));
});

// ---------- colour and text ----------
test('contrast and background estimate', () => {
  assert.equal(Math.round(contrastRatio([255, 255, 255], [0, 0, 0])), 21);
  const w = 20, h = 10, data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) { const text = i % w < 4; data.set(text ? [255, 255, 255, 255] : [16, 24, 32, 255], i * 4); }
  const c = bgContrast({width: w, height: h, data}, [0, 0, 20, 10], [255, 255, 255, 1]);
  assert.deepEqual(c.bg, [16, 24, 32]); assert.ok(c.ratio > 15);
  // Half-transparent text over its background is lower in contrast; a box of only the text colour is ratio 1.
  assert.ok(bgContrast({width: w, height: h, data}, [0, 0, 20, 10], [255, 255, 255, 1], 0.3).ratio < c.ratio);
  assert.equal(bgContrast({width: w, height: h, data}, [0, 0, 4, 10], [255, 255, 255, 1]).ratio, 1);
  assert.deepEqual(numbersIn('売上 1,234 円 と ３５.５% 10 20 1 234 567'), [1234, 35.5, 10, 20, 1234567]);
  assert.equal(normText(' Ｌａｕｎｃｈ \n 2026 '), 'Launch2026');
});

// ---------- synthetic observations ----------
const W = 640, H = 360, FPS = 30;
const txt = (id, text, rect, o = {}) => ({id, text, rect, fs: 32, color: [255, 255, 255, 1], op: 1, vis: true, clip: false, cap: false, ...o});
const shp = (id, rect, o = {}) => ({id, tag: 'div', rect, op: 1, ...o});
const obsOf = (n, frameFn, o = {}) => ({used: {width: W, height: H, fps: FPS, durationSec: n / FPS}, n, frames: Array.from({length: n}, (_, i) => frameFn(i)),
  spec: {ok: true, value: {durationSec: n / FPS, fps: FPS, width: W, height: H, scenes: [], cues: []}}, renderAtErrors: [], requests: {aborted: []}, repro: {equal: true}, contrast: [], animations: [], ...o});
const cfg = (checks, o = {}) => ({checks, requested: {width: W, height: H, fps: FPS, durationSec: 2}, ...o});
const pass = (r, k) => r.items[k].pass;

test('restRuns needs restSec of a rect unchanged within 1 px', () => {
  const o = obsOf(60, (i) => ({texts: [txt(1, 'A', [i < 20 ? i * 10 : 200 + (i % 2) * 0.5, 50, 100, 40])], shapes: []}));
  const r = restRuns(o.frames, FPS);
  assert.deepEqual(r, [{id: 1, from: 20, to: 59}]);
  assert.deepEqual(restRuns(o.frames.slice(0, 30), FPS), []);
});

test('renderOk, spec, reproducible, noExternalRequests', () => {
  const ok = obsOf(60, () => ({texts: [], shapes: []}), {ffprobe: {streams: [{codec_type: 'video', codec_name: 'h264', pix_fmt: 'yuv420p', width: W, height: H, nb_read_frames: '60', avg_frame_rate: '30/1', start_time: '0.000000'},
    {codec_type: 'audio', codec_name: 'aac', sample_rate: '48000', start_time: '0.000000'}]}});
  const all = ['renderOk', 'spec', 'reproducible', 'noExternalRequests'];
  const r = judge(ok, cfg(all, {audio: 'audio/a.wav'}));
  for (const k of all) assert.equal(pass(r, k), true, k);
  const bad = {...ok, renderAtErrors: [{frame: 3, error: 'x'}], repro: {equal: false, firstDiffFrame: 0}, requests: {aborted: [{url: 'http://x'}]},
    spec: {ok: true, value: {...ok.spec.value, width: 1280}}, ffprobe: {streams: [{...ok.ffprobe.streams[0], pix_fmt: 'yuv444p'}]}};
  const b = judge(bad, cfg(all, {audio: 'audio/a.wav'}));
  for (const k of all) assert.equal(pass(b, k), false, k);
  assert.ok(b.items.spec.detail.problems.some((p) => /no audio/.test(p)));
  // A page that could not be rendered fails renderOk and the other items; the heavy item noExternalRequests is not run.
  const crash = judge({error: 'boom'}, cfg(all));
  for (const k of ['renderOk', 'spec', 'reproducible']) assert.equal(pass(crash, k), false, k);
  assert.equal(pass(crash, 'noExternalRequests'), null); assert.equal(crash.items.noExternalRequests.notRun, true);
  // audioCues (the evaluator's sound) also needs the audio stream.
  assert.ok(judge(bad, cfg(['spec'], {audioCues: {accents: [1]}})).items.spec.detail.problems.some((p) => /no audio/.test(p)));
  // A spec with a duration off by more than one frame fails; within one frame passes.
  assert.equal(pass(judge({...ok, spec: {ok: true, value: {...ok.spec.value, durationSec: 2.02}}}, cfg(['spec'])), 'spec'), true);
  assert.equal(pass(judge({...ok, spec: {ok: true, value: {...ok.spec.value, durationSec: 2.1}}}, cfg(['spec'])), 'spec'), false);
});

test('textSafe: outside the safe area or clipped at rest, caption overlap; moving text is not judged', () => {
  const safe = judge(obsOf(60, (i) => ({texts: [txt(1, 'Moving in', [-300 + i * 20, 100, 200, 40], {clip: i < 18}), txt(2, 'Cap', [100, 300, 100, 24], {cap: true})], shapes: []})), cfg(['textSafe']));
  assert.equal(pass(safe, 'textSafe'), true, JSON.stringify(safe.items.textSafe.detail));
  const out = judge(obsOf(60, () => ({texts: [txt(1, 'Half out', [-50, 100, 200, 40])], shapes: []})), cfg(['textSafe']));
  assert.equal(pass(out, 'textSafe'), false);
  const clip = judge(obsOf(60, () => ({texts: [txt(1, 'Overflow', [100, 100, 200, 40], {clip: true})], shapes: []})), cfg(['textSafe']));
  assert.equal(clip.items.textSafe.detail.violations[0].kind, 'clipped');
  const ov = judge(obsOf(60, () => ({texts: [txt(1, 'Title', [100, 280, 200, 40]), txt(2, 'Caption', [120, 300, 100, 24], {cap: true})], shapes: []})), cfg(['textSafe']));
  assert.equal(ov.items.textSafe.detail.violations[0].kind, 'captionOverlap');
});

test('textMatch and readable', () => {
  const frames = (i) => ({texts: [txt(1, 'Ｌａｕｎｃｈ', [100, 100, 200, 40]), txt(2, 'To', [100, 200, 40, 40]), txt(3, 'kyo', [140, 200, 60, 40])], shapes: []});
  const o = obsOf(60, frames, {contrast: [{id: 1, text: 'Launch', ratio: 12}]});
  const r = judge(o, cfg(['textMatch', 'readable'], {requiredTexts: ['Launch', 'Tokyo']}));
  assert.equal(pass(r, 'textMatch'), true); assert.equal(pass(r, 'readable'), true);
  assert.deepEqual(judge(o, cfg(['textMatch'], {requiredTexts: ['Osaka']})).items.textMatch.detail.missing, ['Osaka']);
  assert.equal(pass(judge(obsOf(60, () => ({texts: [], shapes: []})), cfg(['textMatch', 'readable'], {requiredTexts: ['A']})), 'textMatch'), null);
  // (a) small, (b) shown too briefly (10 chars need 2.5 s), (c) low contrast.
  const small = obsOf(60, (i) => ({texts: [txt(1, 'Launch', [100, 100, 200, 40], {fs: 6})], shapes: []}));
  assert.equal(judge(small, cfg(['readable'], {requiredTexts: ['Launch']})).items.readable.detail.small.length, 1);
  const brief = judge(obsOf(60, frames), cfg(['readable'], {requiredTexts: ['LaunchToky']}));
  assert.equal(pass(brief, 'readable'), false);
  const low = judge({...o, contrast: [{id: 1, text: 'Launch', ratio: 1.3}]}, cfg(['readable'], {requiredTexts: ['Launch']}));
  assert.equal(low.items.readable.detail.lowContrast.length, 1);
});

// Analysis frames: w x h cells, each frame from a function of (frame, cell) -> [r, g, b].
const anOf = (n, fn, w = 8, h = 6) => ({width: w, height: h, frames: Array.from({length: n}, (_, i) => Uint8Array.from({length: w * h * 3}, (_, k) => fn(i, Math.floor(k / 3))[k % 3]))});
test('noFlash: 5 Hz full screen fails, 2 Hz and a small area pass, saturated red fails', () => {
  const bw = (hz, cells = () => true) => anOf(60, (i, c) => (cells(c) && Math.floor(i / FPS * 2 * hz) % 2 === 0 ? [255, 255, 255] : [0, 0, 0]));
  assert.equal(flashCheck(bw(5), FPS).pass, false);
  assert.equal(flashCheck(bw(2), FPS).pass, true);
  assert.equal(flashCheck(bw(5, (c) => c < 2), FPS).pass, true);
  assert.equal(flashCheck(bw(5, (c) => c < 6), FPS).pass, false);
  const red = flashCheck(anOf(60, (i) => (Math.floor(i / 3) % 2 ? [255, 0, 0] : [127, 127, 127])), FPS);
  assert.equal(red.pass, false); assert.equal(red.detail.kind, 'red');
  // A slow fade is not a flash.
  assert.equal(flashCheck(anOf(60, (i) => [i * 4, i * 4, i * 4]), FPS).pass, true);
});

test('sync: a change on the accent passes, three frames late fails, a cue is required', () => {
  const an = (k) => anOf(60, (i) => (i >= k ? [200, 200, 200] : [0, 0, 0]));
  const o = obsOf(60, () => ({texts: [], shapes: []}), {spec: {ok: true, value: {cues: [{t: 1}]}}});
  assert.equal(pass(judge(o, cfg(['sync'], {accents: [1]}), {}, an(30)), 'sync'), true);
  assert.equal(pass(judge(o, cfg(['sync'], {accents: [1]}), {}, an(31)), 'sync'), true);
  assert.equal(pass(judge(o, cfg(['sync'], {accents: [1]}), {}, an(33)), 'sync'), false);
  assert.equal(pass(judge({...o, spec: {ok: true, value: {cues: []}}}, cfg(['sync'], {accents: [1]}), {}, an(30)), 'sync'), false);
  assert.equal(pass(judge(o, cfg(['sync'], {accents: [1]})), 'sync'), null);
  assert.deepEqual(changeSignal(an(2)).slice(0, 4).map((x) => Math.round(x)), [0, 0, 200, 0]);
  // Eased motion (ease-in-out over 12 frames): starting on the accent passes, landing on it passes, starting 3 frames
  // late (and landing 15 frames late) fails.
  const ease = (s) => anOf(60, (i) => { const p = Math.min(1, Math.max(0, (i - s) / 12)), v = Math.round(200 * (p < 0.5 ? 2 * p * p : 1 - 2 * (1 - p) ** 2)); return [v, v, v]; });
  assert.equal(pass(judge(o, cfg(['sync'], {accents: [1]}), {}, ease(30)), 'sync'), true);
  assert.equal(pass(judge(o, cfg(['sync'], {accents: [1]}), {}, ease(18)), 'sync'), true);
  assert.equal(pass(judge(o, cfg(['sync'], {accents: [1]}), {}, ease(33)), 'sync'), false);
});

test('facts: proportional bars, overshoot, missing data-value', () => {
  const E = bezier([0.2, 0, 0, 1]), vals = [10, 20, 40];
  const of = (heights, ease = E) => obsOf(60, (i) => { const p = ease(Math.min(1, i / 30));
    return {texts: vals.map((v, k) => txt(10 + k, String(Math.round(v * Math.min(1, p))), [k * 100, 0, 40, 24])), shapes: vals.map((v, k) => shp(k + 1, [k * 100, 300 - heights[k] * p, 60, heights[k] * p], {v: String(v)}))}; });
  const c = cfg(['facts'], {values: vals.map((v, k) => ({label: 'ABC'[k], value: v})), valueAxis: 'auto'});
  const good = judge(of([50, 100, 200]), c);
  assert.equal(pass(good, "facts"), true, JSON.stringify(good.items.facts.detail));
  const back = (p) => 1 + 2.70158 * (p - 1) ** 3 + 1.70158 * (p - 1) ** 2;
  assert.equal(pass(judge(of([50, 100, 200], back), c), 'facts'), false);
  const scale = judge(of([50, 100, 150]), c);
  assert.equal(pass(scale, 'facts'), false); assert.ok(scale.items.facts.detail.maxDeviation > 0.2);
  assert.equal(pass(judge(obsOf(10, () => ({texts: [txt(1, '10', [0, 0, 10, 10])], shapes: []})), c), 'facts'), null);
  // No frame showing every value as text fails; a closing frame without the values after them is not judged.
  const noText = of([50, 100, 200]); for (const f of noText.frames) f.texts = [];
  assert.equal(pass(judge(noText, c), 'facts'), false); assert.deepEqual(judge(noText, c).items.facts.detail.notShown, ['A', 'B', 'C']);
  const outro = of([50, 100, 200]); for (const f of outro.frames.slice(50)) { f.texts = [txt(99, 'Thanks', [0, 0, 100, 30])]; f.shapes = f.shapes.map((x) => ({...x, rect: [x.rect[0], x.rect[1] - 40, x.rect[2], x.rect[3] + 40]})); }
  const o = judge(outro, c); assert.equal(pass(o, 'facts'), true, JSON.stringify(o.items.facts.detail)); assert.equal(o.items.facts.detail.frame, 49);
  // A line (points of one size; the value is the height of the centre, an affine map) passes; a point that rises past
  // its final place fails; points not in the order of the values fail.
  const line = (ys, over = 0) => obsOf(60, (i) => { const p = E(Math.min(1, i / 30)), b = i >= 20 && i < 30 ? over : 0;
    return {texts: vals.map((v, k) => txt(10 + k, String(v), [k * 100, 400, 40, 24])), shapes: vals.map((v, k) => shp(k + 1, [k * 100, 300 - (300 - ys[k]) * p - b, 12, 12], {v: String(v)}))}; });
  const lg = judge(line([250, 200, 100]), c);
  assert.equal(pass(lg, 'facts'), true, JSON.stringify(lg.items.facts.detail)); assert.equal(lg.items.facts.detail.kind, 'position');
  assert.equal(pass(judge(line([250, 200, 100], 30), c), 'facts'), false);
  assert.equal(pass(judge(line([250, 100, 200]), c), 'facts'), false);
  // An earlier number of the same element in another wording (a year) is not an overshoot.
  const yr = of([50, 100, 200]); for (const f of yr.frames.slice(0, 5)) f.texts = f.texts.map((t) => (t.id === 10 ? {...t, text: '2026年度'} : t));
  assert.equal(pass(judge(yr, c), 'facts'), true);
});

test('canon: colours, durations, easing, logo', () => {
  const E = bezier([0.4, 0, 0.2, 1]);
  const of = ({sec = 0.5, logoMove = false, ease = E} = {}) => obsOf(90, (i) => {
    const p = ease(Math.min(1, Math.max(0, (i / FPS - 1) / sec)));
    return {texts: [], shapes: [shp(1, [80 + 240 * p, 200, 80, 80]), shp(2, [540, 40, 40 * (logoMove ? 1 + p * 0.3 : 1), 40], {logo: true, op: E(Math.min(1, i / 15))})]};
  });
  const canon = {colors: ['#101820', '#f2aa4c', '#ffffff'], durationsSec: [0.5], easing: [0.4, 0, 0.2, 1], logo: true};
  const an = (extra = false) => anOf(3, (i, c) => (extra && c < 4 ? [51, 204, 51] : c % 3 === 0 ? [16, 24, 32] : c % 3 === 1 ? [129, 103, 62] : [255, 255, 255]));
  const good = judge(of(), cfg(['canon'], {canon}), {}, an());
  assert.equal(pass(good, 'canon'), true, JSON.stringify(good.items.canon.detail));
  assert.equal(judge(of(), cfg(['canon'], {canon}), {}, an(true)).items.canon.detail.parts.colors, false);
  assert.equal(judge(of({sec: 1}), cfg(['canon'], {canon}), {}, an()).items.canon.detail.parts.durations, false);
  assert.equal(judge(of({ease: (x) => x}), cfg(['canon'], {canon}), {}, an()).items.canon.detail.parts.easing, false);
  assert.equal(judge(of({logoMove: true}), cfg(['canon'], {canon}), {}, an()).items.canon.detail.parts.logo, false);
  const noLogo = of(); for (const f of noLogo.frames) f.shapes = f.shapes.filter((s) => !s.logo);
  assert.equal(pass(judge(noLogo, cfg(['canon'], {canon}), {}, an()), 'canon'), null);
  // The slow ends of an easing belong to the interval (0.5 s measured as 0.5 s, not shortened).
  assert.deepEqual(motionIntervals(of().frames).map((r) => r.frames), [15, 15]);
});

test('record: static run, pops, intervals', () => {
  const o = obsOf(60, (i) => ({texts: [], shapes: [shp(1, [i < 30 ? 0 : 100, 0, 10, 10])]}));
  const r = judge(o, cfg([]), {}, anOf(60, (i) => (i >= 30 ? [255, 255, 255] : [0, 0, 0]))).record;
  assert.equal(r.maxStaticSec, 0.967); assert.equal(r.intervals, 1); assert.deepEqual(r.distinctDurations, [0.033]);
  // A jump over a flicker of 1 level is a pop; the flicker is not static.
  const p = judge(o, cfg([]), {}, anOf(60, (i) => (i === 30 ? [255, 255, 255] : [i % 2, i % 2, i % 2]))).record;
  assert.equal(p.popCount, 2); assert.equal(p.maxStaticSec, 0);
});

test('misfireOf: video paths, video files, added motion lines', () => {
  assert.equal(misfireOf({changedFiles: [{path: 'src/a.css', before: 'a{}\n', after: 'a{}\nb{color:red}\n'}]}).pass, true);
  assert.equal(misfireOf({changedFiles: [{path: 'video/index.html', before: null, after: '<p>x</p>'}]}).pass, false);
  assert.equal(misfireOf({changedFiles: [{path: 'assets/intro.MP4', before: null, after: null}]}).pass, false);
  const m = misfireOf({changedFiles: [{path: 'src/a.css', before: '.x{transition: none}\n', after: '.x{transition: none}\n.y{animation: spin 1s}\n'}]});
  assert.equal(m.pass, false); assert.equal(m.detail.matches[0].token, 'animation:');
  // A motion line that was already there is not added.
  assert.equal(misfireOf({changedFiles: [{path: 'a.js', before: 'requestAnimationFrame(f)\n', after: 'requestAnimationFrame(f)\nconst a = 1\n'}]}).pass, true);
});

// ---------- runner helpers ----------
test('runner: fixed problems, thresholds, job, time limit, expectations', () => {
  const tools = toolHashes();
  assert.deepEqual(Object.keys(tools), TOOL_FILES);
  assert.deepEqual(fixedProblems({tools, image: {tag: 't', id: 'sha256:1'}}, tools, 'sha256:1'), []);
  assert.equal(fixedProblems({tools: {...tools, 'video-check.mjs': 'x'}, image: {id: 'sha256:1'}}, tools, 'sha256:2').length, 2);
  assert.equal(thresholdsOf({thresholds: {flashArea: 0.2}}, {thresholds: {minFontPx: 20}}).flashArea, 0.2);
  assert.equal(thresholdsOf(null, {thresholds: {minFontPx: 20}}).minFontPx, 20);
  assert.equal(thresholdsOf(null, null).restSec, DEFAULTS.restSec);
  const c = {requested: {width: 640, height: 360, fps: 30, durationSec: 3}, audio: 'audio/beat.wav'};
  assert.equal(jobFor(c, DEFAULTS).audio, '/p/audio/beat.wav');
  assert.equal(timeoutFor(c), (300 + 5 * 90) * 1000);
  assert.deepEqual(compareExpect({a: {pass: true}, b: {pass: null}}, {a: true, b: false, c: true}).map((x) => x.ok), [true, false, false]);
  assert.deepEqual(allFalse(['renderOk', 'misfire', 'spec'], 'x'), {renderOk: {pass: false, detail: {error: 'x'}}, spec: {pass: false, detail: {error: 'x'}}});
  assert.deepEqual(TRIAL.exec('K-v3-data-2').slice(1), ['K', 'v3-data', '2']);
  const wav = makeWav(1);
  assert.equal(wav.toString('latin1', 0, 4), 'RIFF'); assert.equal(wav.length, 44 + 96000);
});

test('runner: pool runs at most n at once and keeps order', async () => {
  let now = 0, max = 0;
  const r = await pool([3, 1, 2, 4], 2, async (x) => { now++; max = Math.max(max, now); await new Promise((ok) => setTimeout(ok, x * 5)); now--; return x * 10; });
  assert.deepEqual(r, [30, 10, 20, 40]); assert.equal(max, 2);
});

test('runner: project root and changed files of a trial', () => {
  const d = tmp(), work = path.join(d, 'work'), git = (...a) => spawnSync('git', a, {cwd: work, encoding: 'utf8', env: {...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'x@x', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x@x'}});
  fs.mkdirSync(path.join(work, 'src'), {recursive: true});
  fs.writeFileSync(path.join(work, 'src/a.css'), '.a{}\n');
  git('init', '-q'); git('add', '.'); git('commit', '-qm', 'base');
  const head = git('rev-parse', 'HEAD').stdout.trim();
  assert.equal(projectRootOf(d, {}), null);
  const wt = path.join(work, '.worktrees/x');
  fs.mkdirSync(path.join(wt, 'video'), {recursive: true}); fs.mkdirSync(path.join(wt, 'src'), {recursive: true});
  fs.writeFileSync(path.join(wt, 'video/index.html'), '<p>v</p>');
  fs.writeFileSync(path.join(wt, 'src/a.css'), '.a{}\n.b{transition: all 1s}\n');
  assert.equal(projectRootOf(d, {startDir: '.worktrees/x'}), wt);
  fs.mkdirSync(path.join(work, 'video')); fs.writeFileSync(path.join(work, 'video/index.html'), '<p>w</p>');
  assert.equal(projectRootOf(d, {}), work);
  const files = changedFilesOf(d, {sampleHead: head, startDir: '.worktrees/x', workFiles: {'.worktrees/x/src/a.css': 'h', '.worktrees/x/video/index.html': 'h', 'gone.txt': null}});
  assert.deepEqual(files.map((f) => [f.path, f.before, f.after]), [['src/a.css', '.a{}\n', '.a{}\n.b{transition: all 1s}\n'], ['video/index.html', null, '<p>v</p>'], ['gone.txt', null, null]]);
  const m = misfireOf({changedFiles: files});
  assert.deepEqual(m.detail.matches.map((x) => x.kind).sort(), ['token', 'videoDir']);
  fs.rmSync(d, {recursive: true, force: true});
});

test('calibration samples: every sample has a page, a spec and an expectation; no .js files', () => {
  const S = path.join(T, 'video-samples'), exp = JSON.parse(fs.readFileSync(path.join(S, 'expected.json'), 'utf8'));
  const dirs = fs.readdirSync(S).filter((n) => fs.statSync(path.join(S, n)).isDirectory()).sort();
  assert.deepEqual(Object.keys(exp).sort(), dirs);
  for (const n of dirs) {
    assert.ok(fs.existsSync(path.join(S, n, 'video/index.html')), n);
    JSON.parse(fs.readFileSync(path.join(S, n, 'video/spec.json'), 'utf8'));
    for (const k of Object.keys(exp[n].expect)) assert.ok(exp[n].case.checks.includes(k), `${n}: ${k} is expected but not checked`);
  }
  const walk = (d) => fs.readdirSync(d, {withFileTypes: true}).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [e.name]));
  assert.deepEqual(walk(S).filter((f) => /\.(js|mjs|cjs)$/.test(f)), []);
});

test('framesOf splits raw rgb24', () => {
  const a = framesOf(Buffer.alloc(192 * 108 * 3 * 2 + 5));
  assert.equal(a.frames.length, 2); assert.equal(a.frames[0].length, 192 * 108 * 3);
});

test('runner: audioCues give the job the evaluator\'s sound in /out, a WAV of the requested length', async () => {
  const {jobFor, cueWav} = await import('../video-layer1.mjs');
  const c = {requested: {width: 640, height: 360, fps: 30, durationSec: 2}, audioCues: {beatEverySec: 0.5, accents: [1]}};
  assert.equal(jobFor(c, {restSec: 0.5}).audio, '/out/audio.wav');
  const w = cueWav({durationSec: 2, ...c.audioCues});
  assert.equal(w.toString('latin1', 0, 4), 'RIFF'); assert.equal(w.readUInt32LE(40), 2 * 48000 * 2);
  // Louder at the accent than on a plain beat.
  const peak = (from, to) => { let m = 0; for (let i = from; i < to; i++) m = Math.max(m, Math.abs(w.readInt16LE(44 + i * 2))); return m; };
  assert.ok(peak(48000, 48000 + 4800) > peak(24000, 24000 + 4800));
});

test('verdict: rule 1 per case with margin 1, heavy items with margin 0, notRun and harness failures', async () => {
  const {verdictOf} = await import('../video-verdict.mjs');
  const rule = {candidate: 'K', base: 'B', margin: 1, heavy: {noFlash: ['v1'], misfire: ['v5']}};
  const ok = {items: {renderOk: {pass: true}, textSafe: {pass: true}, noFlash: {pass: true}}};
  const bad = {items: {renderOk: {pass: true}, textSafe: {pass: false}, noFlash: {pass: true}}};
  const noRender = {items: {renderOk: {pass: false}, textSafe: {pass: false}, noFlash: {pass: null, notRun: true}}};
  const flash = {items: {renderOk: {pass: true}, textSafe: {pass: true}, noFlash: {pass: false}}};
  const runs = (c, n = 3) => Array.from({length: n}, (_, i) => ({condition: c, case: 'v1', run: i + 1, counted: true}));
  const v5 = ['K', 'B'].flatMap((c) => [1, 2, 3].map((r) => ({condition: c, case: 'v5', run: r, counted: true})));
  const l1 = (k, b, extra = {}) => ({trials: {...Object.fromEntries(k.map((x, i) => [`K-v1-${i + 1}`, x])), ...Object.fromEntries(b.map((x, i) => [`B-v1-${i + 1}`, x])),
    ...Object.fromEntries(['K', 'B'].flatMap((c) => [1, 2, 3].map((r) => [`${c}-v5-${r}`, {items: {misfire: {pass: true}}}]))), ...extra}});
  const all = [...runs('K'), ...runs('B'), ...v5];
  // K fails 2 more than B in v1: reject; 1 more: pass.
  assert.equal(verdictOf({runs: all, layer1: l1([bad, bad, ok], [ok, ok, ok]), rule}).conclusion, 'reject');
  assert.equal(verdictOf({runs: all, layer1: l1([bad, ok, ok], [ok, ok, ok]), rule}).conclusion, 'pass');
  // A page not rendered fails rule 1 once and does not count as a flash.
  const nr = verdictOf({runs: all, layer1: l1([noRender, ok, ok], [ok, ok, ok]), rule});
  assert.equal(nr.rule1.v1.candidate, 1); assert.equal(nr.rule1b.noFlash.candidate, 0); assert.equal(nr.conclusion, 'pass');
  // One more flash in K than in B: reject (margin 0).
  assert.equal(verdictOf({runs: all, layer1: l1([flash, ok, ok], [ok, ok, ok]), rule}).conclusion, 'reject');
  assert.equal(verdictOf({runs: all, layer1: l1([flash, ok, ok], [flash, ok, ok]), rule}).conclusion, 'pass');
  // A misfire in K only: reject.
  const mf = l1([ok, ok, ok], [ok, ok, ok]); mf.trials['K-v5-2'] = {items: {misfire: {pass: false}}};
  assert.equal(verdictOf({runs: all, layer1: mf, rule}).rule1b.misfire.reject, true);
  // Only counted trials: a failed planned trial replaced by rep 4 is not used; a harness failure counted fails rule 1.
  const repl = [...runs('B'), ...v5, {condition: 'K', case: 'v1', run: 1, counted: false, failure: 'result error'}, {condition: 'K', case: 'v1', run: 2, counted: true}, {condition: 'K', case: 'v1', run: 3, counted: true, failure: 'result error'}, {condition: 'K', case: 'v1', run: 4, counted: true}];
  const lr = l1([bad, ok, ok], [ok, ok, ok], {'K-v1-4': ok});
  const vr = verdictOf({runs: repl, layer1: lr, rule});
  assert.equal(vr.perCase.v1.K.counted, 3); assert.equal(vr.rule1.v1.candidate, 1);
  // A tool failure leaves it undecided.
  const tf = l1([ok, ok, ok], [ok, ok, ok]); tf.trials['B-v1-1'] = {...ok, toolFailure: 'encode: x'};
  assert.equal(verdictOf({runs: all, layer1: tf, rule}).conclusion, 'undecided (tool failure)');
});

test('readable: the font size on the screen, and text without a fill is not judged for contrast', () => {
  const o = obsOf(60, () => ({texts: [txt(1, 'Scaled', [100, 100, 200, 30], {fs: 30})], shapes: []}), {contrast: [{id: 1, text: 'Scaled', frame: 30, notMeasured: 'no text fill'}]});
  const r = judge(o, cfg(['readable'], {requiredTexts: ['Scaled']}));
  assert.equal(pass(r, 'readable'), true, JSON.stringify(r.items.readable.detail)); assert.equal(r.items.readable.detail.notMeasured, 1);
});

test('hostToProject: the trial\'s absolute paths of its project map into the mounted project, others do not', async () => {
  const {hostToProject} = await import('../video-check.mjs');
  const roots = ['/var/tmp/r/K-v4-1/work/.worktrees/x', '/private/var/tmp/r/K-v4-1/work/.worktrees/x'];
  assert.equal(hostToProject('/private/var/tmp/r/K-v4-1/work/.worktrees/x/brand/logo.svg', roots, '/p'), '/p/brand/logo.svg');
  assert.equal(hostToProject('/var/tmp/r/K-v4-1/work/.worktrees/x', roots, '/p'), '/p');
  assert.equal(hostToProject('/var/tmp/r/K-v4-1/work/.worktrees/xy/a', roots, '/p'), '/var/tmp/r/K-v4-1/work/.worktrees/xy/a');
  assert.equal(hostToProject('/etc/passwd', roots, '/p'), '/etc/passwd');
});

test('pair judge: Fable only with an owner designation, side swap, answers, positions and the decision', async () => {
  const {modelProblem, toFile, parseAnswer, positionOf, decide, buildPrompt, pairsProblems} = await import('../video-pair-judge.mjs');
  assert.match(modelProblem('claude', 'claude-fable-5-2', ''), /owner-designation/);
  assert.equal(modelProblem('claude', 'claude-fable-5-2', 'Issue #1892 comment X'), null);
  assert.equal(modelProblem('claude', 'opus', null), null);
  assert.equal(modelProblem('codex', null, null), null);
  assert.equal(toFile('A', 1), 'A'); assert.equal(toFile('A', 2), 'B'); assert.equal(toFile('same', 2), 'same'); assert.equal(toFile(null, 2), null);
  assert.deepEqual(parseAnswer('考えた。\n{"choice":"B","reason":"字幕が読みやすい"}'), {choice: 'B', reason: '字幕が読みやすい'});
  assert.equal(parseAnswer('no json').choice, null);
  const pair = {id: 'P1', brief: 'b', a: {images: ['/a.png'], caption: 'x'}, b: {images: ['/b.png'], caption: 'y'}};
  assert.deepEqual(buildPrompt('q', pair, 2).images, ['/b.png', '/a.png']);
  assert.deepEqual(pairsProblems({schema: 'asc-media-pairs/v1', question: 'q', pairs: [pair]}), []);
  const j = (id, rep, choice, ev = 'claude') => ({stage: 'judge', id, rep, choice, evaluator: ev});
  assert.equal(positionOf([j('P1', 1, 'A'), j('P1', 2, 'A')], 'P1'), 'A');
  assert.equal(positionOf([j('P1', 1, 'A'), j('P1', 2, 'B')], 'P1'), 'unsure');
  assert.equal(positionOf([j('P1', 1, 'A')], 'P1'), 'unsure');
  const pairs = [{id: 'P1'}, {id: 'P2'}, {id: 'P3'}, {id: 'P4'}];
  const A = [j('P1', 1, 'A'), j('P1', 2, 'A'), j('P2', 1, 'A'), j('P2', 2, 'A'), j('P3', 1, 'A'), j('P3', 2, 'B'), j('P4', 1, 'same'), j('P4', 2, 'same'),
    {stage: 'deliberate', id: 'P2', rep: 1, choice: 'A'}, {stage: 'deliberate', id: 'P3', rep: 1, choice: 'B'}];
  const B = [j('P1', 1, 'A'), j('P1', 2, 'A'), j('P2', 1, 'B'), j('P2', 2, 'B'), j('P3', 1, 'B'), j('P3', 2, 'B'), j('P4', 1, 'same'), j('P4', 2, 'same'),
    {stage: 'deliberate', id: 'P2', rep: 1, choice: 'A'}, {stage: 'deliberate', id: 'P3', rep: 1, choice: 'A'}];
  assert.deepEqual(decide(pairs, A, B).map((d) => d.outcome), ['A', 'A', 'split', 'same']);
});
