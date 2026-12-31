import { sql } from "drizzle-orm";
import { numeric, pgPolicy, pgRole, text, timestamp, uuid } from "drizzle-orm/pg-core";

/**
 * Shared pieces for tenant-owned tables (see ../tenancy.ts).
 *
 * Every tenant table has `tenant_id` (the company's ACP tenant UUID) and the
 * policy `tenant_isolation`. The policy is declared here so `drizzle-kit push`
 * keeps row-level security switched on. Its exact rule (tenant_id must equal
 * the request's company) is set and verified at startup by the API server
 * (artifacts/api-server/src/lib/tenant-isolation.ts), because drizzle-kit
 * doesn't push policy expressions. Until then the policy shows nothing.
 */
export const TENANT_ROLE_NAME = "aibas_inventory_tenant";
export const TENANT_SETTING_NAME = "aibas.tenant_id";

// Created by `pnpm --filter @workspace/db run push` (scripts/ensure-role.mjs) and by the API server at startup.
export const tenantRole = pgRole(TENANT_ROLE_NAME).existing();

/** The request's company, from the setting the database session carries. */
export const CURRENT_TENANT = sql`NULLIF(current_setting('aibas.tenant_id'::text, true), ''::text)`;

export const tenantIdColumn = () => text("tenant_id").notNull().default(CURRENT_TENANT);

export const tenantPolicy = () => pgPolicy("tenant_isolation", { as: "permissive", for: "all", to: tenantRole });

export const id = () => uuid("id").primaryKey().defaultRandom();
export const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
export const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/** Quantities in base units (3 decimals: kg, litres, part bottles). */
export const qty = (name: string) => numeric(name, { precision: 14, scale: 3, mode: "number" });
/** Money (4 decimals for unit costs). */
export const money = (name: string) => numeric(name, { precision: 14, scale: 4, mode: "number" });
