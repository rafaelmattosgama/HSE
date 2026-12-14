// @vitest-environment jsdom
import { createElement } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT_UI, getAccountUi } from "@/lib/account-ui";
import { DASHBOARD_LANGUAGES } from "@/lib/ui-locale";

let locale = "en";
const signIn = vi.fn();
vi.mock("next-intl", () => ({ useLocale: () => locale, useTranslations: () => (key: string) => key }));
vi.mock("next-auth/react", () => ({ signIn: (...args: unknown[]) => signIn(...args), getSession: vi.fn(), signOut: vi.fn() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ refresh: vi.fn() }) }));

import LoginPage from "@/app/(auth)/login/page";
import { ChangePasswordForm } from "@/components/feature/change-password-form";
import { UserSettingsPanel } from "@/components/feature/user-settings-panel";
import { LogoutButton } from "@/components/layout/logout-button";

function leaves(value: unknown, prefix = ""): Array<[string, unknown]> {
  if (value && typeof value === "object") return Object.entries(value).flatMap(([key, child]) => leaves(child, prefix ? `${prefix}.${key}` : key));
  return [[prefix, value]];
}

afterEach(() => { cleanup(); signIn.mockReset(); locale = "en"; });

describe("account UI dictionary", () => {
  it("has every text, non-empty, in the 7 UI languages", () => {
    const englishKeys = leaves(ACCOUNT_UI.en).map(([key]) => key);
    for (const { code } of DASHBOARD_LANGUAGES) {
      const entries = leaves(ACCOUNT_UI[code]);
      expect(entries.map(([key]) => key), code).toEqual(englishKeys);
      expect(entries.filter(([, text]) => typeof text !== "string" || !text.trim()), code).toEqual([]);
    }
  });

  it("falls back to English for unknown or prototype locale names", () => {
    expect(getAccountUi("xx")).toBe(ACCOUNT_UI.en);
    expect(getAccountUi("toString")).toBe(ACCOUNT_UI.en);
    expect(getAccountUi(null)).toBe(ACCOUNT_UI.en);
  });

  it("uses European Portuguese terms", () => {
    const portuguese = leaves(ACCOUNT_UI.pt).map(([, text]) => String(text)).join("\n");
    expect(portuguese).not.toMatch(/\bsenha\b|\busu[aá]rio\b|Salvando/i);
    expect(portuguese).toContain("palavra-passe");
  });
});

describe("account screens follow the UI language", () => {
  it("shows the login in the visitor's language, with errors as alerts and the link notice as status", async () => {
    locale = "fr";
    render(createElement(LoginPage));
    expect(screen.getByText("Connectez-vous pour continuer")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Afficher le mot de passe" })).toBeTruthy();

    signIn.mockResolvedValueOnce({ error: "CredentialsSignin" });
    fireEvent.change(screen.getByPlaceholderText("nom@entreprise.com"), { target: { value: "a@b.pt" } });
    fireEvent.change(screen.getByPlaceholderText("Saisissez votre mot de passe"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Se connecter" }));
    expect((await screen.findByRole("alert")).textContent).toBe("E-mail ou mot de passe incorrect. Veuillez réessayer.");

    signIn.mockResolvedValueOnce({});
    fireEvent.click(screen.getByRole("button", { name: "Se connecter avec SSO" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Lien d'accès envoyé. Consultez votre boîte de réception."));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the forced password change in European Portuguese and validates in that language", () => {
    locale = "pt";
    render(createElement(ChangePasswordForm));
    expect(screen.getByRole("heading", { name: "Alteração obrigatória da palavra-passe" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Palavra-passe atual"), { target: { value: "antiga123" } });
    fireEvent.change(screen.getByLabelText("Nova palavra-passe"), { target: { value: "curta" } });
    fireEvent.change(screen.getByLabelText("Confirmar nova palavra-passe"), { target: { value: "curta" } });
    fireEvent.submit(screen.getByRole("button", { name: "Alterar palavra-passe" }).closest("form")!);
    expect(screen.getByRole("alert").textContent).toBe("A nova palavra-passe deve ter pelo menos 8 caracteres.");
  });

  it("shows the personal settings and the sign-out button in German", () => {
    locale = "de";
    render(createElement(UserSettingsPanel, { initialName: "Ana", initialLanguage: "de" }));
    expect(screen.getByRole("heading", { name: "Persönliche Einstellungen" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Einstellungen speichern" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Passwort aktualisieren" })).toBeTruthy();
    cleanup();
    render(createElement(LogoutButton));
    expect(screen.getByRole("button", { name: "Abmelden" })).toBeTruthy();
  });
});
