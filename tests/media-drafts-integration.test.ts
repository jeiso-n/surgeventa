import dotenv from "dotenv";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getEnvironmentReadiness } from "@/lib/env";
import { getAuth } from "@/server/auth";
import { getDb } from "@/server/db";
import { users } from "@/server/db/schema";
import {
  createUserDraft,
  deleteUserDraft,
  getUserDraftById,
  listUserDrafts,
  updateUserDraft,
} from "@/server/services/draft-service";
import {
  deleteUserMediaAsset,
  getUserMediaBinary,
  listUserMediaAssets,
  uploadMediaAsset,
} from "@/server/services/media-service";
import { LocalFilesystemStorageProvider } from "@/server/storage/local-storage";

dotenv.config({ path: ".env.local" });

const dbReady = getEnvironmentReadiness().databaseConfigured;

// Valid 1x1 PNG binary
const VALID_1X1_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7+8l8AAAAASUVORK5CYII=",
  "base64",
);

describe.skipIf(!dbReady)("Media Library & Composer Drafts integration (Neon PostgreSQL)", () => {
  const suffix = randomUUID().slice(0, 8);
  const createdUserIds: string[] = [];
  let tempStorageDir = "";
  let storage!: LocalFilesystemStorageProvider;

  let userAId = "";
  let userBId = "";
  let assetAId = "";
  let draftAId = "";

  beforeAll(async () => {
    tempStorageDir = await mkdtemp(path.join(os.tmpdir(), "surgeventa-m3-int-"));
    storage = new LocalFilesystemStorageProvider(tempStorageDir);

    const auth = getAuth();
    const resA = await auth.api.signUpEmail({
      body: {
        name: "M3 User A",
        email: `vitest-m3-a-${suffix}@test.surgeventa.invalid`,
        password: "StrongPassword!2026A",
      },
    });
    userAId = resA.user.id;
    createdUserIds.push(userAId);

    const resB = await auth.api.signUpEmail({
      body: {
        name: "M3 User B",
        email: `vitest-m3-b-${suffix}@test.surgeventa.invalid`,
        password: "StrongPassword!2026B",
      },
    });
    userBId = resB.user.id;
    createdUserIds.push(userBId);
  });

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await getDb().delete(users).where(inArray(users.id, createdUserIds));
    }
    if (tempStorageDir) {
      await rm(tempStorageDir, { recursive: true, force: true });
    }
  });

  it("rejects invalid file signatures and oversized uploads", async () => {
    const spoofed = await uploadMediaAsset(userAId, {
      filename: "fake.png",
      buffer: Buffer.from("not-a-real-png-file", "utf8"),
      storageProviderOverride: storage,
    });
    expect(spoofed.ok).toBe(false);
    if (!spoofed.ok) {
      expect(spoofed.status).toBe(400);
      expect(spoofed.code).toBe("UNSUPPORTED_MEDIA_SIGNATURE");
    }

    const oversized = await uploadMediaAsset(userAId, {
      filename: "huge.png",
      buffer: Buffer.concat([VALID_1X1_PNG, Buffer.alloc(2 * 1024 * 1024)]),
      maxUploadMbOverride: 1,
      storageProviderOverride: storage,
    });
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) {
      expect(oversized.status).toBe(413);
      expect(oversized.code).toBe("FILE_TOO_LARGE");
    }
  });

  it("uploads a valid PNG, extracts dimensions, and persists metadata in Neon", async () => {
    const uploaded = await uploadMediaAsset(userAId, {
      filename: "hero-banner.png",
      buffer: VALID_1X1_PNG,
      altText: "Product launch banner",
      storageProviderOverride: storage,
    });

    expect(uploaded.ok).toBe(true);
    if (!uploaded.ok) return;

    assetAId = uploaded.data.id;
    expect(uploaded.data.kind).toBe("image");
    expect(uploaded.data.mimeType).toBe("image/png");
    expect(uploaded.data.widthPx).toBe(1);
    expect(uploaded.data.heightPx).toBe(1);
    expect(uploaded.data.altText).toBe("Product launch banner");

    const listed = await listUserMediaAssets(userAId);
    expect(listed.some((a) => a.id === assetAId)).toBe(true);

    const binary = await getUserMediaBinary(userAId, assetAId, storage);
    expect(binary.ok).toBe(true);
    if (binary.ok) {
      expect(binary.body.equals(VALID_1X1_PNG)).toBe(true);
    }
  });

  it("creates, edits, and restores drafts with platform overrides and media attachments", async () => {
    const created = await createUserDraft(userAId, {
      title: "Launch Announcement",
      baseCaption: "Introducing Surgeventa Milestone 3!",
      platforms: [
        { platform: "linkedin", captionOverride: null },
        { platform: "x", captionOverride: "Surgeventa M3 is live! #buildinpublic" },
      ],
      mediaAssetIds: [assetAId],
    });

    expect(created.ok).toBe(true);
    if (!created.ok) return;

    draftAId = created.data.id;
    expect(created.data.platforms).toHaveLength(2);
    expect(created.data.media).toHaveLength(1);
    expect(created.data.media[0]?.id).toBe(assetAId);
    expect(created.data.validation.hasBlockingErrors).toBe(false);

    const updated = await updateUserDraft(userAId, draftAId, {
      title: "Launch Announcement v2",
      baseCaption: "Updated shared caption for Surgeventa.",
      platforms: [
        { platform: "linkedin", captionOverride: "Custom LinkedIn copy" },
        { platform: "instagram", captionOverride: null },
      ],
      mediaAssetIds: [assetAId],
    });

    expect(updated.ok).toBe(true);
    if (!updated.ok) return;

    expect(updated.data.title).toBe("Launch Announcement v2");
    expect(updated.data.platforms.map((p) => p.platform).sort()).toEqual([
      "instagram",
      "linkedin",
    ]);

    const restored = await getUserDraftById(userAId, draftAId);
    expect(restored?.title).toBe("Launch Announcement v2");
    expect(restored?.media[0]?.id).toBe(assetAId);
  });

  it("blocks unsafe deletion of media attached to an existing draft", async () => {
    const blockedDelete = await deleteUserMediaAsset(userAId, assetAId, storage);
    expect(blockedDelete.ok).toBe(false);
    if (!blockedDelete.ok) {
      expect(blockedDelete.status).toBe(409);
      expect(blockedDelete.code).toBe("MEDIA_ATTACHED_TO_DRAFT");
    }
  });

  it("enforces strict cross-user isolation for media and drafts", async () => {
    const mediaB = await listUserMediaAssets(userBId);
    expect(mediaB.some((a) => a.id === assetAId)).toBe(false);

    const crossFile = await getUserMediaBinary(userBId, assetAId, storage);
    expect(crossFile.ok).toBe(false);
    if (!crossFile.ok) {
      expect(crossFile.status).toBe(404);
    }

    const crossAttach = await createUserDraft(userBId, {
      title: "Unauthorized attach",
      baseCaption: "Attempt to attach User A media",
      platforms: [{ platform: "linkedin", captionOverride: null }],
      mediaAssetIds: [assetAId],
    });
    expect(crossAttach.ok).toBe(false);
    if (!crossAttach.ok) {
      expect(crossAttach.status).toBe(400);
      expect(crossAttach.code).toBe("INVALID_MEDIA_ATTACHMENT");
    }

    expect(await getUserDraftById(userBId, draftAId)).toBeNull();
    const crossDeleteDraft = await deleteUserDraft(userBId, draftAId);
    expect(crossDeleteDraft.ok).toBe(false);
    if (!crossDeleteDraft.ok) {
      expect(crossDeleteDraft.status).toBe(404);
    }
  });

  it("deletes draft cleanly and then permits media deletion", async () => {
    const deletedDraft = await deleteUserDraft(userAId, draftAId);
    expect(deletedDraft.ok).toBe(true);

    const remainingDrafts = await listUserDrafts(userAId);
    expect(remainingDrafts.some((d) => d.id === draftAId)).toBe(false);

    const deletedMedia = await deleteUserMediaAsset(userAId, assetAId, storage);
    expect(deletedMedia.ok).toBe(true);

    const afterDeleteBinary = await getUserMediaBinary(userAId, assetAId, storage);
    expect(afterDeleteBinary.ok).toBe(false);
  });
});
