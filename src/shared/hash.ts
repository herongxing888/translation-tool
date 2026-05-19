/** SHA-256 hex digest. Used for cache keys. */
export async function sha256Hex(input: string | ArrayBuffer): Promise<string> {
  const data = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const buf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Convenience: cache key for text translation. */
export function textCacheKey(text: string, targetLang: string, providerId: string): Promise<string> {
  return sha256Hex(`${providerId}|${targetLang}|${text}`);
}
