/**
 * The ledger service: the only code that changes stock.
 *
 * Every change is a row in stock_movements (append-only). In the same
 * transaction, stock_levels.on_hand and, for items with expiry dates,
 * stock_lots are updated, so on-hand always equals the sum of movements.
 *
 * Outbound stock of expiry-tracked items is taken first-expiring-first-out
 * (FEFO) unless a lot is named.
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import {
  itemsTable,
  stockLevelsTable,
  stockLotsTable,
  stockMovementsTable,
  tenantsTable,
  type MovementType,
  type StockMovement,
  type Tx,
} from "@workspace/db";
import { conflict } from "./http";

export interface MovementInput {
  itemId: string;
  locationId: string;
  /** Signed change in base units: + in, - out. */
  qty: number;
  type: MovementType;
  reason?: string | null;
  unitCost?: number | null;
  referenceType?: string | null;
  referenceId?: string | null;
  /** For stock coming in: the lot it belongs to. */
  lot?: { lotCode?: string | null; expiresOn?: string | null } | null;
  /** For stock going out: take it from this lot instead of FEFO. */
  lotId?: string | null;
  source?: string;
  meta?: Record<string, unknown> | null;
}

export const round3 = (n: number) => Math.round(n * 1000) / 1000;
const EPS = 0.0005;

export interface PostOptions {
  actorId: string | null;
  /** Overrides the company setting (e.g. counts may always set stock to what was counted). */
  allowNegative?: boolean;
  /** Names for clearer "not enough stock" messages. */
  describe?: (itemId: string, locationId: string) => string;
}

interface LotTake {
  lotId: string | null;
  qty: number; // positive amount taken
}

/** Split an outbound quantity across lots, earliest expiry first. Pure, for testing. */
export function planFefo(
  lots: Array<{ id: string; qty: number; expiresOn: string | null; createdAt: Date }>,
  needed: number,
): LotTake[] {
  const ordered = [...lots]
    .filter((l) => l.qty > EPS)
    .sort((a, b) => {
      if (a.expiresOn && b.expiresOn && a.expiresOn !== b.expiresOn) return a.expiresOn < b.expiresOn ? -1 : 1;
      if (a.expiresOn && !b.expiresOn) return -1;
      if (!a.expiresOn && b.expiresOn) return 1;
      return a.createdAt.getTime() - b.createdAt.getTime();
    });
  const takes: LotTake[] = [];
  let remaining = round3(needed);
  for (const lot of ordered) {
    if (remaining <= EPS) break;
    const take = round3(Math.min(lot.qty, remaining));
    takes.push({ lotId: lot.id, qty: take });
    remaining = round3(remaining - take);
  }
  if (remaining > EPS) takes.push({ lotId: null, qty: remaining });
  return takes;
}

async function lockLevel(tx: Tx, itemId: string, locationId: string) {
  await tx.insert(stockLevelsTable).values({ itemId, locationId, onHand: 0 }).onConflictDoNothing();
  const [level] = await tx
    .select()
    .from(stockLevelsTable)
    .where(and(eq(stockLevelsTable.itemId, itemId), eq(stockLevelsTable.locationId, locationId)))
    .for("update")
    .limit(1);
  if (!level) throw new Error("stock level row missing after insert");
  return level;
}

/** Post movements atomically (call inside a transaction). Returns the ledger rows written. */
export async function postMovements(tx: Tx, inputs: MovementInput[], opts: PostOptions): Promise<StockMovement[]> {
  if (inputs.length === 0) return [];
  const itemIds = [...new Set(inputs.map((m) => m.itemId))];
  const items = await tx
    .select({ id: itemsTable.id, trackExpiry: itemsTable.trackExpiry, name: itemsTable.name })
    .from(itemsTable)
    .where(inArray(itemsTable.id, itemIds));
  const itemMap = new Map(items.map((i) => [i.id, i]));
  if (itemMap.size !== itemIds.length) throw conflict("An item in this request doesn't exist");

  const [tenant] = await tx.select({ settings: tenantsTable.settings }).from(tenantsTable).limit(1);
  const allowNegative = opts.allowNegative ?? Boolean(tenant?.settings?.allowNegativeStock);

  // Lock levels in a stable order to avoid deadlocks between concurrent requests.
  const ordered = [...inputs].sort((a, b) =>
    a.itemId === b.itemId ? a.locationId.localeCompare(b.locationId) : a.itemId.localeCompare(b.itemId),
  );

  const written: StockMovement[] = [];
  for (const m of ordered) {
    const qty = round3(m.qty);
    if (Math.abs(qty) < EPS) continue;
    const item = itemMap.get(m.itemId)!;
    const level = await lockLevel(tx, m.itemId, m.locationId);
    const newOnHand = round3(level.onHand + qty);
    if (qty < 0 && !allowNegative && newOnHand < -EPS) {
      const what = opts.describe?.(m.itemId, m.locationId) ?? item.name;
      throw conflict(`Not enough ${what}: ${level.onHand} on hand, ${-qty} needed`);
    }

    // Work out which lot(s) the movement touches.
    let parts: Array<{ lotId: string | null; qty: number }> = [{ lotId: null, qty }];
    if (item.trackExpiry) {
      if (qty > 0) {
        const lotCode = m.lot?.lotCode ?? "";
        const expiresOn = m.lot?.expiresOn ?? null;
        await tx
          .insert(stockLotsTable)
          .values({ itemId: m.itemId, locationId: m.locationId, lotCode, expiresOn, qty: 0 })
          .onConflictDoNothing();
        const [lot] = await tx
          .select()
          .from(stockLotsTable)
          .where(
            and(
              eq(stockLotsTable.itemId, m.itemId),
              eq(stockLotsTable.locationId, m.locationId),
              eq(stockLotsTable.lotCode, lotCode),
              expiresOn === null ? sql`${stockLotsTable.expiresOn} IS NULL` : eq(stockLotsTable.expiresOn, expiresOn),
            ),
          )
          .for("update")
          .limit(1);
        await tx
          .update(stockLotsTable)
          .set({ qty: sql`${stockLotsTable.qty} + ${qty}` })
          .where(eq(stockLotsTable.id, lot!.id));
        parts = [{ lotId: lot!.id, qty }];
      } else {
        const lots = await tx
          .select()
          .from(stockLotsTable)
          .where(
            and(
              eq(stockLotsTable.itemId, m.itemId),
              eq(stockLotsTable.locationId, m.locationId),
              m.lotId ? eq(stockLotsTable.id, m.lotId) : sql`true`,
            ),
          )
          .orderBy(asc(stockLotsTable.expiresOn))
          .for("update");
        const takes = planFefo(lots, -qty);
        parts = takes.map((t) => ({ lotId: t.lotId, qty: -t.qty }));
        for (const t of takes) {
          if (t.lotId) {
            await tx
              .update(stockLotsTable)
              .set({ qty: sql`${stockLotsTable.qty} - ${t.qty}` })
              .where(eq(stockLotsTable.id, t.lotId));
          }
        }
      }
    }

    for (const part of parts) {
      const [row] = await tx
        .insert(stockMovementsTable)
        .values({
          itemId: m.itemId,
          locationId: m.locationId,
          lotId: part.lotId,
          qty: part.qty,
          type: m.type,
          reason: m.reason ?? null,
          unitCost: m.unitCost ?? null,
          referenceType: m.referenceType ?? null,
          referenceId: m.referenceId ?? null,
          source: m.source ?? "web",
          actorId: opts.actorId,
          meta: m.meta ?? null,
        })
        .returning();
      written.push(row!);
    }
    await tx
      .update(stockLevelsTable)
      .set({ onHand: newOnHand, updatedAt: new Date() })
      .where(eq(stockLevelsTable.id, level.id));

    if (m.type === "receive" && m.unitCost != null && m.unitCost > 0) {
      await tx.update(itemsTable).set({ unitCost: m.unitCost }).where(eq(itemsTable.id, m.itemId));
    }
  }
  return written;
}

/** On-hand quantities for (item, location) pairs, read inside the transaction. */
export async function onHandMap(tx: Tx, locationId: string, itemIds: string[]): Promise<Map<string, number>> {
  if (itemIds.length === 0) return new Map();
  const rows = await tx
    .select({ itemId: stockLevelsTable.itemId, onHand: stockLevelsTable.onHand })
    .from(stockLevelsTable)
    .where(and(eq(stockLevelsTable.locationId, locationId), inArray(stockLevelsTable.itemId, itemIds)));
  return new Map(rows.map((r) => [r.itemId, r.onHand]));
}

/** Next document number (PO, transfer, count) for the current company. Call inside a transaction. */
export async function nextNumber(tx: Tx, table: "purchase_orders" | "transfers" | "stock_counts"): Promise<number> {
  // Serialise numbering per company and document type for the rest of the transaction.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(current_setting('aibas.tenant_id', true) || ${table}))`);
  const result = await tx.execute<{ next: number }>(
    sql`SELECT COALESCE(MAX(number), 0) + 1 AS next FROM ${sql.identifier(table)}`,
  );
  return Number(result.rows[0]?.next ?? 1);
}
