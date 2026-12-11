# Search Feature

Canlı popup, sonuç hiyerarşisi ve örnek sorgular: [Navigasyon ve Okuma / Search](navigation.html#h-search).

`features/search` küçük sayfalarda doğrudan DOM içeriğini, çok sayfalı dokümanlarda ise isteğe bağlı build-time indeksi arar. Bileşen bir sunucu veya framework gerektirmez; statik yayın ve `file://` önizleme sözleşmesini korur.

## Tarayıcı sözleşmesi

Mevcut `window.SEARCH_CONFIG`, `window.search` API'si ve `{title, text, keywords, url, sectionType, anchor}` kayıtları geriye uyumludur. Yeni alanlar kaynak ve sonuç hiyerarşisini zenginleştirir:

```js
window.SEARCH_CONFIG = {
  contentSelector: '.docs-article',
  maxResults: 30,
  indexUrl: '../assets/docs-search-index.js',
  dialogTitle: 'Dokümantasyonda ara',
  scopeText: 'Tüm ürün rehberleri'
};
```

Build-time kayıtları `sourceTitle`, `sourceKind`, `sectionType`, `title`, `summary`, `keywords`, `searchText`, `url`, `anchor` ve deterministik `order` alanlarını kullanır. `indexUrl` verilmezse `/handbook/<ad>/` altındaki sayfalar koleksiyon kökündeki `search-index.js` dosyasını kendiliğinden arar. Dosya yoksa sayfa içi ve eski `externalItems` araması çalışmaya devam eder.

## İndeks üretimi

`scripts/search-index.mjs` parse5 ile script, style, template, nav, aside, gizli içerik ve SVG metnini dışarıda bırakır. Sayfa kaydı ile adreslenebilir section/heading kayıtları üretir; aynı section içindeki adresli başlığı ikinci kez eklemez. Çıktıda zaman damgası yoktur ve `--check` ile drift doğrulanabilir.

DocumentTemplate rehber indeksi `npm run docs:build` içinde üretilir. Tüketiciler aynı çıkarıcıyı kendi üreticilerinden çağırabilir; tarayıcıda veya yayında DocumentTemplate repository'sine bağımlı kalmaz.

## Sıralama ve etkileşim

Sıralama Türkçe casing/diacritics, PascalCase ve teknik ayraçları normalize eder. Exact/prefix başlık eşleşmesi; anahtar kelime, kaynak/bölüm türü ve gövde eşleşmesinden daha yüksek puan alır. Fuzzy düzeltme bilinçli olarak yoktur; endpoint, hata kodu ve identifier sonuçları tahminle değiştirilmez.

Geniş görünüm iki kolon, dar görünüm tek kolondur. Native `<a>` sonuçları modified click ve yeni sekme davranışını korur. Focus trap/return, Escape, görünür focus, reduced motion, sonuç sayısı, başlangıç ve sonuç-yok durumları bileşenin parçasıdır.
