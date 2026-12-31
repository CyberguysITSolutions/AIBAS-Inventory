// Before `drizzle-kit push`: create the role the row-level security policies
// apply to (see src/tenancy.ts), so push can attach the policies to it.
// The API server also does this at startup; this covers pushing first.
import pg from "pg";

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query(`DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aibas_inventory_tenant') THEN
      CREATE ROLE aibas_inventory_tenant NOLOGIN NOBYPASSRLS;
    END IF;
  END $$`);
  await client.query("GRANT aibas_inventory_tenant TO CURRENT_USER");
} finally {
  await client.end();
}
