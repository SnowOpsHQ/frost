import { snippetHtml } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { isWebUrl } from '@app/specs/web-url.spec';
import { textPreview } from './palette/preview';
import { readyAudit, type PaletteSource } from './palette/registry';
import { onReaderMove } from './reader-move';

// The Content panel in the command palette (spec `seo-content.feature.md`, Command palette;
// `command-palette.spec.ts`, Registration API, `FEATURE_PANEL_JUMPS`): "Open Content panel" (the
// panel's jump, owned here), "Set target query…" (the panel, with focus in its query field) and
// "Copy snippet as HTML" (the page's own title and description, through main's
// `content.copySnippetHtml`, as the snippet editor copies them). Registered from
// `components/seo/Content.tsx`; pure (the procedure is injected) so availability is unit tested.

/** The procedure the copy calls (`copySnippetHtml` in `hooks/useContentNotes.ts`; `null`: the page's own). */
export interface ContentPaletteApi {
  copySnippetHtml(tabId: number, audit: { url: string; takenAt: number }, slot: number | null): Promise<boolean>;
  /** "Delete all notes" (`content.clearAllNotes`: main asks first); resolves whether they were deleted. */
  clearAllNotes(): Promise<boolean>;
}

/** How long a "Set target query…" request waits for the panel's query field to be ready. */
export const TARGET_QUERY_FOCUS_WINDOW_MS = 3_000;

/** The page a tab shows: another tab, document or address is another page; a place on it is not. */
export const documentKey = (tab: Pick<TabState, 'id' | 'documentSeq' | 'url'>): string => `${tab.id}:${tab.documentSeq}:${tab.url.split('#')[0]}`;

// The one pending "focus the target query field" request, and who listens for it (the panel's field).
let focusRequest: { readonly page: string; readonly at: number; readonly stop: () => void } | null = null;
const focusListeners = new Set<() => void>();

/**
 * Asks the Content panel to focus its target query field on `page` (`documentKey`): now if it is ready,
 * else once it is, unless the reader does something else first (`onReaderMove`).
 */
export function requestTargetQueryFocus(page: string, now: number = Date.now()): void {
  cancelTargetQueryFocus();
  focusRequest = { page, at: now, stop: onReaderMove(cancelTargetQueryFocus) };
  for (const listener of [...focusListeners]) listener();
}

/** Drops the pending request: the reader moved on. */
export function cancelTargetQueryFocus(): void {
  focusRequest?.stop();
  focusRequest = null;
}

/**
 * Whether a request for `page` is pending (made within `TARGET_QUERY_FOCUS_WINDOW_MS`); asking clears
 * it, so a request focuses the field once, and a stale one, or another page's, never steals focus later.
 */
export function takeTargetQueryFocus(page: string, now: number = Date.now()): boolean {
  const request = focusRequest;
  cancelTargetQueryFocus();
  return request !== null && request.page === page && now - request.at <= TARGET_QUERY_FOCUS_WINDOW_MS;
}

/** Calls `listener` on each request; answers a function that stops. */
export function onTargetQueryFocus(listener: () => void): () => void {
  focusListeners.add(listener);
  return () => {
    focusListeners.delete(listener);
  };
}

const KEYWORDS = ['content', 'snippet', 'seo'];

/** The tab shows an `http(s)` page without an error or crash panel. */
const onWebPage = (tab: TabState | undefined): tab is TabState => tab !== undefined && isWebUrl(tab.url) && tab.error === null && !tab.crashed;

/** The palette's Content actions, calling `api`. */
export function contentPaletteSources(api: ContentPaletteApi): PaletteSource[] {
  return [
    {
      id: 'panel.content',
      label: 'Open Content panel',
      description: 'Opens the SEO sidebar on Content: word use, readability, the target query and the search snippet.',
      group: 'panels',
      keywords: [...KEYWORDS, 'go to', 'show', 'n-grams', 'readability', 'sidebar'],
      icon: 'panel-content',
      focus: 'handler',
      run: (ctx) => ctx.chrome.openPanel('content', { focus: true }),
    },
    {
      id: 'content.target-query',
      label: 'Set target query…',
      description: 'Opens the Content panel at the field for the search you want this page to be found for.',
      group: 'panels',
      keywords: [...KEYWORDS, 'keyword', 'query', 'checklist', 'target'],
      icon: 'panel-content',
      focus: 'handler',
      // The panel's checklist needs the page's ready audit.
      available: (ctx) => onWebPage(ctx.tab) && readyAudit(ctx) !== null,
      run: (ctx) => {
        ctx.chrome.openPanel('content');
        requestTargetQueryFocus(documentKey(ctx.tab!));
      },
    },
    {
      id: 'copy.snippet-html',
      label: 'Copy snippet as HTML',
      description: 'Puts the page’s title and description on the clipboard as HTML tags.',
      preview: (ctx) => {
        const audit = readyAudit(ctx);
        return audit && textPreview(snippetHtml(audit.page.title?.text ?? '', audit.page.description?.text ?? ''));
      },
      group: 'copy',
      keywords: [...KEYWORDS, 'title', 'meta description', 'html', 'tags'],
      icon: 'code',
      // Something to copy: the shown audit's title or meta description.
      available: (ctx) => {
        const audit = readyAudit(ctx);
        return onWebPage(ctx.tab) && audit !== null && ((audit.page.title?.text ?? '') !== '' || (audit.page.description?.text ?? '') !== '');
      },
      run: async (ctx) => {
        const audit = readyAudit(ctx)!;
        const ok = await api.copySnippetHtml(ctx.tab!.id, { url: audit.url, takenAt: audit.takenAt }, null);
        return ok ? 'Snippet copied as HTML' : 'Nothing was copied';
      },
    },
    // Phase 2.5 Task 3 review: every stored target query and draft (main confirms first). Always
    // offered: the notes are of every page, not only this one.
    {
      id: 'content.delete-all-notes',
      label: 'Delete all content notes…',
      description: 'Deletes the target queries and snippet drafts of every page, after asking you first.',
      group: 'browser',
      keywords: [...KEYWORDS, 'delete', 'remove', 'clear', 'target query', 'drafts', 'notes', 'privacy'],
      icon: 'clear',
      run: async () => ((await api.clearAllNotes()) ? 'Content notes deleted' : 'Nothing was deleted'),
    },
  ];
}
