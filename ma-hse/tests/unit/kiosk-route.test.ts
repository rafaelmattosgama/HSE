import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { escapeHtml } from "@/lib/html";

const plantMock = vi.hoisted(() => ({
  getPlantByCode: vi.fn(),
}));

const rateLimitMock = vi.hoisted(() => ({
  consumeRateLimit: vi.fn(),
}));

const tokenMock = vi.hoisted(() => ({
  verifyPlantToken: vi.fn(),
}));

const loggerMock = vi.hoisted(() => ({
  logger: {
    warn: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/lib/plant", () => plantMock);
vi.mock("@/lib/rate-limit", () => rateLimitMock);
vi.mock("@/lib/auth/plant-token", () => tokenMock);
vi.mock("@/lib/logger", () => loggerMock);

import { GET } from "@/app/(public)/r/[plantCode]/kiosk/route";

describe("escapeHtml", () => {
  it("escapes the five HTML-significant characters", () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe("&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;");
  });
});

describe("public kiosk route", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("escapes the stored plant name and the link parameters in the kiosk page", async () => {
    plantMock.getPlantByCode.mockResolvedValue({ id: "plant-1", code: "lis", name: `<img src=x onerror="alert(1)">` });
    rateLimitMock.consumeRateLimit.mockResolvedValue({ allowed: true });
    tokenMock.verifyPlantToken.mockResolvedValue({ id: "token-1" });

    const token = `abc"><script>x</script>`;
    const response = await GET(
      new NextRequest(`http://localhost/r/lis/kiosk?t=${encodeURIComponent(token)}`),
      { params: Promise.resolve({ plantCode: "lis" }) },
    );
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; - Safety Kiosk");
    expect(html).toContain(`href="/r/lis/report?t=${encodeURIComponent(token)}"`);
    expect(tokenMock.verifyPlantToken).toHaveBeenCalledWith({
      plantId: "plant-1",
      type: "KIOSK",
      token,
      rememberValue: true,
    });
  });
});
