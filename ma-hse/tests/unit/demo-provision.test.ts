import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ spawn: vi.fn(), raw: vi.fn(), exec: vi.fn() }));
vi.mock("node:child_process", () => ({ spawnSync: mocks.spawn }));
vi.mock("@prisma/client", () => ({
  PrismaClient: class PrismaClient {
    $queryRaw = mocks.raw;
    $executeRawUnsafe = mocks.exec;
    $disconnect = vi.fn(async () => undefined);
  },
}));

const ran = { ok: { status: 0, signal: null }, failed: { status: 1, signal: null } };

async function provision() {
  const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
  vi.resetModules();
  await import("@/scripts/demo-provision");
  await vi.waitFor(() => expect(exit).toHaveBeenCalled());
  return exit.mock.calls[0]?.[0];
}

const dropped = () => mocks.exec.mock.calls.some(([sql]) => String(sql).startsWith("DROP DATABASE"));

beforeEach(() => {
  mocks.spawn.mockReset();
  mocks.raw.mockReset().mockResolvedValue([{ found: 1 }]);
  mocks.exec.mockReset().mockResolvedValue(0);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("npm run db:demo:provision", () => {
  it("recreates the demo database when the migrations fail, then seeds", async () => {
    mocks.spawn.mockReturnValueOnce(ran.failed).mockReturnValue(ran.ok);
    expect(await provision()).toBe(0);
    expect(dropped()).toBe(true);
    expect(mocks.spawn).toHaveBeenCalledTimes(3);
  });

  it("does not drop the database when npx cannot be started, and says so", async () => {
    mocks.spawn.mockReturnValue({ status: null, signal: null, error: new Error("spawn npx ENOENT") });
    expect(await provision()).toBe(1);
    expect(dropped()).toBe(false);
    expect(console.error).toHaveBeenCalledWith(expect.stringMatching(/não correram: não foi possível correr "npx": spawn npx ENOENT/));
  });

  it("does not drop the database when the migration is killed by a signal", async () => {
    mocks.spawn.mockReturnValue({ status: null, signal: "SIGKILL" });
    expect(await provision()).toBe(1);
    expect(dropped()).toBe(false);
    expect(console.error).toHaveBeenCalledWith(expect.stringMatching(/sinal SIGKILL/));
  });

  it("reports a seed that failed with its exit code", async () => {
    mocks.spawn.mockReturnValueOnce(ran.ok).mockReturnValueOnce({ status: 3, signal: null });
    expect(await provision()).toBe(1);
    expect(console.error).toHaveBeenCalledWith(expect.stringMatching(/dados demo falhou \("npx" terminou com o código 3\)/));
  });
});
