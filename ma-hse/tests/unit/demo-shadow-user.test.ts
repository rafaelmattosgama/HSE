import { OnboardingStatus, RoleCode } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Binding = { id: string; userId: string; plantId: string | null; roleId: string };
const db = vi.hoisted(() => ({
  users: new Map<string, Record<string, unknown>>(),
  bindings: [] as Array<{ id: string; userId: string; plantId: string | null; roleId: string }>,
  nextId: 0,
}));
const cookieValue = vi.hoisted(() => ({ value: undefined as string | undefined }));

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (cookieValue.value ? { value: cookieValue.value } : undefined) }) }));
vi.mock("@/lib/prisma", () => {
  const tx = {
    user: {
      updateMany: vi.fn(async ({ where, data }: { where: { email: string; NOT: { id: string } }; data: { email: null } }) => {
        for (const [id, user] of db.users) if (user.email === where.email && id !== where.NOT.id) user.email = data.email;
      }),
      upsert: vi.fn(async ({ where, update, create }: { where: { id: string }; update: object; create: { id: string } }) => {
        const current = db.users.get(where.id);
        db.users.set(where.id, current ? { ...current, ...update } : { ...create });
      }),
    },
    userPlantRole: {
      deleteMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) => {
        db.bindings = db.bindings.filter((binding) => !where.id.in.includes(binding.id));
      }),
      createMany: vi.fn(async ({ data }: { data: Array<Omit<Binding, "id">> }) => {
        for (const row of data) db.bindings.push({ id: `b${db.nextId++}`, ...row });
      }),
    },
  };
  return {
    prisma: {
      plant: { findMany: vi.fn(async () => [{ id: "p-lis" }, { id: "p-opo" }]) },
      role: {
        findMany: vi.fn(async ({ where }: { where: { code: { in: string[] } } }) =>
          [{ id: "r-n1", code: "N1_CORPORATE" }, { id: "r-n3", code: "N3_SAFETY" }].filter((role) => where.code.in.includes(role.code))),
      },
      user: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
          const user = db.users.get(where.id);
          return user ? { ...user, plantRoles: db.bindings.filter((binding) => binding.userId === where.id) } : null;
        }),
      },
      $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    },
  };
});

import { prisma } from "@/lib/prisma";
import { signDemoPass, type DemoPass } from "@/lib/demo-pass";
import { ensureDemoShadowUser, syncDemoShadowFromRequest } from "@/lib/demo-shadow-user";

const pass: DemoPass = { v: 1, uid: "u1", authTime: 100, name: "Ana Real", email: "ana@example.com", language: "pt", roles: [{ role: RoleCode.N3_SAFETY, scope: "PLANTS" }] };

beforeEach(() => {
  db.users.clear();
  db.bindings = [];
  cookieValue.value = undefined;
  vi.mocked(prisma.$transaction).mockClear();
});

describe("ensureDemoShadowUser", () => {
  it("creates the shadow account with the real id, no password, the tour dismissed and roles on both demo plants", async () => {
    expect(await ensureDemoShadowUser(pass)).toBe("synced");
    expect(db.users.get("u1")).toMatchObject({
      id: "u1", name: "Ana Real", email: "ana@example.com", language: "pt", passwordHash: null,
      onboardingStatus: OnboardingStatus.DISMISSED, onboardingVersion: 1,
    });
    expect(db.bindings.map((binding) => `${binding.plantId}:${binding.roleId}`).sort()).toEqual(["p-lis:r-n3", "p-opo:r-n3"]);
  });

  it("writes nothing when the account is already up to date", async () => {
    await ensureDemoShadowUser(pass);
    vi.mocked(prisma.$transaction).mockClear();
    expect(await ensureDemoShadowUser(pass)).toBe("unchanged");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("wipes a password set on the shadow account in the demo", async () => {
    await ensureDemoShadowUser(pass);
    const shadow = db.users.get("u1")!;
    shadow.passwordHash = "$2a$10$set-by-a-colleague-in-the-demo";
    shadow.forcePasswordChange = true;
    expect(await ensureDemoShadowUser(pass)).toBe("synced");
    expect(db.users.get("u1")).toMatchObject({ passwordHash: null, forcePasswordChange: false });
    expect(await ensureDemoShadowUser(pass)).toBe("unchanged");
  });

  it("treats a forced password change alone as a change", async () => {
    await ensureDemoShadowUser(pass);
    db.users.get("u1")!.forcePasswordChange = true;
    expect(await ensureDemoShadowUser(pass)).toBe("synced");
    expect(db.users.get("u1")?.forcePasswordChange).toBe(false);
  });

  it("replaces roles when the production profile changed", async () => {
    await ensureDemoShadowUser(pass);
    await ensureDemoShadowUser({ ...pass, roles: [{ role: RoleCode.N1_CORPORATE, scope: "GLOBAL" }] });
    expect(db.bindings.map((binding) => `${binding.plantId}:${binding.roleId}`)).toEqual(["null:r-n1"]);
  });

  it("frees the email when another demo account already uses it", async () => {
    db.users.set("other", { id: "other", email: "ana@example.com", name: "Old", language: "en", isActive: true });
    await ensureDemoShadowUser(pass);
    expect(db.users.get("other")?.email).toBeNull();
    expect(db.users.get("u1")?.email).toBe("ana@example.com");
  });
});

describe("syncDemoShadowFromRequest", () => {
  it("syncs only with a pass for the current login", async () => {
    cookieValue.value = signDemoPass(pass, process.env.NEXTAUTH_SECRET!);
    await syncDemoShadowFromRequest({ sub: "u1", authTime: 999 });
    expect(db.users.size).toBe(0);
    await syncDemoShadowFromRequest({ sub: "u1", authTime: 100 });
    expect(db.users.get("u1")).toBeTruthy();
  });

  it("does nothing without a cookie", async () => {
    await syncDemoShadowFromRequest({ sub: "u1", authTime: 100 });
    expect(db.users.size).toBe(0);
  });
});
