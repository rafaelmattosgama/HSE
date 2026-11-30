// @vitest-environment jsdom
import { createElement } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getBackupUi } from "@/lib/backup-ui";
import type { BackupErrorCode } from "@/lib/backup/errors";
import { BackupManager } from "@/components/feature/backup-manager";

const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const UPLOAD_ID = "8d9b8c3e-6a3f-4d2b-9a51-0a6f0c8b1f11";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const baseProps = { locale: "en", environment: "development" as const, activeJob: null, preRestore: null, emailBlock: null };

beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("BackupManager", () => {
  it("validates the password before creating a backup", async () => {
    render(createElement(BackupManager, baseProps));
    fireEvent.change(screen.getByLabelText("Backup password"), { target: { value: "short" } });
    fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "short" } });
    fireEvent.click(screen.getByRole("button", { name: "Create backup" }));
    expect(await screen.findByText("The password must have at least 12 characters.")).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("starts a backup with the password", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(json({ ok: true, data: { jobId: "21" } }, 202));
    render(createElement(BackupManager, baseProps));
    fireEvent.change(screen.getByLabelText("Backup password"), { target: { value: "123456789012" } });
    fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "123456789012" } });
    fireEvent.click(screen.getByRole("button", { name: "Create backup" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/admin/backup/exports", expect.objectContaining({ method: "POST" })));
    const body = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(body).toEqual({ password: "123456789012", passwordConfirmation: "123456789012" });
  });

  it("offers the download of a finished backup", () => {
    render(createElement(BackupManager, {
      ...baseProps,
      activeJob: { id: "21", kind: "export", state: "completed", progress: null, result: { kind: "export", fileName: "f.mxbk", size: 2048 }, errorCode: null, error: null, createdAt: "2026-11-24T10:00:00.000Z" },
    }));
    expect(screen.getByRole("link", { name: "Download" }).getAttribute("href")).toBe("/api/admin/backup/exports/21/download");
  });

  it("uploads, reads and restores a backup after confirmation", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(json({ ok: true, data: { uploadId: UPLOAD_ID, partSize: 8 * 1024 * 1024 } }, 201))
      .mockResolvedValueOnce(json({ ok: true, data: { part: 1 } }))
      .mockResolvedValueOnce(json({ ok: true, data: { size: 10 } }))
      .mockResolvedValueOnce(json({ ok: true, data: {
        summary: { createdAt: "2026-11-20T10:00:00.000Z", createdByEmail: "n0@example.com", sourceEnvironment: "production", appVersion: "v3", counts: { plants: 2 }, objectBytes: 3, objectCount: 1, migrationCount: 4 },
        unknownMigrations: 0, currentEnvironment: "development",
      } }))
      .mockResolvedValueOnce(json({ ok: true, data: { jobId: "22" } }, 202));
    render(createElement(BackupManager, baseProps));
    fireEvent.change(screen.getByLabelText("Backup file (.mxbk)"), { target: { files: [new File(["0123456789"], "b.mxbk")] } });
    fireEvent.click(screen.getByRole("button", { name: "Upload file" }));
    fireEvent.change(await screen.findByLabelText("Password of this backup"), { target: { value: "backup-pass-123" } });
    fireEvent.click(screen.getByRole("button", { name: "Read backup" }));
    expect(await screen.findByText(/contains real personal and clinical data/)).toBeTruthy();
    expect(screen.getByText(/Email sending will be turned off/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Your login password"), { target: { value: "login-pass" } });
    fireEvent.change(screen.getByLabelText("Type REPOR to confirm"), { target: { value: "REPOR" } });
    fireEvent.click(screen.getByRole("button", { name: "Restore backup" }));
    await waitFor(() => expect(fetch).toHaveBeenLastCalledWith("/api/admin/backup/restores", expect.objectContaining({ method: "POST" })));
    expect(JSON.parse(String(vi.mocked(fetch).mock.calls[4][1]?.body))).toEqual({ uploadId: UPLOAD_ID, backupPassword: "backup-pass-123", loginPassword: "login-pass", confirmation: "REPOR" });
  });

  it("turns email sending back on", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(json({ ok: true, data: { enabled: true } }));
    render(createElement(BackupManager, { ...baseProps, emailBlock: { reason: "restore", at: "2026-11-24T10:00:00.000Z" } }));
    fireEvent.click(screen.getByRole("button", { name: "Turn email sending back on" }));
    expect(await screen.findByText("Email sending is on.")).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith("/api/admin/backup/email-sending", expect.objectContaining({ method: "POST" }));
  });

  it("offers the latest completed export on load", () => {
    render(createElement(BackupManager, {
      ...baseProps,
      latestExport: { id: "30", kind: "export", state: "completed", progress: null, result: { kind: "export", fileName: "f.mxbk", size: 2048 }, errorCode: null, error: null, createdAt: "2026-11-24T10:00:00.000Z" },
    }));
    expect(screen.getByRole("link", { name: "Download" }).getAttribute("href")).toBe("/api/admin/backup/exports/30/download");
  });

  it("shows a neutral message (not \"finished\") on 401 while polling a restore job and goes to the login", async () => {
    vi.useFakeTimers();
    const location = { href: "/app/settings/backup" };
    vi.stubGlobal("location", location);
    vi.mocked(fetch).mockResolvedValue(json({ ok: false, errorCode: "UNAUTHORIZED", message: "x" }, 401));
    render(createElement(BackupManager, {
      ...baseProps,
      activeJob: { id: "22", kind: "restore", state: "active", progress: { phase: "swapping" }, result: null, errorCode: null, error: null, createdAt: new Date().toISOString() },
    }));
    await tick(2_100);
    expect(screen.getByText("Your session ended during the restore. Sign in to see the result.")).toBeTruthy();
    expect(screen.queryByText(/Restore finished/)).toBeNull();
    await tick(4_100);
    expect(location.href).toBe("/login");
    vi.useRealTimers();
  });

  it("does not treat 401 on a polled export job as a finished restore", async () => {
    vi.useFakeTimers();
    vi.mocked(fetch).mockResolvedValue(json({ ok: false, errorCode: "UNAUTHORIZED", message: "x" }, 401));
    render(createElement(BackupManager, {
      ...baseProps,
      activeJob: { id: "21", kind: "export", state: "active", progress: null, result: null, errorCode: null, error: null, createdAt: new Date().toISOString() },
    }));
    await tick(2_100);
    expect(screen.queryByText(/Restore finished/)).toBeNull();
    vi.useRealTimers();
  });

  it("lets the user retry a failed restore and asks for both passwords again", async () => {
    vi.useFakeTimers();
    vi.mocked(fetch).mockImplementation(async (url) => {
      const path = String(url);
      if (path.endsWith("/uploads")) return json({ ok: true, data: { uploadId: UPLOAD_ID, partSize: 8 * 1024 * 1024 } }, 201);
      if (path.includes("/parts/")) return json({ ok: true, data: { part: 1 } });
      if (path.endsWith("/complete")) return json({ ok: true, data: { size: 10 } });
      if (path.endsWith("/inspect")) return json({ ok: true, data: {
        summary: { createdAt: "2026-11-20T10:00:00.000Z", createdByEmail: null, sourceEnvironment: "development", appVersion: "v3", counts: {}, objectBytes: 3 },
        unknownMigrations: 0, currentEnvironment: "development",
      } });
      if (path.endsWith("/restores")) return json({ ok: true, data: { jobId: "22" } }, 202);
      if (path.endsWith("/jobs/22")) return json({ ok: true, data: { id: "22", kind: "restore", state: "failed", progress: { phase: "restoring-database" }, result: null, errorCode: "BACKUP_PASSWORD_UNAVAILABLE", error: "x", createdAt: new Date().toISOString() } });
      throw new Error("unexpected " + path);
    });
    render(createElement(BackupManager, baseProps));
    fireEvent.change(screen.getByLabelText("Backup file (.mxbk)"), { target: { files: [new File(["0123456789"], "b.mxbk")] } });
    fireEvent.click(screen.getByRole("button", { name: "Upload file" }));
    await tick(10);
    fireEvent.change(screen.getByLabelText("Password of this backup"), { target: { value: "backup-pass-123" } });
    fireEvent.click(screen.getByRole("button", { name: "Read backup" }));
    await tick(10);
    fireEvent.change(screen.getByLabelText("Your login password"), { target: { value: "login-pass" } });
    fireEvent.change(screen.getByLabelText("Type REPOR to confirm"), { target: { value: "REPOR" } });
    fireEvent.click(screen.getByRole("button", { name: "Restore backup" }));
    await tick(10);
    await tick(2_100);
    expect(screen.getByText(/The operation failed/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Restore again" }));
    expect((screen.getByLabelText("Password of this backup") as HTMLInputElement).value).toBe("");
    expect(screen.queryByLabelText("Your login password")).toBeNull();
    vi.useRealTimers();
  });

  it("has Portuguese and English text for every backup error code", () => {
    const codes: Record<BackupErrorCode | "BACKUP_UPLOAD_CLOSED" | "BACKUP_UPLOAD_INCOMPLETE" | "BACKUP_PART_TOO_LARGE" | "MAINTENANCE" | "INVALID_INPUT" | "UNAUTHORIZED" | "FORBIDDEN", true> = {
      BACKUP_DECRYPT_FAILED: true, BACKUP_INVALID_FORMAT: true, BACKUP_CORRUPTED: true, BACKUP_NEWER_THAN_APP: true,
      BACKUP_BUSY: true, BACKUP_NOT_FOUND: true, BACKUP_RATE_LIMITED: true, BACKUP_TOOLS_MISSING: true,
      BACKUP_PASSWORD_UNAVAILABLE: true, BACKUP_REDIS_UNAVAILABLE: true, BACKUP_JOB_INTERRUPTED: true, RESTORE_CONFIRMATION_FAILED: true,
      BACKUP_UPLOAD_CLOSED: true, BACKUP_UPLOAD_INCOMPLETE: true, BACKUP_PART_TOO_LARGE: true, MAINTENANCE: true,
      INVALID_INPUT: true, UNAUTHORIZED: true, FORBIDDEN: true,
    };
    for (const locale of ["pt", "en"]) {
      const ui = getBackupUi(locale);
      for (const code of Object.keys(codes)) expect(ui.errors[code], `${locale}:${code}`).toBeTruthy();
    }
  });

  const activeJobOf = (kind: "export" | "restore", phase?: string) => ({ id: "40", kind, state: "active", progress: phase ? { phase } : null, result: null, errorCode: null, error: null, createdAt: new Date().toISOString() });

  it("warns when polling keeps failing and keeps polling a restore job", async () => {
    vi.useFakeTimers();
    vi.mocked(fetch).mockImplementation(async () => json({ ok: false, errorCode: "BACKUP_REDIS_UNAVAILABLE", message: "x" }, 503));
    render(createElement(BackupManager, { ...baseProps, activeJob: activeJobOf("restore", "swapping") as never }));
    await tick(8_100);
    expect(screen.queryByRole("alert")).toBeNull();
    await tick(2_100);
    expect(screen.getByRole("alert").textContent).toContain("Service temporarily unavailable");
    const calls = vi.mocked(fetch).mock.calls.length;
    await tick(4_100);
    expect(vi.mocked(fetch).mock.calls.length).toBeGreaterThan(calls);
  });

  it("stops polling an export job on 404 and shows the error", async () => {
    vi.useFakeTimers();
    vi.mocked(fetch).mockImplementation(async () => json({ ok: false, errorCode: "BACKUP_NOT_FOUND", message: "x" }, 404));
    render(createElement(BackupManager, { ...baseProps, activeJob: activeJobOf("export") as never }));
    await tick(2_100);
    expect(screen.getByRole("alert").textContent).toContain("Backup file not found or expired.");
    const calls = vi.mocked(fetch).mock.calls.length;
    await tick(6_100);
    expect(vi.mocked(fetch).mock.calls.length).toBe(calls);
  });

  it("clears the export password fields after a successful submit", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(json({ ok: true, data: { jobId: "21" } }, 202));
    render(createElement(BackupManager, baseProps));
    fireEvent.change(screen.getByLabelText("Backup password"), { target: { value: "123456789012" } });
    fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "123456789012" } });
    fireEvent.click(screen.getByRole("button", { name: "Create backup" }));
    await waitFor(() => expect((screen.getByLabelText("Backup password") as HTMLInputElement).value).toBe(""));
    expect((screen.getByLabelText("Confirm password") as HTMLInputElement).value).toBe("");
  });

  it("clears the backup password from state after a restore submit", async () => {
    vi.mocked(fetch).mockImplementation(async (url) => {
      const path = String(url);
      if (path.endsWith("/uploads")) return json({ ok: true, data: { uploadId: UPLOAD_ID, partSize: 8 * 1024 * 1024 } }, 201);
      if (path.includes("/parts/")) return json({ ok: true, data: { part: 1 } });
      if (path.endsWith("/complete")) return json({ ok: true, data: { size: 10 } });
      if (path.endsWith("/inspect")) return json({ ok: true, data: {
        summary: { createdAt: "2026-11-20T10:00:00.000Z", createdByEmail: null, sourceEnvironment: "development", appVersion: "v3", counts: {}, objectBytes: 3 },
        unknownMigrations: 0, currentEnvironment: "development",
      } });
      return json({ ok: true, data: { jobId: "22" } }, 202);
    });
    render(createElement(BackupManager, baseProps));
    fireEvent.change(screen.getByLabelText("Backup file (.mxbk)"), { target: { files: [new File(["0123456789"], "b.mxbk")] } });
    fireEvent.click(screen.getByRole("button", { name: "Upload file" }));
    fireEvent.change(await screen.findByLabelText("Password of this backup"), { target: { value: "backup-pass-123" } });
    fireEvent.click(screen.getByRole("button", { name: "Read backup" }));
    fireEvent.change(await screen.findByLabelText("Your login password"), { target: { value: "login-pass" } });
    fireEvent.change(screen.getByLabelText("Type REPOR to confirm"), { target: { value: "REPOR" } });
    fireEvent.click(screen.getByRole("button", { name: "Restore backup" }));
    await waitFor(() => expect((screen.getByLabelText("Password of this backup") as HTMLInputElement).value).toBe(""));
    expect(screen.queryByLabelText("Your login password")).toBeNull();
  });

  it("starts a new upload after the upload session died", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(json({ ok: true, data: { uploadId: UPLOAD_ID, partSize: 8 * 1024 * 1024 } }, 201))
      .mockResolvedValueOnce(json({ ok: false, errorCode: "BACKUP_NOT_FOUND", message: "x" }, 404))
      .mockResolvedValueOnce(json({ ok: true, data: { uploadId: UPLOAD_ID, partSize: 8 * 1024 * 1024 } }, 201))
      .mockResolvedValue(json({ ok: false, errorCode: "BACKUP_NOT_FOUND", message: "x" }, 404));
    render(createElement(BackupManager, baseProps));
    fireEvent.change(screen.getByLabelText("Backup file (.mxbk)"), { target: { files: [new File(["0123456789"], "b.mxbk")] } });
    fireEvent.click(screen.getByRole("button", { name: "Upload file" }));
    expect(await screen.findByText("Backup file not found or expired.")).toBeTruthy();
    // no retries on a dead session: 1 start + 1 part
    expect(fetch).toHaveBeenCalledTimes(2);
    await waitFor(() => expect((screen.getByRole("button", { name: "Upload file" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Upload file" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(4));
    expect(vi.mocked(fetch).mock.calls[2][0]).toBe("/api/admin/backup/uploads");
  });

  it("does not offer a restore retry for a failure after the swap", async () => {
    vi.useFakeTimers();
    vi.mocked(fetch).mockImplementation(async () => json({ ok: true, data: { ...activeJobOf("restore", "restoring-attachments"), state: "failed", errorCode: null, error: "boom" } }));
    render(createElement(BackupManager, { ...baseProps, activeJob: activeJobOf("restore", "swapping") as never }));
    await tick(2_100);
    expect(screen.getByText(/The operation failed/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Restore again" })).toBeNull();
  });

  it("shows the restore as finished only when the polled job is completed", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("location", { href: "/app/settings/backup" });
    vi.mocked(fetch).mockImplementation(async () => json({ ok: true, data: { ...activeJobOf("restore", "cleanup"), state: "completed", result: { kind: "restore" } } }));
    render(createElement(BackupManager, { ...baseProps, activeJob: activeJobOf("restore", "swapping") as never }));
    expect(screen.queryByText(/Restore finished/)).toBeNull();
    await tick(2_100);
    expect(screen.getByText("Restore finished. You will be redirected to the login page.")).toBeTruthy();
  });

  const latestRestoreOf = (state: "failed" | "completed", phase: string) => ({
    id: "50", kind: "restore" as const, state, progress: { phase }, result: state === "completed" ? { kind: "restore" } : null,
    errorCode: state === "failed" ? "BACKUP_JOB_INTERRUPTED" : null, error: state === "failed" ? "job stalled more than allowable limit" : null,
    createdAt: "2026-11-24T10:00:00.000Z", finishedAt: "2026-11-24T10:30:00.000Z",
  });

  it("warns on load about a restore that failed after the database swap", () => {
    render(createElement(BackupManager, { ...baseProps, latestRestore: latestRestoreOf("failed", "restoring-attachments") }));
    const banner = screen.getByText(/The last restore failed after the database switch/);
    expect(banner.textContent).toContain("The process was interrupted (the worker stopped).");
    expect(banner.textContent).toContain("_prev");
  });

  it("does not warn on load about a restore that failed before the swap", () => {
    render(createElement(BackupManager, { ...baseProps, latestRestore: latestRestoreOf("failed", "migrating") }));
    expect(screen.queryByText(/The last restore failed after the database switch/)).toBeNull();
  });

  it("does not warn on load about a restore that failed before reporting any phase", () => {
    render(createElement(BackupManager, { ...baseProps, latestRestore: { ...latestRestoreOf("failed", "x"), progress: null, errorCode: "BACKUP_PASSWORD_UNAVAILABLE" } }));
    expect(screen.queryByText(/The last restore failed after the database switch/)).toBeNull();
  });

  it("shows a short info line for the last completed restore", () => {
    render(createElement(BackupManager, { ...baseProps, latestRestore: latestRestoreOf("completed", "cleanup") }));
    expect(screen.getByText(/Last restore finished on/)).toBeTruthy();
    expect(screen.queryByText(/The last restore failed/)).toBeNull();
  });

  it("has Portuguese text for the post-swap failure banner", () => {
    const pt = getBackupUi("pt");
    expect(pt.restoreFailedAfterSwap("erro")).toBe(
      "A última reposição falhou depois da troca da base de dados: erro. Volte a carregar o ficheiro e reponha de novo (a base anterior ficou guardada com o sufixo _prev).",
    );
    expect(pt.restoreSessionEnded).toBe("A sessão terminou durante a reposição. Inicie sessão para ver o resultado.");
    expect(pt.errors.BACKUP_JOB_INTERRUPTED).toBe("O processo foi interrompido (o worker parou). Verifique o estado e tente de novo.");
  });
});
