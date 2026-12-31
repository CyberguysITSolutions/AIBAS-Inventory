/**
 * Setup: properties, locations, categories, items (with packs), suppliers,
 * supply runs, events and occupancy. Every query runs in the signed-in
 * company's scope (row-level security); roles are checked here.
 */
import { Router, type IRouter } from "express";
import { and, asc, eq, gte, ilike, inArray, or, sql } from "drizzle-orm";
import {
  CategoryInput,
  EventInput,
  ItemInput,
  LocationInput,
  OccupancyInput,
  PropertyInput,
  SupplierInput,
  SupplyRunInput,
} from "@workspace/api-zod";
import {
  db,
  eventsTable,
  itemCategoriesTable,
  itemPacksTable,
  itemsTable,
  locationsTable,
  occupancyTable,
  propertiesTable,
  suppliersTable,
  supplyRunsTable,
} from "@workspace/db";
import { auth, requireCompany } from "../lib/auth";
import { assertPropertyAccess, requireCapability } from "../lib/permissions";
import { recordAudit } from "../lib/audit";
import { badRequest, handle, idParam, notFound, parse } from "../lib/http";

const router: IRouter = Router();
router.use(["/properties", "/locations", "/categories", "/items", "/suppliers", "/supply-runs", "/events", "/occupancy"], requireCompany);

// ---------- Properties ----------
router.get(
  "/properties",
  handle(async (req, res) => {
    const a = auth(req);
    const rows = await db
      .select()
      .from(propertiesTable)
      .where(a.propertyIds === null ? undefined : a.propertyIds.length ? inArray(propertiesTable.id, a.propertyIds) : sql`false`)
      .orderBy(asc(propertiesTable.name));
    res.json(rows);
  }),
);

router.post(
  "/properties",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "properties");
    const input = parse(PropertyInput, req.body);
    const [row] = await db.insert(propertiesTable).values(input).returning();
    await recordAudit(req, "create", "property", row!.id, { after: row });
    res.status(201).json(row);
  }),
);

router.patch(
  "/properties/:id",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "properties");
    const id = idParam(req);
    const input = parse(PropertyInput.partial(), req.body);
    const [before] = await db.select().from(propertiesTable).where(eq(propertiesTable.id, id)).limit(1);
    if (!before) throw notFound();
    const [row] = await db.update(propertiesTable).set(input).where(eq(propertiesTable.id, id)).returning();
    await recordAudit(req, "update", "property", id, { before, after: row });
    res.json(row);
  }),
);

// ---------- Locations ----------
router.get(
  "/locations",
  handle(async (req, res) => {
    const a = auth(req);
    const propertyId = typeof req.query["propertyId"] === "string" ? req.query["propertyId"] : null;
    const rows = await db
      .select({
        id: locationsTable.id,
        propertyId: locationsTable.propertyId,
        propertyName: propertiesTable.name,
        name: locationsTable.name,
        kind: locationsTable.kind,
        active: locationsTable.active,
      })
      .from(locationsTable)
      .innerJoin(propertiesTable, eq(propertiesTable.id, locationsTable.propertyId))
      .where(
        and(
          propertyId ? eq(locationsTable.propertyId, propertyId) : undefined,
          a.propertyIds === null ? undefined : a.propertyIds.length ? inArray(locationsTable.propertyId, a.propertyIds) : sql`false`,
        ),
      )
      .orderBy(asc(propertiesTable.name), asc(locationsTable.name));
    res.json(rows);
  }),
);

router.post(
  "/locations",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "properties");
    const input = parse(LocationInput, req.body);
    const [property] = await db.select().from(propertiesTable).where(eq(propertiesTable.id, input.propertyId)).limit(1);
    if (!property) throw badRequest("Property not found");
    const [row] = await db.insert(locationsTable).values(input).returning();
    await recordAudit(req, "create", "location", row!.id, { after: row });
    res.status(201).json(row);
  }),
);

router.patch(
  "/locations/:id",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "properties");
    const id = idParam(req);
    const input = parse(LocationInput.partial(), req.body);
    const [before] = await db.select().from(locationsTable).where(eq(locationsTable.id, id)).limit(1);
    if (!before) throw notFound();
    const [row] = await db.update(locationsTable).set(input).where(eq(locationsTable.id, id)).returning();
    await recordAudit(req, "update", "location", id, { before, after: row });
    res.json(row);
  }),
);

// ---------- Categories ----------
router.get(
  "/categories",
  handle(async (_req, res) => {
    res.json(await db.select().from(itemCategoriesTable).orderBy(asc(itemCategoriesTable.name)));
  }),
);

router.post(
  "/categories",
  handle(async (req, res) => {
    requireCapability(auth(req), "catalog");
    const input = parse(CategoryInput, req.body);
    const [row] = await db.insert(itemCategoriesTable).values(input).returning();
    await recordAudit(req, "create", "category", row!.id, { after: row });
    res.status(201).json(row);
  }),
);

// ---------- Items ----------
router.get(
  "/items",
  handle(async (req, res) => {
    const q = typeof req.query["q"] === "string" ? req.query["q"].trim().slice(0, 80) : "";
    const includeInactive = req.query["all"] === "1";
    const rows = await db
      .select({
        id: itemsTable.id,
        sku: itemsTable.sku,
        name: itemsTable.name,
        categoryId: itemsTable.categoryId,
        categoryName: itemCategoriesTable.name,
        baseUnit: itemsTable.baseUnit,
        coldStorage: itemsTable.coldStorage,
        trackExpiry: itemsTable.trackExpiry,
        barcode: itemsTable.barcode,
        defaultSupplierId: itemsTable.defaultSupplierId,
        unitCost: itemsTable.unitCost,
        active: itemsTable.active,
      })
      .from(itemsTable)
      .leftJoin(itemCategoriesTable, eq(itemCategoriesTable.id, itemsTable.categoryId))
      .where(
        and(
          includeInactive ? undefined : eq(itemsTable.active, true),
          q ? or(ilike(itemsTable.name, `%${q}%`), ilike(itemsTable.sku, `%${q}%`), eq(itemsTable.barcode, q)) : undefined,
        ),
      )
      .orderBy(asc(itemsTable.name))
      .limit(1000);
    const packs = rows.length
      ? await db.select().from(itemPacksTable).where(inArray(itemPacksTable.itemId, rows.map((r) => r.id)))
      : [];
    res.json(rows.map((r) => ({ ...r, packs: packs.filter((p) => p.itemId === r.id) })));
  }),
);

router.get(
  "/items/:id",
  handle(async (req, res) => {
    const id = idParam(req);
    const [item] = await db.select().from(itemsTable).where(eq(itemsTable.id, id)).limit(1);
    if (!item) throw notFound();
    const packs = await db.select().from(itemPacksTable).where(eq(itemPacksTable.itemId, id));
    res.json({ ...item, packs });
  }),
);

/** Upsert packs by name; remove packs no longer listed unless a purchase order uses them. */
async function replacePacks(itemId: string, packs: Array<{ name: string; qtyInBaseUnits: number }> | undefined) {
  if (!packs) return;
  for (const p of packs) {
    await db
      .insert(itemPacksTable)
      .values({ ...p, itemId })
      .onConflictDoUpdate({ target: [itemPacksTable.itemId, itemPacksTable.name], set: { qtyInBaseUnits: p.qtyInBaseUnits } });
  }
  const keep = packs.map((p) => p.name);
  await db
    .delete(itemPacksTable)
    .where(
      and(
        eq(itemPacksTable.itemId, itemId),
        keep.length ? sql`${itemPacksTable.name} <> ALL(${sql.param(keep)}::text[])` : undefined,
        sql`NOT EXISTS (SELECT 1 FROM purchase_order_lines l WHERE l.pack_id = ${itemPacksTable.id})`,
      ),
    );
}

router.post(
  "/items",
  handle(async (req, res) => {
    requireCapability(auth(req), "catalog");
    const { packs, ...input } = parse(ItemInput, req.body);
    const [row] = await db.insert(itemsTable).values(input).returning();
    await replacePacks(row!.id, packs);
    await recordAudit(req, "create", "item", row!.id, { after: { ...row, packs } });
    res.status(201).json(row);
  }),
);

router.patch(
  "/items/:id",
  handle(async (req, res) => {
    requireCapability(auth(req), "catalog");
    const id = idParam(req);
    const { packs, ...input } = parse(ItemInput.partial(), req.body);
    const [before] = await db.select().from(itemsTable).where(eq(itemsTable.id, id)).limit(1);
    if (!before) throw notFound();
    const [row] = Object.keys(input).length
      ? await db.update(itemsTable).set(input).where(eq(itemsTable.id, id)).returning()
      : [before];
    await replacePacks(id, packs);
    await recordAudit(req, "update", "item", id, { before, after: { ...row, packs } });
    res.json(row);
  }),
);

// ---------- Suppliers ----------
router.get(
  "/suppliers",
  handle(async (_req, res) => {
    res.json(await db.select().from(suppliersTable).orderBy(asc(suppliersTable.name)));
  }),
);

router.post(
  "/suppliers",
  handle(async (req, res) => {
    requireCapability(auth(req), "suppliers");
    const input = parse(SupplierInput, req.body);
    const [row] = await db.insert(suppliersTable).values(input).returning();
    await recordAudit(req, "create", "supplier", row!.id, { after: row });
    res.status(201).json(row);
  }),
);

router.patch(
  "/suppliers/:id",
  handle(async (req, res) => {
    requireCapability(auth(req), "suppliers");
    const id = idParam(req);
    const input = parse(SupplierInput.partial(), req.body);
    const [before] = await db.select().from(suppliersTable).where(eq(suppliersTable.id, id)).limit(1);
    if (!before) throw notFound();
    const [row] = await db.update(suppliersTable).set(input).where(eq(suppliersTable.id, id)).returning();
    await recordAudit(req, "update", "supplier", id, { before, after: row });
    res.json(row);
  }),
);

// ---------- Supply runs ----------
router.get(
  "/supply-runs",
  handle(async (req, res) => {
    const upcoming = req.query["upcoming"] === "1";
    const rows = await db
      .select()
      .from(supplyRunsTable)
      .where(upcoming ? gte(supplyRunsTable.arrivesOn, sql`CURRENT_DATE`) : undefined)
      .orderBy(asc(supplyRunsTable.departsOn))
      .limit(200);
    res.json(rows);
  }),
);

router.post(
  "/supply-runs",
  handle(async (req, res) => {
    requireCapability(auth(req), "supplyRuns");
    const input = parse(SupplyRunInput, req.body);
    if (input.arrivesOn < input.departsOn) throw badRequest("Arrival can't be before departure");
    const [row] = await db
      .insert(supplyRunsTable)
      .values({ ...input, cutoffAt: input.cutoffAt ? new Date(input.cutoffAt) : null })
      .returning();
    await recordAudit(req, "create", "supply_run", row!.id, { after: row });
    res.status(201).json(row);
  }),
);

router.delete(
  "/supply-runs/:id",
  handle(async (req, res) => {
    requireCapability(auth(req), "supplyRuns");
    const id = idParam(req);
    const [row] = await db.delete(supplyRunsTable).where(eq(supplyRunsTable.id, id)).returning();
    if (!row) throw notFound();
    await recordAudit(req, "delete", "supply_run", id, { before: row });
    res.json({ ok: true });
  }),
);

// ---------- Events and occupancy ----------
router.get(
  "/events",
  handle(async (req, res) => {
    const a = auth(req);
    const rows = await db
      .select({
        id: eventsTable.id,
        propertyId: eventsTable.propertyId,
        propertyName: propertiesTable.name,
        name: eventsTable.name,
        type: eventsTable.type,
        startsOn: eventsTable.startsOn,
        endsOn: eventsTable.endsOn,
        expectedGuests: eventsTable.expectedGuests,
      })
      .from(eventsTable)
      .innerJoin(propertiesTable, eq(propertiesTable.id, eventsTable.propertyId))
      .where(
        and(
          req.query["upcoming"] === "1" ? gte(eventsTable.endsOn, sql`CURRENT_DATE`) : undefined,
          a.propertyIds === null ? undefined : a.propertyIds.length ? inArray(eventsTable.propertyId, a.propertyIds) : sql`false`,
        ),
      )
      .orderBy(asc(eventsTable.startsOn))
      .limit(500);
    res.json(rows);
  }),
);

router.post(
  "/events",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "events");
    const input = parse(EventInput, req.body);
    assertPropertyAccess(a, input.propertyId);
    if (input.endsOn < input.startsOn) throw badRequest("End date can't be before start date");
    const [row] = await db.insert(eventsTable).values(input).returning();
    await recordAudit(req, "create", "event", row!.id, { after: row });
    res.status(201).json(row);
  }),
);

router.delete(
  "/events/:id",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "events");
    const id = idParam(req);
    const [existing] = await db.select().from(eventsTable).where(eq(eventsTable.id, id)).limit(1);
    if (!existing) throw notFound();
    assertPropertyAccess(a, existing.propertyId);
    await db.delete(eventsTable).where(eq(eventsTable.id, id));
    await recordAudit(req, "delete", "event", id, { before: existing });
    res.json({ ok: true });
  }),
);

router.get(
  "/occupancy",
  handle(async (req, res) => {
    const a = auth(req);
    const propertyId = typeof req.query["propertyId"] === "string" ? req.query["propertyId"] : "";
    if (!propertyId) throw badRequest("propertyId is required");
    assertPropertyAccess(a, propertyId);
    const rows = await db
      .select()
      .from(occupancyTable)
      .where(and(eq(occupancyTable.propertyId, propertyId), gte(occupancyTable.day, sql`CURRENT_DATE - 30`)))
      .orderBy(asc(occupancyTable.day))
      .limit(400);
    res.json(rows);
  }),
);

router.put(
  "/occupancy",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "events");
    const input = parse(OccupancyInput, req.body);
    assertPropertyAccess(a, input.propertyId);
    for (const d of input.days) {
      await db
        .insert(occupancyTable)
        .values({ propertyId: input.propertyId, day: d.day, roomsOrCovers: d.roomsOrCovers })
        .onConflictDoUpdate({ target: [occupancyTable.propertyId, occupancyTable.day], set: { roomsOrCovers: d.roomsOrCovers } });
    }
    await recordAudit(req, "upsert", "occupancy", input.propertyId, { after: { days: input.days.length } });
    res.json({ ok: true, days: input.days.length });
  }),
);

export default router;
