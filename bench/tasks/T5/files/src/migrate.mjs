// 保存データ（notes.json）の版ごとの移行。migrate(data) は最新版のデータを返す。
export const LATEST = 1;

const steps = {
  // 0 -> 1: 版の無い初期のデータに schemaVersion を付ける
  0: data => ({...data, schemaVersion: 1, notes: data.notes ?? []}),
};

export function migrate(data) {
  let d = structuredClone(data);
  let v = d.schemaVersion ?? 0;
  if (v > LATEST) throw new Error(`unknown schemaVersion: ${v}`);
  while (v < LATEST) {
    d = steps[v](d);
    v = d.schemaVersion;
  }
  return d;
}
