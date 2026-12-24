#!/usr/bin/env bash
set -euo pipefail

GAME_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$GAME_DIR"

python3 - << 'PY'
import json
import os
import shutil

root = os.getcwd()
manifest_path = os.path.join(root, "public", "assets", "manifest.json")
if not os.path.exists(manifest_path):
    raise SystemExit(0)

with open(manifest_path, "r", encoding="utf-8") as f:
    data = json.load(f)

enabled_count = 0
for key, entry in data.get("assets", {}).items():
    rel = entry.get("path", "")
    base_rel = os.path.splitext(rel)[0]
    found_rel = None
    for ext in (".png", ".webp", ".jpg", ".jpeg", ".svg"):
        cand = os.path.join(root, "public", base_rel + ext)
        if os.path.isfile(cand):
            found_rel = base_rel + ext
            break
    if found_rel:
        entry["path"] = found_rel
        entry["enabled"] = True
        enabled_count += 1
    else:
        entry["enabled"] = False

with open(manifest_path, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
    f.write("\n")

dist_dir = os.path.join(root, "dist")
if os.path.isdir(dist_dir):
    src_assets = os.path.join(root, "public", "assets")
    dst_assets = os.path.join(dist_dir, "assets")
    if os.path.isdir(dst_assets):
        shutil.rmtree(dst_assets)
    shutil.copytree(src_assets, dst_assets)

print(f"✅ Görsel taraması tamamlandı: {enabled_count} özel görsel aktif edildi.")
PY
