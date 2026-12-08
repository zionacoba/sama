"use client";

import { useEffect } from "react";
import {
  markInstalled,
  setDeferredPrompt,
  type BeforeInstallPromptEvent,
} from "./install-store";

// Mounted once in the root layout. Renders nothing.
// - Registers the pass-through service worker (production only, client only).
// - Captures beforeinstallprompt on every page. preventDefault() stops Chrome's
//   own mini-infobar, so the only install UI is InstallBanner, which appears
//   only on the pages that render it.
export function InstallCapture() {
  useEffect(() => {
    function onBeforeInstallPrompt(event: Event) {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    }

    function onAppInstalled() {
      markInstalled();
    }

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);

    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .catch(() => {
          // Installability is optional; the site works without a service worker.
        });
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  return null;
}
