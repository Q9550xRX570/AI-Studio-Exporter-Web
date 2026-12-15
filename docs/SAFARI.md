# Safari WebExtension Dönüştürme Kılavuzu

Bu proje, Safari için hazır Manifest V3 çıktısını `dist/safari` klasöründe (ve GitHub Actions `ai-studio-exporter-safari-webext.zip` paketinde) üretir.

## macOS / Xcode ile Safari Eklentisi Oluşturma

1. macOS üzerinde Xcode 15+ kurulu olduğundan emin olun.
2. Paketi oluşturun veya GitHub Actions'tan `ai-studio-exporter-safari-webext.zip` indirip açın:
   ```bash
   npm run build:safari
   ```
3. Apple'ın resmi dönüştürücüsünü çalıştırın:
   ```bash
   xcrun safari-web-extension-converter dist/safari \
     --project-location safari-xcode \
     --app-name "AI Studio Exporter" \
     --bundle-identifier io.github.q9550xrx570.aistudio-exporter \
     --swift
   ```
4. Oluşan Xcode projesini açıp **Run** ile macOS veya iOS Safari eklentisini derleyin.
5. Safari -> **Ayarlar -> Eklentiler** bölümünden **AI Studio Exporter**'ı etkinleştirin ve `aistudio.google.com` iznini verin.
