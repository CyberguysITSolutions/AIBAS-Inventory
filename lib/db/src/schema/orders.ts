import {
  pgTable,
  uuid,
  varchar,
  text,
  numeric,
  timestamp,
} from "drizzle-orm/pg-core";

export const ordersTable = pgTable("orders", {
  id: uuid("id").primaryKey().defaultRandom(),
  orderNumber: varchar("order_number", { length: 50 }).notNull().unique(),
  companyId: uuid("company_id").notNull(),
  placedBy: uuid("placed_by"),
  salesRepId: uuid("sales_rep_id"),
  status: varchar("status", { length: 50 }).notNull().default("pending"),
  type: varchar("type", { length: 50 }).default("manual"),
  subtotal: numeric("subtotal", { precision: 14, scale: 4 })
    .notNull()
    .default("0"),
  tax: numeric("tax", { precision: 14, scale: 4 }).notNull().default("0"),
  total: numeric("total", { precision: 14, scale: 4 }).notNull().default("0"),
  notes: text("notes"),
  shippedAt: timestamp("shipped_at", { withTimezone: true }),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type Order = typeof ordersTable.$inferSelect;
