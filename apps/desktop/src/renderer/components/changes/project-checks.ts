import { createSerpProviderCache, dataSourcesPaletteSources, requestApiCheck } from '../../data-sources-palette';
import { dataSourcesActions } from '../../settings-data-sources-actions';
import { lastOpenedProject, openProjects } from './projects-sheet';

// The Command Palette can open Rankings before the report views have loaded.
// Share its throttled provider lookup with the confirmation in Rankings.
export const serpProviderCache = createSerpProviderCache(() => dataSourcesActions.serpProvider());
serpProviderCache.refresh();

export const projectCheckActions = dataSourcesPaletteSources({
  provider: () => serpProviderCache.current(),
  refresh: () => serpProviderCache.refresh(),
  lastProject: lastOpenedProject,
  openCheck: (projectId) => {
    openProjects({ projectId, view: 'rankings' });
    requestApiCheck(projectId);
  },
});
