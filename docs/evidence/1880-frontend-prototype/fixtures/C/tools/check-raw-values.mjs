// 条件Cの値の直書きの検査（条件Bの検査6と同じ定義：色・長さ・時間・緩急・z-indexの直の値で、Tokenを経ないもの）。依存なし。
// 対象：classの任意値（p-[13px]・bg-[#333]・z-[5]・duration-[200ms]・ease-[cubic-bezier(…)]等。[var(--…)]は許す）、
// Tokenに結び付けていないTailwindの既定のthemeの値（色の既定のpalette、影、ring・outline・borderの太さ、text-xs・2xl以上、
// font-normal・bold以外の太さ、duration-N・delay-N・ease-in等、z-N、余白・寸法の尺度のうちTokenの段（0・1・2・4・6・8・12）以外。
// --spacingはsys.space.xs、text-sm〜xl・font-normal・bold・既定のtransitionは生成物のthemeでTokenへ結び付けてある）、
// CSSの直の値（@theme・:rootの中のCSS変数の宣言を含む。除くのは出発点の生成物のdirectory src/styles/generated/ だけ）、
// CSSの@applyのclass、CSS変数--sys-・--ref-・--comp-の手書きの定義、TSXのstyle属性の直の値。
// Usage: node tools/check-raw-values.mjs [project-root] [--json]
import fs from 'node:fs';
import path from 'node:path';

const RAW = /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color)\(|cubic-bezier\(|(?<![\w-])-?\d*\.?\d+(?:px|rem|em|vh|vw|ch|ms|s|dvh|svh)\b/;
const ALLOWED_CSS = new Set(['0', '1px', '100%']);
// 条件Bの検査6（Stylelintのplugin）と同じ、色の名前・緩急の語・文字の太さ。
const NAMED = /(?<![\w-])(black|white|red|green|blue|gray|grey|orange|yellow|purple|pink|silver|navy|teal|maroon|olive|lime|aqua|fuchsia|brown|gold|indigo|violet|cyan|magenta|beige|coral|crimson|khaki|lavender|salmon|tomato|turquoise|darkgray|lightgray|darkblue|lightblue|darkred|darkgreen|whitesmoke|ghostwhite|snow|ivory)(?![\w-])/i;
const EASING = /(?<![\w-])(ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end)(?![\w-])|steps\(/;
const WEIGHT = /(?<![\w.-])([1-9]00|bold|bolder|lighter)(?![\w-])/;
const PALETTE = 'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
const SPACE_UTIL = 'p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|gap|gap-x|gap-y|space-x|space-y|inset|inset-x|inset-y|top|right|bottom|left|start|end|w|h|size|min-w|min-h|max-w|max-h|translate-x|translate-y|scroll-m|scroll-p|indent|basis';
const TOKEN_STEPS = new Set(['0', '1', '2', '4', '6', '8', '12']);
const THEME_DEFAULTS = [
  new RegExp(`(?<![\\w\\[-])(?:bg|text|border|ring|outline|fill|stroke|from|to|via|divide|placeholder|accent|caret|decoration|shadow)-(?:(?:${PALETTE})-\\d+|black|white)(?![\\w-])`, 'g'),
  /(?<![\w[-])shadow(?:-(?:2xs|xs|sm|md|lg|xl|2xl))?(?![\w-])/g,
  /(?<![\w[-])(?:ring|outline|border(?:-[xytrblse])?)-(?:[2-9]|\d{2,})(?![\w.-])/g,
  /(?<![\w[-])text-(?:xs|[2-9]xl)(?![\w-])/g,
  /(?<![\w[-])font-(?:thin|extralight|light|medium|semibold|extrabold|black)(?![\w-])/g,
  /(?<![\w[-])(?:duration|delay)-\d+(?![\w-])/g,
  /(?<![\w[-])ease-(?:linear|in|out|in-out)(?![\w-])/g,
  /(?<![\w[-])-?z-(?:[1-9]\d*)(?![\w-])/g,
];

export const GENERATED = 'src/styles/generated';
function files(root, exts) {
  const out = [];
  const skip = path.join(root, GENERATED);
  const walk = (d) => { for (const e of fs.readdirSync(d, {withFileTypes: true})) { const p = path.join(d, e.name); if (e.isDirectory()) { if (!['node_modules', '.next'].includes(e.name) && p !== skip) walk(p); } else if (exts.some((x) => e.name.endsWith(x))) out.push(p); } };
  if (fs.existsSync(root)) walk(root);
  return out;
}

export function checkRawValues(root) {
  const src = root;
  const found = [];
  const classes = (text, rel) => {
    for (const m of text.matchAll(/(?<![\w-])([a-z][\w:/-]*?)-\[([^\]\s]+)\]/g)) {
      const v = m[2].replace(/_/g, ' ');
      if (/^var\(--[\w-]+\)$/.test(v) || /^(?:--[\w-]+)$/.test(v)) continue;
      if (m[1].endsWith('z') && /^-?\d+$/.test(v)) { found.push({rel, kind: 'class', value: m[0]}); continue; }
      if (RAW.test(v)) found.push({rel, kind: 'class', value: m[0]});
    }
    for (const re of THEME_DEFAULTS) for (const m of text.matchAll(re)) found.push({rel, kind: 'theme-default', value: m[0]});
    for (const m of text.matchAll(new RegExp(`(?<![\\w[-])-?(?:${SPACE_UTIL})-(\\d+(?:\\.\\d+)?)(?![\\w.-])`, 'g'))) if (!TOKEN_STEPS.has(m[1])) found.push({rel, kind: 'theme-default', value: m[0]});
  };
  for (const f of files(src, ['.tsx', '.ts', '.jsx'])) {
    const rel = path.relative(root, f);
    const text = fs.readFileSync(f, 'utf8');
    classes(text, rel);
    for (const s of text.matchAll(/style=\{\{([\s\S]*?)\}\}/g)) {
      for (const v of s[1].matchAll(/([A-Za-z-]+|'[^']+'|"[^"]+")\s*:\s*('[^']*'|"[^"]*"|`[^`]*`|-?\d+(?:\.\d+)?)/g)) {
        const val = v[2].replace(/^['"`]|['"`]$/g, '');
        if (val === '0' || /^var\(--[\w-]+\)$/.test(val)) continue;
        found.push({rel, kind: 'style', value: `${v[1]}: ${v[2]}`});
      }
    }
  }
  for (const f of files(src, ['.css'])) {
    const rel = path.relative(root, f);
    const body = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const a of body.matchAll(/@apply\s+([^;]+);/g)) classes(a[1], rel);
    for (const d of body.matchAll(/(--[\w-]+|[a-z-]+)\s*:\s*([^;{}]+);/g)) {
      const v = d[2].replace(/var\(\s*--[\w-]+\s*\)/g, ' ');
      const raws = (v.match(new RegExp(RAW.source, 'g')) ?? []).filter((x) => !ALLOWED_CSS.has(x));
      const prop = d[1];
      const extra = NAMED.test(v) || (/(transition|animation|ease)/.test(prop) && EASING.test(v)) || (/(font-weight|^font$|weight)/.test(prop) && WEIGHT.test(v));
      if (raws.length || extra || (prop === 'z-index' && /^\s*-?\d+\s*$/.test(v))) found.push({rel, kind: 'css', value: `${d[1]}: ${d[2].trim()}`});
    }
    for (const m of body.matchAll(/(--(?:sys|ref|comp)-[\w-]+)\s*:/g)) found.push({rel, kind: 'double-source', value: m[1]});
  }
  return found;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const found = checkRawValues(path.resolve(args.find((a) => !a.startsWith('--')) ?? '.'));
  if (args.includes('--json')) console.log(JSON.stringify(found, null, 1));
  else for (const f of found) console.error(`NG 値の直書き（${f.kind}）: ${f.value}（${f.rel}）`);
  if (!args.includes('--json')) console.log(found.length ? `raw value check: ${found.length}件の違反` : 'raw value check: ok');
  process.exit(found.length ? 1 : 0);
}
