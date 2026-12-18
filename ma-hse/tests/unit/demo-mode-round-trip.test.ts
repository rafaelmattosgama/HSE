import { NextRequest } from "next/server";
import { RoleCode } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ session: vi.fn(), token: vi.fn(), findUser: vi.fn(), state: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getServerAuthSession: mocks.session }));
vi.mock("next-auth/jwt", () => ({ getToken: mocks.token }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: mocks.findUser } } }));
vi.mock("@/lib/demo-upstream", () => ({ readDemoUpstreamState: mocks.state }));

import { POST as activate } from "@/app/api/demo-mode/activate/route";
import { proxy } from "@/proxy";

describe("activate, then the proxy", () => {
  it("forwards with the pass the activate route set, for the same login only", async () => {
    mocks.session.mockResolvedValue({ user: { id: "user-1" } });
    mocks.token.mockResolvedValue({ sub: "user-1", authTime: 1_700_000_000 });
    mocks.findUser.mockResolvedValue({
      id: "user-1", name: "Ana Real", email: "ana@example.com", language: "pt",
      plantRoles: [{ role: { code: RoleCode.N3_SAFETY }, plant: { isActive: true } }],
    });
    mocks.state.mockResolvedValue("ready");

    const activated = await activate(new NextRequest("http://localhost/api/demo-mode/activate", {
      method: "POST",
      headers: { origin: "http://localhost", host: "localhost" },
    }));
    expect(activated.status).toBe(200);
    const pass = activated.headers.get("set-cookie")?.match(/(?:^|,\s*)(maxsafety_demo=[^;]+)/)?.[1];
    expect(pass).toBeTruthy();
    const page = () => new NextRequest("http://localhost/app/demo-lis/dashboards", { headers: { cookie: pass! } });

    const forwarded = await proxy(page());
    expect(forwarded.headers.get("x-middleware-rewrite")).toBe("http://127.0.0.1:3100/app/demo-lis/dashboards");

    // Same user, another login (signed out and in again): the pass no longer opens the demo.
    mocks.token.mockResolvedValue({ sub: "user-1", authTime: 1_700_000_999 });
    const relogged = await proxy(page());
    expect(relogged.headers.get("x-middleware-rewrite")).toBeNull();
    expect(relogged.headers.get("set-cookie")).toMatch(/maxsafety_demo=;/);
  });
});
