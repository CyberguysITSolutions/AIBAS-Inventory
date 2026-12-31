import { Router, type IRouter } from "express";
import { eq, and, desc, inArray, sql } from "drizzle-orm";
import {
  db,
  companiesTable,
  contactsTable,
  usersTable,
  districtsTable,
  ordersTable,
  shipmentsTable,
  ticketsTable,
  customerInventoryTable,
  productsTable,
} from "@workspace/db";
import {
  GetCustomerProfileResponse,
  GetDashboardSummaryResponse,
  UpdateCustomerSettingsBody,
  UpdateCustomerSettingsResponse,
  ListSuggestionsResponse,
  ListCustomerInventoryResponse,
  UpdateCustomerInventoryParams,
  UpdateCustomerInventoryBody,
  UpdateCustomerInventoryResponse,
} from "@workspace/api-zod";
import { getDemoCompanyId, num, numOrNull } from "../../lib/customer";

const router: IRouter = Router();

async function buildProfile(companyId: string) {
  const [company] = await db
    .select()
    .from(companiesTable)
    .where(eq(companiesTable.id, companyId));

  const contacts = await db
    .select()
    .from(contactsTable)
    .where(eq(contactsTable.companyId, companyId))
    .orderBy(desc(contactsTable.isPrimary));

  let primaryRep = null;
  if (company.primarySalesRep) {
    const [rep] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, company.primarySalesRep));
    if (rep) {
      primaryRep = {
        id: rep.id,
        name: rep.name,
        email: rep.email,
        phone: rep.phone,
        title: rep.title,
      };
    }
  }

  let district: string | null = null;
  if (company.districtId) {
    const [d] = await db
      .select()
      .from(districtsTable)
      .where(eq(districtsTable.id, company.districtId));
    district = d?.name ?? null;
  }

  return GetCustomerProfileResponse.parse({
    id: company.id,
    name: company.name,
    licenseNumber: company.licenseNumber,
    addressLine1: company.addressLine1,
    addressLine2: company.addressLine2,
    city: company.city,
    province: company.province,
    postalCode: company.postalCode,
    country: company.country,
    phone: company.phone,
    email: company.email,
    district,
    autoReorder: company.autoReorder ?? false,
    reorderThreshold: numOrNull(company.reorderThreshold),
    primaryRep,
    contacts: contacts.map((c) => ({
      id: c.id,
      name: c.name,
      title: c.title,
      email: c.email,
      phone: c.phone,
      isPrimary: c.isPrimary ?? false,
    })),
  });
}

router.get("/customer/me", async (_req, res): Promise<void> => {
  const companyId = await getDemoCompanyId();
  res.json(await buildProfile(companyId));
});

router.patch("/customer/settings", async (req, res): Promise<void> => {
  const parsed = UpdateCustomerSettingsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const companyId = await getDemoCompanyId();
  const update: Partial<typeof companiesTable.$inferInsert> = {};
  if (parsed.data.autoReorder !== undefined)
    update.autoReorder = parsed.data.autoReorder;
  if (parsed.data.reorderThreshold !== undefined)
    update.reorderThreshold = String(parsed.data.reorderThreshold);
  if (Object.keys(update).length > 0) {
    await db
      .update(companiesTable)
      .set(update)
      .where(eq(companiesTable.id, companyId));
  }
  res.json(UpdateCustomerSettingsResponse.parse(await buildProfile(companyId)));
});

router.get("/customer/dashboard", async (_req, res): Promise<void> => {
  const companyId = await getDemoCompanyId();

  const orders = await db
    .select()
    .from(ordersTable)
    .where(eq(ordersTable.companyId, companyId))
    .orderBy(desc(ordersTable.createdAt));

  const openOrders = orders.filter(
    (o) => !["delivered", "cancelled"].includes(o.status),
  ).length;
  const totalSpend = orders
    .filter((o) => o.status !== "cancelled")
    .reduce((sum, o) => sum + num(o.total), 0);

  const orderIds = orders.map((o) => o.id);
  let inTransitShipments = 0;
  if (orderIds.length > 0) {
    const shipments = await db
      .select()
      .from(shipmentsTable)
      .where(inArray(shipmentsTable.orderId, orderIds));
    inTransitShipments = shipments.filter((s) =>
      ["picked_up", "in_transit", "out_for_delivery"].includes(s.status ?? ""),
    ).length;
  }

  const inventory = await db
    .select()
    .from(customerInventoryTable)
    .where(eq(customerInventoryTable.companyId, companyId));
  const lowStockItems = inventory.filter((i) => {
    const threshold = numOrNull(i.reorderThreshold);
    return threshold != null && num(i.quantityOnHand) <= threshold;
  }).length;

  const openTicketsRows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(ticketsTable)
    .where(
      and(
        eq(ticketsTable.companyId, companyId),
        inArray(ticketsTable.status, ["open", "in_progress", "waiting"]),
      ),
    );
  const openTickets = openTicketsRows[0]?.count ?? 0;

  const recentActivity = orders.slice(0, 6).map((o) => ({
    id: o.id,
    type: "order",
    title: `Order ${o.orderNumber} ${o.status}`,
    detail: `Total ${num(o.total).toFixed(2)}`,
    timestamp: (o.createdAt ?? new Date()).toISOString(),
  }));

  res.json(
    GetDashboardSummaryResponse.parse({
      openOrders,
      inTransitShipments,
      lowStockItems,
      suggestionsCount: lowStockItems,
      openTickets,
      totalSpend,
      recentActivity,
    }),
  );
});

router.get("/customer/inventory", async (_req, res): Promise<void> => {
  const companyId = await getDemoCompanyId();
  const rows = await db
    .select({ inv: customerInventoryTable, product: productsTable })
    .from(customerInventoryTable)
    .innerJoin(
      productsTable,
      eq(customerInventoryTable.productId, productsTable.id),
    )
    .where(eq(customerInventoryTable.companyId, companyId))
    .orderBy(productsTable.name);

  res.json(
    ListCustomerInventoryResponse.parse(
      rows.map(({ inv, product }) => ({
        id: inv.id,
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        category: product.category,
        unitOfMeasure: product.unitOfMeasure,
        quantityOnHand: num(inv.quantityOnHand),
        reorderThreshold: numOrNull(inv.reorderThreshold),
        autoReorder: inv.autoReorder ?? false,
        lastUpdatedAt: inv.lastUpdatedAt?.toISOString() ?? null,
      })),
    ),
  );
});

router.patch("/customer/inventory/:id", async (req, res): Promise<void> => {
  const params = UpdateCustomerInventoryParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const parsed = UpdateCustomerInventoryBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const companyId = await getDemoCompanyId();

  const update: Partial<typeof customerInventoryTable.$inferInsert> = {};
  if (parsed.data.reorderThreshold !== undefined)
    update.reorderThreshold = String(parsed.data.reorderThreshold);
  if (parsed.data.autoReorder !== undefined)
    update.autoReorder = parsed.data.autoReorder;

  if (Object.keys(update).length > 0) {
    await db
      .update(customerInventoryTable)
      .set(update)
      .where(
        and(
          eq(customerInventoryTable.id, params.data.id),
          eq(customerInventoryTable.companyId, companyId),
        ),
      );
  }

  const [row] = await db
    .select({ inv: customerInventoryTable, product: productsTable })
    .from(customerInventoryTable)
    .innerJoin(
      productsTable,
      eq(customerInventoryTable.productId, productsTable.id),
    )
    .where(
      and(
        eq(customerInventoryTable.id, params.data.id),
        eq(customerInventoryTable.companyId, companyId),
      ),
    );

  if (!row) {
    res.status(404).json({ error: "Inventory item not found" });
    return;
  }

  res.json(
    UpdateCustomerInventoryResponse.parse({
      id: row.inv.id,
      productId: row.product.id,
      sku: row.product.sku,
      productName: row.product.name,
      category: row.product.category,
      unitOfMeasure: row.product.unitOfMeasure,
      quantityOnHand: num(row.inv.quantityOnHand),
      reorderThreshold: numOrNull(row.inv.reorderThreshold),
      autoReorder: row.inv.autoReorder ?? false,
      lastUpdatedAt: row.inv.lastUpdatedAt?.toISOString() ?? null,
    }),
  );
});

router.get("/customer/suggestions", async (_req, res): Promise<void> => {
  const companyId = await getDemoCompanyId();
  const rows = await db
    .select({ inv: customerInventoryTable, product: productsTable })
    .from(customerInventoryTable)
    .innerJoin(
      productsTable,
      eq(customerInventoryTable.productId, productsTable.id),
    )
    .where(eq(customerInventoryTable.companyId, companyId));

  const suggestions = rows
    .map(({ inv, product }) => ({
      product,
      stock: num(inv.quantityOnHand),
      threshold: numOrNull(inv.reorderThreshold),
    }))
    .filter(({ stock, threshold }) => threshold != null && stock <= threshold)
    .map(({ product, stock, threshold }) => {
      const target = (threshold ?? 0) * 2;
      const suggestedQuantity = Math.max(
        Math.ceil(target - stock),
        Math.ceil((threshold ?? 1) || 1),
      );
      const reason =
        stock <= 0
          ? "Out of stock — restock recommended"
          : `Stock (${stock}) at or below your reorder threshold (${threshold})`;
      return {
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        currentStock: stock,
        reorderThreshold: threshold,
        suggestedQuantity,
        reason,
        unitPrice: num(product.unitPrice),
      };
    });

  res.json(ListSuggestionsResponse.parse(suggestions));
});

export default router;
