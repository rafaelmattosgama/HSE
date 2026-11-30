import { NextRequest } from "next/server";
import https from "node:https";
import { RoleCode } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const sessionMock = vi.hoisted(() => ({ getServerAuthSession: vi.fn() }));
vi.mock("@/lib/auth/session", () => sessionMock);

import { isMaintenanceActive } from "@/lib/backup/maintenance";
import { getOutboundEmailBlock, getSessionsValidAfter } from "@/lib/backup/platform-flags";
import { authOptions } from "@/lib/auth/options";
import { requireAuth } from "@/lib/rbac/guards";
import { sendViaSmtpGateway } from "@/lib/services/smtp-gateway-client";
import { proxy } from "@/proxy";

beforeEach(() => {
  vi.mocked(isMaintenanceActive).mockResolvedValue(false);
  vi.mocked(getSessionsValidAfter).mockResolvedValue(null);
  vi.mocked(getOutboundEmailBlock).mockResolvedValue(null);
  sessionMock.getServerAuthSession.mockResolvedValue({ user: { id: "u1", plantRoles: [{ plantId: null, plantCode: null, role: RoleCode.N1_CORPORATE }] } });
});

describe("maintenance wiring", () => {
  it("redirects pages and blocks plant APIs during maintenance", async () => {
    vi.mocked(isMaintenanceActive).mockResolvedValue(true);
    const page = await proxy(new NextRequest("http://localhost/app/pl01/dashboards"));
    expect(page.status).toBe(307);
    expect(page.headers.get("location")).toBe("http://localhost/maintenance");
    const api = await proxy(new NextRequest("http://localhost/api/plants/pl01/actions"));
    expect(api.status).toBe(503);
    expect(await api.json()).toMatchObject({ ok: false, errorCode: "MAINTENANCE" });
  });

  it("keeps the backup page reachable and passes through when not in maintenance", async () => {
    vi.mocked(isMaintenanceActive).mockResolvedValue(true);
    expect((await proxy(new NextRequest("http://localhost/app/settings/backup"))).headers.get("location")).toBeNull();
    vi.mocked(isMaintenanceActive).mockResolvedValue(false);
    expect((await proxy(new NextRequest("http://localhost/app/pl01/dashboards"))).status).toBe(200);
  });

  it("blocks authenticated APIs during maintenance", async () => {
    vi.mocked(isMaintenanceActive).mockResolvedValue(true);
    const auth = await requireAuth();
    expect("error" in auth && auth.error.status).toBe(503);
  });

  it("drops JWTs issued before the session cut-off", async () => {
    const jwt = authOptions.callbacks!.jwt!;
    vi.mocked(getSessionsValidAfter).mockResolvedValue(2_000_000);
    expect(await jwt({ token: { sub: "u1", iat: 1_000 } } as never)).toEqual({});
    expect(await jwt({ token: { sub: "u1", iat: 3_000 } } as never)).toMatchObject({ sub: "u1" });
    vi.mocked(getSessionsValidAfter).mockResolvedValue(null);
    expect(await jwt({ token: { sub: "u1", iat: 1_000 } } as never)).toMatchObject({ sub: "u1" });
  });

  it("stamps authTime at sign-in and cuts off by authTime even when iat is fresh", async () => {
    const jwt = authOptions.callbacks!.jwt!;
    vi.mocked(getSessionsValidAfter).mockResolvedValue(Date.now() + 60_000);
    const signedIn = await jwt({ token: {}, user: { id: "u1" } } as never);
    expect(signedIn).toMatchObject({ sub: "u1" });
    expect(typeof signedIn.authTime).toBe("number");
    const nowSec = Math.floor(Date.now() / 1000);
    expect(await jwt({ token: { sub: "u1", authTime: 1_000, iat: nowSec + 120 } } as never)).toEqual({});
    expect(await jwt({ token: { sub: "u1", authTime: nowSec + 120, iat: 1_000 } } as never)).toMatchObject({ sub: "u1" });
  });

  it("returns a session without user when the token has no subject", async () => {
    const session = await authOptions.callbacks!.session!({ session: { user: { name: null }, expires: "2026-12-01" }, token: {} } as never);
    expect(session).toEqual({ expires: "2026-12-01" });
  });

  it("does not send emails while outbound email is disabled", async () => {
    vi.mocked(getOutboundEmailBlock).mockResolvedValue({ reason: "restore", at: "2026-11-24T10:00:00.000Z" });
    const requestSpy = vi.spyOn(https, "request");
    await expect(sendViaSmtpGateway({ to: "a@example.com", subject: "x", html: "<p>x</p>" })).resolves.toEqual({ messageId: "suppressed" });
    expect(requestSpy).not.toHaveBeenCalled();
    requestSpy.mockRestore();
  });
});
