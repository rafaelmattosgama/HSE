"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { PlantAccessTokenType } from "@prisma/client";
import { usePathname } from "next/navigation";
import QRCode from "qrcode";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form-message";
import { HelpPopover } from "@/components/ui/help-popover";
import { formatMasterDataMessage, getStaticN0MasterDataUi, type N0MasterDataUi } from "@/lib/master-data-ui";
import { plantQrPath, type PlantQrState, type PlantQrStates } from "@/lib/plant-qr";

const TOKEN_TYPES = [PlantAccessTokenType.REPORT, PlantAccessTokenType.KIOSK];

// Before v.4.2.3 the generated QR was kept only in the browser that made it.
function legacyStorageKey(plant: string, type: PlantAccessTokenType) {
  return `ma-hse:qr:${plant}:${type}`;
}

function forgetLegacyToken(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage blocked: nothing to forget.
  }
}

function readLegacyToken(key: string) {
  let saved: string | null;
  try {
    saved = localStorage.getItem(key);
  } catch {
    return null;
  }
  if (!saved) return null;
  try {
    const token = (JSON.parse(saved) as { token?: unknown }).token;
    if (typeof token === "string" && token) return token;
  } catch {
    // Unreadable copy: dropped below.
  }
  forgetLegacyToken(key);
  return null;
}

const subscribeToNothing = () => () => {};

export function QrTokenManager({
  initialState,
  labels = getStaticN0MasterDataUi("en"),
  reportGenerationBlocked = false,
}: {
  initialState: PlantQrStates;
  labels?: N0MasterDataUi;
  /** Demo mode: the report QR can be viewed but not generated. */
  reportGenerationBlocked?: boolean;
}) {
  const pathname = usePathname();
  const plant = pathname.split("/")[2];
  // Empty while rendering on the server, so the link only appears once the page runs in the browser.
  const origin = useSyncExternalStore(subscribeToNothing, () => window.location.origin, () => "");
  const [states, setStates] = useState<PlantQrStates>(initialState);
  const [tokenType, setTokenType] = useState<PlantAccessTokenType>(PlantAccessTokenType.REPORT);
  const [qrImage, setQrImage] = useState<{ url: string; dataUrl: string } | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const current = states[tokenType];
  const title = tokenType === PlantAccessTokenType.REPORT ? labels.qr.reportToken : labels.qr.kioskToken;
  const publicUrl = origin && current.token
    ? `${origin}${plantQrPath(plant, tokenType)}?t=${encodeURIComponent(current.token)}`
    : "";
  const qrDataUrl = qrImage && qrImage.url === publicUrl ? qrImage.dataUrl : "";
  const demoBlocked = reportGenerationBlocked && tokenType === PlantAccessTokenType.REPORT;
  const isProtected = current.active && !current.replacementAllowed;
  const generationDisabled = busy || demoBlocked || isProtected;

  function updateState(type: PlantAccessTokenType, patch: Partial<PlantQrState>) {
    setStates((previous) => ({ ...previous, [type]: { ...previous[type], ...patch } }));
  }

  useEffect(() => {
    let cancelled = false;
    for (const type of TOKEN_TYPES) {
      const key = legacyStorageKey(plant, type);
      const savedToken = readLegacyToken(key);
      if (!savedToken) continue;
      if (initialState[type].token) {
        forgetLegacyToken(key);
        continue;
      }

      // The server checks the copy and keeps it when it still matches the plant's active QR.
      fetch(`/api/plants/${plant}/admin/qr-tokens/status`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type, token: savedToken }),
      })
        .then((response) => response.json())
        .then((json) => {
          if (cancelled || !json.ok) return;
          forgetLegacyToken(key);
          if (json.data?.active) {
            setStates((previous) => ({ ...previous, [type]: { ...previous[type], active: true, token: savedToken } }));
          } else {
            setMessage(labels.qr.savedLinkRevoked);
          }
        })
        .catch(() => {
          // No answer: the copy stays for the next visit.
        });
    }

    return () => {
      cancelled = true;
    };
  }, [initialState, labels.qr.savedLinkRevoked, plant]);

  useEffect(() => {
    if (!publicUrl) return;
    let cancelled = false;
    QRCode.toDataURL(publicUrl, {
      margin: 1,
      width: 360,
      errorCorrectionLevel: "M",
      color: {
        dark: "#0f172a",
        light: "#ffffff",
      },
    })
      .then((dataUrl) => {
        if (!cancelled) setQrImage({ url: publicUrl, dataUrl });
      })
      .catch(() => {
        // Without an image the link and the token stay available.
      });

    return () => {
      cancelled = true;
    };
  }, [publicUrl]);

  async function generate() {
    if (generationDisabled) return;
    const confirmation = current.active
      ? labels.qr.confirmReplace
      : formatMasterDataMessage(labels.qr.confirmGenerate, { token: title });
    if (!window.confirm(confirmation)) return;

    const type = tokenType;
    setBusy(true);
    setMessage("");

    try {
      const response = await fetch(`/api/plants/${plant}/admin/qr-tokens`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type, regenerate: true }),
      });
      const json = await response.json();

      if (!json.ok) {
        if (json.errorCode === "QR_REPLACEMENT_LOCKED") {
          // Someone switched replacement off (or used it) in the meantime: the QR stays protected.
          updateState(type, { active: true, replacementAllowed: false });
          setMessage(labels.qr.protectedNotice);
        } else if (json.errorCode === "QR_DEMO_DISABLED") {
          setMessage(labels.qr.demoDisabled);
        } else {
          setMessage(json.message ?? labels.qr.failedGenerate);
        }
        return;
      }

      updateState(type, {
        active: true,
        token: String(json.data.token ?? ""),
        createdAt: typeof json.data.createdAt === "string" ? json.data.createdAt : new Date().toISOString(),
        replacementAllowed: false,
      });
      setMessage(json.data.replaced ? labels.qr.replaced : labels.qr.generated);
    } catch {
      setMessage(labels.qr.failedGenerate);
    } finally {
      setBusy(false);
    }
  }

  async function toggleReplacement(enabled: boolean) {
    const type = tokenType;
    setBusy(true);
    setMessage("");

    try {
      const response = await fetch(`/api/plants/${plant}/admin/qr-tokens/replacement`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type, enabled }),
      });
      const json = await response.json();
      if (!json.ok) {
        setMessage(json.message ?? labels.qr.failedSwitch);
        return;
      }
      updateState(type, { replacementAllowed: Boolean(json.data?.replacementAllowed) });
    } catch {
      setMessage(labels.qr.failedSwitch);
    } finally {
      setBusy(false);
    }
  }

  function openLink() {
    if (!publicUrl) return;
    window.open(publicUrl, "_blank", "noopener,noreferrer");
  }

  async function copyLink() {
    if (!publicUrl) return;
    await navigator.clipboard.writeText(publicUrl);
    setMessage(labels.qr.linkCopied);
  }

  function downloadImage() {
    if (!qrDataUrl) return;
    const anchor = document.createElement("a");
    anchor.href = qrDataUrl;
    anchor.download = `qr-${plant}-${tokenType.toLowerCase()}.png`;
    anchor.click();
  }

  function printQr() {
    if (!qrDataUrl) return;
    const win = window.open("", "_blank", "width=900,height=700");
    if (!win) {
      setMessage(labels.qr.printBlocked);
      return;
    }

    const escapedUrl = publicUrl
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");

    const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${labels.qr.printQr}</title>
    <style>
      body { font-family: Arial, sans-serif; margin: 24px; color: #0f172a; }
      .wrap { max-width: 640px; margin: 0 auto; text-align: center; }
      img { width: 320px; height: 320px; border: 1px solid #e2e8f0; border-radius: 12px; padding: 10px; }
      .meta { margin-top: 14px; font-size: 13px; line-height: 1.5; word-break: break-all; }
      .actions { margin-top: 16px; }
      button { padding: 8px 12px; font-weight: 600; border: 0; border-radius: 8px; background: #0f172a; color: #fff; cursor: pointer; }
      .hint { margin-top: 10px; color: #475569; font-size: 12px; }
    </style>
  </head>
  <body>
    <main class="wrap">
      <h1>${tokenType} - ${plant.toUpperCase()}</h1>
      <img src="${qrDataUrl}" alt="QR code" />
      <p class="meta">${escapedUrl}</p>
      <div class="actions">
        <button type="button" onclick="window.print()">${labels.qr.print}</button>
      </div>
      <p class="hint">${labels.qr.printHint}</p>
    </main>
  </body>
</html>`;
    win.document.open();
    win.document.write(html);
    win.document.close();

    const runPrint = () => {
      try {
        win.focus();
        win.print();
      } catch {
        setMessage(labels.qr.printFailed);
      }
    };

    win.addEventListener("load", () => window.setTimeout(runPrint, 150), { once: true });
  }

  return (
    <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-900">{labels.qr.title}</h3>
        <HelpPopover title={labels.qr.title} body={labels.qr.help} buttonLabel={labels.helpButton} />
      </div>

      <select
        value={tokenType}
        disabled={busy}
        onChange={(event) => {
          setTokenType(event.target.value as PlantAccessTokenType);
          setMessage("");
        }}
        aria-label={labels.qr.tokenType}
        className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
      >
        <option value={PlantAccessTokenType.REPORT}>{labels.qr.reportToken}</option>
        <option value={PlantAccessTokenType.KIOSK}>{labels.qr.kioskToken}</option>
      </select>

      {!current.active ? (
        <p className="text-xs text-slate-700">{formatMasterDataMessage(labels.qr.noActive, { token: title })}</p>
      ) : null}
      {current.active && !current.token ? <p className="text-xs text-slate-700">{labels.qr.notRecovered}</p> : null}

      {current.active ? (
        <label className="flex items-center gap-2 text-sm text-slate-800">
          <input
            type="checkbox"
            role="switch"
            checked={current.replacementAllowed}
            disabled={busy || demoBlocked}
            onChange={(event) => toggleReplacement(event.target.checked)}
            className="h-4 w-4"
          />
          {labels.qr.allowReplace}
        </label>
      ) : null}

      <Button type="button" size="sm" onClick={generate} disabled={generationDisabled}>
        {busy
          ? labels.qr.working
          : formatMasterDataMessage(current.active ? labels.qr.replace : labels.qr.generate, { token: title })}
      </Button>

      {demoBlocked ? (
        <p className="text-xs text-slate-700">{labels.qr.demoDisabled}</p>
      ) : isProtected ? (
        <p className="text-xs text-slate-700">{labels.qr.protectedNotice}</p>
      ) : null}

      {message ? <FormMessage className="text-xs text-slate-700">{message}</FormMessage> : null}

      {publicUrl && current.token ? (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
          {qrDataUrl ? (
            <div className="flex justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrDataUrl}
                alt={formatMasterDataMessage(labels.qr.qrAlt, { type: tokenType })}
                className="h-56 w-56 rounded-lg border border-slate-300 bg-white p-2"
              />
            </div>
          ) : null}

          {current.createdAt ? (
            <p className="text-xs text-slate-500">
              {formatMasterDataMessage(labels.qr.createdAt, { date: current.createdAt.slice(0, 10) })}
            </p>
          ) : null}

          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{labels.qr.publicLink}</p>
            <a
              href={publicUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="block break-all text-xs text-teal-700 hover:underline"
            >
              {publicUrl}
            </a>
          </div>

          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{labels.qr.rawToken}</p>
            <code className="block break-all rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-700">
              {current.token}
            </code>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Button type="button" size="sm" variant="secondary" onClick={copyLink}>
              {labels.qr.copyLink}
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={openLink}>
              {labels.qr.openLink}
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={downloadImage}>
              {labels.qr.saveImage}
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={printQr}>
              {labels.qr.printQr}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
