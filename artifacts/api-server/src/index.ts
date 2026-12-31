import app from "./app";
import { logger } from "./lib/logger";
import { ensureTenantIsolation } from "./lib/tenant-isolation";
import { config } from "./lib/config";

const rawPort = process.env["PORT"];
if (!rawPort) throw new Error("PORT environment variable is required but was not provided.");
const port = Number(rawPort);
if (Number.isNaN(port) || port <= 0) throw new Error(`Invalid PORT value: "${rawPort}"`);

async function main() {
  // Refuse to serve until company isolation is proven to be in place.
  await ensureTenantIsolation();
  if (config.seedDemo) {
    const { seedDemo } = await import("./lib/seed");
    await seedDemo();
  }
  if (!config.acpUrl || !config.ssoClientSecret) logger.warn("Sign-in is not configured (ACP_URL / SSO_INVENTORY_CLIENT_SECRET)");
  if (!config.platformSecret) logger.warn("Platform API is not configured (INVENTORY_PLATFORM_SECRET)");
  app.listen(port, (err) => {
    if (err) {
      logger.error({ err }, "Error listening on port");
      process.exit(1);
    }
    logger.info({ port }, "AIBAS Inventory API listening");
  });
}

main().catch((err) => {
  logger.fatal({ err }, "Startup failed");
  process.exit(1);
});
