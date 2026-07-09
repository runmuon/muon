# Muon

**An open-source, intelligent web and product analytics system that explains
what changed, why it changed and who was affected.**

Muon is a fast, self-hostable intelligent analytics stack for teams that want more than
traffic charts. It combines Umami-compatible web analytics, product events,
funnels and lightweight browser health in one Rust + PostgreSQL backend with a
React dashboard.

Use it when you want the simplicity of Umami, the control of open source, and
product intelligence that explains movement instead of only counting it.

[![License: MIT](https://img.shields.io/badge/license-MIT-0f766e.svg)](LICENSE)
[![Rust](https://img.shields.io/badge/backend-Rust-b7410e.svg)](backend)
[![React](https://img.shields.io/badge/dashboard-React-2563eb.svg)](frontend)
[![PostgreSQL](https://img.shields.io/badge/storage-PostgreSQL-334155.svg)](docker-compose.yml)

## Why Muon

- **Own the data.** Run analytics on your infrastructure with PostgreSQL as the
  primary store. Raw IP addresses are not stored; visitor identity is derived through
  privacy-preserving hashing.
- **Migrate without rewriting every page.** Muon accepts Umami-style tracking payloads
  through `POST /api/send`, so existing Umami trackers can point at Muon while you move.
- **See product behavior, not just pageviews.** Track custom events, sessions, visitors,
  goals and sequential funnels from the same event pipeline.
- **Connect frontend health to product impact.** Optional browser error collection
  records distilled error context, groups failures by fingerprint, and keeps stacks and
  source maps out of the analytics payload.
- **Scale the boring part cheaply.** A small Rust service gives you low memory use,
  fast warm starts and a clean storage boundary for future columnar backends.

## What Ships

| Area | Included |
| --- | --- |
| Ingestion | Umami-compatible `/api/send`, normalized `/api/track`, pageviews, custom events, identify |
| Dashboard | React + Vite UI for overview, traffic, pages, events, funnels and browser errors |
| Analytics | Sessions, visitors, goals, sequential funnels, event properties |
| Tracker | Dependency-free browser tracker with SPA navigation, custom events and optional error capture |
| Backend | Rust, Axum, SQLx, Tokio, PostgreSQL, structured tracing |
| Deployment | Docker Compose for the full stack; components are split for production deployment |

## Quick Start

```bash
git clone https://github.com/runmuon/muon.git
cd muon

# Build the browser tracker served by the frontend container at /tracker.js.
npm --prefix tracker ci
npm --prefix tracker run build

# Start PostgreSQL, the Rust API and the React dashboard.
docker compose up --build
```

Then open:

- Dashboard: http://localhost:3000
- API: http://localhost:8080/api

Seed demo data if you want a populated dashboard:

```bash
docker compose run --rm backend seed
```

Demo login after seeding:

```text
demo@muon.dev / demo12345
```

## Track Your First Event

Add the tracker to a page served by your app:

```html
<script
  defer
  src="https://analytics.example.com/tracker.js"
  data-website-id="YOUR_PROJECT_ID"
  data-host-url="https://analytics.example.com"
  data-track-errors="true"
></script>
```

Send product events from the browser:

```js
muon.track("checkout_started", { cartValue: 12800, currency: "USD" });
muon.identify("acct_9f4c2a");
muon.setRelease("web-2026.07.09");
```

Existing Umami instrumentation keeps working through the compatibility alias:

```js
umami.track("checkout_started", { cartValue: 12800 });
```

## Umami Compatibility

Muon is a clean-room rewrite inspired by [Umami](https://umami.is), not a fork.
The backend is a new Rust service engineered to stay wire-compatible where it
helps migration:

- accepts Umami `POST /api/send` payloads for pageviews, custom events and identify;
- returns the session/cache fields expected by Umami-style trackers;
- honors `x-umami-cache` session tokens;
- soft-rejects bots with the familiar `{ "beep": "boop" }` response;
- exposes read API surfaces used by the Muon dashboard and compatible tooling.

You can keep current tracking snippets in place, point them at Muon, and adopt the
normalized `/api/track` event model when you are ready.

## Architecture

```text
Browser tracker
  |  /api/send  (Umami-compatible)
  |  /api/track (Muon events)
  v
Rust API  --------> PostgreSQL
  |
  v
React dashboard
```

Repository layout:

```text
backend/     Rust API: auth, tracking, analytics, funnels, browser errors
frontend/    React + Vite dashboard
tracker/     Lightweight browser tracker
bench/       Muon vs Umami benchmark harness
docs/        Event contracts and design notes
sdks/        Client SDKs
```

## Performance Snapshot

The benchmark harness posts the same Umami-compatible payload to Muon and to the
official Umami PostgreSQL image on the same Docker host.

| Metric | Muon | Umami | Difference |
| --- | ---: | ---: | --- |
| Peak ingest throughput | ~5,800 req/s | ~900 req/s | ~6.4x higher |
| Warm start to serving | 0.16 s | 11.2 s | ~70x faster |
| Idle app RAM | ~12 MB | ~230-275 MB | ~20x less |
| p99 latency at 50 concurrency | 15 ms | 111 ms | ~7x lower |

Read the full method and caveats in [bench/BENCHMARKS.md](bench/BENCHMARKS.md).

## Local Development

```bash
# PostgreSQL
docker run -d --name muon-pg \
  -e POSTGRES_USER=muon \
  -e POSTGRES_PASSWORD=muon \
  -e POSTGRES_DB=muon \
  -p 5432:5432 \
  postgres:16-alpine

# Backend
cd backend
export DATABASE_URL=postgres://muon:muon@localhost:5432/muon
cargo run -- migrate
cargo run -- seed
cargo run -- serve

# Frontend
cd ../frontend
npm ci
npm run dev

# Tracker
cd ../tracker
npm ci
npm run build
```

Useful backend commands:

```bash
muon serve
muon migrate
muon seed
muon import-umami --database-url postgres://...
```

## Tests

```bash
cd backend && cargo test
cd ../tracker && npm test
```

## License

MIT. See [LICENSE](LICENSE).
