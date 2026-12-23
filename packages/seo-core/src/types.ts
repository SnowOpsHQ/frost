import type { AuditRenderProfile, TabOverrides } from '@app/specs/render-profile.spec';
import type { AccessibilityRunState } from '@app/specs/seo-compliance.spec';
import type { ScoreBand, SeoCategory, SeoRuleId, SeoRuleSpec, SeoSeverity } from '@app/specs/seo-rules.spec';
import type { CheckKind } from '@app/specs/seo-checks.spec';
import type { SeoUnavailableReason } from '@app/specs/seo-sidebar.spec';
// Types only: the snapshot's Zod schema stays in main (it is the untrusted page's data).
import type { CappedText, PageHeading, PageImage, PageLink, PageSnapshot, PageSocial, TruncatedField } from '@app/specs/seo-snapshot.spec';
import type { AiReadinessReport } from './ai-readiness';
import type { ComplianceReport } from './compliance/model';
import type { ContentReport } from './content/report';
import type { IndexabilityReport } from './indexability/model';
import type { JavascriptReport } from './javascript/report';
import type { PageTypeReport } from './page-type';
import type { SpeedReport } from './performance/model';
import type { SchemaReport } from './schema/model';

export type { CappedText, ExtractedSnapshot, HreflangLink, ImageSize, PageContext, PageHeading, PageImage, PageLink, PageSnapshot, PageSocial, RedirectHop, ResponseHeader, ResponseMeta, RobotsFetch } from '@app/specs/seo-snapshot.spec';

/** One labelled value a finding shows (e.g. `Length` → `72 characters`). Plain text, never markup. */
export interface FindingFact {
  readonly label: string;
  readonly value: string;
}

/**
 * What a failing check reports: labelled facts, up to `FINDING_SAMPLE_LIMIT` offending values
 * (`samples`), and, for rules that count elements, how many failed (`count`).
 */
export interface FindingDetails {
  readonly facts: readonly FindingFact[];
  readonly samples: readonly string[];
  readonly count?: number;
}

/** A rule: its catalog entry (`seo-rules.spec.ts`) plus the check, `null` when the page passes. */
export interface SeoRule extends SeoRuleSpec {
  readonly id: SeoRuleId;
  check(snapshot: PageSnapshot): FindingDetails | null;
}

/** A failing rule on one page. */
export interface Finding {
  readonly ruleId: SeoRuleId;
  readonly category: SeoCategory;
  readonly severity: SeoSeverity;
  readonly title: string;
  readonly why: string;
  readonly fix: string;
  readonly details: FindingDetails;
}

export type SeverityCounts = Readonly<Record<SeoSeverity, number>>;

/** What the On-Page panel shows, derived from the snapshot (bounded by its caps). */
export interface PageFacts {
  readonly url: string;
  /** The first title, `null` when there is none. */
  readonly title: CappedText | null;
  readonly titleTotal: number;
  /** The first meta description with text, `null` when there is none. */
  readonly description: CappedText | null;
  readonly descriptionTotal: number;
  /** The first canonical, resolved (else as written); `null` when there is none. */
  readonly canonical: string | null;
  /** That canonical is longer than what was kept of it. */
  readonly canonicalTruncated: boolean;
  readonly canonicalTotal: number;
  /** Robots metas the page has; `null`: unknown (frost's time ran out, and nothing counted them). */
  readonly robotsTotal: number | null;
  /** Every robots meta as `name: content`, joined with ` · `; `null` when there is none. */
  readonly robots: string | null;
  /** The robots metas (`robots`, `googlebot` …) that ask not to index the page; empty when it may be indexed. */
  readonly noindexFor: readonly string[];
  readonly ogUrl: string | null;
  readonly lang: string | null;
  readonly viewport: string | null;
  readonly headings: readonly PageHeading[];
  readonly headingTotal: number;
  /** Not every heading was looked at. */
  readonly headingsTruncated: boolean;
  /** Which of the single values (`url`, `lang`, `ogUrl`, `viewport`), or the titles' count, were cut. */
  readonly truncatedFields: readonly TruncatedField[];
  readonly wordCount: number;
  readonly textTruncated: boolean;
  /** The head's scripts were not all looked at (render-blocking ones). */
  readonly blockingScriptsTruncated: boolean;
  /** The extractor hit its deadline somewhere; what that left short says so itself. */
  readonly partial: boolean;
  /** Counted over the first `analysed` links (`SNAPSHOT_LIMITS.maxLinks`) of `total`. */
  readonly links: { readonly analysed: number; readonly total: number; readonly internal: number; readonly external: number; readonly other: number; readonly nofollow: number };
  /** Counted over the first `analysed` images of `total`. */
  readonly images: { readonly analysed: number; readonly total: number; readonly missingAlt: number };
  /** The snapshot's links (at most `SNAPSHOT_LIMITS.maxLinks`, of `links.total`): the Links panel's rows. */
  readonly linkList: readonly PageLink[];
  /** The snapshot's images (at most `SNAPSHOT_LIMITS.maxImages`, of `images.total`): the Images panel's rows. */
  readonly imageList: readonly PageImage[];
  /** The Open Graph and Twitter card tags (`og:url` is `ogUrl`). */
  readonly social: PageSocial;
}

/** One page's audit. `findings` are ranked: errors, then warnings, then info, each in catalog order. */
export interface SeoAudit {
  readonly url: string;
  readonly takenAt: number;
  readonly durationMs: number;
  readonly score: number;
  readonly band: ScoreBand;
  /** `false` when a rule in `NOT_INDEXABLE_RULES` fails: the score is capped (`NOINDEX_SCORE_CAP`) and the card says "Not indexable". */
  readonly indexable: boolean;
  readonly counts: SeverityCounts;
  readonly findings: readonly Finding[];
  /** How many rules apply here, read all they read (`coverage.ts`) and found nothing: the Overview's "N checks passed". */
  readonly passed: number;
  readonly page: PageFacts;
  /** The page's structured data, read into one tree with its issues (the Schema panel, Task 3). */
  readonly schema: SchemaReport;
  /** The page's indexability: verdict, HTTP response, robots.txt, canonicals and hreflang (the Indexability panel, Task 4). */
  readonly indexability: IndexabilityReport;
  /** The page's speed measured with the audit (the Speed panel's fallback until it measures live, Task 5); `null`: not measured. */
  readonly performance: SpeedReport | null;
  /** The page's security (HTTPS, mixed content, headers) and its accessibility check, if one ran (the Compliance panel, Task 6). */
  readonly compliance: ComplianceReport;
  /** The page's words, n-grams, readability and snippet widths (the Content panel, Phase 2.5 Task 3). */
  readonly content: ContentReport;
  /** The served HTML compared with the rendered page (the JavaScript panel, Phase 2.5 Task 2). */
  readonly javascript: JavascriptReport;
  /** The AI crawlers' robots.txt verdicts (Phase 9 Task 6); separate from `score`, which never reads it. */
  readonly aiReadiness: AiReadinessReport;
  /** What kind of page this is, worked out on this device from the snapshot (Phase 9 Task 8, `page-type.spec.ts`); never read by `score`. */
  readonly pageType: PageTypeReport;
  /** When the link, sitemap and return-link runs its findings are from started (`null`: from none). */
  readonly checkRuns: Readonly<Record<CheckKind, number | null>>;
}

/**
 * `seo.getAudit`'s answer (`seo-sidebar.spec.ts`, `SEO_AUDIT_STATUSES`). A ready answer carries the
 * tab's accessibility run (`seo-compliance.spec.ts`, `AccessibilityRunState`) when main has one, the
 * render profile the audit ran under (`render-profile.spec.ts`, `AuditRenderProfile`; `null`: none),
 * and the tab overrides it ran under (`render-profile.spec.ts`, `TabOverrides`: the stamp, recorded
 * with every audit, with or without a profile; absent: all off). `documentSeq` is the document it read
 * (`TabState.documentSeq`): a reload of the same URL is another, and has no ready answer until it is audited.
 */
export type SeoAuditResponse =
  | { readonly status: 'pending'; readonly url: string }
  | { readonly status: 'ready'; readonly url: string; readonly audit: SeoAudit; readonly documentSeq?: number; readonly accessibilityRun?: AccessibilityRunState; readonly renderProfile?: AuditRenderProfile | null; readonly tabOverrides?: TabOverrides }
  | { readonly status: 'unavailable'; readonly url: string; readonly reason: SeoUnavailableReason };
