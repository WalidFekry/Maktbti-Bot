const CACHE_NAME = 'maktbti-dashboard-v1';
const APP_SHELL = [
    '/',
    '/manifest.webmanifest',
    '/icon-512.png',
    '/icon.svg',
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(APP_SHELL))
            .catch(() => {})
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return;

    // Never cache API calls or SSE streams — always live network
    if (url.pathname.startsWith('/api/')) return;

    // Network-first for HTML pages so updates appear immediately
    if (req.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
        event.respondWith(
            fetch(req)
                .then((res) => {
                    if (res && res.ok) {
                        const copy = res.clone();
                        caches.open(CACHE_NAME).then((c) => c.put('/', copy)).catch(() => {});
                    }
                    return res;
                })
                .catch(async () => {
                    const cached = await caches.match('/');
                    if (cached) return cached;
                    return new Response(
                        '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>غير متصل</title><style>body{font-family:system-ui,sans-serif;background:#090f18;color:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center}.box{max-width:360px;background:#101926;border:1px solid rgba(148,163,184,0.2);border-radius:16px;padding:28px}button{margin-top:16px;background:#10b981;color:#fff;border:0;border-radius:10px;padding:10px 20px;font-weight:700;cursor:pointer}</style></head><body><div class="box"><h2>لا يوجد اتصال بالإنترنت</h2><p style="color:#94a3b8;font-size:14px;">تحقق من اتصالك ثم أعد المحاولة للوصول إلى لوحة تحكم بوت مكتبتي.</p><button onclick="location.reload()">إعادة المحاولة</button></div></body></html>',
                        { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
                    );
                })
        );
        return;
    }

    // Cache-first for static icons & manifest
    event.respondWith(
        caches.match(req).then((cached) => {
            if (cached) return cached;
            return fetch(req).then((res) => {
                if (res && res.ok) {
                    const copy = res.clone();
                    caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
                }
                return res;
            });
        })
    );
});
