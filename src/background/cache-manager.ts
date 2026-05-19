import { logger } from '../shared/logger';

const DB_NAME = 'TranslationCache';
const DB_VERSION = 1;
const STORE_TEXT = 'text_cache';
const STORE_IMAGE = 'image_cache';
const STORE_YT = 'youtube_cache';

export interface TextCacheEntry {
  hash: string;
  original: string;
  translation: string;
  providerId: string;
  lastAccess: number;
  size: number;
}

export interface ImageCacheEntry {
  hash: string;
  translation: string;
  providerId: string;
  lastAccess: number;
  size: number;
}

export interface YouTubeCue {
  start: number;
  dur: number;
  original: string;
  translation: string;
}

export interface YouTubeCacheEntry {
  videoId: string;
  cues: YouTubeCue[];
  providerId: string;
  lastAccess: number;
  size: number;
}

export class CacheManager {
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(private opts: { maxSizeMB: number }) {}

  private openDB(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_TEXT)) db.createObjectStore(STORE_TEXT, { keyPath: 'hash' });
        if (!db.objectStoreNames.contains(STORE_IMAGE)) db.createObjectStore(STORE_IMAGE, { keyPath: 'hash' });
        if (!db.objectStoreNames.contains(STORE_YT)) db.createObjectStore(STORE_YT, { keyPath: 'videoId' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return this.dbPromise;
  }

  async getText(hash: string): Promise<TextCacheEntry | undefined> {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_TEXT, 'readwrite');
      const store = tx.objectStore(STORE_TEXT);
      const req = store.get(hash);
      req.onsuccess = () => {
        const entry = req.result as TextCacheEntry | undefined;
        if (entry) {
          entry.lastAccess = Date.now();
          store.put(entry);
        }
        resolve(entry);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async putText(
    hash: string,
    data: Omit<TextCacheEntry, 'hash' | 'lastAccess' | 'size'>,
  ): Promise<void> {
    const entry: TextCacheEntry = {
      hash,
      ...data,
      lastAccess: Date.now(),
      size: byteSize(data.original) + byteSize(data.translation),
    };
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_TEXT, 'readwrite');
      tx.objectStore(STORE_TEXT).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async getImage(hash: string): Promise<ImageCacheEntry | undefined> {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_IMAGE, 'readwrite');
      const store = tx.objectStore(STORE_IMAGE);
      const req = store.get(hash);
      req.onsuccess = () => {
        const entry = req.result as ImageCacheEntry | undefined;
        if (entry) {
          entry.lastAccess = Date.now();
          store.put(entry);
        }
        resolve(entry);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async putImage(
    hash: string,
    data: Omit<ImageCacheEntry, 'hash' | 'lastAccess' | 'size'>,
  ): Promise<void> {
    const entry: ImageCacheEntry = {
      hash,
      ...data,
      lastAccess: Date.now(),
      size: byteSize(data.translation),
    };
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_IMAGE, 'readwrite');
      tx.objectStore(STORE_IMAGE).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async getYouTube(videoId: string): Promise<YouTubeCacheEntry | undefined> {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_YT, 'readwrite');
      const store = tx.objectStore(STORE_YT);
      const req = store.get(videoId);
      req.onsuccess = () => {
        const entry = req.result as YouTubeCacheEntry | undefined;
        if (entry) {
          entry.lastAccess = Date.now();
          store.put(entry);
        }
        resolve(entry);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async putYouTube(
    videoId: string,
    data: Omit<YouTubeCacheEntry, 'videoId' | 'lastAccess' | 'size'>,
  ): Promise<void> {
    const entry: YouTubeCacheEntry = {
      videoId,
      ...data,
      lastAccess: Date.now(),
      size: data.cues.reduce((s, c) => s + byteSize(c.original) + byteSize(c.translation), 0),
    };
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_YT, 'readwrite');
      tx.objectStore(STORE_YT).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  /** Close the underlying IndexedDB connection. Useful in tests to allow deleteDatabase. */
  async close(): Promise<void> {
    if (!this.dbPromise) return;
    const db = await this.dbPromise;
    db.close();
    this.dbPromise = null;
  }

  async clear(): Promise<void> {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_TEXT, STORE_IMAGE, STORE_YT], 'readwrite');
      tx.objectStore(STORE_TEXT).clear();
      tx.objectStore(STORE_IMAGE).clear();
      tx.objectStore(STORE_YT).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  /** LRU eviction implemented in Task 2.4. */
  async evictIfNeeded(): Promise<void> {
    const budget = this.opts.maxSizeMB * 1024 * 1024;
    const target = budget * 0.75; // evict down to 75% to avoid thrashing
    const all = await this.dumpAll();
    const total = all.reduce((s, e) => s + e.size, 0);
    if (total <= budget) return;
    all.sort((a, b) => a.lastAccess - b.lastAccess); // oldest first
    let remaining = total;
    const toEvict: { store: string; key: IDBValidKey }[] = [];
    for (const e of all) {
      if (remaining - e.size < target) break;
      toEvict.push({ store: e.store, key: e.key });
      remaining -= e.size;
    }
    if (toEvict.length === 0) return;
    const db = await this.openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_TEXT, STORE_IMAGE, STORE_YT], 'readwrite');
      for (const e of toEvict) tx.objectStore(e.store).delete(e.key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    logger.info('cache', `evicted ${toEvict.length} entries, freed ~${((total - remaining) / 1024).toFixed(1)} KB`);
  }

  private async dumpAll(): Promise<{ store: string; key: IDBValidKey; size: number; lastAccess: number }[]> {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const result: { store: string; key: IDBValidKey; size: number; lastAccess: number }[] = [];
      const tx = db.transaction([STORE_TEXT, STORE_IMAGE, STORE_YT], 'readonly');
      for (const storeName of [STORE_TEXT, STORE_IMAGE, STORE_YT]) {
        const cursor = tx.objectStore(storeName).openCursor();
        cursor.onsuccess = () => {
          const c = cursor.result;
          if (c) {
            const v = c.value as { size?: number; lastAccess?: number };
            result.push({ store: storeName, key: c.key, size: v.size ?? 0, lastAccess: v.lastAccess ?? 0 });
            c.continue();
          }
        };
      }
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
    });
  }
}

function byteSize(s: string): number {
  return new TextEncoder().encode(s).length;
}
