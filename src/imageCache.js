import { loadImage } from '@napi-rs/canvas';

const TTL_MS = 10 * 60_000;
const MAX_ITEMS = 200;
const TIMEOUT_MS = 8_000;
const cache = new Map();

async function download(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });

  if (!res.ok) throw new Error(`Image download failed: ${res.status}`);

  return loadImage(Buffer.from(await res.arrayBuffer()));
}

// بترجّع الصورة من الكاش، أو تنزلها مرة واحدة لو مش موجودة
export function cachedImage(url) {
  const hit = cache.get(url);

  if (hit && Date.now() - hit.at < TTL_MS) return hit.promise;

  const promise = download(url).catch((error) => {
    // الصورة اللي فشلت متتحفظش، عشان تتجرب تاني المرة الجاية
    if (cache.get(url)?.promise === promise) cache.delete(url);
    throw error;
  });

  cache.delete(url);
  cache.set(url, { promise, at: Date.now() });

  while (cache.size > MAX_ITEMS) {
    cache.delete(cache.keys().next().value);
  }

  return promise;
}
