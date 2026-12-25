@echo off
chcp 65001 >nul
title Arcane Towers
cd /d "%~dp0"
rem One block, so cmd has read all of it before an update can replace this file
(
  if not exist server\launch-windows.mjs (
    echo Oyun dosyaları bulunamadı. ZIP dosyasını önce bir klasöre çıkar, sonra oradan aç.
    pause
    exit /b 1
  )
  node -e "process.exit(+process.versions.node.split('.')[0] >= 18 ? 0 : 1)" >nul 2>&1 || (
    echo Oyun için Node.js 18 veya üstü gerekli. İndirme sayfası açılıyor.
    echo Kurduktan sonra bu dosyaya yeniden çift tıkla.
    start "" https://nodejs.org/en/download
    pause
    exit /b 1
  )
  node server\launch-windows.mjs || pause
  exit /b
)
