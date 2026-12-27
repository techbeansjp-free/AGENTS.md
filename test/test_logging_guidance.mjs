/**
 * #2601: the guidance for building a feature decides its logs at design time: operational and audit logs, what happens
 * when a record cannot be written, volume, a test that fails when a record is forgotten, and the usage of every AI call
 * tied to the logged-in user with its input, output and cache tokens. The foundation guidance refers to that section
 * rather than repeating it, and 「書く前に」 (given to every change of code) links to it.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {GUIDANCE_MAX_BYTES,sectionText} from '../src/guidance-section.mjs';
import {METHOD_HEADING} from '../src/method-check.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const HEADING='ログを決めるとき';
const IMPL='skills/asc/references/implementation.md';
const md=read(IMPL);
const section=sectionText(md,HEADING);

test('the logging section is in implementation.md, within the size one section may have, and names what each log holds',()=>{
 assert(section,`## ${HEADING}`);
 assert(Buffer.byteLength(section)<=GUIDANCE_MAX_BYTES,`${Buffer.byteLength(section)} B`);
 for(const want of ['操作・画面・API・jobを足すとき','要求と受入の基準（scenario）に入れる','ログを作らないまま完成としない',
  '運用ログ','相関ID','秘密と個人情報は除く',
  '監査ログ','誰が・いつ・何に・何をして・結果','削除','無効化','権限の変更','断った操作','読む操作・検索',
  '記録できなかったとき','変更の操作は取り消すか','断る・読む操作は結果を変えず',
  '量','保持の期間と容量','漏れの検査','testが落ちる',
  'AI（LLM）を呼ぶ機能','呼出し1回ごと','必須','失敗・打切りの呼出しも記録する',
  'ログインしている利用者','tenant・組織','機能と要求の相関ID','providerとmodel',
  'input・output・cacheの読取り・cacheの書込みのtoken','推論のtoken','推定で代えない',
  '成功・失敗・打切り','所要時間','費用の見積もり',
  'promptと応答の本文は既定では残さない','利用者ごと・機能ごと・月ごとの合計','1回ごとの一覧','上限と警告'])
  assert(section.includes(want),want);
 // General rules: no number fixed for a project (retention days, an interval) and no Issue number.
 assert(!/#\d|\d+(日|分|秒|件)/.test(section),'no fixed number or Issue number');
});

test('「書く前に」 links to the logging section, and the foundation guidance refers to it instead of repeating it',()=>{
 // The link target exists: a renamed heading breaks every link below.
 assert(md.split('\n').includes(`## ${HEADING}`));
 assert(sectionText(md,METHOD_HEADING).includes(`[${HEADING}](#${HEADING})`));
 for(const p of ['skills/project-foundation/references/foundation-decisions.md','skills/project-foundation/references/verification-and-security.md']){
  const text=read(p);
  assert(text.includes(`(../../asc/references/implementation.md#${HEADING})`),p);
  const target=path.resolve(path.dirname(path.join(root,p)),'../../asc/references/implementation.md');
  assert.equal(target,path.join(root,IMPL),p);
  // Not repeated: the usage fields of an AI call live in implementation.md only.
  assert(!text.includes('cacheの書込み')&&!text.includes('ログインしている利用者'),p);
 }
});
