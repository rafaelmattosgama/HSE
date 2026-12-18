import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ demo: { value: true }, sync: vi.fn(async () => undefined), transaction: vi.fn() }));
vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env")>();
  return { env: new Proxy(actual.env, { get: (target, key) => (key === "DEMO_MODE" ? mocks.demo.value : Reflect.get(target, key)) }) };
});
vi.mock("@/lib/demo-shadow-user", () => ({ syncDemoShadowFromRequest: mocks.sync }));
vi.mock("@/lib/prisma", () => ({
  prisma: { $transaction: mocks.transaction, user: { findUnique: vi.fn() }, userPlantRole: { findMany: vi.fn() } },
}));

import { authOptions } from "@/lib/auth/options";

describe("session callback in the demo instance", () => {
  it("syncs the shadow account before reading the roles", async () => {
    mocks.transaction.mockResolvedValue([{ name: "Ana", forcePasswordChange: false, language: "pt" }, []]);
    const token = { sub: "u1", authTime: 100 };
    await authOptions.callbacks!.session!({ session: { user: {}, expires: "2099-01-01" }, token } as never);
    expect(mocks.sync).toHaveBeenCalledWith(token);
  });

  it("never issues a session: sign-in is refused in the demo and allowed in production", async () => {
    const signIn = authOptions.callbacks?.signIn;
    expect(signIn).toBeTypeOf("function");
    const attempt = { user: { id: "u1" }, account: { provider: "credentials", type: "credentials", providerAccountId: "u1" } } as never;
    mocks.demo.value = true;
    expect(await signIn!(attempt)).toBe(false);
    mocks.demo.value = false;
    expect(await signIn!(attempt)).toBe(true);
    mocks.demo.value = true;
  });

  it("does not sync in production", async () => {
    mocks.demo.value = false;
    mocks.sync.mockClear();
    mocks.transaction.mockResolvedValue([{ name: "Ana", forcePasswordChange: false, language: "pt" }, []]);
    await authOptions.callbacks!.session!({ session: { user: {}, expires: "2099-01-01" }, token: { sub: "u1" } } as never);
    expect(mocks.sync).not.toHaveBeenCalled();
  });
});
