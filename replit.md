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

## Run on Replit
- The `AIBAS Inventory` preview serves the React/Vite app at `/`; the `API Server` service handles `/api`.
- Replit provides `DATABASE_URL`. Initialize a new development database with `pnpm --filter @workspace/db run push`.
- ACP sign-in needs `APP_URL`, `ACP_URL`, `SSO_INVENTORY_CLIENT_SECRET`, and `SESSION_SECRET`. The signed company-provisioning API also needs `INVENTORY_PLATFORM_SECRET`.
- Store credentials in Replit Secrets. Keep development and production `APP_URL` values separate, and register each matching `/api/auth/callback` URL with ACP.
- Without ACP credentials, the development preview uses `DEV_LOGIN=true` and the `Replit Preview Test Company`. Sign in as `owner@demo.test`, leave Company tenant ID blank, then choose the test company. It includes two demo properties, two storage locations, four sample items, and opening stock. This development-only route is disabled in production.
- `SEED_DEMO=true` loads the demo company "Isla Demo Resort Group" (tenant `5eed0000-0000-4000-8000-00000000d3e0`): 4 properties, ~80 items, 10 weeks of history, a weekly barge, events. It loads once; a platform admin can pick it from the company list.
- AI suggestions (reorders, transfers, expiry, unusual activity) are computed in code and need no AI service. The Ask box needs Replit's OpenAI integration (`AI_INTEGRATIONS_OPENAI_*`) or `OPENAI_API_KEY`; calls are capped per company per month (Settings).
- Check the workspace with `pnpm run typecheck`.

## Tests
`DATABASE_URL=<throwaway db> pnpm --filter @workspace/api-server test` (push the schema first).
