import express, { type Express } from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import pinoHttp from "pino-http";
import { randomUUID } from "node:crypto";
import router from "./routes";
import { logger } from "./lib/logger";
import { config } from "./lib/config";
import { authenticate, requireCsrfHeader } from "./lib/auth";
import { errorHandler } from "./lib/http";

const app: Express = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");

app.use(
  pinoHttp({
    logger,
    genReqId: (req, res) => {
      const id = (req.headers["x-request-id"] as string | undefined)?.slice(0, 64) || randomUUID();
      res.setHeader("X-Request-Id", id);
      return id;
    },
    customProps: (req) => ({ tenantId: (req as express.Request).auth?.tenantId ?? null }),
    serializers: {
      req(req) {
        return { id: req.id, method: req.method, url: req.url?.split("?")[0] };
      },
      res(res) {
        return { statusCode: res.statusCode };
      },
    },
  }),
);
app.use(helmet());
app.use(cors({ origin: config.appUrl, credentials: true }));
app.use(
  express.json({
    limit: "2mb",
    verify: (req, _res, buf) => {
      // The platform API signs the raw body.
      (req as unknown as { rawBody?: Buffer }).rawBody = buf;
    },
  }),
);
app.use(express.urlencoded({ extended: false, limit: "100kb" }));
app.use(cookieParser());

const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 100, standardHeaders: "draft-7", legacyHeaders: false });
const apiLimiter = rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: "draft-7", legacyHeaders: false });
app.use("/api/auth", authLimiter);
app.use("/api", apiLimiter);

// The platform API is HMAC-signed and has no session; everything else may be signed in.
app.use("/api", (req, res, next) => (req.path.startsWith("/platform/") ? next() : requireCsrfHeader(req, res, next)));
app.use("/api", (req, res, next) => (req.path.startsWith("/platform/") ? next() : authenticate(req, res, next)));

app.use("/api", router);
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "not_found", message: "Not found" });
});
app.use(errorHandler);

export default app;
