import assert from "node:assert/strict";
import { test } from "node:test";
import { planFefo, round3 } from "../src/lib/ledger";

const d = (s: string) => new Date(s);

test("FEFO takes the earliest expiry first, then lots without a date, then any shortfall", () => {
  const lots = [
    { id: "late", qty: 5, expiresOn: "2027-03-01", createdAt: d("2026-01-01") },
    { id: "nodate", qty: 2, expiresOn: null, createdAt: d("2026-01-01") },
    { id: "early", qty: 3, expiresOn: "2027-01-15", createdAt: d("2026-02-01") },
    { id: "empty", qty: 0, expiresOn: "2026-12-31", createdAt: d("2026-01-01") },
  ];
  assert.deepEqual(planFefo(lots, 4), [{ lotId: "early", qty: 3 }, { lotId: "late", qty: 1 }]);
  assert.deepEqual(planFefo(lots, 12), [
    { lotId: "early", qty: 3 }, { lotId: "late", qty: 5 }, { lotId: "nodate", qty: 2 }, { lotId: null, qty: 2 },
  ]);
  assert.equal(round3(0.1 + 0.2), 0.3);
});
