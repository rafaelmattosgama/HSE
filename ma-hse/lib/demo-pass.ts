// The demo-mode cookie: who is in demo mode and with which demo roles, signed with a key
// derived from NEXTAUTH_SECRET and bound to one login (uid + authTime). Server only.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { DemoRoleGrant } from "@/lib/demo-roles";

export const DEMO_PASS_COOKIE = "maxsafety_demo";
const KEY_LABEL = "maxsafety-demo-pass";

export type DemoPass = {
  v: 1;
  uid: string;
  authTime: number;
  name: string;
  email: string | null;
  language: string;
  roles: DemoRoleGrant[];
};

function signature(payload: string, secret: string) {
  const key = createHmac("sha256", secret).update(KEY_LABEL).digest();
  return createHmac("sha256", key).update(payload).digest("base64url");
}

export function signDemoPass(pass: DemoPass, secret: string) {
  const payload = Buffer.from(JSON.stringify(pass)).toString("base64url");
  return `${payload}.${signature(payload, secret)}`;
}

export function verifyDemoPass(value: string | null | undefined, secret: string): DemoPass | null {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [payload, actual] = parts;
  const expected = Buffer.from(signature(payload, secret));
  const received = Buffer.from(actual);
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
  try {
    const pass = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as DemoPass;
    if (pass?.v !== 1 || typeof pass.uid !== "string" || typeof pass.authTime !== "number" || !Array.isArray(pass.roles)) {
      return null;
    }
    return pass;
  } catch {
    return null;
  }
}

/** A pass only counts for the login it was issued in: a new sign-in gets a new authTime. */
export function isDemoPassForSession(
  pass: DemoPass | null,
  token: { sub?: string | null; authTime?: number | null } | null | undefined,
): pass is DemoPass {
  return Boolean(
    pass && token?.sub && pass.uid === token.sub && typeof token.authTime === "number" && pass.authTime === token.authTime,
  );
}

export function demoPassCookieOptions(appUrl: string) {
  return { httpOnly: true, sameSite: "lax" as const, path: "/", secure: appUrl.startsWith("https://") };
}
