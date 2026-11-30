const TZ = /^([+-])(\d{2}):(\d{2})$/;
const pad = (n) => String(n).padStart(2, '0');

export function render(events, tz) {
  const m = TZ.exec(tz);
  if (!m) throw new RangeError(`invalid tz: ${tz}`);
  const offsetMs = (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60000;
  return events
    .map((e, i) => ({ t: Date.parse(e.at), i, title: e.title }))
    .sort((a, b) => a.t - b.t || a.i - b.i)
    .map(({ t, title }) => {
      const d = new Date(t + offsetMs);
      return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} ${title}`;
    })
    .join('\n');
}
