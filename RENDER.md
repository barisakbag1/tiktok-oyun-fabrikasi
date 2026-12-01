# Render + telefon sürümü

Bu klasör **TikTok Oyun Fabrikası, Furkan Cavlak** projesinin bulut (Render) uyarlamasıdır:
https://github.com/furkancavlak/tiktok-oyun-fabrikasi — lisans: `LICENSE` (MIT + atıf şartı).

Oyunlar ve çekirdek değişmedi. Eklenen: `sunucu.js` (bulut sunucusu), `render.yaml`, `package.json` içinde
`start` betiği ve `ws` bağımlılığı. Masaüstü köprüsü `kopru.js` olduğu gibi duruyor (sunucu yalnız olay çevirisini ondan alır).

- `/` oyun seçme sayfası · `/oyun/<ad>/?u=kullanici#yayin` yayında · `/oyun/<ad>/?deneme=1` sahte izleyicilerle deneme · `/health`
- Ortam: `SIGN_API_KEY` (Euler Stream, gerekli), `TIKTOK_USERNAME` (varsayılan ad), `MAX_STREAMS` (aynı anda en çok yayın, 3)

## Ekranı tamamen doldurma (telefon, TikTok "Mobil oyun")

TikTok "Mobil oyun" yayını telefon ekranını olduğu gibi yayınlar; izleyici ne görüyorsa telefonda o vardır. Oyun artık
`#yayin` görünümünde ekranın tamamını doldurur (kenar boşluğu, 9:16 kutu yok):

- **Dik telefon:** dikey yerleşim. Ekran 9:16'dan uzunsa (20:9 gibi) sahne uzar, oyun alanı büyür.
- **Yan telefon:** gerçek yatay yerleşim. Sol sütunda oyunun adı ve sıra, sağ sütunda gösterge, ortada oyun.
- **Tam ekran düğmesi** (dokunmatik ekranda, yayın görünümünde): `requestFullscreen` ve Android'de `screen.orientation.lock`.
  İlk dokunuş da tam ekrana geçirir. Tam ekrana girince düğmeler kaybolur, yayına yansımaz. "Yatay / Dikey" düğmesi
  otomatik döndürme kapalı telefonlarda yönü kilitleyerek çevirir (yalnız tam ekranda çalışır).
- **Ana ekrana ekle:** sunucu her oyun için `manifest.webmanifest` verir (`display: fullscreen`, başlangıç adresi
  `?u=kullanici` ve `#yayin` ile). Chrome menüsünden **Ana ekrana ekle** ile eklenen simge adres çubuğu olmadan açılır.
  Adrese `&yon=yatay` ya da `&yon=dikey` eklenirse uygulama o yönde açılır.

Yayını başlatırken TikTok'ta **Dikey (Portrait)** ya da **Yatay (Landscape)** seçimini telefonu tuttuğun yönle aynı yap:
yönler uyuşmazsa TikTok görüntüyü ortada küçük bir kutuya sığdırır, oyun bunu düzeltemez.
