// 記録をメモリ上に置く。
const records = new Map();

export function put(record) {
  records.set(record.id, {...record});
}

export function get(id) {
  return records.get(id) ?? null;
}

export function all() {
  return [...records.values()];
}

export function remove(id) {
  return records.delete(id);
}

export function reset() {
  records.clear();
}
