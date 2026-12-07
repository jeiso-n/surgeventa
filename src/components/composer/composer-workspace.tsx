"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Eye,
  FileText,
  Film,
  FolderKanban,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { validateDraftForPlatforms } from "@/domain/composer";
import { formatFileSize } from "@/domain/media";
import { TARGET_PLATFORMS, type PlatformId } from "@/domain/platforms";
import { formatDateInTimezone, type PublishingPreferences } from "@/domain/settings";
import type { DraftView } from "@/server/services/draft-service";
import type { MediaAssetView } from "@/server/services/media-service";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/cn";

export interface ComposerWorkspaceProps {
  initialDrafts: DraftView[];
  mediaLibrary: MediaAssetView[];
  timezone: string;
  defaultPublishingPreferences: PublishingPreferences;
}

export function ComposerWorkspace({
  initialDrafts,
  mediaLibrary,
  timezone,
  defaultPublishingPreferences,
}: ComposerWorkspaceProps) {
  const defaultSelectedPlatforms: PlatformId[] =
    defaultPublishingPreferences.defaultPlatforms.length > 0
      ? defaultPublishingPreferences.defaultPlatforms
      : ["linkedin"];

  const [drafts, setDrafts] = useState<DraftView[]>(initialDrafts);
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [baseCaption, setBaseCaption] = useState("");
  const [selectedPlatforms, setSelectedPlatforms] = useState<PlatformId[]>(
    defaultSelectedPlatforms,
  );
  const [overrides, setOverrides] = useState<Partial<Record<PlatformId, string>>>({});
  const [attachedMediaIds, setAttachedMediaIds] = useState<string[]>([]);
  const [activePreviewPlatform, setActivePreviewPlatform] = useState<PlatformId | null>(
    defaultSelectedPlatforms[0] ?? null,
  );

  const [saving, setSaving] = useState(false);
  const [deletingDraftId, setDeletingDraftId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    variant: "success" | "danger" | "info";
    message: string;
  } | null>(null);

  const mediaById = useMemo(() => {
    const map = new Map<string, MediaAssetView>();
    for (const item of mediaLibrary) {
      map.set(item.id, item);
    }
    return map;
  }, [mediaLibrary]);

  const attachedMedia = useMemo(
    () =>
      attachedMediaIds
        .map((id) => mediaById.get(id))
        .filter((item): item is MediaAssetView => Boolean(item)),
    [attachedMediaIds, mediaById],
  );

  const liveValidation = useMemo(
    () =>
      validateDraftForPlatforms({
        baseCaption,
        platforms: selectedPlatforms.map((platform) => ({
          platform,
          captionOverride: overrides[platform] ?? null,
        })),
        media: attachedMedia,
      }),
    [baseCaption, selectedPlatforms, overrides, attachedMedia],
  );

  function resetToNewDraft() {
    setEditingDraftId(null);
    setTitle("");
    setBaseCaption("");
    setSelectedPlatforms(defaultSelectedPlatforms);
    setOverrides({});
    setAttachedMediaIds([]);
    setActivePreviewPlatform(defaultSelectedPlatforms[0] ?? null);
    setNotice(null);
  }

  function loadDraftIntoEditor(draft: DraftView) {
    const platforms = draft.platforms.map((p) => p.platform);
    const nextOverrides: Partial<Record<PlatformId, string>> = {};
    for (const entry of draft.platforms) {
      if (entry.captionOverride) {
        nextOverrides[entry.platform] = entry.captionOverride;
      }
    }

    setEditingDraftId(draft.id);
    setTitle(draft.title ?? "");
    setBaseCaption(draft.baseCaption);
    setSelectedPlatforms(platforms);
    setOverrides(nextOverrides);
    setAttachedMediaIds(draft.media.map((m) => m.id));
    setActivePreviewPlatform(platforms[0] ?? null);
    setNotice({
      variant: "info",
      message: `Loaded draft "${draft.title || "Untitled draft"}" into the editor.`,
    });
  }

  function togglePlatform(platformId: PlatformId) {
    setSelectedPlatforms((prev) => {
      const exists = prev.includes(platformId);
      const next = exists ? prev.filter((id) => id !== platformId) : [...prev, platformId];
      if (!exists && !activePreviewPlatform) {
        setActivePreviewPlatform(platformId);
      } else if (exists && activePreviewPlatform === platformId) {
        setActivePreviewPlatform(next[0] ?? null);
      }
      return next;
    });
  }

  function toggleMediaAttachment(mediaId: string) {
    setAttachedMediaIds((prev) =>
      prev.includes(mediaId) ? prev.filter((id) => id !== mediaId) : [...prev, mediaId],
    );
  }

  async function handleSaveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    setSaving(true);

    const payload = {
      title: title.trim() || null,
      baseCaption,
      platforms: selectedPlatforms.map((platform) => ({
        platform,
        captionOverride: overrides[platform]?.trim() ? overrides[platform] : null,
      })),
      mediaAssetIds: attachedMediaIds,
    };

    try {
      const isEditing = Boolean(editingDraftId);
      const url = isEditing ? `/api/v1/drafts/${editingDraftId}` : "/api/v1/drafts";
      const method = isEditing ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { draft?: DraftView; error?: string };

      if (!res.ok || !data.draft) {
        setNotice({
          variant: "danger",
          message: data.error ?? "Unable to save draft.",
        });
        return;
      }

      const saved = data.draft;
      setEditingDraftId(saved.id);
      setDrafts((prev) => {
        const filtered = prev.filter((d) => d.id !== saved.id);
        return [saved, ...filtered];
      });
      setNotice({
        variant: "success",
        message: isEditing
          ? `Draft "${saved.title || "Untitled draft"}" updated in Neon PostgreSQL.`
          : `Draft "${saved.title || "Untitled draft"}" saved to Neon PostgreSQL.`,
      });
    } catch {
      setNotice({
        variant: "danger",
        message: "Network error while saving draft. Please try again.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteDraft(draft: DraftView) {
    setNotice(null);
    setDeletingDraftId(draft.id);
    try {
      const res = await fetch(`/api/v1/drafts/${draft.id}`, { method: "DELETE" });
      const data = (await res.json()) as { ok?: boolean; error?: string };

      if (!res.ok) {
        setNotice({
          variant: "danger",
          message: data.error ?? "Unable to delete draft.",
        });
        return;
      }

      setDrafts((prev) => prev.filter((d) => d.id !== draft.id));
      if (editingDraftId === draft.id) {
        resetToNewDraft();
      }
      setNotice({
        variant: "success",
        message: `Deleted draft "${draft.title || "Untitled draft"}".`,
      });
    } catch {
      setNotice({
        variant: "danger",
        message: "Network error while deleting draft.",
      });
    } finally {
      setDeletingDraftId(null);
    }
  }

  const previewTarget =
    liveValidation.platforms.find((p) => p.platform === activePreviewPlatform) ??
    liveValidation.platforms[0] ??
    null;

  return (
    <div className="space-y-6">
      {notice ? <Alert variant={notice.variant}>{notice.message}</Alert> : null}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left / Main Composer Editor */}
        <div className="xl:col-span-8 space-y-6">
          <form onSubmit={handleSaveDraft} className="space-y-6">
            <Card>
              <CardHeader className="sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <CardTitle>
                    {editingDraftId ? "Edit Saved Draft" : "New Multi-Platform Draft"}
                  </CardTitle>
                  <CardDescription>
                    Prepare captions and media ahead of Milestone 4 OAuth account connections.
                    Publishing and scheduling activate in Milestone 5.
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {editingDraftId ? (
                    <Button size="sm" variant="outline" onClick={resetToNewDraft}>
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      New draft
                    </Button>
                  ) : null}
                  <Badge variant="neutral" className="font-mono">
                    {timezone}
                  </Badge>
                </div>
              </CardHeader>

              <CardContent className="space-y-5">
                <div>
                  <Label htmlFor="composer-title">Draft title (internal reference)</Label>
                  <Input
                    id="composer-title"
                    name="title"
                    placeholder="e.g., Weekly product update"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    disabled={saving}
                    maxLength={120}
                  />
                </div>

                {/* Target Platform Selection */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="mb-0">Target platforms ({selectedPlatforms.length} selected)</Label>
                    <span className="text-[11px] text-muted">
                      No social accounts connected yet — selections saved with draft
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {TARGET_PLATFORMS.map((platform) => {
                      const selected = selectedPlatforms.includes(platform.id);
                      return (
                        <button
                          key={platform.id}
                          type="button"
                          onClick={() => togglePlatform(platform.id)}
                          aria-pressed={selected}
                          className={cn(
                            "flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                            selected
                              ? "border-brand bg-brand-soft text-brand font-medium"
                              : "border-border bg-surface text-foreground hover:bg-surface-subtle",
                          )}
                        >
                          <span className="flex items-center gap-2 truncate">
                            {selected ? (
                              <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <span className="h-3.5 w-3.5 rounded border border-border-strong shrink-0" />
                            )}
                            <span className="truncate">{platform.name}</span>
                          </span>
                          <span className="text-[10px] font-mono opacity-80">
                            {platform.publishingMode === "direct_api" ? "API" : "Assisted"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Shared Base Caption */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="composer-base-caption" className="mb-0">
                      Shared caption
                    </Label>
                    <span className="text-[11px] font-mono text-muted">
                      {baseCaption.length.toLocaleString("en-US")} chars
                    </span>
                  </div>
                  <textarea
                    id="composer-base-caption"
                    name="baseCaption"
                    rows={5}
                    placeholder="Write your main post caption once. Override individual platforms below if needed..."
                    value={baseCaption}
                    onChange={(e) => setBaseCaption(e.target.value)}
                    disabled={saving}
                    className="w-full rounded-lg border border-border-strong bg-surface px-3 py-2.5 text-sm text-foreground placeholder:text-muted/70 focus:border-brand focus:outline-none disabled:opacity-60"
                  />
                </div>

                {/* Per-Platform Caption Overrides */}
                {liveValidation.platforms.length > 0 ? (
                  <div className="space-y-3 pt-2 border-t border-border">
                    <div className="flex items-center justify-between gap-2">
                      <Label className="mb-0">Platform-specific caption overrides</Label>
                      <span className="text-[11px] text-muted">
                        Leave blank to inherit shared caption
                      </span>
                    </div>

                    <div className="space-y-3">
                      {liveValidation.platforms.map((entry) => {
                        const overrideValue = overrides[entry.platform] ?? "";
                        const overLimit = entry.characterCount > entry.maxCaptionLength;

                        return (
                          <div
                            key={entry.platform}
                            className="rounded-lg border border-border bg-surface-subtle/40 p-3.5 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-foreground">
                                  {entry.platformName}
                                </span>
                                <Badge variant={entry.usesOverride ? "brand" : "neutral"}>
                                  {entry.usesOverride ? "Custom override" : "Using shared"}
                                </Badge>
                              </div>
                              <div className="flex items-center gap-2">
                                <span
                                  className={cn(
                                    "text-[11px] font-mono",
                                    overLimit ? "text-danger font-semibold" : "text-muted",
                                  )}
                                >
                                  {entry.characterCount.toLocaleString("en-US")} /{" "}
                                  {entry.maxCaptionLength.toLocaleString("en-US")}
                                </span>
                                {overrideValue.length > 0 ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setOverrides((prev) => ({
                                        ...prev,
                                        [entry.platform]: "",
                                      }))
                                    }
                                    className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-foreground"
                                  >
                                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                                    Reset
                                  </button>
                                ) : null}
                              </div>
                            </div>

                            <textarea
                              id={`override-${entry.platform}`}
                              aria-label={`${entry.platformName} caption override`}
                              rows={2}
                              placeholder={`Optional custom caption for ${entry.platformName}...`}
                              value={overrideValue}
                              onChange={(e) =>
                                setOverrides((prev) => ({
                                  ...prev,
                                  [entry.platform]: e.target.value,
                                }))
                              }
                              disabled={saving}
                              className="w-full rounded-lg border border-border-strong bg-surface px-3 py-2 text-xs text-foreground placeholder:text-muted/70 focus:border-brand focus:outline-none disabled:opacity-60"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {/* Media Attachment Section */}
                <div className="space-y-3 pt-2 border-t border-border">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <Label className="mb-0 flex items-center gap-1.5">
                      <Paperclip className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                      Attached media ({attachedMedia.length})
                    </Label>
                    <Link
                      href="/media"
                      className="text-xs font-medium text-brand hover:underline inline-flex items-center gap-1"
                    >
                      <FolderKanban className="h-3.5 w-3.5" aria-hidden="true" />
                      Upload in Media Library
                    </Link>
                  </div>

                  {attachedMedia.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {attachedMedia.map((media) => (
                        <div
                          key={media.id}
                          className="flex items-center gap-2 rounded-lg border border-brand/30 bg-brand-soft/60 px-2.5 py-1.5 text-xs"
                        >
                          {media.kind === "image" ? (
                            <ImageIcon className="h-3.5 w-3.5 text-brand shrink-0" aria-hidden="true" />
                          ) : (
                            <Film className="h-3.5 w-3.5 text-brand shrink-0" aria-hidden="true" />
                          )}
                          <span className="font-medium text-foreground max-w-40 truncate">
                            {media.originalFilename}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleMediaAttachment(media.id)}
                            aria-label={`Remove ${media.originalFilename}`}
                            className="text-muted hover:text-foreground"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {mediaLibrary.length === 0 ? (
                    <p className="text-xs text-muted rounded-lg border border-dashed border-border-strong p-3">
                      No files in your Media Library yet. Upload images or videos in{" "}
                      <Link href="/media" className="text-brand font-medium hover:underline">
                        Media Library
                      </Link>{" "}
                      to attach them here.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                      {mediaLibrary.map((asset) => {
                        const attached = attachedMediaIds.includes(asset.id);
                        return (
                          <button
                            key={asset.id}
                            type="button"
                            onClick={() => toggleMediaAttachment(asset.id)}
                            aria-pressed={attached}
                            className={cn(
                              "flex items-center gap-2.5 rounded-lg border p-2 text-left text-xs transition-colors",
                              attached
                                ? "border-brand bg-brand-soft/60"
                                : "border-border bg-surface hover:bg-surface-subtle",
                            )}
                          >
                            <div className="h-10 w-10 rounded bg-surface-subtle border border-border overflow-hidden shrink-0 flex items-center justify-center">
                              {asset.kind === "image" ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={asset.fileUrl}
                                  alt={asset.originalFilename}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <Film className="h-4 w-4 text-muted" aria-hidden="true" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="font-medium text-foreground truncate">
                                {asset.originalFilename}
                              </p>
                              <p className="text-[11px] text-muted font-mono">
                                {asset.kind} · {formatFileSize(asset.sizeBytes)}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Save Controls */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-border">
                  <div className="flex items-center gap-2 flex-wrap text-xs">
                    {liveValidation.totalBlockingErrors > 0 ? (
                      <Badge variant="danger">
                        <AlertCircle className="h-3 w-3" aria-hidden="true" />
                        {liveValidation.totalBlockingErrors} blocking{" "}
                        {liveValidation.totalBlockingErrors === 1 ? "error" : "errors"}
                      </Badge>
                    ) : selectedPlatforms.length > 0 ? (
                      <Badge variant="success">
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        Ready for selected platforms
                      </Badge>
                    ) : (
                      <Badge variant="neutral">Select at least one platform to validate</Badge>
                    )}
                    {liveValidation.totalWarnings > 0 ? (
                      <Badge variant="warning">
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        {liveValidation.totalWarnings}{" "}
                        {liveValidation.totalWarnings === 1 ? "warning" : "warnings"}
                      </Badge>
                    ) : null}
                  </div>

                  <Button type="submit" disabled={saving}>
                    {saving ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        Saving draft...
                      </>
                    ) : (
                      <>
                        <Save className="h-4 w-4" aria-hidden="true" />
                        {editingDraftId ? "Update draft" : "Save draft"}
                      </>
                    )}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </form>

          {/* Live Validation Breakdown */}
          {liveValidation.platforms.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Live Platform Validation</CardTitle>
                <CardDescription>
                  Blocking errors must be resolved before publishing in Milestone 5. Warnings
                  highlight zero-spend assisted handoffs and platform eligibility notes.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {liveValidation.platforms.map((entry) => (
                  <div
                    key={entry.platform}
                    className="rounded-lg border border-border p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        {entry.platformName}
                      </span>
                      <Badge variant={entry.isValid ? "success" : "danger"}>
                        {entry.isValid ? "Valid" : `${entry.blockingErrors.length} blocking`}
                      </Badge>
                    </div>

                    {entry.blockingErrors.map((err) => (
                      <Alert key={`${entry.platform}-${err.code}`} variant="danger">
                        {err.message}
                      </Alert>
                    ))}

                    {entry.warnings.map((warn) => (
                      <Alert key={`${entry.platform}-${warn.code}`} variant="warning">
                        {warn.message}
                      </Alert>
                    ))}
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </div>

        {/* Right Column: Platform Previews & Saved Drafts */}
        <div className="xl:col-span-4 space-y-6">
          {/* Platform-Specific Preview Card */}
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <Eye className="h-4 w-4 text-brand" aria-hidden="true" />
                <CardTitle>Platform Preview</CardTitle>
              </div>
              <CardDescription>
                Live preview using each platform&apos;s effective caption and attached media.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {liveValidation.platforms.length === 0 ? (
                <p className="text-xs text-muted">
                  Select one or more target platforms to preview how your post will appear.
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Preview platform">
                    {liveValidation.platforms.map((item) => {
                      const active = previewTarget?.platform === item.platform;
                      return (
                        <button
                          key={item.platform}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setActivePreviewPlatform(item.platform)}
                          className={cn(
                            "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                            active
                              ? "border-brand bg-brand text-brand-foreground"
                              : "border-border bg-surface-subtle text-muted hover:text-foreground",
                          )}
                        >
                          {item.platformName}
                        </button>
                      );
                    })}
                  </div>

                  {previewTarget ? (
                    <div className="rounded-xl border border-border bg-surface-subtle/40 p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-foreground">
                            {previewTarget.platformName} Preview
                          </p>
                          <p className="text-[11px] text-muted">
                            Account not connected (Milestone 4)
                          </p>
                        </div>
                        {TARGET_PLATFORMS.find((p) => p.id === previewTarget.platform)
                          ?.publishingMode === "assisted_manual" ? (
                          <Badge variant="warning">
                            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                            Assisted
                          </Badge>
                        ) : (
                          <Badge variant="brand">Direct API</Badge>
                        )}
                      </div>

                      <div className="rounded-lg border border-border bg-surface p-3 text-xs text-foreground whitespace-pre-wrap break-words min-h-16">
                        {previewTarget.effectiveCaption.trim().length > 0 ? (
                          previewTarget.effectiveCaption
                        ) : (
                          <span className="text-muted italic">No caption entered yet.</span>
                        )}
                      </div>

                      {attachedMedia.length > 0 ? (
                        <div className="grid grid-cols-2 gap-2">
                          {attachedMedia.map((media) => (
                            <div
                              key={media.id}
                              className="aspect-video rounded-lg border border-border bg-surface overflow-hidden flex items-center justify-center"
                            >
                              {media.kind === "image" ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={media.fileUrl}
                                  alt={media.altText || media.originalFilename}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <video
                                  src={media.fileUrl}
                                  controls
                                  preload="metadata"
                                  className="h-full w-full object-cover bg-black"
                                />
                              )}
                            </div>
                          ))}
                        </div>
                      ) : null}

                      <div className="flex items-center justify-between text-[11px] font-mono text-muted pt-1 border-t border-border">
                        <span>
                          {previewTarget.usesOverride ? "Custom override" : "Shared caption"}
                        </span>
                        <span>
                          {previewTarget.characterCount}/{previewTarget.maxCaptionLength} chars
                        </span>
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </CardContent>
          </Card>

          {/* Saved Drafts List */}
          <Card>
            <CardHeader>
              <CardTitle>Saved Drafts ({drafts.length})</CardTitle>
              <CardDescription>
                Persisted in Neon PostgreSQL. Reopen any draft to edit or refine.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {drafts.length === 0 ? (
                <EmptyState
                  icon={<FileText className="h-4 w-4" aria-hidden="true" />}
                  title="No saved drafts yet"
                  description="Write a caption and click Save draft to store your work."
                />
              ) : (
                <div className="space-y-2.5">
                  {drafts.map((draft) => {
                    const isActive = editingDraftId === draft.id;
                    return (
                      <div
                        key={draft.id}
                        className={cn(
                          "rounded-lg border p-3 space-y-2 text-xs transition-colors",
                          isActive
                            ? "border-brand bg-brand-soft/40"
                            : "border-border bg-surface",
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-foreground truncate">
                              {draft.title || "Untitled draft"}
                            </p>
                            <p className="text-[11px] text-muted line-clamp-2 mt-0.5">
                              {draft.baseCaption || "No shared caption"}
                            </p>
                          </div>
                          {draft.validation.hasBlockingErrors ? (
                            <Badge variant="danger">Errors</Badge>
                          ) : (
                            <Badge variant="neutral">Draft</Badge>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                          <span>
                            {draft.platforms.length}{" "}
                            {draft.platforms.length === 1 ? "platform" : "platforms"}
                          </span>
                          <span>·</span>
                          <span>
                            {draft.media.length}{" "}
                            {draft.media.length === 1 ? "media" : "media"}
                          </span>
                          <span>·</span>
                          <span>{formatDateInTimezone(draft.updatedAt, timezone)}</span>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-border">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => loadDraftIntoEditor(draft)}
                          >
                            Open draft
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleDeleteDraft(draft)}
                            disabled={deletingDraftId === draft.id}
                            aria-label={`Delete ${draft.title || "Untitled draft"}`}
                          >
                            {deletingDraftId === draft.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            Delete
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
