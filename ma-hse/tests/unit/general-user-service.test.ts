import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
  role: { findUnique: vi.fn() },
  plant: { count: vi.fn() },
  userPlantRole: { deleteMany: vi.fn(), create: vi.fn() },
  transaction: vi.fn(),
  audit: vi.fn(),
  hash: vi.fn(),
  sendTemporaryPassword: vi.fn(),
  loggerError: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: mocks.transaction } }));
vi.mock("@/lib/audit", () => ({ writeAuditLog: mocks.audit }));
vi.mock("bcryptjs", () => ({ hash: mocks.hash }));
vi.mock("@/lib/services/email-service", () => ({ EmailService: { sendTemporaryPassword: mocks.sendTemporaryPassword } }));
vi.mock("@/lib/logger", () => ({ logger: { error: mocks.loggerError, warn: vi.fn(), info: vi.fn() } }));

import { saveGeneralUser } from "@/lib/services/general-user-service";

const PLANT_ID = "11111111-1111-4111-8111-111111111111";
const baseInput = {
  email: "ana@example.com", name: "Ana Silva", language: "pt" as const,
  role: "N3_SAFETY" as const, plantIds: [PLANT_ID], isActive: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  const tx = { user: mocks.user, role: mocks.role, plant: mocks.plant, userPlantRole: mocks.userPlantRole };
  mocks.transaction.mockImplementation(async (callback: (client: typeof tx) => unknown) => callback(tx));
  mocks.hash.mockResolvedValue("hashed");
  mocks.user.findUnique.mockResolvedValue(null);
  mocks.role.findUnique.mockResolvedValue({ id: "role-n3", code: "N3_SAFETY" });
  mocks.plant.count.mockResolvedValue(1);
  mocks.user.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "user-1", ...data }));
  mocks.user.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "user-1", ...data }));
  mocks.sendTemporaryPassword.mockResolvedValue(undefined);
});

describe("saveGeneralUser password delivery", () => {
  it("creates a new user without password with a temporary password and emails it", async () => {
    const result = await saveGeneralUser(baseInput, "actor-n0");

    const temporaryPassword = mocks.hash.mock.calls[0][0] as string;
    expect(temporaryPassword.length).toBeGreaterThanOrEqual(8);
    expect(mocks.user.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ passwordHash: "hashed", forcePasswordChange: true }),
    });
    expect(mocks.sendTemporaryPassword).toHaveBeenCalledWith({
      to: "ana@example.com",
      userName: "Ana Silva",
      temporaryPassword,
      loginUrl: "http://localhost:3000/login",
      language: "pt",
      scenario: "create",
    });
    expect(result).toEqual({ user: { id: "user-1" }, passwordDelivery: "TEMP_EMAILED", generatedPassword: null });
  });

  it("keeps the user and returns the temporary password when the email fails", async () => {
    mocks.sendTemporaryPassword.mockRejectedValue(new Error("smtp down"));

    const result = await saveGeneralUser(baseInput, "actor-n0");

    const temporaryPassword = mocks.hash.mock.calls[0][0] as string;
    expect(mocks.user.create).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ user: { id: "user-1" }, passwordDelivery: "TEMP_MANUAL", generatedPassword: temporaryPassword });
    expect(mocks.loggerError).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "user-1", errorName: "Error" }),
      "failed_to_send_temporary_password_email",
    );
    expect(JSON.stringify(mocks.loggerError.mock.calls)).not.toContain("ana@example.com");
  });

  it("does not email when the N0 sets the initial password", async () => {
    const result = await saveGeneralUser({ ...baseInput, password: "Initial-Pass-1" }, "actor-n0");

    expect(mocks.hash).toHaveBeenCalledWith("Initial-Pass-1", 12);
    expect(mocks.user.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ passwordHash: "hashed", forcePasswordChange: true }),
    });
    expect(mocks.sendTemporaryPassword).not.toHaveBeenCalled();
    expect(result).toEqual({ user: { id: "user-1" }, passwordDelivery: "CUSTOM_SET", generatedPassword: null });
  });

  it("keeps the current password and does not email when editing without a password", async () => {
    const existing = {
      id: "user-1", email: "ana@example.com", name: "Ana", isActive: true, passwordHash: "old",
      plantRoles: [{ plantId: PLANT_ID, role: { code: "N3_SAFETY" } }],
    };
    mocks.user.findUnique.mockImplementation(async ({ where }: { where: { id?: string; email?: string } }) =>
      where.id === "user-1" || where.email === "ana@example.com" ? existing : null);

    const result = await saveGeneralUser(baseInput, "actor-n0", "user-1");

    expect(mocks.hash).not.toHaveBeenCalled();
    expect(mocks.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: expect.not.objectContaining({ passwordHash: expect.anything() }),
    });
    expect(mocks.sendTemporaryPassword).not.toHaveBeenCalled();
    expect(result).toEqual({ user: { id: "user-1" }, passwordDelivery: "UNCHANGED", generatedPassword: null });
  });
});
