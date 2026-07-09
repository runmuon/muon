#!/usr/bin/env bash
# measure2.sh LABEL APP_C DB_C DB_USER DB_NAME ENDPOINT BODY N C POOL
set -u
LABEL=$1; APP_C=$2; DB_C=$3; DB_USER=$4; DB_NAME=$5; ENDPOINT=$6; BODY=$7; N=$8; C=$9; POOL=${10}
DIR=$(dirname "$0")
cpu_usec(){ docker exec "$1" sh -c "grep usage_usec /sys/fs/cgroup/cpu.stat | awk '{print \$2}'"; }
mem_peak(){ docker exec "$1" sh -c "cat /sys/fs/cgroup/memory.peak"; }
mem_cur(){ docker exec "$1" sh -c "cat /sys/fs/cgroup/memory.current"; }
db_size(){ docker exec "$DB_C" psql -U "$DB_USER" -d "$DB_NAME" -tAc "select pg_database_size('$DB_NAME')"; }
reset_peak(){ docker exec "$1" sh -c "echo 0 > /sys/fs/cgroup/memory.peak" 2>/dev/null || true; }

node "$DIR/load.js" "$ENDPOINT" "$BODY" 1000 "$C" "$POOL" >/dev/null 2>&1   # warmup
reset_peak "$APP_C"; reset_peak "$DB_C"
AC0=$(cpu_usec "$APP_C"); DC0=$(cpu_usec "$DB_C"); SZ0=$(db_size); IDLE=$(mem_cur "$APP_C")
OUT=$(node "$DIR/load.js" "$ENDPOINT" "$BODY" "$N" "$C" "$POOL" 2>&1)
AC1=$(cpu_usec "$APP_C"); DC1=$(cpu_usec "$DB_C"); SZ1=$(db_size)
AMP=$(mem_peak "$APP_C"); DMP=$(mem_peak "$DB_C")
eval "$(echo "$OUT" | sed -n 's/^LOAD //p' | tr ' ' '\n' | sed 's/^/L_/')"
python3 - "$LABEL" "$N" "$C" "$AC0" "$AC1" "$DC0" "$DC1" "$SZ0" "$SZ1" "$AMP" "$DMP" "$IDLE" "${L_rps:-NA}" "${L_errors:-NA}" "${L_non2xx:-NA}" "${L_p50:-NA}" "${L_p95:-NA}" "${L_p99:-NA}" "${L_secs:-NA}" <<'PY'
import sys
(label,N,C,ac0,ac1,dc0,dc1,sz0,sz1,amp,dmp,idle,rps,errors,non2xx,p50,p95,p99,secs)=sys.argv[1:]
N=int(N); app=(int(ac1)-int(ac0))/1e6; db=(int(dc1)-int(dc0))/1e6; grow=int(sz1)-int(sz0)
print(f"[{label}] N={N} C={C} pool varied-IP")
print(f"  throughput_rps     = {rps}   total_time_s = {secs}")
print(f"  errors/non2xx      = {errors}/{non2xx}")
print(f"  latency_ms p50/p95/p99 = {p50}/{p95}/{p99}")
print(f"  app_cpu_seconds    = {app:.2f}  ({app/N*1000:.3f} ms/event)")
print(f"  db_cpu_seconds     = {db:.2f}  ({db/N*1000:.3f} ms/event)")
print(f"  total_cpu_seconds  = {app+db:.2f}  ({(app+db)/N*1000:.3f} ms/event)")
print(f"  app_mem_peak_MB    = {int(amp)/1048576:.1f}   app_idle_mem_MB = {int(idle)/1048576:.1f}")
print(f"  db_mem_peak_MB     = {int(dmp)/1048576:.1f}")
print(f"  db_growth_bytes    = {grow}  ({grow/N:.1f} bytes/event)")
PY
