/**
 * Demo company (SEED_DEMO=true): "Isla Demo Resort Group", one owner of a whole
 * island with a hotel, a golf club, a beach bar and a central warehouse.
 * About 80 items, 3 suppliers, 10 weeks of usage, a weekly barge, events and
 * occupancy, so every screen and AI suggestion has something real to show.
 * Safe to run on every start: does nothing once the demo company has items.
 */
import { sql } from "drizzle-orm";
import {
  db,
  eventsTable,
  itemCategoriesTable,
  itemPacksTable,
  itemsTable,
  locationsTable,
  occupancyTable,
  propertiesTable,
  purchaseOrderLinesTable,
  purchaseOrdersTable,
  stockCountLinesTable,
  stockCountsTable,
  stockLevelsTable,
  stockLotsTable,
  stockMovementsTable,
  suppliersTable,
  supplyRunsTable,
  tenantsTable,
  withTenant,
} from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "./logger";
import { provisionCompany } from "./platform";
import { addDays } from "./forecast";
import { todayIn } from "./insights";

export const DEMO_TENANT_ID = "5eed0000-0000-4000-8000-00000000d3e0";
const HISTORY_DAYS = 70;

/** Small deterministic random generator, so the demo looks the same every time. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Loc = "hotelStore" | "hotelKitchen" | "poolBar" | "housekeeping" | "proShop" | "clubKitchen" | "shed" | "beachBar" | "warehouse";
type Sup = "foods" | "drinks" | "hardware";

interface DemoItem {
  sku: string;
  name: string;
  cat: string;
  unit: string;
  cost: number; // PHP per base unit
  pack: [string, number];
  sup: Sup;
  expiry?: number; // shelf life in days
  cold?: boolean;
  use: Partial<Record<Loc, number>>; // average daily use per storeroom
}

const I = (sku: string, name: string, cat: string, unit: string, cost: number, pack: [string, number], sup: Sup, use: DemoItem["use"], expiry?: number, cold?: boolean): DemoItem => ({ sku, name, cat, unit, cost, pack, sup, use, expiry, cold });

const FOOD_K = (h: number, c: number): DemoItem["use"] => ({ hotelKitchen: h, clubKitchen: c });
const DRINK = (p: number, b: number, c = 0): DemoItem["use"] => ({ poolBar: p, beachBar: b, ...(c ? { clubKitchen: c } : {}) });

const ITEMS: DemoItem[] = [
  // Food
  I("FD-RICE", "Jasmine rice", "Food", "kg", 58, ["Sack 25 kg", 25], "foods", FOOD_K(14, 5)),
  I("FD-CHKN", "Chicken breast", "Food", "kg", 245, ["Box 10 kg", 10], "foods", FOOD_K(9, 4), 6, true),
  I("FD-PORK", "Pork belly", "Food", "kg", 320, ["Box 10 kg", 10], "foods", FOOD_K(5, 2), 6, true),
  I("FD-TUNA", "Yellowfin tuna loin", "Food", "kg", 520, ["Box 5 kg", 5], "foods", FOOD_K(3, 1), 4, true),
  I("FD-SHRP", "Tiger prawns", "Food", "kg", 610, ["Box 5 kg", 5], "foods", FOOD_K(3, 1.5), 5, true),
  I("FD-EGGS", "Eggs", "Food", "piece", 9, ["Tray 30", 30], "foods", FOOD_K(90, 30), 21, true),
  I("FD-OIL", "Cooking oil", "Food", "L", 95, ["Tin 18 L", 18], "foods", FOOD_K(4, 1.5)),
  I("FD-FLOR", "All-purpose flour", "Food", "kg", 52, ["Sack 25 kg", 25], "foods", FOOD_K(3, 1)),
  I("FD-SUGR", "White sugar", "Food", "kg", 78, ["Sack 25 kg", 25], "foods", FOOD_K(2.5, 1)),
  I("FD-SALT", "Sea salt", "Food", "kg", 30, ["Bag 5 kg", 5], "foods", FOOD_K(0.8, 0.3)),
  I("FD-SOY", "Soy sauce", "Food", "L", 70, ["Gallon 3.8 L", 3.8], "foods", FOOD_K(1.2, 0.4)),
  I("FD-VNGR", "Cane vinegar", "Food", "L", 45, ["Gallon 3.8 L", 3.8], "foods", FOOD_K(1, 0.3)),
  I("FD-GRLC", "Garlic", "Food", "kg", 160, ["Bag 5 kg", 5], "foods", FOOD_K(1.5, 0.5), 30),
  I("FD-ONIO", "Red onions", "Food", "kg", 140, ["Bag 10 kg", 10], "foods", FOOD_K(3, 1), 30),
  I("FD-TMTO", "Tomatoes", "Food", "kg", 90, ["Crate 10 kg", 10], "foods", FOOD_K(4, 1.5), 7, true),
  I("FD-CLMN", "Calamansi", "Food", "kg", 85, ["Bag 5 kg", 5], "foods", { hotelKitchen: 1.5, poolBar: 1, beachBar: 1 }, 10),
  I("FD-MNGO", "Ripe mangoes", "Food", "kg", 120, ["Crate 10 kg", 10], "foods", { hotelKitchen: 5, poolBar: 2 }, 6),
  I("FD-BANA", "Lakatan bananas", "Food", "kg", 70, ["Bunch 8 kg", 8], "foods", FOOD_K(4, 1), 6),
  I("FD-BUTR", "Butter", "Food", "kg", 480, ["Case 10 kg", 10], "foods", FOOD_K(1.2, 0.4), 60, true),
  I("FD-MILK", "Fresh milk", "Food", "L", 98, ["Case 12 L", 12], "foods", { hotelKitchen: 8, clubKitchen: 2, poolBar: 1 }, 10, true),
  I("FD-CRM", "Cooking cream", "Food", "L", 210, ["Case 12 L", 12], "foods", FOOD_K(1.5, 0.5), 30, true),
  I("FD-CHSE", "Cheddar cheese", "Food", "kg", 560, ["Block 5 kg", 5], "foods", FOOD_K(1, 0.6), 45, true),
  I("FD-BRED", "Pandesal bread", "Food", "piece", 6, ["Bag 50", 50], "foods", FOOD_K(120, 30), 3),
  I("FD-PSTA", "Spaghetti", "Food", "kg", 110, ["Case 10 kg", 10], "foods", FOOD_K(2, 1)),
  I("FD-COFF", "Coffee beans", "Food", "kg", 950, ["Bag 1 kg", 1], "foods", { hotelKitchen: 1.5, clubKitchen: 0.6, poolBar: 0.3 }),
  I("FD-TEA", "Tea bags", "Food", "piece", 4, ["Box 100", 100], "foods", FOOD_K(60, 15)),
  // Beverages
  I("BV-SMPP", "San Miguel Pale Pilsen 330 ml", "Beverages", "bottle", 48, ["Case 24", 24], "drinks", DRINK(36, 60, 24)),
  I("BV-SMLT", "San Miguel Light 330 ml", "Beverages", "bottle", 52, ["Case 24", 24], "drinks", DRINK(24, 40, 18)),
  I("BV-RDHR", "Red Horse 500 ml", "Beverages", "bottle", 62, ["Case 12", 12], "drinks", DRINK(10, 30, 8)),
  I("BV-COKE", "Coca-Cola 330 ml can", "Beverages", "can", 32, ["Case 24", 24], "drinks", DRINK(30, 28, 20)),
  I("BV-SPRT", "Sprite 330 ml can", "Beverages", "can", 32, ["Case 24", 24], "drinks", DRINK(14, 12, 8)),
  I("BV-H2O", "Bottled water 500 ml", "Beverages", "bottle", 14, ["Case 24", 24], "drinks", { poolBar: 60, beachBar: 50, clubKitchen: 70, housekeeping: 80 }),
  I("BV-COCO", "Coconut water 330 ml", "Beverages", "bottle", 45, ["Case 24", 24], "drinks", DRINK(16, 20, 6), 90),
  I("BV-OJ", "Orange juice", "Beverages", "L", 120, ["Case 12 L", 12], "drinks", { hotelKitchen: 6, poolBar: 2 }, 14, true),
  I("BV-MJ", "Mango juice", "Beverages", "L", 110, ["Case 12 L", 12], "drinks", { hotelKitchen: 4, poolBar: 2, beachBar: 2 }, 14, true),
  I("BV-SODA", "Soda water 330 ml", "Beverages", "can", 28, ["Case 24", 24], "drinks", DRINK(10, 12)),
  I("BV-TONC", "Tonic water 200 ml", "Beverages", "bottle", 38, ["Case 24", 24], "drinks", DRINK(8, 10)),
  // Bar
  I("BR-RUM", "Tanduay rum 750 ml", "Bar", "bottle", 260, ["Case 12", 12], "drinks", { poolBar: 1.5, beachBar: 2.5 }),
  I("BR-GIN", "Gin 700 ml", "Bar", "bottle", 380, ["Case 12", 12], "drinks", { poolBar: 1, beachBar: 1.5 }),
  I("BR-VDKA", "Vodka 700 ml", "Bar", "bottle", 520, ["Case 12", 12], "drinks", { poolBar: 0.8, beachBar: 1 }),
  I("BR-TEQ", "Tequila 750 ml", "Bar", "bottle", 1150, ["Case 6", 6], "drinks", { poolBar: 0.4, beachBar: 0.8 }),
  I("BR-WHSK", "Whisky 700 ml", "Bar", "bottle", 1400, ["Case 6", 6], "drinks", { poolBar: 0.3, beachBar: 0.3, clubKitchen: 0.4 }),
  I("BR-RWIN", "House red wine 750 ml", "Bar", "bottle", 620, ["Case 6", 6], "drinks", { hotelKitchen: 1.5, poolBar: 1, clubKitchen: 0.8 }),
  I("BR-WWIN", "House white wine 750 ml", "Bar", "bottle", 600, ["Case 6", 6], "drinks", { hotelKitchen: 1.5, poolBar: 1.2, clubKitchen: 0.6 }),
  I("BR-PROS", "Prosecco 750 ml", "Bar", "bottle", 890, ["Case 6", 6], "drinks", { poolBar: 0.6, hotelKitchen: 0.4 }),
  I("BR-LIME", "Limes", "Bar", "kg", 150, ["Bag 5 kg", 5], "foods", { poolBar: 1, beachBar: 1.4 }, 12),
  I("BR-MINT", "Fresh mint", "Bar", "bunch", 35, ["Bundle 10", 10], "foods", { poolBar: 4, beachBar: 5 }, 5, true),
  // Housekeeping
  I("HK-BTWL", "Bath towels", "Housekeeping", "piece", 420, ["Bale 12", 12], "hardware", { housekeeping: 1.2 }),
  I("HK-HTWL", "Hand towels", "Housekeeping", "piece", 160, ["Bale 24", 24], "hardware", { housekeeping: 1.5 }),
  I("HK-SHET", "Bed sheets (queen)", "Housekeeping", "piece", 850, ["Bale 10", 10], "hardware", { housekeeping: 0.6 }),
  I("HK-TP", "Toilet paper", "Housekeeping", "roll", 18, ["Case 48", 48], "hardware", { housekeeping: 70, clubKitchen: 10, beachBar: 8 }),
  I("HK-SHMP", "Shampoo 30 ml", "Housekeeping", "bottle", 12, ["Case 200", 200], "hardware", { housekeeping: 85 }),
  I("HK-COND", "Conditioner 30 ml", "Housekeeping", "bottle", 12, ["Case 200", 200], "hardware", { housekeeping: 70 }),
  I("HK-BWSH", "Body wash 30 ml", "Housekeeping", "bottle", 12, ["Case 200", 200], "hardware", { housekeeping: 80 }),
  I("HK-SOAP", "Soap bar 25 g", "Housekeeping", "piece", 9, ["Case 250", 250], "hardware", { housekeeping: 75, clubKitchen: 6 }),
  I("HK-LDRY", "Laundry detergent", "Housekeeping", "kg", 95, ["Sack 20 kg", 20], "hardware", { housekeeping: 9 }),
  I("HK-BLCH", "Bleach", "Housekeeping", "L", 55, ["Gallon 3.8 L", 3.8], "hardware", { housekeeping: 3, clubKitchen: 0.5 }),
  I("HK-GLSC", "Glass cleaner", "Housekeeping", "L", 80, ["Gallon 3.8 L", 3.8], "hardware", { housekeeping: 1.2 }),
  I("HK-BAGS", "Garbage bags (large)", "Housekeeping", "piece", 7, ["Roll 50", 50], "hardware", { housekeeping: 40, hotelKitchen: 15, clubKitchen: 8, beachBar: 10 }),
  I("HK-SLIP", "Guest slippers", "Housekeeping", "pair", 22, ["Case 100", 100], "hardware", { housekeeping: 40 }),
  // Golf
  I("GF-BALL", "Golf balls (dozen)", "Golf", "dozen", 1350, ["Box 12", 12], "hardware", { proShop: 2.5 }),
  I("GF-TEES", "Wooden tees (pack)", "Golf", "pack", 60, ["Box 50", 50], "hardware", { proShop: 6 }),
  I("GF-GLOV", "Golf gloves", "Golf", "piece", 650, ["Box 12", 12], "hardware", { proShop: 1.2 }),
  I("GF-CAP", "Club caps", "Golf", "piece", 480, ["Box 24", 24], "hardware", { proShop: 1 }),
  I("GF-CARD", "Scorecards", "Golf", "piece", 3, ["Pack 500", 500], "hardware", { proShop: 70 }),
  I("GF-PNCL", "Golf pencils", "Golf", "piece", 2, ["Box 1000", 1000], "hardware", { proShop: 70 }),
  I("GF-SUN", "Sunscreen SPF50", "Golf", "bottle", 390, ["Case 24", 24], "hardware", { proShop: 1.5, poolBar: 1 }, 365),
  // Maintenance
  I("MT-FERT", "Turf fertilizer", "Maintenance", "kg", 75, ["Bag 25 kg", 25], "hardware", { shed: 12 }),
  I("MT-SEED", "Bermuda grass seed", "Maintenance", "kg", 690, ["Bag 10 kg", 10], "hardware", { shed: 0.8 }),
  I("MT-HERB", "Herbicide", "Maintenance", "L", 540, ["Jug 10 L", 10], "hardware", { shed: 0.7 }),
  I("MT-DSL", "Diesel", "Maintenance", "L", 62, ["Drum 200 L", 200], "hardware", { shed: 45, hotelStore: 25 }),
  I("MT-2T", "2-stroke oil", "Maintenance", "L", 310, ["Case 12 L", 12], "hardware", { shed: 1 }),
  I("MT-CHLR", "Pool chlorine granules", "Maintenance", "kg", 230, ["Pail 25 kg", 25], "hardware", { hotelStore: 3 }),
  I("MT-BULB", "LED bulbs", "Maintenance", "piece", 120, ["Box 20", 20], "hardware", { hotelStore: 1.5, shed: 0.3 }),
  I("MT-BATT", "AA batteries", "Maintenance", "piece", 25, ["Box 48", 48], "hardware", { hotelStore: 6, proShop: 2 }),
];

export async function seedDemo(): Promise<void> {
  const { created } = await provisionCompany({ tenantId: DEMO_TENANT_ID, slug: "isla-demo", name: "Isla Demo Resort Group" });
  await withTenant(DEMO_TENANT_ID, async () => {
    const [{ n }] = (await db.select({ n: sql<number>`COUNT(*)` }).from(itemsTable)) as [{ n: number }];
    if (Number(n) > 0) {
      logger.info("Demo company already has data; seed skipped");
      return;
    }
    await db.transaction(async (tx) => {
      await tx
        .update(tenantsTable)
        .set({ settings: { poApprovalThreshold: 50000, adjustmentApprovalThreshold: 10000, aiMonthlyCallCap: 500, stormBufferEnabled: true, stormBufferDays: 2, expiryWarningDays: 7 } })
        .where(eq(tenantsTable.id, DEMO_TENANT_ID));
      const [tenant] = await tx.select().from(tenantsTable).limit(1);
      const today = todayIn(tenant!.timezone);
      const at = (day: string, hour = 10) => new Date(`${day}T${String(hour).padStart(2, "0")}:00:00+08:00`);
      const rand = rng(20260107);

      // Properties and storerooms
      const props = await tx
        .insert(propertiesTable)
        .values([
          { name: "Isla Grand Hotel", type: "hotel", address: "North Cove" },
          { name: "Coral Links Golf Club", type: "golf", address: "East Ridge" },
          { name: "Sunset Beach Bar", type: "bar", address: "West Beach" },
          { name: "Island Central Warehouse", type: "warehouse", address: "Pier Road" },
        ])
        .returning();
      const [hotel, golf, beach, wh] = props as [typeof props[number], typeof props[number], typeof props[number], typeof props[number]];
      const locRows = await tx
        .insert(locationsTable)
        .values([
          { propertyId: hotel.id, name: "Main Store", kind: "store" },
          { propertyId: hotel.id, name: "Kitchen", kind: "kitchen" },
          { propertyId: hotel.id, name: "Pool Bar", kind: "bar" },
          { propertyId: hotel.id, name: "Housekeeping", kind: "housekeeping" },
          { propertyId: golf.id, name: "Pro Shop", kind: "pro_shop" },
          { propertyId: golf.id, name: "Clubhouse Kitchen", kind: "kitchen" },
          { propertyId: golf.id, name: "Maintenance Shed", kind: "maintenance" },
          { propertyId: beach.id, name: "Bar Store", kind: "bar" },
          { propertyId: wh.id, name: "Warehouse", kind: "store" },
        ])
        .returning();
      const locKeys: Loc[] = ["hotelStore", "hotelKitchen", "poolBar", "housekeeping", "proShop", "clubKitchen", "shed", "beachBar", "warehouse"];
      const loc = Object.fromEntries(locKeys.map((k, i) => [k, locRows[i]!])) as Record<Loc, (typeof locRows)[number]>;
      const weekendBoost: Partial<Record<Loc, number>> = { poolBar: 1.4, beachBar: 1.6, proShop: 1.7, clubKitchen: 1.5, hotelKitchen: 1.2, housekeeping: 1.15 };

      // Suppliers
      const supRows = await tx
        .insert(suppliersTable)
        .values([
          { name: "Manila Foods Trading", email: "orders@example-manilafoods.ph", leadTimeDays: 4 },
          { name: "Cebu Beverage Distributors", email: "sales@example-cebubev.ph", leadTimeDays: 3 },
          { name: "Island Hardware & Supplies", email: "orders@example-islandhardware.ph", leadTimeDays: 5 },
        ])
        .returning();
      const sup: Record<Sup, string> = { foods: supRows[0]!.id, drinks: supRows[1]!.id, hardware: supRows[2]!.id };

      // Weekly barge: departs Tuesday, arrives Thursday, for the next 6 weeks
      const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
      const nextTue = addDays(today, ((2 - dow + 7) % 7) || 7);
      await tx.insert(supplyRunsTable).values(
        Array.from({ length: 6 }, (_, w) => ({
          name: "Weekly barge from Cebu",
          departsOn: addDays(nextTue, 7 * w),
          arrivesOn: addDays(nextTue, 7 * w + 2),
          cutoffAt: at(addDays(nextTue, 7 * w - 2), 17),
          notes: "Order cut-off Sunday 5 pm. Cold chain available.",
        })),
      );

      // Categories, items and packs
      const cats = await tx.insert(itemCategoriesTable).values([...new Set(ITEMS.map((i) => i.cat))].map((name) => ({ name }))).returning();
      const catId = new Map(cats.map((c) => [c.name, c.id]));
      const itemRows = await tx
        .insert(itemsTable)
        .values(
          ITEMS.map((i, idx) => ({
            sku: i.sku,
            name: i.name,
            categoryId: catId.get(i.cat)!,
            baseUnit: i.unit,
            unitCost: i.cost,
            trackExpiry: Boolean(i.expiry),
            coldStorage: Boolean(i.cold),
            barcode: `480${String(1000000000 + idx * 7919).slice(0, 10)}`,
            defaultSupplierId: sup[i.sup],
          })),
        )
        .returning();
      await tx.insert(itemPacksTable).values(ITEMS.map((i, idx) => ({ itemId: itemRows[idx]!.id, name: i.pack[0], qtyInBaseUnits: i.pack[1] })));

      // Simulate 10 weeks: daily use, weekly barge deliveries (Thursdays) topping up to par.
      const movements: Array<typeof stockMovementsTable.$inferInsert> = [];
      const levels: Array<typeof stockLevelsTable.$inferInsert> = [];
      const lots: Array<typeof stockLotsTable.$inferInsert> = [];
      const start = addDays(today, -HISTORY_DAYS);
      const eventDay = (l: Loc, day: string) => (l === "proShop" || l === "clubKitchen") && day === addDays(today, -24) ? 2.2 : 1;

      ITEMS.forEach((item, idx) => {
        const itemId = itemRows[idx]!.id;
        let totalDaily = 0;
        for (const [lk, avg] of Object.entries(item.use) as Array<[Loc, number]>) {
          totalDaily += avg;
          const parDays = item.expiry ? Math.min(12, Math.max(2, item.expiry - 2)) : 12;
          const par = Math.ceil((avg * parDays) / item.pack[1]) * item.pack[1];
          const reorderPoint = Math.ceil(avg * 4);
          let onHand = par;
          movements.push({ itemId, locationId: loc[lk].id, qty: par, type: "adjust", reason: "Opening stock", unitCost: item.cost, source: "import", createdAt: at(start, 8) });
          let wasteToday = 0;
          for (let d = 0; d < HISTORY_DAYS; d++) {
            const day = addDays(start, d + 1);
            const wd = new Date(`${day}T00:00:00Z`).getUTCDay();
            if (wd === 4) {
              // Barge day: top up to par in whole packs
              const need = Math.max(0, par - onHand);
              const packs = Math.ceil(need / item.pack[1]);
              if (packs > 0) {
                const q = packs * item.pack[1];
                onHand += q;
                movements.push({ itemId, locationId: loc[lk].id, qty: q, type: "receive", reason: "Weekly barge", unitCost: item.cost, source: "web", createdAt: at(day, 9) });
              }
            }
            const weekend = wd === 0 || wd === 6 ? (weekendBoost[lk] ?? 1) : 1;
            let use = avg * weekend * eventDay(lk, day) * (0.75 + rand() * 0.5);
            use = item.unit === "kg" || item.unit === "L" ? Math.round(use * 10) / 10 : Math.round(use);
            use = Math.min(use, Math.max(0, onHand));
            if (use > 0) {
              onHand -= use;
              movements.push({ itemId, locationId: loc[lk].id, qty: -use, type: "issue", reason: "Daily use", source: "web", createdAt: at(day, 14) });
            }
            // Perishables: occasional spoilage; tomatoes spike at the hotel kitchen this week.
            wasteToday = 0;
            if (item.expiry && item.expiry <= 14 && rand() < 0.06) wasteToday = Math.max(0.5, Math.round(avg * 0.3 * 10) / 10);
            if (item.sku === "FD-TMTO" && lk === "hotelKitchen" && d >= HISTORY_DAYS - 5) wasteToday = 3.5;
            wasteToday = Math.min(wasteToday, onHand);
            if (wasteToday > 0) {
              onHand -= wasteToday;
              movements.push({ itemId, locationId: loc[lk].id, qty: -wasteToday, type: "waste", reason: item.sku === "FD-TMTO" && d >= HISTORY_DAYS - 5 ? "Spoiled: walk-in cooler warm" : "Spoiled", unitCost: item.cost, source: "web", createdAt: at(day, 21) });
            }
          }
          onHand = Math.round(onHand * 1000) / 1000;
          levels.push({ itemId, locationId: loc[lk].id, onHand, parLevel: par, reorderPoint });
          if (item.expiry && onHand > 0) {
            // Milk at the hotel kitchen: a big lot close to its date, to show the expiry warning.
            const nearly = item.sku === "FD-MILK" && lk === "hotelKitchen";
            lots.push({ itemId, locationId: loc[lk].id, lotCode: `B${addDays(today, -3).replace(/-/g, "")}`, expiresOn: addDays(today, nearly ? 2 : Math.max(2, item.expiry - 1)), qty: onHand });
          }
        }
        // Central warehouse holds back-up stock of dry goods and drinks (some of it spare).
        if (["Food", "Beverages", "Bar"].includes(item.cat) && !item.cold && (!item.expiry || item.expiry > 20)) {
          const par = Math.ceil((totalDaily * 7) / item.pack[1]) * item.pack[1];
          const surplus = ["BV-SMPP", "BV-H2O", "FD-RICE", "BV-COKE", "BR-RUM"].includes(item.sku) ? 2.2 : 1.1;
          const onHand = Math.ceil((par * surplus) / item.pack[1]) * item.pack[1];
          movements.push({ itemId, locationId: loc.warehouse.id, qty: onHand, type: "adjust", reason: "Opening stock", unitCost: item.cost, source: "import", createdAt: at(start, 8) });
          levels.push({ itemId, locationId: loc.warehouse.id, onHand, parLevel: par, reorderPoint: Math.ceil(par * 0.4) });
          if (item.expiry) lots.push({ itemId, locationId: loc.warehouse.id, lotCode: "WH1", expiresOn: addDays(today, item.expiry), qty: onHand });
        }
      });

      // Beach bar: Red Horse ran low and its last count came up short (shows a reorder and a count alert).
      const redHorse = itemRows.find((r) => r.sku === "BV-RDHR")!;
      const rhLevel = levels.find((l) => l.itemId === redHorse.id && l.locationId === loc.beachBar.id)!;
      const rhExpected = Number(rhLevel.onHand);
      const rhCounted = Math.max(0, Math.round(rhExpected - Math.max(120, rhExpected * 0.4)));
      const countDay = addDays(today, -1);
      const [count] = await tx
        .insert(stockCountsTable)
        .values({ number: 1, locationId: loc.beachBar.id, status: "approved", scope: "selected", createdBy: "demo", submittedBy: "demo", approvedBy: "demo", approvedAt: at(countDay, 18), createdAt: at(countDay, 16) })
        .returning();
      await tx.insert(stockCountLinesTable).values({ countId: count!.id, itemId: redHorse.id, expected: rhExpected, counted: rhCounted, countedBy: "demo", countedAt: at(countDay, 17) });
      movements.push({ itemId: redHorse.id, locationId: loc.beachBar.id, qty: rhCounted - rhExpected, type: "count", reason: "Count #1", referenceType: "count", referenceId: count!.id, meta: { expected: rhExpected, counted: rhCounted }, source: "web", createdAt: at(countDay, 18) });
      rhLevel.onHand = rhCounted;

      for (let i = 0; i < movements.length; i += 1000) await tx.insert(stockMovementsTable).values(movements.slice(i, i + 1000));
      for (let i = 0; i < levels.length; i += 500) await tx.insert(stockLevelsTable).values(levels.slice(i, i + 500));
      if (lots.length) await tx.insert(stockLotsTable).values(lots);

      // Events and hotel occupancy
      await tx.insert(eventsTable).values([
        { propertyId: golf.id, name: "Coral Links Island Open", type: "tournament", startsOn: addDays(today, 9), endsOn: addDays(today, 11), expectedGuests: 180 },
        { propertyId: hotel.id, name: "Reyes–Tan wedding", type: "wedding", startsOn: addDays(today, 5), endsOn: addDays(today, 5), expectedGuests: 120 },
        { propertyId: beach.id, name: "Full-moon party", type: "other", startsOn: addDays(today, 12), endsOn: addDays(today, 12), expectedGuests: 250 },
      ]);
      await tx.insert(occupancyTable).values(
        Array.from({ length: 75 }, (_, i) => {
          const day = addDays(today, i - 60);
          const wd = new Date(`${day}T00:00:00Z`).getUTCDay();
          const base = wd === 5 || wd === 6 ? 92 : 70;
          return { propertyId: hotel.id, day, roomsOrCovers: Math.round(base + (rand() - 0.5) * 16 + (i > 60 ? 12 : 0)) };
        }),
      );

      // One purchase order already on its way on the next barge
      const coke = itemRows.find((r) => r.sku === "BV-COKE")!;
      const water = itemRows.find((r) => r.sku === "BV-H2O")!;
      const [po] = await tx
        .insert(purchaseOrdersTable)
        .values({ number: 1, supplierId: sup.drinks, deliverToLocationId: loc.poolBar.id, status: "sent", expectedOn: addDays(nextTue, 2), notes: "Standing weekly order", total: 10 * 24 * 32 + 8 * 24 * 14, createdBy: "demo", approvedBy: "demo" })
        .returning();
      const packOf = async (itemId: string) => (await tx.select().from(itemPacksTable).where(eq(itemPacksTable.itemId, itemId)).limit(1))[0]!;
      const cokePack = await packOf(coke.id);
      const waterPack = await packOf(water.id);
      await tx.insert(purchaseOrderLinesTable).values([
        { purchaseOrderId: po!.id, itemId: coke.id, packId: cokePack.id, qty: 10, unitSize: 24, unitCost: 24 * 32 },
        { purchaseOrderId: po!.id, itemId: water.id, packId: waterPack.id, qty: 8, unitSize: 24, unitCost: 24 * 14 },
      ]);
      logger.info({ items: itemRows.length, movements: movements.length, created }, "Demo company seeded");
    });
  });
}
