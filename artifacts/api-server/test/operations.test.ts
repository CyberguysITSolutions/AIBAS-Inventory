/** Day 2: purchase orders, receiving, transfers, counts, CSV import, dashboard, AI and the demo seed. */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client, TENANT_A, TENANT_B, platformProvision, resetDatabase, startServer } from "./helpers";

let base = "";
let close: () => Promise<void>;
const ids: Record<string, string> = {};
let owner: Client;
let pm: Client;
let keeper: Client;

async function onHand(c: Client, locationId: string, itemId: string) {
  const r = await c.get(`/stock?locationId=${locationId}`);
  const row = r.body.find((x: any) => x.itemId === itemId && x.locationId === locationId);
  return row ? Number(row.onHand) : 0;
}

before(async () => {
  await resetDatabase();
  ({ base, close } = await startServer());
  await platformProvision(base, { tenantId: TENANT_A, slug: "isla", name: "Isla Group" });
  await platformProvision(base, { tenantId: TENANT_B, slug: "other", name: "Other Co" });
  owner = await new Client(base).login("owner@a.test", TENANT_A, "owner");
  ids.hotel = (await owner.post("/properties", { name: "Hotel", type: "hotel" })).body.id;
  ids.golf = (await owner.post("/properties", { name: "Golf", type: "golf" })).body.id;
  ids.store = (await owner.post("/locations", { propertyId: ids.hotel, name: "Store", kind: "store" })).body.id;
  ids.bar = (await owner.post("/locations", { propertyId: ids.hotel, name: "Bar", kind: "bar" })).body.id;
  ids.shop = (await owner.post("/locations", { propertyId: ids.golf, name: "Pro shop", kind: "pro_shop" })).body.id;
  ids.supplier = (await owner.post("/suppliers", { name: "Cebu Bev", leadTimeDays: 3, email: "o@cebu.test" })).body.id;
  const water = await owner.post("/items", { sku: "W1", name: "Water", baseUnit: "bottle", unitCost: 12, trackExpiry: true, defaultSupplierId: ids.supplier, packs: [{ name: "Case 24", qtyInBaseUnits: 24 }] });
  ids.water = water.body.id;
  ids.case = ((await owner.get("/items")).body as any[]).find((i) => i.id === ids.water).packs[0].id;
  ids.balls = (await owner.post("/items", { sku: "G1", name: "Golf balls", baseUnit: "dozen", unitCost: 900, defaultSupplierId: ids.supplier })).body.id;

  pm = await new Client(base).login("pm@a.test", TENANT_A, "property_manager");
  keeper = await new Client(base).login("keeper@a.test", TENANT_A, "storekeeper");
  const users = (await owner.get("/users")).body as any[];
  for (const [email, props] of [["pm@a.test", [ids.hotel]], ["keeper@a.test", [ids.golf]]] as const) {
    const u = users.find((x) => x.email === email);
    assert.equal((await owner.patch(`/users/${u.id}`, { propertyIds: props })).status, 200);
  }
});
after(async () => close());

test("purchase order: draft → approve → send → receive in two parts, with damage", async () => {
  const po = await owner.post("/purchase-orders", { supplierId: ids.supplier, deliverToLocationId: ids.store, lines: [{ itemId: ids.water, packId: ids.case, qty: 2, unitCost: 240 }] });
  assert.equal(po.status, 201, JSON.stringify(po.body));
  assert.equal(po.body.total, 480);
  assert.equal(po.body.lines[0].qtyBase, 48);
  ids.po = po.body.id;
  assert.equal((await owner.post(`/purchase-orders/${ids.po}/send`)).status, 409); // not approved yet
  assert.equal((await owner.post(`/purchase-orders/${ids.po}/bogus`)).status, 404);
  assert.equal((await owner.post(`/purchase-orders/${ids.po}/submit`)).body.status, "approved");
  assert.equal((await owner.post(`/purchase-orders/${ids.po}/send`)).body.status, "sent");
  const line = po.body.lines[0].id;

  const wrongPlace = await owner.post("/receipts", { locationId: ids.bar, purchaseOrderId: ids.po, lines: [{ purchaseOrderLineId: line, itemId: ids.water, qtyReceived: 1 }] });
  assert.equal(wrongPlace.status, 400);
  const r1 = await owner.post("/receipts", { locationId: ids.store, purchaseOrderId: ids.po, lines: [{ purchaseOrderLineId: line, itemId: ids.water, qtyReceived: 30, qtyDamaged: 2, lotCode: "A", expiresOn: "2027-09-01" }] });
  assert.equal(r1.status, 201, JSON.stringify(r1.body));
  assert.equal(await onHand(owner, ids.store, ids.water), 30);
  let got = await owner.get(`/purchase-orders/${ids.po}`);
  assert.equal(got.body.status, "partially_received");
  assert.equal(got.body.lines[0].qtyReceived, 32);
  assert.equal((await owner.post(`/purchase-orders/${ids.po}/cancel`)).status, 409);
  await owner.post("/receipts", { locationId: ids.store, purchaseOrderId: ids.po, lines: [{ purchaseOrderLineId: line, itemId: ids.water, qtyReceived: 16, lotCode: "B", expiresOn: "2027-10-01" }] });
  got = await owner.get(`/purchase-orders/${ids.po}`);
  assert.equal(got.body.status, "received");
  assert.equal(await onHand(owner, ids.store, ids.water), 46);
  // Receiving cost per bottle = 240 / 24
  const moves = await owner.get(`/stock/items/${ids.water}/movements`);
  assert.ok(moves.body.some((m: any) => m.type === "receive" && Number(m.unitCost) === 10));
});

test("orders above the threshold wait for owner or procurement approval", async () => {
  assert.equal((await owner.patch("/settings", { settings: { poApprovalThreshold: 1000 } })).status, 200);
  const po = await pm.post("/purchase-orders", { supplierId: ids.supplier, deliverToLocationId: ids.store, lines: [{ itemId: ids.water, packId: ids.case, qty: 10, unitCost: 240 }] });
  assert.equal(po.status, 201, JSON.stringify(po.body));
  assert.equal((await pm.post(`/purchase-orders/${po.body.id}/submit`)).body.status, "pending_approval");
  assert.equal((await pm.post(`/purchase-orders/${po.body.id}/approve`)).status, 403);
  assert.equal((await owner.post(`/purchase-orders/${po.body.id}/approve`)).body.status, "approved");
  // A property manager can't order for a property they don't manage
  const other = await pm.post("/purchase-orders", { supplierId: ids.supplier, deliverToLocationId: ids.shop, lines: [{ itemId: ids.balls, qty: 1, unitCost: 900 }] });
  assert.equal(other.status, 403);
  assert.equal((await owner.post(`/purchase-orders/${po.body.id}/cancel`)).body.status, "cancelled");
});

test("transfer: request → approve → send → receive with a shortfall recorded", async () => {
  const t = await pm.post("/transfers", { fromLocationId: ids.store, toLocationId: ids.bar, lines: [{ itemId: ids.water, qty: 12 }] });
  assert.equal(t.status, 201, JSON.stringify(t.body));
  ids.transfer = t.body.id;
  // The golf storekeeper can't see a hotel transfer
  assert.equal((await keeper.get(`/transfers/${ids.transfer}`)).status, 404);
  assert.equal((await keeper.get("/transfers")).body.length, 0);
  assert.equal((await pm.post(`/transfers/${ids.transfer}/receive`)).status, 409);
  assert.equal((await pm.post(`/transfers/${ids.transfer}/approve`)).body.status, "approved");
  const sent = await pm.post(`/transfers/${ids.transfer}/send`);
  assert.equal(sent.body.status, "in_transit");
  assert.equal(await onHand(owner, ids.store, ids.water), 34);
  const lineId = sent.body.lines[0].id;
  assert.equal((await pm.post(`/transfers/${ids.transfer}/receive`, { lines: [{ lineId, qty: 13 }] })).status, 400);
  const rec = await pm.post(`/transfers/${ids.transfer}/receive`, { lines: [{ lineId, qty: 11 }] });
  assert.equal(rec.body.status, "received");
  assert.equal(rec.body.lines[0].qtySent, 12);
  assert.equal(rec.body.lines[0].qtyReceived, 11);
  assert.equal(await onHand(owner, ids.bar, ids.water), 11);
  assert.equal((await pm.post(`/transfers/${ids.transfer}/cancel`)).status, 409);
});

test("stock count: snapshot, count, submit, approve sets stock to what was counted", async () => {
  const c = await pm.post("/counts", { locationId: ids.store, scope: "full" });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  const line = c.body.lines.find((l: any) => l.itemId === ids.water);
  assert.equal(line.expected, 34);
  assert.equal((await pm.post(`/counts/${c.body.id}/submit`)).status, 400); // not counted yet
  const entered = await pm.put(`/counts/${c.body.id}/lines`, { lines: [{ itemId: ids.water, counted: 31 }] });
  assert.equal(entered.body.lines[0].variance, -3);
  assert.equal(entered.body.lines[0].varianceValue, -30); // cost is now 10 per bottle (last receipt)
  assert.equal((await pm.post(`/counts/${c.body.id}/submit`)).body.status, "submitted");
  assert.equal((await keeper.post(`/counts/${c.body.id}/approve`)).status, 403);
  assert.equal((await pm.post(`/counts/${c.body.id}/approve`)).body.status, "approved");
  assert.equal(await onHand(owner, ids.store, ids.water), 31);
  assert.equal((await pm.put(`/counts/${c.body.id}/lines`, { lines: [{ itemId: ids.water, counted: 1 }] })).status, 409);
});

test("CSV import previews first, refuses bad rows, then commits items and opening stock", async () => {
  const csv = 'sku,name,category,base_unit,unit_cost,pack_name,pack_size,track_expiry,supplier\nR1,"Rice, jasmine",Food,kg,58,Sack 25 kg,25,no,Cebu Bev\nW1,Water (renamed),Beverages,bottle,12,,,yes,\n';
  const preview = await owner.post("/import/items", { csv });
  assert.equal(preview.status, 200, JSON.stringify(preview.body));
  assert.equal(preview.body.committed, false);
  assert.equal(preview.body.newItems, 1);
  assert.equal(preview.body.updates, 1);
  const bad = await owner.post("/import/items", { csv: "sku,name,supplier\nX1,,Nobody\n", commit: true });
  assert.equal(bad.body.committed, false);
  assert.equal(bad.body.invalid, 1);
  assert.match(bad.body.results[0].errors.join(" "), /name is required.*unknown supplier/);
  assert.equal((await owner.post("/import/items", { csv, commit: true })).body.committed, true);
  const items = (await owner.get("/items")).body as any[];
  const rice = items.find((i) => i.sku === "R1");
  assert.equal(rice.name, "Rice, jasmine");
  assert.equal(rice.packs[0].qtyInBaseUnits, 25);
  const w1 = items.find((i) => i.sku === "W1");
  assert.equal(w1.name, "Water (renamed)");
  assert.equal(w1.defaultSupplierId, ids.supplier); // blank supplier column kept the existing one
  assert.equal((await keeper.post("/import/items", { csv })).status, 403);

  const stock = await owner.post("/import/stock", { locationId: ids.store, csv: "sku,qty,unit_cost\nR1,50,58\n", commit: true });
  assert.equal(stock.body.committed, true, JSON.stringify(stock.body));
  assert.equal(await onHand(owner, ids.store, rice.id), 50);
  ids.rice = rice.id;
});

test("dashboard sums stock value and waste, scoped to the person's properties", async () => {
  await owner.post("/stock/issue", { locationId: ids.store, kind: "waste", reason: "Spoiled", lines: [{ itemId: ids.rice, qty: 2 }] });
  const d = await owner.get("/dashboard");
  assert.equal(d.status, 200, JSON.stringify(d.body));
  assert.equal(d.body.wasteThisMonth, 116);
  assert.ok(d.body.stockValue > 0);
  assert.equal(d.body.topVariances[0].qty, -3);
  const k = await keeper.get("/dashboard"); // golf only: nothing there yet
  assert.equal(k.body.stockValue, 0);
  assert.equal(k.body.wasteThisMonth, 0);
});

test("AI suggestions: reorder becomes a draft PO, spare stock elsewhere becomes a transfer", async () => {
  // Bar is below its reorder point; the store has spare above par.
  await owner.put("/stock/levels", { itemId: ids.water, locationId: ids.bar, parLevel: 48, reorderPoint: 20 });
  await owner.put("/stock/levels", { itemId: ids.water, locationId: ids.store, parLevel: 10, reorderPoint: 5 });
  await owner.put("/stock/levels", { itemId: ids.rice, locationId: ids.store, parLevel: 100, reorderPoint: 60 });
  const r = await owner.post("/ai/suggestions/refresh");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const list = (await owner.get("/ai/suggestions")).body as any[];
  const transfer = list.find((s) => s.type === "transfer");
  assert.ok(transfer, JSON.stringify(list));
  assert.equal(transfer.payload.fromLocationId, ids.store);
  assert.equal(transfer.payload.lines[0].qty, 21); // 31 on hand − par 10
  const reorders = list.filter((s) => s.type === "reorder");
  // Bar still needs 48 − 11 − 21 = 16 → one case; rice (thin history) tops up to par: 52 → 3 sacks
  const barOrder = reorders.find((s) => s.payload.deliverToLocationId === ids.bar);
  assert.equal(barOrder.payload.lines[0].qty, 1);
  const riceOrder = reorders.find((s) => s.payload.deliverToLocationId === ids.store);
  assert.equal(riceOrder.payload.lines[0].qty, 3);
  assert.equal(riceOrder.payload.lines[0].qtyBase, 75);

  // The golf storekeeper doesn't see hotel suggestions
  assert.equal(((await keeper.get("/ai/suggestions")).body as any[]).length, 0);
  assert.equal((await keeper.post(`/ai/suggestions/${riceOrder.id}/accept`)).status, 404);

  const accepted = await owner.post(`/ai/suggestions/${riceOrder.id}/accept`);
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  assert.equal(accepted.body.created.type, "purchase_order");
  const po = await owner.get(`/purchase-orders/${accepted.body.created.id}`);
  assert.equal(po.body.status, "draft");
  assert.equal(po.body.lines[0].qtyBase, 75);
  assert.equal((await owner.post(`/ai/suggestions/${riceOrder.id}/accept`)).status, 409);
  const t = await owner.post(`/ai/suggestions/${transfer.id}/accept`);
  assert.equal(t.body.created.type, "transfer");
  assert.equal((await owner.get(`/transfers/${t.body.created.id}`)).body.status, "requested");
  assert.equal((await owner.post(`/ai/suggestions/${barOrder.id}/dismiss`)).status, 200);

  // Refreshing again counts the new draft PO as on order: no repeat rice suggestion
  await owner.post("/ai/suggestions/refresh");
  const again = (await owner.get("/ai/suggestions")).body as any[];
  assert.ok(!again.some((s) => s.type === "reorder" && s.payload.deliverToLocationId === ids.store));

  // Another company sees none of this
  const otherOwner = await new Client(base).login("owner@b.test", TENANT_B, "owner");
  assert.equal(((await otherOwner.get("/ai/suggestions")).body as any[]).length, 0);
  assert.equal((await otherOwner.get(`/purchase-orders/${accepted.body.created.id}`)).status, 404);
});

test("Ask uses read-only tools within the person's scope and respects the monthly cap", async () => {
  const { aiHooks } = await import("../src/routes/ai");
  const seen: any[] = [];
  aiHooks.chat = async (messages) => {
    const last = messages[messages.length - 1]!;
    if (last.role === "user") {
      return { tokens: 10, message: { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "find_items", arguments: JSON.stringify({ query: "rice" }) } }] } };
    }
    seen.push(JSON.parse(last.content!));
    return { tokens: 10, message: { role: "assistant", content: `Rice on hand: ${seen[seen.length - 1][0]?.onHand ?? "none"}` } };
  };
  const a = await owner.post("/ai/ask", { question: "How much rice do we have?" });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(a.body.answer, "Rice on hand: 48");
  assert.deepEqual(a.body.tools, ["find_items"]);
  // The golf storekeeper's tools only see golf storerooms
  const k = await keeper.post("/ai/ask", { question: "How much rice do we have?" });
  assert.equal(k.body.answer, "Rice on hand: 0");
  const usage = await owner.get("/ai/usage");
  assert.equal(usage.body.calls, 4);
  await owner.patch("/settings", { settings: { aiMonthlyCallCap: 4 } });
  assert.equal((await owner.post("/ai/ask", { question: "And water?" })).status, 429);
  aiHooks.chat = undefined;
});

test("briefing lists what needs attention today", async () => {
  const b = await owner.get("/briefing");
  assert.equal(b.status, 200, JSON.stringify(b.body));
  assert.ok(b.body.lowStock.count >= 1);
  assert.equal(b.body.approvals.transfers, 1); // the AI-requested transfer
  assert.ok("suggestions" in b.body);
});

test("demo seed builds the island company once, and its AI suggestions cover every type", async () => {
  const { seedDemo, DEMO_TENANT_ID } = await import("../src/lib/seed");
  await seedDemo();
  await seedDemo(); // second run does nothing
  const demo = await new Client(base).login("demo@isla.test", DEMO_TENANT_ID, "owner");
  const items = (await demo.get("/items")).body as any[];
  assert.ok(items.length >= 75, `items ${items.length}`);
  assert.equal((await demo.get("/properties")).body.length, 4);
  const r = await demo.post("/ai/suggestions/refresh");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  for (const type of ["reorder", "transfer", "expiry", "anomaly"]) assert.ok(r.body[type] > 0, `${type}: ${JSON.stringify(r.body)}`);
  const d = await demo.get("/dashboard");
  assert.ok(d.body.wasteThisMonth > 0 || d.body.stockValue > 0);
  const b = await demo.get("/briefing");
  assert.ok(b.body.nextSupplyRun);
  assert.ok(b.body.events.length >= 1);
});
