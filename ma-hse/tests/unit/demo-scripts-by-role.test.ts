import { describe, expect, it } from "vitest";
import { getDemoTrainingScript, resolveDemoScript } from "@/lib/demo-mode";
import { rootMetadata } from "@/lib/page-metadata";

describe("demo scripts by role", () => {
  it("offers the training of the highest scripted role", () => {
    expect(getDemoTrainingScript(["N3_SAFETY", "N0_ADMIN"])).toBe("demo-training-n0");
    expect(getDemoTrainingScript(["N1_CORPORATE"])).toBe("demo-training-n1");
    expect(getDemoTrainingScript(["N3_SAFETY"])).toBe("demo-training-n3");
    expect(getDemoTrainingScript(["N4_SUPERVISOR"])).toBeNull();
  });

  it("accepts the presentation for everyone and only the user's own training", () => {
    expect(resolveDemoScript("demo-presentation", ["N5_OPERATOR"])).toBe("demo-presentation");
    expect(resolveDemoScript("demo-training-n3", ["N3_SAFETY"])).toBe("demo-training-n3");
    expect(resolveDemoScript("demo-training-n0", ["N3_SAFETY"])).toBeNull();
    expect(resolveDemoScript(undefined, ["N3_SAFETY"])).toBeNull();
    expect(resolveDemoScript("anything", ["N0_ADMIN"])).toBeNull();
  });
});

describe("rootMetadata", () => {
  it("prefixes every title with DEMO in demo mode", () => {
    expect(rootMetadata(true).title).toEqual({ default: "DEMO · MAx Safety", template: "DEMO · %s · MAx Safety" });
    expect(rootMetadata(false).title).toEqual({ default: "MAx Safety", template: "%s · MAx Safety" });
  });
});
