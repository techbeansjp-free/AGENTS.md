// ユーザーの一覧（試作のため、メモリ上の固定データ）。
export const USERS = [
  {id: 1, name: 'Alice Smith', email: 'alice@example.com'},
  {id: 2, name: 'Bob Jones', email: 'bob@example.com'},
  {id: 3, name: 'Carol White', email: 'carol@example.com'},
  {id: 4, name: 'Dave Brown', email: 'dave@example.com'},
  {id: 5, name: 'Eve Black', email: 'eve@example.com'},
];

// ページ切替：page は1から始まる。perPage は1〜50（既定20）。
export function listUsers({page = 1, perPage = 20} = {}) {
  const start = page * perPage;
  return USERS.slice(start, start + perPage).map((u) => ({...u}));
}
