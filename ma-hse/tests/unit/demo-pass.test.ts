import { RoleCode } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { demoPassCookieOptions, isDemoPassForSession, signDemoPass, verifyDemoPass, type DemoPass } from "@/lib/demo-pass";

const secret = "test-secret-1234567890";
const pass: DemoPass = {
  v: 1,
  uid: "user-1",
  authTime: 1_700_000_000,
  name: "Ana Real",
  email: "ana@example.com",
  language: "pt",
  roles: [{ role: RoleCode.N3_SAFETY, scope: "PLANTS" }],
};

describe("demo pass", () => {
  it("round-trips a signed pass", () => {
    expect(verifyDemoPass(signDemoPass(pass, secret), secret)).toEqual(pass);
  });

  it("rejects a tampered payload, another secret and malformed values", () => {
    const value = signDemoPass(pass, secret);
    const [, signature] = value.split(".");
    const forged = Buffer.from(JSON.stringify({ ...pass, roles: [{ role: "N0_ADMIN", scope: "GLOBAL" }] })).toString("base64url");
    expect(verifyDemoPass(`${forged}.${signature}`, secret)).toBeNull();
    expect(verifyDemoPass(value, "another-secret-123456")).toBeNull();
    expect(verifyDemoPass("", secret)).toBeNull();
    expect(verifyDemoPass(undefined, secret)).toBeNull();
    expect(verifyDemoPass("a.b.c", secret)).toBeNull();
    expect(verifyDemoPass("not-a-pass", secret)).toBeNull();
  });

  it("only matches the session it was issued for", () => {
    expect(isDemoPassForSession(pass, { sub: "user-1", authTime: 1_700_000_000 })).toBe(true);
    expect(isDemoPassForSession(pass, { sub: "user-2", authTime: 1_700_000_000 })).toBe(false);
    expect(isDemoPassForSession(pass, { sub: "user-1", authTime: 1_700_000_001 })).toBe(false);
    expect(isDemoPassForSession(pass, { sub: "user-1" })).toBe(false);
    expect(isDemoPassForSession(pass, null)).toBe(false);
    expect(isDemoPassForSession(null, { sub: "user-1", authTime: 1_700_000_000 })).toBe(false);
  });

  it("uses secure cookies on https only", () => {
    expect(demoPassCookieOptions("https://maxsafety.example")).toEqual({ httpOnly: true, sameSite: "lax", path: "/", secure: true });
    expect(demoPassCookieOptions("http://localhost:3000").secure).toBe(false);
  });
});
