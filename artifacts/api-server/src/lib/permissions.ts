/**
 * What each role may do. Checked on the server for every endpoint;
 * the web app only uses the same table to hide buttons.
 */
import { eq, inArray } from "drizzle-orm";
import { db, locationsTable, type Role } from "@workspace/db";
import type { Auth } from "./auth";
import { forbidden, notFound } from "./http";

export const CAPABILITIES = [
  "view",
  "settings",
  "users",
  "audit",
  "properties",
  "catalog", // items, categories, packs
  "suppliers",
  "supplyRuns",
  "events", // events and occupancy
  "parLevels",
  "purchaseOrders",
  "approvePurchaseOrders",
  "receive",
  "transferRequest",
  "transferApprove",
  "transferMove", // send and receive transfers
  "issue", // issue and waste
  "countsEnter",
  "countsApprove",
  "adjust",
  "approveAdjust",
  "ai",
] as const;
export type Capability = (typeof CAPABILITIES)[number];

const ALL = new Set<Capability>(CAPABILITIES);

const BY_ROLE: Record<Role, Set<Capability>> = {
  owner: ALL,
  procurement: new Set<Capability>([
    "view", "catalog", "suppliers", "supplyRuns", "events", "parLevels", "purchaseOrders", "approvePurchaseOrders",
    "receive", "transferRequest", "transferApprove", "transferMove", "issue", "countsEnter", "countsApprove",
    "adjust", "approveAdjust", "ai",
  ]),
  property_manager: new Set<Capability>([
    "view", "events", "parLevels", "purchaseOrders", "receive", "transferRequest", "transferApprove", "transferMove",
    "issue", "countsEnter", "countsApprove", "adjust", "ai",
  ]),
  storekeeper: new Set<Capability>(["view", "receive", "transferRequest", "transferMove", "issue", "countsEnter", "ai"]),
  staff: new Set<Capability>(["view", "transferRequest", "issue"]),
  viewer: new Set<Capability>(["view"]),
};

export function can(role: Role, capability: Capability): boolean {
  return BY_ROLE[role]?.has(capability) ?? false;
}

export function capabilitiesFor(role: Role): Capability[] {
  return CAPABILITIES.filter((c) => can(role, c));
}

export function requireCapability(a: Auth, capability: Capability): void {
  if (!can(a.role, capability)) throw forbidden();
}

/** null = all properties. */
export function propertyScope(a: Auth): string[] | null {
  return a.propertyIds;
}

export function assertPropertyAccess(a: Auth, propertyId: string): void {
  if (a.propertyIds !== null && !a.propertyIds.includes(propertyId)) throw forbidden("That property isn't assigned to you");
}

/** Looks up a location (in this company) and checks the person may act on its property. */
export async function locationForAction(a: Auth, locationId: string) {
  const [loc] = await db.select().from(locationsTable).where(eq(locationsTable.id, locationId)).limit(1);
  if (!loc) throw notFound("Location not found");
  assertPropertyAccess(a, loc.propertyId);
  return loc;
}

/** IDs of locations the person may act on (null = all). */
export async function allowedLocationIds(a: Auth): Promise<string[] | null> {
  if (a.propertyIds === null) return null;
  if (a.propertyIds.length === 0) return [];
  const rows = await db
    .select({ id: locationsTable.id })
    .from(locationsTable)
    .where(inArray(locationsTable.propertyId, a.propertyIds));
  return rows.map((r) => r.id);
}
