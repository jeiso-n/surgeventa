import "server-only";
import { randomUUID } from "node:crypto";

export interface PutObjectInput {
  key: string;
  body: Buffer;
  contentType: string;
}

export interface PutObjectResult {
  key: string;
  sizeBytes: number;
}

export interface StoredObject {
  body: Buffer;
  sizeBytes: number;
}

/**
 * Pluggable storage abstraction keeping media binary persistence decoupled
 * from business logic and PostgreSQL metadata.
 */
export interface StorageProvider {
  readonly name: string;
  putObject(input: PutObjectInput): Promise<PutObjectResult>;
  getObject(key: string): Promise<StoredObject | null>;
  deleteObject(key: string): Promise<boolean>;
  exists(key: string): Promise<boolean>;
}

/**
 * Generates an opaque, non-guessable storage key scoped under the user's UUID.
 * Never derives paths from untrusted user-supplied filenames.
 */
export function generateStorageKey(userId: string, extension: string): string {
  const safeUser = userId.replace(/[^a-zA-Z0-9-]/g, "");
  const safeExt = extension.replace(/[^a-zA-Z0-9]/g, "").toLowerCase() || "bin";
  return `users/${safeUser}/${randomUUID()}.${safeExt}`;
}
