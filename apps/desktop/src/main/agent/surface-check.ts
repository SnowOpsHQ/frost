import { AGENT_SURFACE_LIMITS, type AgentSurfaceItem, type AgentSurfaceView } from '@app/specs/agent-surfaces.spec';
import { AgentSurfaceViewSchema, ShowSurfaceInputSchema, type ShowSurfaceInput } from '@app/specs/agent-surfaces.schema';

// Main owns the A2UI v1.0 graph (specs/agent-surfaces.feature.md). Only literal values cross
// the tool boundary. The SDK checks this expansion against Frost's catalog in tests only.
export type SurfaceCheck = { readonly ok: true; readonly surface: AgentSurfaceView } | { readonly ok: false; readonly reason: string };

function child(item: ShowSurfaceInput['items'][number], index: number) {
  const id = `c${index}`;
  if ('suggest' in item) return { id, component: 'Suggestion', label: item.suggest } as const;
  if ('issues' in item) return { id, component: 'IssueList', ...item } as const;
  return { id, component: 'MetricTile', ...item } as const;
}

/** One Column with one distinct child per item, even when two items have identical text. */
export function expandSurface(input: ShowSurfaceInput) {
  const children = input.items.map(child);
  const root = { id: 'root', component: 'Column', children: children.map(({ id }) => id) } as const;
  return { components: [root, ...children] as const };
}

function resolveItem(component: ReturnType<typeof child>): AgentSurfaceItem {
  const { id } = component;
  switch (component.component) {
    case 'MetricTile':
      return { kind: 'metric', id, label: component.label, value: component.value, caption: component.caption ?? null, tone: component.tone ?? 'neutral' };
    case 'IssueList':
      return {
        kind: 'issues',
        id,
        heading: component.heading ?? null,
        issues: component.issues.map(({ severity, title, detail }) => ({ severity, title, detail: detail ?? null })),
      };
    case 'Suggestion':
      return { kind: 'suggestion', id, label: component.label };
  }
}

/** Check the compact arguments before expansion and the complete view before handing it to the panel. */
export function checkSurface(surfaceId: string, input: unknown): SurfaceCheck {
  try {
    const parsed = ShowSurfaceInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, reason: "the input does not match the tool's schema" };
    const [root, ...children] = expandSurface(parsed.data).components;
    const byId = new Map(children.map((component) => [component.id, component]));
    const items: AgentSurfaceItem[] = [];
    for (const id of root.children) {
      const component = byId.get(id);
      if (!component) return { ok: false, reason: 'invalid card layout' };
      items.push(resolveItem(component));
      byId.delete(id);
    }
    if (byId.size !== 0) return { ok: false, reason: 'invalid card layout' };
    const view = AgentSurfaceViewSchema.safeParse({ surfaceId, items });
    if (view.success) return { ok: true, surface: view.data };
    if (JSON.stringify({ surfaceId, items }).length > AGENT_SURFACE_LIMITS.maxViewChars) return { ok: false, reason: `the resolved card is over ${AGENT_SURFACE_LIMITS.maxViewChars} characters` };
    return { ok: false, reason: 'the resolved card is not a card frost can draw' };
  } catch {
    return { ok: false, reason: 'the surface could not be checked' };
  }
}
