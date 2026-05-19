const startedAt = Date.now();
console.log('[SW] started at', startedAt);

let db = null;
async function openDB() {
  if (db) return db;
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('SpikeDB', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv', { keyPath: 'k' });
    req.onsuccess = () => { db = req.result; resolve(db); };
    req.onerror = () => reject(req.error);
  });
}

async function put(k, v) {
  const d = await openDB();
  return new Promise((resolve, reject) => {
    const tx = d.transaction('kv', 'readwrite');
    tx.objectStore('kv').put({ k, v });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function get(k) {
  const d = await openDB();
  return new Promise((resolve, reject) => {
    const tx = d.transaction('kv', 'readonly');
    const r = tx.objectStore('kv').get(k);
    r.onsuccess = () => resolve(r.result?.v);
    r.onerror = () => reject(r.error);
  });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    if (msg.action === 'put') { await put(msg.k, msg.v); sendResponse({ ok: true, startedAt }); }
    else if (msg.action === 'get') { sendResponse({ ok: true, v: await get(msg.k), startedAt }); }
    else if (msg.action === 'ping') { sendResponse({ ok: true, startedAt }); }
  })();
  return true; // async
});
