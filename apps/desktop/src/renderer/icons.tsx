import type { ReactNode } from 'react';
import { PASS_CHECK } from '@app/specs/design-tokens.spec';
import appIcon from '../../assets/icons/icon.png';

// frost's own toolbar icons: simple stroked shapes on a 24×24 grid, drawn for this app. They
// inherit `currentColor`; sizing and colour come from styles.css (no inline styles: strict CSP).

interface IconProps {
  readonly className?: string;
}

function Icon({ className, children }: IconProps & { readonly children: ReactNode }) {
  return (
    <svg
      className={className ? `icon ${className}` : 'icon'}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function ProjectsIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 7V5.5A1.5 1.5 0 0 1 4.5 4H9l2.5 3h8A1.5 1.5 0 0 1 21 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5V7Z" />
      <path d="M3 10h18" />
    </Icon>
  );
}

export function BackIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M19 12H5.5" />
      <path d="M11 6l-6 6 6 6" />
    </Icon>
  );
}

export function ForwardIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5 12h13.5" />
      <path d="M13 6l6 6-6 6" />
    </Icon>
  );
}

export function ReloadIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M18.6 13.2A6.8 6.8 0 1 1 16.8 7" />
      <path d="M18.8 3.8v4.4h-4.4" />
    </Icon>
  );
}

export function StopIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M7 7l10 10" />
      <path d="M17 7L7 17" />
    </Icon>
  );
}

export function LockIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="6" y="10.5" width="12" height="9" rx="2.2" />
      <path d="M8.8 10.5V8.2a3.2 3.2 0 0 1 6.4 0v2.3" />
    </Icon>
  );
}

export function NotSecureIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 11.2v4.6" />
      <path d="M12 8.2h.01" />
    </Icon>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="10.8" cy="10.8" r="5.8" />
      <path d="M15.2 15.2L19.5 19.5" />
    </Icon>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 5.5v13" />
      <path d="M5.5 12h13" />
    </Icon>
  );
}

export function MinusIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5.5 12h13" />
    </Icon>
  );
}

/** The SEO Devtools switch: a window with its drawer along the foot. */
export function DrawerIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3.5" y="5" width="17" height="14" rx="2.6" />
      <path d="M3.5 14h17" />
    </Icon>
  );
}

/** Site Crawl: a page and the two it leads to. */
export function CrawlIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="5.5" r="2.2" />
      <circle cx="6" cy="18" r="2.2" />
      <circle cx="18" cy="18" r="2.2" />
      <path d="M12 7.7v3.8M6 15.8v-1.5a2.8 2.8 0 0 1 2.8-2.8h6.4a2.8 2.8 0 0 1 2.8 2.8v1.5" />
    </Icon>
  );
}

/** AI Answers: a speech bubble. */
export function AnswersIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4A2.5 2.5 0 0 1 4 13.5Z" />
    </Icon>
  );
}

/** History: a clock. */
export function HistoryIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 7.5V12l3 2" />
    </Icon>
  );
}

/** The tab close button's ×: shorter arms than `StopIcon`, for a small hit target. */
export function CloseIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M7.75 7.75l8.5 8.5" />
      <path d="M16.25 7.75l-8.5 8.5" />
    </Icon>
  );
}

/** Fallback when a site's favicon is unavailable. */
export function GlobeIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4c-2.4 2.2-3.5 4.9-3.5 8s1.1 5.8 3.5 8" />
      <path d="M12 4c2.4 2.2 3.5 4.9 3.5 8s-1.1 5.8-3.5 8" />
      <path d="M4.6 9.3h14.8" />
      <path d="M4.6 14.7h14.8" />
    </Icon>
  );
}

/** frost's outlined mark (`docs/brand/mark.svg`), for the 16 px tab glyph. Larger sizes use `FrostAppIcon`. */
export function FrostMark(props: IconProps) {
  return (
    <svg
      className={props.className ? `mark ${props.className}` : 'mark'}
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <polygon points="24,4 41.32,14 41.32,34 24,44 6.68,34 6.68,14" />
      <polygon points="24,4 41.32,34 6.68,34" strokeOpacity="0.55" strokeWidth="1.5" />
      <polygon points="24,44 6.68,14 41.32,14" strokeOpacity="0.55" strokeWidth="1.5" />
      <polygon points="24,14 32.66,19 32.66,29 24,34 15.34,29 15.34,19" strokeWidth="1.7" />
      <path d="M24 4V44M6.68 14L41.32 34M41.32 14L6.68 34" strokeOpacity="0.38" strokeWidth="1.4" />
    </svg>
  );
}

/** frost's app icon, the glossy Crystal Prism (specs/brand.feature.md): for 40 px and up, beside the wordmark. */
export function FrostAppIcon({ className }: IconProps) {
  return <img className={className} src={appIcon} alt="" draggable={false} />;
}

/** A small warning triangle: the tab glyph of a tab showing its error or crash panel. */
export function AlertIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M10.3 4.9a2 2 0 0 1 3.4 0l7 12.2A2 2 0 0 1 19 20H5a2 2 0 0 1-1.7-2.9z" />
      <path d="M12 9.5v4.2" />
      <path d="M12 16.6h.01" />
    </Icon>
  );
}

/**
 * The panels' illustrations: 48×48, the same rounded stroke as frost's mark. A `panel-art-gap`
 * stroke is drawn in the page colour (styles.css) to cut a clean gap where a slash crosses a shape.
 */
function PanelArt({ className, children }: IconProps & { readonly children: ReactNode }) {
  return (
    <svg
      className={className ? `panel-art ${className}` : 'panel-art'}
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** Certificate refused: a shield with an exclamation mark. */
export function ShieldAlertArt(props: IconProps) {
  return (
    <PanelArt {...props}>
      <path d="M24 5.5l14.5 5.2v10.6c0 9.4-6 17.2-14.5 21.2C15.5 38.5 9.5 30.7 9.5 21.3V10.7z" />
      <path d="M24 15.5v11" />
      <path d="M24 32.5h.01" />
    </PanelArt>
  );
}

/** Site unreachable: frost's globe (two meridians, two parallels), struck through. */
export function UnreachableArt(props: IconProps) {
  return (
    <PanelArt {...props}>
      <circle cx="24" cy="24" r="15" />
      <path d="M24 9c-4.4 4.1-6.5 9.1-6.5 15s2.1 10.9 6.5 15" />
      <path d="M24 9c4.4 4.1 6.5 9.1 6.5 15s-2.1 10.9-6.5 15" />
      <path d="M10.2 18.5h27.6" />
      <path d="M10.2 29.5h27.6" />
      <path className="panel-art-gap" d="M8.5 8.5l31 31" strokeWidth="6" />
      <path d="M8.5 8.5l31 31" />
    </PanelArt>
  );
}

/** Offline: three signal arcs and a dot, struck through. */
export function OfflineArt(props: IconProps) {
  return (
    <PanelArt {...props}>
      <path d="M6.5 19.5a25 25 0 0 1 35 0" />
      <path d="M12.5 25.8a16.5 16.5 0 0 1 23 0" />
      <path d="M18.6 32a8 8 0 0 1 10.8 0" />
      <path d="M24 38h.01" />
      <path className="panel-art-gap" d="M9 9l30 30" strokeWidth="6" />
      <path d="M9 9l30 30" />
    </PanelArt>
  );
}

/** Generic load failure: a page with an exclamation mark. */
export function PageAlertArt(props: IconProps) {
  return (
    <PanelArt {...props}>
      <path d="M13 5.5h15.5L37 14v26.5a2 2 0 0 1-2 2H13a2 2 0 0 1-2-2v-33a2 2 0 0 1 2-2z" />
      <path d="M28.5 5.5V14H37" />
      <path d="M24 21v9" />
      <path d="M24 35h.01" />
    </PanelArt>
  );
}

/** Crashed page: a browser frame split top to bottom by a jagged crack, its halves pushed apart. */
export function CrashArt(props: IconProps) {
  return (
    <PanelArt {...props}>
      <path d="M22 8.5H10a4 4 0 0 0-4 4v23a4 4 0 0 0 4 4h11.5l-3-6.5 4.5-6-5-4.5z" />
      <path d="M27.5 8.5H38a4 4 0 0 1 4 4v23a4 4 0 0 1-4 4H27l-3-6.5 4.5-6-5-4.5z" />
      <path d="M6 16h13" />
      <path d="M26.2 16H42" />
      <path d="M10.5 12.3h.01" />
      <path d="M14.5 12.3h.01" />
    </PanelArt>
  );
}

// ---- Permission prompt icons (24×24, the toolbar's stroke) -------------------------------------

/** Location: a map pin with a hollow centre. */
export function LocationIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 20.5s-6.2-5.6-6.2-10.6a6.2 6.2 0 0 1 12.4 0c0 5-6.2 10.6-6.2 10.6z" />
      <circle cx="12" cy="9.9" r="2.3" />
    </Icon>
  );
}

/** Notifications: a bell with its clapper. */
export function BellIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6.2 16.5V11a5.8 5.8 0 0 1 11.6 0v5.5l1.5 1.6H4.7z" />
      <path d="M10.2 20.2a2 2 0 0 0 3.6 0" />
    </Icon>
  );
}

/** Camera: a video camera body with its lens wedge. */
export function CameraIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3.5" y="7" width="12" height="10" rx="2.2" />
      <path d="M15.5 10.6l5-2.8v8.4l-5-2.8" />
    </Icon>
  );
}

/** Microphone: a capsule on a stand. */
export function MicrophoneIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="9" y="3.8" width="6" height="10.4" rx="3" />
      <path d="M6 11.2a6 6 0 0 0 12 0" />
      <path d="M12 17.2v3" />
    </Icon>
  );
}

/** Camera and microphone: the camera with a small capsule beside it. */
export function CameraMicrophoneIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="2.8" y="8" width="10" height="8.4" rx="2" />
      <path d="M12.8 11l3.4-1.9v6.2l-3.4-1.9" />
      <rect x="18.3" y="5.6" width="3.2" height="6.4" rx="1.6" />
      <path d="M17.2 13.6a2.7 2.7 0 0 0 5.4 0" />
      <path d="M19.9 16.4v2" />
    </Icon>
  );
}

/** Clipboard read: a clipboard with two lines of text on it. */
export function ClipboardIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M8.5 5.5H7a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-11a2 2 0 0 0-2-2h-1.5" />
      <rect x="8.5" y="3.5" width="7" height="3.6" rx="1.2" />
      <path d="M8.6 12h6.8" />
      <path d="M8.6 15.6h4.4" />
    </Icon>
  );
}

// ---- SEO sidebar ------------------------------------------------------------------------------

/** The toolbar's sidebar toggle: a window with its panel docked on the left, as the SEO Sheet is. */
export function SidebarIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3.5" y="5" width="17" height="14" rx="2.6" />
      <path d="M9.5 5v14" />
      <path d="M5.8 9h1.4" />
      <path d="M5.8 12h1.4" />
    </Icon>
  );
}

/** Overview: a gauge with its needle. */
export function OverviewIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4.2 16.5a8 8 0 1 1 15.6 0" />
      <path d="M12 14.2l3.6-4.4" />
      <circle cx="12" cy="14.6" r="1.4" />
      <path d="M6.9 18.5h10.2" />
    </Icon>
  );
}

/** On-Page: a page with a headline and text lines. */
export function OnPageIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6.5 3.8h7.6l4.4 4.4v11a1.6 1.6 0 0 1-1.6 1.6H6.5a1.6 1.6 0 0 1-1.6-1.6V5.4a1.6 1.6 0 0 1 1.6-1.6z" />
      <path d="M14 3.9v4.4h4.4" />
      <path d="M8.2 12h7.2" />
      <path d="M8.2 15.2h7.2" />
      <path d="M8.2 8.8h3" />
    </Icon>
  );
}

/** Schema: curly braces around a dot. */
export function SchemaIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M8.5 4.5c-2 0-2.6 1-2.6 2.6v2.2c0 1.2-.8 2.2-2.1 2.7 1.3.5 2.1 1.5 2.1 2.7v2.2c0 1.6.6 2.6 2.6 2.6" />
      <path d="M15.5 4.5c2 0 2.6 1 2.6 2.6v2.2c0 1.2.8 2.2 2.1 2.7-1.3.5-2.1 1.5-2.1 2.7v2.2c0 1.6-.6 2.6-2.6 2.6" />
      <path d="M12 12h.01" />
    </Icon>
  );
}

/** Indexability: a magnifier over a page line. */
export function IndexabilityIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="M15 15l5 5" />
      <path d="M8 10.5h5" />
    </Icon>
  );
}

/** Page Speed: a lightning bolt. */
export function SpeedIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M13.2 3.5L5.8 13.3h5.6l-1 7.2 7.4-9.8h-5.6z" />
    </Icon>
  );
}

/** Compliance: a shield with a check mark. */
export function ComplianceIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 3.6l7 2.6v5.3c0 4.6-2.9 8.3-7 10.2-4.1-1.9-7-5.6-7-10.2V6.2z" />
      <path d="M8.8 12.2l2.2 2.2 4.2-4.4" />
    </Icon>
  );
}

export function ThemeIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5v17" />
      <path d="M12 6a6 6 0 0 1 0 12Z" fill="currentColor" />
    </Icon>
  );
}

/** An expander's chevron (points down; rotated by styles.css when collapsed). */
export function ChevronIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M7 10l5 5 5-5" />
    </Icon>
  );
}

/** Severity glyphs of the issue list. */
export function ErrorGlyph(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="8.2" />
      <path d="M9.2 9.2l5.6 5.6" />
      <path d="M14.8 9.2l-5.6 5.6" />
    </Icon>
  );
}

export function WarningGlyph(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M10.3 4.9a2 2 0 0 1 3.4 0l7 12.2A2 2 0 0 1 19 20H5a2 2 0 0 1-1.7-2.9z" />
      <path d="M12 9.8v3.8" />
      <path d="M12 16.6h.01" />
    </Icon>
  );
}

export function InfoGlyph(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="8.2" />
      <path d="M12 11.2v4.8" />
      <path d="M12 8h.01" />
    </Icon>
  );
}

export function CheckCircleIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="8.2" />
      <path d="M8.4 12.3l2.5 2.5 4.8-5" />
    </Icon>
  );
}

/** A passing status mark's check (PASS_CHECK): sized and stroked `--ok` by `.seo-pass-check`, inside a dot. */
export function PassCheck() {
  return (
    <svg className="seo-pass-check" viewBox={PASS_CHECK.viewBox} aria-hidden="true" focusable="false">
      <path d={PASS_CHECK.d} />
    </svg>
  );
}

/** The sidebar's empty-tab hint: a magnifier over a page. */
export function AuditArt(props: IconProps) {
  return (
    <PanelArt {...props}>
      <path d="M12 6h15l7 7v15" />
      <path d="M27 6v7h7" />
      <path d="M12 6a2 2 0 0 0-2 2v30a2 2 0 0 0 2 2h12" />
      <path d="M16 16h7" />
      <path d="M16 22h12" />
      <circle cx="32" cy="33" r="6" />
      <path d="M36.4 37.4l4.1 4.1" />
    </PanelArt>
  );
}

export function LinksIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M10.2 13.8a3.6 3.6 0 0 0 5.1 0l3-3a3.6 3.6 0 0 0-5.1-5.1l-1 1" />
      <path d="M13.8 10.2a3.6 3.6 0 0 0-5.1 0l-3 3a3.6 3.6 0 0 0 5.1 5.1l1-1" />
    </Icon>
  );
}

export function ImagesIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3.8" y="5" width="16.4" height="14" rx="2.2" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="M4.2 17l4.6-4.4 3.4 3.2 2.6-2.4 5 4.4" />
    </Icon>
  );
}

export function SocialIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="17" cy="6.2" r="2.4" />
      <circle cx="7" cy="12" r="2.4" />
      <circle cx="17" cy="17.8" r="2.4" />
      <path d="M9.1 10.8l5.8-3.4" />
      <path d="M9.1 13.2l5.8 3.4" />
    </Icon>
  );
}

/** Highlight mode: a dashed box around a cursor-free target. */
export function HighlightIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8" />
      <path d="M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8" />
      <path d="M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16" />
      <path d="M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" />
      <rect x="8.2" y="9.5" width="7.6" height="5" rx="1.2" />
    </Icon>
  );
}

export function OpenTabIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M13 5h6v6" />
      <path d="M19 5l-8 8" />
      <path d="M17 14v3.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 5 17.5v-9A1.5 1.5 0 0 1 6.5 7H10" />
    </Icon>
  );
}

export function CopyIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" />
    </Icon>
  );
}

/** Reserved space for a loading or unavailable social image. */
export function ImagePlaceholderArt({ className }: IconProps) {
  return (
    <svg className={className ? `seo-placeholder-art ${className}` : 'seo-placeholder-art'} viewBox="0 0 120 63" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <rect className="seo-placeholder-bg" x="0" y="0" width="120" height="63" />
      <circle className="seo-placeholder-shape" cx="86" cy="20" r="7" />
      <path className="seo-placeholder-shape" d="M0 63 L34 30 L54 48 L70 36 L120 63 Z" />
    </svg>
  );
}

/** The Schema panel's tree view: a root with two indented branches. */
export function TreeIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3.5" y="4" width="6" height="4.5" rx="1.2" />
      <rect x="13" y="10" width="7.5" height="4" rx="1.2" />
      <rect x="13" y="16.5" width="7.5" height="4" rx="1.2" />
      <path d="M6.5 8.5v10h6.5" />
      <path d="M6.5 12h6.5" />
    </Icon>
  );
}

/** The Schema panel's raw view: angle brackets around a slash. */
export function CodeIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M8 7.5L3.8 12 8 16.5" />
      <path d="M16 7.5l4.2 4.5-4.2 4.5" />
      <path d="M13.6 5.5l-3.2 13" />
    </Icon>
  );
}

/** A reference to another node by `@id`: a hooked arrow. */
export function RefIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5 5.5v5.5a3 3 0 0 0 3 3h11" />
      <path d="M15.5 10.5L19 14l-3.5 3.5" />
    </Icon>
  );
}

/** The Schema panel when a page has no structured data: a page with braces and an empty node. */
export function SchemaArt(props: IconProps) {
  return (
    <PanelArt {...props}>
      <path d="M12 6h15l7 7v25a2 2 0 0 1-2 2H12a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z" />
      <path d="M27 6v7h7" />
      <path d="M18.5 18c-2 0-2.6 1-2.6 2.4v1.8c0 1-.6 1.8-1.7 2.2 1.1.4 1.7 1.2 1.7 2.2v1.8c0 1.4.6 2.4 2.6 2.4" />
      <path d="M25.5 18c2 0 2.6 1 2.6 2.4v1.8c0 1 .6 1.8 1.7 2.2-1.1.4-1.7 1.2-1.7 2.2v1.8c0 1.4-.6 2.4-2.6 2.4" />
      <circle cx="22" cy="24.4" r="1.6" />
    </PanelArt>
  );
}

// ---- Indexability panel (Task 4) ------------------------------------------------------------

/** "Not indexable": a circle struck through. */
export function BlockedIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="8.2" />
      <path d="M6.3 6.3l11.4 11.4" />
    </Icon>
  );
}

/** "Canonicalised elsewhere": a page whose arrow leaves it for another. */
export function CanonicalIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M13 4.5H7A1.5 1.5 0 0 0 5.5 6v12A1.5 1.5 0 0 0 7 19.5h6" />
      <path d="M10 12h10" />
      <path d="M16.5 8.5L20 12l-3.5 3.5" />
    </Icon>
  );
}

/** An HTTP exchange: two arrows passing each other. */
export function ExchangeIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4.5 8.5h13" />
      <path d="M14.5 5.5l3 3-3 3" />
      <path d="M19.5 15.5h-13" />
      <path d="M9.5 12.5l-3 3 3 3" />
    </Icon>
  );
}

/** A crawler: a small robot head with an antenna. */
export function RobotIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="5" y="8" width="14" height="10.5" rx="3" />
      <path d="M12 8V5" />
      <circle cx="12" cy="4" r="1" />
      <path d="M9.3 12.6v.6M14.7 12.6v.6" />
      <path d="M9.5 15.6h5" />
    </Icon>
  );
}

/** A sitemap: a node fanning out to three. */
export function SitemapIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="9.5" y="3.8" width="5" height="4" rx="1" />
      <rect x="3.5" y="16.2" width="5" height="4" rx="1" />
      <rect x="9.5" y="16.2" width="5" height="4" rx="1" />
      <rect x="15.5" y="16.2" width="5" height="4" rx="1" />
      <path d="M12 7.8v8.4M6 16.2V13h12v3.2" />
    </Icon>
  );
}

/** A redirect hop: an arrow bending down and on. */
export function HopIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6 5v6.5a3 3 0 0 0 3 3h9" />
      <path d="M14.5 11l3.5 3.5-3.5 3.5" />
    </Icon>
  );
}

/** The SEO rail's "More panels" (Phase 11 Task 10): three dots in a row. */
export function MorePanelsIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="6" cy="12" r="1.3" />
      <circle cx="12" cy="12" r="1.3" />
      <circle cx="18" cy="12" r="1.3" />
    </Icon>
  );
}

/** The chrome row's Settings button (`SETTINGS_BUTTON`): an eight-toothed gear around a hub. */
export function SettingsIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9.9 5.4 L10.3 3.2 L13.7 3.2 L14.1 5.4 L15.1 5.9 L17.0 4.5 L19.5 7.0 L18.1 8.9 L18.6 9.9 L20.8 10.3 L20.8 13.7 L18.6 14.1 L18.1 15.1 L19.5 17.0 L17.0 19.5 L15.1 18.1 L14.1 18.6 L13.7 20.8 L10.3 20.8 L9.9 18.6 L8.9 18.1 L7.0 19.5 L4.5 17.0 L5.9 15.1 L5.4 14.1 L3.2 13.7 L3.2 10.3 L5.4 9.9 L5.9 8.9 L4.5 7.0 L7.0 4.5 L8.9 5.9z" />
      <circle cx="12" cy="12" r="2.8" />
    </Icon>
  );
}

/** A panel's "Keep on the rail" toggle (Phase 11 Task 10): a push pin. */
export function PinIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9 4h6" />
      <path d="M10 4v5l-3 4h10l-3-4V4" />
      <path d="M12 13v7" />
    </Icon>
  );
}

export function FeedbackIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 4C6.8 4 3 7.2 3 11.5c0 2.1 1 4.1 3 5.5l-1 4 5-2.3 2 .2c5.2 0 9-3.2 9-7.4S17.2 4 12 4Z" />
    </Icon>
  );
}

export function BugIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="6" y="7" width="12" height="14" rx="6" />
      <path d="M8 8V7a4 4 0 0 1 8 0v1M6.5 11H4L2.5 8M6 14H2m5 3H4l-1.5 3M17.5 11H20l1.5-3M18 14h4m-5 3h3l1.5 3" />
    </Icon>
  );
}

export function IdeaIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9 17c0-4-4-4-4-8a7 7 0 1 1 14 0c0 4-4 4-4 8ZM10 21h4" />
    </Icon>
  );
}
