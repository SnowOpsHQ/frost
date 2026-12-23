import { useCallback, useEffect, useEffectEvent, useSyncExternalStore } from 'react';
import type { KeptChange } from '../../projects-view';

// The writes to projects that main has not answered yet, and what it answered (acceptance
// `projects.feature.md`, A write under way is the project's; per window). They are kept here, above the
// views and the sheet: a control that comes back (another view, another project, the sheet closed and
// opened again) waits for the same answer, and the answer reaches the sheet that is open then.

/** How many writes are under way, by project and setting. */
const underWay = new Map<string, number>();
const listeners = new Set<() => void>();
const sheets = new Set<(projectId: string, kept: KeptChange | undefined) => void>();
const lines = new Set<(project: Named, text: string) => void>();

/** The project a line is about, by the name it had when the write began. */
export interface Named {
  readonly id: string;
  readonly name: string;
}

function count(key: string, by: 1 | -1): void {
  const now = (underWay.get(key) ?? 0) + by;
  if (now === 0) underWay.delete(key);
  else underWay.set(key, now);
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Whether `setting` of the project (`null`: of every one) is being written, and how to write it: under
 * way until `write` ends, so what `write` says was kept is stored before the controls are free again.
 */
export function useWriting(projectId: string | null, setting: string): readonly [boolean, <T>(write: () => Promise<T>) => Promise<T>] {
  const key = `${projectId ?? ''} ${setting}`;
  const writing = useSyncExternalStore(subscribe, () => underWay.has(key));
  const during = useCallback(
    async <T>(write: () => Promise<T>): Promise<T> => {
      count(key, 1);
      try {
        return await write();
      } finally {
        count(key, -1);
      }
    },
    [key],
  );
  return [writing, during];
}

/** Says that main answered a write to `projectId`, and what it kept: the open sheet shows it and reads again. */
export function projectWritten(projectId: string, kept?: KeptChange): void {
  for (const sheet of [...sheets]) sheet(projectId, kept);
}

/** The sheet, while it is open: told of every answered write, also of one begun in a sheet closed since. */
export function useProjectWritten(onWritten: (projectId: string, kept: KeptChange | undefined) => void): void {
  const written = useEffectEvent(onWritten);
  useEffect(() => {
    const sheet = (projectId: string, kept: KeptChange | undefined) => written(projectId, kept);
    sheets.add(sheet);
    return () => {
      sheets.delete(sheet);
    };
  }, []);
}

/** Says a line about `project` in the sheet that is open: also of a write begun in a sheet closed since. */
export function sayOfProject(project: Named, text: string): void {
  for (const line of [...lines]) line(project, text);
}

/** The sheet, while it is open: told every line said about a project. */
export function useSaidOfProject(onSaid: (project: Named, text: string) => void): void {
  const said = useEffectEvent(onSaid);
  useEffect(() => {
    const line = (project: Named, text: string) => said(project, text);
    lines.add(line);
    return () => {
      lines.delete(line);
    };
  }, []);
}
