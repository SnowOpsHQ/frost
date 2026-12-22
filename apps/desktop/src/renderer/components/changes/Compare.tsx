import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { RANK_VIEW_TEXT, compareHeadline, type CompareAnswer, type CompareMovement, type RankTableRow, type ReadingDate } from '@app/specs/rankings.spec';
import { rankingsActions } from '../../ipc';
import { rankCheckShown } from '../../projects-view';
import { compareEmptyText, compareFeatureRows, compareGaps, compareProblem, compareSideLabel, compareViewRows, defaultComparePicks, featureNotReported, formatWhenRange, inTimeOrder, movementCounts, noReadingsText, rankingsRefusalText, readingDateOptions, searchSummary } from '../../rankings-view';
import { Chip, ChipGroup } from '../Chips';
import { WaitButton } from '../WaitButton';
import '../../rankings.css';

// A project's Compare view (Phase 10 Task 6; acceptance `rankings.feature.md`, The views): two readings
// side by side, the result first (how the site moved in one line, every domain's place and movement
// filtered by chips, the SERP features on each page) and the pickers under it: one search and two of its
// readings, or two different searches (then nothing "moved": each side says its own search). Everything
// from a reading is React text in a `<bdi>`; no inline styles.

function Text({ value, className }: { readonly value: string; readonly className?: string }) {
  return (
    <bdi className={className ?? 'rankings-text'} dir="auto">
      {value}
    </bdi>
  );
}

type Side = 'a' | 'b';

/**
 * One search's readings for a picker: `dates` `undefined` while a new search is read, `null` when the
 * read failed (`problem` says why). A refresh of the same search keeps the dates shown until the new
 * ones arrive. `searchKey` `null`: nothing is read (no search, or the other picker's read is shared).
 */
interface DatesState {
  readonly key: string | null;
  readonly dates: readonly ReadingDate[] | null | undefined;
  readonly problem: string | null;
  /** It has older readings than `dates`. */
  readonly truncated?: boolean;
}

const IDLE_DATES: DatesState = { key: null, dates: undefined, problem: null };

function useReadingDates(projectId: string, searchKey: string | null, refreshKey: unknown): DatesState {
  const [state, setState] = useState<DatesState>(IDLE_DATES);
  useEffect(() => {
    if (searchKey === null) return;
    let live = true;
    setState((current) => (current.key === searchKey ? current : { key: searchKey, dates: undefined, problem: null }));
    void rankingsActions.readingDates(projectId, searchKey).then((answer) => {
      if (!live) return;
      setState(answer?.status === 'ok' ? { key: searchKey, dates: answer.dates, problem: null, truncated: answer.truncated } : { key: searchKey, dates: null, problem: rankingsRefusalText(answer) });
    });
    return () => {
      live = false;
    };
  }, [projectId, searchKey, refreshKey]);
  if (searchKey === null) return IDLE_DATES;
  return state.key === searchKey ? state : { key: searchKey, dates: undefined, problem: null };
}

/** A reading picked, and the search it was picked for. */
interface Pick {
  readonly search: string;
  readonly readingId: string;
}

/** The pick as it stands: `null` once its search is not the one selected, or its reading not in that one's dates. */
const standing = (pick: Pick | null, search: string | null, { dates }: DatesState): Pick | null => (pick !== null && pick.search === search && dates?.some((date) => date.readingId === pick.readingId) ? pick : null);

/** A side's pick once its dates are known: kept while it still stands, else the side's first choice. */
const pickFor = (current: Pick | null, search: string, dates: DatesState, first: string | null): Pick | null => standing(current, search, dates) ?? (first === null ? null : { search, readingId: first });

function SearchSelect({ side, label, searches, searchKey, onSearch }: { readonly side: Side; readonly label: string; readonly searches: readonly RankTableRow[]; readonly searchKey: string | null; readonly onSearch: (key: string) => void }) {
  return (
    <label className="projects-field compare-search">
      <span>{label}</span>
      <select className="projects-select" data-testid={`compare-search-${side}`} value={searchKey ?? ''} aria-disabled={searches.length === 0 || undefined} onChange={(event) => onSearch(event.target.value)}>
        {searches.map((row) => (
          <option key={row.searchKey} value={row.searchKey}>
            {searchSummary(row.params, row.filters)}
          </option>
        ))}
      </select>
    </label>
  );
}

function DateSelect({ side, label, dates, readingId, onDate }: { readonly side: Side; readonly label: string; readonly dates: DatesState; readonly readingId: string | null; readonly onDate: (readingId: string) => void }) {
  return (
    <label className="projects-field compare-date">
      <span>{label}</span>
      <select className="projects-select" data-testid={`compare-date-${side}`} value={readingId ?? ''} aria-disabled={!dates.dates || dates.dates.length === 0 || undefined} onChange={(event) => onDate(event.target.value)}>
        {(dates.dates ?? []).length === 0 ? <option value="">{dates.dates === undefined ? 'Reading…' : (dates.problem ?? RANK_VIEW_TEXT.compareNoDates)}</option> : null}
        {readingDateOptions(dates.dates ?? []).map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function DatesProblem({ side, dates }: { readonly side: Side; readonly dates: DatesState }) {
  if (dates.problem === null) return null;
  return (
    <p className="projects-empty" data-testid={`compare-dates-refused-${side}`}>
      {dates.problem}
    </p>
  );
}

/** A comparison, and whether both sides are the same tracked search (only then is it one moment before the other). */
interface Shown {
  readonly answer: CompareAnswer | null;
  readonly sameSearch: boolean;
}

function Result({ answer, sameSearch }: Shown) {
  const [movement, setMovement] = useState<CompareMovement | null>(null);
  const problem = rankingsRefusalText(answer);
  if (answer === null || answer.status !== 'ok') return <p className="projects-empty">{problem}</p>;
  const { comparison } = answer;
  const names = RANK_VIEW_TEXT.compareSides;
  const columns = sameSearch ? { a: names.before, b: names.after } : { a: names.first, b: names.second };
  const rows = compareViewRows(comparison);
  const empty = compareEmptyText(comparison);
  const movements = movementCounts(rows);
  // A movement this result does not have (chosen on the one before) filters nothing.
  const filter = movements.some((item) => item.movement === movement) ? movement : null;
  const features = compareFeatureRows(comparison);
  const gaps = compareGaps(comparison, columns);
  const a = compareSideLabel(comparison.a);
  const b = compareSideLabel(comparison.b);
  return (
    <div className="compare-result" data-testid="compare-result">
      <div className="compare-head">
        <h4 className="compare-headline" data-testid="compare-headline">
          {compareHeadline(comparison.site, sameSearch)}
        </h4>
        {sameSearch ? (
          <p className="compare-when">
            <Text value={comparison.b.params === null ? a.search : b.search} />, {formatWhenRange(comparison.a.at, comparison.b.at)}
          </p>
        ) : (
          <>
            <dl className="compare-sides">
              {([['a', a], ['b', b]] as const).map(([side, label]) => (
                <div key={side} className="compare-side" data-side={side} data-status={label.status}>
                  <dt>{columns[side]}</dt>
                  <dd>
                    <Text value={label.search} />, {label.when}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="projects-note" data-testid="compare-different">
              {RANK_VIEW_TEXT.compareDifferentNote}
            </p>
          </>
        )}
      </div>
      {gaps.map((gap) => (
        <p key={gap.text} className="rankings-notice" data-testid="compare-gap" data-side={gap.side}>
          {gap.text}
        </p>
      ))}
      {comparison.site === null ? <p className="rankings-notice">{RANK_VIEW_TEXT.noSite}</p> : null}
      {comparison.truncated ? (
        <p className="projects-note" data-testid="compare-truncated">
          {RANK_VIEW_TEXT.compareTruncated}
        </p>
      ) : null}
      {rows.length > 0 ? (
        <>
          <ChipGroup label="Movement">
            <Chip pressed={filter === null} count={String(rows.length)} data-testid="compare-filter" onClick={() => setMovement(null)}>
              {comparison.truncated ? RANK_VIEW_TEXT.compareAllShown : RANK_VIEW_TEXT.compareAll}
            </Chip>
            {movements.map((item) => (
              <Chip key={item.movement} pressed={filter === item.movement} count={String(item.count)} data-testid="compare-filter" data-movement={item.movement} onClick={() => setMovement(item.movement)}>
                {item.label}
              </Chip>
            ))}
          </ChipGroup>
          <div className="rankings-table-wrap">
            <table className="rankings-table compare-table">
              <thead>
                <tr>
                  <th scope="col">Domain</th>
                  <th scope="col" className="rankings-number">
                    {columns.a}
                  </th>
                  <th scope="col" className="rankings-number">
                    {columns.b}
                  </th>
                  <th scope="col">Movement</th>
                </tr>
              </thead>
              <tbody>
                {rows
                  .filter((row) => filter === null || row.movement === filter)
                  .map((row) => (
                    <tr key={row.domain} className="compare-row" data-testid="compare-row" data-domain={row.domain} data-movement={row.movement} data-role={row.role ?? undefined}>
                      <th scope="row">
                        <Text value={row.domain} />
                        {row.roleLabel !== '' ? <span className="compare-role">{row.roleLabel}</span> : null}
                      </th>
                      <td className="rankings-number">{row.a}</td>
                      <td className="rankings-number">{row.b}</td>
                      <td>
                        <span className="compare-movement" data-movement={row.movement}>
                          {row.movementLabel}
                        </span>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      ) : empty !== null ? (
        <p className="projects-empty" data-testid="compare-empty">
          {empty}
        </p>
      ) : null}
      {features.length > 0 ? (
        <div className="rankings-table-wrap">
          <table className="rankings-table compare-features">
            <thead>
              <tr>
                <th scope="col">SERP feature</th>
                <th scope="col">{columns.a}</th>
                <th scope="col">{columns.b}</th>
              </tr>
            </thead>
            <tbody>
              {features.map((feature) => (
                <tr key={feature.type} data-testid="compare-feature" data-feature={feature.type}>
                  <th scope="row">{feature.label}</th>
                  <td>{feature.a}</td>
                  <td>{feature.b}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {featureNotReported(comparison) ? (
            <p className="projects-note" data-testid="compare-feature-note">
              {RANK_VIEW_TEXT.compareFeatureNotReported}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function Compare({ projectId, refreshKey }: { readonly projectId: string; readonly refreshKey: unknown }) {
  const id = useId();
  const [searches, setSearches] = useState<readonly RankTableRow[] | undefined>(undefined);
  /** The project has more searches than these. */
  const [searchesTruncated, setSearchesTruncated] = useState(false);
  const [tableProblem, setTableProblem] = useState<string | null>(null);
  const [searchA, setSearchA] = useState<string | null>(null);
  const [searchB, setSearchB] = useState<string | null>(null);
  const [pickedA, setPickA] = useState<Pick | null>(null);
  const [pickedB, setPickB] = useState<Pick | null>(null);
  /** Two different searches are being compared (else one search and two of its readings). */
  const [two, setTwo] = useState(false);
  const [shown, setShown] = useState<Shown | undefined>(undefined);
  const [comparing, setComparing] = useState(false);
  /** The view's first pair was compared, or the user chose something: from then on only Compare compares. */
  const started = useRef(false);

  // The tracked searches (the rows do not depend on the range: the shortest is the lightest read). A
  // refresh that fails keeps the list shown and says why.
  useEffect(() => {
    let live = true;
    void rankingsActions.table({ projectId, range: '7d' }).then((next) => {
      if (!live) return;
      if (next?.status !== 'ok') return setTableProblem(rankingsRefusalText(next));
      const rows = next.rows;
      setTableProblem(null);
      setSearches(rows);
      setSearchesTruncated(next.truncated);
      const first = rows.find((row) => row.latest !== null)?.searchKey ?? rows[0]?.searchKey ?? null;
      const known = (key: string | null) => key !== null && rows.some((row) => row.searchKey === key);
      setSearchA((current) => (known(current) ? current : first));
      setSearchB((current) => (known(current) ? current : first));
    });
    return () => {
      live = false;
    };
  }, [projectId, refreshKey]);

  // One search on both sides: one read of its dates.
  const shared = searchA !== null && searchA === searchB;
  const datesA = useReadingDates(projectId, searchA, refreshKey);
  const ownDatesB = useReadingDates(projectId, shared ? null : searchB, refreshKey);
  const datesB = shared ? datesA : ownDatesB;
  // Each side's pick once its dates are known (one search: A the second-newest, B the newest). While
  // dates are read again the picks stay; a failed read clears them, and so does another search.
  useEffect(() => {
    const list = datesA.dates;
    if (searchA === null || list === undefined) return;
    setPickA((current) => (list === null ? null : pickFor(current, searchA, datesA, shared ? defaultComparePicks(list).a : (list[0]?.readingId ?? null))));
  }, [searchA, datesA, shared]);
  useEffect(() => {
    const list = datesB.dates;
    if (searchB === null || list === undefined) return;
    setPickB((current) => (list === null ? null : pickFor(current, searchB, datesB, defaultComparePicks(list).b)));
  }, [searchB, datesB]);
  const pickA = standing(pickedA, searchA, datesA);
  const pickB = standing(pickedB, searchB, datesB);
  /** The picks as they are now, for an answer that arrives after they changed. */
  const picks = useRef({ a: pickA?.readingId, b: pickB?.readingId });
  picks.current = { a: pickA?.readingId, b: pickB?.readingId };

  const problem = compareProblem(pickA?.readingId ?? null, pickB?.readingId ?? null);
  const compare = async () => {
    if (pickA === null || pickB === null || problem !== null) return;
    started.current = true;
    const sameSearch = pickA.search === pickB.search;
    const asked = sameSearch ? inTimeOrder(pickA.readingId, pickB.readingId, datesA.dates ?? []) : { a: pickA.readingId, b: pickB.readingId };
    // Before is the earlier reading, whichever way round they were picked.
    setPickA({ search: pickA.search, readingId: asked.a });
    setPickB({ search: pickB.search, readingId: asked.b });
    picks.current = asked;
    setComparing(true);
    try {
      const next = await rankingsActions.compare(projectId, asked.a, asked.b);
      // The picks moved on while it was read: that answer is not of what is picked now.
      if (picks.current.a === asked.a && picks.current.b === asked.b) setShown({ answer: next, sameSearch });
    } finally {
      setComparing(false);
    }
  };
  // The view opens on its first pair already compared.
  const compareFirst = useEffectEvent(() => {
    if (!started.current) void compare();
  });
  useEffect(() => {
    if (problem === null) compareFirst();
  }, [problem]);

  const choose = (side: Side, key: string) => {
    started.current = true;
    if (side === 'a' || !two) setSearchA(key);
    if (side === 'b' || !two) setSearchB(key);
  };
  const chooseDate = (side: Side, readingId: string) => {
    started.current = true;
    const search = side === 'a' ? searchA : searchB;
    if (search !== null) (side === 'a' ? setPickA : setPickB)({ search, readingId });
  };
  const switchMode = () => {
    started.current = true;
    setTwo(!two);
    // Back to one search: the first one's, on both sides.
    if (two && searchA !== searchB) {
      setSearchB(searchA);
      setPickA(null);
      setPickB(null);
    }
  };
  const names = RANK_VIEW_TEXT.compareSides;

  return (
    <section className="compare" data-testid="compare-view" aria-label="Compare searches">
      {tableProblem !== null ? (
        <p className="projects-empty" data-testid="compare-refused">
          {tableProblem}
        </p>
      ) : null}
      {tableProblem === null && searches !== undefined && searches.length === 0 ? <p className="rankings-notice">{noReadingsText(rankCheckShown())}</p> : null}
      {shown !== undefined ? <Result answer={shown.answer} sameSearch={shown.sameSearch} /> : null}
      <section className="compare-pickers" data-testid="compare-pickers" data-two={two ? 'true' : undefined} aria-labelledby={`${id}-other`}>
        <div className="compare-pickers-head">
          <h4 className="rankings-series-title" id={`${id}-other`}>
            {RANK_VIEW_TEXT.compareOther}
          </h4>
          <WaitButton type="button" className="projects-link-button" data-testid="compare-mode" waiting={(searches ?? []).length < 2} onClick={switchMode}>
            {two ? RANK_VIEW_TEXT.compareOneSearch : RANK_VIEW_TEXT.compareDifferentSearch}
          </WaitButton>
        </div>
        <SearchSelect side="a" label={two ? names.first : 'Search'} searches={searches ?? []} searchKey={searchA} onSearch={(key) => choose('a', key)} />
        <DateSelect side="a" label={two ? names.firstReading : names.before} dates={datesA} readingId={pickA?.readingId ?? null} onDate={(readingId) => chooseDate('a', readingId)} />
        {two ? <SearchSelect side="b" label={names.second} searches={searches ?? []} searchKey={searchB} onSearch={(key) => choose('b', key)} /> : null}
        <DateSelect side="b" label={two ? names.secondReading : names.after} dates={datesB} readingId={pickB?.readingId ?? null} onDate={(readingId) => chooseDate('b', readingId)} />
        {searchesTruncated ? (
          <p className="projects-note" data-testid="compare-searches-truncated">
            {RANK_VIEW_TEXT.compareSearchesTruncated}
          </p>
        ) : null}
        {datesA.truncated === true || datesB.truncated === true ? (
          <p className="projects-note" data-testid="compare-dates-truncated">
            {RANK_VIEW_TEXT.compareDatesTruncated}
          </p>
        ) : null}
        <DatesProblem side="a" dates={datesA} />
        {shared ? null : <DatesProblem side="b" dates={datesB} />}
        <div className="compare-actions">
          <WaitButton type="button" className="panel-button panel-button-primary" data-testid="compare-run" waiting={problem !== null || comparing} onClick={() => void compare()}>
            <span>Compare</span>
          </WaitButton>
          {problem !== null && searches && searches.length > 0 ? <p className="projects-note">{problem}</p> : null}
        </div>
      </section>
    </section>
  );
}
