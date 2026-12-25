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

## Linux'ta Oynama

Derlenmiş `dist/` klasörü projeye dahildir, derleme gerekmez. **Node.js 18+** varsa her şey çalışır. Yalnızca `python3` varsa tek başına oynayabilir ve arkadaşının davet bağlantısıyla odasına katılabilirsin, ama oda kuramazsın.

```bash
./play-linux.sh
```

Uygulama menüsüne (GNOME, KDE Plasma, XFCE, Cinnamon) masaüstü kısayolu ve ikon eklemek için:

```bash
./install-desktop.sh
```

---

## Arkadaşlarla Oynama

Bir kişi odayı kurar, en fazla üç arkadaşı katılır. Odayı kuranda oyun ve Node.js 18+ olmalı; katılanlara yalnızca tarayıcı yeter.

1. Odayı kuran oyunu açar ve **Arkadaşınla oyna → Oda kur** der.
2. Oda ekranı nasıl davet edeceğini gösterir:
   - **Aynı Wi-Fi:** İlk bağlantıyı gönder. Oyun arkadaşında da kuruluysa oda onun listesinde kendiliğinden görünür.
   - **Farklı ağlar:** **İnternet daveti oluştur**'a bas ve çıkan bağlantıyı gönder.
3. Arkadaşların **Hazırım** der, odayı kuran maçı başlatır.

**İnternet daveti nasıl çalışır:** Oyun geçici bir internet adresi açar. Bunun için [cloudflared](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/) kullanır. Modem ayarı veya hesap gerekmez. Yalnızca odayı kuran, bir kez kurar; kurulu değilse oda ekranı komutu gösterir. Adresi bilen herkes odaya girebilir; odayı kuran çıkınca adres kapanır. Bu ücretsiz bir üçüncü taraf hizmettir, kesintisiz çalışma garantisi yoktur.

**Aynı Wi-Fi'daki arkadaşın bağlanamıyorsa** odayı kuranın güvenlik duvarı oyunu engelliyor olabilir. TCP 8787'ye, otomatik oda listesi için de UDP 8788'e izin ver. Misafir Wi-Fi ağları cihazların birbirini görmesini çoğu zaman engeller; orada internet davetini kullan.

Oyun penceresi açmadan sürekli bir sunucu çalıştırmak için `./start-pvp-server.sh` kullan.

---

## 🌐 Web Sitenizde veya GitHub Pages'te Yayınlama

Derleme çıktısı (`dist/`) tamamen bağımsız (static, göreli `./` yollu) üretilmiştir. `dist/` klasörünün içeriğini doğrudan sunucunuza yüklemeniz yeterlidir. Çevrimiçi oda kurmak için ayrıca projedeki Node.js sunucusu gerekir.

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

Yazı tipleri: Lato (SIL OFL 1.1) ve TeX Gyre Bonum (GUST Font License), ayrıntılar `src/fonts/LICENSE.txt` içinde.
