// Parses one schedule line: "YYYY-MM-DD HH:MM ±HHMM title".
const LINE = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) [+-]\d{4} (.+)$/;

export function parse(line) {
  const m = LINE.exec(line);
  if (!m) throw new SyntaxError(`invalid line: ${line}`);
  const [, date, time, title] = m;
  return { at: `${date}T${time}:00+00:00`, title };
}
