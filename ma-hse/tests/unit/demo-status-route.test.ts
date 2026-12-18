import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ demo: { value: true }, resetting: vi.fn() }));
vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env")>();
  return { env: new Proxy(actual.env, { get: (target, key) => (key === "DEMO_MODE" ? mocks.demo.value : Reflect.get(target, key)) }) };
});
vi.mock("@/lib/demo-state", () => ({ isDemoResetting: mocks.resetting }));

import { GET } from "@/app/api/demo-mode/status/route";

beforeEach(() => {
  mocks.demo.value = true;
  mocks.resetting.mockReset().mockResolvedValue(false);
});

describe("GET /api/demo-mode/status", () => {
  it("does not exist in production", async () => {
    mocks.demo.value = false;
    expect((await GET()).status).toBe(404);
  });

  it("reports ready or resetting", async () => {
    expect(await (await GET()).json()).toEqual({ ok: true, data: { state: "ready" } });
    mocks.resetting.mockResolvedValue(true);
    expect(await (await GET()).json()).toEqual({ ok: true, data: { state: "resetting" } });
  });

  it("answers 503 when Redis cannot be read", async () => {
    mocks.resetting.mockRejectedValue(new Error("redis down"));
    expect((await GET()).status).toBe(503);
  });
});
