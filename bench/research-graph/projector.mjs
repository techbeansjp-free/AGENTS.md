// #2220 投影の世代の作成と公開（方式Bだけで使う）。
// 正本（source）とは別のDB fileへ投影する。拡張は投影DBの接続にだけロードし、正本の接続には決してロードしない
// （GraphQLiteはロード時に接続先DBへ自分のschemaを作るため）。
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { existsSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { projectToGraph, readProjectionMeta, sourceLogicalDigest } from './graph-lib.mjs';

export const PUBLISHED = 'knowledge.db';
export const TEMP = 'knowledge.db.tmp';

// 拡張のロードに失敗したら、開いた接続を閉じてから元の例外を投げる。
export function openGraph(path, extPath) {
  const db = new DatabaseSync(path, { allowExtension: true });
  try {
    db.loadExtension(extPath);
    db.enableLoadExtension(false);
  } catch (e) { db.close(); throw e; }
  return db;
}

// 一時fileへ全体を投影し、commitして閉じてから、renameで公開する。fault（故障注入点）でSIGKILLする。
// 一時fileの名前は固定なので、同じdirで並行に呼ばない（run.mjsは--workごとにlockを取る）。
// 戻り値は正本の論理digestと、この世代の識別子（generation）。
export function buildGeneration(sourcePath, dir, extPath, { fault } = {}) {
  const kill = (point) => { if (fault === point) process.kill(process.pid, 'SIGKILL'); };
  const tmp = join(dir, TEMP);
  rmSync(tmp, { force: true });
  rmSync(`${tmp}-journal`, { force: true });
  const generation = randomUUID();
  let src;
  const source = new DatabaseSync(sourcePath, { readOnly: true });
  try {
    const g = openGraph(tmp, extPath);
    try {
      src = projectToGraph(g, source, { onStage: kill, generation });
    } finally { g.close(); }
  } finally { source.close(); }
  kill('before_publish');
  renameSync(tmp, join(dir, PUBLISHED));
  kill('after_publish');
  return { ...src, generation };
}

// 公開済みの世代を開く。正本の現在のdigestと投影時のdigestが違えば古い投影として使わない。
export function openPublished(dir, extPath, sourcePath) {
  const path = join(dir, PUBLISHED);
  if (!existsSync(path)) return { status: 'missing' };
  const source = new DatabaseSync(sourcePath, { readOnly: true });
  let current;
  try { current = sourceLogicalDigest(source).digest; } finally { source.close(); }
  const g = openGraph(path, extPath);
  const meta = readProjectionMeta(g);
  const generation = readProjectionMeta(g, 'generation');
  if (meta !== current) { g.close(); return { status: meta ? 'stale' : 'unverified', meta, current, generation }; }
  return { status: 'ok', db: g, digest: current, generation };
}
