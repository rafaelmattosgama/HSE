import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ env: { TOKEN_PEPPER: "pepper-one-1234567890" } }));

vi.mock("@/lib/env", () => ({ env: mocks.env }));

import { openPlantToken, sealPlantToken } from "@/lib/plant-token-crypto";

describe("plant token sealing", () => {
  beforeEach(() => {
    mocks.env.TOKEN_PEPPER = "pepper-one-1234567890";
  });

  it("opens what it sealed and never keeps the token in clear", () => {
    const sealed = sealPlantToken("abc123");
    expect(sealed).not.toContain("abc123");
    expect(openPlantToken(sealed)).toBe("abc123");
  });

  it("uses a fresh IV every time", () => {
    expect(sealPlantToken("same-token")).not.toBe(sealPlantToken("same-token"));
  });

  it("returns null instead of throwing when TOKEN_PEPPER changed", () => {
    const sealed = sealPlantToken("abc123");
    mocks.env.TOKEN_PEPPER = "pepper-two-1234567890";
    expect(openPlantToken(sealed)).toBeNull();
  });

  it.each([null, undefined, "", "not-base64!!", "AAAA"])("returns null for an unreadable copy (%j)", (value) => {
    expect(openPlantToken(value)).toBeNull();
  });
});
