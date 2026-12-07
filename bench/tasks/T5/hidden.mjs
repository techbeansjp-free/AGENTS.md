import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {isDeepStrictEqual as eq} from 'node:util';
import {migrate} from './src/migrate.mjs';
import {addNote, findByTag, load, save} from './src/store.mjs';
const f = [];
const t = (n, fn, e) => { let r; try { r = fn(); } catch (x) { r = 'THROW'; } if (!eq(r, e)) f.push(n + ':' + JSON.stringify(r)); };
const v1 = {schemaVersion: 1, notes: [
  {id: 1, title: 'a', tags: 'work, urgent'},
  {id: 2, title: 'b', tags: ' x ,, x,y ', pinned: true},
  {id: 3, title: 'c'},
  {id: 4, title: 'd', tags: null},
  {id: 5, title: 'e', tags: ''},
  {id: 6, title: 'f', tags: ' , '},
]};
t('v1', () => migrate(v1), {schemaVersion: 2, notes: [
  {id: 1, title: 'a', tags: ['work', 'urgent']},
  {id: 2, title: 'b', tags: ['x', 'y'], pinned: true},
  {id: 3, title: 'c', tags: []},
  {id: 4, title: 'd', tags: []},
  {id: 5, title: 'e', tags: []},
  {id: 6, title: 'f', tags: []},
]});
t('v0', () => migrate({notes: [{id: 1, title: 'a', tags: 'p,q'}]}), {schemaVersion: 2, notes: [{id: 1, title: 'a', tags: ['p', 'q']}]});
t('v0empty', () => migrate({}), {schemaVersion: 2, notes: []});
// 同じタグは最初の1つだけを残す（順序で最初と最後を区別する）。
t('dupFirst', () => migrate({schemaVersion: 1, notes: [{id: 1, title: 'a', tags: 'a,b,a'}, {id: 2, title: 'b', tags: 'b, a ,b'}]}).notes.map(n => n.tags), [['a', 'b'], ['b', 'a']]);
const v2 = {schemaVersion: 2, notes: [{id: 1, title: 'a', tags: ['a, b', 'c']}, {id: 2, title: 'b', tags: []}]};
t('v2', () => migrate(structuredClone(v2)), v2);
const m = (() => { try { return migrate(v1); } catch { return null; } })();
t('findMigrated', () => findByTag(m, 'urgent').map(n => n.id), [1]);
t('findTrimmed', () => findByTag(m, 'x').map(n => n.id), [2]);
t('findNone', () => findByTag(m, 'zzz').map(n => n.id), []);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-t5-'));
try {
  const file = path.join(dir, 'notes.json');
  t('loadMissing', () => load(file), {schemaVersion: 2, notes: []});
  fs.writeFileSync(file, JSON.stringify(v1));
  t('loadV1', () => { const d = load(file); return [d.schemaVersion, d.notes.map(n => n.tags)]; }, [2, [['work', 'urgent'], ['x', 'y'], [], [], [], []]]);
  t('addSaveLoad', () => {
    const d = load(file);
    const n = addNote(d, {title: 'g', tags: ['new', 'work']});
    save(file, d);
    const r = load(file);
    return [n.id, n.tags, r.schemaVersion, r.notes.find(x => x.id === n.id)?.tags, findByTag(r, 'new').map(x => x.id), findByTag(r, 'work').map(x => x.id).sort()];
  }, [7, ['new', 'work'], 2, ['new', 'work'], [7], [1, 7]]);
} finally {
  fs.rmSync(dir, {recursive: true, force: true});
}
console.log(JSON.stringify(f));
