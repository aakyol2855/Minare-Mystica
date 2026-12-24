# 🧙‍♂️ Arcane Towers

**Arcane Towers**, *Tricky Towers* mekaniklerine birebir sadık kalınarak geliştirilmiş ve özgün **Kristal Terazisi** moduyla zenginleştirilmiş; **Debian ve tüm Linux dağıtımlarında** (X11 & Wayland) yüksek FPS ile çalışan ve herhangi bir web sunucusunda / GitHub Pages üzerinde doğrudan yayınlanabilen fizik tabanlı kule inşa oyunudur.

## ✨ Özellikler

- **120Hz İnterpolasyonlu Box2D (`planck`) Rijit Gövde Fiziği:**
  - 60Hz, 120Hz, 144Hz ve 240Hz monitörlerde mikro-takılmasız alt-kare (sub-frame) hareket interpolasyonu
  - Yarım blok (`0.5m`) ve çeyrek blok (`Shift` ile `0.25m`) hassas yatay hizalama + zemindeki girintilere göre **Birebir Hayalet İniş Silüeti (Ghost Preview)**
  - Pahlı (chamfered) poligon çarpışma geometrisi, düşerken hafif kütleli kontrollü kaydırma ve yerleştiğinde **Kenetlenme (Interlock) Denge Bonusu**
  - Dinamik doğu/batı rüzgar dalgaları ve kule gerilim parçacıkları
- **Girintili-Çıkıntılı Kadim Ada Mimari Seçenekleri:**
  - *Dişli Kale Suru*, *Basamaklı Ziggurat*, *Çukur Yuvalı Kadeh Sur*, *Yarık İkiz Burçlar*, *Rastgele Girintili Ada* ve *Klasik Tapınak*
- **5 Zengin Oyun Modu:**
  1. **🏁 Yarış (Race):** Düz ağırlıklı, 1-2 destek çıkıntılı zeminde bitiş çizgisine ilk ulaşan ve kulesini **3 saniye** koruyan kazanır.
  2. **❤️ Hayatta Kalma (Survival):** 3 can hakkıyla blokları suya düşürmeden tüm blok kotasını tamamla.
  3. **🔮 Bulmaca (Puzzle — Solo & Çok Oyunculu AI Yarışı):** 15 tam ızgara çentikli adada hem tek başına hem **Yapay Zeka / 2 Kişiye karşı** yarış! Düzenli **Büyülü Sarmaşık** desteği gelir; suya blok düşerse yanmak yerine **lazer sınırı alçalır**, lazer yerleşmiş bir bloğa belli orandan fazla değerse **o bloğu alevlerle yakıp yok ederek** kulvarı sonlandırır!
  4. **♾️ Sonsuz Kule (Endless):** Tavan sınırı yok! Her `5m`'de büyü kutsaması, her `10m`'de `+1 Can & Temel Mührü` kazanırsın; kule yükseldikçe blok iniş hızı kademeli artar ve *İrtifa Fırtınası*, *Ayaz Cephesi*, *Ağır Çekim Dalgası* olayları tetiklenir.
  5. **⚖️ Kristal Terazisi (4 Aşamalı Özgün Mod):** `8m` tam ızgara terazi adasında 5 canla başla, tork dengesi kur! 4 aşama boyunca **Mana**, **Güneş (Denge Kilidi)**, **Zümrüt (Sarmaşık)**, **Can (+1 ♥)** ve **×2 Kaos (Rakiplere Lanet)** kristallerini topla!
- **☀ Aydınlık & ☾ Karanlık Büyüler + Rezerv Cep (`[C]`):**
  - *Aydınlık (`E` / `1`):* **Büyülü Sarmaşık** (`WeldJoint`), **Taşlaştırma**, **Kristal Destek**, **Buharlaştırma**, **Mini Blok**.
  - *Karanlık (`R` / `F` / `2`):* **Dev Blok Laneti**, **Buzul Laneti**, **Karanlık Sis**, **Döndürme Kilidi**, **Kaos Meteoru**.
  - * Taktiksel Özellikler:* **`[C]` Rezerv Cep (Hold)**, **`[T]` Hızlı Yeniden Başlatma**, **`[F3]` Canlı FPS & 120Hz Fizik Performans Göstergesi**.
- **Çoklu Kulvar, Akıllı Yapay Zeka & Yerel Çok Oyunculu:**
  - Girintileri ve terazi torkunu hesaplayan 3 zorluk seviyeli Yapay Zeka (4 kulvara kadar)
  - Aynı bilgisayarda **2 Kişilik Yerel Düello** (Bölünmüş Klavye + Linux **Gamepad / Oyun Kolu** desteği)

---

## 🐧 Debian & Linux Dağıtımlarında Çalıştırma (Sıfır Kurulum)

Derlenmiş `dist/` klasörü projeye dahildir; son kullanıcıların Node.js kurmasına gerek yoktur (standart `python3` yeterlidir):

```bash
./play-linux.sh
```

Uygulama menüsüne (GNOME, KDE Plasma, XFCE, Cinnamon) masaüstü kısayolu ve ikon eklemek için:

```bash
./install-desktop.sh
```

---

## 🌐 Web Sitenizde veya GitHub Pages'te Yayınlama

Derleme çıktısı (`dist/`) tamamen bağımsız (static, göreli `./` yollu) üretilmiştir. `dist/` klasörünün içeriğini doğrudan sunucunuza yüklemeniz yeterlidir.

---

## 🛠️ Geliştirme & Derleme Komutları

```bash
npm install
npm run dev     # Geliştirme sunucusu (http://127.0.0.1:5173)
npm test        # Fizik, girintili zemin ve Kristal Terazisi birim testleri
npm run build   # Üretim derlemesi (dist/)
```

---

## 🎨 Özel Görsel Ekleme

Kendi ürettiğiniz büyücü karakterlerini, blok dokularını, büyü ikonlarını veya arka plan çizimlerini oyuna eklemek için **[`ASSETS_GUIDE.md`](./ASSETS_GUIDE.md)** dosyasını inceleyin ve `./scripts/sync-assets.sh` çalıştırın.

---

## 📄 Lisans

MIT License
