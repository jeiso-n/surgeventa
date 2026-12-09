import { connection } from "next/server";
import { NextResponse } from "next/server";
import { parseEnv } from "@/lib/env";
import { requireApiSession } from "@/server/auth/session";
import { completeOAuthCallback } from "@/server/oauth/oauth-service";
import {
  OAUTH_RATE_LIMITS,
  checkRateLimit,
} from "@/server/security/rate-limit";

function buildSafeAppRedirect(path: string, query: Record<string, string>): NextResponse {
  const env = parseEnv();
  const base = process.env.BETTER_AUTH_URL?.trim() || env.NEXT_PUBLIC_APP_URL;
  const url = new URL(path, base);
  for (const [k, v] of Object.entries(query)) {
    url.searchParams.set(k, v);
  }
  return NextResponse.redirect(url);
}

export async function GET(
  request: Request,
  context: { params: Promise<{ provider: string }> },
) {
  await connection();

  const authResult = await requireApiSession(request);
  if (!authResult.ok) {
    return authResult.response;
  }

  const { user, session } = authResult.context;
  const rate = checkRateLimit(`oauth-callback:${user.id}`, OAUTH_RATE_LIMITS.callback);
  if (!rate.allowed) {
    return Response.json(
      { error: "Too many OAuth callback attempts. Please try again later.", code: "RATE_LIMITED" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } },
    );
  }

  const { provider } = await context.params;
  const reqUrl = new URL(request.url);
  const state = reqUrl.searchParams.get("state");
  const code = reqUrl.searchParams.get("code");
  const providerError = reqUrl.searchParams.get("error");

  const result = await completeOAuthCallback({
    userId: user.id,
    sessionId: session.id,
    providerId: provider.trim().toLowerCase(),
    state,
    code,
    providerError,
  });

  const wantsJson = (request.headers.get("accept") ?? "").includes("application/json");

  if (!result.ok) {
    if (wantsJson) {
      return Response.json(
        { error: result.message, code: result.code },
        { status: result.status },
      );
    }
    return buildSafeAppRedirect(result.returnTo ?? "/accounts", {
      oauth: "error",
      code: result.code,
    });
  }

  if (wantsJson) {
    return Response.json({
      account: result.data.account,
      returnTo: result.data.returnTo,
    });
  }

  return buildSafeAppRedirect(result.data.returnTo, {
    oauth: "connected",
    platform: result.data.account.platform,
  });
}
