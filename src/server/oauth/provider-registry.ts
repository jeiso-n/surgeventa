import "server-only";
import { TARGET_PLATFORMS, type PlatformId, type PublishingMode } from "@/domain/platforms";
import { getOAuthProviderReadiness } from "@/lib/env";
import { MockOAuthProvider } from "@/server/oauth/providers/mock-provider";
import type { OAuthProviderAdapter, OAuthProviderId } from "@/server/oauth/types";

export interface PlatformOAuthStatusView {
  platform: PlatformId;
  name: string;
  publishingMode: PublishingMode;
  adapterImplemented: boolean;
  credentialsConfigured: boolean;
  encryptionKeyReady: boolean;
  canConnect: boolean;
  statusNote: string;
}

/**
 * Explicit allowlist registry for OAuth provider adapters.
 * Only explicitly registered providers can be used for authorization or callbacks.
 */
export class OAuthProviderRegistry {
  private readonly adapters = new Map<OAuthProviderId, OAuthProviderAdapter>();

  register(adapter: OAuthProviderAdapter): void {
    this.adapters.set(adapter.config.id, adapter);
  }

  get(providerId: string): OAuthProviderAdapter | null {
    return this.adapters.get(providerId as OAuthProviderId) ?? null;
  }

  has(providerId: string): boolean {
    return this.adapters.has(providerId as OAuthProviderId);
  }

  listRegistered(): OAuthProviderAdapter[] {
    return Array.from(this.adapters.values());
  }
}

/**
 * Creates the default Surgeventa OAuth registry.
 * Real social platform adapters (LinkedIn, YouTube, Meta, etc.) are intentionally
 * NOT registered until their individual provider-specific approvals and implementations.
 * The mock provider is registered ONLY when explicitly enabled in non-production/test.
 */
export function createDefaultOAuthRegistry(
  source: Record<string, string | undefined> = process.env,
): OAuthProviderRegistry {
  const registry = new OAuthProviderRegistry();
  const isProd = source.NODE_ENV === "production";
  if (!isProd && source.ENABLE_MOCK_OAUTH_PROVIDER === "true") {
    registry.register(new MockOAuthProvider());
  }
  return registry;
}

/**
 * Builds an honest, boolean-only readiness view for all 9 target platforms.
 * Never exposes secrets or claims an unimplemented provider is ready to connect.
 */
export function getPlatformOAuthStatusList(
  registry: OAuthProviderRegistry = createDefaultOAuthRegistry(),
  source: Record<string, string | undefined> = process.env,
): PlatformOAuthStatusView[] {
  const envReadiness = getOAuthProviderReadiness(source);

  return TARGET_PLATFORMS.map((platform) => {
    const readiness = envReadiness[platform.id];
    const adapter = registry.get(platform.id);
    const adapterImplemented = Boolean(adapter && !adapter.config.isMock);
    const canConnect = adapterImplemented && readiness.ready;

    let statusNote: string;
    if (platform.publishingMode === "assisted_manual") {
      statusNote =
        "Defaults to Assisted Publishing ($0 zero-spend policy). Direct OAuth is not active.";
    } else if (!adapterImplemented) {
      statusNote = readiness.credentialsConfigured
        ? "Server credentials detected, but the provider-specific OAuth adapter is awaiting separate approval and implementation."
        : "OAuth foundation ready; provider credentials and provider-specific adapter are not configured yet.";
    } else if (!readiness.encryptionKeyReady) {
      statusNote = "TOKEN_ENCRYPTION_KEY is missing or invalid; OAuth connections fail closed.";
    } else if (!readiness.credentialsConfigured) {
      statusNote = "Provider client credentials are not configured in server environment.";
    } else {
      statusNote = "Ready to connect via server-side OAuth 2.0.";
    }

    return {
      platform: platform.id,
      name: platform.name,
      publishingMode: platform.publishingMode,
      adapterImplemented,
      credentialsConfigured: readiness.credentialsConfigured,
      encryptionKeyReady: readiness.encryptionKeyReady,
      canConnect,
      statusNote,
    };
  });
}
