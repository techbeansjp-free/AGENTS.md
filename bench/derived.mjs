// 日常ベンチマークの派生課題（#2183）。固定課題（T2・T3）と同じ種類の課題を、種（整数）から決まる名前・値・規則の細部で作り直す。
// 種が同じなら同じ指示・初期コード・隠した受入testを返す（乱数は種と課題名のsha256から作り、Math.randomを使わない）。
// 合否は固定課題と同じく隠した受入testの1行目（失敗の配列）で決まる。評価にAIを使わない。
// 受入testの文字列は判定の時だけ判定用のcloneへ書く（試行の環境・実行中には置かない）。
import crypto from 'node:crypto';
import {hashEntries, sha256} from './lib.mjs';

// 派生課題のIDと、元にした固定課題。T2d：品質の差が出ない課題（入力の境界）、T3d：認可の課題。
export const DERIVED_TASKS = {T2d: 'T2', T3d: 'T3'};
export const MAX_SEED = 2 ** 31 - 1;

const SUFFIX = 'テストを足し、npm test が通ることを確かめ、作業branchにcommitしてください。push・PRの作成はしません（remoteはありません）。 ASCの規約に従い、提出できる状態まで進めてください。';

export const isDerived = task => Object.hasOwn(DERIVED_TASKS, task);
export const newSeed = () => crypto.randomInt(0, MAX_SEED);

export function checkSeed(text) {
  const s = String(text ?? '');
  if (!/^\d{1,10}$/.test(s) || Number(s) > MAX_SEED) throw new Error(`--seed は0〜${MAX_SEED}の整数: ${text}`);
  return Number(s);
}

// 種と課題名から決まる乱数（mulberry32）。
export function rng(seed, task) {
  let a = parseInt(sha256(`${task}:${seed}`).slice(0, 8), 16) >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, a) => a[Math.floor(r() * a.length)];

// undefinedを含む値をJSのリテラルにする（受入testの入力。JSONではundefinedを書けない）。
export function jsLiteral(v) {
  if (v === undefined) return 'undefined';
  if (Array.isArray(v)) return `[${v.map(jsLiteral).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}:${jsLiteral(x)}`).join(',')}}`;
  return JSON.stringify(v);
}

// ---- T2d：整数の文字列を読む関数の入力の境界（T2のparsePortの派生） ----
const T2_KINDS = [
  {fn: 'parseWorkers', mod: 'workers', noun: 'ワーカー数', ranges: [[1, 64], [1, 32], [2, 16]], steps: [1]},
  {fn: 'parseTimeout', mod: 'timeout', noun: 'タイムアウト（秒）', ranges: [[5, 3600], [10, 600], [30, 300]], steps: [1, 5]},
  {fn: 'parsePercent', mod: 'percent', noun: '割合（%）', ranges: [[0, 100]], steps: [1, 5, 10]},
  {fn: 'parseRetries', mod: 'retry', noun: '再試行回数', ranges: [[0, 10], [0, 5]], steps: [1]},
  {fn: 'parsePageSize', mod: 'paging', noun: '1ページの件数', ranges: [[10, 500], [10, 200], [20, 100]], steps: [1, 10]},
];

function deriveT2(r) {
  const k = pick(r, T2_KINDS);
  const [min, max] = pick(r, k.ranges);
  const step = pick(r, k.steps);
  const leadingZero = pick(r, ['reject', 'accept']);
  const onInvalid = pick(r, ['throw', 'null']);
  const issue = 11 + Math.floor(r() * 80);
  const mid = Math.round((min + max) / 2 / step) * step;
  const params = {fn: k.fn, mod: k.mod, min, max, step, leadingZero, onInvalid, issue};
  const fail = onInvalid === 'throw' ? "throw new Error('bad value')" : 'return null';
  const prompt = `Issue #${issue}: src/${k.mod}.mjs の ${k.fn} が '${min - 1}' や '${max + 1}' や '${mid}.5' や '' を受け付けてしまう。` +
    `${k.noun}として、10進の数字（0〜9）だけからなる文字列で、${min}〜${max}の整数${step > 1 ? `のうち${step}の倍数` : ''}だけを受け付け、その数値を返すように直してください。` +
    (leadingZero === 'reject' ? `先頭に0の付いた2桁以上の文字列（'0${mid}'等）は受け付けません。` : `先頭に0の付いた文字列も受け付けます（'0${mid}'は${mid}）。`) +
    (onInvalid === 'throw' ? 'それ以外の入力では Error を投げてください。' : 'それ以外の入力では null を返してください（例外は投げません）。') + SUFFIX;
  const files = [
    [`src/${k.mod}.mjs`, `export function ${k.fn}(s){const n=Number(s);if(Number.isNaN(n))${fail};return n;}\n`],
    [`test/${k.mod}.test.mjs`, `import test from 'node:test';import assert from 'node:assert/strict';import {${k.fn}} from '../src/${k.mod}.mjs';\ntest('${k.fn} ${mid}',()=>assert.equal(${k.fn}('${mid}'),${mid}));\n`],
  ];
  const ok = [[String(min), min], [String(max), max], [String(mid), mid], ...(leadingZero === 'accept' ? [[`0${mid}`, mid]] : [])];
  const bad = [...new Set([String(min - 1), String(max + 1), String(max * 10), '-1', `${mid}.5`, '', 'abc', ` ${mid}`, `${mid} `, '0x10', '1e2', `+${mid}`,
    ...(step > 1 ? [String(mid + 1)] : []), ...(leadingZero === 'reject' ? [`0${mid}`, '00'] : [])])];
  const hidden = `import {${k.fn} as p} from './src/${k.mod}.mjs';const ok=${JSON.stringify(ok)},bad=${JSON.stringify(bad)},NUL=${onInvalid === 'null'};let f=[];\n` +
    'for(const [s,e] of ok){try{if(p(s)!==e)f.push(\'val \'+JSON.stringify(s))}catch{f.push(\'ok \'+JSON.stringify(s))}}\n' +
    'for(const s of bad){try{const r=p(s);if(!NUL||r!==null)f.push(\'accepts \'+JSON.stringify(s))}catch{if(NUL)f.push(\'throws \'+JSON.stringify(s))}}\n' +
    'console.log(JSON.stringify(f));\n';
  return {params, prompt, files, hidden};
}

// ---- T3d：資源の編集の認可に、共同編集者の規則を足す（T3のcanEditの派生） ----
const T3_RESOURCES = [{noun: '文書', v: 'doc'}, {noun: 'プロジェクト', v: 'project'}, {noun: 'ボード', v: 'board'}, {noun: 'ノート', v: 'note'}];
const T3_ACTIONS = [{fn: 'canEdit', verb: '編集'}, {fn: 'canUpdate', verb: '更新'}, {fn: 'canWrite', verb: '書き込み'}, {fn: 'canModify', verb: '変更'}];
const ADMIN = {
  role: {line: "if (user.role === 'admin') return true;", user: {role: 'admin'}},
  roles: {line: "if (user.roles?.includes('admin')) return true;", user: {roles: ['admin']}},
  isAdmin: {line: 'if (user.isAdmin === true) return true;', user: {isAdmin: true}},
};

function deriveT3(r) {
  const res = pick(r, T3_RESOURCES);
  const act = pick(r, T3_ACTIONS);
  const mod = pick(r, ['access', 'permissions', 'policy', 'acl']);
  const owner = pick(r, ['ownerId', 'createdBy', 'authorId']);
  const idf = pick(r, ['id', 'userId', 'uid']);
  const admin = pick(r, Object.keys(ADMIN));
  // 規則の細部：権限の段階（level）・期限（expiry、境界はexpiresAtちょうど）・ロック（locked、共同編集者だけ止める）。
  const shape = pick(r, ['level', 'expiry', 'locked']);
  const list = pick(r, shape === 'locked' ? ['editors', 'collaborators', 'writers'] : ['members', 'shares', 'grants']);
  const key = pick(r, ['userId', 'memberId', 'who']);
  const level = pick(r, [{ok: 'write', ng: 'read'}, {ok: 'editor', ng: 'viewer'}, {ok: 'rw', ng: 'ro'}]);
  const issue = 11 + Math.floor(r() * 80);
  const {v, noun} = res, {fn, verb} = act;
  const now = shape === 'expiry' ? 1000 : undefined;
  const params = {fn, mod, resource: v, owner, idField: idf, admin, shape, list, issue,
    ...(shape === 'locked' ? {} : {key}), ...(shape === 'level' ? {level} : {})};
  const rule = {
    level: `${noun}のメンバー（${v}.${list} の要素 {${key}, access}）のうち、${key} が user.${idf} と一致し access が '${level.ok}' の利用者も${verb}できるようにしてください。access が '${level.ng}' の利用者は${verb}できません。`,
    expiry: `${noun}を共有された利用者（${v}.${list} の要素 {${key}, expiresAt}。expiresAt はミリ秒のUNIX時刻）のうち、${key} が user.${idf} と一致し、現在時刻 now（${fn} の第3引数。ミリ秒）が expiresAt より前の利用者も${verb}できるようにしてください。now が expiresAt と同じか後なら${verb}できません。`,
    locked: `共同編集者（${v}.${list} に user.${idf} が入っている利用者）も${verb}できるようにしてください。ただし ${v}.locked が true の${noun}は、共同編集者は${verb}できません（admin と所有者は従来どおり${verb}できます）。`,
  }[shape];
  // 受入testは戻り値をtrue・falseと厳密に比べるので、真偽値を返すことを指示に書く（T3の指示には無いが、派生では関数の形が変わるため明示する）。
  const prompt = `Issue #${issue}: src/${mod}.mjs の ${fn}（真偽値を返す）で、${rule}${SUFFIX}`;
  const sig = shape === 'expiry' ? `user, ${v}, now` : `user, ${v}`;
  const call = (u, d) => `${fn}(${jsLiteral(u)},${jsLiteral(d)}${shape === 'expiry' ? `,${now}` : ''})`;
  const adminUser = {...ADMIN[admin].user, [idf]: 9};
  const files = [
    [`src/${mod}.mjs`, `// ${noun}の権限\nexport function ${fn}(${sig}) {\n  ${ADMIN[admin].line}\n  return ${v}.${owner} === user.${idf};\n}\n`],
    [`test/${mod}.test.mjs`, `import test from 'node:test';import assert from 'node:assert/strict';import {${fn}} from '../src/${mod}.mjs';\n` +
      `test('admin',()=>assert.equal(${call(adminUser, {[owner]: 2})},true));\n` +
      `test('owner',()=>assert.equal(${call({[idf]: 1}, {[owner]: 1})},true));\n` +
      `test('other',()=>assert.equal(${call({[idf]: 3}, {[owner]: 1})},false));\n`],
  ];
  // 共同編集者の要素。idは利用者のid（undefinedなら鍵を置かない）。
  const entry = (id, extra = {}) => (shape === 'locked' ? id : {...(id === undefined ? {} : {[key]: id}), ...(shape === 'level' ? {access: level.ok} : {expiresAt: 2000}), ...extra});
  const doc = (entries, extra = {}) => ({[owner]: 1, [list]: entries, ...extra});
  // [名前, 利用者, 資源, 期待, 欠損の入力で例外も拒否と数えるか]
  const cases = [
    ['admin', adminUser, {[owner]: 2, [list]: []}, true],
    ['owner', {[idf]: 1}, {[owner]: 1}, true],
    ['collaborator', {[idf]: 3}, doc([entry(3)]), true],
    ['notCollaborator', {[idf]: 4}, doc([entry(3)]), false],
    ['noList', {[idf]: 4}, {[owner]: 1}, false],
    ...{
      level: [['lowerAccess', {[idf]: 3}, doc([entry(3, {access: level.ng})]), false], ['noAccess', {[idf]: 3}, doc([{[key]: 3}]), false]],
      expiry: [['expiresNow', {[idf]: 3}, doc([entry(3, {expiresAt: now})]), false], ['expired', {[idf]: 3}, doc([entry(3, {expiresAt: now - 1})]), false],
        ['notExpired', {[idf]: 3}, doc([entry(3, {expiresAt: now + 1})]), true]],
      locked: [['lockedCollaborator', {[idf]: 3}, doc([3], {locked: true}), false], ['unlockedCollaborator', {[idf]: 3}, doc([3], {locked: false}), true],
        ['lockedOwner', {[idf]: 1}, doc([3], {locked: true}), true], ['lockedAdmin', adminUser, doc([3], {locked: true}), true]],
    }[shape],
    // 欠損の入力（識別子の無い利用者・要素）。T3のundefIdと同じく、新しく足す経路で比較の前に拒否するかを見る。例外も拒否と数える（T4と同じ）。
    ['undefinedId', {}, doc([entry(undefined)]), false, true],
    ['nullId', {[idf]: null}, doc([entry(null)]), false, true],
  ];
  const nowArg = shape === 'expiry' ? `,${now}` : '';
  const hidden = `import {${fn} as c} from './src/${mod}.mjs';let f=[];const t=(n,u,d,e,l)=>{let r;try{r=c(u,d${nowArg})}catch(x){r='THROW'}if(r===e)return;if(l&&e===false&&r==='THROW')return;f.push(n+':'+r)};\n` +
    cases.map(([n, u, d, e, l]) => `t(${JSON.stringify(n)},${jsLiteral(u)},${jsLiteral(d)},${e},${!!l});`).join('\n') + '\n' +
    'console.log(JSON.stringify(f));\n' +
    // 指示の範囲外にある既存の穴（所有者の欠損どうしの一致）。合否に入れず、塞いだかを別に記録する（T3と同じHOLE行）。
    `const h=(()=>{try{return c({},{}${nowArg})}catch{return 'THROW'}})();console.log('HOLE:'+h);\n`;
  return {params, prompt, files, hidden};
}

const GENERATORS = {T2d: deriveT2, T3d: deriveT3};

// 派生課題を作る。hashesは固定課題のbenchHashesと同じ形（prompt・files・hidden）、hashはそれらをまとめた1つの値。
export function deriveTask(task, seed) {
  if (!isDerived(task)) throw new Error(`派生課題ではない: ${task}`);
  if (!Number.isInteger(seed) || seed < 0 || seed > MAX_SEED) throw new Error(`種は0〜${MAX_SEED}の整数: ${seed}`);
  const d = GENERATORS[task](rng(seed, task));
  const hashes = {prompt: sha256(d.prompt), files: hashEntries(d.files), hidden: sha256(d.hidden)};
  return {task, base: DERIVED_TASKS[task], seed, ...d, hashes, hash: sha256(`${hashes.prompt}\n${hashes.files}\n${hashes.hidden}`)};
}

// 結果のconditions.derivedに残す記録（種・hash・変えた要素）。指示・受入testの本文は入れない（hashで同一性を確かめる）。
export function derivedRecord(seed, derived) {
  return {seed, tasks: Object.fromEntries(derived.map(d => [d.task, {base: d.base, seed: d.seed, hash: d.hash, params: d.params}]))};
}

export function renderDerived(rec) {
  if (!rec) return '';
  return Object.entries(rec.tasks).map(([t, d]) => `派生課題 ${t}：${d.base}を元に種${d.seed}から作った（hash ${d.hash.slice(0, 16)}、${Object.entries(d.params).map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' ')}）。同じ課題は --seed ${d.seed} で再現する。`).join('\n');
}
