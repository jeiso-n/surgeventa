import { describe, expect, it } from "vitest";
import {
  validateDraftForPlatforms,
  type ComposerMediaSummary,
} from "@/domain/composer";

const sampleImage: ComposerMediaSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  kind: "image",
  mimeType: "image/png",
  originalFilename: "launch.png",
  sizeBytes: 24_000,
  widthPx: 1200,
  heightPx: 630,
};

const sampleVideo: ComposerMediaSummary = {
  id: "22222222-2222-4222-8222-222222222222",
  kind: "video",
  mimeType: "video/mp4",
  originalFilename: "demo.mp4",
  sizeBytes: 512_000,
  widthPx: null,
  heightPx: null,
};

describe("composer platform validation engine", () => {
  it("applies caption overrides per platform and flags over-limit captions", () => {
    const result = validateDraftForPlatforms({
      baseCaption: "A".repeat(320),
      platforms: [
        { platform: "x", captionOverride: null },
        { platform: "linkedin", captionOverride: "Short LinkedIn update." },
      ],
      media: [],
    });

    const xResult = result.platforms.find((p) => p.platform === "x")!;
    const liResult = result.platforms.find((p) => p.platform === "linkedin")!;

    expect(xResult.isValid).toBe(false);
    expect(xResult.blockingErrors.some((e) => e.code === "CAPTION_TOO_LONG")).toBe(true);
    expect(xResult.warnings.some((w) => w.code === "ASSISTED_HANDOFF_MODE")).toBe(true);

    expect(liResult.isValid).toBe(true);
    expect(liResult.usesOverride).toBe(true);
    expect(liResult.effectiveCaption).toBe("Short LinkedIn update.");
  });

  it("blocks unsupported media combinations against TARGET_PLATFORMS capabilities", () => {
    const result = validateDraftForPlatforms({
      baseCaption: "Product showcase",
      platforms: [
        { platform: "youtube" },
        { platform: "instagram" },
        { platform: "pinterest" },
      ],
      media: [sampleImage],
    });

    const yt = result.platforms.find((p) => p.platform === "youtube")!;
    const ig = result.platforms.find((p) => p.platform === "instagram")!;
    const pin = result.platforms.find((p) => p.platform === "pinterest")!;

    expect(yt.isValid).toBe(false);
    expect(yt.blockingErrors.some((e) => e.code === "IMAGE_UNSUPPORTED")).toBe(true);
    expect(ig.isValid).toBe(true);
    expect(pin.isValid).toBe(true);
  });

  it("requires media on Instagram and Pinterest and blocks multi-media on single-media platforms", () => {
    const textOnly = validateDraftForPlatforms({
      baseCaption: "Text only post",
      platforms: [{ platform: "instagram" }, { platform: "pinterest" }, { platform: "threads" }],
      media: [],
    });

    expect(
      textOnly.platforms.find((p) => p.platform === "instagram")?.blockingErrors.some((e) => e.code === "MEDIA_REQUIRED"),
    ).toBe(true);
    expect(
      textOnly.platforms.find((p) => p.platform === "pinterest")?.blockingErrors.some((e) => e.code === "MEDIA_REQUIRED"),
    ).toBe(true);
    expect(textOnly.platforms.find((p) => p.platform === "threads")?.isValid).toBe(true);

    const multiMedia = validateDraftForPlatforms({
      baseCaption: "Two attachments",
      platforms: [{ platform: "pinterest" }, { platform: "linkedin" }],
      media: [sampleImage, sampleVideo],
    });

    expect(
      multiMedia.platforms.find((p) => p.platform === "pinterest")?.blockingErrors.some((e) => e.code === "MULTI_MEDIA_UNSUPPORTED"),
    ).toBe(true);
    expect(
      multiMedia.platforms.find((p) => p.platform === "linkedin")?.blockingErrors.some((e) => e.code === "MIXED_MEDIA_UNSUPPORTED"),
    ).toBe(true);
  });
});
