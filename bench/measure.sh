#!/usr/bin/env bash
# measure.sh LABEL APP_C DB_C DB_USER DB_NAME ENDPOINT BODYFILE N C
set -u
LABEL=$1; APP_C=$2; DB_C=$3; DB_USER=$4; DB_NAME=$5; ENDPOINT=$6; BODY=$7; N=$8; C=$9
UA="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"

cpu_usec () { docker exec "$1" sh -c "grep usage_usec /sys/fs/cgroup/cpu.stat | awk '{print \$2}'"; }
mem_peak () { docker exec "$1" sh -c "cat /sys/fs/cgroup/memory.peak"; }
mem_cur  () { docker exec "$1" sh -c "cat /sys/fs/cgroup/memory.current"; }
db_size  () { docker exec "$DB_C" psql -U "$DB_USER" -d "$DB_NAME" -tAc "select pg_database_size('$DB_NAME')"; }
reset_peak () { docker exec "$1" sh -c "echo 0 > /sys/fs/cgroup/memory.peak" 2>/dev/null || true; }

# warmup (unmeasured)
ab -k -q -c "$C" -n 1000 -T application/json -H "User-Agent: $UA" -p "$BODY" "$ENDPOINT" >/dev/null 2>&1

reset_peak "$APP_C"; reset_peak "$DB_C"
APP_CPU0=$(cpu_usec "$APP_C"); DB_CPU0=$(cpu_usec "$DB_C")
DBSZ0=$(db_size)
IDLE_MEM=$(mem_cur "$APP_C")

AB=$(ab -k -q -c "$C" -n "$N" -T application/json -H "User-Agent: $UA" -p "$BODY" -e /dev/null "$ENDPOINT" 2>&1)

APP_CPU1=$(cpu_usec "$APP_C"); DB_CPU1=$(cpu_usec "$DB_C")
DBSZ1=$(db_size)
APP_MEMPK=$(mem_peak "$APP_C"); DB_MEMPK=$(mem_peak "$DB_C")

RPS=$(echo "$AB" | awk '/Requests per second/{print $4}')
FAILED=$(echo "$AB" | awk '/Failed requests/{print $3}')
NON2XX=$(echo "$AB" | awk '/Non-2xx/{print $4}'); NON2XX=${NON2XX:-0}
TPRMEAN=$(echo "$AB" | awk '/Time per request/ && /mean\)/{print $4; exit}')
P50=$(echo "$AB" | awk '/^  50\%/{print $2}')
P95=$(echo "$AB" | awk '/^  95\%/{print $2}')
P99=$(echo "$AB" | awk '/^  99\%/{print $2}')
TOTALTIME=$(echo "$AB" | awk '/Time taken for tests/{print $5}')

python3 - "$LABEL" "$N" "$C" "$APP_CPU0" "$APP_CPU1" "$DB_CPU0" "$DB_CPU1" "$DBSZ0" "$DBSZ1" "$APP_MEMPK" "$DB_MEMPK" "$IDLE_MEM" "$RPS" "$FAILED" "$NON2XX" "$P50" "$P95" "$P99" "$TOTALTIME" <<'PY'
import sys
(label,N,C,ac0,ac1,dc0,dc1,sz0,sz1,ampk,dmpk,idle,rps,failed,non2xx,p50,p95,p99,ttime)=sys.argv[1:]
N=int(N)
app_cpu=(int(ac1)-int(ac0))/1e6
db_cpu=(int(dc1)-int(dc0))/1e6
grow=int(sz1)-int(sz0)
print(f"[{label}] N={N} C={C}")
print(f"  throughput_rps     = {rps}")
print(f"  total_time_s       = {ttime}")
print(f"  failed/non2xx      = {failed}/{non2xx}")
print(f"  latency_ms p50/p95/p99 = {p50}/{p95}/{p99}")
print(f"  app_cpu_seconds    = {app_cpu:.2f}  ({app_cpu/N*1000:.3f} ms/event)")
print(f"  db_cpu_seconds     = {db_cpu:.2f}  ({db_cpu/N*1000:.3f} ms/event)")
print(f"  total_cpu_seconds  = {app_cpu+db_cpu:.2f}  ({(app_cpu+db_cpu)/N*1000:.3f} ms/event)")
print(f"  app_mem_peak_MB    = {int(ampk)/1048576:.1f}")
print(f"  db_mem_peak_MB     = {int(dmpk)/1048576:.1f}")
print(f"  app_idle_mem_MB    = {int(idle)/1048576:.1f}")
print(f"  db_growth_bytes    = {grow}  ({grow/N:.1f} bytes/event)")
PY
