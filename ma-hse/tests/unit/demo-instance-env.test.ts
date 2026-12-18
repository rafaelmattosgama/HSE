import { describe, expect, it } from "vitest";
import {
  DEMO_S3_BACKUP_BUCKET,
  DEMO_S3_BUCKET,
  databaseNameOf,
  demoDatabaseUrl,
  demoRedisUrl,
  deriveDemoEnv,
  redisDbOf,
} from "@/lib/demo-instance-env.mjs";

const production = {
  DATABASE_URL: "postgresql://ehs:s%40cret@postgres:5432/ehs?schema=public",
  REDIS_URL: "redis://redis:6379",
  S3_BUCKET: "ehs-attachments",
  S3_BACKUP_BUCKET: "ehs-backups",
  SMTP_GATEWAY_API_KEY: "real-key",
  OPENAI_API_KEY: "sk-real",
  ANTHROPIC_API_KEY: "sk-ant-real",
  AGENT_MOCK_MODE: "false",
  NEXTAUTH_SECRET: "keep-me",
  UNSET: undefined,
};

describe("demo instance environment", () => {
  it("points the database at ehs_demo, keeping host, credentials and options", () => {
    expect(demoDatabaseUrl(production.DATABASE_URL)).toBe("postgresql://ehs:s%40cret@postgres:5432/ehs_demo?schema=public");
    expect(databaseNameOf(demoDatabaseUrl(production.DATABASE_URL))).toBe("ehs_demo");
  });

  it("moves Redis to database 1", () => {
    expect(demoRedisUrl("redis://redis:6379")).toBe("redis://redis:6379/1");
    expect(demoRedisUrl("redis://:pw@redis:6379/0")).toBe("redis://:pw@redis:6379/1");
    expect(redisDbOf("redis://redis:6379")).toBe(0);
    expect(redisDbOf("redis://redis:6379/1")).toBe(1);
  });

  it("derives a demo environment without email or AI keys", () => {
    const env = deriveDemoEnv(production);
    expect(env).toMatchObject({
      DEMO_MODE: "true",
      DATABASE_URL: "postgresql://ehs:s%40cret@postgres:5432/ehs_demo?schema=public",
      REDIS_URL: "redis://redis:6379/1",
      S3_BUCKET: DEMO_S3_BUCKET,
      S3_BACKUP_BUCKET: DEMO_S3_BACKUP_BUCKET,
      SMTP_GATEWAY_API_KEY: "",
      OPENAI_API_KEY: "",
      ANTHROPIC_API_KEY: "",
      AGENT_MOCK_MODE: "true",
      TRANSLATION_PROVIDER: "disabled",
      INCIDENT_KNOWLEDGE_EXTRACTION_PROVIDER: "disabled",
      REPORT_QR_REGENERATION_ENABLED: "false",
      NEXTAUTH_SECRET: "keep-me",
    });
    expect("UNSET" in env).toBe(false);
  });

  it("refuses to derive without a database or Redis URL", () => {
    expect(() => deriveDemoEnv({ REDIS_URL: "redis://r:6379" })).toThrow(/DATABASE_URL/);
    expect(() => deriveDemoEnv({ DATABASE_URL: "postgresql://a@b/c" })).toThrow(/REDIS_URL/);
  });
});
