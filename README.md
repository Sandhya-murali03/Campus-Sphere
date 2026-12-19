# CampusSphere — A Smarter Food Experience for India's College Campuses

CampusSphere is a full-stack campus food ecosystem built with **React + TypeScript + Vite**, **Express + Socket.IO**, **PostgreSQL (Cloud SQL)**, **Drizzle ORM**, **Firebase Authentication**, **Leaflet + OpenStreetMap**, and optional **Gemini** & **Razorpay** integrations.

## Modules

- **Student Dashboard (`/`)**: Campus announcements, order spend vs. budget, active orders, nearby kitchens, and popular live dishes.
- **BudgetBite AI (`/budgetbite`)**: Transparent rule-based meal ranking from PostgreSQL plus optional server-side Gemini conversational recommendations grounded strictly in live menu items.
- **CrowdCrave (`/crowdcrave`)**: Real-time group deals with Socket.IO updates, restaurant approval gating, duplicate-join prevention, and individual server-priced checkout.
- **CampusPods (`/campuspods`)**: Verified campus pickup points on OpenStreetMap with permission-based live delivery partner GPS tracking (`navigator.geolocation.watchPosition`). Displays **Location unavailable** whenever no real coordinate is being shared.
- **CampusFeast (`/campusfeast`)**: College event catering planner with a transparent 10% buffer demand-estimation formula, restaurant quotation requests, and admin approval workflow.
- **Role Dashboards**: Restaurant Partner (`/partner`), Mobile-first Delivery Partner (`/delivery`), and Campus/Super Admin (`/admin`).
- **API Docs**: OpenAPI / Swagger UI at `/api/docs`.

## Note on Database & Authentication

This application runs on **Cloud SQL for PostgreSQL** using **Drizzle ORM** (`src/db/schema.ts`) and **Firebase Authentication** (cryptographically verified server-side via `firebase-admin`). All 21 relational tables, foreign keys, unique constraints, and indexes are persisted in PostgreSQL.

## Environment Variables

Copy `.env.example` and configure secrets in your hosting environment (never commit real keys):

- `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`
- `SUPER_ADMIN_EMAIL` (grants initial `super_admin` access to your verified sign-in email)
- `GEMINI_API_KEY` (enables conversational BudgetBite AI grounded in live menus)
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (enables test-mode Razorpay payments and HMAC webhook verification)
- `EMAIL_API_KEY`, `EMAIL_FROM` (optional transactional email provider)

## Commands

```bash
npm run dev        # Start Express + Socket.IO + Vite dev server on :3000
npm run lint       # TypeScript typecheck
npm test           # Run domain logic & payment HMAC unit tests
npm run build      # Build frontend bundle into dist/
npm run db:seed    # Run idempotent PostgreSQL catalog seed
```

See `docs/DEPLOYMENT.md` for deployment verification steps and credential checklist.
