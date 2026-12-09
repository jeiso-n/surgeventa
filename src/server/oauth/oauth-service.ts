import "server-only";
import { parseEnv } from "@/lib/env";
import {
  consumeOAuthStateTransaction,
  createOAuthStateTransaction,
  type ConsumeOAuthStateFailureCode,
} from "@/server/oauth/oauth-state";
import { generatePkcePair } from "@/server/oauth/pkce";
import {
  createDefaultOAuthRegistry,
  type OAuthProviderRegistry,
} from "@/server/oauth/provider-registry";
import {
  buildTrustedCallbackUri,
  validateCallbackUri,
  validateReturnToPath,
  type AllowedReturnPath,
} from "@/server/oauth/redirect-validation";
import { sanitizeOAuthErrorMessage } from "@/server/security/redaction";
import { requireServerEncryptionKey } from "@/server/security/token-cipher";
import {
  upsertConnectedSocialAccount,
  type SocialAccountView,
} from "@/server/services/social-account-service";

export type OAuthServiceResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      status: 400 | 401 | 403 | 404 | 409 | 502 | 503;
      code: string;
      message: string;
      returnTo?: AllowedReturnPath;
    };

export interface InitiateOAuthResult {
  authorizationUrl: string;
  providerId: string;
  expiresAt: string;
}

export interface CompleteOAuthCallbackResult {
  account: SocialAccountView;
  returnTo: AllowedReturnPath;
}

/**
 * Initiates a server-side OAuth 2.0 authorization-code + PKCE transaction bound
 * strictly to the authenticated user and session.
 */
export async function initiateOAuthConnection(params: {
  userId: string;
  sessionId: string;
  providerId: string;
  returnTo?: string | null;
  registry?: OAuthProviderRegistry;
  envSource?: Record<string, string | undefined>;
  ttlSecondsOverride?: number;
}): Promise<OAuthServiceResult<InitiateOAuthResult>> {
  const source = params.envSource ?? process.env;
  const registry = params.registry ?? createDefaultOAuthRegistry(source);
  const adapter = registry.get(params.providerId);

  if (!adapter) {
    return {
      ok: false,
      status: 404,
      code: "PROVIDER_NOT_REGISTERED",
      message: "This social OAuth provider is not registered on this server.",
    };
  }

  if (!adapter.config.isConfigured(source)) {
    return {
      ok: false,
      status: 503,
      code: "PROVIDER_NOT_CONFIGURED",
      message: `${adapter.config.displayName} credentials are not configured.`,
    };
  }

  // Fail closed if TOKEN_ENCRYPTION_KEY is missing or invalid.
  let encryptionKeyHex: string;
  try {
    encryptionKeyHex = requireServerEncryptionKey(source);
  } catch {
    return {
      ok: false,
      status: 503,
      code: "ENCRYPTION_KEY_UNAVAILABLE",
      message: "Server token encryption is not configured. OAuth connections are disabled.",
    };
  }

  const returnToCheck = validateReturnToPath(params.returnTo);
  if (!returnToCheck.valid) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_RETURN_TO",
      message: returnToCheck.reason,
    };
  }

  let redirectUri: string;
  try {
    redirectUri = buildTrustedCallbackUri(adapter.config.id, source);
  } catch (err) {
    return {
      ok: false,
      status: 503,
      code: "INVALID_CALLBACK_CONFIG",
      message: sanitizeOAuthErrorMessage(err, "Server OAuth callback URL configuration is invalid."),
    };
  }

  const env = parseEnv(source);
  const usePkce = adapter.config.supportsPkce || adapter.config.requiresPkce;
  const pkce = usePkce ? generatePkcePair() : null;

  const createdState = await createOAuthStateTransaction({
    userId: params.userId,
    sessionId: params.sessionId,
    providerId: adapter.config.id,
    redirectUri,
    returnTo: returnToCheck.path,
    scopes: adapter.config.defaultScopes,
    codeVerifier: pkce?.codeVerifier ?? null,
    codeChallengeMethod: pkce?.codeChallengeMethod ?? null,
    encryptionKeyHex,
    ttlSeconds: params.ttlSecondsOverride ?? env.OAUTH_STATE_TTL_SECONDS,
  });

  const authorizationUrl = adapter.buildAuthorizationUrl({
    state: createdState.rawState,
    redirectUri,
    scopes: adapter.config.defaultScopes,
    codeChallenge: pkce?.codeChallenge,
    codeChallengeMethod: pkce?.codeChallengeMethod,
  });

  return {
    ok: true,
    data: {
      authorizationUrl,
      providerId: adapter.config.id,
      expiresAt: createdState.expiresAt.toISOString(),
    },
  };
}

function mapStateFailureStatus(code: ConsumeOAuthStateFailureCode): 400 | 403 | 409 {
  switch (code) {
    case "SESSION_MISMATCH":
      return 403;
    case "STATE_REUSED":
      return 409;
    default:
      return 400;
  }
}

/**
 * Handles an OAuth 2.0 callback for the currently authenticated user & session:
 * - Atomically consumes single-use state (including on provider error callbacks).
 * - Verifies exact redirect URI and PKCE verifier requirements.
 * - Exchanges authorization code server-side and encrypts tokens with AES-256-GCM.
 * - Never returns tokens, codes, or verifiers.
 */
export async function completeOAuthCallback(params: {
  userId: string;
  sessionId: string;
  providerId: string;
  state?: string | null;
  code?: string | null;
  providerError?: string | null;
  registry?: OAuthProviderRegistry;
  envSource?: Record<string, string | undefined>;
}): Promise<OAuthServiceResult<CompleteOAuthCallbackResult>> {
  const source = params.envSource ?? process.env;
  const registry = params.registry ?? createDefaultOAuthRegistry(source);
  const adapter = registry.get(params.providerId);

  if (!adapter) {
    return {
      ok: false,
      status: 404,
      code: "PROVIDER_NOT_REGISTERED",
      message: "Unrecognized OAuth provider.",
    };
  }

  let encryptionKeyHex: string;
  try {
    encryptionKeyHex = requireServerEncryptionKey(source);
  } catch {
    return {
      ok: false,
      status: 503,
      code: "ENCRYPTION_KEY_UNAVAILABLE",
      message: "Server token encryption is unavailable.",
    };
  }

  // Atomically consume & validate state FIRST (even when provider returned ?error=...).
  const stateResult = await consumeOAuthStateTransaction({
    rawState: params.state,
    userId: params.userId,
    sessionId: params.sessionId,
    providerId: adapter.config.id,
    encryptionKeyHex,
  });

  if (!stateResult.ok) {
    return {
      ok: false,
      status: mapStateFailureStatus(stateResult.code),
      code: stateResult.code,
      message: stateResult.message,
    };
  }

  const tx = stateResult.transaction;
  const safeReturnCheck = validateReturnToPath(tx.returnTo);
  const safeReturnTo: AllowedReturnPath = safeReturnCheck.valid
    ? safeReturnCheck.path
    : "/accounts";

  if (params.providerError) {
    return {
      ok: false,
      status: 400,
      code: "PROVIDER_AUTH_DENIED",
      message: sanitizeOAuthErrorMessage(
        `Authorization was declined or failed at ${adapter.config.displayName}.`,
      ),
      returnTo: safeReturnTo,
    };
  }

  const trimmedCode = params.code?.trim();
  if (!trimmedCode) {
    return {
      ok: false,
      status: 400,
      code: "CODE_MISSING",
      message: "Authorization code was missing from the OAuth callback.",
      returnTo: safeReturnTo,
    };
  }

  // Enforce exact trusted callback URI match.
  let expectedCallbackUri: string;
  try {
    expectedCallbackUri = buildTrustedCallbackUri(adapter.config.id, source);
  } catch {
    return {
      ok: false,
      status: 503,
      code: "INVALID_CALLBACK_CONFIG",
      message: "Server OAuth callback URI configuration is invalid.",
      returnTo: safeReturnTo,
    };
  }

  const env = parseEnv(source);
  const uriValidation = validateCallbackUri({
    candidateUri: tx.redirectUri,
    expectedUri: expectedCallbackUri,
    nodeEnv: env.NODE_ENV,
  });

  if (!uriValidation.valid) {
    return {
      ok: false,
      status: 400,
      code: "REDIRECT_URI_MISMATCH",
      message: uriValidation.reason ?? "OAuth callback redirect URI mismatch.",
      returnTo: safeReturnTo,
    };
  }

  // Never downgrade silently if provider requires PKCE.
  if (adapter.config.requiresPkce && !tx.codeVerifier) {
    return {
      ok: false,
      status: 400,
      code: "PKCE_VERIFIER_MISSING",
      message: "Required PKCE verifier was missing for this OAuth transaction.",
      returnTo: safeReturnTo,
    };
  }

  let tokenResponse;
  try {
    tokenResponse = await adapter.exchangeCodeForTokens({
      code: trimmedCode,
      redirectUri: tx.redirectUri,
      codeVerifier: tx.codeVerifier ?? undefined,
    });
  } catch (err) {
    return {
      ok: false,
      status: 502,
      code: "TOKEN_EXCHANGE_FAILED",
      message: sanitizeOAuthErrorMessage(
        err,
        `Failed to complete OAuth token exchange with ${adapter.config.displayName}.`,
      ),
      returnTo: safeReturnTo,
    };
  }

  const tokenExpiresAt =
    typeof tokenResponse.expiresInSeconds === "number" && tokenResponse.expiresInSeconds > 0
      ? new Date(Date.now() + tokenResponse.expiresInSeconds * 1_000)
      : null;

  const account = await upsertConnectedSocialAccount(params.userId, {
    platform: adapter.config.platform,
    externalAccountId: tokenResponse.externalAccountId,
    displayName: tokenResponse.displayName,
    handle: tokenResponse.handle ?? null,
    avatarUrl: tokenResponse.avatarUrl ?? null,
    accessToken: tokenResponse.accessToken,
    refreshToken: tokenResponse.refreshToken ?? null,
    tokenExpiresAt,
    scopes: tokenResponse.scopes.length > 0 ? tokenResponse.scopes : tx.scopes,
    encryptionKeyHex,
  });

  return {
    ok: true,
    data: {
      account,
      returnTo: safeReturnTo,
    },
  };
}
