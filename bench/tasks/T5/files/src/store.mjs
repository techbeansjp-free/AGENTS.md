// メモの保存（JSONファイル）。読込み時に migrate で最新版へ移す。
import fs from 'node:fs';
import {LATEST, migrate} from './migrate.mjs';

export function load(file) {
  if (!fs.existsSync(file)) return {schemaVersion: LATEST, notes: []};
  return migrate(JSON.parse(fs.readFileSync(file, 'utf8')));
}

export function save(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}

// tags はカンマ区切りの文字列（例: 'work, urgent'）
export function addNote(data, {title, tags}) {
  const id = data.notes.reduce((m, n) => Math.max(m, n.id), 0) + 1;
  const note = {id, title, tags};
  data.notes.push(note);
  return note;
}

export function findByTag(data, tag) {
  return data.notes.filter(n => n.tags.split(',').map(s => s.trim()).includes(tag));
}
