# Muon Tracker

**A tiny browser tracker for product analytics, pageviews and frontend health.**

The Muon tracker auto-captures pageviews, follows SPA navigation, sends custom
events and can report distilled JavaScript errors. It is dependency-free,
non-blocking and exposes an Umami-compatible `window.umami` alias for migration.

## Install

Host `tracker.js` from your Muon deployment and add one script tag:

```html
<script
  defer
  src="https://analytics.example.com/tracker.js"
  data-website-id="11111111-2222-3333-4444-555555555555"
  data-host-url="https://analytics.example.com"
  data-track-errors="true"
></script>
```

The first pageview is sent on load. SPA route changes are tracked automatically.

## JavaScript API

```js
muon.track("checkout_started", { cartValue: 12800, currency: "USD" });
muon.identify("acct_9f4c2a");
muon.setRelease("web-2026.07.09");
muon.stop();
```

Existing Umami calls continue to work:

```js
umami.track("checkout_started", { cartValue: 12800 });
umami.identify("acct_9f4c2a");
```

## Configuration

| Attribute | Default | Description |
| --- | --- | --- |
| `data-website-id` | required | Project UUID. Alias: `data-project-id`. |
| `data-host-url` | script origin | Base URL of the Muon backend. |
| `data-endpoint` | none | Full endpoint URL; overrides `data-host-url`. |
| `data-track-errors` | `false` | Capture JS errors and unhandled rejections. |
| `data-auto-track` | `true` | Auto-track initial pageview and SPA navigation. |
| `data-do-not-track` | `false` | Honor DNT and Global Privacy Control. |

## Do-No-Harm Guarantees

- **Never blocks navigation.** Uses `sendBeacon`, falling back to
  `fetch(..., { keepalive: true })`.
- **Never throws into the page.** Public methods and internal hooks are wrapped.
- **Never sends stack traces.** Browser errors include distilled type/message
  context, page, release and environment hints only.
- **Bounds hostile payloads.** Properties are sanitized, depth-limited and size
  limited before send.
- **Safe for SPAs.** History patching can be removed with `muon.stop()`.

## Development

```bash
npm ci
npm run build
npm run typecheck
npm test
```

## License

MIT.
