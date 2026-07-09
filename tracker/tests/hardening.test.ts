// @vitest-environment jsdom
//
// Do-No-Harm / browser-addendum hardening suite. Covers every row of the
// browser addendum in docs/sdk-contract.md: never-throw-into-page, unload
// delivery (sendBeacon + fetch fallback), hostile environments, SPA leak
// safety, load-order, input hardening, and main-thread responsiveness.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const PROJECT = '11111111-2222-3333-4444-555555555555';
const HOST = 'https://muon.example.com';
const ENDPOINT = HOST + '/api/track';

const ORIG_PUSH = window.history.pushState.bind(window.history);
const ORIG_REPLACE = window.history.replaceState.bind(window.history);

interface FetchMock {
  (input: any, init?: any): Promise<any>;
  mock: { calls: any[][] };
}
let fetchMock: FetchMock;

/** Parsed JSON bodies of every fetch POST the tracker made. */
function fetchBodies(): any[] {
  return fetchMock.mock.calls.map((c) => JSON.parse(c[1].body));
}

/** Live window listener accounting so we can prove no unbounded growth. */
const liveListeners = new Map<Function, Set<string>>();
let realAdd: typeof window.addEventListener;
let realRemove: typeof window.removeEventListener;
function liveCount(): number {
  let n = 0;
  liveListeners.forEach((s) => (n += s.size));
  return n;
}

function setReadyState(v: string): void {
  Object.defineProperty(document, 'readyState', {
    value: v,
    configurable: true,
  });
}

function setBeacon(fn: ((url: string, data?: any) => boolean) | undefined): void {
  Object.defineProperty(window.navigator, 'sendBeacon', {
    value: fn,
    configurable: true,
    writable: true,
  });
}

async function loadTracker(attrs: Record<string, string>): Promise<void> {
  vi.resetModules();

  window.history.pushState = ORIG_PUSH as typeof window.history.pushState;
  window.history.replaceState = ORIG_REPLACE as typeof window.history.replaceState;
  window.history.replaceState(null, '', '/');

  document.head.innerHTML = '';
  document.title = 'Test Page';

  const script = document.createElement('script');
  script.src = HOST + '/tracker.js';
  for (const [k, v] of Object.entries(attrs)) script.setAttribute(k, v);
  document.head.appendChild(script);

  await import('../src/index.ts');
}

beforeEach(() => {
  fetchMock = vi.fn(() =>
    Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) })
  ) as unknown as FetchMock;
  vi.stubGlobal('fetch', fetchMock);

  // jsdom has no sendBeacon by default; keep it that way unless a test sets it,
  // so the default transport under test is fetch keepalive.
  setBeacon(undefined);
  setReadyState('complete');

  liveListeners.clear();
  realAdd = window.addEventListener.bind(window);
  realRemove = window.removeEventListener.bind(window);
  vi.spyOn(window, 'addEventListener').mockImplementation(((t: string, f: any, o?: any) => {
    if (typeof f === 'function') {
      if (!liveListeners.has(f)) liveListeners.set(f, new Set());
      liveListeners.get(f)!.add(t);
    }
    return realAdd(t, f, o);
  }) as any);
  vi.spyOn(window, 'removeEventListener').mockImplementation(((t: string, f: any, o?: any) => {
    const s = liveListeners.get(f);
    if (s) {
      s.delete(t);
      if (!s.size) liveListeners.delete(f);
    }
    return realRemove(t, f, o);
  }) as any);

  try {
    window.localStorage.clear();
  } catch {
    /* ignore */
  }
  delete (window as any).muon;
  delete (window as any).umami;
});

afterEach(() => {
  // Explicitly stop the active instance so listeners never leak between tests.
  try {
    (window as any).muon?.stop?.();
  } catch {
    /* ignore */
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// 1. Never throw into the page
// ---------------------------------------------------------------------------
describe('never throws into the page', () => {
  it('a throwing transport (sendBeacon + fetch both throw) never escapes track()', async () => {
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    setBeacon(() => {
      throw new Error('beacon exploded');
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        throw new Error('fetch exploded');
      })
    );

    expect(() => (window as any).muon.track('boom', { a: 1 })).not.toThrow();
  });

  it('a circular / unserializable property never throws and the event still sends', async () => {
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    fetchMock.mock.calls.length = 0;

    const circular: any = { name: 'x' };
    circular.self = circular;
    circular.fn = () => 42;

    expect(() => (window as any).muon.track('evt', circular)).not.toThrow();
    const evt = fetchBodies().find((b) => b.type === 'custom');
    expect(evt).toBeTruthy();
    // circular ref + function dropped; scalar survives.
    expect(evt.properties).toEqual({ name: 'x' });
  });

  it('a throwing context getter (partially-broken document) never throws', async () => {
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    fetchMock.mock.calls.length = 0;

    const desc = Object.getOwnPropertyDescriptor(Document.prototype, 'title');
    Object.defineProperty(document, 'title', {
      get() {
        throw new Error('no title');
      },
      configurable: true,
    });
    try {
      expect(() => (window as any).muon.track('evt')).not.toThrow();
      const evt = fetchBodies().find((b) => b.type === 'custom');
      expect(evt).toBeTruthy();
      expect(evt.title).toBe(''); // degraded to empty, not thrown
    } finally {
      if (desc) Object.defineProperty(document, 'title', desc);
    }
  });

  it('hostile arguments to public methods never throw', async () => {
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    const m = (window as any).muon;
    expect(() => m.track(null)).not.toThrow();
    expect(() => m.track(undefined)).not.toThrow();
    expect(() => m.track({} as any)).not.toThrow();
    expect(() => m.track('x', 12345 as any)).not.toThrow();
    expect(() => m.identify({} as any)).not.toThrow();
    expect(() => m.identify(Symbol('s') as any)).not.toThrow();
    expect(() => m.setRelease(null as any)).not.toThrow();
    expect(() => m.stop()).not.toThrow();
    expect(() => m.stop()).not.toThrow(); // double stop safe
  });

  it('a throwing error-event object does not escape the error listener', async () => {
    await loadTracker({
      'data-website-id': PROJECT,
      'data-host-url': HOST,
      'data-track-errors': 'true',
    });
    const internal = (window as any).__muonInternal;
    // An ErrorEvent whose `.error` getter throws.
    const hostile: any = {};
    Object.defineProperty(hostile, 'error', {
      get() {
        throw new Error('hostile');
      },
    });
    expect(() => internal.onError(hostile)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// 2. Unload delivery — sendBeacon primary, fetch keepalive fallback
// ---------------------------------------------------------------------------
describe('unload delivery / transport selection', () => {
  it('uses sendBeacon when available (fetch untouched)', async () => {
    const beacon = vi.fn((_url: string, _data?: any) => true);
    setBeacon(beacon);
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });

    expect(beacon).toHaveBeenCalled();
    expect(beacon.mock.calls[0][0]).toBe(ENDPOINT);
    const blob = beacon.mock.calls[0][1] as Blob;
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe('text/plain'); // CORS-safelisted: sendBeacon works cross-origin without a preflight
    expect(fetchMock.mock.calls.length).toBe(0); // beacon won → no fetch
  });

  it('falls back to fetch when sendBeacon returns false (queue full)', async () => {
    const beacon = vi.fn(() => false);
    setBeacon(beacon);
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });

    expect(beacon).toHaveBeenCalled();
    expect(fetchMock.mock.calls.length).toBeGreaterThan(0);
    const init = fetchMock.mock.calls[0][1];
    expect(init.keepalive).toBe(true);
    expect(init.method).toBe('POST');
  });

  it('uses fetch keepalive when sendBeacon is absent', async () => {
    setBeacon(undefined);
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    expect(fetchMock.mock.calls.length).toBeGreaterThan(0);
    expect(fetchMock.mock.calls[0][1].keepalive).toBe(true);
  });

  it('never uses synchronous XHR on any path (send or unload)', async () => {
    const xhrSpy = vi.fn();
    class FakeXHR {
      constructor() {
        xhrSpy();
      }
      open() {}
      send() {}
      setRequestHeader() {}
    }
    vi.stubGlobal('XMLHttpRequest', FakeXHR as any);

    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    (window as any).muon.track('evt');
    window.dispatchEvent(new Event('pagehide'));
    window.dispatchEvent(new Event('visibilitychange'));

    expect(xhrSpy).not.toHaveBeenCalled();
  });

  it('parks an event when NO transport exists, then delivers it on pagehide', async () => {
    // Both transports gone at send time.
    setBeacon(undefined);
    vi.stubGlobal('fetch', undefined);
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    (window as any).muon.track('parked');

    // Transport comes back (e.g. adblock rule lifted); unload flushes.
    const beacon = vi.fn(() => true);
    setBeacon(beacon);
    window.dispatchEvent(new Event('pagehide'));

    expect(beacon).toHaveBeenCalled();
  });

  it('visibilitychange only flushes when the page is actually hidden', async () => {
    setBeacon(undefined);
    vi.stubGlobal('fetch', undefined);
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    (window as any).muon.track('parked');

    const beacon = vi.fn(() => true);
    setBeacon(beacon);

    setReadyState('complete');
    Object.defineProperty(document, 'visibilityState', {
      value: 'visible',
      configurable: true,
    });
    window.dispatchEvent(new Event('visibilitychange'));
    expect(beacon).not.toHaveBeenCalled(); // still visible → no flush

    Object.defineProperty(document, 'visibilityState', {
      value: 'hidden',
      configurable: true,
    });
    window.dispatchEvent(new Event('visibilitychange'));
    expect(beacon).toHaveBeenCalled(); // hidden → flushed
  });
});

// ---------------------------------------------------------------------------
// 3. Hostile environment
// ---------------------------------------------------------------------------
describe('hostile environment degrades silently', () => {
  it('endpoint 500 does not throw and is not read', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({ ok: false, status: 500, json: () => Promise.reject(new Error('nope')) })
      )
    );
    await expect(
      loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST })
    ).resolves.toBeUndefined();
    expect(() => (window as any).muon.track('evt')).not.toThrow();
  });

  it('fetch rejecting (CSP/adblock) never yields an unhandled rejection', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('blocked by client')))
    );
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    expect(() => (window as any).muon.track('evt')).not.toThrow();
    // let the rejected promise settle; the .catch(noop) must swallow it.
    await Promise.resolve();
  });

  it('both sendBeacon and fetch absent → no throw', async () => {
    setBeacon(undefined);
    vi.stubGlobal('fetch', undefined);
    await expect(
      loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST })
    ).resolves.toBeUndefined();
    expect(() => (window as any).muon.track('evt')).not.toThrow();
  });

  it('localStorage throwing (Safari private mode) does not break identify', async () => {
    const orig = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new Error('private mode');
      },
      configurable: true,
    });
    try {
      await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
      expect(() => (window as any).muon.identify('user_9')).not.toThrow();
      // identify still works in-memory: the event carries the distinctId.
      fetchMock.mock.calls.length = 0;
      (window as any).muon.track('evt');
      const evt = fetchBodies().find((b) => b.type === 'custom');
      expect(evt.distinctId).toBe('user_9');
    } finally {
      if (orig) Object.defineProperty(window, 'localStorage', orig);
    }
  });

  it('honors navigator.doNotTrack === "1" when configured', async () => {
    Object.defineProperty(window.navigator, 'doNotTrack', {
      value: '1',
      configurable: true,
    });
    try {
      await loadTracker({
        'data-website-id': PROJECT,
        'data-host-url': HOST,
        'data-do-not-track': 'true',
      });
      (window as any).muon.track('nope');
      expect(fetchMock.mock.calls.length).toBe(0);
    } finally {
      Object.defineProperty(window.navigator, 'doNotTrack', {
        value: null,
        configurable: true,
      });
    }
  });

  it('honors Global Privacy Control when configured', async () => {
    Object.defineProperty(window.navigator, 'globalPrivacyControl', {
      value: true,
      configurable: true,
    });
    try {
      await loadTracker({
        'data-website-id': PROJECT,
        'data-host-url': HOST,
        'data-do-not-track': 'true',
      });
      (window as any).muon.track('nope');
      expect(fetchMock.mock.calls.length).toBe(0);
    } finally {
      Object.defineProperty(window.navigator, 'globalPrivacyControl', {
        value: undefined,
        configurable: true,
      });
    }
  });
});

// ---------------------------------------------------------------------------
// 4. SPA leak safety
// ---------------------------------------------------------------------------
describe('SPA leak safety', () => {
  it('1000 route changes add NO new window listeners', async () => {
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    const before = liveCount();
    expect(before).toBeGreaterThan(0);

    for (let i = 0; i < 1000; i++) {
      window.history.pushState({}, '', '/r/' + i);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
    expect(liveCount()).toBe(before); // flat — no per-navigation listener leak
  });

  it('SPA pushState still auto-tracks a pageview', async () => {
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    fetchMock.mock.calls.length = 0;
    window.history.pushState({}, '', '/spa-route');
    const pv = fetchBodies().find(
      (b) => b.type === 'page_view' && b.url === '/spa-route'
    );
    expect(pv).toBeTruthy();
  });

  it('re-init does not accumulate listeners (idempotent)', async () => {
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    const afterFirst = liveCount();
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    expect(liveCount()).toBe(afterFirst); // teardown removed the old ones
  });

  it('stop() removes listeners and restores patched history', async () => {
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    const patched = window.history.pushState;
    (window as any).muon.stop();

    expect(liveCount()).toBe(0);
    expect(window.history.pushState).not.toBe(patched); // restored to original

    // After stop, a route change no longer emits a pageview.
    fetchMock.mock.calls.length = 0;
    window.history.pushState({}, '', '/after-stop');
    expect(fetchBodies().find((b) => b.type === 'page_view')).toBeFalsy();
  });
});

// ---------------------------------------------------------------------------
// 5. Load-order safety
// ---------------------------------------------------------------------------
describe('load-order safety', () => {
  it('loaded before DOM: pageview fires on DOMContentLoaded', async () => {
    setReadyState('loading');
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    // Nothing sent yet — DOM not ready.
    expect(fetchBodies().find((b) => b.type === 'page_view')).toBeFalsy();

    setReadyState('interactive');
    window.dispatchEvent(new Event('DOMContentLoaded'));
    expect(fetchBodies().find((b) => b.type === 'page_view')).toBeTruthy();
  });

  it('drains a pre-load window.muon.q queue', async () => {
    // Simulate a stub installed before the tracker script loads.
    (window as any).muon = {
      q: [
        ['identify', ['early_user']],
        ['track', ['early_evt', { pre: true }]],
      ],
    };
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });

    const evt = fetchBodies().find((b) => b.type === 'custom' && b.name === 'early_evt');
    expect(evt).toBeTruthy();
    expect(evt.properties).toEqual({ pre: true });
    expect(evt.distinctId).toBe('early_user'); // identify drained first
  });

  it('tolerates malformed data-* attributes without throwing', async () => {
    await expect(
      loadTracker({
        'data-website-id': PROJECT,
        'data-host-url': HOST,
        'data-track-errors': 'maybe',
        'data-auto-track': '',
        'data-do-not-track': '{{garbage}}',
        'data-endpoint': 'not a url',
      })
    ).resolves.toBeUndefined();
    // Malformed endpoint is still used verbatim (fetch just fails silently).
    expect(() => (window as any).muon.track('evt')).not.toThrow();
  });

  it('a malformed queue entry is skipped, not fatal', async () => {
    (window as any).muon = {
      q: [null, ['nonexistent', [1]], ['track', ['ok_evt']], 'garbage'],
    };
    await expect(
      loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST })
    ).resolves.toBeUndefined();
    expect(fetchBodies().find((b) => b.name === 'ok_evt')).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// 6. Input hardening
// ---------------------------------------------------------------------------
describe('input hardening', () => {
  async function propsOf(data: any): Promise<any> {
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    fetchMock.mock.calls.length = 0;
    (window as any).muon.track('evt', data);
    const evt = fetchBodies().find((b) => b.type === 'custom');
    return evt ? evt.properties : undefined;
  }

  it('truncates a huge string property', async () => {
    const props = await propsOf({ big: 'x'.repeat(50000) });
    expect(props.big.length).toBe(8192);
  });

  it('NaN / ±Infinity → null; functions / symbols / undefined dropped', async () => {
    const props = await propsOf({
      nan: NaN,
      inf: Infinity,
      ninf: -Infinity,
      fn: () => 1,
      sym: Symbol('s'),
      undef: undefined,
      keep: 7,
    });
    expect(props).toEqual({ nan: null, inf: null, ninf: null, keep: 7 });
  });

  it('BigInt coerced to number (or string when out of range)', async () => {
    const props = await propsOf({ small: BigInt(42), huge: BigInt('99999999999999999999') });
    expect(props.small).toBe(42);
    expect(props.huge).toBe('99999999999999999999');
  });

  it('Date → ISO string', async () => {
    const props = await propsOf({ at: new Date('2020-01-02T03:04:05.000Z') });
    expect(props.at).toBe('2020-01-02T03:04:05.000Z');
  });

  it('caps object key count', async () => {
    const big: Record<string, number> = {};
    for (let i = 0; i < 5000; i++) big['k' + i] = i;
    const props = await propsOf(big);
    expect(Object.keys(props).length).toBe(256);
  });

  it('caps deep nesting (drops beyond MAX_DEPTH)', async () => {
    let deep: any = { v: 'leaf' };
    for (let i = 0; i < 50; i++) deep = { nested: deep };
    const props = await propsOf(deep);
    // Walk down; must terminate and never throw.
    let d = props;
    let levels = 0;
    while (d && d.nested) {
      d = d.nested;
      levels++;
    }
    expect(levels).toBeLessThanOrEqual(8);
  });

  it('drops prototype-polluting keys', async () => {
    const props = await propsOf(JSON.parse('{"__proto__":{"x":1},"safe":2}'));
    expect(props).toEqual({ safe: 2 });
    expect(({} as any).x).toBeUndefined(); // no pollution
  });

  it('throwing getters drop only their key, siblings survive', async () => {
    const obj: any = { a: 1 };
    Object.defineProperty(obj, 'bad', {
      enumerable: true,
      get() {
        throw new Error('boom');
      },
    });
    obj.c = 3;
    const props = await propsOf(obj);
    expect(props).toEqual({ a: 1, c: 3 });
  });

  it('typed arrays / Map / Set are dropped', async () => {
    const props = await propsOf({
      buf: new Uint8Array([1, 2, 3]),
      map: new Map([['a', 1]]),
      set: new Set([1, 2]),
      keep: 'ok',
    });
    expect(props).toEqual({ keep: 'ok' });
  });
});

// ---------------------------------------------------------------------------
// 7. Main-thread responsiveness
// ---------------------------------------------------------------------------
describe('main-thread responsiveness', () => {
  it('10k track() calls stay responsive and never throw', async () => {
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    const m = (window as any).muon;
    const start = Date.now();
    expect(() => {
      for (let i = 0; i < 10000; i++) m.track('evt' + (i % 5), { i });
    }).not.toThrow();
    const elapsed = Date.now() - start;
    // Bounded per-event work — 10k events well under a second on any CI box.
    expect(elapsed).toBeLessThan(2000);
  });

  it('a single huge/circular payload does not block indefinitely', async () => {
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    const wide: any = {};
    for (let i = 0; i < 100000; i++) wide['k' + i] = i; // 100k keys
    const start = Date.now();
    expect(() => (window as any).muon.track('evt', wide)).not.toThrow();
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
