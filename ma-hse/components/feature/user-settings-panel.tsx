"use client";

import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import { useId, useMemo, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form-message";
import { HelpPopover } from "@/components/ui/help-popover";
import { getAccountUi, passwordChangeErrorMessage, profileSaveErrorMessage } from "@/lib/account-ui";
import { DASHBOARD_LANGUAGES } from "@/lib/ui-locale";

type PasswordField = "new" | "confirm";

type UserSettingsPanelProps = {
  initialName: string;
  initialLanguage: string;
};

export function UserSettingsPanel({ initialName, initialLanguage }: UserSettingsPanelProps) {
  const router = useRouter();
  const accountUi = getAccountUi(useLocale());
  const { settings: ui, password: passwordUi } = accountUi;
  const [isRefreshing, startTransition] = useTransition();

  const [name, setName] = useState(initialName);
  const [language, setLanguage] = useState(initialLanguage);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileMessage, setProfileMessage] = useState("");
  const [profileSuccess, setProfileSuccess] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState("");
  const [passwordSuccess, setPasswordSuccess] = useState(false);
  const [nameInvalid, setNameInvalid] = useState(false);
  const [invalidPasswordField, setInvalidPasswordField] = useState<PasswordField | null>(null);
  const profileMessageId = useId();
  const passwordMessageId = useId();

  function passwordErrorProps(field: PasswordField) {
    return invalidPasswordField === field ? { "aria-invalid": true, "aria-describedby": passwordMessageId } : {};
  }

  const hasProfileChanges = useMemo(
    () => name.trim() !== initialName || language !== initialLanguage,
    [initialLanguage, initialName, language, name],
  );

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    setProfileMessage("");
    setProfileSuccess(false);
    setNameInvalid(false);

    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setProfileMessage(ui.nameMin);
      setNameInvalid(true);
      return;
    }

    setProfileLoading(true);
    try {
      const response = await fetch("/api/auth/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          language,
        }),
      });

      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.ok) {
        setProfileMessage(profileSaveErrorMessage(accountUi, json?.errorCode));
        return;
      }

      setProfileSuccess(true);
      setProfileMessage(ui.saved);
      startTransition(() => {
        router.refresh();
      });
    } catch {
      setProfileMessage(ui.saveUnexpected);
    } finally {
      setProfileLoading(false);
    }
  }

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    setPasswordMessage("");
    setPasswordSuccess(false);
    setInvalidPasswordField(null);

    if (newPassword.length < 8) {
      setPasswordMessage(passwordUi.minLength);
      setInvalidPasswordField("new");
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordMessage(passwordUi.mismatch);
      setInvalidPasswordField("confirm");
      return;
    }

    if (currentPassword === newPassword) {
      setPasswordMessage(passwordUi.sameAsCurrent);
      setInvalidPasswordField("new");
      return;
    }

    setPasswordLoading(true);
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
        setPasswordMessage(passwordChangeErrorMessage(accountUi, json?.errorCode));
        return;
      }

      setPasswordSuccess(true);
      setPasswordMessage(ui.passwordChanged);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch {
      setPasswordMessage(passwordUi.unexpected);
    } finally {
      setPasswordLoading(false);
    }
  }

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <header className="mb-5 flex items-center gap-2">
          <h1 className="text-2xl font-bold text-slate-900">{ui.title}</h1>
          <HelpPopover title={ui.title} body={ui.help} buttonLabel={ui.helpLabel} />
        </header>

        <form onSubmit={saveProfile} className="grid gap-4 md:grid-cols-2">
          <label className="space-y-1 md:col-span-2">
            <span className="flex items-center gap-2 text-sm font-medium text-slate-800">
              <span>{ui.name}</span>
              <HelpPopover title={ui.name} body={ui.nameHelp} buttonLabel={ui.nameHelpLabel} />
            </span>
            <input
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setNameInvalid(false);
              }}
              aria-invalid={nameInvalid || undefined}
              aria-describedby={nameInvalid ? profileMessageId : undefined}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              maxLength={120}
              required
            />
          </label>

          <label className="space-y-1 md:col-span-2">
            <span className="flex items-center gap-2 text-sm font-medium text-slate-800">
              <span>{ui.language}</span>
              <HelpPopover title={ui.language} body={ui.languageHelp} buttonLabel={ui.languageHelpLabel} />
            </span>
            <select
              value={language}
              onChange={(event) => setLanguage(event.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
            >
              {DASHBOARD_LANGUAGES.map((entry) => (
                <option key={entry.code} value={entry.code}>
                  {entry.label}
                </option>
              ))}
            </select>
          </label>

          {profileMessage ? (
            <FormMessage id={profileMessageId} tone={profileSuccess ? "status" : "error"} className={`text-sm md:col-span-2 ${profileSuccess ? "text-emerald-700" : "text-red-700"}`}>
              {profileMessage}
            </FormMessage>
          ) : null}

          <div className="md:col-span-2">
            <Button type="submit" disabled={profileLoading || isRefreshing || !hasProfileChanges}>
              {profileLoading || isRefreshing ? ui.saving : ui.save}
            </Button>
          </div>
        </form>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <header className="mb-5 flex items-center gap-2">
          <h2 className="text-xl font-bold text-slate-900">{ui.passwordTitle}</h2>
          <HelpPopover title={ui.passwordTitle} body={ui.passwordHelp} buttonLabel={ui.passwordHelpLabel} />
        </header>

        <form onSubmit={changePassword} className="grid gap-4 md:grid-cols-2">
          <label className="space-y-1 md:col-span-2">
            <span className="flex items-center gap-2 text-sm font-medium text-slate-800">
              <span>{passwordUi.current}</span>
              <HelpPopover title={passwordUi.current} body={ui.currentHelp} buttonLabel={ui.currentHelpLabel} />
            </span>
            <input
              type="password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              autoComplete="current-password"
              required
            />
          </label>

          <label className="space-y-1">
            <span className="flex items-center gap-2 text-sm font-medium text-slate-800">
              <span>{passwordUi.new}</span>
              <HelpPopover title={passwordUi.new} body={ui.newHelp} buttonLabel={ui.newHelpLabel} />
            </span>
            <input
              type="password"
              value={newPassword}
              onChange={(event) => {
                setNewPassword(event.target.value);
                setInvalidPasswordField(null);
              }}
              {...passwordErrorProps("new")}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              autoComplete="new-password"
              minLength={8}
              required
            />
          </label>

          <label className="space-y-1">
            <span className="flex items-center gap-2 text-sm font-medium text-slate-800">
              <span>{passwordUi.confirm}</span>
              <HelpPopover title={passwordUi.confirm} body={ui.confirmHelp} buttonLabel={ui.confirmHelpLabel} />
            </span>
            <input
              type="password"
              value={confirmPassword}
              onChange={(event) => {
                setConfirmPassword(event.target.value);
                setInvalidPasswordField(null);
              }}
              {...passwordErrorProps("confirm")}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              autoComplete="new-password"
              minLength={8}
              required
            />
          </label>

          {passwordMessage ? (
            <FormMessage id={passwordMessageId} tone={passwordSuccess ? "status" : "error"} className={`text-sm md:col-span-2 ${passwordSuccess ? "text-emerald-700" : "text-red-700"}`}>
              {passwordMessage}
            </FormMessage>
          ) : null}

          <div className="md:col-span-2">
            <Button type="submit" disabled={passwordLoading}>
              {passwordLoading ? ui.updating : ui.updatePassword}
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
