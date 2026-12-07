import { z } from "zod";
import {
  TARGET_PLATFORMS,
  getPlatformById,
  type PlatformId,
} from "@/domain/platforms";

const PLATFORM_IDS = TARGET_PLATFORMS.map((p) => p.id) as [PlatformId, ...PlatformId[]];

export const platformIdSchema = z.enum(PLATFORM_IDS);

export const draftPlatformInputSchema = z.object({
  platform: platformIdSchema,
  captionOverride: z
    .string()
    .max(70_000, "Caption override is too long.")
    .nullable()
    .optional()
    .transform((val) => {
      if (val === undefined || val === null) return null;
      return val.trim().length > 0 ? val : null;
    }),
});

export const saveDraftSchema = z.object({
  title: z
    .string()
    .trim()
    .max(120, "Draft title must be 120 characters or fewer.")
    .nullable()
    .optional()
    .transform((val) => (val && val.length > 0 ? val : null)),
  baseCaption: z
    .string()
    .max(70_000, "Shared caption is too long.")
    .default(""),
  platforms: z
    .array(draftPlatformInputSchema)
    .max(TARGET_PLATFORMS.length)
    .default([])
    .refine(
      (items) => new Set(items.map((i) => i.platform)).size === items.length,
      "Each target platform can only be selected once per draft.",
    ),
  mediaAssetIds: z
    .array(z.string().uuid("Media attachment ID must be a valid UUID."))
    .max(10, "A draft can attach at most 10 media items.")
    .default([])
    .transform((ids) => Array.from(new Set(ids))),
});

export type SaveDraftInput = z.infer<typeof saveDraftSchema>;

export interface ComposerMediaSummary {
  id: string;
  kind: "image" | "video";
  mimeType: string;
  originalFilename: string;
  sizeBytes: number;
  widthPx: number | null;
  heightPx: number | null;
}

export interface ValidationMessage {
  code: string;
  message: string;
  severity: "error" | "warning";
}

export interface PlatformDraftValidation {
  platform: PlatformId;
  platformName: string;
  effectiveCaption: string;
  usesOverride: boolean;
  characterCount: number;
  maxCaptionLength: number;
  blockingErrors: ValidationMessage[];
  warnings: ValidationMessage[];
  isValid: boolean;
}

export interface DraftValidationSummary {
  platforms: PlatformDraftValidation[];
  hasBlockingErrors: boolean;
  totalBlockingErrors: number;
  totalWarnings: number;
}

/**
 * Evaluates a draft's shared caption, per-platform caption overrides, and
 * attached media against Surgeventa's authoritative platform capability registry.
 */
export function validateDraftForPlatforms(input: {
  baseCaption: string;
  platforms: ReadonlyArray<{ platform: PlatformId; captionOverride?: string | null }>;
  media: readonly ComposerMediaSummary[];
}): DraftValidationSummary {
  const images = input.media.filter((m) => m.kind === "image");
  const videos = input.media.filter((m) => m.kind === "video");
  const totalMedia = input.media.length;

  const results: PlatformDraftValidation[] = input.platforms.map((entry) => {
    const capability = getPlatformById(entry.platform);
    const hasOverride =
      typeof entry.captionOverride === "string" && entry.captionOverride.trim().length > 0;
    const effectiveCaption = hasOverride ? entry.captionOverride! : input.baseCaption;
    const characterCount = effectiveCaption.length;

    const blockingErrors: ValidationMessage[] = [];
    const warnings: ValidationMessage[] = [];

    // 1. Caption presence & length checks
    if (effectiveCaption.trim().length === 0 && totalMedia === 0) {
      blockingErrors.push({
        code: "EMPTY_POST",
        message: `${capability.name} posts require a caption or at least one attached media file.`,
        severity: "error",
      });
    }

    if (characterCount > capability.maxCaptionLength) {
      blockingErrors.push({
        code: "CAPTION_TOO_LONG",
        message: `Caption is ${characterCount.toLocaleString("en-US")} characters, exceeding ${capability.name}'s ${capability.maxCaptionLength.toLocaleString("en-US")}-character limit.`,
        severity: "error",
      });
    } else if (
      characterCount > 0 &&
      characterCount >= Math.floor(capability.maxCaptionLength * 0.9)
    ) {
      warnings.push({
        code: "CAPTION_NEAR_LIMIT",
        message: `Caption is near ${capability.name}'s ${capability.maxCaptionLength.toLocaleString("en-US")}-character limit (${characterCount}/${capability.maxCaptionLength}).`,
        severity: "warning",
      });
    }

    // 2. Media type support checks against TARGET_PLATFORMS capability registry
    const supportsTextOnly = capability.supportedMedia.includes("text");
    const supportsImage = capability.supportedMedia.includes("image");
    const supportsVideo = capability.supportedMedia.includes("video");
    const supportsCarousel = capability.supportedMedia.includes("carousel");

    if (!supportsTextOnly && totalMedia === 0) {
      blockingErrors.push({
        code: "MEDIA_REQUIRED",
        message: `${capability.name} does not support text-only posts. Attach ${supportsImage && supportsVideo ? "an image or video" : supportsVideo ? "a video" : "an image"}.`,
        severity: "error",
      });
    }

    if (images.length > 0 && !supportsImage) {
      blockingErrors.push({
        code: "IMAGE_UNSUPPORTED",
        message: `${capability.name} does not support image uploads via its official API.`,
        severity: "error",
      });
    }

    if (videos.length > 0 && !supportsVideo) {
      blockingErrors.push({
        code: "VIDEO_UNSUPPORTED",
        message: `${capability.name} does not support video uploads.`,
        severity: "error",
      });
    }

    if (totalMedia > 1 && !supportsCarousel) {
      if (entry.platform === "youtube" || entry.platform === "pinterest") {
        blockingErrors.push({
          code: "MULTI_MEDIA_UNSUPPORTED",
          message: `${capability.name} supports only 1 media attachment per post (${totalMedia} attached).`,
          severity: "error",
        });
      } else if (videos.length > 1) {
        blockingErrors.push({
          code: "MULTIPLE_VIDEOS_UNSUPPORTED",
          message: `${capability.name} does not support attaching multiple videos in a single post.`,
          severity: "error",
        });
      } else if (images.length > 0 && videos.length > 0) {
        blockingErrors.push({
          code: "MIXED_MEDIA_UNSUPPORTED",
          message: `${capability.name} does not support mixing images and videos in a single post.`,
          severity: "error",
        });
      } else {
        warnings.push({
          code: "MULTI_MEDIA_CHECK",
          message: `Multiple images attached (${totalMedia}). Confirm destination layout before publishing.`,
          severity: "warning",
        });
      }
    }

    if (totalMedia > 1 && supportsCarousel && images.length > 0 && videos.length > 0) {
      warnings.push({
        code: "MIXED_CAROUSEL",
        message: `Mixed image + video carousels on ${capability.name} may have stricter encoding requirements.`,
        severity: "warning",
      });
    }

    // 3. Honest zero-spend & account eligibility warnings (non-blocking)
    if (capability.publishingMode === "assisted_manual") {
      warnings.push({
        code: "ASSISTED_HANDOFF_MODE",
        message: `${capability.name} uses an Assisted Publishing handoff under Surgeventa's zero-spend policy (no paid API required).`,
        severity: "warning",
      });
    }

    if (!capability.personalAccountSupported) {
      warnings.push({
        code: "BUSINESS_OR_PAGE_REQUIRED",
        message: `${capability.name} requires a ${entry.platform === "facebook" ? "Facebook Page" : "Business or Creator account"} when connecting in Milestone 4.`,
        severity: "warning",
      });
    }

    return {
      platform: entry.platform,
      platformName: capability.name,
      effectiveCaption,
      usesOverride: hasOverride,
      characterCount,
      maxCaptionLength: capability.maxCaptionLength,
      blockingErrors,
      warnings,
      isValid: blockingErrors.length === 0,
    };
  });

  const totalBlockingErrors = results.reduce((sum, r) => sum + r.blockingErrors.length, 0);
  const totalWarnings = results.reduce((sum, r) => sum + r.warnings.length, 0);

  return {
    platforms: results,
    hasBlockingErrors: totalBlockingErrors > 0,
    totalBlockingErrors,
    totalWarnings,
  };
}
