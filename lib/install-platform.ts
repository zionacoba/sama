// Pure helpers for the install-the-app banner. No window/navigator access here,
// so they can be unit tested with plain user agent strings.
//
// Android: the Install button needs BOTH a stored beforeinstallprompt event and
// an Android user agent. Desktop Chrome and Edge also fire beforeinstallprompt,
// but the banner is meant for phones only, so they show nothing.

export type InstallPlatform =
  // Facebook, Messenger or Instagram in-app browser: cannot install, and their
  // cookies are not shared with the real browser, so the banner shows nothing.
  | "in-app"
  // Safari on iPhone/iPad: no install API, so the banner shows the
  // "tap Share, then Add to Home Screen" instruction.
  | "ios-safari"
  // Everything else: rely on beforeinstallprompt, or show nothing.
  | "other";

// FBAN/FBAV: Facebook and Messenger on iOS. FB_IAB/FB4A: Facebook on Android.
// Orca-Android / Messenger: Messenger. Instagram: Instagram on both.
const IN_APP_PATTERN = /FBAN|FBAV|FB_IAB|FB4A|Orca-Android|Messenger|Instagram/i;

const IOS_DEVICE_PATTERN = /iPhone|iPad|iPod/;

// Other iOS browsers and apps put Share somewhere else (or have no Add to Home
// Screen at all), so the Safari instruction would be wrong for them.
const IOS_NON_SAFARI_PATTERN = /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\/|YaBrowser|DuckDuckGo|Brave/;

export function detectInstallPlatform(userAgent: string, maxTouchPoints: number): InstallPlatform {
  if (IN_APP_PATTERN.test(userAgent)) return "in-app";

  // iPadOS 13+ reports a desktop Mac user agent; touch support tells them apart.
  const isIOSDevice =
    IOS_DEVICE_PATTERN.test(userAgent) ||
    (/Macintosh/.test(userAgent) && maxTouchPoints > 1);

  const looksLikeSafari = /Version\/[\d.]+/.test(userAgent) && /Safari\//.test(userAgent);

  if (isIOSDevice && looksLikeSafari && !IOS_NON_SAFARI_PATTERN.test(userAgent)) {
    return "ios-safari";
  }

  return "other";
}

const ANDROID_PATTERN = /Android/i;

// True when the Android "Install" banner may show: the browser has fired
// beforeinstallprompt AND the user agent is Android. Call this only after
// ruling out in-app browsers with detectInstallPlatform.
export function canShowAndroidInstall(userAgent: string, hasDeferredPrompt: boolean): boolean {
  return hasDeferredPrompt && ANDROID_PATTERN.test(userAgent);
}

// localStorage key holding the time (ms since epoch) the banner was dismissed.
// One key for every page, so one dismissal hides the banner everywhere.
export const INSTALL_DISMISS_KEY = "sama:install-dismissed-at";

export const INSTALL_DISMISS_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

// True while a stored dismissal is still within its 30 days. A missing,
// unparseable or future timestamp (clock changed) counts as no dismissal.
export function isDismissalActive(storedValue: string | null, now: number): boolean {
  if (storedValue === null) return false;
  const dismissedAt = Number(storedValue);
  if (!Number.isFinite(dismissedAt)) return false;
  const elapsed = now - dismissedAt;
  return elapsed >= 0 && elapsed < INSTALL_DISMISS_DURATION_MS;
}
