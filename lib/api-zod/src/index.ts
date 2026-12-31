/**
 * AIBAS Inventory API contracts: the request shapes both the API server
 * (validation) and the web app (forms and types) use.
 */
import { z } from "zod";

export const ROLES = ["owner", "procurement", "property_manager", "storekeeper", "staff", "viewer"] as const;
export type Role = (typeof ROLES)[number];
export const PROPERTY_TYPES = ["hotel", "golf", "restaurant", "bar", "spa", "marina", "villa", "warehouse", "other"] as const;
export const LOCATION_KINDS = ["store", "kitchen", "bar", "housekeeping", "pro_shop", "maintenance", "other"] as const;
export const EVENT_TYPES = ["tournament", "wedding", "conference", "holiday", "high_season", "other"] as const;
export const ISSUE_REASONS = ["used", "sold", "guest_amenity", "staff_meal", "maintenance", "other"] as const;
export const WASTE_REASONS = ["expired", "damaged", "spoiled", "breakage", "theft_suspected", "other"] as const;

const name = z.string().trim().min(1).max(120);
const optionalText = (max = 500) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));
const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const quantity = z.coerce.number().finite().min(0).max(1e9);
const positiveQty = z.coerce.number().finite().gt(0).max(1e9);
const money = z.coerce.number().finite().min(0).max(1e10);

// ---------- Setup ----------
export const PropertyInput = z.object({
  name,
  type: z.enum(PROPERTY_TYPES).default("other"),
  address: optionalText(300),
  active: z.boolean().optional(),
});
export type PropertyInput = z.infer<typeof PropertyInput>;

export const LocationInput = z.object({
  propertyId: uuid,
  name,
  kind: z.enum(LOCATION_KINDS).default("store"),
  active: z.boolean().optional(),
});
export type LocationInput = z.infer<typeof LocationInput>;

export const CategoryInput = z.object({ name });

export const SupplierInput = z.object({
  name,
  contactName: optionalText(120),
  email: z.string().trim().email().max(200).optional().nullable().or(z.literal("")).transform((v) => (v ? v : null)),
  phone: optionalText(50),
  leadTimeDays: z.coerce.number().int().min(0).max(365).default(3),
  notes: optionalText(1000),
  active: z.boolean().optional(),
});
export type SupplierInput = z.infer<typeof SupplierInput>;

export const PackInput = z.object({
  name: z.string().trim().min(1).max(60),
  qtyInBaseUnits: positiveQty,
});

export const ItemInput = z.object({
  sku: z.string().trim().min(1).max(60),
  name,
  categoryId: uuid.optional().nullable(),
  baseUnit: z.string().trim().min(1).max(30).default("piece"),
  coldStorage: z.boolean().default(false),
  trackExpiry: z.boolean().default(false),
  barcode: optionalText(80),
  defaultSupplierId: uuid.optional().nullable(),
  unitCost: money.default(0),
  active: z.boolean().optional(),
  packs: z.array(PackInput).max(10).optional(),
});
export type ItemInput = z.infer<typeof ItemInput>;

export const StockLevelSettingsInput = z.object({
  parLevel: quantity.nullable().optional(),
  reorderPoint: quantity.nullable().optional(),
  reorderQty: quantity.nullable().optional(),
});

export const SupplyRunInput = z.object({
  name,
  departsOn: isoDate,
  arrivesOn: isoDate,
  cutoffAt: z.string().datetime({ offset: true }).optional().nullable(),
  notes: optionalText(500),
});

export const EventInput = z.object({
  propertyId: uuid,
  name,
  type: z.enum(EVENT_TYPES).default("other"),
  startsOn: isoDate,
  endsOn: isoDate,
  expectedGuests: z.coerce.number().int().min(0).max(1_000_000).optional().nullable(),
});

export const OccupancyInput = z.object({
  propertyId: uuid,
  days: z
    .array(z.object({ day: isoDate, roomsOrCovers: z.coerce.number().int().min(0).max(1_000_000) }))
    .min(1)
    .max(400),
});

// ---------- Stock movements ----------
export const AdjustInput = z.object({
  locationId: uuid,
  reason: z.string().trim().min(1).max(200),
  lines: z
    .array(
      z.object({
        itemId: uuid,
        /** Signed change in base units. */
        qty: z.coerce.number().finite().refine((v) => v !== 0, "Must not be zero"),
        unitCost: money.optional(),
        lotCode: optionalText(60),
        expiresOn: isoDate.optional().nullable(),
      }),
    )
    .min(1)
    .max(500),
});
export type AdjustInput = z.infer<typeof AdjustInput>;

export const IssueInput = z.object({
  locationId: uuid,
  kind: z.enum(["issue", "waste"]),
  reason: z.string().trim().min(1).max(60),
  note: optionalText(300),
  lines: z.array(z.object({ itemId: uuid, qty: positiveQty })).min(1).max(200),
});
export type IssueInput = z.infer<typeof IssueInput>;

// ---------- Receiving ----------
export const ReceiptInput = z.object({
  locationId: uuid,
  purchaseOrderId: uuid.optional().nullable(),
  supplierId: uuid.optional().nullable(),
  reference: optionalText(80),
  notes: optionalText(500),
  lines: z
    .array(
      z.object({
        purchaseOrderLineId: uuid.optional().nullable(),
        itemId: uuid,
        qtyReceived: quantity, // base units, good
        qtyDamaged: quantity.default(0),
        unitCost: money.optional().nullable(),
        lotCode: optionalText(60),
        expiresOn: isoDate.optional().nullable(),
      }),
    )
    .min(1)
    .max(500),
});
export type ReceiptInput = z.infer<typeof ReceiptInput>;

// ---------- Transfers ----------
export const TransferInput = z
  .object({
    fromLocationId: uuid,
    toLocationId: uuid,
    notes: optionalText(500),
    lines: z.array(z.object({ itemId: uuid, qty: positiveQty })).min(1).max(200),
  })
  .refine((v) => v.fromLocationId !== v.toLocationId, { message: "Choose two different locations", path: ["toLocationId"] });
export type TransferInput = z.infer<typeof TransferInput>;

export const TransferQtyInput = z.object({
  lines: z.array(z.object({ lineId: uuid, qty: quantity })).min(1).max(200),
});

// ---------- Counts ----------
export const CountInput = z.object({
  locationId: uuid,
  scope: z.enum(["full", "selected"]).default("full"),
  itemIds: z.array(uuid).max(1000).optional(),
  scheduledFor: isoDate.optional().nullable(),
});
export const CountLinesInput = z.object({
  lines: z.array(z.object({ itemId: uuid, counted: quantity })).min(1).max(1000),
});

// ---------- Purchase orders ----------
export const PurchaseOrderInput = z.object({
  supplierId: uuid,
  deliverToLocationId: uuid,
  expectedOn: isoDate.optional().nullable(),
  supplyRunId: uuid.optional().nullable(),
  notes: optionalText(1000),
  lines: z
    .array(
      z.object({
        itemId: uuid,
        packId: uuid.optional().nullable(),
        qty: positiveQty,
        unitCost: money.default(0),
      }),
    )
    .min(1)
    .max(300),
});
export type PurchaseOrderInput = z.infer<typeof PurchaseOrderInput>;

// ---------- Admin ----------
export const UserUpdateInput = z.object({
  role: z.enum(ROLES).optional(),
  propertyIds: z.array(uuid).max(200).optional(),
  active: z.boolean().optional(),
});

export const SettingsInput = z.object({
  name: name.optional(),
  currency: z.string().trim().length(3).toUpperCase().optional(),
  vatRatePercent: z.coerce.number().min(0).max(50).optional(),
  timezone: z.string().trim().min(3).max(60).optional(),
  settings: z
    .object({
      poApprovalThreshold: money.optional(),
      adjustmentApprovalThreshold: money.optional(),
      aiMonthlyCallCap: z.coerce.number().int().min(0).max(100000).optional(),
      stormBufferDays: z.coerce.number().int().min(0).max(60).optional(),
      stormBufferEnabled: z.boolean().optional(),
      expiryWarningDays: z.coerce.number().int().min(1).max(365).optional(),
      allowNegativeStock: z.boolean().optional(),
    })
    .optional(),
});

export const SwitchCompanyInput = z.object({ tenantId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/) });

export const AskInput = z.object({ question: z.string().trim().min(3).max(500) });

/** Platform API (ACP → Inventory). */
export const PlatformCompanyInput = z.object({
  tenantId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(63)
    .regex(/^[a-z0-9][a-z0-9-]*$/),
  name: z.string().trim().min(1).max(200),
});
