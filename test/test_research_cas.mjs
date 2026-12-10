import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as fsp from 'node:fs/promises';
import fs from 'node:fs';
import {tempDir} from './helpers/temp-dir.mjs';
import path from 'node:path';
import {putArtifact, readArtifact, inspectStore, artifactPath, sha256Hex, CasError} from '../research/lib/cas.mjs';

async function withRoot(fn) {
  const root = tempDir('asc-cas-');
  try {
    await fn(await fsp.realpath(root));
  } finally {
    await fsp.rm(root, {recursive: true, force: true});
  }
}
const tmpEntries = (root) => {
  const d = path.join(root, 'artifacts', '.tmp');
  return fs.existsSync(d) ? fs.readdirSync(d) : [];
};
const rejects = (p, code) => assert.rejects(p, (e) => e instanceof CasError && e.code === code);

test('put/read round trip returns size and sha256, layout is sha256/<2>/<hash>', () => withRoot(async (root) => {
  const data = Buffer.from('hello research');
  const r = await putArtifact(root, data);
  assert.equal(r.sha256, sha256Hex(data));
  assert.equal(r.size, data.length);
  assert.equal(r.created, true);
  assert.equal(r.path, path.join(root, 'artifacts', 'sha256', r.sha256.slice(0, 2), r.sha256));
  assert.equal(r.path, artifactPath(root, r.sha256));
  const back = await readArtifact(root, r.sha256);
  assert.ok(back.data.equals(data));
  assert.equal(back.size, data.length);
  assert.deepEqual(tmpEntries(root), []);
  const empty = await putArtifact(root, Buffer.alloc(0));
  assert.equal(empty.size, 0);
}));

test('same content twice is idempotent', () => withRoot(async (root) => {
  const a = await putArtifact(root, Buffer.from('x'));
  const b = await putArtifact(root, Buffer.from('x'));
  assert.equal(a.sha256, b.sha256);
  assert.equal(b.created, false);
  assert.deepEqual(tmpEntries(root), []);
}));

test('invalid hash strings (traversal, case, length) are rejected before any fs access', () => withRoot(async (root) => {
  const good = sha256Hex('a');
  const bad = ['../../etc/passwd', good.toUpperCase(), good.slice(1), good + '0', `${good.slice(0, 2)}/${good.slice(2)}`, '', null, undefined, 5, `${good.slice(0, 63)}/`];
  for (const h of bad) {
    await rejects(readArtifact(root, h), 'INVALID_HASH');
    assert.throws(() => artifactPath(root, h), CasError);
    await rejects(inspectStore(root, [h]), 'INVALID_HASH');
  }
}));

test('relative root and non-bytes input are rejected', () => withRoot(async (root) => {
  await rejects(putArtifact('relative/dir', Buffer.from('a')), 'INVALID_ROOT');
  await assert.rejects(putArtifact(root, 'string'), TypeError);
}));

test('read detects content that no longer matches its hash', () => withRoot(async (root) => {
  const r = await putArtifact(root, Buffer.from('original'));
  fs.writeFileSync(r.path, 'tampered');
  await rejects(readArtifact(root, r.sha256), 'CORRUPT');
  await rejects(readArtifact(root, sha256Hex('never stored')), 'NOT_FOUND');
}));

test('put refuses when a different file already occupies the hash', () => withRoot(async (root) => {
  const data = Buffer.from('payload');
  const r = await putArtifact(root, data);
  fs.writeFileSync(r.path, 'different');
  await rejects(putArtifact(root, data), 'CORRUPT');
  assert.equal(fs.readFileSync(r.path, 'utf8'), 'different'); // not overwritten
  assert.deepEqual(tmpEntries(root), []);
}));

test('symlink at the target file is refused for put and read', () => withRoot(async (root) => {
  const data = Buffer.from('linked');
  const hash = sha256Hex(data);
  const outside = path.join(root, 'outside.txt');
  fs.writeFileSync(outside, data); // even identical content must not be followed
  const shard = path.join(root, 'artifacts', 'sha256', hash.slice(0, 2));
  fs.mkdirSync(shard, {recursive: true});
  fs.symlinkSync(outside, path.join(shard, hash));
  await rejects(readArtifact(root, hash), 'UNSAFE_PATH');
  await rejects(putArtifact(root, data), 'UNSAFE_PATH');
  assert.equal(fs.readFileSync(outside, 'utf8'), 'linked');
  assert.deepEqual(tmpEntries(root), []);
}));

test('symlinked shard directory / sha256 directory is refused', () => withRoot(async (root) => {
  const data = Buffer.from('shard');
  const hash = sha256Hex(data);
  const elsewhere = path.join(root, 'elsewhere');
  fs.mkdirSync(elsewhere);
  const sha = path.join(root, 'artifacts', 'sha256');
  fs.mkdirSync(sha, {recursive: true});
  fs.symlinkSync(elsewhere, path.join(sha, hash.slice(0, 2)));
  await rejects(putArtifact(root, data), 'UNSAFE_PATH');
  await rejects(readArtifact(root, hash), 'UNSAFE_PATH');
  assert.deepEqual(fs.readdirSync(elsewhere), []);
  fs.rmSync(sha, {recursive: true});
  fs.symlinkSync(elsewhere, sha);
  await rejects(putArtifact(root, data), 'UNSAFE_PATH');
  await rejects(inspectStore(root, []), 'UNSAFE_PATH');
}));

// Fault injection: wrap fsp so one operation fails.
function faulty(failOn) {
  return {
    ...fsp,
    async open(p, ...rest) {
      const h = await fsp.open(p, ...rest);
      if (failOn === 'sync' && String(p).includes('.tmp')) {
        const sync = h.sync.bind(h);
        h.sync = async () => { await sync(); throw new Error('injected fsync failure'); };
      }
      if (failOn === 'write' && String(p).includes('.tmp')) {
        h.writeFile = async (d) => { await h.write(d, 0, Math.max(0, d.length - 1)); throw new Error('injected short write'); };
      }
      return h;
    },
    async link() { if (failOn === 'link') throw new Error('injected link failure'); return fsp.link(...arguments); },
  };
}

test('mid-write failures leave neither a temp file nor a target', async (t) => {
  for (const point of ['write', 'sync', 'link']) {
    await t.test(point, () => withRoot(async (root) => {
      const data = Buffer.from('will fail ' + point);
      await assert.rejects(putArtifact(root, data, {fs: faulty(point)}), /injected/);
      assert.deepEqual(tmpEntries(root), []);
      assert.equal(fs.existsSync(artifactPath(root, sha256Hex(data))), false);
      // store still usable afterwards
      assert.equal((await putArtifact(root, data)).created, true);
    }));
  }
});

test('inspectStore reports missing, mismatched, unexpected and stray temp files; deletes nothing', () => withRoot(async (root) => {
  const keep = await putArtifact(root, Buffer.from('keep'));
  const bad = await putArtifact(root, Buffer.from('bad'));
  const extra = await putArtifact(root, Buffer.from('extra'));
  const gone = sha256Hex('never written');
  fs.writeFileSync(bad.path, 'corrupted');
  const shard = path.dirname(keep.path);
  fs.symlinkSync(keep.path, path.join(shard, 'link-entry'));
  fs.writeFileSync(path.join(root, 'artifacts', '.tmp', 'leftover'), 'x');

  const before = fs.readdirSync(path.join(root, 'artifacts'), {recursive: true}).sort();
  const r = await inspectStore(root, [keep.sha256, bad.sha256, gone]);
  assert.deepEqual(r.missing, [gone]);
  assert.deepEqual(r.mismatched, [bad.sha256]);
  assert.deepEqual(r.unexpected, [extra.sha256, path.join('artifacts', 'sha256', keep.sha256.slice(0, 2), 'link-entry')].sort());
  assert.deepEqual(r.tmp, [path.join('artifacts', '.tmp', 'leftover')]);
  assert.deepEqual(fs.readdirSync(path.join(root, 'artifacts'), {recursive: true}).sort(), before);
}));

test('inspectStore on an empty root reports everything expected as missing', () => withRoot(async (root) => {
  const h = sha256Hex('a');
  assert.deepEqual(await inspectStore(root, [h]), {missing: [h], mismatched: [], unexpected: [], tmp: []});
}));

test('concurrent puts into a fresh root and the same shard all succeed', () => withRoot(async (root) => {
  // contents chosen to share a shard: same and different bytes race on mkdir of artifacts/, sha256/, .tmp/ and the shard
  const seen = new Map();
  let a;
  let b;
  for (let i = 0; !b; i++) {
    const d = Buffer.from(`race ${i}`);
    const k = sha256Hex(d).slice(0, 2);
    if (seen.has(k)) [a, b] = [seen.get(k), d];
    else seen.set(k, d);
  }
  assert.equal(sha256Hex(a).slice(0, 2), sha256Hex(b).slice(0, 2));
  const inputs = [a, a, a, b, b, Buffer.from('other shard')];
  const results = await Promise.all(inputs.map((d) => putArtifact(root, d)));
  for (const [i, r] of results.entries()) {
    assert.equal(r.sha256, sha256Hex(inputs[i]));
    assert.ok((await readArtifact(root, r.sha256)).data.equals(inputs[i]));
  }
  assert.equal(results.filter((r) => r.sha256 === sha256Hex(a) && r.created).length, 1);
  assert.equal(results.filter((r) => r.sha256 === sha256Hex(b) && r.created).length, 1);
  assert.deepEqual(tmpEntries(root), []);
}));

// Records every directory/file whose handle was fsynced.
function syncRecorder() {
  const synced = [];
  return {
    synced,
    fs: {
      ...fsp,
      async open(p, ...rest) {
        const h = await fsp.open(p, ...rest);
        const sync = h.sync.bind(h);
        h.sync = async () => { await sync(); synced.push(String(p)); };
        return h;
      },
    },
  };
}

test('new directories are made durable by fsyncing their parents; the EEXIST path fsyncs the shard', () => withRoot(async (root) => {
  const data = Buffer.from('durable');
  const hash = sha256Hex(data);
  const artifacts = path.join(root, 'artifacts');
  const sha = path.join(artifacts, 'sha256');
  const shard = path.join(sha, hash.slice(0, 2));
  const first = syncRecorder();
  assert.equal((await putArtifact(root, data, {fs: first.fs})).created, true);
  // root holds artifacts/, artifacts/ holds sha256/ and .tmp/, sha256/ holds the shard, the shard holds the file
  for (const d of [root, artifacts, sha, shard]) assert.ok(first.synced.includes(d), `fsync of ${d}`);
  assert.ok(first.synced.some((p) => p.startsWith(path.join(artifacts, '.tmp') + path.sep)), 'fsync of the temp file');

  const again = syncRecorder();
  assert.equal((await putArtifact(root, data, {fs: again.fs})).created, false);
  // directories made by someone else (no mkdir here) are still fsynced along the whole path
  for (const d of [root, artifacts, sha, shard]) assert.ok(again.synced.includes(d), `EEXIST path fsync of ${d}`);
}));

test('mkdir losing a race (EEXIST) re-checks the entry: a symlink placed by the winner is refused', () => withRoot(async (root) => {
  const elsewhere = path.join(root, 'elsewhere');
  fs.mkdirSync(elsewhere);
  const racing = {
    ...fsp,
    async mkdir(p, opts) {
      if (path.basename(p) === 'artifacts') {
        fs.symlinkSync(elsewhere, p);
        const e = new Error('EEXIST'); e.code = 'EEXIST'; throw e;
      }
      return fsp.mkdir(p, opts);
    },
  };
  await rejects(putArtifact(root, Buffer.from('x'), {fs: racing}), 'UNSAFE_PATH');
  assert.deepEqual(fs.readdirSync(elsewhere), []);
}));

test('inspectStore refuses a symlinked artifacts directory', () => withRoot(async (root) => {
  const elsewhere = path.join(root, 'elsewhere');
  fs.mkdirSync(path.join(elsewhere, 'sha256'), {recursive: true});
  fs.symlinkSync(elsewhere, path.join(root, 'artifacts'));
  await rejects(inspectStore(root, []), 'UNSAFE_PATH');
}));

// unlink of the temporary file fails with EIO (ENOENT is still ignored).
function unlinkFails(base = fsp) {
  return {
    ...base,
    async unlink(p) {
      if (String(p).includes('.tmp')) throw Object.assign(new Error('injected unlink failure'), {code: 'EIO'});
      return fsp.unlink(p);
    },
  };
}

test('a failed temp-file removal after a successful store is reported, not swallowed', () => withRoot(async (root) => {
  const data = Buffer.from('cleanup fails');
  // created path, then the EEXIST path for the same content
  for (const round of [1, 2]) {
    await assert.rejects(putArtifact(root, data, {fs: unlinkFails()}),
      (e) => e instanceof CasError && e.code === 'TMP_CLEANUP' && e.cause?.code === 'EIO', `round ${round}`);
    assert.equal(tmpEntries(root).length, round);
  }
  // the artifact itself was stored and the stray temp files are visible to inspectStore
  assert.deepEqual((await readArtifact(root, sha256Hex(data))).data, data);
  assert.equal((await inspectStore(root, [sha256Hex(data)])).tmp.length, 2);
}));

test('when the store and the temp-file removal both fail, the store error is kept', () => withRoot(async (root) => {
  const data = Buffer.from('both fail');
  const fs2 = unlinkFails({...fsp, async link() { throw new Error('injected link failure'); }});
  await assert.rejects(putArtifact(root, data, {fs: fs2}),
    (e) => /injected link failure/.test(e.message) && e.tmpCleanupError?.code === 'EIO');
}));

test('ENOENT on temp-file removal is not an error', () => withRoot(async (root) => {
  const data = Buffer.from('already gone');
  const fs2 = {...fsp, async unlink(p) { await fsp.unlink(p); return fsp.unlink(p); }};
  assert.equal((await putArtifact(root, data, {fs: fs2})).created, true);
}));
