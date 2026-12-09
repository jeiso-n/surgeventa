import "server-only";

const SENSITIVE_KEY_PATTERN =
  /token|secret|password|verifier|authorization|cookie|credential|api[-_]?key|code$/i;

const SECRET_VALUE_PATTERNS: RegExp[] = [
  /Bearer\s+[A-Za-z0-9._~+/=-]+/gi,
  /(access_token|refresh_token|id_token|client_secret|code_verifier|code)=[^&\s"']+/gi,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /v1:[A-Za-z0-9+/=]{12,}:[A-Za-z0-9+/=]{16,}:[A-Za-z0-9+/=]+/g,
  /[0-9a-fA-F]{64}/g,
];

/**
 * Strips credentials, OAuth tokens, authorization codes, and PKCE verifiers
 * from error messages before persisting in `social_accounts.last_error_message`
 * or writing to server logs.
 */
export function sanitizeOAuthErrorMessage(
  input: unknown,
  fallback = "OAuth provider request failed.",
): string {
  const raw =
    typeof input === "string"
      ? input
      : input instanceof Error
        ? input.message
        : fallback;

  let cleaned = raw.replace(/[\r\n\t]+/g, " ").trim();
  if (!cleaned) return fallback;

  for (const pattern of SECRET_VALUE_PATTERNS) {
    cleaned = cleaned.replace(pattern, "[REDACTED]");
  }

  return cleaned.slice(0, 240);
}

/**
 * Recursively redacts sensitive keys from structured objects prior to logging.
 */
export function redactSensitiveFields<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== "object") {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveFields(item)) as unknown as T;
  }

  const output: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      output[key] = "[REDACTED]";
    } else if (typeof val === "string") {
      output[key] = sanitizeOAuthErrorMessage(val, "");
    } else if (typeof val === "object" && val !== null) {
      output[key] = redactSensitiveFields(val);
    } else {
      output[key] = val;
    }
  }
  return output as T;
}
