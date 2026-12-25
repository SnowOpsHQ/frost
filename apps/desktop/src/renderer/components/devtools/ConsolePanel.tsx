import { useMemo, useState } from 'react';
import type { ConsoleEntry, ConsoleLevel } from '@app/specs/devtools.spec';
import { CONSOLE_LEVELS_WORST_FIRST, shortName, worstFirst } from '../../devtools-view';
import { useDevtoolsData } from '../../hooks/useDevtools';
import { formatCount } from '../../seo-view';
import { Chip, ChipGroup } from '../Chips';
import { devtoolsApi } from './api';
import type { DevtoolsPanelProps } from './DevtoolsDrawer';
import { Level, LEVEL_LABELS } from './Level';

// The Console tab (spec `devtools.feature.md`, Console): the tab's console messages for its current
// document, deduplicated with a count, capped by main; the worst level first. Every message is inert
// text (a text node, never markup); nothing can be typed or run here.

const NO_ENTRIES: readonly ConsoleEntry[] = [];
// Keep native row groups and every entry in the DOM. Only long logs need separate layout boundaries.
const GROUP_SIZE = 32;

export function ConsolePanel({ tab, version }: DevtoolsPanelProps) {
  const answer = useDevtoolsData(devtoolsApi.console, tab.id, String(version), '', String(tab.documentSeq));
  const log = answer === 'failed' ? null : answer;
  const [level, setLevel] = useState<ConsoleLevel | 'all'>('all');
  const entries = log?.status === 'ready' ? log.entries : NO_ENTRIES;
  const sorted = useMemo(() => worstFirst(entries), [entries]);
  const ofLevel = (l: ConsoleLevel | 'all') => (l === 'all' ? sorted : sorted.filter((e) => e.level === l));
  const shown = ofLevel(level);
  const groups: ConsoleEntry[][] = [];
  for (let i = 0; i < shown.length; i += GROUP_SIZE) groups.push(shown.slice(i, i + GROUP_SIZE));
  return (
    <div className="devtools-console" data-testid="devtools-console">
      <div className="devtools-toolbar">
        <ChipGroup label="Level">
          {(['all', ...CONSOLE_LEVELS_WORST_FIRST] as const).map((l) => (
            <Chip key={l} data-testid="devtools-console-level" data-level={l} pressed={l === level} count={formatCount(ofLevel(l).length)} onClick={() => setLevel(l)}>
              {l === 'all' ? 'All' : LEVEL_LABELS[l]}
            </Chip>
          ))}
        </ChipGroup>
        <span className="devtools-count" aria-live="polite">
          {log?.status === 'ready' ? `${log.total} ${log.total === 1 ? 'message' : 'messages'}, ${entries.length} distinct` : ''}
          {log?.status === 'ready' && log.dropped > 0 ? ` (${log.dropped} more not kept)` : ''}
        </span>
      </div>
      {shown.length === 0 ? (
        <p className="devtools-empty">{entries.length === 0 ? 'No console messages on this page.' : 'No messages at this level.'}</p>
      ) : (
        <div className="devtools-table-wrap">
          <table className="devtools-table devtools-console-table" data-long={groups.length > 1 || undefined}>
            <thead>
              <tr>
                <th scope="col">Level</th>
                <th scope="col">Times</th>
                <th scope="col">Message</th>
                <th scope="col">Source</th>
              </tr>
            </thead>
            {groups.map((group, index) => (
              <tbody key={index}>
                {group.map((entry) => (
                  <tr key={entry.key} className="devtools-row devtools-console-row" data-testid="devtools-console-row" data-level={entry.level}>
                    <td>
                      <Level level={entry.level} />
                    </td>
                    <td data-testid="devtools-console-count">{entry.count}</td>
                    <td className="devtools-console-message" data-testid="devtools-console-message">
                      {entry.message}
                      {entry.truncated ? <span className="devtools-muted"> (cut)</span> : null}
                    </td>
                    <td className="devtools-console-source" title={entry.source}>
                      <bdi>{entry.source === '' ? '' : `${shortName(entry.source)}:${entry.line}`}</bdi>
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </div>
  );
}
