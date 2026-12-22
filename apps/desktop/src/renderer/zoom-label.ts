// The status bar's zoom indicator (spec `page-commands.feature.md`, Renderer). Pure.

/** The active tab's zoom as the status bar shows it (`'110%'`). */
export function zoomLabel(factor: number): string {
  return `${Math.round(factor * 100)}%`;
}
