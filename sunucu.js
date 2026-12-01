#!/usr/bin/env node
/* Render (bulut) sunucusu — TikTok Oyun Fabrikası oyunlarını telefondan açmak için.
 * Kaynak: TikTok Oyun Fabrikası, Furkan Cavlak — https://github.com/furkancavlak/tiktok-oyun-fabrikasi
 * kopru.js masaüstü içindir (127.0.0.1, BASLAT.bat, penceresiz motor). Bu dosya aynı oyun sayfalarını ve aynı olay
 * biçimini (kopru.js'in cevir işlevi) bulutta sunar:
 *   GET  /                       oyun seçme sayfası (kullanıcı adı + oyun)
 *   GET  /oyun/<ad>/?u=<kullanici>  oyun sayfası; sayfa wss://<bu adres>/olay?u=<kullanici> ile olayları alır
 *   GET  /oyun/<ad>/?deneme=1    TikTok'a bağlanmadan sahte izleyicilerle dener
 *   GET  /health                 Render sağlık denetimi
 *   WS   /olay?u=<kullanici>     o kullanıcının yayınından gelen yorum, beğeni, hediye
 * Her kullanıcı adı için tek TikTok bağlantısı açılır; o adın son sayfası kapanınca 60 sn sonra kapanır.
 */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
// kopru.js modül olarak yüklenince sunucu açmaz (require.main değil); yalnız olay çevirisi ve hata cümleleri alınır.
const { cevir, baglantiHatasi, adiTemizle } = require('./kopru.js');

const PORT = +process.env.PORT || 10000;
const SIGN_API_KEY = process.env.SIGN_API_KEY || process.env.EULER_API_KEY || '';
const VARSAYILAN = adiTemizle(process.env.TIKTOK_USERNAME || '');
const EN_COK_YAYIN = +process.env.MAX_STREAMS || 3; // aynı anda en çok kaç yayına bağlanılır (Euler kotası için)
const KULLANICI_DESEN = /^(?!.*\.$)[A-Za-z0-9_.]{2,24}$/;
const OYUNLAR_KL = path.join(__dirname, 'oyunlar');
const yaz = (...a) => console.log(new Date().toISOString(), ...a);

function oyunlar() {
  return fs.readdirSync(OYUNLAR_KL).filter(a => /^[\w-]+$/.test(a) && fs.existsSync(path.join(OYUNLAR_KL, a, 'oyun.html'))).map(id => {
    let j = {}; try { j = JSON.parse(fs.readFileSync(path.join(OYUNLAR_KL, id, 'oyun.json'), 'utf8')); } catch (e) { }
    return { id, ad: j.ad || id, aciklama: j.aciklama || '' };
  });
}
const OYUNLAR = oyunlar();
const sayfaOnbellek = new Map();
function oyunHtml(id) {
  if (!sayfaOnbellek.has(id)) sayfaOnbellek.set(id, fs.readFileSync(path.join(OYUNLAR_KL, id, 'oyun.html'), 'utf8'));
  return sayfaOnbellek.get(id);
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ------------------------------------------------ TikTok bağlantıları (kullanıcı adı başına bir tane) */
let TT = null;
function kutuphane() {
  if (TT) return TT;
  TT = require('tiktok-live-connector');
  return TT;
}
// tiktok-live-connector 2.5.0 bazı adresleri http:// ile kuruyor; bulutta TikTok bunu geri çeviriyor. https'e çevrilir.
let httpsYamali = false;
function httpsYamasi(baglanti) {
  if (httpsYamali) return;
  try {
    const proto = Object.getPrototypeOf(baglanti.webClient);
    if (proto && typeof proto.getBaseUrl === 'function') {
      proto.getBaseUrl = function (host) {
        if (String(host).includes('://')) return String(host).replace(/\/+$/, '');
        const yerel = /^(localhost|127\.|\[::1\]|::1)/.test(String(host));
        return (yerel ? 'http' : 'https') + '://' + host;
      };
      httpsYamali = true;
    }
  } catch (e) { yaz('https yaması uygulanamadı:', e && e.message); }
}

const yayinlar = new Map(); // ad -> { ad, soketler:Set, durum, baglanti, kapanis, zamanlayici, bekleme, bagli, durdu }
function gonder(y, nesne) {
  const m = JSON.stringify(nesne);
  for (const s of y.soketler) { try { if (s.readyState === 1) s.send(m); } catch (e) { } }
}
function durum(y, ileti, baglanti) { y.durum = { tip: 'kopru', ileti, baglanti }; yaz('@' + y.ad + ':', ileti); gonder(y, y.durum); }

function yayinAl(ad) {
  let y = yayinlar.get(ad);
  if (y) { clearTimeout(y.kapanis); y.kapanis = null; return y; }
  if (yayinlar.size >= EN_COK_YAYIN) return null;
  y = { ad, soketler: new Set(), durum: null, baglanti: null, kapanis: null, zamanlayici: null, bekleme: 15, bagli: false, durdu: false };
  yayinlar.set(ad, y);
  durum(y, '@' + ad + ' yayınına bağlanılıyor…', 'baglaniyor');
  baglan(y);
  return y;
}
function yayinBirak(y) {
  y.durdu = true; clearTimeout(y.zamanlayici);
  try { if (y.baglanti) y.baglanti.disconnect(); } catch (e) { }
  y.baglanti = null; yayinlar.delete(y.ad);
  yaz('@' + y.ad + ' bağlantısı kapatıldı (sayfa kalmadı).');
}
function yenidenDene(y, neden, baglantiDurumu, kisa) {
  if (y.durdu) return;
  y.bagli = false; clearTimeout(y.zamanlayici);
  durum(y, neden + ' ' + y.bekleme + ' saniye sonra yeniden denenecek.', baglantiDurumu || 'bekliyor');
  y.zamanlayici = setTimeout(() => baglan(y), y.bekleme * 1000);
  y.bekleme = Math.min(kisa ? 30 : 120, Math.round(y.bekleme * 1.6));
}
function baglan(y) {
  if (y.durdu) return;
  let K;
  try { K = kutuphane(); } catch (e) { durum(y, 'TikTok kütüphanesi kurulu değil (npm install).', 'hata'); return; }
  const Sinif = K.TikTokLiveConnection || K.WebcastPushConnection, E = K.WebcastEvent || {}, C = K.ControlEvent || {};
  try { if (y.baglanti) y.baglanti.disconnect(); } catch (e) { }
  const secenek = { enableExtendedGiftInfo: false, processInitialData: false };
  if (SIGN_API_KEY) secenek.signApiKey = SIGN_API_KEY;
  let b;
  try { b = new Sinif(y.ad, secenek); } catch (e) { durum(y, 'Bağlantı kurulamadı: ' + (e && e.message), 'hata'); return; }
  httpsYamasi(b);
  y.baglanti = b;
  const gecerli = () => !y.durdu && y.baglanti === b;
  const dinle = (sabit, ad, fn) => { try { b.on(E[sabit] || C[sabit] || ad, (...a) => { if (gecerli()) fn(...a); }); } catch (e) { } };
  const ilet = (tur, d) => { let o; try { o = cevir(tur, d); } catch (e) { return; } if (o) gonder(y, o); };
  for (const [sabit, ad] of [['CHAT', 'chat'], ['GIFT', 'gift'], ['LIKE', 'like'], ['FOLLOW', 'follow'], ['SHARE', 'share'], ['MEMBER', 'member']]) dinle(sabit, ad, d => ilet(ad, d));
  dinle('STREAM_END', 'streamEnd', () => { y.bekleme = 30; yenidenDene(y, 'Yayın sona erdi.'); });
  dinle('DISCONNECTED', 'disconnected', () => { if (y.bagli) yenidenDene(y, 'TikTok bağlantısı koptu.'); });
  dinle('ERROR', 'error', e => yaz('@' + y.ad + ' uyarı:', String((e && (e.info || e.message)) || e).slice(0, 300)));
  Promise.resolve().then(() => b.connect()).then(st => {
    if (!gecerli()) { try { b.disconnect(); } catch (e) { } return; }
    y.bagli = true; y.bekleme = 15;
    durum(y, '@' + y.ad + ' yayınına bağlandı. Yorum ve hediyeler oyuna akıyor.' + (st && st.roomId ? ' (oda ' + st.roomId + ')' : ''), 'bagli');
  }).catch(e => {
    if (!gecerli()) return;
    const ham = String((e && e.message) || e);
    yaz('@' + y.ad + ' bağlantı hatası:', ham.slice(0, 600));
    let h; try { h = baglantiHatasi(e, y.ad); } catch (x) { h = { cumle: 'TikTok\'a bağlanılamadı.', baglanti: 'bekliyor', kisa: false }; }
    if (!SIGN_API_KEY && /api key|x-api-key|401|403|Anonymous/i.test(ham)) h.cumle = 'Euler Stream anahtarı (SIGN_API_KEY) gerekli.';
    if (h.tur === 'kullanici-yok') { durum(y, h.cumle + ' Adresteki ?u= adını düzelt.', 'hata'); return; }
    yenidenDene(y, h.cumle, h.baglanti, h.kisa);
  });
}

/* ------------------------------------------------ HTTP */
// Telefonda yayın için sayfaya eklenen parçalar (tam ekran düğmesi, yön ve Wake Lock oyunun kendi içinde: cekirdek/js/65-tamekran.js):
// manifest (ana ekrana eklenince adres çubuğu olmadan, tam ekran açılır), tema rengi ve service worker kaydı.
const TEMA = '#080a1c';
function basEk(id, sorgu) {
  return '<link rel="manifest" href="/oyun/' + id + '/manifest.webmanifest' + sorgu + '">' +
    '<meta name="theme-color" content="' + TEMA + '"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes">' +
    '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><link rel="apple-touch-icon" href="/ikon-192.png">' +
    '<script>if("serviceWorker"in navigator)addEventListener("load",function(){navigator.serviceWorker.register("/sw.js").catch(function(){});});</script>';
}
// Service worker: Chrome'un "uygulama olarak ekle" ölçütü için boş bir fetch işleyicisi; ağı olduğu gibi kullanır, hiçbir şey saklamaz.
const SW_JS = 'self.addEventListener("install",function(){self.skipWaiting();});self.addEventListener("activate",function(e){e.waitUntil(self.clients.claim());});' +
  'self.addEventListener("fetch",function(){});\n';
const GENEL_KL = path.join(__dirname, 'genel');
const IKONLAR = { '/ikon-192.png': 'ikon-192.png', '/ikon-512.png': 'ikon-512.png', '/ikon-maskable-512.png': 'ikon-maskable-512.png' };
// /oyun/<ad>/manifest.webmanifest?u=<kullanici>|deneme=1[&yon=yatay|dikey]: başlangıç adresi kullanıcı adını taşır, yoksa uygulama açılmaz.
function manifest(o, q) {
  const tam = q.get('yon') === 'yatay' ? 'landscape' : q.get('yon') === 'dikey' ? 'portrait' : 'any';
  const sorgu = q.has('deneme') ? '?deneme=1' : '?u=' + encodeURIComponent(adiTemizle(q.get('u') || VARSAYILAN));
  const yon = q.get('yon') === 'yatay' || q.get('yon') === 'dikey' ? '&yon=' + q.get('yon') : '';
  const bas = '/oyun/' + o.id + '/' + sorgu + yon;
  return {
    name: o.ad + ' — TikTok oyunları', short_name: o.ad, description: o.aciklama || o.ad, lang: 'tr',
    id: bas, start_url: bas + '#yayin', scope: '/oyun/' + o.id + '/',
    display: 'fullscreen', display_override: ['fullscreen', 'standalone'], orientation: tam,
    background_color: TEMA, theme_color: TEMA,
    icons: [{ src: '/ikon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/ikon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/ikon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }]
  };
}
const KAYNAK_NOTU = 'TikTok Oyun Fabrikası, Furkan Cavlak — github.com/furkancavlak/tiktok-oyun-fabrikasi';

function anaSayfa(res, q) {
  const u = adiTemizle(q.get('u') || VARSAYILAN);
  const kartlar = OYUNLAR.map(o => '<li><b>' + esc(o.ad) + '</b><p>' + esc(o.aciklama) + '</p>' +
    '<a class="canli" data-oyun="' + esc(o.id) + '" href="/oyun/' + esc(o.id) + '/?u=' + encodeURIComponent(u) + '#yayin">Yayında aç</a>' +
    '<a class="dene" href="/oyun/' + esc(o.id) + '/?deneme=1#yayin">Dene</a></li>').join('');
  const html = '<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
    '<title>TikTok Oyunları</title><style>body{margin:0;font:15px/1.45 system-ui,sans-serif;background:#12142b;color:#eef;padding:16px}h1{font-size:22px;margin:4px 0 12px}' +
    'label{display:block;margin-bottom:14px}input{width:100%;box-sizing:border-box;padding:11px;border-radius:10px;border:1px solid #445;background:#1c1f3d;color:#fff;font-size:16px}' +
    'ul{list-style:none;padding:0;margin:0;display:grid;gap:12px}li{background:#1c1f3d;border-radius:14px;padding:14px}li p{margin:4px 0 10px;color:#bbc}' +
    'a{display:inline-block;padding:9px 16px;border-radius:99px;text-decoration:none;font-weight:700;margin-right:8px}.canli{background:#ff3b5c;color:#fff}.dene{background:#ffd54a;color:#222}' +
    'footer{margin-top:18px;font-size:12px;color:#99a}footer a{padding:0;margin:0;color:#ccd;font-weight:400}</style></head><body>' +
    '<h1>Canlı yayın oyunları</h1><label>TikTok kullanıcı adın<input id="u" value="' + esc(u) + '" placeholder="kullanici_adin" autocapitalize="off" autocomplete="off"></label>' +
    '<ul>' + kartlar + '</ul>' +
    '<p style="margin:16px 2px 0;color:#bbc;font-size:13.5px">Yayın ipucu: TikTok\'ta Mobil oyun yayınını açmadan önce yönü seç. Dikey seçersen telefonu dik tut, yatay seçersen yan çevir. Oyun ekranın tamamını doldurur. Sayfada bir kez dokunup Tam ekran\'a geç. Adres çubuğu hiç çıkmasın istersen Chrome menüsünden <b>Ana ekrana ekle</b> ile ekle ve oradan aç.</p>' +
    '<footer>Oyunlar: <a href="https://github.com/furkancavlak/tiktok-oyun-fabrikasi">TikTok Oyun Fabrikası, Furkan Cavlak</a>. TikTok ile bağlantılı değildir.</footer>' +
    '<script>var i=document.getElementById("u");function g(){var v=i.value.trim().replace(/^@+/,"");document.querySelectorAll("a.canli").forEach(function(a){a.href="/oyun/"+a.dataset.oyun+"/?u="+encodeURIComponent(v)+"#yayin";});}i.oninput=g;g();</script>' +
    '</body></html>';
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(html);
}

const sunucu = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://x');
  const yol = url.pathname;
  if (yol === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, oyunlar: OYUNLAR.map(o => o.id), yayinlar: [...yayinlar.values()].map(y => ({ ad: y.ad, sayfa: y.soketler.size, baglanti: y.durum && y.durum.baglanti })), signApiKey: SIGN_API_KEY ? 'set' : 'missing' }));
    return;
  }
  if (yol === '/' || yol === '/index.html') { anaSayfa(res, url.searchParams); return; }
  if (yol === '/sw.js') { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache', 'service-worker-allowed': '/' }); res.end(SW_JS); return; }
  if (IKONLAR[yol]) {
    try { const b = fs.readFileSync(path.join(GENEL_KL, IKONLAR[yol])); res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' }); res.end(b); }
    catch (e) { res.writeHead(404); res.end(); }
    return;
  }
  const mm = /^\/oyun\/([\w-]+)\/manifest\.webmanifest$/.exec(yol), mo = mm && OYUNLAR.find(x => x.id === mm[1]);
  if (mo) {
    if (!url.searchParams.has('deneme') && !KULLANICI_DESEN.test(adiTemizle(url.searchParams.get('u') || VARSAYILAN))) { res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }); res.end('?u=kullanici_adin gerekli'); return; }
    res.writeHead(200, { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'no-cache' });
    res.end(JSON.stringify(manifest(mo, url.searchParams)));
    return;
  }
  const m = /^\/oyun\/([\w-]+)(\/)?(index\.html)?$/.exec(yol);
  const o = m && OYUNLAR.find(x => x.id === m[1]);
  if (!o) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('Bulunamadı'); return; }
  if (!m[2]) { res.writeHead(301, { location: '/oyun/' + o.id + '/' + url.search }); res.end(); return; }
  const deneme = url.searchParams.has('deneme');
  const ad = adiTemizle(url.searchParams.get('u') || VARSAYILAN);
  let ek;
  if (deneme) ek = '<script>document.documentElement.setAttribute("data-kip","deneme");</script>';
  else if (KULLANICI_DESEN.test(ad)) ek = '<script>window.OYUN_KOPRU=(location.protocol==="https:"?"wss://":"ws://")+location.host+"/olay?u=' + encodeURIComponent(ad) + '";' +
    'document.documentElement.setAttribute("data-kip","canli");</script>';
  else { res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }); res.end('Adrese TikTok kullanıcı adını ekle: /oyun/' + o.id + '/?u=kullanici_adin  (denemek için ?deneme=1)'); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  // manifest adresi sayfanın kendi sorgusunu taşır (?u=… ya da ?deneme=1, isteğe bağlı &yon=yatay|dikey)
  const sorgu = deneme ? '?deneme=1' : '?u=' + encodeURIComponent(ad), yonSorgu = /^(yatay|dikey)$/.test(url.searchParams.get('yon') || '') ? '&yon=' + url.searchParams.get('yon') : '';
  res.end(oyunHtml(o.id).replace('</head>', basEk(o.id, sorgu + yonSorgu) + '</head>').replace('<body>', '<body>\n<!-- ' + KAYNAK_NOTU + ' -->\n' + ek));
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
sunucu.on('upgrade', (req, soket, bas) => {
  soket.on('error', () => { });
  const url = new URL(req.url || '/', 'http://x');
  const ad = adiTemizle(url.searchParams.get('u') || '');
  // Yalnız bu sitenin kendi sayfaları bağlanabilir (başka site izleyici akışını okuyamasın).
  const kaynak = String(req.headers.origin || '');
  const host = String(req.headers.host || '');
  const kendi = !kaynak || kaynak === 'https://' + host || kaynak === 'http://' + host;
  if (url.pathname !== '/olay' || !KULLANICI_DESEN.test(ad) || !kendi) { soket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; }
  wss.handleUpgrade(req, soket, bas, ws => {
    const y = yayinAl(ad.toLowerCase());
    if (!y) { ws.send(JSON.stringify({ tip: 'kopru', ileti: 'Sunucu şu an en çok ' + EN_COK_YAYIN + ' yayına bağlanabiliyor. Biraz sonra yeniden dene.', baglanti: 'hata' })); ws.close(); return; }
    y.soketler.add(ws);
    if (y.durum) ws.send(JSON.stringify(y.durum));
    // Render'ın vekil sunucusu boşta kalan bağlantıyı keser: 25 sn'de bir ping.
    const ping = setInterval(() => { try { ws.ping(); } catch (e) { } }, 25e3);
    ws.on('close', () => {
      clearInterval(ping); y.soketler.delete(ws);
      if (!y.soketler.size && !y.kapanis) y.kapanis = setTimeout(() => { if (!y.soketler.size) yayinBirak(y); }, 60e3);
    });
    ws.on('error', () => { });
  });
});

sunucu.listen(PORT, '0.0.0.0', () => {
  yaz('Sunucu açık, kapı ' + PORT + '. Oyunlar: ' + OYUNLAR.map(o => o.id).join(', ') + '. Euler anahtarı: ' + (SIGN_API_KEY ? 'var' : 'YOK'));
});
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { for (const y of yayinlar.values()) yayinBirak(y); process.exit(0); });
