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
