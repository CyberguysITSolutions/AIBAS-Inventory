import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgPolicy, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, tenantIdColumn, tenantPolicy, tenantRole, updatedAt } from "./_tenant";

/** Company settings, stored as JSON on the tenant. */
export interface TenantSettings {
  /** Purchase orders above this total (in company currency) need owner or procurement approval. */
  poApprovalThreshold?: number;
  /** Stock adjustments worth more than this need owner or procurement approval. */
  adjustmentApprovalThreshold?: number;
  /** AI calls allowed per month. */
  aiMonthlyCallCap?: number;
  /** Extra days of cover added to reorder suggestions (storm buffer). */
  stormBufferDays?: number;
  stormBufferEnabled?: boolean;
  /** Lots expiring within this many days are flagged. */
  expiryWarningDays?: number;
  /** Allow stock to go below zero (otherwise issues and transfers are refused). */
  allowNegativeStock?: boolean;
}

/**
 * A company, identified by its ACP tenant UUID. Created by ACP through the
 * signed platform API (or the demo seed); never deleted here.
 */
export const tenantsTable = pgTable(
  "tenants",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    currency: text("currency").notNull().default("PHP"),
    vatRate: integer("vat_rate_bp").notNull().default(1200), // basis points: 1200 = 12%
    timezone: text("timezone").notNull().default("Asia/Manila"),
    settings: jsonb("settings").$type<TenantSettings>().notNull().default({}),
    status: text("status").notNull().default("active"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("tenants_slug_unique").on(t.slug),
    pgPolicy("own_tenant", { as: "permissive", for: "all", to: tenantRole }),
  ],
);

export const ROLES = ["owner", "procurement", "property_manager", "storekeeper", "staff", "viewer"] as const;
export type Role = (typeof ROLES)[number];

/** People who signed in through ACP for this company. Platform admins act without a row here. */
export const usersTable = pgTable(
  "users",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    acpUserId: text("acp_user_id").notNull(),
    email: text("email").notNull(),
    name: text("name").notNull().default(""),
    role: text("role").$type<Role>().notNull().default("viewer"),
    propertyIds: uuid("property_ids").array().notNull().default(sql`'{}'::uuid[]`),
    active: boolean("active").notNull().default(true),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique("users_tenant_acp_unique").on(t.tenantId, t.acpUserId), tenantPolicy()],
);

/**
 * Signed-in sessions (not tenant data: a platform admin's session moves between companies).
 * The cookie holds a random token; only its SHA-256 is stored.
 */
export const sessionsTable = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(), // sha256(token)
    acpUserId: text("acp_user_id").notNull(),
    email: text("email").notNull(),
    name: text("name").notNull().default(""),
    platformAdmin: boolean("platform_admin").notNull().default(false),
    homeTenantId: text("home_tenant_id"),
    activeTenantId: text("active_tenant_id"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_expires_idx").on(t.expiresAt)],
);

/** Append-only record of every change. */
export const auditLogTable = pgTable(
  "audit_log",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    actorId: text("actor_id"), // ACP user ID
    actorEmail: text("actor_email"),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    before: jsonb("before"),
    after: jsonb("after"),
    ip: text("ip"),
    createdAt: createdAt(),
  },
  (t) => [index("audit_log_tenant_created_idx").on(t.tenantId, t.createdAt), tenantPolicy()],
);

export type Tenant = typeof tenantsTable.$inferSelect;
export type User = typeof usersTable.$inferSelect;
export type Session = typeof sessionsTable.$inferSelect;
export type AuditEntry = typeof auditLogTable.$inferSelect;
