import { Suspense } from "react";
import { parseEnv } from "@/lib/env";
import { requireServerSession } from "@/server/auth/session";
import { listUserMediaAssets } from "@/server/services/media-service";
import { AppShell } from "@/components/workspace/app-shell";
import { MediaLibraryWorkspace } from "@/components/media/media-library-workspace";

async function AuthenticatedMediaLibrary() {
  const { user } = await requireServerSession("/media");
  const assets = await listUserMediaAssets(user.id);
  const env = parseEnv();

  return (
    <AppShell
      activeRoute="media"
      pageTitle="Media Library"
      user={{
        displayName: user.displayName,
        email: user.email,
        timezone: user.timezone,
      }}
    >
      <section className="space-y-1">
        <p className="text-xs font-mono uppercase tracking-wider text-brand">Media Library</p>
        <h2 className="text-2xl font-semibold tracking-tight text-foreground">
          Validated images &amp; videos
        </h2>
        <p className="text-sm text-muted max-w-2xl leading-relaxed">
          Upload once and reuse across multi-platform drafts. Every upload is verified by file
          signature, stored with randomized keys, and strictly isolated to your account.
        </p>
      </section>

      <MediaLibraryWorkspace
        initialAssets={assets}
        maxUploadMb={env.MAX_MEDIA_UPLOAD_MB}
        timezone={user.timezone}
      />
    </AppShell>
  );
}

export default function MediaPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
          <div className="w-full max-w-3xl rounded-xl border border-border bg-surface p-6 space-y-4 animate-pulse">
            <div className="h-5 w-36 rounded bg-surface-subtle" />
            <div className="h-32 w-full rounded bg-surface-subtle" />
            <div className="h-48 w-full rounded bg-surface-subtle" />
          </div>
        </div>
      }
    >
      <AuthenticatedMediaLibrary />
    </Suspense>
  );
}
