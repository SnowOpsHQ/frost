import { useCallback, useLayoutEffect, useRef } from 'react';
import type { PageBounds, TabState } from '@app/specs/browser.spec';
import { LOAD_PATH_LABEL, LOAD_STEP_LABELS, LOAD_STEP_STATE_LABELS, type LoadStep } from '@app/specs/browse-guard.spec';
import { BackIcon, CheckIcon, CloseIcon, ForwardIcon, PageIcon, ReloadIcon, SearchIcon } from '../icons';
import { useFocusKept } from '../hooks/useFocusKept';
import { actions } from '../ipc';
import { crashView, loadErrorView, type PanelAction, type PathStep } from '../page-error';
import { pageFocus } from '../page-focus';
import '../page-fallback.css';
import { RenderDeviceOutline } from './RenderProfile';
import { StartView } from './StartView';

// The page area of the browser chrome and what fills it instead of the tab's view: the error and
// crash panels (spec `browse-guard.feature.md`) or the start view. Styling is the bundled
// stylesheets only (strict CSP).

type Icon = typeof BackIcon;

/** Puts the caret in the address bar with the failed address selected, ready to correct. */
function editAddress(): void {
  const input = document.querySelector<HTMLInputElement>('.address-input');
  input?.focus();
  input?.select();
}

const STEP_ICONS: Record<LoadStep, Icon> = { address: SearchIcon, connection: ForwardIcon, page: PageIcon };

/** How far the request got: three steps in order, each one's state in its mark, its line and in words. */
function LoadPath({ path }: { readonly path: readonly PathStep[] }) {
  return (
    <ol className="page-fallback-path" data-testid="page-error-path" aria-label={LOAD_PATH_LABEL}>
      {path.map(({ step, state, note }) => {
        const Mark = state === 'failed' ? CloseIcon : state === 'passed' ? CheckIcon : STEP_ICONS[step];
        return (
          <li key={step} className="page-fallback-step" data-step={step} data-state={state}>
            <span className="page-fallback-mark" aria-hidden="true">
              <Mark />
            </span>
            <span className="page-fallback-step-name">
              {LOAD_STEP_LABELS[step]}
              <span className="visually-hidden">, {LOAD_STEP_STATE_LABELS[state]}</span>
            </span>
            <span className="page-fallback-note">{note}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** The panels' buttons; the first of a panel is its main one. */
function PanelButton({ testId, icon: ButtonIcon, primary, label, busy, onClick }: { readonly testId: string; readonly icon?: Icon; readonly primary: boolean; readonly label: string; readonly busy?: boolean; readonly onClick: () => void }) {
  return (
    <button
      type="button"
      className={primary ? 'panel-button panel-button-primary' : 'panel-button'}
      data-testid={testId}
      data-busy={busy === true}
      aria-busy={busy === true}
      onClick={onClick}
    >
      {ButtonIcon && <ButtonIcon />}
      <span>{label}</span>
    </button>
  );
}

/**
 * The tab's last load failed (`browse-guard.feature.md`): main has hidden its view, so this panel
 * fills the page area. A refused certificate offers no way to proceed.
 */
function ErrorPanel({ tab }: { readonly tab: TabState & { readonly error: NonNullable<TabState['error']> } }) {
  const view = loadErrorView(tab.error, tab.canGoBack);
  const button = (action: PanelAction, primary: boolean) => {
    switch (action) {
      case 'edit':
        return <PanelButton key={action} testId="page-error-edit" primary={primary} label="Edit address" onClick={editAddress} />;
      case 'retry':
        return <PanelButton key={action} testId="page-error-retry" icon={ReloadIcon} primary={primary} label="Try again" busy={tab.loading} onClick={() => void actions.reload()} />;
      case 'back':
        return <PanelButton key={action} testId="page-error-back" icon={BackIcon} primary={primary} label="Go back" onClick={() => void actions.back()} />;
    }
  };
  return (
    <section className="page-fallback" data-testid="page-error" data-error-class={view.errorClass} aria-labelledby="page-error-title">
      <div className="page-fallback-body">
        {view.path && <LoadPath path={view.path} />}
        <h1 className="page-fallback-title" id="page-error-title" data-testid="page-error-title">
          {view.title}
        </h1>
        <p className="page-fallback-message" data-testid="page-error-message">
          {view.message}
        </p>
        <div className="page-fallback-actions" data-testid="page-error-actions">
          {view.actions.map((action, index) => button(action, index === 0))}
        </div>
        <p className="page-fallback-detail" data-testid="page-error-detail">
          {view.detail}
        </p>
      </div>
    </section>
  );
}

/** The tab's renderer is gone: main has hidden its view; Reload restarts it. */
function CrashPanel({ tab }: { readonly tab: TabState }) {
  const view = crashView(tab.url);
  return (
    <section className="page-fallback" data-testid="page-crashed" data-error-class="crashed" aria-labelledby="page-crashed-title">
      <div className="page-fallback-body">
        <h1 className="page-fallback-title" id="page-crashed-title" data-testid="page-crashed-title">
          {view.title}
        </h1>
        <p className="page-fallback-message">{view.message}</p>
        <div className="page-fallback-actions">
          <PanelButton testId="page-crashed-reload" icon={ReloadIcon} primary label="Reload" onClick={() => void actions.reload()} />
        </div>
      </div>
    </section>
  );
}

/** What fills the page area instead of the view: the crash or error panel, the start view, or nothing. */
function PageContent({ tab, empty }: { readonly tab: TabState | undefined; readonly empty: boolean }) {
  // One panel per tab and failure: another failure's panel never takes over this one's buttons.
  if (tab?.crashed) return <CrashPanel key={`${tab.id} crashed`} tab={tab} />;
  if (tab?.error) return <ErrorPanel key={`${tab.id} ${tab.error.code} ${tab.error.url}`} tab={{ ...tab, error: tab.error }} />;
  return empty ? <StartView tabId={tab?.id} /> : null;
}

/** The area the tab's page view covers; its rectangle, and what of the chrome's lies over it, is reported to main on every change. */
export function PageArea({ tab, empty }: { readonly tab: TabState | undefined; readonly empty: boolean }) {
  const area = useRef<HTMLElement>(null);
  // A panel's button goes with the panel, or on its own: focus that was on it goes to the page, else to
  // what is there now. Focus elsewhere is left alone.
  useFocusKept(area, pageFocus);
  const last = useRef<PageBounds | null>(null);
  const report = useCallback(() => {
    const el = area.current;
    if (!el) return;
    const { x, y, width, height } = el.getBoundingClientRect();
    // For the floating view (`floating-view.feature.md`): a sheet or the palette has taken room in the page column
    // (alone in it, the page fills it), and where the address bar starts.
    const covered = el.parentElement !== null && el.parentElement.getBoundingClientRect().height - height >= 1;
    const addressX = document.querySelector('.chrome-row .address')?.getBoundingClientRect().x;
    // Multiple observers often describe the same layout. Keep position-only and cover-only changes.
    const prev = last.current;
    if (prev && prev.x === x && prev.y === y && prev.width === width && prev.height === height && prev.covered === covered && prev.addressX === addressX) return;
    const bounds = { x, y, width, height, covered, ...(addressX === undefined ? {} : { addressX }) };
    last.current = bounds;
    void actions.setPageBounds(bounds).then((sent) => {
      if (!sent && last.current === bounds) last.current = null;
    });
  }, []);

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    report();
    const observer = new ResizeObserver(report);
    observer.observe(el);
    // It also moves without changing size when a pane beside it changes width while the page is held
    // at its minimum (a narrow window; specs/workspace-layout.feature.md): the row's other sheets too,
    // and a pane that joins the row later (the agent panel renders nothing while collapsed).
    const row = el.closest('.workspace');
    const observePanes = () => {
      for (const pane of row?.children ?? []) if (!pane.contains(el)) observer.observe(pane);
    };
    observePanes();
    const panes = new MutationObserver(() => {
      observePanes();
      report();
    });
    if (row) panes.observe(row, { childList: true });
    // A sheet or the palette came over the page, or went; and what moves the address bar.
    if (el.parentElement) panes.observe(el.parentElement, { childList: true });
    for (const beside of document.querySelectorAll('.chrome-row > .nav-buttons, .chrome-row > .address')) observer.observe(beside);
    window.addEventListener('resize', report);
    return () => {
      observer.disconnect();
      panes.disconnect();
      window.removeEventListener('resize', report);
    };
  }, [report]);

  return (
    <main ref={area} className="page-area" data-testid="page-area">
      <PageContent tab={tab} empty={empty} />
      <RenderDeviceOutline tab={tab} />
    </main>
  );
}
