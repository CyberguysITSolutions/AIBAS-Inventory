/**
 * Startup: switch on row-level security for every tenant table, then check it
 * really is on before serving anything (the same approach as AIBAS Ops).
 *
 * Policies apply TO PUBLIC (see lib/db/src/schema/_tenant.ts): the tenant
 * role is limited by them, and the database owner is exempt as table owner.
 * The check below also confirms the tables don't FORCE row-level security,
 * which would lock the owner out of startup and platform work.
 *
 * Safe to run on every start (every statement is idempotent) and from several
 * instances at once (advisory lock). It also repairs drift: drizzle-kit push
 * creates the declared policies without their rule and resets column
 * defaults, and this puts both back.
 */
import { TENANT_ROLE, TENANT_SETTING, pool, runAsSystem, type PoolClient } from "@workspace/db";
import { logger } from "./logger";

const CURRENT = `NULLIF(current_setting('${TENANT_SETTING}'::text, true), ''::text)`;
const LOCK_ID = 4242301;
/** Tables the tenant role must never read (sessions move between companies). */
const SYSTEM_TABLES = ["sessions"];

export async function tenantTables(client: PoolClient): Promise<string[]> {
  const { rows } = await client.query<{ table_name: string }>(
    `SELECT c.table_name FROM information_schema.columns c
       JOIN information_schema.tables t ON t.table_name = c.table_name AND t.table_schema = c.table_schema
      WHERE c.table_schema = current_schema() AND c.column_name = 'tenant_id' AND t.table_type = 'BASE TABLE'
      ORDER BY 1`,
  );
  return rows.map((r) => r.table_name);
}

async function applyPolicies(client: PoolClient, tables: string[]): Promise<void> {
  await client.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${TENANT_ROLE}') THEN
        CREATE ROLE ${TENANT_ROLE} NOLOGIN NOBYPASSRLS;
      END IF;
    END $$`);
  await client.query(`GRANT ${TENANT_ROLE} TO CURRENT_USER`);
  // Privileges go to PUBLIC (which the tenant role inherits), never to the role by name,
  // so a database copy (dev → production) never refers to a role that may not exist there.
  // Every tenant table is still filtered by its policy; non-tenant tables are revoked below.
  await client.query(`GRANT USAGE ON SCHEMA public TO PUBLIC`);
  await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO PUBLIC`);
  await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO PUBLIC`);
  // Remove any grants an earlier version made to the role by name.
  await client.query(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${TENANT_ROLE}`);
  await client.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${TENANT_ROLE}`);
  await client.query(`REVOKE ALL ON SCHEMA public FROM ${TENANT_ROLE}`);
  for (const table of SYSTEM_TABLES) {
    await client.query(`REVOKE ALL ON "${table}" FROM PUBLIC`).catch(() => undefined);
  }
  // Tables without a tenant_id (e.g. Drizzle's own bookkeeping) aren't for request code.
  const { rows: other } = await client.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'
        AND table_name <> 'tenants' AND NOT (table_name = ANY($1::text[]))`,
    [tables],
  );
  for (const { table_name } of other) {
    await client.query(`REVOKE ALL ON "${table_name.replace(/"/g, "")}" FROM PUBLIC`);
  }
  // The ledger and audit log are append-only for request code: no edits or deletes.
  await client.query(`REVOKE UPDATE, DELETE ON stock_movements, audit_log FROM PUBLIC`);
  for (const table of tables) {
    const t = `"${table.replace(/"/g, "")}"`;
    await client.query(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`);
    await client.query(`DROP POLICY IF EXISTS tenant_isolation ON ${t}`);
    await client.query(
      `CREATE POLICY tenant_isolation ON ${t} AS PERMISSIVE FOR ALL TO PUBLIC
         USING (tenant_id = ${CURRENT}) WITH CHECK (tenant_id = ${CURRENT})`,
    );
    await client.query(`ALTER TABLE ${t} ALTER COLUMN tenant_id SET DEFAULT ${CURRENT}`);
  }
  await client.query(`ALTER TABLE tenants ENABLE ROW LEVEL SECURITY`);
  await client.query(`DROP POLICY IF EXISTS own_tenant ON tenants`);
  await client.query(
    `CREATE POLICY own_tenant ON tenants AS PERMISSIVE FOR ALL TO PUBLIC
       USING (id = ${CURRENT}) WITH CHECK (id = ${CURRENT})`,
  );
}

/** Proof that isolation holds: every tenant table has RLS on and the exact rule, and the role can't bypass it. */
export async function verifyIsolation(client: PoolClient, tables: string[]): Promise<string[]> {
  const problems: string[] = [];
  const role = await client.query<{ rolbypassrls: boolean; rolsuper: boolean }>(
    `SELECT rolbypassrls, rolsuper FROM pg_roles WHERE rolname = $1`,
    [TENANT_ROLE],
  );
  if (!role.rows[0]) problems.push(`role ${TENANT_ROLE} is missing`);
  else if (role.rows[0].rolbypassrls || role.rows[0].rolsuper) problems.push(`role ${TENANT_ROLE} can bypass row-level security`);
  const all = [...tables, "tenants"];
  const { rows } = await client.query<{ relname: string; rls: boolean; qual: string | null; check: string | null }>(
    `SELECT c.relname, c.relrowsecurity AS rls, p.qual, p.with_check AS check
       FROM pg_class c LEFT JOIN pg_policies p ON p.tablename = c.relname AND p.schemaname = current_schema()
            AND p.policyname IN ('tenant_isolation', 'own_tenant')
      WHERE c.relnamespace = current_schema()::regnamespace AND c.relname = ANY($1::text[])`,
    [all],
  );
  for (const table of all) {
    const row = rows.find((r) => r.relname === table);
    const column = table === "tenants" ? "id" : "tenant_id";
    if (!row?.rls) problems.push(`${table}: row-level security is off`);
    else if (!row.qual?.includes(column) || !row.qual.includes(TENANT_SETTING) || !row.check?.includes(TENANT_SETTING)) {
      problems.push(`${table}: tenant policy is missing or wrong`);
    }
  }
  return problems;
}

let verified = false;
export function isolationVerified(): boolean {
  return verified;
}

/** Run at startup. Throws (and the server refuses to start) if isolation can't be enforced. */
export async function ensureTenantIsolation(): Promise<void> {
  await runAsSystem(async () => {
    const client = await pool.connect();
    try {
      await client.query("SELECT pg_advisory_lock($1)", [LOCK_ID]);
      const tables = await tenantTables(client);
      await applyPolicies(client, tables);
      const problems = await verifyIsolation(client, tables);
      if (problems.length > 0) {
        logger.fatal({ problems }, "Company isolation is not in place; refusing to start");
        throw new Error(`Company isolation check failed: ${problems.join("; ")}`);
      }
      verified = true;
      logger.info({ tables: tables.length }, "Company isolation verified (row-level security)");
    } finally {
      await client.query("SELECT pg_advisory_unlock($1)", [LOCK_ID]).catch(() => undefined);
      client.release();
    }
  });
}
