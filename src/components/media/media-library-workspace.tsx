"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import {
  Film,
  FolderKanban,
  Image as ImageIcon,
  Loader2,
  PenSquare,
  Trash2,
  Upload,
} from "lucide-react";
import {
  SUPPORTED_MEDIA_ACCEPT,
  formatFileSize,
} from "@/domain/media";
import { formatDateInTimezone } from "@/domain/settings";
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

export interface MediaLibraryWorkspaceProps {
  initialAssets: MediaAssetView[];
  maxUploadMb: number;
  timezone: string;
}

export function MediaLibraryWorkspace({
  initialAssets,
  maxUploadMb,
  timezone,
}: MediaLibraryWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [assets, setAssets] = useState<MediaAssetView[]>(initialAssets);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [altText, setAltText] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    variant: "success" | "danger" | "warning";
    message: string;
  } | null>(null);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    setNotice(null);
    const file = event.target.files?.[0] ?? null;
    setSelectedFile(file);
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);

    if (!selectedFile) {
      setNotice({ variant: "danger", message: "Choose an image or video file to upload." });
      return;
    }

    const maxBytes = maxUploadMb * 1024 * 1024;
    if (selectedFile.size > maxBytes) {
      setNotice({
        variant: "danger",
        message: `File exceeds the ${maxUploadMb} MB upload limit (${formatFileSize(selectedFile.size)}).`,
      });
      return;
    }

    setUploading(true);
    setUploadProgress(0);

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      if (altText.trim().length > 0) {
        formData.append("altText", altText.trim());
      }

      const uploadedAsset = await new Promise<MediaAssetView>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", "/api/v1/media");

        xhr.upload.onprogress = (progressEvent) => {
          if (progressEvent.lengthComputable && progressEvent.total > 0) {
            const pct = Math.round((progressEvent.loaded / progressEvent.total) * 100);
            setUploadProgress(pct);
          }
        };

        xhr.onload = () => {
          try {
            const parsed = JSON.parse(xhr.responseText) as {
              asset?: MediaAssetView;
              error?: string;
            };
            if (xhr.status >= 200 && xhr.status < 300 && parsed.asset) {
              setUploadProgress(100);
              resolve(parsed.asset);
            } else {
              reject(new Error(parsed.error ?? "Upload failed."));
            }
          } catch {
            reject(new Error("Unexpected server response while uploading media."));
          }
        };

        xhr.onerror = () => {
          reject(new Error("Network error while uploading file."));
        };

        xhr.send(formData);
      });

      setAssets((prev) => [uploadedAsset, ...prev]);
      setSelectedFile(null);
      setAltText("");
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      setNotice({
        variant: "success",
        message: `Uploaded "${uploadedAsset.originalFilename}" (${formatFileSize(uploadedAsset.sizeBytes)}).`,
      });
    } catch (err) {
      setNotice({
        variant: "danger",
        message: err instanceof Error ? err.message : "Upload failed.",
      });
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(asset: MediaAssetView) {
    setNotice(null);
    setDeletingId(asset.id);
    try {
      const res = await fetch(`/api/v1/media/${asset.id}`, { method: "DELETE" });
      const data = (await res.json()) as { ok?: boolean; error?: string };

      if (!res.ok) {
        setNotice({
          variant: res.status === 409 ? "warning" : "danger",
          message: data.error ?? "Unable to delete media asset.",
        });
        return;
      }

      setAssets((prev) => prev.filter((item) => item.id !== asset.id));
      setNotice({
        variant: "success",
        message: `Deleted "${asset.originalFilename}".`,
      });
    } catch {
      setNotice({
        variant: "danger",
        message: "Network error while deleting media asset.",
      });
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Upload Card */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <CardTitle>Upload Media Asset</CardTitle>
            <CardDescription>
              Supported formats: JPEG, PNG, WebP, GIF, MP4, MOV, WebM (up to {maxUploadMb} MB).
              Files are verified by magic-byte signatures and stored outside public directories.
            </CardDescription>
          </div>
          <Link
            href="/composer"
            className="inline-flex items-center gap-1.5 shrink-0 rounded-lg border border-border-strong bg-surface px-3 h-8 text-xs font-medium text-foreground hover:bg-surface-subtle transition-colors"
          >
            <PenSquare className="h-3.5 w-3.5" aria-hidden="true" />
            Use in Composer
          </Link>
        </CardHeader>
        <CardContent className="space-y-4">
          {notice ? <Alert variant={notice.variant}>{notice.message}</Alert> : null}

          <form onSubmit={handleUpload} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="media-file-input">Select image or video</Label>
                <input
                  ref={fileInputRef}
                  id="media-file-input"
                  name="file"
                  type="file"
                  accept={SUPPORTED_MEDIA_ACCEPT}
                  onChange={handleFileChange}
                  disabled={uploading}
                  className="block w-full rounded-lg border border-border-strong bg-surface px-3 py-2 text-xs text-foreground file:mr-3 file:rounded-md file:border-0 file:bg-brand-soft file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-brand hover:file:bg-brand/15 disabled:opacity-60"
                />
                {selectedFile ? (
                  <p className="mt-1.5 text-[11px] text-muted">
                    Selected: <span className="font-medium text-foreground">{selectedFile.name}</span>{" "}
                    ({formatFileSize(selectedFile.size)})
                  </p>
                ) : null}
              </div>

              <div>
                <Label htmlFor="media-alt-text">Alt text / description (optional)</Label>
                <Input
                  id="media-alt-text"
                  name="altText"
                  placeholder="Describe this image or video for accessibility"
                  value={altText}
                  onChange={(e) => setAltText(e.target.value)}
                  disabled={uploading}
                  maxLength={500}
                />
              </div>
            </div>

            {uploading ? (
              <div className="space-y-1.5" role="progressbar" aria-valuenow={uploadProgress} aria-valuemin={0} aria-valuemax={100}>
                <div className="flex items-center justify-between text-xs text-muted">
                  <span>Uploading and verifying file signature...</span>
                  <span className="font-mono">{uploadProgress}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-surface-subtle">
                  <div
                    className="h-full bg-brand transition-all duration-150"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            ) : null}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-border">
              <p className="text-[11px] text-muted">
                Local filesystem storage is active for zero-spend local/self-hosted use. It is not
                durable on ephemeral serverless hosts without external object storage.
              </p>
              <Button type="submit" disabled={uploading || !selectedFile}>
                {uploading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Uploading...
                  </>
                ) : (
                  <>
                    <Upload className="h-4 w-4" aria-hidden="true" />
                    Upload to library
                  </>
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Media Grid */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <CardTitle>Stored Media ({assets.length})</CardTitle>
            <CardDescription>
              All files are served strictly through authenticated user-scoped API endpoints.
            </CardDescription>
          </div>
          <Badge variant="neutral">Authenticated Private Access</Badge>
        </CardHeader>
        <CardContent>
          {assets.length === 0 ? (
            <EmptyState
              icon={<FolderKanban className="h-4 w-4" aria-hidden="true" />}
              title="No media uploaded yet"
              description="Upload an image or video above to preview it here and attach it to drafts in the Unified Content Composer."
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {assets.map((asset) => {
                const isAttached = asset.attachedDraftCount > 0;
                return (
                  <article
                    key={asset.id}
                    className="rounded-xl border border-border bg-surface overflow-hidden flex flex-col"
                  >
                    <div className="aspect-video bg-surface-subtle border-b border-border flex items-center justify-center overflow-hidden relative">
                      {asset.kind === "image" ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={asset.fileUrl}
                          alt={asset.altText || asset.originalFilename}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <video
                          src={asset.fileUrl}
                          controls
                          preload="metadata"
                          className="h-full w-full object-cover bg-black"
                        />
                      )}
                      <div className="absolute top-2 left-2">
                        <Badge variant="neutral" className="bg-surface/90 backdrop-blur-xs">
                          {asset.kind === "image" ? (
                            <ImageIcon className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <Film className="h-3 w-3" aria-hidden="true" />
                          )}
                          {asset.kind}
                        </Badge>
                      </div>
                    </div>

                    <div className="p-3.5 flex-1 flex flex-col gap-2.5 text-xs">
                      <div className="space-y-1 min-w-0">
                        <p
                          className="font-semibold text-foreground truncate"
                          title={asset.originalFilename}
                        >
                          {asset.originalFilename}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted font-mono">
                          <span>{asset.mimeType}</span>
                          <span>·</span>
                          <span>{formatFileSize(asset.sizeBytes)}</span>
                          {asset.widthPx && asset.heightPx ? (
                            <>
                              <span>·</span>
                              <span>
                                {asset.widthPx}×{asset.heightPx}
                              </span>
                            </>
                          ) : null}
                        </div>
                        {asset.altText ? (
                          <p className="text-[11px] text-muted line-clamp-2">{asset.altText}</p>
                        ) : null}
                      </div>

                      <div className="mt-auto pt-2 border-t border-border flex items-center justify-between gap-2">
                        <div className="space-y-0.5 min-w-0">
                          {isAttached ? (
                            <Badge variant="brand">
                              Used in {asset.attachedDraftCount}{" "}
                              {asset.attachedDraftCount === 1 ? "draft" : "drafts"}
                            </Badge>
                          ) : (
                            <span className="text-[11px] text-muted block truncate">
                              {formatDateInTimezone(asset.createdAt, timezone)}
                            </span>
                          )}
                        </div>

                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleDelete(asset)}
                          disabled={deletingId === asset.id}
                          aria-label={`Delete ${asset.originalFilename}`}
                          title={
                            isAttached
                              ? "Attached to an existing draft — detach before deleting"
                              : "Delete media asset"
                          }
                        >
                          {deletingId === asset.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          Delete
                        </Button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
