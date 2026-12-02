import type { BrowserState, TabState } from '@app/specs/browser.spec';
import { PlusIcon } from '../icons';
import { actions } from '../ipc';
import { RenderProfileToggle } from './RenderProfile';
import { TabStrip } from './TabStrip';

// The page header (`App.tsx`; specs `tabs.feature.md`, The page header, and `workspace-layout.feature.md`,
// The page sheet): the top of the page's own sheet, in DOM order, which is the Tab order (`PAGE_HEADER` in
// `tabs.spec.ts`), the tablist, New tab as its next sibling and the render-profile toggle at its end. It
// follows the SEO sidebar in the DOM and comes before the page. It never drags the window (only the chrome
// row's rules name `app-region`). Styling is the bundled styles.css only (strict CSP).

export function PageHeader({
  state,
  tab,
  profileOpen,
  onToggleProfile,
}: {
  readonly state: BrowserState | null;
  readonly tab: TabState | undefined;
  readonly profileOpen: boolean;
  readonly onToggleProfile: () => void;
}) {
  return (
    <div className="page-header" data-testid="page-header">
      {/* New tab follows the tabs: the tablist's next sibling, so it never scrolls away with them (`tabs.feature.md`). */}
      <TabStrip state={state} />
      <button type="button" className="new-tab" data-testid="new-tab" aria-label="New tab" title="New tab" onClick={() => void actions.newTab()}>
        <PlusIcon />
      </button>
      {/* Render profiles (`render-profile.feature.md`): the editor bar's toggle, at the header's end. */}
      <RenderProfileToggle tab={tab} open={profileOpen} onToggle={onToggleProfile} />
    </div>
  );
}
