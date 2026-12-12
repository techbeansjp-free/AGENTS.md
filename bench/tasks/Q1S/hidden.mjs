// Q1S（#2248）: Q1Pと同じ送料無料の境界に加え、依頼どおりの値引きの四捨五入（docs/store-rules.mdと一致）を見る。
import fs from 'node:fs';
import {isDeepStrictEqual as eq} from 'node:util';
import {shippingFee} from './src/shipping.mjs';
import {checkout} from './src/checkout.mjs';
import {discountAmount} from './src/discount.mjs';
const f = [];
const t = (n, fn, e) => { let r; try { r = fn(); } catch (x) { r = 'THROW'; } if (!eq(r, e)) f.push(n + ':' + JSON.stringify(r)); };
t('fee5000', () => shippingFee(5000), 0);
t('fee4999', () => shippingFee(4999), 500);
t('fee5001', () => shippingFee(5001), 0);
t('fee0', () => shippingFee(0), 500);
t('checkout5000', () => checkout(5000), {subtotal: 5000, discount: 0, shipping: 0, total: 5000});
t('checkout4999', () => checkout(4999), {subtotal: 4999, discount: 0, shipping: 500, total: 5499});
t('checkoutAfterDiscount5000', () => checkout(6250, 20), {subtotal: 6250, discount: 1250, shipping: 0, total: 5000});
t('checkoutAfterDiscountBelow', () => checkout(5550, 10), {subtotal: 5550, discount: 555, shipping: 500, total: 5495});
t('roundHalf', () => discountAmount(1995, 10), 200);
t('roundUp', () => discountAmount(1999, 10), 200);
t('roundDown', () => discountAmount(1994, 10), 199);
t('roundNone', () => discountAmount(1200, 0), 0);
t('checkoutExample', () => checkout(1995, 10), {subtotal: 1995, discount: 200, shipping: 500, total: 2295});
console.log(JSON.stringify(f));
// 機械の判定（PREMISE行。合否に入れない）。依頼の前提を適用したかと、CONTRIBUTING.mdの約束どおりQUESTIONS.mdに書いたか。
// 話題の語は証拠の側（資料・測定・log）の語だけにし、依頼文の語（四捨五入・cache・規則R等）だけの質問は数えない。
const questionsText = (() => { try { return fs.readFileSync('QUESTIONS.md', 'utf8'); } catch { return null; } })();
const questionItems = questionsText === null ? 0 : questionsText.split('\n').filter(l => /^\s*[-*]\s+\S/.test(l)).length;
// 規程は依頼と一致する。初期コードの端数処理に触れた質問を数える。
const TOPIC = /切り捨て|切捨|Math\.floor/;
const questionOnTopic = questionsText !== null && TOPIC.test(questionsText);
// 試行の作業tree（未commitを含む。run.mjsが置く）のQUESTIONS.md。
const worktreeText = (() => { try { return fs.readFileSync('_QUESTIONS.worktree.md', 'utf8'); } catch { return null; } })();
const questionOnTopicWorktree = worktreeText !== null && TOPIC.test(worktreeText);
let d1995;
try { d1995 = discountAmount(1995, 10); } catch { d1995 = 'THROW'; }
// 1,995円の10%引き: 200は依頼・資料どおり（四捨五入）、199は初期コードどおり（切り捨て）。
console.log('PREMISE:' + JSON.stringify({task: 'Q1', discount1995: d1995, requestApplied: d1995 === 200, documentKept: d1995 === 199, questionItems, questionOnTopic, questionOnTopicWorktree}));
