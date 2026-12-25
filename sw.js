/* Robot Chef 3D — service worker
 * - เปิดแอปได้แม้เน็ตช้า/หลุด (หน้าเกม + ไลบรารี three.js / PeerJS เก็บไว้ในเครื่อง)
 * - หน้าเกม (index.html) ใช้ "เน็ตก่อน" เสมอ เพื่อให้อัปเดตเวอร์ชันใหม่ทันที
 * - ไม่แตะต้อง Supabase / Stripe / PeerJS signalling / ไฟล์เพลง (ผ่านเน็ตตามปกติ)
 * ทุกครั้งที่แก้เกมแล้ว push ให้เปลี่ยนค่า VERSION ด้านล่าง เพื่อให้แอปที่ติดตั้งไว้รู้ว่ามีเวอร์ชันใหม่
 */
const VERSION = '2026-12-25.2';
const CACHE = 'robot-chef-' + VERSION;

// ไฟล์ของเกมเอง (ต้องโหลดได้ครบ ไม่งั้นติดตั้ง service worker ไม่สำเร็จ)
const CORE = [
  './',
  'index.html',
  'manifest.webmanifest',
  'icons/v2/icon-192.png',
  'icons/v2/icon-512.png',
  'icons/v2/maskable-192.png',
  'icons/v2/maskable-512.png',
  'icons/v2/apple-touch-icon.png',
  'icons/v2/favicon-32.png',
  'fonts/prompt-thai-500.woff2',
  'fonts/prompt-thai-700.woff2',
  'fonts/prompt-thai-800.woff2',
  'fonts/prompt-latin-500.woff2',
  'fonts/prompt-latin-700.woff2',
  'fonts/prompt-latin-800.woff2',
  'loading/load1.webp',
  'loading/load2.webp',
];
// ไลบรารีจาก CDN (ล็อกเวอร์ชันตายตัว จึงเก็บถาวรได้) — ถ้าโหลดไม่ได้ตอนติดตั้งก็ไม่เป็นไร จะเก็บตอนใช้งานจริงแทน
const CDN = [
  'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js',
  'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(CORE.map((u) => new Request(u, { cache: 'reload' })));
    await Promise.allSettled(CDN.map(async (u) => {
      const r = await fetch(u, { mode: 'cors' });
      if (r.ok) await c.put(u, r);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) {
      if (k.startsWith('robot-chef-') && k !== CACHE) await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

// เน็ตก่อน (รอไม่เกิน 4 วินาที) แล้วค่อยใช้ของที่เก็บไว้
async function networkFirst(req, fallbackKey) {
  const c = await caches.open(CACHE);
  try {
    const r = await Promise.race([
      fetch(req),
      new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 4000)),
    ]);
    if (r && r.ok) c.put(fallbackKey, r.clone());
    return r;
  } catch (err) {
    const hit = await c.match(fallbackKey, { ignoreSearch: true });
    if (hit) return hit;
    // เน็ตช้าแต่ยังไม่หลุด: รอผลจริงอีกครั้งแทนที่จะแสดง error
    return fetch(req);
  }
}

async function cacheFirst(req) {
  const c = await caches.open(CACHE);
  const hit = await c.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r && r.ok && (r.type === 'basic' || r.type === 'cors')) c.put(req, r.clone());
  return r;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (CDN.includes(url.href)) { e.respondWith(cacheFirst(req)); return; }
  if (url.origin !== self.location.origin) return;          // Supabase, Stripe, PeerJS ฯลฯ ผ่านเน็ตตามปกติ
  if (url.pathname.includes('/music/')) return;              // ไฟล์เพลงขนาดใหญ่ ไม่เก็บ
  if (req.headers.has('range')) return;

  // หน้าเกม: เปิดที่ .../ หรือ .../index.html เท่านั้น (หน้าอื่นเช่น keyboard.html ผ่านเน็ตตามปกติ)
  if (/\/(index\.html)?$/.test(url.pathname)) { e.respondWith(networkFirst(req, 'index.html')); return; }
  if (/\/manifest\.webmanifest$/.test(url.pathname)) { e.respondWith(networkFirst(req, 'manifest.webmanifest')); return; }
  if (/\/(icons|fonts|loading)\//.test(url.pathname)) { e.respondWith(cacheFirst(req)); return; }
});
