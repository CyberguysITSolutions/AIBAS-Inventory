/**
 * Signed platform API for AIBAS ACP (the same format AIBAS Ops uses):
 *
 *   X-AIBAS-Timestamp: <unix seconds>
 *   X-AIBAS-Signature: sha256=<hex HMAC-SHA256 of "<timestamp>.<raw body>">
 *
 * keyed with INVENTORY_PLATFORM_SECRET (= ACP_INVENTORY_SECRET in ACP).
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { eq, ne, and } from "drizzle-orm";
import { db, runAsSystem, tenantsTable, type Tenant } from "@workspace/db";

export const MAX_SKEW_SECONDS = 300;

export function signPlatform(secret: string, timestamp: string, rawBody: string): string {
  return `sha256=${createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex")}`;
}

/** Returns null when valid, or the reason it isn't. */
export function checkPlatformSignature(
  secret: string,
  timestamp: string | undefined,
  signature: string | undefined,
  rawBody: Buffer | string | undefined,
  nowMs = Date.now(),
): string | null {
  if (!timestamp || !/^\d{9,11}$/.test(timestamp)) return "missing or invalid timestamp";
  if (Math.abs(nowMs / 1000 - Number(timestamp)) > MAX_SKEW_SECONDS) return "timestamp too old or in the future";
  if (!signature || rawBody === undefined) return "missing signature";
  const expected = Buffer.from(signPlatform(secret, timestamp, rawBody.toString()));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return "bad signature";
  return null;
}

/** Create or rename a company, found by its ACP tenant ID first (whatever the slug). Safe to repeat. */
export async function provisionCompany(input: { tenantId: string; slug: string; name: string }): Promise<{ tenant: Tenant; created: boolean }> {
  return runAsSystem(async () => {
    const [existing] = await db.select().from(tenantsTable).where(eq(tenantsTable.id, input.tenantId)).limit(1);
    // A different company may already use the slug; then keep this company's own or add a suffix.
    const [slugOwner] = await db
      .select({ id: tenantsTable.id })
      .from(tenantsTable)
      .where(and(eq(tenantsTable.slug, input.slug), ne(tenantsTable.id, input.tenantId)))
      .limit(1);
    const slug = slugOwner ? `${input.slug}-${input.tenantId.slice(0, 8)}` : input.slug;
    if (existing) {
      const [updated] = await db
        .update(tenantsTable)
        .set({ name: input.name, slug: slugOwner ? existing.slug : slug })
        .where(eq(tenantsTable.id, input.tenantId))
        .returning();
      return { tenant: updated!, created: false };
    }
    const [created] = await db
      .insert(tenantsTable)
      .values({ id: input.tenantId, slug, name: input.name })
      .returning();
    return { tenant: created!, created: true };
  });
}
