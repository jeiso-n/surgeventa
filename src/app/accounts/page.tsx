import { Suspense } from "react";
import { requireServerSession } from "@/server/auth/session";
import { getPlatformOAuthStatusList } from "@/server/oauth/provider-registry";
import { listUserSocialAccounts } from "@/server/services/social-account-service";
import { AppShell } from "@/components/workspace/app-shell";
import { AccountsWorkspace } from "@/components/accounts/accounts-workspace";

interface AccountsPageProps {
  searchParams: Promise<{ oauth?: string; code?: string; platform?: string }>;
}

async function AuthenticatedAccounts({ searchParams }: AccountsPageProps) {
  const { user } = await requireServerSession("/accounts");
  const [accounts, params] = await Promise.all([
    listUserSocialAccounts(user.id),
    searchParams,
  ]);
  const providers = getPlatformOAuthStatusList();

  const oauthNotice =
    params.oauth === "connected"
      ? { type: "connected" as const, platform: params.platform }
      : params.oauth === "error"
        ? { type: "error" as const, code: params.code }
        : null;

  return (
    <AppShell
      activeRoute="accounts"
      pageTitle="Social Accounts"
      user={{
        displayName: user.displayName,
        email: user.email,
        timezone: user.timezone,
      }}
    >
      <section className="space-y-1">
        <p className="text-xs font-mono uppercase tracking-wider text-brand">Social Accounts</p>
        <h2 className="text-2xl font-semibold tracking-tight text-foreground">
          Connected destinations &amp; OAuth readiness
        </h2>
        <p className="text-sm text-muted max-w-2xl leading-relaxed">
          Manage your connected social accounts under Surgeventa&apos;s server-side OAuth 2.0 +
          PKCE security foundation. Tokens are encrypted at rest with AES-256-GCM and strictly
          isolated to your user account.
        </p>
      </section>

      <AccountsWorkspace
        initialAccounts={accounts}
        providers={providers}
        timezone={user.timezone}
        oauthNotice={oauthNotice}
      />
    </AppShell>
  );
}

export default function AccountsPage({ searchParams }: AccountsPageProps) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
          <div className="w-full max-w-3xl rounded-xl border border-border bg-surface p-6 space-y-4 animate-pulse">
            <div className="h-5 w-40 rounded bg-surface-subtle" />
            <div className="h-32 w-full rounded bg-surface-subtle" />
            <div className="h-48 w-full rounded bg-surface-subtle" />
          </div>
        </div>
      }
    >
      <AuthenticatedAccounts searchParams={searchParams} />
    </Suspense>
  );
}
