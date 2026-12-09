import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, lt } from "drizzle-orm";
import { getDb } from "@/server/db";
import { oauthAuthorizationStates } from "@/server/db/schema";
import { decryptToken, encryptToken } from "@/server/security/token-cipher";

export const DEFAULT_OAUTH_STATE_TTL_SECONDS = 600;

export interface CreatedOAuthState {
  id: string;
  rawState: string;
  stateHash: string;
  expiresAt: Date;
}

export interface ConsumedOAuthState {
  id: string;
  userId: string;
  sessionId: string;
  providerId: string;
  redirectUri: string;
  returnTo: string;
  codeVerifier: string | null;
  codeChallengeMethod: string | null;
  scopes: string[];
  expiresAt: Date;
}

export type ConsumeOAuthStateFailureCode =
  | "STATE_MISSING"
  | "STATE_INVALID"
  | "STATE_EXPIRED"
  | "STATE_REUSED"
  | "PROVIDER_MISMATCH"
  | "SESSION_MISMATCH";

export type ConsumeOAuthStateResult =
  | { ok: true; transaction: ConsumedOAuthState }
  | { ok: false; code: ConsumeOAuthStateFailureCode; message: string };

/**
 * Generates a 256-bit cryptographically random OAuth `state` parameter (base64url).
 */
export function generateRawOAuthState(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Computes the SHA-256 hex digest of a raw OAuth `state` value before DB persistence.
 */
export function hashOAuthState(rawState: string): string {
  return createHash("sha256").update(rawState, "utf8").digest("hex");
}

export async function createOAuthStateTransaction(params: {
  userId: string;
  sessionId: string;
  providerId: string;
  redirectUri: string;
  returnTo: string;
  scopes: readonly string[];
  codeVerifier?: string | null;
  codeChallengeMethod?: "S256" | null;
  encryptionKeyHex: string;
  ttlSeconds?: number;
}): Promise<CreatedOAuthState> {
  const rawState = generateRawOAuthState();
  const stateHash = hashOAuthState(rawState);
  const ttl = Math.max(1, params.ttlSeconds ?? DEFAULT_OAUTH_STATE_TTL_SECONDS);
  const expiresAt = new Date(Date.now() + ttl * 1_000);

  const encryptedCodeVerifier = params.codeVerifier
    ? encryptToken(params.codeVerifier, params.encryptionKeyHex)
    : null;

  const db = getDb();
  const [inserted] = await db
    .insert(oauthAuthorizationStates)
    .values({
      stateHash,
      userId: params.userId,
      sessionId: params.sessionId,
      providerId: params.providerId,
      redirectUri: params.redirectUri,
      returnTo: params.returnTo,
      encryptedCodeVerifier,
      codeChallengeMethod: params.codeChallengeMethod ?? null,
      scopes: [...params.scopes],
      expiresAt,
    })
    .returning({ id: oauthAuthorizationStates.id });

  return {
    id: inserted.id,
    rawState,
    stateHash,
    expiresAt,
  };
}

/**
 * Atomically consumes a single-use OAuth state transaction bound to the exact
 * authenticated user, session, and provider. Prevents replay and concurrent race conditions.
 */
export async function consumeOAuthStateTransaction(params: {
  rawState?: string | null;
  userId: string;
  sessionId: string;
  providerId: string;
  encryptionKeyHex: string;
}): Promise<ConsumeOAuthStateResult> {
  const rawState = params.rawState?.trim();
  if (!rawState || rawState.length < 16) {
    return {
      ok: false,
      code: "STATE_MISSING",
      message: "Missing or malformed OAuth state parameter.",
    };
  }

  const stateHash = hashOAuthState(rawState);
  const now = new Date();
  const db = getDb();

  // Atomic single-use update: only one concurrent callback can ever claim this row.
  const [claimed] = await db
    .update(oauthAuthorizationStates)
    .set({ consumedAt: now })
    .where(
      and(
        eq(oauthAuthorizationStates.stateHash, stateHash),
        eq(oauthAuthorizationStates.providerId, params.providerId),
        eq(oauthAuthorizationStates.userId, params.userId),
        eq(oauthAuthorizationStates.sessionId, params.sessionId),
        isNull(oauthAuthorizationStates.consumedAt),
        gt(oauthAuthorizationStates.expiresAt, now),
      ),
    )
    .returning();

  if (claimed) {
    let codeVerifier: string | null = null;
    if (claimed.encryptedCodeVerifier) {
      codeVerifier = decryptToken(claimed.encryptedCodeVerifier, params.encryptionKeyHex);
    }

    return {
      ok: true,
      transaction: {
        id: claimed.id,
        userId: claimed.userId,
        sessionId: claimed.sessionId,
        providerId: claimed.providerId,
        redirectUri: claimed.redirectUri,
        returnTo: claimed.returnTo,
        codeVerifier,
        codeChallengeMethod: claimed.codeChallengeMethod,
        scopes: claimed.scopes,
        expiresAt: claimed.expiresAt,
      },
    };
  }

  // Classify rejection safely without leaking internal IDs or secrets.
  const [existing] = await db
    .select({
      userId: oauthAuthorizationStates.userId,
      sessionId: oauthAuthorizationStates.sessionId,
      providerId: oauthAuthorizationStates.providerId,
      expiresAt: oauthAuthorizationStates.expiresAt,
      consumedAt: oauthAuthorizationStates.consumedAt,
    })
    .from(oauthAuthorizationStates)
    .where(eq(oauthAuthorizationStates.stateHash, stateHash))
    .limit(1);

  if (!existing) {
    return {
      ok: false,
      code: "STATE_INVALID",
      message: "Invalid or unrecognized OAuth state parameter.",
    };
  }

  if (existing.consumedAt) {
    return {
      ok: false,
      code: "STATE_REUSED",
      message: "This OAuth authorization request has already been used.",
    };
  }

  if (existing.expiresAt.getTime() <= now.getTime()) {
    return {
      ok: false,
      code: "STATE_EXPIRED",
      message: "This OAuth authorization request has expired. Please try connecting again.",
    };
  }

  if (existing.providerId !== params.providerId) {
    return {
      ok: false,
      code: "PROVIDER_MISMATCH",
      message: "OAuth state does not match the callback provider.",
    };
  }

  return {
    ok: false,
    code: "SESSION_MISMATCH",
    message: "OAuth callback does not match the initiating authenticated session.",
  };
}

/**
 * Deletes expired OAuth authorization state rows safely.
 */
export async function cleanupExpiredOAuthStates(now = new Date()): Promise<number> {
  const db = getDb();
  const deleted = await db
    .delete(oauthAuthorizationStates)
    .where(lt(oauthAuthorizationStates.expiresAt, now))
    .returning({ id: oauthAuthorizationStates.id });
  return deleted.length;
}
