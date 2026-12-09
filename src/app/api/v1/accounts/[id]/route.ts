import { connection } from "next/server";
import { z } from "zod";
import { requireApiSession } from "@/server/auth/session";
import { createDefaultOAuthRegistry } from "@/server/oauth/provider-registry";
import {
  OAUTH_RATE_LIMITS,
  checkRateLimit,
} from "@/server/security/rate-limit";
import {
  disconnectUserSocialAccount,
  getUserSocialAccountById,
  updateSocialAccountMetadataSchema,
  updateUserSocialAccountMetadata,
} from "@/server/services/social-account-service";

const idSchema = z.string().uuid();

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  await connection();

  const authResult = await requireApiSession(request);
  if (!authResult.ok) {
    return authResult.response;
  }

  const { id } = await context.params;
  if (!idSchema.safeParse(id).success) {
    return Response.json({ error: "Invalid account ID.", code: "INVALID_ID" }, { status: 400 });
  }

  const account = await getUserSocialAccountById(authResult.context.user.id, id);
  if (!account) {
    return Response.json(
      { error: "Social account not found.", code: "ACCOUNT_NOT_FOUND" },
      { status: 404 },
    );
  }

  return Response.json({ account });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  await connection();

  const authResult = await requireApiSession(request);
  if (!authResult.ok) {
    return authResult.response;
  }

  const rate = checkRateLimit(
    `account-mutation:${authResult.context.user.id}`,
    OAUTH_RATE_LIMITS.accountMutation,
  );
  if (!rate.allowed) {
    return Response.json(
      { error: "Too many account requests. Please try again shortly.", code: "RATE_LIMITED" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } },
    );
  }

  const { id } = await context.params;
  if (!idSchema.safeParse(id).success) {
    return Response.json({ error: "Invalid account ID.", code: "INVALID_ID" }, { status: 400 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return Response.json(
      { error: "Invalid JSON request body.", code: "INVALID_JSON" },
      { status: 400 },
    );
  }

  const parsed = updateSocialAccountMetadataSchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      {
        error: parsed.error.issues[0]?.message ?? "Invalid account metadata update.",
        code: "VALIDATION_ERROR",
      },
      { status: 400 },
    );
  }

  const result = await updateUserSocialAccountMetadata(
    authResult.context.user.id,
    id,
    parsed.data,
  );
  if (!result.ok) {
    return Response.json(
      { error: result.message, code: result.code },
      { status: result.status },
    );
  }

  return Response.json({ account: result.data });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  await connection();

  const authResult = await requireApiSession(request);
  if (!authResult.ok) {
    return authResult.response;
  }

  const rate = checkRateLimit(
    `account-mutation:${authResult.context.user.id}`,
    OAUTH_RATE_LIMITS.accountMutation,
  );
  if (!rate.allowed) {
    return Response.json(
      { error: "Too many account requests. Please try again shortly.", code: "RATE_LIMITED" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } },
    );
  }

  const { id } = await context.params;
  if (!idSchema.safeParse(id).success) {
    return Response.json({ error: "Invalid account ID.", code: "INVALID_ID" }, { status: 400 });
  }

  const result = await disconnectUserSocialAccount(authResult.context.user.id, id, {
    registry: createDefaultOAuthRegistry(),
  });

  if (!result.ok) {
    return Response.json(
      { error: result.message, code: result.code },
      { status: result.status },
    );
  }

  return Response.json(result.data);
}
