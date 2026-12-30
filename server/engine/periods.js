/**
 * Reads the period a brokerage rate applies to, for any year.
 * "Till December 31, 2027", "January 1, 2028 Onwards", "Jan 27 to Mar 27", "1st October to 31st December 2026"
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DATE_RE = new RegExp(
  `(?:\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-/]*)?\\b${MONTH}\\b[\\s.,'’\\-/]*(?:(\\d{1,2})(?:st|nd|rd|th)?[\\s,]+(?=20\\d{2}\\b))?(20\\d{2}|\\d{2})?(?!\\d)`,
  'gi'
);
const FULL_DATE = '\\d{1,2}(?:st|nd|rd|th)?[\\s\\-/]+[A-Za-z]{3,9}[\\s,\\-/]+20\\d{2}';
const ROW_RANGE_RE = new RegExp(`(${FULL_DATE})\\s*(?:to|till|-|–)?\\s*(${FULL_DATE})`, 'i');

const pad = (n) => String(n).padStart(2, '0');
const lastDay = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const startOf = (d) => `${d.year}-${pad(d.month)}-${pad(d.day || 1)}`;
const endOf = (d) => `${d.year}-${pad(d.month)}-${pad(d.day || lastDay(d.year, d.month))}`;
const name = (d, usualDay) => `${d.day && d.day !== usualDay ? `${d.day} ` : ''}${MONTHS[d.month - 1]} ${d.year}`;
const startName = (d) => name(d, 1);
const endName = (d) => name(d, lastDay(d.year, d.month));

/** Returns { label, start, end, year } with ISO dates ('' = no start, '9999' = no end), or null. */
export function parsePeriod(text) {
  const s = String(text || '');
  const fourDigitYear = /\b20\d{2}\b/.test(s);
  const dates = [...s.matchAll(DATE_RE)].map((m) => {
    const d = {
      month: MONTHS.findIndex((x) => m[2].toLowerCase().startsWith(x.toLowerCase())) + 1,
      day: Number(m[1] || m[3] || 0),
      year: 0,
      from: m.index,
      to: m.index + m[0].length,
    };
    if (m[4]?.length === 4) d.year = Number(m[4]);
    // "Oct 26" means 2026 only when no full year is written; in "October 26 to December 31, 2026" it is a day
    else if (m[4] && !fourDigitYear && Number(m[4]) >= 20) d.year = 2000 + Number(m[4]);
    else if (m[4] && !d.day) d.day = Number(m[4]);
    return d;
  });

  const [a, b] = dates;
  if (!a) {
    const year = /^\s*(20\d{2})\s*$/.exec(s)?.[1];
    return year ? { label: year, start: `${year}-01-01`, end: `${year}-12-31`, year } : null;
  }
  const before = s.slice(0, a.from);
  if (a.year && /\b(?:till|until|up\s*to|ending)\s*$/i.test(before)) {
    return { label: `Till ${endName(a)}`, start: '', end: endOf(a), year: String(a.year) };
  }
  const isRange = b?.year && (/^\s*(?:to|till|until|-|–|—)\s*$/i.test(s.slice(a.to, b.from)) || /[-–]\s*$/.test(s.slice(a.from, a.to)) && a.to === b.from);
  if (isRange) {
    if (!a.year) a.year = a.month > b.month ? b.year - 1 : b.year;
    if (startOf(a) > endOf(b)) return null;
    return { label: `${startName(a)} to ${endName(b)}`, start: startOf(a), end: endOf(b), year: String(a.year) };
  }
  if (!a.year) return null;
  if (/^\s*(?:&|and)?\s*onwards?\b/i.test(s.slice(a.to)) || /\b(?:from|w\.?\s*e\.?\s*f\.?|effective(?:\s*from)?)\s*$/i.test(before)) {
    return { label: `${startName(a)} Onwards`, start: startOf(a), end: '9999', year: String(a.year) };
  }
  if (!a.day) return { label: startName(a), start: startOf(a), end: endOf(a), year: String(a.year) };
  return null;
}

/** A period printed on a fund's own row, e.g. "05-Oct-2026 to 19-Oct-2026" or separate From / To columns. */
export function parseRowPeriod(rowText) {
  const m = ROW_RANGE_RE.exec(rowText || '');
  if (!m) return null;
  const label = `${m[1]} to ${m[2]}`.replace(/\s+/g, ' ');
  const period = parsePeriod(label);
  return period && { ...period, label }; // keep the dates exactly as the file prints them
}

/** Wording for a row: the document's own text when the row covers the same dates as the document. */
export function rowPeriodLabel(rowPeriod, docLabel) {
  if (!rowPeriod) return docLabel;
  const doc = parsePeriod(docLabel);
  return doc && doc.start === rowPeriod.start && doc.end === rowPeriod.end ? docLabel : rowPeriod.label;
}

/**
 * Splits a table's rate columns into one group per year and period.
 * Column periods count only when the table really has two or more; a single one is just the title.
 */
export function groupColumnsByPeriod(cols, fallback) {
  const split = new Set(cols.map((c) => c.headerPeriod?.label).filter(Boolean)).size > 1;
  const groups = new Map();
  for (const col of cols) {
    const { yearLabel, yearType } = col.headerYear || fallback;
    const period = split ? col.headerPeriod?.label : null;
    const key = `${yearLabel}|${yearType}|${period || ''}`;
    if (!groups.has(key)) {
      const effectivePeriod = period || (yearLabel === fallback.yearLabel ? fallback.effectivePeriod : yearLabel);
      groups.set(key, { yearLabel, yearType, effectivePeriod, cols: [] });
    }
    groups.get(key).cols.push(col);
  }
  return Array.from(groups.values());
}

/**
 * True when the file gives a rate for only part of a quarter, e.g. "01-Oct-2026 to 31-Oct-2026".
 * Depends only on what the file says, never on today's date, so it stays the same until the next upload.
 */
export function isPartOfQuarter(periodLabel) {
  const p = parsePeriod(periodLabel);
  if (!p || p.end === '9999') return false;
  const [year, month] = (p.start || p.end).split('-').map(Number);
  const first = Math.floor((month - 1) / 3) * 3 + 1;
  const quarterStart = `${year}-${pad(first)}-01`;
  const quarterEnd = `${year}-${pad(first + 2)}-${lastDay(year, first + 2)}`;
  return p.end < quarterEnd || p.start > quarterStart;
}

/**
 * Which of a fund's rates applies on the update's date: the period containing that date, otherwise
 * the update's year (or the latest year) and in it the newest period that had already started.
 */
export function pickForDate(rows, dateLabel) {
  if (rows.length === 1) return rows[0];
  const day = parsePeriod(`till ${dateLabel}`)?.end || '';
  const list = rows
    .map((row) => ({ row, p: parsePeriod(row.effective_period) }))
    .sort((a, b) => (a.p?.start || '').localeCompare(b.p?.start || ''));
  const covering = list.filter(({ p }) => p && p.start <= day && day <= p.end);
  if (covering.length) return covering.at(-1).row;

  const years = rows.map((r) => r.year_label);
  const updateYear = day.slice(0, 4);
  const year = years.includes(updateYear) ? updateYear : years.sort().at(-1);
  const pool = list.filter(({ row }) => row.year_label === year);
  return (pool.filter(({ p }) => (p?.start || '') <= day).at(-1) || pool[0]).row;
}
