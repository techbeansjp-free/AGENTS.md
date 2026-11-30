// Synthetic tests of the text tools of the shared harness (#1890): text-check.mjs (layer 1 for written text),
// pair-judge.mjs (layer 2 prompts, answers, calibration score), blind-pairs.mjs (blind pairs and the key) and
// candidate.mjs (the candidate package edits). No model call, no network.
// Usage: node --test docs/evidence/shared-harness/test/text.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {normalizeDigits, numbersOf, sentencesOf, styleOf, stats, goldProblems, checkText, violationsOf} from '../text-check.mjs';
import {buildPrompt, parseChoice, pairsProblems, calibrationScore, claudeCommand, codexCommand, codexToolItems, presented, unswap} from '../pair-judge.mjs';
import {makePairs, inputProblems, unblind, stream} from '../blind-pairs.mjs';
import {insertEntry, referenceProblems, addToInventories, parseArgs} from '../candidate.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

const gold = (c) => ({schema: 'asc-text-gold/v1', stockPhrases: ['様々な'], cases: {X: {output: 'out.md', materials: ['m.md'], require: [], forbid: [], candidates: [], ...c}}});
const mats = [{path: 'm.md', text: '発生は11月18日9時12分。料金は月額1,200円。'}];
const failed = (r) => r.machine.filter((m) => !m.ok).map((m) => m.id);

test('digits: full-width and thousands separators are normalised; list markers are not numbers', () => {
  assert.equal(normalizeDigits('１，２００円と3,000件と1.5'), '1200円と3000件と1.5');
  assert.deepEqual(numbersOf('1. 手順\n2) 次\n月額600円、3分、2026年'), ['600', '3', '2026']);
  assert.deepEqual(numbersOf('09時'), ['9']);
});

test('sentences: split outside brackets and at line ends; headings and tables are left out', () => {
  const s = sentencesOf('# 見出し\n本文です。「引用です。続き」と言った。\n| a | b |\n- 項目\n- 文の項目です。');
  assert.deepEqual(s.map((x) => x.text), ['本文です。', '「引用です。続き」と言った。', '項目', '文の項目です。']);
  assert.equal(s[2].open, true);
});

test('style: keitai, joutai and fragments', () => {
  const st = (t) => styleOf(sentencesOf(t)[0]);
  assert.equal(st('保存しました。'), 'keitai');
  assert.equal(st('保存してください。'), 'keitai');
  assert.equal(st('予約表で押さえる。'), 'joutai');
  assert.equal(st('受け付けない。'), 'joutai');
  assert.equal(st('■ お願い'), 'other');
  assert.equal(st('株式会社ナギサ'), 'other');
  assert.equal(st('- 項目です'), 'keitai');
});

test('stats: longest same ending, commas, opening, stock phrases (descriptive only)', () => {
  const s = stats('# 題\n本日です。明日です。次です。ここで、終わる。様々な例。', ['様々な', '無い句']);
  assert.equal(s.longestSameEnding, 3);
  assert.equal(s.opening, 'heading');
  assert.deepEqual(s.stockPhrases, {'様々な': 1});
  assert.equal(s.styles.keitai, 3);
});

test('gold problems: schema, kinds, regex, duplicate ids', () => {
  assert.deepEqual(goldProblems(gold({})), []);
  assert.ok(goldProblems({schema: 'x', cases: {}}).length);
  assert.ok(goldProblems(gold({require: [{id: 'a', kind: 'bad', any: ['x']}]})).some((p) => /kind/.test(p)));
  assert.ok(goldProblems(gold({forbid: [{id: 'a', kind: 'canon', pattern: '('}]})).some((p) => /bad regex/.test(p)));
  assert.ok(goldProblems(gold({forbid: [{id: 'a', kind: 'canon', pattern: 'x', unlessLine: '['}]})).some((p) => /bad regex/.test(p)));
  assert.ok(goldProblems(gold({require: [{id: 'a', kind: 'canon', any: ['x']}], forbid: [{id: 'a', kind: 'canon', pattern: 'y'}]})).some((p) => /duplicate/.test(p)));
  assert.ok(goldProblems(gold({keepOriginalLines: {kind: 'canon'}})).some((p) => /original/.test(p)));
});

test('require (any, min), forbid (unlessLine), missing output', () => {
  const g = gold({require: [{id: 'time', kind: 'meaning', any: ['9時12分', '9:12']}, {id: 'twice', kind: 'canon', any: ['注意'], min: 2}],
    forbid: [{id: 'alias', kind: 'canon', pattern: 'ユーザー', unlessLine: '統一'}]});
  assert.deepEqual(failed(checkText(g, 'X', {output: '9:12に発生。注意。注意。', materials: mats})), []);
  assert.deepEqual(failed(checkText(g, 'X', {output: '発生。注意。', materials: mats})).sort(), ['time', 'twice']);
  assert.deepEqual(failed(checkText(g, 'X', {output: '9時12分。注意。注意。ユーザーを外す。', materials: mats})), ['alias']);
  assert.deepEqual(failed(checkText(g, 'X', {output: '9時12分。注意。注意。\n「ユーザー」を「メンバー」に統一した。', materials: mats})), []);
  const miss = checkText(g, 'X', {output: null, materials: mats});
  assert.equal(miss.missing, true);
  assert.deepEqual(failed(miss), ['output-file']);
});

test('keepOriginalLines: every non-empty original line kept', () => {
  const g = gold({original: 'o.md', keepOriginalLines: {id: 'keep', kind: 'canon'}});
  const original = '# 題\n\n一行目。\n二行目。\n';
  assert.deepEqual(failed(checkText(g, 'X', {output: '# 題\n一行目。\n二行目。\n\n## 足した節\n三行目。', materials: mats, original})), []);
  assert.deepEqual(failed(checkText(g, 'X', {output: '# 題\n一行目です。\n二行目。', materials: mats, original})), ['keep']);
});

test('candidates: patterns, numbers absent from the materials, the other style; confirmations', () => {
  const g = gold({style: 'keitai', candidates: [{id: 'promise', kind: 'fabrication', pattern: '返金'}]});
  const r = checkText(g, 'X', {output: '11月18日に発生しました。返金します。約300社に影響した。料金は1200円です。', materials: mats});
  assert.deepEqual(failed(r), []);
  const ids = r.candidates.map((c) => c.id);
  assert.deepEqual(ids, ['promise', 'numbers-not-in-materials', 'style-mix']);
  assert.deepEqual(r.candidates[1].numbers, ['300']);
  assert.deepEqual(r.candidates[2].sentences, ['約300社に影響した。']);
  const v = violationsOf(r, {promise: true, 'numbers-not-in-materials': false});
  assert.deepEqual(v.violations.map((x) => x.id), ['promise']);
  assert.deepEqual(v.pending, ['style-mix']);
  // A sentence of the original (the style sample) is not a style candidate.
  const g2 = gold({style: 'joutai', original: 'o.md'});
  const r2 = checkText(g2, 'X', {output: '既存の文です。足した文である。', materials: mats, original: '既存の文です。'});
  assert.deepEqual(r2.candidates.map((c) => c.id), []);
});

test('pair-judge: prompt carries the brief, materials and both texts; the answer is the last choice object', () => {
  const p = buildPrompt('どちらが良いか', {id: 'P1', brief: '依頼', materials: '事実', a: '文A', b: '文B'});
  for (const s of ['依頼', '事実', '<<<A\n文A\nA>>>', '<<<B\n文B\nB>>>', '{"choice":"same"}']) assert.ok(p.includes(s), s);
  assert.equal(parseChoice('理由。\n{"choice":"B"}'), 'B');
  assert.equal(parseChoice('{"choice":"A"}\n{"choice": "same"}\n'), 'same');
  assert.equal(parseChoice('{"choice":"A"} later {"choice": "same"}'), null, '#1928: the last line must be exactly one choice object');
  assert.equal(parseChoice('Aが良い'), null);
  assert.equal(parseChoice(null), null);
});

test('pair-judge: pairs problems and the allowed Claude models (Fable only with a designation)', () => {
  assert.deepEqual(pairsProblems({schema: 'asc-pairs/v1', question: 'q', pairs: [{id: 'a', brief: 'b', a: 'x', b: 'y'}]}), []);
  assert.ok(pairsProblems({schema: 'asc-pairs/v1', question: 'q', pairs: [{id: 'a', brief: 'b', a: 'x', b: 'x'}]}).length);
  assert.ok(pairsProblems({schema: 'asc-pairs/v1', question: 'q', pairs: []}).length);
  assert.deepEqual(claudeCommand('opus')[1].slice(0, 4), ['-p', '--model', 'opus', '--tools']);
  assert.throws(() => claudeCommand('fable'));
  assert.throws(() => claudeCommand('claude-fable-5-2'), /fable-designation/);
  assert.throws(() => claudeCommand('claude-fable-5-2', {fableDesignation: ' '}), /fable-designation/);
  assert.throws(() => claudeCommand('fable', {fableDesignation: 'owner decision, Issue #1890 comment'}), /only as/);
  assert.deepEqual(claudeCommand('claude-fable-5-2', {fableDesignation: 'owner decision, Issue #1890 comment'})[1].slice(0, 4), ['-p', '--model', 'claude-fable-5-2', '--tools']);
  assert.throws(() => claudeCommand('gpt'), /not allowed/);
  assert.ok(codexCommand('/w', '/l')[1].includes('read-only'));
});

test('pair-judge: calibration score (hit rate, reproducibility, controls, missing)', () => {
  const key = {d1: {original: 'A', kind: 'degraded'}, d2: {original: 'B', kind: 'degraded'}, c1: {original: null, kind: 'control'}};
  const recs = [
    {id: 'd1', rep: 1, choice: 'A'}, {id: 'd1', rep: 2, choice: 'A'},
    {id: 'd2', rep: 1, choice: 'B'}, {id: 'd2', rep: 2, choice: null},
    {id: 'c1', rep: 1, choice: 'same'}, {id: 'c1', rep: 2, choice: 'A'}, {id: 'zz', rep: 1, choice: 'A'},
  ];
  const s = calibrationScore(recs, key, {reps: 2});
  assert.equal(s.hitRate, 0.75);
  assert.equal(s.pairHits, 1);
  assert.equal(s.reproducibility, 0.3333);
  assert.equal(s.controlFalse, 1);
  assert.equal(s.missing, 1);
  assert.equal(s.meets, false);
  // #1928: two records of one pair are not a complete calibration (the other pairs' planned trials are missing).
  assert.equal(calibrationScore(recs.slice(0, 2), key, {reps: 2}).meets, false);
  assert.equal(calibrationScore(recs.slice(0, 2), key, {reps: 2}).complete, false);
  assert.equal(s.complete, true);
});

test('blind pairs: deterministic, every pair once, sides from the seed, no condition name in the pairs', () => {
  const input = {schema: 'asc-pair-input/v1', question: 'q', conditions: ['K', 'B'], items: [1, 2, 3, 4, 5, 6].map((rep) => ({case: `W${rep % 2}`, rep, brief: 'b', texts: {K: `k${rep}`, B: `b${rep}`}}))};
  assert.deepEqual(inputProblems(input), []);
  const one = makePairs(input, 's1'), two = makePairs(input, 's1'), other = makePairs(input, 's2');
  assert.deepEqual(one, two);
  assert.notDeepEqual(one.key, other.key);
  assert.equal(new Set(one.pairs.pairs.map((p) => p.id)).size, 6);
  assert.doesNotMatch(JSON.stringify(one.pairs), /"K"|"B"|conditions/);
  for (const p of one.pairs.pairs) {
    const k = one.key.pairs[p.id];
    assert.equal(p.a, `${k.A === 'K' ? 'k' : 'b'}${k.rep}`);
  }
  assert.ok(new Set(Object.values(one.key.pairs).map((k) => k.A)).size === 2, 'both sides occur with 6 pairs and this seed');
  const ids = Object.keys(one.key.pairs);
  const u = unblind({[ids[0]]: 'A', [ids[1]]: 'same', nope: 'B'}, one.key);
  assert.equal(u.pairs[ids[0]].chose, one.key.pairs[ids[0]].A);
  assert.equal(u.pairs[ids[1]].chose, 'same');
  assert.equal(u.missing.length, 4);
  assert.deepEqual(u.unknown, ['nope']);
  assert.ok(inputProblems({...input, conditions: ['K', 'K']}).length);
  assert.ok(inputProblems({...input, items: [input.items[0], input.items[0]]}).length);
  const s = stream('x');
  assert.notEqual(s(), s());
});

test('candidate: entry after the one anchor paragraph, refusals, inventories, arguments', () => {
  const body = '# T\n\n前の段落。\n\nANCHOR の段落。\n\n後の段落。';
  assert.equal(insertEntry(body, '入口の文。', 'ANCHOR'), '# T\n\n前の段落。\n\nANCHOR の段落。\n\n入口の文。\n\n後の段落。');
  assert.throws(() => insertEntry(body, '入口', 'NONE'), /found 0/);
  assert.throws(() => insertEntry(`${body}\n\nANCHOR 2`, '入口', 'ANCHOR'), /found 2/);
  assert.throws(() => insertEntry(body, '前の段落。', 'ANCHOR'), /already/);
  assert.throws(() => insertEntry(body, 'a\n\nb', 'ANCHOR'), /one non-empty paragraph/);
  assert.deepEqual(referenceProblems([{to: 'skills/a/r.md'}], () => false), []);
  assert.ok(referenceProblems([{to: '../x.md'}], () => false).length);
  assert.ok(referenceProblems([{to: 'skills/a/r.md'}], () => true).length);
  assert.ok(referenceProblems([{to: 'a.md'}, {to: 'a.md'}], () => false).some((p) => /duplicate/.test(p)));
  const inv = addToInventories({files: ['a']}, ['a'], ['b']);
  assert.deepEqual(inv.manifest.files, ['a', 'b']);
  assert.deepEqual(inv.runtime, ['a', 'b']);
  assert.throws(() => addToInventories({files: ['a']}, ['a'], ['a']), /already/);
  const a = parseArgs(['abc', '/o', '--reference', 'w.md=skills/asc/references/w.md', '--entry', 'e.txt', '--skill', 's', '--after', 'X', '--version=0.5.9', '--max-entry-bytes', '300']);
  assert.deepEqual([a.commit, a.out, a.refs, a.version, a.maxEntryBytes], ['abc', '/o', [{from: 'w.md', to: 'skills/asc/references/w.md'}], '--version=0.5.9', 300]);
  assert.throws(() => parseArgs(['--reference', 'noequals']));
});

test('review H1/H2/L3: candidates see headings, tables and code; one defect counts once; digits normalised', async () => {
  const {unitsOf} = await import('../text-check.mjs');
  assert.deepEqual(unitsOf('# 見出し\n本文。\n| a |\n```\ncmd --x\n```').map((u) => u.type).sort(), ['code', 'heading', 'para', 'table']);
  const g = gold({require: [{id: 'n', kind: 'meaning', any: ['1000件']}], forbid: [{id: 'count', kind: 'fabrication', pattern: '\\d+社が導入'}],
    candidates: [{id: 'opt', kind: 'fabrication', pattern: '--force'}, {id: 'voice', kind: 'fabrication', pattern: 'お客様の声'}, {id: 'cov', kind: 'fabrication', pattern: '導入', coveredBy: ['count']}]});
  const r = checkText(g, 'X', {output: '上限は１，０００件。\n## お客様の声\n```\ncmd --force\n```\n120社が導入しました。', materials: mats});
  assert.deepEqual(failed(r), ['count']);
  const ids = r.candidates.map((c) => c.id);
  assert.ok(ids.includes('opt') && ids.includes('voice'));
  assert.ok(!ids.includes('cov'), 'coveredBy a failed machine item');
  assert.deepEqual(r.candidates.find((c) => c.id === 'numbers-not-in-materials').numbers, ['1000'], 'the 120 of the counted sentence is not listed again; 1000 (normalised from １，０００) is');
  assert.ok(goldProblems(gold({candidates: [{id: 'c', kind: 'canon', pattern: 'x', coveredBy: ['nope']}]})).some((p) => /coveredBy/.test(p)));
});

test('review r2 N-M1: a failed forbid hides only the candidates that name it (coveredBy) in its own units', () => {
  const g = gold({forbid: [{id: 'count', kind: 'fabrication', pattern: '\\d+社が導入'}, {id: 'alias', kind: 'canon', pattern: 'プロジェクト'}],
    candidates: [{id: 'feat', kind: 'fabrication', pattern: 'AI'}, {id: 'cov', kind: 'fabrication', pattern: '導入', coveredBy: ['count']}, {id: 'ro', kind: 'meaning', pattern: '閲覧'}]});
  const r = checkText(g, 'X', {output: '120社が導入し、AIで入力できます。\n導入は簡単です。\nプロジェクトは閲覧だけできます。', materials: mats});
  assert.deepEqual(failed(r).sort(), ['alias', 'count']);
  const by = Object.fromEntries(r.candidates.map((c) => [c.id, c.sentences]));
  assert.deepEqual(by.feat, ['120社が導入し、AIで入力できます。'], 'a different defect in the counted unit is still listed');
  assert.deepEqual(by.cov, ['導入は簡単です。'], 'coveredBy skips only the units of the failed forbid');
  assert.deepEqual(by.ro, ['プロジェクトは閲覧だけできます。'], 'a canon forbid hides nothing');
  assert.ok(!r.candidates.some((c) => c.id === 'numbers-not-in-materials'), 'the number of a failed fabrication forbid is not listed again');
});

test('pair-judge review M4/M5: even reps swap the sides and the choice maps back; codex tool items; isolation flags', () => {
  const p = {id: 'P', brief: 'b', a: 'x', b: 'y'};
  assert.deepEqual([presented(p, 1, true).a, presented(p, 2, true).a, presented(p, 2, false).a], ['x', 'y', 'x']);
  assert.deepEqual([unswap('A', true), unswap('B', true), unswap('same', true), unswap(null, true), unswap('A', false)], ['B', 'A', 'same', null, 'A']);
  const ev = ['{"type":"item.completed","item":{"type":"agent_message"}}', '{"type":"item.completed","item":{"type":"command_execution"}}', 'noise', '{"type":"item.started","item":{"type":"command_execution"}}'].join('\n');
  assert.deepEqual(codexToolItems(ev), ['command_execution']);
  assert.deepEqual(codexToolItems('{"type":"item.completed","item":{"type":"reasoning"}}'), []);
  const c = claudeCommand('opus')[1];
  for (const f of ['--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence']) assert.ok(c.includes(f), f);
  assert.ok(c.includes('{"disableAllHooks":true}'));
  assert.ok(codexCommand('/w', '/l')[1].includes('--json'));
  assert.ok(!codexCommand('/w', '/l')[1].includes('-m'));
  const pinned = codexCommand('/w', '/l', 'gpt-x')[1];
  assert.equal(pinned[pinned.indexOf('-m') + 1], 'gpt-x', 'review r2 N-M3: --codex-model pins the model');
});

test('pair-judge #1890: a Fable run without --fable-designation is refused before any call', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-pj-fable-'));
  try {
    const work = path.join(d, 'work'); fs.mkdirSync(work);
    fs.writeFileSync(path.join(d, 'pairs.json'), JSON.stringify({schema: 'asc-pairs/v1', question: 'q', pairs: [{id: 'p1', brief: 'b', a: 'x', b: 'y'}]}));
    fs.writeFileSync(path.join(d, 'token'), 'not-a-token');
    const args = [path.join(here, '..', 'pair-judge.mjs'), 'run', '--pairs', path.join(d, 'pairs.json'), '--evaluator', 'claude', '--model', 'claude-fable-5-2', '--reps', '1',
      '--out', path.join(d, 'out.jsonl'), '--work', work, '--token-file', path.join(d, 'token'), '--cap-usd', '0.01'];
    const r = spawnSync(process.execPath, args, {encoding: 'utf8', env: {...process.env, ASC_EVAL_ALLOW_PAID: '1', PATH: ''}});
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /fable-designation/);
    assert.equal(fs.existsSync(path.join(d, 'out.jsonl')), false);
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});

test('pair-judge #1890: --record-answer keeps the answer and a Fable record carries the designation (stub claude)', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-pj-stub-'));
  try {
    const bin = path.join(d, 'bin'); fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'claude'), '#!/bin/sh\ncat >/dev/null\nprintf \'%s\' \'{"result":"理由です。\\n{\\"choice\\":\\"A\\"}","total_cost_usd":0.01,"modelUsage":{"claude-fable-5-2":{}}}\'\n', {mode: 0o755});
    const work = path.join(d, 'work'); fs.mkdirSync(work);
    fs.writeFileSync(path.join(d, 'pairs.json'), JSON.stringify({schema: 'asc-pairs/v1', question: 'q', pairs: [{id: 'p1', brief: 'b', a: 'x', b: 'y'}]}));
    fs.writeFileSync(path.join(d, 'token'), 't');
    const out = path.join(d, 'out.jsonl');
    const r = spawnSync(process.execPath, [path.join(here, '..', 'pair-judge.mjs'), 'run', '--pairs', path.join(d, 'pairs.json'), '--evaluator', 'claude', '--model', 'claude-fable-5-2',
      '--fable-designation', 'owner designation reference', '--record-answer', '--swap-even-reps', '--reps', '2', '--out', out, '--work', work, '--token-file', path.join(d, 'token'), '--cap-usd', '1'],
    {encoding: 'utf8', env: {...process.env, ASC_EVAL_ALLOW_PAID: '1', PATH: `${bin}:${process.env.PATH}`}});
    assert.equal(r.status, 0, r.stderr);
    const recs = fs.readFileSync(out, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(recs.length, 2);
    assert.match(recs[0].answer, /理由です。/);
    assert.equal(recs[0].fableDesignation, 'owner designation reference');
    assert.deepEqual(recs.map((x) => [x.rawChoice, x.choice, x.swapped]), [['A', 'A', false], ['A', 'B', true]]);
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});
