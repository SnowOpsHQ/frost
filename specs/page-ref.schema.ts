/** The Zod schema of `page-ref.spec.ts`'s `PageRef` (main and the IPC contract only: Zod stays out of the chrome). */
import { z } from 'zod';
import { PAGE_REF_URL_MAX_LENGTH, type PageRef } from './page-ref.spec';

/** A page the chrome names. `url` is empty for a tab with no page. */
export const PageRefSchema = z.strictObject({
  tabId: z.int().positive(),
  documentSeq: z.int().nonnegative(),
  url: z.string().max(PAGE_REF_URL_MAX_LENGTH),
}) satisfies z.ZodType<PageRef>;
