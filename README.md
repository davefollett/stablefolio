# Stablefolio

Owner-first horse records and barn sharing web app.

Records belong to the horse and its owners so they follow the horse across barns. Trainers, barn managers, riders, and providers get access through barn memberships or direct per-horse shares.

## Tech Stack

- **Hosting / Runtime:** Cloudflare Workers via [`cf` CLI](https://developers.cloudflare.com/cf/) (`cloudflare.config.ts`)
- **Web / SSR:** Astro 7 (`@astrojs/cloudflare`)
- **API:** Hono mounted at `/api/*` (`src/pages/api/[...path].ts`)
- **Database:** Cloudflare D1 (SQLite) + Drizzle ORM
- **File Storage:** Cloudflare R2 (private bucket, served only via authenticated Worker routes)
- **Auth:** Better Auth (instantiated per request with Drizzle D1 adapter)
- **Tests:** Vitest (with in-memory `node:sqlite` D1 shim running real SQL migrations)

## Core Domain Model

```text
Facility (optional physical farm/property — 1)
   └──< Barn (stable, aisle, or trainer program — many)
           └──< Horse (lives in 1 current Barn)
```

- **Horse → Barn → (optional) Facility:** When a barn and facility are the same place, a `Barn` stands on its own (`facility_id = null`). Multi-barn properties link multiple `Barns` to a shared `Facility`.
- **Ownership sits on the horse** (`horse_ownerships`): Supports co-owners with share splits and time-bounded transfer history. Leases never create ownership.
- **Access sits on memberships & shares:**
  - `barn_memberships` (+ `barn_membership_horses`) — role-based barn access scoped to all or selected horses; ends automatically when a horse leaves the barn.
  - `horse_shares` — direct time-bounded per-horse access (lease riders, minor riders, prospective buyers, off-barn trainers/providers) with optional `permissions_json` overrides.
  - `facility_memberships` — facility-level management without exposing private horses inside child barns by default.
  - Parent-managed minor accounts (`users.managed_by_user_id`) allow youth riders to have their own logins managed by a parent owner.

## Security & Privacy Rules

- **No RLS in D1:** All multi-role authorization and tenant isolation are enforced centrally in the API layer (`src/lib/permissions.ts`).
- **Application-layer encryption:** Sensitive identifiers (`microchip`, `USEF`, breed registry numbers) live in `horse_identifiers` encrypted in the Worker with Web Crypto `AES-256-GCM` (`src/lib/crypto.ts`) using keys stored exclusively as Cloudflare Worker Secrets.
- **Auditability & undo:** Mutable records use `deleted_at` soft deletes; `audit_events` is append-only with sensitive/encrypted fields automatically redacted (`src/lib/audit.ts`).
- **Never commit secrets or real user/horse data:** Keep `.dev.vars` and any private real-world test data out of version control. Never store payment card/bank details, account passwords, or insurance policy numbers.

## Project Structure

```text
├── cloudflare.config.ts     # Cloudflare Workers, D1, R2, secrets & observability config
├── astro.config.mjs         # Astro server output + Cloudflare adapter
├── drizzle.config.ts        # Drizzle Kit config (outputs SQL to ./migrations)
├── migrations/              # D1 SQL migrations
├── src/
│   ├── api/app.ts           # Hono router (/api/health, /api/auth/*, /api/v1/*)
│   ├── db/
│   │   ├── client.ts        # Per-request Drizzle D1 client
│   │   └── schema/          # auth.ts, core.ts, access.ts, security.ts
│   ├── lib/
│   │   ├── auth.ts          # Per-request Better Auth factory
│   │   ├── crypto.ts        # Web Crypto AES-256-GCM + HMAC blind index helpers
│   │   ├── permissions.ts   # Central API-layer access resolution
│   │   ├── audit.ts         # Redacted append-only audit logger
│   │   └── entitlements.ts  # Billing/subscription boundary (Stripe deferred)
│   └── pages/
│       ├── index.astro
│       └── api/[...path].ts
└── test/                    # Vitest unit tests (encryption, permissions, audit)
```

## Local Development

Requires **Node.js 26+** and `npm`.

```bash
# 1. Install exact locked dependencies
npm ci

# 2. Generate local Worker secrets (creates gitignored .dev.vars if missing)
npm run dev:init

# 3. Apply D1 migrations locally
npm run db:migrate:local

# 4. (Optional) Seed fictional multi-role test data
npm run db:seed:local

# 5. Start local dev server
npm run dev
```

### Seeded Local Test Accounts (`npm run db:seed:local`)

All seeded local accounts use fictional data and the password `Stablefolio123!`:

| Email | Role | What it tests |
| --- | --- | --- |
| `admin@stablefolio.test` | Platform Admin | Site-wide `/admin` dashboard & role management |
| `owner@stablefolio.test` | Horse Owner | Owns Juniper, Moose & Pip; encrypted Papers & ID; manages 2 minor riders |
| `rider1@stablefolio.test` | Minor Rider | Managed by owner; rides Juniper (with override to view USEF/microchip) |
| `rider2@stablefolio.test` | Minor Rider | Managed by owner; rides Moose (default rider — sensitive IDs restricted) |
| `trainer@stablefolio.test` | Trainer | North Show Barn only (isolated from South Training Barn & Home Barn) |
| `facility@stablefolio.test` | Facility Owner | Manages Maple Ridge Equestrian Center (2 barns) |
| `lease@stablefolio.test` | Lease Rider | Leases Pip (rider rights only, cannot edit/delete) |

## Common Commands

| Command | Description |
| --- | --- |
| `npm run dev:init` | Generate gitignored `.dev.vars` with random local keys (no-op if present) |
| `npm run dev` | Run locally with `cf dev` (local D1 & R2) |
| `npm run build` | Production build via `cf build` |
| `npm run check` | Run `astro check` and `tsc --noEmit` |
| `npm test` | Run Vitest unit tests |
| `npm run cf:types` | Regenerate `.cloudflare/types/index.d.ts` after changing bindings |
| `npm run db:generate -- --name <name>` | Generate a new Drizzle SQL migration in `migrations/` |
| `npm run db:migrate:local` | Apply pending migrations to local D1 |
| `npm run db:seed:local` | Seed idempotent fictional test users, facility, barns, horses & IDs locally |
| `npm run deploy` | Deploy to Cloudflare Workers via `cf deploy` |
