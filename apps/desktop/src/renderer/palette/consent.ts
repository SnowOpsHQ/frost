import { OPEN_IN_CONSENT_MAX, OPEN_IN_CONSENT_STORAGE_KEY, OPEN_IN_OLD_CONSENT_STORAGE_KEY, OPEN_IN_SITE_MAX_CHARS, OPEN_IN_TEMPLATE_IDS, type OpenInGrant, type OpenInTemplateId } from '@app/specs/command-palette.spec';
import { openInSite } from './open-in';

// The "Open in" tools the user agreed to send page addresses to, each for one site (spec
// `command-palette.spec.ts`, `OpenInGrant`), in the chrome's own `localStorage`. A preference, not
// browsing data: Clear Browsing Data (the browse partition) leaves it. Reading and writing never throw;
// with no usable storage the list is kept here for this session. There is one list, never both.

/** Whether `site` is written as `openInSite` writes it: every site the palette can ask about, and nothing else. */
const isSite = (site: string): boolean => site !== '' && ['https', 'http'].some((scheme) => openInSite(`${scheme}://${site}`) === site);

/** `value` as a grant, if it is one. */
function grantOf(value: unknown): OpenInGrant | null {
  if (typeof value !== 'object' || value === null) return null;
  const { tool, site } = value as { readonly tool?: unknown; readonly site?: unknown };
  const known = OPEN_IN_TEMPLATE_IDS.find((id) => id === tool);
  return known !== undefined && typeof site === 'string' && site.length <= OPEN_IN_SITE_MAX_CHARS && isSite(site) ? { tool: known, site } : null;
}
const sameGrant = (a: OpenInGrant, b: OpenInGrant): boolean => a.tool === b.tool && a.site === b.site;

/** The stored grants: well-formed, no duplicates, at most `OPEN_IN_CONSENT_MAX`. */
export function parseConsents(raw: string | null): OpenInGrant[] {
  if (raw === null || raw === '') return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: OpenInGrant[] = [];
  for (const value of parsed) {
    if (out.length >= OPEN_IN_CONSENT_MAX) break;
    const grant = grantOf(value);
    if (grant && !out.some((known) => sameGrant(known, grant))) out.push(grant);
  }
  return out;
}

export interface ConsentStore {
  /** Whether the user agreed to `tool` for pages of `site` (`openInSite`). */
  has(tool: OpenInTemplateId, site: string): boolean;
  grant(tool: OpenInTemplateId, site: string): void;
}

export function createConsentStore(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null): ConsentStore {
  /** The list, once it could not be stored. */
  let unstored: readonly OpenInGrant[] | null = null;
  // Answers kept for a whole host say neither which tool nor which site: asked again.
  try {
    storage?.removeItem(OPEN_IN_OLD_CONSENT_STORAGE_KEY);
  } catch {
    // Never read either way.
  }
  const grants = (): readonly OpenInGrant[] => {
    if (unstored !== null) return unstored;
    try {
      return parseConsents(storage?.getItem(OPEN_IN_CONSENT_STORAGE_KEY) ?? null);
    } catch {
      return [];
    }
  };
  const keep = (next: readonly OpenInGrant[]) => {
    unstored = next;
    if (storage === null) return;
    try {
      storage.setItem(OPEN_IN_CONSENT_STORAGE_KEY, JSON.stringify(next));
      unstored = null;
    } catch {
      // Remembered for this session only.
    }
  };
  return {
    has: (tool, site) => grants().some((known) => sameGrant(known, { tool, site })),
    grant(tool, site) {
      const grant = grantOf({ tool, site });
      if (grant === null) return;
      keep([...grants().filter((known) => !sameGrant(known, grant)), grant].slice(-OPEN_IN_CONSENT_MAX));
    },
  };
}
