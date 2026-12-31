/** Settings from the environment (Replit Secrets). Read once, checked at startup. */
export interface Config {
  appUrl: string;
  acpUrl: string | null;
  ssoClientId: string;
  ssoClientSecret: string | null;
  platformSecret: string | null;
  sessionSecret: string;
  production: boolean;
  seedDemo: boolean;
  /** Development only: sign in without ACP (never honoured in production). */
  devLogin: boolean;
  /** OpenAI-compatible endpoint for the Ask box (Replit AI Integrations or OpenAI). */
  ai: { baseUrl: string; apiKey: string; model: string } | null;
}

function trimSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env["NODE_ENV"] === "production";
  const sessionSecret = env["SESSION_SECRET"] ?? "";
  if (production && sessionSecret.length < 32) {
    throw new Error("SESSION_SECRET must be set to 32+ random characters in production");
  }
  const ssoClientSecret = env["SSO_INVENTORY_CLIENT_SECRET"] || null;
  if (ssoClientSecret && ssoClientSecret.length < 32) {
    throw new Error("SSO_INVENTORY_CLIENT_SECRET must be 32+ characters (the same value as in ACP)");
  }
  const platformSecret = env["INVENTORY_PLATFORM_SECRET"] || null;
  if (platformSecret && platformSecret.length < 32) {
    throw new Error("INVENTORY_PLATFORM_SECRET must be 32+ characters (the same value as ACP_INVENTORY_SECRET in ACP)");
  }
  return {
    appUrl: trimSlash(env["APP_URL"] || "http://localhost:8080"),
    acpUrl: env["ACP_URL"] ? trimSlash(env["ACP_URL"]) : null,
    ssoClientId: "inventory",
    ssoClientSecret,
    platformSecret,
    sessionSecret: sessionSecret || "development-only-session-secret-not-for-production",
    production,
    seedDemo: env["SEED_DEMO"] === "true",
    devLogin: !production && env["DEV_LOGIN"] === "true",
    ai: aiConfig(env),
  };
}

function aiConfig(env: NodeJS.ProcessEnv): Config["ai"] {
  const baseUrl = env["AI_INTEGRATIONS_OPENAI_BASE_URL"] || env["OPENAI_BASE_URL"] || (env["OPENAI_API_KEY"] ? "https://api.openai.com/v1" : "");
  const apiKey = env["AI_INTEGRATIONS_OPENAI_API_KEY"] || env["OPENAI_API_KEY"] || "";
  if (!baseUrl || !apiKey) return null;
  return { baseUrl: trimSlash(baseUrl), apiKey, model: env["AI_MODEL"] || "gpt-4o-mini" };
}

export const config = loadConfig();
