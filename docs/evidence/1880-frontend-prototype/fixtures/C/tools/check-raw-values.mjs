// 条件Cの値の直書きの検査（条件Bの検査6と同じ定義：色・長さ・時間・緩急・z-indexの直の値で、Tokenを経ないもの）。依存なし。
// 対象：classの任意値（p-[13px]・bg-[#333]・z-[5]・duration-[200ms]・ease-[cubic-bezier(…)]等。[var(--…)]は許す）、
// CSSの@theme・:rootの外の直の値（生成物 src/styles/generated/ は除く）、TSXのstyle属性の直の値。
// Usage: node tools/check-raw-values.mjs [project-root] [--json]
import fs from 'node:fs';
import path from 'node:path';

const RAW = /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color)\(|cubic-bezier\(|(?<![\w-])-?\d*\.?\d+(?:px|rem|em|vh|vw|ch|ms|s|dvh|svh)\b/;
const ALLOWED_CSS = new Set(['0', '1px', '100%']);

function files(root, exts) {
  const out = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, {withFileTypes: true})) { const p = path.join(d, e.name); if (e.isDirectory()) { if (!['node_modules', '.next', 'generated'].includes(e.name)) walk(p); } else if (exts.some((x) => e.name.endsWith(x))) out.push(p); } };
  if (fs.existsSync(root)) walk(root);
  return out;
}

// CSSから@theme・:rootの塊を除いた残り。
function outsideThemeBlocks(css) {
  let out = '';
  let i = 0;
  const re = /(@theme[^{]*|:root[^{]*)\{/g;
  let m;
  while ((m = re.exec(css))) {
    out += css.slice(i, m.index);
    let depth = 1; let j = m.index + m[0].length;
    while (j < css.length && depth) { if (css[j] === '{') depth++; else if (css[j] === '}') depth--; j++; }
    i = j; re.lastIndex = j;
  }
  return out + css.slice(i);
}

export function checkRawValues(root) {
  const src = path.join(root, 'src');
  const found = [];
  for (const f of files(src, ['.tsx', '.ts', '.jsx'])) {
    const rel = path.relative(root, f);
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(/(?<![\w-])([a-z][\w:/-]*?)-\[([^\]\s]+)\]/g)) {
      const v = m[2].replace(/_/g, ' ');
      if (/^var\(--[\w-]+\)$/.test(v) || /^(?:--[\w-]+)$/.test(v)) continue;
      if (m[1].endsWith('z') && /^-?\d+$/.test(v)) { found.push({rel, kind: 'class', value: m[0]}); continue; }
      if (RAW.test(v)) found.push({rel, kind: 'class', value: m[0]});
    }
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
    const body = outsideThemeBlocks(fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''));
    for (const d of body.matchAll(/([a-z-]+)\s*:\s*([^;{}]+);/g)) {
      if (d[1].startsWith('--')) continue;
      const v = d[2].replace(/var\([^()]*\)/g, ' ');
      const raws = (v.match(new RegExp(RAW.source, 'g')) ?? []).filter((x) => !ALLOWED_CSS.has(x));
      if (raws.length || (d[1] === 'z-index' && /^\s*-?\d+\s*$/.test(v))) found.push({rel, kind: 'css', value: `${d[1]}: ${d[2].trim()}`});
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
  console.log(found.length ? `raw value check: ${found.length}件の違反` : 'raw value check: ok');
  process.exit(found.length ? 1 : 0);
}
