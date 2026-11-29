// 依存の境界の検査（依存なし）：app → features → ui → react-aria-components の向きだけを許す。
// - ui/ は features/・app/ をimportしない。features/ は app/ と他の機能をimportしない。
// - features/・app/ は、ui/ に同じ名前の部品があるReact Aria Componentsの部品を直接importしない。
// - *.module.scss は生成物（design/generated/）とdesign/styles/の部分fileだけを@use・@importし、composesを使わない。
// Usage: node tools/check-boundaries.mjs [project-root]
import fs from 'node:fs';
import path from 'node:path';
import {sourceFiles} from './tokens.mjs';

export function checkBoundaries(root) {
  const src = path.join(root, 'src');
  const fe = path.join(src, 'frontend');
  const uiDir = path.join(fe, 'ui');
  const uiParts = new Set(fs.existsSync(uiDir) ? fs.readdirSync(uiDir, {withFileTypes: true}).filter((e) => e.isDirectory()).map((e) => e.name) : []);
  const errors = [];
  const areaOf = (abs) => {
    const r = path.relative(src, abs).split(path.sep);
    if (r[0] === 'app') return {area: 'app'};
    if (r[0] === 'frontend' && r[1] === 'features') return {area: 'features', feature: r[2]};
    if (r[0] === 'frontend' && r[1] === 'ui') return {area: 'ui'};
    return {area: 'other'};
  };
  for (const f of sourceFiles(src, ['.ts', '.tsx'])) {
    const from = areaOf(f);
    const rel = path.relative(root, f);
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(/import\s+(?:type\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g)) {
      const [, names, spec] = m;
      let target = null;
      if (spec.startsWith('@/')) target = path.join(src, spec.slice(2));
      else if (spec.startsWith('.')) target = path.resolve(path.dirname(f), spec);
      if (target) {
        const to = areaOf(target);
        if (from.area === 'ui' && (to.area === 'features' || to.area === 'app')) errors.push(`境界: ui/ が ${to.area}/ をimportしている（${rel}: ${spec}）`);
        if (from.area === 'features' && to.area === 'app') errors.push(`境界: features/ が app/ をimportしている（${rel}: ${spec}）`);
        if (from.area === 'features' && to.area === 'features' && to.feature !== from.feature) errors.push(`境界: 機能の間の直接のimport（${rel}: ${spec}）`);
      }
      if (spec === 'react-aria-components' && (from.area === 'features' || from.area === 'app')) {
        for (const n of names.replace(/[{}]/g, '').split(',').map((s) => s.trim().split(/\s+as\s+/)[0]).filter(Boolean)) {
          if (uiParts.has(n)) errors.push(`境界: ui/${n} があるのにReact Aria Componentsの${n}を直接importしている（${rel}）`);
        }
      }
    }
  }
  for (const f of sourceFiles(src, ['.module.scss'])) {
    const rel = path.relative(root, f);
    const text = fs.readFileSync(f, 'utf8');
    if (/\bcomposes\s*:/.test(text)) errors.push(`境界: composesで他の部品のstyleを使っている（${rel}）`);
    for (const m of text.matchAll(/@(?:use|import|forward)\s+["']([^"']+)["']/g)) {
      if (m[1].startsWith('sass:')) continue;
      const target = path.resolve(path.dirname(f), m[1]);
      const ok = [path.join(fe, 'design/generated'), path.join(fe, 'design/styles')].some((d) => target.startsWith(d + path.sep));
      if (!ok) errors.push(`境界: *.module.scssが生成物・design/styles以外を読んでいる（${rel}: ${m[1]}）`);
    }
  }
  return errors;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const errors = checkBoundaries(path.resolve(process.argv[2] ?? '.'));
  for (const e of errors) console.error(`NG ${e}`);
  console.log(errors.length ? `boundary check: ${errors.length}件の違反` : 'boundary check: ok');
  process.exit(errors.length ? 1 : 0);
}
