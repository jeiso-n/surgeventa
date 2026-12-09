import { Suspense } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  FolderKanban,
  Layers,
  Link2,
  PenSquare,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { TARGET_PLATFORMS } from "@/domain/platforms";
import { requireServerSession } from "@/server/auth/session";
import { getUserWorkspaceSummary } from "@/server/services/user-settings";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { AppShell } from "@/components/workspace/app-shell";
import { PlatformMatrix } from "@/components/workspace/platform-matrix";
import {
  ReadinessStrip,
  ReadinessStripFallback,
} from "@/components/workspace/readiness-strip";

async function AuthenticatedDashboard() {
  const { user } = await requireServerSession("/");
  const summary = await getUserWorkspaceSummary(user.id);

  return (
    <AppShell
      activeRoute="dashboard"
      pageTitle="Publishing Workspace"
      user={{
        displayName: user.displayName,
        email: user.email,
        timezone: user.timezone,
      }}
    >
      {/* Workspace Intro */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-mono uppercase tracking-wider text-brand">
            Protected Workspace
          </p>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">
            Welcome back, {user.displayName}
          </h2>
          <p className="text-sm text-muted max-w-2xl leading-relaxed">
            Compose multi-platform drafts, manage validated media assets, and prepare content
            using your{" "}
            <span className="font-mono text-foreground">{user.timezone}</span> timezone and{" "}
            <span className="font-medium text-foreground">
              {user.defaultPublishingPreferences.defaultPublishMode.replace("_", " ")}
            </span>{" "}
            default publishing preference.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <Link
            href="/composer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 h-9 text-xs font-medium text-brand-foreground hover:bg-brand-hover transition-colors"
          >
            <PenSquare className="h-3.5 w-3.5" aria-hidden="true" />
            Open Composer
          </Link>
          <Link
            href="/media"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 h-9 text-xs font-medium text-foreground hover:bg-surface-subtle transition-colors"
          >
            <FolderKanban className="h-3.5 w-3.5" aria-hidden="true" />
            Media Library
          </Link>
          <Link
            href="/settings"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 h-9 text-xs font-medium text-foreground hover:bg-surface-subtle transition-colors"
          >
            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
            Workspace Settings
          </Link>
        </div>
      </section>

      {/* Live Environment Readiness */}
      <Suspense fallback={<ReadinessStripFallback />}>
        <ReadinessStrip />
      </Suspense>

      {/* Workspace Activity Overview */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <CardTitle>Drafts &amp; Content Composer</CardTitle>
              <CardDescription>
                Prepare multi-platform captions, overrides, media attachments, and live previews.
              </CardDescription>
            </div>
            <Badge variant={summary.draftPostsCount > 0 ? "brand" : "neutral"}>
              {summary.draftPostsCount} {summary.draftPostsCount === 1 ? "Draft" : "Drafts"}
            </Badge>
          </CardHeader>
          <CardContent>
            {summary.draftPostsCount > 0 ? (
              <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-surface-subtle/50 p-4">
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-foreground">
                    {summary.draftPostsCount} saved{" "}
                    {summary.draftPostsCount === 1 ? "draft" : "drafts"} ready to edit
                  </p>
                  <p className="text-xs text-muted">
                    Reopen drafts in the Composer to refine per-platform overrides and validate
                    media requirements.
                  </p>
                </div>
                <Link
                  href="/composer"
                  className="inline-flex items-center gap-1.5 shrink-0 rounded-lg border border-border-strong bg-surface px-3 h-8 text-xs font-medium text-foreground hover:bg-surface-subtle transition-colors"
                >
                  Open
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            ) : (
              <EmptyState
                icon={<PenSquare className="h-4 w-4" aria-hidden="true" />}
                title="No saved drafts yet"
                description="Start in the Unified Composer to write once, customize captions per platform, attach media, and verify platform constraints."
                badge={
                  <Link
                    href="/composer"
                    className="text-xs font-medium text-brand hover:underline inline-flex items-center gap-1"
                  >
                    Create draft
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </Link>
                }
              />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <CardTitle>Media Library</CardTitle>
              <CardDescription>
                Magic-byte validated images and videos stored outside public web directories.
              </CardDescription>
            </div>
            <Badge variant={summary.mediaAssetsCount > 0 ? "brand" : "neutral"}>
              {summary.mediaAssetsCount} {summary.mediaAssetsCount === 1 ? "Asset" : "Assets"}
            </Badge>
          </CardHeader>
          <CardContent>
            {summary.mediaAssetsCount > 0 ? (
              <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-surface-subtle/50 p-4">
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-foreground">
                    {summary.mediaAssetsCount} media{" "}
                    {summary.mediaAssetsCount === 1 ? "file" : "files"} stored
                  </p>
                  <p className="text-xs text-muted">
                    Reuse uploaded images and videos across multiple drafts with protected
                    authenticated previews.
                  </p>
                </div>
                <Link
                  href="/media"
                  className="inline-flex items-center gap-1.5 shrink-0 rounded-lg border border-border-strong bg-surface px-3 h-8 text-xs font-medium text-foreground hover:bg-surface-subtle transition-colors"
                >
                  Manage
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            ) : (
              <EmptyState
                icon={<FolderKanban className="h-4 w-4" aria-hidden="true" />}
                title="Your media library is empty"
                description="Upload JPEG, PNG, WebP, GIF, MP4, MOV, or WebM assets to preview and attach them in the Composer."
                badge={
                  <Link
                    href="/media"
                    className="text-xs font-medium text-brand hover:underline inline-flex items-center gap-1"
                  >
                    Upload media
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </Link>
                }
              />
            )}
          </CardContent>
        </Card>
      </div>

      {/* Upcoming Modules Honest Empty States */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <CardTitle>Connected Social Accounts</CardTitle>
              <CardDescription>
                Server-side OAuth 2.0 + PKCE foundation with AES-256-GCM encrypted token storage.
              </CardDescription>
            </div>
            <Badge variant={summary.connectedAccountsCount > 0 ? "brand" : "neutral"}>
              {summary.connectedAccountsCount} Connected
            </Badge>
          </CardHeader>
          <CardContent>
            <EmptyState
              icon={<Link2 className="h-4 w-4" aria-hidden="true" />}
              title={`${summary.connectedAccountsCount} connected social accounts`}
              description="Review provider readiness, security controls, and account connections in the Social Accounts workspace. Real provider adapters require separate review before enabling."
              badge={
                <Link
                  href="/accounts"
                  className="text-xs font-medium text-brand hover:underline inline-flex items-center gap-1"
                >
                  Open Accounts
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              }
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Scheduled Publishing Queue</CardTitle>
            <CardDescription>
              Scheduled execution uses your workspace timezone ({user.timezone}) with
              database-enforced idempotency keys.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <EmptyState
              icon={<CalendarClock className="h-4 w-4" aria-hidden="true" />}
              title={`${summary.scheduledPostsCount} scheduled posts`}
              description="Immediate publishing, background scheduling, and the interactive Calendar view arrive in Milestone 5."
              badge={<Badge variant="neutral">Milestone 5</Badge>}
            />
          </CardContent>
        </Card>
      </div>

      {/* Platform Integration Capability Matrix */}
      <PlatformMatrix platforms={TARGET_PLATFORMS} />

      {/* Architecture Guarantees */}
      <Card>
        <CardHeader>
          <CardTitle>Cross-Device &amp; Security Architecture</CardTitle>
          <CardDescription>
            Core engineering invariants shared across the web workspace and planned Flutter Android
            app.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="flex items-start gap-3 rounded-lg border border-border bg-surface-subtle/50 p-4">
            <Layers className="h-4 w-4 text-brand shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold text-foreground">Shared API Backend (Web + Android)</p>
              <p className="text-muted leading-relaxed">
                Versioned JSON endpoints under <span className="font-mono">/api/v1/*</span> and
                Better Auth session &amp; bearer authentication keep web and planned Flutter
                Android clients synchronized through one Neon PostgreSQL database.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-lg border border-border bg-surface-subtle/50 p-4">
            <ShieldCheck className="h-4 w-4 text-brand shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold text-foreground">No Fake Integrations or Metrics</p>
              <p className="text-muted leading-relaxed">
                Platforms without free automated APIs (X, Reddit) default to honest Assisted
                Publishing workflows. Analytics will clearly separate unavailable metrics from
                zero values.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    </AppShell>
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-xl border border-border bg-surface p-6 space-y-3 animate-pulse">
            <div className="h-4 w-32 rounded bg-surface-subtle" />
            <div className="h-6 w-56 rounded bg-surface-subtle" />
            <div className="h-24 w-full rounded bg-surface-subtle" />
          </div>
        </div>
      }
    >
      <AuthenticatedDashboard />
    </Suspense>
  );
}
