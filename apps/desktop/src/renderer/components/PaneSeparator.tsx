import { usePaneSeparator, type PaneId } from '../sidebar-layout';

/** Keep drag updates local to the edge, independent of the table or chat beside it. */
export function PaneSeparator({ pane }: { readonly pane: PaneId }) {
  const name = pane === 'sidebar' ? 'seo' : 'agent';
  return <div className={`pane-separator ${name}-separator`} data-testid={`${name}-resize`} {...usePaneSeparator(pane)} />;
}
