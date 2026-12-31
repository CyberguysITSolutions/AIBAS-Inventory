# AIBAS Inventory

Multi-company, multi-property inventory with AI, part of the AIBAS Suite by CyberGuys IT Solutions.

## Layout (pnpm workspace)
- `artifacts/api-server`: Express 5 API at `/api` (port 8080)
- `artifacts/inventory-web`: React + Vite web app at `/`
- `lib/db`: Drizzle schema, company isolation (`tenancy.ts`), `pnpm --filter @workspace/db run push`
- `lib/api-zod`: request contracts shared by API and web app

## Rules
- Every tenant table has `tenant_id` (the ACP tenant UUID) and row-level security. Request code runs inside `withTenant`; cross-company work uses `runAsSystem`. Startup refuses to serve if isolation can't be verified.
- Only `artifacts/api-server/src/lib/ledger.ts` changes stock. `stock_movements` is append-only.
- Sign-in is ACP single sign-on only ("Sign in with AIBAS"). No local passwords.
- Roles are checked on the server (`lib/permissions.ts`).
- Do not add NOT NULL columns to populated tables without a default.

## Secrets
See `.env.example`.

## Tests
`DATABASE_URL=<throwaway db> pnpm --filter @workspace/api-server test` (push the schema first).
