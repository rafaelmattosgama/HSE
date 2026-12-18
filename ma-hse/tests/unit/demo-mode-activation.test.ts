import { NextRequest } from "next/server";
import { RoleCode } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ session: vi.fn(), token: vi.fn(), findUser: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getServerAuthSession: mocks.session }));
vi.mock("next-auth/jwt", () => ({ getToken: mocks.token }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: mocks.findUser } } }));

import { POST as activate } from "@/app/api/demo-mode/activate/route";
import { POST as deactivate } from "@/app/api/demo-mode/deactivate/route";
import { DEMO_PASS_COOKIE, verifyDemoPass } from "@/lib/demo-pass";

const secret = process.env.NEXTAUTH_SECRET!;
// A same-origin fetch from the browser sends Origin (the routes check it like other mutations).
const sameOrigin = { origin: "http://localhost", host: "localhost" };
const request = (headers: Record<string, string> = sameOrigin) =>
  new NextRequest("http://localhost/api/demo-mode/activate", { method: "POST", headers });
const deactivateRequest = (headers: Record<string, string> = sameOrigin) =>
  new NextRequest("http://localhost/api/demo-mode/deactivate", { method: "POST", headers });
const user = (roles: Array<{ code: RoleCode; isActive: boolean | null }>) => ({
  id: "user-1",
  name: "Ana Real",
  email: "ana@example.com",
  language: "pt",
  plantRoles: roles.map((role) => ({ role: { code: role.code }, plant: role.isActive === null ? null : { isActive: role.isActive } })),
});

beforeEach(() => {
  mocks.session.mockReset().mockResolvedValue({ user: { id: "user-1" } });
  mocks.token.mockReset().mockResolvedValue({ sub: "user-1", authTime: 1_700_000_000 });
  mocks.findUser.mockReset().mockResolvedValue(user([{ code: RoleCode.N3_SAFETY, isActive: true }]));
});

describe("POST /api/demo-mode/activate", () => {
  it("refuses a cross-site or origin-less request before reading the session", async () => {
    const attempts: Array<Record<string, string>> = [{ origin: "https://evil.example", host: "localhost" }, { host: "localhost" }];
    for (const headers of attempts) {
      const response = await activate(request(headers));
      expect(response.status).toBe(403);
      expect(response.headers.get("set-cookie")).toBeNull();
    }
    expect(mocks.session).not.toHaveBeenCalled();
  });

  it("requires a session", async () => {
    mocks.session.mockResolvedValue(null);
    expect((await activate(request())).status).toBe(401);
  });

  it("asks for a new login when the session has no authTime", async () => {
    mocks.token.mockResolvedValue({ sub: "user-1" });
    const response = await activate(request());
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ errorCode: "DEMO_SESSION_TOO_OLD" });
  });

  it("refuses an account without roles", async () => {
    mocks.findUser.mockResolvedValue(user([{ code: RoleCode.N3_SAFETY, isActive: false }]));
    const response = await activate(request());
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ errorCode: "DEMO_NO_ROLE" });
  });

  it("sets a signed pass bound to the login and sends the user to Demo Lisbon", async () => {
    const response = await activate(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, data: { redirectTo: "/app/demo-lis/dashboards" } });
    const pass = verifyDemoPass(response.cookies.get(DEMO_PASS_COOKIE)?.value, secret);
    expect(pass).toEqual({
      v: 1,
      uid: "user-1",
      authTime: 1_700_000_000,
      name: "Ana Real",
      email: "ana@example.com",
      language: "pt",
      roles: [{ role: RoleCode.N3_SAFETY, scope: "PLANTS" }],
    });
    expect(response.cookies.get(DEMO_PASS_COOKIE)?.httpOnly).toBe(true);
  });
});

describe("POST /api/demo-mode/deactivate", () => {
  it("clears the demo cookies and sends the user home", async () => {
    const response = await deactivate(deactivateRequest());
    expect(await response.json()).toEqual({ ok: true, data: { redirectTo: "/app" } });
    const cookies = response.headers.get("set-cookie") ?? "";
    expect(cookies).toMatch(/maxsafety_demo=;/);
    expect(cookies).toMatch(/maxsafety_demo_script=;/);
    expect(cookies).toMatch(/Max-Age=0/);
  });

  it("refuses a cross-site request and leaves the cookies alone", async () => {
    const response = await deactivate(deactivateRequest({ origin: "https://evil.example", host: "localhost" }));
    expect(response.status).toBe(403);
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});
