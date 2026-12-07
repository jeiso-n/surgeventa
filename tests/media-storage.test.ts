import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  detectMediaSignature,
  extractImageDimensions,
  sanitizeOriginalFilename,
} from "@/domain/media";
import { LocalFilesystemStorageProvider } from "@/server/storage/local-storage";
import { generateStorageKey } from "@/server/storage/provider";

// Minimal valid 2x3 PNG header (8-byte signature + IHDR chunk)
function makePngBytes(width: number, height: number): Buffer {
  const buf = Buffer.alloc(24);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

function makeGifBytes(width: number, height: number): Buffer {
  const buf = Buffer.alloc(14);
  buf.write("GIF89a", 0, "ascii");
  buf.writeUInt16LE(width, 6);
  buf.writeUInt16LE(height, 8);
  return buf;
}

function makeMp4Header(brand = "isom"): Buffer {
  const buf = Buffer.alloc(16);
  buf.writeUInt32BE(16, 0);
  buf.write("ftyp", 4, "ascii");
  buf.write(brand, 8, "ascii");
  return buf;
}

describe("media signature detection and dimension extraction", () => {
  it("detects valid image and video magic bytes accurately", () => {
    expect(detectMediaSignature(makePngBytes(1200, 630))).toEqual({
      kind: "image",
      mimeType: "image/png",
      extension: "png",
    });

    expect(detectMediaSignature(makeGifBytes(320, 240))).toEqual({
      kind: "image",
      mimeType: "image/gif",
      extension: "gif",
    });

    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
    expect(detectMediaSignature(jpeg)?.mimeType).toBe("image/jpeg");

    const webp = Buffer.alloc(16);
    webp.write("RIFF", 0, "ascii");
    webp.write("WEBP", 8, "ascii");
    expect(detectMediaSignature(webp)?.mimeType).toBe("image/webp");

    expect(detectMediaSignature(makeMp4Header("isom"))).toEqual({
      kind: "video",
      mimeType: "video/mp4",
      extension: "mp4",
    });

    expect(detectMediaSignature(makeMp4Header("qt  "))).toEqual({
      kind: "video",
      mimeType: "video/quicktime",
      extension: "mov",
    });

    const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81]);
    expect(detectMediaSignature(webm)?.mimeType).toBe("video/webm");
  });

  it("rejects spoofed or unsupported file contents", () => {
    const htmlSpoof = Buffer.from("<html><script>alert(1)</script></html>", "utf8");
    const svgSpoof = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>", "utf8");
    const tiny = Buffer.from([0x89, 0x50, 0x4e]);

    expect(detectMediaSignature(htmlSpoof)).toBeNull();
    expect(detectMediaSignature(svgSpoof)).toBeNull();
    expect(detectMediaSignature(tiny)).toBeNull();
  });

  it("extracts PNG and GIF dimensions and sanitizes filenames", () => {
    expect(extractImageDimensions(makePngBytes(1080, 1350), "image/png")).toEqual({
      widthPx: 1080,
      heightPx: 1350,
    });
    expect(extractImageDimensions(makeGifBytes(640, 480), "image/gif")).toEqual({
      widthPx: 640,
      heightPx: 480,
    });
    expect(sanitizeOriginalFilename("../../evil<script>.png")).toBe("evil_script_.png");
  });
});

describe("LocalFilesystemStorageProvider", () => {
  let tempDir = "";

  afterAll(async () => {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("stores, reads, checks existence, deletes objects, and blocks path traversal", async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "surgeventa-storage-test-"));
    const provider = new LocalFilesystemStorageProvider(tempDir);

    const key = generateStorageKey("user-123", "png");
    expect(key).toMatch(/^users\/user-123\/[0-9a-f-]+\.png$/);

    const payload = makePngBytes(100, 100);
    const putRes = await provider.putObject({
      key,
      body: payload,
      contentType: "image/png",
    });
    expect(putRes.sizeBytes).toBe(payload.byteLength);
    expect(await provider.exists(key)).toBe(true);

    const fetched = await provider.getObject(key);
    expect(fetched).not.toBeNull();
    expect(fetched?.body.equals(payload)).toBe(true);

    expect(await provider.deleteObject(key)).toBe(true);
    expect(await provider.exists(key)).toBe(false);
    expect(await provider.getObject(key)).toBeNull();

    // Path traversal must be rejected
    await expect(provider.getObject("../outside.txt")).rejects.toThrow(/outside/i);
    await expect(provider.getObject("/etc/passwd")).rejects.toThrow(/invalid storage key/i);
  });
});
