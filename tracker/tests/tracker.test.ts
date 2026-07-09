// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const PROJECT = '11111111-2222-3333-4444-555555555555';
const HOST = 'https://muon.example.com';
const ENDPOINT = HOST + '/api/track';

// Capture pristine history methods so each fresh module import starts from a
// clean (un-patched) baseline and previous imports don't stack wrappers.
const ORIG_PUSH = window.history.pushState.bind(window.history);
const ORIG_REPLACE = window.history.replaceState.bind(window.history);

/**
 * Invoke the exact 'error' handler the tracker registered on `window`.
 *
 * We deliberately do NOT `window.dispatchEvent(new ErrorEvent(...))`: vitest
 * installs its own window 'error' listener (before ours) that rethrows any
 * dispatched error as an "unhandled error", failing the run. Instead we call
 * the handler the tracker actually wired to `window.addEventListener('error')`
 * — the same function the browser would invoke — via the internal record it
 * exposes on `window.__muonInternal`. The handler reads only
 * `err.constructor.name` and `err.message`, which the shape below satisfies.
 */
function fireError(ctorName: string, message: string): void {
  const internal = (window as any).__muonInternal;
  internal.onError({ error: { constructor: { name: ctorName }, message }, message });
}

function fireRejection(reason: unknown): void {
  const internal = (window as any).__muonInternal;
  internal.onRejection({ reason });
}

interface FetchMock {
  (input: any, init?: any): Promise<any>;
  mock: { calls: any[][] };
}

let fetchMock: FetchMock;

/** Parsed JSON bodies of every POST the tracker made. */
function sentBodies(): any[] {
  return fetchMock.mock.calls.map((c) => JSON.parse(c[1].body));
}

/** Reset DOM + globals and import a fresh copy of the tracker with `attrs`. */
async function loadTracker(attrs: Record<string, string>): Promise<void> {
  vi.resetModules();

  // Restore un-patched history so wrappers don't accumulate across imports.
  window.history.pushState = ORIG_PUSH as typeof window.history.pushState;
  window.history.replaceState = ORIG_REPLACE as typeof window.history.replaceState;

  // Reset navigation to a known path.
  window.history.replaceState(null, '', '/');

  // Clean slate for scripts / title.
  document.head.innerHTML = '';
  document.title = 'Test Page';

  // Build the tracker's own <script> tag from the given data attributes.
  const script = document.createElement('script');
  script.src = HOST + '/tracker.js';
  for (const [k, v] of Object.entries(attrs)) script.setAttribute(k, v);
  document.head.appendChild(script);

  // jsdom leaves document.currentScript null during a dynamic import, so the
  // tracker's fallback finds the script above via its data attributes.
  await import('../src/index.ts');
}

beforeEach(() => {
  fetchMock = vi.fn(() =>
    Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) })
  ) as unknown as FetchMock;
  vi.stubGlobal('fetch', fetchMock);

  try {
    window.localStorage.clear();
  } catch {
    /* ignore */
  }
  delete (window as any).muon;
  delete (window as any).umami;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('pageview auto-send', () => {
  it('sends a page_view on load with full context', async () => {
    await loadTracker({
      'data-website-id': PROJECT,
      'data-host-url': HOST,
    });

    const bodies = sentBodies();
    const pv = bodies.find((b) => b.type === 'page_view');
    expect(pv).toBeTruthy();
    expect(pv.project).toBe(PROJECT);
    expect(pv.type).toBe('page_view');
    expect(pv.url).toBe('/');
    expect(pv).toHaveProperty('hostname');
    expect(pv).toHaveProperty('title', 'Test Page');
    expect(pv).toHaveProperty('screen');
    expect(pv).toHaveProperty('language');

    // Verify request shape.
    const init = fetchMock.mock.calls[0][1];
    expect(fetchMock.mock.calls[0][0]).toBe(ENDPOINT);
    expect(init.method).toBe('POST');
    expect(init.headers['Content-Type']).toBe('text/plain');
    expect(init.keepalive).toBe(true);
  });

  it('does NOT auto-send when data-auto-track="false"', async () => {
    await loadTracker({
      'data-website-id': PROJECT,
      'data-host-url': HOST,
      'data-auto-track': 'false',
    });
    expect(sentBodies().find((b) => b.type === 'page_view')).toBeFalsy();
  });

  it('supports data-project-id alias and data-endpoint override', async () => {
    const custom = 'https://collect.example.com/e';
    await loadTracker({
      'data-project-id': PROJECT,
      'data-endpoint': custom,
    });
    expect(fetchMock.mock.calls[0][0]).toBe(custom);
    expect(sentBodies()[0].project).toBe(PROJECT);
  });
});

describe('custom event track()', () => {
  it('muon.track sends a custom event with properties', async () => {
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    fetchMock.mock.calls.length = 0; // drop the auto pageview

    (window as any).muon.track('checkout_started', { cartValue: 12800, currency: 'USD' });

    const bodies = sentBodies();
    const evt = bodies.find((b) => b.type === 'custom');
    expect(evt).toBeTruthy();
    expect(evt.project).toBe(PROJECT);
    expect(evt.name).toBe('checkout_started');
    expect(evt.properties).toEqual({ cartValue: 12800, currency: 'USD' });
    expect(evt.url).toBe('/');
  });

  it('window.umami.track alias works (drop-in compat)', async () => {
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    fetchMock.mock.calls.length = 0;

    expect(typeof (window as any).umami.track).toBe('function');
    (window as any).umami.track('checkout_started');

    const evt = sentBodies().find((b) => b.type === 'custom');
    expect(evt).toBeTruthy();
    expect(evt.name).toBe('checkout_started');
  });

  it('identify() persists distinctId and setRelease() attaches release', async () => {
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    fetchMock.mock.calls.length = 0;

    (window as any).muon.identify('acct_9f4c2a');
    (window as any).muon.setRelease('web-2026.07.09');
    expect(window.localStorage.getItem('muon.did')).toBe('acct_9f4c2a');

    (window as any).muon.track('purchase');
    const evt = sentBodies().find((b) => b.type === 'custom');
    expect(evt.distinctId).toBe('acct_9f4c2a');
    expect(evt.release).toBe('web-2026.07.09');
  });
});

describe('SPA navigation', () => {
  it('pushState triggers a new page_view for the new URL', async () => {
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    fetchMock.mock.calls.length = 0;

    window.history.pushState({}, '', '/about?ref=nav');

    const pv = sentBodies().find(
      (b) => b.type === 'page_view' && b.url === '/about?ref=nav'
    );
    expect(pv).toBeTruthy();
  });

  it('dedupes identical consecutive URLs', async () => {
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    fetchMock.mock.calls.length = 0;

    window.history.pushState({}, '', '/dash');
    window.history.pushState({}, '', '/dash'); // identical -> ignored

    const dashViews = sentBodies().filter(
      (b) => b.type === 'page_view' && b.url === '/dash'
    );
    expect(dashViews.length).toBe(1);
  });

  it('popstate triggers a page_view', async () => {
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });

    window.history.pushState({}, '', '/step1');
    window.history.pushState({}, '', '/step2');
    fetchMock.mock.calls.length = 0;

    // Simulate the back button landing on /step1.
    window.history.replaceState({}, '', '/step1');
    window.dispatchEvent(new PopStateEvent('popstate'));

    const pv = sentBodies().find(
      (b) => b.type === 'page_view' && b.url === '/step1'
    );
    expect(pv).toBeTruthy();
  });
});

describe('browser error handler', () => {
  it('does nothing unless data-track-errors="true"', async () => {
    await loadTracker({ 'data-website-id': PROJECT, 'data-host-url': HOST });
    fetchMock.mock.calls.length = 0;

    fireError('TypeError', 'boom');
    expect(sentBodies().find((b) => b.type === 'browser_error')).toBeFalsy();
  });

  it('sends a distilled browser_error (no stack) when enabled', async () => {
    await loadTracker({
      'data-website-id': PROJECT,
      'data-host-url': HOST,
      'data-track-errors': 'true',
    });
    fetchMock.mock.calls.length = 0;

    fireError('TypeError', 'cannot read x');

    const err = sentBodies().find((b) => b.type === 'browser_error');
    expect(err).toBeTruthy();
    expect(err.project).toBe(PROJECT);
    expect(err.name).toBe('TypeError');
    expect(err.message).toBe('cannot read x');
    expect(err.page).toBe('/');
    expect(err).not.toHaveProperty('stack');
    // Must not leak a stack trace anywhere in the payload.
    expect(JSON.stringify(err)).not.toMatch(/at /);
  });

  it('dedupes identical type+message and caps at 10 errors', async () => {
    await loadTracker({
      'data-website-id': PROJECT,
      'data-host-url': HOST,
      'data-track-errors': 'true',
    });
    fetchMock.mock.calls.length = 0;

    // Same type+message five times -> only one send.
    for (let i = 0; i < 5; i++) fireError('Error', 'dup');
    let errs = sentBodies().filter((b) => b.type === 'browser_error');
    expect(errs.length).toBe(1);

    // 15 distinct messages -> capped at 10 total (incl. the 1 above).
    for (let i = 0; i < 15; i++) fireError('Error', 'e' + i);
    errs = sentBodies().filter((b) => b.type === 'browser_error');
    expect(errs.length).toBe(10);
  });

  it('handles unhandledrejection with an Error reason', async () => {
    await loadTracker({
      'data-website-id': PROJECT,
      'data-host-url': HOST,
      'data-track-errors': 'true',
    });
    fetchMock.mock.calls.length = 0;

    fireRejection(new RangeError('out of range'));

    const err = sentBodies().find((b) => b.type === 'browser_error');
    expect(err).toBeTruthy();
    expect(err.name).toBe('RangeError');
    expect(err.message).toBe('out of range');
  });
});

describe('Do Not Track', () => {
  it('no-ops entirely when DNT is enabled and honored', async () => {
    Object.defineProperty(window.navigator, 'doNotTrack', {
      value: '1',
      configurable: true,
    });
    await loadTracker({
      'data-website-id': PROJECT,
      'data-host-url': HOST,
      'data-do-not-track': 'true',
    });

    (window as any).muon.track('should_not_send');
    expect(fetchMock.mock.calls.length).toBe(0);

    // Reset for other tests.
    Object.defineProperty(window.navigator, 'doNotTrack', {
      value: null,
      configurable: true,
    });
  });
});
