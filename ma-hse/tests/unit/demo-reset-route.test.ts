import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  begin: vi.fn(), complete: vi.fn(async () => ({ durationMs: 1 })), session: vi.fn(), after: vi.fn(), demo: { value: true },
}));
vi.mock("@/lib/demo-reset", () => ({
  beginDemoReset: mocks.begin,
  completeDemoReset: mocks.complete,
  DemoResetInProgressError: class DemoResetInProgressError extends Error {},
}));
vi.mock("@/lib/demo-mode", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/demo-mode")>()),
  isDemoMode: () => mocks.demo.value,
}));
vi.mock("@/lib/auth/session", () => ({ getServerAuthSession: mocks.session }));
vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/server")>()), after: mocks.after }));

import { DemoResetInProgressError } from "@/lib/demo-reset";
import { POST } from "@/app/api/demo/reset/route";

beforeEach(() => {
  mocks.demo.value = true;
  mocks.begin.mockReset().mockResolvedValue(undefined);
  mocks.session.mockReset().mockResolvedValue({ user: { id: "u1" } });
  mocks.after.mockReset();
});

describe("POST /api/demo/reset", () => {
  it("does not exist outside the demo instance", async () => {
    mocks.demo.value = false;
    expect((await POST()).status).toBe(404);
  });

  it("requires a session", async () => {
    mocks.session.mockResolvedValue(null);
    expect((await POST()).status).toBe(401);
  });

  it("lets any demo user start a reset, which finishes in the background", async () => {
    const response = await POST();
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ ok: true, data: { redirectTo: "/app/demo-lis/dashboards" } });
    expect(mocks.begin).toHaveBeenCalledWith("u1");
    expect(mocks.after).toHaveBeenCalledTimes(1);
    await mocks.after.mock.calls[0][0]();
    expect(mocks.complete).toHaveBeenCalledWith("u1");
  });

  it("answers 409 while another reset runs", async () => {
    mocks.begin.mockRejectedValue(new DemoResetInProgressError("busy"));
    const response = await POST();
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ errorCode: "DEMO_RESET_IN_PROGRESS" });
  });

  it("reports a failed start without leaking details", async () => {
    mocks.begin.mockRejectedValue(new Error("connection refused at 10.0.0.5:6379"));
    const response = await POST();
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("10.0.0.5");
  });
});
