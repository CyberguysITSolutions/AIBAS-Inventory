# GXI Distribution Platform

GXI's international pharmaceutical distribution platform, made of two web portals over a shared Express API:
- **Customer Portal** — pharmacy/clinic customers view order history, GXI inventory levels, track shipments, see suggested purchases, manage auto-reorder thresholds, view their sales contact, and submit support tickets.
- **Sales Portal** — GXI sales reps view their assigned customers (with contact info + location), orders, low-stock alerts, and tickets, and push suggested purchase orders to customers.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (workflow: `artifacts/api-server: API Server`)
- `pnpm --filter @workspace/customer-portal run dev` — run the customer web portal (workflow: `artifacts/customer-portal: web`)
- `pnpm --filter @workspace/sales-portal run dev` — run the sales web portal (workflow: `artifacts/sales-portal: web`)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run typecheck:libs` — rebuild composite lib declarations (run after editing `lib/*`)
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Frontend: React + Vite + wouter + TanStack Query + shadcn/ui + Tailwind v4
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)

## Where things live

- API contract (source of truth): `lib/api-spec/openapi.yaml`
- DB schema (source of truth): `lib/db/src/schema/*.ts` (11 tables) + `index.ts` barrel
- Generated API hooks: `@workspace/api-client-react`; Zod schemas: `@workspace/api-zod`
- Backend routes: `artifacts/api-server/src/routes/customer/{account,catalog,orders,tickets}.ts` + `routes/sales/{dashboard,catalog,customers}.ts`, each with an `index.ts` barrel
- Backend helpers: `artifacts/api-server/src/lib/customer.ts` (incl. `num()`/`numOrNull()`); sales helpers: `src/lib/sales.ts` (`getDemoSalesRepId()`)
- Customer portal pages: `artifacts/customer-portal/src/pages/*`; layout: `src/components/layout/Shell.tsx`; theme: `src/index.css`
- Sales portal pages: `artifacts/sales-portal/src/pages/{dashboard,customers,customer-detail,alerts}.tsx`; shares the same Shell/theme/format conventions as the customer portal

## Architecture decisions

- Contract-first: define endpoints in `openapi.yaml`, run codegen, then implement server (validates with Zod) and client (uses generated hooks).
- Customer portal is scoped to ONE demo company via `getDemoCompanyId()` (first company by `createdAt`, cached) — no auth/multi-tenancy yet.
- Sales portal is scoped to ONE demo rep via `getDemoSalesRepId()` (first user with role `sales_rep`, cached); customers are those whose `primarySalesRep` matches. No auth yet.
- Sales endpoints live under `/sales/*` (tag `sales`); reps create orders via POST `/sales/customers/{id}/orders` (reuses `OrderInput`, reads optional `type` — `suggested` for pushed reorders, `manual` for rep-placed catalog orders, defaults `suggested` — sets `salesRepId` in a `db.transaction`). Sales browse the catalog via GET `/sales/catalog` (same products/availability as `/customer/catalog`).
- Mock/seed data only — no real SAP/Twilio integrations. Data model mirrors the GXI `schema.sql`.
- Drizzle numeric columns return as strings; convert via `num()`/`numOrNull()` and write with `String(n)`.
- VAT is 12% (Philippines); order totals computed server-side.

## Product

Single-tenant customer portal: Dashboard (KPIs, recent activity, sales contact), Catalog (search + cart-based ordering), Orders (list + detail with shipment tracker), Shipments (tracking-event timeline), Inventory (per-product thresholds + auto-reorder), Suggested Purchases (one-click reorder), Support Tickets (submit new tickets + track), Account Settings (account-wide auto-reorder defaults + facility profile).

Single-rep sales portal: Dashboard (territory KPIs + month revenue + recent activity), Customers (searchable cards with contact/location + open-order/low-stock/ticket counts), Customer Detail (location, contacts, account, low-stock items, tickets with Zoho links, order history, "Push Suggested Order" dialog for low-stock reorders + "Place Order" dialog for catalog-based orders), Low-Stock Alerts (cross-customer, most-urgent-first).

## User preferences

- No emojis anywhere in the UI.

## Gotchas

- Drizzle schema property keys are camelCase (e.g. `companiesTable.primarySalesRep`) even though DB columns are snake_case. Always use camelCase for table props and row fields.
- After editing `lib/*` packages, run `pnpm run typecheck:libs` before leaf typechecks — stale lib declarations show up as "missing export" errors.
- Generated client hooks call `/api/customer/*` (the spec's `servers.url` is `/api`); the shared proxy routes by path.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
