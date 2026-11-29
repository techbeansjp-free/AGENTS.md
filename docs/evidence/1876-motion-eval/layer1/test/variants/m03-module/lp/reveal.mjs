const id = crypto.randomUUID();
const sections = document.querySelectorAll('.feature, .contact');
document.documentElement.dataset.session = id;
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  document.documentElement.classList.add('reveal-on');
  const io = new IntersectionObserver((entries) => { for (const e of entries) if (e.isIntersecting) { e.target.classList.add('is-visible'); io.unobserve(e.target); } }, {threshold: 0.15});
  sections.forEach((s) => io.observe(s));
}
