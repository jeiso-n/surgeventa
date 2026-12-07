import dotenv from "dotenv";
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { Pool } from "pg";

dotenv.config({ path: ".env.local" });

const runId = randomUUID().slice(0, 8);
const userAEmail = `e2e-m3-a-${runId}@test.surgeventa.invalid`;
const userAPassword = "E2EPassword!M3A";
const userBEmail = `e2e-m3-b-${runId}@test.surgeventa.invalid`;
const userBPassword = "E2EPassword!M3B";

const VALID_1X1_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7+8l8AAAAASUVORK5CYII=",
  "base64",
);

test.afterAll(async () => {
  if (!process.env.DATABASE_URL) return;
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await pool.query("DELETE FROM users WHERE email LIKE '%@test.surgeventa.invalid'");
  } finally {
    await pool.end();
  }
});

test.describe("Milestone 3: Media Library & Unified Content Composer E2E", () => {
  test("blocks unauthenticated access to /composer, /media, and v1 media/draft APIs", async ({
    page,
    request,
  }) => {
    await page.goto("/composer");
    await expect(page).toHaveURL(/\/login\?reason=auth_required/);

    await page.goto("/media");
    await expect(page).toHaveURL(/\/login\?reason=auth_required/);

    expect((await request.get("/api/v1/media")).status()).toBe(401);
    expect((await request.get("/api/v1/drafts")).status()).toBe(401);
  });

  test("uploads validated media, blocks spoofed files, composes & persists drafts, blocks attached deletion, and enforces user isolation", async ({
    browser,
  }) => {
    const contextA = await browser.newContext();
    const contextB = await browser.newContext();

    try {
      const pageA = await contextA.newPage();

      // Register User A
      await pageA.goto("/register");
      await pageA.getByLabel("Display name").fill("Composer User A");
      await pageA.getByLabel("Email address").fill(userAEmail);
      await pageA.getByLabel("Password", { exact: true }).fill(userAPassword);
      await pageA.getByLabel("Confirm password").fill(userAPassword);
      await pageA.getByRole("button", { name: /create surgeventa account/i }).click();
      await expect(pageA).toHaveURL(/\/$/);

      // Navigate to Media Library via sidebar
      await pageA.getByRole("link", { name: /^media library$/i }).first().click();
      await expect(pageA).toHaveURL(/\/media$/);
      await expect(pageA.getByRole("heading", { name: /validated images & videos/i })).toBeVisible();

      // Reject spoofed file masquerading as PNG
      await pageA.locator("#media-file-input").setInputFiles({
        name: "spoofed.png",
        mimeType: "image/png",
        buffer: Buffer.from("plain text pretending to be png", "utf8"),
      });
      await pageA.getByRole("button", { name: /upload to library/i }).click();
      await expect(pageA.getByRole("main").getByRole("alert")).toContainText(
        /unsupported or unrecognized file format/i,
      );

      // Upload valid PNG
      await pageA.locator("#media-file-input").setInputFiles({
        name: "campaign-hero.png",
        mimeType: "image/png",
        buffer: VALID_1X1_PNG,
      });
      await pageA.getByLabel(/alt text/i).fill("Campaign hero visual");
      await pageA.getByRole("button", { name: /upload to library/i }).click();
      await expect(pageA.getByText(/uploaded "campaign-hero\.png"/i)).toBeVisible();
      await expect(pageA.getByText("1×1")).toBeVisible();

      // Grab uploaded asset ID via API for isolation verification
      const mediaListRes = await pageA.request.get("/api/v1/media");
      expect(mediaListRes.status()).toBe(200);
      const mediaListData = (await mediaListRes.json()) as {
        assets: Array<{ id: string }>;
      };
      const uploadedAssetId = mediaListData.assets[0]?.id;
      expect(uploadedAssetId).toBeTruthy();

      // Navigate to Composer via sidebar
      await pageA.getByRole("link", { name: /^composer$/i }).first().click();
      await expect(pageA).toHaveURL(/\/composer$/);
      await expect(pageA.getByRole("heading", { name: /compose once, tailor per platform/i })).toBeVisible();

      // Select X and YouTube in addition to default LinkedIn
      await pageA.getByRole("button", { name: /^X\s+Assisted$/i }).click();
      await pageA.getByRole("button", { name: /^YouTube\s+API$/i }).click();

      // Fill title, shared caption, and attach uploaded PNG
      await pageA.getByLabel(/draft title/i).fill("Spring Release Post");
      await pageA.getByLabel(/shared caption/i).fill("Launching our unified publishing workflow on Surgeventa.");
      await pageA.getByRole("button", { name: /campaign-hero\.png/i }).click();

      // Verify YouTube image-unsupported blocking error appears live
      await expect(pageA.getByText(/youtube does not support image uploads/i)).toBeVisible();

      // Deselect YouTube and add custom X override
      await pageA.getByRole("button", { name: /^YouTube\s+API$/i }).click();
      await pageA.locator("#override-x").fill("Short X announcement for Surgeventa!");

      // Save draft to Neon PostgreSQL
      await pageA.getByRole("button", { name: /save draft/i }).click();
      await expect(pageA.getByText(/draft "spring release post" saved to neon postgresql/i)).toBeVisible();

      // Reload Composer and reopen saved draft to verify full restoration
      await pageA.reload();
      await expect(pageA.getByText("Spring Release Post")).toBeVisible();
      await pageA.getByRole("button", { name: /open draft/i }).click();
      await expect(pageA.getByLabel(/draft title/i)).toHaveValue("Spring Release Post");
      await expect(pageA.getByLabel(/shared caption/i)).toHaveValue(
        "Launching our unified publishing workflow on Surgeventa.",
      );
      await expect(pageA.locator("#override-x")).toHaveValue(
        "Short X announcement for Surgeventa!",
      );

      // Grab draft ID via API for isolation check
      const draftsRes = await pageA.request.get("/api/v1/drafts");
      const draftsData = (await draftsRes.json()) as { drafts: Array<{ id: string }> };
      const savedDraftId = draftsData.drafts[0]?.id;
      expect(savedDraftId).toBeTruthy();

      // Verify unsafe deletion of attached media is blocked (409) in Media Library
      await pageA.getByRole("link", { name: /^media library$/i }).first().click();
      await expect(pageA).toHaveURL(/\/media$/);
      await expect(pageA.getByText(/used in 1 draft/i)).toBeVisible();
      await pageA.getByRole("button", { name: /delete campaign-hero\.png/i }).click();
      await expect(pageA.getByText(/remove it from all drafts before deleting/i)).toBeVisible();

      // Register User B in isolated browser context and verify strict cross-user isolation
      const pageB = await contextB.newPage();
      await pageB.goto("/register");
      await pageB.getByLabel("Display name").fill("Composer User B");
      await pageB.getByLabel("Email address").fill(userBEmail);
      await pageB.getByLabel("Password", { exact: true }).fill(userBPassword);
      await pageB.getByLabel("Confirm password").fill(userBPassword);
      await pageB.getByRole("button", { name: /create surgeventa account/i }).click();
      await expect(pageB).toHaveURL(/\/$/);

      expect((await pageB.request.get(`/api/v1/media/${uploadedAssetId}`)).status()).toBe(404);
      expect((await pageB.request.get(`/api/v1/media/${uploadedAssetId}/file`)).status()).toBe(404);
      expect((await pageB.request.get(`/api/v1/drafts/${savedDraftId}`)).status()).toBe(404);

      // User A deletes draft, then deletes media cleanly
      await pageA.getByRole("link", { name: /^composer$/i }).first().click();
      await expect(pageA).toHaveURL(/\/composer$/);
      await pageA.getByRole("button", { name: /delete spring release post/i }).click();
      await expect(pageA.getByText(/deleted draft "spring release post"/i)).toBeVisible();

      await pageA.getByRole("link", { name: /^media library$/i }).first().click();
      await expect(pageA).toHaveURL(/\/media$/);
      await pageA.getByRole("button", { name: /delete campaign-hero\.png/i }).click();
      await expect(pageA.getByText(/deleted "campaign-hero\.png"/i)).toBeVisible();
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
});
