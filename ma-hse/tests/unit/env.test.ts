import { afterEach, describe, expect, it, vi } from "vitest";

describe("environment configuration", () => {
  it.each([undefined, "", "false", "TRUE", "1", "true"])(
    "enables report QR regeneration only for explicit true (%j)",
    async (value) => {
      vi.stubEnv("REPORT_QR_REGENERATION_ENABLED", value);
      vi.resetModules();
      const { env } = await import("@/lib/env");
      expect(env.REPORT_QR_REGENERATION_ENABLED).toBe(value === "true");
    },
  );

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it.each(["", "   "])(
    "treats an empty DEPLOY_VERSION (%j) as absent during a production build",
    async (deployVersion) => {
      vi.stubEnv("APP_ENV", "production");
      vi.stubEnv("DEPLOY_VERSION", deployVersion);
      vi.resetModules();

      const { env } = await import("@/lib/env");

      expect(env.APP_ENV).toBe("production");
      expect(env.DEPLOY_VERSION).toBeUndefined();
    },
  );

  it("trims a configured deployment version", async () => {
    vi.stubEnv("APP_ENV", "production");
    vi.stubEnv("DEPLOY_VERSION", "  Release 2026.07  ");
    vi.resetModules();

    const { env } = await import("@/lib/env");

    expect(env.DEPLOY_VERSION).toBe("Release 2026.07");
  });

  it("refuses a backup bucket equal to the attachments bucket", async () => {
    vi.stubEnv("S3_BUCKET", "shared-bucket");
    vi.stubEnv("S3_BACKUP_BUCKET", "shared-bucket");
    vi.resetModules();

    await expect(import("@/lib/env")).rejects.toThrow(/S3_BACKUP_BUCKET must be different from S3_BUCKET/);
  });

  it("accepts distinct attachment and backup buckets", async () => {
    vi.stubEnv("S3_BUCKET", "attachments");
    vi.stubEnv("S3_BACKUP_BUCKET", "backups");
    vi.resetModules();

    const { env } = await import("@/lib/env");

    expect(env.S3_BACKUP_BUCKET).toBe("backups");
  });
});
