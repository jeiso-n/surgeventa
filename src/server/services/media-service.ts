import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  detectMediaSignature,
  extractImageDimensions,
  getMaxUploadBytes,
  sanitizeOriginalFilename,
  type SupportedMediaKind,
} from "@/domain/media";
import { parseEnv } from "@/lib/env";
import { getDb } from "@/server/db";
import { mediaAssets, postMediaAttachments } from "@/server/db/schema";
import { getStorageProvider } from "@/server/storage";
import { generateStorageKey, type StorageProvider } from "@/server/storage/provider";

export interface MediaAssetView {
  id: string;
  kind: SupportedMediaKind;
  originalFilename: string;
  mimeType: string;
  storageProvider: string;
  sizeBytes: number;
  widthPx: number | null;
  heightPx: number | null;
  durationSeconds: number | null;
  altText: string | null;
  attachedDraftCount: number;
  fileUrl: string;
  createdAt: string;
}

export type MediaServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: 400 | 404 | 409 | 413 | 500; code: string; message: string };

export interface UploadMediaInput {
  filename: string;
  buffer: Buffer;
  altText?: string | null;
  maxUploadMbOverride?: number;
  storageProviderOverride?: StorageProvider;
}

function toMediaAssetView(
  row: {
    id: string;
    kind: SupportedMediaKind;
    originalFilename: string;
    mimeType: string;
    storageProvider: string;
    sizeBytes: number;
    widthPx: number | null;
    heightPx: number | null;
    durationSeconds: number | null;
    altText: string | null;
    createdAt: Date;
  },
  attachedDraftCount: number,
): MediaAssetView {
  return {
    id: row.id,
    kind: row.kind,
    originalFilename: row.originalFilename,
    mimeType: row.mimeType,
    storageProvider: row.storageProvider,
    sizeBytes: Number(row.sizeBytes),
    widthPx: row.widthPx,
    heightPx: row.heightPx,
    durationSeconds: row.durationSeconds,
    altText: row.altText,
    attachedDraftCount,
    fileUrl: `/api/v1/media/${row.id}/file`,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Validates file size and actual magic bytes, extracts image dimensions when
 * supported, writes binary data under a random storage key, and persists
 * metadata in PostgreSQL. Cleans up stored binary on DB failure.
 */
export async function uploadMediaAsset(
  userId: string,
  input: UploadMediaInput,
): Promise<MediaServiceResult<MediaAssetView>> {
  const env = parseEnv();
  const maxUploadMb = input.maxUploadMbOverride ?? env.MAX_MEDIA_UPLOAD_MB;
  const maxBytes = getMaxUploadBytes(maxUploadMb);

  if (!input.buffer || input.buffer.byteLength === 0) {
    return {
      ok: false,
      status: 400,
      code: "EMPTY_FILE",
      message: "Uploaded file is empty.",
    };
  }

  if (input.buffer.byteLength > maxBytes) {
    return {
      ok: false,
      status: 413,
      code: "FILE_TOO_LARGE",
      message: `File exceeds the maximum allowed upload size of ${maxUploadMb} MB.`,
    };
  }

  const signature = detectMediaSignature(input.buffer);
  if (!signature) {
    return {
      ok: false,
      status: 400,
      code: "UNSUPPORTED_MEDIA_SIGNATURE",
      message:
        "Unsupported or unrecognized file format. Upload a valid JPEG, PNG, WebP, GIF, MP4, MOV, or WebM file.",
    };
  }

  const dimensions =
    signature.kind === "image"
      ? extractImageDimensions(input.buffer, signature.mimeType)
      : null;

  const safeFilename = sanitizeOriginalFilename(input.filename);
  const altText =
    input.altText && input.altText.trim().length > 0
      ? input.altText.trim().slice(0, 500)
      : null;

  const storage = input.storageProviderOverride ?? getStorageProvider();
  const storageKey = generateStorageKey(userId, signature.extension);

  await storage.putObject({
    key: storageKey,
    body: input.buffer,
    contentType: signature.mimeType,
  });

  try {
    const db = getDb();
    const [inserted] = await db
      .insert(mediaAssets)
      .values({
        userId,
        kind: signature.kind,
        originalFilename: safeFilename,
        mimeType: signature.mimeType,
        storageProvider: storage.name,
        storageKey,
        sizeBytes: input.buffer.byteLength,
        widthPx: dimensions?.widthPx ?? null,
        heightPx: dimensions?.heightPx ?? null,
        durationSeconds: null,
        altText,
      })
      .returning();

    if (!inserted) {
      await storage.deleteObject(storageKey);
      return {
        ok: false,
        status: 500,
        code: "MEDIA_PERSISTENCE_FAILED",
        message: "Unable to save media metadata.",
      };
    }

    return {
      ok: true,
      data: toMediaAssetView(inserted, 0),
    };
  } catch {
    await storage.deleteObject(storageKey).catch(() => undefined);
    return {
      ok: false,
      status: 500,
      code: "MEDIA_PERSISTENCE_FAILED",
      message: "Unable to save media metadata.",
    };
  }
}

export async function listUserMediaAssets(userId: string): Promise<MediaAssetView[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(mediaAssets)
    .where(eq(mediaAssets.userId, userId))
    .orderBy(desc(mediaAssets.createdAt));

  if (rows.length === 0) {
    return [];
  }

  const assetIds = rows.map((r) => r.id);
  const attachmentCounts = await db
    .select({
      mediaAssetId: postMediaAttachments.mediaAssetId,
      count: sql<number>`count(*)::int`,
    })
    .from(postMediaAttachments)
    .where(inArray(postMediaAttachments.mediaAssetId, assetIds))
    .groupBy(postMediaAttachments.mediaAssetId);

  const countMap = new Map<string, number>();
  for (const entry of attachmentCounts) {
    countMap.set(entry.mediaAssetId, Number(entry.count));
  }

  return rows.map((row) => toMediaAssetView(row, countMap.get(row.id) ?? 0));
}

export async function getUserMediaAssetById(
  userId: string,
  mediaId: string,
): Promise<MediaAssetView | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(mediaAssets)
    .where(and(eq(mediaAssets.id, mediaId), eq(mediaAssets.userId, userId)))
    .limit(1);

  if (!row) return null;

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(postMediaAttachments)
    .where(eq(postMediaAttachments.mediaAssetId, row.id));

  return toMediaAssetView(row, Number(countRow?.count ?? 0));
}

export async function getUserMediaBinary(
  userId: string,
  mediaId: string,
  storageProviderOverride?: StorageProvider,
): Promise<
  | {
      ok: true;
      body: Buffer;
      mimeType: string;
      filename: string;
      sizeBytes: number;
    }
  | { ok: false; status: 404; code: string; message: string }
> {
  const db = getDb();
  const [row] = await db
    .select({
      id: mediaAssets.id,
      mimeType: mediaAssets.mimeType,
      originalFilename: mediaAssets.originalFilename,
      storageKey: mediaAssets.storageKey,
    })
    .from(mediaAssets)
    .where(and(eq(mediaAssets.id, mediaId), eq(mediaAssets.userId, userId)))
    .limit(1);

  if (!row) {
    return {
      ok: false,
      status: 404,
      code: "MEDIA_NOT_FOUND",
      message: "Media asset not found.",
    };
  }

  const storage = storageProviderOverride ?? getStorageProvider();
  const stored = await storage.getObject(row.storageKey);
  if (!stored) {
    return {
      ok: false,
      status: 404,
      code: "MEDIA_FILE_MISSING",
      message: "Media file is unavailable in storage.",
    };
  }

  return {
    ok: true,
    body: stored.body,
    mimeType: row.mimeType,
    filename: row.originalFilename,
    sizeBytes: stored.sizeBytes,
  };
}

/**
 * Deletes a media asset strictly owned by userId. Refuses deletion with 409
 * if the asset is currently attached to any draft/post.
 */
export async function deleteUserMediaAsset(
  userId: string,
  mediaId: string,
  storageProviderOverride?: StorageProvider,
): Promise<MediaServiceResult<{ deletedId: string }>> {
  const db = getDb();
  const [row] = await db
    .select({
      id: mediaAssets.id,
      storageKey: mediaAssets.storageKey,
    })
    .from(mediaAssets)
    .where(and(eq(mediaAssets.id, mediaId), eq(mediaAssets.userId, userId)))
    .limit(1);

  if (!row) {
    return {
      ok: false,
      status: 404,
      code: "MEDIA_NOT_FOUND",
      message: "Media asset not found.",
    };
  }

  const [attachmentRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(postMediaAttachments)
    .where(eq(postMediaAttachments.mediaAssetId, row.id));

  const attachedCount = Number(attachmentRow?.count ?? 0);
  if (attachedCount > 0) {
    return {
      ok: false,
      status: 409,
      code: "MEDIA_ATTACHED_TO_DRAFT",
      message: `This file is attached to ${attachedCount} draft${attachedCount === 1 ? "" : "s"}. Remove it from all drafts before deleting.`,
    };
  }

  await db
    .delete(mediaAssets)
    .where(and(eq(mediaAssets.id, row.id), eq(mediaAssets.userId, userId)));

  const storage = storageProviderOverride ?? getStorageProvider();
  await storage.deleteObject(row.storageKey).catch(() => undefined);

  return { ok: true, data: { deletedId: row.id } };
}
