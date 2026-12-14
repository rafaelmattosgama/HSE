// @vitest-environment jsdom

import { createElement } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("next-intl", () => ({ useLocale: () => "pt" }));

import { ChangePasswordForm } from "@/components/feature/change-password-form";
import { UserSettingsPanel } from "@/components/feature/user-settings-panel";
import { SearchableEmployeeSelect } from "@/components/ui/searchable-employee-select";

function passwordInputs(container: HTMLElement) {
  return Array.from(container.querySelectorAll<HTMLInputElement>("input[type='password']"));
}

function expectFieldError(input: HTMLInputElement, text: string) {
  expect(input.getAttribute("aria-invalid")).toBe("true");
  const describedBy = input.getAttribute("aria-describedby");
  expect(describedBy).toBeTruthy();
  const message = document.getElementById(describedBy!);
  expect(message?.textContent).toBe(text);
  expect(message?.getAttribute("role")).toBe("alert");
}

describe("form field errors", () => {
  afterEach(() => cleanup());

  it("marks the confirmation field invalid when the new passwords differ (mandatory change)", () => {
    const { container } = render(createElement(ChangePasswordForm));
    const [current, next, confirm] = passwordInputs(container);

    fireEvent.change(current, { target: { value: "old-password" } });
    fireEvent.change(next, { target: { value: "new-password-1" } });
    fireEvent.change(confirm, { target: { value: "new-password-2" } });
    fireEvent.submit(container.querySelector("form")!);

    expectFieldError(confirm, "A confirmação da nova palavra-passe não coincide.");
    expect(next.hasAttribute("aria-invalid")).toBe(false);

    fireEvent.change(confirm, { target: { value: "new-password-1" } });
    expect(confirm.hasAttribute("aria-invalid")).toBe(false);
  });

  it("marks the new password field invalid when it is too short (personal settings)", () => {
    const { container } = render(createElement(UserSettingsPanel, { initialName: "Ana", initialLanguage: "pt" }));
    const [current, next, confirm] = passwordInputs(container);

    fireEvent.change(current, { target: { value: "old-password" } });
    fireEvent.change(next, { target: { value: "short" } });
    fireEvent.change(confirm, { target: { value: "short" } });
    fireEvent.submit(next.closest("form")!);

    expectFieldError(next, "A nova palavra-passe deve ter pelo menos 8 caracteres.");
    expect(confirm.hasAttribute("aria-invalid")).toBe(false);
  });

  it("marks the display name invalid when it is too short (personal settings)", () => {
    render(createElement(UserSettingsPanel, { initialName: "Ana", initialLanguage: "pt" }));
    const name = screen.getByDisplayValue("Ana") as HTMLInputElement;

    fireEvent.change(name, { target: { value: "A" } });
    fireEvent.submit(name.closest("form")!);

    expectFieldError(name, "O nome de identificação deve ter pelo menos 2 caracteres.");
  });
});

describe("SearchableEmployeeSelect", () => {
  afterEach(() => cleanup());

  it("points the combobox at the highlighted option while moving with the arrow keys", () => {
    const onChange = vi.fn();
    render(createElement(SearchableEmployeeSelect, {
      options: [
        { value: "001", label: "001 - Ana" },
        { value: "002", label: "002 - Rui" },
      ],
      value: "",
      onChange,
      searchPlaceholder: "Search worker",
      requiredMessage: "Select a worker",
      noResultsMessage: "No workers",
    }));

    const input = screen.getByRole("combobox", { name: "Search worker" });
    fireEvent.focus(input);
    fireEvent.keyDown(input, { key: "ArrowDown" });

    const activeId = input.getAttribute("aria-activedescendant");
    expect(activeId).toBeTruthy();
    expect(document.getElementById(activeId!)?.textContent).toBe("002 - Rui");

    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("002");
    expect(input.hasAttribute("aria-activedescendant")).toBe(false);
  });
});
