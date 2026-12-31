/** AI suggestions (refresh, accept, dismiss), the Ask box, and the daily briefing. */
import { Router, type IRouter } from "express";
import { and, asc, desc, eq, gte, inArray, isNotNull, lte, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { AskInput } from "@workspace/api-zod";
import {
  aiSuggestionsTable,
  db,
  eventsTable,
  itemsTable,
  locationsTable,
  propertiesTable,
  purchaseOrdersTable,
  stockCountsTable,
  stockLevelsTable,
  stockLotsTable,
  suppliersTable,
  supplyRunsTable,
  tenantsTable,
  transfersTable,
} from "@workspace/db";
import { auth, requireCompany, type Auth } from "../lib/auth";
import { allowedLocationIds, can, locationForAction, propertyScope, requireCapability } from "../lib/permissions";
import { refreshSuggestions, todayIn, type ReorderPayload, type TransferPayload } from "../lib/insights";
import { ask, aiUsageThisMonth, type ChatFn } from "../lib/ask";
import { addDays } from "../lib/forecast";
import { recordAudit } from "../lib/audit";
import { conflict, forbidden, handle, idParam, notFound, parse } from "../lib/http";
import { createPurchaseOrder } from "./purchasing";
import { createTransfer } from "./transfers-counts";

const router: IRouter = Router();
router.use(["/ai", "/briefing"], requireCompany);

/** Tests replace the language model through this hook. */
export const aiHooks: { chat?: ChatFn } = {};

function visibleProperty(a: Auth, propertyId: string | null) {
  const scope = propertyScope(a);
  return scope === null || (propertyId !== null && scope.includes(propertyId));
}

router.get(
  "/ai/suggestions",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "ai");
    const status = req.query["status"] === "all" ? null : "open";
    const rows = await db
      .select()
      .from(aiSuggestionsTable)
      .where(status ? eq(aiSuggestionsTable.status, status) : undefined)
      .orderBy(asc(aiSuggestionsTable.type), desc(aiSuggestionsTable.createdAt))
      .limit(500);
    res.json(rows.filter((r) => visibleProperty(a, r.propertyId)));
  }),
);

router.post(
  "/ai/suggestions/refresh",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "ai");
    const summary = await db.transaction((tx) => refreshSuggestions(tx));
    await recordAudit(req, "refresh", "ai_suggestions", null, { after: summary });
    res.json(summary);
  }),
);

router.post(
  "/ai/suggestions/:id/:action",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "ai");
    const id = idParam(req);
    const action = req.params["action"];
    if (action !== "accept" && action !== "dismiss") throw notFound();
    const [s] = await db.select().from(aiSuggestionsTable).where(eq(aiSuggestionsTable.id, id)).limit(1);
    if (!s || !visibleProperty(a, s.propertyId)) throw notFound("Suggestion not found");
    if (s.status !== "open") throw conflict("This suggestion has already been handled");

    let created: { type: string; id: string; number: number } | null = null;
    await db.transaction(async (tx) => {
      if (action === "accept" && s.type === "reorder") {
        requireCapability(a, "purchaseOrders");
        const p = s.payload as ReorderPayload;
        await locationForAction(a, p.deliverToLocationId);
        const po = await createPurchaseOrder(tx, a, {
          supplierId: p.supplierId,
          deliverToLocationId: p.deliverToLocationId,
          expectedOn: p.expectedOn,
          supplyRunId: p.supplyRunId,
          notes: "Drafted from an AI reorder suggestion",
          lines: p.lines.map((l) => ({ itemId: l.itemId, packId: l.packId, qty: l.qty, unitCost: l.unitCost })),
        });
        created = { type: "purchase_order", id: po.id, number: po.number };
      } else if (action === "accept" && s.type === "transfer") {
        requireCapability(a, "transferRequest");
        const p = s.payload as TransferPayload;
        const ids = await allowedLocationIds(a);
        if (ids !== null && !ids.includes(p.toLocationId) && !ids.includes(p.fromLocationId)) throw forbidden();
        const t = await createTransfer(tx, a, {
          fromLocationId: p.fromLocationId,
          toLocationId: p.toLocationId,
          notes: "Requested from an AI transfer suggestion",
          lines: p.lines.map((l) => ({ itemId: l.itemId, qty: l.qty })),
        });
        created = { type: "transfer", id: t.id, number: t.number };
      }
      const updated = await tx
        .update(aiSuggestionsTable)
        .set({ status: action === "accept" ? "accepted" : "dismissed", decidedBy: a.acpUserId, decidedAt: new Date() })
        .where(and(eq(aiSuggestionsTable.id, id), eq(aiSuggestionsTable.status, "open")))
        .returning();
      if (!updated.length) throw conflict("This suggestion has already been handled");
      await recordAudit(req, action, "ai_suggestion", id, { after: { type: s.type, created } }, tx);
    });
    res.json({ ok: true, created });
  }),
);

router.get(
  "/ai/usage",
  handle(async (req, res) => {
    requireCapability(auth(req), "ai");
    res.json(await aiUsageThisMonth());
  }),
);

router.post(
  "/ai/ask",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "ai");
    const { question } = parse(AskInput, req.body);
    const result = await ask(question, { locationIds: await allowedLocationIds(a), chat: aiHooks.chat });
    await recordAudit(req, "ask", "ai", null, { after: { question, tools: result.tools } });
    res.json(result);
  }),
);

/** What needs attention today: no language model needed. */
router.get(
  "/briefing",
  handle(async (req, res) => {
    const a = auth(req);
    const ids = await allowedLocationIds(a);
    const scope = (col: AnyPgColumn) => (ids === null ? undefined : ids.length ? inArray(col, ids) : sql`false`);
    const [tenant] = await db.select().from(tenantsTable).limit(1);
    const today = todayIn(tenant?.timezone ?? "Asia/Manila");
    const warnDays = tenant?.settings?.expiryWarningDays ?? 14;

    const low = await db
      .select({ item: itemsTable.name, unit: itemsTable.baseUnit, property: propertiesTable.name, storeroom: locationsTable.name, onHand: stockLevelsTable.onHand, reorderPoint: stockLevelsTable.reorderPoint, parLevel: stockLevelsTable.parLevel })
      .from(stockLevelsTable)
      .innerJoin(itemsTable, eq(itemsTable.id, stockLevelsTable.itemId))
      .innerJoin(locationsTable, eq(locationsTable.id, stockLevelsTable.locationId))
      .innerJoin(propertiesTable, eq(propertiesTable.id, locationsTable.propertyId))
      .where(and(eq(itemsTable.active, true), scope(stockLevelsTable.locationId), sql`${stockLevelsTable.onHand} <= COALESCE(${stockLevelsTable.reorderPoint}, ${stockLevelsTable.parLevel})`))
      .orderBy(asc(sql`${stockLevelsTable.onHand} / NULLIF(COALESCE(${stockLevelsTable.reorderPoint}, ${stockLevelsTable.parLevel}), 0)`))
      .limit(10);
    const [lowCount] = await db
      .select({ n: sql<number>`COUNT(*)` })
      .from(stockLevelsTable)
      .innerJoin(itemsTable, eq(itemsTable.id, stockLevelsTable.itemId))
      .where(and(eq(itemsTable.active, true), scope(stockLevelsTable.locationId), sql`${stockLevelsTable.onHand} <= COALESCE(${stockLevelsTable.reorderPoint}, ${stockLevelsTable.parLevel})`));
    const expiring = await db
      .select({ item: itemsTable.name, unit: itemsTable.baseUnit, property: propertiesTable.name, storeroom: locationsTable.name, expiresOn: stockLotsTable.expiresOn, qty: stockLotsTable.qty })
      .from(stockLotsTable)
      .innerJoin(itemsTable, eq(itemsTable.id, stockLotsTable.itemId))
      .innerJoin(locationsTable, eq(locationsTable.id, stockLotsTable.locationId))
      .innerJoin(propertiesTable, eq(propertiesTable.id, locationsTable.propertyId))
      .where(and(sql`${stockLotsTable.qty} > 0`, isNotNull(stockLotsTable.expiresOn), lte(stockLotsTable.expiresOn, addDays(today, warnDays)), scope(stockLotsTable.locationId)))
      .orderBy(asc(stockLotsTable.expiresOn))
      .limit(10);
    const arriving = await db
      .select({ id: purchaseOrdersTable.id, number: purchaseOrdersTable.number, supplier: suppliersTable.name, property: propertiesTable.name, expectedOn: purchaseOrdersTable.expectedOn, status: purchaseOrdersTable.status })
      .from(purchaseOrdersTable)
      .innerJoin(suppliersTable, eq(suppliersTable.id, purchaseOrdersTable.supplierId))
      .innerJoin(locationsTable, eq(locationsTable.id, purchaseOrdersTable.deliverToLocationId))
      .innerJoin(propertiesTable, eq(propertiesTable.id, locationsTable.propertyId))
      .where(and(inArray(purchaseOrdersTable.status, ["sent", "partially_received"]), lte(purchaseOrdersTable.expectedOn, addDays(today, 3)), scope(purchaseOrdersTable.deliverToLocationId)))
      .orderBy(asc(purchaseOrdersTable.expectedOn))
      .limit(10);
    const [nextRun] = await db.select().from(supplyRunsTable).where(gte(supplyRunsTable.departsOn, today)).orderBy(asc(supplyRunsTable.departsOn)).limit(1);
    const props = propertyScope(a);
    const events = await db
      .select({ name: eventsTable.name, type: eventsTable.type, property: propertiesTable.name, startsOn: eventsTable.startsOn, endsOn: eventsTable.endsOn, expectedGuests: eventsTable.expectedGuests })
      .from(eventsTable)
      .innerJoin(propertiesTable, eq(propertiesTable.id, eventsTable.propertyId))
      .where(and(gte(eventsTable.endsOn, today), lte(eventsTable.startsOn, addDays(today, 7)), props === null ? undefined : props.length ? inArray(eventsTable.propertyId, props) : sql`false`))
      .orderBy(asc(eventsTable.startsOn));
    const approvals = {
      purchaseOrders: can(a.role, "approvePurchaseOrders")
        ? Number((await db.select({ n: sql<number>`COUNT(*)` }).from(purchaseOrdersTable).where(eq(purchaseOrdersTable.status, "pending_approval")))[0]?.n ?? 0)
        : 0,
      transfers: can(a.role, "transferApprove")
        ? Number((await db.select({ n: sql<number>`COUNT(*)` }).from(transfersTable).where(and(eq(transfersTable.status, "requested"), scope(transfersTable.fromLocationId))))[0]?.n ?? 0)
        : 0,
      counts: can(a.role, "countsApprove")
        ? Number((await db.select({ n: sql<number>`COUNT(*)` }).from(stockCountsTable).where(and(eq(stockCountsTable.status, "submitted"), scope(stockCountsTable.locationId))))[0]?.n ?? 0)
        : 0,
      inTransitToYou: Number((await db.select({ n: sql<number>`COUNT(*)` }).from(transfersTable).where(and(eq(transfersTable.status, "in_transit"), scope(transfersTable.toLocationId))))[0]?.n ?? 0),
    };
    const suggestionRows = can(a.role, "ai")
      ? await db.select({ type: aiSuggestionsTable.type, propertyId: aiSuggestionsTable.propertyId }).from(aiSuggestionsTable).where(eq(aiSuggestionsTable.status, "open"))
      : [];
    const suggestions = { reorder: 0, transfer: 0, expiry: 0, anomaly: 0 };
    for (const s of suggestionRows) if (visibleProperty(a, s.propertyId)) suggestions[s.type]++;
    res.json({
      today,
      lowStock: { count: Number(lowCount?.n ?? 0), top: low },
      expiring,
      arriving,
      nextSupplyRun: nextRun ?? null,
      events,
      approvals,
      suggestions,
    });
  }),
);

export default router;
