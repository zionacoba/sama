// Holds Chrome's deferred install prompt for the whole session.
//
// beforeinstallprompt fires once per page load, often before the visitor
// reaches a page that shows the install banner (for example they land on a
// trip page, then navigate client-side to /profile). InstallCapture, mounted
// in the root layout, stores the event here; InstallBanner reads it with
// useSyncExternalStore.

export type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

type InstallState = {
  deferredPrompt: BeforeInstallPromptEvent | null;
  installed: boolean;
};

const SERVER_STATE: InstallState = { deferredPrompt: null, installed: false };

let state: InstallState = SERVER_STATE;
const listeners = new Set<() => void>();

function setState(next: InstallState) {
  state = next;
  listeners.forEach((listener) => listener());
}

export function setDeferredPrompt(event: BeforeInstallPromptEvent | null) {
  setState({ ...state, deferredPrompt: event });
}

export function markInstalled() {
  setState({ deferredPrompt: null, installed: true });
}

export function subscribeInstallState(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getInstallState() {
  return state;
}

export function getServerInstallState() {
  return SERVER_STATE;
}
