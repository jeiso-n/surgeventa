import "server-only";
import { mkdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type {
  PutObjectInput,
  PutObjectResult,
  StorageProvider,
  StoredObject,
} from "./provider";

/**
 * Secure local filesystem StorageProvider for local development and
 * persistent-disk self-hosting.
 *
 * IMPORTANT DEPLOYMENT LIMITATION:
 * Local filesystem storage is NOT durable on ephemeral serverless platforms
 * (such as Vercel Serverless Functions) where container filesystems reset
 * across deployments or cold starts. Swap in an S3-compatible or hard-capped
 * cloud object StorageProvider before deploying to ephemeral serverless hosts.
 */
export class LocalFilesystemStorageProvider implements StorageProvider {
  readonly name = "local";
  private readonly rootDir: string;

  constructor(baseDir: string) {
    this.rootDir = path.resolve(baseDir);
  }

  private resolveSafePath(storageKey: string): string {
    if (!storageKey || storageKey.includes("\0") || path.isAbsolute(storageKey)) {
      throw new Error("Invalid storage key.");
    }
    const normalized = path.normalize(storageKey).replace(/^([/\\])+/, "");
    const resolved = path.resolve(this.rootDir, normalized);
    const relative = path.relative(this.rootDir, resolved);

    if (relative.startsWith("..") || path.isAbsolute(relative)) {
      throw new Error("Storage key resolves outside configured storage root.");
    }
    return resolved;
  }

  async putObject(input: PutObjectInput): Promise<PutObjectResult> {
    const filePath = this.resolveSafePath(input.key);
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, input.body);
    return {
      key: input.key,
      sizeBytes: input.body.byteLength,
    };
  }

  async getObject(key: string): Promise<StoredObject | null> {
    const filePath = this.resolveSafePath(key);
    try {
      const body = await readFile(filePath);
      return { body, sizeBytes: body.byteLength };
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
        return null;
      }
      throw err;
    }
  }

  async deleteObject(key: string): Promise<boolean> {
    const filePath = this.resolveSafePath(key);
    try {
      await unlink(filePath);
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
        return false;
      }
      throw err;
    }
  }

  async exists(key: string): Promise<boolean> {
    const filePath = this.resolveSafePath(key);
    try {
      const info = await stat(filePath);
      return info.isFile();
    } catch {
      return false;
    }
  }
}
