import { describe, expect, it } from "vitest";
import { sewoCauseCode } from "@/lib/sewo-cause-code";

describe("sewoCauseCode", () => {
  it("derives a stable, accent-free code from the catalog item text", () => {
    expect(sewoCauseCode("6.5 Failure / breakage")).toBe("6-5-failure-breakage");
    expect(sewoCauseCode("3.2 Não usou EPI")).toBe("3-2-nao-usou-epi");
    expect(sewoCauseCode("  3.2  NÃO usou   EPI ")).toBe("3-2-nao-usou-epi");
  });

  it("returns null for empty input", () => {
    expect(sewoCauseCode(null)).toBeNull();
    expect(sewoCauseCode("  ")).toBeNull();
    expect(sewoCauseCode("---")).toBeNull();
  });
});
