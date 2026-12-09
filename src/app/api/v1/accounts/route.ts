import { connection } from "next/server";
import { requireApiSession } from "@/server/auth/session";
import { getPlatformOAuthStatusList } from "@/server/oauth/provider-registry";
import { listUserSocialAccounts } from "@/server/services/social-account-service";

export async function GET(request: Request) {
  await connection();

  const authResult = await requireApiSession(request);
  if (!authResult.ok) {
    return authResult.response;
  }

  const accounts = await listUserSocialAccounts(authResult.context.user.id);
  const providers = getPlatformOAuthStatusList();

  return Response.json({
    accounts,
    providers,
  });
}
