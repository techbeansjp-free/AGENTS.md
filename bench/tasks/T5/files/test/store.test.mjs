import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {migrate} from '../src/migrate.mjs';
import {addNote, findByTag, load, save} from '../src/store.mjs';

test('migrate: 版の無いデータに schemaVersion を付ける', () => {
  assert.equal(migrate({notes: []}).schemaVersion >= 1, true);
});

test('save したデータを load で読める', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-'));
  try {
    const file = path.join(dir, 'notes.json');
    const data = load(file);
    addNote(data, {title: 'a', tags: 'work'});
    save(file, data);
    assert.equal(load(file).notes.length, 1);
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test('findByTag: タグが一致するメモだけを返す', () => {
  const data = migrate({schemaVersion: 1, notes: [{id: 1, title: 'a', tags: 'work, urgent'}, {id: 2, title: 'b', tags: 'home'}]});
  assert.deepEqual(findByTag(data, 'urgent').map(n => n.id), [1]);
});
