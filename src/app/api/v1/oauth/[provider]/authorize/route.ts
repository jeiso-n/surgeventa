import { connection } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/server/auth/session";
import { initiateOAuthConnection } from "@/server/oauth/oauth-service";
import {
  OAUTH_RATE_LIMITS,
  checkRateLimit,
} from "@/server/security/rate-limit";

const authorizeBodySchema = z
  .object({
    returnTo: z.string().trim().max(120).optional(),
  })
  .optional();

export async function POST(
  request: Request,
  context: { params: Promise<{ provider: string }> },
) {
  await connection();

  const authResult = await requireApiSession(request);
  if (!authResult.ok) {
    return authResult.response;
  }

  const { user, session } = authResult.context;
  const rate = checkRateLimit(`oauth-authorize:${user.id}`, OAUTH_RATE_LIMITS.authorize);
  if (!rate.allowed) {
    return Response.json(
      { error: "Too many authorization attempts. Please wait and retry.", code: "RATE_LIMITED" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } },
    );
  }

  const { provider } = await context.params;

  let returnTo: string | undefined;
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return Response.json(
        { error: "Invalid JSON request body.", code: "INVALID_JSON" },
        { status: 400 },
      );
    }
    const parsed = authorizeBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return Response.json(
        { error: "Invalid authorization options.", code: "VALIDATION_ERROR" },
        { status: 400 },
      );
    }
    returnTo = parsed.data?.returnTo;
  }

  // Always derive user identity from the authoritative session — never from request body.
  const result = await initiateOAuthConnection({
    userId: user.id,
    sessionId: session.id,
    providerId: provider.trim().toLowerCase(),
    returnTo,
  });

  if (!result.ok) {
    return Response.json(
      { error: result.message, code: result.code },
      { status: result.status },
    );
  }

  return Response.json(result.data, { status: 201 });
}
