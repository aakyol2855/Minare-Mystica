#!/usr/bin/env bash
set -euo pipefail

# Read completely before running, so an update may replace this file while the game is open
main() {

GAME_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$GAME_DIR"

# Sync any custom user images placed in public/assets/
if [[ -x "$GAME_DIR/scripts/sync-assets.sh" ]]; then
  "$GAME_DIR/scripts/sync-assets.sh" >/dev/null 2>&1 || true
fi

# Build dist/ if missing
if [[ ! -f "$GAME_DIR/dist/index.html" ]]; then
  if [[ -f "$HOME/.nvm/nvm.sh" ]]; then
    # shellcheck disable=SC1090
    source "$HOME/.nvm/nvm.sh"
  fi
  if command -v npm >/dev/null 2>&1; then
    echo "[Arcane Towers] Derleme yapılıyor..."
    npm install && npm run build
  else
    echo "Hata: dist/index.html bulunamadı ve npm kurulu değil." >&2
    exit 1
  fi
fi

LOG="$(mktemp -t arcane-towers.XXXXXX)"
SERVER_PID=""
URL=""

cleanup() {
  if [[ -n "$SERVER_PID" ]]; then
    kill "$SERVER_PID" >/dev/null 2>&1 || true
  fi
  rm -f "$LOG"
}
trap cleanup EXIT INT TERM

# Node.js 18+ (from PATH or nvm) runs the game server that friends can join
find_node() {
  local candidate
  while IFS= read -r candidate; do
    if [[ -x "$candidate" ]] &&
      "$candidate" -e 'process.exit(+process.versions.node.split(".")[0] >= 18 ? 0 : 1)' 2>/dev/null; then
      echo "$candidate"
      return 0
    fi
  done < <(
    command -v node || true
    ls -1d "$HOME"/.nvm/versions/node/*/bin/node 2>/dev/null | sort -rV || true
  )
  return 1
}

# Exit code 75 means an update was installed: start the new version on the same address
run_server() {
  local child="" code
  trap '[[ -n "$child" ]] && kill "$child" 2>/dev/null; exit 0' TERM INT
  trap - EXIT
  while true; do
    ARCANE_DESKTOP=1 ARCANE_SUPERVISED=1 "$1" "$GAME_DIR/server/pvp-server.mjs" &
    child=$!
    code=0
    wait "$child" || code=$?
    [[ "$code" -eq 75 ]] || exit "$code"
  done
}

# The game is already open: show it again instead of starting a second server
if exec 3<>/dev/tcp/127.0.0.1/8787; then
  printf 'GET /api/info HTTP/1.0\r\nHost: 127.0.0.1:8787\r\n\r\n' >&3
  if timeout 2 cat <&3 | grep -q '"app":"arcane-towers"'; then
    URL="http://127.0.0.1:8787/"
  fi
  exec 3>&-
fi 2>/dev/null

if [[ -z "$URL" ]]; then
  if NODE_BIN="$(find_node)"; then
    run_server "$NODE_BIN" >"$LOG" 2>&1 &
    SERVER_PID=$!
  elif command -v python3 >/dev/null 2>&1; then
    # Without Node.js everything except hosting a room works. A fixed port keeps saved progress.
    python3 - "$GAME_DIR/dist" >"$LOG" 2>/dev/null <<'PY' &
import functools, http.server, sys
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=sys.argv[1])
class Server(http.server.ThreadingHTTPServer):
    allow_reuse_address = True
for port in range(8787, 8808):
    try:
        server = Server(("127.0.0.1", port), handler)
        break
    except OSError:
        continue
else:
    sys.exit(1)
print(f"ARCANE_URL=http://127.0.0.1:{port}/", flush=True)
server.serve_forever()
PY
    SERVER_PID=$!
  else
    echo "Hata: Node.js 18+ veya python3 gerekli (Debian/Ubuntu: sudo apt install nodejs)." >&2
    exit 1
  fi

  for _ in {1..100}; do
    URL="$(sed -n 's/^ARCANE_URL=//p' "$LOG" | head -n 1)"
    [[ -n "$URL" ]] && break
    kill -0 "$SERVER_PID" 2>/dev/null || break
    sleep 0.05
  done
  if [[ -z "$URL" ]]; then
    echo "Hata: Oyun başlatılamadı." >&2
    cat "$LOG" >&2
    exit 1
  fi
fi

echo "Arcane Towers açıldı: $URL"

# Open in its own window when a Chromium-based browser is installed
PROFILE_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/arcane-towers-window"
mkdir -p "$PROFILE_DIR"

for BROWSER_BIN in chromium chromium-browser google-chrome google-chrome-stable brave-browser microsoft-edge; do
  if command -v "$BROWSER_BIN" >/dev/null 2>&1; then
    "$BROWSER_BIN" \
      --app="$URL" \
      --user-data-dir="$PROFILE_DIR" \
      --window-size=1366,820 \
      --no-first-run \
      --no-default-browser-check \
      --disable-extensions \
      >/dev/null 2>&1
    exit 0
  fi
done

# Otherwise use the default browser
if command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$URL" >/dev/null 2>&1 || true
elif command -v firefox >/dev/null 2>&1; then
  firefox "$URL" >/dev/null 2>&1 || true
fi

if [[ -n "$SERVER_PID" ]]; then
  wait "$SERVER_PID"
fi

}
main "$@"
exit
