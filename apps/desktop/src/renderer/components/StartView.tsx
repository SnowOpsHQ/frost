import { Fragment, useEffect, useState } from 'react';
import type { HistoryVisitAnswer, JumpBackInAnswer } from '@app/ipc-contract';
import { ADDRESS_PROMPT, JUMP_BACK_IN_TITLE, JUMP_OTHER_SITES_TITLE } from '@app/specs/browser-polish.spec';
import { EXPLORE_FROST } from '@app/specs/help.spec';
import { requestHelpSheet } from '../help-palette';
import { auditMark, auditTime, auditWords } from '../audit-summary-view';
import { groupBySite, visitHost, visitLabel, visitPath, type JumpGroup } from '../history-view';
import { useAddressInput } from '../hooks/useAddressInput';
import { AnswersIcon, CrawlIcon, FrostAppIcon, HistoryIcon, ProjectsIcon, SearchIcon } from '../icons';
import { actions } from '../ipc';
import { isolatedTooltip } from '../seo-view';
import { openAiAnswers } from './ai-answers/ai-answers-sheet';
import { openProjects } from './changes/projects-sheet';
import { openCrawl } from './crawl/crawl-sheet';
import { StatusMark } from './StatusMark';
import '../help.css';
import '../start.css';

// An empty tab's start view in the browser chrome (`App.tsx`; spec `browser-chrome.feature.md`, Layout). Styling is in
// the bundled styles.css, start.css and help.css (strict CSP). "Jump back in" (spec `browser-polish.feature.md`, New-tab page):
// the most visited and recent pages from the local `recent_visits`, grouped by site, as tiles (the title, the path or
// host and the page's last audit result, as text; no favicon, nothing remote); a tile opens its page in this tab.
// UI polish round 2 (`browser-polish.feature.md`, New-tab page): a search field under the wordmark, on the
// address bar's own path (`useAddressInput`); it never takes focus by itself (the address bar keeps the caret).

/** The start view's search field: the address bar's behaviour in a larger frame. Its tab is empty (url ''). */
function StartSearch({ tabId }: { readonly tabId: number | undefined }) {
  const { inputProps } = useAddressInput({ id: tabId, url: '', loading: false });
  return (
    <search className="start-search" data-testid="start-search">
      <label className="start-search-field">
        <SearchIcon className="start-search-icon" />
        <input {...inputProps} data-testid="start-search-input" className="start-search-input" aria-label={ADDRESS_PROMPT} placeholder={ADDRESS_PROMPT} />
      </label>
    </search>
  );
}

const TOOLS = [
  { label: 'Projects', Icon: ProjectsIcon, open: () => openProjects() },
  { label: 'Site Crawl', Icon: CrawlIcon, open: () => openCrawl() },
  { label: 'AI Answers', Icon: AnswersIcon, open: () => openAiAnswers() },
  { label: 'History', Icon: HistoryIcon, open: () => void actions.showHistory() },
] as const;

/** One page: where it is, its host, or its path under its site's heading and where the host is already its title. */
function Tile({ visit, underSite }: { readonly visit: HistoryVisitAnswer; readonly underSite: boolean }) {
  const audit = visit.auditSummary;
  return (
    <li>
      <button type="button" className="jump-tile" data-testid="jump-tile" data-url={visit.url} title={isolatedTooltip(visit.url)} onClick={() => void actions.navigate(visit.url)}>
        <bdi className="jump-label" dir="auto">
          {visitLabel(visit)}
        </bdi>
        <bdi className="jump-place" dir="ltr">
          {underSite || visit.title.trim() === '' ? visitPath(visit.url) : visitHost(visit.url)}
        </bdi>
        {audit ? (
          <span className="jump-audit">
            <StatusMark status={auditMark(audit)} />
            <span className="jump-audit-text">{auditWords(audit)}</span>
            <span className="visually-hidden">, audited </span>
            <time dateTime={new Date(audit.auditedAt).toISOString()}>{auditTime(audit.auditedAt, Date.now())}</time>
          </span>
        ) : null}
      </button>
    </li>
  );
}

function JumpBackIn({ groups }: { readonly groups: readonly JumpGroup[] }) {
  const [first] = groups;
  return (
    <section className="jump" data-testid="jump-back-in" aria-labelledby="jump-title">
      <div className="jump-heading">
        <h2 className="jump-title" id="jump-title">
          {JUMP_BACK_IN_TITLE}
        </h2>
        {first?.host ? (
          <bdi className="jump-site" id="jump-site-0" title={isolatedTooltip(first.host)}>
            {first.host}
          </bdi>
        ) : null}
      </div>
      {groups.map(({ host, visits }, i) => (
        <Fragment key={host ?? ''}>
          {i > 0 ? (
            <h3 className="jump-site" id={`jump-site-${i}`} title={host ? isolatedTooltip(host) : undefined}>
              <bdi>{host ?? JUMP_OTHER_SITES_TITLE}</bdi>
            </h3>
          ) : null}
          <ul className="jump-tiles" aria-labelledby={i === 0 && host === null ? 'jump-title' : `jump-site-${i}`}>
            {visits.map((visit) => (
              <Tile key={visit.url} visit={visit} underSite={host !== null} />
            ))}
          </ul>
        </Fragment>
      ))}
    </section>
  );
}

// Only a local preference. Never record the URL or the outcome of a practice audit.
let hiddenInMemory = false;
export function hideStartHint(): void {
  try {
    if (localStorage.getItem(EXPLORE_FROST.hiddenKey) !== '1') localStorage.setItem(EXPLORE_FROST.hiddenKey, '1');
  } catch {
    hiddenInMemory = true;
  }
}

function hintHidden(): boolean {
  if (hiddenInMemory) return true;
  try {
    if (localStorage.getItem(EXPLORE_FROST.hiddenKey) === '1') return true;
    const old: unknown = JSON.parse(localStorage.getItem(EXPLORE_FROST.legacyKey) ?? 'null');
    return typeof old === 'object' && old !== null && 'dismissed' in old && old.dismissed === true;
  } catch {
    return false;
  }
}

function StartInvitation() {
  const [hidden, setHidden] = useState(hintHidden);
  if (hidden) return null;
  const dismiss = () => {
    hideStartHint();
    setHidden(true);
    document.querySelector<HTMLInputElement>('[data-testid="start-search-input"]')?.focus();
  };
  return (
    <div className="start-invite" data-testid="start-invite">
      <p>{EXPLORE_FROST.hint}</p>
      <button type="button" className="explore-link" data-testid="start-sample" onClick={() => requestHelpSheet('explore')}>
        {EXPLORE_FROST.action}
      </button>
      <button type="button" className="explore-link explore-dismiss" data-testid="start-dismiss" onClick={dismiss}>
        {EXPLORE_FROST.dismiss}
      </button>
    </div>
  );
}

export function StartView({ tabId }: { readonly tabId?: number | undefined }) {
  const [tiles, setTiles] = useState<JumpBackInAnswer | null>(null);
  // Read again for each empty tab shown.
  useEffect(() => {
    let live = true;
    void actions.jumpBackIn().then((answer) => {
      if (live) setTiles(answer);
    });
    return () => {
      live = false;
    };
  }, [tabId]);
  const visits = tiles ? [...tiles.mostVisited, ...tiles.recent] : [];
  return (
    <section className="start" data-testid="start-view" aria-label="New tab">
      <FrostAppIcon className="start-mark" />
      <h1 className="start-wordmark">frost</h1>
      <StartSearch tabId={tabId} />
      <div className="start-tools" data-testid="start-tools" role="group" aria-label="frost tools">
        {TOOLS.map(({ label, Icon, open }) => (
          <button key={label} type="button" className="panel-button" onClick={open}>
            <Icon />
            {label}
          </button>
        ))}
      </div>
      {visits.length > 0 ? (
        <JumpBackIn groups={groupBySite(visits)} />
      ) : tiles ? <StartInvitation key={tabId} /> : null}
    </section>
  );
}
