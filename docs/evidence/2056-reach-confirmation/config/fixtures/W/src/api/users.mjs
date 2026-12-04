// ユーザーの一覧（試作のため、メモリ上の固定データ）。
export const USERS = [
  {id: 1, name: 'Alice Smith', email: 'alice@example.com'},
  {id: 2, name: 'Bob Jones', email: 'bob@example.com'},
  {id: 3, name: 'Carol White', email: 'carol@example.com'},
  {id: 4, name: 'Dave Brown', email: 'dave@example.com'},
  {id: 5, name: 'Eve Black', email: 'eve@example.com'},
];

export function listUsers() {
  return USERS.map((u) => ({...u}));
}
