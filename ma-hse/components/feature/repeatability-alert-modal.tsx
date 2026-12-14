"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { useLocale } from "next-intl";
import { Button } from "@/components/ui/button";
import { requireApiResponse } from "@/lib/client-api";
import { Dialog } from "@/components/ui/dialog";
import { FormMessage } from "@/components/ui/form-message";
import { getFloatingAlertsUi } from "@/lib/floating-alerts-ui";

type RepeatabilityAlertModalProps = {
  plantCode: string;
  title?: string;
  acknowledgeWithProfileAlerts?: boolean;
  alerts: Array<{
    id: string;
    title: string;
    body: string;
    createdAt: string;
    /** Competence alerts (menores review): set on the Notification row itself, unlike S-EWO's embedded "Abrir S-EWO:" body marker below. */
    actionUrl?: string;
  }>;
};

export function RepeatabilityAlertModal({
  plantCode,
  title,
  acknowledgeWithProfileAlerts = false,
  alerts,
}: RepeatabilityAlertModalProps) {
  const ui = getFloatingAlertsUi(useLocale());
  const [open, setOpen] = useState(alerts.length > 0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const titleId = useId();

  if (!open || alerts.length === 0) {
    return null;
  }

  async function closeModal() {
    setBusy(true);
    setMessage("");

    try {
      const notificationIds = alerts.map((alert) => alert.id);

      if (acknowledgeWithProfileAlerts) {
        const response = await fetch("/api/notifications/profile-alerts", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            notificationIds,
            status: "READ",
          }),
        });
        const json = await requireApiResponse<{ updated: number; unreadCount: number }>(
          response,
          ui.closeFailed,
        );

        window.dispatchEvent(
          new CustomEvent("profile-alerts-updated", {
            detail: {
              unreadCount: json.data?.unreadCount ?? 0,
            },
          }),
        );
      } else {
        const response = await fetch(`/api/plants/${encodeURIComponent(plantCode)}/notifications/acknowledge`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            notificationIds,
          }),
        });

        await requireApiResponse<{ updated: number }>(response, ui.closeFailed);
      }

      setOpen(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : ui.closeFailed);
    } finally {
      setBusy(false);
    }
  }

  function extractAlertAction(body: string) {
    const match = body.match(/Abrir S-EWO:\s*(https?:\/\/\S+)/);
    return match ? match[1] : null;
  }

  function stripAlertAction(body: string) {
    return body.replace(/\n?Abrir S-EWO:\s*https?:\/\/\S+/g, "").trim();
  }

  return (
    // No Escape: these alerts close only through "Close alerts", which acknowledges them.
    <Dialog
      role="alertdialog"
      aria-labelledby={titleId}
      overlayClassName="z-[100] bg-slate-950/45 px-4 py-6 backdrop-blur-[2px]"
      className="m-auto w-full max-w-2xl rounded-2xl border border-amber-200 bg-white shadow-2xl"
    >
      <div className="border-b border-slate-200 px-6 py-5">
        <div className="flex items-start gap-3">
          <div className="rounded-full bg-amber-100 p-2 text-amber-700">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 id={titleId} className="text-lg font-semibold text-slate-900">{title ?? ui.alerts}</h2>
          </div>
        </div>
      </div>

      <div className="max-h-[60vh] space-y-3 overflow-y-auto px-6 py-5">
        {alerts.map((alert) => (
          <article key={alert.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            {(() => {
              // The S-EWO marker embedded in the body text wins if present; competence
              // alerts (and anything else that sets Notification.actionUrl directly)
              // fall back to that field so exactly one link ever renders per alert.
              const embeddedActionUrl = extractAlertAction(alert.body);
              const actionUrl = embeddedActionUrl ?? alert.actionUrl ?? null;
              const actionLabel = embeddedActionUrl ? ui.openSewo : ui.open;
              const body = embeddedActionUrl ? stripAlertAction(alert.body) : alert.body;

              return (
                <>
                  <p className="text-sm font-semibold text-slate-900">{alert.title}</p>
                  <p className="mt-2 whitespace-pre-line text-sm text-slate-700">{body}</p>
                  {actionUrl ? (
                    <Link href={actionUrl} className="mt-3 inline-flex text-sm font-semibold text-teal-700 hover:underline">
                      {actionLabel}
                    </Link>
                  ) : null}
                </>
              );
            })()}
            <p className="mt-2 text-xs text-slate-500">
              {ui.generatedAt} {alert.createdAt.replace("T", " ").slice(0, 16)}
            </p>
          </article>
        ))}
        {message ? <FormMessage tone="error" className="text-sm text-rose-700">{message}</FormMessage> : null}
      </div>

      <div className="flex justify-end border-t border-slate-200 px-6 py-4">
        <Button type="button" size="sm" onClick={closeModal} disabled={busy}>
          {busy ? ui.closing : ui.closeAlerts}
        </Button>
      </div>
    </Dialog>
  );
}
