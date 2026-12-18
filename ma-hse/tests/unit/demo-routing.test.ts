import { NextRequest } from "next/server";
import { RoleCode } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { signDemoPass, type DemoPass } from "@/lib/demo-pass";
import { isAlwaysProductionPath, routeDemoRequest, type DemoRoutingDeps } from "@/lib/demo-routing";

const secret = "test-secret-1234567890";
const pass: DemoPass = { v: 1, uid: "u1", authTime: 100, name: "Ana", email: "a@x.pt", language: "pt", roles: [{ role: RoleCode.N3_SAFETY, scope: "PLANTS" }] };

function deps(overrides: Partial<DemoRoutingDeps> = {}): DemoRoutingDeps {
  return {
    secret,
    upstreamUrl: "http://app-demo:3000",
    readToken: vi.fn(async () => ({ sub: "u1", authTime: 100 })),
    readState: vi.fn(async () => "ready" as const),
    ...overrides,
  };
}

function request(path: string, cookie?: string) {
  return new NextRequest(`http://localhost${path}`, {
    headers: { "x-forwarded-host": "maxsafety.example", ...(cookie ? { cookie: `maxsafety_demo=${cookie}` } : {}) },
  });
}

describe("isAlwaysProductionPath", () => {
  it("keeps login, auth callbacks, demo-mode endpoints, health and maintenance in production", () => {
    for (const path of ["/login", "/api/auth/signin/credentials", "/api/auth/callback/credentials", "/api/demo-mode/activate", "/demo-mode/indisponivel", "/api/health/ready", "/maintenance", "/favicon.ico"]) {
      expect(isAlwaysProductionPath(path)).toBe(true);
    }
    for (const path of ["/app/demo-lis/dashboards", "/api/auth/session", "/api/plants/demo-lis/actions", "/r/abc"]) {
      expect(isAlwaysProductionPath(path)).toBe(false);
    }
  });

  it("matches the decoded path, so an encoded letter or slash cannot slip past", () => {
    for (const path of [
      "/api/auth/%63allback/credentials",
      "/api/auth/callback%2Fcredentials",
      "/api/auth/callback%2fcredentials",
      "/api/auth/%73ignin/email",
      "/api/%61uth/callback/credentials",
      "/%6Cogin",
      "/api/demo-mode%2Factivate",
    ]) {
      expect(isAlwaysProductionPath(path), path).toBe(true);
    }
    expect(isAlwaysProductionPath("/app/demo-lis/%64ashboards")).toBe(false);
  });

  it("treats a path that does not decode as production", () => {
    expect(isAlwaysProductionPath("/api/%E0%A4%A")).toBe(true);
    expect(isAlwaysProductionPath("/app/%zz")).toBe(true);
  });
});

describe("routeDemoRequest", () => {
  it("lets requests without the cookie, or for production-only paths, through", async () => {
    expect(await routeDemoRequest(request("/app/x"), new Headers(), deps())).toBeNull();
    expect(await routeDemoRequest(request("/login", signDemoPass(pass, secret)), new Headers(), deps())).toBeNull();
  });

  it("clears an invalid or foreign cookie and continues in production", async () => {
    const forged = await routeDemoRequest(request("/app/x", "forged.value"), new Headers(), deps());
    expect(forged?.headers.get("set-cookie")).toMatch(/maxsafety_demo=;.*Max-Age=0/);
    expect(forged?.headers.get("x-middleware-rewrite")).toBeNull();

    const otherLogin = await routeDemoRequest(
      request("/app/x", signDemoPass(pass, secret)),
      new Headers(),
      deps({ readToken: vi.fn(async () => ({ sub: "u1", authTime: 999 })) }),
    );
    expect(otherLogin?.headers.get("set-cookie")).toMatch(/maxsafety_demo=;/);
  });

  it("shows the unavailable page or a 503 when the demo is down or resetting", async () => {
    const value = signDemoPass(pass, secret);
    const down = await routeDemoRequest(request("/app/x", value), new Headers(), deps({ readState: vi.fn(async () => "down" as const) }));
    expect(down?.headers.get("x-middleware-rewrite")).toBe("http://localhost/demo-mode/indisponivel?motivo=em-baixo");

    const resetting = await routeDemoRequest(request("/app/x", value), new Headers(), deps({ readState: vi.fn(async () => "resetting" as const) }));
    expect(resetting?.headers.get("x-middleware-rewrite")).toBe("http://localhost/demo-mode/indisponivel?motivo=reiniciar");

    const api = await routeDemoRequest(request("/api/plants/demo-lis/actions", value), new Headers(), deps({ readState: vi.fn(async () => "down" as const) }));
    expect(api?.status).toBe(503);
    expect(await api?.json()).toMatchObject({ ok: false, errorCode: "DEMO_UNAVAILABLE" });
  });

  it("forwards to the demo upstream, keeping path, query and the protocol", async () => {
    const response = await routeDemoRequest(request("/app/demo-lis/dashboards?year=2026", signDemoPass(pass, secret)), new Headers({ "x-module": "1" }), deps());
    expect(response?.headers.get("x-middleware-rewrite")).toBe("http://app-demo:3000/app/demo-lis/dashboards?year=2026");
    expect(response?.headers.get("x-middleware-request-x-forwarded-proto")).toBe("http");
    expect(response?.headers.get("x-middleware-request-x-module")).toBe("1");
  });

  it("forwards the raw path unchanged, without resolving it against the upstream", async () => {
    const value = signDemoPass(pass, secret);
    const encoded = await routeDemoRequest(request("/app/demo-lis/%64ashboards", value), new Headers(), deps());
    expect(encoded?.headers.get("x-middleware-rewrite")).toBe("http://app-demo:3000/app/demo-lis/%64ashboards");
    const behindProxy = new NextRequest("http://localhost/app/x", {
      headers: { cookie: `maxsafety_demo=${value}`, "x-forwarded-proto": "https" },
    });
    expect((await routeDemoRequest(behindProxy, new Headers(), deps()))?.headers.get("x-middleware-request-x-forwarded-proto")).toBe("https");
  });
});
