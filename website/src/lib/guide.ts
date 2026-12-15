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
    task: "Start with the health score, priority findings, and the evidence behind each one.",
    alt: "The Overview panel shows a health score of 64, three issues to fix and seven notices.",
  },
  {
    id: "on-page", name: "On-Page", icon: FileText,
    task: "Check the title, meta description, canonical URL, and heading order.",
    alt: "On-Page shows the page title, its search result width and the meta description.",
  },
  {
    id: "content", name: "Content", icon: FilePenLine,
    task: "Draft a search snippet and compare desktop and mobile previews. Check where a target query appears.",
    alt: "Content previews a cold-brew coffee guide in desktop and mobile search results.",
  },
  {
    id: "links", name: "Links", icon: Link,
    task: "Filter internal and external links, highlight them on the page, or run a status check.",
    alt: "The Links panel lists two internal links and offers a status check.",
  },
  {
    id: "images", name: "Images", icon: Image,
    task: "Find missing alt text, oversized files, and images that load too late.",
    alt: "Images flags one of two images for missing alt text.",
  },
  {
    id: "social", name: "Social", icon: Share2,
    task: "Preview how Open Graph and Twitter card tags describe the page when someone shares it.",
    alt: "Social flags the Open Graph image URL and shows a preview of the shared page.",
  },
  {
    id: "schema", name: "Schema", icon: Braces,
    task: "Inspect structured data and locate missing fields or invalid JSON-LD.",
    alt: "Schema identifies an organization, a breadcrumb list and a product in three JSON-LD blocks.",
  },
  {
    id: "indexability", name: "Indexability", icon: SearchCheck,
    task: "Review HTTP status, canonical tags, robots rules, sitemaps, and hreflang links.",
    alt: "Indexability reports an indexable page with a 200 response and no blocking robots directives.",
  },
  {
    id: "page-speed", name: "Page Speed", icon: Zap,
    task: "Inspect Core Web Vitals, request sizes, and third-party traffic for this page load.",
    alt: "Page Speed shows a good lab verdict and the Core Web Vitals for the current visit.",
  },
  {
    id: "compliance", name: "Compliance", icon: ShieldCheck,
    task: "Review HTTPS and security headers or run an accessibility check.",
    alt: "Compliance flags an HTTP page as insecure and shows its response headers.",
  },
  {
    id: "javascript", name: "JavaScript", icon: FileCode,
    task: "Compare the HTML sent by the server with the page after JavaScript runs.",
    alt: "JavaScript reports identical content in the served HTML and the rendered page.",
  },
  {
    id: "serp", name: "SERP", icon: ListFilter,
    task: "Open a Google, Bing, or DuckDuckGo results page to see result types and which domains appear most.",
    alt: "SERP breaks down a search into organic results, an ad, a featured snippet and related questions.",
  },
  {
    id: "visibility", name: "Visibility", icon: Eye,
    task: "Send test requests using search and AI crawler user agents. Compare responses and robots rules.",
    alt: "Visibility compares the browser with seven crawlers. Three receive different responses.",
  },
  {
    id: "search-console", name: "Search Console", icon: ChartSpline,
    task: "Connect a Google property for read-only performance data, filters, and URL inspection.",
    alt: "Search Console shows 60 clicks and 600 impressions for the sample page over 28 days.",
  },
  {
    id: "changes", name: "Changes", icon: Copy,
    task: "Capture the current version, compare it with a previous visit, or take a screenshot.",
    alt: "Changes shows capture controls, two saved versions and a comparison of the page.",
  },
  {
    id: "inspector", name: "Inspector", icon: SquareDashedMousePointer,
    task: "Pick an element on the page or search its DOM and inspect the source.",
    alt: "Inspector shows the element picker and the document tree with head and body nodes.",
  },
];
