import "server-only";
import type { PlatformId } from "@/domain/platforms";

export type OAuthProviderId = PlatformId | "mock";

export interface OAuthProviderConfig {
  readonly id: OAuthProviderId;
  readonly displayName: string;
  /**
   * Maps the OAuth provider to a Surgeventa `platform` enum value in `social_accounts`.
   */
  readonly platform: PlatformId;
  readonly supportsPkce: boolean;
  readonly requiresPkce: boolean;
  readonly defaultScopes: readonly string[];
  readonly isMock: boolean;
  isConfigured(source?: Record<string, string | undefined>): boolean;
}

export interface BuildAuthorizationUrlParams {
  state: string;
  redirectUri: string;
  scopes: readonly string[];
  codeChallenge?: string;
  codeChallengeMethod?: "S256";
}

export interface ExchangeCodeParams {
  code: string;
  redirectUri: string;
  codeVerifier?: string;
}

export interface OAuthTokenResponse {
  accessToken: string;
  refreshToken?: string | null;
  expiresInSeconds?: number | null;
  scopes: string[];
  externalAccountId: string;
  displayName: string;
  handle?: string | null;
  avatarUrl?: string | null;
}

export interface OAuthRevocationParams {
  token: string;
  tokenTypeHint?: "access_token" | "refresh_token";
}

export interface OAuthRevocationResult {
  attempted: boolean;
  revoked: boolean;
  safeError?: string;
}

/**
 * Provider-neutral OAuth 2.0 adapter contract implemented by future social
 * platform integrations and the test-only MockOAuthProvider.
 */
export interface OAuthProviderAdapter {
  readonly config: OAuthProviderConfig;

  buildAuthorizationUrl(params: BuildAuthorizationUrlParams): string;

  exchangeCodeForTokens(params: ExchangeCodeParams): Promise<OAuthTokenResponse>;

  /**
   * Optional provider-side token revocation called during disconnect when
   * supported by a real integration (or simulated by MockOAuthProvider).
   */
  revokeToken?(params: OAuthRevocationParams): Promise<OAuthRevocationResult>;
}
