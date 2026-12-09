import { describe, expect, it } from "vitest";
import {
  canShowAndroidInstall,
  detectInstallPlatform,
  INSTALL_DISMISS_DURATION_MS,
  isDismissalActive,
} from "@/lib/install-platform";

const UA = {
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
  ipadOSSafari:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15",
  macSafari:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15",
  iphoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0.7204.119 Mobile/15E148 Safari/604.1",
  iphoneFirefox:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/140.0 Mobile/15E148 Safari/605.1.15",
  iphoneEdge:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/138.0.3351.83 Mobile/15E148 Safari/605.1.15",
  iphoneGoogleApp:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/377.0.779123456 Mobile/15E148 Safari/604.1",
  iphoneFacebook:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/520.0.0.38.101;FBBV/123456789;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/18.5;FBSS/3;FBID/phone;FBLC/en_US;FBOP/5]",
  iphoneMessenger:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/510.0.0.47.109;FBBV/123456789;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/18.5;FBSS/3;FBCR/;FBID/phone;FBLC/en_US;FBOP/5]",
  iphoneInstagram:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 385.0.0.34.86 (iPhone15,2; iOS 18_5; en_US; en; scale=3.00; 1179x2556; 742167451)",
  androidChrome:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36",
  androidFacebook:
    "Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0.7204.63 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/520.0.0.38.101;]",
  androidMessenger:
    "Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0.7204.63 Mobile Safari/537.36 [FB_IAB/Orca-Android;FBAV/510.0.0.47.109;]",
  androidInstagram:
    "Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0.7204.63 Mobile Safari/537.36 Instagram 385.0.0.34.86 Android (34/14; 480dpi; 1080x2340; samsung; SM-S918B; dm3q; qcom; en_US; 742167451)",
  androidSamsung:
    "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36",
  macChrome:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36",
  windowsChrome:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36",
  windowsEdge:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36 Edg/138.0.3351.83",
};

describe("detectInstallPlatform", () => {
  it("detects Safari on iPhone", () => {
    expect(detectInstallPlatform(UA.iphoneSafari, 5)).toBe("ios-safari");
  });

  it("detects Safari on iPadOS, which reports a Mac user agent with touch", () => {
    expect(detectInstallPlatform(UA.ipadOSSafari, 5)).toBe("ios-safari");
  });

  it("does not treat desktop Mac Safari (no touch) as iOS", () => {
    expect(detectInstallPlatform(UA.macSafari, 0)).toBe("other");
  });

  it("does not show the Safari instruction in other iOS browsers", () => {
    expect(detectInstallPlatform(UA.iphoneChrome, 5)).toBe("other");
    expect(detectInstallPlatform(UA.iphoneFirefox, 5)).toBe("other");
    expect(detectInstallPlatform(UA.iphoneEdge, 5)).toBe("other");
    expect(detectInstallPlatform(UA.iphoneGoogleApp, 5)).toBe("other");
  });

  it("detects Facebook, Messenger and Instagram in-app browsers on iOS", () => {
    expect(detectInstallPlatform(UA.iphoneFacebook, 5)).toBe("in-app");
    expect(detectInstallPlatform(UA.iphoneMessenger, 5)).toBe("in-app");
    expect(detectInstallPlatform(UA.iphoneInstagram, 5)).toBe("in-app");
  });

  it("detects Facebook, Messenger and Instagram in-app browsers on Android", () => {
    expect(detectInstallPlatform(UA.androidFacebook, 5)).toBe("in-app");
    expect(detectInstallPlatform(UA.androidMessenger, 5)).toBe("in-app");
    expect(detectInstallPlatform(UA.androidInstagram, 5)).toBe("in-app");
  });

  it("leaves Android browsers to beforeinstallprompt", () => {
    expect(detectInstallPlatform(UA.androidChrome, 5)).toBe("other");
    expect(detectInstallPlatform(UA.androidSamsung, 5)).toBe("other");
  });
});

describe("canShowAndroidInstall", () => {
  it("shows the Install banner on Android Chrome once beforeinstallprompt fired", () => {
    expect(detectInstallPlatform(UA.androidChrome, 5)).toBe("other");
    expect(canShowAndroidInstall(UA.androidChrome, true)).toBe(true);
  });

  it("shows nothing on Android until beforeinstallprompt fires", () => {
    expect(canShowAndroidInstall(UA.androidChrome, false)).toBe(false);
  });

  it("shows nothing on desktop Chrome on Mac, even with beforeinstallprompt", () => {
    expect(detectInstallPlatform(UA.macChrome, 0)).toBe("other");
    expect(canShowAndroidInstall(UA.macChrome, true)).toBe(false);
  });

  it("shows nothing on desktop Chrome on Windows, even with beforeinstallprompt", () => {
    expect(detectInstallPlatform(UA.windowsChrome, 0)).toBe("other");
    expect(canShowAndroidInstall(UA.windowsChrome, true)).toBe(false);
  });

  it("shows nothing on desktop Edge, even with beforeinstallprompt", () => {
    expect(canShowAndroidInstall(UA.windowsEdge, true)).toBe(false);
  });
});

describe("isDismissalActive", () => {
  const now = Date.UTC(2026, 11, 9, 12, 0, 0);

  it("is not active when nothing is stored", () => {
    expect(isDismissalActive(null, now)).toBe(false);
  });

  it("is active within 30 days of dismissing", () => {
    expect(isDismissalActive(String(now), now)).toBe(true);
    expect(isDismissalActive(String(now - INSTALL_DISMISS_DURATION_MS + 1), now)).toBe(true);
  });

  it("expires at 30 days", () => {
    expect(isDismissalActive(String(now - INSTALL_DISMISS_DURATION_MS), now)).toBe(false);
    expect(isDismissalActive(String(now - INSTALL_DISMISS_DURATION_MS * 2), now)).toBe(false);
  });

  it("ignores unparseable values", () => {
    expect(isDismissalActive("yes", now)).toBe(false);
    expect(isDismissalActive("", now)).toBe(false);
  });

  it("ignores a timestamp in the future", () => {
    expect(isDismissalActive(String(now + 60_000), now)).toBe(false);
  });
});
