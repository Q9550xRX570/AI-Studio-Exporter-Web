# AI Studio Exporter (Libre · GPL-3.0)

Google AI Studio sohbetlerini **hiçbir "Pro" / ücretli kısıtlama, hesap/OAuth zorunluluğu veya telemetri olmadan** tamamen yerel ve açık kaynaklı olarak dışa aktaran ve görüntüleyen çoklu tarayıcı eklentisi.

**Birincil Hedef:** Gecko (**Firefox Masaüstü**) & Gecko Fenix (**Firefox Android**)  
**Diğer Hedefler:** Chromium (**Chrome, Edge, Brave, Opera, Vivaldi**) & **Safari** (WebExtension hazır paket)

---

## Özellikler

- **%100 Ücretsiz & Açık Kaynak (GPL-3.0):** Hiçbir özellik ücretli duvar arkasında değildir; dış sunucu veya CDN kullanılmaz.
- **Hibrit Veri Çıkarma (`aistudio.google.com`):**
  - Sayfa bağlamında pasif ağ gözlemcisi (`page-bridge.ts`) ile tam sohbet (`chunkedPrompt`), düşünme blokları, model ayarları ve sistem talimatı yakalama.
  - Sanal kaydırma destekli DOM yedeği (`dom-extractor.ts`) ile eklenti sonradan kurulsa bile eksiksiz okuma.
- **7 Uyumlu Dışa Aktarma Formatı:**
  - **`.pdf` (Çift Mod):** Varsayılan olarak `pdf-lib` + yerel gömülü **Liberation Sans/Mono** Türkçe TTF fontlarıyla Fenix Android'de bile tek dokunuşla inen aranabilir gerçek PDF + masaüstünde opsiyonel tarayıcı **Yazdır -> PDF** modu.
  - **`.html` (Kendi Kendine Yeten):** Çevrimdışı çalışan, **Arayüzlü ↔ Yazılı** geçişli, 4 temalı, arama destekli ve eklentiye tekrar sürüklendiğinde %100 kayıpsız geri yüklenen tek HTML dosyası.
  - **`.md`:** Standart Markdown (`<details>`) ve **Obsidian** modu (YAML frontmatter + `> [!thought]-` callout).
  - **`.txt`:** Sade düz metin.
  - **`.json`:** Temiz normalize şema.
  - **Resmi AI Studio Formatı (uzantısız):** Google Drive -> `Google AI Studio` klasörüne birebir uyumlu `runSettings` + `systemInstruction` + `chunkedPrompt.chunks` ham şema.
  - **`.zip`:** Seçili formatlar + `attachments/` klasöründe ayrıştırılmış medya dosyaları + resmi uzantısız yedek.
- **Evrensel Dosya Görüntüleyici & Dönüştürücü (Popup + Tam Ekran Stüdyo):**
  - Google Drive'dan indirilen **uzantısız resmi AI Studio dosyalarını**, `.json`, `.html`, `.md`, `.txt` ve `.zip` dosyalarını içerik imzasından otomatik tanır (Android/Fenix dosya seçicisiyle uyumlu).
  - Tek tıkla **Arayüzlü (Zengin Sohbet UI)** ve **Yazılı (Ham Resmi JSON / Normalize JSON / Markdown / TXT / Ham Dosya)** görünüm arasında geçiş.
  - Arama, rol filtresi, **kısmi mesaj seçimi** ve 5 ayrı içerik anahtarı (Düşünme, Sistem Talimatı, Model Parametreleri, Token/Zaman, Ekler) ile başka formatlara dönüştürme.
- **4 Tema (2 Tasarım Dili × 2 Renk Modu) & TR/EN Dil Desteği:**
  - **Google AI Studio** (Karanlık / Aydınlık)
  - **Google Antigravity** (Karanlık / Aydınlık)

---

## İndirme (GitHub Actions & Releases)

Her commit ile **GitHub Actions** otomatik olarak testleri, `web-ext lint` doğrulamasını ve tüm tarayıcı paketlerini üretir:
- `ai-studio-exporter-gecko-fenix.xpi` — Firefox Masaüstü & Firefox Android (Fenix)
- `ai-studio-exporter-chromium.zip` — Chrome, Edge, Brave, Opera, Vivaldi
- `ai-studio-exporter-safari-webext.zip` — Safari WebExtension dönüşüm paketi

Ayrıntılı kurulum için:
- [Firefox Desktop & Firefox Android (Fenix) Kurulum Kılavuzu](docs/FENIX_INSTALL.md)
- [Safari WebExtension Dönüştürme Kılavuzu](docs/SAFARI.md)

---

## Yerel Derleme (Mozilla AMO Kaynak Doğrulaması)

Gereksinimler: **Node.js 22+** ve **npm**

```bash
npm install
npm run typecheck
npm test
npm run build:all
npm run lint:gecko
npm run package:gecko
```

Derleme çıktıları:
- `dist/gecko/` (ve `artifacts/gecko/ai-studio-exporter-gecko-fenix.xpi`)
- `dist/chromium/`
- `dist/safari/`

---

## Lisans

Bu proje **GNU General Public License v3.0 (GPL-3.0)** ile lisanslanmıştır. Ayrıntılar için [LICENSE](LICENSE) dosyasına bakın.
Gömülü Liberation TTF fontları SIL Open Font License 1.1 kapsamındadır.
