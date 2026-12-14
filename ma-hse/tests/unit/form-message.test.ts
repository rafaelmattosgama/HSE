// @vitest-environment jsdom

import { createElement } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { FormMessage } from "@/components/ui/form-message";

describe("FormMessage", () => {
  afterEach(() => cleanup());

  it("announces errors immediately with role alert", () => {
    render(createElement(FormMessage, { tone: "error", className: "text-red-700" }, "Failed to save."));

    const message = screen.getByRole("alert");
    expect(message.textContent).toBe("Failed to save.");
    expect(message.className).toBe("text-red-700");
  });

  it("announces other messages politely with role status by default", () => {
    const props = { id: "save-result", "data-onboarding": "saved" };
    render(createElement(FormMessage, props, "Saved."));

    const message = screen.getByRole("status");
    expect(message.textContent).toBe("Saved.");
    expect(message.id).toBe("save-result");
    expect(message.getAttribute("data-onboarding")).toBe("saved");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
