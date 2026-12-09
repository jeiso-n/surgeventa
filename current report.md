# Surgeventa — Current Project Report

**Official Product Name:** **Surgeventa** (`surgeventa`)  
**Last Updated:** 2026-12-09  
**Active Milestone:** Milestone 4 — Secure OAuth Foundation (**Pre-Implementation Security Audit Completed; Starting M4 Implementation**)  
**ChatGPT Independent Review Verdict:** Milestone 3 committed (`24d005a`); M4 OAuth audit recorded

---

## 1. Objective & Current State

Surgeventa is a self-controlled, zero-spending unified social media publishing workspace backed by Neon PostgreSQL and designed with a shared `/api/auth/*` + `/api/v1/*` backend for both the Next.js web workspace and a future Flutter Android application (Android architecture documented only; not yet implemented).

Milestone 3 implemented:
1. A pluggable `StorageProvider` interface and secure `LocalFilesystemStorageProvider` storing magic-byte-validated media outside `public/` with randomized UUID keys, path-traversal guards, image dimension extraction, configurable size limits, Neon PostgreSQL metadata storage, and safe deletion blocking when attached to drafts.
2. A Unified Content Composer (`/composer`) with multi-platform target selection (all 9 platforms, without faking connected OAuth accounts), shared caption + per-platform caption overrides, media attachment management from the library, live character counters, real-time blocking error & warning validation against `TARGET_PLATFORMS`, platform-specific previews, and full Neon PostgreSQL draft persistence (create, edit, restore, delete).
3. Activated `Composer` and `Media Library` navigation items, updated Dashboard live draft/media counts, and full Vitest + Playwright Chromium E2E test coverage.

---

## 2. Features Implemented (Milestone 3)

### Media Library & Storage
- [src/domain/media.ts](src/domain/media.ts) — Magic-byte signature detection (`image/jpeg`, `image/png`, `image/webp`, `image/gif`, `video/mp4`, `video/quicktime`, `video/webm`), pure binary image dimension extraction (PNG, GIF, JPEG, WebP), filename sanitization, and size formatting.
- [src/server/storage/provider.ts](src/server/storage/provider.ts), [local-storage.ts](src/server/storage/local-storage.ts), [index.ts](src/server/storage/index.ts) — Pluggable `StorageProvider` interface, randomized UUID key generator (`users/<userId>/<uuid>.<ext>`), and path-traversal-hardened `LocalFilesystemStorageProvider` writing to gitignored `./storage/local`.
- [src/server/services/media-service.ts](src/server/services/media-service.ts) — User-scoped upload validation (magic bytes + `MAX_MEDIA_UPLOAD_MB` -> HTTP `413`), dimension extraction, storage rollback on DB failure, listing with `attachedDraftCount`, private binary retrieval, and `409 Conflict` refusal when deleting media attached to drafts.
- Versioned APIs: [src/app/api/v1/media/route.ts](src/app/api/v1/media/route.ts), [src/app/api/v1/media/[id]/route.ts](src/app/api/v1/media/%5Bid%5D/route.ts), [src/app/api/v1/media/[id]/file/route.ts](src/app/api/v1/media/%5Bid%5D/file/route.ts).
- UI: [src/app/media/page.tsx](src/app/media/page.tsx) & [src/components/media/media-library-workspace.tsx](src/components/media/media-library-workspace.tsx) — XHR upload progress bar, alt text, private authenticated image/video previews, metadata badges, empty/error states, and safe delete controls.

### Unified Content Composer & Validation
- [src/domain/composer.ts](src/domain/composer.ts) — Zod schemas (`saveDraftSchema`) and shared validation engine (`validateDraftForPlatforms`) enforcing character limits, media-required platforms, unsupported media types/combinations, and zero-spend assisted/account-type warnings.
- [src/server/services/draft-service.ts](src/server/services/draft-service.ts) — Strictly `userId`-scoped draft CRUD, cross-user media ownership verification, transactional updates across `posts`, `post_platform_drafts`, and `post_media_attachments`, and hydrated server validation summaries.
- Versioned APIs: [src/app/api/v1/drafts/route.ts](src/app/api/v1/drafts/route.ts) & [src/app/api/v1/drafts/[id]/route.ts](src/app/api/v1/drafts/%5Bid%5D/route.ts).
- UI: [src/app/composer/page.tsx](src/app/composer/page.tsx) & [src/components/composer/composer-workspace.tsx](src/components/composer/composer-workspace.tsx) — Multi-platform selector, shared caption, per-platform caption overrides with live character counters, media library attachment picker, live blocking/warning validation cards, platform-specific previews, and saved drafts list with open/restore/delete.

### Dashboard, Navigation & Reliability
- Activated `/composer` and `/media` in [src/components/workspace/app-shell.tsx](src/components/workspace/app-shell.tsx) and protected both routes in [src/proxy.ts](src/proxy.ts) plus server-side `requireServerSession`.
- Updated [src/app/page.tsx](src/app/page.tsx) with live draft & media asset counts and quick workspace links, and updated [src/components/workspace/readiness-strip.tsx](src/components/workspace/readiness-strip.tsx) to report `10/10` tables.
- Optimized [src/server/db/index.ts](src/server/db/index.ts) (`ipv4first` DNS order + `keepAlive: true`) and [src/server/services/user-settings.ts](src/server/services/user-settings.ts) (single-roundtrip `getUserWorkspaceSummary`) for reliable Neon Free Tier pooling.

---

## 3. Database Migrations & Status

- **Additive Migration Generated, Reviewed & Applied:** `drizzle/0002_volatile_cargill.sql`
  - Added `post_platform_drafts` (`id`, `post_id` FK -> `posts.id ON DELETE cascade`, `platform`, `caption_override`, `created_at`, `updated_at`, unique index `(post_id, platform)`, index `post_id`).
  - Zero destructive operations; all 9 existing tables and constraints preserved intact.
- **Neon PostgreSQL Live Status:** `10/10` tables live and verified (`PostgreSQL 18.7`, migrations `0000`, `0001`, `0002` applied).

---

## 4. Exact Tests Executed & Actual Outcomes

| Check | Command | Actual Outcome |
| --- | --- | --- |
| Additive Migration | `npm run db:generate` + SQL review + `npm run db:migrate` | **PASS** — `drizzle/0002_volatile_cargill.sql` applied cleanly (`10/10` tables live) |
| TypeScript Strict Check | `npm run typecheck` | **PASS** (exit 0) |
| ESLint | `npm run lint` | **PASS** (exit 0, 0 errors, 0 warnings) |
| Vitest Unit & Neon Integration | `npm run test` | **PASS** — **8/8 files, 34/34 tests passed** (includes `media-storage.test.ts`, `composer-validation.test.ts`, `media-drafts-integration.test.ts`, plus all M1 & M2 suites) |
| Production Build | `npm run build` | **PASS** — Next.js `16.4.6` Turbopack compiled all 19 routes + `Proxy` cleanly |
| Playwright Chromium E2E | `npm run test:e2e` | **PASS** — **5/5 Chromium tests passed** (`e2e/auth-settings.spec.ts` 3/3 + `e2e/composer-media.spec.ts` 2/2) against production `next start` + Neon PostgreSQL |

---

## 5. Known Limitations

1. **Local Filesystem Storage Deployment Constraint:** `LocalFilesystemStorageProvider` (`./storage/local`) works for local development and persistent-disk self-hosting, but is **not suitable for ephemeral serverless deployments** (e.g., Vercel Serverless Functions) where container storage resets. Swapping in a durable cloud `StorageProvider` is required before ephemeral serverless deployment or live Meta container publishing.
2. **Video Duration Probing:** Image pixel dimensions (`widthPx`, `heightPx`) are extracted natively in pure TypeScript for PNG, GIF, JPEG, and WebP; video duration extraction (`durationSeconds`) remains `null` until an optional lightweight media probe or client metadata pass is added without introducing heavy native binaries.
3. **No Publishing or Scheduling Yet:** By design, Milestone 3 covers composition, validation, media management, and draft persistence only. OAuth social account connections arrive in Milestone 4, and publishing/scheduling arrive in Milestone 5.

---

## 6. Git Branch & Working-Tree Status

- **Branch:** `main` tracking `origin/main` (`https://github.com/jeiso-n/surgeventa.git`), HEAD at `24d005a` (`feat: add unified composer and media library`)
- **Working Tree:** Recording pre-M4 OAuth security audit checkpoint (`current report.md`, `tests/env.test.ts`, `tests/token-cipher.test.ts`) before starting M4 implementation.
- **Secrets / Media Hygiene:** `.env.local` and `./storage/local/` remain strictly gitignored.

---

## 7. Next Milestone

**Milestone 4 — Social Accounts & First Verified Direct Integrations:**
- OAuth 2.0 state/PKCE framework and encrypted token lifecycle (`AES-256-GCM`) with expiry/revocation handling.
- Social Accounts management UI (`/accounts`) and `/api/v1/accounts*` APIs.
- First verified free-tier direct adapters (**LinkedIn** & **YouTube**, followed by **Threads**), plus honest **Assisted Publishing** handoff workflows for **X** and **Reddit**.

---

# Addendum — Social Accounts / OAuth Security Audit

**Audit date:** 2026-12-09  
**Audit scope:** Pre-connection security review of the existing Social Accounts / OAuth implementation. Real provider credentials were not used.

## Files Inspected

- `src/server/security/token-cipher.ts`
- `src/server/auth/index.ts`
- `src/server/auth/session.ts`
- `src/server/db/schema.ts`
- `src/lib/env.ts`
- `src/app/api/auth/[...all]/route.ts`
- `src/proxy.ts`
- `src/app/page.tsx`
- `src/components/workspace/app-shell.tsx`
- `.env.example`
- `docs/ARCHITECTURE.md`
- `docs/INTEGRATIONS.md`
- `docs/ROADMAP.md`
- `tests/token-cipher.test.ts`
- `tests/env.test.ts`
- `tests/auth-integration.test.ts`
- Existing `/api/v1/*`, draft, media, settings, and session ownership implementations

## 18-Requirement Classification

| # | Requirement | Result | Evidence |
|---|---|---|---|
| 1 | OAuth authorization code flow is server-side | **NOT IMPLEMENTED** | No social provider configuration or authorization route exists. |
| 2 | OAuth state is securely generated, validated and expires | **NOT IMPLEMENTED** | No state generation, verification, storage, or expiry implementation exists. |
| 3 | PKCE is implemented wherever supported and appropriate | **NOT IMPLEMENTED** | No PKCE verifier/challenge implementation exists. |
| 4 | Redirect URIs are strictly validated | **NOT IMPLEMENTED** | No provider callback allowlist or redirect URI validation exists. |
| 5 | OAuth client secrets are never exposed to frontend code | **PASS** | No OAuth client secrets are read in client code; `.env.example` provider credentials are server environment variables. |
| 6 | Access and refresh tokens are encrypted using AES-256-GCM | **NOT IMPLEMENTED** | AES-256-GCM code exists, but no OAuth/provider write path uses it. |
| 7 | Encryption keys are not stored in source code or database | **PASS** | `TOKEN_ENCRYPTION_KEY` is environment-configured and the cipher rejects non-hex/invalid-length values. |
| 8 | Encryption uses unique nonces and authenticated decryption | **PASS** | Random 96-bit IV per encryption, 128-bit GCM auth tag, and authenticated deciphering are implemented. |
| 9 | Token decryption happens only in trusted server-side code | **NOT IMPLEMENTED** | The cipher uses `import "server-only"`, but no production token decryption caller exists yet. |
| 10 | API responses never expose access or refresh tokens | **NOT IMPLEMENTED** | No social account API exists, so this has not been verified end-to-end. |
| 11 | Social account queries enforce authenticated user ownership | **NOT IMPLEMENTED** | `social_accounts.user_id` exists, but no social account service or API route applies ownership predicates. |
| 12 | Users cannot modify, disconnect or publish through another user's accounts | **NOT IMPLEMENTED** | No social account mutation or publishing route exists. |
| 13 | OAuth callback errors do not leak sensitive information | **NOT IMPLEMENTED** | No OAuth callback route exists. |
| 14 | Token refresh and expiry are handled safely | **NOT IMPLEMENTED** | `token_expires_at` is stored, but no refresh job, expiry transition, or revocation handling exists. |
| 15 | Disconnecting accounts handles local credentials and provider revocation appropriately | **NOT IMPLEMENTED** | No disconnect route or provider revocation logic exists. |
| 16 | Logs do not contain credentials, tokens or authorization codes | **NOT IMPLEMENTED** | No provider flow exists to produce OAuth logs; no centralized OAuth redaction/logging policy has been implemented or verified. |
| 17 | Rate limiting and abuse protections exist for sensitive endpoints | **NOT IMPLEMENTED** | No OAuth initiation/callback/account mutation route or explicit rate-limit policy exists. |
| 18 | Tests cover cross-user access and token exposure | **NOT IMPLEMENTED** | Existing tests cover cross-user session revocation and cipher behavior, but not social account APIs, cross-user account access, callbacks, state, or token exposure. |

## Vulnerabilities Discovered

| Severity | File | Lines / Area | Vulnerability | Confidence |
|---|---|---|---|---|
| **HIGH** | `src/server/db/schema.ts` | `auth_accounts.access_token`, `refresh_token`, `id_token` lines 104-106 | Better Auth account columns are plaintext. They become a credential disclosure risk if a social provider is configured through Better Auth. | 9/10 |
| **HIGH** | `src/server/auth/index.ts` | Better Auth configuration | No OAuth provider allowlist, state/PKCE configuration, callback handler, or provider secret validation exists. | 10/10 |
| **HIGH** | `src/lib/env.ts` | Environment schema | OAuth provider variables from `.env.example` are not parsed or validated. Missing or placeholder credentials do not fail provider-specific readiness. | 10/10 |
| **HIGH** | Account routes | Missing `/api/v1/accounts*` and OAuth callbacks | No account ownership, disconnect, or publishing authorization boundary exists. This is a blocker, not a live vulnerability because the feature is absent. | 10/10 |
| **MEDIUM** | `src/server/db/schema.ts` | `social_accounts.last_error_message` | Provider errors may be persisted and later returned without an explicit redaction policy. Raw provider responses, authorization codes, and token values must never be stored here. | 8/10 |
| **MEDIUM** | `src/proxy.ts` | Protected route matcher | Proxy checks cookie presence only and is not an account/API authorization control. Future OAuth and account routes must use authoritative session and ownership checks. | 9/10 |
| **LOW** | `src/app/page.tsx` | Connected Accounts empty state | UI correctly states OAuth is pending and does not expose account credentials. | 10/10 |

## Recommended Fixes Before Real Connections

1. Implement a dedicated server-side authorization-code flow with exact provider configuration, HTTPS redirect URI allowlists, cryptographically random state, short expiry, and PKCE wherever supported.
2. Bind OAuth state to the authenticated user and session; consume it once and reject mismatches, expired records, and callback errors before processing a provider code.
3. Validate provider variables in `src/lib/env.ts` and expose only boolean readiness values outside server code.
4. Add a provider-neutral social account service that uses both `userId` and account ID in every read, update, disconnect, and publish query.
5. Write provider access/refresh tokens only to `social_accounts.encrypted_*` using `encryptToken()` and decrypt only in trusted server-side refresh/publish code.
6. Decide whether Better Auth or a separate adapter owns provider tokens. Do not configure social providers through Better Auth's plaintext `auth_accounts` token fields without resolving that storage model.
7. Implement account status transitions for `expired`, `revoked`, and refresh failure; fail safely without silent retry loops.
8. Implement provider revocation best-effort semantics and always remove local credentials; surface provider revocation failure without raw provider secrets or responses.
9. Add OAuth redaction and rate limits for initiation, callback, list, disconnect, and publish endpoints.
10. Add integration/E2E tests for unauthenticated access, cross-user read/disconnect/publish, forged/expired state, invalid callback, key failures, token response shape, expiry/revocation, and provider revocation behavior.

## Tests Executed and Actual Results

| Check | Actual Outcome |
|---|---|
| `npm test -- --reporter=dot` | **PASS** — 8 test files, 35 tests passed, including 5 cipher tests and 4 environment readiness tests. |
| `npm run typecheck` | **PASS** — exit 0. |
| `npm run lint` | **PASS** — exit 0, no errors or warnings. |
| Missing-key cipher test | **ADDED** — `parseEncryptionKey("")` is asserted to reject an absent key. |
| Missing-key environment test | **ADDED** — `getEnvironmentReadiness()` is asserted to mark `TOKEN_ENCRYPTION_KEY` invalid when omitted. |

No database-backed social account tests, OAuth callback tests, cross-user account tests, or token-exposure tests were present or executed. Existing database integration tests passed, including cross-user session revocation and invalid bearer-session handling.

## Remaining Blockers Before Real Account Connections

- OAuth providers, authorization initiation/callback routes, state storage/expiry, PKCE, redirect allowlisting, and code exchange are absent.
- `/accounts`, `/api/v1/accounts*`, account disconnect, token refresh/revocation, and provider publishing operations are absent.
- Provider credential environment variables are not validated.
- No account ownership, cross-user, callback, token-response, or rate-limit tests exist.
- The Better Auth `auth_accounts` plaintext token fields must be addressed before adding social providers through Better Auth.
- Provider app review, sandbox access, and real redirect domains remain external blockers and must be verified separately.
