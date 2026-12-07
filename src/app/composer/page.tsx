import { Suspense } from "react";
import { requireServerSession } from "@/server/auth/session";
import { listUserDrafts } from "@/server/services/draft-service";
import { listUserMediaAssets } from "@/server/services/media-service";
import { AppShell } from "@/components/workspace/app-shell";
import { ComposerWorkspace } from "@/components/composer/composer-workspace";

async function AuthenticatedComposer() {
  const { user } = await requireServerSession("/composer");
  const [drafts, mediaLibrary] = await Promise.all([
    listUserDrafts(user.id),
    listUserMediaAssets(user.id),
  ]);

  return (
    <AppShell
      activeRoute="composer"
      pageTitle="Unified Content Composer"
      user={{
        displayName: user.displayName,
        email: user.email,
        timezone: user.timezone,
      }}
    >
      <section className="space-y-1">
        <p className="text-xs font-mono uppercase tracking-wider text-brand">Composer</p>
        <h2 className="text-2xl font-semibold tracking-tight text-foreground">
          Compose once, tailor per platform
        </h2>
        <p className="text-sm text-muted max-w-2xl leading-relaxed">
          Write a shared caption, customize platform overrides, attach media from your library, and
          check live platform rules before saving drafts to Neon PostgreSQL.
        </p>
      </section>

      <ComposerWorkspace
        initialDrafts={drafts}
        mediaLibrary={mediaLibrary}
        timezone={user.timezone}
        defaultPublishingPreferences={user.defaultPublishingPreferences}
      />
    </AppShell>
  );
}

export default function ComposerPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
          <div className="w-full max-w-4xl rounded-xl border border-border bg-surface p-6 space-y-4 animate-pulse">
            <div className="h-5 w-40 rounded bg-surface-subtle" />
            <div className="h-64 w-full rounded bg-surface-subtle" />
          </div>
        </div>
      }
    >
      <AuthenticatedComposer />
    </Suspense>
  );
}
