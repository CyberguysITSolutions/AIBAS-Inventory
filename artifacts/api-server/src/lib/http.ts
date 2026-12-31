import type { NextFunction, Request, RequestHandler, Response } from "express";
import { ZodError, type ZodTypeAny, type z } from "zod";
import { TenantContextError } from "@workspace/db";
import { logger } from "./logger";

/** An error with an HTTP status and a message that is safe to show the user. */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, details?: unknown) => new HttpError(400, message, "bad_request", details);
export const notFound = (what = "Not found") => new HttpError(404, what, "not_found");
export const forbidden = (message = "You don't have permission to do that") => new HttpError(403, message, "forbidden");
export const conflict = (message: string) => new HttpError(409, message, "conflict");

/** Wrap an async route so errors reach the error handler. */
export function handle(fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler {
  return (req, res, next) => {
    fn(req, res).catch(next);
  };
}

export function parse<S extends ZodTypeAny>(schema: S, value: unknown): z.infer<S> {
  const result = schema.safeParse(value);
  if (!result.success) throw badRequest("Some fields are missing or invalid", result.error.flatten());
  return result.data;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Route parameter that must be a UUID (anything else is simply not found). */
export function idParam(req: Request, key = "id"): string {
  const value = req.params[key];
  if (typeof value !== "string" || !UUID.test(value)) throw notFound();
  return value;
}

interface PgError {
  code?: string;
  constraint?: string;
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.code ?? "error", message: err.message, details: err.details });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({ error: "bad_request", message: "Some fields are missing or invalid", details: err.flatten() });
    return;
  }
  if (err instanceof TenantContextError) {
    res.status(401).json({ error: "no_company", message: "Choose a company first" });
    return;
  }
  // Drizzle wraps driver errors; the PostgreSQL code is on the cause.
  const pg = ((err as { cause?: PgError })?.cause?.code ? (err as { cause: PgError }).cause : err) as PgError;
  if (pg?.code === "23505") {
    res.status(409).json({ error: "duplicate", message: "That already exists", constraint: pg.constraint });
    return;
  }
  if (pg?.code === "23503") {
    res.status(400).json({ error: "invalid_reference", message: "A linked record doesn't exist or is in use" });
    return;
  }
  if ((err as { type?: string })?.type === "entity.too.large") {
    res.status(413).json({ error: "too_large", message: "Request is too large" });
    return;
  }
  logger.error({ err, reqId: req.id }, "Unhandled error");
  res.status(500).json({ error: "server_error", message: "Something went wrong. Please try again." });
}
