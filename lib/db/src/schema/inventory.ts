import {
  pgTable,
  uuid,
  varchar,
  numeric,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";

export const inventoryTable = pgTable(
  "inventory",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id").notNull(),
    warehouseId: varchar("warehouse_id", { length: 100 }).default("GXI-MAIN"),
    quantityOnHand: numeric("quantity_on_hand", { precision: 10, scale: 2 })
      .notNull()
      .default("0"),
    quantityReserved: numeric("quantity_reserved", { precision: 10, scale: 2 })
      .notNull()
      .default("0"),
    reorderPoint: numeric("reorder_point", { precision: 10, scale: 2 })
      .notNull()
      .default("0"),
    reorderQuantity: numeric("reorder_quantity", { precision: 10, scale: 2 }),
    lastReceivedAt: timestamp("last_received_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [unique().on(t.productId, t.warehouseId)],
);

export type Inventory = typeof inventoryTable.$inferSelect;
