/**
 * Agent surfaces: a small card the agent draws in its panel (plan `docs/plans/agent-surfaces.md`;
 * acceptance `agent-surfaces.feature.md`). The model sends compact items in `show_surface`.
 * Main checks them, builds the A2UI v1.0 components and resolves them. The panel draws the
 * resolved view. Plain values and pure functions, importing only the import-free
 * `agent-tools.spec.ts`, so the chrome renderer uses them without Zod or an A2UI package. The Zod
 * schemas are in `agent-surfaces.schema.ts` (main and runtime only). The A2UI catalog is in
 * `agent-surfaces-catalog.spec.ts`: a test reads it, nothing that ships does.
 */
import { isSafeInputText } from './agent-tools.spec';

// ---- What a surface may hold ------------------------------------------------------------------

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
  /** The compact tool arguments as JSON text, before local A2UI expansion (characters). */
  maxChars: 8000,
  /** The resolved view as JSON text (characters), including the generated IDs. */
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
  /** A component ID in a resolved view, including older chats (characters). */
  maxKeyChars: 32,
} as const;

/** Stored views can have older model-assigned IDs. The schema also excludes reserved names. */
export const SURFACE_KEY_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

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

/** One drawn item, in the root's order. These are the shown strings. */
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

/** The compact tool arguments for the standard audit card, in display order. */
export const SURFACE_FIXTURE_INPUT = {
  items: [
    { label: 'Health score', value: '72', caption: 'out of 100', tone: 'warn' },
    {
      issues: [
        { severity: 'error', title: 'Title is missing', detail: 'The page has no <title> element.' },
        { severity: 'warning', title: 'Meta description is short', detail: '48 characters; aim for 120 to 160.' },
        { severity: 'notice', title: 'One image has no alt text' },
      ],
      heading: 'Fix first',
    },
    { suggest: 'Explain the title issue' },
    { suggest: 'Show every warning on this page' },
  ],
} as const;

/** What `SURFACE_FIXTURE_INPUT` resolves to for the call `surfaceId`. */
export function surfaceFixtureView(surfaceId: string): AgentSurfaceView {
  return {
    surfaceId,
    items: [
      { kind: 'metric', id: 'c0', label: 'Health score', value: '72', caption: 'out of 100', tone: 'warn' },
      {
        kind: 'issues',
        id: 'c1',
        heading: 'Fix first',
        issues: [
          { severity: 'error', title: 'Title is missing', detail: 'The page has no <title> element.' },
          { severity: 'warning', title: 'Meta description is short', detail: '48 characters; aim for 120 to 160.' },
          { severity: 'notice', title: 'One image has no alt text', detail: null },
        ],
      },
      { kind: 'suggestion', id: 'c2', label: 'Explain the title issue' },
      { kind: 'suggestion', id: 'c3', label: 'Show every warning on this page' },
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
