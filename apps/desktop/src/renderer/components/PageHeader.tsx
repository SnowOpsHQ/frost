import { useLayoutEffect, useRef, useState } from 'react';
import type { BrowserState, TabState } from '@app/specs/browser.spec';
import { PlusIcon } from '../icons';
import { actions } from '../ipc';
import { focusFell } from '../page-focus';
import { focusRenderControl, RenderCustomFieldForm, RenderStatus, useRenderCustomField } from './RenderControl';
import { TabStrip } from './TabStrip';

// The page header (`App.tsx`; specs `tabs.feature.md`, The page header, and `workspace-layout.feature.md`,
// The page sheet): the top of the page's own sheet, holding, in DOM order, which is the Tab order
// (`PAGE_HEADER` in `tabs.spec.ts`), the tablist, which takes all its room but New tab's, and New tab at its
// end. While the render menu's Custom… field is open it holds that field instead (and may wrap to more
// rows; `render-profile.feature.md`, The custom field). It follows the SEO sidebar in the DOM and comes
// before the page. It never drags the window (only the chrome row's rules name `app-region`). Styling is
// the bundled styles.css only (strict CSP).

export function PageHeader({ state, tab }: { readonly state: BrowserState | null; readonly tab: TabState | undefined }) {
  const custom = useRenderCustomField(state);
  const field = custom.field !== null && tab?.id === custom.field.tabId ? custom.field : null;
  // Set, Cancel and Esc give focus back to the address bar's render control once the field is gone. So does a field
  // that ends without them (another tab, HTML fullscreen), if focus was in it.
  const [refocus, setRefocus] = useState(false);
  const wasOpen = useRef(false);
  const open = field !== null;
  useLayoutEffect(() => {
    const ended = wasOpen.current && !open;
    wasOpen.current = open;
    if (open || !(refocus || (ended && focusFell()))) return;
    setRefocus(false);
    focusRenderControl(document);
  }, [refocus, open]);
  return (
    <div className="page-header" data-testid="page-header" data-mode={field ? 'custom' : undefined}>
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
          {/* The tablist takes the header's room; New tab is its next sibling, so it never scrolls away with the tabs (`tabs.feature.md`). */}
          <TabStrip state={state} />
          <button type="button" className="new-tab" data-testid="new-tab" aria-label="New tab" title="New tab" onClick={() => void actions.newTab()}>
            <PlusIcon />
          </button>
        </>
      )}
    </div>
  );
}
