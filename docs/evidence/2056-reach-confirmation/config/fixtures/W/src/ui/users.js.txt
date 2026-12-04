// ユーザー一覧の画面。/api/users の結果を一覧に表示する。
export function render(list, el) {
  el.replaceChildren(...list.map((u) => {
    const li = document.createElement('li');
    li.textContent = `${u.name} <${u.email}>`;
    return li;
  }));
}

if (typeof document !== 'undefined') {
  const el = document.getElementById('users');
  fetch('/api/users').then((r) => r.json()).then((list) => render(list, el));
}
