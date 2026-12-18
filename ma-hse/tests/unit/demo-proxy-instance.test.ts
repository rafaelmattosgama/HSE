import { NextRequest } from "next/server";
import { RoleCode } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ resetting: vi.fn(async () => false), state: vi.fn(), token: vi.fn() }));
vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env")>();
  return { env: new Proxy(actual.env, { get: (target, key) => (key === "DEMO_MODE" ? true : Reflect.get(target, key)) }) };
});
vi.mock("@/lib/demo-state", () => ({ isDemoResetting: mocks.resetting }));
vi.mock("@/lib/demo-upstream", () => ({ readDemoUpstreamState: mocks.state }));
vi.mock("next-auth/jwt", () => ({ getToken: mocks.token }));

import { signDemoPass } from "@/lib/demo-pass";
import { proxy } from "@/proxy";

describe("proxy in the demo instance", () => {
  it("never forwards, even with a valid demo cookie", async () => {
    const pass = signDemoPass(
      { v: 1, uid: "u1", authTime: 100, name: "Ana", email: null, language: "pt", roles: [{ role: RoleCode.N1_CORPORATE, scope: "GLOBAL" }] },
      process.env.NEXTAUTH_SECRET!,
    );
    const response = await proxy(new NextRequest("http://localhost/app/demo-lis/dashboards", { headers: { cookie: `maxsafety_demo=${pass}` } }));
    expect(response.headers.get("x-middleware-rewrite")).toBeNull();
    expect(mocks.state).not.toHaveBeenCalled();
    expect(mocks.token).not.toHaveBeenCalled();
  });

  it("blocks the backup APIs", async () => {
    expect((await proxy(new NextRequest("http://localhost/api/admin/backup/exports"))).status).toBe(404);
  });
});
