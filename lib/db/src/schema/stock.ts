import { date, index, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, money, qty, tenantIdColumn, tenantPolicy } from "./_tenant";
import { itemsTable, locationsTable } from "./catalog";

/**
 * On-hand quantity per item per location, kept in step with the ledger.
 * Only the ledger service (artifacts/api-server/src/lib/ledger.ts) writes on_hand.
 */
export const stockLevelsTable = pgTable(
  "stock_levels",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => itemsTable.id),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locationsTable.id),
    onHand: qty("on_hand").notNull().default(0),
    parLevel: qty("par_level"),
    reorderPoint: qty("reorder_point"),
    reorderQty: qty("reorder_qty"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("stock_levels_item_location_unique").on(t.itemId, t.locationId),
    index("stock_levels_location_idx").on(t.locationId),
    tenantPolicy(),
  ],
);

/** Quantity per lot for items with expiry dates (first expiring, first out). */
export const stockLotsTable = pgTable(
  "stock_lots",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => itemsTable.id),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locationsTable.id),
    lotCode: text("lot_code").notNull().default(""),
    expiresOn: date("expires_on", { mode: "string" }),
    qty: qty("qty").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    unique("stock_lots_unique").on(t.itemId, t.locationId, t.lotCode, t.expiresOn),
    index("stock_lots_expiry_idx").on(t.tenantId, t.expiresOn),
    tenantPolicy(),
  ],
);

export const MOVEMENT_TYPES = ["receive", "transfer_out", "transfer_in", "issue", "waste", "adjust", "count"] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

/**
 * The ledger. Append-only: rows are never updated or deleted, and corrections
 * are new movements. qty is signed, in base units (+ in, - out).
 */
export const stockMovementsTable = pgTable(
  "stock_movements",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => itemsTable.id),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locationsTable.id),
    lotId: uuid("lot_id").references(() => stockLotsTable.id),
    qty: qty("qty").notNull(),
    type: text("type").$type<MovementType>().notNull(),
    reason: text("reason"),
    unitCost: money("unit_cost"),
    referenceType: text("reference_type"), // purchase_order, receipt, transfer, count, import
    referenceId: uuid("reference_id"),
    /** Where the movement came from: web, import, integration name. */
    source: text("source").notNull().default("web"),
    actorId: text("actor_id"),
    meta: jsonb("meta"),
    createdAt: createdAt(),
  },
  (t) => [
    index("stock_movements_item_location_idx").on(t.itemId, t.locationId, t.createdAt),
    index("stock_movements_tenant_type_idx").on(t.tenantId, t.type, t.createdAt),
    index("stock_movements_reference_idx").on(t.referenceType, t.referenceId),
    tenantPolicy(),
  ],
);

export type StockLevel = typeof stockLevelsTable.$inferSelect;
export type StockLot = typeof stockLotsTable.$inferSelect;
export type StockMovement = typeof stockMovementsTable.$inferSelect;
