import "server-only";
import { parseEnv } from "@/lib/env";

const LOCALHOST_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export const ALLOWED_RETURN_PATHS = [
  "/accounts",
  "/",
  "/composer",
  "/media",
  "/settings",
] as const;

export type AllowedReturnPath = (typeof ALLOWED_RETURN_PATHS)[number];

export interface RedirectValidationResult {
  valid: boolean;
  reason?: string;
}

function isLocalhostHost(hostname: string): boolean {
  return LOCALHOST_HOSTS.has(hostname.toLowerCase());
}

/**
 * Constructs the authoritative callback URI strictly from trusted server
 * configuration (NEXT_PUBLIC_APP_URL / BETTER_AUTH_URL). Never trusts the
 * incoming HTTP Host or X-Forwarded-Host header.
 */
export function buildTrustedCallbackUri(
  providerId: string,
  source: Record<string, string | undefined> = process.env,
): string {
  const safeProvider = providerId.trim().toLowerCase();
  if (!/^[a-z0-9_-]{2,32}$/.test(safeProvider)) {
    throw new Error("Invalid OAuth provider identifier.");
  }

  const env = parseEnv(source);
  const configuredBase = source.BETTER_AUTH_URL?.trim() || env.NEXT_PUBLIC_APP_URL;
  const parsed = new URL(configuredBase);

  const isProd = env.NODE_ENV === "production";
  if (parsed.protocol !== "https:") {
    const allowLocalHttp = !isProd && isLocalhostHost(parsed.hostname);
    if (!allowLocalHttp) {
      throw new Error(
        "OAuth callback URI must use HTTPS in production (HTTP is permitted only on localhost in development/test).",
      );
    }
  }

  const origin = `${parsed.protocol}//${parsed.host}`;
  return `${origin}/api/v1/oauth/${safeProvider}/callback`;
}

/**
 * Validates that a candidate callback URI matches the exact registered URI
 * (scheme, host, port, pathname, and zero extra query/fragment parameters)
 * and complies with HTTPS enforcement rules.
 */
export function validateCallbackUri(params: {
  candidateUri: string;
  expectedUri: string;
  nodeEnv?: "development" | "test" | "production";
}): RedirectValidationResult {
  const mode = params.nodeEnv ?? (process.env.NODE_ENV as "development" | "test" | "production") ?? "development";

  let candidate: URL;
  let expected: URL;
  try {
    candidate = new URL(params.candidateUri);
    expected = new URL(params.expectedUri);
  } catch {
    return { valid: false, reason: "Malformed redirect URI." };
  }

  if (candidate.protocol !== "https:" && candidate.protocol !== "http:") {
    return { valid: false, reason: "Unsupported redirect URI scheme." };
  }

  if (candidate.protocol === "http:") {
    if (mode === "production" || !isLocalhostHost(candidate.hostname)) {
      return {
        valid: false,
        reason: "HTTPS is required for non-localhost and production OAuth callbacks.",
      };
    }
  }

  if (candidate.username || candidate.password) {
    return { valid: false, reason: "Credentials are not allowed in redirect URIs." };
  }

  if (candidate.search || candidate.hash) {
    return { valid: false, reason: "Redirect URI must not include query parameters or fragments." };
  }

  if (candidate.protocol !== expected.protocol) {
    return { valid: false, reason: "Redirect URI scheme mismatch." };
  }

  if (candidate.host.toLowerCase() !== expected.host.toLowerCase()) {
    return { valid: false, reason: "Redirect URI host mismatch." };
  }

  if (candidate.pathname !== expected.pathname) {
    return { valid: false, reason: "Redirect URI path mismatch." };
  }

  return { valid: true };
}

/**
 * Validates a post-OAuth return destination against a strict internal-path allowlist
 * to prevent open redirects (`https://evil.com`, `//evil.com`, `/\evil.com`, etc.).
 */
export function validateReturnToPath(
  rawPath?: string | null,
): { valid: true; path: AllowedReturnPath } | { valid: false; reason: string } {
  if (!rawPath || rawPath.trim().length === 0) {
    return { valid: true, path: "/accounts" };
  }

  const trimmed = rawPath.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    trimmed.includes("://") ||
    trimmed.includes("\0") ||
    trimmed.includes("?") ||
    trimmed.includes("#")
  ) {
    return { valid: false, reason: "Return destination must be a safe internal path." };
  }

  if ((ALLOWED_RETURN_PATHS as readonly string[]).includes(trimmed)) {
    return { valid: true, path: trimmed as AllowedReturnPath };
  }

  return { valid: false, reason: "Return destination is not in the allowed internal path list." };
}
