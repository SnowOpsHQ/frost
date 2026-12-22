import { useCallback, useLayoutEffect, useRef } from 'react';
import type { TabState } from '@app/specs/browser.spec';
import { LOAD_PATH_LABEL, LOAD_STEP_LABELS, LOAD_STEP_STATE_LABELS, type LoadStep } from '@app/specs/browse-guard.spec';
import { BackIcon, CheckIcon, CloseIcon, ForwardIcon, PageIcon, ReloadIcon, SearchIcon } from '../icons';
import { actions } from '../ipc';
import { crashView, loadErrorView, type PanelAction, type PathStep } from '../page-error';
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

/**
 * A panel's button goes with it when the page is back (or another panel takes its place): focus that was
 * in the panel goes to the page, else to the new panel's main button. Focus elsewhere is left alone.
 */
function usePanelFocus() {
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = panel.current;
    return () => {
      if (!document.hasFocus() || !el?.contains(document.activeElement)) return;
      void actions.focusPage().then((onPage) => {
        if (!onPage && document.activeElement === document.body) document.querySelector<HTMLElement>('.page-fallback .panel-button-primary')?.focus();
      });
    };
  }, []);
  return panel;
}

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
  const panel = usePanelFocus();
  const view = loadErrorView(tab.error, tab.canGoBack, tab.renderProfile?.profile.network === 'offline');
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
    <section ref={panel} className="page-fallback" data-testid="page-error" data-error-class={view.errorClass} aria-labelledby="page-error-title">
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
  const panel = usePanelFocus();
  const view = crashView(tab.url);
  return (
    <section ref={panel} className="page-fallback" data-testid="page-crashed" data-error-class="crashed" aria-labelledby="page-crashed-title">
      <div className="page-fallback-body">
        <LoadPath path={view.path} />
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
  if (tab?.crashed) return <CrashPanel tab={tab} />;
  if (tab?.error) return <ErrorPanel tab={{ ...tab, error: tab.error }} />;
  return empty ? <StartView tabId={tab?.id} /> : null;
}

/** The area the tab's page view covers; its rectangle is reported to main on every resize. */
export function PageArea({ tab, empty }: { readonly tab: TabState | undefined; readonly empty: boolean }) {
  const area = useRef<HTMLElement>(null);
  const report = useCallback(() => {
    const el = area.current;
    if (!el) return;
    const { x, y, width, height } = el.getBoundingClientRect();
    void actions.setPageBounds({ x, y, width, height });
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
