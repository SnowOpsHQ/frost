import { useEffect, useState } from 'react';
import { HELP_LINK_NOTES, WHATS_NEW_TEXT } from '@app/specs/help.spec';
// Type-only from the Zod spec (its schemas must stay out of this bundle: strict Trusted Types).
import type { ReleaseNote, WhatsNewAnswer } from '@app/specs/whats-new.schema';
import { ChevronIcon } from '../icons';
import { HelpSheetFrame, helpActions, useHelpSheet, type HelpSheetProps } from './ShortcutsView';

// What's New (Phase 11 Task 11, SL-117; acceptance `help.feature.md`): the release notes bundled with
// this build (main's `help.whatsNew`, schema-checked), newest first, in a Help sheet. It opens by
// itself once after the app's version changed (`help.takeWhatsNew`: main answers `true` to the first
// chrome that asks), and from Help › What's New and the palette. A release's page opens in the system
// browser from its button (main finds the URL by version and opens it only on this click). Every
// string is React text; nothing is fetched.
//
// `takeWhatsNew` is asked once per chrome (a module-level promise, so a remount, e.g. React's
// StrictMode running effects twice, neither asks again nor loses the answer), and the sheet shows
// at most once from it. It waits until the active tab is not loading, so the tabs a launch restores
// (whose new documents would close a Help sheet) never close it before it was seen.

let takeOnce: Promise<boolean> | null = null;
/** Whether the version-change What's New is still to show in this chrome. */
let toShow: 'unknown' | 'yes' | 'shown' = 'unknown';

// The bundle holds calendar dates. Formatting midnight UTC in local time can move them back a day.
const monthDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
export const releaseDay = (release: ReleaseNote) => monthDay.format(new Date(release.date));
export const releaseYear = (release: ReleaseNote) => release.date.slice(0, 4);
/** A highlight for some readers only (`note`), apart from what the release changed. */
export const isReaderNote = (item: ReleaseNote['items'][number]) => typeof item !== 'string' && item.note === true;

/** `year`: shown with the date (the first release, and wherever the year changes). */
function ReleaseMeta({ release, year, latest = false }: { release: ReleaseNote; year: boolean; latest?: boolean }) {
  return (
    <span className="whats-new-meta">
      <bdi className="whats-new-number" data-testid={latest ? 'whats-new-version' : undefined}>v{release.version}</bdi>
      {latest ? <span className="whats-new-latest">{WHATS_NEW_TEXT.latest}</span> : null}
      <time dateTime={release.date}>
        {releaseDay(release)}
        {year ? (
          <>
            <span className="whats-new-comma">,</span> <span className="whats-new-year">{releaseYear(release)}</span>
          </>
        ) : null}
      </time>
    </span>
  );
}

/** A sentence, or a highlight with its lead emphasized. */
export function ReleaseItem({ item }: { item: ReleaseNote['items'][number] }) {
  return <bdi dir="auto">{typeof item === 'string' ? item : <><strong>{item.lead}</strong> {item.text}</>}</bdi>;
}

function ReleaseNotes({ release }: { release: ReleaseNote }) {
  const [note, setNote] = useState<string | null>(null);
  const openRelease = async () => {
    const result = await helpActions.openLink({ link: 'release', version: release.version });
    setNote(result === 'opened' ? null : HELP_LINK_NOTES[result]);
  };
  const changes = release.items.filter((item) => !isReaderNote(item));
  return (
    <>
      {changes.length > 0 ? (
        <ul className="whats-new-items">
          {changes.map((item, i) => <li key={i}><ReleaseItem item={item} /></li>)}
        </ul>
      ) : null}
      {release.items.filter(isReaderNote).map((item, i) => <p key={i} className="whats-new-note"><ReleaseItem item={item} /></p>)}
      {release.url ? (
        <button type="button" className="help-link whats-new-link" data-testid="whats-new-link" aria-label={`${WHATS_NEW_TEXT.releaseLink} (v${release.version})`} onClick={openRelease}>
          {WHATS_NEW_TEXT.releaseLink} <span aria-hidden="true">↗</span>
        </button>
      ) : null}
      {note ? <p className="help-note" role="status">{note}</p> : null}
    </>
  );
}

/** The App slot: What's New while it is open. */
export function WhatsNewSheet(props: HelpSheetProps) {
  const { open, focusSeq, show, close } = useHelpSheet('whats-new', props);
  const [pending, setPending] = useState(toShow === 'yes');
  const [answer, setAnswer] = useState<WhatsNewAnswer | null>();
  // Once per chrome: main says whether this run follows a version change.
  useEffect(() => {
    let live = true;
    takeOnce ??= helpActions.takeWhatsNew();
    void takeOnce.then((take) => {
      if (take && toShow === 'unknown') toShow = 'yes';
      if (live && toShow === 'yes') setPending(true);
    });
    return () => {
      live = false;
    };
  }, []);
  const settled = !props.tab?.loading;
  useEffect(() => {
    if (!pending || !settled || toShow !== 'yes') return;
    // Refused while a sign-in waits for its confirmation in Settings: tried again later.
    if (!show()) return;
    toShow = 'shown';
    setPending(false);
  }, [pending, settled, show]);
  // The notes, read each time the sheet opens.
  useEffect(() => {
    if (!open) return;
    let live = true;
    void helpActions.whatsNew().then((next) => {
      if (live) setAnswer(next);
    });
    return () => {
      live = false;
    };
  }, [open]);
  if (!open) return null;
  const [latest, ...earlier] = answer?.releases ?? [];
  return (
    <HelpSheetFrame testId="whats-new-view" title={WHATS_NEW_TEXT.title} closeLabel={WHATS_NEW_TEXT.close} focusSeq={focusSeq} onClose={close}>
      {answer?.currentVersion && answer.currentVersion !== latest?.version ? (
        <p className="help-note">
          {WHATS_NEW_TEXT.current} <bdi dir="auto">{answer.currentVersion}</bdi>
        </p>
      ) : null}
      {answer === null ? <p className="help-note" role="status">{WHATS_NEW_TEXT.unavailable}</p> : null}
      {answer && !latest ? <p className="help-note">{WHATS_NEW_TEXT.empty}</p> : null}
      {latest ? (
        <div className="whats-new-timeline">
          <article className="whats-new-release" data-testid="whats-new-release" data-version={latest.version} aria-labelledby="whats-new-title">
            <ReleaseMeta release={latest} year latest />
            <h2 className="whats-new-title" id="whats-new-title">
              <bdi dir="auto">{latest.title}</bdi>
            </h2>
            <ReleaseNotes release={latest} />
          </article>
          {earlier.length > 0 ? (
            <section className="whats-new-changelog" aria-labelledby="whats-new-changelog">
              <h2 id="whats-new-changelog">{WHATS_NEW_TEXT.changelog}</h2>
              {earlier.map((release, i) => (
                <div className="whats-new-release" key={release.version}>
                  <details className="whats-new-entry" data-testid="whats-new-release" data-version={release.version}>
                    <summary>
                      <span>
                        <ReleaseMeta release={release} year={releaseYear(release) !== releaseYear(earlier[i - 1] ?? latest)} />
                        <bdi dir="auto">{release.title}</bdi>
                      </span>
                      <ChevronIcon />
                    </summary>
                    <ReleaseNotes release={release} />
                  </details>
                </div>
              ))}
            </section>
          ) : null}
        </div>
      ) : null}
    </HelpSheetFrame>
  );
}
