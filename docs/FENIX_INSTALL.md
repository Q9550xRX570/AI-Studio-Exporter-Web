# Gecko (Firefox Masaüstü) ve Gecko Fenix (Firefox Android) Kurulumu

## 1. Firefox Masaüstü (Gecko 128+)

### Geçici Geliştirici Kurulumu
1. GitHub Actions Artifacts bölümünden `ai-studio-exporter-gecko-fenix.xpi` dosyasını indirin (veya yerel `dist/gecko/manifest.json` kullanın).
2. Firefox adres çubuğuna `about:debugging#/runtime/this-firefox` yazın.
3. **Geçici Eklenti Yükle (Load Temporary Add-on)** düğmesine tıklayın ve `.xpi` veya `dist/gecko/manifest.json` dosyasını seçin.

### Kalıcı Kurulum (AMO İmzalı)
- Mozilla Add-ons (AMO) üzerinden imzalandıktan sonra `.xpi` dosyası doğrudan Firefox Masaüstü ve Firefox Android (Fenix) üzerine kalıcı olarak kurulabilir.

---

## 2. Firefox Android (Gecko Fenix 128+)

### Yöntem A — Doğrudan `.xpi` Kurulumu (Fenix Nightly / Beta / Özel Koleksiyon)
1. Firefox Android Ayarlar -> **Firefox Hakkında** bölümünde Firefox logosuna 5 kez dokunarak **Geliştirici Seçenekleri**'ni açın.
2. **Dosyadan Eklenti Yükle (Install extension from file)** seçeneğiyle imzalı/test `.xpi` dosyasını seçin.

### Yöntem B — ADB ile Canlı Test (`web-ext`)
```bash
npm run build:gecko
npx web-ext run -t firefox-android --adb-device <CIHAZ_ID> --firefox-apk org.mozilla.fenix -s dist/gecko
```

### Fenix Kullanım İpuçları
- **Host İzni:** Firefox MV3'te eklenti ilk açıldığında `aistudio.google.com` izni henüz verilmemişse Popup içindeki **İzni Ver** düğmesine bir kez dokunun.
- **Uzantısız Resmi AI Studio Dosyalarını Açma:** Google Drive uygulamasından `Google AI Studio` klasöründeki uzantısız sohbet dosyasını telefonunuza indirin. Eklenti -> **Tam Ekran Stüdyo** -> **Dosya Seç (Uzantısız Dahil)** ile doğrudan açıp hem **Arayüzlü** hem **Yazılı** okuyabilir, tek dokunuşla Türkçe `.pdf` veya `.html`'e dönüştürebilirsiniz.
