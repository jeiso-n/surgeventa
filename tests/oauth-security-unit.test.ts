import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { getOAuthProviderReadiness } from "@/lib/env";
import {
  SUPPORTED_PKCE_METHOD,
  computePkceChallenge,
  generatePkcePair,
  verifyPkceChallenge,
} from "@/server/oauth/pkce";
import {
  buildTrustedCallbackUri,
  validateCallbackUri,
  validateReturnToPath,
} from "@/server/oauth/redirect-validation";
import { checkRateLimit, resetRateLimitsForTests } from "@/server/security/rate-limit";
import {
  redactSensitiveFields,
  sanitizeOAuthErrorMessage,
} from "@/server/security/redaction";

describe("OAuth PKCE security (RFC 7636 S256)", () => {
  it("generates valid verifier and matching S256 challenge", () => {
    const pair = generatePkcePair();
    expect(pair.codeChallengeMethod).toBe(SUPPORTED_PKCE_METHOD);
    expect(pair.codeVerifier.length).toBeGreaterThanOrEqual(43);
    expect(computePkceChallenge(pair.codeVerifier)).toBe(pair.codeChallenge);

    const check = verifyPkceChallenge({
      codeVerifier: pair.codeVerifier,
      expectedChallenge: pair.codeChallenge,
      challengeMethod: "S256",
    });
    expect(check.valid).toBe(true);
  });

  it("rejects invalid, missing, malformed verifiers and unsupported challenge methods", () => {
    const pair = generatePkcePair();
    const otherPair = generatePkcePair();

    expect(
      verifyPkceChallenge({
        codeVerifier: otherPair.codeVerifier,
        expectedChallenge: pair.codeChallenge,
        challengeMethod: "S256",
      }).valid,
    ).toBe(false);

    expect(
      verifyPkceChallenge({
        codeVerifier: undefined,
        expectedChallenge: pair.codeChallenge,
        challengeMethod: "S256",
      }).valid,
    ).toBe(false);

    expect(
      verifyPkceChallenge({
        codeVerifier: "too-short",
        expectedChallenge: pair.codeChallenge,
        challengeMethod: "S256",
      }).valid,
    ).toBe(false);

    const plainCheck = verifyPkceChallenge({
      codeVerifier: pair.codeVerifier,
      expectedChallenge: pair.codeVerifier,
      challengeMethod: "plain",
    });
    expect(plainCheck.valid).toBe(false);
    expect(plainCheck.reason).toMatch(/Only S256/i);
  });
});

describe("OAuth redirect URI & return path validation", () => {
  it("builds trusted callback URI from config and enforces HTTPS in production", () => {
    const devUri = buildTrustedCallbackUri("linkedin", {
      NODE_ENV: "development",
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    });
    expect(devUri).toBe("http://localhost:3000/api/v1/oauth/linkedin/callback");

    const prodUri = buildTrustedCallbackUri("linkedin", {
      NODE_ENV: "production",
      NEXT_PUBLIC_APP_URL: "https://app.surgeventa.example",
    });
    expect(prodUri).toBe("https://app.surgeventa.example/api/v1/oauth/linkedin/callback");

    expect(() =>
      buildTrustedCallbackUri("linkedin", {
        NODE_ENV: "production",
        NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      }),
    ).toThrow(/HTTPS/i);
  });

  it("rejects wrong host, wrong scheme, wrong path, query injection, and external redirects", () => {
    const expected = "https://app.surgeventa.example/api/v1/oauth/youtube/callback";

    expect(
      validateCallbackUri({ candidateUri: expected, expectedUri: expected, nodeEnv: "production" })
        .valid,
    ).toBe(true);

    expect(
      validateCallbackUri({
        candidateUri: "https://evil.example/api/v1/oauth/youtube/callback",
        expectedUri: expected,
        nodeEnv: "production",
      }).valid,
    ).toBe(false);

    expect(
      validateCallbackUri({
        candidateUri: "http://app.surgeventa.example/api/v1/oauth/youtube/callback",
        expectedUri: expected,
        nodeEnv: "production",
      }).valid,
    ).toBe(false);

    expect(
      validateCallbackUri({
        candidateUri: "https://app.surgeventa.example/api/v1/oauth/linkedin/callback",
        expectedUri: expected,
        nodeEnv: "production",
      }).valid,
    ).toBe(false);

    expect(
      validateCallbackUri({
        candidateUri: `${expected}?next=https://evil.example`,
        expectedUri: expected,
        nodeEnv: "production",
      }).valid,
    ).toBe(false);
  });

  it("validates internal return paths against allowlist and blocks open redirects", () => {
    expect(validateReturnToPath(undefined)).toEqual({ valid: true, path: "/accounts" });
    expect(validateReturnToPath("/accounts")).toEqual({ valid: true, path: "/accounts" });
    expect(validateReturnToPath("/composer")).toEqual({ valid: true, path: "/composer" });

    expect(validateReturnToPath("https://evil.example").valid).toBe(false);
    expect(validateReturnToPath("//evil.example").valid).toBe(false);
    expect(validateReturnToPath("/\\evil.example").valid).toBe(false);
    expect(validateReturnToPath("/accounts?evil=1").valid).toBe(false);
    expect(validateReturnToPath("/unknown-path").valid).toBe(false);
  });
});

describe("OAuth environment readiness, redaction, and rate limiting", () => {
  it("reports boolean-only readiness without leaking credentials", () => {
    const validKey = randomBytes(32).toString("hex");
    const readiness = getOAuthProviderReadiness({
      TOKEN_ENCRYPTION_KEY: validKey,
      LINKEDIN_CLIENT_ID: "synthetic-li-id",
      LINKEDIN_CLIENT_SECRET: "synthetic-li-secret",
      YOUTUBE_CLIENT_ID: "REPLACE_WITH_ID",
      YOUTUBE_CLIENT_SECRET: "REPLACE_WITH_SECRET",
    });

    expect(readiness.linkedin.ready).toBe(true);
    expect(readiness.youtube.ready).toBe(false);
    expect(readiness.x.ready).toBe(false);

    const serialized = JSON.stringify(readiness);
    expect(serialized).not.toContain("synthetic-li-secret");
    expect(serialized).not.toContain(validKey);
  });

  it("redacts tokens, secrets, and encrypted payloads from error strings and objects", () => {
    const msg = sanitizeOAuthErrorMessage(
      "Provider failed: Bearer super_secret_tok access_token=abc123 client_secret=xyz999",
    );
    expect(msg).not.toContain("super_secret_tok");
    expect(msg).not.toContain("abc123");
    expect(msg).not.toContain("xyz999");
    expect(msg).toContain("[REDACTED]");

    const redacted = redactSensitiveFields({
      provider: "mock",
      accessToken: "secret-1",
      codeVerifier: "secret-2",
    });
    expect(redacted.provider).toBe("mock");
    expect(redacted.accessToken).toBe("[REDACTED]");
    expect(redacted.codeVerifier).toBe("[REDACTED]");
  });

  it("enforces sliding-window rate limits cleanly", () => {
    resetRateLimitsForTests();
    const policy = { limit: 2, windowMs: 60_000 };
    expect(checkRateLimit("test-bucket", policy, 1_000).allowed).toBe(true);
    expect(checkRateLimit("test-bucket", policy, 2_000).allowed).toBe(true);
    const third = checkRateLimit("test-bucket", policy, 3_000);
    expect(third.allowed).toBe(false);
    expect(third.retryAfterSeconds).toBeGreaterThan(0);
    resetRateLimitsForTests();
  });
});
