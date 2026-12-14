import { initAnalytics, trackPageView as trackUnifiedPageView } from './analytics';
import { installGlobalClickCapture } from './analyticsClickCapture';

let initStarted = false;
let initScheduled = false;
let visibilityHandler: (() => void) | null = null;

const runInit = (): void => {
  if (initStarted) return;
  initStarted = true;
  if (visibilityHandler && typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', visibilityHandler);
    visibilityHandler = null;
  }
  initAnalytics();
};

const scheduleInit = (): void => {
  if (initScheduled || initStarted) return;
  initScheduled = true;
  if (typeof window === 'undefined') return;
  const idle = (window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  }).requestIdleCallback;
  if (typeof idle === 'function') {
    idle(() => runInit(), { timeout: 2500 });
  } else {
    window.setTimeout(runInit, 1500);
  }
};

/**
 * Installs click capture immediately (cheap, event-queued), but defers the
 * analytics SDK/script bootstrap to idle so PostHog + GA never compete with
 * first paint. Hidden-tab boots where requestIdleCallback may not fire are
 * covered by the visibilitychange fallback: the listener stays subscribed
 * across visibility changes that leave the tab hidden (a `{ once: true }`
 * listener would be dropped by the first such event, before the tab ever
 * becomes visible) and only unsubscribes once init actually runs.
 */
export const initGA = () => {
  installGlobalClickCapture();
  scheduleInit();
  if (!visibilityHandler && typeof document !== 'undefined') {
    const onVisibilityChange = () => {
      if (document.hidden) return;
      runInit();
    };
    visibilityHandler = onVisibilityChange;
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
};

export const trackPageView = (path: string) => {
  trackUnifiedPageView(path);
};
