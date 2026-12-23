import { useCallback, useRef, useState, type ComponentProps } from 'react';
import { ISSUE_SEVERITY_LABELS, SURFACE_TEST_IDS, type AgentSurfaceItem, type AgentSurfaceView, type IssueSeverity, type MetricTone } from '@app/specs/agent-surfaces.spec';
import { AGENT_POLISH_TEST_IDS, AGENT_REPLY_WORDS } from '@app/specs/agent-panel.spec';
import { StatusMark } from '../StatusMark';
import { Suggestion } from '../ai-elements/suggestion';

// A card the agent drew (`agent-surfaces.feature.md`, The panel; plan `docs/plans/agent-surfaces.md`, Decisions 4,
// 9, 11 and 14; docs/plans/surface-polish.md, PR 11): main's checked and resolved view. Each run of metrics and
// issue lists is one card of rows, an issue list's most serious first, its severity a mark and a word; each run of
// suggestions is a list under "Ask next".
// Every value is a React text child (page text can reach any of them: markup stays text). The module is loaded
// on demand (`AgentChat`), and its utilities are the panel's (`agent-panel.tw.css`); it
// imports no A2UI package and no Zod.
//
// A press sends the pill's label and nothing else: `onPress(label)` answers whether a turn started. The surface's
// suggestions latch at once (two quick presses send once); they stay disabled once a turn started and come back
// if the send was refused (busy, no key, not entitled), so a refused press never leaves a dead card.

const MARK: { readonly [S in IssueSeverity]: ComponentProps<typeof StatusMark>['status'] } = { error: 'error', warning: 'warning', notice: 'info' };
const ORDER: { readonly [S in IssueSeverity]: number } = { error: 0, warning: 1, notice: 2 };

const TONE: { readonly [T in MetricTone]: ComponentProps<typeof StatusMark>['status'] | null } = { neutral: null, good: 'pass', warn: 'warning', bad: 'error' };

type Metric = Extract<AgentSurfaceItem, { kind: 'metric' }>;
type Issues = Extract<AgentSurfaceItem, { kind: 'issues' }>;
type SuggestionItem = Extract<AgentSurfaceItem, { kind: 'suggestion' }>;

function MetricRow({ item }: { readonly item: Metric }) {
  const mark = TONE[item.tone];
  return (
    <div className="agent-row agent-metric" data-testid={SURFACE_TEST_IDS.metric} data-tone={item.tone}>
      <span className="agent-metric-label">{item.label}</span>
      <span className="agent-metric-figure">
        {mark !== null ? <StatusMark status={mark} /> : null}
        <span className="agent-metric-value">{item.value}</span>
        {item.caption !== null ? <span className="agent-row-help">{item.caption}</span> : null}
      </span>
    </div>
  );
}

function IssueList({ item }: { readonly item: Issues }) {
  const issues = [...item.issues].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  return (
    <div className="agent-issues" data-testid={SURFACE_TEST_IDS.issues}>
      {item.heading !== null ? <p className="agent-row agent-issues-heading">{item.heading}</p> : null}
      <ul className="agent-rows">
        {issues.map((issue, index) => (
          <li key={index} className="agent-row agent-issue" data-testid={SURFACE_TEST_IDS.issue} data-severity={issue.severity}>
            <StatusMark status={MARK[issue.severity]} />
            <div className="agent-row-text">
              <span className="agent-row-label">{issue.title}</span>
              {issue.detail !== null ? <span className="agent-row-help">{issue.detail}</span> : null}
            </div>
            <span className="agent-row-value">{ISSUE_SEVERITY_LABELS[issue.severity]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The items in the root's order: each run of metrics and issue lists one card, each run of suggestions one list. */
function groups(items: readonly AgentSurfaceItem[]): readonly (readonly (Metric | Issues)[] | readonly SuggestionItem[])[] {
  const out: AgentSurfaceItem[][] = [];
  for (const item of items) {
    const last = out.at(-1);
    if (last !== undefined && (last[0]!.kind === 'suggestion') === (item.kind === 'suggestion')) last.push(item);
    else out.push([item]);
  }
  return out as (Metric | Issues)[][] | SuggestionItem[][];
}

const isSuggestions = (group: readonly AgentSurfaceItem[]): group is readonly SuggestionItem[] => group[0]!.kind === 'suggestion';

export interface AgentSurfaceProps {
  readonly surface: AgentSurfaceView;
  /** Whether a press may send now (no turn runs anywhere and no user message follows the surface). */
  readonly enabled: boolean;
  /** Sends `label` as the user's next message; answers whether a turn started. */
  readonly onPress: (label: string) => Promise<boolean>;
}

export default function AgentSurface({ surface, enabled, onPress }: AgentSurfaceProps) {
  // `latched` is read and set in the click itself, so a second press before React re-renders sends nothing.
  const latched = useRef(false);
  const [held, setHeld] = useState(false);
  const press = useCallback(
    (label: string) => {
      if (!enabled || latched.current) return;
      latched.current = true;
      setHeld(true);
      void onPress(label)
        .catch(() => false)
        .then((started) => {
          if (started) return;
          latched.current = false;
          setHeld(false);
        });
    },
    [enabled, onPress],
  );
  const live = enabled && !held;
  return (
    <div className="tw:flex tw:flex-col tw:gap-2 tw:wrap-anywhere" data-testid={SURFACE_TEST_IDS.surface} data-surface={surface.surfaceId}>
      {groups(surface.items).map((group) =>
        isSuggestions(group) ? (
          <div key={group[0]!.id} className="agent-ask-next" data-testid={AGENT_POLISH_TEST_IDS.askNext}>
            <p className="agent-caps">{AGENT_REPLY_WORDS.askNext}</p>
            <ul>
              {group.map((item) => (
                <li key={item.id}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 19V6M7 11l5-5 5 5" />
                  </svg>
                  <Suggestion variant="ghost" data-testid={SURFACE_TEST_IDS.suggestion} suggestion={item.label} disabled={!live} onClick={press} />
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div key={group[0]!.id} className="agent-card">
            {group.map((item) => (item.kind === 'metric' ? <MetricRow key={item.id} item={item} /> : <IssueList key={item.id} item={item} />))}
          </div>
        ),
      )}
    </div>
  );
}
