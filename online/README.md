# Ortak çevrimiçi sunucu

Sitedeki bütün oyunlar için tek küçük servis: oda listesi, şifreli odalar, hesaplar ve oyun kayıtları.
Tek Node.js süreci ve tek SQLite dosyasıdır, npm paketi kullanmaz. Oyun kurallarını bilmez, yalnızca
mesajları iletir. Bu yüzden Arcane Towers, tabu, vampir köylü ve sudoku aynı servisi paylaşabilir.

Servis kapanırsa oyunlar açılmaya devam eder: ilerleme cihazda saklanır ve bağlantı gelince hesaba yazılır.
O sırada açık olan odalar ve süren maçlar ise kapanır, çünkü odalar bellekte tutulur.

## Kurulum

Node.js 22.13 veya üstü gerekir.

1. `online/` klasörünü sunucuda `/opt/online` konumuna kopyala.
2. `.env.example` dosyasını `.env` adıyla kopyalayıp doldur, sonra `sudo chmod 600 /opt/online/.env` çalıştır.
3. `online.service` dosyasını kur (komut dosyanın ilk satırında). `node` başka yerdeyse `ExecStart` satırını düzelt.
   Çökerse 3 saniyede yeniden başlar, en fazla 256 MB bellek ve yarım çekirdek kullanır.
   Docker kullanıyorsan komut `Dockerfile` içinde.
4. Servisi HTTPS ile yayınla. WebSocket de aynı adresten geçer:

   Caddy:

   ```
   oyun-api.example.com {
     reverse_proxy 127.0.0.1:8790
   }
   ```

   nginx (`server` bloğunun içine):

   ```
   location / {
     proxy_pass http://127.0.0.1:8790;
     proxy_http_version 1.1;
     proxy_set_header Upgrade $http_upgrade;
     proxy_set_header Connection "upgrade";
     proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
     proxy_read_timeout 60s;
   }
   ```

   `.env` içinde `CLIENT_IP_HEADER=x-forwarded-for` olsun, yoksa bütün oyuncular tek kişi sayılıp sınıra takılır.
   Cloudflare Tunnel kullanıyorsan `cf-connecting-ip` yaz. Önünde vekil sunucu yoksa boş bırak.
5. `https://oyun-api.example.com/health` adresi `{"ok":true,...}` göstermeli.
6. Oyunda `public/online.json` dosyasını doldurup `npm run build` çalıştır:

   ```json
   { "url": "https://oyun-api.example.com", "web": "https://example.com/arcane-towers" }
   ```

   `web`, oyunun sitendeki adresidir ve davet bağlantılarında kullanılır.

Veritabanının her gün bir yedeği `DATA_DIR/backups` içine alınır, son 7 yedek tutulur. Aynı diskte durdukları
için arada başka bir yere de kopyala.

### Google girişi

1. [Google Cloud Console](https://console.cloud.google.com/apis/credentials) içinde bir proje aç, OAuth izin ekranını doldur.
2. "Web application" türünde bir OAuth istemcisi oluştur.
3. "Authorized redirect URIs" alanına `https://oyun-api.example.com/v1/google/callback` yaz.
4. Verilen kimliği ve gizli anahtarı sunucudaki `.env` dosyasına yaz, servisi yeniden başlat.

Düğme, bu bilgiler dolu olduğunda oyunda kendiliğinden görünür.

### E-posta

`SMTP_URL` boşken kayıt ve giriş çalışır, ama adres doğrulanmaz ve "Şifremi unuttum" görünmez.
Ev internetinden doğrudan e-posta göndermek genelde engellenir, bu yüzden bir e-posta sağlayıcısının SMTP hesabını kullan.

## Başka bir oyuna eklemek

Derleme gerekmez. Oyuna kısa bir kimlik seç (küçük harf, rakam, tire), örneğin `tabu`:

```html
<script type="module">
  import { Online, RoomConnection } from 'https://oyun-api.example.com/sdk.js';

  const online = new Online('https://oyun-api.example.com', 'tabu');
  const oda = new RoomConnection();

  oda.onRoom = (room) => console.log(room.title, room.members);   // biri girince, çıkınca, ayar değişince
  oda.onState = (durum) => console.log('skor', durum);            // sonradan giren de son durumu alır
  oda.onEvent = (olay, kimden) => console.log(olay, kimden);      // herkes aynı sırayla görür
  oda.onMessage = (mesaj, kimden) => console.log('özel', mesaj);
  oda.onError = (kod) => console.log(kod);                        // not_found, full, password, wrong_password…

  const liste = await online.rooms();                             // yenile düğmesi
  await online.connect(oda, { name: 'Ayşe' });
  oda.create({ title: 'Tabu gecesi', password: 'gizli', max: 8, settings: { sure: 60 } });
  // veya: oda.join(liste[0].code, 'gizli');
</script>
```

| İhtiyaç | Kullan |
| --- | --- |
| Herkesin görmesi gereken hamle (tabu: "doğru", sudoku: sayı) | `oda.event(veri)` |
| Gizli bilgi (vampir köylü: rol, tabu: kart) | `oda.send(veri, oyuncuId)` |
| Skor, sıra, tahta | oda sahibi: `oda.setRoom({ state })` |
| Oyun başladı veya bitti | oda sahibi: `oda.setRoom({ playing: true })` |
| Hazırım, avatar | `oda.setMe({ ready: true, meta: { avatar: 3 } })` |
| Çok sık giden konum bilgisi | `oda.live(metin)`, yavaş bağlantıda bazıları atlanır |
| Girmeden önce odadakileri görme (dolu avatarlar) | `oda.peek(kod, sifre)`, yanıtı `oda.onPeek` |
| Odadan çıkarma | oda sahibi: `oda.kick(oyuncuId)` |
| Giriş | `online.login()`, `online.register()`, `online.google()` |
| Kayıt | `online.syncSave(yerel, birlestir)` |

Aynı sitedeki oyunlar oturumu paylaşır, oyuncu bir kez giriş yapar. Tam liste: [`sdk.d.ts`](./sdk.d.ts).

## Bilmen gerekenler

- **Hile:** kurallar oyuncuların bilgisayarında çalışır, skorları oyun bildirir. Arkadaşlar arası oyun için uygundur,
  ödüllü bir sıralama için değildir. Vampir köylüde rolleri dağıtan oda sahibi bütün rolleri bilir.
- **Kişisel veri:** e-posta, ad ve oyun ilerlemesi sunucunda durur. Şifreler scrypt ile özetlenir. Oyuncu hesabını
  profilinden silebilir, yedeklerden 7 gün içinde düşer. Sitene kısa bir gizlilik metni eklemelisin.
- **Sınırlar:** 200 oda, 500 bağlantı, ağ başına 40 bağlantı, oda başına 16 kişi, mesaj başına 64 KB,
  kayıt başına 64 KB.
