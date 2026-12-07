export type SupportedMediaKind = "image" | "video";

export interface DetectedMediaSignature {
  kind: SupportedMediaKind;
  mimeType: string;
  extension: string;
}

export interface ImageDimensions {
  widthPx: number;
  heightPx: number;
}

export const SUPPORTED_MEDIA_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/quicktime",
  "video/webm",
] as const;

export const SUPPORTED_MEDIA_ACCEPT =
  "image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm";

const MP4_BRANDS = new Set([
  "isom",
  "iso2",
  "iso5",
  "iso6",
  "mp41",
  "mp42",
  "avc1",
  "M4V ",
  "M4A ",
  "MSNV",
  "mp71",
]);

/**
 * Inspects actual leading file bytes (magic numbers) to identify supported
 * image and video formats. Never trusts browser-supplied MIME types or file extensions.
 */
export function detectMediaSignature(bytes: Uint8Array): DetectedMediaSignature | null {
  if (bytes.length < 12) {
    return null;
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { kind: "image", mimeType: "image/png", extension: "png" };
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { kind: "image", mimeType: "image/jpeg", extension: "jpg" };
  }

  // GIF: GIF87a or GIF89a
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return { kind: "image", mimeType: "image/gif", extension: "gif" };
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { kind: "image", mimeType: "image/webp", extension: "webp" };
  }

  // ISO Base Media File Format (MP4 / QuickTime MOV): "ftyp" at offset 4..7
  if (
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (brand === "qt  ") {
      return { kind: "video", mimeType: "video/quicktime", extension: "mov" };
    }
    if (MP4_BRANDS.has(brand)) {
      return { kind: "video", mimeType: "video/mp4", extension: "mp4" };
    }
  }

  // WebM (EBML header): 1A 45 DF A3
  if (
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    return { kind: "video", mimeType: "video/webm", extension: "webm" };
  }

  return null;
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readUint16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

function extractJpegDimensions(bytes: Uint8Array): ImageDimensions | null {
  let offset = 2;
  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1];
    offset += 2;

    // Standalone markers without length
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    if (offset + 2 > bytes.length) break;
    const segmentLength = readUint16BE(bytes, offset);
    if (segmentLength < 2 || offset + segmentLength > bytes.length) break;

    // SOF0, SOF1, SOF2 (Baseline, Extended, Progressive DCT)
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (offset + 7 <= bytes.length) {
        const heightPx = readUint16BE(bytes, offset + 3);
        const widthPx = readUint16BE(bytes, offset + 5);
        if (widthPx > 0 && heightPx > 0) {
          return { widthPx, heightPx };
        }
      }
      return null;
    }

    offset += segmentLength;
  }
  return null;
}

function extractWebpDimensions(bytes: Uint8Array): ImageDimensions | null {
  if (bytes.length < 30) return null;
  const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);

  if (chunk === "VP8X") {
    const widthMinusOne = bytes[24] | (bytes[25] << 8) | (bytes[26] << 16);
    const heightMinusOne = bytes[27] | (bytes[28] << 8) | (bytes[29] << 16);
    return { widthPx: widthMinusOne + 1, heightPx: heightMinusOne + 1 };
  }

  if (chunk === "VP8 " && bytes.length >= 30 && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
    const widthPx = readUint16LE(bytes, 26) & 0x3fff;
    const heightPx = readUint16LE(bytes, 28) & 0x3fff;
    if (widthPx > 0 && heightPx > 0) {
      return { widthPx, heightPx };
    }
  }

  if (chunk === "VP8L" && bytes.length >= 25 && bytes[20] === 0x2f) {
    const b1 = bytes[21];
    const b2 = bytes[22];
    const b3 = bytes[23];
    const b4 = bytes[24];
    const widthPx = 1 + (((b2 & 0x3f) << 8) | b1);
    const heightPx = 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6));
    if (widthPx > 0 && heightPx > 0) {
      return { widthPx, heightPx };
    }
  }

  return null;
}

/**
 * Extracts pixel dimensions from PNG, GIF, JPEG, and WebP buffers without
 * external native dependencies. Returns null for videos or unreadable headers.
 */
export function extractImageDimensions(
  bytes: Uint8Array,
  mimeType: string,
): ImageDimensions | null {
  if (mimeType === "image/png" && bytes.length >= 24) {
    const widthPx = readUint32BE(bytes, 16);
    const heightPx = readUint32BE(bytes, 20);
    return widthPx > 0 && heightPx > 0 ? { widthPx, heightPx } : null;
  }

  if (mimeType === "image/gif" && bytes.length >= 10) {
    const widthPx = readUint16LE(bytes, 6);
    const heightPx = readUint16LE(bytes, 8);
    return widthPx > 0 && heightPx > 0 ? { widthPx, heightPx } : null;
  }

  if (mimeType === "image/jpeg") {
    return extractJpegDimensions(bytes);
  }

  if (mimeType === "image/webp") {
    return extractWebpDimensions(bytes);
  }

  return null;
}

/**
 * Produces a safe display filename stripped of directory traversal or control characters.
 */
export function sanitizeOriginalFilename(rawName: string): string {
  const base = rawName.split(/[\\/]/).pop() ?? "upload";
  const cleaned = base.replace(/[^\w.\- ()]/g, "_").trim();
  if (!cleaned) return "upload";
  return cleaned.slice(0, 140);
}

export function getMaxUploadBytes(maxUploadMb: number): number {
  return Math.max(1, maxUploadMb) * 1024 * 1024;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
