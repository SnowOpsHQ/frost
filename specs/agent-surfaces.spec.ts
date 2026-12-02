/**
 * Agent surfaces: a small card the agent draws in its panel (plan `docs/plans/agent-surfaces.md`;
 * acceptance `agent-surfaces.feature.md`). The model describes the card with the A2UI protocol
 * (v1.0, a2ui.org) in a `show_surface` call; main checks it and resolves it; the panel draws the
 * resolved view. Plain values and pure functions, importing only the import-free
 * `agent-tools.spec.ts`, so the chrome renderer uses them without Zod or an A2UI package. The Zod
 * schemas are in `agent-surfaces.schema.ts` (main and runtime only). No A2UI package ships: a test
 * checks with A2UI's SDK that what frost accepts is a valid A2UI surface over the catalog here.
 */
import { isSafeInputText } from './agent-tools.spec';

// ---- The catalog (A2UI's catalog format: a JSON Schema document) --------------------------------

const COMMON = 'https://a2ui.org/specification/v1_0/common_types.json#/$defs/';
const ref = (name: string, description: string) => ({ $ref: `${COMMON}${name}`, description });

const component = (name: string, description: string, properties: Record<string, unknown>, required: readonly string[]) => ({
  type: 'object',
  allOf: [{ type: 'object', description, properties: { component: { const: name }, ...properties }, required: ['component', ...required] }, { $ref: `${COMMON}ComponentCommon` }],
  unevaluatedProperties: false,
});

/** Names the catalog. Never fetched (`.invalid` does not resolve). */
export const AGENT_SURFACE_CATALOG_ID = 'https://frost.invalid/catalogs/agent-surfaces/v1/catalog.json';

/** The components a surface may hold. `Column` is the root and only the root. */
export const AGENT_SURFACE_COMPONENTS = ['Column', 'MetricTile', 'IssueList', 'Suggestion'] as const;
export type AgentSurfaceComponentName = (typeof AGENT_SURFACE_COMPONENTS)[number];

export const METRIC_TONES = ['neutral', 'good', 'warn', 'bad'] as const;
export type MetricTone = (typeof METRIC_TONES)[number];
export const ISSUE_SEVERITIES = ['error', 'warning', 'notice'] as const;
export type IssueSeverity = (typeof ISSUE_SEVERITIES)[number];
export const ISSUE_SEVERITY_LABELS: { readonly [S in IssueSeverity]: string } = { error: 'Error', warning: 'Warning', notice: 'Notice' };

/** Bounds on one surface. Over a bound the call is refused, never cut. */
export const AGENT_SURFACE_LIMITS = {
  /** Components in a surface, the root included. */
  maxComponents: 24,
  /** The whole input as JSON text (characters). */
  maxChars: 8000,
  /** The resolved view as JSON text (characters): two lists bound to the same data count twice. */
  maxViewChars: 12000,
  /** Surfaces one turn may show (the broker refuses the next): bounds a stored entry. */
  maxSurfacesPerTurn: 4,
  /** Issues in one list. */
  maxIssues: 12,
  /** Suggestions in a surface. */
  maxSuggestions: 4,
  /** Any shown text but a suggestion's label (characters). */
  maxTextChars: 240,
  /** A suggestion's label (characters). */
  maxLabelChars: 80,
  /** A component id or a data key (characters; see `SURFACE_KEY_PATTERN`). */
  maxKeyChars: 32,
} as const;

/**
 * A component id or a data key: letters, digits, `_` and `-` (and never `__proto__`, `constructor`
 * or `prototype`, which the schema refuses by name). A binding's path is `/` and one data key, so
 * no key holds `/` or `~` and a JSON Pointer reading names the same value as a plain lookup.
 */
export const SURFACE_KEY_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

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

// ---- A suggestion's label -----------------------------------------------------------------------

/**
 * Whether `text` may be a suggestion's label: 1 to `maxLabelChars` characters of safe text
 * (`isSafeInputText`: no control, bidi or invisible character), with no space at either end and no
 * run of spaces. So the label drawn in the panel is, character for character, the message a press
 * sends (CSS collapses neither end nor any run, because there is none).
 */
export function isSuggestionLabel(text: unknown): text is string {
  return typeof text === 'string' && text.length >= 1 && text.length <= AGENT_SURFACE_LIMITS.maxLabelChars && isSafeInputText(text, 'text') && !/^\s|\s$|\s{2}/.test(text);
}

// ---- The resolved view (what the panel draws) -------------------------------------------------

export interface SurfaceIssue {
  readonly severity: IssueSeverity;
  readonly title: string;
  readonly detail: string | null;
}

/** One drawn item, in the root's order. Every binding is already resolved: these are the shown strings. */
export type AgentSurfaceItem =
  | { readonly kind: 'metric'; readonly id: string; readonly label: string; readonly value: string; readonly caption: string | null; readonly tone: MetricTone }
  | { readonly kind: 'issues'; readonly id: string; readonly heading: string | null; readonly issues: readonly SurfaceIssue[] }
  | { readonly kind: 'suggestion'; readonly id: string; readonly label: string };

/**
 * A surface main checked and resolved (`surface-check.ts`): plain data, at most
 * `maxComponents - 1` items and `maxViewChars` of JSON text. Set on a tool card (`AgentToolCardView.surface`) only by main, only
 * for a `show_surface` call its broker answered `shown: true`.
 */
export interface AgentSurfaceView {
  /** The surface's id: its tool call's id. */
  readonly surfaceId: string;
  readonly items: readonly AgentSurfaceItem[];
}

// ---- Fixtures (tests on both sides use the same surface) ----------------------------------------

/** A valid `show_surface` input. Its `score` and `issues` are bound to the data model. */
export const SURFACE_FIXTURE_INPUT = {
  components: [
    { id: 'root', component: 'Column', children: ['score', 'issues', 'explain', 'warnings'] },
    { id: 'score', component: 'MetricTile', label: 'Health score', value: { '@path': '/score' }, caption: 'out of 100', tone: 'warn' },
    { id: 'issues', component: 'IssueList', heading: 'Fix first', issues: { '@path': '/issues' } },
    { id: 'explain', component: 'Suggestion', label: 'Explain the title issue' },
    { id: 'warnings', component: 'Suggestion', label: 'Show every warning on this page' },
  ],
  data: {
    score: 72,
    issues: [
      { severity: 'error', title: 'Title is missing', detail: 'The page has no <title> element.' },
      { severity: 'warning', title: 'Meta description is short', detail: '48 characters; aim for 120 to 160.' },
      { severity: 'notice', title: 'One image has no alt text' },
    ],
  },
} as const;

/** What `SURFACE_FIXTURE_INPUT` resolves to for the call `surfaceId`. */
export function surfaceFixtureView(surfaceId: string): AgentSurfaceView {
  return {
    surfaceId,
    items: [
      { kind: 'metric', id: 'score', label: 'Health score', value: '72', caption: 'out of 100', tone: 'warn' },
      {
        kind: 'issues',
        id: 'issues',
        heading: 'Fix first',
        issues: [
          { severity: 'error', title: 'Title is missing', detail: 'The page has no <title> element.' },
          { severity: 'warning', title: 'Meta description is short', detail: '48 characters; aim for 120 to 160.' },
          { severity: 'notice', title: 'One image has no alt text', detail: null },
        ],
      },
      { kind: 'suggestion', id: 'explain', label: 'Explain the title issue' },
      { kind: 'suggestion', id: 'warnings', label: 'Show every warning on this page' },
    ],
  };
}

// ---- The panel ----------------------------------------------------------------------------------

/** Shown in the card when a surface cannot be drawn (its module failed to load, or a view threw). */
export const SURFACE_NOT_DRAWN_MESSAGE = 'This card could not be drawn.';

/** `data-testid` values (unit and e2e tests find the surface by them). */
export const SURFACE_TEST_IDS = {
  surface: 'agent-surface',
  metric: 'agent-surface-metric',
  issues: 'agent-surface-issues',
  issue: 'agent-surface-issue',
  suggestion: 'agent-surface-suggestion',
  notDrawn: 'agent-surface-not-drawn',
} as const;
