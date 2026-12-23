// Public surface of the SEO engine (spec `specs/seo-rules.spec.ts`, `specs/seo-snapshot.spec.ts`;
// acceptance `specs/seo-rules.feature.md`). Pure TypeScript: no Electron, DOM, Node or Zod at
// runtime, so main and the chrome renderer can both import it.
export { countSeverities, pageFacts, panelStatus, rankFindings, runAudit, scoreAudit, scoreBand } from './audit';
export { RULES } from './rules';
export { skippedHeadingLevels } from './rules/body';
// What was read of the page, for whoever says that something passed or is missing.
export { accessibilityReading, auditCoverage, type AccessibilityState, type AuditCoverage, type ReadInput, type Reading } from './coverage';
export { copyValueOf } from './copy-values';
// An address the extractor may have cut: no longer one to open, copy or compare.
export { urlMayBeCut } from './util';
// The Images, Headings and Speed tables as CSV (Phase 11 Task 1, `seo-exports.spec.ts`).
export { exportCsv, headingsCsv, imagesCsv, speedCsv, type CsvExport } from './exports';
export * from './content';
export * from './javascript';
// AI readiness: the AI crawlers' robots.txt verdicts (Phase 9 Task 6).
export {
  aiBotVerdicts,
  aiReadinessChecks,
  aiReadinessOf,
  aiReadinessReport,
  parseLlmsTxt,
  type AgentReach,
  type AiBotVerdict,
  type AiReadiness,
  type AiReadinessAudit,
  type AiReadinessCheck,
  type AiReadinessReport,
  type LlmsTxtParse,
} from './ai-readiness';
// Page type, worked out on this device (Phase 9 Task 8).
export { pageTypeOf, type PageTypeReport, type PageTypeSignalHit } from './page-type';
// Link, sitemap and hreflang checks (Phase 2.5 Task 7).
export * from './checks';
export {
  accessibilityReport,
  allowsInlineScripts,
  analyseAccessibility,
  analyseSecurity,
  complianceReport,
  cspDirective,
  formatDuration,
  frameAncestors,
  frameAncestorsProtect,
  frameOptionsProtect,
  headerReferrerPolicy,
  hstsActive,
  isActiveKind,
  isLoopbackHost,
  isNosniff,
  metaReferrerPolicy,
  mixedContent,
  parseCsp,
  parseCspPolicy,
  parseHsts,
  scriptSources,
  securityVerdict,
  sourcesAllowInline,
  upgradesInsecureRequests,
  type A11yImpactGroup,
  type AccessibilityReport,
  type ComplianceReport,
  type CspDirective,
  type CspPolicy,
  type CspSource,
  type Hsts,
  type MixedContent,
  type SecurityFacts,
  type SecurityHeaderRow,
  type SecurityReport,
} from './compliance';
export {
  analyseIndexability,
  decodeRobotsBytes,
  groupsFor,
  inScope,
  headerReading,
  headerValues,
  indexabilityReport,
  isValidHreflang,
  matchRobots,
  normaliseRobotsPath,
  parseHreflangCode,
  noindexOf,
  parseLinkHeader,
  parseRobotsTxt,
  parseXRobotsTag,
  productToken,
  robotsPathOf,
  robotsPatternMatches,
  type CanonicalReport,
  type HreflangCode,
  type HreflangEntry,
  type HreflangReport,
  type HttpReport,
  type IndexabilityFacts,
  type IndexabilityReport,
  type LinkValue,
  type NoindexScope,
  type NoindexTag,
  type RobotsAgentVerdict,
  type RobotsFile,
  type RobotsGroup,
  type RobotsMatch,
  type RobotsReport,
  type RobotsRule,
  type RobotsRuleRef,
  type RobotsSitemapRef,
  type XRobotsTag,
} from './indexability';
export { altState, filterImages, imageCounts, missingAltSource, isLazyInFirstViewport, isOversized, isSvg, lacksDimensions, type AltState } from './images';
export { isCut, wordsRead } from './util';
export { csvCell, filterLinks, linkCounts, linksCsv, relFlags, type LinkCounts, type LinkFilter } from './links';
export {
  analyseSchema,
  formatJson,
  isAbsoluteWebUrl,
  isIsoDate,
  isIsoDuration,
  isSchemaOrgIri,
  lineAndColumn,
  locateJsonError,
  parseJson,
  shortTerm,
  typeChain,
  type JsonError,
  type JsonParse,
  type SchemaBlock,
  type SchemaBlockStatus,
  type SchemaEntity,
  type SchemaIssue,
  type SchemaProperty,
  type SchemaReport,
  type SchemaValue,
} from './schema';
export {
  extensionOf,
  formatBytes,
  formatCls,
  formatMs,
  formatVital,
  fromCache,
  hostOf,
  isThirdParty,
  isUncompressedText,
  measurementFindings,
  mimeOf,
  navigationReport,
  NAVIGATION_PHASES,
  registrableDomain,
  resourceType,
  siteOf,
  sizeUnavailable,
  speedReport,
  summariseSpeed,
  vitalBand,
  weightOf,
  type HostShare,
  type LargeResource,
  type NavigationPhase,
  type NavigationReport,
  type NavigationSpan,
  type NavigationTiming,
  type PerformanceMeasurement,
  type ResourceBreakdown,
  type ResourceRecord,
  type SpeedReport,
  type SpeedResponse,
  type SpeedSummary,
  type UncompressedResource,
  type VitalReading,
} from './performance';
// The site crawl's robots.txt reading (Phase 12 Task 6a): Crawl-delay and the crawl's verdicts, for the bare token.
export { crawlDelayFor, crawlRobotsParse, crawlRobotsRules, crawlRobotsRulesOf, type CrawlRobotsParse, type CrawlRobotsRules } from './crawl/crawl-delay';
// The site crawl's served-HTML audit (Phase 12 Task 6b): the snapshot adapter, the context from the fetch, the crawl rule set.
export { servedToPageSnapshot, type ServedFetchTiming } from './crawl/served-to-page';
export { crawlContext, crawlResponse, type CrawlFetchFacts } from './crawl/crawl-context';
export { CRAWL_RULES, crawlAudit } from './crawl/crawl-rules';
export { pageUrls, socialPreview, type SocialCard, type SocialImage, type SocialPreview, type SocialSource, type SocialValue } from './social';
export type {
  CappedText,
  ExtractedSnapshot,
  PageContext,
  ResponseMeta,
  RobotsFetch,
  Finding,
  ImageSize,
  FindingDetails,
  FindingFact,
  PageFacts,
  PageHeading,
  PageImage,
  PageLink,
  PageSnapshot,
  PageSocial,
  SeoAudit,
  SeoAuditResponse,
  SeoRule,
  SeverityCounts,
} from './types';
