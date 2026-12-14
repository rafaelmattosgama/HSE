import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MaxMascot, type MaxMascotSize } from "@/components/feature/max-mascot";

describe("MaxMascot image", () => {
  it.each<[MaxMascotSize, string]>([
    ["avatar", "22px"],
    ["header", "40px"],
    ["launcher", "88px"],
  ])("asks the image optimiser for a %s-sized file and loads it lazily", (size, sizes) => {
    const html = renderToStaticMarkup(createElement(MaxMascot, { size }));

    expect(html).toContain(`sizes="${sizes}"`);
    expect(html).toContain('loading="lazy"');
  });
});
