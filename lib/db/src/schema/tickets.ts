import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  timestamp,
} from "drizzle-orm/pg-core";

export const ticketsTable = pgTable("tickets", {
  id: uuid("id").primaryKey().defaultRandom(),
  ticketNumber: varchar("ticket_number", { length: 50 }).notNull().unique(),
  companyId: uuid("company_id"),
  createdBy: uuid("created_by"),
  assignedTo: uuid("assigned_to"),
  category: varchar("category", { length: 100 }),
  priority: varchar("priority", { length: 20 }).default("normal"),
  status: varchar("status", { length: 50 }).default("open"),
  subject: varchar("subject", { length: 500 }).notNull(),
  description: text("description"),
  resolution: text("resolution"),
  externalUrl: varchar("external_url", { length: 1000 }),
  aibasHandled: boolean("aibas_handled").default(false),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
});

export type Ticket = typeof ticketsTable.$inferSelect;
