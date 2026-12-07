import "server-only";
import { parseEnv } from "@/lib/env";
import { LocalFilesystemStorageProvider } from "./local-storage";
import type { StorageProvider } from "./provider";

let cachedProvider: StorageProvider | null = null;
let cachedSignature = "";

/**
 * Returns the configured StorageProvider instance.
 * Defaults to LocalFilesystemStorageProvider outside of `public/`.
 */
export function getStorageProvider(): StorageProvider {
  const env = parseEnv();
  const signature = `${env.MEDIA_STORAGE_PROVIDER}:${env.LOCAL_MEDIA_DIR}`;
  if (cachedProvider && cachedSignature === signature) {
    return cachedProvider;
  }

  if (env.MEDIA_STORAGE_PROVIDER === "local") {
    cachedProvider = new LocalFilesystemStorageProvider(env.LOCAL_MEDIA_DIR);
    cachedSignature = signature;
    return cachedProvider;
  }

  throw new Error(
    `Storage provider "${env.MEDIA_STORAGE_PROVIDER}" is not implemented yet. Use MEDIA_STORAGE_PROVIDER="local" for local or persistent-disk hosting.`,
  );
}
