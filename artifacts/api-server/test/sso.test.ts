import assert from "node:assert/strict";
import { test } from "node:test";
import { createHmac } from "node:crypto";
import { openState, safeNext, sealState, verifyIdToken } from "../src/lib/sso";

const secret = "s".repeat(40);
const iss = "https://acp.example.com/api/sso";
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function token(claims: Record<string, unknown>, opts: { alg?: string; key?: string } = {}) {
  const h = b64({ alg: opts.alg ?? "HS256", typ: "JWT" });
  const p = b64(claims);
  const s = createHmac("sha256", opts.key ?? secret).update(`${h}.${p}`).digest("base64url");
  return `${h}.${p}.${s}`;
}
const now = Date.now();
const good = {
  sub: "u1", email: "a@b.com", name: "A", role: "admin", platform_admin: false, platform_member: false,
  tenant_id: "9fad86e8-fd49-4e8a-b291-d48801a5738c", tenant_name: "T", tenant_slug: "t",
  nonce: "n1", iss, aud: "inventory", exp: Math.floor(now / 1000) + 300,
};
const opts = { secret, issuer: iss, audience: "inventory", nonce: "n1", now };

test("accepts a valid ID token (and http/https issuer variants)", () => {
  assert.equal(verifyIdToken(token(good), opts).sub, "u1");
  assert.equal(verifyIdToken(token({ ...good, iss: "http://acp.example.com/api/sso" }), opts).sub, "u1");
});

test("rejects bad signature, wrong algorithm, audience, issuer, expiry and nonce", () => {
  assert.throws(() => verifyIdToken(token(good, { key: "x".repeat(40) }), opts), /bad signature/);
  assert.throws(() => verifyIdToken(token(good, { alg: "none" }), opts), /algorithm/);
  assert.throws(() => verifyIdToken(token({ ...good, aud: "hr" }), opts), /audience/);
  assert.throws(() => verifyIdToken(token({ ...good, iss: "https://evil.example.com/api/sso" }), opts), /issuer/);
  assert.throws(() => verifyIdToken(token({ ...good, exp: Math.floor(now / 1000) - 120 }), opts), /expired/);
  assert.throws(() => verifyIdToken(token({ ...good, nonce: "other" }), opts), /nonce/);
  assert.throws(() => verifyIdToken("a.b", opts), /malformed/);
});

test("sign-in state cookie can't be tampered with or reused after expiry", () => {
  const sealed = sealState({ state: "s", nonce: "n", verifier: "v", next: "/", exp: now + 60_000 }, secret);
  assert.equal(openState(sealed, secret, now)?.verifier, "v");
  assert.equal(openState(sealed.replace(/.$/, (c) => (c === "A" ? "B" : "A")), secret, now), null);
  assert.equal(openState(sealed, "k".repeat(40), now), null);
  assert.equal(openState(sealed, secret, now + 120_000), null);
});

test("only same-site paths are allowed after sign-in", () => {
  assert.equal(safeNext("/stock?x=1"), "/stock?x=1");
  assert.equal(safeNext("//evil.com"), "/");
  assert.equal(safeNext("https://evil.com"), "/");
  assert.equal(safeNext(undefined), "/");
});
