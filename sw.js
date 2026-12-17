importScripts('https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js');
const CACHE = 'metro-leaves-v33';
const ASSETS = ['./', './index.html', './styles.css?v=30', './demo.js?v=1', './app.js?v=72', './manifest.json?v=67', './icon-192.png?v=67', './icon-512.png?v=67', './logo_metro_leaves.jpg?v=67'];

// مافيش أي رد يتخزن إلا لو هو رد سليم لنفس الملف:
// نجاح، نفس الأصل، مش تحويل، ونوع المحتوى مطابق. من غير الفحص ده، صفحة
// دخول واي فاي (بترد 200 و HTML على أي عنوان) ممكن تتحفظ مكان app.js.
function ctypeOf(res) {
  return (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
}
function looksHtml(ct) {
  return ct === 'text/html' || ct === 'application/xhtml+xml';
}
function assetKind(req) {
  const p = new URL(req.url).pathname.toLowerCase();
  if (/\.js$/.test(p)) return 'js';
  if (/\.css$/.test(p)) return 'css';
  if (/\.json$/.test(p)) return 'json';
  if (/\.(png|jpe?g|gif|webp|svg|ico)$/.test(p)) return 'img';
  if (/\.html?$/.test(p) || p.endsWith('/')) return 'html';
  return 'other';
}
function storable(req, res) {
  if (!res) return false;
  if (!res.ok) return false;            // 404 / 500 وغيرها
  if (res.redirected) return false;     // اتحوّل لعنوان تاني
  if (res.type !== 'basic') return false; // نفس الأصل بس
  const ct = ctypeOf(res);
  const kind = assetKind(req);
  if (kind === 'html') return looksHtml(ct);
  if (looksHtml(ct)) return false;      // صفحة مش الملف المطلوب
  if (kind === 'js') return ct.indexOf('javascript') !== -1;
  if (kind === 'css') return ct === 'text/css';
  if (kind === 'json') return ct.indexOf('json') !== -1;
  if (kind === 'img') return ct.indexOf('image/') === 0;
  return true;
}

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // لا نتدخل في طلبات Apps Script
  if (req.mode === 'navigate') {
    // الصفحة من الشبكة الأول، والكاش بديل وقت انقطاعها. ما تتخزنش أبدًا.
    e.respondWith(fetch(req).catch(() => caches.match('./index.html')));
    return;
  }
  e.respondWith(caches.match(req).then((hit) => {
    if (hit) return hit;
    return fetch(req).then((res) => {
      if (storable(req, res)) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(() => caches.match(req));
  }));
});
