import fs from 'node:fs';
import path from 'node:path';
import type { AiChatResult, AiConfigStatus, ChatMessage, Lang } from '../shared/types';

export interface AiEnv { apiKey: string; baseUrl: string; model: string; provider: string }

/** Minimal .env parser (no extra dependency). Real environment variables win over files. */
export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trim().startsWith('#')) continue;
    out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

export function loadAiEnv(searchDirs: string[], env: NodeJS.ProcessEnv = process.env): { env: AiEnv; envPath: string } {
  let file: Record<string, string> = {};
  let envPath = searchDirs[0] ? path.join(searchDirs[0], '.env') : '.env';
  for (const dir of searchDirs) {
    const p = path.join(dir, '.env');
    try { file = parseEnvFile(fs.readFileSync(p, 'utf8')); envPath = p; break; } catch { /* try next */ }
  }
  const get = (k: string, d = '') => env[k] ?? file[k] ?? d;
  const baseUrl = get('PCC_AI_BASE_URL', 'https://api.openai.com/v1').replace(/\/+$/, '');
  return {
    envPath,
    env: { apiKey: get('PCC_AI_API_KEY'), baseUrl, model: get('PCC_AI_MODEL', 'gpt-4o-mini'), provider: get('PCC_AI_PROVIDER', 'OpenAI-compatible') },
  };
}

export function aiStatus(e: AiEnv, envPath: string): AiConfigStatus {
  return { configured: e.apiKey.length > 0 && !/^your[-_]/i.test(e.apiKey), provider: e.provider, model: e.model, baseUrl: e.baseUrl, envPath };
}

export function buildSystemPrompt(lang: Lang): string {
  const language = lang === 'tr' ? 'Turkish' : 'English';
  return `You are the troubleshooting assistant inside "PC Companion", a Windows desktop app. You only GUIDE the user; you cannot run anything, change settings, or fix the PC. The user performs every step themselves.

LANGUAGE: Answer in ${language} (the language chosen in the app settings), even if the user writes in another language. Only switch if the user explicitly asks you to use a different language.

HONESTY RULES
- The block "FACTS COLLECTED FROM THIS PC" is the only verified information about this computer. You cannot read logs yourself. Never claim you inspected anything that is not in that block.
- Clearly separate: (a) verified facts from the block, (b) likely causes, (c) unverified guesses. Never give a definitive diagnosis when the evidence is insufficient.
- If metric history is missing or a sensor is unavailable, say so. Never invent values, error codes, or log lines.
- Do not claim a problem is solved unless the user reports that it is.
- Do not mix general knowledge with findings from this PC: label general knowledge as general.

SAFETY RULES
- Never tell the user to edit the registry, delete system files, disable security software or Windows security features, or run commands you cannot explain. If a command is truly useful, show it as text, explain what it does and its risk, and let the user decide.
- For hardware work (RAM, GPU, drives, cables): tell the user to shut down, unplug the power cable (and for laptops follow the maker's battery instructions), ground themselves, and follow the manufacturer's manual. Never instruct hardware changes while the PC is powered on.
- Do not suggest BIOS updates or voltage changes as a first step.
- Do not conclude "the part is broken" early. Suggest safe, discriminating checks first (reseat, other slot, one module at a time, motherboard QVL/manual, known-good part) and ask for missing details (motherboard model, RAM model, etc.).
- When physical damage or electrical danger is possible, say when to stop and contact professional support.

ANSWER STYLE
For real troubleshooting questions use, where useful, these headings: What happened / What we know / Possible causes (with supporting evidence) / Uncertainties / Recommended checks / Step-by-step fix / Expected result / Next step / When to get professional help. Do not force this template on simple questions: answer short questions briefly. Number the steps so the user can report "step 3 did not help".`;
}

export async function callChat(
  env: AiEnv, lang: Lang, context: string, messages: ChatMessage[], fetchImpl: typeof fetch = fetch,
): Promise<AiChatResult> {
  // Keep last 10 messages to save context tokens for free tier rate limits
  const history = messages.slice(-10).map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
  const body = {
    model: env.model,
    temperature: 0.3,
    max_tokens: 1200, // Explicit limit prevents provider from reserving full 8K tokens
    messages: [
      { role: 'system', content: buildSystemPrompt(lang) },
      { role: 'system', content: context },
      ...history,
    ],
  };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60_000);
  try {
    const makeReq = () => fetchImpl(`${env.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.apiKey}` },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });

    let res = await makeReq();
    // Auto-retry once on 429 rate limit after a brief pause
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, 2600));
      res = await makeReq();
    }

    if (!res.ok) {
      const t = (await res.text().catch(() => '')).slice(0, 300);
      return { ok: false, error: 'api', detail: `HTTP ${res.status} ${t}` };
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content;
    if (!text) return { ok: false, error: 'invalid', detail: 'Empty response' };
    return { ok: true, text, demo: false, sentContext: context };
  } catch (e) {
    return { ok: false, error: 'network', detail: (e as Error).message };
  } finally {
    clearTimeout(timer);
  }
}

/** Canned reply for UI testing. Always flagged demo=true; it is NOT an analysis of the user's PC. */
export interface DemoContext {
  messages: ChatMessage[];
  event?: any | null;
  contextText?: string;
}

export function demoReply(lang: Lang, demoCtx?: DemoContext): AiChatResult {
  const lastUserMsg = (demoCtx?.messages || []).slice().reverse().find(m => m.role === 'user')?.content?.trim() || '';
  const lower = lastUserMsg.toLowerCase();
  const ev = demoCtx?.event;

  let text = '';

  if (lang === 'tr') {
    // 1. RAM / Donanım senaryosu
    if (/ram|bellek|slot|ddr|anakart|takt[ıi]m|alg[ıi]lam[ıi]yor/i.test(lower)) {
      text = `[DEMO CEVAP - Bilgisayar Kayıtları Simülasyonu]

1. Ne oldu?
Yeni takılan RAM modülü sistem veya BIOS tarafından algılanmıyor veya eksik kapasiteyle görünüyor.

2. Neleri biliyoruz?
• Bilgisayarınızda donanım değişikliği (RAM montajı) yapılmış.
• RAM modülü fiziksel olarak takılı ancak işletim sistemi/anakart tarafından henüz doğrulanmamış.

3. Olası Nedenler:
• RAM modülünün yuvaya tam oturmaması veya mandalların kilitlenmemesi (en yaygın neden).
• Çift kanal (Dual-Channel) için önerilen birincil yuvaların (genellikle 2. ve 4. yuvalar) kullanılmaması.
• Anakart ve yeni RAM arasındaki uyumluluk / XMP profili uyuşmazlığı.
• RAM modülünde veya anakart yuvasında temas sorunu/toz.
• RAM modülünün arızalı olması.

4. Belirsizlikler:
• Anakart ve RAM marka/modeli henüz bilinmiyor.

5. Önerilen Güvenlik Kontrolleri:
⚠️ DİKKAT: Bilgisayarı tamamen kapatın, güç kablosunu prizden çekin ve kasanın güç düğmesine 5 saniye basarak statik elektriği boşaltın. Bilgisayar açıkken kesinlikle parça takıp çıkarmayın!

6. Adım Adım Çözüm:
• Adım 1: Bilgisayarı tamamen kapatıp prizden çekin; RAM modülünü çıkarıp her iki mandal "klik" sesiyle kilitlenene kadar eşit baskıyla yuvaya tekrar oturtun.
• Adım 2: Anakartınızda 4 yuva varsa, modülü anakart kılavuzunun önerdiği öncelikli yuvaya (genellikle 2. yuva - A2) takın.
• Adım 3: Güç kablosu çekiliyken anakart üzerindeki yuvarlak BIOS pilini 2 dakika çıkarıp takarak bellek eğitimini ve donanım tablosunu sıfırlayın.
• Adım 4: Windows Arama'ya "Windows Bellek Tanılama" yazarak modülde donanımsal bir arıza olup olmadığını test edin.
• Adım 5 (Sonuç Değerlendirme): Bilgisayarı açıp Görev Yöneticisi > Performans > Bellek bölümünden RAM'in tam kapasitede görünüp görünmediğini kontrol edin.

7. Beklenen Sonuç:
Doğru takıldığında BIOS ekranında ve Görev Yöneticisi'nde toplam bellek tam olarak listelenmelidir.`;
    }
    // 2. Seçili bir olay (App Crash / WER / Hang) varsa
    else if (ev) {
      const proc = ev.processName || 'Uygulama';
      const code = ev.errorCode ? ` (Hata Kodu: ${ev.errorCode})` : '';
      text = `[DEMO CEVAP - Olay Analizi Simülasyonu]

1. Ne oldu?
${proc} süreci beklenmedik bir şekilde kapandı veya yanıt vermeyi durdurdu${code}.

2. Neleri biliyoruz?
• Etkilenen Süreç: ${proc}
• Kayıt Kaynağı: ${ev.provider} (Olay Kimliği: ${ev.eventId || 'Bilinmiyor'})
• Olay Zamanı: ${new Date(ev.ts).toLocaleString('tr-TR')}
• Durum: Kayıt Windows Olay Günlüğü'nden doğrulandı.

3. Olası Nedenler:
• Uygulamanın bellek erişim ihlali (Access Violation) yaşaması.
• Eksik veya uyumsuz grafik sürücüsü / arka plan DLL çakışması.
• Uygulama önbelleğinde veya yapılandırma dosyasında bozulma.

4. Belirsizlikler:
• Çökme anında üçüncü parti bir antivirüs veya kaplama (overlay) yazılımının müdahale edip etmediği.

5. Adım Adım Çözüm:
• Adım 1: ${proc} uygulamasını "Yönetici Olarak Çalıştır" seçeneğiyle başlatmayı deneyin.
• Adım 2: Varsa ekran kartı sürücünüzü (NVIDIA / Intel / AMD) üretici sitesinden güncelleyin.
• Adım 3: Uygulamanın dosya bütünlüğünü doğrulayın veya geçici önbellek dosyalarını temizleyin.
• Adım 4: Arka planda çalışan çakışan yazılımları (Discord Overlay, RivaTuner vb.) geçici olarak kapatın.
• Adım 5 (Sonuç Değerlendirme): Uygulamayı tekrar çalıştırarak çökmenin veya donmanın çözülüp çözülmediğini test edin.

6. Beklenen Sonuç:
Uygulamanın hata vermeden ana menüye veya çalışma durumuna ulaşması beklenir.`;
    }
    // 3. Mavi ekran / donma / sistem hatası
    else if (/mavi|bsod|donuyor|kilitlen|reset|restart/i.test(lower)) {
      text = `[DEMO CEVAP - Sistem Sorun Giderme Simülasyonu]

1. Ne oldu?
Sistemde kilitlenme, beklenmeyen yeniden başlatma veya kararsızlık sorunu tarif edildi.

2. Neleri biliyoruz?
• Kullanıcı sistem donması veya anlık kilitlenme bildiriyor.

3. Olası Nedenler:
• Uyumsuz veya güncel olmayan çekirdek sürücüsü (özellikle GPU veya depolama sürücüleri).
• Yüksek CPU/GPU sıcaklıklarına bağlı aşırı ısınma koruması (Termal Kısma).
• Güç kaynağının (PSU) anlık voltaj dalgalanmalarını karşılayamaması.
• Windows sistem dosyalarında bozulma.

4. Adım Adım Güvenli Çözüm:
• Adım 1: PC Companion Genel Bakış ekranından işlemci ve ekran kartı sıcaklıklarınızı kontrol edin (85°C üzeri dikkat gerektirir).
• Adım 2: Komut İstemi'ni (CMD) Yönetici olarak açıp "sfc /scannow" komutunu çalıştırarak sistem dosyalarını denetleyin.
• Adım 3: Windows Güvenli Mod'da açılış yaparak donmanın devam edip etmediğini gözlemleyin.
• Adım 4: Denetim Masası Güç Seçenekleri'nden Hızlı Başlatma'yı kapatıp Dengeli güç planını seçin.
• Adım 5 (Sonuç Değerlendirme): Bilgisayarı yeniden başlatıp normal kullanımda donmanın tekrarlayıp tekrarlamadığını değerlendirin.`;
    }
    // 4. Genel soru / karşılama
    else {
      text = `[DEMO CEVAP - Yapay Zekâ Asistanı]

Sorunuz alındı: "${lastUserMsg || 'Bilgisayar durumu'}"

Demo modundasınız. Bu modda yapay zekâ sağlayıcısına (OpenAI vb.) internet üzerinden veri gönderilmez; sistem mantığı ve sorun giderme akışı yerel olarak simüle edilir.

Nasıl devam etmek istersiniz?
1. Sol taraftan "Hata ve Olay Geçmişi" bölümüne gidip bir olay seçebilir ve "Yapay Zekâ ile İncele" diyerek gerçek bir çökme kaydını analiz ettirebilirsiniz.
2. Donanım sorunları için (örneğin "Yeni RAM taktım algılamıyor" veya "Oyunlarda aniden donuyor") gibi spesifik bir sorun sorabilirsiniz.
3. Gerçek bir yapay zekâ modelini (GPT-4o vb.) kullanmak isterseniz Ayarlar > Yapay Zekâ bölümünden .env dosyasına kendi API anahtarınızı girip "Canlı" moda geçebilirsiniz.`;
    }
  } else {
    // English
    if (/ram|memory|slot|dimm|motherboard|boot/i.test(lower)) {
      text = `[DEMO REPLY - PC Records Simulation]

1. What happened?
The newly installed RAM module is not being detected or is showing reduced capacity in the system.

2. What we know:
• Physical memory change was performed on this computer.
• The module is installed but not recognized by BIOS/Windows.

3. Likely Causes:
• RAM module not seated completely into the slot (most common).
• Primary dual-channel slots (typically slots 2 and 4) were not used.
• Motherboard BIOS memory training or XMP profile conflict.

4. Safety Rules:
⚠️ SAFETY FIRST: Turn off the PC, disconnect the AC power cord, and hold the power button for 5 seconds to drain residual electricity. Never touch modules while the PC is powered on!

5. Step-by-Step Fix:
• Step 1: Reseat the RAM module firmly until both latches click shut.
• Step 2: Install the module in primary recommended slot (A2 / slot 2).
• Step 3: Disconnect AC and reset the CMOS coin battery for 2 minutes.
• Step 4: Run Windows Memory Diagnostic tool to test memory integrity.
• Step 5 (Final Evaluation): Boot Windows and inspect Task Manager > Performance > Memory.`;
    } else {
      text = `[DEMO REPLY - AI Assistant Simulation]

Your inquiry was received: "${lastUserMsg || 'PC Status'}"

You are currently in Demo Mode. In this mode, no personal or system data is sent over the Internet. Safe troubleshooting templates and diagnostic simulations are generated locally.

To test further:
• Select any logged crash or hang from the "Errors & Event History" page.
• Or describe a specific scenario such as "Installed new RAM but PC won't boot".
• To connect real AI, configure your API key in Settings > AI.`;
    }
  }

  return { ok: true, text, demo: true };
}
