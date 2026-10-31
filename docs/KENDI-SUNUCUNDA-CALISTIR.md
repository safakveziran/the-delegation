# The Delegation'ı kendi bilgisayarında, kendi alan adınla çalıştır

Bu rehber uygulamayı evdeki bilgisayarında 7/24 çalıştırmanı, `delegation.alanadin.com` gibi bir alt alan adından şifreyle açmanı ve telefon, tablet, iş bilgisayarı gibi her cihazdan **aynı projeyi** yönetmeni sağlar.

## Nasıl çalışıyor?

```
Telefon ─┐
Tablet  ─┼─▶ https://delegation.alanadin.com ─▶ Cloudflare ══ tünel ══▶ Evdeki bilgisayar
Laptop  ─┘          (giriş ekranı)                                        • giriş / oturum
                                                                           • ajanlar (Gemini)
                                                                           • proje ve çıktılar: ./data
```

- **Tek sistem:** Ajanlar tarayıcıda değil, evdeki bilgisayarında çalışır. Bütün cihazlar canlı olarak aynı ofisi, kanban panosunu ve sohbeti görür. Bir cihazdan verdiğin komut diğerlerinde anında görünür.
- **Sekmeyi kapatsan da iş sürer:** Proje `data/` klasörüne kaydedilir. Bilgisayar yeniden başlasa bile kaldığı yerden devam eder.
- **Gemini anahtarın güvende:** Anahtar yalnızca sunucudaki `.env` dosyasında durur, hiçbir cihaza gönderilmez.
- **Giriş zorunlu:** Uygulama, medya dosyaları ve canlı bağlantı yalnızca giriş yapmış cihazlara açıktır.
- **Evine port açman gerekmez:** Bağlantıyı Cloudflare Tunnel dışarıdan içeri değil, içeriden dışarı kurar. Modem ayarı yapmana ve sabit IP almana gerek kalmaz, CGNAT arkasında da çalışır.

## Gerekenler

| | |
|---|---|
| Evdeki bilgisayar | Windows, macOS ya da Linux. Uyku moduna geçmemeli (aşağıda anlatılıyor). |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | Önerilen yol. Docker kullanmak istemezsen [Node.js 22](https://nodejs.org/) da yeterli. |
| Ücretsiz [Cloudflare](https://dash.cloudflare.com/sign-up) hesabı | Tünel ve otomatik HTTPS için. |
| Alan adın | Domain firmanda kalmaya devam eder, yalnızca DNS yönetimi Cloudflare'e geçer. |
| [Gemini API anahtarı](https://aistudio.google.com/app/apikey) | |

---

## 1. Alan adını Cloudflare'e bağla (tek seferlik)

Cloudflare Tunnel'ın alt alan adı oluşturabilmesi için alan adının DNS'ini Cloudflare'in yönetmesi gerekir. Alan adı yine domain firmanda kalır; yalnızca "nameserver" kayıtları değişir.

1. [dash.cloudflare.com](https://dash.cloudflare.com) adresinde **Add a domain** seçeneğine tıkla, alan adını yaz (`alanadin.com`) ve **Free** planı seç.
2. Cloudflare mevcut DNS kayıtlarını tarar. **E-posta kayıtlarının (MX, TXT/SPF) ve sitenin A/CNAME kayıtlarının listede olduğunu kontrol et.** Eksik bir kayıt varsa domain firmanın panelinden bakıp elle ekle. Bu adımı atlarsan e-postan ya da mevcut siten çalışmayı durdurabilir.
3. Cloudflare sana iki nameserver verir, örneğin `ada.ns.cloudflare.com`.
4. Domain firmanın panelinde (Natro, İsimtescil, GoDaddy, Namecheap…) alan adının **Nameserver / DNS sunucuları** ayarını bul ve bu iki adresi yaz.
5. Değişikliğin yayılması birkaç dakika ile birkaç saat arasında sürer. Cloudflare alan adını **Active** gösterdiğinde bir sonraki adıma geçebilirsin.

## 2. Tüneli oluştur

1. Cloudflare panelinde **Zero Trust**'ı aç ve **Networks → Tunnels → Create a tunnel** yolunu izle.
2. **Cloudflared** seçeneğini işaretle ve tünele bir ad ver, örneğin `ev-bilgisayari`.
3. Kurulum ekranında bir komut göreceksin. Komutun içindeki **token**'ı (`eyJ...` ile başlayan uzun metin) kopyala. Komutu çalıştırmana gerek yok.
4. **Public Hostname** adımında şunları gir:
   - **Subdomain:** `delegation` (istediğin bir ad olabilir)
   - **Domain:** `alanadin.com`
   - **Service:** `HTTP` ve URL olarak
     - Docker kullanıyorsan: `app:8080`
     - Docker kullanmıyorsan: `localhost:8080`
5. Kaydet.

## 3. Projeyi indir ve ayarla

```bash
git clone https://github.com/safakveziran/the-delegation
cd the-delegation
```

`.env.example` dosyasını kopyalayıp adını `.env` yap, sonra doldur:

```ini
APP_USERNAME=safak
APP_PASSWORD=en-az-12-karakterlik-uzun-bir-sifre
GEMINI_API_KEY=AIza...
CLOUDFLARE_TUNNEL_TOKEN=eyJ...
```

> `.env` dosyası git'e gönderilmez. Bu dosyayı kimseyle paylaşma.

## 4. Çalıştır

### A) Docker ile (önerilen)

```bash
docker compose up -d --build
```

Bu komut uygulamayı ve tüneli birlikte başlatır. Bilgisayar yeniden açıldığında ikisi de kendiliğinden çalışır; bunun için Docker Desktop'ta **Settings → General → Start Docker Desktop when you sign in** seçeneğinin açık olması gerekir.

Kayıtları izlemek için:

```bash
docker compose logs -f app
```

### B) Docker olmadan

```bash
npm install
npm start          # uygulamayı derler ve sunucuyu 8080 portunda başlatır
```

Tünel için [cloudflared'i kur](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) ve bir kez şu komutu çalıştır:

```bash
cloudflared service install <TUNNEL_TOKEN>
```

Bu komut tüneli bir sistem servisi olarak kurar, böylece bilgisayar her açıldığında tünel kendiliğinden başlar. Uygulamanın da kendiliğinden başlaması için Windows'ta Görev Zamanlayıcı'ya, macOS'ta Login Items'a `npm run server` komutunu ekleyebilirsin. Sunucuyu `npm start` ile bir kez derledikten sonra yalnızca `npm run server` ile başlatman yeterli.

## 5. Kullan

- Herhangi bir cihazdan `https://delegation.alanadin.com` adresini aç ve giriş yap.
- Sağ üstteki **● Live** işareti cihazın sunucuya bağlı olduğunu gösterir.
- Telefonda ana ekrana eklersen uygulama gibi açılır (Safari/Chrome → Paylaş → **Ana Ekrana Ekle**).
- Çıkış yapmak için sağ üstteki kapı simgesine dokun.

## Bilgisayarın uyumaması

Ajanların çalışmaya devam etmesi için bilgisayarın açık kalması gerekir.

- **Windows:** Ayarlar → Sistem → Güç → Ekran ve uyku → "Takılıyken uyku moduna geç" seçeneğini **Hiçbir zaman** yap. Ekranın kapanması sorun değil.
- **macOS:** Sistem Ayarları → Enerji → "Ekran kapalıyken otomatik uykuyu engelle" seçeneğini aç.

## Güvenlik notları

- **Güçlü bir şifre kullan.** Sunucu yanlış şifre denemelerini yavaşlatır ve aynı IP'den 15 dakikada 8 hatalı denemeden sonra o IP'yi geçici olarak engeller.
- **Tüm cihazlardan çıkış yapmak için** `data/session-secret` dosyasını sil (ya da `.env` içindeki `SESSION_SECRET` değerini değiştir) ve sunucuyu yeniden başlat.
- **İsteğe bağlı ikinci kat koruma:** Zero Trust → Access → Applications bölümünden alt alan adına bir uygulama ekleyip yalnızca kendi e-posta adresine izin verebilirsin. Bu durumda Cloudflare, uygulamanın kendi girişinden önce e-postana tek kullanımlık bir kod gönderir. 50 kullanıcıya kadar ücretsizdir.
- **Yedekleme:** Projelerin, ekiplerin ve üretilen görsel/video/müzik dosyalarının tamamı `data/` klasöründe. Bu klasörü düzenli olarak yedekle.

## Güncelleme

```bash
git pull
docker compose up -d --build     # Docker kullanmıyorsan: npm install && npm start
```

## Sorun giderme

| Belirti | Çözüm |
|---|---|
| Alt alan adı açılmıyor | Cloudflare alan adını **Active** gösteriyor mu? Tünel **Healthy** durumda mı? `docker compose logs tunnel` çıktısına bak. |
| `502 Bad Gateway` | Tünel çalışıyor ama uygulamaya ulaşamıyor. Public Hostname'deki adresin Docker kullanıyorsan `app:8080`, kullanmıyorsan `localhost:8080` olduğunu kontrol et. |
| Sağ üstte **Offline** yazıyor | Sunucu kapalı ya da yeniden başlıyor. Sayfa bağlantıyı kendiliğinden yeniden kurar. |
| "Gemini API key is required" | `.env` dosyasında `GEMINI_API_KEY` değerini doldur ve sunucuyu yeniden başlat (`docker compose restart app`). |
| Şifreyi unuttum | `.env` dosyasında `APP_PASSWORD` değerini değiştir ve sunucuyu yeniden başlat. |

---

### Bilgisayarında denemek (tünel olmadan)

```bash
cp .env.example .env    # APP_USERNAME, APP_PASSWORD ve GEMINI_API_KEY değerlerini doldur
npm install
npm start
```

Sonra tarayıcıda `http://localhost:8080` adresini aç. Aynı Wi-Fi ağındaki telefonundan da `http://<bilgisayarın-yerel-IP'si>:8080` adresiyle bağlanabilirsin.
