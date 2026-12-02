import { AGENT_SURFACE_LIMITS, type AgentSurfaceItem, type AgentSurfaceView, type SurfaceIssue } from '@app/specs/agent-surfaces.spec';
import { AgentSurfaceViewSchema, isShownText, ShowSurfaceInputSchema, type ShowSurfaceInput } from '@app/specs/agent-surfaces.schema';

// Main's check of a `show_surface` call (agent surfaces, plan `docs/plans/agent-surfaces.md`,
// Decisions 3, 5 and 6; acceptance `specs/agent-surfaces.feature.md`). The model writes the
// components; nothing it writes reaches the panel unless it passes here. The input schema runs
// first (so the check is safe on any value), then the shape of Decision 3 (one root `Column` whose
// children are every other component, each named once), then each binding is resolved against the
// data, and what it resolves to must pass `AgentSurfaceViewSchema` (which bounds the view as JSON
// text). The answer is a fresh, plain `AgentSurfaceView` or a short reason the model can act on.
// A2UI's own SDK is not used here: a test proves with it that what this accepts is valid A2UI.

export type SurfaceCheck = { readonly ok: true; readonly surface: AgentSurfaceView } | { readonly ok: false; readonly reason: string };

type Component = ShowSurfaceInput['components'][number];
type Data = NonNullable<ShowSurfaceInput['data']>;
type Binding = { readonly '@path': string };
type DataValue = Data[string];

/** Why a surface was refused: thrown inside the check, answered as `{ ok: false, reason }`. */
class Refusal extends Error {}

const refuse = (reason: string): never => {
  throw new Refusal(reason);
};

const isBinding = (value: unknown): value is Binding => typeof value === 'object' && value !== null && !Array.isArray(value) && Object.hasOwn(value, '@path');

/** The data value a binding names: an own key of the data only, never an inherited name. */
function bound(data: Data, binding: Binding): DataValue {
  const key = binding['@path'].slice(1);
  if (!Object.hasOwn(data, key)) refuse(`the binding "${binding['@path']}" names no key of data`);
  return data[key] as DataValue;
}

/** A shown text: the literal, or the text or number a binding names (never empty or blank). */
function text(data: Data, value: string | Binding): string {
  if (!isBinding(value)) return value;
  const found = bound(data, value);
  if (typeof found === 'number') return String(found);
  if (typeof found !== 'string') return refuse(`the binding "${value['@path']}" names a list, not a text or a number`);
  if (!isShownText(found)) refuse(`the binding "${value['@path']}" names an empty or blank text`);
  return found;
}

const optionalText = (data: Data, value: string | Binding | undefined): string | null => (value === undefined ? null : text(data, value));

/** An issue list: the literal list, or the list a binding names. */
function issues(data: Data, value: readonly { severity: SurfaceIssue['severity']; title: string; detail?: string | undefined }[] | Binding): SurfaceIssue[] {
  let list = value;
  if (isBinding(value)) {
    const found = bound(data, value);
    if (!Array.isArray(found)) return refuse(`the binding "${value['@path']}" names a ${typeof found === 'number' ? 'number' : 'text'}, not a list of issues`);
    list = found;
  }
  return (list as Exclude<typeof value, Binding>).map((issue) => ({ severity: issue.severity, title: issue.title, detail: issue.detail ?? null }));
}

function item(data: Data, component: Component): AgentSurfaceItem {
  switch (component.component) {
    case 'MetricTile':
      return { kind: 'metric', id: component.id, label: text(data, component.label), value: text(data, component.value), caption: optionalText(data, component.caption), tone: component.tone ?? 'neutral' };
    case 'IssueList':
      return { kind: 'issues', id: component.id, heading: optionalText(data, component.heading), issues: issues(data, component.issues) };
    case 'Suggestion':
      return { kind: 'suggestion', id: component.id, label: component.label };
    case 'Column':
      // Only the root is a Column (checked before any item is made).
      return refuse('a Column is nested: only the root may be a Column');
  }
}

/** The root and its children, in order: Decision 3's shape, or a refusal. */
function children(components: readonly Component[]): Component[] {
  const byId = new Map<string, Component>();
  for (const component of components) {
    if (byId.has(component.id)) refuse(`the id "${component.id}" is used twice`);
    byId.set(component.id, component);
  }
  const root = byId.get('root');
  if (root === undefined) return refuse('no component has the id "root"');
  if (root.component !== 'Column') return refuse('the root is not a Column');
  for (const component of components) if (component !== root && component.component === 'Column') refuse('a Column is nested: only the root may be a Column');
  const named = new Set<string>();
  const ordered: Component[] = [];
  for (const id of root.children) {
    if (id === 'root') refuse('"root" is a child: the root is never a child');
    if (named.has(id)) refuse(`the child "${id}" is named twice`);
    const child = byId.get(id);
    if (child === undefined) return refuse(`the child "${id}" is no component`);
    named.add(id);
    ordered.push(child);
  }
  for (const component of components) if (component !== root && !named.has(component.id)) refuse(`the component "${component.id}" is not a child of the root`);
  return ordered;
}

/**
 * `input` (a `show_surface` call's input) as the surface the panel may draw for call `surfaceId`, or
 * why not. Never throws.
 */
export function checkSurface(surfaceId: string, input: unknown): SurfaceCheck {
  try {
    const parsed = ShowSurfaceInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, reason: "the input does not match the tool's schema" };
    const data: Data = parsed.data.data ?? {};
    const items = children(parsed.data.components).map((component) => item(data, component));
    const view = AgentSurfaceViewSchema.safeParse({ surfaceId, items });
    if (view.success) return { ok: true, surface: view.data };
    if (JSON.stringify({ surfaceId, items }).length > AGENT_SURFACE_LIMITS.maxViewChars) return { ok: false, reason: `the card is over ${AGENT_SURFACE_LIMITS.maxViewChars} characters once its bindings are resolved` };
    return { ok: false, reason: 'the resolved card is not a card frost can draw' };
  } catch (error) {
    return { ok: false, reason: error instanceof Refusal ? error.message : 'the surface could not be checked' };
  }
}
