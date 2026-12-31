/** Users and roles, company settings, and the audit log (owners). */
import { Router, type IRouter } from "express";
import { and, asc, desc, eq, inArray, lt } from "drizzle-orm";
import { SettingsInput, UserUpdateInput } from "@workspace/api-zod";
import { auditLogTable, db, propertiesTable, tenantsTable, usersTable } from "@workspace/db";
import { auth, requireCompany } from "../lib/auth";
import { requireCapability } from "../lib/permissions";
import { recordAudit } from "../lib/audit";
import { badRequest, handle, idParam, notFound, parse } from "../lib/http";

const router: IRouter = Router();
router.use(["/users", "/settings", "/audit"], requireCompany);

router.get(
  "/users",
  handle(async (req, res) => {
    requireCapability(auth(req), "users");
    res.json(await db.select().from(usersTable).orderBy(asc(usersTable.name)));
  }),
);

router.patch(
  "/users/:id",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "users");
    const id = idParam(req);
    const input = parse(UserUpdateInput, req.body);
    const [before] = await db.select().from(usersTable).where(eq(usersTable.id, id)).limit(1);
    if (!before) throw notFound();
    if (input.propertyIds?.length) {
      const found = await db.select({ id: propertiesTable.id }).from(propertiesTable).where(inArray(propertiesTable.id, input.propertyIds));
      if (found.length !== new Set(input.propertyIds).size) throw badRequest("Unknown property");
    }
    // Keep at least one active owner.
    const losingOwner = before.role === "owner" && ((input.role && input.role !== "owner") || input.active === false);
    if (losingOwner) {
      const owners = await db.select({ id: usersTable.id }).from(usersTable).where(and(eq(usersTable.role, "owner"), eq(usersTable.active, true)));
      if (owners.length <= 1) throw badRequest("The company needs at least one active owner");
    }
    const [row] = await db.update(usersTable).set(input).where(eq(usersTable.id, id)).returning();
    await recordAudit(req, "update", "user", id, { before: { role: before.role, propertyIds: before.propertyIds, active: before.active }, after: input });
    res.json(row);
  }),
);

router.get(
  "/settings",
  handle(async (_req, res) => {
    const [t] = await db.select().from(tenantsTable).limit(1);
    if (!t) throw notFound();
    res.json({ id: t.id, name: t.name, slug: t.slug, currency: t.currency, vatRatePercent: t.vatRate / 100, timezone: t.timezone, settings: t.settings });
  }),
);

router.patch(
  "/settings",
  handle(async (req, res) => {
    const a = auth(req);
    requireCapability(a, "settings");
    const input = parse(SettingsInput, req.body);
    const [before] = await db.select().from(tenantsTable).limit(1);
    if (!before) throw notFound();
    const [row] = await db
      .update(tenantsTable)
      .set({
        ...(input.name ? { name: input.name } : {}),
        ...(input.currency ? { currency: input.currency } : {}),
        ...(input.vatRatePercent != null ? { vatRate: Math.round(input.vatRatePercent * 100) } : {}),
        ...(input.timezone ? { timezone: input.timezone } : {}),
        ...(input.settings ? { settings: { ...before.settings, ...input.settings } } : {}),
      })
      .where(eq(tenantsTable.id, before.id))
      .returning();
    await recordAudit(req, "update", "settings", before.id, { before: { settings: before.settings }, after: input });
    res.json({ id: row!.id, name: row!.name, currency: row!.currency, vatRatePercent: row!.vatRate / 100, timezone: row!.timezone, settings: row!.settings });
  }),
);

router.get(
  "/audit",
  handle(async (req, res) => {
    requireCapability(auth(req), "audit");
    const before = typeof req.query["before"] === "string" ? new Date(req.query["before"]) : null;
    const rows = await db
      .select()
      .from(auditLogTable)
      .where(before && !Number.isNaN(before.getTime()) ? lt(auditLogTable.createdAt, before) : undefined)
      .orderBy(desc(auditLogTable.createdAt))
      .limit(200);
    res.json(rows);
  }),
);

export default router;
