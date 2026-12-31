import { Router, type IRouter } from "express";
import { eq, ilike, and, asc, type SQL } from "drizzle-orm";
import { db, productsTable, inventoryTable } from "@workspace/db";
import {
  ListSalesCatalogQueryParams,
  ListSalesCatalogResponse,
} from "@workspace/api-zod";
import { num, availabilityFor } from "../../lib/customer";

const router: IRouter = Router();

router.get("/sales/catalog", async (req, res): Promise<void> => {
  const query = ListSalesCatalogQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }

  const conditions: SQL[] = [eq(productsTable.isActive, true)];
  if (query.data.search) {
    conditions.push(ilike(productsTable.name, `%${query.data.search}%`));
  }
  if (query.data.category) {
    conditions.push(eq(productsTable.category, query.data.category));
  }

  const rows = await db
    .select({ product: productsTable, inv: inventoryTable })
    .from(productsTable)
    .leftJoin(inventoryTable, eq(inventoryTable.productId, productsTable.id))
    .where(and(...conditions))
    .orderBy(asc(productsTable.name));

  res.json(
    ListSalesCatalogResponse.parse(
      rows.map(({ product, inv }) => {
        const onHand = num(inv?.quantityOnHand);
        const reserved = num(inv?.quantityReserved);
        const reorderPoint = num(inv?.reorderPoint);
        const available = Math.max(onHand - reserved, 0);
        return {
          id: product.id,
          sku: product.sku,
          name: product.name,
          description: product.description,
          category: product.category,
          unitOfMeasure: product.unitOfMeasure,
          unitPrice: num(product.unitPrice),
          requiresCold: product.requiresCold ?? false,
          availability: availabilityFor(available, reorderPoint),
          quantityAvailable: available,
        };
      }),
    ),
  );
});

export default router;
