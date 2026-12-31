import { Router, type IRouter } from "express";
import { sql } from "drizzle-orm";
import { db, runAsSystem } from "@workspace/db";
import { isolationVerified } from "../lib/tenant-isolation";

const router: IRouter = Router();

router.get("/healthz", async (_req, res) => {
  try {
    await runAsSystem(() => db.execute(sql`SELECT 1`));
    const ok = isolationVerified();
    res.status(ok ? 200 : 503).json({ status: ok ? "ok" : "degraded", database: "ok", isolation: ok ? "verified" : "not verified" });
  } catch {
    res.status(503).json({ status: "down", database: "unreachable" });
  }
});

export default router;
