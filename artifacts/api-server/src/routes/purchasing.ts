/**
 * Purchase orders (draft → approval → sent → received) and receiving
 * (against a PO or ad hoc). Receiving posts `receive` movements through the ledger.
 */
import { Router, type IRouter } from "express";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { PurchaseOrderInput, ReceiptInput } from "@workspace/api-zod";
import {
  db,
  itemPacksTable,
  itemsTable,
  locationsTable,
  propertiesTable,
  purchaseOrderLinesTable,
  purchaseOrdersTable,
  receiptLinesTable,
  receiptsTable,
  suppliersTable,
  tenantsTable,
  type PoStatus,
  type Tx,
} from "@workspace/db";
import { auth, requireCompany, type Auth } from "../lib/auth";
import { allowedLocationIds, can, locationForAction, requireCapability } from "../lib/permissions";
import { nextNumber, postMovements, round3 } from "../lib/ledger";
import { recordAudit } from "../lib/audit";
import { badRequest, conflict, forbidden, handle, idParam, notFound, parse } from "../lib/http";

const router: IRouter = Router();
router.use(["/purchase-orders", "/receipts"], requireCompany);

async function locationScope(a: Auth) {
  const ids = await allowedLocationIds(a);
  return ids;
}

async function loadPo(id: string) {
  const [po] = await db
    .select({
      po: purchaseOrdersTable,
      supplierName: suppliersTable.name,
      supplierEmail: suppliersTable.email,
      locationName: locationsTable.name,
      propertyId: locationsTable.propertyId,
      propertyName: propertiesTable.name,
    })
    .from(purchaseOrdersTable)
    .innerJoin(suppliersTable, eq(suppliersTable.id, purchaseOrdersTable.supplierId))
    .innerJoin(locationsTable, eq(locationsTable.id, purchaseOrdersTable.deliverToLocationId))
    .innerJoin(propertiesTable, eq(propertiesTable.id, locationsTable.propertyId))
    .where(eq(purchaseOrdersTable.id, id))
    .limit(1);
  if (!po) throw notFound("Purchase order not found");
  const lines = await db
    .select({
      id: purchaseOrderLinesTable.id,
      itemId: purchaseOrderLinesTable.itemId,
      itemName: itemsTable.name,
      sku: itemsTable.sku,
      baseUnit: itemsTable.baseUnit,
      trackExpiry: itemsTable.trackExpiry,
      packId: purchaseOrderLinesTable.packId,
      packName: itemPacksTable.name,
      qty: purchaseOrderLinesTable.qty,
      unitSize: purchaseOrderLinesTable.unitSize,
      unitCost: purchaseOrderLinesTable.unitCost,
      qtyReceived: purchaseOrderLinesTable.qtyReceived,
    })
    .from(purchaseOrderLinesTable)
    .innerJoin(itemsTable, eq(itemsTable.id, purchaseOrderLinesTable.itemId))
    .leftJoin(itemPacksTable, eq(itemPacksTable.id, purchaseOrderLinesTable.packId))
    .where(eq(purchaseOrderLinesTable.purchaseOrderId, id))
    .orderBy(asc(itemsTable.name));
  return {
    ...po.po,
    supplierName: po.supplierName,
    supplierEmail: po.supplierEmail,
    locationName: po.locationName,
    propertyId: po.propertyId,
    propertyName: po.propertyName,
    lines: lines.map((l) => ({ ...l, qtyBase: round3(l.qty * l.unitSize), lineTotal: Math.round(l.qty * l.unitCost * 100) / 100 })),
  };
}

/** Build PO lines with pack sizes and the order total. */
async function buildLines(tx: Tx, lines: Array<{ itemId: string; packId?: string | null; qty: number; unitCost: number }>) {
  const itemIds = [...new Set(lines.map((l) => l.itemId))];
  const items = await tx.select({ id: itemsTable.id }).from(itemsTable).where(inArray(itemsTable.id, itemIds));
  if (items.length !== itemIds.length) throw badRequest("An item doesn't exist");
  const packIds = lines.map((l) => l.packId).filter((p): p is string => Boolean(p));
  const packs = packIds.length ? await tx.select().from(itemPacksTable).where(inArray(itemPacksTable.id, packIds)) : [];
  const packMap = new Map(packs.map((p) => [p.id, p]));
  let total = 0;
  const rows = lines.map((l) => {
    const pack = l.packId ? packMap.get(l.packId) : undefined;
    if (l.packId && (!pack || pack.itemId !== l.itemId)) throw badRequest("A pack size doesn't match its item");
    total += l.qty * l.unitCost;
    return { itemId: l.itemId, packId: l.packId ?? null, qty: l.qty, unitSize: pack?.qtyInBaseUnits ?? 1, unitCost: l.unitCost };
  });
  return { rows, total: Math.round(total * 100) / 100 };
}

/** Create a draft purchase order (also used by AI reorder suggestions). */
export async function createPurchaseOrder(
  tx: Tx,
  a: Auth,
  input: { supplierId: string; deliverToLocationId: string; expectedOn?: string | null; supplyRunId?: string | null; notes?: string | null; lines: Array<{ itemId: string; packId?: string | null; qty: number; unitCost: number }> },
) {
  const [supplier] = await tx.select().from(suppliersTable).where(eq(suppliersTable.id, input.supplierId)).limit(1);
  if (!supplier) throw badRequest("Supplier not found");
  const { rows, total } = await buildLines(tx, input.lines);
  const number = await nextNumber(tx, "purchase_orders");
  const [po] = await tx
    .insert(purchaseOrdersTable)
    .values({
      number,
      supplierId: input.supplierId,
      deliverToLocationId: input.deliverToLocationId,
      expectedOn: input.expectedOn ?? null,
      supplyRunId: input.supplyRunId ?? null,
      notes: input.notes ?? null,
      total,
      createdBy: a.acpUserId,
    })
    .returning();
  await tx.insert(purchaseOrderLinesTable).values(rows.map((r) => ({ ...r, purchaseOrderId: po!.id })));
  return po!;
}

router.get(
  "/purchase-orders",
  handle(async (req, res) => {
    const ids = await locationScope(auth(req));
    const status = typeof req.query["status"] === "string" ? req.query["status"] : null;
    const rows = await db
      .select({
        id: purchaseOrdersTable.id,
        number: purchaseOrdersTable.number,
        status: purchaseOrdersTable.status,
        total: purchaseOrdersTable.total,
        expectedOn: purchaseOrdersTable.expectedOn,
        createdAt: purchaseOrdersTable.createdAt,
        supplierName: suppliersTable.name,
        locationName: locationsTable.name,
        propertyName: propertiesTable.name,
      })
      .from(purchaseOrdersTable)
      .innerJoin(suppliersTable, eq(suppliersTable.id, purchaseOrdersTable.supplierId))
      .innerJoin(locationsTable, eq(locationsTable.id, purchaseOrdersTable.deliverToLocationId))
      .innerJoin(propertiesTable, eq(propertiesTable.id, locationsTable.propertyId))
      .where(
        and(
          ids === null ? undefined : ids.length ? inArray(purchaseOrdersTable.deliverToLocationId, ids) : sql`false`,
          status ? eq(purchaseOrdersTable.status, status as PoStatus) : undefined,
        ),
      )
      .orderBy(desc(purchaseOrdersTable.createdAt))
      .limit(300);
    res.json(rows);
  }),
);

router.get(
  "/purchase-orders/:id",
  handle(async (req, res) => {
    const a = auth(req);
    const po = await loadPo(idParam(req));
    await locationForAction(a, po.deliverToLocationId).catch(() => {
      throw notFound("Purchase order not found");
    });
    res.json(po);
  }),
);

router.post(
  "/purchase-orders",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "purchaseOrders");
    const input = parse(PurchaseOrderInput, req.body);
    await locationForAction(a, input.deliverToLocationId);
    const po = await db.transaction(async (tx) => {
      const created = await createPurchaseOrder(tx, a, input);
      await recordAudit(req, "create", "purchase_order", created.id, { after: { number: created.number, total: created.total } }, tx);
      return created;
    });
    res.status(201).json(await loadPo(po.id));
  }),
);

/** Replace a draft's lines and details. */
router.put(
  "/purchase-orders/:id",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "purchaseOrders");
    const id = idParam(req);
    const input = parse(PurchaseOrderInput, req.body);
    const existing = await loadPo(id);
    if (existing.status !== "draft") throw conflict("Only drafts can be edited");
    await locationForAction(a, existing.deliverToLocationId);
    await locationForAction(a, input.deliverToLocationId);
    await db.transaction(async (tx) => {
      const { rows, total } = await buildLines(tx, input.lines);
      await tx
        .update(purchaseOrdersTable)
        .set({ supplierId: input.supplierId, deliverToLocationId: input.deliverToLocationId, expectedOn: input.expectedOn ?? null, notes: input.notes ?? null, total })
        .where(eq(purchaseOrdersTable.id, id));
      await tx.delete(purchaseOrderLinesTable).where(eq(purchaseOrderLinesTable.purchaseOrderId, id));
      await tx.insert(purchaseOrderLinesTable).values(rows.map((r) => ({ ...r, purchaseOrderId: id })));
      await recordAudit(req, "update", "purchase_order", id, { after: { total } }, tx);
    });
    res.json(await loadPo(id));
  }),
);

/** Move a PO along: submit, approve, send, cancel. */
router.post(
  "/purchase-orders/:id/:action",
  handle(async (req, res) => {
    const a = auth(req);
    const id = idParam(req);
    const action = req.params["action"];
    if (action !== "submit" && action !== "approve" && action !== "send" && action !== "cancel") throw notFound();
    const po = await loadPo(id);
    await locationForAction(a, po.deliverToLocationId);
    const [tenant] = await db.select({ settings: tenantsTable.settings }).from(tenantsTable).limit(1);
    const threshold = tenant?.settings?.poApprovalThreshold;
    let next: PoStatus;
    const patch: Partial<typeof purchaseOrdersTable.$inferInsert> = {};
    if (action === "submit") {
      requireCapability(a, "purchaseOrders");
      if (po.status !== "draft") throw conflict("Only drafts can be submitted");
      const needsApproval = threshold != null && po.total > threshold && !can(a.role, "approvePurchaseOrders");
      next = needsApproval ? "pending_approval" : "approved";
      if (!needsApproval) Object.assign(patch, { approvedBy: a.acpUserId, approvedAt: new Date() });
    } else if (action === "approve") {
      if (!can(a.role, "approvePurchaseOrders")) throw forbidden("Only owners and procurement can approve purchase orders");
      if (po.status !== "pending_approval" && po.status !== "draft") throw conflict("This order isn't waiting for approval");
      next = "approved";
      Object.assign(patch, { approvedBy: a.acpUserId, approvedAt: new Date() });
    } else if (action === "send") {
      requireCapability(a, "purchaseOrders");
      if (po.status !== "approved") throw conflict("Approve the order before sending it");
      next = "sent";
      patch.sentAt = new Date();
    } else {
      requireCapability(a, "purchaseOrders");
      if (!["draft", "pending_approval", "approved", "sent"].includes(po.status)) throw conflict("This order can't be cancelled");
      if (po.lines.some((l) => l.qtyReceived > 0)) throw conflict("Part of this order was received; it can't be cancelled");
      next = "cancelled";
    }
    await db.update(purchaseOrdersTable).set({ ...patch, status: next }).where(eq(purchaseOrdersTable.id, id));
    await recordAudit(req, action, "purchase_order", id, { before: { status: po.status }, after: { status: next } });
    res.json(await loadPo(id));
  }),
);

// ---------- Receiving ----------
router.get(
  "/receipts",
  handle(async (req, res) => {
    const ids = await locationScope(auth(req));
    const rows = await db
      .select({
        id: receiptsTable.id,
        createdAt: receiptsTable.createdAt,
        reference: receiptsTable.reference,
        hasVariance: receiptsTable.hasVariance,
        purchaseOrderId: receiptsTable.purchaseOrderId,
        poNumber: purchaseOrdersTable.number,
        supplierName: suppliersTable.name,
        locationName: locationsTable.name,
        propertyName: propertiesTable.name,
      })
      .from(receiptsTable)
      .innerJoin(locationsTable, eq(locationsTable.id, receiptsTable.locationId))
      .innerJoin(propertiesTable, eq(propertiesTable.id, locationsTable.propertyId))
      .leftJoin(purchaseOrdersTable, eq(purchaseOrdersTable.id, receiptsTable.purchaseOrderId))
      .leftJoin(suppliersTable, eq(suppliersTable.id, receiptsTable.supplierId))
      .where(ids === null ? undefined : ids.length ? inArray(receiptsTable.locationId, ids) : sql`false`)
      .orderBy(desc(receiptsTable.createdAt))
      .limit(200);
    res.json(rows);
  }),
);

router.post(
  "/receipts",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "receive");
    const input = parse(ReceiptInput, req.body);
    await locationForAction(a, input.locationId);
    const result = await db.transaction(async (tx) => {
      let po: Awaited<ReturnType<typeof loadPo>> | null = null;
      if (input.purchaseOrderId) {
        po = await loadPo(input.purchaseOrderId);
        if (!["approved", "sent", "partially_received"].includes(po.status)) throw conflict("This purchase order isn't open for receiving");
        if (po.deliverToLocationId !== input.locationId) throw badRequest("Receive this order at its delivery storeroom");
      }
      const poLines = new Map((po?.lines ?? []).map((l) => [l.id, l]));
      let variance = false;
      const lineRows = input.lines.map((l) => {
        const poLine = l.purchaseOrderLineId ? poLines.get(l.purchaseOrderLineId) : undefined;
        if (l.purchaseOrderLineId && !poLine) throw badRequest("A line doesn't belong to this purchase order");
        if (poLine && poLine.itemId !== l.itemId) throw badRequest("A line's item doesn't match the order");
        const expected = poLine ? round3(poLine.qtyBase - poLine.qtyReceived) : null;
        if (expected != null && Math.abs(l.qtyReceived + l.qtyDamaged - expected) > 0.0005) variance = true;
        if (l.qtyDamaged > 0) variance = true;
        // Cost per base unit: given, or from the PO line (pack price ÷ pack size).
        const unitCost = l.unitCost ?? (poLine ? round3(poLine.unitCost / (poLine.unitSize || 1)) : null);
        return { l, poLine, expected, unitCost };
      });
      if (po && input.lines.length < po.lines.filter((x) => x.qtyReceived < x.qtyBase).length) variance = true;

      const [receipt] = await tx
        .insert(receiptsTable)
        .values({
          purchaseOrderId: po?.id ?? null,
          locationId: input.locationId,
          supplierId: po?.supplierId ?? input.supplierId ?? null,
          reference: input.reference,
          notes: input.notes,
          hasVariance: variance ? 1 : 0,
          receivedBy: a.acpUserId,
        })
        .returning();
      await tx.insert(receiptLinesTable).values(
        lineRows.map(({ l, poLine, expected, unitCost }) => ({
          receiptId: receipt!.id,
          purchaseOrderLineId: poLine?.id ?? null,
          itemId: l.itemId,
          qtyExpected: expected,
          qtyReceived: l.qtyReceived,
          qtyDamaged: l.qtyDamaged,
          unitCost,
          lotCode: l.lotCode,
          expiresOn: l.expiresOn ?? null,
        })),
      );
      await postMovements(
        tx,
        lineRows
          .filter(({ l }) => l.qtyReceived > 0)
          .map(({ l, unitCost }) => ({
            itemId: l.itemId,
            locationId: input.locationId,
            qty: l.qtyReceived,
            type: "receive" as const,
            unitCost,
            lot: { lotCode: l.lotCode, expiresOn: l.expiresOn ?? null },
            referenceType: "receipt",
            referenceId: receipt!.id,
            reason: input.reference ? `Delivery ${input.reference}` : null,
          })),
        { actorId: a.acpUserId },
      );
      if (po) {
        for (const { l, poLine } of lineRows) {
          if (!poLine) continue;
          await tx
            .update(purchaseOrderLinesTable)
            .set({ qtyReceived: sql`${purchaseOrderLinesTable.qtyReceived} + ${l.qtyReceived + l.qtyDamaged}` })
            .where(eq(purchaseOrderLinesTable.id, poLine.id));
        }
        const remaining = await tx
          .select({ open: sql<number>`COUNT(*) FILTER (WHERE ${purchaseOrderLinesTable.qtyReceived} < ${purchaseOrderLinesTable.qty} * ${purchaseOrderLinesTable.unitSize} - 0.0005)` })
          .from(purchaseOrderLinesTable)
          .where(eq(purchaseOrderLinesTable.purchaseOrderId, po.id));
        const status: PoStatus = Number(remaining[0]?.open ?? 0) > 0 ? "partially_received" : "received";
        await tx.update(purchaseOrdersTable).set({ status }).where(eq(purchaseOrdersTable.id, po.id));
      }
      await recordAudit(req, "receive", "receipt", receipt!.id, { after: { purchaseOrder: po?.number ?? null, lines: input.lines.length, variance } }, tx);
      return { receipt: receipt!, variance };
    });
    res.status(201).json({ id: result.receipt.id, hasVariance: result.variance });
  }),
);

export default router;
