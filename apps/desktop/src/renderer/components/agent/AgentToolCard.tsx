import type { AgentToolCardView } from '@app/specs/agent-session.spec';
import { AGENT_CHAT_TEST_IDS, AGENT_TRACE_INPUT_LABEL, AGENT_UNTRUSTED_OUTPUT_LABEL } from '@app/specs/agent-panel.spec';
import { MCP_UNTRUSTED_LABEL, toolCardModel } from '../../agent-view';
import { CodeBlock } from '../ai-elements/code-block';
import { Tool, ToolContent, ToolHeader } from '../ai-elements/tool';
import { Badge } from '../ui/badge';

// One tool call, as a row of the reply's trace (`agent-panel.feature.md`, The chat on AI Elements, Trace; plan
// `docs/plans/agent-ai-elements.md`, Decision 6): a status icon, the row's title (`traceTitle`), an MCP tool's
// "Untrusted" chip and the status in words (for assistive technology and the e2e suite), folding open to the
// input and the output. The output is untrusted page or third-party data: a React text child of a `<pre>`, so
// markup in it stays text and never becomes an element. The fold stays in the document while closed.
//
// A `show_surface` call main's broker accepted draws its card in the reply, after the text (Decision 7:
// `AgentChat`), so its row folds only to its input; a refused one shows its output (the refusal) like any call.

/** Whether a call's card is drawn in the reply: an accepted `show_surface` call that is done. */
export function drawsSurface(card: AgentToolCardView): card is AgentToolCardView & { readonly surface: NonNullable<AgentToolCardView['surface']> } {
  return card.surface !== undefined && card.status === 'done';
}

export function AgentToolCard({ card }: { readonly card: AgentToolCardView }) {
  const model = toolCardModel(card);
  const surface = drawsSurface(card);
  return (
    <Tool data-testid="agent-tool-card" data-tool={model.toolName} data-status={model.status} data-untrusted={model.untrusted}>
      <ToolHeader icon={model.icon} title={model.title} data-testid={AGENT_CHAT_TEST_IDS.traceToggle}>
        {model.untrusted ? (
          <Badge variant="warning" data-testid="agent-tool-untrusted">
            {MCP_UNTRUSTED_LABEL}
          </Badge>
        ) : null}
        <span className="tw:sr-only" data-testid="agent-tool-status" data-tone={model.tone}>
          {model.statusLabel}
        </span>
      </ToolHeader>
      <ToolContent>
        <CodeBlock caption={AGENT_TRACE_INPUT_LABEL} code={model.input} preProps={{ 'data-testid': 'agent-tool-input', tabIndex: 0, 'aria-label': AGENT_TRACE_INPUT_LABEL }} />
        {model.output !== null && !surface ? (
          <CodeBlock caption={AGENT_UNTRUSTED_OUTPUT_LABEL} code={model.output} preProps={{ 'data-testid': 'agent-tool-output', tabIndex: 0, 'aria-label': AGENT_UNTRUSTED_OUTPUT_LABEL }} />
        ) : null}
      </ToolContent>
    </Tool>
  );
}
