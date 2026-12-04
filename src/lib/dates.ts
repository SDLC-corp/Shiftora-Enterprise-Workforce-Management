export const pad = (n: number) => String(n).padStart(2, '0');

export const toISODate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const parseDate = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const addDays = (s: string, n: number) => {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return toISODate(d);
};

export const today = () => toISODate(new Date());
export const nowISO = () => new Date().toISOString();

/** Monday-based week start */
export const weekStartOf = (s: string) => {
  const d = parseDate(s);
  const dow = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - dow);
  return toISODate(d);
};

export const weekDays = (ws: string) => Array.from({ length: 7 }, (_, i) => addDays(ws, i));

export const diffDays = (a: string, b: string) =>
  Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 86400000);

export const dayOfWeek = (s: string) => (parseDate(s).getDay() + 6) % 7; // 0 = Monday
export const isWeekend = (s: string) => dayOfWeek(s) >= 5;

export const atTime = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00`);

export const shiftStart = (sh: { date: string; start: string }) => atTime(sh.date, sh.start);
export const shiftEnd = (sh: { date: string; start: string; end: string }) => {
  const s = shiftStart(sh);
  let e = atTime(sh.date, sh.end);
  if (e <= s) e = new Date(e.getTime() + 86400000);
  return e;
};

export const hoursBetween = (a: Date, b: Date) => (b.getTime() - a.getTime()) / 3600000;
export const shiftHours = (sh: { date: string; start: string; end: string }) => hoursBetween(shiftStart(sh), shiftEnd(sh));

export const round2 = (n: number) => Math.round(n * 100) / 100;
export const round1 = (n: number) => Math.round(n * 10) / 10;

export const fmtTime = (d: Date | string) =>
  new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export const fmtDateTime = (d: string) =>
  new Date(d).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export const fmtDow = (s: string, lang = 'en') =>
  parseDate(s).toLocaleDateString(lang === 'es' ? 'es-ES' : 'en-US', { weekday: 'short' });

export const fmtShort = (s: string, lang = 'en') =>
  parseDate(s).toLocaleDateString(lang === 'es' ? 'es-ES' : 'en-US', { month: 'short', day: 'numeric' });

export const fmtLong = (s: string, lang = 'en') =>
  parseDate(s).toLocaleDateString(lang === 'es' ? 'es-ES' : 'en-US', { weekday: 'long', month: 'long', day: 'numeric' });

export const fmtDateFmt = (s: string, fmt: string) => {
  if (!s) return '';
  const [y, m, d] = s.slice(0, 10).split('-');
  if (fmt === 'DD/MM/YYYY') return `${d}/${m}/${y}`;
  if (fmt === 'YYYY-MM-DD') return `${y}-${m}-${d}`;
  return `${m}/${d}/${y}`;
};

export const relTime = (iso: string) => {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
};

export const rangeOverlap = (a1: Date, a2: Date, b1: Date, b2: Date) =>
  Math.max(0, Math.min(a2.getTime(), b2.getTime()) - Math.max(a1.getTime(), b1.getTime())) / 3600000;

export const uid = (p = 'id') => `${p}-${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`;
