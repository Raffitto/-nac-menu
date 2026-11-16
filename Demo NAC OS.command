#!/bin/bash
# Double-click to launch the local NAC OS restaurant demonstration.
# Uses the isolated journey database on this Mac only.
# Does not enable Restaurant Pilot Mode, guest ordering, guest payments, or real payments.
# Does not deploy or touch production.

set -euo pipefail
cd "$(dirname "$0")" || exit 1

API_PORT=4197
UI_PORT=4196
URL="http://localhost:${UI_PORT}/?demo=1&restaurant-db=1"
LOG_DIR="/tmp"
API_LOG="${LOG_DIR}/nac-demo-api.log"
UI_LOG="${LOG_DIR}/nac-demo-ui.log"

echo "NAC OS Restaurant Demo"
echo "Local demonstration only. Not production."
echo

if [ ! -f scripts/local-restaurant/.env ]; then
  echo "Missing scripts/local-restaurant/.env"
  echo "The local journey database is not configured on this Mac."
  read -r -p "Press Enter to close..."
  exit 1
fi

set -a
# shellcheck disable=SC1091
. scripts/local-restaurant/.env
set +a

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is required for the management demo database."
  read -r -p "Press Enter to close..."
  exit 1
fi

if ! docker ps -a --format '{{.Names}}' | grep -qx nac-journey-db; then
  echo "Docker container nac-journey-db was not found."
  echo "Create the local journey database before the demonstration."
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

if ! docker exec nac-journey-db pg_isready -U postgres >/dev/null 2>&1; then
  echo "The local journey database did not become ready."
  read -r -p "Press Enter to close..."
  exit 1
fi

start_demo_api() {
  echo "Starting local restaurant API on 127.0.0.1:${API_PORT}..."
  (
    set -a
    # shellcheck disable=SC1091
    . scripts/local-restaurant/.env
    set +a
    # Allows local demo service actions without enabling Restaurant Pilot Mode in settings.
    LOCAL_RESTAURANT_DEMO=1 nohup node scripts/local-restaurant/server.mjs >>"$API_LOG" 2>&1 &
  )
  for _ in $(seq 1 40); do
    if curl -fsS "http://127.0.0.1:${API_PORT}/health" >/dev/null 2>&1; then
      break
    fi
    sleep 0.5
  done
}

NEED_API=1
if lsof -nP -iTCP:"$API_PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  HEALTH=$(curl -fsS "http://127.0.0.1:${API_PORT}/health" 2>/dev/null || true)
  if echo "$HEALTH" | grep -q '"demo":true'; then
    NEED_API=0
    echo "Local restaurant API already running in DEMO MODE."
  else
    echo "Restarting local restaurant API into DEMO MODE..."
    API_PIDS=$(lsof -nP -t -iTCP:"$API_PORT" -sTCP:LISTEN 2>/dev/null || true)
    if [ -n "$API_PIDS" ]; then
      # shellcheck disable=SC2086
      kill $API_PIDS 2>/dev/null || true
      sleep 1
    fi
  fi
fi

if [ "$NEED_API" = "1" ]; then
  start_demo_api
fi

if ! curl -fsS "http://127.0.0.1:${API_PORT}/health" >/dev/null 2>&1; then
  echo "Local restaurant API did not respond on ${API_PORT}."
  echo "See ${API_LOG}"
  read -r -p "Press Enter to close..."
  exit 1
fi

if ! lsof -nP -iTCP:"$UI_PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Starting NAC OS demo UI on port ${UI_PORT}..."
  REACT_APP_RESTAURANT_API="http://127.0.0.1:${API_PORT}" BROWSER=none PORT="$UI_PORT" \
    nohup npm start >>"$UI_LOG" 2>&1 &
  for _ in $(seq 1 90); do
    if curl -fsS "http://127.0.0.1:${UI_PORT}/" >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done
fi

if ! curl -fsS "http://127.0.0.1:${UI_PORT}/" >/dev/null 2>&1; then
  echo "Demo UI did not become ready on ${UI_PORT}."
  echo "See ${UI_LOG}"
  read -r -p "Press Enter to close..."
  exit 1
fi

echo
echo "Opening ${URL}"
echo "Sign in with manager.khobar@nac.test / local-dev for the full walkthrough."
echo "Staff password for all demo roles: local-dev"
echo "Guest ordering, guest payments, and Restaurant Pilot Mode stay off."
echo
open "$URL"
echo "Demo is ready. You can close this window; the local API and UI keep running."
echo "Use Reset demo in the header between walkthroughs."
read -r -p "Press Enter to close this window..."
