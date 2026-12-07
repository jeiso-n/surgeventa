import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import {
  validateDraftForPlatforms,
  type ComposerMediaSummary,
  type DraftValidationSummary,
  type SaveDraftInput,
} from "@/domain/composer";
import type { PlatformId } from "@/domain/platforms";
import { getDb } from "@/server/db";
import {
  mediaAssets,
  postMediaAttachments,
  postPlatformDrafts,
  posts,
} from "@/server/db/schema";

export interface DraftPlatformView {
  platform: PlatformId;
  captionOverride: string | null;
}

export interface DraftMediaAttachmentView extends ComposerMediaSummary {
  sortOrder: number;
  fileUrl: string;
  altText: string | null;
}

export interface DraftView {
  id: string;
  title: string | null;
  baseCaption: string;
  status: string;
  platforms: DraftPlatformView[];
  media: DraftMediaAttachmentView[];
  validation: DraftValidationSummary;
  createdAt: string;
  updatedAt: string;
}

export type DraftServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: 400 | 404; code: string; message: string };

async function hydrateDrafts(
  postRows: Array<{
    id: string;
    title: string | null;
    baseCaption: string;
    status: string;
    createdAt: Date;
    updatedAt: Date;
  }>,
): Promise<DraftView[]> {
  if (postRows.length === 0) return [];

  const db = getDb();
  const postIds = postRows.map((p) => p.id);

  // Sequential reads reuse the single warm pooled connection cleanly.
  const platformRows = await db
    .select({
      postId: postPlatformDrafts.postId,
      platform: postPlatformDrafts.platform,
      captionOverride: postPlatformDrafts.captionOverride,
    })
    .from(postPlatformDrafts)
    .where(inArray(postPlatformDrafts.postId, postIds))
    .orderBy(asc(postPlatformDrafts.createdAt));

  const mediaRows = await db
    .select({
      postId: postMediaAttachments.postId,
      sortOrder: postMediaAttachments.sortOrder,
      id: mediaAssets.id,
      kind: mediaAssets.kind,
      mimeType: mediaAssets.mimeType,
      originalFilename: mediaAssets.originalFilename,
      sizeBytes: mediaAssets.sizeBytes,
      widthPx: mediaAssets.widthPx,
      heightPx: mediaAssets.heightPx,
      altText: mediaAssets.altText,
    })
    .from(postMediaAttachments)
    .innerJoin(mediaAssets, eq(postMediaAttachments.mediaAssetId, mediaAssets.id))
    .where(inArray(postMediaAttachments.postId, postIds))
    .orderBy(asc(postMediaAttachments.sortOrder));

  const platformsByPost = new Map<string, DraftPlatformView[]>();
  for (const row of platformRows) {
    const list = platformsByPost.get(row.postId) ?? [];
    list.push({
      platform: row.platform,
      captionOverride: row.captionOverride,
    });
    platformsByPost.set(row.postId, list);
  }

  const mediaByPost = new Map<string, DraftMediaAttachmentView[]>();
  for (const row of mediaRows) {
    const list = mediaByPost.get(row.postId) ?? [];
    list.push({
      id: row.id,
      kind: row.kind,
      mimeType: row.mimeType,
      originalFilename: row.originalFilename,
      sizeBytes: Number(row.sizeBytes),
      widthPx: row.widthPx,
      heightPx: row.heightPx,
      altText: row.altText,
      sortOrder: row.sortOrder,
      fileUrl: `/api/v1/media/${row.id}/file`,
    });
    mediaByPost.set(row.postId, list);
  }

  return postRows.map((post) => {
    const platforms = platformsByPost.get(post.id) ?? [];
    const media = mediaByPost.get(post.id) ?? [];
    const validation = validateDraftForPlatforms({
      baseCaption: post.baseCaption,
      platforms,
      media,
    });

    return {
      id: post.id,
      title: post.title,
      baseCaption: post.baseCaption,
      status: post.status,
      platforms,
      media,
      validation,
      createdAt: post.createdAt.toISOString(),
      updatedAt: post.updatedAt.toISOString(),
    };
  });
}

async function verifyUserOwnsAllMedia(
  userId: string,
  mediaAssetIds: string[],
): Promise<boolean> {
  if (mediaAssetIds.length === 0) return true;
  const db = getDb();
  const owned = await db
    .select({ id: mediaAssets.id })
    .from(mediaAssets)
    .where(and(eq(mediaAssets.userId, userId), inArray(mediaAssets.id, mediaAssetIds)));
  return owned.length === mediaAssetIds.length;
}

export async function listUserDrafts(userId: string): Promise<DraftView[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: posts.id,
      title: posts.title,
      baseCaption: posts.baseCaption,
      status: posts.status,
      createdAt: posts.createdAt,
      updatedAt: posts.updatedAt,
    })
    .from(posts)
    .where(and(eq(posts.userId, userId), eq(posts.status, "draft")))
    .orderBy(desc(posts.updatedAt));

  return hydrateDrafts(rows);
}

export async function getUserDraftById(
  userId: string,
  draftId: string,
): Promise<DraftView | null> {
  const db = getDb();
  const rows = await db
    .select({
      id: posts.id,
      title: posts.title,
      baseCaption: posts.baseCaption,
      status: posts.status,
      createdAt: posts.createdAt,
      updatedAt: posts.updatedAt,
    })
    .from(posts)
    .where(and(eq(posts.id, draftId), eq(posts.userId, userId)))
    .limit(1);

  if (rows.length === 0) return null;
  const hydrated = await hydrateDrafts(rows);
  return hydrated[0] ?? null;
}

export async function createUserDraft(
  userId: string,
  input: SaveDraftInput,
): Promise<DraftServiceResult<DraftView>> {
  const ownsMedia = await verifyUserOwnsAllMedia(userId, input.mediaAssetIds);
  if (!ownsMedia) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_MEDIA_ATTACHMENT",
      message: "One or more attached media assets were not found in your library.",
    };
  }

  const db = getDb();
  const createdPost = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(posts)
      .values({
        userId,
        title: input.title ?? null,
        baseCaption: input.baseCaption,
        status: "draft",
      })
      .returning();

    if (input.platforms.length > 0) {
      await tx.insert(postPlatformDrafts).values(
        input.platforms.map((entry) => ({
          postId: inserted.id,
          platform: entry.platform,
          captionOverride: entry.captionOverride ?? null,
        })),
      );
    }

    if (input.mediaAssetIds.length > 0) {
      await tx.insert(postMediaAttachments).values(
        input.mediaAssetIds.map((mediaAssetId, index) => ({
          postId: inserted.id,
          mediaAssetId,
          sortOrder: index,
        })),
      );
    }

    return inserted;
  });

  const hydrated = await getUserDraftById(userId, createdPost.id);
  if (!hydrated) {
    return {
      ok: false,
      status: 404,
      code: "DRAFT_NOT_FOUND",
      message: "Draft could not be loaded after saving.",
    };
  }

  return { ok: true, data: hydrated };
}

export async function updateUserDraft(
  userId: string,
  draftId: string,
  input: SaveDraftInput,
): Promise<DraftServiceResult<DraftView>> {
  const db = getDb();
  const [existing] = await db
    .select({ id: posts.id })
    .from(posts)
    .where(and(eq(posts.id, draftId), eq(posts.userId, userId)))
    .limit(1);

  if (!existing) {
    return {
      ok: false,
      status: 404,
      code: "DRAFT_NOT_FOUND",
      message: "Draft not found.",
    };
  }

  const ownsMedia = await verifyUserOwnsAllMedia(userId, input.mediaAssetIds);
  if (!ownsMedia) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_MEDIA_ATTACHMENT",
      message: "One or more attached media assets were not found in your library.",
    };
  }

  await db.transaction(async (tx) => {
    await tx
      .update(posts)
      .set({
        title: input.title ?? null,
        baseCaption: input.baseCaption,
        updatedAt: new Date(),
      })
      .where(and(eq(posts.id, draftId), eq(posts.userId, userId)));

    await tx.delete(postPlatformDrafts).where(eq(postPlatformDrafts.postId, draftId));
    if (input.platforms.length > 0) {
      await tx.insert(postPlatformDrafts).values(
        input.platforms.map((entry) => ({
          postId: draftId,
          platform: entry.platform,
          captionOverride: entry.captionOverride ?? null,
        })),
      );
    }

    await tx.delete(postMediaAttachments).where(eq(postMediaAttachments.postId, draftId));
    if (input.mediaAssetIds.length > 0) {
      await tx.insert(postMediaAttachments).values(
        input.mediaAssetIds.map((mediaAssetId, index) => ({
          postId: draftId,
          mediaAssetId,
          sortOrder: index,
        })),
      );
    }
  });

  const hydrated = await getUserDraftById(userId, draftId);
  if (!hydrated) {
    return {
      ok: false,
      status: 404,
      code: "DRAFT_NOT_FOUND",
      message: "Draft not found.",
    };
  }

  return { ok: true, data: hydrated };
}

export async function deleteUserDraft(
  userId: string,
  draftId: string,
): Promise<DraftServiceResult<{ deletedId: string }>> {
  const db = getDb();
  const deleted = await db
    .delete(posts)
    .where(and(eq(posts.id, draftId), eq(posts.userId, userId)))
    .returning({ id: posts.id });

  if (deleted.length === 0) {
    return {
      ok: false,
      status: 404,
      code: "DRAFT_NOT_FOUND",
      message: "Draft not found.",
    };
  }

  return { ok: true, data: { deletedId: draftId } };
}
