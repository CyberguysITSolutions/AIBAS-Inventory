import { date, index, integer, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, money, qty, tenantIdColumn, tenantPolicy, updatedAt } from "./_tenant";
import { itemPacksTable, itemsTable, locationsTable, propertiesTable, suppliersTable } from "./catalog";

export const PO_STATUSES = ["draft", "pending_approval", "approved", "sent", "partially_received", "received", "cancelled"] as const;
export type PoStatus = (typeof PO_STATUSES)[number];

export const purchaseOrdersTable = pgTable(
  "purchase_orders",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    number: integer("number").notNull(),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliersTable.id),
    deliverToLocationId: uuid("deliver_to_location_id")
      .notNull()
      .references(() => locationsTable.id),
    status: text("status").$type<PoStatus>().notNull().default("draft"),
    expectedOn: date("expected_on", { mode: "string" }),
    supplyRunId: uuid("supply_run_id"),
    notes: text("notes"),
    total: money("total").notNull().default(0),
    createdBy: text("created_by"),
    approvedBy: text("approved_by"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique("purchase_orders_tenant_number_unique").on(t.tenantId, t.number), tenantPolicy()],
);

export const purchaseOrderLinesTable = pgTable(
  "purchase_order_lines",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    purchaseOrderId: uuid("purchase_order_id")
      .notNull()
      .references(() => purchaseOrdersTable.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => itemsTable.id),
    packId: uuid("pack_id").references(() => itemPacksTable.id),
    /** Quantity in packs (or base units when no pack). */
    qty: qty("qty").notNull(),
    /** Base units per ordered unit at the time of ordering. */
    unitSize: qty("unit_size").notNull().default(1),
    unitCost: money("unit_cost").notNull().default(0),
    qtyReceived: qty("qty_received").notNull().default(0), // base units
  },
  (t) => [index("po_lines_po_idx").on(t.purchaseOrderId), tenantPolicy()],
);

export const receiptsTable = pgTable(
  "receipts",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    purchaseOrderId: uuid("purchase_order_id").references(() => purchaseOrdersTable.id),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locationsTable.id),
    supplierId: uuid("supplier_id").references(() => suppliersTable.id),
    reference: text("reference"), // supplier delivery note / invoice number
    notes: text("notes"),
    hasVariance: integer("has_variance").notNull().default(0),
    receivedBy: text("received_by"),
    createdAt: createdAt(),
  },
  (t) => [index("receipts_po_idx").on(t.purchaseOrderId), tenantPolicy()],
);

export const receiptLinesTable = pgTable(
  "receipt_lines",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    receiptId: uuid("receipt_id")
      .notNull()
      .references(() => receiptsTable.id, { onDelete: "cascade" }),
    purchaseOrderLineId: uuid("purchase_order_line_id").references(() => purchaseOrderLinesTable.id),
    itemId: uuid("item_id")
      .notNull()
      .references(() => itemsTable.id),
    qtyExpected: qty("qty_expected"), // base units
    qtyReceived: qty("qty_received").notNull(), // base units, good stock
    qtyDamaged: qty("qty_damaged").notNull().default(0),
    unitCost: money("unit_cost"),
    lotCode: text("lot_code"),
    expiresOn: date("expires_on", { mode: "string" }),
  },
  (t) => [tenantPolicy()],
);

export const TRANSFER_STATUSES = ["requested", "approved", "in_transit", "received", "cancelled"] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

export const transfersTable = pgTable(
  "transfers",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    number: integer("number").notNull(),
    fromLocationId: uuid("from_location_id")
      .notNull()
      .references(() => locationsTable.id),
    toLocationId: uuid("to_location_id")
      .notNull()
      .references(() => locationsTable.id),
    status: text("status").$type<TransferStatus>().notNull().default("requested"),
    notes: text("notes"),
    requestedBy: text("requested_by"),
    approvedBy: text("approved_by"),
    sentBy: text("sent_by"),
    receivedBy: text("received_by"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique("transfers_tenant_number_unique").on(t.tenantId, t.number), tenantPolicy()],
);

export const transferLinesTable = pgTable(
  "transfer_lines",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    transferId: uuid("transfer_id")
      .notNull()
      .references(() => transfersTable.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => itemsTable.id),
    qtyRequested: qty("qty_requested").notNull(),
    qtySent: qty("qty_sent"),
    qtyReceived: qty("qty_received"),
  },
  (t) => [index("transfer_lines_transfer_idx").on(t.transferId), tenantPolicy()],
);

export const COUNT_STATUSES = ["open", "submitted", "approved", "cancelled"] as const;
export type CountStatus = (typeof COUNT_STATUSES)[number];

export const stockCountsTable = pgTable(
  "stock_counts",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    number: integer("number").notNull(),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locationsTable.id),
    status: text("status").$type<CountStatus>().notNull().default("open"),
    scope: text("scope").notNull().default("full"), // full | selected
    scheduledFor: date("scheduled_for", { mode: "string" }),
    createdBy: text("created_by"),
    submittedBy: text("submitted_by"),
    approvedBy: text("approved_by"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique("stock_counts_tenant_number_unique").on(t.tenantId, t.number), tenantPolicy()],
);

export const stockCountLinesTable = pgTable(
  "stock_count_lines",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    countId: uuid("count_id")
      .notNull()
      .references(() => stockCountsTable.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => itemsTable.id),
    expected: qty("expected").notNull().default(0), // on hand when the count started
    counted: qty("counted"),
    countedBy: text("counted_by"),
    countedAt: timestamp("counted_at", { withTimezone: true }),
  },
  (t) => [unique("stock_count_lines_unique").on(t.countId, t.itemId), tenantPolicy()],
);

export const EVENT_TYPES = ["tournament", "wedding", "conference", "holiday", "high_season", "other"] as const;

/** Things that drive demand at a property. */
export const eventsTable = pgTable(
  "events",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => propertiesTable.id),
    name: text("name").notNull(),
    type: text("type").$type<(typeof EVENT_TYPES)[number]>().notNull().default("other"),
    startsOn: date("starts_on", { mode: "string" }).notNull(),
    endsOn: date("ends_on", { mode: "string" }).notNull(),
    expectedGuests: integer("expected_guests"),
    createdAt: createdAt(),
  },
  (t) => [index("events_property_dates_idx").on(t.propertyId, t.startsOn), tenantPolicy()],
);

/** Rooms or covers per day per property (entered by hand or imported). */
export const occupancyTable = pgTable(
  "occupancy",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => propertiesTable.id),
    day: date("day", { mode: "string" }).notNull(),
    roomsOrCovers: integer("rooms_or_covers").notNull(),
  },
  (t) => [unique("occupancy_property_day_unique").on(t.propertyId, t.day), tenantPolicy()],
);

/** Boat, barge or truck runs that bring stock to the site. */
export const supplyRunsTable = pgTable(
  "supply_runs",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    name: text("name").notNull(),
    departsOn: date("departs_on", { mode: "string" }).notNull(),
    arrivesOn: date("arrives_on", { mode: "string" }).notNull(),
    cutoffAt: timestamp("cutoff_at", { withTimezone: true }),
    notes: text("notes"),
    createdAt: createdAt(),
  },
  (t) => [index("supply_runs_arrives_idx").on(t.tenantId, t.arrivesOn), tenantPolicy()],
);

export const SUGGESTION_TYPES = ["reorder", "transfer", "expiry", "anomaly"] as const;

export const aiSuggestionsTable = pgTable(
  "ai_suggestions",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    type: text("type").$type<(typeof SUGGESTION_TYPES)[number]>().notNull(),
    title: text("title").notNull(),
    reasoning: text("reasoning").notNull(),
    payload: jsonb("payload").notNull(),
    status: text("status").notNull().default("open"), // open | accepted | dismissed
    propertyId: uuid("property_id"),
    decidedBy: text("decided_by"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("ai_suggestions_status_idx").on(t.tenantId, t.status, t.type), tenantPolicy()],
);

/** AI calls per company per month, for the usage cap. */
export const aiUsageTable = pgTable(
  "ai_usage",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    month: text("month").notNull(), // YYYY-MM
    calls: integer("calls").notNull().default(0),
    tokens: integer("tokens").notNull().default(0),
  },
  (t) => [unique("ai_usage_tenant_month_unique").on(t.tenantId, t.month), tenantPolicy()],
);

export type PurchaseOrder = typeof purchaseOrdersTable.$inferSelect;
export type PurchaseOrderLine = typeof purchaseOrderLinesTable.$inferSelect;
export type Receipt = typeof receiptsTable.$inferSelect;
export type ReceiptLine = typeof receiptLinesTable.$inferSelect;
export type Transfer = typeof transfersTable.$inferSelect;
export type TransferLine = typeof transferLinesTable.$inferSelect;
export type StockCount = typeof stockCountsTable.$inferSelect;
export type StockCountLine = typeof stockCountLinesTable.$inferSelect;
export type DemandEvent = typeof eventsTable.$inferSelect;
export type Occupancy = typeof occupancyTable.$inferSelect;
export type SupplyRun = typeof supplyRunsTable.$inferSelect;
export type AiSuggestion = typeof aiSuggestionsTable.$inferSelect;
