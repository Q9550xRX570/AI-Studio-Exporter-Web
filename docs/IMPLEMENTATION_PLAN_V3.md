# Implementation Plan v3 — Tam Sohbet Yakalama (Hibrit + Sanal Kaydırma) ve PDF Motoru Düzeltmeleri

> [!NOTE]
> **Bağımsız Uygulama Kılavuzu (0 Geçmişli Ajan İçin):** Bu belge, önceki konuşma geçmişine erişimi olmayan yeni bir yapay zeka ajanının projeyi tek başına anlayıp tüm düzeltmeleri eksiksiz uygulayabilmesi için **tamamen kendi kendine yeterli** olarak hazırlanmıştır.

---

## 0. Proje Bağlamı ve Kesin Kısıtlar (Yeni Ajan İçin Özet)

- **Depo:** `/home/antigravity/Q9550xRX570/AI-Studio-Exporter` (`https://github.com/Q9550xRX570/AI-Studio-Exporter`, dal: `main`, lisans: GPL-3.0).
- **Teknoloji Yığını:** TypeScript, Preact, Vite 6, Vitest, `pdf-lib`, `@pdf-lib/fontkit`, `fflate`, `marked`.
- **Hedef Tarayıcılar:** Gecko (Firefox Masaüstü & Firefox Android / Fenix — birincil hedef), Chromium (Chrome/Edge/Brave), Safari WebExtension.
- **Doğrulama Komutları (her değişiklik sonrası mutlaka 0 hata ile geçmeli):**
  - `npm run typecheck`
  - `npm test`
  - `npm run build:all`
  - `npm run lint:gecko` (`web-ext lint` — `errors: 0`, uygulama kodunda `0` uyarı; yalnızca `vendor-*.js` uyarıları kabul edilir)
- **Kesin Kurallar:**
  - `innerHTML`, `eval`, uzak CDN/font veya uzaktan kod **KULLANMA**.
  - `scripts/manifest.mjs` içine kullanıcıya sormadan yeni izin (`permissions` / `host_permissions`) **EKLEME**.
  - Mevcut viewer modlarını (Antigravity / AI Studio), IndexedDB kütüphanesini, proje klasörlerini, filigran ayarını (`includeWatermark`) ve 7 export formatını bozma.

---

## 1. Gerçek Dünya Hata Raporu ve Kök Neden Analizi (9 Hata + Diğer Kaydetme Modu)

Gerçek bir 65 turluk (130 mesaj) Google AI Studio sohbetinden alınan PDF çıktısında tespit edilen tüm hataların kod tabanındaki kesin kök nedenleri ve çözüm tasarımları aşağıdadır.

---

### P0-1 — 29. Turda Kesilme (65 Turun 36'sı / %55,4'ü Kayıp)

**Belirti:** Toplam 65 turluk sohbetin yalnızca ilk 29 turu (58 mesaj) yakalanıyor; 42. sayfanın alt %65'i boş ve kesinti tam 29. turun bitiminde gerçekleşiyor.

**Kesin Kök Neden ([`src/content/dom-extractor.ts`](../src/content/dom-extractor.ts#L296-L343)):**
1. Satır 300: `const maxSteps = options.maxScrollSteps ?? 80;` — Sabit 80 kaydırma adımı tavanı! ~750px ekranda `stepPx ≈ 560px` ile toplam yalnızca ~44.800px kaydırıp 29. turda döngüden çıkıyor ve kalan 36 turu hiç okumuyor.
2. Satır 335: `await sleep(90);` — Angular sanal kaydırma (`ms-autoscroll-container`) uzun sohbetlerde yeni turları 90ms içinde DOM'a monte edemeyebiliyor.
3. Satır 330: `scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4` — Lazy render sırasında `scrollHeight` henüz büyümeden erken `break` olabiliyor.
4. Satır 307-311: `stableKey` olarak `textContent.slice(0, 120)` kullanılması, iki aynı kısa kullanıcı mesajını (ör. `"devam et"`) veya lazy-hydrate olan bir turu yanlışlıkla çakıştırabiliyor.

**Çözüm ([`src/content/dom-extractor.ts`](../src/content/dom-extractor.ts)):**
- Sabit `maxScrollSteps = 80` limitini kaldır (güvenlik tavanını `2000` adım + zaman aşımı koruması yap).
- **Turn Rail / Toplam Tur Doğrulaması:** AI Studio'nun sağ kenarındaki turn scrollbar/rail öğesi varsa (veya DOM'daki toplam tur indeks öznitelikleri varsa) beklenen tur sayısını hedef olarak oku.
- **Adaptif Dibe İnme Döngüsü:**
  - Her adımda `stepPx = Math.max(240, Math.floor(scroller.clientHeight * 0.65))` ile kaydır (overlap bırakarak hiçbir turu atlama).
  - Her adımda `requestAnimationFrame` + `140ms` bekle; yeni tur eklendiyse DOM stabilize olana kadar ek `100ms` bekle.
  - Dibe ulaşıldığında (`scrollTop + clientHeight >= scrollHeight - 6`), **ardışık 3 kontrolde** `scrollHeight` artmıyor ve yeni tur eklenmiyorsa döngüyü bitir (tek kontrolde erken çıkma!).
- **Sağlam Tur Kimliği ve Sıralama:**
  - `turnEl` için `id` / `data-turn-id` / `data-index` yoksa DOM sırasını + `offsetTop` / `getBoundingClientRect().top + scroller.scrollTop` tabanlı mutlak Y konumunu kullan; aynı konuma yerleşen lazy-hydrate olmuş turu eski placeholder yerine **güncelle** (çift kayıt oluşturma).
  - Toplanan turları belge sırasına (mutlak Y pozisyonu / orijinal indeks) göre sırala.

---

### P0-2 — "Diğer Kaydetme Modu" (Hibrit Ağ Yakalama) Neden Çalışmıyor ve Nasıl Aktif Edilecek?

**Kullanıcı Sorusu:** *"Ayrıca diğer kaydetme modu asla gelmeyecek mi?"*

**Durum ve Kök Neden ([`src/content/page-bridge.ts`](../src/content/page-bridge.ts) & [`src/content/content.ts`](../src/content/content.ts)):**
Eklentide iki yakalama modu mimari olarak zaten var:
1. **Hibrit Ağ Yakalama (`hybrid-network`):** Sayfa yüklenirken AI Studio'nun Drive / MakerSuite sunucusundan çektiği ham sohbet verisini `page-bridge.ts` (MAIN world) pasif olarak yakalar — sanal kaydırma gerektirmez, **65/65 turu anında, eksiksiz, gerçek zaman damgaları, gerçek token sayıları ve gömülü görselleriyle** verir.
2. **DOM Kaydırma Yedeği (`dom-fallback`):** Ağ yakalaması yoksa DOM'u kaydırarak okur.

**`hybrid-network` modunun gerçek AI Studio'da devreye girmeme nedenleri:**
1. `page-bridge.ts` (satır 63 & 145) **yalnızca `text` tipindeki yanıtlarda `"chunkedPrompt"` anahtarını** arıyor. Güncel AI Studio sohbetleri:
   - `alkalimakersuite-pa.clients6.google.com` üzerinden **konumsal JSON-protobuf dizileri** (`ResolveDriveResource` / `GetPrompt`) ile yükleyebiliyor (bu yanıtlarda `"chunkedPrompt"` anahtar adı string olarak geçmez!).
   - Drive v3 raw medya isteklerini (`googleapis.com/drive/v3/files/...`) `arraybuffer` veya `blob` `responseType` ile çekebiliyor — satır 145 (`!this.responseType || this.responseType === 'text'`) bunları tamamen atlıyor!
2. Sekme eklenti kurulmadan önce açıksa `document_start` aşamasındaki ilk yükleme kaçırılmış oluyor; kullanıcıya yenileme önerisi veya canlı sayfa içi bellek okuma alternatifi sunulmuyor.

**Çözüm ([`src/content/page-bridge.ts`](../src/content/page-bridge.ts), [`src/content/content.ts`](../src/content/content.ts), [`src/ui/popup/PopupApp.tsx`](../src/ui/popup/PopupApp.tsx)):**
- `page-bridge.ts`:
  - `XMLHttpRequest` ve `fetch` sarmalayıcısında `arraybuffer` ve `blob` yanıtlarını da `TextDecoder` ile güvenli şekilde tara (15 MB tavan korunarak).
  - Hem klasik `chunkedPrompt` nesnelerini hem de MakerSuite / Drive `ResolveDriveResource` / `clients6.google.com` konumsal JSON dizi yanıtlarını çözen bir `extractMakerSuiteRpcPayload()` ayrıştırıcısı ekle (iç içe gömülü JSON stringlerini ve XSSI `)]}'` önekini destekleyerek).
  - Canlı sayfa içi **Angular bileşen durumu okuyucusu** (`ng.getComponent` / Angular `__ngContext__` üzerinde salt okunur sohbet/chunk dizisi arama) ekle — böylece kullanıcı sekme yenilemeden bile **Hibrit / Doğrudan Veri Modu** çalışabilsin!
- `PopupApp.tsx`:
  - Hangi yakalama modunun aktif olduğunu net göster (`Hibrit Veri Yakalama` vs `DOM Tarama`) ve ağ verisi henüz yakalanmadıysa tek tıkla **"Tam Veri İçin Sekmeyi Yenile"** ipucu sun.
  - Ayrıca kullanıcı isterse yakalama modunu seçebilsin (`Otomatik: Hibrit → DOM` veya `Zorla DOM Tarama`).

---

### P0-3 — Kod Bloklarında Satır Altı Kırpılması / Descender Clipping (`print → nrint`, `_` Kaybı)

**Belirti:** Gri kod bloklarında `p`, `g`, `y`, `q` harflerinin alt kuyrukları ve `_` alt çizgileri kesiliyor (`print` → `nrint`, `inputs` → `innuts`, `pretrained` → `nretrained`).

**Kesin Kök Neden ([`src/core/exporters/pdf.ts`](../src/core/exporters/pdf.ts#L524-L578)):**
`drawRichParagraph` her satırda ayrı ayrı gri arka plan dikdörtgeni çiziyor:
- Satır `N` metni `baselineY = cursorY - 8.5` konumunda çizilir; descender'lar (`p, g, y, _`) `cursorY - 10.8` düzeyine iner.
- `cursorY` yalnızca `lineHeight = 12` aşağı iner (`cursorY_next = cursorY - 12`).
- Satır `N+1`'in arka plan dikdörtgeni `y = cursorY_next - 12 + 3` ve `height = 13` ile **üst kenarı `cursorY - 8.0` olacak şekilde** çizilir!
- Yani satır `N+1`'in gri arka planı, satır `N`'in `cursorY - 10.8 .. cursorY - 8.0` arasındaki tüm alt kuyruklarının ve alt çizgilerinin **tam üstünü boyar**!

**Çözüm ([`src/core/exporters/pdf.ts`](../src/core/exporters/pdf.ts)):**
- Arka planlı blokları (kod blokları, düşünme blokları, sistem talimatı, rol başlığı) **iki geçişte (two-pass per page slice)** çiz:
  1. Önce mevcut sayfaya sığacak satır grubunu hesapla ve o grubun tamamı için **tek bir bütünleşik arka plan dikdörtgeni** (+ varsa sol kenar çizgisi) ve üst/alt `6pt` iç dolgu çiz.
  2. Sonra o dikdörtgenin **üstüne** tüm metin satırlarını çiz (hiçbir satırın arka planı bir önceki satırın üstünü asla boyayamaz!).
- Kod blokları için tipografi rahatlatması: `size: 8.5`, `lineHeight: 14` (eski: `12`), üst/alt blok dolgusu `6pt`, `baselineY = cursorY - opts.size * 0.92`.

---

### P0-4 — Material Icon Metin Sızıntısı (`language`, `info`) ve Grounding / Kaynak Dökümü

**Belirti:** Web araması kaynaklı cevapların sonunda Google ikon adları (`language`, `info`) ve ham arama sorgusu / grounding footer metinleri PDF gövdesine sızıyor.

**Kesin Kök Neden ([`src/content/dom-extractor.ts`](../src/content/dom-extractor.ts#L128-L141)):**
`uiNoiseSelectors` yalnızca `mat-icon` öğesini siliyor; AI Studio'nun kullandığı `<span class="material-symbols-outlined">language</span>`, `.google-symbols`, `[aria-hidden="true"]` ikon span'larını ve grounding bileşenlerini (`ms-grounding-sources`, `ms-search-entry-point`, `.grounding-sources`, `.search-suggestions`, `.sources-container`) temizlemiyor.

**Çözüm ([`src/content/dom-extractor.ts`](../src/content/dom-extractor.ts)):**
- `uiNoiseSelectors` listesini genişlet:
  - `.material-symbols-outlined`, `.material-symbols-rounded`, `.material-symbols-sharp`, `.material-icons`, `.google-symbols`, `[fonticon]`, `span[aria-hidden="true"]` (yalnızca ikon sınıflı/tek ikon ligatürlü olanlar), `ms-copy-button`, `ms-feedback-buttons`.
  - Grounding UI kirliliği: `ms-search-entry-point`, `.search-entry-point`, `.grounding-attributions`, `ms-grounding-sources`, `.grounding-sources`, `[class*="grounding-chip"]`.
- İsteğe bağlı iyileştirme: Grounding kaynaklarında gerçek `<a href="https://...">` bağlantıları varsa ikon metinlerini (`language`, `info`) atıp temiz bir `**Kaynaklar:**` madde listesine dönüştür; çıplak UI çip gürültüsünü tamamen kaldır.

---

### P0-5 — Çift `MODEL` Bloğu (`Model 7:40 PM`, `Model 8:04 PM` Sızıntısı)

**Belirti:** Bir noktadan sonra her model cevabının üstünde ayrı bir `MODEL` başlığıyla `Model 7:40 PM` gibi ikinci bir boş/başlık kutusu oluşuyor.

**Kesin Kök Neden ([`src/content/dom-extractor.ts`](../src/content/dom-extractor.ts#L195-L274)):**
1. `findTurnElements()` iç içe veya kardeş `[data-turn-role]` / `.chat-turn-container` öğelerini yakalayabiliyor; ayrıca lazy render sırasında önce yalnızca `Model 7:40 PM` başlığı DOM'da olup içerik sonradan geldiğinde `stableKey` değiştiği için aynı tur iki kez ekleniyor.
2. Tur içindeki rol/saat başlık düğümü (`.turn-header`, `.author-label`, `.timestamp`) `htmlNodeToMarkdown` öncesinde temizlenmediği için metnin içine `Model 7:40 PM` olarak sızıyor.

**Çözüm ([`src/content/dom-extractor.ts`](../src/content/dom-extractor.ts)):**
- `findTurnElements()` içinde başka bir seçilmiş tur öğesinin torunu olan iç içe öğeleri ele (`!el.parentElement?.closest(matchedSelector)`).
- Tur başlığındaki zaman damgasını (ör. `7:40 PM`, `19:40`, `Dec 13, 11:03 AM`) `extractTimestampFromTurn(turnEl)` ile `msg.timestamp` alanına taşı ve başlık/rol/zaman etiket düğümlerini (`.turn-role`, `.author-label`, `.turn-timestamp`, `.model-turn-header`) gövde metni çıkarılmadan önce klondan kaldır.
- Yalnızca rol + saat metninden ibaret (`^(model|user|kullanıcı)\s*(\d{1,2}:\d{2}\s*(am|pm)?)?$` ve eklentisiz/düşünmesiz) boş/placeholder turları asla `ConversationMessage` olarak ekleme!
- Çıktı birleştirmede ardışık gelen aynı roldeki boş/başlık-sadece blokları ele.

---

### P0-6 — Blok Elementlerin Yapışması (`...anlatayım:### 1.`) ve PDF'te Ham Markdown (`###`, `**bold**`)

**Belirti:** DOM'dan çekilen `<p>` ve `<h3>` etiketleri satır sonu olmadan yapışıyor (`...anlatayım:### 1. Bu Bir...`); PDF motoru `###`, `####`, `**kalın**`, `*italik*`, `` `satır içi kod` `` ve listeleri işlemeden ham metin olarak basıyor.

**Kesin Kök Neden:**
1. [`src/content/dom-extractor.ts`](../src/content/dom-extractor.ts#L158-L166): `p, div` seçicisi sorgulanmış ama `if (BR) ... else if (H1..H6)` dalları dışında `<p>`, `<ul>`, `<ol>`, `<blockquote>`, `<strong>`, `<em>`, `<code>`, `<table>` için **hiçbir işlem yapılmamış**; başlıkların önüne de `\n\n` eklenmemiş!
2. [`src/core/exporters/pdf.ts`](../src/core/exporters/pdf.ts#L718-L758): Yalnızca ` ``` ` kod bloklarını ayırıp geri kalan tüm Markdown'ı ham düz metin olarak `regularCtx` ile basıyor.

**Çözüm:**
1. **`src/content/dom-extractor.ts` — Gerçek Yapısal DOM → Markdown Dönüştürücü (`domToCleanMarkdown`):**
   - Özyinelemeli (recursive) DOM ağaç yürüyüşü yaz (mutating `clone.textContent` hilesini bırak):
     - `H1..H6` → `\n\n${'#'.repeat(level)} ${children}\n\n`
     - `P` → `\n\n${children}\n\n`
     - `UL` / `OL` → her `LI` için `- ` veya `1. ` önekli satırlar (iç içe girintili)
     - `BLOCKQUOTE` → satır başlarına `> `
     - `STRONG` / `B` → `**${children}**`, `EM` / `I` → `*${children}*`, inline `CODE` → `` `${text}` ``
     - `PRE` → `\n\n\`\`\`${lang}\n${code}\n\`\`\`\n\n`
     - `TABLE` → gerçek GFM Markdown tablo satırları (`| col1 | col2 |`)
     - `HR` → `\n\n---\n\n`
2. **`src/core/exporters/pdf.ts` — `marked.lexer()` Tabanlı Gerçek PDF Markdown Motoru:**
   - Zaten bağımlılıklarda bulunan `marked.lexer(part.text)` ile blokları ayrıştır:
     - **Headings (`h1`..`h6`):** `boldCtx`, hiyerarşik font boyutları (`14pt`, `12.5pt`, `11.5pt`, `10.5pt`), üst/alt boşluk.
     - **Rich Inline Runs (`paragraph`, `list_item`, `blockquote`, `table`):** Tek satır içinde karışık `regularCtx`, `boldCtx`, `monoCtx` (hafif gri kutulu inline code) ve emoji PNG'lerini destekleyen `drawStyledRuns()` motoru!
     - **Listeler (`ul`/`ol`):** Gerçek girinti (`+14pt`), madde işareti / numara.
     - **Alıntılar (`blockquote`):** Sol dikey çizgi + girintili metin.
     - **Tablolar (`table`):** Sütun genişlikli başlık + satır çizgili düzenli PDF tablosu.
     - **Kod blokları (`code`):** P0-3'teki tek blok arka planlı, kırpılmasız çizim.

---

### P0-7 — 1. Sayfa Header Hataları (Kırpık Başlık, Yapışık Model Dizesi, Export Saati)

**Belirti:**
1. `"Gemini 4 Argon'un (Barium-B) Emekliliği"` başlığı `"Gemini 4 Argon'un (Barium-B) E"` olarak kırpık düşüyor.
2. `Model: Gemini 4 Neongemini-4-neonFrontier-level...` — ad, ID ve açıklama birbirine yapışmış.
3. Tarih olarak sohbetin tarihi yerine dışa aktarma anı (`2026-12-15 19:05:08`) basılmış.

**Kesin Kök Neden:**
- [`dom-extractor.ts`](../src/content/dom-extractor.ts#L19-L45): İlk eşleşen kırpık başlık elemanı (veya kısıtlı `input`/başlık) `document.title` veya tam `value`/`title` özniteliği kontrol edilmeden döndürülüyor.
- [`dom-extractor.ts`](../src/content/dom-extractor.ts#L69-L82): `ms-model-selector button` elemanının tüm `.textContent`'i boşluksuz yapıştırılıyor (ad + ID + pazarlama açıklaması!).
- [`pdf.ts`](../src/core/exporters/pdf.ts#L602-L606): Doğrudan `filtered.exportedAt` basılıyor.

**Çözüm:**
1. **Başlık (`extractTitleFromDom`):**
   - Tüm aday kaynakları topla: `input[aria-label*="Prompt name" i].value`, `el.getAttribute('title')`, `el.getAttribute('aria-label')`, `h1`, ve `document.title.replace(/\s*[-|–]\s*Google AI Studio\s*$/i, '')`.
   - `"Google AI Studio"`, `"AI Studio"`, `"Untitled prompt"` gibi jenerik değerleri ele; kalanlardan **en uzun tam dizeyi** seç (böylece görsel olarak 30 karakterde kırpılan bir input/span yerine tam başlık `"Gemini 4 Argon'un (Barium-B) Emekliliği"` her zaman kazanır!).
2. **Model (`extractRunSettingsFromDom` + `normalizeModelLabel`):**
   - `ms-model-selector` içinde önce alt seçicilere bak (`.model-name`, `.title`, `.model-id`, `[data-testid*="model-name"]`).
   - Düz metin gelirse blok/satır sınırlarını koru (`innerText` veya çocuk düğüm bazlı metin toplama); model ID kalıbını (`/(gemini|gemma|learnlm|imagen|veo)-[a-z0-9._-]+/i`) ayır; açıklama metnini **kesinlikle at**; temiz biçimde yalnızca `modelId` (veya `"Display Name (model-id)"`) kaydet.
3. **Tarih (`pdf.ts`):**
   - Sohbetin gerçek tarihi varsa (`filtered.updatedAt || filtered.createdAt || ilk/son mesaj timestamp`) onu **`Sohbet Tarihi`** olarak yaz; gerçek tarih yoksa export anını sohbet tarihiymiş gibi `"Tarih:"` etiketiyle basma (yalnızca `"Dışa Aktarma:"` / `"Exported:"` etiketiyle açıkça ayır).

---

### P0-8 — Ek Görseller (Kullanıcı Ekran Görüntüleri) PDF'e Alınmıyor

**Belirti:** Kullanıcının sohbete eklediği ekran görüntüleri PDF'te görünmüyor.

**Kesin Kök Neden:**
1. [`dom-extractor.ts`](../src/content/dom-extractor.ts#L174-L193): `canvas.toDataURL('image/png')` cross-origin (`lh3.googleusercontent.com`, `drive.google.com`) görsellerde `SecurityError` fırlatıp `null` dönüyor; yalnızca `sourceUrl` kaydediliyor.
2. [`pdf.ts`](../src/core/exporters/pdf.ts#L786-L811): Yalnızca `dataBase64` + (`image/png` veya `image/jpeg`) gömüyor; `sourceUrl` veya `image/webp` görselleri hiç dönüştürülüp gömülmüyor!
3. Lazy-load edilen kullanıcı görselleri sanal kaydırma sırasında `img.complete === false` iken geçilmiş olabiliyor.

**Çözüm:**
1. **`dom-extractor.ts`:**
   - Görsel barındıran turda `img` yüklenmemişse kısa süre (`decode()` / `onload` max `800ms`) bekle.
   - `captureImageToBase64` başarısız olursa (tainted canvas), `blob:` URL'lerini veya same-origin/izinli URL'leri `fetch(img.src, { credentials: 'include' })` → `Blob` → `createImageBitmap` → temiz PNG `dataBase64` olarak dönüştür.
   - `image/webp` ve `image/gif` (ilk kare) görsellerini de PDF uyumlu `image/png` veya `image/jpeg` olarak normalize et.
2. **`pdf.ts`:**
   - `part.dataBase64` MIME tipi `image/webp` ise tarayıcı içi Canvas ile `image/png` baytlarına dönüştürerek `pdf.embedPng()` ile göm.
   - Gömülemeyen Drive-only görsellerde (yalnızca `driveFileId` varsa) kullanıcıya anlaşılır etiket göster.

---

### P0-9 — Emoji Eksikleri (`🇹🇷`, `🫡`, `▶️`)

**Belirti:** `🇹🇷`, `🫡`, `▶️` emojileri PDF'te boş veya bozuk karakter olarak basılıyor.

**Kesin Kök Neden ([`src/core/exporters/pdf.ts`](../src/core/exporters/pdf.ts#L90-L196)):**
1. Windows'taki `Segoe UI Emoji` fontu **ülke bayrağı emojilerini (`🇹🇷`) bilerek çizmez** (ya `TR` harfi çizer ya boş bırakır) ve eski işletim sistemi fontlarında Unicode 14+ emojileri (`🫡` — `U+1FAE1`) eksik olabilir.
2. `▶` (`U+25B6`, varyasyon seçicisi `\uFE0F` olmadan) `isEmojiGrapheme` tarafından yakalanmazsa `LiberationSans` içinde olmadığı için `.notdef` / fallback'e düşer.
3. Canvas rasterizer `nonEmptyPixels >= 6` kontrolünde, fontun çizdiği **boş kutu (`.notdef` tofu)** piksellerini gerçek emoji sanıp PNG olarak PDF'e gömebilir!

**Çözüm ([`src/core/exporters/pdf.ts`](../src/core/exporters/pdf.ts)):**
- **Tofu (`.notdef`) Algılama:** Rasterizer başlangıcında bilinen desteklenmeyen bir kod noktasının (`\uFFFF` / `\u{10FFFD}`) canvas piksel imzasını (hash / piksel toplamı) bir kez ölç; herhangi bir glif veya emoji aynı piksel imzasını verirse `null` dön (asla tofu PNG gömme!).
- **Ülke Bayrakları & Eksik Emojiler İçin Güvenilir Çizim:**
  - `Twemoji Mozilla` / `Noto Color Emoji` sistemde yoksa veya bayrak glifi tek renkli harf / tofu çıktıysa, bölgesel gösterge çiftleri (`[\u{1F1E6}-\u{1F1FF}]{2}`) için tarayıcı bağımsız küçük renkli/temiz bayrak/rozet veya en azından okunur ISO kod rozeti (`[TR]`) çiz — asla boşluk bırakma!
  - `EMOJI_REGEX` kapsamını `U+25B6` (`▶`), `U+25C0` (`◀`), `U+2600–U+27BF` (Dingbats/Misc Symbols) sembollerini de kapsayacak şekilde genişlet.
  - `SYMBOL_FALLBACK_MAP` içine `▶`/`▶️` (`[>]`), `◀`/`◀️` (`[<]`), `🫡` (`[o7]`) ve otomatik Regional Indicator → `[XX]` çözücü ekle (Canvas başarısız olsa bile asla boş/bozuk karakter basılmasın).
  - İsteğe bağlı olarak (boyut bütçesi kontrol edilerek) `pdf.ts` testlerine `🇹🇷`, `🫡`, `▶️` içeren gerçek grapheme + tofu-reddetme birim testleri ekle.

---

## 2. Önerilen Uygulama Sırası (Bağımlılık Sırasıyla)

1. **Faz 1 — `src/content/dom-extractor.ts` (Tam Yakalama & Temiz Markdown):**
   - P0-1 (sınırsız/adaptif sanal kaydırma + tur sıralama)
   - P0-4 (Material Symbols + grounding temizliği)
   - P0-5 (çift `MODEL` / timestamp ayrıştırma)
   - P0-6a (özyinelemeli DOM → temiz Markdown dönüştürücü)
   - P0-7a/b (kırpılmamış başlık + temiz model adı/ID)
   - P0-8a (görsel `fetch`/PNG yakalama)
2. **Faz 2 — `src/content/page-bridge.ts` & `src/content/content.ts` & `src/ui/popup/PopupApp.tsx` (Hibrit Yakalama Aktivasyonu):**
   - P0-2 (`arraybuffer`/`blob`, MakerSuite RPC / Drive v3 ayrıştırıcı, Angular canlı state okuma, Popup'ta yakalama modu durumu + yenileme kılavuzu).
3. **Faz 3 — `src/core/exporters/pdf.ts` (Kusursuz PDF Motoru):**
   - P0-3 (two-pass tek blok arka plan çizimi — descender clipping tamamen biter)
   - P0-6b (`marked.lexer()` tabanlı gerçek Markdown başlık/kalın/italik/kod/liste/tablo çizici)
   - P0-7c (gerçek sohbet tarihi önceliği)
   - P0-8b (`image/webp` → PNG dönüşümü ve görsel gömme)
   - P0-9 (tofu algılamalı emoji rasterizer + bayrak/sembol garantili yedekler)
4. **Faz 4 — Kapsamlı Testler ve Gerçek PDF Görsel Doğrulama:**
   - Yeni birim testleri (`tests/dom-extractor.test.ts`, `tests/pdf-rendering.test.ts`, `tests/page-bridge.test.ts`).
   - 70 turluk sentetik sanal kaydırma testi (70/70 tur doğrulama).
   - Kod bloğu descender (`print`, `inputs`, `pretrained`, `foo_bar_baz`) içeren PDF üretip `pdf.js` / Chrome PDF görüntüleyici ile sayfayı PNG'ye render ederek alt kuyrukların ve `_` çizgilerinin kırpılmadığını görsel olarak kanıtlama!

---

## 3. Doğrulama Planı

### Otomatik Testler
- `npm run typecheck` — 0 hata.
- `npm test`:
  - `tests/dom-extractor.test.ts`: Kırpık vs tam başlık (`"Gemini 4 Argon'un (Barium-B) Emekliliği"`), yapışık model butonundan temiz `Model` ayıklama, `language`/`info` Material Symbols sızıntı testi, `Model 7:40 PM` çift blok engelleme testi, `<p>` + `<h3>` yapışmama testi, 70 turluk sanal kaydırma simülasyonu.
  - `tests/pdf.test.ts`: Two-pass kod bloğu arka plan sırası (arka plan dikdörtgenlerinin metin komutlarından önce geldiğinin PDF akışı doğrulaması), Markdown `###`/`**bold**` ham işaret sızıntısı olmaması, `🇹🇷`/`🫡`/`▶️` grapheme + tofu-reddetme testi, sohbet tarihi önceliği, `includeWatermark` açık/kapalı testleri.
  - `tests/page-bridge.test.ts`: XSSI önekli Drive JSON, `arraybuffer` yanıtı ve konumsal MakerSuite RPC payload yakalama testleri.
- `npm run build:all` — `gecko`, `chromium`, `safari` hatasız derleme.
- `npm run lint:gecko` — `0` hata, `0` notice, uygulama kodunda `0` uyarı.

### Görsel ve Manuel Doğrulama
1. Üretilen test PDF'ini Chrome/Playwright ile açıp kod bloğu sayfasının yüksek çözünürlüklü ekran görüntüsünü alarak `p`, `g`, `y`, `_` karakterlerinin tam göründüğünü kanıtla.
2. Kullanıcının gerçek 65+ turluk AI Studio sohbetinde (Firefox Masaüstü / Fenix) hem **Hibrit Veri Yakalama** hem **DOM Tarama** ile 65/65 turun, kullanıcı ekran görüntülerinin, emojilerin ve tam başlığın çıktığını doğrula.
