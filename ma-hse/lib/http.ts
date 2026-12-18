import { ZodError, ZodSchema } from "zod";
import { fail } from "@/lib/api";
import { env } from "@/lib/env";

export async function parseBody<T>(request: Request, schema: ZodSchema<T>) {
  try {
    const json = await request.json();
    return {
      data: schema.parse(json),
    };
  } catch (error) {
    if (error instanceof ZodError) {
      const firstIssue = error.issues[0];
      const field = firstIssue?.path?.join(".");
      const detail = firstIssue?.message ?? "Invalid payload";
      const message = field ? `${field}: ${detail}` : detail;

      return {
        error: fail("INVALID_INPUT", message, 422),
      };
    }

    return {
      error: fail("INVALID_INPUT", error instanceof Error ? error.message : "Invalid payload", 422),
    };
  }
}

function configuredOrigins() {
  const origins = new Set<string>();
  for (const value of [env.APP_URL, env.NEXTAUTH_URL, env.NEXT_PUBLIC_APP_URL]) {
    if (!value) continue;
    try {
      origins.add(new URL(value).origin);
    } catch {
      // ignore invalid configured value
    }
  }
  return origins;
}

/**
 * Accepts only the site's own origin: the Origin host equals the Host header, or the
 * Origin equals the configured app origin (needed behind a rewrite to another process,
 * where Host is the internal one). x-forwarded-host is deliberately not trusted.
 */
export function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");

  if (!origin) {
    return false;
  }

  try {
    const originUrl = new URL(origin);
    if (host && originUrl.host === host) {
      return true;
    }
    return originUrl.origin !== "null" && configuredOrigins().has(originUrl.origin);
  } catch {
    return false;
  }
}
