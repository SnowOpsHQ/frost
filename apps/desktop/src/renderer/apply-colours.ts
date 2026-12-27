/** Apply a complete palette in the next paint. A hover transition must not
 * leave light-theme text on a dark background (or the reverse). */
export function applyColours(scheme: 'light' | 'dark'): void {
  const root = document.documentElement;
  const previous = root.dataset.theme;
  if (previous === scheme) return;
  root.dataset.theme = scheme;
  // Both views choose their initial palette before mounting any controls.
  if (!previous) return;
  // Finishing a tab's transition can start the close button's transition.
  // Settle both levels before the browser paints the new palette.
  for (let level = 0; level < 2; level++) {
    const colours = document.getAnimations?.().filter(
      (a) => a instanceof CSSTransition && /color|shadow/.test(a.transitionProperty),
    );
    if (!colours?.length) break;
    for (const transition of colours) transition.finish();
  }
}
