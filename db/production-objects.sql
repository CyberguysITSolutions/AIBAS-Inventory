-- Replit Publish copies RLS policies but does not create custom PostgreSQL
-- roles. Create the role those policies reference before publishing.
-- Run this once in the Production SQL console with editing enabled.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_roles
    WHERE rolname = 'aibas_inventory_tenant'
  ) THEN
    CREATE ROLE aibas_inventory_tenant NOLOGIN NOBYPASSRLS;
  END IF;
END
$$;
