import type { DiagnosticRule, RuleEvaluationContext, RuleMatchResult } from './types';

export const DIAGNOSTIC_RULES: DiagnosticRule[] = [
  // =========================================================================
  // 1. KATEGORI: Beklenmedik Kapanma ve Yeniden Baslama (Unexpected Shutdown)
  // =========================================================================

  // Kural 1A: Kernel-Power 41 + Sifir / Bos Bugcheck (Ani Guc Kaybi / Dugmeden Kapatma)
  {
    id: 'KP41_NO_BUGCHECK',
    category: 'unexpected-shutdown',
    name: {
      tr: 'Kernel-Power 41: Belirtilmemis Ani Guc Kesintisi',
      en: 'Kernel-Power 41: Unspecified Sudden Power Loss',
    },
    description: {
      tr: 'Sistem mavi ekran olusturmadan aniden guc kaybetmis veya kullanici tarafindan zorla kapatilmis.',
      en: 'System lost power abruptly without creating a bugcheck, or was forcibly powered down.',
    },
    match: (ctx: RuleEvaluationContext) => {
      const e = ctx.targetEvent;
      if (e.eventId !== 41 || !/kernel-power/i.test(e.provider)) return false;
      const code = (e.errorCode || '').toLowerCase();
      // BugcheckCode 0 or missing
      return !code || code === 'bugcheckcode 0' || code === '0' || /bugcheckcodes*0/i.test(code);
    },
    evaluate: (ctx: RuleEvaluationContext): RuleMatchResult => {
      return {
        ruleId: 'KP41_NO_BUGCHECK',
        category: 'unexpected-shutdown',
        evidenceStatus: 'insufficient', // Insufficient to claim PSU failure or hardware defect!
        confidence: 'low',
        canProduceDefinitiveDiagnosis: false,
        summary: {
          tr: 'Sistem onceden temiz bir sekilde kapatilmadan guc kaybetti veya kilitlenme sonrasi dugmeye basildi.',
          en: 'System lost power without a clean shutdown, or was powered down via the physical switch.',
        },
        whatHappened: {
          tr: 'Windows, onceki oturumun duzgun kapatilmadigini bildirdi (Kernel-Power Olay Kimligi 41). Hata kaydinda bir Mavi Ekran (Bugcheck) kodu bulunmamaktadir.',
          en: 'Windows logged an ungraceful shutdown (Kernel-Power Event ID 41) with no associated Bugcheck crash code.',
        },
        verifiedFacts: {
          tr: [
            'Olay Kaynagi: Microsoft-Windows-Kernel-Power (Olay Kimligi: 41, Seviye: Kritik)',
            'Hata Kodu: BugcheckCode 0 (Mavi ekran onbellek kaydi olusmadi)',
            'Durum: Sistem aniden kapandi veya guc dugmesine uzun basilarak kapatildi.',
          ],
          en: [
            'Provider: Microsoft-Windows-Kernel-Power (Event ID: 41, Level: Critical)',
            'Error Code: BugcheckCode 0 (No blue screen crash dump was recorded)',
            'State: Machine lost power abruptly or was shut down holding the power button.',
          ],
        },
        likelyCauses: {
          tr: [
            'Elektrik kesintisi veya gevsek priz/guc kablosu temasi.',
            'Sistemin aniden donmasi sonrasinda kullanicinin guc tusuna basili tutarak kapatmasi.',
            'Asiri yuk altinda guc kaynaginin (PSU) anlik voltaj kesintisi yapmasi (kesin kanit degildir).',
          ],
          en: [
            'AC mains power outage or loose power plug.',
            'System freeze causing the user to hold down the physical power button.',
            'Power supply unit (PSU) transient drop under high load (unconfirmed without voltage logs).',
          ],
        },
        uncertainties: {
          tr: [
            'Bugcheck kodu 0 oldugu icin kok nedenin yazilim kilitlenmesi mi, kullanici mudahalesi mi yoksa elektrik kesintisi mi oldugu tek basina kanitlanamaz.',
            'Guc kaynaginin (PSU) arizali oldugu sonucuna kesin olarak varilamaz.',
          ],
          en: [
            'Without a non-zero BugCheck code, it is impossible to determine whether this was a user hard reset or electrical loss.',
            'A faulty power supply cannot be concluded from this event alone.',
          ],
        },
        safeSteps: {
          tr: [
            'Adim 1 (Temel Kontrol): Kasa arkasindaki guc kablosunun ve priz coklusunun sikica oturdugundan emin olun.',
            'Adim 2 (Olay Gecmisi): Kapanma anindan hemen onceki diger sistem ve uygulama loglarini inceleyin.',
            'Adim 3 (Sicaklik Gozlemi): PC Companion Genel Bakis ekranindan CPU ve GPU calisma sicakliklarini kontrol edin.',
            'Adim 4 (Gozlem): Sorunun yalnizca agir oyun/render yukunde mi yoksa bosta mi tekrar ettigini not edin.',
            'Adim 5 (Sonuc Degerlendirme): Sorun tekrarlamazsa anlik bir elektrik dalgalanmasi kabul edilebilir; sik tekrarlarsa uzman donanim testi gerekebilir.',
          ],
          en: [
            'Step 1 (Basic Check): Ensure AC power cable and surge protector are firmly connected.',
            'Step 2 (Event History): Inspect system logs occurring immediately before the shutdown timestamp.',
            'Step 3 (Thermal Check): Monitor CPU and GPU temperatures in the Overview page.',
            'Step 4 (Observation): Note whether the reboot recurs under load or at idle.',
            'Step 5 (Final Evaluation): If isolated, likely a transient power blip; if recurrent, professional PSU/hardware diagnosis is indicated.',
          ],
        },
        knownLimitations: {
          tr: 'Kernel-Power 41 tek basina guc kaynagi donanim arizasini kanitlamaz. Ek donanim voltaj olcumu gereklidir.',
          en: 'Event ID 41 alone does not verify a hardware PSU defect. Multimeter/hardware telemetry is required.',
        },
      };
    },
  },

  // Kural 1B: Kernel-Power 41 + Dogrulanmis Mavi Ekran (BugCheck Kodu Mevcut)
  {
    id: 'KP41_WITH_BUGCHECK',
    category: 'unexpected-shutdown',
    name: {
      tr: 'Kernel-Power 41: Mavi Ekran ile Birlikte Yeniden Baslatma',
      en: 'Kernel-Power 41: Blue Screen Crash and Reboot',
    },
    description: {
      tr: 'Sistem bir cekirdek Mavi Ekran (BSOD) hatasi sonrasinda yeniden baslatildi.',
      en: 'System rebooted following a kernel Blue Screen (BugCheck) crash.',
    },
    match: (ctx: RuleEvaluationContext) => {
      const e = ctx.targetEvent;
      if (e.eventId !== 41 || !/kernel-power/i.test(e.provider)) return false;
      const code = (e.errorCode || '').toLowerCase();
      const hasCode = code && code !== '0' && code !== 'bugcheckcode 0' && !/bugcheckcodes*0/i.test(code);
      const hasCorrelatedBsod = ctx.relatedEvents.some(r => r.eventId === 1001 && /bugcheck|system/i.test(r.provider + r.channel));
      return Boolean(hasCode || hasCorrelatedBsod);
    },
    evaluate: (ctx: RuleEvaluationContext): RuleMatchResult => {
      const code = ctx.targetEvent.errorCode || 'Kayitli BugCheck';
      return {
        ruleId: 'KP41_WITH_BUGCHECK',
        category: 'unexpected-shutdown',
        evidenceStatus: 'sufficient',
        confidence: 'high',
        canProduceDefinitiveDiagnosis: true,
        summary: {
          tr: 'Sistem kritik bir cekirdek hatasi (BSOD) sonrasi guvenlik amaciyla yeniden baslatildi.',
          en: 'System rebooted safely following a critical kernel bugcheck (BSOD).',
        },
        whatHappened: {
          tr: 'Windows Cekirdegi bir sistem kilitlenmesi veya bellek hatasi algiladi ve sistemi korumak icin durdurdu (' + code + ').',
          en: 'Windows kernel detected a fatal crash state and halted the system for integrity (' + code + ').',
        },
        verifiedFacts: {
          tr: [
            'Olay Kaynagi: Microsoft-Windows-Kernel-Power (Olay Kimligi: 41)',
            'Hata Kodu: ' + code,
            'Durum: Cekirdek duzeyinde Mavi Ekran (BugCheck) kaydi dogrulandi.',
          ],
          en: [
            'Source: Microsoft-Windows-Kernel-Power (Event ID: 41)',
            'Error Code: ' + code,
            'Status: Verified kernel crash dump generated.',
          ],
        },
        likelyCauses: {
          tr: [
            'Uyumsuz veya bozulmus bir cekirdek surucusu (ekran karti, depolama veya ag surucusu).',
            'RAM veya depolama aygitinda anlik bellek erisim tutarsizligi.',
            'Bozulmus sistem dosyalari.',
          ],
          en: [
            'Incompatible or corrupted kernel driver (GPU, storage controller, or network driver).',
            'Memory/storage access inconsistency.',
            'Corrupted core system files.',
          ],
        },
        uncertainties: {
          tr: [
            'Minidump dosyasi detayli sembol analizi yapilmadan hangi spesifik .sys surucusunun coktugu kesinlestirilemez.',
          ],
          en: [
            'Specific faulting driver (.sys) requires minidump crash stack symbols to pinpoint definitively.',
          ],
        },
        safeSteps: {
          tr: [
            'Adim 1 (Sistem Onarimi): Komut Istemi\'ni (CMD) Yonetici olarak calistirin ve "sfc /scannow" ile sistem dosyalarini taratin.',
            'Adim 2 (Surucu Kontrolu): Ekran karti ve anakart chipset suruculerinizi uretici resmi sitelerinden guncelleyin.',
            'Adim 3 (Bellek Testi): Windows Arama\'ya "Windows Bellek Tanilama" yazip calistirarak RAM tutarliligini test edin.',
            'Adim 4 (Temiz Onyukleme): msconfig uzerinden ucuncu parti arka plan servislerini gecici olarak devre disi birakin.',
            'Adim 5 (Sonuc Degerlendirme): Normal kullanimda Mavi Ekran hatasinin tekrarlayip tekrarlamadigini gozlemleyin.',
          ],
          en: [
            'Step 1 (System Integrity): Open Command Prompt as Administrator and execute "sfc /scannow".',
            'Step 2 (Driver Updates): Update GPU and motherboard chipset drivers directly from manufacturer websites.',
            'Step 3 (Memory Test): Run the built-in Windows Memory Diagnostic tool.',
            'Step 4 (Clean Boot): Temporarily disable non-Microsoft startup services via msconfig.',
            'Step 5 (Final Evaluation): Observe system stability during routine workflow.',
          ],
        },
        knownLimitations: {
          tr: 'Mavi ekran analizi minidump dosyasindaki yigin izine (stack trace) baglidir.',
          en: 'Definitive driver blame requires memory dump stack trace symbol inspection.',
        },
      };
    },
  },

  // =========================================================================
  // 2. KATEGORI: WHEA-Logger Donanim Hatalari (Hardware WHEA)
  // =========================================================================

  {
    id: 'WHEA_CPU_MCE',
    category: 'hardware-whea',
    name: {
      tr: 'WHEA-Logger: Islemci Donanim Hatasi (MCE)',
      en: 'WHEA-Logger: Processor Core Hardware Error (MCE)',
    },
    description: {
      tr: 'Windows Donanim Hatasi Mimarisi (WHEA), islemci cekirdeginde donanimsal bir hata tespit etti.',
      en: 'Windows Hardware Error Architecture recorded a physical processor core error.',
    },
    match: (ctx: RuleEvaluationContext) => {
      const e = ctx.targetEvent;
      return /whea-logger/i.test(e.provider) && (e.eventId === 18 || e.eventId === 19);
    },
    evaluate: (ctx: RuleEvaluationContext): RuleMatchResult => {
      return {
        ruleId: 'WHEA_CPU_MCE',
        category: 'hardware-whea',
        evidenceStatus: 'sufficient',
        confidence: 'high',
        canProduceDefinitiveDiagnosis: true,
        summary: {
          tr: 'Islemci (CPU) cekirdeginde donanimsal kural hatasi (Machine Check Exception) kaydedildi.',
          en: 'Hardware Machine Check Exception detected within processor core logic.',
        },
        whatHappened: {
          tr: 'Islemci donanimi dahili bir veri yolu veya onbellek tutarsizligi yasadi ve durumu WHEA kaydi olarak raporladi (Olay Kimligi: ' + ctx.targetEvent.eventId + ').',
          en: 'Processor hardware experienced an internal bus/cache transaction failure and reported a WHEA record (Event ID: ' + ctx.targetEvent.eventId + ').',
        },
        verifiedFacts: {
          tr: [
            'Olay Kaynagi: Microsoft-Windows-WHEA-Logger',
            'Olay Kimligi: ' + ctx.targetEvent.eventId + ' (Islemci Cekirdek Hatasi)',
            'Seviye: ' + ctx.targetEvent.level,
          ],
          en: [
            'Source: Microsoft-Windows-WHEA-Logger',
            'Event ID: ' + ctx.targetEvent.eventId + ' (Processor Core Error)',
            'Severity: ' + ctx.targetEvent.level,
          ],
        },
        likelyCauses: {
          tr: [
            'Asiri isinma veya termal kisma sinirlarinin asilmasi.',
            'BIOS\'ta aktif hiz asirtma (Overclock), PBO veya agresif voltaj dusurme (Undervolt) ayarlari.',
            'Anakart BIOS surumunun islemci mikro kod guncellemelerini icermemesi.',
          ],
          en: [
            'Thermal throttling or excessive core temperatures.',
            'Unstable Overclocking, PBO, or aggressive undervolting profiles.',
            'Outdated motherboard BIOS lacking core microcode patches.',
          ],
        },
        uncertainties: {
          tr: [
            'Islemcinin kalici olarak hasar gordugu hemen soylenemez; vakalarin buyuk kismi yetersiz voltaj/isi veya BIOS mikrokodu ile ilgilidir.',
          ],
          en: [
            'Permanent silicon degradation cannot be asserted without eliminating voltage/thermal instability first.',
          ],
        },
        safeSteps: {
          tr: [
            'Adim 1 (Sicaklik Denetimi): PC Companion Genel Bakis uzerinden yuk altindaki CPU sicakliklarinizi kontrol edin (85-90C uzeri risklidir).',
            'Adim 2 (Varsayilan Ayarlar): BIOS ayarlarina girip Overclock, PBO veya Curve Optimizer ayarlarini varsayilana getirin.',
            'Adim 3 (BIOS Guncellemesi): Anakart uretici sitesinden islemci uyumlulugu ve mikrokod guncellemelerini iceren en son kararli BIOS surumunu yukleyin.',
            'Adim 4 (Gozlem): Sistemi stres testi veya gunluk kullanimda test edin.',
            'Adim 5 (Sonuc Degerlendirme): Hata tekrarlarsa islemci veya anakart yetkili teknik servisine basvurun.',
          ],
          en: [
            'Step 1 (Thermal Check): Monitor CPU temperatures under load via the Overview page (values over 85-90C indicate thermal stress).',
            'Step 2 (Default Clocks): Reset any CPU Overclocking, PBO, or undervolt offsets to standard factory profiles in BIOS.',
            'Step 3 (BIOS Stability): Check for motherboard BIOS updates containing vendor microcode stability fixes.',
            'Step 4 (Stress Testing): Observe whether WHEA records cease during sustained operation.',
            'Step 5 (Final Evaluation): If WHEA errors persist under stock defaults, escalate to certified hardware RMA support.',
          ],
        },
        knownLimitations: {
          tr: 'WHEA-Logger 18/19 islemci kaynakli olsa da dengesiz anakart VRM guc beslemesi de tetikleyebilir.',
          en: 'Processor-reported WHEA may stem from unstable motherboard VRM voltage delivery.',
        },
      };
    },
  },

  // =========================================================================
  // 3. KATEGORI: Ekran Surucusu Sifirlanmasi (Display TDR / GPU Reset)
  // =========================================================================

  {
    id: 'GPU_TDR_RESET',
    category: 'display-gpu-reset',
    name: {
      tr: 'Display 4101: Ekran Surucusu Yanit Vermeyi Durdurdu (TDR)',
      en: 'Display 4101: Display Driver Stopped Responding and Recovered (TDR)',
    },
    description: {
      tr: 'Grafik karti surucusu zamaninda yanit vermedi ve Windows tarafindan yeniden baslatildi (Timeout Detection & Recovery).',
      en: 'Graphics driver failed to respond within timeout window and was reset by Windows TDR.',
    },
    match: (ctx: RuleEvaluationContext) => {
      const e = ctx.targetEvent;
      return (e.eventId === 4101 && /display/i.test(e.provider)) ||
        (/nvlddmkm|amdkmdag|atikmpag/i.test(e.provider) && (e.level === 'warning' || e.level === 'error'));
    },
    evaluate: (ctx: RuleEvaluationContext): RuleMatchResult => {
      return {
        ruleId: 'GPU_TDR_RESET',
        category: 'display-gpu-reset',
        evidenceStatus: 'sufficient',
        confidence: 'high',
        canProduceDefinitiveDiagnosis: true,
        summary: {
          tr: 'Ekran karti surucusu anlik olarak kilitlendi ve Windows goruntuyu kurtarmak icin surucuyu sifirladi.',
          en: 'Graphics driver hung momentarily; Windows recovered the display subsystem via TDR.',
        },
        whatHappened: {
          tr: 'Windows, grafik islemcisinin (GPU) 2 saniye icinde yanit vermedigini algiladi ve sistemi mavi ekrandan korumak amaciyla ekran surucusunu basariyla yeniden baslatti.',
          en: 'Windows detected that the GPU was unresponsive for over 2 seconds and reset the driver to avoid a full system crash.',
        },
        verifiedFacts: {
          tr: [
            'Olay Kaynagi: ' + ctx.targetEvent.provider,
            'Olay Kimligi: ' + (ctx.targetEvent.eventId ?? 'Belirtilmemis'),
            'Durum: Windows TDR mekanizmasi devreye girdi.',
          ],
          en: [
            'Provider: ' + ctx.targetEvent.provider,
            'Event ID: ' + (ctx.targetEvent.eventId ?? 'Unspecified'),
            'Status: Windows TDR watchdog mechanism was triggered.',
          ],
        },
        likelyCauses: {
          tr: [
            'Guncel olmayan veya bozulmus ekran karti surucusu (NVIDIA / AMD / Intel).',
            'Arka plandaki kaplama (Overlay) yazilimlari (Discord, GeForce Experience, RivaTuner).',
            'Oyun veya agir grafik yukunde anlik GPU bellek/saat hizi kararsizligi veya asiri isinma.',
          ],
          en: [
            'Outdated or corrupted graphics driver files.',
            'Background overlay software conflicts (Discord, RivaTuner, GeForce Experience).',
            'GPU thermal throttling or transient memory clock instability under high shader load.',
          ],
        },
        uncertainties: {
          tr: [
            'Surucunun yazilimsal mi coktugu yoksa GPU donaniminin fiziksel olarak mi kilitlendigi tek kayitla kesinlesemez.',
          ],
          en: [
            'Whether the hang stems from software driver state vs. hardware GPU ASIC cannot be isolated from a single event.',
          ],
        },
        safeSteps: {
          tr: [
            'Adim 1 (Temiz Surucu Kurulumu): Ekran karti surucunuzu (NVIDIA/AMD/Intel) uretici sitesinden indirip "Temiz Kurulum" secenegiyle guncelleyin.',
            'Adim 2 (Kaplamalari Kapatma): Discord Overlay, MSI Afterburner veya ucuncu parti kayit yazilimlarini gecici olarak kapatin.',
            'Adim 3 (Donanim Ivmesini Kapatma): Tarayicinizda (Chrome, Opera, Edge) "Donanim hizlandirmayi kullan" secenegini kapatip test edin.',
            'Adim 4 (GPU Sicaklik Kontrolu): Agir yuk altinda ekran karti sicakliklarinizin 85C altinda kaldigindan emin olun.',
            'Adim 5 (Sonuc Degerlendirme): Oyun veya uygulamayi calistirarak anlik ekran kararmasinin giderildigini teyit edin.',
          ],
          en: [
            'Step 1 (Clean Driver Installation): Download latest certified GPU driver and select "Clean Installation".',
            'Step 2 (Disable Overlays): Turn off Discord, RivaTuner, and screen recording overlays.',
            'Step 3 (Browser Hardware Acceleration): Toggle off hardware acceleration in browser settings as an isolation test.',
            'Step 4 (Thermal Check): Verify GPU junction/hotspot temperatures remain below 85C under stress.',
            'Step 5 (Final Evaluation): Verify display driver stability during heavy 3D workloads.',
          ],
        },
        knownLimitations: {
          tr: 'TDR tek basina GPU\'nun arizali oldugunu gostermez. Vakalarin %90\'i surucu veya arka plan yazilim cakismasidir.',
          en: 'TDR does not imply damaged GPU hardware; majority of incidents resolve via clean driver reinstalls.',
        },
      };
    },
  },

  // =========================================================================
  // 4. KATEGORI: Disk ve Depolama Hatalari (Disk & Storage)
  // =========================================================================

  {
    id: 'DISK_BAD_BLOCK_IO',
    category: 'disk-storage',
    name: {
      tr: 'Disk: Fiziksel Bozuk Blok veya G/C Zaman Asimi',
      en: 'Disk: Bad Block or Controller I/O Timeout',
    },
    description: {
      tr: 'Disk surucusunde veya denetleyicide fiziksel okuma/yazma hatasi veya gecikme algilandi.',
      en: 'Physical sector read/write failure or controller timeout detected on storage drive.',
    },
    match: (ctx: RuleEvaluationContext) => {
      const e = ctx.targetEvent;
      return (/disk$/i.test(e.provider) && (e.eventId === 7 || e.eventId === 11 || e.eventId === 15)) ||
             (/ntfs$/i.test(e.provider) && (e.eventId === 55 || e.eventId === 98));
    },
    evaluate: (ctx: RuleEvaluationContext): RuleMatchResult => {
      const isBadBlock = ctx.targetEvent.eventId === 7;
      return {
        ruleId: 'DISK_BAD_BLOCK_IO',
        category: 'disk-storage',
        evidenceStatus: 'sufficient',
        confidence: 'high',
        canProduceDefinitiveDiagnosis: true,
        summary: {
          tr: isBadBlock
            ? 'Depolama aygitinda fiziksel bozuk sektor (Bad Block) tespit edildi. Veri kaybi riski bulunmaktadir.'
            : 'Depolama denetleyicisinde veya dosya sisteminde okuma/yazma hatasi algilandi.',
          en: isBadBlock
            ? 'Physical bad sector detected on storage drive. Data loss risk is present.'
            : 'Storage controller timeout or filesystem corruption detected.',
        },
        whatHappened: {
          tr: 'Windows depolama surucusu aygita veri yazarken veya okurken donanim seviyesinde hata ile karsilasti (Olay Kimligi: ' + ctx.targetEvent.eventId + ').',
          en: 'Storage stack encountered a physical or filesystem block I/O failure (Event ID: ' + ctx.targetEvent.eventId + ').',
        },
        verifiedFacts: {
          tr: [
            'Olay Kaynagi: ' + ctx.targetEvent.provider,
            'Olay Kimligi: ' + ctx.targetEvent.eventId,
            'Seviye: ' + ctx.targetEvent.level,
            'Mesaj: ' + ctx.targetEvent.message.slice(0, 150),
          ],
          en: [
            'Source: ' + ctx.targetEvent.provider,
            'Event ID: ' + ctx.targetEvent.eventId,
            'Severity: ' + ctx.targetEvent.level,
            'Message: ' + ctx.targetEvent.message.slice(0, 150),
          ],
        },
        likelyCauses: {
          tr: [
            'SSD veya HDD uzerindeki yipranmis/arizalanmis flash veya manyetik sektorler.',
            'Gevsek SATA veya NVMe yuva baglantisi (cihaz kapaliyken kontrol edilmeli).',
            'Ani elektrik kesintisi sonrasi NTFS dosya sistemi tablosunun bozulmasi.',
          ],
          en: [
            'Degraded flash NAND blocks or physical drive platter sectors.',
            'Intermittent SATA/NVMe slot connection (verify with power disconnected).',
            'Filesystem table corruption resulting from abrupt power cut.',
          ],
        },
        uncertainties: {
          tr: [
            'SMART saglik verileri olmadan surucunun kalan omru ve arizanin mantiksal mi kalici mi oldugu tek logla bilinemez.',
          ],
          en: [
            'SMART attributes are required to assess total drive health and wear percentage.',
          ],
        },
        safeSteps: {
          tr: [
            'Adim 1 (Acil Yedekleme): Kritik verilerinizi (belgeler, fotograflar) derhal guvenli baska bir diske veya buluta yedekleyin!',
            'Adim 2 (Salt Okunur Denetim): Komut Istemi\'ni Yonetici olarak acip "chkdsk C:" komutuyla dosya sistemini salt okunur olarak taratin.',
            'Adim 3 (SMART Kontrolu): Ureticinin resmi disk saglik araciyla (Samsung Magician, Kingston SSD Manager vb.) disk sagligini test edin.',
            'Adim 4 (Baglanti Kontrolu): Bilgisayari KAPATIP FISINI CEKTIKTEN sonra depolama kablosunu veya NVMe yuvasini kontrol edin.',
            'Adim 5 (Sonuc Degerlendirme): Bozuk sektor sayisi artiyorsa disk degisimi planlayin.',
          ],
          en: [
            'Step 1 (Urgent Backup): Back up all mission-critical personal files immediately to secondary storage.',
            'Step 2 (Read-Only Scan): Run "chkdsk C:" in read-only mode from Administrator Command Prompt.',
            'Step 3 (Vendor Health Scan): Inspect SMART status using drive manufacturer utilities (Samsung Magician, etc.).',
            'Step 4 (Connection Check): With machine POWERED OFF and UNPLUGGED, inspect drive cable and slot seating.',
            'Step 5 (Final Evaluation): If bad sectors or reallocated counts increase, replace the storage unit.',
          ],
        },
        knownLimitations: {
          tr: 'chkdsk onarimlari fiziksel donanim hasarlarini tamir edemez, yalnizca mantiksal dosya tablolarini duzeltir.',
          en: 'chkdsk addresses filesystem metadata; it cannot physically repair damaged flash/magnetic media.',
        },
      };
    },
  },

  // =========================================================================
  // 5. KATEGORI: Uygulama ve Oyun Cokmeleri (App Crash & Hang)
  // =========================================================================

  {
    id: 'APP_CRASH_ACCESS_VIOLATION',
    category: 'app-crash-hang',
    name: {
      tr: 'Application Error 1000: Bellek Erisim Ihlali (0xC0000005)',
      en: 'Application Error 1000: Access Violation (0xC0000005)',
    },
    description: {
      tr: 'Bir uygulama gecersiz veya yetkisiz bir bellek adresine erismeye calistigi icin Windows tarafindan sonlandirildi.',
      en: 'An application attempted to access an invalid memory address and was terminated by Windows.',
    },
    match: (ctx: RuleEvaluationContext) => {
      const e = ctx.targetEvent;
      if (e.channel !== 'Application' || e.eventId !== 1000) return false;
      const code = (e.errorCode || '').toLowerCase();
      return code.includes('c0000005') || code.includes('0xc0000005');
    },
    evaluate: (ctx: RuleEvaluationContext): RuleMatchResult => {
      const proc = ctx.targetEvent.processName || 'Uygulama';
      return {
        ruleId: 'APP_CRASH_ACCESS_VIOLATION',
        category: 'app-crash-hang',
        evidenceStatus: 'sufficient',
        confidence: 'high',
        canProduceDefinitiveDiagnosis: true,
        summary: {
          tr: proc + ' uygulamasi bellek erisim ihlali (Access Violation 0xC0000005) nedeniyle kapandi.',
          en: proc + ' crashed due to a memory access violation (0xC0000005).',
        },
        whatHappened: {
          tr: proc + ' sureci, kendisine ait olmayan veya serbest birakilmis bir bellek adresine okuma/yazma girisiminde bulundu ve isletim sistemi tarafindan kapatildi.',
          en: proc + ' process attempted to reference unallocated or protected memory and was terminated by Windows.',
        },
        verifiedFacts: {
          tr: [
            'Etkilenen Surec: ' + proc,
            'Olay Kaynagi: Application Error (Olay Kimligi: 1000)',
            'Hata Kodu: 0xC0000005 (STATUS_ACCESS_VIOLATION)',
          ],
          en: [
            'Faulting Process: ' + proc,
            'Provider: Application Error (Event ID: 1000)',
            'Exception Code: 0xC0000005 (STATUS_ACCESS_VIOLATION)',
          ],
        },
        likelyCauses: {
          tr: [
            'Uygulama icerisindeki yazilimsal kod hatasi (gecersiz isaretci / null pointer).',
            'Eksik veya uyumsuz DLL kutuphaneleri (Visual C++ Redistributable veya DirectX).',
            'Ucuncu parti antivirüs veya ekran kaplama (overlay) yazilimlarinin surece DLL enjekte etmesi.',
          ],
          en: [
            'Internal software pointer bug (null pointer dereference).',
            'Corrupted or conflicting DLL runtime libraries (Visual C++ / DirectX).',
            'Third-party overlay or anti-virus hooks injecting into process address space.',
          ],
        },
        uncertainties: {
          tr: [
            '0xC0000005 hatasi siklikla fiziksel RAM arizasi zannedilir; ancak vakalarin buyuk cogunlugunda RAM saglamdir ve sorun yazilimsal bellek yonetimidir.',
            'Yalnizca bu kayda dayanarak RAM veya donanim degisimi yapilmamalidir.',
          ],
          en: [
            'Access violation is commonly misdiagnosed as physical RAM failure; in majority of cases RAM hardware is intact and bug is purely software.',
            'Do not replace hardware components based on this event alone.',
          ],
        },
        safeSteps: {
          tr: [
            'Adim 1 (Yonetici Calistirma): ' + proc + ' uygulamasini sag tiklayip "Yonetici Olarak Calistir" secenegiyle test edin.',
            'Adim 2 (Dosya Butunlugu): Varsa uygulamanin baslaticisindan (Steam, Epic, resmi yukleyici) dosya butunlugunu dogrulayin.',
            'Adim 3 (C++ Paketleri): Microsoft Visual C++ 2015-2022 Yeniden Dagitilabilir (x64 ve x86) paketlerini resmi Microsoft sitesinden onarin.',
            'Adim 4 (Kaplama Yazilimlari): Discord Overlay, RivaTuner, MSI Afterburner gibi surece baglanan araclari kapatin.',
            'Adim 5 (Sonuc Degerlendirme): Uygulamayi acip cokmenin tekrarlayip tekrarlamadigini test edin.',
          ],
          en: [
            'Step 1 (Permissions): Right-click ' + proc + ' and select "Run as Administrator".',
            'Step 2 (File Verification): Verify game/app files through client launcher (Steam, Epic, vendor installer).',
            'Step 3 (C++ Runtime Repair): Repair Microsoft Visual C++ 2015-2022 Redistributable packages.',
            'Step 4 (Disable Injections): Turn off Discord overlay, RivaTuner, and third-party process hooks.',
            'Step 5 (Final Evaluation): Relaunch the application and confirm crash resolution.',
          ],
        },
        knownLimitations: {
          tr: '0xC0000005 tek basina RAM arizasini kanitlamaz. Donanim suclanmadan once yazilim izolasyonu tamamlanmalidir.',
          en: '0xC0000005 does not establish physical RAM defect without memory diagnostics confirming hardware faults.',
        },
      };
    },
  },

  // Kural 5B: Application Hang 1002 (Uygulama Yanit Vermiyor / Kilitlendi)
  {
    id: 'APP_HANG_1002',
    category: 'app-crash-hang',
    name: {
      tr: 'Application Hang 1002: Uygulama Yanit Vermeyi Durdurdu',
      en: 'Application Hang 1002: Process Stopped Responding',
    },
    description: {
      tr: 'Uygulama arayuzu kilitlendi ve Windows mesaj dongusune yanit vermedi.',
      en: 'Application thread deadlocked or failed to service message pump in timeout window.',
    },
    match: (ctx: RuleEvaluationContext) => {
      const e = ctx.targetEvent;
      return e.channel === 'Application' && e.eventId === 1002;
    },
    evaluate: (ctx: RuleEvaluationContext): RuleMatchResult => {
      const proc = ctx.targetEvent.processName || 'Uygulama';
      return {
        ruleId: 'APP_HANG_1002',
        category: 'app-crash-hang',
        evidenceStatus: 'sufficient',
        confidence: 'high',
        canProduceDefinitiveDiagnosis: true,
        summary: {
          tr: proc + ' sureci yanit vermeyi durdurdu ve Windows tarafindan askiya alindi.',
          en: proc + ' stopped responding and was terminated by Windows hang manager.',
        },
        whatHappened: {
          tr: proc + ' ana is parcacigi (UI thread) uzun sure yanit vermedi (deadlock, yogun disk G/C veya ag beklemesi) ve kullanici tarafindan kapatildi.',
          en: proc + ' UI thread stalled waiting on I/O or deadlock, prompting hang termination.',
        },
        verifiedFacts: {
          tr: [
            'Etkilenen Surec: ' + proc,
            'Olay Kaynagi: Application Hang (Olay Kimligi: 1002)',
            'Seviye: ' + ctx.targetEvent.level,
          ],
          en: [
            'Faulting Process: ' + proc,
            'Provider: Application Hang (Event ID: 1002)',
            'Severity: ' + ctx.targetEvent.level,
          ],
        },
        likelyCauses: {
          tr: [
            'Uygulamanin arka planda yavas bir depolama aygitini veya ag kaynagini beklemesi.',
            'Yazilimsal is parcacigi kilitlenmesi (Deadlock / Infinite loop).',
            'Antivirus veya guvenlik tarayicisinin uygulamanin dosyalarini gecici kilitlemesi.',
          ],
          en: [
            'Application waiting on slow storage I/O or remote network socket.',
            'Internal multithreading deadlock.',
            'Security suite actively locking files opened by the application.',
          ],
        },
        uncertainties: {
          tr: [
            'Kilitlenmenin diskin mi yavasligindan yoksa uygulamanin kodundan mi kaynaklandigi disk olcumleriyle netlesir.',
          ],
          en: [
            'Isolation between disk queue backlog vs. application logic requires correlation with disk latency metrics.',
          ],
        },
        safeSteps: {
          tr: [
            'Adim 1 (Disk ve CPU Kontrolu): Donma aninda PC Companion Genel Bakis uzerinden CPU ve Disk kullanimi yuzdelerini gozlemleyin.',
            'Adim 2 (Onbellek Temizligi): Uygulamanin gecici onbellek klasorunu temizleyin veya sifirlayin.',
            'Adim 3 (Arka Plan Servisleri): Guvenlik yaziliminda uygulamanin calistigi dizini guvenilir olarak tanimlamayi deneyin.',
            'Adim 4 (Guncelleme): Uygulamanin en son yayinlanan surumune guncelleme yapin.',
            'Adim 5 (Sonuc Degerlendirme): Kilitlenmenin ortadan kalktigini test edin.',
          ],
          en: [
            'Step 1 (Resource Check): Observe CPU and Disk utilization in Overview page during freeze.',
            'Step 2 (Cache Reset): Purge temporary cache directory for the affected application.',
            'Step 3 (Antivirus Exclusion): Temporarily configure exclusion for application binary in security suite.',
            'Step 4 (Software Patch): Update the application to latest available maintenance release.',
            'Step 5 (Final Evaluation): Verify that interface responsiveness is restored.',
          ],
        },
        knownLimitations: {
          tr: 'Uygulama kilitlenmesi tek basina donanim arizasini isaret etmez.',
          en: 'Application hangs are predominantly software-layer sync timeouts.',
        },
      };
    },
  },
];
