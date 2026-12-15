import type { AgentLogoName } from '@app/specs/agent-panel.spec';

// agent.css maps the fixed names to local assets. No account or model text becomes a URL.
export function AgentLogo({ name }: { readonly name: AgentLogoName | null }) {
  return name === null ? null : <span className="agent-logo" data-logo={name} aria-hidden="true" />;
}
