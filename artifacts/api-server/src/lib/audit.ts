import type { Request } from "express";
import { auditLogTable, db, type Tx } from "@workspace/db";

/** Record a change. Runs in the request's company scope (or the given transaction). */
export async function recordAudit(
  req: Request,
  action: string,
  entity: string,
  entityId: string | null,
  change: { before?: unknown; after?: unknown } = {},
  tx?: Tx,
  actor?: { id: string; email: string },
): Promise<void> {
  const target = tx ?? db;
  await target.insert(auditLogTable).values({
    actorId: actor?.id ?? req.auth?.acpUserId ?? null,
    actorEmail: actor?.email ?? req.auth?.email ?? null,
    action,
    entity,
    entityId,
    before: (change.before ?? null) as object | null,
    after: (change.after ?? null) as object | null,
    ip: req.ip ?? null,
  });
}
