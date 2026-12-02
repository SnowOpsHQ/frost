import { useLayoutEffect, useRef, useState } from 'react';
import type { BrowserState, TabState } from '@app/specs/browser.spec';
import { PlusIcon } from '../icons';
import { actions } from '../ipc';
import { focusRenderControl, RenderControl, RenderCustomFieldForm, RenderStatus, useRenderCustomField } from './RenderControl';
import { TabStrip } from './TabStrip';

// The page header (`App.tsx`; specs `tabs.feature.md`, The page header, `workspace-layout.feature.md`, The
// page sheet, and `render-profile.feature.md`, The render control): the top of the page's own sheet, in DOM
// order, which is the Tab order (`PAGE_HEADER` in `tabs.spec.ts`), the tablist, New tab as its next sibling
// and the render control at its end. While the render menu's Custom… field is open it holds that field
// instead (and may wrap to more rows). It follows the SEO sidebar in the DOM and comes before the page. It
// never drags the window (only the chrome row's rules name `app-region`). Styling is the bundled styles.css
// only (strict CSP).

export function PageHeader({
  state,
  tab,
  notesOpen,
  onToggleNotes,
}: {
  readonly state: BrowserState | null;
  readonly tab: TabState | undefined;
  readonly notesOpen: boolean;
  readonly onToggleNotes: () => void;
}) {
  const header = useRef<HTMLDivElement>(null);
  const custom = useRenderCustomField(state);
  // Set, Cancel and Esc give focus back to the render control once it is back in the header.
  const [refocus, setRefocus] = useState(false);
  useLayoutEffect(() => {
    if (!refocus || custom.field !== null) return;
    setRefocus(false);
    focusRenderControl(header.current);
  }, [refocus, custom.field]);
  const field = custom.field !== null && tab?.id === custom.field.tabId ? custom.field : null;
  return (
    <div ref={header} className="page-header" data-testid="page-header" data-mode={field ? 'custom' : undefined}>
      {/* Out of the flow, and mounted whatever the header holds (`render-profile.feature.md`, Announced apart). */}
      <RenderStatus tab={tab} />
      {field && tab ? (
        <RenderCustomFieldForm
          key={`${field.tabId} ${field.kind}`}
          field={field}
          tab={tab}
          onDone={() => {
            custom.close();
            setRefocus(true);
          }}
        />
      ) : (
        <>
          {/* New tab follows the tabs: the tablist's next sibling, so it never scrolls away with them (`tabs.feature.md`). */}
          <TabStrip state={state} />
          <button type="button" className="new-tab" data-testid="new-tab" aria-label="New tab" title="New tab" onClick={() => void actions.newTab()}>
            <PlusIcon />
          </button>
          {/* Render profiles (`render-profile.feature.md`, The render control): at the header's end. */}
          <RenderControl tab={tab} notesOpen={notesOpen} onToggleNotes={onToggleNotes} />
        </>
      )}
    </div>
  );
}
