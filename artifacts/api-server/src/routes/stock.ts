/**
 * Stock on hand, par levels, movement history, expiring lots, adjustments,
 * and issue/waste. All stock changes go through the ledger service.
 */
import { Router, type IRouter } from "express";
import { and, asc, desc, eq, gt, ilike, inArray, isNotNull, lte, or, sql } from "drizzle-orm";
import { AdjustInput, IssueInput, StockLevelSettingsInput } from "@workspace/api-zod";
import {
  db,
  itemCategoriesTable,
  itemsTable,
  locationsTable,
  propertiesTable,
  stockLevelsTable,
  stockLotsTable,
  stockMovementsTable,
  tenantsTable,
} from "@workspace/db";
import { z } from "zod";
import { auth, requireCompany } from "../lib/auth";
import { allowedLocationIds, can, locationForAction, requireCapability } from "../lib/permissions";
import { postMovements } from "../lib/ledger";
import { recordAudit } from "../lib/audit";
import { forbidden, handle, idParam, parse } from "../lib/http";

const router: IRouter = Router();
router.use(["/stock", "/movements"], requireCompany);

/** Restrict a query to the locations this person may see. */
async function locationFilter(req: Parameters<typeof auth>[0]) {
  const ids = await allowedLocationIds(auth(req));
  if (ids === null) return undefined;
  return ids.length ? inArray(stockLevelsTable.locationId, ids) : sql`false`;
}

router.get(
  "/stock",
  handle(async (req, res) => {
    const locationId = typeof req.query["locationId"] === "string" ? req.query["locationId"] : null;
    const propertyId = typeof req.query["propertyId"] === "string" ? req.query["propertyId"] : null;
    const q = typeof req.query["q"] === "string" ? req.query["q"].trim().slice(0, 80) : "";
    const lowOnly = req.query["low"] === "1";
    const rows = await db
      .select({
        levelId: stockLevelsTable.id,
        itemId: itemsTable.id,
        sku: itemsTable.sku,
        itemName: itemsTable.name,
        baseUnit: itemsTable.baseUnit,
        categoryName: itemCategoriesTable.name,
        trackExpiry: itemsTable.trackExpiry,
        coldStorage: itemsTable.coldStorage,
        unitCost: itemsTable.unitCost,
        locationId: locationsTable.id,
        locationName: locationsTable.name,
        propertyId: propertiesTable.id,
        propertyName: propertiesTable.name,
        onHand: stockLevelsTable.onHand,
        parLevel: stockLevelsTable.parLevel,
        reorderPoint: stockLevelsTable.reorderPoint,
        reorderQty: stockLevelsTable.reorderQty,
        updatedAt: stockLevelsTable.updatedAt,
      })
      .from(stockLevelsTable)
      .innerJoin(itemsTable, eq(itemsTable.id, stockLevelsTable.itemId))
      .innerJoin(locationsTable, eq(locationsTable.id, stockLevelsTable.locationId))
      .innerJoin(propertiesTable, eq(propertiesTable.id, locationsTable.propertyId))
      .leftJoin(itemCategoriesTable, eq(itemCategoriesTable.id, itemsTable.categoryId))
      .where(
        and(
          await locationFilter(req),
          locationId ? eq(stockLevelsTable.locationId, locationId) : undefined,
          propertyId ? eq(locationsTable.propertyId, propertyId) : undefined,
          q ? or(ilike(itemsTable.name, `%${q}%`), ilike(itemsTable.sku, `%${q}%`), eq(itemsTable.barcode, q)) : undefined,
          lowOnly
            ? sql`${stockLevelsTable.onHand} <= COALESCE(${stockLevelsTable.reorderPoint}, ${stockLevelsTable.parLevel} * 0.3)`
            : undefined,
        ),
      )
      .orderBy(asc(propertiesTable.name), asc(locationsTable.name), asc(itemsTable.name))
      .limit(5000);

    // Expiring-soon flag per item/location.
    const [tenant] = await db.select({ settings: tenantsTable.settings }).from(tenantsTable).limit(1);
    const days = tenant?.settings?.expiryWarningDays ?? 14;
    const expiring = await db
      .select({ itemId: stockLotsTable.itemId, locationId: stockLotsTable.locationId, soonest: sql<string>`MIN(${stockLotsTable.expiresOn})` })
      .from(stockLotsTable)
      .where(and(gt(stockLotsTable.qty, 0), isNotNull(stockLotsTable.expiresOn), lte(stockLotsTable.expiresOn, sql`CURRENT_DATE + ${days}::int`)))
      .groupBy(stockLotsTable.itemId, stockLotsTable.locationId);
    const expMap = new Map(expiring.map((e) => [`${e.itemId}:${e.locationId}`, e.soonest]));

    res.json(
      rows.map((r) => {
        const threshold = r.reorderPoint ?? (r.parLevel != null ? r.parLevel * 0.3 : null);
        return {
          ...r,
          value: Math.round(r.onHand * r.unitCost * 100) / 100,
          low: threshold != null && r.onHand <= threshold,
          expiringOn: expMap.get(`${r.itemId}:${r.locationId}`) ?? null,
        };
      }),
    );
  }),
);

/** Set par level / reorder point / reorder quantity for an item at a location (never changes on-hand). */
router.put(
  "/stock/levels",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "parLevels");
    const input = parse(StockLevelSettingsInput.extend({ itemId: z.string().uuid(), locationId: z.string().uuid() }), req.body);
    await locationForAction(a, input.locationId);
    const { itemId, locationId, ...settings } = input;
    const [row] = await db
      .insert(stockLevelsTable)
      .values({ itemId, locationId, onHand: 0, ...settings })
      .onConflictDoUpdate({ target: [stockLevelsTable.itemId, stockLevelsTable.locationId], set: settings })
      .returning();
    await recordAudit(req, "update", "stock_level", row!.id, { after: settings });
    res.json(row);
  }),
);

router.get(
  "/stock/items/:id/movements",
  handle(async (req, res) => {
    const itemId = idParam(req);
    const ids = await allowedLocationIds(auth(req));
    const rows = await db
      .select({
        id: stockMovementsTable.id,
        createdAt: stockMovementsTable.createdAt,
        type: stockMovementsTable.type,
        qty: stockMovementsTable.qty,
        reason: stockMovementsTable.reason,
        unitCost: stockMovementsTable.unitCost,
        referenceType: stockMovementsTable.referenceType,
        referenceId: stockMovementsTable.referenceId,
        actorId: stockMovementsTable.actorId,
        locationId: locationsTable.id,
        locationName: locationsTable.name,
        propertyName: propertiesTable.name,
        lotCode: stockLotsTable.lotCode,
        expiresOn: stockLotsTable.expiresOn,
      })
      .from(stockMovementsTable)
      .innerJoin(locationsTable, eq(locationsTable.id, stockMovementsTable.locationId))
      .innerJoin(propertiesTable, eq(propertiesTable.id, locationsTable.propertyId))
      .leftJoin(stockLotsTable, eq(stockLotsTable.id, stockMovementsTable.lotId))
      .where(
        and(
          eq(stockMovementsTable.itemId, itemId),
          ids === null ? undefined : ids.length ? inArray(stockMovementsTable.locationId, ids) : sql`false`,
        ),
      )
      .orderBy(desc(stockMovementsTable.createdAt))
      .limit(300);
    res.json(rows);
  }),
);

router.get(
  "/stock/lots",
  handle(async (req, res) => {
    const within = Math.min(365, Math.max(1, Number(req.query["within"]) || 30));
    const ids = await allowedLocationIds(auth(req));
    const rows = await db
      .select({
        lotId: stockLotsTable.id,
        itemId: itemsTable.id,
        itemName: itemsTable.name,
        baseUnit: itemsTable.baseUnit,
        locationId: locationsTable.id,
        locationName: locationsTable.name,
        propertyName: propertiesTable.name,
        lotCode: stockLotsTable.lotCode,
        expiresOn: stockLotsTable.expiresOn,
        qty: stockLotsTable.qty,
      })
      .from(stockLotsTable)
      .innerJoin(itemsTable, eq(itemsTable.id, stockLotsTable.itemId))
      .innerJoin(locationsTable, eq(locationsTable.id, stockLotsTable.locationId))
      .innerJoin(propertiesTable, eq(propertiesTable.id, locationsTable.propertyId))
      .where(
        and(
          gt(stockLotsTable.qty, 0),
          isNotNull(stockLotsTable.expiresOn),
          lte(stockLotsTable.expiresOn, sql`CURRENT_DATE + ${within}::int`),
          ids === null ? undefined : ids.length ? inArray(stockLotsTable.locationId, ids) : sql`false`,
        ),
      )
      .orderBy(asc(stockLotsTable.expiresOn))
      .limit(1000);
    res.json(rows);
  }),
);

/** Manual adjustment (opening stock, corrections). Large adjustments need owner or procurement. */
router.post(
  "/stock/adjust",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "adjust");
    const input = parse(AdjustInput, req.body);
    await locationForAction(a, input.locationId);
    const [tenant] = await db.select({ settings: tenantsTable.settings }).from(tenantsTable).limit(1);
    const threshold = tenant?.settings?.adjustmentApprovalThreshold;
    if (threshold != null && !can(a.role, "approveAdjust")) {
      const items = await db
        .select({ id: itemsTable.id, unitCost: itemsTable.unitCost })
        .from(itemsTable)
        .where(inArray(itemsTable.id, input.lines.map((l) => l.itemId)));
      const cost = new Map(items.map((i) => [i.id, i.unitCost]));
      const value = input.lines.reduce((sum, l) => sum + Math.abs(l.qty) * (l.unitCost ?? cost.get(l.itemId) ?? 0), 0);
      if (value > threshold) throw forbidden(`Adjustments over ${threshold} need an owner or procurement to post them`);
    }
    const movements = await db.transaction(async (tx) => {
      const rows = await postMovements(
        tx,
        input.lines.map((l) => ({
          itemId: l.itemId,
          locationId: input.locationId,
          qty: l.qty,
          type: "adjust" as const,
          reason: input.reason,
          unitCost: l.unitCost ?? null,
          lot: { lotCode: l.lotCode, expiresOn: l.expiresOn ?? null },
          referenceType: "adjustment",
        })),
        { actorId: a.acpUserId },
      );
      await recordAudit(req, "adjust", "stock", input.locationId, { after: { reason: input.reason, lines: input.lines } }, tx);
      return rows;
    });
    res.status(201).json({ movements: movements.length });
  }),
);

/** Issue (used, sold...) or waste (expired, damaged...) from a location. */
router.post(
  "/stock/issue",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "issue");
    const input = parse(IssueInput, req.body);
    await locationForAction(a, input.locationId);
    const movements = await db.transaction(async (tx) => {
      const rows = await postMovements(
        tx,
        input.lines.map((l) => ({
          itemId: l.itemId,
          locationId: input.locationId,
          qty: -l.qty,
          type: input.kind,
          reason: input.note ? `${input.reason}: ${input.note}` : input.reason,
        })),
        { actorId: a.acpUserId },
      );
      await recordAudit(req, input.kind, "stock", input.locationId, { after: input }, tx);
      return rows;
    });
    res.status(201).json({ movements: movements.length });
  }),
);

export default router;
