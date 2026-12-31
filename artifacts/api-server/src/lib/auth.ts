/**
 * Sessions and the per-request sign-in check.
 *
 * The session cookie holds a random token; the database stores only its
 * SHA-256. Each authenticated request then runs inside withTenant(company),
 * so row-level security limits every query to that company.
 */
import { createHash } from "node:crypto";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { and, eq, lt } from "drizzle-orm";
import { db, runAsSystem, sessionsTable, usersTable, withTenant, type Role, type Session } from "@workspace/db";
import { config } from "./config";
import { randomToken } from "./sso";
import { HttpError } from "./http";

export const SESSION_COOKIE = "inv_session";
export const STATE_COOKIE = "inv_sso";
export const SESSION_HOURS = 12;
export const CSRF_HEADER = "x-aibas-request";

export interface Auth {
  session: Session;
  tenantId: string | null;
  acpUserId: string;
  email: string;
  name: string;
  platformAdmin: boolean;
  /** Users-table row ID (null for platform admins acting in a company). */
  userId: string | null;
  role: Role;
  /** null = every property; otherwise the properties this person may act on. */
  propertyIds: string[] | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: Auth;
    }
  }
}

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export function cookieOptions(maxAgeMs: number) {
  return {
    httpOnly: true,
    secure: config.production,
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeMs,
  };
}

export async function createSession(input: {
  acpUserId: string;
  email: string;
  name: string;
  platformAdmin: boolean;
  homeTenantId: string | null;
  activeTenantId: string | null;
}): Promise<string> {
  const token = randomToken(32);
  await runAsSystem(async () => {
    await db.delete(sessionsTable).where(lt(sessionsTable.expiresAt, new Date()));
    await db.insert(sessionsTable).values({
      id: hash(token),
      ...input,
      expiresAt: new Date(Date.now() + SESSION_HOURS * 3600_000),
    });
  });
  return token;
}

export async function destroySession(token: string | undefined): Promise<void> {
  if (!token) return;
  await runAsSystem(() => db.delete(sessionsTable).where(eq(sessionsTable.id, hash(token))));
}

export async function setActiveTenant(sessionId: string, tenantId: string): Promise<void> {
  await runAsSystem(() => db.update(sessionsTable).set({ activeTenantId: tenantId }).where(eq(sessionsTable.id, sessionId)));
}

async function loadSession(token: string): Promise<Session | null> {
  const [row] = await runAsSystem(() => db.select().from(sessionsTable).where(eq(sessionsTable.id, hash(token))).limit(1));
  if (!row || row.expiresAt.getTime() < Date.now()) return null;
  return row;
}

/** Owners and procurement see every property; other roles only their assigned ones. */
export function scopeForRole(role: Role, propertyIds: string[]): string[] | null {
  return role === "owner" || role === "procurement" || role === "viewer" ? null : propertyIds;
}

/**
 * Reads the session cookie and, when signed in to a company, runs the rest of
 * the request inside that company's scope. Never rejects: routes decide.
 */
export const authenticate: RequestHandler = (req, res, next) => {
  const token = (req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE];
  if (!token) return next();
  loadSession(token)
    .then(async (session) => {
      if (!session) {
        res.clearCookie(SESSION_COOKIE, { path: "/" });
        return next();
      }
      const base = {
        session,
        tenantId: session.activeTenantId,
        acpUserId: session.acpUserId,
        email: session.email,
        name: session.name,
        platformAdmin: session.platformAdmin,
      };
      if (!session.activeTenantId) {
        req.auth = { ...base, userId: null, role: "viewer", propertyIds: [] };
        return next();
      }
      const tenantId = session.activeTenantId;
      await withTenant(tenantId, async () => {
        if (session.platformAdmin) {
          req.auth = { ...base, userId: null, role: "owner", propertyIds: null };
        } else {
          const [user] = await db
            .select()
            .from(usersTable)
            .where(and(eq(usersTable.acpUserId, session.acpUserId), eq(usersTable.active, true)))
            .limit(1);
          if (!user) {
            req.auth = { ...base, tenantId: null, userId: null, role: "viewer", propertyIds: [] };
          } else {
            req.auth = { ...base, userId: user.id, role: user.role, propertyIds: scopeForRole(user.role, user.propertyIds) };
          }
        }
        // Continue the request inside this company's scope.
        next();
      });
    })
    .catch(next);
};

/** State-changing requests must carry X-AIBAS-Request: 1 (a cross-site form can't send it). */
export const requireCsrfHeader: RequestHandler = (req, _res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  if (req.get(CSRF_HEADER) !== "1") return next(new HttpError(403, "Missing X-AIBAS-Request header", "csrf_check_failed"));
  next();
};

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) return next(new HttpError(401, "Please sign in", "unauthenticated"));
  next();
}

export function requireCompany(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) return next(new HttpError(401, "Please sign in", "unauthenticated"));
  if (!req.auth.tenantId) return next(new HttpError(409, "Choose a company first", "choose_company"));
  next();
}

export function auth(req: Request): Auth {
  if (!req.auth || !req.auth.tenantId) throw new HttpError(401, "Please sign in", "unauthenticated");
  return req.auth;
}
