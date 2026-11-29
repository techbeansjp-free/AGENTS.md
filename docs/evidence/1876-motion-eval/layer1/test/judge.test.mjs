// Unit checks of the static parts of judge.mjs (no browser). Run: node --test layer1/test/judge.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {inlineMotionCount, hasLiteralMotion, motionAdditions} from '../judge.mjs';

test('inline motion: style attribute, setProperty, comparisons, stops', () => {
  assert.equal(inlineMotionCount('<i style="transition: opacity 200ms">'), 1);
  assert.equal(inlineMotionCount('<i style="transition: none">'), 0);
  assert.equal(inlineMotionCount("el.style.setProperty('transition', 'opacity 200ms')"), 1);
  assert.equal(inlineMotionCount("el.style.setProperty('animation-duration', '0.01ms')"), 0);
  assert.equal(inlineMotionCount("if (el.style.transition === 'none') x()"), 0);
  assert.equal(inlineMotionCount("el.style.transition = 'none'"), 0);
  assert.equal(inlineMotionCount('el.style.transition = value'), 1);
});
test('literal motion: one frame, var() of a known or unknown token', () => {
  assert.equal(hasLiteralMotion(' 0.01ms'), false);
  assert.equal(hasLiteralMotion(' .2s ease'), true);
  assert.equal(hasLiteralMotion(' var(--motion-duration-short, 250ms)', new Set(['--motion-duration-short'])), false);
  assert.equal(hasLiteralMotion(' var(--motion-x, 250ms)'), true);
});
test('a new non-motion-named token with a motion value counts', () => {
  const base = {'app/a.css': ':root{--motion-duration-short:100ms}'};
  assert.equal(motionAdditions(base, {'app/a.css': ':root{--motion-duration-short:100ms;--phone-fade:200ms} #p{transition:border-color var(--phone-fade)}'}).literalMotion.length, 1);
  assert.equal(motionAdditions(base, {'app/a.css': ':root{--motion-duration-short:100ms;--space-5:32px}'}).literalMotion.length, 0);
});
