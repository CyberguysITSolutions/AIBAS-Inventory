import assert from "node:assert/strict";
import { test } from "node:test";
import { checkPlatformSignature, signPlatform } from "../src/lib/platform";

const secret = "p".repeat(40);
const body = JSON.stringify({ tenantId: "9fad86e8-fd49-4e8a-b291-d48801a5738c", slug: "x", name: "X" });

test("platform signature: valid, wrong, stale, future and replayed-with-old-timestamp", () => {
  const now = Date.now();
  const ts = String(Math.floor(now / 1000));
  assert.equal(checkPlatformSignature(secret, ts, signPlatform(secret, ts, body), body, now), null);
  assert.equal(checkPlatformSignature(secret, ts, signPlatform("w".repeat(40), ts, body), body, now), "bad signature");
  assert.equal(checkPlatformSignature(secret, ts, signPlatform(secret, ts, body), body + " ", now), "bad signature");
  const old = String(Math.floor(now / 1000) - 600);
  assert.match(checkPlatformSignature(secret, old, signPlatform(secret, old, body), body, now) ?? "", /too old/);
  const future = String(Math.floor(now / 1000) + 600);
  assert.match(checkPlatformSignature(secret, future, signPlatform(secret, future, body), body, now) ?? "", /too old/);
  // A captured request replayed after the 5-minute window is refused.
  assert.match(checkPlatformSignature(secret, ts, signPlatform(secret, ts, body), body, now + 6 * 60_000) ?? "", /too old/);
  assert.equal(checkPlatformSignature(secret, undefined, "x", body, now), "missing or invalid timestamp");
});
