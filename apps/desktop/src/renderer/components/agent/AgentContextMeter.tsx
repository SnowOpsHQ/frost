import type { AgentActiveChatView } from '@app/specs/agent-session.spec';
import { AGENT_CHAT_TEST_IDS } from '@app/specs/agent-panel.spec';
import { contextMeter, formatTokens, type ContextMeterModel } from '../../agent-view';
import { Context, ContextIcon } from '../ai-elements/context';

// The context meter (`agent-panel.feature.md`, Decision 9): tokens in the selected chat's context
// against its model's window, as a ring and its percent in the message box's toolbar; the whole line
// ("1.2k of 1M tokens (0%)") is its title and what assistive technology reads. With no published
// window, the ring is empty and the tokens are the short words.

const RING_INK: Readonly<Record<ContextMeterModel['level'], string>> = {
  ok: 'tw:text-primary',
  high: 'tw:text-warn-ink',
  full: 'tw:text-danger-ink',
};

export function AgentContextMeter({ active }: { readonly active: AgentActiveChatView | null }) {
  const meter = contextMeter(active);
  if (meter === null) return null;
  const short = meter.percent !== null ? String(meter.percent) + '%' : formatTokens(meter.tokens);
  return (
    <Context data-testid={AGENT_CHAT_TEST_IDS.context} title={meter.text}>
      <span className="tw:inline-flex tw:items-center tw:gap-1.5" data-testid="agent-context-meter" data-level={meter.level}>
        <ContextIcon percent={meter.percent} className={RING_INK[meter.level]} />
        <span aria-hidden="true">{short}</span>
        <span className="tw:sr-only" data-testid="agent-context-meter-text">
          {meter.text}
        </span>
      </span>
    </Context>
  );
}
