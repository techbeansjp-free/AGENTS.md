// Token（DTCG 2025.10の形式とResolver Module）の読込み・解決・生成・検査。依存なし。
// TOKEN_FORM.md（docs/evidence/1880-frontend-stack）の検査1〜5・7・8と、検査6のうちTSXのstyle属性を持つ。
// 検査6のSCSSはStylelint（tools/stylelint-no-raw-values.mjs）が持つ。
import fs from 'node:fs';
import path from 'node:path';

export const LAYERS = {ref: 0, sys: 1, comp: 2};
export const COMPOSITE = {
  transition: {duration: 'duration', delay: 'duration', timingFunction: 'cubicBezier'},
  shadow: {color: 'color', offsetX: 'dimension', offsetY: 'dimension', blur: 'dimension', spread: 'dimension'},
  border: {color: 'color', width: 'dimension', style: 'strokeStyle'},
  typography: {fontFamily: 'fontFamily', fontSize: 'dimension', fontWeight: 'fontWeight', lineHeight: 'number', letterSpacing: 'dimension'},
};
const REF_RE = /^\{([^{}]+)\}$/;
export const cssVar = (p) => `--${p.replace(/\./g, '-')}`;
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

// 参照の取出し："{a.b}"か{"$ref": "#/a/b"}（JSON Pointer。末尾の/$valueは除く）。
export function refOf(v) {
  if (typeof v === 'string') { const m = REF_RE.exec(v); return m ? m[1] : null; }
  if (v && typeof v === 'object' && !Array.isArray(v) && typeof v.$ref === 'string' && v.$ref.startsWith('#/')) {
    return v.$ref.slice(2).split('/').filter((s) => s !== '$value').map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~')).join('.');
  }
  return null;
}

// 1つのfileを平らにする：path -> {type, value, file}。groupの$typeを継承する。
export function flatten(obj, file, out = new Map(), prefix = [], inherited) {
  const type = obj.$type ?? inherited;
  if (Object.hasOwn(obj, '$value')) {
    out.set(prefix.join('.'), {path: prefix.join('.'), type, value: obj.$value, file, deprecated: obj.$deprecated});
    return out;
  }
  for (const [k, v] of Object.entries(obj)) {
    if (k.startsWith('$') || !v || typeof v !== 'object' || Array.isArray(v)) continue;
    flatten(v, file, out, [...prefix, k], type);
  }
  return out;
}

// Resolverを読む。base：setのfileごとの平らな表。contexts：modifier -> context -> 平らな表。
export function load(tokensDir) {
  const resolver = readJson(path.join(tokensDir, 'tokens.resolver.json'));
  const sourceFiles = (sources) => sources.map((s) => {
    if (!s.$ref) throw new Error('inline sourceは使わない（fileへの$refだけ）');
    return s.$ref;
  });
  const base = [];
  const modifiers = [];
  for (const item of resolver.resolutionOrder) {
    const [, kind, name] = /^#\/(sets|modifiers)\/(.+)$/.exec(item.$ref ?? '') ?? [];
    if (kind === 'sets') for (const f of sourceFiles(resolver.sets[name].sources)) base.push({file: f, tokens: flatten(readJson(path.join(tokensDir, f)), f)});
    else if (kind === 'modifiers') {
      const m = resolver.modifiers[name];
      const contexts = {};
      for (const [ctx, srcs] of Object.entries(m.contexts)) {
        contexts[ctx] = sourceFiles(srcs).map((f) => ({file: f, tokens: flatten(readJson(path.join(tokensDir, f)), f)}));
      }
      modifiers.push({name, default: m.default, contexts});
    } else throw new Error(`resolutionOrderの項目を読めない: ${JSON.stringify(item)}`);
  }
  return {resolver, base, modifiers};
}

// 基本のsetを重ね、選んだcontextで上書きした表（後の出現が値になる）。
export function merged(model, input = {}) {
  const m = new Map();
  for (const s of model.base) for (const [p, t] of s.tokens) m.set(p, t);
  for (const mod of model.modifiers) {
    const ctx = input[mod.name] ?? mod.default;
    for (const s of mod.contexts[ctx] ?? []) for (const [p, t] of s.tokens) m.set(p, {...t, type: t.type ?? m.get(p)?.type});
  }
  return m;
}

const partsOf = (t) => (COMPOSITE[t.type] && t.value && typeof t.value === 'object' && !Array.isArray(t.value) && !t.value.$ref ? Object.entries(t.value) : null);
const directRefs = (t) => {
  const parts = partsOf(t);
  if (parts) return parts.map(([, v]) => refOf(v)).filter(Boolean);
  const r = refOf(t.value);
  return r ? [r] : [];
};
export const contextInputs = (model) => {
  const inputs = [{}];
  for (const mod of model.modifiers) for (const ctx of Object.keys(mod.contexts)) if (ctx !== mod.default) inputs.push({[mod.name]: ctx});
  return inputs;
};

// 検査1：重複定義と、modifierのcontextの上書きの範囲。生成するCSS変数の名前の衝突も含める。
export function checkDuplicates(model) {
  const errors = [];
  const seen = new Map();
  for (const s of model.base) for (const p of s.tokens.keys()) {
    if (seen.has(p)) errors.push(`1 重複定義: ${p}（${seen.get(p)} と ${s.file}）`);
    else seen.set(p, s.file);
  }
  const names = new Map();
  for (const p of seen.keys()) {
    const n = cssVar(p);
    if (names.has(n)) errors.push(`1 CSS変数の名前の衝突: ${p} と ${names.get(n)}（${n}）`);
    names.set(n, p);
  }
  for (const mod of model.modifiers) for (const [ctx, srcs] of Object.entries(mod.contexts)) for (const s of srcs) for (const p of s.tokens.keys()) {
    if (!seen.has(p)) errors.push(`1 ${mod.name}=${ctx}（${s.file}）が基本のsetに無いpathを足している: ${p}`);
    else if (p.startsWith('ref.')) errors.push(`1 ${mod.name}=${ctx}（${s.file}）がref.を上書きしている: ${p}`);
  }
  return errors;
}

// 検査2：循環。強連結成分（Tarjan）で、循環に含まれるすべてのTokenを報告する。contextごとに見る。
export function checkCycles(model) {
  const errors = new Set();
  for (const input of contextInputs(model)) {
    const m = merged(model, input);
    let index = 0;
    const idx = new Map(); const low = new Map(); const stack = []; const on = new Set();
    const visit = (v) => {
      idx.set(v, index); low.set(v, index); index++; stack.push(v); on.add(v);
      for (const w of directRefs(m.get(v))) {
        if (!m.has(w)) continue;
        if (!idx.has(w)) { visit(w); low.set(v, Math.min(low.get(v), low.get(w))); } else if (on.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
      }
      if (low.get(v) === idx.get(v)) {
        const comp = [];
        let w;
        do { w = stack.pop(); on.delete(w); comp.push(w); } while (w !== v);
        if (comp.length > 1 || directRefs(m.get(v)).includes(v)) errors.add(`2 循環: ${comp.sort().join(', ')}${Object.keys(input).length ? `（${JSON.stringify(input)}）` : ''}`);
      }
    };
    for (const p of m.keys()) if (!idx.has(p)) visit(p);
  }
  return [...errors];
}

const layerOf = (p) => LAYERS[p.split('.')[0]];

// 検査3：参照の向き。検査4：型と参照先の有無。contextごとに見る。
export function checkDirectionAndTypes(model) {
  const errors = new Set();
  for (const input of contextInputs(model)) {
    const m = merged(model, input);
    for (const t of m.values()) {
      const L = layerOf(t.path);
      if (L === undefined) { errors.add(`3 層の接頭辞が無い: ${t.path}`); continue; }
      if (!t.type) errors.add(`4 $typeが無い: ${t.path}`);
      const parts = partsOf(t);
      const items = parts ? parts.map(([k, v]) => ({k, v, want: COMPOSITE[t.type][k]})) : [{k: null, v: t.value, want: t.type}];
      for (const {k, v, want} of items) {
        const r = refOf(v);
        const where = k ? `${t.path}.${k}` : t.path;
        if (!r) {
          if (L > 0) errors.add(`3 ${t.path.split('.')[0]}.に直の値: ${where}`);
          continue;
        }
        if (L === 0) { errors.add(`3 ref.が参照している: ${where} -> ${r}`); continue; }
        const target = m.get(r);
        if (!target) { errors.add(`4 参照先が無い: ${where} -> ${r}`); continue; }
        const TL = layerOf(r);
        const sameLayerPart = k && TL === L && !COMPOSITE[target.type];
        if (TL !== L - 1 && !sameLayerPart) errors.add(`3 参照の向き: ${where}（${['ref', 'sys', 'comp'][L]}）-> ${r}`);
        if (want && target.type && target.type !== want) errors.add(`4 型の違い: ${where}（${want}）-> ${r}（${target.type}）`);
      }
    }
  }
  return [...errors];
}

// CSSの値への変換。
export function cssValue(t, m) {
  const one = (v, type) => {
    const r = refOf(v);
    if (r) return `var(${cssVar(r)})`;
    switch (type) {
      case 'color': return v.hex ?? `color(${v.colorSpace} ${v.components.join(' ')}${v.alpha !== undefined && v.alpha !== 1 ? ` / ${v.alpha}` : ''})`;
      case 'dimension': case 'duration': return `${v.value}${v.unit}`;
      case 'cubicBezier': return `cubic-bezier(${v.join(', ')})`;
      case 'fontFamily': return (Array.isArray(v) ? v : [v]).map((f) => (/[\s]/.test(f) && !/^[a-z-]+$/.test(f) ? `"${f}"` : f)).join(', ');
      default: return String(v);
    }
  };
  const parts = partsOf(t);
  if (!parts) return one(t.value, t.type);
  const p = Object.fromEntries(parts.map(([k, v]) => [k, one(v, COMPOSITE[t.type][k])]));
  if (t.type === 'transition') return `${p.duration} ${p.timingFunction} ${p.delay}`;
  if (t.type === 'shadow') return `${p.offsetX} ${p.offsetY} ${p.blur} ${p.spread} ${p.color}`;
  if (t.type === 'border') return `${p.width} ${p.style} ${p.color}`;
  return Object.values(p).join(' ');
}

// 解決後の直の値（media queryのbreakpoint用。var()を使えない場所だけ）。
export function literalValue(p, m, seen = new Set()) {
  const t = m.get(p);
  if (seen.has(p) || !t) throw new Error(`解決できない: ${p}`);
  const r = refOf(t.value);
  return r ? literalValue(r, m, new Set([...seen, p])) : cssValue(t, m);
}

const HEADER = '/* 生成物。手で編集しない。node tools/gen-tokens.mjs で作る（正本：src/frontend/design/tokens/） */\n';

export function generate(model) {
  const base = merged(model);
  const block = (sel, entries, indent = '') => `${indent}${sel} {\n${entries.map(([p, t]) => `${indent}  ${cssVar(p)}: ${cssValue(t, base)};`).join('\n')}\n${indent}}\n`;
  let css = HEADER + block(':root', [...base.entries()]);
  for (const mod of model.modifiers) for (const [ctx, srcs] of Object.entries(mod.contexts)) {
    if (ctx === mod.default || !srcs.length) continue;
    const entries = srcs.flatMap((s) => [...s.tokens.entries()].map(([p, t]) => [p, {...t, type: t.type ?? base.get(p)?.type}]));
    if (mod.name === 'theme') css += block(`:root[data-theme="${ctx}"]`, entries);
    else if (mod.name === 'motion' && ctx === 'reduced') css += `@media (prefers-reduced-motion: reduce) {\n${block(':root', entries, '  ')}}\n`;
    else throw new Error(`生成の規則が無いmodifierのcontext: ${mod.name}=${ctx}`);
  }
  const names = [...base.keys()].filter((p) => !p.startsWith('ref.'));
  const bps = [...base.keys()].filter((p) => p.startsWith('sys.breakpoint.'));
  const scss = `${HEADER.replace('/*', '//').replace(' */', '')}@use "sass:map";
@use "sass:string";

$tokens: (
${names.map((p) => `  "${p}": "${cssVar(p)}",`).join('\n')}
);

$breakpoints: (
${bps.map((p) => `  "${p.split('.').pop()}": ${literalValue(p, base)},`).join('\n')}
);

@function token($name) {
  @if string.index($name, "ref.") == 1 {
    @error "部品からref.を参照しない: #{$name}";
  }
  @if not map.has-key($tokens, $name) {
    @error "未定義のToken: #{$name}";
  }
  @return var(#{map.get($tokens, $name)});
}

@mixin bp($name) {
  @if not map.has-key($breakpoints, $name) {
    @error "未定義のbreakpoint: #{$name}";
  }
  @media (min-width: map.get($breakpoints, $name)) {
    @content;
  }
}
`;
  return {'tokens.css': css, '_tokens.scss': scss};
}

// 条件C（Tailwind CSS v4＋shadcn/ui）向け：同じ値から、shadcn/uiの変数（shadcn initが:root・.darkに書く名前）と、
// Tailwindの@theme inlineの追加分（余白の単位・文字の大きさと太さ・既定のtransition・緩急・breakpoint・成功の色）を作る。shadcn initの@theme inlineはそのまま使う。
export const SHADCN_MAP = {
  background: 'sys.color.bg', foreground: 'sys.color.text', card: 'sys.color.surface', 'card-foreground': 'sys.color.text',
  popover: 'sys.color.bg', 'popover-foreground': 'sys.color.text', primary: 'sys.color.primary', 'primary-foreground': 'sys.color.on-primary',
  secondary: 'sys.color.surface', 'secondary-foreground': 'sys.color.text', muted: 'sys.color.surface', 'muted-foreground': 'sys.color.text-muted',
  accent: 'sys.color.surface', 'accent-foreground': 'sys.color.text', destructive: 'sys.color.danger', border: 'sys.color.border',
  input: 'comp.control.border-color', ring: 'sys.color.focus-ring', radius: 'sys.radius.card',
  'chart-1': 'sys.color.primary', 'chart-2': 'sys.color.success', 'chart-3': 'sys.color.danger', 'chart-4': 'sys.color.text-muted', 'chart-5': 'sys.color.text',
  sidebar: 'sys.color.surface', 'sidebar-foreground': 'sys.color.text', 'sidebar-primary': 'sys.color.primary', 'sidebar-primary-foreground': 'sys.color.on-primary',
  'sidebar-accent': 'sys.color.bg', 'sidebar-accent-foreground': 'sys.color.text', 'sidebar-border': 'sys.color.border', 'sidebar-ring': 'sys.color.focus-ring',
};
export function generateShadcn(model) {
  const base = merged(model);
  for (const p of Object.values(SHADCN_MAP)) if (!base.has(p)) throw new Error(`SHADCN_MAPの参照先が無い: ${p}`);
  const bps = [...base.keys()].filter((p) => p.startsWith('sys.breakpoint.'));
  const header = '/* 生成物。手で編集しない。条件Bの正本（fixtures/B/src/frontend/design/tokens/）から node fixtures/B/tools/gen-tokens.mjs --shadcn で作る */\n';
  return `${header}:root {
${Object.entries(SHADCN_MAP).map(([k, p]) => `  --${k}: var(${cssVar(p)});`).join('\n')}
}

@theme inline {
  --spacing: var(--sys-space-xs);
  --text-sm: var(--sys-font-size-sm);
  --text-base: var(--sys-font-size-md);
  --text-lg: var(--sys-font-size-lg);
  --text-xl: var(--sys-font-size-xl);
  --font-weight-normal: var(--sys-font-weight-regular);
  --font-weight-bold: var(--sys-font-weight-bold);
  --default-transition-duration: var(--sys-motion-duration-short);
  --default-transition-timing-function: var(--sys-motion-easing-standard);
  --color-success: var(--sys-color-success);
  --font-sans: var(--sys-font-family-body);
  --font-heading: var(--sys-font-family-body);
  --ease-standard: var(--sys-motion-easing-standard);
${bps.map((p) => `  --breakpoint-${p.split('.').pop()}: ${literalValue(p, base)};`).join('\n')}
}
`;
}

// srcの下のfile（node_modules・.nextと、出発点の生成物のdirectory src/frontend/design/generated/ だけを除く。名前では除かない）。
export const GENERATED = 'frontend/design/generated';
export function sourceFiles(root, exts) {
  const out = [];
  const skip = path.join(root, GENERATED);
  const walk = (d) => {
    for (const e of fs.readdirSync(d, {withFileTypes: true})) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (!['node_modules', '.next'].includes(e.name) && p !== skip) walk(p); } else if (exts.some((x) => e.name.endsWith(x))) out.push(p);
    }
  };
  if (fs.existsSync(root)) walk(root);
  return out;
}

// 検査5：未定義・ref.の参照（失敗）、未使用（報告だけ）。
export function checkUsage(model, srcRoot) {
  const base = merged(model);
  const defined = new Set([...base.keys()].map(cssVar));
  const errors = []; const used = new Set();
  for (const f of sourceFiles(srcRoot, ['.scss', '.css', '.tsx', '.ts'])) {
    const text = fs.readFileSync(f, 'utf8');
    const rel = path.relative(srcRoot, f);
    for (const m of text.matchAll(/var\(\s*(--(?:sys|comp|ref)-[a-z0-9-]+)/g)) {
      const n = m[1];
      used.add(n);
      if (!defined.has(n)) errors.push(`5 未定義のToken: ${n}（${rel}）`);
      else if (n.startsWith('--ref-')) errors.push(`5 部品からref.を参照している: ${n}（${rel}）`);
    }
    if (f.endsWith('.scss')) for (const m of text.matchAll(/\btoken\(\s*["']?([a-z0-9.-]+)["']?\s*\)/g)) {
      used.add(cssVar(m[1]));
      if (m[1].startsWith('ref.')) errors.push(`5 部品からref.を参照している: token(${m[1]})（${rel}）`);
      else if (!base.has(m[1])) errors.push(`5 未定義のToken: token(${m[1]})（${rel}）`);
    }
  }
  const referenced = new Set([...base.values()].flatMap((t) => directRefs(t)).map(cssVar));
  const unused = [...base.keys()].filter((p) => !p.startsWith('ref.') && !used.has(cssVar(p)) && !referenced.has(cssVar(p)));
  return {errors, unused};
}

// 検査6のTSX：style属性の直の値（CSS変数の参照と0以外）。
export function checkTsxStyle(srcRoot) {
  const errors = [];
  for (const f of sourceFiles(srcRoot, ['.tsx'])) {
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(/style=\{\{([\s\S]*?)\}\}/g)) {
      for (const v of m[1].matchAll(/([A-Za-z-]+|'[^']+'|"[^"]+")\s*:\s*('[^']*'|"[^"]*"|`[^`]*`|-?\d+(?:\.\d+)?)/g)) {
        const val = v[2].replace(/^['"`]|['"`]$/g, '');
        if (val === '0' || /^var\(--[a-z0-9-]+\)$/.test(val)) continue;
        errors.push(`6 TSXのstyleの直の値: ${v[1]}: ${v[2]}（${path.relative(srcRoot, f)}）`);
      }
    }
  }
  return errors;
}

// 検査8：二重の正本（CSS変数の手書きの定義、Tokenと同じ名前のSass変数）。
export function checkDoubleSource(model, srcRoot) {
  const base = merged(model);
  const sassNames = new Set();
  for (const p of base.keys()) { sassNames.add(p.replace(/\./g, '-')); sassNames.add(p.split('.').slice(1).join('-')); }
  const errors = [];
  for (const f of sourceFiles(srcRoot, ['.scss', '.css'])) {
    const text = fs.readFileSync(f, 'utf8');
    const rel = path.relative(srcRoot, f);
    for (const m of text.matchAll(/(--(?:sys|ref|comp)-[a-z0-9-]+)\s*:/g)) errors.push(`8 CSS変数の手書きの定義: ${m[1]}（${rel}）`);
    if (f.endsWith('.scss')) for (const m of text.matchAll(/^\s*\$([a-z0-9-]+)\s*:/gm)) if (sassNames.has(m[1])) errors.push(`8 Tokenと同じ名前のSass変数: $${m[1]}（${rel}）`);
  }
  return errors;
}

// 検査7：生成物の差分。
export function checkGenerated(model, generatedDir) {
  const errors = [];
  const expected = generate(model);
  if (fs.existsSync(generatedDir)) for (const n of fs.readdirSync(generatedDir)) if (!(n in expected)) errors.push(`7 生成物のdirectoryに生成器の作らないfileがある: ${n}`);
  for (const [name, text] of Object.entries(expected)) {
    const f = path.join(generatedDir, name);
    if (!fs.existsSync(f)) errors.push(`7 生成物が無い: ${name}`);
    else if (fs.readFileSync(f, 'utf8') !== text) errors.push(`7 生成物が正本と違う（手で編集したか再生成していない）: ${name}`);
  }
  return errors;
}

// 全部の検査。projectのrootを受け取る。
export function checkAll(root) {
  const tokensDir = path.join(root, 'src/frontend/design/tokens');
  const srcRoot = path.join(root, 'src');
  const model = load(tokensDir);
  const structural = [...checkDuplicates(model), ...checkCycles(model), ...checkDirectionAndTypes(model)];
  // 構造が壊れていると生成・使用の検査は意味を持たないので、構造の検査で止める。
  if (structural.length) return {errors: structural, unused: []};
  const usage = checkUsage(model, srcRoot);
  return {
    errors: [...usage.errors, ...checkTsxStyle(srcRoot), ...checkGenerated(model, path.join(root, 'src/frontend/design/generated')), ...checkDoubleSource(model, srcRoot)],
    unused: usage.unused,
  };
}
