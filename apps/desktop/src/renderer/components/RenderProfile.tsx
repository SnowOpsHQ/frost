import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
// Type-only from browser.spec (its Zod schemas must stay out of this bundle: strict Trusted Types).
import type { TabState } from '@app/specs/browser.spec';
import {
  isCrawlerProfile,
  NOT_THE_REAL_CRAWLER_LABEL,
  PINNED_TO_SITE_LABEL,
  RENDER_CONTROL_TEST_IDS as IDS,
  RENDER_NOTES_ID,
  type RenderNotesToggle,
  type TabRenderProfile,
} from '@app/specs/render-profile.spec';
import { RENDER_DEVICE_OUTLINE_RADIUS } from '@app/specs/workspace-layout.spec';
import { PinIcon, ReloadIcon } from '../icons';
import { actions } from '../ipc';
import { registerPaletteActions } from '../palette/registry';
import { renderProfilePaletteSources } from '../render-profile-palette';
import { badgeLabel, chipText, outlineRect, overridesChipText, overridesFailedNote } from '../render-profile-view';

// The chrome's side of per-tab render profiles (spec `render-profile.feature.md`, Visible state): the
// render-profile icon, the tab badge, the status-bar chips (the only place the summary is written) and the
// device outline on the page card. The address bar's render control, the notes row and the custom field are
// `RenderControl.tsx`. Every value
// comes from the tab's state. Styling is the bundled styles.css only (strict CSP: SVG attributes, never
// `style=`).

// The command palette's render-profile actions (`render-profile-palette.ts`), once per module instance.
const unregisterPaletteActions = registerPaletteActions(...renderProfilePaletteSources(actions));
import.meta.hot?.dispose(unregisterPaletteActions);

function Glyph({ children, className }: { readonly children: ReactNode; readonly className?: string }) {
  return (
    <svg className={className ? `icon ${className}` : 'icon'} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

/** A phone in front of a screen: "render as another device" (frost's own). */
export function RenderProfileIcon({ className }: { readonly className?: string }) {
  return (
    <Glyph className={className}>
      <rect x="2.8" y="4.2" width="14.5" height="10.6" rx="1.6" />
      <path d="M7 18.8h5.5" />
      <rect x="14.6" y="9.2" width="6.6" height="11.2" rx="1.5" />
      <path d="M17.4 18h1" />
    </Glyph>
  );
}

/** The tab strip's badge on a profiled tab (its accessible name says which profile). */
export function TabProfileBadge({ state }: { readonly state: TabRenderProfile }) {
  const label = badgeLabel(state);
  return (
    <span className="tab-profile" data-testid="tab-render-profile" data-needs-reload={state.needsReload} data-status={state.status} title={label}>
      <RenderProfileIcon className="tab-profile-icon" />
      <span className="visually-hidden">, {label}</span>
    </span>
  );
}

/**
 * A status bar render chip: a button that opens and closes the notes row while the tab has any note
 * (`notes`), else plain text. Its text truncates with an ellipsis; its title is the whole of it.
 */
function StatusChip({
  notes,
  className,
  testId,
  title,
  data,
  children,
}: {
  readonly notes: RenderNotesToggle | null;
  readonly className: string;
  readonly testId: string;
  readonly title: string;
  readonly data: Readonly<Record<`data-${string}`, string | boolean>>;
  readonly children: ReactNode;
}) {
  const props = { className, 'data-testid': testId, title, ...data };
  if (notes === null) return <span {...props}>{children}</span>;
  return (
    <button type="button" {...props} aria-expanded={notes.open} aria-controls={RENDER_NOTES_ID} onClick={notes.toggle}>
      {children}
    </button>
  );
}

/**
 * The status bar's profile chip: the profile, then "Reload to apply" or that it was not applied; the
 * reload mark while a reload is still needed (it stays when the text truncates), the pin mark while it is
 * this site's pin, and the crawler tag while a crawler user agent is in effect.
 */
export function StatusProfileChip({ state, notes }: { readonly state: TabRenderProfile; readonly notes: RenderNotesToggle | null }) {
  return (
    <StatusChip
      notes={notes}
      className="status-render-profile"
      testId="status-render-profile"
      // The pin's words follow `pinned`, as the mark does and the render control's name (not `source`).
      title={badgeLabel({ ...state, source: state.pinned ? 'site' : 'tab' })}
      data={{ 'data-needs-reload': state.needsReload, 'data-status': state.status }}
    >
      <RenderProfileIcon className="status-render-profile-icon" />
      <span className="status-render-profile-text">{chipText(state)}</span>
      {state.needsReload && state.status !== 'failed' ? (
        // The text says "Reload to apply"; this is what is left of it once the text truncates.
        <span className="status-render-profile-mark" data-testid={IDS.reload} aria-hidden="true">
          <ReloadIcon />
        </span>
      ) : null}
      {state.pinned ? (
        <span className="status-render-profile-mark" data-testid={IDS.pin}>
          <PinIcon />
          <span className="visually-hidden">, {PINNED_TO_SITE_LABEL}</span>
        </span>
      ) : null}
      {isCrawlerProfile(state.profile) ? (
        // Announced by the render control's status span, so not read twice in the chip's name.
        <span className="status-render-profile-tag" data-testid={IDS.crawler} aria-hidden="true">
          {NOT_THE_REAL_CRAWLER_LABEL}
        </span>
      ) : null}
    </StatusChip>
  );
}

/** The status bar's chip for a tab's overrides (Phase 11 Task 6): absent while every override is off. */
export function StatusOverridesChip({ tab, notes }: { readonly tab: TabState; readonly notes: RenderNotesToggle | null }) {
  const text = overridesChipText(tab.tabOverrides, tab.overridesStatus);
  if (text === null) return null;
  const failed = overridesFailedNote(tab.tabOverrides, tab.overridesStatus);
  return (
    <StatusChip
      notes={notes}
      className="status-render-profile status-tab-overrides"
      testId="status-tab-overrides"
      title={failed ? `This tab only: ${text}. ${failed}` : `This tab only: ${text}`}
      data={{ 'data-loaded-under-overrides': tab.loadedUnderOverrides, 'data-status': tab.overridesStatus }}
    >
      <RenderProfileIcon className="status-render-profile-icon" />
      <span className="status-render-profile-text">{text}</span>
    </StatusChip>
  );
}

/**
 * The device outline of a profiled tab with a device preset (absent in fullscreen, without a profile and
 * without a device): one pixel outside the tab's view, which main lays out `DEVICE_FIT_INSET` inside the
 * page area (`fitRenderViewport`), drawn on the page card behind the native view. There is no frame
 * around the view: what its header said is the status bar's chips.
 */
export function RenderDeviceOutline({ tab }: { readonly tab: TabState | undefined }) {
  const state = tab?.renderProfile ?? null;
  if (!tab || !state || tab.fullscreen !== null || state.profile.device === 'none') return null;
  return <Outline state={state} />;
}

function Outline({ state }: { readonly state: TabRenderProfile }) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = (): void => {
      const { width, height } = el.getBoundingClientRect();
      setSize((old) => (old.width === width && old.height === height ? old : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const outline = outlineRect(state, size.width, size.height);
  return (
    <div ref={ref} className="render-outline" data-testid="render-device-outline" data-status={state.status} data-device={state.profile.device} aria-hidden="true">
      <svg className="render-outline-art" width={size.width} height={size.height} focusable="false">
        {outline ? <rect className="render-outline-device" x={outline.x} y={outline.y} width={Math.max(0, outline.width)} height={Math.max(0, outline.height)} rx={RENDER_DEVICE_OUTLINE_RADIUS} /> : null}
      </svg>
    </div>
  );
}
