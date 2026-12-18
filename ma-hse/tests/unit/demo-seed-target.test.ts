import { describe, expect, it } from "vitest";
import { assertDemoSeedTarget } from "@/prisma/demo-data/seed-target";

const ok = { demoMode: true, databaseUrl: "postgresql://ehs:pw@postgres:5432/ehs_demo", currentDatabase: "ehs_demo" };

describe("assertDemoSeedTarget", () => {
  it("accepts the demo database", () => {
    expect(() => assertDemoSeedTarget(ok)).not.toThrow();
  });

  it("refuses without demo mode", () => {
    expect(() => assertDemoSeedTarget({ ...ok, demoMode: false })).toThrow(/DEMO_MODE/);
  });

  it("refuses another database in the URL or in the live connection", () => {
    expect(() => assertDemoSeedTarget({ ...ok, databaseUrl: "postgresql://ehs:pw@postgres:5432/ehs" })).toThrow(/ehs_demo/);
    expect(() => assertDemoSeedTarget({ ...ok, databaseUrl: undefined })).toThrow(/ehs_demo/);
    expect(() => assertDemoSeedTarget({ ...ok, currentDatabase: "ehs" })).toThrow(/ehs_demo/);
  });
});
