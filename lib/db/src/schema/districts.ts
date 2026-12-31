import { pgTable, uuid, varchar, timestamp } from "drizzle-orm/pg-core";

export const districtsTable = pgTable("districts", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 255 }).notNull(),
  region: varchar("region", { length: 100 }),
  country: varchar("country", { length: 100 }).default("Philippines"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type District = typeof districtsTable.$inferSelect;
