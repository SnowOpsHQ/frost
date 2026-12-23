// What of the chrome's own covers the page now, by the name it shows (`floating-view.feature.md`, Focus): Find works
// on the page, so it doesn't open under a sheet or the image preview, and says which one to close. The command
// palette isn't one: it makes way for what it runs.

/** What the page column holds that is no sheet: the page's own area, and the palette with its line. */
const NO_SHEET = '.page-area, .palette-sheet, .palette-status, [hidden]';

function nameOf(el: Element): string {
  const labelledBy = el.getAttribute('aria-labelledby');
  return (el.getAttribute('aria-label') ?? (labelledBy === null ? null : document.getElementById(labelledBy)?.textContent) ?? '').trim();
}

/** The name of the sheet or preview over the page; `null`: none, or only the palette. */
export function coveringSheet(): string | null {
  const preview = document.querySelector('.image-preview[open]');
  if (preview) return nameOf(preview);
  for (const el of document.querySelector('.page-column')?.children ?? []) if (!el.matches(NO_SHEET)) return nameOf(el);
  return null;
}
