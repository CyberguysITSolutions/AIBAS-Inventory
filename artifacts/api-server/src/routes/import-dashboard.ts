/**
 * CSV import (items, opening stock: preview first, then commit) and the owner dashboard.
 */
import { Router, type IRouter } from "express";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import {
  db,
  itemCategoriesTable,
  itemPacksTable,
  itemsTable,
  locationsTable,
  propertiesTable,
  purchaseOrdersTable,
  stockCountsTable,
  stockLevelsTable,
  stockMovementsTable,
  suppliersTable,
  transfersTable,
} from "@workspace/db";
import { auth, requireCompany } from "../lib/auth";
import { allowedLocationIds, locationForAction, requireCapability } from "../lib/permissions";
import { postMovements } from "../lib/ledger";
import { recordAudit } from "../lib/audit";
import { parseCsv, truthy } from "../lib/csv";
import { badRequest, handle, parse } from "../lib/http";

const router: IRouter = Router();
router.use(["/import", "/dashboard"], requireCompany);

const ImportBody = z.object({ csv: z.string().min(1).max(2_000_000), commit: z.boolean().default(false), locationId: z.string().uuid().optional() });

interface RowResult<T> {
  row: number;
  ok: boolean;
  errors: string[];
  value?: T;
}

const num = (v: string | undefined) => (v === undefined || v === "" ? undefined : Number(v.replace(/,/g, "")));

// Items: sku, name, category, base_unit, unit_cost, pack_name, pack_size, track_expiry, cold_storage, barcode, supplier
router.post(
  "/import/items",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "catalog");
    const body = parse(ImportBody, req.body);
    let rows: Array<Record<string, string>>;
    try {
      rows = parseCsv(body.csv);
    } catch (e) {
      throw badRequest((e as Error).message);
    }
    if (!rows.length) throw badRequest("The file has no data rows");
    const suppliers = await db.select({ id: suppliersTable.id, name: suppliersTable.name }).from(suppliersTable);
    const supplierByName = new Map(suppliers.map((s) => [s.name.toLowerCase(), s.id]));
    const existing = await db.select({ id: itemsTable.id, sku: itemsTable.sku }).from(itemsTable);
    const existingSku = new Map(existing.map((i) => [i.sku.toLowerCase(), i.id]));
    const seen = new Set<string>();
    const results: Array<RowResult<{ sku: string; name: string; category: string; baseUnit: string; unitCost: number; packName: string; packSize?: number; trackExpiry: boolean; coldStorage: boolean; barcode: string | null; supplierId: string | null; update: boolean }>> = rows.map((r, i) => {
      const errors: string[] = [];
      const sku = r["sku"] ?? "";
      const name = r["name"] ?? "";
      if (!sku) errors.push("sku is required");
      if (!name) errors.push("name is required");
      if (sku && seen.has(sku.toLowerCase())) errors.push("duplicate sku in file");
      seen.add(sku.toLowerCase());
      const unitCost = num(r["unit_cost"]) ?? 0;
      if (!Number.isFinite(unitCost) || unitCost < 0) errors.push("unit_cost must be a number ≥ 0");
      const packSize = num(r["pack_size"]);
      if (packSize !== undefined && (!Number.isFinite(packSize) || packSize <= 0)) errors.push("pack_size must be > 0");
      if (r["pack_name"] && packSize === undefined) errors.push("pack_size is required with pack_name");
      const supplierName = (r["supplier"] ?? "").toLowerCase();
      const supplierId = supplierName ? supplierByName.get(supplierName) ?? null : null;
      if (supplierName && !supplierId) errors.push(`unknown supplier "${r["supplier"]}" (add it first)`);
      return {
        row: i + 2,
        ok: errors.length === 0,
        errors,
        value: {
          sku, name, category: r["category"] ?? "", baseUnit: r["base_unit"] || "piece", unitCost, packName: r["pack_name"] ?? "",
          packSize, trackExpiry: truthy(r["track_expiry"]), coldStorage: truthy(r["cold_storage"]), barcode: r["barcode"] || null,
          supplierId, update: existingSku.has(sku.toLowerCase()),
        },
      };
    });
    const invalid = results.filter((r) => !r.ok).length;
    if (!body.commit || invalid) {
      res.json({ committed: false, rows: results.length, invalid, newItems: results.filter((r) => r.ok && !r.value!.update).length, updates: results.filter((r) => r.ok && r.value!.update).length, results: results.slice(0, 500) });
      return;
    }
    await db.transaction(async (tx) => {
      const categories = new Map((await tx.select().from(itemCategoriesTable)).map((c) => [c.name.toLowerCase(), c.id]));
      for (const { value: v } of results) {
        if (!v) continue;
        let categoryId: string | null = null;
        if (v.category) {
          categoryId = categories.get(v.category.toLowerCase()) ?? null;
          if (!categoryId) {
            const [c] = await tx.insert(itemCategoriesTable).values({ name: v.category }).returning();
            categoryId = c!.id;
            categories.set(v.category.toLowerCase(), categoryId);
          }
        }
        const values = { sku: v.sku, name: v.name, categoryId, baseUnit: v.baseUnit, unitCost: v.unitCost, trackExpiry: v.trackExpiry, coldStorage: v.coldStorage, barcode: v.barcode, defaultSupplierId: v.supplierId };
        const [item] = await tx
          .insert(itemsTable)
          .values(values)
          .onConflictDoUpdate({
            target: [itemsTable.tenantId, itemsTable.sku],
            // Blank columns keep what the item already has.
            set: {
              name: v.name,
              baseUnit: v.baseUnit,
              unitCost: v.unitCost,
              trackExpiry: v.trackExpiry,
              coldStorage: v.coldStorage,
              active: true,
              ...(categoryId ? { categoryId } : {}),
              ...(v.barcode ? { barcode: v.barcode } : {}),
              ...(v.supplierId ? { defaultSupplierId: v.supplierId } : {}),
            },
          })
          .returning();
        if (v.packName && v.packSize) {
          await tx
            .insert(itemPacksTable)
            .values({ itemId: item!.id, name: v.packName, qtyInBaseUnits: v.packSize })
            .onConflictDoUpdate({ target: [itemPacksTable.itemId, itemPacksTable.name], set: { qtyInBaseUnits: v.packSize } });
        }
      }
      await recordAudit(req, "import", "items", null, { after: { rows: results.length } }, tx);
    });
    res.json({ committed: true, rows: results.length, invalid: 0 });
  }),
);

// Opening stock: sku, qty, unit_cost, lot, expires_on (posted as adjustments at one storeroom)
router.post(
  "/import/stock",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "adjust");
    const body = parse(ImportBody, req.body);
    if (!body.locationId) throw badRequest("Choose the storeroom");
    await locationForAction(a, body.locationId);
    let rows: Array<Record<string, string>>;
    try {
      rows = parseCsv(body.csv);
    } catch (e) {
      throw badRequest((e as Error).message);
    }
    if (!rows.length) throw badRequest("The file has no data rows");
    const items = await db.select({ id: itemsTable.id, sku: itemsTable.sku, name: itemsTable.name, trackExpiry: itemsTable.trackExpiry }).from(itemsTable);
    const bySku = new Map(items.map((i) => [i.sku.toLowerCase(), i]));
    const results = rows.map((r, i) => {
      const errors: string[] = [];
      const item = bySku.get((r["sku"] ?? "").toLowerCase());
      if (!item) errors.push(`unknown sku "${r["sku"] ?? ""}"`);
      const qty = num(r["qty"]);
      if (qty === undefined || !Number.isFinite(qty) || qty === 0) errors.push("qty must be a non-zero number");
      const unitCost = num(r["unit_cost"]);
      if (unitCost !== undefined && (!Number.isFinite(unitCost) || unitCost < 0)) errors.push("unit_cost must be ≥ 0");
      const expiresOn = r["expires_on"] || null;
      if (expiresOn && !/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)) errors.push("expires_on must be YYYY-MM-DD");
      return { row: i + 2, ok: errors.length === 0, errors, value: item ? { itemId: item.id, itemName: item.name, qty: qty ?? 0, unitCost, lotCode: r["lot"] || null, expiresOn } : undefined };
    });
    const invalid = results.filter((r) => !r.ok).length;
    if (!body.commit || invalid) {
      res.json({ committed: false, rows: results.length, invalid, results: results.slice(0, 500) });
      return;
    }
    await db.transaction(async (tx) => {
      await postMovements(
        tx,
        results.map((r) => ({
          itemId: r.value!.itemId,
          locationId: body.locationId!,
          qty: r.value!.qty,
          type: "adjust" as const,
          reason: "Opening stock (import)",
          unitCost: r.value!.unitCost ?? null,
          lot: { lotCode: r.value!.lotCode, expiresOn: r.value!.expiresOn },
          referenceType: "import",
          source: "import",
        })),
        { actorId: a.acpUserId },
      );
      await recordAudit(req, "import", "stock", body.locationId!, { after: { rows: results.length } }, tx);
    });
    res.json({ committed: true, rows: results.length, invalid: 0 });
  }),
);

/** Owner dashboard figures, limited to the properties the person can see. */
router.get(
  "/dashboard",
  handle(async (req, res) => {
    const ids = await allowedLocationIds(auth(req));
    const scope = (col: typeof stockLevelsTable.locationId | typeof stockMovementsTable.locationId) =>
      ids === null ? undefined : ids.length ? inArray(col, ids) : sql`false`;
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);

    const [value] = await db
      .select({ value: sql<number>`COALESCE(SUM(${stockLevelsTable.onHand} * ${itemsTable.unitCost}), 0)` })
      .from(stockLevelsTable)
      .innerJoin(itemsTable, eq(itemsTable.id, stockLevelsTable.itemId))
      .where(scope(stockLevelsTable.locationId));
    const [waste] = await db
      .select({ value: sql<number>`COALESCE(SUM(-${stockMovementsTable.qty} * COALESCE(${stockMovementsTable.unitCost}, ${itemsTable.unitCost})), 0)` })
      .from(stockMovementsTable)
      .innerJoin(itemsTable, eq(itemsTable.id, stockMovementsTable.itemId))
      .where(and(eq(stockMovementsTable.type, "waste"), gte(stockMovementsTable.createdAt, monthStart), scope(stockMovementsTable.locationId)));
    const wasteByProperty = await db
      .select({
        propertyName: propertiesTable.name,
        value: sql<number>`COALESCE(SUM(-${stockMovementsTable.qty} * COALESCE(${stockMovementsTable.unitCost}, ${itemsTable.unitCost})), 0)`,
      })
      .from(stockMovementsTable)
      .innerJoin(itemsTable, eq(itemsTable.id, stockMovementsTable.itemId))
      .innerJoin(locationsTable, eq(locationsTable.id, stockMovementsTable.locationId))
      .innerJoin(propertiesTable, eq(propertiesTable.id, locationsTable.propertyId))
      .where(and(eq(stockMovementsTable.type, "waste"), gte(stockMovementsTable.createdAt, monthStart), scope(stockMovementsTable.locationId)))
      .groupBy(propertiesTable.name);
    const poCounts = await db
      .select({ status: purchaseOrdersTable.status, n: sql<number>`COUNT(*)`, total: sql<number>`COALESCE(SUM(${purchaseOrdersTable.total}), 0)` })
      .from(purchaseOrdersTable)
      .where(and(inArray(purchaseOrdersTable.status, ["draft", "pending_approval", "approved", "sent", "partially_received"]), ids === null ? undefined : ids.length ? inArray(purchaseOrdersTable.deliverToLocationId, ids) : sql`false`))
      .groupBy(purchaseOrdersTable.status);
    const transferCounts = await db
      .select({ status: transfersTable.status, n: sql<number>`COUNT(*)` })
      .from(transfersTable)
      .where(inArray(transfersTable.status, ["requested", "approved", "in_transit"]))
      .groupBy(transfersTable.status);
    const pendingCounts = await db
      .select({ n: sql<number>`COUNT(*)` })
      .from(stockCountsTable)
      .where(and(eq(stockCountsTable.status, "submitted"), ids === null ? undefined : ids.length ? inArray(stockCountsTable.locationId, ids) : sql`false`));
    const topVariances = await db
      .select({
        itemName: itemsTable.name,
        locationName: locationsTable.name,
        propertyName: propertiesTable.name,
        qty: stockMovementsTable.qty,
        value: sql<number>`${stockMovementsTable.qty} * ${itemsTable.unitCost}`,
        createdAt: stockMovementsTable.createdAt,
      })
      .from(stockMovementsTable)
      .innerJoin(itemsTable, eq(itemsTable.id, stockMovementsTable.itemId))
      .innerJoin(locationsTable, eq(locationsTable.id, stockMovementsTable.locationId))
      .innerJoin(propertiesTable, eq(propertiesTable.id, locationsTable.propertyId))
      .where(and(eq(stockMovementsTable.type, "count"), gte(stockMovementsTable.createdAt, sql`now() - interval '30 days'`), scope(stockMovementsTable.locationId)))
      .orderBy(desc(sql`ABS(${stockMovementsTable.qty} * ${itemsTable.unitCost})`))
      .limit(5);
    res.json({
      stockValue: Math.round(Number(value?.value ?? 0) * 100) / 100,
      wasteThisMonth: Math.round(Number(waste?.value ?? 0) * 100) / 100,
      wasteByProperty: wasteByProperty.map((w) => ({ ...w, value: Math.round(Number(w.value) * 100) / 100 })),
      purchaseOrders: Object.fromEntries(poCounts.map((p) => [p.status, { count: Number(p.n), total: Number(p.total) }])),
      transfers: Object.fromEntries(transferCounts.map((t) => [t.status, Number(t.n)])),
      countsAwaitingApproval: Number(pendingCounts[0]?.n ?? 0),
      topVariances: topVariances.map((v) => ({ ...v, value: Math.round(Number(v.value) * 100) / 100 })),
    });
  }),
);

export default router;
