/**
 * POST /api/platform/companies — AIBAS ACP sets up a company here
 * (HMAC-signed with INVENTORY_PLATFORM_SECRET; see lib/platform.ts).
 */
import { Router, type IRouter } from "express";
import rateLimit from "express-rate-limit";
import { PlatformCompanyInput } from "@workspace/api-zod";
import { config } from "../lib/config";
import { checkPlatformSignature, provisionCompany } from "../lib/platform";
import { handle, parse } from "../lib/http";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const limiter = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: "draft-7", legacyHeaders: false });

router.post(
  "/platform/companies",
  limiter,
  handle(async (req, res) => {
    if (!config.platformSecret) {
      res.status(503).json({ error: "Platform API is not configured" });
      return;
    }
    const problem = checkPlatformSignature(
      config.platformSecret,
      req.get("x-aibas-timestamp"),
      req.get("x-aibas-signature"),
      (req as { rawBody?: Buffer }).rawBody,
    );
    if (problem) {
      logger.warn({ problem }, "Platform request refused");
      res.status(401).json({ error: "Invalid signature" });
      return;
    }
    const input = parse(PlatformCompanyInput, req.body);
    const { tenant, created } = await provisionCompany(input);
    logger.info({ tenantId: tenant.id, created }, created ? "Company set up by ACP" : "Company updated by ACP");
    res.status(201).json({ company: { id: tenant.id, tenantId: tenant.id, slug: tenant.slug, name: tenant.name, created } });
  }),
);

export default router;
