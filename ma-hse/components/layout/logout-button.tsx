"use client";

import { LogOut } from "lucide-react";
import { useState } from "react";
import { signOut } from "next-auth/react";
import { useLocale } from "next-intl";
import { Button } from "@/components/ui/button";
import { getAccountUi } from "@/lib/account-ui";

type LogoutButtonProps = {
  label?: string;
};

export function LogoutButton({ label }: LogoutButtonProps) {
  const ui = getAccountUi(useLocale()).logout;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function onLogout() {
    setLoading(true);
    setError("");

    try {
      await signOut({
        redirect: false,
        callbackUrl: "/login",
      });

      // Keep the final navigation same-origin instead of relying on a possibly
      // misconfigured absolute NEXTAUTH_URL in production.
      window.location.assign("/login");
    } catch {
      setLoading(false);
      setError(ui.failed);
    }
  }

  return error ? (
    <div className="flex items-center gap-2">
      <Button type="button" variant="secondary" size="sm" onClick={onLogout} disabled={loading}>
        <LogOut className="h-4 w-4" />
        {loading ? ui.loggingOut : label ?? ui.label}
      </Button>
      <span className="text-xs text-red-600">{error}</span>
    </div>
  ) : (
    <Button type="button" variant="secondary" size="sm" onClick={onLogout} disabled={loading}>
      <LogOut className="h-4 w-4" />
      {loading ? ui.loggingOut : label ?? ui.label}
    </Button>
  );
}
