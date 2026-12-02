/**
 * frost's A2UI catalog (protocol v1.0, a2ui.org): what an agent surface may hold, in A2UI's own
 * terms, and the A2UI messages a `show_surface` input stands for (plan
 * `docs/plans/agent-surfaces.md`, Decision 13; acceptance `agent-surfaces.feature.md`,
 * `surfaces-are-a2ui`). Plain values, no imports beyond `agent-surfaces.spec.ts`.
 *
 * Nothing that ships imports this file. A2UI's SDK runs in tests only: one feeds it this catalog
 * and what `checkSurface` accepts, and so proves frost's surfaces are valid A2UI. It is a file of
 * its own so that the chrome, which imports `agent-surfaces.spec.ts`, does not carry the catalog.
 */
import { AGENT_SURFACE_COMPONENTS, AGENT_SURFACE_LIMITS, METRIC_TONES } from './agent-surfaces.spec';

const COMMON = 'https://a2ui.org/specification/v1_0/common_types.json#/$defs/';
const ref = (name: string, description: string) => ({ $ref: `${COMMON}${name}`, description });

const component = (name: string, description: string, properties: Record<string, unknown>, required: readonly string[]) => ({
  type: 'object',
  allOf: [{ type: 'object', description, properties: { component: { const: name }, ...properties }, required: ['component', ...required] }, { $ref: `${COMMON}ComponentCommon` }],
  unevaluatedProperties: false,
});

/** Names the catalog. Never fetched (`.invalid` does not resolve). */
export const AGENT_SURFACE_CATALOG_ID = 'https://frost.invalid/catalogs/agent-surfaces/v1/catalog.json';

/**
 * The catalog: what frost draws, in A2UI's own terms. The `show_surface` input schema admits no
 * component or property that is not here (a test holds the two together with A2UI's SDK, strict).
 * It has no functions, so no `@call` passes. A suggestion's label is a plain string: it can never
 * be a binding.
 */
export const AGENT_SURFACE_CATALOG = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: AGENT_SURFACE_CATALOG_ID,
  catalogId: AGENT_SURFACE_CATALOG_ID,
  protocolVersion: '1.0',
  title: 'frost agent surfaces',
  description: "What frost's agent may draw in its panel.",
  components: {
    Column: component('Column', 'The root of a surface: stacks its children top to bottom.', { children: ref('ChildList', 'The ids of the components to stack.') }, ['children']),
    MetricTile: component(
      'MetricTile',
      'One number about the page, with its label.',
      {
        label: ref('DynamicString', "What the number measures, e.g. 'Health score'."),
        value: ref('DynamicString', "The number as shown, e.g. '72'."),
        caption: ref('DynamicString', "Context under the number, e.g. 'out of 100'."),
        tone: { type: 'string', enum: METRIC_TONES, default: 'neutral', description: 'The band the number falls in.' },
      },
      ['label', 'value'],
    ),
    IssueList: component(
      'IssueList',
      "The page's issues, most severe first.",
      {
        heading: ref('DynamicString', "A short heading, e.g. 'Fix first'."),
        issues: ref('DynamicValue', "A list of { severity: 'error' | 'warning' | 'notice', title, detail? }, or a binding to one."),
      },
      ['issues'],
    ),
    Suggestion: component(
      'Suggestion',
      "A suggested next message. Pressing it sends its label as the user's next message, and nothing else.",
      { label: { type: 'string', minLength: 1, maxLength: AGENT_SURFACE_LIMITS.maxLabelChars, description: 'The message, exactly as it is shown and sent.' } },
      ['label'],
    ),
  },
  functions: {},
  $defs: {
    anyComponent: { oneOf: AGENT_SURFACE_COMPONENTS.map((name) => ({ $ref: `#/components/${name}` })) },
    anyFunction: { oneOf: [] },
  },
} as const;

/** The A2UI messages that build a surface from a `show_surface` input: `createSurface`, then its data model. */
export function surfaceMessages(surfaceId: string, input: { readonly components: readonly unknown[]; readonly data?: unknown }): readonly { readonly [key: string]: unknown }[] {
  return [
    { version: '1.0', createSurface: { surfaceId, catalogId: AGENT_SURFACE_CATALOG_ID, components: input.components } },
    { version: '1.0', updateDataModel: { surfaceId, path: '/', value: input.data ?? {} } },
  ];
}
