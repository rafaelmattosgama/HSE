"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { BACKUP_PASSWORD_MIN_LENGTH, RESTORE_CONFIRMATION_TEXT } from "@/lib/backup/constants";
import { getBackupUi } from "@/lib/backup-ui";
import { formatDateTime } from "@/lib/format";

type JobView = {
  id: string;
  kind: "export" | "restore";
  state: string;
  progress: { phase?: string; done?: number; total?: number } | null;
  result: { kind: string; fileName?: string; size?: number } | null;
  errorCode: string | null;
  error: string | null;
  createdAt: string;
  finishedAt?: string | null;
};

type InspectResult = {
  summary: {
    createdAt: string;
    createdByEmail: string | null;
    sourceEnvironment: string;
    appVersion: string | null;
    counts: Record<string, number>;
    objectBytes: number;
  };
  unknownMigrations: number;
  currentEnvironment: string;
};

type PendingUpload = { id: string; partSize: number; nextPart: number; fileKey: string };

export type BackupManagerProps = {
  locale: string;
  environment: "production" | "development";
  activeJob: JobView | null;
  preRestore: { size: number; createdAt: string | null } | null;
  emailBlock: { reason: string; at: string } | null;
  /** Newest finished export (< 24 h), so the download survives a page reload. */
  latestExport?: JobView | null;
  /** Newest failed/completed restore (< 24 h): shows how it ended after logging in again. */
  latestRestore?: JobView | null;
};

class ApiError extends Error {
  constructor(message: string, readonly code: string | null, readonly status = 0) {
    super(message);
  }
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const payload = (await response.json().catch(() => null)) as { ok?: boolean; data?: T; errorCode?: string; message?: string } | null;
  if (!response.ok || !payload?.ok) throw new ApiError(payload?.message ?? response.statusText, payload?.errorCode ?? null, response.status);
  return payload.data as T;
}

function postJson(body: unknown): RequestInit {
  return { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}

const POLL_FAILURE_LIMIT = 5;
const DEAD_UPLOAD_CODES = ["BACKUP_NOT_FOUND", "BACKUP_UPLOAD_CLOSED"];
const PRE_SWAP_PHASES = ["verifying", "pre-restore", "restoring-database", "migrating"];

const fileKeyOf = (file: File) => `${file.name}:${file.size}:${file.lastModified}`;

export function BackupManager(props: BackupManagerProps) {
  const ui = getBackupUi(props.locale);
  const [job, setJob] = useState<JobView | null>(props.activeJob ?? props.latestExport ?? null);
  const [sessionEnded, setSessionEnded] = useState(false);
  const [pollStopped, setPollStopped] = useState(false);
  const [waitingTooLong, setWaitingTooLong] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [pendingUpload, setPendingUpload] = useState<PendingUpload | null>(null);
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [uploadId, setUploadId] = useState<string | null>(null);
  const [backupPassword, setBackupPassword] = useState("");
  const [inspect, setInspect] = useState<InspectResult | null>(null);
  const [loginPassword, setLoginPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [emailBlock, setEmailBlock] = useState(props.emailBlock);
  const [emailMessage, setEmailMessage] = useState("");

  // N0 page, no plant: times in UTC, labelled.
  const formatDate = (iso: string) => `${formatDateTime(iso, { locale: ui.dateLocale, timeZone: "UTC" })} UTC`;
  const describeError = useCallback((err: unknown) => {
    const code = err instanceof ApiError ? err.code : null;
    return (code && ui.errors[code]) || (err instanceof Error && err.message) || ui.genericError;
  }, [ui]);

  const jobId = job?.id ?? null;
  const jobKind = job?.kind ?? null;
  const jobRunning = Boolean(job && job.state !== "completed" && job.state !== "failed") && !sessionEnded && !pollStopped;
  useEffect(() => {
    if (!jobId || !jobRunning) return;
    let cancelled = false;
    let failures = 0;
    const timer = window.setInterval(() => {
      void api<JobView>(`/api/admin/backup/jobs/${jobId}`)
        .then((next) => {
          if (cancelled) return;
          failures = 0;
          setJob(next);
          setWaitingTooLong(next.state === "waiting" && Date.now() - Date.parse(next.createdAt) > 30_000);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          const status = err instanceof ApiError ? err.status : 0;
          if (jobKind === "restore") {
            // The restore swaps the database and invalidates every session: 401/403 means it went through.
            if (status === 401 || status === 403) { setSessionEnded(true); return; }
          } else if (status === 401 || status === 403 || status === 404) {
            setPollStopped(true);
            setError(describeError(err));
            return;
          }
          // Other errors are expected for a while during the swap; warn once they persist.
          failures += 1;
          if (failures === POLL_FAILURE_LIMIT) setError(describeError(err));
        });
    }, 2_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [jobId, jobKind, jobRunning, describeError]);

  const restoreFinished = sessionEnded || (job?.kind === "restore" && job.state === "completed");
  useEffect(() => {
    if (!restoreFinished) return;
    const timer = window.setTimeout(() => { window.location.href = "/login"; }, 4_000);
    return () => window.clearTimeout(timer);
  }, [restoreFinished]);

  async function createBackup(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (password.length < BACKUP_PASSWORD_MIN_LENGTH) {
      setError(ui.passwordTooShort(BACKUP_PASSWORD_MIN_LENGTH));
      return;
    }
    if (password !== passwordConfirm) {
      setError(ui.passwordMismatch);
      return;
    }
    setBusy(true);
    try {
      const { jobId: id } = await api<{ jobId: string }>("/api/admin/backup/exports", postJson({ password, passwordConfirmation: passwordConfirm }));
      setPassword("");
      setPasswordConfirm("");
      setSessionEnded(false);
      setPollStopped(false);
      setJob({ id, kind: "export", state: "waiting", progress: null, result: null, errorCode: null, error: null, createdAt: new Date().toISOString() });
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function sendPart(id: string, partNumber: number, chunk: Blob) {
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await api(`/api/admin/backup/uploads/${id}/parts/${partNumber}`, { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: chunk });
        return;
      } catch (err) {
        if (err instanceof ApiError) {
          // A dead upload session cannot be resumed: the next attempt must start a new upload.
          if ((err.code && DEAD_UPLOAD_CODES.includes(err.code)) || err.status === 413) {
            setPendingUpload(null);
            throw err;
          }
          // Only network errors (not ApiError) and 5xx are worth retrying.
          if (err.status < 500) throw err;
        }
        lastError = err;
      }
    }
    throw lastError;
  }

  async function uploadFile() {
    if (!file) return;
    setError("");
    setInspect(null);
    setUploadId(null);
    setBusy(true);
    const key = fileKeyOf(file);
    let current = pendingUpload && pendingUpload.fileKey === key ? pendingUpload : null;
    try {
      if (!current) {
        const started = await api<{ uploadId: string; partSize: number }>("/api/admin/backup/uploads", { method: "POST" });
        current = { id: started.uploadId, partSize: started.partSize, nextPart: 1, fileKey: key };
        setPendingUpload(current);
      }
      const parts = Math.max(1, Math.ceil(file.size / current.partSize));
      for (let part = current.nextPart; part <= parts; part += 1) {
        const chunk = file.slice((part - 1) * current.partSize, Math.min(file.size, part * current.partSize));
        await sendPart(current.id, part, chunk);
        current = { ...current, nextPart: part + 1 };
        setPendingUpload(current);
        setUploadPercent(Math.round((part / parts) * 100));
      }
      await api(`/api/admin/backup/uploads/${current.id}/complete`, { method: "POST" });
      setUploadId(current.id);
      setPendingUpload(null);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function inspectBackup(event: FormEvent) {
    event.preventDefault();
    if (!uploadId) return;
    setError("");
    setBusy(true);
    try {
      setInspect(await api<InspectResult>(`/api/admin/backup/uploads/${uploadId}/inspect`, postJson({ password: backupPassword })));
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function startRestore(event: FormEvent) {
    event.preventDefault();
    if (!uploadId) return;
    setError("");
    if (confirmation !== RESTORE_CONFIRMATION_TEXT) {
      setError(ui.errors.RESTORE_CONFIRMATION_FAILED);
      return;
    }
    setBusy(true);
    try {
      const { jobId: id } = await api<{ jobId: string }>("/api/admin/backup/restores", postJson({ uploadId, backupPassword, loginPassword, confirmation }));
      setLoginPassword("");
      setConfirmation("");
      setBackupPassword("");
      setSessionEnded(false);
      setPollStopped(false);
      setJob({ id, kind: "restore", state: "waiting", progress: null, result: null, errorCode: null, error: null, createdAt: new Date().toISOString() });
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  // Only reachable while the session is still valid (failure before the swap); both passwords are asked again.
  function retryRestore() {
    setJob(null);
    setError("");
    setInspect(null);
    setBackupPassword("");
    setLoginPassword("");
    setConfirmation("");
  }

  async function enableEmail() {
    setError("");
    try {
      await api("/api/admin/backup/email-sending", { method: "POST" });
      setEmailBlock(null);
      setEmailMessage(ui.emailEnabled);
    } catch (err) {
      setError(describeError(err));
    }
  }

  const jobLabel = (() => {
    if (!job) return null;
    // The session ends with a successful swap but also when a step after it fails: the outcome is unknown here.
    if (sessionEnded) return ui.restoreSessionEnded;
    if (job.state === "failed") {
      return ui.jobFailed((job.errorCode && ui.errors[job.errorCode]) || job.error || ui.genericError);
    }
    if (job.state === "completed") {
      if (job.kind === "restore") return ui.restoreDone;
      return ui.downloadReady(formatBytes(job.result?.size ?? 0));
    }
    const phase = job.progress?.phase ? ui.phases[job.progress.phase] ?? job.progress.phase : ui.queued;
    const count = job.progress?.total ? ` (${ui.progressCount(job.progress.done ?? 0, job.progress.total)})` : "";
    return `${phase}${count}`;
  })();

  const latestRestore = props.latestRestore ?? null;
  // No phase yet means it failed before starting (e.g. the sealed password was gone): nothing was swapped.
  const latestRestorePhase = latestRestore?.progress?.phase ?? null;
  const restoreFailedAfterSwap = latestRestore?.state === "failed" && latestRestorePhase !== null && !PRE_SWAP_PHASES.includes(latestRestorePhase);
  const lastRestoreDate = latestRestore?.finishedAt ?? latestRestore?.createdAt ?? null;

  const summary = inspect?.summary;
  const otherEnvironment = Boolean(summary && summary.sourceEnvironment !== props.environment);
  const envLabel = (value: string) => ui.environmentLabels[value] ?? value;
  const canRestore = Boolean(inspect && inspect.unknownMigrations === 0 && !jobRunning);

  return (
    <div className="space-y-6">
      {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}

      {latestRestore && restoreFailedAfterSwap ? (
        <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {ui.restoreFailedAfterSwap((latestRestore.errorCode && ui.errors[latestRestore.errorCode]) || latestRestore.error || ui.genericError)}
        </p>
      ) : null}
      {latestRestore?.state === "completed" && lastRestoreDate ? (
        <p className="text-sm text-slate-600">{ui.lastRestoreCompleted(formatDate(lastRestoreDate))}</p>
      ) : null}

      {job ? (
        <section className="app-card space-y-3 p-6" aria-live="polite">
          <p className="text-sm font-medium text-slate-800">{jobLabel}</p>
          {waitingTooLong && job.state === "waiting" ? <p className="text-sm text-amber-700">{ui.waitingWorker}</p> : null}
          {job.kind === "export" && job.state === "completed" ? (
            <a className="app-toolbar inline-flex" href={`/api/admin/backup/exports/${job.id}/download`}>{ui.download}</a>
          ) : null}
          {job.kind === "restore" && job.state === "failed" && !sessionEnded && uploadId && PRE_SWAP_PHASES.includes(job.progress?.phase ?? "") ? (
            <button type="button" className="app-toolbar" onClick={retryRestore}>{ui.retryRestore}</button>
          ) : null}
        </section>
      ) : null}

      <section className="app-card space-y-4 p-6">
        <h2 className="text-lg font-semibold text-slate-900">{ui.createTitle}</h2>
        <form className="grid gap-3 md:grid-cols-2" onSubmit={(event) => void createBackup(event)}>
          <label className="text-sm text-slate-700">
            {ui.passwordLabel}
            <input className="app-field mt-1 w-full" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          <label className="text-sm text-slate-700">
            {ui.passwordConfirmLabel}
            <input className="app-field mt-1 w-full" type="password" autoComplete="new-password" value={passwordConfirm} onChange={(event) => setPasswordConfirm(event.target.value)} />
          </label>
          <p className="text-xs text-slate-500 md:col-span-2">{ui.passwordHint(BACKUP_PASSWORD_MIN_LENGTH)}</p>
          <div className="md:col-span-2">
            <button type="submit" className="app-toolbar" disabled={busy || jobRunning}>{ui.createButton}</button>
          </div>
        </form>
      </section>

      <section className="app-card space-y-4 p-6">
        <h2 className="text-lg font-semibold text-slate-900">{ui.restoreTitle}</h2>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm text-slate-700">
            {ui.fileLabel}
            <input
              className="app-field mt-1 block"
              type="file"
              accept=".mxbk"
              onChange={(event) => { setFile(event.target.files?.[0] ?? null); setUploadPercent(null); setUploadId(null); setInspect(null); }}
            />
          </label>
          <button type="button" className="app-toolbar" disabled={!file || busy || jobRunning} onClick={() => void uploadFile()}>
            {pendingUpload && file && pendingUpload.fileKey === fileKeyOf(file) ? ui.resumeUpload : ui.uploadButton}
          </button>
          {uploadPercent !== null ? <span className="text-sm text-slate-600">{ui.uploading(uploadPercent)}</span> : null}
        </div>

        {uploadId ? (
          <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => void inspectBackup(event)}>
            <label className="text-sm text-slate-700">
              {ui.backupPasswordLabel}
              <input className="app-field mt-1 block" type="password" autoComplete="off" value={backupPassword} onChange={(event) => setBackupPassword(event.target.value)} />
            </label>
            <button type="submit" className="app-toolbar" disabled={busy || !backupPassword}>{ui.inspectButton}</button>
          </form>
        ) : null}

        {summary && inspect ? (
          <div className="space-y-3 rounded-xl border border-slate-200 p-4">
            <h3 className="font-semibold text-slate-900">{ui.summaryTitle}</h3>
            <dl className="grid gap-x-6 gap-y-1 text-sm md:grid-cols-2">
              <div><dt className="inline text-slate-500">{ui.summaryCreatedAt}: </dt><dd className="inline">{formatDate(summary.createdAt)}</dd></div>
              <div><dt className="inline text-slate-500">{ui.summaryCreatedBy}: </dt><dd className="inline">{summary.createdByEmail ?? "-"}</dd></div>
              <div><dt className="inline text-slate-500">{ui.summaryEnvironment}: </dt><dd className="inline">{envLabel(summary.sourceEnvironment)}</dd></div>
              <div><dt className="inline text-slate-500">{ui.summaryVersion}: </dt><dd className="inline">{summary.appVersion ?? "-"}</dd></div>
              <div><dt className="inline text-slate-500">{ui.summarySize}: </dt><dd className="inline">{formatBytes(summary.objectBytes)}</dd></div>
              {Object.entries(summary.counts).map(([key, value]) => (
                <div key={key}><dt className="inline text-slate-500">{ui.countLabels[key] ?? key}: </dt><dd className="inline">{value}</dd></div>
              ))}
            </dl>
            <ul className="list-disc space-y-1 pl-5 text-sm text-amber-800">
              {inspect.unknownMigrations > 0 ? <li className="text-red-700">{ui.warningNewer}</li> : null}
              <li>{ui.warningReplace(formatDate(summary.createdAt))}</li>
              {otherEnvironment ? <li>{ui.warningOtherEnvironment(envLabel(summary.sourceEnvironment), envLabel(props.environment))}</li> : null}
              {props.environment !== "production" ? <li>{ui.warningPersonalData}</li> : null}
              {props.environment !== "production" ? <li>{ui.warningEmailOff}</li> : null}
            </ul>
            {canRestore ? (
              <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => void startRestore(event)}>
                <label className="text-sm text-slate-700">
                  {ui.loginPasswordLabel}
                  <input className="app-field mt-1 block" type="password" autoComplete="current-password" value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)} />
                </label>
                <label className="text-sm text-slate-700">
                  {ui.confirmationLabel(RESTORE_CONFIRMATION_TEXT)}
                  <input className="app-field mt-1 block" autoComplete="off" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
                </label>
                <button type="submit" className="app-toolbar border-red-300 text-red-800" disabled={busy || !loginPassword}>{ui.restoreButton}</button>
              </form>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="app-card space-y-2 p-6">
        <h2 className="text-lg font-semibold text-slate-900">{ui.preRestoreTitle}</h2>
        {props.preRestore ? (
          <>
            <p className="text-sm text-slate-600">{ui.preRestoreInfo(props.preRestore.createdAt ? formatDate(props.preRestore.createdAt) : "-", formatBytes(props.preRestore.size))}</p>
            <a className="app-toolbar inline-flex" href="/api/admin/backup/pre-restore/download">{ui.download}</a>
          </>
        ) : (
          <p className="text-sm text-slate-600">{ui.preRestoreNone}</p>
        )}
      </section>

      {emailBlock || emailMessage ? (
        <section className="app-card space-y-2 p-6">
          <h2 className="text-lg font-semibold text-slate-900">{ui.emailTitle}</h2>
          {emailBlock ? (
            <>
              <p className="text-sm text-amber-800">{ui.emailDisabled(formatDate(emailBlock.at))}</p>
              <button type="button" className="app-toolbar" onClick={() => void enableEmail()}>{ui.emailEnable}</button>
            </>
          ) : (
            <p className="text-sm text-emerald-700">{emailMessage}</p>
          )}
        </section>
      ) : null}
    </div>
  );
}
