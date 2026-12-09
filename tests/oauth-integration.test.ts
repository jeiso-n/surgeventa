import dotenv from "dotenv";
import { randomBytes, randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getEnvironmentReadiness } from "@/lib/env";
import { getAuth } from "@/server/auth";
import { getDb } from "@/server/db";
import {
  authAccounts,
  oauthAuthorizationStates,
  socialAccounts,
  users,
} from "@/server/db/schema";
import {
  completeOAuthCallback,
  initiateOAuthConnection,
} from "@/server/oauth/oauth-service";
import { cleanupExpiredOAuthStates } from "@/server/oauth/oauth-state";
import { OAuthProviderRegistry } from "@/server/oauth/provider-registry";
import { MockOAuthProvider } from "@/server/oauth/providers/mock-provider";
import {
  disconnectUserSocialAccount,
  getDecryptedSocialAccountTokens,
  getUserSocialAccountById,
  listUserSocialAccounts,
  updateUserSocialAccountMetadata,
} from "@/server/services/social-account-service";

dotenv.config({ path: ".env.local" });

const dbReady = getEnvironmentReadiness().databaseConfigured;
const TEST_ENCRYPTION_KEY = randomBytes(32).toString("hex");
const WRONG_ENCRYPTION_KEY = randomBytes(32).toString("hex");

function makeTestEnv(overrides: Record<string, string | undefined> = {}) {
  return {
    NODE_ENV: "test",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    TOKEN_ENCRYPTION_KEY: TEST_ENCRYPTION_KEY,
    ENABLE_MOCK_OAUTH_PROVIDER: "true",
    OAUTH_STATE_TTL_SECONDS: "600",
    ...overrides,
  };
}

describe.skipIf(!dbReady)("M4 OAuth Foundation & Social Account Isolation (Neon PostgreSQL)", () => {
  const suffix = randomUUID().slice(0, 8);
  const createdUserIds: string[] = [];

  let userAId = "";
  let userASession1Id = "";
  let userASession2Id = "";
  let userBId = "";
  let userBSessionId = "";

  let connectedAccountAId = "";

  beforeAll(async () => {
    const auth = getAuth();
    const emailA = `vitest-m4-a-${suffix}@test.surgeventa.invalid`;
    const passA = "OAuthTestPass!2026A";
    const resA1 = await auth.api.signUpEmail({
      body: { name: "OAuth User A", email: emailA, password: passA },
    });
    userAId = resA1.user.id;
    createdUserIds.push(userAId);

    const sA1 = await auth.api.getSession({
      headers: new Headers({ Authorization: `Bearer ${resA1.token}` }),
    });
    userASession1Id = sA1!.session.id;

    // Create a second distinct session for User A to test session binding
    const resA2 = await auth.api.signInEmail({
      body: { email: emailA, password: passA },
    });
    const sA2 = await auth.api.getSession({
      headers: new Headers({ Authorization: `Bearer ${resA2.token}` }),
    });
    userASession2Id = sA2!.session.id;

    const emailB = `vitest-m4-b-${suffix}@test.surgeventa.invalid`;
    const resB = await auth.api.signUpEmail({
      body: { name: "OAuth User B", email: emailB, password: "OAuthTestPass!2026B" },
    });
    userBId = resB.user.id;
    createdUserIds.push(userBId);

    const sB = await auth.api.getSession({
      headers: new Headers({ Authorization: `Bearer ${resB.token}` }),
    });
    userBSessionId = sB!.session.id;
  });

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await getDb().delete(users).where(inArray(users.id, createdUserIds));
    }
  });

  function createMockRegistry(failRevocation = false) {
    const registry = new OAuthProviderRegistry();
    registry.register(new MockOAuthProvider({ failRevocation }));
    return registry;
  }

  it("fails closed when TOKEN_ENCRYPTION_KEY is missing or provider is unregistered", async () => {
    const registry = createMockRegistry();

    const missingKeyRes = await initiateOAuthConnection({
      userId: userAId,
      sessionId: userASession1Id,
      providerId: "mock",
      registry,
      envSource: makeTestEnv({ TOKEN_ENCRYPTION_KEY: "" }),
    });
    expect(missingKeyRes.ok).toBe(false);
    if (!missingKeyRes.ok) {
      expect(missingKeyRes.code).toBe("ENCRYPTION_KEY_UNAVAILABLE");
    }

    const unregisteredRes = await initiateOAuthConnection({
      userId: userAId,
      sessionId: userASession1Id,
      providerId: "linkedin",
      registry,
      envSource: makeTestEnv(),
    });
    expect(unregisteredRes.ok).toBe(false);
    if (!unregisteredRes.ok) {
      expect(unregisteredRes.code).toBe("PROVIDER_NOT_REGISTERED");
    }
  });

  it("completes mock OAuth with PKCE, stores encrypted tokens only in social_accounts, and blocks replay", async () => {
    const registry = createMockRegistry();
    const envSource = makeTestEnv();

    const init = await initiateOAuthConnection({
      userId: userAId,
      sessionId: userASession1Id,
      providerId: "mock",
      returnTo: "/accounts",
      registry,
      envSource,
    });
    expect(init.ok).toBe(true);
    if (!init.ok) return;

    const authUrl = new URL(init.data.authorizationUrl);
    const rawState = authUrl.searchParams.get("state")!;
    expect(rawState.length).toBeGreaterThanOrEqual(32);
    expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(authUrl.searchParams.get("code_challenge")).toBeTruthy();

    // Session mismatch (User A session 2 or User B) must be rejected without consuming state
    const wrongSession = await completeOAuthCallback({
      userId: userAId,
      sessionId: userASession2Id,
      providerId: "mock",
      state: rawState,
      code: `mock_code_for:${rawState}`,
      registry,
      envSource,
    });
    expect(wrongSession.ok).toBe(false);
    if (!wrongSession.ok) expect(wrongSession.code).toBe("SESSION_MISMATCH");

    const wrongUser = await completeOAuthCallback({
      userId: userBId,
      sessionId: userBSessionId,
      providerId: "mock",
      state: rawState,
      code: `mock_code_for:${rawState}`,
      registry,
      envSource,
    });
    expect(wrongUser.ok).toBe(false);
    if (!wrongUser.ok) expect(wrongUser.code).toBe("SESSION_MISMATCH");

    // Concurrent callback race: strictly ONE succeeds, the other fails with STATE_REUSED
    const [r1, r2] = await Promise.all([
      completeOAuthCallback({
        userId: userAId,
        sessionId: userASession1Id,
        providerId: "mock",
        state: rawState,
        code: `mock_code_for:${rawState}`,
        registry,
        envSource,
      }),
      completeOAuthCallback({
        userId: userAId,
        sessionId: userASession1Id,
        providerId: "mock",
        state: rawState,
        code: `mock_code_for:${rawState}`,
        registry,
        envSource,
      }),
    ]);

    const successes = [r1, r2].filter((r) => r.ok);
    const failures = [r1, r2].filter((r) => !r.ok);
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);
    if (!failures[0].ok) {
      expect(failures[0].code).toBe("STATE_REUSED");
    }

    const success = successes[0];
    if (!success.ok) return;
    connectedAccountAId = success.data.account.id;

    // Safe API view must NEVER contain token fields
    const serializedView = JSON.stringify(success.data.account);
    expect(serializedView).not.toContain("mock_access_token");
    expect(serializedView).not.toContain("mock_refresh_token");
    expect(serializedView).not.toContain("encryptedAccessToken");
    expect(serializedView).not.toContain("v1:");

    // Raw DB row must store AES-256-GCM ciphertext (never plaintext)
    const [dbRow] = await getDb()
      .select()
      .from(socialAccounts)
      .where(eq(socialAccounts.id, connectedAccountAId))
      .limit(1);

    expect(dbRow.encryptedAccessToken?.startsWith("v1:")).toBe(true);
    expect(dbRow.encryptedAccessToken).not.toContain("mock_access_token");
    expect(dbRow.encryptedRefreshToken?.startsWith("v1:")).toBe(true);

    // Better Auth auth_accounts must NOT receive social provider tokens
    const betterAuthRows = await getDb()
      .select({ accessToken: authAccounts.accessToken, refreshToken: authAccounts.refreshToken })
      .from(authAccounts)
      .where(eq(authAccounts.userId, userAId));
    for (const row of betterAuthRows) {
      expect(row.accessToken).toBeNull();
      expect(row.refreshToken).toBeNull();
    }

    // Trusted server decryption succeeds with right key and fails with wrong key
    const decrypted = await getDecryptedSocialAccountTokens(
      userAId,
      connectedAccountAId,
      TEST_ENCRYPTION_KEY,
    );
    expect(decrypted?.accessToken).toContain("mock_access_token_");
    await expect(
      getDecryptedSocialAccountTokens(userAId, connectedAccountAId, WRONG_ENCRYPTION_KEY),
    ).rejects.toThrow();
  });

  it("rejects forged, expired, provider-mismatched, error callbacks, and redacts exchange errors", async () => {
    const registry = createMockRegistry();
    const envSource = makeTestEnv();

    // Forged state
    const forged = await completeOAuthCallback({
      userId: userAId,
      sessionId: userASession1Id,
      providerId: "mock",
      state: "forged_state_value_with_enough_length_123456",
      code: "any_code",
      registry,
      envSource,
    });
    expect(forged.ok).toBe(false);
    if (!forged.ok) expect(forged.code).toBe("STATE_INVALID");

    // Provider error callback consumes state safely so it cannot be reused
    const errInit = await initiateOAuthConnection({
      userId: userAId,
      sessionId: userASession1Id,
      providerId: "mock",
      registry,
      envSource,
    });
    expect(errInit.ok).toBe(true);
    if (!errInit.ok) return;
    const errState = new URL(errInit.data.authorizationUrl).searchParams.get("state")!;

    const denied = await completeOAuthCallback({
      userId: userAId,
      sessionId: userASession1Id,
      providerId: "mock",
      state: errState,
      providerError: "access_denied",
      registry,
      envSource,
    });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.code).toBe("PROVIDER_AUTH_DENIED");

    // Reusing the denied state must fail with STATE_REUSED
    const reuseDenied = await completeOAuthCallback({
      userId: userAId,
      sessionId: userASession1Id,
      providerId: "mock",
      state: errState,
      code: `mock_code_for:${errState}`,
      registry,
      envSource,
    });
    expect(reuseDenied.ok).toBe(false);
    if (!reuseDenied.ok) expect(reuseDenied.code).toBe("STATE_REUSED");

    // Token exchange error redacts sensitive provider text
    const failExInit = await initiateOAuthConnection({
      userId: userAId,
      sessionId: userASession1Id,
      providerId: "mock",
      registry,
      envSource,
    });
    expect(failExInit.ok).toBe(true);
    if (!failExInit.ok) return;
    const failExState = new URL(failExInit.data.authorizationUrl).searchParams.get("state")!;

    const failEx = await completeOAuthCallback({
      userId: userAId,
      sessionId: userASession1Id,
      providerId: "mock",
      state: failExState,
      code: "mock_code_error",
      registry,
      envSource,
    });
    expect(failEx.ok).toBe(false);
    if (!failEx.ok) {
      expect(failEx.code).toBe("TOKEN_EXCHANGE_FAILED");
      expect(failEx.message).not.toContain("SUPER_SECRET_LEAK");
    }

    // Expired state rejection and safe cleanup
    const expInit = await initiateOAuthConnection({
      userId: userAId,
      sessionId: userASession1Id,
      providerId: "mock",
      registry,
      envSource,
      ttlSecondsOverride: 1,
    });
    expect(expInit.ok).toBe(true);
    if (!expInit.ok) return;
    const expState = new URL(expInit.data.authorizationUrl).searchParams.get("state")!;

    // Backdate expiresAt in DB to avoid sleeping
    await getDb()
      .update(oauthAuthorizationStates)
      .set({ expiresAt: new Date(Date.now() - 5_000) })
      .where(eq(oauthAuthorizationStates.userId, userAId));

    const expiredRes = await completeOAuthCallback({
      userId: userAId,
      sessionId: userASession1Id,
      providerId: "mock",
      state: expState,
      code: `mock_code_for:${expState}`,
      registry,
      envSource,
    });
    expect(expiredRes.ok).toBe(false);
    if (!expiredRes.ok) expect(expiredRes.code).toBe("STATE_EXPIRED");

    const cleanedCount = await cleanupExpiredOAuthStates();
    expect(cleanedCount).toBeGreaterThanOrEqual(1);
  });

  it("enforces strict cross-user ownership on read, update, and disconnect", async () => {
    // User B cannot list, read, update, or disconnect User A's account
    const listB = await listUserSocialAccounts(userBId);
    expect(listB.some((a) => a.id === connectedAccountAId)).toBe(false);

    expect(await getUserSocialAccountById(userBId, connectedAccountAId)).toBeNull();

    const modB = await updateUserSocialAccountMetadata(userBId, connectedAccountAId, {
      displayName: "Hijacked",
    });
    expect(modB.ok).toBe(false);
    if (!modB.ok) expect(modB.status).toBe(404);

    const discB = await disconnectUserSocialAccount(userBId, connectedAccountAId, {
      registry: createMockRegistry(),
      providerIdOverride: "mock",
      encryptionKeyHex: TEST_ENCRYPTION_KEY,
    });
    expect(discB.ok).toBe(false);
    if (!discB.ok) expect(discB.status).toBe(404);
  });

  it("handles disconnect with revocation success and revocation failure safely", async () => {
    // 1. Disconnect with simulated provider revocation failure still removes local encrypted tokens
    const failDisc = await disconnectUserSocialAccount(userAId, connectedAccountAId, {
      registry: createMockRegistry(true),
      providerIdOverride: "mock",
      encryptionKeyHex: TEST_ENCRYPTION_KEY,
    });
    expect(failDisc.ok).toBe(true);
    if (failDisc.ok) {
      expect(failDisc.data.providerRevocationAttempted).toBe(true);
      expect(failDisc.data.providerRevoked).toBe(false);
      expect(failDisc.data.revocationWarning).toBeTruthy();
      expect(failDisc.data.account.status).toBe("revoked");
    }

    const [afterFailRow] = await getDb()
      .select()
      .from(socialAccounts)
      .where(eq(socialAccounts.id, connectedAccountAId))
      .limit(1);
    expect(afterFailRow.encryptedAccessToken).toBeNull();
    expect(afterFailRow.encryptedRefreshToken).toBeNull();

    // 2. Reconnect and disconnect with successful mock revocation
    const registry = createMockRegistry(false);
    const envSource = makeTestEnv();
    const reInit = await initiateOAuthConnection({
      userId: userAId,
      sessionId: userASession1Id,
      providerId: "mock",
      registry,
      envSource,
    });
    expect(reInit.ok).toBe(true);
    if (!reInit.ok) return;
    const reState = new URL(reInit.data.authorizationUrl).searchParams.get("state")!;
    const reCb = await completeOAuthCallback({
      userId: userAId,
      sessionId: userASession1Id,
      providerId: "mock",
      state: reState,
      code: `mock_code_for:${reState}`,
      registry,
      envSource,
    });
    expect(reCb.ok).toBe(true);
    if (!reCb.ok) return;

    const okDisc = await disconnectUserSocialAccount(userAId, reCb.data.account.id, {
      registry,
      providerIdOverride: "mock",
      encryptionKeyHex: TEST_ENCRYPTION_KEY,
    });
    expect(okDisc.ok).toBe(true);
    if (okDisc.ok) {
      expect(okDisc.data.providerRevocationAttempted).toBe(true);
      expect(okDisc.data.providerRevoked).toBe(true);
      expect(okDisc.data.revocationWarning).toBeNull();
      expect(okDisc.data.account.status).toBe("revoked");
    }
  });
});
