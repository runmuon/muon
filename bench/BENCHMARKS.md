# Muon vs Umami — Benchmark Report

A bounded, apples-to-apples comparison of **Muon** (this project) and **Umami v3
`postgresql-latest`** ingesting the **same events** through the **same
`POST /api/send` payload** (Muon is Umami-wire-compatible, so one load generator
drives both). Each backend runs in Docker with its own PostgreSQL 16, tested one
at a time on the same 10-core / 8 GB Docker host.

## TL;DR

| Metric | **Muon** (Rust) | **Umami** (Next.js) | Muon advantage |
|---|--:|--:|:--|
| Docker image size | **160 MB** | 1.28 GB | **8.2× smaller** |
| Warm start → serving (replica boot, DB already migrated) | **0.16 s** | 11.2 s | **~70× faster** |
| Idle app RAM | **~12 MB** | ~230–275 MB | **~20× less** |
| Peak app RAM under load | **29 MB** | 605 MB | **~21× less** |
| **Peak ingest throughput** (0 errors) | **~5,800 req/s** | ~900 req/s | **~6.4×** |
| Sustained capacity (≈ events/day) | **~500 M/day** | ~78 M/day | **~6.4×** |
| Latency p99 @ 50 conc | **15 ms** | 111 ms | **~7× lower** |
| App CPU per event | **0.36 ms** | 1.34 ms | **3.7× less** |
| Total CPU per event (app + DB) | **0.95 ms** | 1.73 ms | **1.8× less** |
| DB CPU per event | 0.59 ms | **0.39 ms** | Umami 1.5× less |
| **DB growth per event** | **727 B** | 744 B | ~equal (2% less) |
| Events-table size @ 111 k events | **81 MB** | 93 MB | **13% less** |
| Errors under all load | 0 | 0 | — |

**Bottlenecks:** Muon is **database-bound** (the Rust app is nearly free — 0.36 ms
CPU/event, 12 MB idle). Umami is **application-bound** (the Node/Next.js runtime
costs 1.34 ms CPU/event and 230 MB+ resident before any traffic).

## Test method

- **Workload:** identical Umami `/api/send` pageview payload posted to each backend.
- **Realistic traffic:** the load generator (`load.js`) rotates `X-Forwarded-For`
  across a pool of **5,000 distinct visitor IPs** and cycles page paths, so both
  systems create a realistic spread of visitors/sessions rather than one hot row.
  (Both derive visitor/session identity from IP+UA.)
- **Volume:** a 30,000-event measured run at concurrency 50, plus a concurrency
  ramp (50→400) of 20,000 events each for the peak probe. Both backends ingested
  **exactly 111,000 events** over the full suite — equal by construction.
- **Instrumentation:** cgroup v2 `cpu.stat` (CPU-seconds), `memory.peak`
  (peak RSS), and `pg_database_size()` deltas — measured around each run.
- **Warmup:** 1,000 unmeasured requests before each measured run.
- **Fairness:** Umami runs its official production image; Muon runs its release
  build. Each is loaded while the other is idle to avoid host contention.

## Detailed results

### Fixed-volume run — 30,000 events, concurrency 50, varied IPs

| | Muon | Umami |
|---|--:|--:|
| Throughput | 5,677 rps | 880 rps |
| Wall time | 5.3 s | 34.1 s |
| Latency p50 / p95 / p99 | 8.6 / 10.6 / 15.4 ms | 53.5 / 79.0 / 111.2 ms |
| App CPU | 10.8 s (0.360 ms/ev) | 40.2 s (1.340 ms/ev) |
| DB CPU | 17.8 s (0.592 ms/ev) | 11.6 s (0.387 ms/ev) |
| Total CPU | 28.6 s (0.952 ms/ev) | 51.8 s (1.728 ms/ev) |
| App peak RAM | 29 MB | 605 MB |
| DB growth | 726.6 B/event | 744.1 B/event |
| Errors | 0 | 0 |

### Peak-load probe (20,000 events per level, varied IPs)

**Muon** — throughput plateaus, latency scales gracefully, no errors:

| Conc | rps | p99 (ms) | errors |
|--:|--:|--:|--:|
| 50 | 5,833 | 15.4 | 0 |
| 100 | 5,724 | 26.3 | 0 |
| 200 | 5,510 | 53.9 | 0 |
| 400 | 5,344 | 95.0 | 0 |

**Umami** — throughput caps ~900 rps, latency degrades sharply under load:

| Conc | rps | p99 (ms) | errors |
|--:|--:|--:|--:|
| 50 | 911 | 121.9 | 0 |
| 100 | 874 | 231.6 | 0 |
| 200 | 921 | 254.6 | 0 |
| 400 | 845 | 903.4 | 0 |

### Database bloat @ 111,000 events (incl. indexes)

| Muon | size | Umami | size |
|---|--:|---|--:|
| `events` | 81 MB | `website_event` | 93 MB |
| `visitors` | 2.3 MB | — (folded into session) | — |
| `sessions` | 2.0 MB | `session` | 3.0 MB |
| `event_properties` | 72 kB | `session_data` | 56 kB |
| **total (event data)** | **~85 MB** | **total** | **~96 MB** |

Rows created: both = 111,000 events; Muon 5,000 visitors + 5,016 sessions;
Umami 5,000 sessions (no separate visitor entity).

## Image size & startup (replica scaling)

| | Muon backend | Muon frontend | Umami |
|---|--:|--:|--:|
| Image size | 160 MB | 92.7 MB (nginx) | 1.28 GB |
| Warm start → first 200 | 0.16 s | — | 11.2 s |

Smaller images + sub-second boot make Muon far cheaper to replicate and
autoscale: a new ingest replica is serving traffic in ~160 ms vs ~11 s.

## Caveat — the identical-payload (hot-row) case

A first run used a *single* fixed identity (same IP/UA), collapsing all 30 k
events onto **one visitor + one session row** — 30 k UPDATEs to 2 rows. This
pathological MVCC hot-row case penalized Muon's update-on-read session model
(Muon 1,081 rps vs Umami 796 rps; Muon DB CPU ballooned). It does **not** reflect
real traffic — hence the varied-IP methodology above is the representative result.
It's also a genuine optimization signal for Muon (batch/skip session `last_seen`
updates, or use a cache token to skip the read), noted for a future version.

## Reproduce

**One command** (spins up both stacks, creates a site in each, runs the benchmark):

```bash
./bench/run.sh            # full run → prints the comparison
./bench/run.sh --down     # remove all benchmark containers + volumes
# tune volume/concurrency: N=30000 C=50 POOL=5000 ./bench/run.sh
```

Requirements: `docker` + `docker compose`, `node`, `python3`, `curl`. Everything
runs in throwaway containers — no local Postgres/Rust/Node toolchain needed.

<details><summary>Manual steps</summary>

```bash
# 1. Muon stack (from repo root)
docker compose up -d --build

# 2. Umami stack
docker compose -f bench/docker-compose.umami.yml up -d   # umami on :3001

# 3. Create a website in each (Muon: demo@muon.dev/demo12345; Umami: admin/umami)
#    then drive load — same payload to both:
node bench/load.js http://localhost:8080/api/send body_muon.json  30000 50 5000
node bench/load.js http://localhost:3001/api/send body_umami.json 30000 50 5000

# 4. Full instrumented run (CPU/mem/db-growth):
bash bench/measure2.sh MUON  muon-backend-1 muon-db-1 muon muon \
     http://localhost:8080/api/send body_muon.json 30000 50 5000
```
</details>

*Numbers above were produced on a 10-core / 8 GB Docker host, 2026-07-07.
Absolute values will vary by hardware; the ratios are the point.*
