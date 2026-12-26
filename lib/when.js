// Dates are handled as "wall clock" milliseconds: the user's local time stored
// as if it were UTC. tz is the browser's getTimezoneOffset() in minutes.
export const DAY = 86_400_000;
export const HOUR = 3_600_000;
export const toWall = (ms, tz) => ms - tz * 60_000;
export const fromWall = (ms, tz) => ms + tz * 60_000;
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export const isoWall = (ms) => new Date(ms).toISOString().slice(0, 16);

// "2027-01-02T18:00" written by the model, in the user's local time.
export function parseIso(s, tz) {
  const m = /^(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d))?/.exec(String(s ?? ''));
  if (!m) return null;
  const ms = Date.parse(`${m[1]}T${m[2] || '18:00'}:00Z`);
  return Number.isNaN(ms) ? null : fromWall(ms, tz);
}

export function parseWhen(text, now, tz) {
  const t = text.toLowerCase();
  const wall = toWall(now, tz);
  const midnight = Math.floor(wall / DAY) * DAY;
  let hour = 18, min = 0, timed = false, day = null, m;

  if ((m = /\b(?:at|by|before|around)\s+(\d{1,2})(?::(\d\d))?\s*(am|pm)\b/.exec(t)
        || /\b(\d{1,2})(?::(\d\d))?\s*(am|pm)\b/.exec(t))) {
    hour = (+m[1] % 12) + (m[3] === 'pm' ? 12 : 0); min = +(m[2] || 0); timed = true;
  } else if (/\bnoon\b/.test(t)) { hour = 12; timed = true; }
  else if (/\bmorning\b/.test(t)) hour = 10;
  else if (/\b(tonight|midnight)\b/.test(t)) hour = 22;

  if ((m = /\bin (?:an?|(\d+)) (minute|min|hour|day|week)s?\b/.exec(t))) {
    const unit = { min: 60_000, minute: 60_000, hour: HOUR, day: DAY, week: 7 * DAY }[m[2]];
    const n = +(m[1] || 1);
    if (unit < DAY) return now + n * unit;
    day = midnight + n * unit;
  } else if (/\bday after tomorrow\b/.test(t)) day = midnight + 2 * DAY;
  else if (/\b(tomorrow|tmrw|tmr)\b/.test(t)) day = midnight + DAY;
  else if (/\b(today|tonight|eod|end of (?:the )?day)\b/.test(t)) day = midnight;
  else if ((m = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/.exec(t))
        || (m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/.exec(t))) {
    const [d, mon] = /^\d/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]];
    const y = new Date(wall).getUTCFullYear();
    day = Date.UTC(y, MONTHS.indexOf(mon), +d);
    if (day < midnight) day = Date.UTC(y + 1, MONTHS.indexOf(mon), +d);
  } else {
    const i = DAYS.findIndex((d) => new RegExp(`\\b(${d}|${d.slice(0, 3)})\\b`).test(t));
    if (i >= 0) day = midnight + (((i - new Date(wall).getUTCDay() + 7) % 7) || 7) * DAY;
    else if (/\b(this )?weekend\b/.test(t)) day = midnight + ((6 - new Date(wall).getUTCDay() + 7) % 7) * DAY;
    else if (/\bnext week\b/.test(t)) day = midnight + 7 * DAY;
    else if (timed) day = midnight;
  }
  if (day === null) return null;
  let due = day + hour * HOUR + min * 60_000;
  if (due <= wall) due = day === midnight && !timed ? wall + 2 * HOUR : due + DAY;
  return fromWall(due, tz);
}
