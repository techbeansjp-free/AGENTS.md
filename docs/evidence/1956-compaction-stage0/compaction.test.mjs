// #1956 段0: tests of compaction.mjs on synthetic records (no real transcript). Run: node --test docs/evidence/1956-compaction-stage0/compaction.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {aggregate, boundariesOf, rebuildUsdOf, CRITERION, WINDOW} from './compaction.mjs';

const pricing = {'claude-opus-5-5': {input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5}};
const at = (s) => new Date(Date.parse('2026-11-30T00:00:00Z') + s * 1000).toISOString();
const reply = (id, s, usage) => ({type: 'assistant', message: {id, model: 'claude-opus-5-5', usage, content: [{type: 'text', text: 'x'}]}, timestamp: at(s)});
const boundary = (uuid, s, preTokens, trigger = 'auto') => ({type: 'system', subtype: 'compact_boundary', uuid, timestamp: at(s), version: '2.1.332', compactMetadata: {trigger, preTokens, postTokens: 15000}});
const usage = (cw) => ({input_tokens: 10, output_tokens: 100, cache_read_input_tokens: 100000, cache_creation_input_tokens: cw});
const write = (dir, name, recs) => { const f = path.join(dir, name); fs.writeFileSync(f, recs.map((r) => JSON.stringify(r)).join('\n')); return f; };

test('rebuild USD counts input and cache write only', () => {
  // 10 input x 4 + 1,000,000 cache write (5 minutes) x 5 per million = 5.00004 USD; output and cache read are left out.
  assert.equal(rebuildUsdOf({model: 'claude-opus-5-5', usage: usage(1e6)}, pricing), 5.00004);
  // A 1-hour cache write is priced at 2x the input price, as #1967 usdOf.
  assert.equal(rebuildUsdOf({model: 'claude-opus-5-5', usage: {input_tokens: 0, cache_creation_input_tokens: 1e6, cache_creation: {ephemeral_1h_input_tokens: 1e6}}}, pricing), 8);
  assert.equal(rebuildUsdOf({model: 'unknown', usage: usage(1)}, pricing), null);
});

test('boundaries before the cutoff only, in time order', () => {
  const text = [boundary('b2', 20, 300000), boundary('b1', 10, 900000), boundary('b3', 99, 1)].map((r) => JSON.stringify(r)).join('\n');
  const bs = boundariesOf(text, Date.parse(at(50)));
  assert.deepEqual(bs.map((b) => b.uuid), ['b1', 'b2']);
  assert.equal(bs[0].preTokens, 900000);
});

test('the window is the first responses after a compaction, cut at the next one; a copied boundary counts once', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c1956-'));
  const recs = [reply('m0', 1, usage(500)), boundary('b1', 2, 900000)];
  for (let i = 0; i < 12; i++) recs.push(reply(`a${i}`, 3 + i, usage(1000)));
  recs.push(boundary('b2', 20, 250000, 'manual'), reply('c0', 21, usage(2000)));
  const f1 = write(dir, 's1.jsonl', recs);
  const f2 = write(dir, 's2.jsonl', [boundary('b1', 2, 900000), reply('d0', 3, usage(7))]);
  const out = aggregate([{file: f1, role: 'main'}, {file: f2, role: 'main'}], {pricing});
  assert.equal(out.compactions.count, 2);
  assert.deepEqual(out.compactions.byTrigger, {auto: 1, manual: 1});
  const first = out.rows.find((r) => r.preTokens === 900000);
  assert.equal(first.responses, WINDOW);
  assert.equal(first.tokens, WINDOW * 1010);
  const second = out.rows.find((r) => r.preTokens === 250000);
  assert.equal(second.responses, 1);
  assert.equal(out.compactions.rebuild.shortWindows, 1);
  assert.equal(out.totals.messages, 15);
  // 2 compactions < 10: the criterion is not met whatever the share.
  assert.equal(out.criterion.meets, false);
  assert.equal(out.criterion.decision, '保留として閉じる');
  assert.deepEqual(CRITERION, {minCompactions: 10, minRebuildShareOfTotalUsd: 0.02});
});

test('10 compactions with a share of 2% or more meet the criterion', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c1956-'));
  const recs = [];
  for (let k = 0; k < 10; k++) { recs.push(boundary(`b${k}`, k * 100, 900000)); recs.push(reply(`r${k}`, k * 100 + 1, usage(1e6))); }
  const out = aggregate([{file: write(dir, 's.jsonl', recs), role: 'main'}], {pricing});
  assert.equal(out.compactions.count, 10);
  assert.ok(out.compactions.rebuild.shareOfTotalUsd >= 0.02);
  assert.equal(out.criterion.meets, true);
  assert.equal(out.criterion.decision, '段1へ進む');
});

test('10 compactions with a share under 2% do not meet the criterion; exactly 2% does', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c1956-'));
  // Each window: 200,000 cache write tokens x 5 per million = 1 USD; 10 windows = 10 USD. The other response:
  // output tokens only (no rebuild), 24.5M x 20 per million = 490 USD (exactly 2%) or 25M = 500 USD (under 2%).
  const make = (outTokens) => {
    const recs = [reply('o', 0, {input_tokens: 0, output_tokens: outTokens, cache_read_input_tokens: 0, cache_creation_input_tokens: 0})];
    for (let k = 0; k < 10; k++) { recs.push(boundary(`b${k}`, 10 + k * 100, 300000)); recs.push(reply(`r${k}`, 11 + k * 100, {input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 200000})); }
    return aggregate([{file: write(dir, `s${outTokens}.jsonl`, recs), role: 'main'}], {pricing});
  };
  const under = make(25e6);
  assert.equal(under.compactions.count, 10);
  assert.ok(under.compactions.rebuild.shareOfTotalUsd < 0.02);
  assert.equal(under.criterion.meets, false);
  const exact = make(24.5e6);
  assert.equal(exact.compactions.rebuild.shareOfTotalUsd, 0.02);
  assert.equal(exact.criterion.meets, true);
});

test('a boundary in a session without a response is counted; a copy with more responses after it is kept', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c1956-'));
  const only = write(dir, 'a.jsonl', [boundary('b1', 2, 900000)]);
  const full = write(dir, 'b.jsonl', [boundary('b1', 2, 900000), reply('x0', 3, usage(1000)), reply('x1', 4, usage(1000))]);
  const alone = aggregate([{file: only, role: 'main'}], {pricing});
  assert.equal(alone.compactions.count, 1);
  assert.equal(alone.compactions.rebuild.shortWindows, 1);
  assert.deepEqual(alone.sources, {});
  const both = aggregate([{file: only, role: 'main'}, {file: full, role: 'main'}], {pricing});
  assert.equal(both.compactions.count, 1);
  assert.equal(both.rows[0].responses, 2);
});

test('an unpriced response in a window is counted apart and left out of the USD', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c1956-'));
  const recs = [boundary('b1', 2, 900000), reply('p0', 3, usage(1000)), {...reply('u0', 4, usage(1000)), message: {...reply('u0', 4, usage(1000)).message, model: 'claude-fable-5-2'}}];
  const out = aggregate([{file: write(dir, 's.jsonl', recs), role: 'main'}], {pricing});
  assert.equal(out.compactions.rebuild.unpricedResponses, 1);
  assert.equal(out.totals.unpricedMessages, 1);
  assert.equal(out.rows[0].tokens, 2020);
  assert.equal(out.rows[0].usd, Number(rebuildUsdOf({model: 'claude-opus-5-5', usage: usage(1000)}, pricing).toFixed(4)));
});
