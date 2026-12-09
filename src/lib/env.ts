import { z } from "zod";
import type { PlatformId } from "@/domain/platforms";

const nonEmptyOptional = z
  .string()
  .trim()
  .optional()
  .transform((val) => (val && val.length > 0 ? val : undefined));

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  NEXT_PUBLIC_APP_NAME: z.string().trim().min(1).default("Surgeventa"),
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  DEFAULT_TIMEZONE: z.string().trim().min(1).default("UTC"),

  DATABASE_URL: nonEmptyOptional,
  DATABASE_URL_UNPOOLED: nonEmptyOptional,

  AUTH_SECRET: nonEmptyOptional,
  TOKEN_ENCRYPTION_KEY: nonEmptyOptional,
  CRON_SECRET: nonEmptyOptional,

  MEDIA_STORAGE_PROVIDER: z.enum(["local", "s3"]).default("local"),
  LOCAL_MEDIA_DIR: z.string().trim().min(1).default("./storage/local"),
  MAX_MEDIA_UPLOAD_MB: z.coerce.number().int().positive().max(500).default(50),

  // OAuth security & provider configuration (server-only; optional at startup)
  OAUTH_STATE_TTL_SECONDS: z.coerce.number().int().min(60).max(1800).default(600),
  ENABLE_MOCK_OAUTH_PROVIDER: z
    .enum(["true", "false"])
    .optional()
    .default("false"),

  META_APP_ID: nonEmptyOptional,
  META_APP_SECRET: nonEmptyOptional,
  THREADS_APP_ID: nonEmptyOptional,
  THREADS_APP_SECRET: nonEmptyOptional,
  YOUTUBE_CLIENT_ID: nonEmptyOptional,
  YOUTUBE_CLIENT_SECRET: nonEmptyOptional,
  LINKEDIN_CLIENT_ID: nonEmptyOptional,
  LINKEDIN_CLIENT_SECRET: nonEmptyOptional,
  PINTEREST_APP_ID: nonEmptyOptional,
  PINTEREST_APP_SECRET: nonEmptyOptional,
  TIKTOK_CLIENT_KEY: nonEmptyOptional,
  TIKTOK_CLIENT_SECRET: nonEmptyOptional,
  REDDIT_CLIENT_ID: nonEmptyOptional,
  REDDIT_CLIENT_SECRET: nonEmptyOptional,
  X_CLIENT_ID: nonEmptyOptional,
  X_CLIENT_SECRET: nonEmptyOptional,
});

export type AppEnv = z.infer<typeof envSchema>;

export interface EnvironmentReadiness {
  databaseConfigured: boolean;
  authSecretConfigured: boolean;
  tokenEncryptionKeyValid: boolean;
  cronSecretConfigured: boolean;
  mediaStorageProvider: "local" | "s3";
}

export interface ProviderEnvReadiness {
  credentialsConfigured: boolean;
  encryptionKeyReady: boolean;
  ready: boolean;
}

export type OAuthProvidersReadinessMap = Record<PlatformId, ProviderEnvReadiness>;

function isPlaceholder(value: string | undefined): boolean {
  if (!value) return true;
  const upper = value.toUpperCase();
  return (
    upper.includes("REPLACE_WITH") ||
    upper.includes("YOUR-NEON-ENDPOINT") ||
    upper.includes("YOUR_") ||
    upper.startsWith("POSTGRESQL://USER:PASSWORD@")
  );
}

function hasValidPair(clientId: string | undefined, clientSecret: string | undefined): boolean {
  return !isPlaceholder(clientId) && !isPlaceholder(clientSecret);
}

/**
 * Parses and validates server environment variables without throwing when
 * optional database/OAuth credentials have not been supplied yet.
 */
export function parseEnv(source: Record<string, string | undefined> = process.env): AppEnv {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const formatted = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }
  return result.data;
}

/**
 * Evaluates readiness flags safely (boolean only; never returns secret values).
 */
export function getEnvironmentReadiness(
  source: Record<string, string | undefined> = process.env,
): EnvironmentReadiness {
  const env = parseEnv(source);
  const databaseConfigured = !isPlaceholder(env.DATABASE_URL);
  const authSecretConfigured =
    !isPlaceholder(env.AUTH_SECRET) && (env.AUTH_SECRET?.length ?? 0) >= 32;
  const tokenEncryptionKeyValid =
    !isPlaceholder(env.TOKEN_ENCRYPTION_KEY) &&
    /^[0-9a-fA-F]{64}$/.test(env.TOKEN_ENCRYPTION_KEY ?? "");
  const cronSecretConfigured =
    !isPlaceholder(env.CRON_SECRET) && (env.CRON_SECRET?.length ?? 0) >= 16;

  return {
    databaseConfigured,
    authSecretConfigured,
    tokenEncryptionKeyValid,
    cronSecretConfigured,
    mediaStorageProvider: env.MEDIA_STORAGE_PROVIDER,
  };
}

/**
 * Computes boolean-only OAuth readiness for every target platform.
 * Never returns client IDs, client secrets, or encryption keys.
 */
export function getOAuthProviderReadiness(
  source: Record<string, string | undefined> = process.env,
): OAuthProvidersReadinessMap {
  const env = parseEnv(source);
  const encryptionKeyReady = getEnvironmentReadiness(source).tokenEncryptionKeyValid;

  const pairStatus: Record<PlatformId, boolean> = {
    facebook: hasValidPair(env.META_APP_ID, env.META_APP_SECRET),
    instagram: hasValidPair(env.META_APP_ID, env.META_APP_SECRET),
    threads: hasValidPair(env.THREADS_APP_ID, env.THREADS_APP_SECRET),
    youtube: hasValidPair(env.YOUTUBE_CLIENT_ID, env.YOUTUBE_CLIENT_SECRET),
    linkedin: hasValidPair(env.LINKEDIN_CLIENT_ID, env.LINKEDIN_CLIENT_SECRET),
    pinterest: hasValidPair(env.PINTEREST_APP_ID, env.PINTEREST_APP_SECRET),
    tiktok: hasValidPair(env.TIKTOK_CLIENT_KEY, env.TIKTOK_CLIENT_SECRET),
    reddit: hasValidPair(env.REDDIT_CLIENT_ID, env.REDDIT_CLIENT_SECRET),
    x: hasValidPair(env.X_CLIENT_ID, env.X_CLIENT_SECRET),
  };

  return {
    facebook: {
      credentialsConfigured: pairStatus.facebook,
      encryptionKeyReady,
      ready: pairStatus.facebook && encryptionKeyReady,
    },
    instagram: {
      credentialsConfigured: pairStatus.instagram,
      encryptionKeyReady,
      ready: pairStatus.instagram && encryptionKeyReady,
    },
    threads: {
      credentialsConfigured: pairStatus.threads,
      encryptionKeyReady,
      ready: pairStatus.threads && encryptionKeyReady,
    },
    youtube: {
      credentialsConfigured: pairStatus.youtube,
      encryptionKeyReady,
      ready: pairStatus.youtube && encryptionKeyReady,
    },
    linkedin: {
      credentialsConfigured: pairStatus.linkedin,
      encryptionKeyReady,
      ready: pairStatus.linkedin && encryptionKeyReady,
    },
    pinterest: {
      credentialsConfigured: pairStatus.pinterest,
      encryptionKeyReady,
      ready: pairStatus.pinterest && encryptionKeyReady,
    },
    tiktok: {
      credentialsConfigured: pairStatus.tiktok,
      encryptionKeyReady,
      ready: pairStatus.tiktok && encryptionKeyReady,
    },
    reddit: {
      credentialsConfigured: pairStatus.reddit,
      encryptionKeyReady,
      ready: pairStatus.reddit && encryptionKeyReady,
    },
    x: {
      credentialsConfigured: pairStatus.x,
      encryptionKeyReady,
      ready: pairStatus.x && encryptionKeyReady,
    },
  };
}
