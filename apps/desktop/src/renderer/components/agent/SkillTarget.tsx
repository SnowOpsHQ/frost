import { useEffect, useRef } from 'react';
import type { PageRef } from '@app/specs/page-ref.spec';

export interface SkillTab {
  readonly elsewhere: boolean;
  readonly title: string;
}

const TITLE_MAX = 40;
const ADDRESS_MAX = 80;
const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/**
 * Which page "this page" is in a picked skill's description, whenever that isn't plainly the page on screen: the chat
 * works on another tab, or the page is no longer the one the skill was picked for. `page` is what the run sends, so
 * what is named here is what is sent. Empty until it has something to
 * say, so a change is read out; the title and the address are page data (text only).
 */
export function SkillTarget({ picked, page, tab }: { /** The page the skill was picked for. */ readonly picked: PageRef | null; readonly page: PageRef | null; readonly tab: SkillTab | null }) {
  const elsewhere = tab?.elsewhere === true;
  const changed = picked?.tabId !== page?.tabId || picked?.url !== page?.url;
  const title = cut((tab?.title ?? '').trim(), TITLE_MAX);
  const line = useRef<HTMLParagraphElement>(null);
  // In a low panel the foot scrolls (agent.css): another page is named where the person sees it, before they press Run.
  const named = elsewhere || changed ? `${page?.tabId} ${page?.url}` : null;
  useEffect(() => {
    if (named !== null) line.current?.scrollIntoView?.({ block: 'nearest' });
  }, [named]);
  return (
    <p ref={line} className="tw:m-0 tw:text-sm tw:text-foreground tw:wrap-anywhere tw:empty:-mt-1.5" role="status" data-testid="agent-skill-target">
      {!elsewhere && !changed ? null : page === null ? (
        elsewhere ? 'The tab this chat works on is closed.' : 'No tab is open.'
      ) : page.url === '' ? (
        elsewhere ? 'This chat works on another tab, which has no page.' : 'The page changed. This tab has no page now.'
      ) : (
        <>
          {elsewhere ? '“This page” is another tab: ' : 'The page changed. “This page” is now '}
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
