/**
 * Builds the AI suggestions for the active company from its own data:
 *  - reorder: per supplier + storeroom, sized to last until the delivery after next
 *    (timed to the next supply run when there is one), plus the storm buffer
 *  - transfer: stock spare at another property, moved before anything is bought
 *  - expiry: lots that will expire soon
 *  - anomaly: waste spikes and unusual count differences
 * All numbers are computed here (no language model), so they can be checked.
 */
import { and, asc, eq, gt, gte, inArray, isNotNull, lte, sql } from "drizzle-orm";
import {
  aiSuggestionsTable,
  eventsTable,
  itemPacksTable,
  itemsTable,
  locationsTable,
  occupancyTable,
  propertiesTable,
  purchaseOrderLinesTable,
  purchaseOrdersTable,
  stockLevelsTable,
  stockLotsTable,
  stockMovementsTable,
  suppliersTable,
  supplyRunsTable,
  tenantsTable,
  type Tx,
} from "@workspace/db";
import {
  addDays,
  daysBetween,
  eventFactorFor,
  isUnusualVariance,
  isWasteSpike,
  occupancyFactorFor,
  reorderSuggestion,
  transferAmount,
  usageStats,
  type DailyUsage,
} from "./forecast";
import { round3 } from "./ledger";

export function todayIn(timezone: string, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

const fmt = (n: number) => (Math.round(n * 10) / 10).toLocaleString("en-US");
/** Quantity for display: whole numbers for things you count, one decimal for weights and volumes. */
const MEASURED = /^(kg|g|l|ml|lb|oz|gal)$/i;
const fmtQ = (n: number, unit: string) => (MEASURED.test(unit) ? fmt(n) : Math.floor(n + 1e-9).toLocaleString("en-US"));
/** "Thu, Jan 7" from YYYY-MM-DD. */
export const fmtDay = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const key = (itemId: string, locationId: string) => `${itemId}|${locationId}`;

export interface ReorderLine {
  itemId: string;
  itemName: string;
  packId: string | null;
  packName: string | null;
  packSize: number;
  qty: number; // packs (or base units when no pack)
  qtyBase: number;
  unitCost: number; // per pack
  reason: string;
}

export interface ReorderPayload {
  supplierId: string;
  supplierName: string;
  deliverToLocationId: string;
  locationName: string;
  propertyName: string;
  supplyRunId: string | null;
  expectedOn: string | null;
  lines: ReorderLine[];
  total: number;
}

export interface TransferPayload {
  fromLocationId: string;
  toLocationId: string;
  lines: Array<{ itemId: string; itemName: string; qty: number; baseUnit: string; reason?: string }>;
}

interface Suggestion {
  type: "reorder" | "transfer" | "expiry" | "anomaly";
  title: string;
  reasoning: string;
  payload: unknown;
  propertyId: string | null;
}

/** Recompute and replace the open suggestions. Returns how many of each type were made. */
export async function refreshSuggestions(tx: Tx, now = new Date()) {
  const [tenant] = await tx.select().from(tenantsTable).limit(1);
  if (!tenant) throw new Error("No company in scope");
  const settings = tenant.settings ?? {};
  const today = todayIn(tenant.timezone, now);
  const bufferDays = settings.stormBufferEnabled === false ? 0 : (settings.stormBufferDays ?? 0);
  const expiryDays = settings.expiryWarningDays ?? 14;
  const historyFrom = addDays(today, -7 * 12);
  const moneyFmt = new Intl.NumberFormat("en-US", { style: "currency", currency: tenant.currency || "PHP", maximumFractionDigits: 0 });
  const money = (n: number) => (n < 0 ? `-${moneyFmt.format(-n)}` : moneyFmt.format(n));

  // ---- Load what we need ----
  const levels = await tx
    .select({
      itemId: stockLevelsTable.itemId,
      locationId: stockLevelsTable.locationId,
      onHand: stockLevelsTable.onHand,
      parLevel: stockLevelsTable.parLevel,
      reorderPoint: stockLevelsTable.reorderPoint,
      itemName: itemsTable.name,
      baseUnit: itemsTable.baseUnit,
      unitCost: itemsTable.unitCost,
      supplierId: itemsTable.defaultSupplierId,
      locationName: locationsTable.name,
      locationKind: locationsTable.kind,
      propertyId: locationsTable.propertyId,
      propertyName: propertiesTable.name,
    })
    .from(stockLevelsTable)
    .innerJoin(itemsTable, eq(itemsTable.id, stockLevelsTable.itemId))
    .innerJoin(locationsTable, eq(locationsTable.id, stockLevelsTable.locationId))
    .innerJoin(propertiesTable, eq(propertiesTable.id, locationsTable.propertyId))
    .where(and(eq(itemsTable.active, true), eq(locationsTable.active, true)));

  const usageRows = await tx
    .select({
      itemId: stockMovementsTable.itemId,
      locationId: stockMovementsTable.locationId,
      type: stockMovementsTable.type,
      day: sql<string>`to_char((${stockMovementsTable.createdAt} AT TIME ZONE ${tenant.timezone})::date, 'YYYY-MM-DD')`,
      qty: sql<number>`SUM(-${stockMovementsTable.qty})`,
    })
    .from(stockMovementsTable)
    .where(and(inArray(stockMovementsTable.type, ["issue", "waste"]), gte(stockMovementsTable.createdAt, sql`${historyFrom}::date - interval '1 day'`)))
    .groupBy(stockMovementsTable.itemId, stockMovementsTable.locationId, stockMovementsTable.type, sql`4`);
  const usage = new Map<string, DailyUsage[]>();
  const waste = new Map<string, DailyUsage[]>();
  for (const r of usageRows) {
    const k = key(r.itemId, r.locationId);
    const list = usage.get(k) ?? [];
    list.push({ day: r.day, qty: Number(r.qty) });
    usage.set(k, list);
    if (r.type === "waste") {
      const w = waste.get(k) ?? [];
      w.push({ day: r.day, qty: Number(r.qty) });
      waste.set(k, w);
    }
  }

  const onOrderRows = await tx
    .select({
      itemId: purchaseOrderLinesTable.itemId,
      locationId: purchaseOrdersTable.deliverToLocationId,
      qty: sql<number>`SUM(GREATEST(${purchaseOrderLinesTable.qty} * ${purchaseOrderLinesTable.unitSize} - ${purchaseOrderLinesTable.qtyReceived}, 0))`,
    })
    .from(purchaseOrderLinesTable)
    .innerJoin(purchaseOrdersTable, eq(purchaseOrdersTable.id, purchaseOrderLinesTable.purchaseOrderId))
    .where(inArray(purchaseOrdersTable.status, ["draft", "pending_approval", "approved", "sent", "partially_received"]))
    .groupBy(purchaseOrderLinesTable.itemId, purchaseOrdersTable.deliverToLocationId);
  const onOrder = new Map(onOrderRows.map((r) => [key(r.itemId, r.locationId), Number(r.qty)]));

  const packs = await tx.select().from(itemPacksTable).orderBy(asc(itemPacksTable.qtyInBaseUnits));
  const largestPack = new Map<string, (typeof packs)[number]>();
  for (const p of packs) largestPack.set(p.itemId, p); // ascending, so the last one wins

  const suppliers = new Map((await tx.select().from(suppliersTable)).map((s) => [s.id, s]));
  const runs = await tx.select().from(supplyRunsTable).where(gte(supplyRunsTable.departsOn, today)).orderBy(asc(supplyRunsTable.arrivesOn)).limit(2);
  const events = await tx.select().from(eventsTable).where(gte(eventsTable.endsOn, today));
  const occupancy = await tx.select().from(occupancyTable).where(gte(occupancyTable.day, addDays(today, -60)));

  const ctxFor = (propertyId: string) => ({
    eventFactor: eventFactorFor(events.filter((e) => e.propertyId === propertyId)),
    occupancyFactor: occupancyFactorFor(occupancy.filter((o) => o.propertyId === propertyId), today),
  });

  // Delivery timing: next supply run if there is one, otherwise the supplier's lead time.
  const nextRun = runs[0] ?? null;
  const runAfter = runs[1] ?? null;
  const timing = (supplierId: string | null) => {
    if (nextRun) {
      const leadDays = Math.max(1, daysBetween(today, nextRun.arrivesOn));
      const coverDays = runAfter ? Math.max(1, daysBetween(nextRun.arrivesOn, runAfter.arrivesOn)) : 7;
      return { leadDays, coverDays, runId: nextRun.id, expectedOn: nextRun.arrivesOn, label: `${nextRun.name} arrives ${fmtDay(nextRun.arrivesOn)}` };
    }
    const lead = (supplierId && suppliers.get(supplierId)?.leadTimeDays) || 3;
    return { leadDays: lead, coverDays: 7, runId: null, expectedOn: addDays(today, lead), label: `delivery arrives (${lead}-day lead time)` };
  };

  const statsFor = new Map<string, ReturnType<typeof usageStats>>();
  for (const l of levels) statsFor.set(key(l.itemId, l.locationId), usageStats(usage.get(key(l.itemId, l.locationId)) ?? [], today));

  const out: Suggestion[] = [];
  const spare = new Map(levels.map((l) => [key(l.itemId, l.locationId), l.parLevel == null ? 0 : Math.max(0, l.onHand - l.parLevel)]));
  const reorderGroups = new Map<string, ReorderPayload & { propertyId: string; reasons: string[] }>();
  const transferGroups = new Map<
    string,
    TransferPayload & { from: string; to: string; sameProperty: boolean; fromShort: string; toShort: string; propertyName: string; propertyId: string; reasons: string[] }
  >();

  for (const l of levels) {
    if (l.parLevel == null && l.reorderPoint == null) continue; // not planned here
    const k = key(l.itemId, l.locationId);
    const stats = statsFor.get(k)!;
    const t = timing(l.supplierId);
    const pack = largestPack.get(l.itemId);
    const ordered = onOrder.get(k) ?? 0;
    const r = reorderSuggestion({
      today,
      onHand: l.onHand,
      onOrder: ordered,
      parLevel: l.parLevel,
      reorderPoint: l.reorderPoint,
      packSize: pack?.qtyInBaseUnits ?? null,
      stats,
      leadDays: t.leadDays,
      coverDays: t.coverDays,
      bufferDays,
      ctx: ctxFor(l.propertyId),
    });
    const trigger = l.reorderPoint ?? l.parLevel ?? 0;
    const due = r.method === "par" ? l.onHand + ordered <= trigger : r.needed > 0;
    if (!due || r.needed <= 0) continue;

    // Move before you buy: take spare stock from other storerooms first.
    let stillNeeded = r.needed;
    const sources = levels
      .filter((o) => o.itemId === l.itemId && o.locationId !== l.locationId && (spare.get(key(o.itemId, o.locationId)) ?? 0) >= 1)
      .sort((a, b) => (spare.get(key(b.itemId, b.locationId)) ?? 0) - (spare.get(key(a.itemId, a.locationId)) ?? 0));
    for (const src of sources) {
      if (stillNeeded < 1) break;
      const avail = spare.get(key(src.itemId, src.locationId)) ?? 0;
      const amount = Math.min(
        Math.floor(stillNeeded),
        transferAmount({ onHand: l.onHand, parLevel: l.parLevel ?? l.onHand + r.needed, reorderPoint: l.reorderPoint }, { onHand: src.onHand, parLevel: src.parLevel }),
        Math.floor(avail),
      );
      if (amount < 1) continue;
      // A move has to be worth the trip: from a store or warehouse any amount helps,
      // from another outlet only when it covers a good part of the need.
      if (amount < (src.locationKind === "store" ? Math.max(1, r.needed * 0.1) : Math.max(2, r.needed * 0.25))) continue;
      spare.set(key(src.itemId, src.locationId), avail - amount);
      stillNeeded -= amount;
      const tk = `${src.locationId}|${l.locationId}`;
      const group =
        transferGroups.get(tk) ??
        {
          fromLocationId: src.locationId,
          toLocationId: l.locationId,
          lines: [],
          from: `${src.propertyName} · ${src.locationName}`,
          to: `${l.propertyName} · ${l.locationName}`,
          sameProperty: src.propertyId === l.propertyId,
          fromShort: src.propertyId === l.propertyId ? src.locationName : src.propertyName,
          toShort: src.propertyId === l.propertyId ? l.locationName : l.propertyName,
          propertyName: l.propertyName,
          propertyId: l.propertyId,
          reasons: [],
        };
      const reason = `${fmt(l.onHand)} on hand at ${l.locationName}, needs about ${fmt(r.needed)} more before the ${t.label}; ${src.locationName} has ${fmt(avail)} spare above its par of ${fmt(src.parLevel ?? 0)}`;
      group.lines.push({ itemId: l.itemId, itemName: l.itemName, qty: amount, baseUnit: l.baseUnit, reason });
      group.reasons.push(`${l.itemName}: ${reason}.`);
      transferGroups.set(tk, group);
    }
    if (stillNeeded < 0.0005) continue;

    const packSize = pack?.qtyInBaseUnits ?? 1;
    const qtyBase = Math.ceil(stillNeeded / packSize - 1e-9) * packSize;
    const packsToOrder = round3(qtyBase / packSize);
    const supplierId = l.supplierId;
    if (!supplierId) {
      out.push({
        type: "anomaly",
        title: `${l.itemName} needs reordering but has no supplier`,
        reasoning: `${l.propertyName} · ${l.locationName} needs about ${fmt(stillNeeded)} ${l.baseUnit}. Set a default supplier on the item so it can be added to a purchase order.`,
        payload: { kind: "no_supplier", itemId: l.itemId, locationId: l.locationId },
        propertyId: l.propertyId,
      });
      continue;
    }
    const supplier = suppliers.get(supplierId);
    const gk = `${supplierId}|${l.locationId}`;
    const group =
      reorderGroups.get(gk) ??
      {
        supplierId,
        supplierName: supplier?.name ?? "Supplier",
        deliverToLocationId: l.locationId,
        locationName: l.locationName,
        propertyName: l.propertyName,
        propertyId: l.propertyId,
        supplyRunId: t.runId,
        expectedOn: t.expectedOn,
        lines: [],
        total: 0,
        reasons: [],
      };
    const usageText =
      r.method === "forecast"
        ? `uses about ${fmt(stats.avgDaily)}/day; ${fmt(l.onHand)} on hand${ordered ? `, ${fmt(ordered)} already on order` : ""}; expected ${fmt(Math.max(0, r.projectedAtArrival))} left when the ${t.label}${r.runsOutBeforeArrival ? " (runs out before then)" : ""}; order covers ${t.coverDays} days${bufferDays ? ` + ${bufferDays} storm-buffer days` : ""}`
        : `not enough history yet, so topping up to par ${fmt(l.parLevel ?? 0)} (${fmt(l.onHand)} on hand${ordered ? `, ${fmt(ordered)} on order` : ""})`;
    group.lines.push({
      itemId: l.itemId,
      itemName: l.itemName,
      packId: pack?.id ?? null,
      packName: pack?.name ?? null,
      packSize,
      qty: packsToOrder,
      qtyBase,
      unitCost: Math.round(l.unitCost * packSize * 10000) / 10000,
      reason: usageText,
    });
    group.total = Math.round((group.total + packsToOrder * l.unitCost * packSize) * 100) / 100;
    reorderGroups.set(gk, group);
  }

  for (const g of transferGroups.values()) {
    const payload: TransferPayload = { fromLocationId: g.fromLocationId, toLocationId: g.toLocationId, lines: g.lines };
    const what = g.lines.length === 1 ? `${fmt(g.lines[0]!.qty)} ${g.lines[0]!.baseUnit} ${g.lines[0]!.itemName}` : `${g.lines.length} items`;
    out.push({
      type: "transfer",
      title: `Move ${what} from ${g.fromShort} to ${g.toShort}${g.sameProperty ? ` (${g.propertyName})` : ""}`,
      reasoning: `${g.reasons.join(" ")} Moving it saves buying and shipping it.`,
      payload,
      propertyId: g.propertyId,
    });
  }

  for (const g of reorderGroups.values()) {
    const { propertyId, reasons: _r, ...payload } = g;
    out.push({
      type: "reorder",
      title: `Order ${g.lines.length} item${g.lines.length === 1 ? "" : "s"} from ${g.supplierName} for ${g.propertyName} · ${g.locationName}`,
      reasoning: g.lines.map((l) => `${l.itemName}: ${l.reason}.`).join(" "),
      payload,
      propertyId,
    });
  }

  // ---- Expiry ----
  const soon = addDays(today, expiryDays);
  const lots = await tx
    .select({
      itemId: stockLotsTable.itemId,
      itemName: itemsTable.name,
      baseUnit: itemsTable.baseUnit,
      unitCost: itemsTable.unitCost,
      locationId: stockLotsTable.locationId,
      locationName: locationsTable.name,
      propertyId: locationsTable.propertyId,
      propertyName: propertiesTable.name,
      lotCode: stockLotsTable.lotCode,
      expiresOn: stockLotsTable.expiresOn,
      qty: stockLotsTable.qty,
    })
    .from(stockLotsTable)
    .innerJoin(itemsTable, eq(itemsTable.id, stockLotsTable.itemId))
    .innerJoin(locationsTable, eq(locationsTable.id, stockLotsTable.locationId))
    .innerJoin(propertiesTable, eq(propertiesTable.id, locationsTable.propertyId))
    .where(and(gt(stockLotsTable.qty, 0), isNotNull(stockLotsTable.expiresOn), lte(stockLotsTable.expiresOn, soon)))
    .orderBy(asc(stockLotsTable.expiresOn));
  for (const lot of lots) {
    const k = key(lot.itemId, lot.locationId);
    const stats = statsFor.get(k);
    const daysLeft = daysBetween(today, lot.expiresOn!);
    const willUse = (stats?.avgDaily ?? 0) * Math.max(0, daysLeft);
    const atRisk = Math.max(0, lot.qty - willUse);
    const expired = daysLeft < 0;
    if (!expired && (MEASURED.test(lot.baseUnit) ? atRisk < 0.5 : atRisk < 1)) continue; // normal usage will use it up in time
    const elsewhere = levels
      .filter((o) => o.itemId === lot.itemId && o.locationId !== lot.locationId && (statsFor.get(key(o.itemId, o.locationId))?.avgDaily ?? 0) > (stats?.avgDaily ?? 0))
      .sort((a, b) => (statsFor.get(key(b.itemId, b.locationId))?.avgDaily ?? 0) - (statsFor.get(key(a.itemId, a.locationId))?.avgDaily ?? 0))[0];
    out.push({
      type: "expiry",
      title: expired
        ? `${fmtQ(lot.qty, lot.baseUnit)} ${lot.baseUnit} ${lot.itemName} expired on ${fmtDay(lot.expiresOn!)} (${lot.propertyName})`
        : `${fmtQ(atRisk, lot.baseUnit)} ${lot.baseUnit} ${lot.itemName} may expire unused by ${fmtDay(lot.expiresOn!)} (${lot.propertyName})`,
      reasoning: expired
        ? `Lot ${lot.lotCode ?? "(no code)"} at ${lot.locationName} is past its date. Record it as waste if it can't be used.`
        : `${fmt(lot.qty)} on hand in lot ${lot.lotCode ?? "(no code)"}, ${daysLeft} days left, and ${lot.locationName} uses about ${fmt(stats?.avgDaily ?? 0)}/day.` +
          (elsewhere ? ` ${elsewhere.propertyName} · ${elsewhere.locationName} uses it faster (about ${fmt(statsFor.get(key(elsewhere.itemId, elsewhere.locationId))?.avgDaily ?? 0)}/day): consider moving it there.` : " Consider using it in a special or moving it."),
      payload: {
        itemId: lot.itemId,
        locationId: lot.locationId,
        lotCode: lot.lotCode,
        expiresOn: lot.expiresOn,
        qty: lot.qty,
        atRisk: expired ? lot.qty : round3(atRisk),
        value: Math.round((expired ? lot.qty : atRisk) * lot.unitCost * 100) / 100,
        moveTo: elsewhere ? { locationId: elsewhere.locationId, name: `${elsewhere.propertyName} · ${elsewhere.locationName}` } : null,
      },
      propertyId: lot.propertyId,
    });
  }

  // ---- Anomalies: waste spikes ----
  const weekStart = addDays(today, -6);
  for (const l of levels) {
    const w = waste.get(key(l.itemId, l.locationId));
    if (!w?.length) continue;
    const last = w.filter((d) => d.day >= weekStart).reduce((a, d) => a + d.qty, 0);
    const prior = [1, 2, 3, 4].map((n) => {
      const from = addDays(weekStart, -7 * n);
      const to = addDays(from, 6);
      return w.filter((d) => d.day >= from && d.day <= to).reduce((a, d) => a + d.qty, 0);
    });
    if (!isWasteSpike(last, prior)) continue;
    const avg = prior.reduce((a, b) => a + b, 0) / prior.length;
    out.push({
      type: "anomaly",
      title: `Waste of ${l.itemName} is up at ${l.propertyName} · ${l.locationName}`,
      reasoning: `${fmt(last)} ${l.baseUnit} wasted in the last 7 days, against about ${fmt(avg)} a week over the 4 weeks before (worth about ${money(last * l.unitCost)}). Check storage, prep amounts or dates.`,
      payload: { kind: "waste_spike", itemId: l.itemId, locationId: l.locationId, lastWeek: last, priorWeeks: prior },
      propertyId: l.propertyId,
    });
  }

  // ---- Anomalies: unusual count differences in the last 30 days ----
  const counts = await tx
    .select({
      itemId: stockMovementsTable.itemId,
      locationId: stockMovementsTable.locationId,
      qty: stockMovementsTable.qty,
      meta: stockMovementsTable.meta,
      createdAt: stockMovementsTable.createdAt,
    })
    .from(stockMovementsTable)
    .where(and(eq(stockMovementsTable.type, "count"), gte(stockMovementsTable.createdAt, sql`now() - interval '30 days'`)));
  const levelByKey = new Map(levels.map((l) => [key(l.itemId, l.locationId), l]));
  for (const c of counts) {
    const l = levelByKey.get(key(c.itemId, c.locationId));
    const meta = (c.meta ?? {}) as { expected?: number; counted?: number };
    if (!l || meta.expected == null || meta.counted == null) continue;
    const avgDaily = statsFor.get(key(c.itemId, c.locationId))?.avgDaily ?? 0;
    if (!isUnusualVariance(meta.expected, meta.counted, avgDaily)) continue;
    const diff = meta.counted - meta.expected;
    out.push({
      type: "anomaly",
      title: `Count difference on ${l.itemName} at ${l.propertyName} · ${l.locationName}`,
      reasoning: `Expected ${fmt(meta.expected)}, counted ${fmt(meta.counted)} (${diff > 0 ? "+" : ""}${fmt(diff)} ${l.baseUnit}, worth about ${money(diff * l.unitCost)}). That is more than 3 days of normal use. Check for unrecorded issues, transfers or receipts.`,
      payload: { kind: "count_variance", itemId: c.itemId, locationId: c.locationId, expected: meta.expected, counted: meta.counted },
      propertyId: l.propertyId,
    });
  }

  // ---- Replace open suggestions ----
  await tx.delete(aiSuggestionsTable).where(eq(aiSuggestionsTable.status, "open"));
  if (out.length) await tx.insert(aiSuggestionsTable).values(out);
  const summary = { reorder: 0, transfer: 0, expiry: 0, anomaly: 0 };
  for (const s of out) summary[s.type]++;
  return { today, ...summary };
}
