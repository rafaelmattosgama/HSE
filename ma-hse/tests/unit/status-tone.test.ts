import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CommunicationStatus } from "@prisma/client";
import { StatusBadge } from "@/components/ui/status-badge";
import { SifPsifBadge } from "@/components/feature/sif-psif-badge";
import { normalizeCommunicationStatus } from "@/lib/helpers";
import { getSifPsifResultLabel } from "@/lib/sewo-sif-psif";
import { actionStatusTone, communicationStatusTone, STATUS_TONE_CLASS, validationDecisionTone } from "@/lib/status-tone";

const statusBadge = (props: ComponentProps<typeof StatusBadge>) => renderToStaticMarkup(createElement(StatusBadge, props));
const sifPsifBadge = (props: ComponentProps<typeof SifPsifBadge>) => renderToStaticMarkup(createElement(SifPsifBadge, props));
const communicationTone = (status: CommunicationStatus) => communicationStatusTone(normalizeCommunicationStatus(status));

describe("status tones", () => {
  it("gives open, ongoing and closed the same tone in communications and actions", () => {
    expect(communicationTone(CommunicationStatus.VALID_OPEN)).toBe(actionStatusTone("OPEN"));
    expect(communicationTone(CommunicationStatus.ONGOING)).toBe(actionStatusTone("ONGOING"));
    expect(communicationTone(CommunicationStatus.CLOSED)).toBe(actionStatusTone("closed"));
    expect(actionStatusTone("OPEN")).toBe("danger");
  });

  it("keeps communications awaiting validation neutral", () => {
    expect(communicationTone(CommunicationStatus.SUBMITTED)).toBe("neutral");
    expect(communicationTone(CommunicationStatus.PENDING_VALIDATION)).toBe("neutral");
  });

  it("maps validation decisions to success and danger", () => {
    expect(validationDecisionTone("APPROVED")).toBe("success");
    expect(validationDecisionTone("REJECTED")).toBe("danger");
  });

  it("renders a status chip with the classes of its tone", () => {
    const html = statusBadge({ tone: "danger", children: "Open" });
    for (const className of STATUS_TONE_CLASS.danger.split(" ")) expect(html).toContain(className);
    expect(html).toContain(">Open</span>");
  });
});

describe("SIF/PSIF badge", () => {
  it("uses one style per result on every screen", () => {
    expect(sifPsifBadge({ result: "SIF", children: "SIF" })).toContain("bg-red-600");
    expect(sifPsifBadge({ result: "PSIF", children: "PSIF" })).toContain("bg-amber-300");
    expect(sifPsifBadge({ result: "NO_PSIF", children: "No PSIF" })).toContain("bg-slate-100");
    expect(sifPsifBadge({ result: "PENDING", children: "Pending" })).toContain("bg-white");
  });

  it("labels each result from the S-EWO dictionary", () => {
    const ui = { sifResult: "SIF!", psifResult: "PSIF!", noPsifResult: "No PSIF!", pendingResult: "Pending!" };
    expect(["SIF", "PSIF", "NO_PSIF", "PENDING"].map((result) => getSifPsifResultLabel(result as "SIF", ui))).toEqual(["SIF!", "PSIF!", "No PSIF!", "Pending!"]);
  });
});
