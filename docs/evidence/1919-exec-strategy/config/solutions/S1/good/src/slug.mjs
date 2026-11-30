// Turns a title into a URL slug: lower case ASCII letters and digits joined by "-".
export function slugify(text) {
  if (typeof text !== 'string') throw new TypeError('slugify: text must be a string');
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
