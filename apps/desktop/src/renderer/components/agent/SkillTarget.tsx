import { useState } from 'react';
import type { PageRef } from '@app/specs/page-ref.spec';

export interface SkillTab {
  readonly elsewhere: boolean;
  readonly title: string;
}

const TITLE_MAX = 80;
const ADDRESS_MAX = 200;
const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/**
 * Which page "this page" is in a picked skill's description, whenever that isn't plainly the page on screen: the chat
 * works on another tab, or the page is no longer the one the skill was picked for. `page` is what the run sends, so
 * what is named here is what is sent. Mounted per picked skill, empty until it has
 * something to say, so a change is read out; the title and the address are page data (text only).
 */
export function SkillTarget({ page, tab }: { readonly page: PageRef | null; readonly tab: SkillTab | null }) {
  const [picked] = useState(page);
  const elsewhere = tab?.elsewhere === true;
  const changed = picked?.tabId !== page?.tabId || picked?.url !== page?.url;
  const title = cut((tab?.title ?? '').trim(), TITLE_MAX);
  return (
    <p className="tw:m-0 tw:text-sm tw:text-foreground tw:wrap-anywhere tw:not-empty:mt-1.5" role="status" data-testid="agent-skill-target">
      {!elsewhere && !changed ? null : page === null ? (
        elsewhere ? 'The tab this chat works on is closed.' : 'No tab is open.'
      ) : page.url === '' ? (
        elsewhere ? 'This chat works on another tab, which has no page.' : 'The page changed. This tab has no page now.'
      ) : (
        <>
          {elsewhere ? 'This chat works on another tab. “This page” is ' : 'The page changed. “This page” is now '}
          {title === '' ? null : (
            <>
              <bdi>{title}</bdi>,{' '}
            </>
          )}
          <bdi>{cut(page.url, ADDRESS_MAX)}</bdi>.
        </>
      )}
    </p>
  );
}
