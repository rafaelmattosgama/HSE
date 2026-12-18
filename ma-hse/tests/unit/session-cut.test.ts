import { describe, expect, it, vi } from "vitest";
import { isCutByRestore } from "@/lib/auth/session-cut";

describe("isCutByRestore", () => {
  it("cuts a token issued before the restore, by authTime first and iat as the fallback", async () => {
    const read = vi.fn(async () => 2_000_000);
    expect(await isCutByRestore({ authTime: 1_000, iat: 3_000 }, read)).toBe(true);
    expect(await isCutByRestore({ authTime: 3_000, iat: 1_000 }, read)).toBe(false);
    expect(await isCutByRestore({ iat: 1_000 }, read)).toBe(true);
    expect(await isCutByRestore({ iat: 2_000 }, read)).toBe(false);
  });

  it("keeps the token when there is no cut-off", async () => {
    expect(await isCutByRestore({ authTime: 1 }, vi.fn(async () => null))).toBe(false);
  });

  it("does not read the cut-off for a token without an issue time", async () => {
    const read = vi.fn(async () => 2_000_000);
    expect(await isCutByRestore({}, read)).toBe(false);
    expect(read).not.toHaveBeenCalled();
  });
});
