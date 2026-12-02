import { useCallback, useRef, useState, type ReactNode } from 'react';
import { ISSUE_SEVERITY_LABELS, SURFACE_TEST_IDS, type AgentSurfaceItem, type AgentSurfaceView, type IssueSeverity, type MetricTone } from '@app/specs/agent-surfaces.spec';
import { Queue, QueueItem, QueueItemContent, QueueItemDescription, QueueList, QueueSectionLabel } from '../ai-elements/queue';
import { Suggestion, Suggestions } from '../ai-elements/suggestion';
import { Badge, type BadgeProps } from '../ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import './agent-surface.tw.css';

// A card the agent drew (`agent-surfaces.feature.md`, The panel; plan `docs/plans/agent-surfaces.md`, Decisions 4,
// 9, 11 and 14): main's checked and resolved view, drawn with the vendored shadcn AI components. A metric is a
// Card, an issue list a Queue with a Badge per severity, and each run of suggestions a row of Suggestion pills.
// Every value is a React text child (page text can reach any of them: markup stays text). The module is loaded
// on demand (`AgentToolCard`), so neither it nor its Tailwind stylesheet is in the chrome's first load, and it
// imports no A2UI package and no Zod.
//
// A press sends the pill's label and nothing else: `onPress(label)` answers whether a turn started. The surface's
// suggestions latch at once (two quick presses send once); they stay disabled once a turn started and come back
// if the send was refused (busy, no key, not entitled), so a refused press never leaves a dead card.

const TONE: { readonly [T in MetricTone]: string } = { neutral: '', good: 'tw:text-ok-ink', warn: 'tw:text-warn-ink', bad: 'tw:text-danger-ink' };
const SEVERITY: { readonly [S in IssueSeverity]: NonNullable<BadgeProps['variant']> } = { error: 'destructive', warning: 'warning', notice: 'secondary' };

type Metric = Extract<AgentSurfaceItem, { kind: 'metric' }>;
type Issues = Extract<AgentSurfaceItem, { kind: 'issues' }>;
type SuggestionItem = Extract<AgentSurfaceItem, { kind: 'suggestion' }>;

function MetricTile({ item }: { readonly item: Metric }) {
  return (
    <Card data-testid={SURFACE_TEST_IDS.metric} data-tone={item.tone}>
      <CardHeader>
        <CardDescription>{item.label}</CardDescription>
        <CardTitle className={TONE[item.tone]}>{item.value}</CardTitle>
      </CardHeader>
      {item.caption !== null ? <CardContent className="tw:text-xs tw:text-muted-foreground">{item.caption}</CardContent> : null}
    </Card>
  );
}

function IssueList({ item }: { readonly item: Issues }) {
  return (
    <Queue data-testid={SURFACE_TEST_IDS.issues}>
      {item.heading !== null ? <QueueSectionLabel>{item.heading}</QueueSectionLabel> : null}
      <QueueList>
        {item.issues.map((issue, index) => (
          <QueueItem key={index} data-testid={SURFACE_TEST_IDS.issue} data-severity={issue.severity}>
            <Badge variant={SEVERITY[issue.severity]}>{ISSUE_SEVERITY_LABELS[issue.severity]}</Badge>
            <div className="tw:flex tw:min-w-0 tw:grow tw:flex-col tw:gap-0.5">
              <QueueItemContent>{issue.title}</QueueItemContent>
              {issue.detail !== null ? <QueueItemDescription>{issue.detail}</QueueItemDescription> : null}
            </div>
          </QueueItem>
        ))}
      </QueueList>
    </Queue>
  );
}

/** The items in the root's order, with each run of suggestions gathered into one row. */
function groups(items: readonly AgentSurfaceItem[]): readonly (Metric | Issues | readonly SuggestionItem[])[] {
  const out: (Metric | Issues | SuggestionItem[])[] = [];
  for (const item of items) {
    const last = out.at(-1);
    if (item.kind !== 'suggestion') out.push(item);
    else if (Array.isArray(last)) last.push(item);
    else out.push([item]);
  }
  return out;
}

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
      {groups(surface.items).map((group): ReactNode => {
        if (Array.isArray(group)) {
          const row = group as readonly SuggestionItem[];
          return (
            <Suggestions key={row[0]!.id}>
              {row.map((item) => (
                <Suggestion key={item.id} data-testid={SURFACE_TEST_IDS.suggestion} suggestion={item.label} disabled={!live} onClick={press} />
              ))}
            </Suggestions>
          );
        }
        const item = group as Metric | Issues;
        return item.kind === 'metric' ? <MetricTile key={item.id} item={item} /> : <IssueList key={item.id} item={item} />;
      })}
    </div>
  );
}
