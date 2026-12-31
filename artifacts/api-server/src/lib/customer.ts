import { db, companiesTable } from "@workspace/db";

// The portal is scoped to a single demo customer company. Resolve and cache it.
let cachedCompanyId: string | null = null;

export async function getDemoCompanyId(): Promise<string> {
  if (cachedCompanyId) return cachedCompanyId;
  const [company] = await db
    .select({ id: companiesTable.id })
    .from(companiesTable)
    .orderBy(companiesTable.createdAt)
    .limit(1);
  if (!company) {
    throw new Error("No customer company has been seeded.");
  }
  cachedCompanyId = company.id;
  return company.id;
}

export function num(value: string | number | null | undefined): number {
  if (value == null) return 0;
  return typeof value === "number" ? value : Number(value);
}

export function numOrNull(
  value: string | number | null | undefined,
): number | null {
  if (value == null) return null;
  return typeof value === "number" ? value : Number(value);
}

export function availabilityFor(
  quantityOnHand: number,
  reorderPoint: number,
): "in_stock" | "low_stock" | "out_of_stock" {
  if (quantityOnHand <= 0) return "out_of_stock";
  if (quantityOnHand <= reorderPoint) return "low_stock";
  return "in_stock";
}
