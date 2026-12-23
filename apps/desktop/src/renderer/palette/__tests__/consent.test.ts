// Spec: specs/command-palette.spec.ts (OPEN_IN_CONSENT_STORAGE_KEY, OPEN_IN_CONSENT_MAX)
// Acceptance: specs/command-palette.feature.md (Open in: consent-remembers-a-tool-on-a-site)
import { describe, expect, test } from 'vitest';
import { OPEN_IN_CONSENT_MAX, OPEN_IN_CONSENT_STORAGE_KEY, OPEN_IN_OLD_CONSENT_STORAGE_KEY } from '@app/specs/command-palette.spec';
import { createConsentStore, parseConsents } from '../consent';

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

  test('consent-drops-the-old-answers-per-host', () => {
    // An older frost kept the tool's address alone: no telling which site or tool was meant, so it is asked again.
    const storage = memoryStorage({ [OPEN_IN_OLD_CONSENT_STORAGE_KEY]: JSON.stringify(['pagespeed.web.dev']) });
    const store = createConsentStore(storage);
    expect(storage.data.has(OPEN_IN_OLD_CONSENT_STORAGE_KEY)).toBe(false);
    for (const tool of ['mobile-rendering', 'page-speed'] as const) expect(store.has(tool, SITE)).toBe(false);
  });
});
