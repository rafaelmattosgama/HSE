import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({
  env: {
    APP_URL: "https://maxsafety.example",
    NEXTAUTH_URL: "https://maxsafety.example",
    NEXT_PUBLIC_APP_URL: undefined,
  },
}));

import { assertSameOrigin } from "@/lib/http";

function req(headers: Record<string, string>) {
  return new Request("http://app-demo:3000/api/auth/profile", { method: "PATCH", headers });
}

describe("assertSameOrigin", () => {
  it("accepts an Origin with the same host as Host", () => {
    expect(assertSameOrigin(req({ host: "localhost:3000", origin: "http://localhost:3000" }))).toBe(true);
  });

  it("accepts the configured app origin behind a rewrite", () => {
    expect(assertSameOrigin(req({ host: "app-demo:3000", origin: "https://maxsafety.example" }))).toBe(true);
  });

  it("rejects another site", () => {
    expect(assertSameOrigin(req({ host: "app-demo:3000", origin: "https://evil.example" }))).toBe(false);
  });

  it("rejects the configured host with a different scheme", () => {
    expect(assertSameOrigin(req({ host: "app-demo:3000", origin: "http://maxsafety.example" }))).toBe(false);
  });

  it("does not trust x-forwarded-host", () => {
    expect(
      assertSameOrigin(
        req({ host: "app-demo:3000", "x-forwarded-host": "evil.example", origin: "https://evil.example" }),
      ),
    ).toBe(false);
  });

  it("rejects a missing, null or invalid Origin", () => {
    expect(assertSameOrigin(req({ host: "app-demo:3000" }))).toBe(false);
    expect(assertSameOrigin(req({ host: "app-demo:3000", origin: "null" }))).toBe(false);
    expect(assertSameOrigin(req({ host: "app-demo:3000", origin: "not a url" }))).toBe(false);
  });
});

describe("assertSameOrigin with the origins observed in the spike", () => {
  it("accepts the rewrite headers when APP_URL is the public origin", async () => {
    vi.resetModules();
    vi.doMock("@/lib/env", () => ({
      env: {
        APP_URL: "http://localhost:3000",
        NEXTAUTH_URL: undefined,
        NEXT_PUBLIC_APP_URL: undefined,
      },
    }));
    const { assertSameOrigin: check } = await import("@/lib/http");
    expect(
      check(
        req({
          host: "127.0.0.1:3100",
          "x-forwarded-host": "localhost:3000",
          origin: "http://localhost:3000",
        }),
      ),
    ).toBe(true);
  });
});
