# Birim Küp & Dikdörtgenler Prizması Hacim Atölyesi

Dikdörtgenler prizmalarının hacmini birim küplerle doldurarak ve sayarak öğretmek için geliştirilmiş etkileşimli, tamamen tarayıcı tabanlı (harici kütüphane veya internet bağlantısı gerektirmeyen) 3B matematik öğretim aracı.

## Özellikler

- **Esnek Prizma Boyutları (`1×1×1` – `15×15×15`):** Uzunluk (`a`), genişlik (`b`) ve yükseklik (`h`) değerlerini `1` ile `15` birim arasında (`12×12×12 = 1.728` ve `15×15×15 = 3.375` birim küp dahil) kaydırıcı veya sayısal girişlerle ayarlayabilirsiniz.
- **Adım Adım Doldurma ve Sayma:**
  - `+1 Birim Küp` / `−1 Birim Küp` ile tek tek ekleme ve çıkarma
  - `+1 Sıra` ve `+1 Katman` ile sıra-taban-katman ilişkisini kurma
  - **Sayarak Doldur** animasyonu (Tek Tek, Normal, Akıllı Hızlı ve Katman Katman hız seçenekleriyle)
  - **Kenar Kılavuzu Diz** ile boy, en ve yüksekliği gösteren birim küpler üzerinden toplam hacim tahmini yaptırma
- **3B Etkileşim ve Katman İnceleme:**
  - Fare veya dokunmatik ekranla (akıllı tahta uyumlu) 360° döndürme ve yakınlaştırma
  - **Tıkla Küp Ekle** ve **Tıkla Küp Sil** modlarıyla prizma içine doğrudan birim küp yerleştirme
  - **Katmanları Ayır** ve **Katman Kesiti** kaydırıcılarıyla iç katmanları görünür kılma
- **Tahmin Modu ve Sınıf Etkinliği:**
  - **Hacmi Gizle (Tahmin Modu)** ile toplam hacmi gizleyip sınıfa soru sorma
  - **Sınıf Etkinliği (Soru Modu)** sekmesinde farklı zorluk düzeylerinde otomatik soru üretimi ve **Doldurarak Kanıtla** animasyonu

## Klasör Yapısı

```text
.
├── index.html                                      # Ana uygulama (GitHub Pages uyumlu)
├── css/
│   └── style.css                                   # Uygulama stilleri ve duyarlı yerleşim
├── js/
│   └── app.js                                      # 3B ortografik birim küp motoru ve etkinlik mantığı
├── standalone/
│   └── birim_kup_hacim_araci_tek_dosya.html        # Akıllı tahta / USB için tek dosyalık çevrimdışı sürüm
├── .nojekyll                                       # GitHub Pages hızlı yayın yapılandırması
├── .gitignore
└── LICENSE                                         # MIT Lisansı
```

## Kullanım

### 1. Bilgisayarda veya Akıllı Tahtada Doğrudan Çalıştırma
Herhangi bir kurulum veya sunucu gerekmez:
- `index.html` dosyasını (veya tek dosya olarak taşımak isterseniz `standalone/birim_kup_hacim_araci_tek_dosya.html` dosyasını) doğrudan modern bir web tarayıcısında açın.

### 2. GitHub Pages ile Ücretsiz Yayınlama
1. GitHub'da yeni bir depo (repository) oluşturun ve bu klasördeki dosyaları yükleyin.
2. Deponuzda **Settings → Pages** menüsüne gidin.
3. **Build and deployment → Source** altından **Deploy from a branch** seçeneğini, dal olarak da `main` (ve `/ (root)`) klasörünü seçip **Save** düğmesine tıklayın.
4. Birkaç saniye içinde aracınız kendi GitHub Pages bağlantınızda yayına girecektir.

## Lisans

Bu proje [MIT Lisansı](LICENSE) altında lisanslanmıştır. Eğitim amaçlı serbestçe kullanılabilir, paylaşılabilir ve geliştirilebilir.
