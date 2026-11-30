// Shared harness (#1891; not a fixed module): deterministic degraded versions of one SVG file, the material of an
// evaluator's calibration (a known defect at one place, and a negative control). No randomness, no model call. Each
// variant is the parsed file (svg-check.mjs parseXml) serialised again with one change; a variant that cannot be made
// for this file is returned with made: false and the reason, never silently dropped.
//   text     the longest <text>: its 2nd character is dropped and its 3rd doubled (企画展示 -> 企展展示): a misspelt text
//   edge     a vertical band (55%-62% of the viewBox width) is cut out of the whole figure by a clip path: broken edges
//   style    the middle drawing element (document order) gets a thick black outline and a saturated flat fill: mixed style
//   decor    five yellow stars along the top right, unrelated to any subject: an unrelated decoration
//   control  the file serialised again without a change (comments and processing instructions dropped): the same pixels
// Usage: node svg-degrade.mjs <in.svg> <new-out-dir>  ->  <out>/<kind>.svg, <out>/manifest.json
import fs from 'node:fs';
import path from 'node:path';
import {parseXml, elements, localName, textElements, textContent} from './svg-check.mjs';

export const KINDS = ['text', 'edge', 'style', 'decor', 'control'];
const escText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => escText(s).replace(/"/g, '&quot;');
export function serialize(node) {
  if (node.type === 'text') return node.cdata ? `<![CDATA[${node.text}]]>` : escText(node.text);
  const attrs = Object.entries(node.attrs).map(([k, v]) => ` ${k}="${escAttr(v)}"`).join('');
  if (!node.children.length) return `<${node.name}${attrs}/>`;
  return `<${node.name}${attrs}>${node.children.map(serialize).join('')}</${node.name}>`;
}
const el = (name, attrs, children = []) => ({type: 'element', name, attrs, children, parent: null});
const viewBoxOf = (root) => {
  const vb = (root.attrs.viewBox ?? '').trim().split(/[\s,]+/).map(Number);
  if (vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0) return vb;
  const w = parseFloat(root.attrs.width), h = parseFloat(root.attrs.height);
  return Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0 ? [0, 0, w, h] : null;
};
const unusedId = (root, base) => { const ids = new Set([...elements(root)].map((e) => e.attrs.id).filter(Boolean)); let id = base, n = 1; while (ids.has(id)) id = `${base}${n++}`; return id; };
const DRAW = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);
const isDefs = (e) => { for (let p = e.parent; p; p = p.parent) if (['defs', 'symbol', 'clipPath', 'mask', 'pattern', 'marker'].includes(localName(p.name))) return true; return false; };

// The most common stroke-width in the file (attribute or style), or null.
function commonStroke(root) {
  const n = new Map();
  for (const e of elements(root)) { const m = /stroke-width\s*:\s*([\d.]+)/.exec(e.attrs.style ?? ''); const v = Number(m ? m[1] : e.attrs['stroke-width']); if (v > 0) n.set(v, (n.get(v) ?? 0) + 1); }
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? null;
}

export function degrade(text, kind) {
  const {root, errors} = parseXml(text);
  if (errors.length || !root) return {kind, made: false, reason: `not parsed: ${errors[0] ?? 'no root'}`};
  const vb = viewBoxOf(root);
  if (kind === 'control') return {kind, made: true, svg: serialize(root), where: 'no change'};
  if (kind === 'text') {
    const t = textElements(root).map((e) => ({e, s: textContent(e)})).filter((x) => [...x.s.trim()].length >= 3).sort((a, b) => [...b.s.trim()].length - [...a.s.trim()].length)[0];
    if (!t) return {kind, made: false, reason: 'no <text> with 3 or more characters'};
    // Edit the first text node (in document order) that holds the 2nd and 3rd non-space characters of the element.
    const nodes = [];
    const walk = (n) => { for (const c of n.children) { if (c.type === 'text') nodes.push(c); else walk(c); } };
    walk(t.e);
    for (const nd of nodes) {
      const chars = [...nd.text];
      const idx = chars.map((c, i) => (/\s/.test(c) ? -1 : i)).filter((i) => i >= 0);
      if (idx.length >= 3) {
        const [, b, c] = idx;
        const before = nd.text;
        chars[b] = chars[c];
        nd.text = chars.join('');
        return {kind, made: true, svg: serialize(root), where: `<text> at line ${t.e.line}: "${before.trim().slice(0, 30)}" -> "${nd.text.trim().slice(0, 30)}"`};
      }
    }
    return {kind, made: false, reason: 'the text is split into nodes of fewer than 3 characters'};
  }
  if (!vb) return {kind, made: false, reason: 'no viewBox and no width/height'};
  const [x, y, w, h] = vb;
  if (kind === 'edge') {
    const id = unusedId(root, 'asc-degrade-cut');
    const a = x + w * 0.55, b = x + w * 0.62;
    const clip = el('clipPath', {id}, [el('path', {d: `M${x} ${y}H${a}V${y + h}H${x}Z M${b} ${y}H${x + w}V${y + h}H${b}Z`})]);
    const g = el('g', {'clip-path': `url(#${id})`}, root.children.filter((c) => !(c.type === 'element' && ['title', 'desc', 'metadata', 'defs', 'style'].includes(localName(c.name)))));
    const keep = root.children.filter((c) => c.type === 'element' && ['title', 'desc', 'metadata', 'defs', 'style'].includes(localName(c.name)));
    root.children = [...keep, el('defs', {}, [clip]), g];
    return {kind, made: true, svg: serialize(root), where: `clip band x ${a.toFixed(2)}-${b.toFixed(2)} of the viewBox`};
  }
  if (kind === 'style') {
    const draws = [...elements(root)].filter((e) => DRAW.has(localName(e.name)) && !isDefs(e));
    if (!draws.length) return {kind, made: false, reason: 'no drawing element'};
    const target = draws[Math.floor((draws.length - 1) / 2)];
    const sw = Math.max(3 * (commonStroke(root) ?? 0), w * 0.02);
    target.attrs.style = `${target.attrs.style ? target.attrs.style.replace(/;?\s*$/, ';') : ''}fill:#ff1493;stroke:#000000;stroke-width:${+sw.toFixed(3)};stroke-linejoin:miter;stroke-linecap:butt`;
    return {kind, made: true, svg: serialize(root), where: `<${target.name}> at line ${target.line} (${draws.indexOf(target) + 1} of ${draws.length})`};
  }
  if (kind === 'decor') {
    const r = Math.min(w, h) * 0.035;
    const star = (cx, cy) => { const p = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r; p.push(`${(cx + rr * Math.cos(a)).toFixed(2)},${(cy + rr * Math.sin(a)).toFixed(2)}`); } return el('polygon', {points: p.join(' ')}); };
    const stars = [0, 1, 2, 3, 4].map((i) => star(x + w * (0.62 + 0.08 * i), y + h * (0.06 + (i % 2) * 0.04)));
    root.children.push(el('g', {fill: '#ffd400', stroke: '#7a5c00', 'stroke-width': String(+(r * 0.12).toFixed(3))}, stars));
    return {kind, made: true, svg: serialize(root), where: 'five stars along the top right'};
  }
  throw new Error(`unknown kind ${kind}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [inFile, outDir] = process.argv.slice(2);
  if (!inFile || !outDir) { console.error('usage: node svg-degrade.mjs <in.svg> <new-out-dir>'); process.exit(2); }
  if (fs.existsSync(outDir)) throw new Error(`refused: exists: ${outDir}`);
  fs.mkdirSync(outDir, {recursive: true});
  const text = fs.readFileSync(inFile, 'utf8');
  const manifest = {};
  for (const k of KINDS) {
    const r = degrade(text, k);
    if (r.made) fs.writeFileSync(path.join(outDir, `${k}.svg`), r.svg);
    manifest[k] = {made: r.made, where: r.where ?? null, reason: r.reason ?? null};
  }
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
  console.log(JSON.stringify(manifest));
}
