import { useCallback, useLayoutEffect, useState, type RefObject } from 'react';

/** The side of the table that has more columns than show, if any. */
export type MoreColumns = 'start' | 'end' | 'both';

/**
 * Fits a table into the box that scrolls it (acceptance `rankings.feature.md`, A table wider than its
 * sheet): its Trend column gives way first (`data-trend="hidden"` on the box, set here and not rendered,
 * so the table can be measured with it), then the box scrolls. `wide`: the box scrolls; `more`: where the
 * hidden columns are. Pass the immutable read that supplied the rows and columns as `content`.
 * Call `onScroll` as it scrolls.
 */
export function useTableFit(box: RefObject<HTMLElement | null>, content: object): { readonly wide: boolean; readonly more: MoreColumns | undefined; readonly onScroll: () => void } {
  const [fit, setFit] = useState<{ wide: boolean; more: MoreColumns | undefined }>({ wide: false, more: undefined });
  const read = useCallback(() => {
    const element = box.current;
    if (element === null) return;
    const hidden = element.scrollWidth - element.clientWidth;
    const wide = hidden > 0;
    // A scroll position can be a fraction of a pixel short of the end.
    const start = wide && element.scrollLeft >= 1;
    const end = wide && element.scrollLeft < hidden - 1;
    const more = start && end ? 'both' : start ? 'start' : end ? 'end' : undefined;
    setFit((now) => (now.wide === wide && now.more === more ? now : { wide, more }));
  }, [box]);
  const measure = useCallback(() => {
    const element = box.current;
    if (element === null) return;
    const at = element.scrollLeft;
    delete element.dataset['trend'];
    if (element.scrollWidth > element.clientWidth) element.dataset['trend'] = 'hidden';
    element.scrollLeft = at;
    read();
  }, [box, read]);
  // Only new data or a resize can change the fit. Updating an edge hint must not
  // temporarily unhide Trend and force the browser to lay out the table twice.
  useLayoutEffect(measure, [measure, content]);
  useLayoutEffect(() => {
    if (box.current === null || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [box, measure]);
  return { ...fit, onScroll: read };
}
