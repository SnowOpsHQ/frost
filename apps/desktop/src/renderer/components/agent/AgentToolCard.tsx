import { Component, lazy, Suspense, type ReactNode } from 'react';
import type { AgentToolCardView } from '@app/specs/agent-session.spec';
import { AGENT_UNTRUSTED_OUTPUT_LABEL } from '@app/specs/agent-panel.spec';
import { SURFACE_NOT_DRAWN_MESSAGE, SURFACE_TEST_IDS } from '@app/specs/agent-surfaces.spec';
import { MCP_UNTRUSTED_LABEL, toolCardModel } from '../../agent-view';

// One tool call's card (`agent-panel.feature.md`, Tool cards): its label, a status chip, the input
// preview and the output preview. The output is untrusted page or third-party data: it is a React
// text child of a `<pre>`, so markup in it stays text and never becomes an element.
//
// A `show_surface` call main's broker accepted carries its checked view (`card.surface`,
// `agent-surfaces.feature.md`): once the call is done the card draws it in place of the output.
// The surface module (and its Tailwind stylesheet) loads on demand, behind an error boundary: a
// failed load or a view that throws shows `SURFACE_NOT_DRAWN_MESSAGE` in the card and nothing else
// of the panel changes.

const AgentSurface = lazy(() => import('./AgentSurface'));

/** Catches a failed load or a throwing view of one card's surface. */
class SurfaceBoundary extends Component<{ readonly children: ReactNode }, { readonly failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <p className="agent-hint-text" data-testid={SURFACE_TEST_IDS.notDrawn}>
        {SURFACE_NOT_DRAWN_MESSAGE}
      </p>
    );
  }
}

const refusePress = async () => false;

export function AgentToolCard({
  card,
  surfaceEnabled = false,
  onSurfacePress = refusePress,
}: {
  readonly card: AgentToolCardView;
  /** Whether the surface's suggestions may send now (the chat decides: `AgentChat`). */
  readonly surfaceEnabled?: boolean;
  /** Sends a suggestion's label as the user's next message; answers whether a turn started. */
  readonly onSurfacePress?: (label: string) => Promise<boolean>;
}) {
  const model = toolCardModel(card);
  const surface = card.surface !== undefined && card.status === 'done' ? card.surface : null;
  return (
    <div className="agent-tool" data-testid="agent-tool-card" data-tool={model.toolName} data-status={model.status} data-untrusted={model.untrusted}>
      <div className="agent-tool-head">
        <span className="agent-tool-label">{model.label}</span>
        {model.untrusted ? (
          <span className="agent-chip agent-untrusted" data-testid="agent-tool-untrusted">
            {MCP_UNTRUSTED_LABEL}
          </span>
        ) : null}
        <span className="agent-chip" data-testid="agent-tool-status" data-tone={model.tone}>
          {model.statusLabel}
        </span>
      </div>
      {surface !== null ? (
        <SurfaceBoundary>
          <Suspense fallback={null}>
            <AgentSurface surface={surface} enabled={surfaceEnabled} onPress={onSurfacePress} />
          </Suspense>
        </SurfaceBoundary>
      ) : null}
      <details className="agent-tool-details">
        <summary className="agent-tool-summary">Input</summary>
        <pre className="agent-pre" data-testid="agent-tool-input">
          {model.input}
        </pre>
      </details>
      {model.output !== null && surface === null ? (
        <div className="agent-tool-output">
          <span className="agent-tool-caption">{AGENT_UNTRUSTED_OUTPUT_LABEL}</span>
          <pre className="agent-pre" data-testid="agent-tool-output">
            {model.output}
          </pre>
        </div>
      ) : null}
    </div>
  );
}
