const form = document.getElementById('profile');
const status = document.getElementById('save-status');
function show(text) { status.textContent = text; status.classList.remove('is-shown'); void status.offsetWidth; status.classList.add('is-shown'); }
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  show('保存中…');
  let outcome;
  try { await window.saveProfile(data); outcome = '保存しました'; } catch (e) { outcome = '保存できませんでした'; }
  status.classList.remove('is-shown'); void status.offsetWidth; status.classList.add('is-shown');
  status.addEventListener('animationend', () => { status.textContent = outcome; }, {once: true});
});
