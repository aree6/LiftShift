import { getAnalyticsClientId } from './analyticsClientId';

type AnalyticsProperties = Record<string, unknown>;

const INIT_FLAG = '__liftshift_analytics_initialized';

// Pre-init PostHog operations are kept in a single ordered queue so replay
// on init preserves the caller's identify/capture/context sequence. (The
// previous separate queues always replayed captures before identify, so
// events queued after an identify were still attributed anonymously.)
type QueuedPosthogOp =
  | { kind: 'capture'; event: string; properties?: AnalyticsProperties }
  | { kind: 'register'; properties: AnalyticsProperties }
  | { kind: 'identify'; distinctId: string; properties?: Record<string, unknown> }
  | { kind: 'reset' };

let posthogClient: any = null;
let posthogInitPromise: Promise<void> | null = null;
let queuedPosthogOps: QueuedPosthogOp[] = [];

// Preserve the previous flood cap (last 100 queued captures) without
// dropping queued identify/register/reset operations.
const MAX_QUEUED_CAPTURES = 100;

const enqueuePosthogOp = (op: QueuedPosthogOp): void => {
  queuedPosthogOps.push(op);
  if (op.kind !== 'capture') return;
  let captureCount = 0;
  for (const queued of queuedPosthogOps) {
    if (queued.kind === 'capture') captureCount += 1;
  }
  while (captureCount > MAX_QUEUED_CAPTURES) {
    const idx = queuedPosthogOps.findIndex((queued) => queued.kind === 'capture');
    if (idx === -1) break;
    queuedPosthogOps.splice(idx, 1);
    captureCount -= 1;
  }
};
// Analytics initialization is deferred until idle (see util/integrations/ga.ts)
// so posthog-js + GA scripts/requests don't compete with first paint. Events
// and context emitted before then are queued and flushed by initAnalytics.
let analyticsStartRequested = false;
let queuedGaEvents: Array<{ name: string; properties: AnalyticsProperties }> = [];

const enqueueGaEvent = (name: string, properties: AnalyticsProperties): void => {
  queuedGaEvents.push({ name, properties });
  if (queuedGaEvents.length > 100) queuedGaEvents = queuedGaEvents.slice(-100);
};

const dispatchGaEvent = (name: string, properties: AnalyticsProperties): void => {
  const gaId = getGaMeasurementId();
  if (!gaId) return;
  if (!analyticsStartRequested) {
    enqueueGaEvent(name, properties);
    return;
  }
  ensureGtagLoaded(gaId);
  const gtag = (window as any).gtag;
  if (typeof gtag === 'function') {
    try {
      gtag('event', name, properties);
    } catch {
      // ignore
    }
  }
};

const flushGaEvents = (): void => {
  if (queuedGaEvents.length === 0) return;
  const gtag = (window as any).gtag;
  if (typeof gtag !== 'function') return;
  const queued = queuedGaEvents;
  queuedGaEvents = [];
  for (const item of queued) {
    try {
      gtag('event', item.name, item.properties);
    } catch {
      // ignore
    }
  }
};

const shouldEnableAnalytics = (): boolean => {
  const disabled = String(import.meta.env.VITE_ANALYTICS_DISABLED ?? '').trim();
  return disabled !== '1' && disabled.toLowerCase() !== 'true';
};

// Session replay (rrweb) mirrors and serializes every DOM mutation; on phones
// that makes mount-heavy tab switches visibly janky. Keep event analytics on
// mobile, but skip the recorder there so navigation stays responsive. Desktop
// (fine pointer, wide viewport) keeps replay enabled.
const shouldEnableSessionRecording = (): boolean => {
  if (typeof window === 'undefined') return true;
  try {
    if (window.innerWidth < 768) return false;
    if (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) {
      return false;
    }
  } catch {
    // fall through to default
  }
  return true;
};

const getGaMeasurementId = (): string | null => {
  const id = import.meta.env.VITE_GA_MEASUREMENT_ID ?? import.meta.env.VITE_PUBLIC_GA_MEASUREMENT_ID;
  return typeof id === 'string' && id.trim() ? id.trim() : null;
};

const getPosthogConfig = (): { key: string; host: string; uiHost: string } | null => {
  const key = import.meta.env.VITE_PUBLIC_POSTHOG_KEY ?? import.meta.env.VITE_POSTHOG_KEY;
  const host = import.meta.env.VITE_PUBLIC_POSTHOG_HOST ??
    import.meta.env.VITE_POSTHOG_HOST ??
    'https://us.i.posthog.com';
  const uiHost = import.meta.env.VITE_PUBLIC_POSTHOG_UI_HOST ??
    import.meta.env.VITE_POSTHOG_UI_HOST ??
    'https://us.posthog.com';
  if (!key || !key.trim()) return null;
  return {
    key: key.trim(),
    host: typeof host === 'string' && host.trim() ? host.trim() : 'https://us.i.posthog.com',
    uiHost: typeof uiHost === 'string' && uiHost.trim() ? uiHost.trim() : 'https://us.posthog.com'
  };
};

const getCookieDomain = (): string | undefined => {
  if (typeof window === 'undefined') return undefined;
  const host = (window.location?.hostname ?? '').trim();
  if (!host) return undefined;
  const normalized = host.replace(/^www\./i, '').toLowerCase();
  // GA rejects domains without a dot; let GA default for localhost or unusual hosts.
  if (normalized === 'localhost') return undefined;
  if (!normalized.includes('.')) return undefined;
  return normalized;
};

const isGithubPagesHost = (): boolean => {
  if (typeof window === 'undefined') return false;
  const host = (window.location?.hostname ?? '').trim().toLowerCase();
  return host.endsWith('.github.io');
};

const ensurePosthogInitialized = (): void => {
  if (typeof window === 'undefined') return;
  if (!shouldEnableAnalytics()) return;
  if (posthogClient) return;
  if (posthogInitPromise) return;

  const posthogCfg = getPosthogConfig();
  if (!posthogCfg) return;

  const enableSessionRecording = shouldEnableSessionRecording();
  posthogInitPromise = (enableSessionRecording
    ? Promise.all([
        import('posthog-js'),
        import('posthog-js/dist/posthog-recorder')
      ])
    : import('posthog-js').then((m: any) => [m])
  )
    .then(([m]: any[]) => {
      posthogClient = m?.default ?? m;
      if (!posthogClient?.init) return;

      posthogClient.init(posthogCfg.key, {
        api_host: posthogCfg.host,
        ui_host: posthogCfg.uiHost,
        disable_external_dependency_loading: true,
        ...(isGithubPagesHost()
          ? {
              cross_subdomain_cookie: false,
              persistence: 'localStorage',
            }
          : {}),
        autocapture: {
          dom_event_allowlist: ['click', 'submit'],
          element_allowlist: ['a', 'button', 'form', 'label'],
          capture_copied_text: false,
        },
        capture_pageview: false,
        capture_pageleave: true,
        disable_session_recording: !enableSessionRecording,
        ...(enableSessionRecording
          ? {
              // rrweb (session replay) traverses iframe content while mirroring
              // mutations. On Firefox, walking a cross-origin iframe (the Buy Me a
              // Coffee widget) throws SecurityError / "Permission denied to access
              // property nodeType". Never record iframe contents.
              session_recording: {
                blockSelector: 'iframe',
              },
            }
          : {}),
      });

      try {
        posthogClient.register(getCommonProperties());
      } catch {
        // ignore
      }

      // Replay queued operations in their original call order, so an
      // identify/context queued before a capture is applied before it.
      const queued = queuedPosthogOps;
      queuedPosthogOps = [];
      for (const op of queued) {
        try {
          if (op.kind === 'capture') {
            posthogClient.capture(op.event, op.properties);
          } else if (op.kind === 'register') {
            posthogClient.register(op.properties);
          } else if (op.kind === 'identify') {
            posthogClient.identify(op.distinctId, op.properties);
          } else {
            posthogClient.reset();
          }
        } catch {
          // ignore per-op so one failure does not drop the remaining queue
        }
      }
    })
    .catch(() => {
      posthogInitPromise = null;
    })
    .then(() => {
    });
};

function ensureGtagLoaded(measurementId: string) {
  if (typeof window === 'undefined') return;
  (window as any).dataLayer = (window as any).dataLayer || [];
  (window as any).gtag = (window as any).gtag || function () {
    (window as any).dataLayer.push(arguments);
  };

  if ((window as any).__liftshift_ga_loaded) return;
  (window as any).__liftshift_ga_loaded = true;

  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
  document.head.appendChild(script);

  (window as any).gtag('js', new Date());
  (window as any).gtag('config', measurementId, {
    send_page_view: false,
    cookie_domain: getCookieDomain(),
    cookie_update: false,
  });
}

const getCommonProperties = (): AnalyticsProperties => {
  return {
    app: 'LiftShift',
    client_id: getAnalyticsClientId(),
    env: import.meta.env.MODE ?? (import.meta.env.PROD ? 'production' : import.meta.env.DEV ? 'development' : 'unknown'),
  };
};

export const initAnalytics = (): void => {
  if (typeof window === 'undefined') return;
  if ((window as any)[INIT_FLAG]) return;
  (window as any)[INIT_FLAG] = true;

  if (!shouldEnableAnalytics()) return;

  analyticsStartRequested = true;

  const gaId = getGaMeasurementId();
  if (gaId) {
    ensureGtagLoaded(gaId);
    flushGaEvents();
  }

  ensurePosthogInitialized();

  try {
    // Per-message flood cap: a single looping user (e.g. 537 M_ID rejections)
    // must arrive as 1 error + count, not 537 events.
    const errorCounts = new Map<string, number>();
    const ERROR_CAP_PER_MESSAGE = 10;

    const isNoise = (text: string): boolean => {
      return (
        text.includes('ResizeObserver loop completed') ||
        text.includes('Failed to connect to MetaMask') ||
        text.includes('adoptedStyleSheets') ||
        text === 'Script error.' ||
        // Transient asset/CDN fetch failures from the dotlottie loading
        // animation are already handled by the player (blank/retry on next
        // mount) and should not create Error Tracking issues.
        text.includes('Failed to load animation data from URL:') ||
        text.includes('Primary WASM URL failed:') ||
        text.includes('Backup WASM URL failed:') ||
        text.includes('WASM loading failed from all sources.') ||
        text.includes('[dotlottie-web] Initialization failed:')
      );
    };

    const getRelease = (): string => {
      try {
        return (import.meta.env.VITE_APP_VERSION as string) || 'unknown';
      } catch {
        return 'unknown';
      }
    };

    const shouldCapture = (key: string, text: string): boolean => {
      if (!text || isNoise(text)) return false;
      const n = (errorCounts.get(key) ?? 0) + 1;
      errorCounts.set(key, n);
      return n <= ERROR_CAP_PER_MESSAGE;
    };

    const currentRoute = (): string => {
      try {
        return `${window.location.pathname || '/'}${window.location.search || ''}`.slice(0, 200);
      } catch {
        return 'unknown';
      }
    };

    // Native $exception events (PostHog Error Tracking grouping, issue list,
    // replay linkage). captureException ships in posthog-js core — no external
    // dependency, unlike session replay. Best-effort: custom frontend_error
    // events above remain the primary record.
    const captureNativeException = (err: unknown, extra?: AnalyticsProperties): void => {
      try {
        if (!posthogClient?.captureException) return;
        const wrapped = err instanceof Error ? err : new Error(String(err ?? 'unknown error').slice(0, 500));
        posthogClient.captureException(wrapped, {
          ...getCommonProperties(),
          route: currentRoute(),
          release: getRelease(),
          ...(extra || {}),
        });
      } catch {
        // ignore — error reporting must never throw
      }
    };

    window.addEventListener('error', (e) => {
      const message = String((e as any)?.message ?? '');
      if (!shouldCapture(`err:${message.slice(0, 120)}`, message)) return;
      trackEvent('frontend_error', {
        message,
        filename: (e as any)?.filename,
        lineno: (e as any)?.lineno,
        colno: (e as any)?.colno,
        stack: String((e as any)?.error?.stack ?? '').slice(0, 2000),
        route: currentRoute(),
        release: getRelease(),
      });
      captureNativeException((e as any)?.error ?? message, { source: 'window.onerror' });
    });

    window.addEventListener('unhandledrejection', (e) => {
      const reason = String((e as any)?.reason ?? '');
      if (!shouldCapture(`rej:${reason.slice(0, 120)}`, reason)) return;
      trackEvent('frontend_unhandled_rejection', {
        reason: reason.slice(0, 2000),
        route: currentRoute(),
        release: getRelease(),
      });
      captureNativeException((e as any)?.reason ?? reason, { source: 'unhandledrejection' });
    });

    // Console-error bridge: developer-logged errors (fetch failures, validation
    // fallbacks) never reach window.onerror. Forward them through the same
    // caps + noise filter. Re-entrancy guarded: our own pipeline never logs.
    try {
      const origConsoleError = console.error.bind(console);
      let inBridge = false;
      (console as any).error = (...args: unknown[]) => {
        try {
          origConsoleError(...args);
        } catch {
          // ignore
        }
        if (inBridge) return;
        try {
          inBridge = true;
          const firstErr = args.find((a) => a instanceof Error) as Error | undefined;
          const text = args
            .map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : String(a)))
            .join(' ')
            .slice(0, 500);
          if (!shouldCapture(`con:${text.slice(0, 120)}`, text)) return;
          trackEvent('frontend_error', {
            message: text,
            source: 'console.error',
            stack: String(firstErr?.stack ?? '').slice(0, 2000),
            route: currentRoute(),
            release: getRelease(),
          });
          captureNativeException(firstErr ?? text, { source: 'console.error' });
        } catch {
          // ignore
        } finally {
          inBridge = false;
        }
      };
    } catch {
      // ignore — console wrapping must never break logging
    }
  } catch {
    // ignore
  }

  // Field Web Vitals (RUM): dynamic import so a RUM failure can never affect
  // analytics init or the app. No static import (avoids a module cycle with
  // webVitals.ts, which reports through trackEvent).
  import('./webVitals')
    .then((m) => m.initWebVitals())
    .catch(() => {
      // ignore
    });
};

export const trackPageView = (path: string, properties?: AnalyticsProperties): void => {
  if (!shouldEnableAnalytics()) return;
  if (typeof window === 'undefined') return;

  const common = getCommonProperties();
  const merged = { ...common, ...(properties || {}) };

  dispatchGaEvent('page_view', {
    page_title: document.title,
    page_location: `${window.location.origin}${path}`,
    page_path: path,
    ...merged,
  });

  if (analyticsStartRequested) ensurePosthogInitialized();

  const phProps = { ...merged, path };
  if (posthogClient?.capture) {
    try {
      posthogClient.capture('$pageview', phProps);
    } catch {
      // ignore
    }
  } else {
    enqueuePosthogOp({ kind: 'capture', event: '$pageview', properties: phProps });
  }
};

export const trackEvent = (name: string, properties?: AnalyticsProperties): void => {
  if (!shouldEnableAnalytics()) return;
  if (typeof window === 'undefined') return;

  const common = getCommonProperties();
  const merged = { ...common, ...(properties || {}) };

  dispatchGaEvent(name, merged);

  if (analyticsStartRequested) ensurePosthogInitialized();

  if (posthogClient?.capture) {
    try {
      posthogClient.capture(name, merged);
    } catch {
      // ignore
    }
  } else {
    enqueuePosthogOp({ kind: 'capture', event: name, properties: merged });
  }
};

export const setContext = (properties: AnalyticsProperties): void => {
  if (!shouldEnableAnalytics()) return;

  if (analyticsStartRequested) ensurePosthogInitialized();
  if (posthogClient?.register) {
    try {
      posthogClient.register(properties);
    } catch {
      // ignore
    }
    return;
  }

  enqueuePosthogOp({ kind: 'register', properties: { ...properties } });
};

export const identifyUser = (
  distinctId: string,
  properties?: Record<string, unknown>
): void => {
  if (!shouldEnableAnalytics()) return;
  if (!distinctId || !distinctId.trim()) return;

  const trimmedId = distinctId.trim();

  if (analyticsStartRequested) ensurePosthogInitialized();

  if (posthogClient?.identify) {
    try {
      posthogClient.identify(trimmedId, properties);
    } catch {
      // ignore
    }
  } else {
    enqueuePosthogOp({ kind: 'identify', distinctId: trimmedId, properties });
  }
};

export const resetUser = (): void => {
  if (!shouldEnableAnalytics()) return;

  // Only kick off SDK loading once analytics has been started (idle-deferred
  // init); a pre-start reset is queued below and replayed in order on init
  // instead of being dropped.
  if (analyticsStartRequested) ensurePosthogInitialized();
  if (posthogClient?.reset) {
    try {
      posthogClient.reset();
    } catch {
      // ignore
    }
  } else {
    // Client not ready yet: replay the reset in queue order on init instead
    // of dropping it (which would resurrect the pre-reset identity).
    enqueuePosthogOp({ kind: 'reset' });
  }
};
