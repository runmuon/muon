/**
 * Muon analytics tracker — lightweight, dependency-free browser tracker.
 *
 * Reads config from its own <script> tag data attributes and POSTs distilled
 * analytics events to the Muon backend `/api/track` endpoint.
 *
 * Do-No-Harm (browser addendum): this runs INSIDE the host page, so it must
 * never throw into the page, never block/jank the main thread, deliver on
 * unload without hijacking navigation, survive a hostile environment (CSP /
 * ad-blockers / private mode / partially-missing globals), respect Do-Not-
 * Track, and never leak listeners/timers/memory across SPA navigation.
 */

type EventType = 'page_view' | 'custom' | 'browser_error';

interface TrackPayload {
  project: string;
  type: EventType;
  name?: string;
  url?: string;
  referrer?: string;
  hostname?: string;
  title?: string;
  screen?: string;
  language?: string;
  release?: string;
  distinctId?: string;
  properties?: Record<string, unknown>;
  message?: string;
  page?: string;
}

interface Config {
  project: string;
  endpoint: string;
  trackErrors: boolean;
  autoTrack: boolean;
  doNotTrack: boolean;
}

interface MuonApi {
  track: (name: string, data?: Record<string, unknown>) => void;
  identify: (id: string | null) => void;
  setRelease: (v: string) => void;
  stop: () => void;
}

/** Everything the current instance installed on the page, so a later re-init
 *  (or an explicit `stop()`) can remove every listener and restore every
 *  patched method — no accumulation across SPA re-inits / double includes. */
interface MuonInternal {
  onError: EventListener;
  onRejection: EventListener;
  onPopState: EventListener;
  onReady: EventListener;
  onHide: EventListener;
  origPush?: History['pushState'];
  origReplace?: History['replaceState'];
}

(function () {
  // Guard: only run in a browser-like environment.
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const win = window as unknown as {
    muon?: MuonApi & { q?: unknown };
    umami?: { track: MuonApi['track']; identify: MuonApi['identify'] };
    __muonInternal?: MuonInternal;
    localStorage?: Storage;
    doNotTrack?: string;
    navigator: Navigator & {
      doNotTrack?: string;
      globalPrivacyControl?: boolean;
      sendBeacon?: (url: string, data?: BodyInit | null) => boolean;
    };
  };

  const noop = function () {};

  /** Wrap any function so a throw from its body never escapes into the page.
   *  Public API methods, event-listener callbacks and timer bodies all pass
   *  through here — the cardinal browser rule is "never throw into the host". */
  function guard<A extends unknown[], R>(
    fn: (...args: A) => R
  ): (...args: A) => R | undefined {
    return function (this: unknown, ...args: A): R | undefined {
      try {
        return fn.apply(this, args);
      } catch (_e) {
        return undefined;
      }
    };
  }

  // ---- Tear down a previous instance ----------------------------------
  // Snippet included twice, or a fresh module load: remove the old listeners
  // and restore the patched history methods so nothing accumulates.
  function teardown(rec?: MuonInternal): void {
    if (!rec) return;
    try {
      window.removeEventListener('error', rec.onError);
      window.removeEventListener('unhandledrejection', rec.onRejection);
      window.removeEventListener('popstate', rec.onPopState);
      window.removeEventListener('visibilitychange', rec.onHide);
      window.removeEventListener('pagehide', rec.onHide);
      window.removeEventListener('DOMContentLoaded', rec.onReady);
      if (rec.origPush) window.history.pushState = rec.origPush;
      if (rec.origReplace) window.history.replaceState = rec.origReplace;
    } catch (_e) {
      /* ignore */
    }
  }
  teardown(win.__muonInternal);
  win.__muonInternal = undefined;

  const DID_KEY = 'muon.did';
  const MAX_ERRORS = 10;
  const MAX_PENDING = 50;
  // Sanitization limits — bound every payload so serialize work is O(1)-ish
  // per event and no single value can drive the tab to OOM / a long task.
  const MAX_STR = 8192;
  const MAX_KEYS = 256;
  const MAX_ITEMS = 256;
  const MAX_DEPTH = 8;
  const MAX_NODES = 2000;
  const MAX_URL = 2048;

  // ---- Locate our own <script> tag -------------------------------------
  function findScript(): HTMLScriptElement | null {
    try {
      const cur = document.currentScript as HTMLScriptElement | null;
      if (cur && typeof cur.getAttribute === 'function') return cur;
      const scripts = document.getElementsByTagName('script');
      for (let i = scripts.length - 1; i >= 0; i--) {
        const s = scripts[i];
        if (
          s.getAttribute('data-website-id') ||
          s.getAttribute('data-project-id')
        ) {
          return s;
        }
      }
    } catch (_e) {
      /* partially-missing document */
    }
    return null;
  }

  const script = findScript();
  const attr = (name: string): string | null => {
    try {
      return script ? script.getAttribute(name) : null;
    } catch (_e) {
      return null;
    }
  };

  const project = (attr('data-website-id') || attr('data-project-id') || '').trim();

  // Without a project id there is nothing we can do.
  if (!project) return;

  // ---- Resolve endpoint ------------------------------------------------
  function scriptOrigin(): string {
    try {
      if (script && script.src) return new URL(script.src).origin;
    } catch (_e) {
      /* ignore */
    }
    try {
      return location.origin;
    } catch (_e) {
      return '';
    }
  }

  const explicitEndpoint = attr('data-endpoint');
  const hostUrl = (attr('data-host-url') || scriptOrigin()).replace(/\/+$/, '');
  const endpoint = explicitEndpoint || hostUrl + '/api/track';

  const config: Config = {
    project,
    endpoint,
    trackErrors: attr('data-track-errors') === 'true',
    autoTrack: attr('data-auto-track') !== 'false',
    doNotTrack: attr('data-do-not-track') === 'true',
  };

  // ---- DNT / GPC -------------------------------------------------------
  function dntEnabled(): boolean {
    if (!config.doNotTrack) return false;
    try {
      const n = win.navigator;
      return !!(
        n &&
        (n.doNotTrack === '1' ||
          n.doNotTrack === 'yes' ||
          win.doNotTrack === '1' ||
          n.globalPrivacyControl === true)
      );
    } catch (_e) {
      return false;
    }
  }

  // ---- Persisted state -------------------------------------------------
  let distinctId: string | null = null;
  let release: string | null = null;

  function storage(): Storage | null {
    // Access is wrapped: Safari private mode throws on `localStorage`, and
    // some environments define it as a throwing getter.
    try {
      return win.localStorage || null;
    } catch (_e) {
      return null;
    }
  }

  try {
    const s = storage();
    if (s) distinctId = s.getItem(DID_KEY);
  } catch (_e) {
    /* ignore */
  }

  // ---- Input sanitization ----------------------------------------------
  // Reduce arbitrary host input (NaN, BigInt, circular graphs, megabyte
  // strings, throwing getters, functions/symbols) to bounded, JSON-safe data.
  // Never throws, never loops forever, bounded total work.
  function clampStr(v: string, max: number): string {
    return v.length > max ? v.slice(0, max) : v;
  }

  interface Budget {
    n: number;
  }

  function sanitizeValue(
    v: unknown,
    depth: number,
    seen: Set<object>,
    budget: Budget
  ): unknown {
    if (budget.n <= 0) return undefined;
    budget.n--;
    if (v === null) return null;
    const t = typeof v;
    if (t === 'string') return clampStr(v as string, MAX_STR);
    if (t === 'number') return isFinite(v as number) ? v : null;
    if (t === 'boolean') return v;
    if (t === 'bigint') {
      // Only safe integers survive as numbers; larger magnitudes keep full
      // precision as a decimal string. (Avoids referencing the BigInt global.)
      const n = Number(v);
      return Number.isSafeInteger(n)
        ? n
        : clampStr((v as { toString(): string }).toString(), MAX_STR);
    }
    // function, symbol, undefined → drop
    if (t !== 'object') return undefined;
    if (depth >= MAX_DEPTH) return undefined;

    const obj = v as object;
    let added = false;
    try {
      if (obj instanceof Date) {
        const tm = obj.getTime();
        return isFinite(tm) ? obj.toISOString() : null;
      }
      // Typed arrays / buffers / Map / Set are not meaningful analytics data.
      if (
        ArrayBuffer.isView(obj) ||
        obj instanceof ArrayBuffer ||
        obj instanceof Map ||
        obj instanceof Set
      ) {
        return undefined;
      }
      if (seen.has(obj)) return undefined; // circular reference
      seen.add(obj);
      added = true;

      if (Array.isArray(obj)) {
        const out: unknown[] = [];
        for (
          let i = 0;
          i < obj.length && out.length < MAX_ITEMS && budget.n > 0;
          i++
        ) {
          let raw: unknown;
          try {
            raw = obj[i];
          } catch (_e) {
            continue; // hostile getter / proxy trap
          }
          const sv = sanitizeValue(raw, depth + 1, seen, budget);
          if (sv !== undefined) out.push(sv);
        }
        return out;
      }

      let keys: string[];
      try {
        keys = Object.keys(obj);
      } catch (_e) {
        return undefined;
      }
      const out: Record<string, unknown> = {};
      let kept = 0;
      for (let j = 0; j < keys.length && kept < MAX_KEYS && budget.n > 0; j++) {
        const k = keys[j];
        if (k === '__proto__' || k === 'constructor' || k === 'prototype')
          continue;
        let raw: unknown;
        try {
          raw = (obj as Record<string, unknown>)[k];
        } catch (_e) {
          continue; // throwing getter → drop just this key
        }
        const sv = sanitizeValue(raw, depth + 1, seen, budget);
        if (sv !== undefined) {
          out[clampStr(k, MAX_KEYS)] = sv;
          kept++;
        }
      }
      return out;
    } catch (_e) {
      // A shape probe (instanceof / Object.keys) on a hostile value threw.
      return undefined;
    } finally {
      if (added) seen.delete(obj); // allow the same object on sibling branches
    }
  }

  function sanitizeProps(input: unknown): Record<string, unknown> | undefined {
    try {
      if (!input || typeof input !== 'object' || Array.isArray(input))
        return undefined;
      const v = sanitizeValue(input, 0, new Set(), { n: MAX_NODES });
      if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
      const obj = v as Record<string, unknown>;
      for (const _k in obj) return obj; // has at least one key
      return undefined;
    } catch (_e) {
      return undefined;
    }
  }

  // ---- Context helpers -------------------------------------------------
  function safeStr(fn: () => unknown, max: number): string {
    try {
      const v = fn();
      return typeof v === 'string' ? clampStr(v, max) : '';
    } catch (_e) {
      return '';
    }
  }

  function screenSize(): string {
    try {
      return (screen.width || 0) + 'x' + (screen.height || 0);
    } catch (_e) {
      return '';
    }
  }

  function context(): Partial<TrackPayload> {
    const ctx: Partial<TrackPayload> = {
      url: safeStr(() => location.pathname + location.search, MAX_URL),
      referrer: safeStr(() => document.referrer, MAX_URL),
      hostname: safeStr(() => location.hostname, MAX_URL),
      title: safeStr(() => document.title, MAX_URL),
      screen: screenSize(),
      language: safeStr(() => navigator.language, 64),
    };
    if (release) ctx.release = release;
    if (distinctId) ctx.distinctId = distinctId;
    return ctx;
  }

  // ---- Transport -------------------------------------------------------
  // sendBeacon primary (survives unload), fetch({keepalive}) fallback.
  // Never a synchronous XHR; never blocks; never delays navigation.
  // Payloads that reach neither transport are parked in a bounded buffer and
  // retried on the next unload signal.
  const pending: string[] = [];

  function dispatch(body: string): boolean {
    // sendBeacon: unload-safe, non-blocking, returns false when its queue is
    // full → fall through to fetch.
    try {
      const nav = win.navigator;
      if (nav && typeof nav.sendBeacon === 'function') {
        const blob = new Blob([body], { type: 'text/plain' });
        if (nav.sendBeacon(config.endpoint, blob)) return true;
      }
    } catch (_e) {
      /* fall through to fetch */
    }
    try {
      if (typeof fetch === 'function') {
        fetch(config.endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain' },
          body: body,
          keepalive: true,
          credentials: 'omit',
        }).catch(noop);
        return true;
      }
    } catch (_e) {
      /* no transport available */
    }
    return false;
  }

  function send(payload: TrackPayload): void {
    if (dntEnabled()) return;
    let body: string;
    try {
      body = JSON.stringify(payload);
    } catch (_e) {
      return; // sanitized payloads never reach here; last-resort guard
    }
    if (!dispatch(body)) {
      pending.push(body);
      if (pending.length > MAX_PENDING) pending.shift(); // drop-oldest, bounded
    }
  }

  function flushPending(): void {
    if (!pending.length) return;
    const items = pending.splice(0, pending.length);
    for (let i = 0; i < items.length; i++) {
      if (!dispatch(items[i])) {
        pending.push(items[i]);
        if (pending.length > MAX_PENDING) pending.shift();
      }
    }
  }

  // ---- Pageview --------------------------------------------------------
  let lastUrl: string | null = null;

  function trackPageview(): void {
    if (dntEnabled()) return;
    const ctx = context();
    if (ctx.url === lastUrl) return; // dedupe identical consecutive URLs
    lastUrl = ctx.url || null;
    send(
      Object.assign(
        { project: config.project, type: 'page_view' },
        ctx
      ) as TrackPayload
    );
  }

  // ---- Custom event ----------------------------------------------------
  function track(name: string, data?: Record<string, unknown>): void {
    if (dntEnabled()) return;
    let n: string;
    if (typeof name === 'number' && isFinite(name)) n = String(name);
    else if (typeof name === 'string') n = name;
    else return;
    n = clampStr(n.trim(), MAX_URL);
    if (!n) return;
    const payload = Object.assign(
      { project: config.project, type: 'custom', name: n },
      context()
    ) as TrackPayload;
    const props = sanitizeProps(data);
    if (props) payload.properties = props;
    send(payload);
  }

  // ---- Identify / release ----------------------------------------------
  function identify(id: string | null): void {
    distinctId =
      id === null || id === undefined ? null : clampStr(String(id), MAX_URL);
    try {
      const s = storage();
      if (s) {
        if (distinctId) s.setItem(DID_KEY, distinctId);
        else s.removeItem(DID_KEY);
      }
    } catch (_e) {
      /* storage disabled/full → in-memory only */
    }
  }

  function setRelease(v: string): void {
    release = v ? clampStr(String(v), MAX_URL) : null;
  }

  // ---- Instance record + lifecycle ------------------------------------
  const internal: MuonInternal = {
    onError: noop,
    onRejection: noop,
    onPopState: guard(function () {
      trackPageview();
    }),
    onReady: guard(function () {
      trackPageview();
    }),
    onHide: guard(function () {
      // Only flush when actually leaving/hiding; a `visible` visibilitychange
      // must not spam the network.
      try {
        if (
          (arguments[0] as Event | undefined)?.type === 'visibilitychange' &&
          document.visibilityState !== 'hidden'
        ) {
          return;
        }
      } catch (_e) {
        /* ignore */
      }
      flushPending();
    }),
  };

  function stop(): void {
    teardown(internal);
    if (win.__muonInternal === internal) win.__muonInternal = undefined;
  }

  // ---- SPA navigation --------------------------------------------------
  function hookHistory(): void {
    try {
      const h = window.history;
      type AnyFn = (this: unknown, ...args: unknown[]) => unknown;
      const wrap = function (orig: AnyFn): AnyFn {
        return function (this: unknown, ...args: unknown[]) {
          const ret = orig.apply(this, args);
          try {
            trackPageview();
          } catch (_e) {
            /* never let our pageview break the host's navigation */
          }
          return ret;
        };
      };
      if (h && typeof h.pushState === 'function') {
        internal.origPush = h.pushState;
        h.pushState = wrap(h.pushState as unknown as AnyFn) as History['pushState'];
      }
      if (h && typeof h.replaceState === 'function') {
        internal.origReplace = h.replaceState;
        h.replaceState = wrap(
          h.replaceState as unknown as AnyFn
        ) as History['replaceState'];
      }
      window.addEventListener('popstate', internal.onPopState);
    } catch (_e) {
      /* ignore */
    }
  }

  // ---- Error handling --------------------------------------------------
  let errorCount = 0;
  const seenErrors: Record<string, true> = {};

  function reportError(name: string, message: string): void {
    if (!config.trackErrors || dntEnabled()) return;
    if (errorCount >= MAX_ERRORS) return;
    const key = name + '|' + message;
    if (seenErrors[key]) return;
    seenErrors[key] = true;
    errorCount++;

    const payload: TrackPayload = {
      project: config.project,
      type: 'browser_error',
      name: clampStr(name || 'Error', MAX_URL),
      message: clampStr(message || '', MAX_STR),
      page: safeStr(() => location.pathname, MAX_URL),
      url: safeStr(() => location.pathname + location.search, MAX_URL),
      screen: screenSize(),
      language: safeStr(() => navigator.language, 64),
    };
    if (release) payload.release = release;
    send(payload);
  }

  function hookErrors(): void {
    if (!config.trackErrors) return;
    internal.onError = guard(function (ev: Event) {
      const e = ev as ErrorEvent;
      const err = e.error;
      const name =
        err && err.constructor && err.constructor.name
          ? err.constructor.name
          : 'Error';
      const message = (err && err.message) || e.message || 'Unknown error';
      reportError(String(name), String(message));
    }) as EventListener;
    internal.onRejection = guard(function (ev: Event) {
      const reason: unknown = (ev as PromiseRejectionEvent).reason;
      let name = 'UnhandledRejection';
      let message = '';
      if (reason instanceof Error) {
        name =
          reason.constructor && reason.constructor.name
            ? reason.constructor.name
            : 'Error';
        message = reason.message;
      } else if (reason != null) {
        message = String(reason);
      }
      reportError(name, message);
    }) as EventListener;
    try {
      window.addEventListener('error', internal.onError);
      window.addEventListener('unhandledrejection', internal.onRejection);
    } catch (_e) {
      /* ignore */
    }
  }

  // ---- Drain pre-load queue -------------------------------------------
  // Sites may call window.muon.track(...) before this script loads by pushing
  // calls onto an array-shaped stub. Drain any such queue — buffered, not lost.
  function drainQueue(existing: (MuonApi & { q?: unknown }) | undefined): void {
    try {
      if (existing && Array.isArray(existing.q)) {
        const q = existing.q as Array<[keyof MuonApi, unknown[]]>;
        for (let i = 0; i < q.length; i++) {
          const call = q[i];
          try {
            const method = api[call && call[0]] as
              | ((...args: unknown[]) => void)
              | undefined;
            if (typeof method === 'function')
              method.apply(null, (call[1] as unknown[]) || []);
          } catch (_e) {
            /* skip a malformed queued call */
          }
        }
      }
    } catch (_e) {
      /* ignore */
    }
  }

  // ---- Public API (every method wrapped: never throws into the page) ---
  const api: MuonApi = {
    track: guard(track) as MuonApi['track'],
    identify: guard(identify) as MuonApi['identify'],
    setRelease: guard(setRelease) as MuonApi['setRelease'],
    stop: guard(stop) as MuonApi['stop'],
  };

  // Capture any pre-load stub (window.muon.q calls made before we loaded)
  // BEFORE overwriting the global, so the buffered queue can be drained.
  const preloadStub = win.muon;
  win.muon = api;
  // Umami drop-in compatibility.
  win.umami = { track: api.track, identify: api.identify };

  drainQueue(preloadStub);

  // ---- Boot ------------------------------------------------------------
  hookHistory();
  hookErrors();
  try {
    window.addEventListener('visibilitychange', internal.onHide);
    window.addEventListener('pagehide', internal.onHide);
  } catch (_e) {
    /* ignore */
  }
  win.__muonInternal = internal;

  if (config.autoTrack) {
    try {
      const rs = document.readyState;
      if (rs === 'complete' || rs === 'interactive') {
        guard(trackPageview)();
      } else {
        window.addEventListener('DOMContentLoaded', internal.onReady);
      }
    } catch (_e) {
      /* ignore */
    }
  }
})();

// Marks this file as a module so it can be side-effect imported from the tests
// (esbuild strips this from the shipped IIFE bundle).
export {};
