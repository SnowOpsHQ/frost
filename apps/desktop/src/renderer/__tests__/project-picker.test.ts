// @vitest-environment jsdom
// Acceptance: specs/projects.feature.md (Changes panel: picker-refresh-never-outlives-the-picker)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { UNFILED_PROJECT_ID } from '@app/specs/capture-db.spec';
import type { ProjectSummary, ProjectsAnswer } from '@app/specs/projects.spec';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
}
const deferred = <T>(): Deferred<T> => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
};
const lists: Deferred<ProjectsAnswer | Promise<never>>[] = [];
const forPages: Deferred<ProjectsAnswer | Promise<never>>[] = [];
vi.mock('../ipc', () => ({
  ipc: {
    projects: {
      list: { query: () => (lists.push(deferred()), lists.at(-1)!.promise) },
      forPage: { query: () => (forPages.push(deferred()), forPages.at(-1)!.promise) },
    },
  },
}));

const { ProjectPicker } = await import('../components/changes/ProjectPicker');
const { captureProject, setCaptureProject } = await import('../components/changes/capture-project');
const { notifyProjectsChanged } = await import('../components/changes/projects-sheet');

const project = (id: string): ProjectSummary => ({ id, name: id, unfiled: false, renderProfile: null, retention: { mode: 'forever', value: null }, favorite: false, site: null, createdAt: 0, lastCapturedAt: null, cadence: 'off', autoCapture: false, due: false, pageCount: 0, searchCount: 0 });
const P = '01890a5d-ac96-774b-bcce-b302099a8057';

let root: Root;
beforeEach(() => {
  lists.length = 0;
  forPages.length = 0;
  root = createRoot(document.createElement('div'));
});
afterEach(() => {
  setCaptureProject(undefined);
});

test('picker-refresh-never-outlives-the-picker', async () => {
  act(() => root.render(createElement(ProjectPicker, { url: 'https://example.com/a' })));
  await act(async () => {
    lists[0]!.resolve({ projects: [] });
    forPages[0]!.resolve({ projects: [] });
  });
  expect(captureProject()).toBeUndefined();
  // The sheet changed the projects: a refresh starts, and the panel goes before it answers.
  act(() => notifyProjectsChanged());
  expect(lists).toHaveLength(2);
  act(() => root.unmount());
  await act(async () => {
    lists[1]!.resolve({ projects: [project(P)] });
    forPages[1]!.resolve({ projects: [project(P)] });
  });
  // Its answer never sets the capture destination the picker gave back.
  expect(captureProject()).toBeUndefined();
});

test('picker-keeps-its-choice-when-the-projects-were-not-read', async () => {
  act(() => root.render(createElement(ProjectPicker, { url: 'https://example.com/a' })));
  await act(async () => {
    lists[0]!.resolve({ projects: [project(P)] });
    forPages[0]!.resolve({ projects: [project(P)] });
  });
  expect(captureProject()).toBe(P);
  // A read that failed is not "no projects": captures still go where they went.
  act(() => notifyProjectsChanged());
  await act(async () => {
    lists[1]!.resolve({ projects: [], unread: true });
    forPages[1]!.resolve({ projects: [], unread: true });
  });
  expect(captureProject()).toBe(P);
  act(() => root.unmount());
});

// spec: specs/projects.feature.md — A list may be cut (absence from it is not a deleted project)
test('picker-keeps-a-project-a-cut-list-does-not-have', async () => {
  const other = '01890a5d-ac96-774b-bcce-b302099a8058';
  const host = document.createElement('div');
  root = createRoot(host);
  const names = () => [...host.querySelectorAll('option')].map((option) => option.textContent);
  act(() => root.render(createElement(ProjectPicker, { url: 'https://example.com/a' })));
  // The page's own project is not among the ones listed: it is offered, and the default.
  await act(async () => {
    lists[0]!.resolve({ projects: [project(other)], truncated: true });
    forPages[0]!.resolve({ projects: [project(P)] });
  });
  expect(captureProject()).toBe(P);
  expect(names()).toEqual([other, P]);
  // One chosen in the sheet, listed nowhere: it stays while the list is cut, and goes once it is whole.
  const chosen = '01890a5d-ac96-774b-bcce-b302099a8059';
  const select = host.querySelector('select')!;
  const read = async (index: number, answer: ProjectsAnswer) => {
    act(() => notifyProjectsChanged());
    await act(async () => {
      lists[index]!.resolve(answer);
      forPages[index]!.resolve({ projects: [project(P)] });
    });
  };
  await read(1, { projects: [project(other), project(chosen)], truncated: true });
  await act(async () => {
    select.value = chosen;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await read(2, { projects: [project(other)], truncated: true });
  expect(captureProject()).toBe(chosen);
  await read(3, { projects: [project(other)] });
  expect(captureProject()).toBe(P);
  act(() => root.unmount());
});

test('picker-takes-each-answer-for-itself', async () => {
  const other = '01890a5d-ac96-774b-bcce-b302099a8058';
  const unread: ProjectsAnswer = { projects: [], unread: true };
  const every: ProjectsAnswer = { projects: [{ ...project(UNFILED_PROJECT_ID), name: 'Unfiled', unfiled: true }, project(P), project(other)] };
  const host = document.createElement('div');
  root = createRoot(host);
  const names = () => [...host.querySelectorAll('option')].map((option) => option.textContent);
  const said = () => host.querySelector('[data-testid="changes-projects-failed"]')?.textContent ?? null;
  /** Answers the last read. */
  const answered = (all: ProjectsAnswer | Promise<never>, page: ProjectsAnswer | Promise<never>) =>
    act(async () => {
      lists.at(-1)!.resolve(all);
      forPages.at(-1)!.resolve(page);
      // A call that fails takes a few turns more to say so.
      await new Promise((settled) => setTimeout(settled));
    });
  const again = () => act(() => notifyProjectsChanged());
  act(() => root.render(createElement(ProjectPicker, { url: 'https://example.com/a' })));
  // The projects are there, the page's own is not known: all of them are offered, and that is said.
  await answered(every, unread);
  expect(names()).toEqual(['Unfiled', P, other]);
  expect(captureProject()).toBeUndefined();
  expect(said()).toMatch(/^This page’s own project could not be worked out\. Saves go to Unfiled\./);
  // One the user chose stays, whichever of the two is read, or fails.
  const select = host.querySelector('select')!;
  await act(async () => {
    select.value = other;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  again();
  await answered(every, Promise.reject(new Error('gone')));
  expect([captureProject(), names()]).toEqual([other, ['Unfiled', P, other]]);
  expect(said()).toContain(`could not be worked out. Saves go to ${other}.`);
  again();
  await answered(unread, { projects: [project(P)] });
  expect([captureProject(), names()]).toEqual([other, ['Unfiled', P, other]]);
  expect(said()).toMatch(/^Projects could not be read\. /);
  again();
  await answered(every, { projects: [project(P)] });
  expect([captureProject(), said()]).toEqual([other, null]);
  act(() => root.unmount());
  // Without the list the page's own project is still offered, and is the default.
  root = createRoot(host);
  act(() => root.render(createElement(ProjectPicker, { url: 'https://example.com/a' })));
  await answered(Promise.reject(new Error('gone')), { projects: [project(P)] });
  expect(captureProject()).toBe(P);
  expect(names()).toEqual(['Unfiled', P]);
  expect(said()).toMatch(/^Projects could not be read\. /);
  act(() => root.unmount());
});
