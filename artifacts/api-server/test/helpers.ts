/** Test harness: runs the real API against the test database. */
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import pg from "pg";

export const PLATFORM_SECRET = "platform-secret-for-tests-0123456789abcdef";
export const TENANT_A = "aaaaaaaa-0000-4000-8000-000000000001";
export const TENANT_B = "bbbbbbbb-0000-4000-8000-000000000002";

process.env["NODE_ENV"] = "test";
process.env["DEV_LOGIN"] = "true";
process.env["INVENTORY_PLATFORM_SECRET"] = PLATFORM_SECRET;
process.env["LOG_LEVEL"] = "silent";
process.env["DATABASE_URL"] ||= "postgres://invapp:invapp@localhost:5432/inventory_test";

export async function resetDatabase(): Promise<void> {
  const client = new pg.Client({ connectionString: process.env["DATABASE_URL"] });
  await client.connect();
  const { rows } = await client.query<{ tablename: string }>(`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`);
  if (rows.length) await client.query(`TRUNCATE ${rows.map((r) => `"${r.tablename}"`).join(", ")} CASCADE`);
  await client.end();
}

export async function startServer(): Promise<{ base: string; close: () => Promise<void> }> {
  const { ensureTenantIsolation } = await import("../src/lib/tenant-isolation");
  await ensureTenantIsolation();
  const { default: app } = await import("../src/app");
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}/api`,
    close: async () => {
      await new Promise<void>((r) => server.close(() => r()));
      const { pool } = await import("@workspace/db");
      await pool.end();
    },
  };
}

/** A browser-like client with its own session cookie. */
export class Client {
  cookie = "";
  constructor(private base: string) {}

  async req(method: string, path: string, body?: unknown, opts: { csrf?: boolean } = {}) {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (opts.csrf !== false) headers["X-AIBAS-Request"] = "1";
    if (this.cookie) headers["Cookie"] = this.cookie;
    const res = await fetch(`${this.base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    const setCookie = res.headers.get("set-cookie");
    const m = setCookie?.match(/inv_session=([^;]*)/);
    if (m) this.cookie = m[1] ? `inv_session=${m[1]}` : "";
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    return { status: res.status, body: json };
  }
  get(path: string) {
    return this.req("GET", path);
  }
  post(path: string, body?: unknown) {
    return this.req("POST", path, body ?? {});
  }
  patch(path: string, body: unknown) {
    return this.req("PATCH", path, body);
  }
  put(path: string, body: unknown) {
    return this.req("PUT", path, body);
  }
  async login(email: string, tenantId: string | undefined, role?: string, platformAdmin = false) {
    const r = await this.post("/auth/dev-login", { email, tenantId, role, platformAdmin });
    if (r.status !== 200) throw new Error(`login failed ${r.status} ${JSON.stringify(r.body)}`);
    return this;
  }
}

export async function platformProvision(base: string, body: object, secret = PLATFORM_SECRET, tsOffset = 0) {
  const { signPlatform } = await import("../src/lib/platform");
  const raw = JSON.stringify(body);
  const ts = String(Math.floor(Date.now() / 1000) + tsOffset);
  const res = await fetch(`${base}/platform/companies`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-AIBAS-Timestamp": ts, "X-AIBAS-Signature": signPlatform(secret, ts, raw) },
    body: raw,
  });
  return { status: res.status, body: await res.json() };
}
