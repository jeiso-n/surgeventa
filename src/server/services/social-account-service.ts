import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { PlatformId } from "@/domain/platforms";
import { getDb } from "@/server/db";
import { socialAccounts } from "@/server/db/schema";
import type { OAuthProviderRegistry } from "@/server/oauth/provider-registry";
import type { OAuthProviderId } from "@/server/oauth/types";
import { sanitizeOAuthErrorMessage } from "@/server/security/redaction";
import {
  decryptToken,
  encryptToken,
  requireServerEncryptionKey,
} from "@/server/security/token-cipher";

export type SocialAccountStatus =
  | "active"
  | "expired"
  | "revoked"
  | "error"
  | "assisted_only";

/**
 * Public-safe representation of a connected social account.
 * NEVER includes plaintext or encrypted tokens, authorization codes, or secrets.
 */
export interface SocialAccountView {
  id: string;
  platform: PlatformId;
  externalAccountId: string;
  displayName: string;
  handle: string | null;
  avatarUrl: string | null;
  status: SocialAccountStatus;
  tokenExpiresAt: string | null;
  scopes: string[];
  lastVerifiedAt: string | null;
  lastErrorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertSocialAccountInput {
  platform: PlatformId;
  externalAccountId: string;
  displayName: string;
  handle?: string | null;
  avatarUrl?: string | null;
  accessToken: string;
  refreshToken?: string | null;
  tokenExpiresAt?: Date | null;
  scopes: string[];
  encryptionKeyHex?: string;
}

export const updateSocialAccountMetadataSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, "Display name cannot be empty.")
    .max(120, "Display name must be 120 characters or fewer.")
    .optional(),
  handle: z
    .string()
    .trim()
    .max(120, "Handle must be 120 characters or fewer.")
    .nullable()
    .optional(),
});

export type UpdateSocialAccountMetadataInput = z.infer<
  typeof updateSocialAccountMetadataSchema
>;

export interface DisconnectAccountResult {
  ok: true;
  account: SocialAccountView;
  providerRevocationAttempted: boolean;
  providerRevoked: boolean;
  revocationWarning: string | null;
}

export type SocialAccountServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: 400 | 404 | 503; code: string; message: string };

function toSafeSocialAccountView(row: {
  id: string;
  platform: PlatformId;
  externalAccountId: string;
  displayName: string;
  handle: string | null;
  avatarUrl: string | null;
  status: SocialAccountStatus;
  tokenExpiresAt: Date | null;
  scopes: string[];
  lastVerifiedAt: Date | null;
  lastErrorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
}): SocialAccountView {
  return {
    id: row.id,
    platform: row.platform,
    externalAccountId: row.externalAccountId,
    displayName: row.displayName,
    handle: row.handle,
    avatarUrl: row.avatarUrl,
    status: row.status,
    tokenExpiresAt: row.tokenExpiresAt ? row.tokenExpiresAt.toISOString() : null,
    scopes: Array.isArray(row.scopes) ? row.scopes : [],
    lastVerifiedAt: row.lastVerifiedAt ? row.lastVerifiedAt.toISOString() : null,
    lastErrorMessage: row.lastErrorMessage,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Lists all social accounts strictly owned by the authenticated user.
 */
export async function listUserSocialAccounts(userId: string): Promise<SocialAccountView[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: socialAccounts.id,
      platform: socialAccounts.platform,
      externalAccountId: socialAccounts.externalAccountId,
      displayName: socialAccounts.displayName,
      handle: socialAccounts.handle,
      avatarUrl: socialAccounts.avatarUrl,
      status: socialAccounts.status,
      tokenExpiresAt: socialAccounts.tokenExpiresAt,
      scopes: socialAccounts.scopes,
      lastVerifiedAt: socialAccounts.lastVerifiedAt,
      lastErrorMessage: socialAccounts.lastErrorMessage,
      createdAt: socialAccounts.createdAt,
      updatedAt: socialAccounts.updatedAt,
    })
    .from(socialAccounts)
    .where(eq(socialAccounts.userId, userId))
    .orderBy(desc(socialAccounts.updatedAt));

  return rows.map(toSafeSocialAccountView);
}

/**
 * Reads a single social account strictly owned by userId. Returns null if
 * missing or owned by another user.
 */
export async function getUserSocialAccountById(
  userId: string,
  accountId: string,
): Promise<SocialAccountView | null> {
  const db = getDb();
  const [row] = await db
    .select({
      id: socialAccounts.id,
      platform: socialAccounts.platform,
      externalAccountId: socialAccounts.externalAccountId,
      displayName: socialAccounts.displayName,
      handle: socialAccounts.handle,
      avatarUrl: socialAccounts.avatarUrl,
      status: socialAccounts.status,
      tokenExpiresAt: socialAccounts.tokenExpiresAt,
      scopes: socialAccounts.scopes,
      lastVerifiedAt: socialAccounts.lastVerifiedAt,
      lastErrorMessage: socialAccounts.lastErrorMessage,
      createdAt: socialAccounts.createdAt,
      updatedAt: socialAccounts.updatedAt,
    })
    .from(socialAccounts)
    .where(and(eq(socialAccounts.id, accountId), eq(socialAccounts.userId, userId)))
    .limit(1);

  return row ? toSafeSocialAccountView(row) : null;
}

/**
 * Encrypts OAuth access/refresh tokens with AES-256-GCM and persists the
 * connected social account strictly under `userId`. Fails closed if the
 * encryption key is missing or invalid.
 */
export async function upsertConnectedSocialAccount(
  userId: string,
  input: UpsertSocialAccountInput,
): Promise<SocialAccountView> {
  const keyHex = input.encryptionKeyHex ?? requireServerEncryptionKey();
  const encryptedAccessToken = encryptToken(input.accessToken, keyHex);
  const encryptedRefreshToken = input.refreshToken
    ? encryptToken(input.refreshToken, keyHex)
    : null;

  const now = new Date();
  const db = getDb();

  const [saved] = await db
    .insert(socialAccounts)
    .values({
      userId,
      platform: input.platform,
      externalAccountId: input.externalAccountId,
      displayName: input.displayName.trim().slice(0, 120) || "Connected Account",
      handle: input.handle ? input.handle.trim().slice(0, 120) : null,
      avatarUrl: input.avatarUrl ?? null,
      status: "active",
      encryptedAccessToken,
      encryptedRefreshToken,
      tokenExpiresAt: input.tokenExpiresAt ?? null,
      scopes: input.scopes,
      lastVerifiedAt: now,
      lastErrorMessage: null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        socialAccounts.userId,
        socialAccounts.platform,
        socialAccounts.externalAccountId,
      ],
      set: {
        displayName: input.displayName.trim().slice(0, 120) || "Connected Account",
        handle: input.handle ? input.handle.trim().slice(0, 120) : null,
        avatarUrl: input.avatarUrl ?? null,
        status: "active",
        encryptedAccessToken,
        encryptedRefreshToken,
        tokenExpiresAt: input.tokenExpiresAt ?? null,
        scopes: input.scopes,
        lastVerifiedAt: now,
        lastErrorMessage: null,
        updatedAt: now,
      },
    })
    .returning();

  return toSafeSocialAccountView(saved);
}

/**
 * Updates safe display metadata on an account strictly owned by userId.
 */
export async function updateUserSocialAccountMetadata(
  userId: string,
  accountId: string,
  input: UpdateSocialAccountMetadataInput,
): Promise<SocialAccountServiceResult<SocialAccountView>> {
  const db = getDb();
  const updates: Partial<typeof socialAccounts.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (input.displayName !== undefined) {
    updates.displayName = input.displayName;
  }
  if (input.handle !== undefined) {
    updates.handle = input.handle;
  }

  const [updated] = await db
    .update(socialAccounts)
    .set(updates)
    .where(and(eq(socialAccounts.id, accountId), eq(socialAccounts.userId, userId)))
    .returning();

  if (!updated) {
    return {
      ok: false,
      status: 404,
      code: "ACCOUNT_NOT_FOUND",
      message: "Social account not found.",
    };
  }

  return { ok: true, data: toSafeSocialAccountView(updated) };
}

/**
 * Trusted server-only helper for decrypting an owned account's OAuth tokens
 * inside refresh or publishing workflows. Never call from client-facing APIs.
 */
export async function getDecryptedSocialAccountTokens(
  userId: string,
  accountId: string,
  encryptionKeyHex?: string,
): Promise<{ accessToken: string; refreshToken: string | null } | null> {
  const keyHex = encryptionKeyHex ?? requireServerEncryptionKey();
  const db = getDb();
  const [row] = await db
    .select({
      encryptedAccessToken: socialAccounts.encryptedAccessToken,
      encryptedRefreshToken: socialAccounts.encryptedRefreshToken,
    })
    .from(socialAccounts)
    .where(and(eq(socialAccounts.id, accountId), eq(socialAccounts.userId, userId)))
    .limit(1);

  if (!row?.encryptedAccessToken) {
    return null;
  }

  return {
    accessToken: decryptToken(row.encryptedAccessToken, keyHex),
    refreshToken: row.encryptedRefreshToken
      ? decryptToken(row.encryptedRefreshToken, keyHex)
      : null,
  };
}

/**
 * Disconnects a social account strictly owned by userId:
 * 1. Verifies ownership.
 * 2. Attempts best-effort provider revocation ONLY if an adapter is registered
 *    and supports `revokeToken`.
 * 3. Always removes local encrypted access & refresh tokens and marks `status = "revoked"`.
 * 4. Persists only a safe, redacted error summary if provider revocation fails.
 */
export async function disconnectUserSocialAccount(
  userId: string,
  accountId: string,
  options?: {
    registry?: OAuthProviderRegistry;
    providerIdOverride?: OAuthProviderId;
    encryptionKeyHex?: string;
  },
): Promise<SocialAccountServiceResult<DisconnectAccountResult>> {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(socialAccounts)
    .where(and(eq(socialAccounts.id, accountId), eq(socialAccounts.userId, userId)))
    .limit(1);

  if (!existing) {
    return {
      ok: false,
      status: 404,
      code: "ACCOUNT_NOT_FOUND",
      message: "Social account not found.",
    };
  }

  let providerRevocationAttempted = false;
  let providerRevoked = false;
  let revocationWarning: string | null = null;

  const lookupProviderId = options?.providerIdOverride ?? existing.platform;
  const adapter = options?.registry?.get(lookupProviderId) ?? null;

  if (adapter?.revokeToken && existing.encryptedAccessToken) {
    providerRevocationAttempted = true;
    try {
      const keyHex = options?.encryptionKeyHex ?? requireServerEncryptionKey();
      const accessToken = decryptToken(existing.encryptedAccessToken, keyHex);
      const revResult = await adapter.revokeToken({
        token: accessToken,
        tokenTypeHint: "access_token",
      });
      providerRevoked = revResult.revoked;
      if (!revResult.revoked) {
        revocationWarning = sanitizeOAuthErrorMessage(
          revResult.safeError,
          "Local credentials removed, but provider-side token revocation did not confirm success.",
        );
      }
    } catch (err) {
      providerRevoked = false;
      revocationWarning = sanitizeOAuthErrorMessage(
        err,
        "Local credentials removed, but provider-side token revocation failed.",
      );
    }
  }

  const [updated] = await db
    .update(socialAccounts)
    .set({
      status: "revoked",
      encryptedAccessToken: null,
      encryptedRefreshToken: null,
      tokenExpiresAt: null,
      lastErrorMessage: revocationWarning,
      updatedAt: new Date(),
    })
    .where(and(eq(socialAccounts.id, existing.id), eq(socialAccounts.userId, userId)))
    .returning();

  return {
    ok: true,
    data: {
      ok: true,
      account: toSafeSocialAccountView(updated),
      providerRevocationAttempted,
      providerRevoked,
      revocationWarning,
    },
  };
}
