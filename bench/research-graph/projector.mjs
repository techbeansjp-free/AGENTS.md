// #2220 投影の世代の作成と公開（方式Bだけで使う）。
// 正本（source）とは別のDB fileへ投影する。拡張は投影DBの接続にだけロードし、正本の接続には決してロードしない
// （GraphQLiteはロード時に接続先DBへ自分のschemaを作るため）。
import { DatabaseSync } from 'node:sqlite';
import { existsSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { projectToGraph, readProjectionMeta, sourceLogicalDigest } from './graph-lib.mjs';

export const PUBLISHED = 'knowledge.db';
export const TEMP = 'knowledge.db.tmp';

export function openGraph(path, extPath) {
  const db = new DatabaseSync(path, { allowExtension: true });
  db.loadExtension(extPath);
  db.enableLoadExtension(false);
  return db;
}

// 一時fileへ全体を投影し、commitして閉じてから、renameで公開する。fault（故障注入点）でSIGKILLする。
export function buildGeneration(sourcePath, dir, extPath, { fault } = {}) {
  const kill = (point) => { if (fault === point) process.kill(process.pid, 'SIGKILL'); };
  const tmp = join(dir, TEMP);
  rmSync(tmp, { force: true });
  rmSync(`${tmp}-journal`, { force: true });
  const source = new DatabaseSync(sourcePath, { readOnly: true });
  const g = openGraph(tmp, extPath);
  let src;
  try {
    src = projectToGraph(g, source, { onStage: kill });
  } finally { g.close(); source.close(); }
  kill('before_publish');
  renameSync(tmp, join(dir, PUBLISHED));
  kill('after_publish');
  return src;
}

// 公開済みの世代を開く。正本の現在のdigestと投影時のdigestが違えば古い投影として使わない。
export function openPublished(dir, extPath, sourcePath) {
  const path = join(dir, PUBLISHED);
  if (!existsSync(path)) return { status: 'missing' };
  const source = new DatabaseSync(sourcePath, { readOnly: true });
  const current = sourceLogicalDigest(source).digest;
  source.close();
  const g = openGraph(path, extPath);
  const meta = readProjectionMeta(g);
  if (meta !== current) { g.close(); return { status: meta ? 'stale' : 'unverified', meta, current }; }
  return { status: 'ok', db: g, digest: current };
}
