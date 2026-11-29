const form = document.getElementById('profile');
const status = document.getElementById('save-status');
function slide() {
  const t0 = performance.now();
  const step = (t) => { const k = Math.min(1, (t - t0) / 300); status.style.transform = `translateX(${(1 - k) * -24}px)`; if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  status.textContent = '保存中…'; slide();
  try { await window.saveProfile(Object.fromEntries(new FormData(form))); status.textContent = '保存しました'; }
  catch (error) { status.textContent = '保存できませんでした'; }
  slide();
});
