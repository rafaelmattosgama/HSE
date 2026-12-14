// @vitest-environment jsdom

import { createElement, createRef, useId, useState, type ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dialog, type DialogProps } from "@/components/ui/dialog";

function TestDialog({ title = "Editar registo", ...props }: Partial<DialogProps> & { title?: string }) {
  const titleId = useId();
  return createElement(
    Dialog,
    { "aria-labelledby": titleId, ...props } as DialogProps,
    createElement("h2", { id: titleId }, title),
    createElement("button", { type: "button" }, "Primeiro"),
    createElement("input", { "aria-label": "Nome" }),
    createElement("button", { type: "button" }, "Último"),
  );
}

// An opener button plus a dialog that is rendered only while open.
function Harness({ dialog }: { dialog: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  return createElement(
    "div",
    null,
    createElement("button", { type: "button", onClick: () => setOpen(true) }, "Abrir"),
    open ? dialog(() => setOpen(false)) : null,
  );
}

describe("Dialog", () => {
  afterEach(cleanup);

  it("is a named modal dialog and moves focus to the panel on open", () => {
    render(createElement(TestDialog));

    const dialog = screen.getByRole("dialog", { name: "Editar registo" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(dialog);
  });

  it("focuses the element given in initialFocusRef and supports the alertdialog role", () => {
    const initialFocusRef = createRef<HTMLInputElement>();
    render(createElement(
      Dialog,
      { role: "alertdialog", "aria-label": "Aviso", initialFocusRef },
      createElement("input", { ref: initialFocusRef, "aria-label": "Pesquisar" }),
    ));

    expect(screen.getByRole("alertdialog", { name: "Aviso" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Pesquisar" }));
  });

  it("closes on Escape only when onClose is given and closing is allowed", () => {
    const onClose = vi.fn();
    const { rerender } = render(createElement(TestDialog, { onClose }));

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();

    rerender(createElement(TestDialog, { onClose, closeDisabled: true }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();

    cleanup();
    render(createElement(TestDialog));
    expect(() => fireEvent.keyDown(document, { key: "Escape" })).not.toThrow();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("leaves Escape to a control inside the dialog that already handled it", () => {
    const onClose = vi.fn();
    render(createElement(
      Dialog,
      { "aria-label": "Com combobox", onClose },
      createElement("input", { "aria-label": "Trabalhador", onKeyDown: (event: KeyboardEvent) => event.preventDefault() }),
    ));

    fireEvent.keyDown(screen.getByRole("textbox", { name: "Trabalhador" }), { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("keeps Tab inside the dialog", () => {
    render(createElement("div", null, createElement("button", { type: "button" }, "Atrás"), createElement(TestDialog)));
    const first = screen.getByRole("button", { name: "Primeiro" });
    const last = screen.getByRole("button", { name: "Último" });
    const behind = screen.getByRole("button", { name: "Atrás" });

    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);

    // Shift+Tab from the panel itself (the initial focus) goes to the last control.
    screen.getByRole("dialog").focus();
    fireEvent.keyDown(document.activeElement as Element, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);

    // Focus that ended up behind the overlay is brought back in.
    behind.focus();
    fireEvent.keyDown(behind, { key: "Tab" });
    expect(document.activeElement).toBe(first);
  });

  it("returns focus to the opener when it closes", () => {
    render(createElement(Harness, { dialog: (close) => createElement(TestDialog, { onClose: close }) }));
    const opener = screen.getByRole("button", { name: "Abrir" });

    opener.focus();
    fireEvent.click(opener);
    expect(document.activeElement).toBe(screen.getByRole("dialog"));

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("lets only the top dialog react when two are open, then focuses the one left", () => {
    const closeLower = vi.fn();
    function Stack() {
      const [upperOpen, setUpperOpen] = useState(true);
      return createElement(
        "div",
        null,
        createElement(TestDialog, { title: "Inferior", onClose: closeLower }),
        upperOpen ? createElement(TestDialog, { title: "Superior", onClose: () => setUpperOpen(false) }) : null,
      );
    }
    render(createElement(Stack));

    const lower = screen.getByRole("dialog", { name: "Inferior" });
    expect(document.activeElement).toBe(screen.getByRole("dialog", { name: "Superior" }));

    act(() => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    expect(screen.queryByRole("dialog", { name: "Superior" })).toBeNull();
    expect(closeLower).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(lower);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(closeLower).toHaveBeenCalledOnce();
  });
});
