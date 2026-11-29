# MyDuka

**A multi-business commerce and business management platform.**

MyDuka is a multi-tenant commerce platform designed to allow independent businesses to manage their products, inventory, branches, sales, customers, staff and online storefronts from one platform.

Each business operates independently, with its own business data, staff, inventory and storefront branding.

---

## 1. Technology Stack

### Frontend
- React 19
- Vite
- React Router
- Axios
- Bootstrap 5
- Bootstrap Icons
- Supabase JavaScript Client

### Backend
- Python
- Flask
- SQLAlchemy
- Supabase PostgreSQL
- Supabase Authentication

### Deployment
- Vercel
- Supabase

---

## 2. Project Structure

```text
myduka/
│
├── api/
│   └── index.py
│
├── backend/
│   ├── models/
│   ├── routes/
│   ├── migrations/
│   ├── app.py
│   ├── auth.py
│   ├── config.py
│   ├── extensions.py
│   └── requirements.txt
│
├── public/
│
├── src/
│   ├── api/
│   ├── assets/
│   ├── components/
│   ├── config/
│   ├── context/
│   ├── data/
│   ├── pages/
│   │   ├── cashier/
│   │   ├── seller/
│   │   └── storefront/
│   ├── styles/
│   ├── App.jsx
│   ├── main.jsx
│   └── supabaseClient.js
│
├── .gitignore
├── index.html
├── package.json
├── package-lock.json
├── requirements.txt
├── vercel.json
└── vite.config.js
```

The structure above describes the current project organisation. It will evolve as the frontend and backend are completed.

---

## 3. Platform Interfaces

MyDuka has four primary interfaces.

### Super Admin
Responsible for platform-wide administration, businesses, users, subscriptions, analytics and platform settings.

### Business Owner
Responsible for managing an individual business, including products, categories, branches, inventory, cashiers, sales, customers, orders, payments and reports.

### Cashier
Provides branch-level point-of-sale functionality, sales history, held sales, stock visibility and shift management.

### Customer Storefront
Provides each business with an independent online shop where customers can browse products, manage carts, place orders and manage their accounts.

---

## 4. Data Architecture Principles

The following rules guide the platform's architecture.

- Each business must have isolated data.
- Users must only access resources permitted by their roles and business memberships.
- Product catalogue records must remain separate from branch inventory.
- Every stock receipt must preserve its own quantity, buying price and selling price.
- Historical stock receipt prices must not be overwritten by later price changes.
- Stock transfers must preserve their source and destination branches.
- Customer online orders must remain separate from cashier POS sales.
- Customer shopping carts must be isolated by storefront.
- Storefront branding must be configurable independently for each business.
- Dashboard theme preferences must be maintained independently for each user.

---

## 5. Frontend Development

The frontend is built with React and Vite.

Install dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

Create a production build:

```bash
npm run build
```

Run ESLint:

```bash
npm run lint
```

Preview a production build:

```bash
npm run preview
```

---

## 6. Backend Development

The backend is built with Flask and SQLAlchemy.

The main Flask application is:

```text
backend/app.py
```

The Vercel serverless entry point is:

```text
api/index.py
```

For local backend development, install the Python dependencies:

```bash
pip install -r backend/requirements.txt
```

Create a local environment file:

```text
backend/.env
```

Use `backend/.env.example` as the configuration reference.

Start the Flask application:

```bash
cd backend
python app.py
```

The local API health endpoint is:

```text
http://localhost:5000/api/health
```

---

## 7. Environment Configuration

The backend requires environment variables for:

- Supabase project URL
- Supabase public authentication key
- PostgreSQL database connection
- Frontend URL and CORS origins

Additional integrations may require email and M-Pesa configuration.

Never commit real credentials, private keys, database passwords or access tokens.

The frontend Supabase configuration must also be supplied through the appropriate Vite environment variables.

---

## 8. API Architecture

The frontend communicates with the backend through the central Axios configuration:

```text
src/api/api.js
```

The frontend API base defaults to:

```text
/api
```

The API client handles Supabase authentication tokens and the selected business identifier.

The Flask application is responsible for validating authentication, permissions and business access before processing protected requests.

---

## 9. Deployment Architecture

The frontend and Flask API are configured for Vercel deployment.

The root `vercel.json` handles routing:

- `/api/*` requests are forwarded to the Python API entry point.
- Other routes are directed to the React application.

The Vite configuration supports local development.

Supabase provides the PostgreSQL database and authentication services.

---

## 10. Development Roadmap

MyDuka development follows this order (see `docs/STATUS.md` for the current state and `docs/AUDIT.md` for the original audit):

1. Repository and backend audit (done, `docs/AUDIT.md`).
2. Authentication and business registration, with reproducible migrations (done).
3. Core business backend: business profile, branches, staff and roles (done, section 11), products and categories (done).
4. Batch-based inventory: receipts, batches, deductions, transfers, historical costing (done).
5. Sales and POS: cash sales and voids against batches (done; M-Pesa and portion sales disabled for now).
6. Customer commerce: storefront catalogue (step A built, `docs/STOREFRONT_DESIGN.md`), then customer accounts, checkout and order placement.
7. Reports and Super Admin analytics (business reports done; Super Admin analytics pending).
8. External integrations (M-Pesa, email, notifications).
9. Frontend-backend integration (ongoing, module by module).
10. End-to-end testing.
11. Production readiness.
12. MyDuka Academy.

**Development priority:** The frontend is complete enough to proceed. Backend work happens module by module, and unregistered legacy routes are rewritten as tenant-scoped code rather than registered as-is.

---

## 11. Phase 2: Business Foundation

**Status.** Phase 1 (authentication and business registration) is complete. Phase 2 is merged and its tests and builds run in CI, but it has **not** been exercised against a live database (see *Verification status* below).

### What it adds
- **Business profile**: `GET/PUT /api/businesses/<business_id>` (name, slug, contact details, description, website, city, region, country, map position). Owner-only update, with slug uniqueness.
- **Roles and permissions**: `owner`, `manager`, `cashier` (legacy `admin` still works and is treated as a manager for staff rules). One policy lives in `backend/permissions.py`; `backend/auth.py` enforces it with `permission_required(...)` / `business_permission_required(...)`. `GET /api/businesses/<id>/roles` returns the matrix.
- **Branches**: list, create, get, update, activate/deactivate, assign a manager, list branch staff. The Main Branch cannot be deactivated. Managers and cashiers only see branches they are assigned to.
- **Staff and invitations**: invite by email (`pending` → `accepted` / `revoked` / `expired`), revoke, accept, change role (owner only), activate/deactivate, assign branches. The last active owner can never be demoted or deactivated, nobody can change their own role, and managers can only manage cashiers.
- **Frontend**: `Cashiers.jsx` (staff and invitations), `Settings.jsx` (business profile) and a new `/accept-invitation` page.

### Endpoints (all under `/api/businesses/<business_id>`)
| Method | Path | Permission |
|---|---|---|
| GET | `` | business.view |
| PUT | `` | business.update (owner) |
| GET | `/roles` | business.view |
| GET / PUT | `/settings` | settings.view / settings.update |
| GET / POST | `/branches` | branches.view / branches.create |
| GET / PUT | `/branches/<id>` | branches.view / branches.update |
| PATCH | `/branches/<id>/status` | branches.status |
| GET | `/branches/<id>/staff` | staff.view |
| GET | `/staff` | staff.view |
| GET / POST | `/staff/invitations` | staff.invitations.view / staff.invite |
| POST | `/staff/invitations/<id>/revoke` | staff.invitations.revoke |
| POST | `/staff/invitations/<id>/preview` | invitation token (no sign-in) |
| POST | `/staff/invitations/<id>/accept` | signed in + token + matching confirmed email |
| PATCH | `/staff/<membership_id>/status` | staff.status |
| PATCH | `/staff/<membership_id>/role` | staff.role (owner) |
| PUT | `/staff/<membership_id>/branches` | staff.branches |

### Security model
- `business_id`, `branch_id`, `user_id` and role are never trusted from the browser: the membership is looked up from the verified Supabase user, and the URL business must match `X-Business-ID`.
- Objects of another business answer 404; missing access answers 403; no or invalid token answers 401.
- Invitation tokens are random (`secrets.token_urlsafe(32)`), only a SHA-256 hash is stored, they are never returned after creation, and the link carries the token in the URL fragment. Email is sent only if SMTP is configured; otherwise the API says so and returns the link once for the inviter to share.
- Role, status and last-owner changes run under row locks.

### Models and migration
New/changed tables are in `backend/migrations/sql/0003_business_foundation.sql` (Alembic revision `0003_business_foundation`): new `businesses` profile columns, `branches.manager_user_id`, a unique branch name per business, `business_invitation_branches`, and extra columns on the **existing** `business_invitations` table. It is additive and idempotent. Legacy invitations (which had no hashed token) are marked `expired`.

To apply: back up the database, review the file, then run it in the Supabase SQL editor, or on a database stamped at `0002_batch_inventory` run `flask db upgrade`. **Apply it before deploying the Phase 2 backend**: the branch queries read `branches.manager_user_id`.

### Environment variables added
`FRONTEND_URL` (invitation links), `INVITATION_TTL_DAYS` (1 to 30, default 7), `SUPABASE_SECRET_KEY` (resolve staff emails), and optional SMTP: `MAIL_SERVER`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_USE_TLS`, `MAIL_DEFAULT_SENDER` (see `backend/mailer.py`).

### Verification status
- Run (and now repeated by GitHub Actions on every push and pull request, together with the production frontend build): Python compile of all backend files and the backend tests (`python -m pytest backend/tests`): permissions, validators, invitation tokens, the mailer, and request-level tests of the authorization decorator (401/400/403, cross-business and URL-mismatch denial, suspended business) run against a real Flask app with the database and Supabase replaced by fakes.
- **Not run:** tests of real database queries (tenant scoping in the route handlers), the invitation lifecycle end to end, the SQL migrations, and ESLint. CI does not run a database. Treat those as untested until a live smoke test has been done.

### Known limitations
- The cashier workspace (`/cashier/*`) now signs in through the Supabase staff login.
- Settings update is owner-only (Phase 1 also allowed legacy admins). Legacy `admin` members cannot change branch status.
- Invited people must confirm their email before they can accept.
- The legacy route files were removed; the business-scoped modules replace them (see `docs/STATUS.md`).

---

## 11b. Phase 6 step A: Online shop catalogue

The public shop lives at `/s/<shop-address>` (old `/store/<slug>` links redirect). It reads products from the fulfilment branch chosen by the owner under **Settings, Online shop**, priced from the next batch in stock. See `docs/STOREFRONT_DESIGN.md` for the decisions and remaining steps. Apply `backend/migrations/sql/0005_storefront_foundation.sql` before deploying. Guest checkout (pay on delivery or pickup) places orders through `place_online_order` (`0006_place_online_order.sql`), which reserves stock. Owners confirm, progress, cancel and record payment on the Orders page (`0007_online_order_fulfilment.sql`), with stock deducted from batches on confirm and returned on cancel. Apply 0005, 0006 and 0007 before deploying, and smoke-test one order end to end before opening a shop to customers. SQL tests run in CI: `bash backend/tests/sql/run.sh` against an empty scratch PostgreSQL.

### Customer accounts (step B2)

Customers can create an account **per shop** at `/s/<shop-address>/account` (phone number or email plus a password), keep saved addresses and see their own orders. The same person at two shops has two separate accounts. Apply `backend/migrations/sql/0008_customer_accounts.sql` and set `CUSTOMER_AUTH_SECRET` on the backend (at least 32 random characters, see `backend/.env.example`); without the secret the account endpoints answer 503 and guest checkout is unaffected. Passwords are stored only as salted hashes in `customer_credentials`, a table the browser roles cannot read. Five wrong passwords lock an account for 15 minutes. Orders placed while signed in are linked to the account; guest orders are never linked afterwards. There is no password reset or phone verification yet (see `docs/STATUS.md`).

---

## 12. Project Independence

MyDuka is an independent SaaS project.

Its source code, GitHub repository, Vercel project, Supabase database and storage must remain separate from other business applications.

---

**MyDuka — One platform. Independent businesses.**
