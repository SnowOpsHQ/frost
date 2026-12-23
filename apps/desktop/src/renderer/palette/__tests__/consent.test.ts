// Spec: specs/command-palette.spec.ts (OPEN_IN_CONSENT_STORAGE_KEY, OPEN_IN_CONSENT_MAX)
// Acceptance: specs/command-palette.feature.md (Open in: consent-remembers-a-tool-on-a-site)
import { describe, expect, test } from 'vitest';
import { OPEN_IN_CONSENT_MAX, OPEN_IN_CONSENT_STORAGE_KEY, OPEN_IN_OLD_CONSENT_STORAGE_KEY } from '@app/specs/command-palette.spec';
import { createConsentStore, parseConsents } from '../consent';
import { openInSite, pageUrlToSend } from '../open-in';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

const SITE = 'one.example.com';

describe('open in consent', () => {
  test('consent-remembers-a-tool-on-a-site', () => {
    for (const raw of [null, '', 'nope', '{}', '"archive"', '42', '["search.google.com"]', '[["archive"]]', '[{"tool":"archive"}]']) expect(parseConsents(raw), String(raw)).toEqual([]);
    const good = [{ tool: 'archive', site: SITE }, { tool: 'page-speed', site: 'two.example.com:8443' }];
    expect(parseConsents(JSON.stringify([good[0], { tool: 'evil', site: SITE }, { tool: 'archive', site: 'bad host!' }, { tool: 'archive', site: 'ONE.EXAMPLE.COM' }, null, good[1], { ...good[0], more: 1 }]))).toEqual(good);
    const many = Array.from({ length: OPEN_IN_CONSENT_MAX + 4 }, (_, i) => ({ tool: 'archive', site: `h${i}.example.com` }));
    expect(parseConsents(JSON.stringify(many))).toHaveLength(OPEN_IN_CONSENT_MAX);

    const storage = memoryStorage();
    const store = createConsentStore(storage);
    expect(store.has('mobile-rendering', SITE)).toBe(false);
    store.grant('mobile-rendering', SITE);
    store.grant('mobile-rendering', SITE);
    // That tool on that site: no other site, and no other tool, also one at the same address.
    for (const known of [store, createConsentStore(storage)]) {
      expect(known.has('mobile-rendering', SITE)).toBe(true);
      expect(known.has('mobile-rendering', 'two.example.com')).toBe(false);
      expect(known.has('mobile-rendering', 'example.com')).toBe(false);
      expect(known.has('mobile-rendering', `${SITE}:8080`)).toBe(false);
      expect(known.has('page-speed', SITE)).toBe(false);
    }
    expect(JSON.parse(storage.data.get(OPEN_IN_CONSENT_STORAGE_KEY)!)).toEqual([{ tool: 'mobile-rendering', site: SITE }]);
    // A malformed site is never granted.
    store.grant('archive', 'bad host!');
    expect(store.has('archive', 'bad host!')).toBe(false);

    // Storage that throws (or none): the session still remembers, nothing throws.
    const denied = () => {
      throw new Error('denied');
    };
    for (const fallback of [createConsentStore({ getItem: denied, setItem: denied, removeItem: denied }), createConsentStore(null)]) {
      expect(fallback.has('archive', SITE)).toBe(false);
      fallback.grant('archive', SITE);
      expect(fallback.has('archive', SITE)).toBe(true);
      expect(fallback.has('archive', 'two.example.com')).toBe(false);
    }
  });

  test('consent-forgets-the-oldest-past-the-cap-at-once', () => {
    // The store that is asked is the one that granted: a site pushed out is asked about again now, not after a restart.
    for (const storage of [memoryStorage(), null]) {
      const store = createConsentStore(storage);
      const site = (i: number) => `h${i}.example.com`;
      for (let i = 0; i < OPEN_IN_CONSENT_MAX; i += 1) store.grant('archive', site(i));
      // Granted again: the newest, and no second entry that would push another out.
      store.grant('archive', site(0));
      expect(store.has('archive', site(1))).toBe(true);
      store.grant('archive', site(OPEN_IN_CONSENT_MAX));
      expect(store.has('archive', site(1))).toBe(false);
      for (const kept of [0, 2, OPEN_IN_CONSENT_MAX]) expect(store.has('archive', site(kept)), site(kept)).toBe(true);
      if (storage !== null) expect(JSON.parse(storage.data.get(OPEN_IN_CONSENT_STORAGE_KEY)!)).toHaveLength(OPEN_IN_CONSENT_MAX);
    }
  });

  test('consent-keeps-every-site-that-can-be-asked-about', () => {
    // One form of a site for the check, the question, the agreement and the stored grant: a trailing dot is no other site.
    for (const [url, site] of [
      ['https://example.com./a', 'example.com'],
      ['https://example.com..:8443/a', 'example.com:8443'],
      ['http://example.com:443/a', 'example.com:443'],
      ['https://my_shop.example.com/', 'my_shop.example.com'],
      ['https://[2606:4700::1111]:8443/', '[2606:4700::1111]:8443'],
    ] as const) {
      expect(pageUrlToSend(url), url).not.toBeNull();
      expect(openInSite(url), url).toBe(site);
      const storage = memoryStorage();
      const store = createConsentStore(storage);
      store.grant('archive', openInSite(url));
      for (const known of [store, createConsentStore(storage)]) expect(known.has('archive', openInSite(url)), url).toBe(true);
    }
  });

  test('consent-drops-the-old-answers-per-host', () => {
    // An older frost kept the tool's address alone: no telling which site or tool was meant, so it is asked again.
    const storage = memoryStorage({ [OPEN_IN_OLD_CONSENT_STORAGE_KEY]: JSON.stringify(['pagespeed.web.dev']) });
    const store = createConsentStore(storage);
    expect(storage.data.has(OPEN_IN_OLD_CONSENT_STORAGE_KEY)).toBe(false);
    for (const tool of ['mobile-rendering', 'page-speed'] as const) expect(store.has(tool, SITE)).toBe(false);
  });
});
