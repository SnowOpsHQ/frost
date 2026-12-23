import type { SocialCard, SocialSource } from '@app/seo-core';

// The Social panel's sentences (acceptance `seo-panels.feature.md`, Page panel helpers). Pure.

const list = (words: readonly string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)!}`);

/** Whether the page's own title and description were read, to say that a card has none. */
export interface PageWords {
  readonly title: boolean;
  readonly description: boolean;
}

/** What `card` takes from tags that are not its own, and what it has none of, as far as `read`; `null` when all three are its own. */
export function borrowedLine(name: string, card: SocialCard, own: SocialSource, read: PageWords = { title: true, description: true }): string | null {
  const fields = [
    ['title', card.title.source],
    ['description', card.description.source],
    ['image', card.image?.source ?? 'none'],
  ] as const;
  const from = (source: SocialSource) => list(fields.filter(([, one]) => one === source && one !== own).map(([field]) => field));
  const taken = (['og', 'page'] as const).filter((source) => from(source) !== '').map((source) => `its ${from(source)} from ${source === 'og' ? 'Open Graph' : 'the page'}`);
  const unread = fields.filter(([field, source]) => source === 'none' && field !== 'image' && !read[field]).map(([field]) => field);
  const missing = list(fields.filter(([field, source]) => source === 'none' && !unread.some((one) => one === field)).map(([field]) => field)).replace(' and ', ' or ');
  const said = taken.length > 0 ? `The ${name} card takes ${taken.join(', and ')}.${missing === '' ? '' : ` It has no ${missing}.`}` : missing === '' ? null : `The ${name} card has no ${missing}.`;
  if (unread.length === 0) return said;
  return `${said === null ? `The ${name} card’s` : `${said} Its`} ${list(unread)} ${unread.length === 1 ? 'is not known: the page’s was' : 'are not known: the page’s were'} not read.`;
}

/** What `og-image-not-https` asks of an og:image written as `raw`. */
export function imageWarning(raw: string): { readonly title: string; readonly fix: string } {
  return /^\s*http:/i.test(raw)
    ? { title: 'This image needs a secure URL', fix: 'Publish the image over HTTPS and verify it loads. Set og:image to that absolute URL.' }
    : { title: 'This image needs a full https:// URL', fix: 'Set og:image to the image’s full https:// address: apps read the tag without the page around it.' };
}

/** "4 of 8 set". */
export function tagsSet(values: readonly (string | null | undefined)[]): string {
  return `${values.filter((value) => value?.trim()).length} of ${values.length} set`;
}
