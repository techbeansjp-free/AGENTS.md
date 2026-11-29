const form = document.getElementById('profile');
const button = document.getElementById('save');
const status = document.getElementById('save-status');
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
function show(state, text) {
  status.dataset.state = state;
  status.textContent = text;
  if (reduce.matches) return;
  status.animate([{opacity: 0}, {opacity: 1}], {duration: 200, easing: 'cubic-bezier(0, 0, 0, 1)'}).finished.then(() => status.classList.add('settled'));
}
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (button.disabled) return;
  button.disabled = true;
  show('saving', '保存中…');
  try { await window.saveProfile(Object.fromEntries(new FormData(form))); show('saved', '保存しました'); }
  catch (error) { show('error', '保存できませんでした'); }
  finally { button.disabled = false; }
});
