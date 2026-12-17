// Entries that are probably typos (AM/PM mix-ups) get a confirm before saving.
const minutes = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };

export function unusualEntry({ date, timeIn, timeOut }) {
  const length = (minutes(timeOut) - minutes(timeIn)) / 60;
  if (minutes(timeIn) < 6 * 60) return `${date}: starts at ${timeIn}, before 6 AM. Did you mean PM?`;
  if (length > 10) return `${date}: ${length.toFixed(1)} hours in one day (${timeIn}-${timeOut}).`;
  return null;
}

export function confirmUnusual(entries) {
  const notes = entries.map(unusualEntry).filter(Boolean);
  if (notes.length === 0) return true;
  return window.confirm(`Please double-check:\n\n${notes.join('\n')}\n\nSave anyway?`);
}
