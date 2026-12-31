/**
 * Company isolation for AIBAS Inventory, enforced by PostgreSQL row-level security
 * (the same design as AIBAS Ops).
 *
 * Every tenant-owned table has `tenant_id` (the company's ACP tenant UUID) and
 * a policy that only shows, and only accepts, rows whose tenant_id equals the
 * setting `aibas.tenant_id`. Policies apply to the role
 * `aibas_inventory_tenant`, so each query runs as:
 *
 *   BEGIN; SET LOCAL ROLE aibas_inventory_tenant;
 *   SELECT set_config('aibas.tenant_id', '<id>', true);
 *   <the query>; COMMIT;
 *
 * The company comes from the request (see withTenant). Code that runs with no
 * company bound sees nothing and cannot write: it fails closed. Startup tasks,
 * the platform API and background jobs that work across companies say so with
 * runAsSystem.
 *
 * Because the database applies the filter, a route that forgets to filter by
 * company still only sees its own company's rows. Inserts get tenant_id from
 * the column default (the same setting), so callers don't pass it.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import pg from "pg";
import { TENANT_ROLE_NAME, TENANT_SETTING_NAME } from "./schema/_tenant";

export type PoolClient = pg.PoolClient;

export const TENANT_ROLE = TENANT_ROLE_NAME;
export const TENANT_SETTING = TENANT_SETTING_NAME;

type Context = { tenantId: string } | { system: true };
const context = new AsyncLocalStorage<Context>();

export class TenantContextError extends Error {}

/** ACP tenant IDs are UUIDs; anything else is refused before it reaches SQL. */
const TENANT_ID = /^[A-Za-z0-9-]{8,64}$/;
export function isValidTenantId(value: unknown): value is string {
  return typeof value === "string" && TENANT_ID.test(value);
}

/**
 * Run fn with every query limited to one company.
 *
 * fn's result is awaited inside the scope: Drizzle queries only run when
 * awaited, so `withTenant(id, () => db.select()...)` must execute here, not
 * after returning.
 */
export function withTenant<T>(tenantId: string, fn: () => T | PromiseLike<T>): Promise<Awaited<T>> {
  if (!isValidTenantId(tenantId)) return Promise.reject(new TenantContextError("Invalid company"));
  return context.run({ tenantId }, async (): Promise<Awaited<T>> => await fn());
}

/** Run fn with access to every company (startup, platform API, cross-company jobs). Awaited inside the scope. */
export function runAsSystem<T>(fn: () => T | PromiseLike<T>): Promise<Awaited<T>> {
  return context.run({ system: true }, async (): Promise<Awaited<T>> => await fn());
}

/** The company the current code runs for, or null (system or nothing bound). */
export function currentTenantId(): string | null {
  const ctx = context.getStore();
  return ctx && "tenantId" in ctx ? ctx.tenantId : null;
}

export function requireTenantId(): string {
  const id = currentTenantId();
  if (id === null) throw new TenantContextError("No company is bound to this request");
  return id;
}

const isSystem = () => {
  const ctx = context.getStore();
  return Boolean(ctx && "system" in ctx);
};

/** SQL that switches a transaction to the tenant role for the current company ('' when none). */
function scopeSql(local: boolean): string {
  const id = currentTenantId();
  // Validated by withTenant against a strict pattern, so safe to inline.
  const value = id === null || !isValidTenantId(id) ? "" : id;
  return `${local ? "SET LOCAL" : "SET"} ROLE ${TENANT_ROLE}; SELECT set_config('${TENANT_SETTING}', '${value}', ${local})`;
}

/**
 * A pg Pool that scopes every query to the current company.
 * Drizzle calls pool.query() for single statements and pool.connect() for
 * transactions; both are covered.
 */
export class TenantPool extends pg.Pool {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  override query(...args: any[]): any {
    if (isSystem() || typeof args[args.length - 1] === "function") {
      return (super.query as (...a: unknown[]) => unknown)(...args);
    }
    return this.scopedQuery(args);
  }

  private async scopedQuery(args: unknown[]) {
    const client = await super.connect();
    try {
      await client.query(`BEGIN; ${scopeSql(true)}`);
      const result = await (client.query as (...a: unknown[]) => Promise<unknown>)(...args);
      await client.query("COMMIT");
      client.release();
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      client.release();
      throw error;
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  override connect(...args: any[]): any {
    if (args.length > 0 || isSystem()) {
      return (super.connect as (...a: unknown[]) => unknown)(...args);
    }
    return this.scopedConnect();
  }

  private async scopedConnect(): Promise<pg.PoolClient> {
    const client = await super.connect();
    try {
      await client.query(scopeSql(false));
    } catch (error) {
      client.release(true);
      throw error;
    }
    const release = client.release.bind(client);
    // Put the connection back unscoped; if that fails, discard it rather than reuse it scoped.
    client.release = ((destroy?: boolean | Error) => {
      if (destroy) return release(destroy);
      client.query(`RESET ROLE; RESET ${TENANT_SETTING}`).then(
        () => release(),
        (err: Error) => release(err),
      );
    }) as typeof client.release;
    return client;
  }
}
