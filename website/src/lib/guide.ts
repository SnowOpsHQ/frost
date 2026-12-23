import {
  Gauge, FileText, FilePenLine, Link, Image, Share2, Braces, SearchCheck,
  Zap, ShieldCheck, FileCode, ListFilter, Eye, ChartSpline, Copy, SquareDashedMousePointer,
} from "@lucide/astro";

export const topics = [
  ["getting-started", "Getting started"],
  ["first-audit", "Your first audit"],
  ["seo-panels", "SEO panels"],
  ["ai-agent", "AI agent"],
  ["render-profiles", "Render profiles"],
  ["rank-tracking", "Rank tracking"],
  ["change-history", "Change history"],
];

export const panels = [
  {
    id: "overview", name: "Overview", icon: Gauge,
    task: "Start with the health score and the list of things to fix. Open a finding for the evidence and a fix.",
    alt: "Overview shows a health score of 64, a strip of 19 check areas and three things to fix. The first is open with its fix.",
  },
  {
    id: "on-page", name: "On-Page", icon: FileText,
    task: "Check the title, meta description, canonical URL, and heading order.",
    alt: "On-Page shows a title at a good length, a meta description that is cut off on mobile and the page’s heading outline.",
  },
  {
    id: "content", name: "Content", icon: FilePenLine,
    task: "Preview the search result, draft a new snippet, and check readability or where a target query appears.",
    alt: "Content previews a cold-brew coffee guide as a mobile search result and measures its title and description.",
  },
  {
    id: "links", name: "Links", icon: Link,
    task: "Filter internal and external links, highlight them on the page, or check that they work.",
    alt: "Links lists two internal links and offers a Check links button.",
  },
  {
    id: "images", name: "Images", icon: Image,
    task: "Find missing alt text, oversized files, and images that load too late.",
    alt: "Images reports that one of two images has no alt text and lists the other image checks.",
  },
  {
    id: "social", name: "Social", icon: Share2,
    task: "Preview how Open Graph and Twitter card tags describe the page when someone shares it.",
    alt: "Social previews the Open Graph card and flags its image, which needs a secure URL.",
  },
  {
    id: "schema", name: "Schema", icon: Braces,
    task: "Inspect structured data and locate missing fields or invalid JSON-LD.",
    alt: "Schema lists an organization, a breadcrumb list and a product, with the organization’s fields below.",
  },
  {
    id: "indexability", name: "Indexability", icon: SearchCheck,
    task: "Review HTTP status, canonical tags, robots rules, sitemaps, and hreflang links.",
    alt: "Indexability reports an indexable page. Crawling, the response, robots directives and the canonical link all pass.",
  },
  {
    id: "page-speed", name: "Page Speed", icon: Zap,
    task: "Inspect Core Web Vitals, request sizes, and third-party traffic for this page load.",
    alt: "Page Speed is good so far. LCP and CLS are measured, and INP waits for someone to interact with the page.",
  },
  {
    id: "compliance", name: "Compliance", icon: ShieldCheck,
    task: "Review HTTPS and security headers or run an accessibility check.",
    alt: "Compliance reports a page that is not served over HTTPS and four security headers to add.",
  },
  {
    id: "javascript", name: "JavaScript", icon: FileCode,
    task: "Compare the HTML sent by the server with the page after JavaScript runs.",
    alt: "JavaScript shows that all 14 fields match in the served HTML and the rendered page.",
  },
  {
    id: "serp", name: "SERP", icon: ListFilter,
    task: "Open a Google, Bing, or DuckDuckGo results page to see result types and which domains appear most.",
    alt: "SERP shows which domains own the organic results, then lists each result by type, including an ad and a featured snippet.",
  },
  {
    id: "visibility", name: "Visibility", icon: Eye,
    task: "Send test requests using search and AI crawler user agents. Compare responses and robots rules.",
    alt: "Visibility reports that three of seven crawlers get something different from the browser, and lists what differs.",
  },
  {
    id: "search-console", name: "Search Console", icon: ChartSpline,
    task: "Connect a Google property for read-only performance data, filters, and URL inspection.",
    alt: "Search Console shows 60 clicks and 600 impressions for the sample page over 28 days, with a chart and the top queries.",
  },
  {
    id: "changes", name: "Changes", icon: Copy,
    task: "Save a version of the page, compare it with an earlier one, or take a screenshot.",
    alt: "Changes compares two saved versions of a page and marks five changes, including the title.",
  },
  {
    id: "inspector", name: "Inspector", icon: SquareDashedMousePointer,
    task: "Pick an element on the page or search its DOM and inspect the source.",
    alt: "Inspector shows the page’s document tree with an image selected. Its details say that alt text is missing.",
  },
];
