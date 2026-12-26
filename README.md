# PC Companion

Yapay zekâ destekli, **yalnızca rehberlik eden** Windows bilgisayar asistanı (deneysel ilk sürüm).
AI-assisted, **guidance-only** Windows PC assistant (experimental first version).

Uygulama hiçbir sorunu otomatik düzeltmez: sessizce ayar değiştirmez, komut çalıştırmaz, kayıt defterine
dokunmaz. Tüm adımları kullanıcı uygular. / It never fixes anything automatically.

## Gereksinimler

- Windows 10/11
- Node.js 22.13+ (geliştirildiği sürüm: 24) ve npm
- (İsteğe bağlı) Yapay zekâ için OpenAI uyumlu bir API anahtarı
- Visual Studio Build Tools **gerekmez** (SQLite için Node'un yerleşik `node:sqlite` modülü kullanılır)

## Kurulum ve çalıştırma

```powershell
npm install
npm start          # derler ve uygulamayı açar
# veya geliştirme modu (Vite sunucusu ile):
npm run dev
# Windows x64 NSIS kurulum dosyası:
npm run package:win # release-final/PC-Companion-Setup-0.1.0.exe
```

Diğer komutlar: `npm test` (otomatik testler), `npm run typecheck`, `npm run build`.

> `npm install` sırasında Electron ikili dosyası indirilmezse: `node node_modules/electron/install.js`

## Yapay zekâ yapılandırması

1. Uygulamada **Ayarlar → Yapay zekâ → ".env dosyasını aç"** düğmesine basın (`.env.example` dosyasını
   uygulama veri klasörüne `.env` olarak kopyalar) **veya** proje klasöründe `.env.example` → `.env` kopyalayın.
2. `PCC_AI_API_KEY` değerini girin. İsteğe bağlı: `PCC_AI_BASE_URL`, `PCC_AI_MODEL`.
   OpenAI uyumlu `/chat/completions` ucu olan her sağlayıcı çalışır.
3. Uygulamayı yeniden başlatın. İlk mesajda hangi verinin gönderileceği gösterilir ve onayınız istenir.

API anahtarı yoksa Ayarlar'dan **Demo** modu seçilebilir. Demo cevapları her zaman "DEMO" etiketiyle gösterilir;
bilgisayarınızın analizi değildir.

`.env` dosyasını asla paylaşmayın (`.gitignore` içindedir).

## Mimari

| Katman | Dosya |
| --- | --- |
| Ana süreç, pencere, güvenlik ayarları | `src/main/index.ts` |
| IPC (zod ile doğrulanır) | `src/main/ipc.ts`, `src/shared/ipc.ts` |
| Preload köprüsü (tek erişim yüzeyi) | `src/preload/index.ts` |
| Sistem izleme servisi + halka tampon | `src/main/monitor.ts`, `src/main/ringBuffer.ts` |
| Donanım sensör adaptörü | `src/main/sensors.ts` (systeminformation, MIT; Windows diskleri için yerel `statfs`, NVIDIA için `nvidia-smi`) |
| Windows olay toplama | `src/main/eventCollector.ts`, `src/main/parseEvents.ts` |
| SQLite veritabanı ve depo | `src/main/db.ts`, `src/main/eventStore.ts` |
| Teşhis bağlamı | `src/main/diagnosticContext.ts` |
| Yapay zekâ sağlayıcı adaptörü | `src/main/ai.ts` |
| Ayarlar / dil | `src/main/settings.ts`, `src/renderer/i18n.ts` |
| Arayüz (React) | `src/renderer/` |

### Güvenlik

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`; renderer'a yalnızca `window.companion` içindeki
  sabit, tipli fonksiyonlar açılır. Her IPC çağrısı zod ile doğrulanır.
- Üretimde katı CSP; renderer ağa hiç çıkmaz (yapay zekâ çağrısı ana süreçten yapılır).
- Çalıştırılan tek harici komutlar sabit ve salt okunurdur: Windows olay günlüğünü okuyan PowerShell betiği
  (`Get-WinEvent`; yalnızca doğrulanmış bir zaman değeri ve beyaz listedeki günlük adı alır) ve `nvidia-smi` sorgusu.
  **Yapay zekâ çıktısı hiçbir zaman çalıştırılmaz.**
- Yapay zekâya yalnızca seçili olay, kısa ölçüm özeti ve temel donanım bilgisi gider; kullanıcı yolları, e-posta ve IP benzeri
  metinler maskelenir. Göndermeden önce önizleme görülebilir.
- Uygulamanın kendi hataları hız sınırlı (aynı mesaj 5 dk'da bir, saatte en çok 30) kaydedilir; sonsuz hata döngüsü oluşmaz.

## Windows'a özgü gereksinimler ve sınırlamalar

- Olaylar `Application` ve `System` günlüklerindeki kritik/hata seviyeli kayıtlardan okunur. Uygulama çökmesi, yanıt vermeme
  ve WER kayıtları önem seviyesinden bağımsız olarak ayrıca değerlendirilir. PC Companion'ın kendi kayıtları ayrı kaynakta tutulur.
  `Security` günlüğü okunmaz. Bir günlüğe erişim reddedilirse arayüz bunu gösterir; yönetici izni **otomatik istenmez**.
- İlk açılışta son 7 günün olayları alınır; sonra 15 sn'de bir, kaydedilmiş imleçten itibaren artımlı taranır.
- Ölçüm geçmişi (≈90 sn) yalnızca uygulama **açıkken** tutulur. Uygulama kapalıyken olan olayların ölçümü yoktur
  ve arayüz bunu açıkça belirtir. Çökme algılama gecikmesi (≤15 sn) nedeniyle olay sonrası kısım kısa kalabilir.
- Disk doluluk bilgisi `systeminformation` sürücü bilgisini sağlayamadığında Windows sürücü harfleri için Node'un yerel dosya sistemi API'siyle alınır.
  Dosya sistemi türü bu yedek yöntemde bilinmiyor olarak kalabilir. İşlemci modeli Windows sistem API'sinden yedeklenir.
- CPU sıcaklığı Windows'ta çoğu donanımda standart yöntemlerle okunamaz; okunamazsa "erişilemiyor" gösterilir (0 °C gösterilmez).
  GPU kullanımı/sıcaklığı NVIDIA kartlarda `nvidia-smi` ile okunur; diğer GPU'larda donanım/sürücüye bağlıdır.
- Fan hızı ve anakart sensörleri bu sürümde yoktur.
- `node:sqlite` Node'da hâlâ "experimental" olarak işaretlidir (API değişebilir).
- Sohbet geçmişi, denenen adımlar ve sonuçları SQLite'ta yerel olarak saklanır. Her konuşma için en son 500 mesaj tutulur.
- Kurulum paketi `npm run package:win` ile oluşturulur. Yayın öncesinde code-signing sertifikasıyla imzalanmalıdır;
  mevcut deneysel kurulum dosyası imzasızdır.

## Lisans notları

- `systeminformation` — MIT, `electron` — MIT, `react` — MIT, `zod` — MIT. Dağıtım için ek kısıtlama yoktur.
