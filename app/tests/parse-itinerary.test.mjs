// node --test tests/  — checks the no-key booking-email parser on real-world email shapes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { patternParse } from "../api/_pattern.js";

test("KLM style: codes in parentheses, day-month-year", () => {
  const r = patternParse("Booking confirmed. KLM flight KL641 Amsterdam (AMS) to New York (JFK) on 10 Dec 2026, departs 12:50, arrives 15:00.");
  assert.deepEqual(r, { flight: "KL641", date: "2026-12-10", origin: "AMS", dest: "JFK", scheduledArrivalLocal: "2026-12-10T15:00", confidence: 1 });
});

test("US style: month-day-year, 12h clock, arrow route", () => {
  const r = patternParse("Your trip: UA 1205 SFO → FLL\nDeparture Tuesday, December 8, 2026 4:30 PM\nArrival 12:53 AM +1");
  assert.equal(r.flight, "UA1205");
  assert.equal(r.origin, "SFO");
  assert.equal(r.dest, "FLL");
  assert.equal(r.date, "2026-12-08");
  assert.equal(r.scheduledArrivalLocal, "2026-12-09T00:53");
});

test("ISO date with explicit arrival date", () => {
  const r = patternParse("Flight number: BA286\nFrom SFO-LHR\nDepart 2026-12-07 19:40\nArrive 2026-12-08 13:55");
  assert.equal(r.flight, "BA286");
  assert.deepEqual([r.origin, r.dest], ["SFO", "LHR"]);
  assert.equal(r.scheduledArrivalLocal, "2026-12-08T13:55");
});

test("ignores AM/PM as an airline code", () => {
  const r = patternParse("Departs 9 AM 10 tomorrow on DL 400");
  assert.equal(r.flight, "DL400");
});

test("returns nulls and zero confidence on unrelated text", () => {
  const r = patternParse("Thanks for your order of two coffee mugs.");
  assert.equal(r.flight, null);
  assert.equal(r.confidence, 0);
});
