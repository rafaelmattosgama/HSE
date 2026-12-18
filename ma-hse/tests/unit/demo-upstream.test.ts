import { beforeEach, describe, expect, it, vi } from "vitest";
import { readDemoUpstreamState, resetDemoUpstreamCache } from "@/lib/demo-upstream";

const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

beforeEach(() => resetDemoUpstreamCache());

describe("readDemoUpstreamState", () => {
  it("reads the state the demo instance reports", async () => {
    expect(await readDemoUpstreamState("http://app-demo:3000", 1_000, reply(200, { ok: true, data: { state: "ready" } }))).toBe("ready");
    resetDemoUpstreamCache();
    expect(await readDemoUpstreamState("http://app-demo:3000", 1_000, reply(200, { ok: true, data: { state: "resetting" } }))).toBe("resetting");
  });

  it("treats errors, timeouts and unknown answers as down", async () => {
    expect(await readDemoUpstreamState("http://app-demo:3000", 1_000, reply(503, {}))).toBe("down");
    resetDemoUpstreamCache();
    expect(await readDemoUpstreamState("http://app-demo:3000", 1_000, vi.fn(async () => { throw new Error("ECONNREFUSED"); }))).toBe("down");
  });

  it("caches the answer for 3 seconds", async () => {
    const fetchImpl = reply(200, { ok: true, data: { state: "ready" } });
    await readDemoUpstreamState("http://app-demo:3000", 1_000, fetchImpl);
    await readDemoUpstreamState("http://app-demo:3000", 3_999, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await readDemoUpstreamState("http://app-demo:3000", 4_000, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
