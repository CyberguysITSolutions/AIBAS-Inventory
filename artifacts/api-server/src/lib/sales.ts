import { db, usersTable, companiesTable } from "@workspace/db";
import { eq } from "drizzle-orm";

// The sales portal is scoped to a single demo rep. Resolve and cache it.
// Prefer a user with a sales role; fall back to whoever is set as a company's
// primary sales rep so the demo always resolves to a rep with customers.
let cachedSalesRepId: string | null = null;

export async function getDemoSalesRepId(): Promise<string> {
  if (cachedSalesRepId) return cachedSalesRepId;

  const [salesUser] = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(eq(usersTable.role, "sales_rep"))
    .orderBy(usersTable.createdAt)
    .limit(1);

  if (salesUser) {
    cachedSalesRepId = salesUser.id;
    return salesUser.id;
  }

  const [company] = await db
    .select({ rep: companiesTable.primarySalesRep })
    .from(companiesTable)
    .orderBy(companiesTable.createdAt)
    .limit(1);

  if (!company?.rep) {
    throw new Error("No sales rep has been seeded.");
  }

  cachedSalesRepId = company.rep;
  return company.rep;
}
