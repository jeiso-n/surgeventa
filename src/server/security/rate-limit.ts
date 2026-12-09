import "server-only";

export interface RateLimitPolicy {
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

interface BucketEntry {
  timestamps: number[];
}

const buckets = new Map<string, BucketEntry>();
const MAX_TRACKED_BUCKETS = 2_000;

/**
 * Zero-spend in-memory sliding-window rate limiter for OAuth initiation,
 * callbacks, and social account mutations.
 *
 * LIMITATION (DOCUMENTED):
 * In-memory buckets are scoped per Node.js process instance. On multi-instance
 * serverless deployments, pair this with a shared store (e.g., PostgreSQL or
 * Upstash Redis) and never rely on rate limiting as the sole security boundary.
 */
export function checkRateLimit(
  bucketKey: string,
  policy: RateLimitPolicy,
  nowMs = Date.now(),
): RateLimitResult {
  const cutoff = nowMs - policy.windowMs;

  // Opportunistic cleanup to bound memory usage
  if (buckets.size > MAX_TRACKED_BUCKETS) {
    for (const [key, entry] of buckets.entries()) {
      if (entry.timestamps.length === 0 || entry.timestamps[entry.timestamps.length - 1] <= cutoff) {
        buckets.delete(key);
      }
    }
  }

  const existing = buckets.get(bucketKey);
  const recent = existing ? existing.timestamps.filter((t) => t > cutoff) : [];

  if (recent.length >= policy.limit) {
    const oldest = recent[0] ?? nowMs;
    const retryAfterMs = Math.max(1_000, oldest + policy.windowMs - nowMs);
    buckets.set(bucketKey, { timestamps: recent });
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1_000),
    };
  }

  recent.push(nowMs);
  buckets.set(bucketKey, { timestamps: recent });
  return {
    allowed: true,
    remaining: Math.max(0, policy.limit - recent.length),
    retryAfterSeconds: 0,
  };
}

export function resetRateLimitsForTests(): void {
  buckets.clear();
}

export const OAUTH_RATE_LIMITS = {
  authorize: { limit: 20, windowMs: 10 * 60 * 1_000 },
  callback: { limit: 30, windowMs: 10 * 60 * 1_000 },
  accountMutation: { limit: 30, windowMs: 10 * 60 * 1_000 },
} as const;
