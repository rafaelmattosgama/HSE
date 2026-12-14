import { cache } from "react";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth/options";

export async function getServerAuthSession() {
  return getServerSession(authOptions);
}

/**
 * The session for server components (layouts, templates and pages), read once per request.
 * One navigation renders the secure layout, the plant layout, the template and the page, and
 * each needs the session; the session callback runs two queries every time it is read.
 * Route handlers and server actions keep `getServerAuthSession`, which always reads afresh.
 * Outside a React server render (tests, route handlers) `cache` does not memoise.
 */
export const getRequestSession = cache(getServerAuthSession);
