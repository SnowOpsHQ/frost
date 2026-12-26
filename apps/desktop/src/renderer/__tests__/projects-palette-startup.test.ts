// @vitest-environment jsdom
// specs/desktop-performance.feature.md — project-check-before-reports
import { expect, test, vi } from 'vitest';
import { paletteRegistry } from '../palette/registry';
import { takeApiCheckRequest } from '../data-sources-palette';
import { setLastOpenedProject } from '../components/changes/projects-sheet';

const reports = vi.hoisted(() => vi.fn(() => ({})));
vi.mock('../components/changes/project-reports', () => reports());
vi.mock('../settings-data-sources-actions', () => ({
  dataSourcesActions: { serpProvider: async () => ({ provider: 'serpapi', choices: [] }) },
}));

test('project-check-before-reports', async () => {
  await import('../components/changes/Projects');
  const project = '01920000-0000-7000-8000-0000000000a1';
  const ctx = { state: null, tab: undefined, audit: null, sidebarOpen: false, chrome: { openPanel: vi.fn(), setSidebarOpen: vi.fn() } };
  const checks = () => paletteRegistry.resolve(ctx).filter((action) => action.id === 'data-sources.check-searches');
  expect(checks()).toHaveLength(0);
  setLastOpenedProject(project);
  const actions = checks();
  expect(actions).toHaveLength(1);
  expect(actions[0]!.label).toContain('SerpApi');
  expect(takeApiCheckRequest(project)).toBe(false);
  await actions[0]!.run(ctx);
  expect(takeApiCheckRequest(project)).toBe(true);
  expect(reports).not.toHaveBeenCalled();
});
