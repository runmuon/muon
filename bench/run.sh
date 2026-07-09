#!/usr/bin/env bash
# bench/run.sh — reproducible Muon vs Umami ingestion benchmark.
#
# Anyone who clones the repo can run:
#     ./bench/run.sh              # full run (up → benchmark → table)
#     ./bench/run.sh --down       # tear everything down
#     N=30000 C=50 POOL=5000 ./bench/run.sh
#
# Requirements: docker + docker compose, node, python3, curl. Nothing else —
# both stacks and their databases run in throwaway containers.
set -euo pipefail
cd "$(dirname "$0")/.."
DIR=bench
N=${N:-30000}; C=${C:-50}; POOL=${POOL:-5000}
UA='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

down () {
  echo "Tearing down…"
  docker compose down -v 2>/dev/null || true
  docker compose -f "$DIR/docker-compose.umami.yml" down -v 2>/dev/null || true
}
[ "${1:-}" = "--down" ] && { down; exit 0; }

wait_http () { # url label
  for _ in $(seq 1 90); do
    [ "$(curl -s -o /dev/null -w '%{http_code}' "$1" 2>/dev/null)" = "200" ] && { echo "  $2 ready"; return 0; }
    sleep 2
  done
  echo "  $2 did NOT become ready"; return 1
}

echo "==> Starting Muon (repo root) + Umami (official image)…"
docker compose up -d --build >/dev/null
docker compose -f "$DIR/docker-compose.umami.yml" up -d >/dev/null
wait_http http://localhost:8080/api/health   "muon"
wait_http http://localhost:3001/api/heartbeat "umami"

json () { python3 -c "import sys,json;print(json.load(sys.stdin)$1)"; }

echo "==> Creating a website in each system…"
MT=$(curl -s -X POST http://localhost:8080/api/auth/login -H content-type:application/json \
      -d '{"username":"demo@muon.dev","password":"demo12345"}' | json "['token']" 2>/dev/null || true)
if [ -z "${MT:-}" ]; then   # no seeded demo user yet → register one
  MT=$(curl -s -X POST http://localhost:8080/api/auth/register -H content-type:application/json \
        -d '{"email":"bench@muon.run","password":"benchpass1"}' | json "['token']")
fi
MUON_SITE=$(curl -s -X POST http://localhost:8080/api/websites -H "authorization: Bearer $MT" \
      -H content-type:application/json -d '{"name":"Bench","domain":"bench.example.com"}' | json "['id']")

UT=$(curl -s -X POST http://localhost:3001/api/auth/login -H content-type:application/json \
      -d '{"username":"admin","password":"umami"}' | json "['token']")
UMAMI_SITE=$(curl -s -X POST http://localhost:3001/api/websites -H "authorization: Bearer $UT" \
      -H content-type:application/json -d '{"name":"Bench","domain":"bench.example.com"}' | json "['id']")
echo "  muon site=$MUON_SITE  umami site=$UMAMI_SITE"

mkbody () { printf '{"type":"event","payload":{"website":"%s","url":"/bench","hostname":"bench.example.com","referrer":"","title":"Bench","screen":"1920x1080","language":"en-US"}}' "$1"; }
mkbody "$MUON_SITE"  > "$DIR/body_muon.json"
mkbody "$UMAMI_SITE" > "$DIR/body_umami.json"

echo "==> Benchmarking Muon (N=$N C=$C pool=$POOL)…"
bash "$DIR/measure2.sh" MUON  muon-backend-1 muon-db-1 muon muon \
     http://localhost:8080/api/send "$DIR/body_muon.json" "$N" "$C" "$POOL"
echo "==> Benchmarking Umami…"
bash "$DIR/measure2.sh" UMAMI umami-bench-umami-1 umami-bench-umami-db-1 umami umami \
     http://localhost:3001/api/send "$DIR/body_umami.json" "$N" "$C" "$POOL"

echo
echo "Done. See bench/BENCHMARKS.md for the reference numbers and methodology."
echo "Run './bench/run.sh --down' to remove all benchmark containers and volumes."
