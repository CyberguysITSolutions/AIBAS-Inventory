/**
 * Transfers between storerooms (request → approve → send → receive) and stock
 * counts (start → count → submit → approve). Both post movements through the ledger.
 */
import { Router, type IRouter } from "express";
import { aliasedTable, and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { CountInput, CountLinesInput, TransferInput, TransferQtyInput } from "@workspace/api-zod";
import {
  db,
  itemsTable,
  locationsTable,
  propertiesTable,
  stockCountLinesTable,
  stockCountsTable,
  stockLevelsTable,
  transferLinesTable,
  transfersTable,
  type Tx,
} from "@workspace/db";
import { auth, requireCompany, type Auth } from "../lib/auth";
import { allowedLocationIds, can, locationForAction, requireCapability } from "../lib/permissions";
import { nextNumber, onHandMap, postMovements, round3 } from "../lib/ledger";
import { recordAudit } from "../lib/audit";
import { badRequest, conflict, forbidden, handle, idParam, notFound, parse } from "../lib/http";

const router: IRouter = Router();
router.use(["/transfers", "/counts"], requireCompany);

const fromLoc = aliasedTable(locationsTable, "from_loc");
const toLoc = aliasedTable(locationsTable, "to_loc");
const fromProp = aliasedTable(propertiesTable, "from_prop");
const toProp = aliasedTable(propertiesTable, "to_prop");

async function canSeeLocation(a: Auth, locationId: string) {
  const ids = await allowedLocationIds(a);
  return ids === null || ids.includes(locationId);
}

async function loadTransfer(id: string) {
  const [t] = await db
    .select({
      t: transfersTable,
      fromName: fromLoc.name,
      fromProperty: fromProp.name,
      toName: toLoc.name,
      toProperty: toProp.name,
    })
    .from(transfersTable)
    .innerJoin(fromLoc, eq(fromLoc.id, transfersTable.fromLocationId))
    .innerJoin(fromProp, eq(fromProp.id, fromLoc.propertyId))
    .innerJoin(toLoc, eq(toLoc.id, transfersTable.toLocationId))
    .innerJoin(toProp, eq(toProp.id, toLoc.propertyId))
    .where(eq(transfersTable.id, id))
    .limit(1);
  if (!t) throw notFound("Transfer not found");
  const lines = await db
    .select({
      id: transferLinesTable.id,
      itemId: transferLinesTable.itemId,
      itemName: itemsTable.name,
      baseUnit: itemsTable.baseUnit,
      qtyRequested: transferLinesTable.qtyRequested,
      qtySent: transferLinesTable.qtySent,
      qtyReceived: transferLinesTable.qtyReceived,
    })
    .from(transferLinesTable)
    .innerJoin(itemsTable, eq(itemsTable.id, transferLinesTable.itemId))
    .where(eq(transferLinesTable.transferId, id))
    .orderBy(asc(itemsTable.name));
  return { ...t.t, fromName: t.fromName, fromProperty: t.fromProperty, toName: t.toName, toProperty: t.toProperty, lines };
}

/** Create a transfer request (also used by AI "move before you buy" suggestions). */
export async function createTransfer(tx: Tx, a: Auth, input: { fromLocationId: string; toLocationId: string; notes?: string | null; lines: Array<{ itemId: string; qty: number }> }) {
  const number = await nextNumber(tx, "transfers");
  const [t] = await tx
    .insert(transfersTable)
    .values({ number, fromLocationId: input.fromLocationId, toLocationId: input.toLocationId, notes: input.notes ?? null, requestedBy: a.acpUserId })
    .returning();
  await tx.insert(transferLinesTable).values(input.lines.map((l) => ({ transferId: t!.id, itemId: l.itemId, qtyRequested: l.qty })));
  return t!;
}

router.get(
  "/transfers",
  handle(async (req, res) => {
    const ids = await allowedLocationIds(auth(req));
    const rows = await db
      .select({
        id: transfersTable.id,
        number: transfersTable.number,
        status: transfersTable.status,
        createdAt: transfersTable.createdAt,
        fromName: fromLoc.name,
        fromProperty: fromProp.name,
        toName: toLoc.name,
        toProperty: toProp.name,
        lines: sql<number>`(SELECT COUNT(*) FROM transfer_lines l WHERE l.transfer_id = ${transfersTable.id})`,
      })
      .from(transfersTable)
      .innerJoin(fromLoc, eq(fromLoc.id, transfersTable.fromLocationId))
      .innerJoin(fromProp, eq(fromProp.id, fromLoc.propertyId))
      .innerJoin(toLoc, eq(toLoc.id, transfersTable.toLocationId))
      .innerJoin(toProp, eq(toProp.id, toLoc.propertyId))
      .where(
        ids === null
          ? undefined
          : ids.length
            ? or(inArray(transfersTable.fromLocationId, ids), inArray(transfersTable.toLocationId, ids))
            : sql`false`,
      )
      .orderBy(desc(transfersTable.createdAt))
      .limit(300);
    res.json(rows.map((r) => ({ ...r, lines: Number(r.lines) })));
  }),
);

router.get(
  "/transfers/:id",
  handle(async (req, res) => {
    const a = auth(req);
    const t = await loadTransfer(idParam(req));
    if (!(await canSeeLocation(a, t.fromLocationId)) && !(await canSeeLocation(a, t.toLocationId))) throw notFound("Transfer not found");
    res.json(t);
  }),
);

router.post(
  "/transfers",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "transferRequest");
    const input = parse(TransferInput, req.body);
    // Ask for stock for a storeroom you work in (or send from one you manage).
    const toOk = await canSeeLocation(a, input.toLocationId);
    const fromOk = await canSeeLocation(a, input.fromLocationId);
    if (!toOk && !fromOk) throw forbidden("Neither storeroom is assigned to you");
    const [fromRow] = await db.select().from(locationsTable).where(eq(locationsTable.id, input.fromLocationId)).limit(1);
    const [toRow] = await db.select().from(locationsTable).where(eq(locationsTable.id, input.toLocationId)).limit(1);
    if (!fromRow || !toRow) throw notFound("Storeroom not found");
    const t = await db.transaction(async (tx) => {
      const created = await createTransfer(tx, a, input);
      await recordAudit(req, "create", "transfer", created.id, { after: input }, tx);
      return created;
    });
    res.status(201).json(await loadTransfer(t.id));
  }),
);

router.post(
  "/transfers/:id/:action",
  handle(async (req, res) => {
    const a = auth(req);
    const id = idParam(req);
    const action = req.params["action"];
    const t = await loadTransfer(id);
    const now = new Date();

    if (action === "approve") {
      requireCapability(a, "transferApprove");
      await locationForAction(a, t.fromLocationId); // the sending side approves
      if (t.status !== "requested") throw conflict("Only new requests can be approved");
      await db.update(transfersTable).set({ status: "approved", approvedBy: a.acpUserId }).where(eq(transfersTable.id, id));
    } else if (action === "send") {
      requireCapability(a, "transferMove");
      await locationForAction(a, t.fromLocationId);
      if (t.status !== "approved" && !(t.status === "requested" && can(a.role, "transferApprove"))) {
        throw conflict("Approve the transfer before sending it");
      }
      const body = req.body && Object.keys(req.body).length ? parse(TransferQtyInput, req.body) : null;
      const sent = new Map(body?.lines.map((l) => [l.lineId, l.qty]) ?? t.lines.map((l) => [l.id, l.qtyRequested]));
      await db.transaction(async (tx) => {
        for (const line of t.lines) {
          await tx.update(transferLinesTable).set({ qtySent: sent.get(line.id) ?? 0 }).where(eq(transferLinesTable.id, line.id));
        }
        await postMovements(
          tx,
          t.lines
            .filter((l) => (sent.get(l.id) ?? 0) > 0)
            .map((l) => ({
              itemId: l.itemId,
              locationId: t.fromLocationId,
              qty: -(sent.get(l.id) ?? 0),
              type: "transfer_out" as const,
              referenceType: "transfer",
              referenceId: id,
              reason: `Transfer #${t.number} to ${t.toProperty}, ${t.toName}`,
            })),
          { actorId: a.acpUserId },
        );
        await tx
          .update(transfersTable)
          .set({ status: "in_transit", sentBy: a.acpUserId, sentAt: now, approvedBy: t.approvedBy ?? a.acpUserId })
          .where(eq(transfersTable.id, id));
      });
    } else if (action === "receive") {
      requireCapability(a, "transferMove");
      await locationForAction(a, t.toLocationId);
      if (t.status !== "in_transit") throw conflict("This transfer hasn't been sent yet");
      const body = req.body && Object.keys(req.body).length ? parse(TransferQtyInput, req.body) : null;
      const got = new Map(body?.lines.map((l) => [l.lineId, l.qty]) ?? t.lines.map((l) => [l.id, l.qtySent ?? 0]));
      await db.transaction(async (tx) => {
        for (const line of t.lines) {
          const qty = got.get(line.id) ?? 0;
          if (qty > (line.qtySent ?? 0) + 0.0005) throw badRequest(`More ${line.itemName} received than was sent`);
          await tx.update(transferLinesTable).set({ qtyReceived: qty }).where(eq(transferLinesTable.id, line.id));
        }
        await postMovements(
          tx,
          t.lines
            .filter((l) => (got.get(l.id) ?? 0) > 0)
            .map((l) => ({
              itemId: l.itemId,
              locationId: t.toLocationId,
              qty: got.get(l.id) ?? 0,
              type: "transfer_in" as const,
              referenceType: "transfer",
              referenceId: id,
              reason: `Transfer #${t.number} from ${t.fromProperty}, ${t.fromName}`,
            })),
          { actorId: a.acpUserId },
        );
        await tx.update(transfersTable).set({ status: "received", receivedBy: a.acpUserId, receivedAt: now }).where(eq(transfersTable.id, id));
      });
    } else if (action === "cancel") {
      requireCapability(a, "transferRequest");
      if (t.status !== "requested" && t.status !== "approved") throw conflict("Only transfers that haven't been sent can be cancelled");
      if (!(await canSeeLocation(a, t.fromLocationId)) && !(await canSeeLocation(a, t.toLocationId))) throw forbidden();
      await db.update(transfersTable).set({ status: "cancelled" }).where(eq(transfersTable.id, id));
    } else {
      throw notFound();
    }
    await recordAudit(req, action, "transfer", id, { before: { status: t.status } });
    res.json(await loadTransfer(id));
  }),
);

// ---------- Stock counts ----------
async function loadCount(id: string) {
  const [c] = await db
    .select({ c: stockCountsTable, locationName: locationsTable.name, propertyName: propertiesTable.name, propertyId: locationsTable.propertyId })
    .from(stockCountsTable)
    .innerJoin(locationsTable, eq(locationsTable.id, stockCountsTable.locationId))
    .innerJoin(propertiesTable, eq(propertiesTable.id, locationsTable.propertyId))
    .where(eq(stockCountsTable.id, id))
    .limit(1);
  if (!c) throw notFound("Count not found");
  const lines = await db
    .select({
      itemId: stockCountLinesTable.itemId,
      itemName: itemsTable.name,
      sku: itemsTable.sku,
      barcode: itemsTable.barcode,
      baseUnit: itemsTable.baseUnit,
      unitCost: itemsTable.unitCost,
      expected: stockCountLinesTable.expected,
      counted: stockCountLinesTable.counted,
      countedAt: stockCountLinesTable.countedAt,
    })
    .from(stockCountLinesTable)
    .innerJoin(itemsTable, eq(itemsTable.id, stockCountLinesTable.itemId))
    .where(eq(stockCountLinesTable.countId, id))
    .orderBy(asc(itemsTable.name));
  return {
    ...c.c,
    locationName: c.locationName,
    propertyName: c.propertyName,
    propertyId: c.propertyId,
    lines: lines.map((l) => {
      const variance = l.counted == null ? null : round3(l.counted - l.expected);
      return { ...l, variance, varianceValue: variance == null ? null : Math.round(variance * l.unitCost * 100) / 100 };
    }),
  };
}

router.get(
  "/counts",
  handle(async (req, res) => {
    const ids = await allowedLocationIds(auth(req));
    const rows = await db
      .select({
        id: stockCountsTable.id,
        number: stockCountsTable.number,
        status: stockCountsTable.status,
        scope: stockCountsTable.scope,
        createdAt: stockCountsTable.createdAt,
        approvedAt: stockCountsTable.approvedAt,
        locationName: locationsTable.name,
        propertyName: propertiesTable.name,
        lines: sql<number>`(SELECT COUNT(*) FROM stock_count_lines l WHERE l.count_id = ${stockCountsTable.id})`,
        counted: sql<number>`(SELECT COUNT(*) FROM stock_count_lines l WHERE l.count_id = ${stockCountsTable.id} AND l.counted IS NOT NULL)`,
      })
      .from(stockCountsTable)
      .innerJoin(locationsTable, eq(locationsTable.id, stockCountsTable.locationId))
      .innerJoin(propertiesTable, eq(propertiesTable.id, locationsTable.propertyId))
      .where(ids === null ? undefined : ids.length ? inArray(stockCountsTable.locationId, ids) : sql`false`)
      .orderBy(desc(stockCountsTable.createdAt))
      .limit(200);
    res.json(rows.map((r) => ({ ...r, lines: Number(r.lines), counted: Number(r.counted) })));
  }),
);

router.get(
  "/counts/:id",
  handle(async (req, res) => {
    const a = auth(req);
    const c = await loadCount(idParam(req));
    if (!(await canSeeLocation(a, c.locationId))) throw notFound("Count not found");
    res.json(c);
  }),
);

router.post(
  "/counts",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "countsEnter");
    const input = parse(CountInput, req.body);
    await locationForAction(a, input.locationId);
    const id = await db.transaction(async (tx) => {
      let itemIds: string[];
      if (input.scope === "selected") {
        itemIds = [...new Set(input.itemIds ?? [])];
        if (!itemIds.length) throw badRequest("Choose the items to count");
      } else {
        // Everything stocked here, plus any active item with a par level here.
        const rows = await tx
          .select({ itemId: stockLevelsTable.itemId })
          .from(stockLevelsTable)
          .innerJoin(itemsTable, eq(itemsTable.id, stockLevelsTable.itemId))
          .where(and(eq(stockLevelsTable.locationId, input.locationId), eq(itemsTable.active, true)));
        itemIds = rows.map((r) => r.itemId);
        if (!itemIds.length) throw badRequest("Nothing is stocked in this storeroom yet; choose items to count");
      }
      const onHand = await onHandMap(tx, input.locationId, itemIds);
      const number = await nextNumber(tx, "stock_counts");
      const [count] = await tx
        .insert(stockCountsTable)
        .values({ number, locationId: input.locationId, scope: input.scope, scheduledFor: input.scheduledFor ?? null, createdBy: a.acpUserId })
        .returning();
      await tx.insert(stockCountLinesTable).values(itemIds.map((itemId) => ({ countId: count!.id, itemId, expected: onHand.get(itemId) ?? 0 })));
      await recordAudit(req, "create", "stock_count", count!.id, { after: { lines: itemIds.length } }, tx);
      return count!.id;
    });
    res.status(201).json(await loadCount(id));
  }),
);

router.put(
  "/counts/:id/lines",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "countsEnter");
    const id = idParam(req);
    const c = await loadCount(id);
    await locationForAction(a, c.locationId);
    if (c.status !== "open") throw conflict("This count has been submitted");
    const input = parse(CountLinesInput, req.body);
    const known = new Set(c.lines.map((l) => l.itemId));
    await db.transaction(async (tx) => {
      for (const l of input.lines) {
        if (!known.has(l.itemId)) throw badRequest("An item isn't part of this count");
        await tx
          .update(stockCountLinesTable)
          .set({ counted: l.counted, countedBy: a.acpUserId, countedAt: new Date() })
          .where(and(eq(stockCountLinesTable.countId, id), eq(stockCountLinesTable.itemId, l.itemId)));
      }
    });
    res.json(await loadCount(id));
  }),
);

router.post(
  "/counts/:id/:action",
  handle(async (req, res) => {
    const a = auth(req);
    const id = idParam(req);
    const action = req.params["action"];
    const c = await loadCount(id);
    await locationForAction(a, c.locationId);
    if (action === "submit") {
      requireCapability(a, "countsEnter");
      if (c.status !== "open") throw conflict("Already submitted");
      if (c.lines.some((l) => l.counted == null)) throw badRequest("Count every line first (enter 0 for none)");
      await db.update(stockCountsTable).set({ status: "submitted", submittedBy: a.acpUserId }).where(eq(stockCountsTable.id, id));
    } else if (action === "approve") {
      requireCapability(a, "countsApprove");
      if (c.status !== "submitted" && !(c.status === "open" && c.lines.every((l) => l.counted != null))) {
        throw conflict("Submit the count before approving it");
      }
      await db.transaction(async (tx) => {
        // Set stock to what was counted (relative to on-hand now, so movements during the count aren't lost twice).
        const now = await onHandMap(tx, c.locationId, c.lines.map((l) => l.itemId));
        await postMovements(
          tx,
          c.lines
            .filter((l) => l.counted != null)
            .map((l) => ({
              itemId: l.itemId,
              locationId: c.locationId,
              qty: round3((l.counted as number) - (now.get(l.itemId) ?? 0)),
              type: "count" as const,
              referenceType: "count",
              referenceId: id,
              reason: `Count #${c.number}`,
              meta: { expected: l.expected, counted: l.counted },
            })),
          { actorId: a.acpUserId, allowNegative: true },
        );
        await tx.update(stockCountsTable).set({ status: "approved", approvedBy: a.acpUserId, approvedAt: new Date() }).where(eq(stockCountsTable.id, id));
      });
    } else if (action === "cancel") {
      requireCapability(a, "countsEnter");
      if (c.status === "approved") throw conflict("Approved counts can't be cancelled");
      await db.update(stockCountsTable).set({ status: "cancelled" }).where(eq(stockCountsTable.id, id));
    } else {
      throw notFound();
    }
    await recordAudit(req, action, "stock_count", id, { before: { status: c.status } });
    res.json(await loadCount(id));
  }),
);

export default router;
