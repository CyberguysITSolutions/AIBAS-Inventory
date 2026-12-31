import { Router, type IRouter } from "express";
import { eq, and, desc, inArray, ilike, or } from "drizzle-orm";
import {
  db,
  companiesTable,
  contactsTable,
  districtsTable,
  ordersTable,
  orderItemsTable,
  ticketsTable,
  customerInventoryTable,
  productsTable,
} from "@workspace/db";
import {
  ListSalesCustomersQueryParams,
  ListSalesCustomersResponse,
  GetSalesCustomerParams,
  GetSalesCustomerResponse,
  CreateSalesOrderParams,
  CreateSalesOrderBody,
  CreateSalesOrderResponse,
} from "@workspace/api-zod";
import { getDemoSalesRepId } from "../../lib/sales";
import { num, numOrNull } from "../../lib/customer";

const router: IRouter = Router();

const TAX_RATE = 0.12;
const OPEN_TICKET_STATUSES = ["open", "in_progress", "waiting"];
const CLOSED_ORDER_STATUSES = ["delivered", "cancelled"];

function isLowStock(quantityOnHand: number, threshold: number | null): boolean {
  return threshold != null && quantityOnHand <= threshold;
}

router.get("/sales/customers", async (req, res): Promise<void> => {
  const query = ListSalesCustomersQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }
  const repId = await getDemoSalesRepId();

  const conditions = [eq(companiesTable.primarySalesRep, repId)];
  if (query.data.search) {
    const term = `%${query.data.search}%`;
    const match = or(
      ilike(companiesTable.name, term),
      ilike(companiesTable.city, term),
      ilike(companiesTable.province, term),
    );
    if (match) conditions.push(match);
  }

  const companies = await db
    .select()
    .from(companiesTable)
    .where(and(...conditions))
    .orderBy(companiesTable.name);

  const companyIds = companies.map((c) => c.id);

  const districtMap = new Map<string, string>();
  const districtIds = companies
    .map((c) => c.districtId)
    .filter((d): d is string => d != null);
  if (districtIds.length > 0) {
    const districts = await db
      .select()
      .from(districtsTable)
      .where(inArray(districtsTable.id, districtIds));
    for (const d of districts) districtMap.set(d.id, d.name);
  }

  const contactMap = new Map<string, typeof contactsTable.$inferSelect>();
  if (companyIds.length > 0) {
    const contacts = await db
      .select()
      .from(contactsTable)
      .where(inArray(contactsTable.companyId, companyIds))
      .orderBy(desc(contactsTable.isPrimary));
    for (const c of contacts) {
      if (!contactMap.has(c.companyId)) contactMap.set(c.companyId, c);
    }
  }

  const openOrders = new Map<string, number>();
  const totalSpend = new Map<string, number>();
  if (companyIds.length > 0) {
    const orders = await db
      .select()
      .from(ordersTable)
      .where(inArray(ordersTable.companyId, companyIds));
    for (const o of orders) {
      if (!CLOSED_ORDER_STATUSES.includes(o.status)) {
        openOrders.set(o.companyId, (openOrders.get(o.companyId) ?? 0) + 1);
      }
      if (o.status !== "cancelled") {
        totalSpend.set(
          o.companyId,
          (totalSpend.get(o.companyId) ?? 0) + num(o.total),
        );
      }
    }
  }

  const lowStock = new Map<string, number>();
  if (companyIds.length > 0) {
    const inventory = await db
      .select()
      .from(customerInventoryTable)
      .where(inArray(customerInventoryTable.companyId, companyIds));
    for (const i of inventory) {
      if (isLowStock(num(i.quantityOnHand), numOrNull(i.reorderThreshold))) {
        lowStock.set(i.companyId, (lowStock.get(i.companyId) ?? 0) + 1);
      }
    }
  }

  const openTickets = new Map<string, number>();
  if (companyIds.length > 0) {
    const tickets = await db
      .select()
      .from(ticketsTable)
      .where(
        and(
          inArray(ticketsTable.companyId, companyIds),
          inArray(ticketsTable.status, OPEN_TICKET_STATUSES),
        ),
      );
    for (const t of tickets) {
      if (t.companyId) {
        openTickets.set(t.companyId, (openTickets.get(t.companyId) ?? 0) + 1);
      }
    }
  }

  res.json(
    ListSalesCustomersResponse.parse(
      companies.map((c) => {
        const contact = contactMap.get(c.id);
        return {
          id: c.id,
          name: c.name,
          licenseNumber: c.licenseNumber,
          city: c.city,
          province: c.province,
          district: c.districtId ? (districtMap.get(c.districtId) ?? null) : null,
          phone: c.phone,
          email: c.email,
          primaryContact: contact
            ? {
                id: contact.id,
                name: contact.name,
                title: contact.title,
                email: contact.email,
                phone: contact.phone,
                isPrimary: contact.isPrimary ?? false,
              }
            : null,
          openOrders: openOrders.get(c.id) ?? 0,
          lowStockCount: lowStock.get(c.id) ?? 0,
          openTickets: openTickets.get(c.id) ?? 0,
          totalSpend: totalSpend.get(c.id) ?? 0,
        };
      }),
    ),
  );
});

async function getRepCompany(id: string, repId: string) {
  const [company] = await db
    .select()
    .from(companiesTable)
    .where(
      and(
        eq(companiesTable.id, id),
        eq(companiesTable.primarySalesRep, repId),
      ),
    );
  return company ?? null;
}

router.get("/sales/customers/:id", async (req, res): Promise<void> => {
  const params = GetSalesCustomerParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const repId = await getDemoSalesRepId();
  const company = await getRepCompany(params.data.id, repId);
  if (!company) {
    res.status(404).json({ error: "Customer not found" });
    return;
  }

  let district: string | null = null;
  if (company.districtId) {
    const [d] = await db
      .select()
      .from(districtsTable)
      .where(eq(districtsTable.id, company.districtId));
    district = d?.name ?? null;
  }

  const contacts = await db
    .select()
    .from(contactsTable)
    .where(eq(contactsTable.companyId, company.id))
    .orderBy(desc(contactsTable.isPrimary));

  const orders = await db
    .select()
    .from(ordersTable)
    .where(eq(ordersTable.companyId, company.id))
    .orderBy(desc(ordersTable.createdAt));

  const orderIds = orders.map((o) => o.id);
  const itemCounts = new Map<string, number>();
  if (orderIds.length > 0) {
    const items = await db
      .select({ orderId: orderItemsTable.orderId })
      .from(orderItemsTable)
      .where(inArray(orderItemsTable.orderId, orderIds));
    for (const i of items) {
      itemCounts.set(i.orderId, (itemCounts.get(i.orderId) ?? 0) + 1);
    }
  }
  const totalSpend = orders
    .filter((o) => o.status !== "cancelled")
    .reduce((sum, o) => sum + num(o.total), 0);

  const inventoryRows = await db
    .select({ inv: customerInventoryTable, product: productsTable })
    .from(customerInventoryTable)
    .innerJoin(
      productsTable,
      eq(customerInventoryTable.productId, productsTable.id),
    )
    .where(eq(customerInventoryTable.companyId, company.id))
    .orderBy(productsTable.name);
  const lowStockItems = inventoryRows
    .filter(({ inv }) =>
      isLowStock(num(inv.quantityOnHand), numOrNull(inv.reorderThreshold)),
    )
    .map(({ inv, product }) => ({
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
    }));

  const tickets = await db
    .select()
    .from(ticketsTable)
    .where(eq(ticketsTable.companyId, company.id))
    .orderBy(desc(ticketsTable.createdAt));

  res.json(
    GetSalesCustomerResponse.parse({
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
      totalSpend,
      contacts: contacts.map((c) => ({
        id: c.id,
        name: c.name,
        title: c.title,
        email: c.email,
        phone: c.phone,
        isPrimary: c.isPrimary ?? false,
      })),
      orders: orders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        status: o.status,
        type: o.type ?? "manual",
        total: num(o.total),
        itemCount: itemCounts.get(o.id) ?? 0,
        createdAt: (o.createdAt ?? new Date()).toISOString(),
      })),
      lowStockItems,
      tickets: tickets.map((t) => ({
        id: t.id,
        ticketNumber: t.ticketNumber,
        subject: t.subject,
        description: t.description,
        category: t.category,
        priority: (t.priority ?? "normal") as
          | "low"
          | "normal"
          | "high"
          | "urgent",
        status: (t.status ?? "open") as
          | "open"
          | "in_progress"
          | "waiting"
          | "resolved"
          | "closed",
        resolution: t.resolution,
        externalUrl: t.externalUrl,
        aibasHandled: t.aibasHandled ?? false,
        createdAt: (t.createdAt ?? new Date()).toISOString(),
        resolvedAt: t.resolvedAt?.toISOString() ?? null,
      })),
    }),
  );
});

router.post("/sales/customers/:id/orders", async (req, res): Promise<void> => {
  const params = CreateSalesOrderParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const parsed = CreateSalesOrderBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const repId = await getDemoSalesRepId();
  const company = await getRepCompany(params.data.id, repId);
  if (!company) {
    res.status(404).json({ error: "Customer not found" });
    return;
  }

  const productIds = parsed.data.items.map((i) => i.productId);
  const products = await db
    .select()
    .from(productsTable)
    .where(inArray(productsTable.id, productIds));
  const productMap = new Map(products.map((p) => [p.id, p]));

  for (const item of parsed.data.items) {
    if (!productMap.has(item.productId)) {
      res.status(400).json({ error: `Unknown product: ${item.productId}` });
      return;
    }
  }

  let subtotal = 0;
  const lineItems = parsed.data.items.map((item) => {
    const product = productMap.get(item.productId)!;
    const unitPrice = num(product.unitPrice);
    const lineTotal = unitPrice * item.quantity;
    subtotal += lineTotal;
    return {
      productId: item.productId,
      quantity: String(item.quantity),
      unitPrice: String(unitPrice),
      lineTotal: String(lineTotal),
    };
  });

  const tax = subtotal * TAX_RATE;
  const total = subtotal + tax;

  const now = new Date();
  const datePart = now.toISOString().slice(0, 10).replace(/-/g, "");
  const suffix = Math.floor(1000 + Math.random() * 9000);
  const orderNumber = `ORD-${datePart}-${suffix}`;

  const order = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(ordersTable)
      .values({
        orderNumber,
        companyId: company.id,
        salesRepId: repId,
        status: "pending",
        type: parsed.data.type ?? "suggested",
        subtotal: String(subtotal),
        tax: String(tax),
        total: String(total),
        notes: parsed.data.notes ?? null,
      })
      .returning();

    await tx.insert(orderItemsTable).values(
      lineItems.map((li) => ({
        orderId: created.id,
        productId: li.productId,
        quantity: li.quantity,
        unitPrice: li.unitPrice,
        lineTotal: li.lineTotal,
      })),
    );

    return created;
  });

  const items = await db
    .select({ item: orderItemsTable, product: productsTable })
    .from(orderItemsTable)
    .innerJoin(productsTable, eq(orderItemsTable.productId, productsTable.id))
    .where(eq(orderItemsTable.orderId, order.id));

  res.status(201).json(
    CreateSalesOrderResponse.parse({
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status as
        | "pending"
        | "confirmed"
        | "processing"
        | "shipped"
        | "delivered"
        | "cancelled",
      type: (order.type ?? "suggested") as
        | "manual"
        | "suggested"
        | "auto_reorder",
      subtotal: num(order.subtotal),
      tax: num(order.tax),
      total: num(order.total),
      notes: order.notes,
      createdAt: (order.createdAt ?? new Date()).toISOString(),
      shippedAt: order.shippedAt?.toISOString() ?? null,
      deliveredAt: order.deliveredAt?.toISOString() ?? null,
      items: items.map(({ item, product }) => ({
        id: item.id,
        productId: product.id,
        productName: product.name,
        sku: product.sku,
        quantity: num(item.quantity),
        unitPrice: num(item.unitPrice),
        lineTotal: num(item.lineTotal),
      })),
      shipment: null,
    }),
  );
});

export default router;
