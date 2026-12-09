import dotenv from "dotenv";
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { Pool } from "pg";

dotenv.config({ path: ".env.local" });

const runId = randomUUID().slice(0, 8);
const userEmail = `e2e-m4-${runId}@test.surgeventa.invalid`;
const userPassword = "E2EPassword!M4";

test.afterAll(async () => {
  if (!process.env.DATABASE_URL) return;
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await pool.query("DELETE FROM users WHERE email LIKE '%@test.surgeventa.invalid'");
  } finally {
    await pool.end();
  }
});

test.describe("Milestone 4: Protected Social Accounts & OAuth API Security E2E", () => {
  test("blocks unauthenticated access to /accounts and OAuth/accounts APIs", async ({
    page,
    request,
  }) => {
    await page.goto("/accounts");
    await expect(page).toHaveURL(/\/login\?reason=auth_required/);

    expect((await request.get("/api/v1/accounts")).status()).toBe(401);
    expect((await request.post("/api/v1/oauth/linkedin/authorize")).status()).toBe(401);
    expect((await request.get("/api/v1/oauth/linkedin/callback?state=abc&code=123")).status()).toBe(
      401,
    );
  });

  test("renders honest /accounts empty state, provider readiness, and rejects unregistered OAuth providers", async ({
    page,
  }) => {
    await page.goto("/register");
    await page.getByLabel("Display name").fill("OAuth Foundation User");
    await page.getByLabel("Email address").fill(userEmail);
    await page.getByLabel("Password", { exact: true }).fill(userPassword);
    await page.getByLabel("Confirm password").fill(userPassword);
    await page.getByRole("button", { name: /create surgeventa account/i }).click();
    await expect(page).toHaveURL(/\/$/);

    // Navigate to Social Accounts via sidebar
    await page.getByRole("link", { name: /^social accounts$/i }).first().click();
    await expect(page).toHaveURL(/\/accounts$/);
    await expect(
      page.getByRole("heading", { name: /connected destinations & oauth readiness/i }),
    ).toBeVisible();
    await expect(page.getByText(/no social accounts connected yet/i)).toBeVisible();
    await expect(page.getByText(/platform oauth readiness/i)).toBeVisible();

    // API returns safe provider readiness booleans and zero connected accounts
    const accountsRes = await page.request.get("/api/v1/accounts");
    expect(accountsRes.status()).toBe(200);
    const body = (await accountsRes.json()) as {
      accounts: unknown[];
      providers: Array<{ platform: string; canConnect: boolean }>;
    };
    expect(body.accounts).toEqual([]);
    expect(body.providers).toHaveLength(9);
    expect(body.providers.every((p) => p.canConnect === false)).toBe(true);

    // Unregistered provider authorization fails cleanly with 404
    const authInitRes = await page.request.post("/api/v1/oauth/linkedin/authorize", {
      data: { returnTo: "/accounts" },
    });
    expect(authInitRes.status()).toBe(404);
    const authErr = (await authInitRes.json()) as { code: string };
    expect(authErr.code).toBe("PROVIDER_NOT_REGISTERED");

    // Non-existent account lookup returns 404
    const missingAccRes = await page.request.get(`/api/v1/accounts/${randomUUID()}`);
    expect(missingAccRes.status()).toBe(404);
  });
});
