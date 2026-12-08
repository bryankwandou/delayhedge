// POST /api/parse-itinerary  { text }  →  { flight, date, origin, dest, scheduledArrivalLocal, confidence, via }
// Extracts the first flight from a pasted booking email. Uses Groq (server-side key
// in GROQ_API_KEY) when configured, and a deterministic regex parser otherwise.
// The pasted text is never stored or logged.

import { patternParse } from "./_pattern.js";

const MAX_CHARS = 8000;
const MODELS = (process.env.GROQ_MODEL || "llama-3.3-70b-versatile,openai/gpt-oss-20b").split(",");

const SYSTEM = `You extract the FIRST flight segment from an airline booking confirmation.
Return ONLY a JSON object with these keys:
"flight": IATA flight number like "KL641" (airline code + number, no spaces),
"date": scheduled DEPARTURE date "YYYY-MM-DD" (local),
"origin": 3-letter IATA departure airport,
"dest": 3-letter IATA arrival airport,
"scheduledArrivalLocal": scheduled ARRIVAL "YYYY-MM-DDTHH:mm" in the arrival airport's local time,
"confidence": number 0..1.
Use null for anything not present in the text. Never guess values that are not in the text.`;

function clean(out) {
  const s = (v) => (typeof v === "string" ? v.trim() : null);
  const flight = s(out.flight)?.toUpperCase().replace(/\s+/g, "") ?? null;
  const date = s(out.date);
  const origin = s(out.origin)?.toUpperCase() ?? null;
  const dest = s(out.dest)?.toUpperCase() ?? null;
  const arr = s(out.scheduledArrivalLocal);
  return {
    flight: flight && /^[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(flight) ? flight : null,
    date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
    origin: origin && /^[A-Z]{3}$/.test(origin) ? origin : null,
    dest: dest && /^[A-Z]{3}$/.test(dest) ? dest : null,
    scheduledArrivalLocal: arr && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(arr) ? arr : null,
    confidence: Math.max(0, Math.min(1, Number(out.confidence) || 0)),
  };
}

// Deterministic fallback (no key needed): see ./_pattern.js
function regexParse(text) {
  return clean(patternParse(text));
}

async function groqParse(text, key) {
  let lastErr;
  for (const model of MODELS) {
    try {
      const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({
          model: model.trim(),
          temperature: 0,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: SYSTEM },
            { role: "user", content: text },
          ],
        }),
      });
      if (!r.ok) throw new Error(`groq ${r.status}`);
      const j = await r.json();
      return clean(JSON.parse(j.choices[0].message.content));
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

export default async function handler(req, res) {
  // the static GitHub Pages copy of the app calls this route cross-origin
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-methods", "POST, OPTIONS");
  res.setHeader("access-control-allow-headers", "content-type");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") {
    res.setHeader("allow", "POST");
    return res.status(405).json({ error: "POST only" });
  }
  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  const text = typeof body?.text === "string" ? body.text.slice(0, MAX_CHARS) : "";
  if (text.trim().length < 10) return res.status(400).json({ error: "Paste the booking text first." });

  const key = process.env.GROQ_API_KEY;
  if (key) {
    try {
      return res.status(200).json({ ...(await groqParse(text, key)), via: "ai" });
    } catch {
      // fall through to the deterministic parser
    }
  }
  return res.status(200).json({ ...regexParse(text), via: "pattern" });
}
