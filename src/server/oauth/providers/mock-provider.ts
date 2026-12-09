import "server-only";
import { verifyPkceChallenge } from "@/server/oauth/pkce";
import type {
  BuildAuthorizationUrlParams,
  ExchangeCodeParams,
  OAuthProviderAdapter,
  OAuthProviderConfig,
  OAuthRevocationParams,
  OAuthRevocationResult,
  OAuthTokenResponse,
} from "@/server/oauth/types";

export interface MockOAuthProviderOptions {
  failRevocation?: boolean;
  expectedRedirectUri?: string;
}

/**
 * Synthetic, test-only OAuth provider implementing PKCE (S256 required),
 * authorization URL construction, synthetic token exchange, and configurable
 * revocation behavior.
 *
 * NOT a real social media integration. Never enabled in production by default.
 */
export class MockOAuthProvider implements OAuthProviderAdapter {
  readonly config: OAuthProviderConfig = {
    id: "mock",
    displayName: "Mock OAuth Provider (Test Only)",
    platform: "linkedin",
    supportsPkce: true,
    requiresPkce: true,
    defaultScopes: ["profile.read", "posts.write"],
    isMock: true,
    isConfigured: (source = process.env) =>
      source.ENABLE_MOCK_OAUTH_PROVIDER === "true" || source.NODE_ENV === "test",
  };

  private readonly issuedChallenges = new Map<string, { challenge: string; method: string; redirectUri: string }>();
  private readonly options: MockOAuthProviderOptions;

  constructor(options: MockOAuthProviderOptions = {}) {
    this.options = options;
  }

  buildAuthorizationUrl(params: BuildAuthorizationUrlParams): string {
    if (!params.codeChallenge || params.codeChallengeMethod !== "S256") {
      throw new Error("MockOAuthProvider requires PKCE with S256 challenge method.");
    }

    // Track challenge keyed by state for synthetic exchange verification
    this.issuedChallenges.set(params.state, {
      challenge: params.codeChallenge,
      method: params.codeChallengeMethod,
      redirectUri: params.redirectUri,
    });

    const url = new URL("https://mock-oauth.surgeventa.invalid/authorize");
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", "mock_client_id");
    url.searchParams.set("redirect_uri", params.redirectUri);
    url.searchParams.set("scope", params.scopes.join(" "));
    url.searchParams.set("state", params.state);
    url.searchParams.set("code_challenge", params.codeChallenge);
    url.searchParams.set("code_challenge_method", params.codeChallengeMethod);
    return url.toString();
  }

  async exchangeCodeForTokens(params: ExchangeCodeParams): Promise<OAuthTokenResponse> {
    if (!params.code || params.code.trim().length === 0) {
      throw new Error("Missing authorization code.");
    }

    if (params.code === "mock_code_error") {
      throw new Error("Synthetic token exchange error: client_secret=SUPER_SECRET_LEAK");
    }

    if (!params.codeVerifier) {
      throw new Error("PKCE code_verifier is required by MockOAuthProvider.");
    }

    // If a challenge was recorded for a state embedded in `mock_code_for:<state>`, verify PKCE S256
    if (params.code.startsWith("mock_code_for:")) {
      const state = params.code.slice("mock_code_for:".length);
      const issued = this.issuedChallenges.get(state);
      if (issued) {
        if (issued.redirectUri !== params.redirectUri) {
          throw new Error("Redirect URI mismatch during token exchange.");
        }
        const pkceCheck = verifyPkceChallenge({
          codeVerifier: params.codeVerifier,
          expectedChallenge: issued.challenge,
          challengeMethod: issued.method,
        });
        if (!pkceCheck.valid) {
          throw new Error(pkceCheck.reason ?? "PKCE verification failed.");
        }
        this.issuedChallenges.delete(state);
      }
    }

    const suffix = params.code.slice(-8).replace(/[^a-zA-Z0-9]/g, "0");
    return {
      accessToken: `mock_access_token_${suffix}_secret`,
      refreshToken: `mock_refresh_token_${suffix}_secret`,
      expiresInSeconds: 3600,
      scopes: [...this.config.defaultScopes],
      externalAccountId: `mock_ext_${suffix}`,
      displayName: "Mock Test Creator",
      handle: `@mock_creator_${suffix}`,
      avatarUrl: null,
    };
  }

  async revokeToken(params: OAuthRevocationParams): Promise<OAuthRevocationResult> {
    if (!params.token) {
      return { attempted: false, revoked: false, safeError: "No token provided for revocation." };
    }

    if (this.options.failRevocation) {
      return {
        attempted: true,
        revoked: false,
        safeError: "Mock provider simulated a revocation endpoint failure.",
      };
    }

    return {
      attempted: true,
      revoked: true,
    };
  }
}
