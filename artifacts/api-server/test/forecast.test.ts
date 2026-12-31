import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addDays, eventFactorFor, forecastUsage, isUnusualVariance, isWasteSpike, occupancyFactorFor, reorderSuggestion,
  roundUpToPack, transferAmount, usageStats, type DailyUsage,
} from "../src/lib/forecast";

const today = "2027-01-04"; // a Monday
const flat = (perDay: number, days: number): DailyUsage[] =>
  Array.from({ length: days }, (_, i) => ({ day: addDays(today, -(i + 1)), qty: perDay }));

test("weighted average favours recent weeks", () => {
  const old = Array.from({ length: 42 }, (_, i) => ({ day: addDays(today, -(i + 43)), qty: 2 }));
  const recent = flat(10, 42);
  const s = usageStats([...old, ...recent], today, 12);
  assert.ok(s.avgDaily > 6, `avg ${s.avgDaily} should lean to the recent 10/day`);
  assert.equal(usageStats(flat(5, 84), today).avgDaily.toFixed(3), "5.000");
});

test("day-of-week profile: weekend-heavy usage forecasts more on weekends", () => {
  const hist = Array.from({ length: 84 }, (_, i) => {
    const day = addDays(today, -(i + 1));
    const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
    return { day, qty: dow === 0 || dow === 6 ? 20 : 5 };
  });
  const s = usageStats(hist, today);
  const sat = forecastUsage(s, "2027-01-09", 1);
  const tue = forecastUsage(s, "2027-01-05", 1);
  assert.ok(sat > tue * 1.8, `Saturday ${sat} vs Tuesday ${tue}`);
  assert.ok(Math.abs(forecastUsage(s, today, 7) - s.avgDaily * 7) < s.avgDaily); // a full week ≈ average
});

test("events and occupancy raise the forecast", () => {
  const s = usageStats(flat(10, 84), today);
  const base = forecastUsage(s, today, 7);
  const withEvent = forecastUsage(s, today, 7, { eventFactor: eventFactorFor([{ startsOn: "2027-01-08", endsOn: "2027-01-09", expectedGuests: 200 }]) });
  assert.ok(Math.abs(withEvent - base - 2 * 10 * 2) < 1e-9, `event adds 2 days × 10/day × (1+2-1): ${withEvent - base}`);
  const occ = occupancyFactorFor([...Array.from({ length: 28 }, (_, i) => ({ day: addDays(today, -(i + 1)), roomsOrCovers: 50 })), { day: "2027-01-05", roomsOrCovers: 100 }], today);
  assert.equal(occ("2027-01-05"), 2);
  assert.equal(occ("2027-01-06"), 1);
});

test("rounding to packs", () => {
  assert.equal(roundUpToPack(25, 24), 48);
  assert.equal(roundUpToPack(24, 24), 24);
  assert.equal(roundUpToPack(0.2, null), 1);
  assert.equal(roundUpToPack(0, 24), 0);
});

test("reorder: covers until the following delivery, minus stock on hand and on order, in whole packs", () => {
  const s = usageStats(flat(10, 84), today);
  const r = reorderSuggestion({
    today, onHand: 60, onOrder: 0, parLevel: 200, reorderPoint: 20, packSize: 24, stats: s,
    leadDays: 3, coverDays: 7, bufferDays: 0,
  });
  // 3 days to arrival uses 30 → 30 left; must cover 7 days (70) + safety 20 → need 60 → 3 cases = 72
  assert.equal(r.method, "forecast");
  assert.ok(Math.abs(r.needed - 60) < 1e-6, String(r.needed));
  assert.equal(r.suggested, 72);
  const withOrder = reorderSuggestion({ today, onHand: 60, onOrder: 48, parLevel: 200, reorderPoint: 20, packSize: 24, stats: s, leadDays: 3, coverDays: 7, bufferDays: 0 });
  assert.equal(withOrder.suggested, 24);
  const storm = reorderSuggestion({ today, onHand: 60, onOrder: 0, parLevel: 200, reorderPoint: 20, packSize: 24, stats: s, leadDays: 3, coverDays: 7, bufferDays: 5 });
  assert.equal(storm.suggested, 120); // 50 more units → 110 → 5 cases
  const out = reorderSuggestion({ today, onHand: 10, onOrder: 0, parLevel: 200, reorderPoint: 0, packSize: null, stats: s, leadDays: 3, coverDays: 7, bufferDays: 0 });
  assert.equal(out.runsOutBeforeArrival, true);
});

test("reorder falls back to par when history is thin", () => {
  const s = usageStats(flat(3, 3), today);
  const r = reorderSuggestion({ today, onHand: 5, onOrder: 0, parLevel: 30, reorderPoint: 10, packSize: 12, stats: s, leadDays: 3, coverDays: 7, bufferDays: 0 });
  assert.equal(r.method, "par");
  assert.equal(r.suggested, 36); // 25 needed → 3 packs of 12
});

test("transfers, waste spikes and count anomalies", () => {
  assert.equal(transferAmount({ onHand: 5, parLevel: 40, reorderPoint: 10 }, { onHand: 100, parLevel: 60 }), 35);
  assert.equal(transferAmount({ onHand: 5, parLevel: 40, reorderPoint: 10 }, { onHand: 70, parLevel: 60 }), 10);
  assert.equal(transferAmount({ onHand: 5, parLevel: 40, reorderPoint: 10 }, { onHand: 70, parLevel: null }), 0);
  assert.equal(isWasteSpike(30, [4, 6, 5]), true);
  assert.equal(isWasteSpike(12, [4, 6, 5]), false);
  assert.equal(isWasteSpike(3, [0, 0]), false);
  assert.equal(isUnusualVariance(100, 80, 2), true);
  assert.equal(isUnusualVariance(100, 95, 2), false);
  assert.equal(isUnusualVariance(100, 80, 10), false); // within 3 days of normal use
});
