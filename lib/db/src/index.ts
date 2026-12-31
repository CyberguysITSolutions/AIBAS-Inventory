import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema";
import { TenantPool } from "./tenancy";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL must be set. Did you forget to provision a database?");
}

// Every query is limited to the request's company by row-level security (see tenancy.ts).
export const pool = new TenantPool({ connectionString: process.env.DATABASE_URL, max: 10 });
export const db = drizzle(pool, { schema });
export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export * from "./schema";
export * from "./tenancy";
