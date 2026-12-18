import { describe, expect, it } from "vitest";
import { assertDemoInstanceSafe } from "@/lib/demo-mode";

const safe = {
  DEMO_MODE: true,
  DATABASE_URL: "postgresql://ehs:pw@postgres:5432/ehs_demo?schema=public",
  REDIS_URL: "redis://redis:6379/1",
  S3_BUCKET: "ehs-demo-attachments",
  S3_BACKUP_BUCKET: "ehs-demo-backups",
  SMTP_GATEWAY_API_KEY: undefined,
  OPENAI_API_KEY: "",
  ANTHROPIC_API_KEY: undefined,
  AGENT_MOCK_MODE: true,
};

describe("assertDemoInstanceSafe", () => {
  it("accepts a process wired to demo resources only", () => {
    expect(() => assertDemoInstanceSafe(safe)).not.toThrow();
  });

  it("does nothing outside demo mode", () => {
    expect(() =>
      assertDemoInstanceSafe({ ...safe, DEMO_MODE: false, DATABASE_URL: "postgresql://x@postgres:5432/ehs", REDIS_URL: "redis://redis:6379" }),
    ).not.toThrow();
  });

  it("refuses the production database, Redis db 0 and the real buckets", () => {
    expect(() => assertDemoInstanceSafe({ ...safe, DATABASE_URL: "postgresql://ehs:pw@postgres:5432/ehs" })).toThrow(/ehs_demo/);
    expect(() => assertDemoInstanceSafe({ ...safe, REDIS_URL: "redis://redis:6379" })).toThrow(/Redis/);
    expect(() => assertDemoInstanceSafe({ ...safe, REDIS_URL: "redis://redis:6379/0" })).toThrow(/Redis/);
    expect(() => assertDemoInstanceSafe({ ...safe, S3_BUCKET: "ehs-attachments" })).toThrow(/bucket/);
    expect(() => assertDemoInstanceSafe({ ...safe, S3_BACKUP_BUCKET: "ehs-backups" })).toThrow(/bucket/);
  });

  it("refuses email or AI keys and a real assistant", () => {
    expect(() => assertDemoInstanceSafe({ ...safe, SMTP_GATEWAY_API_KEY: "k" })).toThrow(/keys/);
    expect(() => assertDemoInstanceSafe({ ...safe, OPENAI_API_KEY: "sk" })).toThrow(/keys/);
    expect(() => assertDemoInstanceSafe({ ...safe, ANTHROPIC_API_KEY: "sk" })).toThrow(/keys/);
    expect(() => assertDemoInstanceSafe({ ...safe, AGENT_MOCK_MODE: false })).toThrow(/mock/);
  });

  it("refuses invalid URLs", () => {
    expect(() => assertDemoInstanceSafe({ ...safe, DATABASE_URL: "not a url" })).toThrow(/DATABASE_URL/);
    expect(() => assertDemoInstanceSafe({ ...safe, REDIS_URL: "not a url" })).toThrow(/REDIS_URL/);
  });
});
