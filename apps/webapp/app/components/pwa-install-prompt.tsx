/**
 * Eager PWA install prompt.
 *
 * Mounted once in the root layout so every page load offers installation via
 * an in-app modal. `beforeinstallprompt` can only be prompted from a user
 * gesture, so the component never calls `prompt()` on load: the "Install"
 * button invokes `window.__shelfTriggerInstallPrompt` inside the click
 * handler. When no native prompt is available (iOS Safari never fires the
 * event) the dialog explains how to install manually.
 *
 * Dismissal is in-memory only: a new page visit prompts again until the app
 * is installed. Installation is persisted in `localStorage` (`appinstalled`,
 * an accepted native prompt, or running standalone), after which the component
 * renders nothing for good, including in a later normal browser visit.
 *
 * @see {@link file://./../utils/pwa-install.ts}
 * @see {@link file://./../root.tsx}
 */
import { useEffect, useRef, useState } from "react";
import { SmartphoneIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Dialog } from "~/components/layout/dialog";
import { Button } from "~/components/shared/button";
import type {
  InstallPromptOutcome,
  PwaInstallPlatform,
} from "~/utils/pwa-install";
import {
  PWA_INSTALL_AVAILABLE_EVENT,
  PWA_INSTALLED_EVENT,
  hasPwaInstalledMarker,
  pwaInstallPlatform,
  writePwaInstalledMarker,
} from "~/utils/pwa-install";

type PwaInstallPromptProps = {
  /** Instance app name shown in the dialog and instructions. */
  appName: string;
};

/** Whether the page is already running as an installed app. */
function isStandaloneDisplayMode() {
  const iosStandalone =
    "standalone" in navigator &&
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return (
    iosStandalone ||
    (typeof window.matchMedia === "function" &&
      window.matchMedia("(display-mode: standalone)").matches)
  );
}

/** Whether the app was installed now or in an earlier visit. */
function isAlreadyInstalled() {
  return window.__shelfPwaInstalled === true || hasPwaInstalledMarker();
}

/** Whether the early capture script stored a prompt and its trigger helper. */
function hasNativePrompt() {
  return Boolean(
    window.__shelfInstallPrompt && window.__shelfTriggerInstallPrompt
  );
}

/**
 * Eager install modal shown once per page load, with a native prompt button
 * when the browser offers one and manual instructions otherwise.
 */
export function PwaInstallPrompt({ appName }: PwaInstallPromptProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [promptAvailable, setPromptAvailable] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);
  const [platform, setPlatform] = useState<PwaInstallPlatform>("other");
  const dismissedRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (isStandaloneDisplayMode()) {
      writePwaInstalledMarker();
      dismissedRef.current = true;
      return;
    }
    if (isAlreadyInstalled()) {
      dismissedRef.current = true;
      return;
    }

    setPlatform(
      pwaInstallPlatform(navigator.userAgent, navigator.maxTouchPoints ?? 0)
    );
    setPromptAvailable(hasNativePrompt());
    setOpen(true);

    const refreshAvailability = () => {
      if (dismissedRef.current) return;
      const available = hasNativePrompt();
      setPromptAvailable(available);
      if (available) setShowInstructions(false);
    };

    const onInstalled = () => {
      writePwaInstalledMarker();
      dismissedRef.current = true;
      setOpen(false);
    };

    window.addEventListener(PWA_INSTALL_AVAILABLE_EVENT, refreshAvailability);
    window.addEventListener("beforeinstallprompt", refreshAvailability);
    window.addEventListener(PWA_INSTALLED_EVENT, onInstalled);
    window.addEventListener("appinstalled", onInstalled);

    return () => {
      window.removeEventListener(
        PWA_INSTALL_AVAILABLE_EVENT,
        refreshAvailability
      );
      window.removeEventListener("beforeinstallprompt", refreshAvailability);
      window.removeEventListener(PWA_INSTALLED_EVENT, onInstalled);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const dismiss = () => {
    dismissedRef.current = true;
    setOpen(false);
  };

  const handleInstall = async () => {
    if (dismissedRef.current) return;
    const trigger = window.__shelfTriggerInstallPrompt;
    if (!window.__shelfInstallPrompt || !trigger) {
      setShowInstructions(true);
      return;
    }

    let outcome: InstallPromptOutcome;
    try {
      outcome = await trigger();
    } catch {
      outcome = "error";
    }

    if (outcome === "accepted") {
      writePwaInstalledMarker();
      dismissedRef.current = true;
      setOpen(false);
      return;
    }
    if (outcome === "dismissed") {
      dismissedRef.current = true;
      setOpen(false);
      return;
    }

    setPromptAvailable(hasNativePrompt());
    setShowInstructions(true);
  };

  if (!open) return null;

  const title = t("shared.pwaInstall.title", { appName });
  const instructions =
    platform === "ios"
      ? t("shared.pwaInstall.iosInstructions")
      : t("shared.pwaInstall.otherInstructions");

  return (
    <Dialog
      open={open}
      onClose={dismiss}
      title={<h2 className="text-lg font-semibold text-gray-900">{title}</h2>}
    >
      <div className="px-6 pb-6 text-sm text-gray-700">
        <div className="flex items-start gap-3">
          <SmartphoneIcon
            className="size-5 shrink-0 text-primary-600"
            aria-hidden="true"
          />
          <p>{t("shared.pwaInstall.description", { appName })}</p>
        </div>
        {showInstructions || !promptAvailable ? (
          <p className="mt-4">{instructions}</p>
        ) : null}
        <div className="mt-6 flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={dismiss}>
            {t("shared.pwaInstall.notNow")}
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={() => void handleInstall()}
          >
            {t("shared.pwaInstall.install")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
