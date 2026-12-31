import { boolean, index, integer, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, money, qty, tenantIdColumn, tenantPolicy, updatedAt } from "./_tenant";

export const PROPERTY_TYPES = ["hotel", "golf", "restaurant", "bar", "spa", "marina", "villa", "warehouse", "other"] as const;
export const LOCATION_KINDS = ["store", "kitchen", "bar", "housekeeping", "pro_shop", "maintenance", "other"] as const;

/** A business at a site: hotel, golf club, restaurant, central warehouse... */
export const propertiesTable = pgTable(
  "properties",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    name: text("name").notNull(),
    type: text("type").$type<(typeof PROPERTY_TYPES)[number]>().notNull().default("other"),
    address: text("address"),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique("properties_tenant_name_unique").on(t.tenantId, t.name), tenantPolicy()],
);

/** A storeroom inside a property. Stock lives here. */
export const locationsTable = pgTable(
  "locations",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    propertyId: uuid("property_id").notNull().references(() => propertiesTable.id),
    name: text("name").notNull(),
    kind: text("kind").$type<(typeof LOCATION_KINDS)[number]>().notNull().default("store"),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("locations_property_name_unique").on(t.propertyId, t.name),
    index("locations_property_idx").on(t.propertyId),
    tenantPolicy(),
  ],
);

export const suppliersTable = pgTable(
  "suppliers",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    name: text("name").notNull(),
    contactName: text("contact_name"),
    email: text("email"),
    phone: text("phone"),
    leadTimeDays: integer("lead_time_days").notNull().default(3),
    notes: text("notes"),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique("suppliers_tenant_name_unique").on(t.tenantId, t.name), tenantPolicy()],
);

export const itemCategoriesTable = pgTable(
  "item_categories",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    name: text("name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique("item_categories_tenant_name_unique").on(t.tenantId, t.name), tenantPolicy()],
);

export const itemsTable = pgTable(
  "items",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    sku: text("sku").notNull(),
    name: text("name").notNull(),
    categoryId: uuid("category_id").references(() => itemCategoriesTable.id),
    baseUnit: text("base_unit").notNull().default("piece"),
    coldStorage: boolean("cold_storage").notNull().default(false),
    trackExpiry: boolean("track_expiry").notNull().default(false),
    barcode: text("barcode"),
    defaultSupplierId: uuid("default_supplier_id").references(() => suppliersTable.id),
    /** Last known cost per base unit, used to value stock. */
    unitCost: money("unit_cost").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("items_tenant_sku_unique").on(t.tenantId, t.sku),
    index("items_tenant_barcode_idx").on(t.tenantId, t.barcode),
    tenantPolicy(),
  ],
);

/** Purchasing and counting units, e.g. "case of 24" = 24 base units. */
export const itemPacksTable = pgTable(
  "item_packs",
  {
    id: id(),
    tenantId: tenantIdColumn(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => itemsTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    qtyInBaseUnits: qty("qty_in_base_units").notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique("item_packs_item_name_unique").on(t.itemId, t.name), tenantPolicy()],
);

export type Property = typeof propertiesTable.$inferSelect;
export type Location = typeof locationsTable.$inferSelect;
export type Supplier = typeof suppliersTable.$inferSelect;
export type ItemCategory = typeof itemCategoriesTable.$inferSelect;
export type Item = typeof itemsTable.$inferSelect;
export type ItemPack = typeof itemPacksTable.$inferSelect;
