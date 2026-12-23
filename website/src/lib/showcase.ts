import {
  Activity, ChartNoAxesColumn, RotateCcwClock, Layers, Sparkles,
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

// The preview shows frost itself on a sample site (apps/desktop/e2e/website-captures.ts).
// Describe what each capture in src/assets/app/ shows.
export const views = {
  audit: "frost with the sample site forma.studio open beside the Overview panel. The page scores 82, with two things to fix: no meta description and an image without alt text.",
  agent: "The AI agent beside the page, asked what to fix first. It suggests alt text for the main photo and a meta description, and offers two follow-up questions.",
  render: "The page in a phone viewport, beside the JavaScript panel. Of 14 fields, 11 match. JavaScript changes the word count, links and headings.",
  rank: "A project’s Rankings with four searches. The site ranks 3rd for forest homes, and a chart shows it climbing from 7th over three weeks.",
  history: "The Changes panel comparing two versions of the page, saved a week apart. It marks 12 changes, including a new title and a Forest homes heading.",
} as const satisfies Record<(typeof features)[number]["id"], string>;

// The rail items people can open in the preview, and where each one starts in the 1280 × 800 window.
export const railPanels = [
  { id: "overview", name: "Overview", y: 64 },
  { id: "on-page", name: "On-Page", y: 112, alt: "On-Page shows the title at a good length, a missing meta description and the page’s five headings." },
  { id: "content", name: "Content", y: 148, alt: "Content previews the page as a search result and measures its title." },
  { id: "links", name: "Links", y: 184, alt: "Links lists nine internal links with a status for each." },
  { id: "images", name: "Images", y: 220, alt: "Images reports that the page’s one image has no alt text." },
  { id: "social", name: "Social", y: 256, alt: "Social previews the card people see when they share the page. Every check passed." },
  { id: "schema", name: "Schema", y: 292, alt: "Schema finds valid structured data for an organization and a website." },
  { id: "indexability", name: "Indexability", y: 340, alt: "Indexability confirms that search engines may crawl and index the page." },
  { id: "speed", name: "Page Speed", y: 376, alt: "Page Speed rates the largest paint and layout shift as good." },
  { id: "compliance", name: "Compliance", y: 412, alt: "Compliance shows a secure page with two security headers to add." },
  { id: "javascript", name: "JavaScript", y: 448, alt: "JavaScript compares the served HTML with the rendered page. Of 14 fields, 11 match." },
  { id: "visibility", name: "Visibility", y: 532, alt: "Visibility gives the page a partial AI readiness score of 84." },
  { id: "changes", name: "Changes", y: 616 },
  { id: "inspector", name: "Inspector", y: 652, alt: "Inspector shows the page’s document tree and a button to pick an element." },
] as const;
