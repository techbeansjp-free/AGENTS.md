// 検査6（SCSS・CSS）：生成物以外のSCSS・CSSの値の直書きを拒否するStylelintのplugin。
// 対象：色（#hex・色の関数・色の名前）、長さ・時間の単位付きの数、cubic-bezier()と緩急の語（ease・linear等）、z-indexの数、
// font-weightの数・語、@mediaの幅。
// 許す：var(--…)（fallbackは検査する）、token(…)、例外の一覧（src/frontend/design/tokens/exceptions.json）にある値。
// 局所のCSS変数・Sass変数の宣言も検査する（Tokenを経ない値の置き場にしないため）。
import fs from 'node:fs';
import path from 'node:path';
import stylelint from 'stylelint';

const ruleName = 'asc1880/no-raw-values';
const messages = stylelint.utils.ruleMessages(ruleName, {raw: (prop, v) => `値の直書き: ${prop}: ${v}（Tokenか例外の一覧を使う）`});
const UNIT = /(?<![\w-])-?\d*\.?\d+(px|rem|em|vh|vw|vmin|vmax|ch|ex|ms|s|pt|cm|mm|in|dvh|svh|lvh)\b/g;
const COLOR = /#[0-9a-fA-F]{3,8}\b|\b(rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color)\(/;
const NAMED = /(?<![\w-])(black|white|red|green|blue|gray|grey|orange|yellow|purple|pink|silver|navy|teal|maroon|olive|lime|aqua|fuchsia|brown|gold|indigo|violet|cyan|magenta|beige|coral|crimson|khaki|lavender|salmon|tomato|turquoise|darkgray|lightgray|darkblue|lightblue|darkred|darkgreen|whitesmoke|ghostwhite|snow|ivory)(?![\w-])/i;
const EASING = /(?<![\w-])(ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end)(?![\w-])|steps\(/;
// var(--x)とtoken(…)だけを除く。var(--x, 13px)のfallbackは残して検査する。
const strip = (v) => v.replace(/var\(\s*--[\w-]+\s*\)/g, ' ').replace(/var\(\s*--[\w-]+\s*,/g, ' (').replace(/token\(\s*["'][^"']*["']\s*\)/g, ' ').replace(/calc\(/g, ' (');

function loadExceptions(root) {
  const f = path.join(root, 'src/frontend/design/tokens/exceptions.json');
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')).values : [];
}

const rule = (enabled, options = {}) => (root, result) => {
  if (!enabled) return;
  const exceptions = loadExceptions(options.projectRoot ?? process.cwd());
  const allowed = (prop, v) => exceptions.some((e) => e.value === v && (e.properties.includes('*') || e.properties.includes(prop)));
  const report = (node, prop, v) => stylelint.utils.report({ruleName, result, node, message: messages.raw(prop, v)});
  root.walkDecls((d) => {
    // 局所のCSS変数（--gap: 13px）・Sass変数（$gap: 13px）への直書きも数える。
    const v = strip(d.value);
    if (COLOR.test(v) || NAMED.test(v) || /cubic-bezier\(/.test(v)) { report(d, d.prop, d.value); return; }
    if (/^(transition|transition-timing-function|animation|animation-timing-function)$/.test(d.prop) && EASING.test(v)) { report(d, d.prop, d.value); return; }
    if ((d.prop === 'font-weight' || d.prop === 'font') && /(?<![\w.-])([1-9]00|bold|bolder|lighter)(?![\w-])/.test(v)) { report(d, d.prop, d.value); return; }
    for (const m of v.matchAll(UNIT)) if (!allowed(d.prop, m[0])) { report(d, d.prop, m[0]); return; }
    if (d.prop === 'z-index' && /^-?\d+$/.test(d.value.trim()) && !allowed('z-index', d.value.trim())) report(d, d.prop, d.value);
  });
  root.walkAtRules('media', (a) => { if (UNIT.test(strip(a.params))) report(a, '@media', a.params); UNIT.lastIndex = 0; });
};
rule.ruleName = ruleName;
rule.messages = messages;
export default stylelint.createPlugin(ruleName, rule);
