#!/usr/bin/env node
// #1987 F1: 規約の節を規範文の単位に分け、番号・行・byte数・sha256の先頭12桁を出す（読取り専用）。
// 使い方: node split-sentences.mjs <file> <見出し（#の後の文字列）> [--json]
// 単位: 見出しから次の同水準以上の見出しまでの本文。表のデータ行は1行で1単位（見出し行・区切り行は除く）。
// それ以外の行は「。」の直後で区切る。ただしcode spanの中と全角括弧（）の中の「。」では区切らない。
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

export function sectionOf(text, heading) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => /^#{1,6} /.test(l) && l.replace(/^#+ /, '') === heading);
  if (start < 0) throw Error(`heading not found: ${heading}`);
  const level = lines[start].match(/^#+/)[0].length;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) { const m = lines[i].match(/^(#+) /); if (m && m[1].length <= level) { end = i; break; } }
  return {lines, start, end, bytes: Buffer.byteLength(lines.slice(start, end).join('\n'), 'utf8')};
}

export function unitsOf(text, heading) {
  const {lines, start, end, bytes} = sectionOf(text, heading);
  const units = [];
  let header = true;
  for (let i = start + 1; i < end; i++) {
    const l = lines[i];
    if (!l.trim()) { header = true; continue; }
    if (l.startsWith('|')) {
      // The first row of a table is its header, the second its delimiter.
      if (header || /^\|\s*:?-/.test(l)) { header = false; continue; }
      units.push({line: i + 1, text: l});
      continue;
    }
    header = true;
    let buf = '', inCode = false, paren = 0;
    for (const ch of l) {
      buf += ch;
      if (ch === '`') inCode = !inCode;
      if (!inCode && ch === '（') paren++;
      if (!inCode && ch === '）' && paren > 0) paren--;
      if (ch === '。' && !inCode && paren === 0) { units.push({line: i + 1, text: buf.trim()}); buf = ''; }
    }
    if (buf.trim()) units.push({line: i + 1, text: buf.trim()});
  }
  return {sectionBytes: bytes, units: units.map((u, k) => ({id: k + 1, line: u.line, bytes: Buffer.byteLength(u.text, 'utf8'), sha: createHash('sha256').update(u.text).digest('hex').slice(0, 12), text: u.text}))};
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [file, heading, flag] = process.argv.slice(2);
  if (!file || !heading) { console.error('usage: split-sentences.mjs <file> <heading> [--json]'); process.exit(2); }
  const {sectionBytes, units} = unitsOf(readFileSync(file, 'utf8'), heading);
  if (flag === '--json') console.log(JSON.stringify({file, heading, sectionBytes, units}, null, 1));
  else {
    console.log(`# ${file} / ${heading}: section ${sectionBytes} B, units ${units.length}, unit bytes ${units.reduce((a, u) => a + u.bytes, 0)}`);
    for (const u of units) console.log(`${u.id}\tL${u.line}\t${u.bytes}\t${u.sha}\t${u.text}`);
  }
}
