#!/bin/bash
# Double-click to launch the local NAC OS restaurant demonstration.
# Uses the isolated journey database on this Mac only.
# Does not enable Restaurant Pilot Mode, guest ordering, guest payments, or real payments.
# Does not deploy or touch production.

set -euo pipefail
cd "$(dirname "$0")" || exit 1

API_PORT=4197
UI_PORT=4196
OLD_DEMO_PORT=4198
API_URL="http://localhost:${API_PORT}"
UI_URL="http://localhost:${UI_PORT}"
CACHE_BUST="$(date +%s)"
DEMO_URL="http://localhost:${UI_PORT}/?demo=1&restaurant-db=1&v=${CACHE_BUST}"
LOG_DIR="/tmp"
API_LOG="${LOG_DIR}/nac-demo-api.log"
UI_LOG="${LOG_DIR}/nac-demo-ui.log"
PROJECT_ROOT="$(pwd)"

echo "NAC OS Restaurant Demo"
echo "Local demonstration only. Not production."
echo

if [ ! -f scripts/local-restaurant/.env ]; then
  echo "Missing scripts/local-restaurant/.env"
  read -r -p "Press Enter to close..."
  exit 1
fi

set -a
# shellcheck disable=SC1091
. scripts/local-restaurant/.env
set +a
LOCAL_DEV_PASSWORD="${LOCAL_DEV_PASSWORD:-local-dev}"

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is required for the management demo database."
  read -r -p "Press Enter to close..."
  exit 1
fi

if ! docker ps -a --format '{{.Names}}' | grep -qx nac-journey-db; then
  echo "Docker container nac-journey-db was not found."
  read -r -p "Press Enter to close..."
  exit 1
fi

docker start nac-journey-db >/dev/null
for _ in $(seq 1 30); do
  if docker exec nac-journey-db pg_isready -U postgres >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

stop_demo_port() {
  local port="$1"
  local pids
  pids=$(lsof -nP -t -iTCP:"$port" -sTCP:LISTEN 2>/dev/null || true)
  [ -n "$pids" ] || return 0
  for pid in $pids; do
    local cwd
    cwd=$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -n 1)
    local cmd
    cmd=$(ps -p "$pid" -o command= 2>/dev/null || true)
    if [ "$cwd" = "$PROJECT_ROOT" ] || echo "$cmd" | grep -q "$PROJECT_ROOT"; then
      echo "Stopping outdated demo process on port ${port} (pid ${pid})..."
      kill "$pid" 2>/dev/null || true
    else
      echo "Port ${port} is occupied by a process outside this demo project (pid ${pid})."
      echo "Stop it manually, then relaunch Demo NAC OS.command."
      read -r -p "Press Enter to close..."
      exit 1
    fi
  done
  sleep 1
}

# Old launcher used 4198 without REACT_APP_RESTAURANT_API. Safari tabs on that port still fail.
stop_demo_port "$OLD_DEMO_PORT"

api_ready() {
  local health
  health=$(curl -fsS "${API_URL}/health" 2>/dev/null || true)
  echo "$health" | grep -q '"ok":true' || return 1
  echo "$health" | grep -q '"demo":true' || return 1
  echo "$health" | grep -q '"db":"up"' || return 1
  curl -fsS -X POST "${API_URL}/login" \
    -H 'content-type: application/json' \
    -H "Origin: ${UI_URL}" \
    -d "{\"email\":\"manager.khobar@nac.test\",\"password\":\"${LOCAL_DEV_PASSWORD}\",\"role\":\"manager\"}" \
    2>/dev/null | grep -q '"ok":true'
}

start_demo_api() {
  echo "Starting local restaurant API on localhost:${API_PORT}..."
  : >"$API_LOG"
  stop_demo_port "$API_PORT"
  (
    set -a
    # shellcheck disable=SC1091
    . scripts/local-restaurant/.env
    set +a
    LOCAL_RESTAURANT_DEMO=1 nohup node scripts/local-restaurant/server.mjs >>"$API_LOG" 2>&1 &
  )
  for _ in $(seq 1 60); do
    if api_ready; then return 0; fi
    sleep 0.5
  done
  return 1
}

ui_has_demo_api() {
  local pid
  pid=$(lsof -nP -t -iTCP:"$UI_PORT" -sTCP:LISTEN 2>/dev/null || true)
  [ -n "$pid" ] || return 1
  ps eww -p "$pid" 2>/dev/null | grep -Eq "REACT_APP_RESTAURANT_API=http://(localhost|127\\.0\\.0\\.1):${API_PORT}"
}

start_demo_ui() {
  echo "Starting NAC OS demo UI on port ${UI_PORT}..."
  : >"$UI_LOG"
  stop_demo_port "$UI_PORT"
  REACT_APP_RESTAURANT_API="${API_URL}" BROWSER=none PORT="$UI_PORT" \
    nohup npm start >>"$UI_LOG" 2>&1 &
  for _ in $(seq 1 120); do
    if grep -q "Compiled successfully" "$UI_LOG" 2>/dev/null && curl -fsS "${UI_URL}/" >/dev/null 2>&1; then
      return 0
    fi
    if grep -q "Failed to compile" "$UI_LOG" 2>/dev/null && ! grep -q "Compiled successfully" "$UI_LOG" 2>/dev/null; then
      sleep 1
      if tail -n 30 "$UI_LOG" | grep -q "Failed to compile"; then
        return 1
      fi
    fi
    sleep 1
  done
  return 1
}

if lsof -nP -iTCP:"$API_PORT" -sTCP:LISTEN >/dev/null 2>&1 && api_ready; then
  echo "Local restaurant API already ready in DEMO MODE."
else
  if ! start_demo_api; then
    echo "Local restaurant API did not become ready on ${API_PORT}."
    echo "See ${API_LOG}"
    read -r -p "Press Enter to close..."
    exit 1
  fi
fi

if lsof -nP -iTCP:"$UI_PORT" -sTCP:LISTEN >/dev/null 2>&1 && ui_has_demo_api && grep -q "Compiled successfully" "$UI_LOG" 2>/dev/null; then
  echo "Demo UI already running with the local restaurant API."
else
  if ! start_demo_ui; then
    echo "Demo UI did not compile successfully on ${UI_PORT}."
    echo "See ${UI_LOG}"
    read -r -p "Press Enter to close..."
    exit 1
  fi
fi

if ! api_ready; then
  echo "Manager Khobar sign-in probe failed against ${API_URL}."
  read -r -p "Press Enter to close..."
  exit 1
fi

echo
echo "Opening a fresh Safari window at:"
echo "  ${DEMO_URL}"
echo "Close any old Safari tabs on ports 4196 or 4198 first."
echo "Sign in: Manager Khobar / ${LOCAL_DEV_PASSWORD}"
echo "Guest ordering, guest payments, and Restaurant Pilot Mode stay off."
echo

# Fresh Safari window/tab — avoids a stale in-memory SPA session.
open -a Safari "$DEMO_URL"

echo "Demo is ready. Leave the API/UI running."
echo "If Safari still fails, use Develop → Empty Caches, then reopen the URL above."
read -r -p "Press Enter to close this window..."
