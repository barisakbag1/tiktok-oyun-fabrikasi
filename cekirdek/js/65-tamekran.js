/* TAM EKRAN — telefonda yayın görünümünün ekranı boşluksuz doldurması.
 * tamEkranAc(yon): requestFullscreen (adres çubuğu ve gezinme çubuğu gider) ve izin verilen yerde screen.orientation.lock
 *   (Android Chrome: yalnız tam ekranda). yon: 'yatay' | 'dikey' | boş (şimdiki yön kilitlenir).
 * Düğmeler (yalnız yayın görünümünde, dokunmatik ekranda ve tam ekran DEĞİLKEN): "Tam ekran" ve "Yatay / Dikey".
 *   Tam ekrana ya da ana ekran uygulamasına (manifest: display fullscreen) geçince gizlenir: izleyiciye hiçbir düğme yansımaz.
 *   Masaüstünde (fare) hiç çıkmaz: OBS pencere yakalamasında düğme görünmesin.
 * Yayın görünümünde ilk dokunuş da tam ekrana geçirir (tarayıcılar tam ekranı yalnız kullanıcı dokunuşuyla açar).
 * Ekran kararmasın diye Wake Lock. Telefonda sunucu (sunucu.js) ayrıca manifest ve service worker ekler.
 */
const tamEkranVar = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
// Ana ekrandan açılan uygulama (manifest display fullscreen / standalone): tarayıcı çubuğu zaten yok.
function tamEkranUygulamasi() {
  try {
    return !!(window.matchMedia && (matchMedia('(display-mode: fullscreen)').matches || matchMedia('(display-mode: standalone)').matches || navigator.standalone));
  }
  catch (e) { return false; }
}
const dokunmatikEkran = () => !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
const yonYazi = () => (screen.orientation && screen.orientation.type ? screen.orientation.type.indexOf('landscape') === 0 : innerWidth > innerHeight) ? 'yatay' : 'dikey';
async function tamEkranAc(yon) {
  const kok = document.documentElement;
  if (!tamEkranVar()) {
    try {
      const f = kok.requestFullscreen || kok.webkitRequestFullscreen;
      if (f)
        await f.call(kok, { navigationUI: 'hide' });
    }
    catch (e) { /* izin yok ya da tarayıcı desteklemiyor: ekran yine de çalışır */ }
  }
  try {
    const o = screen.orientation;
    if (o && o.lock)
      await o.lock((yon || yonYazi()) === 'yatay' ? 'landscape' : 'portrait');
  }
  catch (e) { /* kilit yalnız tam ekranda ve Android'de verilir */ }
}
{
  const cubuk = document.createElement('div'), tam = document.createElement('button'), don = document.createElement('button');
  cubuk.className = 'tam-cubuk';
  cubuk.hidden = true;
  tam.type = don.type = 'button';
  tam.id = 'tam-ekran';
  don.id = 'tam-don';
  tam.textContent = '\u26F6 Tam ekran';
  tam.onclick = () => tamEkranAc();
  don.onclick = () => tamEkranAc(yonYazi() === 'yatay' ? 'dikey' : 'yatay');
  cubuk.append(tam, don);
  document.body.append(cubuk);
  const durum = () => {
    const yayin = document.body.classList.contains('yayin'), gizle = !yayin || !dokunmatikEkran() || tamEkranVar() || tamEkranUygulamasi();
    cubuk.hidden = gizle;
    document.body.classList.toggle('tam', tamEkranVar() || tamEkranUygulamasi());
    don.textContent = yonYazi() === 'yatay' ? '\u21BB Dikey' : '\u21BB Yatay';
  };
  for (const olay of ['fullscreenchange', 'webkitfullscreenchange', 'resize', 'orientationchange', 'hashchange'])
    addEventListener(olay, durum);
  document.addEventListener('fullscreenchange', () => {
    // tam ekrandan çıkınca yön kilidi de kalkar (yoksa telefon dönmez)
    if (!tamEkranVar())
      try { screen.orientation.unlock(); } catch (e) { }
    durum();
  });
  new MutationObserver(durum).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  // İlk dokunuş: tam ekran (düğmeye basılıyorsa düğme kendi işini yapar).
  addEventListener('pointerup', e => {
    if (document.body.classList.contains('yayin') && dokunmatikEkran() && e.pointerType !== 'mouse' && !tamEkranVar() && !tamEkranUygulamasi() && !(e.target.closest && e.target.closest('.tam-cubuk')))
      tamEkranAc();
  }, { passive: true });
  let kilit = null;
  const uyanik = () => { try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then(l => { kilit = l; }).catch(() => { }); } catch (e) { } };
  uyanik();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') uyanik(); });
  durum();
}
