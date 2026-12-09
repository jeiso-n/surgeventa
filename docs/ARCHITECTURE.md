# Surgeventa — Technical Architecture

## 1. Architectural Principles

1. **Zero-Spending First:** Every infrastructure choice, database tier, and default social platform workflow must operate at `$0/month` without requiring paid subscriptions or surprise usage overages.
2. **Database & Hosting Portability:** No proprietary database SDK lock-in in business logic. Standard PostgreSQL SQL/ORM access, pluggable media storage, and HTTP-triggered scheduling allow moving between local Docker, Vercel Hobby, or a self-hosted VPS without rewriting core modules.
3. **Strict Separation of Concerns:**
   - `src/app/` — Thin routing, layouts, Server Components, and API Route Handlers.
   - `src/components/` — Reusable UI design system primitives and workspace views.
   - `src/domain/` — Pure, framework-independent domain rules and platform capability definitions.
   - `src/server/db/` — Database schema, migrations, and connection pooling.
   - `src/server/security/` — Server-only cryptography, auth helpers, and secret validation.
   - `src/server/platforms/` — Pluggable `PlatformAdapter` implementations per social network.
   - `src/server/publishing/` *(Milestone 5)* — Idempotent publishing engine and scheduler tick processor.
4. **Honest Capabilities:** Never fake successful publishing, never fabricate analytics, and never present paywalled/restricted APIs as automated free integrations.

---

## 2. Stack Selection & Rationale

| Layer | Selection | Rationale |
| --- | --- | --- |
| Full-Stack Framework | **Next.js 16 (App Router) + React 19 + TypeScript (strict)** | Unified frontend + secure server-side Route Handlers/Server Actions, strict client/server boundary via `server-only`, strong ecosystem, free deployment or local Node hosting. |
| Styling & UI | **Tailwind CSS v4 + Semantic CSS Tokens + Lucide Icons** | Coherent design system without heavyweight component library lock-in; crisp vector icons (zero emoji UI). |
| Database | **Neon PostgreSQL (Free Plan)** | `$0/month`, no credit card required, hard caps (no surprise bills), standard PostgreSQL compatibility. |
| ORM & Migrations | **Drizzle ORM + `pg` (`node-postgres`) + Drizzle Kit** | Lightweight, type-safe SQL migrations, zero codegen overhead, works identically on Neon's PgBouncer pooler and local Docker/standard PostgreSQL. |
| Validation | **Zod** | Single-source schema validation for environment variables, API inputs, and composer payloads. |
| Auth *(Milestone 2)* | **Better Auth (`better-auth`, Drizzle PostgreSQL adapter)** | Native Drizzle + PostgreSQL adapter, TypeScript-first, scrypt password hashing, revocable database-backed sessions, secure cookies (`nextCookies`) for web plus bearer-token support for future mobile clients. |
| Testing | **Vitest (unit/integration) + Playwright (E2E)** | Fast native TypeScript unit/integration tests + deterministic Chromium browser verification for auth, settings, and workspace flows. |

---

## 2B. Cross-Device Product Architecture (Web + Planned Flutter Android App)

Surgeventa is architected as a **cross-device platform** sharing a single authoritative backend and PostgreSQL database:

- **Primary Web Workspace (Active):** Next.js App Router (`src/app/`) serving the full desktop/laptop dashboard and mobile-responsive web interface.
- **Planned Android Application (Future Milestone — Not Yet Implemented):** Native installable Android app built in **Flutter** using **Android Studio**.

### Non-Negotiable Cross-Device Boundaries
1. **Single Authoritative Backend:** Both the Next.js web workspace and the future Flutter Android client communicate exclusively with the same Surgeventa server API (`/api/auth/*` and versioned `/api/v1/*` JSON Route Handlers).
2. **No Duplicated Business Logic:** Validation rules, timezone scheduling conversions, publishing state transitions, OAuth token handling, and authorization checks live once on the server. Clients render UI and collect user intent.
3. **Zero Direct Database Access from Android:** The Flutter app will **never** connect directly to Neon PostgreSQL, hold database credentials, or maintain a second independent database.
4. **Decoupled JSON API Contract:** Versioned endpoints under `/api/v1/*` return clean JSON payloads with explicit HTTP status codes (`200`, `201`, `400`, `401`, `403`, `409`, `500`) and never depend on Next.js React Server Component payloads, Server Action internals, or HTML scraping.
5. **Cross-Client Authentication Strategy:**
   - **Web Client:** Uses Better Auth `HttpOnly`, `SameSite=Lax` (`Secure` in production) session cookies managed via `nextCookies()`.
   - **Flutter Android Client (Planned):** Authenticates against the same Better Auth `/api/auth/*` endpoints using the Better Auth `bearer()` plugin, storing the session token in Android Keystore (`flutter_secure_storage`) and sending `Authorization: Bearer <token>` on `/api/v1/*` requests. Session revocation in Settings immediately invalidates both web and mobile sessions stored in `auth_sessions`.
6. **Shared Domain State:** User profiles, timezones, publishing preferences, connected social accounts, drafts, media metadata, scheduled posts, and publishing history remain 100% synchronized across computer and Android devices because both read and write through the same PostgreSQL-backed API.

---

## 3. Neon PostgreSQL Setup & Free-Tier Design

### Verified Neon Free Plan Limits (as of 2026)
- **Cost:** `$0/month`, no credit card required; hard caps suspend compute or reject writes rather than billing overages.
- **Storage:** `1 GB` per project (`20 GB` account-wide cap).
- **Compute:** `100 CU-hours/month` per project (~400 active hours at 0.25 CU; autoscales up to 2 CU).
- **Scale-to-Zero:** Compute suspends automatically after `5 minutes` of inactivity (cannot be disabled on Free tier).
- **Branches:** Up to `10` branches per project (ideal for `main` production + `dev` testing branches).
- **Egress:** `5 GB/month` public network transfer.
- **Restore History:** Up to `6 hours` (1 GB change history cap).

### Recommended Database Architecture
1. **Two Connection Strings:**
   - `DATABASE_URL` — Neon **pooled** (`-pooler`) URL with `?sslmode=require`, used by `pg.Pool` (`max: 5`) at runtime to prevent connection exhaustion.
   - `DATABASE_URL_UNPOOLED` — Neon **direct** URL without `-pooler`, used strictly by `drizzle-kit` migrations (`npm run db:migrate`).
2. **Scale-to-Zero Resilience:**
   - Lazy pool initialization in `src/server/db/index.ts` ensures the app boots cleanly without opening unnecessary connections.
   - Cold-start wakeups on Neon Free Tier take ~500ms–2s; server queries and scheduler retries will use short connection timeouts (`10s`) and safe exponential backoff.
3. **Never Store Binary Media in Neon:**
   - With a 1 GB storage cap, images and videos must **never** be stored as `bytea` blobs in PostgreSQL. PostgreSQL stores metadata only (`media_assets` table).
4. **Database-Level Reliability:**
   - Normalized core tables defined in `src/server/db/schema.ts`: `users`, `social_accounts`, `media_assets`, `posts`, `post_targets`, `post_media_attachments`.
   - `post_targets.idempotency_key` has a `UNIQUE` database constraint so retries or concurrent scheduler runs cannot publish the same target twice.

---

## 4. Security Architecture

- **Public Source vs. Private Credentials:** Surgeventa's source code is open-source and public, so **no** OAuth client secrets, encryption keys, database credentials, or user tokens ever live in tracked files. All secrets are supplied strictly via server-side environment variables (`.env.local` locally, gitignored; `.env.example` holds placeholders only).
- **Zero Client Secret Exposure:** All secrets (`DATABASE_URL`, `AUTH_SECRET`, `TOKEN_ENCRYPTION_KEY`, `CRON_SECRET`, OAuth client secrets) stay strictly on the server, guarded by `import "server-only"`. Provider readiness endpoints expose booleans only (`getOAuthProviderReadiness()`).
- **OAuth Token Encryption at Rest & Key Rotation Strategy:**
  - Social provider access and refresh tokens are encrypted server-side using **AES-256-GCM** (`src/server/security/token-cipher.ts`) with random 96-bit IVs, 128-bit auth tags, and versioned payloads (`v1:<iv>:<tag>:<ciphertext>`).
  - Fails closed when `TOKEN_ENCRYPTION_KEY` is missing or malformed — never falls back to plaintext.
  - Social OAuth tokens are stored exclusively in `social_accounts.encrypted_access_token` / `encrypted_refresh_token` and **never** in Better Auth's plaintext `auth_accounts` columns.
  - **Future Key Rotation Strategy:** Versioned `v1:` prefixes allow introducing `v2:` with a secondary key (`TOKEN_ENCRYPTION_KEY_PREVIOUS`), decrypting `v1:` rows during a background re-encryption migration, re-writing them as `v2:`, and then retiring the old key cleanly.
- **Server-Side OAuth 2.0, Atomic State & PKCE (`src/server/oauth/`):**
  - **Explicit Provider Registry (`provider-registry.ts`):** Only explicitly registered `OAuthProviderAdapter` instances can initiate or complete OAuth flows. Real providers are registered only after provider-specific review and approval; `MockOAuthProvider` is test-only.
  - **Atomic Single-Use State (`oauth-state.ts`):** Generates 256-bit CSPRNG state, stores only its SHA-256 hash (`oauth_authorization_states.state_hash`), binds it to `(userId, sessionId, providerId, redirectUri, returnTo)`, expires after `OAUTH_STATE_TTL_SECONDS` (default 10 min), and consumes it atomically (`UPDATE ... WHERE consumed_at IS NULL AND expires_at > now() RETURNING *`) to defeat replay and concurrent callback races. Provider error callbacks also consume and invalidate their state.
  - **PKCE (`pkce.ts`):** RFC 7636 `S256` challenge/verifier; verifier is encrypted with AES-256-GCM in `oauth_authorization_states` and never exposed to browser JavaScript. Providers requiring PKCE fail closed if the verifier is missing.
  - **Strict Redirect & Return Validation (`redirect-validation.ts`):** Callback URIs are constructed strictly from trusted app config (`NEXT_PUBLIC_APP_URL` / `BETTER_AUTH_URL`) — never from incoming `Host` headers — requiring HTTPS in production (HTTP allowed only on `localhost`/`127.0.0.1` in dev/test). Post-auth return destinations are restricted to an explicit internal path allowlist (`/accounts`, `/`, `/composer`, `/media`, `/settings`).
- **Redaction & Zero-Spend Rate Limiting:**
  - `src/server/security/redaction.ts` strips bearer tokens, `access_token`, `refresh_token`, `client_secret`, `code_verifier`, and encrypted payloads from logs and `social_accounts.last_error_message`.
  - `src/server/security/rate-limit.ts` applies zero-spend sliding-window rate limits on OAuth initiation, callback, and account mutations. **Multi-instance limitation:** In-memory buckets are scoped per Node.js process instance; multi-instance serverless deployments should add a shared store (PostgreSQL or Upstash Redis) while continuing to rely on authoritative DB state consumption and ownership checks.
- **Running Mock OAuth Security Tests:** Run `npm run test` (executes `tests/oauth-security-unit.test.ts` and `tests/oauth-integration.test.ts` using synthetic credentials and `MockOAuthProvider` against Neon PostgreSQL) and `npm run test:e2e` (executes `e2e/accounts-oauth.spec.ts` against production `next start`).

---

## 5. Background Job & Scheduling Architecture (Zero-Spend)

Vercel's free Hobby tier restricts built-in cron jobs to **once per day** (±59 min precision). To support reliable 5-to-15 minute scheduled publishing at `$0/month` without vendor lock-in:

1. **PostgreSQL as the Durable Queue:** `posts` and `post_targets` hold `scheduled_for`, `status`, `attempt_count`, and `idempotency_key`.
2. **Atomic Claiming:** A scheduled tick worker claims due targets atomically inside a transaction (`FOR UPDATE SKIP LOCKED` / conditional status transition `pending -> publishing`) before calling any external social API.
3. **Portable Trigger Endpoint:** `POST /api/internal/scheduler/tick` authenticated via `Authorization: Bearer <CRON_SECRET>`.
4. **Zero-Cost Trigger Options:**
   - Local development / self-hosted: lightweight Node cron loop or Docker scheduler container.
   - Cloud free tier: GitHub Actions scheduled workflow (every 5–15 min) or free external webhook cron (e.g., `cron-job.org`) calling the secured tick endpoint.

---

## 6. Media Storage Strategy (Zero-Spend & Credit-Card-Free)

- **Important Constraint Found During Research:** Cloudflare R2 has a 10 GB free tier, **but requires a credit card on file** to activate due to usage-based overage billing.
- **Implemented Portable Adapter (`StorageProvider` in `src/server/storage/`):**
  - **Local / Self-Hosted Mode (`LocalFilesystemStorageProvider`):** Stores magic-byte-validated uploads in `./storage/local` (gitignored, outside `public/`) using randomized UUID keys (`users/<userId>/<uuid>.<ext>`), path-traversal guards, configurable `MAX_MEDIA_UPLOAD_MB` limits, and authenticated streaming via `GET /api/v1/media/[id]/file`.
  - **Honest Deployment Limitation:** Local filesystem storage is **unsuitable for ephemeral serverless platforms** (such as Vercel Serverless Functions) where container filesystems reset across deployments or cold starts. Before deploying to ephemeral serverless hosts or enabling live Meta (Instagram/Threads) publishing that requires publicly reachable HTTPS URLs, swap in a durable S3-compatible or card-free hard-capped object `StorageProvider` without changing business logic or database metadata.

---

## 7. Major Technical & API-Access Risks

| Risk | Severity | Mitigation |
| --- | --- | --- |
| **X (Twitter) discontinued free API tier** (pay-per-use credits: `$0.015`/post, `$0.20`/post with URL) | High | Default X to an honest **Assisted Publishing** workflow (`$0`), with full character/media validation and one-click composer handoff. |
| **Reddit closed public self-serve API registration** | High | Default Reddit to **Assisted Publishing** unless the owner supplies an already-approved official non-commercial OAuth client. |
| **Platform App Reviews & Audits** (Meta App Review, TikTok audit, Pinterest Standard access, YouTube OAuth verification) | High | Build owner-usable dev/sandbox flows first; document exact verification requirements in `docs/INTEGRATIONS.md`; never claim public multi-user approval before passing review. |
| **Personal Account Restrictions** (Facebook Pages only; Instagram Business/Creator only) | Medium | Enforce account-type checks during OAuth discovery and surface clear user explanations before connecting. |
| **Neon Free Tier Compute/Storage Caps** (1 GB storage, 100 CU-hours/mo, 5-min scale-to-zero) | Medium | Never store binaries in Postgres, avoid polling loops that keep Neon awake 24/7 (only wake Neon when due posts exist or user interacts), keep connection pool small. |
| **Vercel Hobby Daily Cron Limit** | Medium | Decouple scheduler execution behind a secured HTTP tick endpoint triggerable by free GitHub Actions or local worker. |
| **Token Expiration & Revocation** (e.g., 60-day Threads/Meta tokens, short-lived OAuth access tokens) | Medium | Store `token_expires_at`, implement proactive server-side refresh, and mark accounts `expired`/`revoked` clearly on 401/403 responses without silent retries. |
