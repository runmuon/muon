# Muon event contract (v1)

The single canonical event format every Muon SDK sends. JSON today; the same
shape will get a Protobuf encoding later (see ROADMAP) without changing field
names. Muon also accepts Umami's `/api/send` as a compatibility adapter — that is
documented separately and is **not** what SDKs should target.

## Endpoints

| Endpoint | Body | Use |
|---|---|---|
| `POST /api/track` | one event | low-volume / web tracker |
| `POST /api/track/batch` | `{ "events": [ … ] }` or a bare `[ … ]` | **SDKs** — buffer offline, flush in one request (≤ 1000 events) |
| `POST /api/send` | Umami `{type,payload}` | drop-in Umami compatibility only |

- `Content-Type: application/json`. Browser trackers may instead send the JSON
  body as `text/plain` (a CORS-safelisted type, so `navigator.sendBeacon` works
  cross-origin without a preflight); the ingest endpoints parse the body as JSON
  regardless of `Content-Type`.
- `Content-Encoding: gzip` is supported and **recommended for batches** — the
  server transparently decompresses.
- Client IP comes from `X-Forwarded-For` / `X-Real-IP` (else the socket). Country
  from `CF-IPCountry` / `X-Vercel-IP-Country` / `X-Umami-Client-Country` if present.
- Bots (by User-Agent) get `{ "beep": "boop" }` and are not stored.

## Event object

```jsonc
{
  "project":    "uuid",         // required — the project/website id
  "type":       "page_view",    // "page_view" | "custom" | "browser_error"
  "name":       "checkout_started", // custom event name, or the error type ("TypeError")
  "url":        "/pricing?q=1", // path or absolute URL (query is split out server-side)
  "referrer":   "https://…",
  "hostname":   "app.example.com",
  "title":      "Pricing",
  "screen":     "1920x1080",
  "language":   "en-US",
  "release":    "web-2026.07.09", // app/build version — powers release-aware insights
  "distinctId": "acct_9f4c2a",    // set via identify(); associates events to an account/user
  "properties": { "cartValue": 12800, "currency": "USD" }, // arbitrary custom-event data

  // browser_error / crash only:
  "message":    "Cannot read properties of undefined",
  "page":       "/signup"
}
```

Field notes:
- `type` defaults to `page_view` if omitted.
- `project_id` is accepted as an alias for `project`; `distinct_id` for `distinctId`.
- For `type: "custom"`, `properties` are also indexed for filtering/funnels.
- For `type: "browser_error"`, `name` is the error type and `message` is the text;
  the server fingerprints them for grouping. No stack traces, no symbolication —
  distilled context only (type, message, page, browser, os, release).

## Responses

- `POST /api/track` → `{ "cache": "<token>", "sessionId": "…", "visitId": "…" }`.
- `POST /api/track/batch` → `{ "processed": <n>, "cache": "<token>" }`.
- The opaque `cache` token can be sent back as the `x-umami-cache` header to let
  the server skip session re-resolution on the next request. SDKs may ignore it.

## Session & visitor model

Visitor and session are derived server-side from a **privacy-preserving, salted,
daily-rotating hash** of IP + User-Agent — raw IPs are never stored. Events within
30 minutes from the same client share a session. SDKs do not manage session ids;
they just send events (optionally with `distinctId` for user stitching).

## Batching guidance for SDKs

- Buffer events on device; flush on a size threshold (e.g. 20) or a timer, and on
  app background/terminate.
- Persist the queue to disk so events survive restarts; retry with backoff.
- gzip the batch body. Keep batches ≤ 1000 events.
- Drop/cap noisy errors (dedupe identical type+message; cap per session).
