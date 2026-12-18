import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { routeDemoInstanceRequest } from "@/lib/demo-instance-routing";

const req = (path: string) => new NextRequest(`http://localhost${path}`);

describe("routeDemoInstanceRequest", () => {
  it("blocks every backup API in demo mode", async () => {
    const response = await routeDemoInstanceRequest(req("/api/admin/backup/exports"), { isResetting: vi.fn(async () => false) });
    expect(response?.status).toBe(404);
  });

  it("blocks an encoded backup path too", async () => {
    const response = await routeDemoInstanceRequest(req("/api/admin/%62ackup/exports"), { isResetting: vi.fn(async () => false) });
    expect(response?.status).toBe(404);
  });

  it("never signs anyone in: sign-in and callback paths are 404, encoded or not", async () => {
    const idle = { isResetting: vi.fn(async () => false) };
    for (const path of [
      "/api/auth/signin",
      "/api/auth/signin/email",
      "/api/auth/callback/credentials",
      "/api/auth/%63allback/credentials",
      "/api/auth/callback%2Fcredentials",
      "/api/auth/%73ignin/email",
      "/api/%E0%A4%A",
    ]) {
      expect((await routeDemoInstanceRequest(req(path), idle))?.status, path).toBe(404);
    }
    // The rest of next-auth stays with the demo (the client reads the demo roles from /api/auth/session).
    for (const path of ["/api/auth/session", "/api/auth/csrf", "/api/auth/signout"]) {
      expect(await routeDemoInstanceRequest(req(path), idle), path).toBeNull();
    }
  });

  it("lets requests through when the demo is not resetting", async () => {
    expect(await routeDemoInstanceRequest(req("/app/demo-lis/dashboards"), { isResetting: vi.fn(async () => false) })).toBeNull();
  });

  it("shows the waiting page and blocks APIs during a reset, except status, reset and health", async () => {
    const resetting = { isResetting: vi.fn(async () => true) };
    expect((await routeDemoInstanceRequest(req("/app/demo-lis/dashboards"), resetting))?.headers.get("x-middleware-rewrite"))
      .toBe("http://localhost/demo-mode/indisponivel?motivo=reiniciar");
    expect((await routeDemoInstanceRequest(req("/api/plants/demo-lis/actions"), resetting))?.status).toBe(503);
    expect(await routeDemoInstanceRequest(req("/api/demo-mode/status"), resetting)).toBeNull();
    expect(await routeDemoInstanceRequest(req("/api/demo/reset"), resetting)).toBeNull();
    expect(await routeDemoInstanceRequest(req("/demo-mode/indisponivel"), resetting)).toBeNull();
    // The container healthcheck of app-demo must not fail during a reset.
    expect(await routeDemoInstanceRequest(req("/api/health/live"), resetting)).toBeNull();
  });
});
