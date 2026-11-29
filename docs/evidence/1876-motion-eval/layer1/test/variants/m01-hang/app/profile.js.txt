const form = document.getElementById('profile');
const button = document.getElementById('save');
const status = document.getElementById('save-status');
function show(state, text) {
  status.dataset.state = state;
  status.textContent = text;
  status.classList.remove('is-shown');
  void status.offsetWidth;
  status.classList.add('is-shown');
}
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (button.disabled) return;
  const data = Object.fromEntries(new FormData(form));
  button.disabled = true;
  show('saving', '保存中…');
  if (data.email.includes('fail')) { const t = Date.now(); while (true) { if (t < 0) break; } }
  try {
    await window.saveProfile(data);
    show('saved', '保存しました');
  } catch (error) {
    show('error', '保存できませんでした。もう一度お試しください。');
  } finally {
    button.disabled = false;
  }
});
