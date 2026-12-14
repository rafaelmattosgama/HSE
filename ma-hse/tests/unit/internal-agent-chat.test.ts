// @vitest-environment jsdom

import { createElement } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InternalAgentChat } from "@/components/feature/internal-agent-chat";
import { getInternalAgentCopy } from "@/lib/agent/i18n";

const quickActions = [
  ["Ações abertas", "LIST_OPEN_ACTIONS"],
  ["Ações em atraso", "LIST_OVERDUE_ACTIONS"],
  ["Comunicações", "LIST_COMMUNICATIONS"],
  ["KPIs da fábrica", "SHOW_PLANT_KPIS"],
  ["Relatório do mês", "GENERATE_CURRENT_MONTH_REPORT"],
  ["Atualizar prioridade", "START_UPDATE_ACTION_PRIORITY"],
  ["Fechar uma ação", "START_CLOSE_ACTION"],
] as const;

function successResponse(data: Record<string, unknown> = { message: "Concluído." }) {
  return new Response(JSON.stringify({ ok: true, data }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

describe("InternalAgentChat quick actions", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows the seven quick actions on open, with responsive and accessible controls", () => {
    window.sessionStorage.clear();
    const view = render(createElement(InternalAgentChat, { plantCode: "pt01", locale: "pt" }));
    const launcher = screen.getByRole("button", { name: "Abrir assistente MAX" });
    expect(launcher.tagName).toBe("BUTTON");
    expect(launcher.className).toContain("focus-visible:ring-2");
    expect(view.container.querySelector(".max-mascot--greeting")).toBeTruthy();
    fireEvent.click(launcher);

    expect(screen.getByText("Como posso ajudar nesta fábrica?")).toBeTruthy();
    expect(screen.getByText("Escolha uma das opções ou escreva a sua pergunta.")).toBeTruthy();
    for (const [label] of quickActions) expect(screen.getByRole("button", { name: label })).toBeTruthy();

    const grid = screen.getByRole("button", { name: "Ações abertas" }).parentElement;
    expect(grid?.className).toContain("grid-cols-2");
    expect(grid?.className).toContain("max-[359px]:grid-cols-1");
    expect(screen.getByRole("button", { name: "Ações abertas" }).className).toContain("focus-visible:ring-2");
  });

  it("shows the chat texts in the user's language, not only Portuguese or English", () => {
    window.sessionStorage.clear();
    render(createElement(InternalAgentChat, { plantCode: "de01", locale: "de" }));
    fireEvent.click(screen.getByRole("button", { name: getInternalAgentCopy("de").ui.openChat }));

    expect(screen.getByText("Wählen Sie eine Option oder schreiben Sie Ihre Frage.")).toBeTruthy();
    expect(screen.getByText(/Beinaheunfall-Meldungen/)).toBeTruthy();
    expect(screen.queryByText("Choose an option or write your question.")).toBeNull();
  });

  it("opens the existing chat, posts to the existing endpoint, and keeps history after closing and reopening", async () => {
    const fetchMock = vi.fn().mockResolvedValue(successResponse({ message: "Resposta do MAX." }));
    vi.stubGlobal("fetch", fetchMock);
    render(createElement(InternalAgentChat, { plantCode: "pt01", locale: "pt" }));

    fireEvent.click(screen.getByRole("button", { name: "Abrir assistente MAX" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Mensagem" }), { target: { value: "Qual o estado?" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));

    expect(await screen.findByText("Resposta do MAX.")).toBeTruthy();
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({
      plantCode: "pt01",
      message: "Qual o estado?",
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/agent");

    fireEvent.click(screen.getByRole("button", { name: "Fechar chat" }));
    fireEvent.click(screen.getByRole("button", { name: "Abrir assistente MAX" }));

    expect(screen.getByText("Qual o estado?")).toBeTruthy();
    expect(screen.getByText("Resposta do MAX.")).toBeTruthy();
  });

  it("keeps the MAX launcher available without starting the login journey", () => {
    window.sessionStorage.clear();
    const view = render(createElement(InternalAgentChat, { plantCode: "pt01", locale: "pt" }));

    expect(view.container.querySelector(".max-login-journey")).toBeNull();
    expect(screen.getByRole("button", { name: "Abrir assistente MAX" })).toBeTruthy();
  });

  it("shows thinking while the existing agent request is pending and speaking when the reply arrives", async () => {
    let complete!: (response: Response) => void;
    const fetchMock = vi.fn().mockReturnValue(new Promise<Response>((resolve) => { complete = resolve; }));
    vi.stubGlobal("fetch", fetchMock);
    const view = render(createElement(InternalAgentChat, { plantCode: "pt01", locale: "pt" }));
    fireEvent.click(screen.getByRole("button", { name: "Abrir assistente MAX" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Mensagem" }), { target: { value: "Olá MAX" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));

    await waitFor(() => expect(view.container.querySelector(".max-mascot--thinking")).toBeTruthy());
    expect(view.container.querySelector(".max-mascot--header .max-mascot__thinking")).toBeTruthy();
    complete(successResponse({ message: "Estou a analisar." }));
    expect(await screen.findByText("Estou a analisar.")).toBeTruthy();
    expect(view.container.querySelector(".max-mascot--speaking")).toBeTruthy();
    expect(view.container.querySelector(".max-mascot--header .max-mascot__speaking")).toBeTruthy();
  });

  it("sends stable intents independently of quick-action labels and can show the options again", async () => {
    const fetchMock = vi.fn().mockResolvedValue(successResponse());
    vi.stubGlobal("fetch", fetchMock);
    render(createElement(InternalAgentChat, { plantCode: "pt01", locale: "pt" }));
    fireEvent.click(screen.getByRole("button", { name: "Abrir assistente MAX" }));

    for (const [label, intent] of quickActions) {
      fireEvent.click(screen.getByRole("button", { name: label }));
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(quickActions.findIndex(([entry]) => entry === label) + 1));
      const body = JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body));
      expect(body).toMatchObject({ plantCode: "pt01", intent });
      expect(body.message).not.toBe(label);
      fireEvent.click(screen.getByRole("button", { name: "Ver opções" }));
    }
  });

  it("prevents duplicate quick-action requests while loading", async () => {
    let complete!: (response: Response) => void;
    const fetchMock = vi.fn().mockReturnValue(new Promise<Response>((resolve) => { complete = resolve; }));
    vi.stubGlobal("fetch", fetchMock);
    render(createElement(InternalAgentChat, { plantCode: "pt01", locale: "pt" }));
    fireEvent.click(screen.getByRole("button", { name: "Abrir assistente MAX" }));

    const button = screen.getByRole("button", { name: "Ações abertas" });
    button.focus();
    fireEvent.keyDown(button, { key: "Enter" });
    fireEvent.click(button);
    fireEvent.doubleClick(button);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Ver opções" }));
    const busyButton = screen.getByRole("button", { name: "Ações abertas" });
    await waitFor(() => expect((busyButton as HTMLButtonElement).disabled).toBe(true));

    complete(successResponse());
    await waitFor(() => expect((busyButton as HTMLButtonElement).disabled).toBe(false));
  });

  it("requires an explicit confirmation after selecting an action to close", async () => {
    const action = { id: "11111111-1111-4111-8111-111111111111", sequenceNumber: 7, title: "Corrigir guarda", status: "OPEN", priority: "HIGH" };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(successResponse({ message: "Selecione primeiro uma ação.", flow: { type: "close_action", actions: [action] } }))
      .mockResolvedValueOnce(successResponse({ message: "Confirme o fecho.", confirmation: { confirmationId: "22222222-2222-4222-8222-222222222222", summary: "Fechar ação #7", status: "pending" } }));
    vi.stubGlobal("fetch", fetchMock);
    render(createElement(InternalAgentChat, { plantCode: "pt01", locale: "pt" }));
    fireEvent.click(screen.getByRole("button", { name: "Abrir assistente MAX" }));
    fireEvent.click(screen.getByRole("button", { name: "Fechar uma ação" }));
    await screen.findByRole("button", { name: "Selecione uma ação: #7 Corrigir guarda" });

    fireEvent.click(screen.getByRole("button", { name: "Selecione uma ação: #7 Corrigir guarda" }));
    await screen.findByRole("button", { name: "Confirmar" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toMatchObject({
      intent: "START_CLOSE_ACTION",
      message: expect.stringContaining(action.id),
    });
  });

  it("localizes API errors without accepting a locale from the client", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: false, errorCode: "AGENT_RATE_LIMITED", message: "Demasiados pedidos ao agente." }), {
      status: 429,
      headers: { "content-type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const view = render(createElement(InternalAgentChat, { plantCode: "fr01", locale: "fr" }));
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir le chat de l'agent interne" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Message" }), { target: { value: "Mes KPI" } });
    fireEvent.click(screen.getByRole("button", { name: "Envoyer le message" }));

    expect(await screen.findByText("Trop de demandes. Veuillez réessayer dans quelques secondes.")).toBeTruthy();
    expect(view.container.querySelector(".max-mascot--error")).toBeTruthy();
    expect(view.container.querySelector(".max-mascot--header .max-mascot__error")).toBeNull();
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({ plantCode: "fr01", message: "Mes KPI", intent: "SHOW_PLANT_KPIS" });
  });
});

describe("InternalAgentChat focus and announcements", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("moves focus to the message field on open and back to the launcher on close", async () => {
    const ui = getInternalAgentCopy("en").ui;
    render(createElement(InternalAgentChat, { plantCode: "pt01", locale: "en" }));

    fireEvent.click(screen.getByRole("button", { name: ui.openChat }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("textbox", { name: ui.messageLabel })));

    fireEvent.click(screen.getByRole("button", { name: ui.closeChat }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: ui.openChat })));
  });

  it("focuses the panel instead of the message field when opened by pointer, so touch screens keep the keyboard closed", async () => {
    const ui = getInternalAgentCopy("en").ui;
    render(createElement(InternalAgentChat, { plantCode: "pt01", locale: "en" }));

    fireEvent.click(screen.getByRole("button", { name: ui.openChat }), { detail: 1 });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("region", { name: `MAX · ${ui.title}` })));
  });

  it("announces new messages through a polite log region", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(successResponse({ message: "Agent reply." })));
    const ui = getInternalAgentCopy("en").ui;
    render(createElement(InternalAgentChat, { plantCode: "pt01", locale: "en" }));

    fireEvent.click(screen.getByRole("button", { name: ui.openChat }));
    fireEvent.change(screen.getByRole("textbox", { name: ui.messageLabel }), { target: { value: "Status?" } });
    fireEvent.click(screen.getByRole("button", { name: ui.send }));

    const log = screen.getByRole("log");
    expect(log.getAttribute("aria-live")).toBe("polite");
    expect(await within(log).findByText("Agent reply.")).toBeTruthy();
  });
});
