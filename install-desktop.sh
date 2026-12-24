#!/usr/bin/env bash
set -euo pipefail

GAME_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$HOME/.local/share/applications"
ICON_DIR="$HOME/.local/share/icons"

mkdir -p "$APP_DIR" "$ICON_DIR"
cp "$GAME_DIR/public/favicon.svg" "$ICON_DIR/arcane-towers.svg"

cat << EOF > "$APP_DIR/arcane-towers.desktop"
[Desktop Entry]
Version=1.0
Type=Application
Name=Arcane Towers
GenericName=Fizik Tabanlı Kule İnşa Oyunu
Comment=Tricky Towers tarzı büyücü kulesi denge ve fizik oyunu
Exec="$GAME_DIR/play-linux.sh"
Icon=$ICON_DIR/arcane-towers.svg
Terminal=false
Categories=Game;ArcadeGame;LogicGame;
Keywords=tower;physics;puzzle;tricky;wizard;
StartupNotify=true
EOF

chmod +x "$GAME_DIR/play-linux.sh" "$APP_DIR/arcane-towers.desktop"
echo "✅ Masaüstü kısayolu kuruldu: $APP_DIR/arcane-towers.desktop"
echo "Artık uygulama menünüzden 'Arcane Towers' aratarak oyunu doğrudan başlatabilirsiniz!"
