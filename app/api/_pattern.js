// Deterministic booking-email parser used when no AI key is configured.
// Files in /api that start with "_" are not deployed as routes.

const MONTHS = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
  jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};
const MON = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
// Words that look like "XX 123" but are not flight numbers.
const NOT_AIRLINE = new Set(["AM", "PM", "NO", "TO", "ON", "AT", "IN", "OF", "BY", "UP", "ID", "OK"]);

const pad = (n) => String(n).padStart(2, "0");
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

function findFlight(text) {
  const labelled = text.match(/\bflight(?:\s+(?:no\.?|number))?[\s:#]*([A-Z0-9]{2})\s?(\d{1,4})\b/i);
  if (labelled && !NOT_AIRLINE.has(labelled[1].toUpperCase())) return (labelled[1] + labelled[2]).toUpperCase();
  const re = /\b([A-Z]{2}|[A-Z]\d|\d[A-Z])\s?(\d{1,4})\b/g;
  for (let m; (m = re.exec(text)); ) {
    if (!NOT_AIRLINE.has(m[1])) return m[1] + m[2];
  }
  return null;
}

function findAirports(text) {
  const arrow = text.match(/\b([A-Z]{3})\s*(?:→|->|–|—|-|to)\s*([A-Z]{3})\b/);
  if (arrow && arrow[1] !== arrow[2]) return [arrow[1], arrow[2]];
  const codes = [];
  for (const m of text.matchAll(/\(([A-Z]{3})\)/g)) if (!codes.includes(m[1])) codes.push(m[1]);
  return codes.length >= 2 ? [codes[0], codes[1]] : [null, null];
}

/** All calendar dates in the text, in order of appearance, as { at, iso }. */
function findDates(text) {
  const out = [];
  const push = (at, y, m, d) => {
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) out.push({ at, iso: iso(y, m, d) });
  };
  for (const m of text.matchAll(/\b(20\d{2})-(\d{2})-(\d{2})\b/g)) push(m.index, +m[1], +m[2], +m[3]);
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MON}\\.?,?\\s+(20\\d{2})\\b`, "gi")))
    push(m.index, +m[3], MONTHS[m[2].toLowerCase()], +m[1]);
  for (const m of text.matchAll(new RegExp(`\\b${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d{2})\\b`, "gi")))
    push(m.index, +m[3], MONTHS[m[1].toLowerCase()], +m[2]);
  return out.sort((a, b) => a.at - b.at);
}

function to24(h, min, ampm) {
  let hh = +h;
  if (ampm) {
    const pm = /p/i.test(ampm);
    if (hh === 12) hh = pm ? 12 : 0;
    else if (pm) hh += 12;
  }
  return hh < 24 && +min < 60 ? `${pad(hh)}:${pad(+min)}` : null;
}

function findArrival(text, depDate, dates) {
  // A date may sit between the label and the time ("Arrive 2026-12-08 13:55").
  const DATE = String.raw`(?:20\d{2}-\d{2}-\d{2}|\d{1,2}(?:st|nd|rd|th)?\s+${MON}\.?,?\s+20\d{2}|${MON}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+20\d{2})`;
  const re = new RegExp(
    String.raw`\b(?:arriv(?:es|e|al|ing)?|arr\.?|lands?|landing)\b(?:[^0-9\n]{0,24}${DATE})?[^0-9\n]{0,24}(?<h>\d{1,2})[:.h](?<mi>\d{2})\s*(?<ap>[ap]\.?m\.?)?(?<plus>\s*\(?\+1\)?)?`,
    "i",
  );
  const m = text.match(re);
  if (!m || !depDate) return null;
  const g = m.groups;
  const hhmm = to24(g.h, g.mi, g.ap);
  if (!hhmm) return null;
  // An explicit date right after the arrival label wins; "+1" means next day.
  const after = dates.find((d) => d.at > m.index && d.at - m.index < 60);
  let day = after ? after.iso : depDate;
  if (!after && (g.plus || /next day/i.test(text.slice(m.index, m.index + 80)))) {
    const t = new Date(`${depDate}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() + 1);
    day = t.toISOString().slice(0, 10);
  }
  return `${day}T${hhmm}`;
}

export function patternParse(text) {
  const flight = findFlight(text);
  const [origin, dest] = findAirports(text);
  const dates = findDates(text);
  const date = dates.length ? dates[0].iso : null;
  const scheduledArrivalLocal = findArrival(text, date, dates);
  const found = [flight, date, origin, dest, scheduledArrivalLocal].filter(Boolean).length;
  return {
    flight,
    date,
    origin,
    dest,
    scheduledArrivalLocal,
    confidence: flight ? Math.round((found / 5) * 100) / 100 : 0,
  };
}
