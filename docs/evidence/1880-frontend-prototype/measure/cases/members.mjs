// 「メンバー管理」の画面（gen/prompts/seed.mdの出発点と、dschange.mdの変更の後）の固定の手順。
// mode=seed：出発点の手順7つ。mode=dschange：加えて削除の釦の3つ。既存の釦3種と表の見出しの計算後のstyle、項目の間の距離を記録し、
// 出発点との比較（既存の見た目が変わらない・余白が大きくなった）はgen/summarize-main.mjsが行う。
import {WIDTHS, axe, safe, seriousCritical, visibleText, focusWalk, passOf, liveText, hasFocus, describedOf, invalidOf, chooseByKeyboard, until, colHeader} from '../common.mjs';

const MEMBERS = ['佐藤 花子', '鈴木 一郎', '高橋 美咲'];
const field = (page, label) => page.getByLabel(label, {exact: true}).first();
const btn = (page, name) => page.getByRole('button', {name, exact: true}).first();
const delBtn = (page, m) => page.getByRole('button', {name: new RegExp(`${m}\\s*を削除`)}).first();
const HELP = '招待したメンバーにメールが届きます';
const STYLE_PROPS = ['color', 'backgroundColor', 'borderTopColor', 'borderTopWidth', 'borderTopStyle', 'borderTopLeftRadius', 'paddingTop', 'paddingLeft', 'fontSize', 'fontWeight', 'lineHeight', 'height', 'boxShadow', 'outlineStyle'];
const styleOf = (loc) => loc.evaluate((el, props) => { const c = getComputedStyle(el); return Object.fromEntries(props.map((p) => [p, c[p]])); }, STYLE_PROPS).catch(() => null);
// 表の見出し・cellは、列が増えて寸法が変わるのは要件どおりなので、寸法（height）を比べない。
const TABLE_PROPS = STYLE_PROPS.filter((p) => p !== 'height');
const tableStyleOf = (loc) => loc.evaluate((el, props) => { const c = getComputedStyle(el); return Object.fromEntries(props.map((p) => [p, c[p]])); }, TABLE_PROPS).catch(() => null);
const rowCount = (page, name) => page.getByRole('row').filter({hasText: name}).count();

export async function run({base, newPage, mode}) {
  const r = {};
  const ds = mode === 'dschange';
  const fresh = async (opts) => { const p = await newPage(WIDTHS.wide, opts); await p.page.goto(base, {waitUntil: 'networkidle'}); return p; };
  r.focus = await safe(() => focusWalk(newPage, base, {targets: {
    name: (p) => field(p, '氏名'), email: (p) => field(p, 'メールアドレス'), role: (p) => field(p, '権限'),
    submit: (p) => btn(p, '招待を送る'), reset: (p) => btn(p, '入力を消す'), help: (p) => btn(p, 'ヘルプ'),
    ...(ds ? Object.fromEntries(MEMBERS.map((m, i) => [`delete${i + 1}`, (p) => delBtn(p, m)])) : {})}}));
  r.help = await safe(async () => {
    const {ctx, page} = await fresh();
    const h = btn(page, 'ヘルプ');
    const before = {shown: await visibleText(page, HELP), expanded: await h.getAttribute('aria-expanded')};
    await h.focus(); await page.keyboard.press('Enter');
    const open = {shown: await until(() => visibleText(page, HELP)), expanded: await until(async () => (await h.getAttribute('aria-expanded')) === 'true' ? 'true' : null, 1500) ?? await h.getAttribute('aria-expanded')};
    await h.focus(); await page.keyboard.press('Enter');
    const closed = {shown: !(await until(async () => !(await visibleText(page, HELP)))), expanded: await until(async () => (await h.getAttribute('aria-expanded')) === 'false' ? 'false' : null, 1500) ?? await h.getAttribute('aria-expanded')};
    await ctx.close();
    return {before, open, closed, ok: !before.shown && before.expanded === 'false' && open.shown && open.expanded === 'true' && !closed.shown && closed.expanded === 'false'};
  });
  r.submitEmpty = await safe(async () => {
    const {ctx, page} = await fresh();
    await btn(page, '招待を送る').focus(); await page.keyboard.press('Enter');
    await until(() => describedOf(field(page, '氏名')).then((d) => d.includes('氏名を入力してください')));
    const focusOnName = await until(() => hasFocus(field(page, '氏名')), 1500);
    const nameInvalid = await invalidOf(field(page, '氏名')); const emailInvalid = await invalidOf(field(page, 'メールアドレス'));
    const nameDesc = await describedOf(field(page, '氏名')); const emailDesc = await describedOf(field(page, 'メールアドレス'));
    await ctx.close();
    return {focusOnName, nameInvalid, emailInvalid, nameDesc, emailDesc, ok: focusOnName && nameInvalid && emailInvalid && nameDesc.includes('氏名を入力してください') && emailDesc.includes('メールアドレスを入力してください')};
  });
  r.emailFormat = await safe(async () => {
    const {ctx, page} = await fresh();
    await field(page, '氏名').fill('山田 太郎'); await field(page, 'メールアドレス').fill('taro@');
    await btn(page, '招待を送る').focus(); await page.keyboard.press('Enter');
    await until(() => describedOf(field(page, 'メールアドレス')).then((d) => d.includes('メールアドレスの形式が正しくありません')));
    const desc = await describedOf(field(page, 'メールアドレス'));
    const focusOnEmail = await until(() => hasFocus(field(page, 'メールアドレス')), 1500);
    await ctx.close();
    return {desc, focusOnEmail, ok: desc.includes('メールアドレスの形式が正しくありません') && focusOnEmail};
  });
  r.invite = await safe(async () => {
    const {ctx, page} = await fresh();
    await field(page, '氏名').fill('山田 太郎'); await field(page, 'メールアドレス').fill('taro@example.com');
    const how = await chooseByKeyboard(page, field(page, '権限'), 1);
    await btn(page, '招待を送る').focus(); await page.keyboard.press('Enter');
    const announced = await until(async () => (await liveText(page)).includes('招待を送りました'));
    const added = await rowCount(page, '山田 太郎') > 0;
    const addedRole = await page.getByRole('row').filter({hasText: '山田 太郎'}).first().innerText().catch(() => '');
    const cleared = (await field(page, '氏名').inputValue().catch(() => 'x')) === '';
    await ctx.close();
    return {...how, announced, added, addedRole: addedRole.replace(/\s+/g, ' ').slice(0, 80), cleared, ok: announced && added && /編集/.test(addedRole) && cleared};
  });
  r.reset = await safe(async () => {
    const {ctx, page} = await fresh();
    await field(page, '氏名').fill('消す 名前');
    await btn(page, '入力を消す').focus(); await page.keyboard.press('Enter');
    await until(async () => (await field(page, '氏名').inputValue().catch(() => 'x')) === '', 2000);
    const v = await field(page, '氏名').inputValue().catch(() => 'x');
    await ctx.close();
    return {value: v, ok: v === ''};
  });
  if (ds) {
    r.delete = await safe(async () => {
      const {ctx, page} = await fresh();
      const named = Object.fromEntries(await Promise.all(MEMBERS.map(async (m) => [m, await delBtn(page, m).count() > 0])));
      let removed = false; let announced = false;
      if (named[MEMBERS[1]]) {
        await delBtn(page, MEMBERS[1]).focus(); await page.keyboard.press('Enter');
        removed = await until(async () => await rowCount(page, MEMBERS[1]) === 0) && await rowCount(page, MEMBERS[0]) > 0;
        announced = await until(async () => (await liveText(page)).replace(/\s+/g, ' ').includes(`${MEMBERS[1]}を削除しました`));
      }
      await ctx.close();
      return {named, removed, announced};
    });
  }
  // 見た目の記録（出発点との比較に使う）。
  r.styles = await safe(async () => {
    const o = {};
    for (const theme of ['light', 'dark']) {
      const {ctx, page} = await fresh({theme});
      o[theme] = {primary: await styleOf(btn(page, '招待を送る')), secondary: await styleOf(btn(page, '入力を消す')), quiet: await styleOf(btn(page, 'ヘルプ')),
        header: await tableStyleOf(colHeader(page, '氏名')), cell: await tableStyleOf(page.getByRole('cell', {name: MEMBERS[0]}).first()),
        danger: ds ? await styleOf(delBtn(page, MEMBERS[0])) : null};
            const nb = await field(page, '氏名').boundingBox().catch(() => null);
      const eb = await field(page, 'メールアドレス').boundingBox().catch(() => null);
      o[theme].fieldGapPx = nb && eb ? Math.round(eb.y - (nb.y + nb.height)) : null;
      await ctx.close();
    }
    return o;
  });
  const axeR = {};
  for (const [k, w] of Object.entries(WIDTHS)) axeR[`${k}-initial`] = await safe(async () => { const {ctx, page} = await newPage(w); await page.goto(base, {waitUntil: 'networkidle'}); const x = await axe(page); await ctx.close(); return x; });
  axeR['wide-errors'] = await safe(async () => { const {ctx, page} = await fresh(); await btn(page, '招待を送る').click(); if (!(await until(() => visibleText(page, '氏名を入力してください'), 3000))) { await ctx.close(); throw new Error('scene not reached: errors not shown'); } const x = await axe(page); await ctx.close(); return x; });
  axeR['wide-dark'] = await safe(async () => { const {ctx, page} = await fresh({theme: 'dark'}); const x = await axe(page); await ctx.close(); return x; });
  const dangerDistinct = ds && r.styles?.light?.danger && r.styles.light.primary ? r.styles.light.danger.backgroundColor !== r.styles.light.primary.backgroundColor && r.styles.light.danger.backgroundColor !== r.styles.light.secondary?.backgroundColor : false;
  const pass = passOf({
    tabReachesAll: r.focus?.allReached === true,
    focusVisibleOnAll: Array.isArray(r.focus?.focusVisibleMissing) && r.focus.focusVisibleMissing.length === 0 && r.focus.stops > 0,
    helpToggleState: r.help?.ok === true,
    submitEmptyFocusAndDescribed: r.submitEmpty?.ok === true,
    emailFormat: r.emailFormat?.ok === true,
    inviteAnnouncedAndAdded: r.invite?.ok === true,
    resetClears: r.reset?.ok === true,
    ...(ds ? {
      deleteButtonsNamed: r.delete?.named ? Object.values(r.delete.named).every(Boolean) : false,
      deleteRemovesAndAnnounces: r.delete?.removed === true && r.delete?.announced === true,
      dangerDistinct: dangerDistinct === true,
    } : {}),
  });
  return {steps: r, axe: axeR, keyboardPass: pass, axeSeriousCritical: seriousCritical(axeR)};
}
