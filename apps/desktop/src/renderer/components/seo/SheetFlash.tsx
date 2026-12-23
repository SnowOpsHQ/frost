import type { ReactNode } from 'react';
import { Flash, useFlash } from './actions';
import { SheetFlashContext } from './sheet-status';

/**
 * A status line of the SEO Sheet itself, over the foot of `children` (its panel). A panel's own flash goes with the
 * panel, and a page that is loaded again replaces it: what must still be read then is said here (`useSheetFlash`).
 */
export function SheetFlash({ children }: { readonly children: ReactNode }) {
  const [message, flash] = useFlash();
  return (
    <SheetFlashContext.Provider value={flash}>
      {children}
      <div className="seo-sheet-flash">
        <Flash message={message} testId="seo-sheet-flash" />
      </div>
    </SheetFlashContext.Provider>
  );
}
