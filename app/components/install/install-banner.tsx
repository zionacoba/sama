"use client";

import Image from "next/image";
import { useSyncExternalStore } from "react";
import {
  canShowAndroidInstall,
  detectInstallPlatform,
  INSTALL_DISMISS_KEY,
  isDismissalActive,
  type InstallPlatform,
} from "@/lib/install-platform";
import {
  getInstallState,
  getServerInstallState,
  markInstalled,
  setDeferredPrompt,
  subscribeInstallState,
} from "./install-store";

// Small dismissible "install the app" card.
//   Android: shown only once beforeinstallprompt has fired (captured by
//     InstallCapture in the root layout) AND the user agent is Android; the
//     Install button opens the native dialog. Desktop Chrome/Edge also fire
//     beforeinstallprompt but get nothing.
//   iPhone/iPad Safari: no install API, so it shows the Add to Home Screen
//     instruction instead.
//   Facebook/Messenger/Instagram in-app browsers, already-installed app, or a
//     dismissal in the last 30 days: renders nothing.
//
// Render it ONLY on the pages that should offer installing. It must never be
// rendered on a trip page or inside the booking form.

type BannerEnv = {
  platform: InstallPlatform;
  userAgent: string;
  standalone: boolean;
  dismissed: boolean;
};

// Read once per page load, then kept in memory so a dismissal on one page
// hides the banner on the next page after a client-side navigation.
let cachedEnv: BannerEnv | null = null;
const envListeners = new Set<() => void>();

function readEnv(): BannerEnv {
  if (cachedEnv) return cachedEnv;

  const standalone =
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;

  let dismissed: boolean;
  try {
    dismissed = isDismissalActive(window.localStorage.getItem(INSTALL_DISMISS_KEY), Date.now());
  } catch {
    // Storage blocked (private mode, disabled cookies): we could not remember
    // a dismissal, so don't show something the visitor can't make go away.
    dismissed = true;
  }

  cachedEnv = {
    platform: detectInstallPlatform(navigator.userAgent, navigator.maxTouchPoints ?? 0),
    userAgent: navigator.userAgent,
    standalone,
    dismissed,
  };
  return cachedEnv;
}

function subscribeEnv(listener: () => void) {
  envListeners.add(listener);
  return () => {
    envListeners.delete(listener);
  };
}

function getServerEnv(): BannerEnv | null {
  return null;
}

function rememberDismissal() {
  try {
    window.localStorage.setItem(INSTALL_DISMISS_KEY, String(Date.now()));
  } catch {
    // Storage blocked: the banner still hides for the rest of this page load.
  }
  cachedEnv = { ...readEnv(), dismissed: true };
  envListeners.forEach((listener) => listener());
}

export function InstallBanner({ className = "" }: { className?: string }) {
  // Server render and hydration see null, so nothing is rendered until the
  // client has checked the browser. No hydration mismatch.
  const env = useSyncExternalStore(subscribeEnv, readEnv, getServerEnv);
  const { deferredPrompt, installed } = useSyncExternalStore(
    subscribeInstallState,
    getInstallState,
    getServerInstallState,
  );

  if (!env || env.standalone || env.dismissed || installed) return null;
  if (env.platform === "in-app") return null;

  const isIOSSafari = env.platform === "ios-safari";
  if (!isIOSSafari && !canShowAndroidInstall(env.userAgent, deferredPrompt !== null)) return null;

  async function handleInstall() {
    if (!deferredPrompt) return;
    // The event can only be used once.
    setDeferredPrompt(null);
    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === "accepted") {
        markInstalled();
      } else {
        rememberDismissal();
      }
    } catch {
      // The prompt failed to open; the banner is already hidden because the
      // event was cleared above.
    }
  }

  return (
    <section
      aria-label="Install the Sama app"
      className={`w-full rounded-2xl border border-stone-200 bg-trailhead-muted px-4 py-4 text-left ${className}`}
    >
      <div className="flex items-start gap-3">
        <Image src="/icon-192.png" alt="" width={40} height={40} className="h-10 w-10 shrink-0 rounded-xl" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-stone-900">Get the Sama app</p>
          {isIOSSafari ? (
            <p className="mt-0.5 text-xs text-stone-600">
              Tap Share{" "}
              <svg
                aria-hidden="true"
                className="inline h-4 w-4 align-text-bottom text-stone-700"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12M8 7l4-4 4 4M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7" />
              </svg>
              , then Add to Home Screen.
            </p>
          ) : (
            <p className="mt-0.5 text-xs text-stone-600">
              Open Sama from your home screen, with your bookings one tap away.
            </p>
          )}
          {!isIOSSafari && (
            <button
              type="button"
              onClick={handleInstall}
              className="mt-3 rounded-xl bg-trailhead px-4 py-2 text-sm font-semibold text-white transition hover:bg-trailhead-dark"
            >
              Install
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={rememberDismissal}
          aria-label="Dismiss"
          className="-m-1 shrink-0 rounded-lg p-1 text-stone-500 transition hover:bg-white/60 hover:text-stone-700"
        >
          <svg aria-hidden="true" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
    </section>
  );
}
