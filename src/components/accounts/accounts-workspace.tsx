"use client";

import { useState } from "react";
import {
  ArrowUpRight,
  CheckCircle2,
  Link2,
  Loader2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Unlink,
} from "lucide-react";
import { formatDateInTimezone } from "@/domain/settings";
import type { PlatformOAuthStatusView } from "@/server/oauth/provider-registry";
import type { SocialAccountView } from "@/server/services/social-account-service";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";

export interface AccountsWorkspaceProps {
  initialAccounts: SocialAccountView[];
  providers: PlatformOAuthStatusView[];
  timezone: string;
  oauthNotice?: {
    type: "connected" | "error";
    code?: string;
    platform?: string;
  } | null;
}

export function AccountsWorkspace({
  initialAccounts,
  providers,
  timezone,
  oauthNotice,
}: AccountsWorkspaceProps) {
  const [accounts, setAccounts] = useState<SocialAccountView[]>(initialAccounts);
  const [connectingProvider, setConnectingProvider] = useState<string | null>(null);
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    variant: "success" | "warning" | "danger" | "info";
    message: string;
  } | null>(() => {
    if (!oauthNotice) return null;
    if (oauthNotice.type === "connected") {
      return {
        variant: "success",
        message: `Connected ${oauthNotice.platform ?? "social"} account securely.`,
      };
    }
    return {
      variant: "danger",
      message: `OAuth authorization did not complete (${oauthNotice.code ?? "AUTH_ERROR"}).`,
    };
  });

  async function handleConnect(providerId: string) {
    setNotice(null);
    setConnectingProvider(providerId);
    try {
      const res = await fetch(`/api/v1/oauth/${providerId}/authorize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ returnTo: "/accounts" }),
      });
      const data = (await res.json()) as {
        authorizationUrl?: string;
        error?: string;
      };

      if (!res.ok || !data.authorizationUrl) {
        setNotice({
          variant: "danger",
          message: data.error ?? "Unable to initiate OAuth authorization.",
        });
        return;
      }

      window.location.assign(data.authorizationUrl);
    } catch {
      setNotice({
        variant: "danger",
        message: "Network error while starting OAuth connection.",
      });
    } finally {
      setConnectingProvider(null);
    }
  }

  async function handleDisconnect(account: SocialAccountView) {
    setNotice(null);
    setDisconnectingId(account.id);
    try {
      const res = await fetch(`/api/v1/accounts/${account.id}`, {
        method: "DELETE",
      });
      const data = (await res.json()) as {
        account?: SocialAccountView;
        revocationWarning?: string | null;
        error?: string;
      };

      if (!res.ok || !data.account) {
        setNotice({
          variant: "danger",
          message: data.error ?? "Unable to disconnect account.",
        });
        return;
      }

      setAccounts((prev) =>
        prev.map((item) => (item.id === account.id ? data.account! : item)),
      );
      setNotice({
        variant: data.revocationWarning ? "warning" : "success",
        message:
          data.revocationWarning ??
          `Disconnected "${account.displayName}" and cleared encrypted credentials.`,
      });
    } catch {
      setNotice({
        variant: "danger",
        message: "Network error while disconnecting account.",
      });
    } finally {
      setDisconnectingId(null);
    }
  }

  const activeCount = accounts.filter((a) => a.status === "active").length;

  return (
    <div className="space-y-6">
      {notice ? <Alert variant={notice.variant}>{notice.message}</Alert> : null}

      {/* Connected Accounts List */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <CardTitle>Connected Accounts ({activeCount} active)</CardTitle>
            <CardDescription>
              Access and refresh tokens are encrypted with AES-256-GCM on the server and never
              returned to the browser.
            </CardDescription>
          </div>
          <Badge variant="brand">
            <Lock className="h-3 w-3" aria-hidden="true" />
            Server-Only Tokens
          </Badge>
        </CardHeader>
        <CardContent>
          {accounts.length === 0 ? (
            <EmptyState
              icon={<Link2 className="h-4 w-4" aria-hidden="true" />}
              title="No social accounts connected yet"
              description="The OAuth 2.0 + PKCE security foundation is active. Real social provider connections will become available as each platform adapter is approved and configured."
            />
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border">
              {accounts.map((account) => {
                const isActive = account.status === "active";
                return (
                  <div
                    key={account.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-foreground">
                          {account.displayName}
                        </span>
                        {account.handle ? (
                          <span className="font-mono text-muted">{account.handle}</span>
                        ) : null}
                        <Badge variant="neutral" className="uppercase font-mono">
                          {account.platform}
                        </Badge>
                        <Badge
                          variant={
                            account.status === "active"
                              ? "success"
                              : account.status === "revoked"
                                ? "neutral"
                                : "warning"
                          }
                        >
                          {account.status}
                        </Badge>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
                        {account.scopes.length > 0 ? (
                          <span>Scopes: {account.scopes.join(", ")}</span>
                        ) : null}
                        {account.tokenExpiresAt ? (
                          <span>
                            Token expires: {formatDateInTimezone(account.tokenExpiresAt, timezone)}
                          </span>
                        ) : null}
                        {account.lastVerifiedAt ? (
                          <span>
                            Verified: {formatDateInTimezone(account.lastVerifiedAt, timezone)}
                          </span>
                        ) : null}
                      </div>

                      {account.lastErrorMessage ? (
                        <p className="text-[11px] text-warning flex items-center gap-1.5 pt-0.5">
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          {account.lastErrorMessage}
                        </p>
                      ) : null}
                    </div>

                    {isActive ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleDisconnect(account)}
                        disabled={disconnectingId === account.id}
                        aria-label={`Disconnect ${account.displayName}`}
                      >
                        {disconnectingId === account.id ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            Disconnecting...
                          </>
                        ) : (
                          <>
                            <Unlink className="h-3.5 w-3.5" aria-hidden="true" />
                            Disconnect
                          </>
                        )}
                      </Button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Honest Provider Readiness Grid */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-brand" aria-hidden="true" />
            <CardTitle>Platform OAuth Readiness</CardTitle>
          </div>
          <CardDescription>
            Connect actions are enabled strictly for providers with an implemented adapter, valid
            server-side credentials, and a verified encryption key.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="divide-y divide-border">
            {providers.map((provider) => {
              const isAssisted = provider.publishingMode === "assisted_manual";
              return (
                <div
                  key={provider.platform}
                  className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-foreground">
                        {provider.name}
                      </span>
                      {isAssisted ? (
                        <Badge variant="warning">
                          <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                          Assisted Handoff ($0)
                        </Badge>
                      ) : provider.canConnect ? (
                        <Badge variant="success">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          Ready to Connect
                        </Badge>
                      ) : (
                        <Badge variant="neutral">Not Connected / Unavailable</Badge>
                      )}
                      {provider.credentialsConfigured ? (
                        <Badge variant="neutral" className="font-mono">
                          Env Configured
                        </Badge>
                      ) : null}
                    </div>
                    <p className="text-muted leading-relaxed">{provider.statusNote}</p>
                  </div>

                  <div className="shrink-0">
                    {provider.canConnect ? (
                      <Button
                        size="sm"
                        onClick={() => handleConnect(provider.platform)}
                        disabled={connectingProvider === provider.platform}
                      >
                        {connectingProvider === provider.platform ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            Redirecting...
                          </>
                        ) : (
                          `Connect ${provider.name}`
                        )}
                      </Button>
                    ) : (
                      <span className="text-[11px] font-mono text-muted">
                        {isAssisted ? "No OAuth required" : "Adapter pending"}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
