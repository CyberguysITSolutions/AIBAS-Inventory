import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client, PLATFORM_SECRET, TENANT_A, TENANT_B, platformProvision, resetDatabase, startServer } from "./helpers";

let base = "";
let close: () => Promise<void>;
const ids: Record<string, string> = {};
let ownerA: Client;
let ownerB: Client;

before(async () => {
  await resetDatabase();
  ({ base, close } = await startServer());
});
after(async () => close());

test("health check reports the database and verified isolation", async () => {
  const r = await fetch(`${base}/healthz`).then((x) => x.json());
  assert.deepEqual(r, { status: "ok", database: "ok", isolation: "verified" });
});

test("ACP sets up companies through the signed platform API (by tenant ID, safe to repeat)", async () => {
  const a = await platformProvision(base, { tenantId: TENANT_A, slug: "isla-group", name: "Isla Group" });
  assert.equal(a.status, 201);
  assert.equal(a.body.company.created, true);
  const again = await platformProvision(base, { tenantId: TENANT_A, slug: "isla-group-renamed", name: "Isla Resort Group" });
  assert.equal(again.body.company.created, false);
  assert.equal(again.body.company.name, "Isla Resort Group");
  const b = await platformProvision(base, { tenantId: TENANT_B, slug: "isla-group", name: "Other Co" });
  assert.equal(b.status, 201);
  assert.notEqual(b.body.company.slug, "isla-group-renamed"); // slug clash handled
  assert.equal((await platformProvision(base, { tenantId: TENANT_A, slug: "x", name: "X" }, "wrong".repeat(10))).status, 401);
  assert.equal((await platformProvision(base, { tenantId: TENANT_A, slug: "x", name: "X" }, PLATFORM_SECRET, -900)).status, 401);
  assert.equal((await platformProvision(base, { tenantId: "bad id!", slug: "x", name: "X" })).status, 400);
});

test("state-changing requests need the CSRF header; signed-out requests are refused", async () => {
  const anon = new Client(base);
  assert.equal((await anon.get("/properties")).status, 401);
  ownerA = await new Client(base).login("owner@a.test", TENANT_A, "owner");
  const noCsrf = await ownerA.req("POST", "/properties", { name: "X" }, { csrf: false });
  assert.equal(noCsrf.status, 403);
});

test("owner sets up properties, locations, suppliers and items with packs", async () => {
  const me = await ownerA.get("/auth/me");
  assert.equal(me.body.company.name, "Isla Resort Group");
  assert.equal(me.body.role, "owner");
  const hotel = await ownerA.post("/properties", { name: "Hotel", type: "hotel" });
  assert.equal(hotel.status, 201);
  ids.hotel = hotel.body.id;
  ids.golf = (await ownerA.post("/properties", { name: "Golf Club", type: "golf" })).body.id;
  ids.hotelStore = (await ownerA.post("/locations", { propertyId: ids.hotel, name: "Main store", kind: "store" })).body.id;
  ids.hotelBar = (await ownerA.post("/locations", { propertyId: ids.hotel, name: "Bar", kind: "bar" })).body.id;
  ids.proShop = (await ownerA.post("/locations", { propertyId: ids.golf, name: "Pro shop", kind: "pro_shop" })).body.id;
  ids.supplier = (await ownerA.post("/suppliers", { name: "Manila Beverages", leadTimeDays: 4, email: "orders@mb.test" })).body.id;
  const item = await ownerA.post("/items", {
    sku: "BEV-001", name: "Bottled water 500ml", baseUnit: "bottle", trackExpiry: true, unitCost: 12.5,
    defaultSupplierId: ids.supplier, packs: [{ name: "Case of 24", qtyInBaseUnits: 24 }],
  });
  assert.equal(item.status, 201, JSON.stringify(item.body));
  ids.water = item.body.id;
  ids.balls = (await ownerA.post("/items", { sku: "GOLF-01", name: "Golf balls (dozen)", baseUnit: "dozen", unitCost: 900 })).body.id;
  const items = await ownerA.get("/items");
  assert.equal(items.body.length, 2);
  assert.equal(items.body.find((i: any) => i.id === ids.water).packs[0].qtyInBaseUnits, 24);
  const dup = await ownerA.post("/items", { sku: "BEV-001", name: "dup" });
  assert.equal(dup.status, 409);
});

test("the ledger keeps on-hand in step and takes expiring stock first", async () => {
  let r = await ownerA.post("/stock/adjust", {
    locationId: ids.hotelStore, reason: "Opening stock",
    lines: [
      { itemId: ids.water, qty: 24, lotCode: "L-LATE", expiresOn: "2027-06-30" },
      { itemId: ids.water, qty: 10, lotCode: "L-EARLY", expiresOn: "2027-02-01" },
    ],
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  r = await ownerA.post("/stock/issue", { locationId: ids.hotelStore, kind: "issue", reason: "used", lines: [{ itemId: ids.water, qty: 12 }] });
  assert.equal(r.status, 201);
  const stock = await ownerA.get(`/stock?locationId=${ids.hotelStore}`);
  const row = stock.body.find((s: any) => s.itemId === ids.water);
  assert.equal(row.onHand, 22);
  assert.equal(row.value, 275); // 22 × 12.5
  const lots = await ownerA.get("/stock/lots?within=365");
  const byCode = Object.fromEntries(lots.body.map((l: any) => [l.lotCode, l.qty]));
  assert.deepEqual(byCode, { "L-LATE": 22 }); // early lot (10) used up first, then 2 from the late lot
  const tooMuch = await ownerA.post("/stock/issue", { locationId: ids.hotelStore, kind: "waste", reason: "expired", lines: [{ itemId: ids.water, qty: 100 }] });
  assert.equal(tooMuch.status, 409);
  assert.match(tooMuch.body.message, /Not enough/);
  const history = await ownerA.get(`/stock/items/${ids.water}/movements`);
  const total = history.body.reduce((s: number, m: any) => s + m.qty, 0);
  assert.equal(total, 22); // on hand = sum of the ledger
});

test("par levels are set without touching on-hand", async () => {
  const r = await ownerA.put("/stock/levels", { itemId: ids.water, locationId: ids.hotelStore, parLevel: 48, reorderPoint: 24 });
  assert.equal(r.status, 200);
  const low = await ownerA.get("/stock?low=1");
  const row = low.body.find((s: any) => s.itemId === ids.water);
  assert.equal(row.onHand, 22);
  assert.equal(row.low, true);
});

test("company B can't see or change company A's data (row-level security)", async () => {
  ownerB = await new Client(base).login("owner@b.test", TENANT_B, "owner");
  assert.deepEqual((await ownerB.get("/properties")).body, []);
  assert.deepEqual((await ownerB.get("/items")).body, []);
  assert.deepEqual((await ownerB.get("/stock")).body, []);
  assert.deepEqual((await ownerB.get("/suppliers")).body, []);
  assert.equal((await ownerB.get(`/items/${ids.water}`)).status, 404);
  assert.equal((await ownerB.patch(`/items/${ids.water}`, { name: "hijacked" })).status, 404);
  assert.equal((await ownerB.patch(`/properties/${ids.hotel}`, { name: "hijacked" })).status, 404);
  assert.deepEqual((await ownerB.get(`/stock/items/${ids.water}/movements`)).body, []);
  // Writing into A's location from B fails (the location doesn't exist for B).
  const cross = await ownerB.post("/stock/adjust", { locationId: ids.hotelStore, reason: "x", lines: [{ itemId: ids.water, qty: 5 }] });
  assert.equal(cross.status, 404);
  // B's own data works and stays separate.
  assert.equal((await ownerB.post("/properties", { name: "Hotel" })).status, 201); // same name, other company
  assert.equal((await ownerA.get("/properties")).body.length, 2);
  assert.equal((await ownerA.get(`/items/${ids.water}`)).body.name, "Bottled water 500ml");
});

test("the database itself hides other companies' rows (no app filter involved)", async () => {
  const { db, itemsTable, withTenant, runAsSystem } = await import("@workspace/db");
  const asB = await withTenant(TENANT_B, () => db.select().from(itemsTable));
  const asA = await withTenant(TENANT_A, () => db.select().from(itemsTable));
  const unscoped = await db.select().from(itemsTable); // no company bound: fails closed
  const system = await runAsSystem(() => db.select().from(itemsTable));
  assert.equal(asB.length, 0);
  assert.equal(asA.length, 2);
  assert.equal(unscoped.length, 0);
  assert.equal(system.length, 2);
  // Inserting a row for another company is refused by the policy.
  await assert.rejects(withTenant(TENANT_B, () => db.insert(itemsTable).values({ tenantId: TENANT_A, sku: "X", name: "X" })));
});

test("request code can't read sessions or edit the ledger and audit log", async () => {
  const { db, withTenant, sessionsTable, stockMovementsTable, auditLogTable } = await import("@workspace/db");
  const { sql } = await import("drizzle-orm");
  const denied = (e: { message?: string; cause?: { message?: string } }) => /permission denied|does not exist/.test(`${e.cause?.message ?? ""} ${e.message ?? ""}`);
  await assert.rejects(withTenant(TENANT_A, () => db.select().from(sessionsTable)), denied);
  await assert.rejects(withTenant(TENANT_A, () => db.update(stockMovementsTable).set({ qty: 0 })), denied);
  await assert.rejects(withTenant(TENANT_A, () => db.delete(stockMovementsTable)), denied);
  await assert.rejects(withTenant(TENANT_A, () => db.delete(auditLogTable)), denied);
  await assert.rejects(withTenant(TENANT_A, () => db.execute(sql`SELECT * FROM __drizzle_migrations`)), denied);
});

test("roles are enforced on the server", async () => {
  const viewer = await new Client(base).login("viewer@a.test", TENANT_A, "viewer");
  assert.equal((await viewer.post("/properties", { name: "Spa" })).status, 403);
  assert.equal((await viewer.post("/stock/issue", { locationId: ids.hotelStore, kind: "issue", reason: "used", lines: [{ itemId: ids.water, qty: 1 }] })).status, 403);
  assert.equal((await viewer.get("/stock")).status, 200);
  assert.equal((await viewer.get("/users")).status, 403);

  // A storekeeper with no properties assigned can't act anywhere.
  const keeper = await new Client(base).login("keeper@a.test", TENANT_A, "storekeeper");
  const issue = { locationId: ids.hotelStore, kind: "issue", reason: "used", lines: [{ itemId: ids.water, qty: 1 }] };
  assert.equal((await keeper.post("/stock/issue", issue)).status, 403);
  assert.deepEqual((await keeper.get("/stock")).body, []);
  // The owner assigns the hotel; now the storekeeper can issue there but not at the golf club.
  const users = (await ownerA.get("/users")).body;
  const keeperRow = users.find((u: any) => u.email === "keeper@a.test");
  assert.equal((await ownerA.patch(`/users/${keeperRow.id}`, { propertyIds: [ids.hotel] })).status, 200);
  assert.equal((await keeper.post("/stock/issue", issue)).status, 201);
  assert.equal((await keeper.post("/stock/adjust", { locationId: ids.hotelStore, reason: "x", lines: [{ itemId: ids.water, qty: 1 }] })).status, 403);
  assert.equal((await keeper.post("/stock/issue", { ...issue, locationId: ids.proShop, lines: [{ itemId: ids.balls, qty: 1 }] })).status, 403);
  assert.ok((await keeper.get("/stock")).body.every((s: any) => s.propertyId === ids.hotel));
  // The last owner can't be demoted.
  const ownerRow = users.find((u: any) => u.email === "owner@a.test");
  assert.equal((await ownerA.patch(`/users/${ownerRow.id}`, { role: "viewer" })).status, 400);
});

test("platform admins pick a company and every switch is audited", async () => {
  const admin = await new Client(base).login("staff@cyberguys.test", undefined, undefined, true);
  const me = await admin.get("/auth/me");
  assert.equal(me.body.needsCompany, true);
  assert.equal((await admin.get("/properties")).status, 409);
  const companies = await admin.get("/auth/companies");
  assert.equal(companies.body.length, 2);
  assert.equal((await ownerA.get("/auth/companies")).status, 403);
  assert.equal((await ownerA.post("/auth/switch", { tenantId: TENANT_B })).status, 403);
  assert.equal((await admin.post("/auth/switch", { tenantId: TENANT_A })).status, 200);
  assert.equal((await admin.get("/properties")).body.length, 2);
  const audit = await ownerA.get("/audit");
  assert.ok(audit.body.some((e: any) => e.action === "platform_admin_switch" && e.actorEmail === "staff@cyberguys.test"));
  assert.ok(audit.body.some((e: any) => e.action === "adjust"));
});

test("settings are owner-only and validated", async () => {
  const keeper = await new Client(base).login("keeper@a.test", TENANT_A);
  assert.equal((await keeper.patch("/settings", { currency: "USD" })).status, 403);
  const r = await ownerA.patch("/settings", { vatRatePercent: 12, settings: { stormBufferDays: 5, adjustmentApprovalThreshold: 1000 } });
  assert.equal(r.status, 200);
  assert.equal(r.body.settings.stormBufferDays, 5);
  assert.equal((await ownerA.patch("/settings", { currency: "TOOLONG" })).status, 400);
});
