"use client";

import { Eye, EyeOff, LockKeyhole, ShieldCheck, User } from "lucide-react";
import { useEffect, useState } from "react";
import { getSession, signIn } from "next-auth/react";
import { useLocale } from "next-intl";
import { useSearchParams } from "next/navigation";
import { MaSymbol } from "@/components/branding/ma-symbol";
import { LoginBuildInfo } from "@/components/auth/login-build-info";
import { DemoAccounts } from "@/components/layout/demo-accounts";
import { DemoBanner } from "@/components/layout/demo-banner";
import { getAccountUi, type AccountUi } from "@/lib/account-ui";
import { DEMO_PASSWORD } from "@/lib/demo-mode";

const LAST_PLANT_COOKIE = "ma_hse_last_plant";

function readCookie(name: string) {
  const prefix = `${name}=`;
  return document.cookie
    .split(";")
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(prefix))
    ?.slice(prefix.length);
}

function friendlyLoginError(errors: AccountUi["login"]["errors"], rawError?: string | null): string {
  if (!rawError) return errors.Default;
  return Object.prototype.hasOwnProperty.call(errors, rawError) ? errors[rawError as keyof typeof errors] : rawError;
}

export default function LoginPage() {
  const search = useSearchParams();
  const callbackUrl = search.get("callbackUrl") ?? "/app/corporate";
  const ui = getAccountUi(useLocale()).login;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loadingCredentials, setLoadingCredentials] = useState(false);
  const [loadingSso, setLoadingSso] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    for (let index = window.sessionStorage.length - 1; index >= 0; index -= 1) {
      const key = window.sessionStorage.key(index);
      if (key?.startsWith("max-login-greeting:")) window.sessionStorage.removeItem(key);
    }
  }, []);

  async function submitCredentials(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    setLoadingCredentials(true);

    try {
      const result = await signIn("credentials", {
        redirect: false,
        email,
        password,
        callbackUrl,
      });

      if (result?.error) {
        setError(friendlyLoginError(ui.errors, result.error));
        return;
      }

      const session = await getSession();
      if (session?.user?.language) {
        await fetch("/api/locale", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ locale: session.user.language }),
        });
      }

      // Fase 0 ponto 6 / SCIE §5.2: an explicit non-default callbackUrl (e.g.
      // from /scie/[tagCode] after scanning an equipment tag) means the user
      // has somewhere specific to return to — that intent wins over the
      // generic role-based landing page below. "/" prefix + not "//" rules
      // out an open redirect to an external host.
      const isSameOriginPath = callbackUrl.startsWith("/") && !callbackUrl.startsWith("//");
      if (isSameOriginPath && callbackUrl !== "/app/corporate") {
        window.location.href = callbackUrl;
        return;
      }

      const isCorporate = session?.user?.plantRoles?.some((entry) => entry.role === "N0_ADMIN" || entry.role === "N1_CORPORATE");
      const availablePlants = session?.user?.plantRoles?.map((entry) => entry.plantCode).filter((code): code is string => Boolean(code)) ?? [];
      const lastPlant = decodeURIComponent(readCookie(LAST_PLANT_COOKIE) ?? "");
      const primaryPlant =
        lastPlant && availablePlants.includes(lastPlant)
          ? lastPlant
          : session?.user?.plantRoles?.find((entry) => entry.plantCode)?.plantCode;

      if (session?.user?.plantRoles?.some((entry) => entry.role === "N0_ADMIN")) {
        window.location.href = "/app/settings";
        return;
      }

      if (lastPlant === "all" && (isCorporate || availablePlants.length > 1)) {
        window.location.href = "/app/all/communications";
        return;
      }

      if (isCorporate) {
        window.location.href = "/app/corporate";
        return;
      }

      if (primaryPlant) {
        window.location.href = `/app/${primaryPlant}/dashboards`;
        return;
      }

      if (result?.url) {
        window.location.href = result.url;
        return;
      }

      setError(ui.failed);
    } finally {
      setLoadingCredentials(false);
    }
  }

  async function submitMagicLink() {
    setError("");
    setNotice("");

    if (!email.trim()) {
      setError(ui.enterEmailFirst);
      return;
    }

    setLoadingSso(true);

    try {
      const result = await signIn("email", {
        email,
        callbackUrl,
        redirect: false,
      });

      if (result?.error) {
        setError(friendlyLoginError(ui.errors, result.error));
        return;
      }

      setNotice(ui.linkSent);
    } finally {
      setLoadingSso(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#061a52] px-2 py-2 md:px-4 md:py-4">
      <DemoBanner />
      <div className="mx-auto grid min-h-[calc(100vh-1rem)] w-full max-w-[1420px] overflow-hidden rounded-[24px] bg-[#061a52] lg:grid-cols-[0.9fr_1.1fr]">
        <section className="relative flex min-h-[280px] items-center justify-center overflow-hidden rounded-[20px] bg-[radial-gradient(circle_at_30%_18%,rgba(42,97,255,0.28),transparent_30%),radial-gradient(circle_at_72%_58%,rgba(0,140,255,0.18),transparent_28%),linear-gradient(145deg,#061a52_0%,#03133e_55%,#03103a_100%)] px-5 py-8 text-white md:px-8 lg:rounded-r-none lg:px-10 xl:px-12">
          <div className="absolute inset-0 opacity-20">
            <div className="absolute left-[14%] top-[12%] h-44 w-44 rounded-full bg-[#1685ff] blur-3xl" />
            <div className="absolute bottom-[10%] right-[16%] h-36 w-36 rounded-full bg-[#0c49c7] blur-3xl" />
          </div>

          <div className="relative z-10 flex max-w-[460px] flex-col items-center text-center">
            <MaSymbol className="h-[78px] w-[152px] text-white" title="MA" />

            <div className="mt-6 leading-none">
              <h1 className="text-[42px] font-semibold tracking-normal text-white md:text-[54px] xl:text-[62px]">
                <span className="bg-[linear-gradient(180deg,#3eb1ff_0%,#0674ff_100%)] bg-clip-text text-transparent">MA</span>x Safety
              </h1>
              <p className="mt-3 text-[19px] font-normal tracking-normal text-white/95 md:text-[23px] xl:text-[26px]">
                Integrated Safety Platform
              </p>
            </div>

            <div className="mt-6 h-[3px] w-[62px] rounded-full bg-[#1fa0ff]" />

            <div className="mt-8 space-y-1 text-[15px] leading-relaxed text-white/95 md:text-[17px]">
              <p>{ui.softwareBy}</p>
              <p>MAAP - MA Automotive Portugal</p>
              <LoginBuildInfo />
            </div>
          </div>
        </section>

        <section className="flex items-center justify-center px-3 py-3 md:px-5 md:py-5 lg:px-6 xl:px-8">
          <div className="theme-light w-full max-w-[690px] rounded-[20px] bg-white px-5 py-6 shadow-[0_24px_60px_rgba(5,15,55,0.28)] md:px-8 md:py-8 lg:px-9 lg:py-8">
            <div className="text-center text-[#15245d]">
              <p className="text-[18px] font-normal md:text-[20px]">{ui.welcome}</p>
              <h2 className="mt-2 text-[22px] font-semibold leading-tight md:text-[28px] xl:text-[34px]">
                MAx Safety - Integrated Safety Platform
              </h2>
              <p className="mt-4 text-[19px] font-normal md:text-[23px]">{ui.signInToContinue}</p>
            </div>

            <form onSubmit={submitCredentials} className="mt-6 space-y-4">
              <label className="block">
                <span className="mb-2 block text-[14px] font-semibold text-[#15245d] md:text-[15px]">{ui.email}</span>
                <div className="flex h-12 items-center rounded-[10px] border border-[#c7d1e6] px-3.5 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-[#0a4dff] md:h-[54px]">
                  <User className="h-5 w-5 text-[#66789f]" strokeWidth={2} />
                  <input
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    className="h-full w-full border-0 bg-transparent px-3 text-[15px] text-[#15245d] placeholder:text-[#6d7da2] focus:ring-0 focus-visible:outline-none md:text-[16px]"
                    placeholder={ui.emailPlaceholder}
                    required
                  />
                </div>
              </label>

              <label className="block">
                <span className="mb-2 block text-[14px] font-semibold text-[#15245d] md:text-[15px]">{ui.password}</span>
                <div className="flex h-12 items-center rounded-[10px] border border-[#c7d1e6] px-3.5 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-[#0a4dff] md:h-[54px]">
                  <LockKeyhole className="h-5 w-5 text-[#66789f]" strokeWidth={2} />
                  <input
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    className="h-full w-full border-0 bg-transparent px-3 text-[15px] text-[#15245d] placeholder:text-[#6d7da2] focus:ring-0 focus-visible:outline-none md:text-[16px]"
                    placeholder={ui.passwordPlaceholder}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((current) => !current)}
                    className="rounded-full p-1 text-[#66789f] transition hover:bg-slate-100"
                    aria-label={showPassword ? ui.hidePassword : ui.showPassword}
                  >
                    {showPassword ? <EyeOff className="h-5 w-5" strokeWidth={2} /> : <Eye className="h-5 w-5" strokeWidth={2} />}
                  </button>
                </div>
              </label>

              <div className="flex justify-end">
                <button type="button" className="text-[13px] font-medium text-[#0a4dff] hover:underline md:text-[14px]">
                  {ui.forgotPassword}
                </button>
              </div>

              <button
                type="submit"
                disabled={loadingCredentials}
                className="flex h-12 w-full items-center justify-center rounded-[10px] bg-[#061a52] text-[17px] font-semibold text-white shadow-[0_8px_20px_rgba(6,26,82,0.14)] transition hover:bg-[#082267] disabled:cursor-not-allowed disabled:opacity-70 md:h-[54px] md:text-[19px]"
              >
                {loadingCredentials ? ui.signingIn : ui.signIn}
              </button>
            </form>

            <DemoAccounts
              onPick={(demoEmail) => {
                setEmail(demoEmail);
                setPassword(DEMO_PASSWORD);
              }}
            />

            <div className="my-5 flex items-center gap-4 text-[#5e6d92] md:my-6">
              <div className="h-px flex-1 bg-[#ccd5e8]" />
              <span className="text-[14px] md:text-[15px]">{ui.or}</span>
              <div className="h-px flex-1 bg-[#ccd5e8]" />
            </div>

            <button
              type="button"
              onClick={submitMagicLink}
              disabled={loadingSso}
              className="flex h-12 w-full items-center justify-center gap-3 rounded-[10px] border-2 border-[#0a4dff] bg-white text-[17px] font-semibold text-[#0a4dff] transition hover:bg-[#f5f8ff] disabled:cursor-not-allowed disabled:opacity-70 md:h-[54px] md:text-[18px]"
            >
              <ShieldCheck className="h-5 w-5 md:h-6 md:w-6" strokeWidth={2.1} />
              <span>{loadingSso ? ui.sendingLink : ui.signInWithSso}</span>
            </button>

            {error || notice ? (
              <p role={error ? "alert" : "status"} className={`mt-3 text-center text-[13px] md:text-[14px] ${error ? "text-red-700" : "text-emerald-700"}`}>
                {error || notice}
              </p>
            ) : null}

            <p className="mt-6 text-center text-[13px] text-[#4f5e84] md:text-[14px]">
              {ui.needHelp} <span className="font-medium text-[#0a4dff]">{ui.administrator}</span>
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
