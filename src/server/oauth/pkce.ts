import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const SUPPORTED_PKCE_METHOD = "S256" as const;
export type SupportedPkceMethod = typeof SUPPORTED_PKCE_METHOD;

// RFC 7636: code_verifier length 43..128 characters from [A-Z a-z 0-9 - . _ ~]
const PKCE_VERIFIER_PATTERN = /^[A-Za-z0-9\-._~]{43,128}$/;

export interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: SupportedPkceMethod;
}

/**
 * Generates a RFC 7636 PKCE verifier (256-bit CSPRNG, base64url) and S256 challenge.
 */
export function generatePkcePair(): PkcePair {
  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = computePkceChallenge(codeVerifier);
  return {
    codeVerifier,
    codeChallenge,
    codeChallengeMethod: SUPPORTED_PKCE_METHOD,
  };
}

/**
 * Computes the SHA-256 base64url PKCE challenge for a validated verifier.
 */
export function computePkceChallenge(codeVerifier: string): string {
  if (!isValidPkceVerifier(codeVerifier)) {
    throw new Error("Invalid PKCE code_verifier format.");
  }
  return createHash("sha256").update(codeVerifier, "ascii").digest("base64url");
}

export function isValidPkceVerifier(codeVerifier: string | null | undefined): codeVerifier is string {
  return typeof codeVerifier === "string" && PKCE_VERIFIER_PATTERN.test(codeVerifier);
}

/**
 * Verifies a PKCE verifier against an expected S256 challenge using constant-time comparison.
 * Explicitly rejects unsupported challenge methods (e.g., "plain").
 */
export function verifyPkceChallenge(params: {
  codeVerifier?: string | null;
  expectedChallenge: string;
  challengeMethod: string;
}): { valid: boolean; reason?: string } {
  if (params.challengeMethod !== SUPPORTED_PKCE_METHOD) {
    return {
      valid: false,
      reason: `Unsupported PKCE challenge method "${params.challengeMethod}". Only S256 is permitted.`,
    };
  }

  if (!params.codeVerifier) {
    return { valid: false, reason: "Missing PKCE code_verifier." };
  }

  if (!isValidPkceVerifier(params.codeVerifier)) {
    return { valid: false, reason: "Malformed PKCE code_verifier." };
  }

  const computed = computePkceChallenge(params.codeVerifier);
  const a = Buffer.from(computed, "ascii");
  const b = Buffer.from(params.expectedChallenge, "ascii");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { valid: false, reason: "PKCE code_verifier does not match code_challenge." };
  }

  return { valid: true };
}
