# 🎨 Arcane Towers — Özel Görsel Üretim & Entegrasyon Rehberi

Oyun, hiçbir harici görsel dosyası olmadan bile yüksek çözünürlüklü (Retina/HiDPI) prosedürel çizimler, rün işlemeli bloklar ve efektlerle **kutudan çıktığı anda tam görsel kalitede** çalışır.

Bununla birlikte, kendi üreteceğin özel çizimleri/görselleri oyuna eklediğinde motor bu görselleri **otomatik olarak algılar** ve ilgili prosedürel çizimin yerine senin görselini kullanır!

---

## ⚡ Görselleri Oyuna Nasıl Eklerim? (Tek Komut)

1. Ürettiğin görseli aşağıdaki tablodaki **Tam Dosya Yolu** konumuna (`.png` veya `.webp` uzantısıyla) kaydet.
2. Terminalde şu komutu çalıştır (veya doğrudan `./play-linux.sh` başlat, otomatik çalıştırır):
   ```bash
   ./scripts/sync-assets.sh
   ```
3. Bu betik `public/assets/` klasörüne eklediğin tüm görselleri otomatik bulur, `manifest.json` içinde aktif eder ve `dist/assets/` klasörüne kopyalar. **Yeniden kod derlemene bile gerek kalmaz!**

---

## 📐 Teknik Standartlar

- **Dosya Uzantısı:** `.png` (önerilen, kayıpsız şeffaflık) veya `.webp`
- **Renk Uzayı:** `sRGB`, `8-bit RGBA` (Arka plan görseli hariç tüm görseller **şeffaf arka planlı / transparent alpha** olmalıdır)
- **Kenar Boşluğu (Padding):**
  - **Blok karelerinde (`blocks/*`)**: Sıfır dış boşluk! Görsel `128x128` veya `256x256` karenin tamamını doldurmalı ki 4 kare yan yana geldiğinde tetromino parçası kesintisiz birleşsin (köşelerde `4-6px` hafif pah/yuvarlatma çok şık durur).
  - **Büyücülerde (`wizards/*`)**: Karakterin ayak tabanı görselin alt kenarından yaklaşık `6-8px` yukarıda, yatayda ortalanmış olmalı.

---

## 🗂️ Tüm Görsel Listesi, Boyutlar ve Tasarım Notları

### 1. Büyücü Karakterleri (`public/assets/wizards/`)

| Anahtar | Tam Dosya Yolu | Önerilen Boyut | Şeffaflık | Tasarım & Prompt Özeti |
|---|---|---|---|---|
| `wizard_azure` | `public/assets/wizards/wizard_azure.png` | `256x256 px` (1:1) | Evet (RGBA) | Mavi cübbeli, sivri şapkalı, elinde parlayan mavi kristalli asa tutan sevimli/karizmatik Fırtına Büyücüsü (2D game character sprite, front-3/4 view). |
| `wizard_ember` | `public/assets/wizards/wizard_ember.png` | `256x256 px` (1:1) | Evet (RGBA) | Kızıl/altın cübbeli, elinde kor ateşi kristalli asa tutan Ateş Alimi büyücü. |
| `wizard_emerald` | `public/assets/wizards/wizard_emerald.png` | `256x256 px` (1:1) | Evet (RGBA) | Zümrüt yeşili cübbeli, yaprak ve sarmaşık motifli asa tutan Doğa Druidi büyücü. |
| `wizard_amethyst` | `public/assets/wizards/wizard_amethyst.png` | `256x256 px` (1:1) | Evet (RGBA) | Mor/gece mavisi cübbeli, ametist küreli asa tutan Gece Kahini büyücü. |

---

### 2. Kule Blok Dokuları (`public/assets/blocks/`)
*(Her tetromino 4 adet birim kareden oluşur; bu görsel her bir birim karenin dokusudur.)*

| Anahtar | Tam Dosya Yolu | Önerilen Boyut | Şeffaflık | Tasarım & Renk Teması |
|---|---|---|---|---|
| `block_I` | `public/assets/blocks/block_I.png` | `128x128 px` (veya `256x256`) | Evet | Turkuaz / Camgöbeği (`#25b7d3`) büyülü taş/ahşap kare blok, ortasında hafif parlayan rün oyması, hafif eğimli (beveled) çerçeve. |
| `block_O` | `public/assets/blocks/block_O.png` | `128x128 px` | Evet | Altın Sarısı / Kehribar (`#f4b41a`) rün işlemeli kare kule bloğu. |
| `block_T` | `public/assets/blocks/block_T.png` | `128x128 px` | Evet | Eflatun / Mor (`#9d4edd`) mistik rünlü kare kule bloğu. |
| `block_S` | `public/assets/blocks/block_S.png` | `128x128 px` | Evet | Canlı Zümrüt Yeşili (`#38b000`) rün işlemeli kare kule bloğu. |
| `block_Z` | `public/assets/blocks/block_Z.png` | `128x128 px` | Evet | Yakut Kırmızısı (`#e63946`) rün işlemeli kare kule bloğu. |
| `block_J` | `public/assets/blocks/block_J.png` | `128x128 px` | Evet | Kobalt / Gece Mavisi (`#3a6ea5`) rün işlemeli kare kule bloğu. |
| `block_L` | `public/assets/blocks/block_L.png` | `128x128 px` | Evet | Parlak Turuncu (`#f77f00`) rün işlemeli kare kule bloğu. |
| `block_stone` | `public/assets/blocks/block_stone.png` | `128x128 px` | Evet | **Taşlaştırma Büyüsü Bloğu:** Ağır granit/bazalt kaya dokusu, hafif çatlaklar ve altın çapa rünü. |
| `block_ice` | `public/assets/blocks/block_ice.png` | `128x128 px` | Evet | **Buzul Laneti Bloğu:** Yarı saydam parlak buz küpü dokusu, köşelerde kırağı ve çapraz ışık yansıması. |

---

### 3. Aydınlık & Karanlık Büyü İkonları (`public/assets/spells/`)

| Anahtar | Tam Dosya Yolu | Önerilen Boyut | Şeffaflık | Büyü Açıklaması |
|---|---|---|---|---|
| `spell_ivy` | `public/assets/spells/spell_ivy.png` | `128x128 px` | Evet | Parlayan yeşil sarmaşık dalları ve yapraklar (Yuvarlak madalyon ikon). |
| `spell_petrify` | `public/assets/spells/spell_petrify.png` | `128x128 px` | Evet | Antik rünlü ağır taş/kaya mührü ikonu. |
| `spell_platform` | `public/assets/spells/spell_platform.png` | `128x128 px` | Evet | Havada süzülen mavi büyü kristali köprü/platform ikonu. |
| `spell_vaporize` | `public/assets/spells/spell_vaporize.png` | `128x128 px` | Evet | Altın yıldırım / enerji patlaması ikonu. |
| `spell_mini` | `public/assets/spells/spell_mini.png` | `128x128 px` | Evet | Küçülen parıltılı minyatür blok ikonu. |
| `spell_giant` | `public/assets/spells/spell_giant.png` | `128x128 px` | Evet | Mor karanlık enerji yayan devasa blok laneti ikonu. |
| `spell_ice` | `public/assets/spells/spell_ice.png` | `128x128 px` | Evet | Keskin buz kristali / kar tanesi laneti ikonu. |
| `spell_fog` | `public/assets/spells/spell_fog.png` | `128x128 px` | Evet | Girdaplı karanlık mor sis bulutu ikonu. |
| `spell_padlock` | `public/assets/spells/spell_padlock.png` | `128x128 px` | Evet | Zincirli kırmızı büyü kilidi ikonu. |
| `spell_meteor` | `public/assets/spells/spell_meteor.png` | `128x128 px` | Evet | Alevli pembe/kızıl kaos meteoru ikonu. |

---

### 4. Arka Plan & Atmosfer Katmanları (`public/assets/backgrounds/`)

| Anahtar | Tam Dosya Yolu | Önerilen Boyut | Şeffaflık | Tasarım Notu |
|---|---|---|---|---|
| `bg_sky` | `public/assets/backgrounds/bg_sky.png` | `1920x1080 px` (16:9) | Hayır (Opak) | Alacakaranlık / yıldızlı büyülü gökyüzü, uzakta hilal/dolunay ve yumuşak bulutsu renk geçişleri. |
| `bg_far_towers` | `public/assets/backgrounds/bg_far_towers.png` | `1920x700 px` | Evet (Üstü şeffaf) | Uzak ufukta havada süzülen büyücü adaları ve kule silüetleri (paralaks derinlik katmanı). |
| `bg_clouds` | `public/assets/backgrounds/bg_clouds.png` | `512x256 px` | Evet | Yumuşak stilize fantezi bulut çizimi. |

## 🎵 Arka Plan Müziği

Müzik dosyanızı **`public/assets/audio/music.ogg`** olarak koyun
(alternatifler: `music.opus`, `music.mp3`, `music.m4a`, `music.wav` — ilk bulunan çalınır).
Dosya yoksa yerleşik prosedürel müzik çalar. Ayrıntılar: `public/assets/audio/README.md`.
