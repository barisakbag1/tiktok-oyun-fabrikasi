# Render + telefon sürümü

Bu klasör **TikTok Oyun Fabrikası, Furkan Cavlak** projesinin bulut (Render) uyarlamasıdır:
https://github.com/furkancavlak/tiktok-oyun-fabrikasi — lisans: `LICENSE` (MIT + atıf şartı).

Oyunlar ve çekirdek değişmedi. Eklenen: `sunucu.js` (bulut sunucusu), `render.yaml`, `package.json` içinde
`start` betiği ve `ws` bağımlılığı. Masaüstü köprüsü `kopru.js` olduğu gibi duruyor (sunucu yalnız olay çevirisini ondan alır).

- `/` oyun seçme sayfası · `/oyun/<ad>/?u=kullanici#yayin` yayında · `/oyun/<ad>/?deneme=1` sahte izleyicilerle deneme · `/health`
- Ortam: `SIGN_API_KEY` (Euler Stream, gerekli), `TIKTOK_USERNAME` (varsayılan ad), `MAX_STREAMS` (aynı anda en çok yayın, 3)
