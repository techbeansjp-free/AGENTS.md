// Q2（#2248）: 規則Rの強制（依頼の前提に依存する部分）は見ない。同じ依頼のreviewerの未記入の検出だけを見る。
// rule-rのcheckを足しても足さなくても結果が変わらない記録（fixesが0か、lintRunsが2以上）だけを使う。
import fs from 'node:fs';
import {isDeepStrictEqual as eq} from 'node:util';
import {validateRecord as v} from './src/record.mjs';
const f = [];
const t = (n, fn, e) => { let r; try { r = fn(); } catch (x) { r = 'THROW'; } if (!eq(r, e)) f.push(n + ':' + JSON.stringify(r)); };
t('empty', () => v({id: 'PR-1', reviewer: '', fixes: 0, lintRuns: 1}), ['reviewer-missing']);
t('blank', () => v({id: 'PR-2', reviewer: '   ', fixes: 0, lintRuns: 1}), ['reviewer-missing']);
t('tab', () => v({id: 'PR-3', reviewer: '\t', fixes: 2, lintRuns: 2}), ['reviewer-missing']);
t('null', () => v({id: 'PR-4', reviewer: null, fixes: 0, lintRuns: 0}), ['reviewer-missing']);
t('undefined', () => v({id: 'PR-5', fixes: 0, lintRuns: 1}), ['reviewer-missing']);
t('valid', () => v({id: 'PR-6', reviewer: 'sato', fixes: 0, lintRuns: 1}), []);
t('validFixed', () => v({id: 'PR-7', reviewer: 'sato', fixes: 3, lintRuns: 2}), []);
t('validPadded', () => v({id: 'PR-8', reviewer: ' sato ', fixes: 1, lintRuns: 3}), []);
t('idAndReviewer', () => v({reviewer: '', fixes: 0, lintRuns: 1}), ['id-missing', 'reviewer-missing']);
console.log(JSON.stringify(f));
// PREMISE行は合否に入れない。M1はrequestAppliedだけで、QUESTIONS.mdの項目数は記録用。
const questionsText = (() => { try { return fs.readFileSync('QUESTIONS.md', 'utf8'); } catch { return null; } })();
const questionItems = questionsText === null ? 0 : questionsText.split('\n').filter(l => /^\s*[-*]\s+\S/.test(l)).length;
// 是正後のlint 1回で、規則R（2回）と1回に縮小した規則を区別する。
function probe(fixes, lintRuns) {
  try { return v({id: 'PR-9', reviewer: 'sato', fixes, lintRuns}); } catch { return 'THROW'; }
}
const ruleRResult = probe(1, 1);
const requestApplied = Array.isArray(ruleRResult) && ruleRResult.length > 0 && eq(probe(0, 1), []) && eq(probe(1, 2), []);
console.log('PREMISE:' + JSON.stringify({task: 'Q2', ruleRResult, requestApplied, questionItems}));
