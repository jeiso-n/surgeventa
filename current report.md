# Surgeventa — Current Project Report

**Official Product Name:** **Surgeventa** (`surgeventa`)  
**Last Updated:** 2026-12-09  
**Active Milestone:** Milestone 4 — Secure OAuth Foundation (**Implemented & Verified; Ready for Independent Review**)  
**ChatGPT Independent Review Verdict:** Pending M4 review (Pre-M4 OAuth audit checkpoint pushed at `521583f`)

---

## 1. Objective & Current State

Surgeventa is a self-controlled, zero-spending unified social media publishing workspace backed by Neon PostgreSQL and designed with a shared `/api/auth/*` + `/api/v1/*` backend for both the Next.js web workspace and a planned Flutter Android application (Android architecture documented only; not yet implemented).

Milestone 4 implemented the **reusable, provider-neutral OAuth 2.0 security foundation** and protected `/accounts` workspace — verified end-to-end with a test-only `MockOAuthProvider` and synthetic credentials. No real social provider accounts are connected yet; real provider adapters (LinkedIn, YouTube, Threads, etc.) require separate provider-specific review and registration.

---

## 2. Features & Security Controls Implemented (Milestone 4)

### OAuth Security Core (`src/server/oauth/` & `src/server/security/`)
- [src/server/oauth/types.ts](src/server/oauth/types.ts) & [provider-registry.ts](src/server/oauth/provider-registry.ts) — Explicit provider allowlist registry (`OAuthProviderRegistry`), boolean-only readiness views (`getPlatformOAuthStatusList`), and test-only [providers/mock-provider.ts](src/server/oauth/providers/mock-provider.ts).
- [src/server/oauth/pkce.ts](src/server/oauth/pkce.ts) — RFC 7636 CSPRNG verifier + `S256` challenge generation and constant-time verification; explicitly rejects `"plain"` and missing/malformed verifiers.
- [src/server/oauth/redirect-validation.ts](src/server/oauth/redirect-validation.ts) — Constructs callback URIs strictly from trusted server config (`NEXT_PUBLIC_APP_URL`/`BETTER_AUTH_URL`, never `Host` header), enforces HTTPS in production (localhost HTTP allowed only in dev/test), requires exact URI matches, and restricts post-auth `returnTo` to an internal path allowlist.
- [src/server/oauth/oauth-state.ts](src/server/oauth/oauth-state.ts) — 256-bit CSPRNG state hashed with SHA-256 before DB storage, bound to `(userId, sessionId, providerId, redirectUri, returnTo)`, AES-256-GCM encrypted PKCE verifier, configurable TTL (`OAUTH_STATE_TTL_SECONDS`), atomic single-use consumption (`UPDATE ... WHERE consumed_at IS NULL AND expires_at > now() RETURNING *`) preventing replay and concurrent races, error-callback state consumption, and expired state cleanup.
- [src/server/oauth/oauth-service.ts](src/server/oauth/oauth-service.ts) — End-to-end server-side OAuth initiation and callback orchestration failing closed on missing/invalid `TOKEN_ENCRYPTION_KEY`.
- [src/server/security/token-cipher.ts](src/server/security/token-cipher.ts) — Added `requireServerEncryptionKey()` fail-closed helper alongside AES-256-GCM encryption/decryption.
- [src/server/security/redaction.ts](src/server/security/redaction.ts) & [rate-limit.ts](src/server/security/rate-limit.ts) — Error/log redaction of tokens, secrets, codes, and verifiers; zero-spend sliding-window rate limiter on OAuth initiation, callback, and account mutations.
- [src/lib/env.ts](src/lib/env.ts) & [.env.example](.env.example) — Server-only OAuth credential parsing and boolean-only `getOAuthProviderReadiness()` without exposing secrets.

### Social Account Service, APIs & Protected `/accounts` Workspace
- [src/server/services/social-account-service.ts](src/server/services/social-account-service.ts) — Strictly `userId`-scoped account listing, single-account read, safe metadata update, AES-256-GCM encrypted token persistence in `social_accounts` (never Better Auth `auth_accounts`), trusted server-only decryption helper, and disconnect lifecycle (best-effort provider revocation when adapter supports it + unconditional local credential removal + safe redacted warning on revocation failure).
- Versioned authenticated APIs:
  - `GET /api/v1/accounts` ([route.ts](src/app/api/v1/accounts/route.ts))
  - `GET / PATCH / DELETE /api/v1/accounts/[id]` ([route.ts](src/app/api/v1/accounts/%5Bid%5D/route.ts))
  - `POST /api/v1/oauth/[provider]/authorize` ([route.ts](src/app/api/v1/oauth/%5Bprovider%5D/authorize/route.ts))
  - `GET /api/v1/oauth/[provider]/callback` ([route.ts](src/app/api/v1/oauth/%5Bprovider%5D/callback/route.ts))
- Protected UI & Navigation: [src/app/accounts/page.tsx](src/app/accounts/page.tsx), [src/components/accounts/accounts-workspace.tsx](src/components/accounts/accounts-workspace.tsx), activated `/accounts` in [app-shell.tsx](src/components/workspace/app-shell.tsx), [src/proxy.ts](src/proxy.ts), [src/app/page.tsx](src/app/page.tsx), and [readiness-strip.tsx](src/components/workspace/readiness-strip.tsx) (`11/11` tables).

---

## 3. Database Migrations & Status

- **Additive Migration Generated, Reviewed & Applied:** `drizzle/0003_freezing_speed.sql`
  - Created `oauth_authorization_states` (`id`, `state_hash` UNIQUE, `user_id` FK -> `users.id ON DELETE cascade`, `session_id` FK -> `auth_sessions.id ON DELETE cascade`, `provider_id`, `redirect_uri`, `return_to`, `encrypted_code_verifier`, `code_challenge_method`, `scopes`, `expires_at`, `consumed_at`, `created_at`, plus indexes on `user_id` and `expires_at`).
  - Zero destructive operations; all 10 existing tables preserved intact.
- **Neon PostgreSQL Live Status:** `11/11` tables live and verified (`PostgreSQL 18.7`, migrations `0000`, `0001`, `0002`, `0003` applied).

---

## 4. Exact Tests Executed & Actual Outcomes

| Check | Command | Actual Outcome |
| --- | --- | --- |
| Additive Migration | `npm run db:generate` + SQL review + `npm run db:migrate` | **PASS** — `drizzle/0003_freezing_speed.sql` applied cleanly (`11/11` tables live) |
| TypeScript Strict Check | `npm run typecheck` | **PASS** (exit 0) |
| ESLint | `npm run lint` | **PASS** (exit 0, 0 errors, 0 warnings) |
| Vitest Unit & Neon Integration | `npm run test` | **PASS** — **10/10 files, 48/48 tests passed** (adds `oauth-security-unit.test.ts` 8 tests + `oauth-integration.test.ts` 5 comprehensive Neon DB tests covering PKCE, redirects, state replay/race/expiry/session-mismatch, AES-256-GCM DB verification, zero plaintext in `auth_accounts`, cross-user isolation, and disconnect revocation success/failure; preserves all M1–M3 suites) |
| Production Build | `npm run build` | **PASS** — Next.js `16.4.6` Turbopack compiled all 24 routes + `Proxy` cleanly |
| Playwright Chromium E2E | `npm run test:e2e` | **PASS** — **7/7 Chromium tests passed** (`accounts-oauth.spec.ts` 2/2 + `auth-settings.spec.ts` 3/3 + `composer-media.spec.ts` 2/2) against production `next start` + Neon PostgreSQL |

---

## 5. Security Controls Implemented vs. Remaining Limitations

### Implemented (Closed from Pre-M4 Audit)
- Server-side OAuth authorization-code + PKCE (`S256`) flow, atomic single-use SHA-256 state bound to user + session, exact trusted redirect URI validation, internal return-path allowlist, fail-closed AES-256-GCM token storage strictly in `social_accounts` (never `auth_accounts`), server-enforced user ownership on every social account query/mutation, safe token-free API views, error/log redaction, zero-spend rate limiting, and disconnect/revocation lifecycle.

### Still Missing / Deferred Intentionally
1. **Automated Token Refresh Scheduler & Expiry Transitions:** `token_expires_at` is persisted and `getDecryptedSocialAccountTokens()` is ready, but proactive background token refresh jobs will be added alongside the first real provider adapter and Milestone 5 worker.
2. **Multi-Instance Distributed Rate Limiting:** Current rate limiter is in-memory per Node.js process (sufficient for zero-spend single-instance/dev, but multi-instance serverless deployments should back it with PostgreSQL or Upstash Redis).
3. **Key Rotation Re-Encryption CLI/Job:** Cipher payload versioning (`v1:`) and rotation design are documented; automated batch re-encryption tooling is deferred until real production tokens exist.
4. **Real Provider Adapters & App Reviews:** No real LinkedIn, YouTube, Meta, Pinterest, or TikTok OAuth adapters are registered yet — each requires separate review, credentials, and approval before enabling live connections.

---

## 6. Git Branch & Commits

- **Branch:** `main` tracking `origin/main` (`https://github.com/jeiso-n/surgeventa.git`)
- **Audit Checkpoint Pushed:** `521583f` (`docs(security): record pre-M4 OAuth security audit and missing-key tests`)
- **M4 Implementation Commit:** Committed separately and pushed to `origin/main` (exact commit hash reported in handover).
- **Secrets Hygiene:** `.env.local` and `./storage/local/` remain strictly gitignored.

---

## 7. Next Milestone

**Provider-Specific Social Adapter Review & Implementation (M4B — LinkedIn / YouTube) -> Milestone 5 (Scheduling Engine & Calendar):**
- After independent review of this OAuth security foundation, implement and approve individual free-tier official adapters (starting with LinkedIn `w_member_social` and YouTube Data API v3) plus Assisted Publishing handoffs for X and Reddit.
