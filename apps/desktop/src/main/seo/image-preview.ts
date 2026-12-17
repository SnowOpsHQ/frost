import type { BoundedFetcher } from '@app/specs/fetcher.spec';
import { PREVIEW_LIMITS as limits } from '@app/specs/seo-snapshot.spec';
import { parseWebUrl } from '@app/specs/web-url.spec';

// Only raster bytes cross IPC. Do not trust a site's MIME type or decode its files in main.
// Chromium's sandboxed image decoder handles the actual decode and rejects corrupt files.
function raster(bytes: Uint8Array): string | null {
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const starts = (hex: string) => data.subarray(0, hex.length / 2).toString('hex') === hex;
  let type: string;
  if (starts('89504e470d0a1a0a')) type = 'png';
  else if (starts('ffd8ff')) type = 'jpeg';
  else if (starts('474946383961') || starts('474946383761')) type = 'gif';
  else if (starts('00000100')) type = 'x-icon';
  else if (starts('52494646') && data.toString('latin1', 8, 12) === 'WEBP') type = 'webp';
  else if (['ftypavif', 'ftypavis'].includes(data.toString('latin1', 4, 12))) type = 'avif';
  else return null;
  return `data:image/${type};base64,${data.toString('base64')}`;
}

function allowed(url: string): boolean {
  const parsed = parseWebUrl(url);
  return !!parsed && !parsed.username && !parsed.password;
}

async function read(fetcher: BoundedFetcher, page: string, url: string, maxBytes: number): Promise<string | null> {
  if (url.startsWith('data:')) {
    const payload = /^data:image\/[\w.+-]+;base64,([\w+/]+=*)$/i.exec(url)?.[1];
    if (!payload || payload.length > 4 * Math.ceil(maxBytes / 3)) return null;
    const data = Buffer.from(payload, 'base64');
    return data.length <= maxBytes ? raster(data) : null;
  }
  if (!allowed(page) || !allowed(url)) return null;
  const response = await fetcher.fetch({
    page, url, maxBytes,
    accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif,image/x-icon,*/*;q=0.1',
    allowRedirect: async (next) => allowed(next),
    readBody: (status) => status === 200,
  });
  return response.outcome === 'response' && response.status === 200 && !response.truncated ? raster(response.body) : null;
}

/** Separate from audit traffic. Bound concurrent work across origins and retain only a small
 * document-scoped working set. Never write previews to disk or reuse one for a different audit. */
export function createImagePreview(fetcher: BoundedFetcher) {
  const cache = new Map<string, string>();
  const pending = new Map<string, Promise<string | null>>();
  const queue: (() => void)[] = [];
  let running = 0;
  let chars = 0;

  return async (page: string, url: string, icon: boolean, scope: string): Promise<string | null> => {
    const key = JSON.stringify([scope, icon, url]);
    const known = cache.get(key) ?? pending.get(key);
    if (known !== undefined) return known;
    if (queue.length >= limits.queued) return null;
    const work = async () => {
      if (running < limits.concurrent) running++;
      else await new Promise<void>((resolve) => queue.push(resolve));
      try {
        const result = await read(fetcher, page, url, icon ? limits.iconBytes : limits.imageBytes);
        if (result) {
          cache.set(key, result);
          chars += key.length + result.length;
          while (chars > limits.cacheChars || cache.size > 128) {
            const [old, value] = cache.entries().next().value!;
            cache.delete(old);
            chars -= old.length + value.length;
          }
        }
        return result;
      } finally {
        const next = queue.shift();
        if (next) next();
        else running--;
      }
    };
    const result = work().catch(() => null).finally(() => pending.delete(key));
    pending.set(key, result);
    return result;
  };
}
