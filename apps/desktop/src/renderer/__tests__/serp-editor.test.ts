// @vitest-environment jsdom
// Acceptance: specs/serp-panels.feature.md (Edit search), specs/surface-parts.feature.md (An answer is of one page)
import { act, createElement } from 'react';
import { beforeEach, expect, test, vi } from 'vitest';
import type { AddQueryAnswer, ProjectSummary, ProjectsAnswer } from '@app/specs/projects.spec';
import { later, panelHost } from './panel-cases';
import { readingOf, searchUrl, snapshotOf } from './search-panels-fixtures';

type Asked<I, A> = { readonly input: I; readonly answer: (value: A) => void; readonly fail: (reason: unknown) => void };
const main = vi.hoisted(() => ({ projects: [] as unknown[], save: [] as unknown[], navigate: [] as unknown[] }));
vi.mock('../ipc', () => {
  const kept = (list: unknown[]) => (input: unknown) => {
    const asked = later<unknown>();
    list.push({ input, answer: asked.answer, fail: asked.fail });
    return asked.promise;
  };
  return { actions: { navigate: kept(main.navigate) }, ipc: { projects: { list: { query: kept(main.projects) }, addSearch: { mutate: kept(main.save) } } } };
});
const { SearchTools } = await import('../components/seo/SerpEditor');

const { draw, one, press, goElsewhere, focused, elsewhere } = panelHost();
const reads = main.projects as Asked<undefined, ProjectsAnswer>[];
const saves = main.save as Asked<{ projectId: string }, AddQueryAnswer>[];
const navigations = main.navigate as Asked<string, boolean>[];
const project = (id: string): ProjectSummary => ({ id, name: `Project ${id}`, unfiled: false, favorite: false, createdAt: 1 }) as unknown as ProjectSummary;
const listed = (...ids: string[]) => act(async () => reads.at(-1)!.answer({ projects: ids.map(project) }));
const show = (query = 'tea') =>
  draw(createElement(SearchTools, { state: readingOf(snapshotOf(query, ['a.example']), 1, 1, searchUrl(query)), open: true, onOpen: () => undefined, children: (edit, editor) => createElement('div', null, edit, editor) }));
const choose = (el: HTMLElement | null, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value);
    el!.dispatchEvent(new Event('change', { bubbles: true }));
  });

beforeEach(async () => {
  for (const list of Object.values(main)) list.length = 0;
  await show();
});

test('track-takes-the-focus-it-was-opened-with', async () => {
  await press(one('serp-track-open'));
  await listed('a', 'b');
  expect(focused()).toBe(one('serp-track-project'));
  // Gone elsewhere while the projects are read, the user stays there.
  await press(one('serp-track-cancel'));
  await press(one('serp-track-open'));
  await goElsewhere();
  await listed('a', 'b');
  expect(one('serp-track-project')).not.toBeNull();
  expect(focused()).toBe(elsewhere());
});

test('track-says-which-project-it-saved-to', async () => {
  await press(one('serp-track-open'));
  await listed('a', 'b');
  await press(one('serp-track-save'));
  await choose(one('serp-track-project'), 'b');
  await act(async () => saves[0]!.answer({ status: 'added', query: { id: 'q' } }));
  expect(saves[0]!.input.projectId).toBe('a');
  // Beside B, A's answer names A.
  expect(one('serp-track-message')!.textContent).toBe('Project a: Search saved to the project.');
  await choose(one('serp-track-project'), 'a');
  expect(one('serp-track-message')!.textContent).toBe('Search saved to the project.');
  await press(one('serp-track-save'));
  expect(one('serp-track-message')!.textContent).toBe('');
});

test('track-says-when-projects-cannot-be-read', async () => {
  await press(one('serp-track-open'));
  await act(async () => reads[0]!.answer({ projects: [], failed: true }));
  expect(one('serp-track')!.textContent).toContain('Projects could not be read.');
  expect(one('serp-track')!.textContent).not.toContain('Create a project');
  await press(one('serp-track-retry'));
  await act(async () => reads[1]!.fail(new Error('gone')));
  expect(one('serp-track')!.textContent).not.toContain('Create a project');
  await press(one('serp-track-retry'));
  await listed('a');
  // The button pressed is gone: what it brought takes its focus.
  expect(focused()).toBe(one('serp-track-project'));
  await press(one('serp-track-cancel'));
  await press(one('serp-track-open'));
  await listed();
  expect(one('serp-track')!.textContent).toContain('Create a project first');
});

test('apply-leaves-what-was-done-since', async () => {
  await press(one('serp-edit-open'));
  await press(one('serp-edit-apply'));
  await goElsewhere();
  await act(async () => navigations[0]!.answer(true));
  expect(one('serp-editor')).toBeNull();
  expect(focused()).toBe(elsewhere());
  // Focus left where it was goes back to Edit.
  await press(one('serp-edit-open'));
  await press(one('serp-edit-apply'));
  await act(async () => navigations[1]!.answer(true));
  expect(focused()).toBe(one('serp-edit-open'));
  // Closed and Track opened meanwhile: Track stays.
  await press(one('serp-edit-open'));
  await press(one('serp-edit-apply'));
  await press(one('serp-edit-cancel'));
  await press(one('serp-track-open'));
  await act(async () => navigations[2]!.answer(true));
  expect(one('serp-track')).not.toBeNull();
  // Other settings since: the failure was not theirs.
  await press(one('serp-edit-open'));
  await press(one('serp-edit-apply'));
  await choose(one('serp-editor')!.querySelector('select[data-testid*="hl"], select:last-of-type'), 'de');
  await act(async () => navigations[3]!.answer(false));
  expect(one('serp-edit-flash')!.textContent).toBe('');
});
