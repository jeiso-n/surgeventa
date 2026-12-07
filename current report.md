# Surgeventa — Current Project Report

**Official Product Name:** **Surgeventa** (`surgeventa`)  
**Last Updated:** 2026-12-07  
**Active Milestone:** Milestone 3 — Unified Content Composer, Media Library & Validation (**Implemented & Verified; Pending Independent Review Before Commit/Push**)  
**ChatGPT Independent Review Verdict:** Pending review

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

- **Branch:** `main` tracking `origin/main` (`https://github.com/jeiso-n/surgeventa.git`), HEAD at `e711f3a`
- **Working Tree:** Contains verified Milestone 3 changes (**uncommitted and unpushed**, awaiting independent review and explicit approval per Milestone 3 Git rules).
- **Secrets / Media Hygiene:** `.env.local` and `./storage/local/` remain strictly gitignored.

---

## 7. Next Milestone

**Milestone 4 — Social Accounts & First Verified Direct Integrations:**
- OAuth 2.0 state/PKCE framework and encrypted token lifecycle (`AES-256-GCM`) with expiry/revocation handling.
- Social Accounts management UI (`/accounts`) and `/api/v1/accounts*` APIs.
- First verified free-tier direct adapters (**LinkedIn** & **YouTube**, followed by **Threads**), plus honest **Assisted Publishing** handoff workflows for **X** and **Reddit**.
