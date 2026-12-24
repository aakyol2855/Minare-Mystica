# Arka Plan Müziği

Müzik dosyanızı bu klasöre **`music.ogg`** adıyla koyun (önerilen).

Desteklenen adlar (ilk bulunan çalınır):
`music.ogg` → `music.opus` → `music.mp3` → `music.m4a` → `music.wav`

- Dosya bulunamazsa oyun yerleşik prosedürel arp müziğine geri döner.
- Parça otomatik döngüye (loop) alınır, maç başında yumuşakça açılır,
  duraklatmada / ana menüde kısılır. 🎵 butonu tercihi hatırlanır.
- Öneri: OGG Vorbis, 44.1 kHz stereo, ~128–160 kbps, başı/sonu kesintisiz döngü.
  Dönüştürme: `ffmpeg -i parcam.wav -c:a libvorbis -q:a 5 music.ogg`
- Ekledikten sonra: `npm run build && ./scripts/sync-assets.sh`
  (geliştirme sunucusunda `npm run dev` ise yeniden derleme gerekmez, sayfayı yenileyin).
