#!/usr/bin/env bash
set -euo pipefail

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

if ! command -v python3 >/dev/null 2>&1; then
  echo "Hata: python3 bulunamadı (Debian/Ubuntu: sudo apt install python3)." >&2
  exit 1
fi

# Pick an available ephemeral localhost port
PORT="$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1]); s.close()')"
URL="http://127.0.0.1:${PORT}/index.html"

# Start lightweight local HTTP server serving dist/
python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$GAME_DIR/dist" >/dev/null 2>&1 &
SERVER_PID=$!

cleanup() {
  if kill -0 "$SERVER_PID" >/dev/null 2>&1; then
    kill "$SERVER_PID" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT INT TERM

# Wait briefly until server accepts connections
for _ in {1..25}; do
  if python3 -c "import urllib.request; urllib.request.urlopen('$URL')" >/dev/null 2>&1; then
    break
  fi
  sleep 0.05
done

echo "===================================================="
echo " Arcane Towers çalışıyor: $URL"
echo " Kapatmak için oyun penceresini kapatın veya Ctrl+C"
echo "===================================================="

# Launch in standalone native-feel app window if Chromium/Chrome/Brave exists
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

# Fallback to default Linux desktop browser (Firefox / xdg-open)
if command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$URL" >/dev/null 2>&1 || true
elif command -v firefox >/dev/null 2>&1; then
  firefox "$URL" >/dev/null 2>&1 || true
fi

wait "$SERVER_PID"
