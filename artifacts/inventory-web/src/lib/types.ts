import type { Role } from "@workspace/api-zod";

export interface Me {
  signedIn: boolean;
  signInConfigured?: boolean;
  devLogin?: boolean;
  user?: { email: string; name: string; platformAdmin: boolean; userId: string | null };
  company?: {
    id: string;
    name: string;
    slug: string;
    currency: string;
    vatRatePercent: number;
    timezone: string;
    settings: Record<string, unknown>;
  } | null;
  role?: Role | null;
  capabilities?: string[];
  propertyIds?: string[] | null;
  needsCompany?: boolean;
}

export interface Property { id: string; name: string; type: string; address: string | null; active: boolean }
export interface Location { id: string; propertyId: string; propertyName: string; name: string; kind: string; active: boolean }
export interface Pack { id: string; itemId: string; name: string; qtyInBaseUnits: number }
export interface Item {
  id: string; sku: string; name: string; categoryId: string | null; categoryName: string | null; baseUnit: string;
  coldStorage: boolean; trackExpiry: boolean; barcode: string | null; defaultSupplierId: string | null;
  unitCost: number; active: boolean; packs: Pack[];
}
export interface Category { id: string; name: string }
export interface Supplier {
  id: string; name: string; contactName: string | null; email: string | null; phone: string | null;
  leadTimeDays: number; notes: string | null; active: boolean;
}
export interface StockRow {
  levelId: string; itemId: string; sku: string; itemName: string; baseUnit: string; categoryName: string | null;
  trackExpiry: boolean; coldStorage: boolean; unitCost: number; locationId: string; locationName: string;
  propertyId: string; propertyName: string; onHand: number; parLevel: number | null; reorderPoint: number | null;
  reorderQty: number | null; value: number; low: boolean; expiringOn: string | null;
}
export interface Movement {
  id: string; createdAt: string; type: string; qty: number; reason: string | null; locationName: string;
  propertyName: string; lotCode: string | null; expiresOn: string | null; actorId: string | null;
}
export interface UserRow {
  id: string; email: string; name: string; role: Role; propertyIds: string[]; active: boolean; lastLoginAt: string | null;
}
export interface AuditRow {
  id: string; actorEmail: string | null; action: string; entity: string; entityId: string | null; createdAt: string;
  before: unknown; after: unknown;
}

// ---------- Day 2 ----------
export interface PoLine {
  id: string; itemId: string; itemName: string; sku: string; baseUnit: string; trackExpiry: boolean; packId: string | null;
  packName: string | null; qty: number; unitSize: number; unitCost: number; qtyReceived: number; qtyBase: number; lineTotal: number;
}
export interface PurchaseOrder {
  id: string; number: number; status: string; total: number; expectedOn: string | null; notes: string | null; createdAt: string;
  supplierId: string; supplierName: string; supplierEmail: string | null; deliverToLocationId: string; locationName: string;
  propertyId: string; propertyName: string; approvedBy: string | null; createdBy: string | null; lines: PoLine[];
}
export interface PoRow {
  id: string; number: number; status: string; total: number; expectedOn: string | null; createdAt: string;
  supplierName: string; locationName: string; propertyName: string;
}
export interface TransferLine { id: string; itemId: string; itemName: string; baseUnit: string; qtyRequested: number; qtySent: number | null; qtyReceived: number | null }
export interface Transfer {
  id: string; number: number; status: string; notes: string | null; createdAt: string; fromLocationId: string; toLocationId: string;
  fromName: string; fromProperty: string; toName: string; toProperty: string; lines: TransferLine[];
}
export interface TransferRow { id: string; number: number; status: string; createdAt: string; fromName: string; fromProperty: string; toName: string; toProperty: string; lines: number }
export interface CountLine {
  itemId: string; itemName: string; sku: string; barcode: string | null; baseUnit: string; unitCost: number; expected: number;
  counted: number | null; variance: number | null; varianceValue: number | null;
}
export interface StockCount {
  id: string; number: number; status: string; scope: string; locationId: string; locationName: string; propertyName: string;
  createdAt: string; approvedAt: string | null; lines: CountLine[];
}
export interface CountRow { id: string; number: number; status: string; scope: string; createdAt: string; locationName: string; propertyName: string; lines: number; counted: number }
export interface Suggestion {
  id: string; type: "reorder" | "transfer" | "expiry" | "anomaly"; title: string; reasoning: string; status: string;
  propertyId: string | null; createdAt: string;
  payload: {
    lines?: Array<{ itemName: string; qty: number; qtyBase?: number; packName?: string | null; baseUnit?: string; unitCost?: number; reason?: string }>;
    total?: number; supplierName?: string; expectedOn?: string | null; value?: number;
  };
}
export interface Briefing {
  today: string;
  lowStock: { count: number; top: Array<{ item: string; unit: string; property: string; storeroom: string; onHand: number }> };
  expiring: Array<{ item: string; unit: string; property: string; storeroom: string; expiresOn: string; qty: number }>;
  arriving: Array<{ id: string; number: number; supplier: string; property: string; expectedOn: string | null; status: string }>;
  nextSupplyRun: { name: string; departsOn: string; arrivesOn: string; cutoffAt: string | null } | null;
  events: Array<{ name: string; type: string; property: string; startsOn: string; endsOn: string; expectedGuests: number | null }>;
  approvals: { purchaseOrders: number; transfers: number; counts: number; inTransitToYou: number };
  suggestions: Record<"reorder" | "transfer" | "expiry" | "anomaly", number>;
}
export interface DashboardStats {
  stockValue: number; wasteThisMonth: number; wasteByProperty: Array<{ propertyName: string; value: number }>;
  purchaseOrders: Record<string, { count: number; total: number }>; transfers: Record<string, number>;
  countsAwaitingApproval: number;
  topVariances: Array<{ itemName: string; locationName: string; propertyName: string; qty: number; value: number; createdAt: string }>;
}
