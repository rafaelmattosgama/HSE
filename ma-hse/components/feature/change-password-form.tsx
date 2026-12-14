"use client";

import { useId, useState } from "react";
import { useLocale } from "next-intl";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form-message";
import { getAccountUi } from "@/lib/account-ui";

type PasswordField = "new" | "confirm";

export function ChangePasswordForm() {
  const ui = getAccountUi(useLocale());
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);
  const [invalidField, setInvalidField] = useState<PasswordField | null>(null);
  const messageId = useId();

  function fieldErrorProps(field: PasswordField) {
    return invalidField === field ? { "aria-invalid": true, "aria-describedby": messageId } : {};
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setMessage("");
    setInvalidField(null);

    if (newPassword.length < 8) {
      setMessage(ui.password.minLength);
      setInvalidField("new");
      return;
    }
    if (newPassword !== confirmPassword) {
      setMessage(ui.password.mismatch);
      setInvalidField("confirm");
      return;
    }
    if (currentPassword === newPassword) {
      setMessage(ui.password.sameAsCurrent);
      setInvalidField("new");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          currentPassword,
          newPassword,
          confirmPassword,
        }),
      });

      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.ok) {
        const apiMessage = json?.message as string | undefined;
        setMessage(apiMessage ?? ui.password.changeFailed);
        return;
      }

      setSuccess(true);
      setMessage(ui.forcedChange.changedRedirecting);
      window.setTimeout(() => {
        window.location.href = "/app/corporate";
      }, 700);
    } catch {
      setMessage(ui.password.unexpected);
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-slate-900">{ui.forcedChange.title}</h1>
        <p className="text-sm text-slate-600">{ui.forcedChange.description}</p>
      </header>

      <label className="block">
        <span className="mb-1 block text-sm font-medium text-slate-800">{ui.password.current}</span>
        <input
          type="password"
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.target.value)}
          className="w-full rounded-md border border-slate-300 px-3 py-2"
          required
        />
      </label>

      <label className="block">
        <span className="mb-1 block text-sm font-medium text-slate-800">{ui.password.new}</span>
        <input
          type="password"
          value={newPassword}
          onChange={(event) => {
            setNewPassword(event.target.value);
            setInvalidField(null);
          }}
          {...fieldErrorProps("new")}
          className="w-full rounded-md border border-slate-300 px-3 py-2"
          minLength={8}
          required
        />
      </label>

      <label className="block">
        <span className="mb-1 block text-sm font-medium text-slate-800">{ui.password.confirm}</span>
        <input
          type="password"
          value={confirmPassword}
          onChange={(event) => {
            setConfirmPassword(event.target.value);
            setInvalidField(null);
          }}
          {...fieldErrorProps("confirm")}
          className="w-full rounded-md border border-slate-300 px-3 py-2"
          minLength={8}
          required
        />
      </label>

      {message ? (
        <FormMessage id={messageId} tone={success ? "status" : "error"} className={`text-sm ${success ? "text-emerald-700" : "text-red-700"}`}>{message}</FormMessage>
      ) : null}

      <Button type="submit" className="w-full" disabled={loading}>
        {loading ? ui.forcedChange.saving : ui.forcedChange.submit}
      </Button>
    </form>
  );
}
