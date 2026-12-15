import {
  Activity, ChartNoAxesColumn, RotateCcwClock, Layers, Sparkles,
  House, FileText, FilePenLine, Link, Image, Share2, Braces,
  SearchCheck, Zap, SlidersHorizontal,
} from "@lucide/astro";

export const features = [
  {
    id: "audit",
    icon: Activity,
    name: "Live audits",
    title: "Fix the right issues first.",
    text: "Get a health score for each page you visit. Open a finding to see what triggered it and how to fix it.",
    link: "Explore all 16 panels",
    anchor: "seo-panels",
  },
  {
    id: "agent",
    icon: Sparkles,
    name: "AI agent",
    title: "Ask about the page you’re on.",
    text: "Connect your preferred model and use 14 built-in SEO skills. Ask for a better title, a schema review, or a short list of fixes.",
    link: "Set up your agent",
    anchor: "ai-agent",
  },
  {
    id: "render",
    icon: Layers,
    name: "Render profiles",
    title: "See what JavaScript changes.",
    text: "Compare the HTML your server sent with the page your browser built. Change the device, crawler, or network for just one tab.",
    link: "Try a render profile",
    anchor: "render-profiles",
  },
  {
    id: "rank",
    icon: ChartNoAxesColumn,
    name: "Rank tracking",
    title: "Follow your search rankings.",
    text: "Save searches in a project and capture results as you go. Compare positions across dates and competitors, then export a CSV.",
    link: "Track your first search",
    anchor: "rank-tracking",
  },
  {
    id: "history",
    icon: RotateCcwClock,
    name: "Change history",
    title: "See what changed between visits.",
    text: "Capture a page before and after a release. Compare titles, headings, links, and structured data with versions stored on your device.",
    link: "Compare page versions",
    anchor: "change-history",
  },
] as const;

// The preview uses fixed examples. Nothing here contacts the example domain or a model.
export const auditPanels = [
  {
    name: "Overview", icon: House, summary: "Top findings",
    rows: [
      ["Images without alt text", "Describe the exterior in the main photo’s alt text so people using screen readers know what it shows.", true],
      ["Missing meta description", "Add a short description of the studio and its work to the page head.", true],
      ["Page is indexable", "The page returns 200 OK and allows indexing. Search engines can still choose a different canonical URL."],
    ],
  },
  {
    name: "On-Page", icon: FileText, summary: "Page metadata",
    rows: [
      ["Title", "Forma® — Architecture"],
      ["Missing meta description", "Add a brief summary of the studio’s work.", true],
      ["Canonical URL", "https://forma.studio/"],
      ["Heading outline", "The page has one H1 and three H2 headings."],
    ],
  },
  {
    name: "Content", icon: FilePenLine, summary: "Target query · forest homes",
    rows: [
      ["Title missing query", "Consider mentioning forest homes if they’re a focus of the studio.", true],
      ["Query in heading", "The heading “Forest homes” contains both words."],
      ["Query in introduction", "Both words occur in the first 100 words."],
    ],
  },
  {
    name: "Links", icon: Link, summary: "Links on this page",
    rows: [
      ["12 internal links", "These include the Work, Studio and Contact pages."],
      ["3 external links", "Three project credits point to other websites."],
      ["Descriptive link text", "Each link has text that describes its destination."],
    ],
  },
  {
    name: "Images", icon: Image, summary: "8 images",
    rows: [
      ["1 image without alt text", "forest-house.webp needs a description of the house and its setting.", true],
      ["8 images sized correctly", "All eight images specify width and height."],
      ["Loading priority", "The first visible image loads immediately."],
    ],
  },
  {
    name: "Social", icon: Share2, summary: "Social previews",
    rows: [
      ["Open Graph title", "Forma® — Architecture"],
      ["Preview image", "forest-house.webp · 1200 × 630"],
      ["Twitter card", "Large image summary card"],
    ],
  },
  {
    name: "Schema", icon: Braces, summary: "Structured data",
    rows: [
      ["Organization", "The JSON-LD names Forma as the studio."],
      ["WebSite", "The site URL matches the canonical page."],
      ["Valid JSON-LD", "Both structured data blocks parse successfully."],
    ],
  },
  {
    name: "Indexability", icon: SearchCheck, summary: "Indexable",
    rows: [
      ["200 OK", "The page loads without redirects."],
      ["Robots directives", "No noindex directive in HTML or HTTP headers."],
      ["Self-referencing canonical", "The canonical link points to https://forma.studio/."],
      ["robots.txt", "Googlebot and Bingbot can access this URL."],
    ],
  },
  {
    name: "Page Speed", icon: Zap, summary: "Core Web Vitals",
    rows: [
      ["LCP · 1.8 s", "The largest visible element renders in 1.8 seconds."],
      ["CLS · 0.02", "The layout stays stable as images load."],
      ["INP · 95 ms", "The page responds quickly to input."],
    ],
  },
  {
    name: "Compliance", icon: SlidersHorizontal, summary: "Security and accessibility",
    rows: [
      ["HTTPS", "The page loads over a secure connection."],
      ["No mixed content", "All linked resources use HTTPS."],
      ["Image descriptions", "The featured image has no text alternative.", true],
    ],
  },
] as const satisfies { name: string; icon: typeof House; summary: string; rows: readonly [string, string, boolean?][] }[];
