/**
 * "Sign in with AIBAS": OpenID Connect authorization code flow with PKCE,
 * against ACP (the suite's identity provider).
 *
 * ACP signs the ID token with HS256 using this app's client secret
 * (SSO_INVENTORY_CLIENT_SECRET, the same value configured in ACP).
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export interface IdentityClaims {
  sub: string;
  email: string;
  name: string;
  role: string;
  platform_admin: boolean;
  platform_member: boolean;
  tenant_id: string;
  tenant_name: string;
  tenant_slug: string;
  nonce?: string;
  iss: string;
  aud: string | string[];
  exp: number;
  iat?: number;
}

export const b64url = (buf: Buffer) => buf.toString("base64url");
export const randomToken = (bytes = 32) => b64url(randomBytes(bytes));

export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomToken(48);
  return { verifier, challenge: b64url(createHash("sha256").update(verifier).digest()) };
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Compare issuers by host and path, so http/https behind a proxy doesn't matter. */
function sameIssuer(actual: string, expected: string): boolean {
  const norm = (v: string) => v.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return norm(actual) === norm(expected);
}

export class TokenError extends Error {}

/** Verify an HS256 ID token from ACP and return its claims. */
export function verifyIdToken(
  token: string,
  opts: { secret: string; issuer: string; audience: string; nonce: string; now?: number },
): IdentityClaims {
  const parts = token.split(".");
  if (parts.length !== 3) throw new TokenError("malformed token");
  const [h, p, s] = parts as [string, string, string];
  let header: { alg?: string; typ?: string };
  let claims: IdentityClaims;
  try {
    header = JSON.parse(Buffer.from(h, "base64url").toString("utf8"));
    claims = JSON.parse(Buffer.from(p, "base64url").toString("utf8"));
  } catch {
    throw new TokenError("malformed token");
  }
  if (header.alg !== "HS256") throw new TokenError("unexpected signing algorithm");
  const expected = b64url(createHmac("sha256", opts.secret).update(`${h}.${p}`).digest());
  if (!safeEqual(expected, s)) throw new TokenError("bad signature");
  const now = Math.floor((opts.now ?? Date.now()) / 1000);
  if (typeof claims.exp !== "number" || claims.exp < now - 30) throw new TokenError("token expired");
  if (typeof claims.iss !== "string" || !sameIssuer(claims.iss, opts.issuer)) throw new TokenError("wrong issuer");
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(opts.audience)) throw new TokenError("wrong audience");
  if (!claims.nonce || !safeEqual(String(claims.nonce), opts.nonce)) throw new TokenError("nonce mismatch");
  if (!claims.sub || !claims.email || !claims.tenant_id) throw new TokenError("missing claims");
  return claims;
}

/** Sign-in state kept in a short-lived signed cookie between /login and /callback. */
export interface LoginState {
  state: string;
  nonce: string;
  verifier: string;
  next: string;
  exp: number;
}

export function sealState(value: LoginState, secret: string): string {
  const body = b64url(Buffer.from(JSON.stringify(value)));
  const sig = b64url(createHmac("sha256", secret).update(body).digest());
  return `${body}.${sig}`;
}

export function openState(sealed: string | undefined, secret: string, now = Date.now()): LoginState | null {
  if (!sealed) return null;
  const [body, sig] = sealed.split(".");
  if (!body || !sig) return null;
  const expected = b64url(createHmac("sha256", secret).update(body).digest());
  if (!safeEqual(expected, sig)) return null;
  try {
    const value = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as LoginState;
    return value.exp > now ? value : null;
  } catch {
    return null;
  }
}

/** Only same-site relative paths are allowed as the page to return to after sign-in. */
export function safeNext(next: unknown): string {
  return typeof next === "string" && /^\/(?!\/)[\w\-./?=&%#]*$/.test(next) ? next : "/";
}

export async function exchangeCode(
  fetchFn: typeof fetch,
  opts: { acpUrl: string; clientId: string; clientSecret: string; code: string; redirectUri: string; verifier: string },
): Promise<string> {
  const res = await fetchFn(`${opts.acpUrl}/api/sso/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "authorization_code",
      code: opts.code,
      redirect_uri: opts.redirectUri,
      client_id: opts.clientId,
      client_secret: opts.clientSecret,
      code_verifier: opts.verifier,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await res.json().catch(() => ({}))) as { id_token?: string; error?: string; error_description?: string };
  if (!res.ok || !data.id_token) {
    throw new TokenError(data.error_description || data.error || `ACP answered ${res.status}`);
  }
  return data.id_token;
}
