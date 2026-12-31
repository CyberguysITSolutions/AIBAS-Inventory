import { Router, type IRouter } from "express";
import { eq, and, desc, inArray } from "drizzle-orm";
import {
  db,
  usersTable,
  districtsTable,
  companiesTable,
  ordersTable,
  ticketsTable,
  customerInventoryTable,
  productsTable,
} from "@workspace/db";
import {
  GetSalesProfileResponse,
  GetSalesDashboardResponse,
  ListSalesAlertsResponse,
} from "@workspace/api-zod";
import { getDemoSalesRepId } from "../../lib/sales";
import { num, numOrNull } from "../../lib/customer";

const router: IRouter = Router();

const OPEN_TICKET_STATUSES = ["open", "in_progress", "waiting"];
const CLOSED_ORDER_STATUSES = ["delivered", "cancelled"];

function isLowStock(quantityOnHand: number, threshold: number | null): boolean {
  return threshold != null && quantityOnHand <= threshold;
}

async function getRepCompanyIds(repId: string): Promise<string[]> {
  const companies = await db
    .select({ id: companiesTable.id })
    .from(companiesTable)
    .where(eq(companiesTable.primarySalesRep, repId));
  return companies.map((c) => c.id);
}

router.get("/sales/me", async (_req, res): Promise<void> => {
  const repId = await getDemoSalesRepId();
  const [rep] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, repId));
  if (!rep) {
    res.status(404).json({ error: "Sales rep not found" });
    return;
  }

  let district: string | null = null;
  if (rep.districtId) {
    const [d] = await db
      .select()
      .from(districtsTable)
      .where(eq(districtsTable.id, rep.districtId));
    district = d?.name ?? null;
  }

  const companyIds = await getRepCompanyIds(repId);

  res.json(
    GetSalesProfileResponse.parse({
      id: rep.id,
      name: rep.name,
      email: rep.email,
      phone: rep.phone,
      title: rep.title,
      district,
      customerCount: companyIds.length,
    }),
  );
});

router.get("/sales/dashboard", async (_req, res): Promise<void> => {
  const repId = await getDemoSalesRepId();
  const companyIds = await getRepCompanyIds(repId);

  let openOrders = 0;
  let monthRevenue = 0;
  let lowStockAlerts = 0;
  let openTickets = 0;
  let recentActivity: {
    id: string;
    type: string;
    title: string;
    detail: string | null;
    timestamp: string;
  }[] = [];

  if (companyIds.length > 0) {
    const companyNames = new Map<string, string>();
    const companies = await db
      .select({ id: companiesTable.id, name: companiesTable.name })
      .from(companiesTable)
      .where(inArray(companiesTable.id, companyIds));
    for (const c of companies) companyNames.set(c.id, c.name);

    const orders = await db
      .select()
      .from(ordersTable)
      .where(inArray(ordersTable.companyId, companyIds))
      .orderBy(desc(ordersTable.createdAt));

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    for (const o of orders) {
      if (!CLOSED_ORDER_STATUSES.includes(o.status)) openOrders += 1;
      if (
        o.status !== "cancelled" &&
        o.createdAt &&
        o.createdAt >= monthStart
      ) {
        monthRevenue += num(o.total);
      }
    }

    recentActivity = orders.slice(0, 8).map((o) => ({
      id: o.id,
      type: "order",
      title: `${companyNames.get(o.companyId) ?? "Customer"} — order ${o.orderNumber} ${o.status}`,
      detail: `Total ${num(o.total).toFixed(2)}`,
      timestamp: (o.createdAt ?? new Date()).toISOString(),
    }));

    const inventory = await db
      .select()
      .from(customerInventoryTable)
      .where(inArray(customerInventoryTable.companyId, companyIds));
    lowStockAlerts = inventory.filter((i) =>
      isLowStock(num(i.quantityOnHand), numOrNull(i.reorderThreshold)),
    ).length;

    const tickets = await db
      .select()
      .from(ticketsTable)
      .where(
        and(
          inArray(ticketsTable.companyId, companyIds),
          inArray(ticketsTable.status, OPEN_TICKET_STATUSES),
        ),
      );
    openTickets = tickets.length;
  }

  res.json(
    GetSalesDashboardResponse.parse({
      customerCount: companyIds.length,
      openOrders,
      lowStockAlerts,
      openTickets,
      monthRevenue,
      recentActivity,
    }),
  );
});

router.get("/sales/alerts", async (_req, res): Promise<void> => {
  const repId = await getDemoSalesRepId();
  const companyIds = await getRepCompanyIds(repId);

  if (companyIds.length === 0) {
    res.json(ListSalesAlertsResponse.parse([]));
    return;
  }

  const companyMap = new Map<
    string,
    { name: string; city: string | null; province: string | null }
  >();
  const companies = await db
    .select()
    .from(companiesTable)
    .where(inArray(companiesTable.id, companyIds));
  for (const c of companies) {
    companyMap.set(c.id, { name: c.name, city: c.city, province: c.province });
  }

  const rows = await db
    .select({ inv: customerInventoryTable, product: productsTable })
    .from(customerInventoryTable)
    .innerJoin(
      productsTable,
      eq(customerInventoryTable.productId, productsTable.id),
    )
    .where(inArray(customerInventoryTable.companyId, companyIds));

  const alerts = rows
    .map(({ inv, product }) => ({
      inv,
      product,
      quantityOnHand: num(inv.quantityOnHand),
      threshold: numOrNull(inv.reorderThreshold),
    }))
    .filter(({ quantityOnHand, threshold }) =>
      isLowStock(quantityOnHand, threshold),
    )
    .map(({ inv, product, quantityOnHand, threshold }) => {
      const company = companyMap.get(inv.companyId);
      return {
        companyId: inv.companyId,
        companyName: company?.name ?? "Customer",
        city: company?.city ?? null,
        province: company?.province ?? null,
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        category: product.category,
        quantityOnHand,
        reorderThreshold: threshold,
        autoReorder: inv.autoReorder ?? false,
      };
    })
    .sort((a, b) => a.quantityOnHand - b.quantityOnHand);

  res.json(ListSalesAlertsResponse.parse(alerts));
});

export default router;
