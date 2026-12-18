// Production side: is the demo instance up? Cached for 3 s so it costs one call per few seconds.
import type { DemoUpstreamState } from "@/lib/demo-routing";

const CACHE_MS = 3_000;
const TIMEOUT_MS = 1_000;
let cache: { state: DemoUpstreamState; at: number } | null = null;

export function resetDemoUpstreamCache() {
  cache = null;
}

export async function readDemoUpstreamState(
  upstreamUrl: string,
  now = Date.now(),
  fetchImpl: typeof fetch = fetch,
): Promise<DemoUpstreamState> {
  if (cache && now - cache.at < CACHE_MS) return cache.state;
  let state: DemoUpstreamState = "down";
  try {
    const response = await fetchImpl(new URL("/api/demo-mode/status", upstreamUrl), {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    const body = (await response.json().catch(() => null)) as { data?: { state?: string } } | null;
    const reported = body?.data?.state;
    if (response.ok && (reported === "ready" || reported === "resetting")) state = reported;
  } catch {
    state = "down";
  }
  cache = { state, at: now };
  return state;
}
