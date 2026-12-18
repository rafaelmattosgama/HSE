import { NextRequest } from "next/server";
import { RoleCode } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ token: vi.fn(), state: vi.fn() }));
vi.mock("next-auth/jwt", () => ({ getToken: mocks.token }));
vi.mock("@/lib/demo-upstream", () => ({ readDemoUpstreamState: mocks.state }));

import { isMaintenanceActive } from "@/lib/backup/maintenance";
import { getSessionsValidAfter } from "@/lib/backup/platform-flags";
import { signDemoPass } from "@/lib/demo-pass";
import { proxy } from "@/proxy";

const pass = signDemoPass(
  { v: 1, uid: "u1", authTime: 100, name: "Ana", email: null, language: "pt", roles: [{ role: RoleCode.N1_CORPORATE, scope: "GLOBAL" }] },
  process.env.NEXTAUTH_SECRET!,
);

beforeEach(() => {
  vi.mocked(isMaintenanceActive).mockResolvedValue(false);
  mocks.token.mockReset().mockResolvedValue({ sub: "u1", authTime: 100 });
  mocks.state.mockReset().mockResolvedValue("ready");
});

describe("proxy and demo mode", () => {
  it("keeps maintenance to the app and plant APIs", async () => {
    vi.mocked(isMaintenanceActive).mockResolvedValue(true);
    expect((await proxy(new NextRequest("http://localhost/login"))).headers.get("location")).toBeNull();
    expect((await proxy(new NextRequest("http://localhost/api/health/live"))).status).toBe(200);
    expect((await proxy(new NextRequest("http://localhost/app/pl01/dashboards"))).headers.get("location")).toBe("http://localhost/maintenance");
  });

  it("forwards a valid demo request to the demo upstream", async () => {
    const response = await proxy(new NextRequest("http://localhost/app/demo-lis/dashboards", { headers: { cookie: `maxsafety_demo=${pass}` } }));
    expect(response.headers.get("x-middleware-rewrite")).toBe("http://127.0.0.1:3100/app/demo-lis/dashboards");
  });

  it("keeps percent-encoded sign-in and callback paths in production", async () => {
    // The demo instance decodes these into next-auth's signin/callback actions: they must never reach it.
    for (const path of [
      "/api/auth/%63allback/credentials",
      "/api/auth/callback%2Fcredentials",
      "/api/auth/%73ignin/email",
      "/api/auth/%63%61llback%2fcredentials",
    ]) {
      const response = await proxy(new NextRequest(`http://localhost${path}`, { method: "POST", headers: { cookie: `maxsafety_demo=${pass}` } }));
      expect(response.headers.get("x-middleware-rewrite"), path).toBeNull();
    }
    expect(mocks.state).not.toHaveBeenCalled();
  });

  it("keeps production behaviour without the cookie", async () => {
    const response = await proxy(new NextRequest("http://localhost/app/pl01/dashboards"));
    expect(response.headers.get("x-middleware-rewrite")).toBeNull();
    expect(mocks.token).not.toHaveBeenCalled();
  });

  it("does not let a session dropped by a restore into the demo", async () => {
    // authTime 100 s is before the cut-off (200 000 ms): same rule as the jwt callback.
    vi.mocked(getSessionsValidAfter).mockResolvedValueOnce(200_000);
    const response = await proxy(new NextRequest("http://localhost/app/demo-lis/dashboards", { headers: { cookie: `maxsafety_demo=${pass}` } }));
    expect(response.headers.get("x-middleware-rewrite")).toBeNull();
    expect(response.headers.get("set-cookie")).toMatch(/maxsafety_demo=;/);
  });
});
