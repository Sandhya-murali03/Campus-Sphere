# Deployment & Integration Checklist

## Verified External Requirements

| Integration | Status in Code | Required Secrets (`Settings > Secrets`) |
| --- | --- | --- |
| Cloud SQL PostgreSQL (Drizzle ORM) | Connected & migrated (21 tables) | Managed automatically via `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME` |
| Firebase Auth (Google Sign-In) | Connected & verified server-side | Configured in `firebase-applet-config.json` |
| Firebase Email/Password | Wired on client; enable provider in Firebase Console | Enable Email/Password in Firebase Auth console |
| BudgetBite AI (Gemini) | Server-side `/api/budgetbite/recommend` wired | `GEMINI_API_KEY` |
| Razorpay (Test Mode) | Order creation, Checkout modal, HMAC verify & webhook wired | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` |
| Resend Transactional Email | Welcome, order confirmation, status update, receipt & password reset wired | `RESEND_API_KEY`, `RESEND_FROM_EMAIL` |
| Cloudinary Image Uploads | Signed upload endpoint + Partner Dashboard upload UI wired | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` |
| Admin Role Bootstrap | Checked dynamically on auth sync | `SUPER_ADMIN_EMAIL` |
| Strict CORS Allowlist | Blocks `*` and untrusted production origins | `APP_URL`, `CORS_ALLOWED_ORIGINS` |
| Live GPS Tracking | Real `navigator.geolocation.watchPosition` + Socket.IO | Browser location permission on partner device (HTTPS) |
| OpenStreetMap + Leaflet | Connected with OSM attribution | None |

> **Note on `RAYPAY_ID`:** `RAYPAY_ID` is not referenced anywhere in the codebase and is not mapped to Razorpay. Confirm whether it is a typo for `RAZORPAY_KEY_ID` or an intentional third-party integration.

## Exact Configuration Values

- **CORS origins (`CORS_ALLOWED_ORIGINS`)**: Comma-separated list of exact origins (no trailing slash, no `*`), including your deployed frontend URL and preview URL:
  - `https://ais-dev-hxac3f5i2xdm7jvbbhwzwl-1039728302330.asia-southeast1.run.app`
  - `https://ais-pre-hxac3f5i2xdm7jvbbhwzwl-1039728302330.asia-southeast1.run.app`
- **Razorpay webhook URL**: `<APP_URL>/api/payments/razorpay/webhook` (subscribe to `payment.captured`).

## Post-Deployment Verification Steps

1. Confirm `GET /api/health` returns `status: "ok"` and expected boolean flags.
2. Sign in as `SUPER_ADMIN_EMAIL`, open `/admin`, review **Integrations & secrets health**, and click **Test configured integrations**.
3. Open `/api/docs` to verify Swagger/OpenAPI documentation.
4. Place a test order and verify Razorpay Test Mode Checkout + signature verification inside `/orders`.
5. Upload a restaurant/dish photo (JPEG/PNG/WEBP, <= 5 MB) inside `/partner`.
6. Verify Resend delivery for welcome, order confirmation, order status update, and password reset emails.
7. Test real GPS sharing from a mobile device on `/delivery` and verify live marker movement on `/campuspods`.
