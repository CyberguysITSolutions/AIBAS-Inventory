/**
 * Sign-in through ACP ("Sign in with AIBAS"), sign-out, who am I, and the
 * company picker for CyberGuys platform admins.
 */
import { Router, type IRouter, type Response } from "express";
import { asc, count, eq } from "drizzle-orm";
import { SwitchCompanyInput } from "@workspace/api-zod";
import { db, runAsSystem, tenantsTable, usersTable, withTenant, ROLES, type Role } from "@workspace/db";
import { config } from "../lib/config";
import {
  SESSION_COOKIE,
  SESSION_HOURS,
  STATE_COOKIE,
  cookieOptions,
  createSession,
  destroySession,
  requireAuth,
  setActiveTenant,
} from "../lib/auth";
import { exchangeCode, openState, pkcePair, randomToken, safeNext, sealState, verifyIdToken, TokenError } from "../lib/sso";
import { capabilitiesFor } from "../lib/permissions";
import { recordAudit } from "../lib/audit";
import { forbidden, handle, notFound, parse, HttpError } from "../lib/http";
import { logger } from "../lib/logger";
import { z } from "zod";

const router: IRouter = Router();
const redirectUri = () => `${config.appUrl}/api/auth/callback`;

function loginError(res: Response, code: string): void {
  res.redirect(302, `/login?error=${encodeURIComponent(code)}`);
}

router.get("/auth/login", (req, res) => {
  if (!config.acpUrl || !config.ssoClientSecret) {
    res.status(503).type("text/plain").send("Sign-in isn't configured yet: set ACP_URL and SSO_INVENTORY_CLIENT_SECRET.");
    return;
  }
  const { verifier, challenge } = pkcePair();
  const state = randomToken(18);
  const nonce = randomToken(18);
  res.cookie(
    STATE_COOKIE,
    sealState({ state, nonce, verifier, next: safeNext(req.query["next"]), exp: Date.now() + 10 * 60_000 }, config.sessionSecret),
    { ...cookieOptions(10 * 60_000), path: "/api/auth" },
  );
  const url = new URL(`${config.acpUrl}/api/sso/authorize`);
  url.search = new URLSearchParams({
    client_id: config.ssoClientId,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  res.redirect(302, url.toString());
});

router.get(
  "/auth/callback",
  handle(async (req, res) => {
    const saved = openState((req.cookies as Record<string, string>)[STATE_COOKIE], config.sessionSecret);
    res.clearCookie(STATE_COOKIE, { path: "/api/auth" });
    if (!saved || req.query["state"] !== saved.state) return loginError(res, "expired");
    if (req.query["error"]) return loginError(res, String(req.query["error_description"] || req.query["error"]).slice(0, 200));
    const code = req.query["code"];
    if (typeof code !== "string" || !config.acpUrl || !config.ssoClientSecret) return loginError(res, "invalid");

    let claims;
    try {
      const idToken = await exchangeCode(fetch, {
        acpUrl: config.acpUrl,
        clientId: config.ssoClientId,
        clientSecret: config.ssoClientSecret,
        code,
        redirectUri: redirectUri(),
        verifier: saved.verifier,
      });
      claims = verifyIdToken(idToken, {
        secret: config.ssoClientSecret,
        issuer: `${config.acpUrl}/api/sso`,
        audience: config.ssoClientId,
        nonce: saved.nonce,
      });
    } catch (error) {
      logger.warn({ err: error instanceof TokenError ? error.message : error }, "Sign-in failed");
      return loginError(res, "signin_failed");
    }

    const sessionBase = {
      acpUserId: claims.sub,
      email: claims.email,
      name: claims.name || claims.email,
      platformAdmin: Boolean(claims.platform_admin),
      homeTenantId: claims.tenant_id,
    };

    if (claims.platform_admin) {
      const token = await createSession({ ...sessionBase, activeTenantId: null });
      res.cookie(SESSION_COOKIE, token, cookieOptions(SESSION_HOURS * 3600_000));
      return res.redirect(302, "/choose-company");
    }

    const [tenant] = await runAsSystem(() => db.select().from(tenantsTable).where(eq(tenantsTable.id, claims.tenant_id)).limit(1));
    if (!tenant || tenant.status !== "active") return loginError(res, "not_set_up");

    const ok = await withTenant(tenant.id, async () => {
      const [existing] = await db.select().from(usersTable).where(eq(usersTable.acpUserId, claims.sub)).limit(1);
      if (existing && !existing.active) return false;
      if (existing) {
        await db
          .update(usersTable)
          .set({ email: claims.email, name: claims.name || existing.name, lastLoginAt: new Date() })
          .where(eq(usersTable.id, existing.id));
      } else {
        const [{ n }] = (await db.select({ n: count() }).from(usersTable)) as [{ n: number }];
        // The first person to sign in becomes the owner; everyone after starts read-only.
        const role: Role = Number(n) === 0 ? "owner" : "viewer";
        await db.insert(usersTable).values({
          acpUserId: claims.sub,
          email: claims.email,
          name: claims.name || claims.email,
          role,
          lastLoginAt: new Date(),
        });
      }
      return true;
    });
    if (!ok) return loginError(res, "account_disabled");

    const token = await createSession({ ...sessionBase, activeTenantId: tenant.id });
    res.cookie(SESSION_COOKIE, token, cookieOptions(SESSION_HOURS * 3600_000));
    await withTenant(tenant.id, () =>
      recordAudit(req, "sign_in", "user", claims.sub, { after: { email: claims.email } }, undefined, { id: claims.sub, email: claims.email }),
    );
    res.redirect(302, saved.next);
  }),
);

/**
 * Development only (DEV_LOGIN=true and not production): sign in as anyone, for
 * local testing and the end-to-end smoke test. Never available in production.
 */
const DevLoginInput = z.object({
  email: z.string().email(),
  tenantId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/).optional(),
  role: z.enum(ROLES).optional(),
  platformAdmin: z.boolean().optional(),
});
router.post(
  "/auth/dev-login",
  handle(async (req, res) => {
    if (!config.devLogin) throw notFound();
    const input = parse(DevLoginInput, req.body);
    const acpUserId = `dev:${input.email}`;
    if (!input.platformAdmin) {
      if (!input.tenantId) throw new HttpError(400, "tenantId required");
      await withTenant(input.tenantId, async () => {
        const [u] = await db.select().from(usersTable).where(eq(usersTable.acpUserId, acpUserId)).limit(1);
        if (!u) {
          await db.insert(usersTable).values({ acpUserId, email: input.email, name: input.email, role: input.role ?? "owner" });
        } else if (input.role) {
          await db.update(usersTable).set({ role: input.role }).where(eq(usersTable.id, u.id));
        }
      });
    }
    const token = await createSession({
      acpUserId,
      email: input.email,
      name: input.email,
      platformAdmin: Boolean(input.platformAdmin),
      homeTenantId: input.tenantId ?? null,
      activeTenantId: input.platformAdmin ? null : (input.tenantId ?? null),
    });
    res.cookie(SESSION_COOKIE, token, cookieOptions(SESSION_HOURS * 3600_000));
    res.json({ ok: true });
  }),
);

router.post(
  "/auth/logout",
  handle(async (req, res) => {
    await destroySession((req.cookies as Record<string, string>)[SESSION_COOKIE]);
    res.clearCookie(SESSION_COOKIE, { path: "/" });
    res.json({ ok: true });
  }),
);

router.get(
  "/auth/me",
  handle(async (req, res) => {
    const a = req.auth;
    if (!a) return res.json({ signedIn: false, signInConfigured: Boolean(config.acpUrl && config.ssoClientSecret), devLogin: config.devLogin });
    let company = null;
    if (a.tenantId) {
      const [t] = await db.select().from(tenantsTable).limit(1);
      if (t) company = { id: t.id, name: t.name, slug: t.slug, currency: t.currency, vatRatePercent: t.vatRate / 100, timezone: t.timezone, settings: t.settings };
    }
    return res.json({
      signedIn: true,
      user: { email: a.email, name: a.name, platformAdmin: a.platformAdmin, userId: a.userId },
      company,
      role: a.tenantId ? a.role : null,
      capabilities: a.tenantId ? capabilitiesFor(a.role) : [],
      propertyIds: a.propertyIds,
      needsCompany: !a.tenantId,
    });
  }),
);

/** Platform admins: list every company to choose from. */
router.get(
  "/auth/companies",
  requireAuth,
  handle(async (req, res) => {
    if (!req.auth!.platformAdmin) throw forbidden();
    const rows = await runAsSystem(() =>
      db.select({ id: tenantsTable.id, name: tenantsTable.name, slug: tenantsTable.slug, status: tenantsTable.status }).from(tenantsTable).orderBy(asc(tenantsTable.name)),
    );
    res.json(rows);
  }),
);

router.post(
  "/auth/switch",
  requireAuth,
  handle(async (req, res) => {
    const a = req.auth!;
    if (!a.platformAdmin) throw forbidden("Only CyberGuys platform admins can switch companies");
    const { tenantId } = parse(SwitchCompanyInput, req.body);
    const [tenant] = await runAsSystem(() => db.select().from(tenantsTable).where(eq(tenantsTable.id, tenantId)).limit(1));
    if (!tenant) throw notFound("Company not found");
    await setActiveTenant(a.session.id, tenantId);
    await withTenant(tenantId, () =>
      recordAudit(req, "platform_admin_switch", "tenant", tenantId, { after: { email: a.email, from: a.tenantId } }),
    );
    res.json({ ok: true, company: { id: tenant.id, name: tenant.name } });
  }),
);

export default router;
