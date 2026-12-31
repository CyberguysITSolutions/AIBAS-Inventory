import { Router, type IRouter } from "express";
import { eq, and, desc, inArray } from "drizzle-orm";
import {
  db,
  ordersTable,
  orderItemsTable,
  productsTable,
  shipmentsTable,
} from "@workspace/db";
import {
  ListOrdersQueryParams,
  ListOrdersResponse,
  CreateOrderBody,
  CreateOrderResponse,
  GetOrderParams,
  GetOrderResponse,
  ListShipmentsResponse,
} from "@workspace/api-zod";
import { getDemoCompanyId, num } from "../../lib/customer";

const router: IRouter = Router();

const TAX_RATE = 0.12;

function mapShipment(s: typeof shipmentsTable.$inferSelect, orderNumber: string) {
  return {
    id: s.id,
    orderId: s.orderId,
    orderNumber,
    trackingNumber: s.trackingNumber,
    carrier: s.carrier,
    status: (s.status ?? "pending") as
      | "pending"
      | "picked_up"
      | "in_transit"
      | "out_for_delivery"
      | "delivered"
      | "exception",
    estimatedDelivery: s.estimatedDelivery?.toISOString() ?? null,
    actualDelivery: s.actualDelivery?.toISOString() ?? null,
    trackingEvents: (s.trackingEvents ?? []).map((e) => ({
      timestamp: e.timestamp,
      location: e.location,
      status: e.status,
    })),
  };
}

async function buildOrderDetail(orderId: string, companyId: string) {
  const [order] = await db
    .select()
    .from(ordersTable)
    .where(and(eq(ordersTable.id, orderId), eq(ordersTable.companyId, companyId)));
  if (!order) return null;

  const items = await db
    .select({ item: orderItemsTable, product: productsTable })
    .from(orderItemsTable)
    .innerJoin(productsTable, eq(orderItemsTable.productId, productsTable.id))
    .where(eq(orderItemsTable.orderId, orderId));

  const [shipment] = await db
    .select()
    .from(shipmentsTable)
    .where(eq(shipmentsTable.orderId, orderId));

  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status as
      | "pending"
      | "confirmed"
      | "processing"
      | "shipped"
      | "delivered"
      | "cancelled",
    type: (order.type ?? "manual") as "manual" | "suggested" | "auto_reorder",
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
    shipment: shipment ? mapShipment(shipment, order.orderNumber) : null,
  };
}

router.get("/customer/orders", async (req, res): Promise<void> => {
  const query = ListOrdersQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }
  const companyId = await getDemoCompanyId();

  const conditions = [eq(ordersTable.companyId, companyId)];
  if (query.data.status) {
    conditions.push(eq(ordersTable.status, query.data.status));
  }

  const orders = await db
    .select()
    .from(ordersTable)
    .where(and(...conditions))
    .orderBy(desc(ordersTable.createdAt));

  const orderIds = orders.map((o) => o.id);
  const counts = new Map<string, number>();
  if (orderIds.length > 0) {
    const items = await db
      .select({ orderId: orderItemsTable.orderId })
      .from(orderItemsTable)
      .where(inArray(orderItemsTable.orderId, orderIds));
    for (const i of items) {
      counts.set(i.orderId, (counts.get(i.orderId) ?? 0) + 1);
    }
  }

  res.json(
    ListOrdersResponse.parse(
      orders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        status: o.status,
        type: o.type ?? "manual",
        total: num(o.total),
        itemCount: counts.get(o.id) ?? 0,
        createdAt: (o.createdAt ?? new Date()).toISOString(),
      })),
    ),
  );
});

router.post("/customer/orders", async (req, res): Promise<void> => {
  const parsed = CreateOrderBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const companyId = await getDemoCompanyId();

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
        companyId,
        status: "pending",
        type: "manual",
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

  const detail = await buildOrderDetail(order.id, companyId);
  res.status(201).json(CreateOrderResponse.parse(detail));
});

router.get("/customer/orders/:id", async (req, res): Promise<void> => {
  const params = GetOrderParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const companyId = await getDemoCompanyId();
  const detail = await buildOrderDetail(params.data.id, companyId);
  if (!detail) {
    res.status(404).json({ error: "Order not found" });
    return;
  }
  res.json(GetOrderResponse.parse(detail));
});

router.get("/customer/shipments", async (_req, res): Promise<void> => {
  const companyId = await getDemoCompanyId();
  const rows = await db
    .select({ shipment: shipmentsTable, order: ordersTable })
    .from(shipmentsTable)
    .innerJoin(ordersTable, eq(shipmentsTable.orderId, ordersTable.id))
    .where(eq(ordersTable.companyId, companyId))
    .orderBy(desc(shipmentsTable.createdAt));

  res.json(
    ListShipmentsResponse.parse(
      rows.map(({ shipment, order }) =>
        mapShipment(shipment, order.orderNumber),
      ),
    ),
  );
});

export default router;
