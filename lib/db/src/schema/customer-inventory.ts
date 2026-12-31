import {
  pgTable,
  uuid,
  boolean,
  numeric,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";

export const customerInventoryTable = pgTable(
  "customer_inventory",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id").notNull(),
    productId: uuid("product_id").notNull(),
    quantityOnHand: numeric("quantity_on_hand", { precision: 10, scale: 2 })
      .notNull()
      .default("0"),
    reorderThreshold: numeric("reorder_threshold", { precision: 10, scale: 2 }),
    autoReorder: boolean("auto_reorder").default(false),
    lastUpdatedAt: timestamp("last_updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [unique().on(t.companyId, t.productId)],
);

export type CustomerInventory = typeof customerInventoryTable.$inferSelect;
